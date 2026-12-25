/**
 * git/ops.js — the operations that rewrite where a branch is.
 *
 *   previewRebase / rebase      rebase the checked-out branch onto another
 *   cherryPick                  one commit or several, in order
 *   revert                      one or several; a merge commit with the parent to keep (`parent`)
 *   previewReset / reset        soft, mixed or hard, always with the preview's token
 *   commit                      a commit of what is staged (or an amend)
 *   continueOp / skipOp         carry on with the operation in progress
 *   previewAbort / abortOp      give it up, with the preview's token when that loses work
 *
 * An operation that stops on conflicts throws 'conflict' with `files` and
 * leaves the operation in progress (state.operation says which).
 */

import { statSync, existsSync, rmSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { git, gitPaths, GitError, topOf, withRepoLock, checkRev, checkHash, mustCommit, resolveCommit, COMMIT_FORMAT, parseCommits, makePreview, confirmed, parseNumstatZ, gitAtLeast, checkPath } from './run.js';
import { currentOp as operation, status, untrackedInWay, untrackedInWayOf } from './state.js';
import { changedFiles, mergeBase } from './merge.js';
import { ask, plural } from './words.js';

const brief = ({ hash, short, subject, author, date }) => ({ hash, short, subject, author, date });

/** A file's size and time, so a token from a preview is stale after the file is edited. */
const stamp = (top, rel) => { try { const s = statSync(join(top, rel)); return [s.size, s.mtimeMs]; } catch { return null; } };

async function conflictStop(top, e) {
  const st = await status(top).catch(() => ({ conflicted: [] }));
  if (st.conflicted.length || e.code === 'conflict') {
    return new GitError('conflict', '', e.detail, { files: st.conflicted.map((f) => f.path), operation: await operation(top) });
  }
  return e;
}

async function currentBranch(top) {
  const r = await git(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1] });
  return r.stdout.trim() || null;
}

async function head(top) {
  return (await git(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [0, 1] })).stdout.trim() || null;
}

async function notInProgress(top) {
  const op = await operation(top);
  if (op && op.kind !== 'bisect') throw new GitError('in-progress', '', '', { operation: op });
}

// ─── Rebase ───

/** The remote a published commit is on, for the words: origin when there is one. */
async function firstRemote(top) {
  const r = await git(top, ['remote']).catch(() => ({ stdout: '' }));
  const names = r.stdout.split(/\r?\n/).filter(Boolean);
  return names.includes('origin') ? 'origin' : names[0] || 'origin';
}

/**
 * What rebasing the checked-out branch onto `onto` does: the commits that are
 * replayed, and which of them are already on a remote (rewriting those means
 * pushing with lease afterwards).
 * { act: 'rebase', ..., commits, published: [hash], onto, ontoHash, branch, state: 'up-to-date' | 'fast-forward' | 'rebase' }
 */
export async function previewRebase({ dir, onto, branch: other = null, signal }) {
  const top = await topOf(dir);
  checkRev(onto);
  const ontoHash = await mustCommit(top, onto);
  const here = await currentBranch(top);
  const branch = other || here;
  const h = other ? await mustCommit(top, `refs/heads/${other}`) : await head(top);
  if (!h) throw new GitError('no-commits');
  const base = await mergeBase(top, h, ontoHash);
  const log = parseCommits((await git(top, ['log', '--no-merges', `--format=${COMMIT_FORMAT}`, '--max-count=500', `${ontoHash}..${h}`], { signal })).stdout).map(brief);
  // Commits some remote branch already has: rewriting them means pushing with lease after.
  let published = [];
  if (log.length) {
    const un = await git(top, ['rev-list', '--max-count=1000', `${ontoHash}..${h}`, '--not', '--remotes'], { signal });
    const unpublished = new Set(un.stdout.split(/\r?\n/).filter(Boolean));
    published = log.filter((c) => !unpublished.has(c.hash)).map((c) => c.hash);
  }
  const state = base === ontoHash ? 'up-to-date' : base === h ? 'fast-forward' : 'rebase';
  const name = branch || 'HEAD';
  const remote = published.length ? await firstRemote(top) : 'origin';
  const words = ask('rebase', { branch: name, onto, commits: state === 'rebase' ? log.length : 0, pushed: published.length, remote, checkout: branch !== here });
  return makePreview('rebase', {
    ...words, danger: published.length > 0,
    commits: log, facts: { h, ontoHash },
    published, onto, ontoHash, branch, state,
  });
}

