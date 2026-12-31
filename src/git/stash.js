/**
 * git/stash.js — stashes, always named by hash.
 *
 *   stashList(dir)                       [{ hash, short, index, message, branch, date }]
 *   stashSave({ dir, message, untracked, paths })  → { hash }
 *   stashShow({ dir, hash })             { hash, message, branch, date, files, untracked }
 *   stashApply({ dir, hash, index })     apply and keep the stash
 *   stashPop({ dir, hash, index })       apply, then drop it (kept when the apply stopped on conflicts)
 *                                        (both: a stash of staged changes only comes back staged, onto files that
 *                                        keep their unstaged part too: stash-parts.js applyStaged, F104, F110)
 *   previewDropStash / stashDrop         drop, with the preview's token
 *   stashBranch({ dir, hash, branch })   a new branch where the stash was made, with it applied, then dropped
 *
 * Never a bare `git stash` and never a bare index from outside: another session
 * may push a stash in between, so each call finds the stash's index by its hash
 * at the moment it acts, under the repository's lock.
 */

import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitPaths, GitError, topOf, repoPaths, withRepoLock, checkHash, checkRefName, pathspecs, makePreview, confirmed, FS, isoDate } from './run.js';
import { status } from './state.js';
import { changedFiles } from './merge.js';
import { ask } from './words.js';
import { applyStaged, scratchIn } from './stash-parts.js';

/** Every stash, newest first. */
export async function stashList(dir, { signal } = {}) {
  const top = await topOf(dir);
  const r = await git(top, ['log', '--walk-reflogs', `--format=%H%x1f%gd%x1f%gs%x1f%aI%x1f%P`, 'refs/stash', '--'], { ok: [0, 128], signal });
  if (r.code !== 0) return [];
  const out = [];
  const index = new Map();
  for (const line of r.stdout.split(/\r?\n/)) {
    if (!line) continue;
    const [hash, sel, subject, date, parents] = line.split(FS);
    const n = +((sel || '').match(/\{(\d+)\}/) || [0, -1])[1];
    const m = (subject || '').match(/^(?:WIP on|On) ([^:]+): (.*)$/s);
    const idx = String(parents || '').split(' ')[1] || null;
    if (idx) index.set(hash, idx);
    out.push({ hash, short: hash.slice(0, 7), index: n, message: m ? m[2] : subject, branch: m ? (m[1] === '(no branch)' ? null : m[1]) : null, date: isoDate(date) });
  }
  // The branch from the index commit, "index on dev: …": the stash's own message can name
  // the wrong one (a repository with a submodule, F145). One git call for all of them.
  if (index.size) {
    const ix = await git(top, ['log', '--no-walk=unsorted', '--format=%H%x1f%s', ...new Set(index.values())], { ok: [0, 128], signal }).catch(() => ({ stdout: '' }));
    const subj = new Map(ix.stdout.split(/\r?\n/).filter(Boolean).map((l) => l.split(FS)));
    for (const s of out) {
      const m = String(subj.get(index.get(s.hash)) || '').match(/^index on ([^:]+): /);
      if (m) s.branch = m[1] === '(no branch)' ? null : m[1];
    }
  }
  return out;
}

/** The stash with this hash and its index now, or 'not-found'. */
async function find(top, hash) {
  const h = checkHash(hash);
  const list = await stashList(top);
  const hit = list.find((s) => s.hash === h || (h.length < 40 && s.hash.startsWith(h)));
  if (!hit) throw new GitError('not-found', 'That stash is not there any more.', '', { what: 'stash' });
  return hit;
}

/**
 * Stash the changes: tracked ones, and untracked ones when `untracked`; only
 * `paths` when given. → { hash }  ('empty' when there was nothing to stash)
 */
export async function stashSave({ dir, message = '', untracked = false, paths = null, signal }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const before = (await stashList(top))[0]?.hash || null;
    const args = ['stash', 'push'];
    if (untracked) args.push('--include-untracked');
    if (message && String(message).trim()) args.push('-m', String(message));
    if (paths && paths.length) await gitPaths(top, args, pathspecs(top, paths), { write: true, signal });
    else await git(top, args, { write: true, signal });
    const after = (await stashList(top))[0]?.hash || null;
    if (!after || after === before) throw new GitError('empty', 'There are no changes to stash.');
    return { hash: after };
  });
}

