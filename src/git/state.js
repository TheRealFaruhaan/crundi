/**
 * git/state.js — where a working copy stands, and its changed files.
 *
 *   repoState(dir)  branch or detached head, upstream with ahead and behind,
 *                   the operation in progress, counts, stashes, linkedTo
 *   status(dir)     staged, unstaged, untracked and conflicted files
 *   operation(dir)  just the operation in progress (or null)
 *   rev(dir)        a short hash that moves only when something a client shows does
 *
 * Read-only: no optional locks are taken, so the Git tab can poll this while
 * another git works.
 */

import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { promises as fsp } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, basename } from 'node:path';
import { git, gitPaths, repoPaths, topOf, splitZ, parseNumstatZ, GitError } from './run.js';

const readQuiet = (p) => { try { return readFileSync(p, 'utf8').trim(); } catch { return null; } };

/**
 * The operation in progress in this working copy, read from its git dir the way
 * git itself does. null when none.
 * @returns {Promise<null | { kind: 'merge'|'rebase'|'cherry-pick'|'revert'|'am'|'bisect'|'conflicts',
 *   step?: number, total?: number, onto?: string, headName?: string, current?: string, interactive?: boolean }>}
 */
export async function operation(dir, paths) {
  const { gitDir } = paths || await repoPaths(dir);
  const has = (f) => existsSync(join(gitDir, f));
  const head = (f) => { const v = readQuiet(join(gitDir, f)); return v && /^[0-9a-f]{7,64}/.test(v) ? v.split(/\s/)[0] : null; };
  if (has('rebase-merge')) {
    const d = 'rebase-merge';
    const n = parseInt(readQuiet(join(gitDir, d, 'msgnum')) || '0', 10);
    const m = parseInt(readQuiet(join(gitDir, d, 'end')) || '0', 10);
    return {
      kind: 'rebase', step: n || 0, total: m || 0,
      onto: readQuiet(join(gitDir, d, 'onto')),
      headName: (readQuiet(join(gitDir, d, 'head-name')) || '').replace(/^refs\/heads\//, '') || null,
      current: head('REBASE_HEAD') || readQuiet(join(gitDir, d, 'stopped-sha')),
      interactive: has(join(d, 'interactive')),
    };
  }
  if (has('rebase-apply')) {
    const d = 'rebase-apply';
    const am = has(join(d, 'applying'));
    return {
      kind: am ? 'am' : 'rebase',
      step: parseInt(readQuiet(join(gitDir, d, 'next')) || '0', 10),
      total: parseInt(readQuiet(join(gitDir, d, 'last')) || '0', 10),
      onto: readQuiet(join(gitDir, d, 'onto')),
      headName: (readQuiet(join(gitDir, d, 'head-name')) || '').replace(/^refs\/heads\//, '') || null,
      current: head('REBASE_HEAD') || readQuiet(join(gitDir, d, 'original-commit')),
    };
  }
  if (has('MERGE_HEAD')) {
    const msg = readQuiet(join(gitDir, 'MERGE_MSG')) || '';
    // git's own words, or a message of the person's that says the same ("Merge feature/x into dev", the Git tab's form).
    const m = msg.match(/^Merge (?:remote-tracking )?(?:branch|tag|commit) '([^']+)'/m) || msg.match(/^Merge (?:remote-tracking )?(?:branches|branch) (.+?)(?: into |$)/m)
      || msg.match(/^Merge (\S+) into \S/m);
    return { kind: 'merge', current: head('MERGE_HEAD'), source: m ? m[1] : null };
  }
  const seq = (f) => readQuiet(join(gitDir, 'sequencer', f));
  const seqCount = () => {
    const todo = seq('todo');
    return todo ? todo.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).length : 0;
  };
  if (has('CHERRY_PICK_HEAD') || (has('sequencer') && /^pick /m.test(seq('todo') || ''))) {
    const done = (seq('done') || '').split(/\r?\n/).filter((l) => l.trim()).length;
    return { kind: 'cherry-pick', current: head('CHERRY_PICK_HEAD'), left: seqCount(), step: done || undefined };
  }
  if (has('REVERT_HEAD') || (has('sequencer') && /^revert /m.test(seq('todo') || ''))) {
    return { kind: 'revert', current: head('REVERT_HEAD'), left: seqCount() };
  }
  if (has('BISECT_LOG')) return { kind: 'bisect' };
  return null;
}

/**
 * The operation in progress, or { kind: 'conflicts' } when files are in
 * conflict with no operation recorded (a stash apply or pop that stopped).
 */