/**
 * Rebase the checked-out branch onto `onto`; or `branch`, which git checks out first, once it knows no
 * uncommitted change is in the way (it stays checked out after). → { outcome: 'rebased' | 'up-to-date' | 'fast-forward', head }
 * Stops with 'conflict' (files, operation with step and total).
 */
export async function rebase({ dir, onto, branch = null, signal }) {
  const top = await topOf(dir);
  checkRev(onto);
  return withRepoLock(top, async () => {
    await notInProgress(top);
    const ontoHash = await mustCommit(top, onto);
    const before = branch ? await mustCommit(top, `refs/heads/${branch}`) : await head(top);
    if (!before) throw new GitError('no-commits');
    const base = await mergeBase(top, before, ontoHash);
    try {
      await git(top, ['rebase', ontoHash, ...(branch ? [branch] : [])], { write: true, signal });
    } catch (e) { throw await conflictStop(top, e); }
    const after = await head(top);
    return { outcome: base === ontoHash ? 'up-to-date' : base === before ? 'fast-forward' : 'rebased', head: after };
  });
}

// ─── Cherry-pick and revert ───

async function isMerge(top, hash) {
  const r = await git(top, ['rev-list', '--parents', '-n', '1', hash]);
  return r.stdout.trim().split(' ').length > 2;
}

/**
 * Cherry-pick commits onto the checked-out branch, in the order given.
 * A merge commit needs `parent` (1 for its first parent) or it is 'need-parent'.
 * → { outcome: 'picked', head, commits }
 */
export async function cherryPick({ dir, commits, parent = null, recordOrigin = false, signal }) {
  return pickOrRevert('cherry-pick', { dir, commits, parent, recordOrigin, signal });
}

/**
 * Revert commits, newest first as given. A merge commit needs `parent`: the
 * parent whose side is kept (1 for the branch it was merged into).
 * → { outcome: 'reverted', head, commits }
 */
export async function revert({ dir, commits, parent = null, signal }) {
  return pickOrRevert('revert', { dir, commits, parent, signal });
}

async function pickOrRevert(kind, { dir, commits, parent, recordOrigin, signal }) {
  const top = await topOf(dir);
  const list = (Array.isArray(commits) ? commits : [commits]).map(checkHash);
  if (!list.length) throw new GitError('bad-input', 'No commits given.');
  if (parent !== null && parent !== undefined && !(Number.isInteger(+parent) && +parent >= 1)) throw new GitError('bad-input', 'The parent is a number from 1.');
  return withRepoLock(top, async () => {
    await notInProgress(top);
    const full = [];
    for (const h of list) {
      const c = await mustCommit(top, h);
      if (!parent && await isMerge(top, c)) throw new GitError('need-parent', '', '', { commit: c });
      full.push(c);
    }
    const args = [kind];
    if (kind === 'revert') args.push('--no-edit');
    if (kind === 'cherry-pick' && recordOrigin) args.push('-x');
    if (parent) args.push('-m', String(+parent));
    args.push(...full);
    try {
      await git(top, args, { write: true, signal });
    } catch (e) {
      if (e.code === 'empty') throw new GitError('empty', kind === 'cherry-pick' ? 'That commit\'s changes are already here: there is nothing to pick.' : 'There is nothing to revert: those changes are not here.', e.detail, { operation: await operation(top) });
      throw await conflictStop(top, e);
    }
    return { outcome: kind === 'revert' ? 'reverted' : 'picked', head: await head(top), commits: full };
  });
}

// ─── Reset ───

/**
 * What resetting the checked-out branch to `to` does, in `mode` soft, mixed or hard:
 * the commits that leave the branch (each with `kept` when another ref still
 * has it), and for hard the files whose uncommitted changes are thrown away.
 * { act: 'reset', ..., commits, files, mode, to, toHash, from }
 */