/** One stash: its files (and the untracked files it holds). */
export async function stashShow({ dir, hash, signal }) {
  const top = await topOf(dir);
  const s = await find(top, hash);
  const parents = (await git(top, ['rev-list', '--parents', '-n', '1', s.hash])).stdout.trim().split(' ').slice(1);
  const files = await changedFiles(top, parents[0], s.hash, { signal });
  let untracked = [];
  if (parents[2]) {
    const r = await git(top, ['ls-tree', '-r', '-z', '--name-only', parents[2]], { signal });
    untracked = r.stdout.split('\0').filter(Boolean).map((file) => ({ file, status: 'untracked' }));
  }
  return { ...s, base: parents[0], files, untracked };
}

/**
 * What applying a stash changes, taken before it is applied: HEAD, the index as a
 * tree (the person's own staged work), and the files the stash touches (its own
 * changes and the untracked files it brings). A stop on conflicts carries it as
 * `stop`, so Abort can undo the stash's files only (F7).
 */
export async function stashFootprint(top, hash) {
  const head = (await git(top, ['rev-parse', '--verify', '-q', 'HEAD'], { ok: [0, 1] })).stdout.trim() || null;
  const indexBefore = (await git(top, ['write-tree'], { write: true })).stdout.trim();
  const files = new Set((await git(top, ['diff', '--name-only', '-z', '--no-renames', `${hash}^1`, hash], {})).stdout.split('\0').filter(Boolean));
  const u = await git(top, ['rev-parse', '--verify', '-q', `${hash}^3`], { ok: [0, 1] });
  // The stash's untracked files that are already in the folder are the person's own: git leaves them as
  // they are ("already exists, no checkout"), so Abort must never take them (F185).
  const had = [];
  if (u.code === 0) {
    for (const f of (await git(top, ['ls-tree', '-r', '-z', '--name-only', u.stdout.trim()], {})).stdout.split('\0').filter(Boolean)) {
      let there = false;
      try { lstatSync(join(top, f)); there = true; } catch { /* not there: the stash brings it */ }
      if (there) { had.push(f); files.delete(f); } else files.add(f);
    }
  }
  return { head, indexBefore, files: [...files], had, stash: hash };
}

/**
 * A stash of the staged part only (F104): its index commit differs from its first parent's tree and is
 * its own tree, so everything in it was staged (the untracked parent does not count). → { base, idx } or null
 */
async function stagedOnly(top, hash) {
  const r = await git(top, ['rev-parse', `${hash}^1^{tree}`, `${hash}^2^{tree}`, `${hash}^{tree}`], { ok: [0, 1, 128] });
  const [base, idx, tree] = r.stdout.trim().split('\n');
  return r.code === 0 && !!idx && idx !== base && idx === tree ? { base, idx } : null;
}

/**
 * The index `stash apply --index` would leave: the person's index before (`indexBefore`) with the stash's
 * staged part laid on it, worked out in a temporary index. → its tree, or null when the part does not fit
 * there (git: "Conflicts in index. Try without --index"), so nothing is staged, as any stash. Only for a
 * staged part applyStaged leaves to git's own apply (one with an untracked part, say).
 */
async function stagedIndex(top, part, indexBefore, signal) {
  const sc = scratchIn((await repoPaths(top)).gitDir);
  const env = { GIT_INDEX_FILE: sc.index(false) };
  try {
    await git(top, ['read-tree', indexBefore], { write: true, env, signal });
    // As bytes: a file that is not UTF-8 (Latin-1 text, say) read as text would be staged damaged.
    const patch = (await git(top, ['diff-tree', '-p', '--binary', '--full-index', '--no-renames', '--no-ext-diff', '--no-textconv', part.base, part.idx], { signal, binary: true })).stdout;
    const fits = await git(top, ['apply', '--cached', '--whitespace=nowarn'], { write: true, env, input: patch, ok: [0, 1, 128], signal });
    if (fits.code !== 0) return null;
    return (await git(top, ['write-tree'], { write: true, env, signal })).stdout.trim();
  } finally {
    sc.done();
  }
}