export async function currentOp(dir) {
  const paths = await repoPaths(dir);
  const op = await operation(dir, paths);
  if (op) return op;
  const u = await git(paths.top || dir, ['ls-files', '--unmerged', '-z']).catch(() => ({ stdout: '' }));
  return u.stdout ? { kind: 'conflicts' } : null;
}

/** Parse `git status --porcelain=v2 --branch -z`. */
export function parseStatusV2(raw) {
  const parts = splitZ(raw);
  const branch = { oid: null, head: null, upstream: null, ahead: 0, behind: 0 };
  const entries = [];
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i];
    if (t.startsWith('# ')) {
      const [, key, ...rest] = t.split(' ');
      const v = rest.join(' ');
      if (key === 'branch.oid') branch.oid = v === '(initial)' ? null : v;
      else if (key === 'branch.head') branch.head = v === '(detached)' ? null : v;
      else if (key === 'branch.upstream') branch.upstream = v;
      else if (key === 'branch.ab') { const m = v.match(/\+(\d+) -(\d+)/); if (m) { branch.ahead = +m[1]; branch.behind = +m[2]; } }
      continue;
    }
    const kind = t[0];
    if (kind === '1') {
      // 1 XY sub mH mI mW hH hI path
      const f = t.split(' ');
      entries.push({ type: 'changed', xy: f[1], sub: f[2], modes: [f[3], f[4], f[5]], path: f.slice(8).join(' ') });
    } else if (kind === '2') {
      // 2 XY sub mH mI mW hH hI Xscore path NUL origPath
      const f = t.split(' ');
      entries.push({ type: 'renamed', xy: f[1], sub: f[2], modes: [f[3], f[4], f[5]], score: f[8], path: f.slice(9).join(' '), oldPath: parts[++i] });
    } else if (kind === 'u') {
      // u XY sub m1 m2 m3 mW h1 h2 h3 path
      const f = t.split(' ');
      entries.push({ type: 'unmerged', xy: f[1], sub: f[2], modes: [f[3], f[4], f[5], f[6]], path: f.slice(10).join(' ') });
    } else if (kind === '?') entries.push({ type: 'untracked', path: t.slice(2) });
    else if (kind === '!') entries.push({ type: 'ignored', path: t.slice(2) });
  }
  return { branch, entries };
}

const LETTER = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', T: 'typechange', U: 'unmerged' };

/** The kind of a conflict, from its two status letters. */
export function conflictKind(xy, modes = []) {
  if (modes.slice(0, 3).includes('160000')) return 'submodule';
  return ({
    UU: 'both-modified', AA: 'both-added', DD: 'both-deleted',
    AU: 'added-by-us', UA: 'added-by-them', DU: 'deleted-by-us', UD: 'deleted-by-them',
  })[xy] || 'both-modified';
}

/**
 * A small untracked text file's line count (the add count the person sees), or 0.
 * Asynchronous, and only for the rows that are sent (F13): 60,000 untracked files
 * once held the server for seconds.
 */
async function countLines(abs) {
  try {
    const st = await fsp.lstat(abs);
    if (!st.isFile() || st.size > 1024 * 1024) return { add: 0, binary: false };
    const b = await fsp.readFile(abs);
    if (b.includes(0)) return { add: 0, binary: true };
    if (!b.length) return { add: 0, binary: false };
    let n = 0; for (const c of b) if (c === 10) n++;
    if (b[b.length - 1] !== 10) n++;
    return { add: n, binary: false };
  } catch { return { add: 0, binary: false }; }
}

async function rawStatus(top, { untracked = 'all', signal } = {}) {
  const r = await git(top, ['status', '--porcelain=v2', '--branch', '-z', `--untracked-files=${untracked}`, '--ignore-submodules=dirty'], { signal });
  return parseStatusV2(r.stdout);
}

/**
 * Changed files, each list sorted by path:
 * {
 *   staged:     [{ path, oldPath?, status, add, del, binary, submodule? }],
 *   unstaged:   [{ path, status, add, del, binary, submodule? }],
 *   untracked:  [{ path, status: 'untracked', add, del: 0, binary }],
 *   conflicted: [{ path, status: 'unmerged', kind }],
 *   more: number,   rows past the first 5,000 (conflicted, then staged, unstaged, untracked)
 * }
 * A conflicted file is one row (in conflicted only). A submodule whose commit
 * moved is listed with submodule: true; any other nested repository never is.
 */
