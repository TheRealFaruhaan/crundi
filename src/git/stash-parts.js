/**
 * git/stash-parts.js — stash one part of the changes (card 60a28b402c67eb2b): the staged part, or the rest
 * (what the list's Changes section shows: the changes not staged, and untracked files), all of it or some files.
 *
 *   stashPart({ dir, what: 'staged' | 'unstaged', files, message }) → { hash, what, files, paths, message }
 *   applyStaged({ top, hash })   Pop and Apply of a staged part, in stash.js's lock (F110): true, or false when it
 *                                does not fit (then git's own apply, as before)
 *
 * git's own ways do not part them safely: `stash push --keep-index` stores the staged part too, and
 * `stash push --staged` (git 2.35) stops halfway when a file has staged and unstaged changes close together.
 * So the result is worked out first, in temporary indexes, with `merge-file` where both sides touch one file;
 * where they cannot be parted (the same lines) it is refused with `overlap` and nothing is touched. Then,
 * under the repository's lock and with everything read again: the stash is stored (an ordinary one, its
 * first parent HEAD), then the index, then the folder. The stash is there before anything changes, so a
 * stop after it loses nothing, and its answer (`stash-kept`, with the stash's hash) says so. Refused while files
 * are in conflict (`conflict`, as the plain stash) or an operation is under way (`in-progress`, as checkout).
 *
 * The stash: staged → its index commit and its tree are HEAD with the staged changes (apply brings them back,
 * --index as staged). Unstaged → its index commit is HEAD (nothing staged in it), its tree HEAD with the
 * unstaged changes laid over, and its third parent the untracked files (an intent-to-add file among them).
 * What stays: staged → the index goes back to HEAD for those files and the folder keeps the unstaged changes;
 * unstaged → the index as it was (an intent-to-add entry stashed with its file goes) and the folder equal to it.
 * Submodules are left alone. No hook runs; git's filters and fsmonitor as the plain stash runs them.
 */

