/**
 * git/merge.js — the one reusable merge.
 *
 *   previewMerge({ dir, source, target })  what merging source into target brings, and where it would conflict
 *   merge({ dir, source, message, noFf, ffOnly, squash, signal })  merge source into the branch checked out in dir
 *
 * Built so worktree management's "Merge back" calls the same two with `dir` the
 * main working copy and `source` the worktree's branch. The preview needs no
 * working copy (git merge-tree, from git 2.38; older gits get the files both
 * sides changed, marked exact: false).
 */

import { git, GitError, topOf, withRepoLock, checkRev, mustCommit, COMMIT_FORMAT, parseCommits, parseNumstatZ, splitZ, gitAtLeast, makePreview } from './run.js';
import { currentOp as operation, status } from './state.js';
import { ask } from './words.js';

const STATUS = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'copied', T: 'typechange' };

/** Files changed between two commits: [{ file, from?, status, add, del, binary }] */
export async function changedFiles(top, a, b, { signal } = {}) {
  const [ns, nums] = await Promise.all([
    git(top, ['diff', '--name-status', '-z', '-M', '--no-ext-diff', a, b], { signal }),
    git(top, ['diff', '--numstat', '-z', '-M', '--no-ext-diff', a, b], { signal }),
  ]);
  const counts = parseNumstatZ(nums.stdout);
  const parts = splitZ(ns.stdout);
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i];
    const letter = code[0];
    let from = null; let file;
    if (letter === 'R' || letter === 'C') { from = parts[++i]; file = parts[++i]; } else file = parts[++i];
    const n = counts.get(file) || {};
    const f = { file, status: STATUS[letter] || 'modified', add: n.add || 0, del: n.del || 0, binary: !!n.binary };
    if (from) f.from = from;
    out.push(f);
  }
  return out;
}

/** The merge base of two commits, or null for unrelated histories. */
export async function mergeBase(top, a, b) {
  const r = await git(top, ['merge-base', a, b], { ok: [0, 1] });
  return r.stdout.trim() || null;
}

/** Where merging b into a would conflict: { conflicts: [paths], exact }. */
export async function predictConflicts(top, a, b, base, { signal } = {}) {
  if (await gitAtLeast(2, 38)) {
    const r = await git(top, ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', a, b], { ok: [0, 1], signal });
    if (r.code === 0) return { conflicts: [], exact: true };
    const parts = splitZ(r.stdout).slice(1);
    return { conflicts: [...new Set(parts.filter(Boolean))], exact: true };
  }
  if (!base) return { conflicts: [], exact: false };
  const [x, y] = await Promise.all([
    git(top, ['diff', '--name-only', '-z', '--no-renames', base, a], { signal }),
    git(top, ['diff', '--name-only', '-z', '--no-renames', base, b], { signal }),
  ]);
  const ours = new Set(splitZ(x.stdout));
  return { conflicts: splitZ(y.stdout).filter((p) => ours.has(p)), exact: false };
}

/**
 * What merging `source` into `target` (the checked-out branch when not given; `checkout`: another one,
 * checked out first, and the words say so) brings. A preview in the shape every question has, with danger false:
 * { act: 'merge', title, body, note, confirm, danger, token, files, moreFiles,
 *   commits, moreCommits, conflicts, exact, source, target, sourceHash,
 *   targetHash, base, state: 'up-to-date' | 'fast-forward' | 'merge' }
 */
export async function previewMerge({ dir, source, target = null, checkout = false, signal }) {
  const top = await topOf(dir);
  checkRev(source);
  if (target) checkRev(target);
  const sourceHash = await mustCommit(top, source);
  let targetName = target;
  if (!targetName) {
    const r = await git(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1] });
    targetName = r.stdout.trim() || 'HEAD';
  }
  const targetHash = await mustCommit(top, target || 'HEAD');
  const base = await mergeBase(top, targetHash, sourceHash);
  if (!base) {
    throw new GitError('bad-input', `${source} and ${targetName} have no history in common, so they are not merged here.`);
  }
  const state = base === sourceHash ? 'up-to-date' : base === targetHash ? 'fast-forward' : 'merge';
  const [log, files, pred] = await Promise.all([
    git(top, ['log', `--format=${COMMIT_FORMAT}`, '--max-count=500', `${targetHash}..${sourceHash}`], { signal }).then((r) => parseCommits(r.stdout)),
    // What comes in: the source's changes since the two parted.
    state === 'up-to-date' ? [] : changedFiles(top, base, sourceHash, { signal }),
    state === 'merge' ? predictConflicts(top, targetHash, sourceHash, base, { signal }) : { conflicts: [], exact: true },
  ]);
  const commits = log.map(({ hash, short, subject, author, date }) => ({ hash, short, subject, author, date }));
  // Without merge-tree --write-tree (git 2.38) the conflicts are not known: null, and the files changed on both sides as `maybe`.
  const conflicts = pred.exact ? pred.conflicts : null;
  const words = ask('merge', { source, target: targetName, commits: commits.length, files: files.length, state, conflicts, exact: pred.exact, checkout });
  return makePreview('merge', {
    ...words, danger: false,
    files, commits, conflicts, maybe: pred.exact ? [] : pred.conflicts,
    facts: { sourceHash, targetHash },
    exact: pred.exact, source, target: targetName, sourceHash, targetHash, base, state,
  });
}

/**
 * Merge `source` into the branch checked out in `dir`.
 * Options: message, noFf (always a merge commit), ffOnly, squash (changes
 * staged for one commit of your own).
 * → { outcome: 'up-to-date' | 'fast-forward' | 'merged' | 'squashed', head }
 * Stops with 'conflict' (files: the conflicted paths), the merge left in
 * progress for conflicts.js and continueOp or abortOp.
 */
export async function merge({ dir, source, message = '', noFf = false, ffOnly = false, squash = false, signal }) {
  const top = await topOf(dir);
  checkRev(source);
  return withRepoLock(top, async () => {
    if (await operation(top)) throw new GitError('in-progress');
    const sourceHash = await mustCommit(top, source);
    const before = (await git(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [0, 1] })).stdout.trim();
    if (!before) throw new GitError('no-commits');
    const args = ['merge', '--no-edit'];
    if (squash) args.push('--squash');
    else if (noFf) args.push('--no-ff');
    else if (ffOnly) args.push('--ff-only');
    if (message && !squash) args.push('-m', String(message));
    // Name the source as the person did, so the merge message reads "Merge branch 'x'".
    args.push(/^[0-9a-f]{4,64}$/i.test(source) ? sourceHash : source);
    try {
      await git(top, args, { write: true, signal });
    } catch (e) {
      if (e.code === 'conflict' || (await operation(top))?.kind === 'merge') {
        const st = await status(top).catch(() => ({ conflicted: [] }));
        throw new GitError('conflict', '', e.detail, { files: st.conflicted.map((f) => f.path) });
      }
      throw e;
    }
    const after = (await git(top, ['rev-parse', 'HEAD'])).stdout.trim();
    let outcome;
    if (squash) outcome = 'squashed';
    else if (after === before) outcome = 'up-to-date';
    else if (after === sourceHash) outcome = 'fast-forward';
    else outcome = 'merged';
    return { outcome, head: after };
  });
}