export async function previewReset({ dir, to, mode = 'mixed', signal }) {
  const top = await topOf(dir);
  checkRev(to);
  if (!['soft', 'mixed', 'hard'].includes(mode)) throw new GitError('bad-input', 'The mode is soft, mixed or hard.');
  const from = await head(top);
  if (!from) throw new GitError('no-commits');
  const toHash = await mustCommit(top, to);
  const branch = await currentBranch(top);
  const leaving = parseCommits((await git(top, ['log', `--format=${COMMIT_FORMAT}`, '--max-count=500', `${toHash}..${from}`], { signal })).stdout).map(brief);
  if (leaving.length) {
    const kept = new Set(parseCommits((await git(top, ['log', `--format=${COMMIT_FORMAT}`, '--max-count=500', `${toHash}..${from}`, '--not', ...(branch ? [`--exclude=${branch}`] : []), '--branches', '--tags', '--remotes'], { signal })).stdout).map((c) => c.hash));
    // kept: reachable from another ref (the log above lists those that are NOT).
    for (const c of leaving) c.kept = !kept.has(c.hash);
  }
  let files = [];
  if (mode === 'hard') {
    const st = await status(top, { signal });
    const nums = parseNumstatZ((await git(top, ['diff', 'HEAD', '--numstat', '-z', '--no-renames'], { signal }).catch(() => ({ stdout: '' }))).stdout);
    const seen = new Set();
    for (const f of [...st.conflicted, ...st.staged, ...st.unstaged]) {
      if (seen.has(f.path)) continue;
      seen.add(f.path);
      const n = nums.get(f.path) || {};
      files.push({ file: f.path, status: f.status, add: n.add || 0, del: n.del || 0 });
    }
    // reset --hard writes the target's files over untracked and ignored ones in their way: named (F184).
    for (const f of (await untrackedInWay(top, toHash, { signal })).files) if (!seen.has(f)) { seen.add(f); files.push({ file: f, status: 'untracked', add: 0, del: 0 }); }
  }
  const lost = leaving.filter((c) => !c.kept).length;
  const words = ask('reset', { mode, branch, short: toHash.slice(0, 7), commits: leaving.length, files: files.length });
  const note = lost ? (lost === leaving.length ? (lost === 1 ? 'No other branch has this commit' : 'No other branch has these commits') : `${lost} of these commits ${lost === 1 ? 'is' : 'are'} on no other branch`) : null;
  return makePreview('reset', {
    ...words, note, danger: mode === 'hard' ? files.length > 0 || lost > 0 : lost > 0,
    commits: leaving, files,
    facts: { mode, from, toHash, branch, files: files.map((f) => [f.file, f.add, f.del, f.status, stamp(top, f.file)]), leaving: leaving.map((c) => c.hash) },
    mode, to, toHash, from, branch,
  });
}

/** Reset the checked-out branch, with the preview's token. → { head, mode } */
export async function reset({ dir, to, mode = 'mixed', token, signal }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const preview = await previewReset({ dir: top, to, mode, signal });
    confirmed(preview, token);
    await git(top, ['reset', `--${mode}`, preview.toHash, '--'], { write: true, signal });
    return { head: await head(top), mode };
  });
}

// ─── Commit ───

/**
 * Commit what is staged. `amend` replaces the last commit (with `message`, or
 * its own message when none is given). `all` stages tracked changes first.
 * → { hash, short, subject }
 */