import { readFileSync, writeFileSync, rmSync, rmdirSync, lstatSync, mkdirSync, utimesSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { git, gitPaths, GitError, topOf, withRepoLock, checkPath, repoPaths, splitZ } from './run.js';
import { operation } from './state.js';

const LINK = '160000';
const isLink = (m) => m === LINK;
const eq = (a, b) => (!a && !b) || (!!a && !!b && a.mode === b.mode && a.sha === b.sha);

/** git diff-index / diff-files -z --no-renames → [{ m1, m2, s1, s2, st, path }] */
function rawRows(out) {
  const a = String(out).split('\0');
  const rows = [];
  for (let i = 0; i < a.length - 1; i++) {
    if (!a[i].startsWith(':')) continue;
    const [m1, m2, s1, s2, st] = a[i].slice(1).split(' ');
    rows.push({ m1, m2, s1, s2, st: String(st || '').charAt(0), path: a[i + 1] });
    i++;
  }
  return rows;
}

/** git ls-files -s -z → Map path → { mode, sha } (stage 0) */
function stageRows(out) {
  const m = new Map();
  for (const l of splitZ(out)) {
    const t = l.indexOf('\t');
    if (t < 0) continue;
    const [mode, sha, stage] = l.slice(0, t).split(' ');
    if (stage === '0') m.set(l.slice(t + 1), { mode, sha });
  }
  return m;
}

/**
 * A scratch folder in the git dir, for temporary indexes and merge files; `done()` removes it.
 * `index(copy)`: a new temporary index, a copy of the real one when `copy`, dated back (below).
 */
export function scratchIn(gitDir) {
  const dir = join(gitDir, `crundi-stash-${process.pid}-${randomBytes(6).toString('hex')}`);
  mkdirSync(dir, { recursive: true });
  const indexFile = join(gitDir, 'index');
  let n = 0;
  return {
    dir,
    index(copy) {
      const f = join(dir, `index-${n++}`);
      if (copy) {
        try { writeFileSync(f, readFileSync(indexFile)); } catch { /* no index yet: an empty one */ }
        // A copy is newer than the files it lists, so git would trust their stat data: a same-size edit made in the
        // second the file was staged would read as unchanged (racy git). Dated at second 1 (0 means "unknown" to
        // git), every entry is racy and git compares the content of the paths it is given.
        try { utimesSync(f, 1, 1); } catch { /* none */ }
      }
      return f;
    },
    done() { try { rmSync(dir, { recursive: true, force: true }); } catch { /* temporary */ } },
  };
}

/** The real index's bytes, as a hash: it moved when this differs. */
function indexStamp(gitDir) {
  try { return createHash('sha1').update(readFileSync(join(gitDir, 'index'))).digest('hex'); } catch { return ''; }
}

/** Entries for update-index -z --index-info (null: out of the index). */
const indexInfo = (entries, zero) => entries.map(([p, e]) => (e ? `${e.mode} ${e.sha}\t${p}` : `0 ${zero}\t${p}`) + '\0').join('');

/**
 * The folder as git would take it now (clean filters, modes, links), for `all` paths: path → entry, or null when
 * the path is not there. `known(p)`: the index has it. `force`: ignored files too.
 */
async function folderEntries(top, all, known, sc, signal, force = false) {
  // A path in neither the index nor the folder (a staged deletion) is none: git add would refuse its name.
  const there = (p) => { try { lstatSync(join(top, p)); return true; } catch { return false; } };
  const list = all.filter((p) => there(p) || known(p));
  if (!list.length) return new Map(all.map((p) => [p, null]));
  const f = sc.index(true);
  const spec = list.map((p) => ':(literal)' + p);
  await gitPaths(top, ['add', '-A', ...(force ? ['-f'] : [])], spec, { signal, write: true, env: { GIT_INDEX_FILE: f } });
  const m = stageRows((await gitPaths(top, ['ls-files', '-s', '-z'], spec, { signal, env: { GIT_INDEX_FILE: f } })).stdout);
  return new Map(all.map((p) => [p, m.get(p) || null]));
}

/**
 * The folder written: path → entry (null: removed). What the index holds is written from it (stat data kept,
 * `inIndex(p)` its entry now); the rest from an index of its own.
 */
async function writeFolder(top, folder, inIndex, sc, signal) {
  const G = (args, o = {}) => git(top, args, { signal, write: true, ...o });
  const fromIndex = []; const own = []; const gone = [];
  for (const [p, e] of folder) {
    if (!e) gone.push(p);
    else if (eq(e, inIndex(p))) fromIndex.push(p);
    else own.push([p, e]);
  }
  for (const p of gone) removeFile(top, p, true);
  if (fromIndex.length) await G(['checkout-index', '-f', '-u', '-z', '--stdin'], { input: fromIndex.join('\0') + '\0' });
  if (own.length) {
    const f = sc.index(false);
    const env = { GIT_INDEX_FILE: f };
    await G(['read-tree', '--empty'], { env });
    await G(['update-index', '-z', '--index-info'], { env, input: indexInfo(own, '') });
    await G(['checkout-index', '-f', '-z', '--stdin'], { env, input: own.map(([p]) => p).join('\0') + '\0' });
  }
}

/** Why a write stopped, for the words: index.lock, a file held open, a full disk, else git's own. */
const causeOf = (e) => (e instanceof GitError ? e.code : e && e.code === 'ENOSPC' ? 'disk-full' : e && (e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES') ? 'held' : 'git');

/** A stash of one part. See the head of this file. */
export async function stashPart({ dir, what, files = null, message = '', signal }) {
  if (what !== 'staged' && what !== 'unstaged') throw new GitError('bad-input', 'what is staged or unstaged.');
  const top = await topOf(dir);
  const named = files == null ? null : (Array.isArray(files) ? files : [files]).map((f) => checkPath(top, f));
  if (named && !named.length) throw new GitError('bad-input', 'No files given.');
  const within = (p) => !named || named.some((n) => n === '.' || p === n || p.startsWith(n + '/'));
  return withRepoLock(top, async () => {
    const { gitDir } = await repoPaths(top);
    const head = (await git(top, ['rev-parse', '--verify', '-q', 'HEAD'], { ok: [0, 1], signal })).stdout.trim();
    if (!head) throw new GitError('no-commits');
    const zero = '0'.repeat(head.length);
    // Files with changes on both sides of a merge or the like: refused, as the plain stash is.
    const unmerged = [...new Set(splitZ((await git(top, ['ls-files', '-u', '-z'], { signal })).stdout).map((l) => l.slice(l.indexOf('\t') + 1)))];
    if (unmerged.length) throw new GitError('conflict', '', unmerged.map((f) => `${f}: needs merge`).join('\n'), { files: unmerged });
    // An operation under way with nothing unmerged left (a merge whose conflicts are all resolved and staged, say):
    // the index holds its result, and stashed away it would leave MERGE_HEAD to make a merge without its content.
    // Refused with checkout's words; bisect moves HEAD only and is no such thing.
    const op = await operation(top);
    if (op && op.kind !== 'bisect') throw new GitError('in-progress', '', '', { operation: op });

    const stamp0 = indexStamp(gitDir);
    const sc = scratchIn(gitDir);
    const scratch = sc.dir;
    const tmpIndex = (copy) => sc.index(copy);
    const G = (args, o = {}) => git(top, args, { signal, ...o });
    const GI = (f, args, o = {}) => git(top, args, { signal, write: true, ...o, env: { ...(o.env || {}), GIT_INDEX_FILE: f } });
    const info = (entries) => indexInfo(entries, zero);
    try {
      // ─── Read: HEAD and the index (staged), the index and the folder (unstaged), untracked ───
      const cached = rawRows((await G(['diff-index', '--cached', '-z', '--no-renames', 'HEAD'])).stdout);
      const filesRows = rawRows((await G(['diff-files', '-z', '--no-renames'])).stdout);
      // An intent-to-add entry: diff-files calls it added (its index side 000000). It is not staged.
      const ita = new Set(filesRows.filter((r) => r.st === 'A').map((r) => r.path));
      const H = new Map(); const I = new Map();
      const staged = new Set();
      for (const r of cached) {
        if (ita.has(r.path) || isLink(r.m1) || isLink(r.m2)) continue;
        H.set(r.path, r.m1 === '000000' ? null : { mode: r.m1, sha: r.s1 });
        I.set(r.path, r.m2 === '000000' ? null : { mode: r.m2, sha: r.s2 });
        staged.add(r.path);
      }
      const changed = new Set();
      for (const r of filesRows) {
        if (r.st === 'A' || r.st === 'U' || isLink(r.m1) || isLink(r.m2)) continue;
        changed.add(r.path);
        if (!I.has(r.path)) I.set(r.path, { mode: r.m1, sha: r.s1 });
      }
      const untracked = new Set(splitZ((await G(['ls-files', '-z', '--others', '--exclude-standard'])).stdout).filter((f) => !f.endsWith('/')));
      const Hof = (p) => (H.has(p) ? H.get(p) : I.get(p) || null);

      // Which paths, of the part asked for. A staged rename named by its new name takes its old name too.
      let paths;
      if (what === 'staged') {
        const pick = new Set([...staged].filter(within));
        if (named && pick.size) {
          const ren = splitZ((await G(['diff-index', '--cached', '-z', '-M', '--diff-filter=R', '--name-status', 'HEAD'])).stdout);
          for (let i = 0; i + 2 < ren.length + 1; i += 3) if (/^R/.test(ren[i] || '') && pick.has(ren[i + 2]) && staged.has(ren[i + 1])) pick.add(ren[i + 1]);
        }
        paths = [...pick];
      } else {
        paths = [...new Set([...changed, ...untracked, ...ita])].filter(within);
      }
      // The folder as git would take it now (clean filters, modes, links), for the paths that matter.
      const folderOf = (all) => folderEntries(top, all, (p) => !!I.get(p) || ita.has(p), sc, signal);
      const unstagedToo = (p) => changed.has(p) || untracked.has(p) || ita.has(p);
      const W = await folderOf(paths.filter(unstagedToo));
      const Wof = (p) => (W.has(p) ? W.get(p) : I.get(p) || null);

      // ─── Work out the stash and what stays ───
      const overlap = [];
      const stashTree = new Map(); // path → entry over HEAD: the stash's own tree
      const indexTree = new Map(); // path → entry over HEAD: its index commit
      const untrackedTree = new Map(); // path → entry: its third parent
      const newIndex = new Map(); // path → entry (null: out) in the real index
      const folder = new Map(); // path → entry (null: removed) in the folder
      const taken = [];
      for (const p of paths) {
        if (what === 'staged') {
          const h = H.get(p) ?? null, i = I.get(p) ?? null, w = Wof(p);
          let keep;
          if (eq(w, i)) keep = h;
          else {
            const m = await merge3(top, scratch, w, i, h, signal);
            if (!m) { overlap.push(p); continue; }
            keep = m.v;
          }
          indexTree.set(p, i); stashTree.set(p, i); newIndex.set(p, h); folder.set(p, keep);
          taken.push(p);
        } else if (untracked.has(p) || ita.has(p)) {
          const w = Wof(p);
          if (!w || isLink(w.mode)) continue;
          untrackedTree.set(p, w); folder.set(p, null);
          if (ita.has(p)) newIndex.set(p, null);
          // Staged deleted and made again (F114): in the untracked parent only, out of the stash's tree, as git's
          // own `stash push -u` stores it (else `stash show -u` refuses the duplicate entry).
          if (H.get(p)) stashTree.set(p, null);
          taken.push(p);
        } else {
          const i = I.get(p) ?? null, w = Wof(p);
          if (eq(w, i) || (w && isLink(w.mode))) continue; // a stat change only, or a submodule
          const m = await merge3(top, scratch, Hof(p), i, w, signal);
          if (!m) { overlap.push(p); continue; }
          stashTree.set(p, m.v); folder.set(p, i);
          taken.push(p);
        }
      }
      if (overlap.length) throw new GitError('overlap', '', '', { files: overlap, what, http: 409 });
      // A file named that is not in this part any more: the list the person saw is old.
      if (named) {
        const missing = named.filter((nm) => !taken.some((p) => nm === '.' || p === nm || p.startsWith(nm + '/')));
        // A submodule or a repository inside this one named as a file (F113): what it is, not "changed since".
        for (const nm of missing) {
          if (nm === '.') continue;
          let own = false;
          try { lstatSync(join(top, nm, '.git')); own = true; } catch { /* not one */ }
          if (!own) own = splitZ((await G(['ls-files', '-s', '-z', '--', ':(literal)' + nm])).stdout).some((l) => l.startsWith(LINK + ' ') && l.slice(l.indexOf('\t') + 1) === nm);
          if (own) throw new GitError('bad-input', `${nm} is a repository of its own.`, '', { files: [nm], http: 400 });
        }
        if (missing.length) throw new GitError('stale', '', '', { files: missing, http: 409 });
      }
      if (!taken.length) throw new GitError('empty', 'There are no changes to stash.', '', { http: 400 });

      // ─── Its commits, made before anything changes ───
      const treeOf = async (base, entries) => {
        const f = tmpIndex(false);
        await GI(f, base ? ['read-tree', base] : ['read-tree', '--empty']);
        if (entries.size) await GI(f, ['update-index', '-z', '--index-info'], { input: info([...entries]) });
        return (await GI(f, ['write-tree'], { write: false })).stdout.trim();
      };
      const branch = (await G(['symbolic-ref', '--short', '-q', 'HEAD'], { ok: [0, 1] })).stdout.trim() || '(no branch)';
      const subject = (await G(['log', '-1', '--format=%h %s', 'HEAD'])).stdout.trim();
      const rows = taken.length - (what === 'staged' ? renamedFrom(taken, H, I) : 0);
      // The one file, when it is one (a rename: its new name), for "Stashed src/login.js" and the stash's name.
      const one = rows === 1 ? (taken.length === 1 ? taken[0] : taken.find((p) => I.get(p)) || taken[0]) : null;
      // Its name without one given: the file's for one file named, "3 files" for more, else the part's.
      const name = String(message || '').trim() || (named ? (one || `${rows} files`) : what === 'staged' ? 'Staged changes' : 'Unstaged changes');
      const commit = async (tree, parents, msg) => (await G(['commit-tree', '--no-gpg-sign', tree, ...parents.flatMap((x) => ['-p', x])], { input: msg + '\n', write: true })).stdout.trim();
      const ixTree = indexTree.size ? await treeOf('HEAD', indexTree) : (await G(['rev-parse', 'HEAD^{tree}'])).stdout.trim();
      const ix = await commit(ixTree, [head], `index on ${branch}: ${subject}`);
      const parents = [head, ix];
      if (untrackedTree.size) parents.push(await commit(await treeOf(null, untrackedTree), [], `untracked files on ${branch}: ${subject}`));
      const msg = `On ${branch}: ${name}`;
      const stash = await commit(stashTree.size ? await treeOf('HEAD', stashTree) : ixTree, parents, msg);

      // ─── Read again: nothing may have changed since (an editor, a terminal) ───
      const head2 = (await G(['rev-parse', '--verify', '-q', 'HEAD'], { ok: [0, 1] })).stdout.trim();
      // Every file the folder write touches, an only-staged one too (its folder side is the index's).
      const W2 = await folderOf(taken);
      const moved = taken.filter((p) => !eq(W2.get(p), Wof(p)));
      if (head2 !== head || indexStamp(gitDir) !== stamp0 || moved.length) throw new GitError('stale', '', '', { files: moved, http: 409 });

      // ─── Store it, then the index, then the folder ───
      await G(['stash', 'store', '-q', '-m', msg, stash], { write: true });
      // From here the stash is there: a stop (index.lock, a file held open on Windows, a full disk) loses nothing,
      // the changes are in the stash and still here too, and the answer says so, with the stash kept.
      let part = 'index';
      try {
        if (newIndex.size) await G(['update-index', '-z', '--index-info'], { input: info([...newIndex]), write: true });
        part = 'folder';
        await writeFolder(top, folder, (p) => (newIndex.has(p) ? newIndex.get(p) : I.get(p)), sc, signal);
      } catch (e) {
        throw new GitError('stash-kept', '', (e && (e.detail || e.message)) || '', { part, cause: causeOf(e), hash: stash, message: name });
      }
      return { hash: stash, what, files: rows, paths: taken, one, message: name };
    } finally {
      sc.done();
    }
  });
}

/** A path the stash's file cannot be written to: a folder there, or a file or link where one of its folders goes. */
function inTheWay(top, p) {
  try { if (lstatSync(join(top, p)).isDirectory()) return true; } catch { /* not there */ }
  for (let d = dirname(p); d && d !== '.' && d !== '/'; d = dirname(d)) {
    try { if (!lstatSync(join(top, d)).isDirectory()) return true; } catch { /* not there: made */ }
  }
  return false;
}

/**
 * Pop and Apply of a stash of staged changes only (F110), in the caller's repository lock: brought back staged,
 * and onto a file that keeps its unstaged part too (the folder right after "Stash the staged files"), which
 * git's own apply refuses. Worked out first, as a part is stashed: for each of its files the new index entry
 * is merge3(the index now, the stash's first parent, the stash) and the new folder entry merge3(the folder now,
 * the same, the stash). Then, read again (HEAD, the index, the files: `stale` when they moved), the index
 * entries are written, then the files; nothing else in the index (an intent-to-add entry) or the folder.
 * → true when it is back; false when it does not fit (the same lines, a binary or a link changed on both sides,
 * an untracked file or a folder in the way, an operation under way, files in conflict, an untracked part, a
 * submodule): nothing touched, and the caller applies it as git does, as before. A write that stops half way
 * throws `stash-kept` with `act: 'apply'` (the stash is not dropped).
 */
export async function applyStaged({ top, hash, signal }) {
  const G = (args, o = {}) => git(top, args, { signal, ...o });
  if ((await G(['rev-parse', '--verify', '-q', `${hash}^3`], { ok: [0, 1] })).code === 0) return false;
  const op = await operation(top);
  if (op && op.kind !== 'bisect') return false;
  if ((await G(['ls-files', '-u', '-z'])).stdout) return false;
  const { gitDir } = await repoPaths(top);
  const head = (await G(['rev-parse', '--verify', '-q', 'HEAD'], { ok: [0, 1] })).stdout.trim();
  if (!head) return false;
  const stamp0 = indexStamp(gitDir);
  const rows = rawRows((await G(['diff-tree', '-r', '-z', '--no-renames', `${hash}^1`, `${hash}^2`])).stdout);
  if (!rows.length || rows.some((r) => isLink(r.m1) || isLink(r.m2))) return false;
  const paths = rows.map((r) => r.path);
  const B = new Map(rows.map((r) => [r.path, r.m1 === '000000' ? null : { mode: r.m1, sha: r.s1 }]));
  const S = new Map(rows.map((r) => [r.path, r.m2 === '000000' ? null : { mode: r.m2, sha: r.s2 }]));
  const spec = paths.map((p) => ':(literal)' + p);
  // An intent-to-add entry among them: git's own way.
  const ita = new Set(rawRows((await gitPaths(top, ['diff-files', '-z', '--no-renames'], spec, { signal })).stdout).filter((r) => r.st === 'A').map((r) => r.path));
  if (paths.some((p) => ita.has(p))) return false;
  const I = stageRows((await gitPaths(top, ['ls-files', '-s', '-z'], spec, { signal })).stdout);
  if ([...I.values()].some((e) => isLink(e.mode))) return false;
  const Iof = (p) => I.get(p) || null;
  const sc = scratchIn(gitDir);
  try {
    const W = await folderEntries(top, paths, (p) => I.has(p), sc, signal, true);
    const newIndex = new Map(); const folder = new Map();
    for (const p of paths) {
      const w = W.get(p);
      if ((w && isLink(w.mode)) || (S.get(p) && !w && inTheWay(top, p))) return false;
      const ni = await merge3(top, sc.dir, Iof(p), B.get(p), S.get(p), signal);
      const nw = ni && await merge3(top, sc.dir, w, B.get(p), S.get(p), signal);
      if (!ni || !nw) return false;
      if (!eq(ni.v, Iof(p))) newIndex.set(p, ni.v);
      if (!eq(nw.v, w)) folder.set(p, nw.v);
    }
    // Read again: nothing may have changed since (an editor, a terminal).
    const head2 = (await G(['rev-parse', '--verify', '-q', 'HEAD'], { ok: [0, 1] })).stdout.trim();
    const W2 = await folderEntries(top, paths, (p) => I.has(p), sc, signal, true);
    const moved = paths.filter((p) => !eq(W2.get(p), W.get(p)));
    if (head2 !== head || indexStamp(gitDir) !== stamp0 || moved.length) throw new GitError('stale', '', '', { files: moved, http: 409 });
    // The index, then the folder. A stop between them leaves the stash (not dropped) and says so.
    let part = 'index';
    try {
      if (newIndex.size) await G(['update-index', '-z', '--index-info'], { input: indexInfo([...newIndex], '0'.repeat(head.length)), write: true });
      part = 'folder';
      await writeFolder(top, folder, (p) => (newIndex.has(p) ? newIndex.get(p) : Iof(p)), sc, signal);
    } catch (e) {
      throw new GitError('stash-kept', '', (e && (e.detail || e.message)) || '', { act: 'apply', part, cause: causeOf(e), hash });
    }
    return true;
  } finally {
    sc.done();
  }
}

/** How many of the paths are the old name of a staged rename whose new name is there too (a row, not two). */
function renamedFrom(paths, H, I) {
  const gone = paths.filter((p) => H.get(p) && !I.get(p)).map((p) => H.get(p).sha);
  const added = new Set(paths.filter((p) => !H.get(p) && I.get(p)).map((p) => I.get(p).sha));
  return gone.filter((s) => added.has(s)).length;
}

/**
 * Three entries merged: ours with the change from base to theirs laid over. → { v: entry|null } or null when
 * they cannot be parted (the same lines, a binary file or a link changed on both sides, a file gone on one).
 */
async function merge3(top, scratch, ours, base, theirs, signal) {
  if (eq(ours, base)) return { v: theirs };
  if (eq(theirs, base)) return { v: ours };
  if (eq(ours, theirs)) return { v: ours };
  if (!ours || !base || !theirs) return null;
  const mode = ours.mode === base.mode ? theirs.mode : theirs.mode === base.mode ? ours.mode : ours.mode === theirs.mode ? ours.mode : null;
  if (!mode) return null;
  if (ours.sha === base.sha) return { v: { mode, sha: theirs.sha } };
  if (theirs.sha === base.sha || ours.sha === theirs.sha) return { v: { mode, sha: ours.sha } };
  if (![ours, base, theirs].every((e) => e.mode === '100644' || e.mode === '100755')) return null;
  const tag = randomBytes(4).toString('hex');
  const file = async (e, k) => {
    const f = join(scratch, `${tag}-${k}`);
    writeFileSync(f, (await git(top, ['cat-file', 'blob', e.sha], { signal, binary: true })).stdout);
    return f;
  };
  const [o, b, t] = [await file(ours, 'o'), await file(base, 'b'), await file(theirs, 't')];
  const r = await git(top, ['merge-file', '-p', o, b, t], { signal, binary: true, ok: Array.from({ length: 256 }, (_, i) => i) });
  if (r.code !== 0) return null;
  const sha = (await git(top, ['hash-object', '-w', '--stdin'], { signal, input: r.stdout, write: true })).stdout.trim();
  return { v: { mode, sha } };
}

/**
 * A file out of the folder, and the folders it leaves empty (as git's own clean and reset do). strict: a file that
 * is there and cannot be removed (held open on Windows, a folder not writable) throws, so the answer can say so.
 */
function removeFile(top, p, strict) {
  const abs = join(top, p);
  let st;
  try { st = lstatSync(abs); } catch { return; }
  if (st.isDirectory()) return;
  try { rmSync(abs, { force: true }); } catch (e) { if (strict) throw e; return; }
  for (let d = dirname(abs); d.length > top.length && d.startsWith(top); d = dirname(d)) {
    try { rmdirSync(d); } catch { break; }
  }
}