async function apply(top, s, index, signal) {
  // A staged part comes back staged, onto a file that keeps its unstaged part too (F110): worked out and written
  // as a part is stashed (stash-parts.js applyStaged). What does not fit there goes git's own way, as before.
  const part = !index ? await stagedOnly(top, s.hash).catch(() => null) : null;
  if (part) {
    const done = await applyStaged({ top, hash: s.hash, signal }).catch((e) => {
      if (['stale', 'stash-kept', 'cancelled', 'timeout'].includes(e && e.code)) throw e;
      return false; // not worked out: nothing written, git's own way
    });
    if (done) return;
  }
  const stop = await stashFootprint(top, s.hash).catch(() => null);
  // Not git's own --index for a staged part: with any other file staged it refuses after it has already
  // put the index back to HEAD (git 2.53), so the person's staged files would come out unstaged. The
  // stash is applied as any other (the same merge, stop on conflicts and Abort), and once it is in, its
  // staged files are staged again from the index --index would have made; the other entries untouched.
  try {
    await git(top, ['stash', 'apply', ...(index ? ['--index'] : []), s.hash], { write: true, signal });
  } catch (e) {
    const st = await status(top).catch(() => ({ conflicted: [] }));
    if (st.conflicted.length || e.code === 'conflict') throw new GitError('conflict', '', e.detail, { files: st.conflicted.map((f) => f.path), stash: s.hash, kept: true, stop });
    throw e;
  }
  if (!part || !stop) return;
  // Applied: from here on a failure only leaves it unstaged, as before, never a failed Pop.
  try {
    const tree = await stagedIndex(top, part, stop.indexBefore, signal);
    if (!tree) return;
    const files = (await git(top, ['diff-tree', '-r', '-z', '--name-only', '--no-renames', part.base, part.idx], { signal })).stdout.split('\0').filter(Boolean);
    if (files.length) await gitPaths(top, ['reset', '-q', tree], pathspecs(top, files), { write: true, signal });
  } catch { /* left unstaged, as any stash */ }
}

async function drop(top, hash, signal) {
  const s = await find(top, hash);
  // Check the index still names this hash at the moment of dropping.
  const at = (await git(top, ['rev-parse', '--verify', '--quiet', `refs/stash@{${s.index}}`], { ok: [0, 1] })).stdout.trim();
  if (at !== s.hash) throw new GitError('stale', 'The stashes changed just now. Look again.');
  await git(top, ['stash', 'drop', '--quiet', `stash@{${s.index}}`], { write: true, signal });
}

/** Apply a stash and keep it. `index`: restore what was staged as staged. → { applied: hash } */
export async function stashApply({ dir, hash, index = false, signal }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const s = await find(top, hash);
    await apply(top, s, index, signal);
    return { applied: s.hash };
  });
}

/**
 * Apply a stash, then drop it. When the apply stops on conflicts the stash is
 * kept ('conflict' with `stash` and kept: true). → { applied: hash, dropped: true }
 */
export async function stashPop({ dir, hash, index = false, signal }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const s = await find(top, hash);
    await apply(top, s, index, signal);
    await drop(top, s.hash, signal);
    return { applied: s.hash, dropped: true };
  });
}

/** What dropping a stash loses: its files. */
export async function previewDropStash({ dir, hash }) {
  const top = await topOf(dir);
  const s = await stashShow({ dir: top, hash });
  const files = [...s.files, ...s.untracked];
  return makePreview('drop-stash', {
    ...ask('dropStash', { message: s.message, files: files.length }), files,
    facts: { hash: s.hash, files: files.map((f) => f.file) },
    stash: { hash: s.hash, message: s.message, branch: s.branch, date: s.date },
  });
}

/** Drop a stash, with the preview's token. → { dropped: hash } */
export async function stashDrop({ dir, hash, token, signal }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const preview = await previewDropStash({ dir: top, hash });
    confirmed(preview, token);
    await drop(top, preview.stash.hash, signal);
    return { dropped: preview.stash.hash };
  });
}

/** A new branch at the commit the stash was made on, checked out, with the stash applied and dropped. → { branch, hash } */
export async function stashBranch({ dir, hash, branch, signal }) {
  const top = await topOf(dir);
  checkRefName(branch, { what: 'branch name' });
  return withRepoLock(top, async () => {
    const exists = await git(top, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { ok: [0, 1] });
    if (exists.code === 0) throw new GitError('exists', `A branch called ${branch} already exists.`);
    const s = await find(top, hash);
    const at = (await git(top, ['rev-parse', '--verify', '--quiet', `refs/stash@{${s.index}}`], { ok: [0, 1] })).stdout.trim();
    if (at !== s.hash) throw new GitError('stale', 'The stashes changed just now. Look again.');
    try {
      await git(top, ['stash', 'branch', branch, `stash@{${s.index}}`], { write: true, signal });
    } catch (e) {
      const st = await status(top).catch(() => ({ conflicted: [] }));
      if (st.conflicted.length) throw new GitError('conflict', '', e.detail, { files: st.conflicted.map((f) => f.path), stash: s.hash, kept: true });
      throw e;
    }
    return { branch, hash: s.hash };
  });
}