export async function commit({ dir, message = '', amend = false, all = false, allowEmpty = false, expect = '', signal }) {
  const top = await topOf(dir);
  const msg = String(message || '');
  if (!amend && !msg.trim()) throw new GitError('bad-input', 'A commit needs a message.');
  return withRepoLock(top, async () => {
    // expect: the full HEAD the person saw. An amend replaces HEAD, so another one is stale.
    if (amend && expect) await expectHead(top, expect);
    const op = await operation(top);
    if (!amend && !allowEmpty && !all) {
      const staged = await git(top, ['diff', '--cached', '--quiet'], { ok: [0, 1] });
      if (staged.code === 0 && op?.kind !== 'merge') throw new GitError('nothing-staged');
    }
    const st = await status(top);
    if (st.conflicted.length) throw new GitError('unresolved', '', '', { files: st.conflicted.map((f) => f.path) });
    const args = ['commit', '--no-edit'];
    if (all) args.push('-a');
    if (allowEmpty) args.push('--allow-empty');
    if (amend) args.push('--amend');
    if (msg.trim()) args.push('-F', '-');
    else if (!amend) args.push('--no-edit');
    try {
      await git(top, args, { write: true, signal, input: msg.trim() ? msg : undefined });
    } catch (e) {
      if (e.code === 'empty') throw new GitError('nothing-staged', '', e.detail);
      if (e.code === 'git' && await hasCommitHook(top)) throw new GitError('hook', '', e.detail);
      throw e;
    }
    const r = await git(top, ['log', '-1', `--format=${COMMIT_FORMAT}`]);
    const c = parseCommits(r.stdout)[0];
    return { hash: c.hash, short: c.short, subject: c.subject };
  });
}

/** Throw 'stale' (with the HEAD now) unless HEAD is `expect`, a full hash. Call inside the lock. */
export async function expectHead(top, expect) {
  const now = (await git(top, ['rev-parse', '--verify', '-q', 'HEAD'], { ok: [0, 1] })).stdout.trim();
  if (now !== String(expect).trim().toLowerCase()) throw new GitError('stale', '', '', { head: now || null, http: 409 });
}

/** Is there a hook that can refuse a commit (pre-commit, commit-msg, prepare-commit-msg)? */
async function hasCommitHook(top) {
  try {
    const dir = (await git(top, ['rev-parse', '--git-path', 'hooks'])).stdout.trim();
    const abs = isAbsolute(dir) ? dir : join(top, dir);
    return ['pre-commit', 'commit-msg', 'prepare-commit-msg'].some((h) => existsSync(join(abs, h)));
  } catch { return false; }
}

// ─── Continue, skip, abort ───

const SEQ = { rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'revert', am: 'am' };

/**
 * Carry on with the operation in progress after its conflicts are resolved.
 * 'unresolved' (files) while conflicts remain; 'conflict' when the next step
 * stops on its own. → { done: boolean, operation, head }
 */
export async function continueOp({ dir, message = null, signal }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const op = await operation(top);
    if (!op || op.kind === 'bisect') throw new GitError('nothing-in-progress');
    const st = await status(top);
    if (st.conflicted.length) throw new GitError('unresolved', '', '', { files: st.conflicted.map((f) => f.path) });
    try {
      if (op.kind === 'merge') {
        // git's own message keeps its '# Conflicts:' lines without an editor: strip them (F15, F149).
        await git(top, message ? ['commit', '-F', '-'] : ['commit', '--no-edit', '--cleanup=strip'], { write: true, signal, input: message || undefined });
      } else if (op.kind === 'conflicts') {
        // A stash apply that stopped: nothing to continue in git; the resolved files stay as they are.
      } else {
        await git(top, [SEQ[op.kind], '--continue'], { write: true, signal });
      }
    } catch (e) {
      if (e.code === 'empty') throw new GitError('empty', 'After the resolution this step changes nothing. Skip it, or abort.', e.detail, { operation: await operation(top) });
      throw await conflictStop(top, e);
    }
    const now = await operation(top);
    return { done: !now, operation: now, head: await head(top) };
  });
}

