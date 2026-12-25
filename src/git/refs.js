/**
 * git/refs.js — branches, remote branches, remotes and tags, and changing them.
 *
 * Reads:   branches(dir), remoteBranches(dir), remotes(dir), tags(dir)
 * Writes:  createBranch, renameBranch, deleteBranch (+ previewDeleteBranch),
 *          setUpstream, createTag, deleteTag (+ previewDeleteTag), pushTag,
 *          checkout (a branch; a remote branch as a new tracking one; a commit
 *          or tag as a detached HEAD)
 *
 * A branch checked out in another worktree says where ('checked-out-elsewhere'
 * with `worktree`). Deleting what holds commits no other ref has needs the
 * preview's token; on a remote it always does.
 */

import { git, GitError, topOf, withRepoLock, checkRefName, checkRev, mustCommit, resolveCommit, COMMIT_FORMAT, parseCommits, makePreview, confirmed, scrub, isoDate, splitZ } from './run.js';
import { listWorktrees } from './worktrees.js';
import { untrackedInWay } from './state.js';
import { ask } from './words.js';

const F = '%1f';
const parseTrack = (t) => {
  const s = String(t || '');
  return { gone: /gone/.test(s), ahead: +(s.match(/ahead (\d+)/) || [0, 0])[1], behind: +(s.match(/behind (\d+)/) || [0, 0])[1] };
};

/**
 * Local branches, the checked-out one first then by name:
 * [{ name, hash, short, current, upstream, upstreamGone, ahead, behind, worktree, date, subject, author }]
 * `worktree` is the folder of another worktree it is checked out in, or null.
 */
export async function branches(dir, { signal } = {}) {
  const top = await topOf(dir);
  const fmt = ['%(refname:strip=2)', '%(objectname)', '%(upstream:strip=2)', '%(upstream:track,nobracket)', '%(committerdate:iso-strict)', '%(contents:subject)', '%(authorname)', '%(HEAD)'].join(F);
  const [r, wts] = await Promise.all([
    git(top, ['for-each-ref', `--format=${fmt}`, 'refs/heads'], { signal }),
    listWorktrees(top, { signal }).catch(() => []),
  ]);
  const where = new Map();
  for (const w of wts) if (w.branch && !w.current) where.set(w.branch, w.dir);
  const out = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    if (!line) continue;
    const [name, hash, upstream, track, date, subject, author, head] = line.split('\x1f');
    const t = parseTrack(track);
    out.push({ name, hash, short: hash.slice(0, 7), current: head === '*', upstream: upstream || null, upstreamGone: t.gone, ahead: t.ahead, behind: t.behind, worktree: where.get(name) || null, date: isoDate(date), subject, author });
  }
  out.sort((a, b) => (b.current - a.current) || (a.name < b.name ? -1 : 1));
  return out;
}

/** Remote branches: [{ name: 'origin/main', remote, branch, hash, short, date, subject, author }] */
export async function remoteBranches(dir, { signal } = {}) {
  const top = await topOf(dir);
  const fmt = ['%(refname:strip=2)', '%(objectname)', '%(committerdate:iso-strict)', '%(contents:subject)', '%(authorname)', '%(symref)'].join(F);
  const r = await git(top, ['for-each-ref', `--format=${fmt}`, 'refs/remotes'], { signal });
  const out = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    if (!line) continue;
    const [name, hash, date, subject, author, symref] = line.split('\x1f');
    if (symref) continue;
    const i = name.indexOf('/');
    out.push({ name, remote: name.slice(0, i), branch: name.slice(i + 1), hash, short: hash.slice(0, 7), date: isoDate(date), subject, author });
  }
  return out;
}

/** Remotes, with any user:token@ taken out of their addresses: [{ name, fetch, push }] */
export async function remotes(dir, { signal } = {}) {
  const top = await topOf(dir);
  const r = await git(top, ['remote', '-v'], { signal });
  const map = new Map();
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\t(.+) \((fetch|push)\)$/);
    if (!m) continue;
    if (!map.has(m[1])) map.set(m[1], { name: m[1], fetch: null, push: null });
    map.get(m[1])[m[3]] = scrub(m[2]);
  }
  return [...map.values()];
}

/** Tags, newest first: [{ name, hash (the commit), short, annotated, message, date, tagger }] */
export async function tags(dir, { signal } = {}) {
  const top = await topOf(dir);
  const fmt = ['%(refname:strip=2)', '%(objectname)', '%(*objectname)', '%(objecttype)', '%(*objecttype)', '%(contents:subject)', '%(creatordate:iso-strict)', '%(taggername)'].join(F);
  const r = await git(top, ['for-each-ref', '--sort=-creatordate', `--format=${fmt}`, 'refs/tags'], { signal });
  const out = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    if (!line) continue;
    const [name, obj, peeled, type, peeledType, subject, date, tagger] = line.split('\x1f');
    const annotated = type === 'tag';
    const hash = annotated ? peeled : obj;
    out.push({ name, hash, short: hash.slice(0, 7), annotated, target: annotated ? peeledType : type, message: annotated ? subject : '', date: isoDate(date), tagger: annotated ? tagger : '' });
  }
  return out;
}