export async function status(dir, { signal, maxRows = 5000, lines = true } = {}) {
  const top = await topOf(dir);
  const [{ entries }, unst, st] = await Promise.all([
    rawStatus(top, { signal }),
    git(top, ['diff', '--numstat', '-z', '--no-ext-diff', '--no-renames'], { signal }).then((r) => parseNumstatZ(r.stdout)).catch(() => new Map()),
    git(top, ['diff', '--cached', '--numstat', '-z', '--no-ext-diff', '-M'], { signal }).then((r) => parseNumstatZ(r.stdout)).catch(() => new Map()),
  ]);
  const out = { staged: [], unstaged: [], untracked: [], conflicted: [] };
  for (const e of entries) {
    if (e.type === 'ignored') continue;
    if (e.type === 'untracked') {
      // A folder git did not go into is a nested repository: it is not a file of this one.
      if (e.path.endsWith('/')) continue;
      out.untracked.push({ path: e.path, xy: '??', status: 'untracked', add: 0, binary: false, del: 0 });
      continue;
    }
    if (e.type === 'unmerged') { out.conflicted.push({ path: e.path, xy: e.xy, status: 'unmerged', kind: conflictKind(e.xy, e.modes) }); continue; }
    const [x, y] = e.xy;
    const xy = e.xy.replace(/\./g, ' ');
    // A submodule whose commit moved stays in the list, marked; its own edits are its own repository's.
    const submodule = e.sub && e.sub[0] === 'S' ? true : undefined;
    if (x !== '.') {
      const n = st.get(e.path) || {};
      const f = { path: e.path, xy, status: LETTER[x] || 'modified', add: n.add || 0, del: n.del || 0, binary: !!n.binary };
      if (e.oldPath) f.oldPath = e.oldPath;
      if (submodule) f.submodule = submodule;
      out.staged.push(f);
    }
    if (y !== '.') {
      const n = unst.get(e.path) || {};
      const f = { path: e.path, xy, status: LETTER[y] || 'modified', add: n.add || 0, del: n.del || 0, binary: !!n.binary };
      if (submodule) f.submodule = submodule;
      out.unstaged.push(f);
    }
  }
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  let room = maxRows; let more = 0;
  for (const k of ['conflicted', 'staged', 'unstaged', 'untracked']) {
    out[k].sort(byPath);
    if (out[k].length > room) { more += out[k].length - room; out[k] = out[k].slice(0, room); }
    room -= out[k].length;
  }
  out.more = more;
  // Lines of the untracked rows kept, 16 files at a time (never more than the rows sent).
  if (lines) await eachLimit(out.untracked, 16, async (f) => Object.assign(f, await countLines(join(top, f.path))));
  return out;
}

/** fn over every item, at most `n` at once. */
export async function eachLimit(items, n, fn) {
  let i = 0;
  const one = async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, one));
}

/** How many stashes there are (git's own reflog of refs/stash). */
export async function stashCount(dir) {
  try {
    const r = await git(dir, ['rev-list', '--walk-reflogs', '--count', 'refs/stash']);
    return parseInt(r.stdout.trim(), 10) || 0;
  } catch { return 0; }
}

/** The main working copy of a linked worktree, or null for a main working copy. */
export function mainWorkingCopy(paths) {
  if (paths.gitDir === paths.commonDir) return null;
  // The common dir of a normal repository is <main>/.git.
  if (basename(paths.commonDir) === '.git') return dirname(paths.commonDir);
  return null; // a bare main repository: no working copy to name
}

/**
 * Where the working copy stands:
 * {
 *   dir, gitDir, commonDir,
 *   branch: 'main' | null, detached: boolean, head: hash | null, short, empty: boolean,
 *   upstream: 'origin/main' | null, upstreamGone: boolean, ahead, behind,
 *   operation: null | { kind, step?, total?, onto?, headName?, current?, source? },
 *   counts: { staged, unstaged, untracked, conflicted },
 *   stashes: number, linkedTo: main working copy | null, superproject: path | null,
 * }
 */
