/**
 * git/remote.js — fetch, pull and push, with progress lines and cancel.
 *
 *   fetch({ dir, remote, prune, signal, onProgress })            one remote, or all when none is named
 *   pull({ dir, mode, signal, onProgress, cancellable })         'ff-only' | 'merge' | 'rebase' from the upstream
 *   previewPush({ dir, remote, branch })                         what a push with lease replaces
 *   push({ dir, remote, branch, setUpstream, tags, lease, token, signal, onProgress })
 *
 * A pull is a fetch (which can be cancelled) and then a local merge or rebase
 * (which cannot: `cancellable(false)` is called between them, for jobs.js). A
 * push that would replace commits on the remote is refused ('non-fast-forward')
 * unless it is with lease: `--force-with-lease=<ref>:<the hash the preview saw>`,
 * with the preview's token. A plain force push is never made.
 */

import { git, GitError, topOf, withRepoLock, checkRefName, COMMIT_FORMAT, parseCommits, makePreview, confirmed, resolveCommit } from './run.js';
import { currentOp, status } from './state.js';
import { remotes } from './refs.js';
import { ask, plural } from './words.js';

const brief = ({ hash, short, subject, author, date }) => ({ hash, short, subject, author, date });

async function remoteNames(top) {
  return (await remotes(top)).map((r) => r.name);
}

/** Fetch one remote (or every one), pruning branches gone from it when asked. → { fetched: [names] } */
export async function fetch({ dir, remote = null, prune = false, tags = false, signal, onProgress }) {
  const top = await topOf(dir);
  if (remote) checkRefName(remote, { what: 'remote' });
  const names = await remoteNames(top);
  if (!names.length) throw new GitError('no-remote');
  if (remote && !names.includes(remote)) throw new GitError('no-remote', `There is no remote called ${remote}.`);
  return withRepoLock(top, async () => {
    const args = ['fetch', '--progress'];
    if (prune) args.push('--prune');
    if (tags) args.push('--tags');
    args.push(...(remote ? [remote] : ['--all']));
    await git(top, args, { write: true, signal, onProgress, network: true });
    return { fetched: remote ? [remote] : names };
  });
}

/** The checked-out branch's upstream: { branch, remote, merge (refs/heads/x on the remote), ref ('origin/x') } */
async function upstreamOf(top, branch) {
  const get = async (k) => (await git(top, ['config', '--get', `branch.${branch}.${k}`], { ok: [0, 1] })).stdout.trim() || null;
  const [remote, merge] = await Promise.all([get('remote'), get('merge')]);
  if (!remote || !merge) return null;
  const ref = (await git(top, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', `${branch}@{upstream}`], { ok: [0, 128] })).stdout.trim() || null;
  return { remote, merge, ref };
}

async function currentBranch(top) {
  return (await git(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1] })).stdout.trim() || null;
}

/**
 * Pull the checked-out branch from its upstream.
 * mode 'ff-only' (the default: 'diverged' when both moved on), 'merge' or 'rebase'.
 * → { outcome: 'up-to-date' | 'fast-forward' | 'merged' | 'rebased', head }
 * Conflicts stop with 'conflict', the merge or rebase left in progress.
 */