/** Skip the step that stopped (rebase, cherry-pick, revert). → { done, operation, head } */
export async function skipOp({ dir, signal }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const op = await operation(top);
    if (!op || !SEQ[op.kind]) throw new GitError(op ? 'bad-input' : 'nothing-in-progress', op ? `A ${op.kind === 'merge' ? 'merge' : 'stash apply'} has no step to skip: abort it, or resolve and continue.` : '');
    if ((op.kind === 'cherry-pick' || op.kind === 'revert') && !(await gitAtLeast(2, 23))) {
      // git before 2.23 has no --skip for these: reset the step and carry on.
      await git(top, ['reset', '--hard', 'HEAD'], { write: true, signal });
      try { await git(top, [op.kind, '--continue'], { write: true, signal }); } catch (e) { if (e.code !== 'nothing-in-progress') throw await conflictStop(top, e); }
    } else {
      try { await git(top, [SEQ[op.kind], '--skip'], { write: true, signal }); } catch (e) { throw await conflictStop(top, e); }
    }
    const now = await operation(top);
    return { done: !now, operation: now, head: await head(top) };
  });
}

/** The files whose conflict was resolved during this operation (git keeps their sides as resolve-undo). */
export async function resolvedFiles(top) {
  const r = await git(top, ['ls-files', '--resolve-undo', '-z']).catch(() => ({ stdout: '' }));
  const out = new Set();
  for (const rec of r.stdout.split('\0')) { const t = rec.indexOf('\t'); if (t > 0) out.add(rec.slice(t + 1)); }
  const st = await status(top).catch(() => ({ conflicted: [] }));
  for (const f of st.conflicted) out.delete(f.path);
  return [...out].sort();
}

/**
 * What aborting the operation in progress loses: the files changed since it
 * stopped (resolutions included), and where the branch goes back to.
 * { act: 'abort', ..., files, operation, back }
 */
export async function previewAbort({ dir, signal }) {
  const top = await topOf(dir);
  const op = await operation(top);
  if (!op || op.kind === 'bisect') throw new GitError('nothing-in-progress');
  // Files left in conflict by a stash apply: only those go back, never the person's staged work (F134).
  if (op.kind === 'conflicts') return previewAbortStash({ dir: top });
  const st = await status(top, { signal });
  const files = [];
  const seen = new Set();
  for (const f of [...st.conflicted, ...st.staged, ...st.unstaged]) {
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    // One still in conflict says so, for its '!' in the question (F117).
    files.push({ file: f.path, status: f.status === 'unmerged' ? 'conflicted' : f.status, add: f.add || 0, del: f.del || 0 });
  }
  const back = op.kind === 'rebase' || op.kind === 'am' ? (await resolveCommit(top, 'ORIG_HEAD').catch(() => null)) : await head(top);
  // What going back writes over: untracked and ignored paths in the way of where it goes back to (F184).
  if (back) for (const f of (await untrackedInWay(top, back, { signal }).catch(() => ({ files: [] }))).files) if (!seen.has(f)) { seen.add(f); files.push({ file: f, status: 'untracked', add: 0, del: 0 }); }
  const resolved = await resolvedFiles(top);
  return makePreview('abort', {
    ...ask('abort', { kind: op.kind, resolved: resolved.length }), danger: files.length > 0, resolved,
    files, facts: { op, h: await head(top), files: files.map((f) => [f.file, f.status, f.add, f.del, stamp(top, f.file)]) },
    operation: op, back,
  });
}

/**
 * Abort the operation in progress. When that loses changes it needs the
 * preview's token. → { operation: null, head }
 */
export async function abortOp({ dir, token = null, signal }) {
  const top = await topOf(dir);
  if ((await operation(top))?.kind === 'conflicts') return abortStash({ dir: top, token, signal });
  return withRepoLock(top, async () => {
    const preview = await previewAbort({ dir: top, signal });
    if (preview.files.length) confirmed(preview, token);
    const op = preview.operation;
    if (op.kind === 'merge') await git(top, ['merge', '--abort'], { write: true, signal });
    else await git(top, [SEQ[op.kind], '--abort'], { write: true, signal });
    return { operation: await operation(top), head: await head(top) };
  });
}

/**
 * A stash apply that stopped on conflicts, undone (F7, F134, F151). `stop` is the
 * footprint taken before the apply (stash.js stashFootprint): the stash's files go
 * back to how they were then, index and folder, and a file the stash brought is
 * removed; nothing else is touched, so the person's own staged and unstaged work
 * stays. Without it (the server restarted since), only the files still in
 * conflict go back to the last commit. The stash itself stays in the list.
 * → preview { files: exactly what changes, resolved, ... }
 */