// ─── Commits only a ref holds ───

/** Commits reachable from `hash` and from no ref but `full` (one ref or several; nor HEAD): what deleting them loses. */
export async function onlyOn(top, full, hash, { max = 500 } = {}) {
  const ex = (Array.isArray(full) ? full : [full]).map((f) => `--exclude=${f}`);
  const r = await git(top, ['log', `--format=${COMMIT_FORMAT}`, `--max-count=${max}`, hash, '--not', ...ex, '--all'], {});
  return parseCommits(r.stdout).map(({ hash: h, short, subject, author, date }) => ({ hash: h, short, subject, author, date }));
}

/**
 * Where the commits up to `hash` stay when `fulls` go: null when the current
 * branch has them (the words then name it), else the short name of a ref that does.
 */
export async function keptElsewhere(top, hash, fulls, current = null) {
  if (current && current !== 'HEAD' && (await git(top, ['merge-base', '--is-ancestor', hash, 'HEAD'], { ok: [0, 1] })).code === 0) return null;
  const holders = (await git(top, ['for-each-ref', '--contains', hash, '--format=%(refname)', 'refs/heads', 'refs/remotes', 'refs/tags'], { ok: [0, 1] })).stdout
    .split(/\r?\n/).filter((x) => x && !fulls.includes(x) && !x.endsWith('/HEAD'));
  return (holders[0] || '').replace(/^refs\/(heads|remotes|tags)\//, '') || null;
}

// ─── Branches ───

async function branchExists(top, name) {
  const r = await git(top, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`], { ok: [0, 1] });
  return r.code === 0;
}

/** Make a branch at `from` (HEAD when not given), and check it out when asked. → { name, hash } */
export async function createBranch({ dir, name, from = 'HEAD', checkout: andCheckout = false, signal }) {
  const top = await topOf(dir);
  checkRefName(name, { what: 'branch name' });
  return withRepoLock(top, async () => {
    if (await branchExists(top, name)) throw new GitError('exists', `A branch called ${name} already exists.`);
    const at = await mustCommit(top, from);
    if (andCheckout) {
      await git(top, ['checkout', '-b', name, at, '--'], { write: true, signal });
    } else {
      await git(top, ['branch', name, at], { write: true, signal });
    }
    return { name, hash: at };
  });
}

/** Rename a branch (the checked-out one too). → { name } */
export async function renameBranch({ dir, from, to, signal }) {
  const top = await topOf(dir);
  checkRefName(from, { what: 'branch' });
  checkRefName(to, { what: 'branch name' });
  return withRepoLock(top, async () => {
    if (!(await branchExists(top, from))) throw new GitError('not-found', `There is no branch ${from}.`, '', { what: 'branch', ref: from });
    if (await branchExists(top, to)) throw new GitError('exists', `A branch called ${to} already exists.`);
    await git(top, ['branch', '-m', from, to], { write: true, signal });
    return { name: to };
  });
}

/**
 * What deleting a branch loses. `remote`: the name of a remote, to delete the
 * branch there instead (`name` is then the branch's name on that remote).
 */
export async function previewDeleteBranch({ dir, name, remote = null }) {
  const top = await topOf(dir);
  checkRefName(name, { what: 'branch' });
  if (remote) checkRefName(remote, { what: 'remote' });
  const full = remote ? `refs/remotes/${remote}/${name}` : `refs/heads/${name}`;
  const hash = await resolveCommit(top, full);
  if (!hash) throw new GitError('not-found', remote ? `There is no branch ${remote}/${name}.` : `There is no branch ${name}.`, '', { what: 'branch', ref: remote ? `${remote}/${name}` : name });
  const commits = await onlyOn(top, full, hash);
  const label = remote ? `${remote}/${name}` : name;
  const current = (await git(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1] })).stdout.trim() || 'HEAD';
  // Nothing of its own: say where its commits stay, the current branch when it has them.
  const keptOn = !remote && !commits.length ? await keptElsewhere(top, hash, [full], current) : null;
  const words = remote ? ask('deleteRemoteBranch', { name, remote }) : ask('deleteBranch', { name, current, keptOn, commits: commits.length + (commits.more || 0) });
  return makePreview('delete-branch', { ...words, danger: commits.length > 0 || !!remote, commits, keptOn, facts: { full, hash, commits: commits.map((c) => c.hash) }, branch: label, hash });
}

/**
 * Delete a branch. Here: refused for the checked-out branch ('current-branch')
 * and one checked out in another worktree; a branch whose commits are all on
 * other refs goes without a token, one holding commits of its own needs the
 * preview's token ('confirm' carries the preview, with reason 'not-merged').
 * On a remote it always needs the token. → { deleted: name, hash }
 */
export async function deleteBranch({ dir, name, remote = null, token = null, signal, onProgress }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const preview = await previewDeleteBranch({ dir: top, name, remote });
    if (remote) {
      confirmed(preview, token);
      // Only what the question showed: the remote's branch where we last saw it, else remote-moved.
      await git(top, ['push', '--porcelain', `--force-with-lease=refs/heads/${name}:${preview.hash}`, remote, '--delete', `refs/heads/${name}`], { write: true, signal, onProgress, network: true });
      return { deleted: `${remote}/${name}`, hash: preview.hash };
    }
    const wts = await listWorktrees(top).catch(() => []);
    const here = wts.find((w) => w.current);
    if (here && here.branch === name) throw new GitError('current-branch');
    const other = wts.find((w) => !w.current && w.branch === name);
    if (other) throw new GitError('checked-out-elsewhere', '', '', { worktree: other.dir });
    // A token given is always checked; without one, only a branch holding commits of its own needs it.
    if (token) confirmed(preview, token);
    else if (preview.commits.length || preview.moreCommits) throw new GitError('confirm', '', '', { preview, reason: 'not-merged', commits: preview.commits });
    await git(top, ['branch', '-D', name], { write: true, signal });
    return { deleted: name, hash: preview.hash };
  });
}

/** Set a branch's upstream ('origin/main'), or clear it with null. → { branch, upstream } */
export async function setUpstream({ dir, branch, upstream }) {
  const top = await topOf(dir);
  checkRefName(branch, { what: 'branch' });
  return withRepoLock(top, async () => {
    if (!(await branchExists(top, branch))) throw new GitError('not-found', `There is no branch ${branch}.`, '', { what: 'branch', ref: branch });
    if (upstream === null || upstream === undefined || upstream === '') {
      await git(top, ['branch', '--unset-upstream', branch], { write: true, ok: [0, 1, 128] });
      return { branch, upstream: null };
    }
    checkRefName(upstream, { what: 'upstream' });
    await git(top, ['branch', `--set-upstream-to=${upstream}`, branch], { write: true });
    return { branch, upstream };
  });
}

// ─── Tags ───

/** Make a tag at `at` (HEAD when not given); annotated when there is a message. → { name, hash } */
export async function createTag({ dir, name, at = 'HEAD', message = '', signal }) {
  const top = await topOf(dir);
  checkRefName(name, { what: 'tag name' });
  return withRepoLock(top, async () => {
    const exists = await git(top, ['show-ref', '--verify', '--quiet', `refs/tags/${name}`], { ok: [0, 1] });
    if (exists.code === 0) throw new GitError('exists', `A tag called ${name} already exists.`);
    const hash = await mustCommit(top, at);
    if (message && String(message).trim()) await git(top, ['tag', '-a', '--cleanup=whitespace', '-F', '-', name, hash], { write: true, input: String(message), signal });
    else await git(top, ['tag', name, hash], { write: true, signal });
    return { name, hash };
  });
}

/** What deleting a tag loses (here, or on `remote`). */
export async function previewDeleteTag({ dir, name, remote = null }) {
  const top = await topOf(dir);
  checkRefName(name, { what: 'tag' });
  if (remote) checkRefName(remote, { what: 'remote' });
  const full = `refs/tags/${name}`;
  const hash = await resolveCommit(top, full);
  if (!hash && !remote) throw new GitError('not-found', `There is no tag ${name}.`, '', { what: 'tag', ref: name });
  const commits = hash ? await onlyOn(top, full, hash) : [];
  return makePreview('delete-tag', { ...ask('deleteTag', { name, remote }), danger: commits.length > 0 || !!remote, commits, facts: { full, hash, remote, commits: commits.map((c) => c.hash) }, tag: name, hash });
}

/**
 * Delete a tag here, or on `remote` (always with the preview's token there).
 * Here, a tag that is the only way to some commits needs the token too. → { deleted }
 */
export async function deleteTag({ dir, name, remote = null, token = null, signal, onProgress }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const preview = await previewDeleteTag({ dir: top, name, remote });
    if (remote || preview.commits.length || token) confirmed(preview, token);
    if (remote) {
      // The remote's tag only when it is the one we have (the one the question showed), else remote-moved.
      const ours = (await git(top, ['rev-parse', '--verify', '-q', `refs/tags/${name}`], { ok: [0, 1] })).stdout.trim();
      const lease = ours ? [`--force-with-lease=refs/tags/${name}:${ours}`] : [];
      try {
        await git(top, ['push', '--porcelain', ...lease, remote, '--delete', `refs/tags/${name}`], { write: true, signal, onProgress, network: true });
      } catch (e) {
        // git keeps no record of which tags a remote has, so "On origin too" is offered for every tag: one that was never there is no failure.
        const there = await git(top, ['ls-remote', '--tags', remote, `refs/tags/${name}`], { signal, network: true }).catch(() => null);
        if (!there || there.stdout.trim()) throw e;
      }
    }
    else await git(top, ['tag', '-d', name], { write: true, signal });
    return { deleted: name, remote };
  });
}

/** Push one tag to a remote. → { tag, remote } */
export async function pushTag({ dir, name, remote = 'origin', signal, onProgress }) {
  const top = await topOf(dir);
  checkRefName(name, { what: 'tag' });
  checkRefName(remote, { what: 'remote' });
  await git(top, ['push', '--porcelain', '--progress', remote, `refs/tags/${name}:refs/tags/${name}`], { write: true, signal, onProgress, network: true });
  return { tag: name, remote };
}

// ─── Checkout ───

/**
 * Check out:
 *   a local branch                → that branch
 *   a remote branch 'origin/x'    → a new local x tracking it (or the local x that already exists)
 *   a commit or a tag             → a detached HEAD there
 * Refused with 'checked-out-elsewhere' (and `worktree`) when the branch is
 * checked out in another worktree, and 'dirty' (with `files`) when changes
 * here are in the way. → { branch, head, detached, created }
 */
export async function checkout({ dir, ref, signal, changes = 'keep', guard = null }) {
  const top = await topOf(dir);
  checkRev(ref);
  if (!['keep', 'discard', 'stash'].includes(changes)) throw new GitError('bad-input', 'changes is keep, discard or stash.');
  return withRepoLock(top, async () => {
    // 1. Where to, and whether it can be done, before anything is changed (F3).
    const wts = await listWorktrees(top).catch(() => []);
    const elsewhere = (b) => wts.find((w) => !w.current && w.branch === b);
    let plan;
    const isLocal = !/^[0-9a-f]{40,64}$/.test(ref) && (await branchExists(top, ref));
    if (isLocal) plan = { branch: ref, target: `refs/heads/${ref}`, args: [ref], created: false };
    else {
      const remoteRef = await git(top, ['show-ref', '--verify', '--quiet', `refs/remotes/${ref}`], { ok: [0, 1] });
      if (remoteRef.code === 0) {
        const local = ref.slice(ref.indexOf('/') + 1);
        plan = (await branchExists(top, local))
          ? { branch: local, target: `refs/heads/${local}`, args: [local], created: false }
          : { branch: local, target: `refs/remotes/${ref}`, args: ['-b', local, '--track', `refs/remotes/${ref}`], created: true };
      } else {
        const hash = await mustCommit(top, ref);
        plan = { branch: null, target: hash, args: ['--detach', hash], created: false };
      }
    }
    if (plan.branch && !plan.created) {
      const w = elsewhere(plan.branch);
      if (w) throw new GitError('checked-out-elsewhere', '', '', { worktree: w.dir, branch: plan.branch });
    }
    if (changes !== 'keep') {
      // An untracked or ignored path in the target's way (the same name, a file where it needs a folder,
      // a folder where it has a file; without case where git ignores case) would go with checkout -f:
      // never lost unasked (F3, F184). Stashing keeps the untracked ones, never the ignored ones.
      const way = await untrackedInWay(top, plan.target, { signal });
      if (changes === 'discard' && way.files.length) throw new GitError('dirty', '', '', { files: way.files, untracked: true });
      if (changes === 'stash' && way.ignored.length) throw new GitError('dirty', '', '', { files: way.ignored, untracked: true, ignored: true });
    }
    // 2. The question again, inside the lock: the facts it showed must still hold.
    if (guard) await guard();
    // 3. Switch, discarding or stashing what is in the way, in one go.
    let stashed = false;
    if (changes === 'stash') {
      const r = await git(top, ['stash', 'push', '--include-untracked', '-m', `Before checking out ${ref}`], { write: true, signal });
      stashed = !/No local changes to save/i.test(r.stdout + r.stderr);
    }
    try {
      await git(top, ['checkout', ...(changes === 'discard' ? ['-f'] : []), ...plan.args, '--'], { write: true, signal });
    } catch (e) {
      // The checkout was refused after the stash: put the changes back as they were.
      if (stashed) await git(top, ['stash', 'pop', '--index'], { write: true }).catch(() => {});
      throw e;
    }
    const head = await resolveCommit(top, 'HEAD');
    return { branch: plan.branch, head, detached: !plan.branch, created: plan.created, stashed };
  }, 'checkout');
}