export async function pull({ dir, mode = 'ff-only', signal, onProgress, cancellable = () => {} }) {
  const top = await topOf(dir);
  if (!['ff-only', 'merge', 'rebase'].includes(mode)) throw new GitError('bad-input', 'A pull is ff-only, merge or rebase.');
  return withRepoLock(top, async () => {
    if (await currentOp(top)) throw new GitError('in-progress');
    const branch = await currentBranch(top);
    if (!branch) throw new GitError('bad-input', 'HEAD is detached: check out a branch to pull into.');
    const up = await upstreamOf(top, branch);
    if (!up) throw new GitError('no-upstream');
    if (up.remote !== '.') await git(top, ['fetch', '--progress', up.remote], { write: true, signal, onProgress, network: true });
    cancellable(false);
    const target = up.ref || (up.remote === '.' ? up.merge : null);
    if (!target) throw new GitError('no-upstream', 'The upstream branch is gone from the remote.');
    const before = await resolveCommit(top, 'HEAD');
    const theirs = await resolveCommit(top, up.remote === '.' ? up.merge.replace(/^refs\/heads\//, '') : target);
    if (!theirs) throw new GitError('no-upstream', 'The upstream branch is gone from the remote.');
    const base = (await git(top, ['merge-base', 'HEAD', theirs], { ok: [0, 1] })).stdout.trim();
    if (base === theirs) return { outcome: 'up-to-date', head: before };
    try {
      if (mode === 'rebase') await git(top, ['rebase', theirs], { write: true });
      else if (mode === 'ff-only' || base === before) {
        if (base !== before) throw new GitError('diverged');
        await git(top, ['merge', '--ff-only', theirs], { write: true });
      } else await git(top, ['merge', '--no-edit', '-m', `Merge ${target} into ${branch}`, theirs], { write: true });
    } catch (e) {
      const st = await status(top).catch(() => ({ conflicted: [] }));
      if (st.conflicted.length || e.code === 'conflict') throw new GitError('conflict', '', e.detail, { files: st.conflicted.map((f) => f.path), operation: await currentOp(top) });
      throw e;
    }
    const after = await resolveCommit(top, 'HEAD');
    // The commits that came in: theirs that HEAD lacked, never the own commits a rebase rewrote (F144).
    const came = before ? parseInt((await git(top, ['rev-list', '--count', theirs, `^${before}`]).catch(() => ({ stdout: '0' }))).stdout.trim(), 10) || 0 : 0;
    return { outcome: base === before ? 'fast-forward' : mode === 'rebase' ? 'rebased' : 'merged', head: after, commits: came };
  });
}

/**
 * Where a push of `branch` goes, by git's own rule (F1): the remote is the one asked for,
 * else branch.<b>.pushRemote, else remote.pushDefault, else the upstream's remote, else
 * origin (or the only one). The branch there has the same name, except with
 * push.default=upstream, or when setting the upstream (the same name, tracked).
 * When the upstream is on that remote under another name and nothing else was
 * asked, nothing is pushed: 'other-name', so the person can choose to push to
 * <remote>/<branch> and track it (contract 2).
 * → { remote, dst (branch name there), hasUpstream }
 */
export async function pushTarget(top, { remote = null, branch, setUpstream = false }) {
  const names = await remoteNames(top);
  if (!names.length) throw new GitError('no-remote');
  const cfg = async (k) => (await git(top, ['config', '--get', k], { ok: [0, 1] })).stdout.trim() || null;
  const [up, pushRemote, pushDefault, mode] = await Promise.all([upstreamOf(top, branch), cfg(`branch.${branch}.pushRemote`), cfg('remote.pushDefault'), cfg('push.default')]);
  const upRemote = up && up.remote !== '.' ? up.remote : null;
  const r = remote || pushRemote || pushDefault || upRemote || (names.includes('origin') ? 'origin' : names.length === 1 ? names[0] : null);
  if (!r) throw new GitError('no-upstream', 'This branch has no upstream, and there is more than one remote: say which.');
  if (!names.includes(r)) throw new GitError('no-remote', `There is no remote called ${r}.`);
  const upName = up ? up.merge.replace(/^refs\/heads\//, '') : null;
  const onUpstream = upRemote === r;
  let dst = branch;
  if (!setUpstream && onUpstream && upName !== branch) {
    if (mode === 'upstream' || mode === 'tracking') dst = upName;
    else throw new GitError('other-name', '', '', { upstream: `${r}/${upName}`, remote: r, branch });
  }
  return { remote: r, dst, hasUpstream: onUpstream && dst === upName };
}

/**
 * What pushing `branch` (the checked-out one when not given) does: the commits
 * that go, and the commits on the remote branch (as last fetched) that a push
 * with lease replaces.
 * { act: 'push', ..., commits (replaced on the remote), going, remote, branch, dst, expect, state: 'new' | 'up-to-date' | 'fast-forward' | 'diverged' }
 */
export async function previewPush({ dir, remote = null, branch = null, setUpstream = false, signal }) {
  const top = await topOf(dir);
  if (remote) checkRefName(remote, { what: 'remote' });
  const b = branch ? checkRefName(branch, { what: 'branch' }) : await currentBranch(top);
  if (!b) throw new GitError('bad-input', 'HEAD is detached: check out a branch to push.');
  const local = await resolveCommit(top, `refs/heads/${b}`);
  if (!local) throw new GitError('not-found', `There is no branch ${b}.`, '', { what: 'branch', ref: b });
  const t = await pushTarget(top, { remote, branch: b, setUpstream });
  const expect = await resolveCommit(top, `refs/remotes/${t.remote}/${t.dst}`);
  const going = parseCommits((await git(top, ['log', `--format=${COMMIT_FORMAT}`, '--max-count=500', local, ...(expect ? ['--not', expect] : ['--not', '--remotes'])], { signal })).stdout).map(brief);
  const replaced = expect ? parseCommits((await git(top, ['log', `--format=${COMMIT_FORMAT}`, '--max-count=500', expect, '--not', local], { signal })).stdout).map(brief) : [];
  const state = !expect ? 'new' : expect === local ? 'up-to-date' : replaced.length ? 'diverged' : 'fast-forward';
  const words = state === 'diverged' ? ask('forcePush', { upstream: `${t.remote}/${t.dst}`, remote: t.remote, commits: replaced.length })
    : ask('push', { branch: b, remote: t.remote, dst: t.dst, commits: going.length, state });
  return makePreview('push', {
    ...words, danger: state === 'diverged',
    commits: replaced, facts: { b, local, remote: t.remote, dst: t.dst, expect: expect || '' },
    going: going.slice(0, 20), moreGoing: Math.max(0, going.length - 20),
    remote: t.remote, branch: b, dst: t.dst, expect, state,
  });
}

/**
 * Push a branch (the checked-out one when not given).
 *   setUpstream  make the remote branch its upstream
 *   tags         push the tags too
 *   lease        replace what is on the remote, with the preview's token: only
 *                ever --force-with-lease=<ref>:<the hash the preview saw>
 * → { remote, branch, dst, outcome: 'pushed' | 'up-to-date' }
 * 'non-fast-forward' when the remote has commits this branch lacks (pull, or
 * push with lease); 'remote-moved' when it changed since the preview.
 */
export async function push({ dir, remote = null, branch = null, setUpstream = false, tags = false, lease = false, token = null, signal, onProgress }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const preview = await previewPush({ dir: top, remote, branch, setUpstream, signal });
    const args = ['push', '--porcelain', '--progress'];
    if (setUpstream) args.push('--set-upstream');
    if (tags) args.push('--tags');
    if (lease) {
      confirmed(preview, token);
      args.push(`--force-with-lease=refs/heads/${preview.dst}:${preview.expect || ''}`);
    }
    args.push(preview.remote, `refs/heads/${preview.branch}:refs/heads/${preview.dst}`);
    let r;
    try {
      r = await git(top, args, { write: true, signal, onProgress, network: true });
    } catch (e) {
      if (e.code === 'non-fast-forward') throw new GitError('non-fast-forward', '', e.detail, { preview: await previewPush({ dir: top, remote: preview.remote, branch: preview.branch }).catch(() => null) });
      throw e;
    }
    const upToDate = /\[up to date\]/.test(r.stdout);
    return { remote: preview.remote, branch: preview.branch, dst: preview.dst, outcome: upToDate ? 'up-to-date' : 'pushed' };
  });
}