export async function repoState(dir, { signal } = {}) {
  const paths = await repoPaths(dir);
  if (!paths.top) throw new GitError('not-a-repo', 'This is a bare repository: it has no working copy.');
  const top = paths.top;
  const [{ branch, entries }, op, stashes, unborn, superproject] = await Promise.all([
    rawStatus(top, { signal }),
    operation(top, paths),
    stashCount(top),
    git(top, ['symbolic-ref', '--quiet', 'HEAD'], { ok: [0, 1] }).then((r) => r.stdout.trim().replace(/^refs\/heads\//, '') || null).catch(() => null),
    git(top, ['rev-parse', '--show-superproject-working-tree']).then((r) => r.stdout.trim() || null).catch(() => null),
  ]);
  const counts = { files: 0, staged: 0, unstaged: 0, untracked: 0, conflicted: 0 };
  for (const e of entries) {
    if (e.type === 'untracked') { if (!e.path.endsWith('/')) { counts.untracked++; counts.files++; } }
    else if (e.type === 'unmerged') { counts.conflicted++; counts.files++; }
    else if (e.type !== 'ignored') { counts.files++; if (e.xy[0] !== '.') counts.staged++; if (e.xy[1] !== '.') counts.unstaged++; }
  }
  let operationNow = op;
  // Conflicts with no operation recorded: a stash apply or pop that stopped.
  if (!operationNow && counts.conflicted) operationNow = { kind: 'conflicts' };
  let upstreamGone = false;
  if (branch.head && !branch.upstream) {
    // Configured but gone from the remote: status says nothing, the config does.
    try {
      const m = await git(top, ['config', '--get', `branch.${branch.head}.merge`], { ok: [0, 1] });
      upstreamGone = !!m.stdout.trim();
    } catch {}
  }
  const detached = !branch.head && !unborn;
  return {
    dir: top,
    gitDir: paths.gitDir,
    commonDir: paths.commonDir,
    branch: branch.head || unborn || null,
    detached,
    head: branch.oid,
    short: branch.oid ? branch.oid.slice(0, 7) : null,
    empty: !branch.oid,
    upstream: branch.upstream,
    upstreamGone,
    ahead: branch.ahead,
    behind: branch.behind,
    operation: operationNow,
    counts,
    stashes,
    linkedTo: mainWorkingCopy(paths),
    superproject,
  };
}

/** rev() stats at most this many changed files' size and time. */
const REV_STATS = 2000;

/** The files of the git dir that say an operation is in progress. */
const OP_FILES = ['MERGE_HEAD', 'MERGE_MSG', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'REBASE_HEAD', 'ORIG_HEAD', 'BISECT_LOG'];
const OP_DIRS = ['rebase-merge', 'rebase-apply', 'sequencer'];

/**
 * A short hash of everything a client shows about this working copy: HEAD,
 * every ref, the stash, the state files of an operation, the status, and each
 * changed file's size and time. It moves only when one of those does, so a
 * client can ask often and redraw only when it moved.
 */
export async function rev(dir, { signal } = {}) {
  const paths = await repoPaths(dir);
  const top = paths.top || dir;
  const h = createHash('sha256');
  const [head, refs, st] = await Promise.all([
    git(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [0, 1], signal }).then((r) => r.stdout.trim()).catch(() => ''),
    git(top, ['for-each-ref', '--format=%(objectname) %(refname)'], { signal }).then((r) => r.stdout).catch(() => ''),
    paths.top ? git(top, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--ignore-submodules=dirty'], { signal }).then((r) => r.stdout).catch(() => '') : '',
  ]);
  const sym = await git(top, ['symbolic-ref', '--quiet', 'HEAD'], { ok: [0, 1], signal }).then((r) => r.stdout.trim()).catch(() => '');
  h.update(head + '\0' + sym + '\0' + refs + '\0' + st + '\0');
  const stamp = (p) => { try { const s = statSync(p); return `${s.size}:${s.mtimeMs}`; } catch { return '-'; } };
  for (const f of OP_FILES) h.update(f + '=' + stamp(join(paths.gitDir, f)) + '\0');
  for (const d of OP_DIRS) {
    let names = [];
    try { names = readdirSync(join(paths.gitDir, d)).sort(); } catch {}
    for (const n of names) h.update(d + '/' + n + '=' + stamp(join(paths.gitDir, d, n)) + '\0');
  }
  h.update('stash=' + stamp(join(paths.commonDir, 'logs', 'refs', 'stash')) + '\0');
  if (paths.top) {
    // Each changed file's size and time, so a second edit of a changed file moves rev too.
    // Asynchronous, 32 at a time, and for at most REV_STATS files (F13): tracked changes
    // first, then untracked ones; past that only the paths count (status has them).
    const entries = parseStatusV2(st).entries.filter((e) => e.type !== 'ignored');
    const tracked = entries.filter((e) => e.type !== 'untracked');
    const pick = [...tracked, ...entries.filter((e) => e.type === 'untracked')].slice(0, REV_STATS);
    const stamps = new Array(pick.length);
    await eachLimit(pick, 32, async (e, k) => { try { const s2 = await fsp.stat(join(top, e.path)); stamps[k] = `${s2.size}:${s2.mtimeMs}`; } catch { stamps[k] = '-'; } });
    pick.forEach((e, k) => h.update(e.path + '=' + stamps[k] + '\0'));
    if (entries.length > pick.length) h.update('more=' + (entries.length - pick.length) + '\0');
  }
  return h.digest('hex').slice(0, 16);
}

/**
 * The untracked paths (ignored ones too) that making `target`'s files would overwrite or remove (F184):
 * a path the target tracks that is there untracked, a file where the target needs a folder (`foo` for
 * foo/bar.txt), and what is in a folder where the target has a file (fil/mine.txt for `fil`). Only the
 * target's paths the index does not have are looked at; with core.ignorecase names are compared without case.
 * → { files: [path], ignored: [path] } (ignored: those of files that git's ignore rules leave out)
 */
export async function untrackedInWay(top, target, { signal } = {}) {
  const theirs = splitZ((await git(top, ['ls-tree', '-r', '-z', '--name-only', target], { signal })).stdout);
  return untrackedInWayOf(top, theirs, { signal });
}

/**
 * The same for a list of paths that git is about to write (a checkout of files, a discard, an abort):
 * the untracked and ignored paths writing them would remove or overwrite. → { files, ignored }
 */
export async function untrackedInWayOf(top, theirs, { signal } = {}) {
  if (!theirs.length) return { files: [], ignored: [] };
  const ours = splitZ((await git(top, ['ls-files', '-z'], { signal })).stdout);
  const icase = (await git(top, ['config', '--bool', 'core.ignorecase'], { ok: [0, 1] }).catch(() => ({ stdout: '' }))).stdout.trim() === 'true';
  const k = (x) => (icase ? x.toLowerCase() : x);
  const oursK = new Set(ours.map(k));
  // Looked at: the paths the index does not have, and those it has that are gone from the folder (where a
  // folder may stand now, with the person's files in it: git checkout -- foo removes it, F184).
  const deleted = new Set(splitZ((await git(top, ['ls-files', '-z', '--modified'], { signal })).stdout).map(k)); // deleted, or another type now
  const fresh = theirs.filter((t) => !oursK.has(k(t)) || deleted.has(k(t)));
  const hit = new Set();
  const folders = [];
  const looked = new Set();
  const lst = async (rel) => { try { return await fsp.lstat(join(top, rel)); } catch { return null; } };
  await eachLimit(fresh, 32, async (t) => {
    const st = await lst(t);
    if (st && st.isDirectory()) folders.push(t);
    else if (st && !oursK.has(k(t))) hit.add(t);
    // Its folders: a file (or link) there where the target needs a folder.
    const parts = t.split('/');
    for (let i = 1; i < parts.length; i++) {
      const pre = parts.slice(0, i).join('/');
      if (looked.has(pre) || oursK.has(k(pre))) continue;
      looked.add(pre);
      const s = await lst(pre);
      if (s && !s.isDirectory()) hit.add(pre);
    }
  });
  // A folder where the target has a file: what is in it, untracked or ignored, would go.
  for (const f of splitZ((await gitPaths(top, ['ls-files', '-z', '--others'], folders.map((x) => ':(literal)' + x + '/'), { signal })).stdout)) hit.add(f);
  // Without case: an untracked name that is one of the target's in another case, or under one, or above one.
  if (icase) {
    const theirsK = new Set(theirs.map(k));
    const theirsDirs = new Set();
    for (const t of theirs) { const p = k(t).split('/'); for (let i = 1; i < p.length; i++) theirsDirs.add(p.slice(0, i).join('/')); }
    for (const u of splitZ((await git(top, ['ls-files', '-z', '--others', '--exclude-standard'], { signal })).stdout)) {
      const lu = k(u).replace(/\/$/, '');
      const p = lu.split('/');
      if (theirsK.has(lu) || theirsDirs.has(lu) || p.some((_, i) => i > 0 && theirsK.has(p.slice(0, i).join('/')))) hit.add(u.replace(/\/$/, ''));
    }
  }
  const files = [...hit].sort();
  let ignored = [];
  if (files.length) {
    const r = await git(top, ['check-ignore', '-z', '--stdin', '--no-index'], { input: files.join('\0') + '\0', ok: [0, 1], signal }).catch(() => ({ stdout: '' }));
    ignored = splitZ(r.stdout);
  }
  return { files, ignored };
}