export async function previewAbortStash({ dir, stop = null }) {
  const top = await topOf(dir);
  const st = await status(top);
  const tree = stop?.indexBefore || (await head(top)) || null;
  let names;
  if (stop) {
    const changedNow = new Set();
    const spec = stop.files.map((f) => ':(literal)' + f);
    for (const args of [['diff', '--name-only', '-z', '--no-renames', tree], ['diff', '--cached', '--name-only', '-z', '--no-renames', tree]]) {
      for (const f of (await gitPaths(top, args, spec, { ok: [0, 1] })).stdout.split('\0').filter(Boolean)) changedNow.add(f);
    }
    for (const f of st.conflicted) if (stop.files.includes(f.path)) changedNow.add(f.path);
    for (const f of st.untracked) if (stop.files.includes(f.path)) changedNow.add(f.path);
    names = [...changedNow];
  } else names = st.conflicted.map((f) => f.path);
  const inTree = new Set();
  if (tree && names.length) {
    const r = await gitPaths(top, ['ls-tree', '-r', '-z', '--name-only', tree], names.map((f) => ':(literal)' + f), { ok: [0, 128] });
    for (const f of r.stdout.split('\0').filter(Boolean)) inTree.add(f);
  }
  // Each with its status and its lines, as the discard question has them; one still in conflict is 'conflicted',
  // for its '!' (F117).
  const inConflict = new Set(st.conflicted.map((f) => f.path));
  const lines = new Map();
  const counted = names.filter((f) => inTree.has(f) && !inConflict.has(f));
  if (tree && counted.length) {
    const r = await gitPaths(top, ['diff', '--numstat', '-z', '--no-renames', tree], counted.map((f) => ':(literal)' + f), { ok: [0, 1] }).catch(() => null);
    if (r) for (const [f, n] of parseNumstatZ(r.stdout)) lines.set(f, n);
  }
  const files = names.sort().map((file) => ({
    file, status: inConflict.has(file) ? 'conflicted' : inTree.has(file) ? 'modified' : 'added',
    add: lines.get(file)?.add || 0, del: lines.get(file)?.del || 0, ...(inTree.has(file) ? {} : { gone: true }),
  }));
  const resolved = (await resolvedFiles(top)).filter((f) => names.includes(f));
  return makePreview('abort', {
    ...ask('abort', { kind: 'conflicts', resolved: resolved.length, files: files.length, known: !!stop }),
    danger: files.length > 0, resolved, files, operation: { kind: 'conflicts' }, back: tree,
    facts: { stop: stop ? [stop.head, stop.indexBefore, stop.stash] : null, files: files.map((f) => [f.file, f.status, stamp(top, f.file)]), conflicted: st.conflicted.map((f) => f.path) },
  });
}

export async function abortStash({ dir, stop = null, token = null, signal }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const preview = await previewAbortStash({ dir: top, stop });
    if (preview.allFiles.length) confirmed(preview, token);
    const back = preview.back;
    // Putting the stash's files back never goes through the person's untracked ones (F184, F185).
    const way = await untrackedInWayOf(top, preview.allFiles.filter((f) => !f.gone).map((f) => f.file), { signal });
    if (way.files.length) throw new GitError('dirty', '', '', { files: way.files, untracked: true });
    const keep = preview.allFiles.filter((f) => !f.gone).map((f) => ':(literal)' + f.file);
    const gone = preview.allFiles.filter((f) => f.gone).map((f) => f.file);
    await gitPaths(top, ['checkout', back], keep, { write: true, signal });
    await gitPaths(top, ['rm', '-q', '--cached', '--ignore-unmatch'], gone.map((f) => ':(literal)' + f), { write: true, signal });
    for (const f of gone) { try { rmSync(join(top, checkPath(top, f)), { force: true, recursive: false }); } catch {} }
    return { operation: await operation(top), head: await head(top), files: preview.allFiles.map((f) => f.file) };
  }, 'abort');
}

export { changedFiles };
