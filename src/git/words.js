/**
 * git/words.js — every sentence git says to a person, in one place, as pure
 * functions: the errors (spec 4.1), the questions (4.2), the results and the
 * reasons an item is unavailable (4.3), and what an operation in progress is
 * called. Both clients show these as sent.
 *
 * Plain English, sentence case. Errors, results, reasons and titles have no
 * full stop at the end, even with two sentences ("Fetched. origin has 2 new
 * branches", as 4.1 and 4.3 write them); a question's body is a paragraph: a
 * sentence alone has no full stop, several each end with one (`sentences`). Counts are written with `plural`, names as
 * given (a branch's short name, a short hash), folders under the home folder
 * with ~.
 *
 * scripts/fixtures/git/words.json holds every row with an example (EXAMPLES),
 * written by scripts/gen-git-fixtures.mjs and checked by test-git-words.
 */
import { homedir } from 'node:os';

export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const isAre = (n) => (n === 1 ? 'is' : 'are');
const hasHave = (n) => (n === 1 ? 'has' : 'have');
const base = (p) => String(p || '').split('/').pop();
const quoteName = (s) => `"${String(s || '').replace(/"/g, "'")}"`;
const count = (x) => (Array.isArray(x) ? x.length : Number(x) || 0);

/** One sentence: no full stop. Several: each ends with one. */
export function sentences(list) {
  const L = list.filter(Boolean).map((s) => String(s).replace(/[.\s]+$/, ''));
  if (L.length <= 1) return L[0] || '';
  return L.map((s) => (/[?!]$/.test(s) ? s : s + '.')).join(' ');
}

/** A folder for a person: the home folder as ~. */
export function home(dir, h = homedir()) {
  const d = String(dir || '');
  if (!h) return d;
  const hh = h.replace(/[\\/]+$/, '');
  if (d === hh) return '~';
  if (d.startsWith(hh + '/') || d.startsWith(hh + '\\')) return '~' + d.slice(hh.length).replace(/\\/g, '/');
  return d;
}

/** What an operation is called in a sentence: "A merge is under way", "Abort the rebase?" */
export const OP_WORD = {
  merge: 'merge', rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'revert',
  am: 'series of patches', bisect: 'bisect', conflicts: 'stash',
};

// ─── 4.1 Errors ───

/**
 * The sentence for each code. `x` holds the error's own fields (files,
 * commits, worktree) and what the route knows (branch, upstream, name, kind).
 */
export const ERRORS = {
  'not-a-repo': () => 'Not a git repository',
  // A worktree whose .git names a repository that is not there any more (card cfe17c00207401d1).
  'main-gone': () => 'The repository this worktree belongs to is gone',
  'no-commits': () => 'This repository has no commits yet',
  dirty: (x = {}) => (count(x.files) ? `Your changes to ${plural(count(x.files), 'file')} are in the way` : 'Your changes are in the way'),
  conflict: (x = {}) => {
    const n = count(x.files);
    return n ? `${plural(n, 'file')} ${hasHave(n)} changes on both sides. Choose what to keep, then continue` : 'Files have changes on both sides. Choose what to keep, then continue';
  },
  'checked-out-elsewhere': (x = {}) => `${x.branch || 'That branch'} is checked out in another folder${x.worktree ? ': ' + home(x.worktree) : ''}`,
  'current-branch': (x = {}) => `${x.branch || x.name || 'That'} is the branch you are on. Check out another one first`,
  'not-merged': (x = {}) => `${x.name || x.branch || 'That branch'} has ${plural(count(x.commits) || 1, 'commit')} no other branch has`,
  'no-upstream': (x = {}) => `${x.branch || 'This branch'} does not follow a remote branch yet`,
  'no-remote': () => 'This repository has no remote',
  'non-fast-forward': (x = {}) => `${x.upstream || 'The remote branch'} has commits you do not have. Pull first`,
  diverged: (x = {}) => `${x.branch || 'Your branch'} and ${x.upstream || 'its remote branch'} both have new commits. Merge or rebase?`,
  'other-name': ({ branch, upstream } = {}) => `${branch || 'This branch'} follows ${upstream || 'a remote branch'}, which has another name. Nothing was pushed`,
  'remote-moved': (x = {}) => `${x.upstream || 'The remote branch'} changed since you were asked. Nothing was pushed`,
  rejected: () => 'The remote refused the push',
  auth: () => 'The remote did not accept this server\'s sign-in',
  network: () => 'The remote cannot be reached',
  busy: () => 'Another git operation is running here',
  locked: () => 'Another program is using this repository (index.lock). Try again in a moment',
  'in-progress': (x = {}) => {
    const k = x.kind || x.operation?.kind;
    if (k === 'conflicts') return 'A stash is being applied here. Continue or abort it first';
    return `A ${OP_WORD[k] || 'merge'} is under way here. Continue or abort it first`;
  },
  'nothing-in-progress': () => 'Nothing is under way here',
  unresolved: (x = {}) => {
    const n = count(x.files);
    return n ? `${plural(n, 'file')} still ${n === 1 ? 'needs' : 'need'} a choice` : 'Some files still need a choice';
  },
  markers: () => 'The text still has conflict markers',
  'nothing-staged': () => 'Nothing is staged',
  empty: (x = {}) => (x.branch ? `${x.branch} already has these changes` : 'Nothing changes: these changes are already here'),
  exists: (x = {}) => (x.name ? `A ${x.what || 'branch'} named ${x.name} is already there` : 'Something with that name is already there'),
  'bad-ref': () => 'That name will not work: spaces and ~ ^ : ? * [ \\ are not allowed',
  'bad-path': () => 'That file is not in this repository',
  // What is gone, in its own words (F147): a branch is not 'a commit', and a file staged
  // elsewhere while its question was open has changed, not vanished.
  'not-found': (x = {}) => ({
    conflict: 'That file is not in conflict any more',
    branch: x.ref ? `There is no branch ${x.ref} here` : 'That branch is not here any more',
    tag: x.ref ? `There is no tag ${x.ref} here` : 'That tag is not here any more',
    stash: 'That stash is not there any more',
    changes: 'Those changes are not there any more: they changed since you were asked. Check again',
    file: 'That file is not in the folder',
  }[x.what] || 'That commit is not here'),
  'no-identity': () => 'Git does not know who you are. Set user.name and user.email',
  hook: () => 'A hook of this repository stopped it',
  'need-parent': () => 'This is a merge commit. Choose which side to follow',
  stale: () => 'This changed since you were asked. Check it again',
  // A stash of one part where a file's staged and unstaged changes cannot be parted (card 60a28b402c67eb2b): the
  // same lines, lines side by side, a binary changed on both sides, a new file edited, a deletion made again (F112).
  overlap: (x = {}) => {
    const n = count(x.files);
    return n === 1 && typeof x.files[0] === 'string' ? `${x.files[0]} has staged and unstaged changes too close together to stash apart`
      : `${plural(n || 2, 'file')} ${hasHave(n || 2)} staged and unstaged changes too close together to stash apart`;
  },
  // A stash of one part made and stored, then the index or the folder could not be written: nothing is lost.
  'stash-kept': (x = {}) => {
    const why = { locked: 'another program is using this repository (index.lock)', held: 'a file is open in another program', 'disk-full': 'the disk is full', cancelled: 'it was stopped', timeout: 'git took too long' }[x.cause] || '';
    // Pop or Apply of a staged part stopped half way (F110): the stash is kept, not dropped.
    if (x.act === 'apply') {
      return x.part === 'index' ? `The stash could not be put back${why ? ': ' + why : ''}. Nothing changed, and the stash is still in the list`
        : `The staged files are back, but not all of the files in the folder could be written${why ? ': ' + why : ''}. The stash is still in the list, so nothing is lost`;
    }
    return `The stash was made, but ${x.part === 'index' ? 'the staged files' : 'the files'} could not be put back${why ? ': ' + why : ''}. Nothing is lost: the changes are in the stash and still here too`;
  },
  cancelled: () => 'Cancelled',
  timeout: () => 'Git took too long and was stopped',
  unsupported: () => 'This needs a newer git on the server',
  git: () => 'Git could not do it',
  // Codes of this server beyond the spec's table.
  confirm: () => 'This loses work. Ask first',
  'bad-input': () => 'That request is not complete',
  'too-large': () => 'It is too large to show here',
};

export function errorText(code, x) {
  const f = ERRORS[code] || ERRORS.git;
  return f(x || {});
}

// ─── 4.2 Questions ───

/**
 * Each question's title, body and button (`confirm`), from the facts a preview
 * has. The client adds the lists (files, commits) under the body, and Cancel.
 */
export const ASK = {
  /** files: [{ file, status, partly }] */
  discard: ({ files = [] }) => {
    const n = files.length;
    const fresh = files.filter((f) => f.status === 'untracked' || f.status === 'added' && !f.partly).length;
    if (n === 1) {
      const f = files[0];
      return {
        title: `Discard your changes to ${base(f.file)}?`,
        body: sentences(['This cannot be undone', f.partly && 'What is staged stays', (f.status === 'untracked') && 'The file is new, so it is deleted']),
        confirm: 'Discard',
      };
    }
    return {
      title: `Discard your changes to ${plural(n, 'file')}?`,
      body: sentences([fresh && `${fresh} of them ${fresh === 1 ? 'is new and is' : 'are new and are'} deleted`, 'This cannot be undone']),
      confirm: 'Discard',
    };
  },
  discardLines: ({ lines = 0, file = '' }) => ({ title: `Discard ${plural(lines, 'line')} of ${base(file)}?`, body: 'This cannot be undone', confirm: 'Discard' }),
  checkoutDiscard: ({ ref, files = 0 }) => ({ title: `Check out ${ref} and discard your changes?`, body: `Your changes to ${plural(count(files), 'file')} are lost`, confirm: 'Discard and check out' }),
  checkoutCommit: ({ short }) => ({ title: `Check out ${short} without a branch?`, body: sentences(['New commits here belong to no branch', 'Make a branch first if you mean to keep working']), confirm: 'Check out' }),
  /** commits (on no branch), short, files (changes discarded with them, F4) */
  leaveCommits: ({ commits = 0, short, files = 0 }) => {
    const one = count(commits) === 1; const f = count(files);
    return {
      title: `Leave ${plural(count(commits), 'commit')} behind?`,
      body: sentences([one ? 'No branch has it' : 'No branch has them', `Make a branch at ${short} to keep ${one ? 'it' : 'them'}`, f && `Your changes to ${plural(f, 'file')} are lost too`]),
      confirm: f ? 'Discard and leave them' : one ? 'Leave it' : 'Leave them',
    };
  },
  /** mode, branch, short, commits (leaving), files (lost, hard only) */
  reset: ({ mode, branch, short, commits = 0, files = 0 }) => {
    const b = branch || 'HEAD'; const c = count(commits); const f = count(files);
    if (mode === 'hard') {
      const body = c && f ? `${plural(c, 'commit')} leave${c === 1 ? 's' : ''} ${b} and your changes to ${plural(f, 'file')} are lost`
        : c ? `${plural(c, 'commit')} leave${c === 1 ? 's' : ''} ${b}`
          : f ? `Your changes to ${plural(f, 'file')} are lost` : `${b} moves to ${short}. Nothing is lost`;
      return { title: `Reset ${b} to ${short}?`, body: sentences([body]), confirm: 'Reset and discard' };
    }
    const its = c === 1 ? 'Its' : 'Their';
    const kept = mode === 'soft' ? `${its} changes stay staged` : `${its} changes stay in your files`;
    return {
      title: `Reset ${b} to ${short}?`,
      body: c ? sentences([`${plural(c, 'commit')} leave${c === 1 ? 's' : ''} ${b}`, kept]) : sentences([`${b} moves to ${short}`, 'Your files stay as they are']),
      confirm: 'Reset',
    };
  },
  /**
   * name, current (the branch checked out), commits (only on this one), keptOn (a ref that has them when current does not),
   * remote, remoteName (the branch there, when it is called something else: the one this branch follows)
   */
  deleteBranch: ({ name, current, commits = 0, remote, remoteName = null, keptOn = null }) => {
    const c = count(commits);
    const body = c ? `${plural(c, 'commit')} ${isAre(c)} only on this branch` : keptOn ? `Its commits stay on ${keptOn}` : `Its commits are in ${current || 'other branches'}`;
    // The two are not one name: which one goes on the remote is said, in the title and again under it.
    if (remote && remoteName && remoteName !== name) return { title: `Delete ${name} here and ${remoteName} on ${remote}?`, body: sentences([body, `Everyone who uses ${remote} loses ${remoteName}, the branch it follows`]), confirm: 'Delete both' };
    return remote
      ? { title: `Delete ${name} here and on ${remote}?`, body, confirm: 'Delete both' }
      : { title: `Delete ${name}?`, body, confirm: 'Delete' };
  },
  /** name (the branch on the remote, without the remote), remote */
  deleteRemoteBranch: ({ name, remote }) => ({ title: `Delete ${name} on ${remote}?`, body: sentences([`Everyone who uses ${remote} loses it`, 'Your own copies stay']), confirm: `Delete on ${remote}` }),
  deleteTag: ({ name, remote }) => ({ title: `Delete the tag ${name}?`, body: remote ? `It goes from ${remote} too` : 'The commit it marks stays', confirm: 'Delete' }),
  dropStash: ({ message, files = 0 }) => ({ title: 'Drop this stash?', body: sentences([`${quoteName(message || 'A stash')}, ${plural(count(files), 'file')}`, 'This cannot be undone']), confirm: 'Drop' }),
  /** branch, onto, commits, pushed (how many are on the remote), remote, checkout (another branch than the one you are on) */
  rebase: ({ branch, onto, commits = 0, pushed = 0, remote = 'origin', checkout = false }) => {
    const c = count(commits); const p = count(pushed);
    const on = p ? (p === c ? (c === 1 ? `It is on ${remote} already` : `All of them are on ${remote} already`) : `${p} of them ${isAre(p)} on ${remote} already`) : null;
    return {
      title: `Rebase ${branch} onto ${onto}?`,
      body: sentences([c ? `${plural(c, 'commit')} ${isAre(c)} written again on top of ${onto}` : `${branch} already has everything ${onto} has`, on && `${on}, so the next push has to be forced`, checkout && `${branch} is checked out first`]),
      confirm: 'Rebase',
    };
  },
  amendPushed: ({ remote = 'origin' }) => ({ title: `Amend a commit that is on ${remote}?`, body: 'The next push has to be forced', confirm: 'Amend' }),
  /** upstream (origin/dev), remote, commits (on the remote, lost) */
  forcePush: ({ upstream, remote = 'origin', commits = 0 }) => {
    const c = count(commits);
    return {
      title: `Overwrite ${upstream} with yours?`,
      body: c ? `${plural(c, 'commit')} on ${remote} ${isAre(c)} not in your branch and ${isAre(c)} lost for everyone` : `Nothing on ${remote} is lost`,
      confirm: 'Force push',
    };
  },
  /** act (cherry-pick or revert), was (the branch it was asked on), now (the one checked out; null: none), commits, short */
  movedBranch: ({ act, was, now, commits = 1, short }) => {
    const here = now || 'a commit without a branch';
    const what = act === 'revert' ? `Revert ${short}` : count(commits) === 1 && short ? `Cherry-pick ${short}` : `Cherry-pick ${plural(count(commits), 'commit')}`;
    return { title: `${what} on ${now || 'no branch'}?`, body: sentences([`You asked on ${was || 'a commit without a branch'}, and ${here} is checked out now`]), confirm: act === 'revert' ? 'Revert' : 'Cherry-pick' };
  },
  skip: ({ subject, own = 0 }) => ({ title: `Leave out ${quoteName(subject || 'this commit')}?`, body: own ? `Its changes are not carried over, and your own changes to ${plural(own, 'other file')} go back to the last commit as well` : 'Its changes are not carried over', confirm: 'Skip it' }),
  /** kind (an operation's kind), resolved (files already resolved) */
  /** kind, resolved (files resolved, undone), files (for a stash: the files its changes leave), known (false: the server lost what the apply changed) */
  abort: ({ kind, resolved = 0, files = null, known = true }) => {
    const r = count(resolved);
    const undone = r ? (r === 1 ? 'The file you resolved is undone' : `The ${r} files you resolved are undone`) : null;
    if (kind === 'conflicts') {
      // Only the stash's own files go back (F7, F134, F151): say so, and that the person's own work stays.
      const f = files === null ? null : count(files);
      const what = f === null ? 'The stash\'s changes leave your files'
        : !known ? `${f === 1 ? 'The file' : `The ${f} files`} still in conflict go back to the last commit`
          : `The stash's changes leave ${plural(f, 'file')}`;
      return { title: 'Stop applying the stash?', body: sentences([what, 'Your own changes stay', 'The stash stays in the list', undone]), confirm: 'Abort' };
    }
    return { title: `Abort the ${OP_WORD[kind] || 'merge'}?`, body: sentences(['Everything returns to how it was before', undone]), confirm: 'Abort' };
  },
  // Forms: what is shown before the person chooses (no loss to ask about).
  merge: ({ source, target, commits = 0, files = 0, state, conflicts = null, exact = true, checkout = false }) => {
    const k = Array.isArray(conflicts) ? conflicts.length : 0;
    return {
      title: `Merge ${source} into ${target}`,
      body: state === 'up-to-date' ? `${target} already has these changes` : sentences([`${plural(count(commits), 'commit')}, ${plural(count(files), 'file')}`, checkout && `${target} is checked out first`]),
      note: conflicts === null ? 'Whether it conflicts is not known: this needs a newer git on the server'
        : k ? `${plural(k, 'file')} ${exact ? 'will conflict' : `changed on both sides and may conflict`}` : '',
      confirm: 'Merge',
    };
  },
  push: ({ branch, remote, dst, commits = 0, state }) => ({
    title: `Push ${branch} to ${remote}?`,
    body: state === 'up-to-date' ? `${remote}/${dst} already has it` : state === 'new' ? `${dst} is new on ${remote}` : `${plural(count(commits), 'commit')} go${count(commits) === 1 ? 'es' : ''} to ${remote}/${dst}`,
    confirm: 'Push',
  }),
};

export function ask(key, facts) {
  const f = ASK[key];
  const out = f ? f(facts || {}) : { title: 'Are you sure?', body: '', confirm: 'Continue' };
  return { note: '', ...out };
}

// ─── 4.3 Results ───

/** op.said for each act, from what the act answered (and the route's facts). */
export const SAID = {
  checkout: ({ branch, short, detached }) => (detached ? `Checked out ${short}` : `Checked out ${branch}`),
  'branch-create': ({ name, checkout }) => (checkout ? `Made ${name} and checked it out` : `Made the branch ${name}`),
  'branch-rename': ({ name, to, upstream }) => (upstream ? `Renamed ${name} to ${to}. ${upstream} keeps its name` : `Renamed ${name} to ${to}`),
  'branch-delete': ({ name, short, remote, remoteName }) => `Deleted ${name}${!remote ? '' : remoteName && remoteName !== name ? ` here and ${remoteName} on ${remote}` : ` here and on ${remote}`} (it was at ${short})`,
  'remote-branch-delete': ({ name }) => `Deleted ${name}`,
  upstream: ({ branch, upstream }) => (upstream ? `${branch} now follows ${upstream}` : `${branch} no longer follows a remote branch`),
  merge: ({ outcome, source, target }) => (outcome === 'up-to-date' ? `${target} is already up to date`
    : outcome === 'squashed' ? `The changes of ${source} are staged. Commit them when ready`
      : `Merged ${source} into ${target}`),
  rebase: ({ outcome, commits = 0, onto, branch }) => (outcome === 'up-to-date' ? `${branch} is already up to date` : `Rebased ${plural(count(commits), 'commit')} onto ${onto}`),
  'cherry-pick': ({ commits = 0 }) => `Picked ${plural(count(commits), 'commit')}`,
  revert: ({ short }) => `Reverted ${short}`,
  reset: ({ branch, short }) => `Reset ${branch || 'HEAD'} to ${short}`,
  'tag-create': ({ name, pushed, remote }) => (pushed ? `Made the tag ${name} and pushed it to ${remote}` : `Made the tag ${name}`),
  'tag-delete': ({ name, remote }) => `Deleted the tag ${name}${remote ? ` here and on ${remote}` : ''}`,
  'tag-push': ({ name, remote }) => `Pushed the tag ${name} to ${remote}`,
  // A part (card 60a28b402c67eb2b): one file by its name, else how many of that part.
  'stash-save': ({ files = 0, what, name }) => (name ? `Stashed ${name}` : `Stashed ${plural(count(files), what === 'staged' ? 'staged file' : what === 'unstaged' ? 'unstaged file' : 'file')}`),
  'stash-apply': () => 'Applied the stash',
  'stash-pop': () => 'Applied the stash and dropped it',
  'stash-drop': () => 'Dropped the stash',
  'stash-branch': ({ name }) => `Made ${name} from the stash`,
  fetch: ({ remote, branches = 0, commits = 0, moved = 0 }) => {
    const L = [count(branches) && plural(count(branches), 'new branch', 'new branches'), count(commits) && plural(count(commits), 'new commit')].filter(Boolean);
    return L.length ? `Fetched. ${remote || 'The remote'} has ${L.join(' and ')}` : count(moved) ? `Fetched. ${remote || 'The remote'}'s branches changed` : 'Fetched. Nothing new';
  },
  pull: ({ outcome, commits = 0, branch }) => (outcome === 'up-to-date' ? `${branch} is already up to date` : `Pulled ${plural(count(commits), 'commit')}`),
  push: ({ outcome, commits = 0, upstream, forced }) => (outcome === 'up-to-date' ? `${upstream} already has it`
    : forced ? `Overwrote ${upstream} with yours` : `Pushed ${plural(count(commits), 'commit')} to ${upstream}`),
  commit: ({ short }) => `Committed ${short}`,
  amend: ({ short }) => `Amended ${short}`,
  lines: ({ to, lines = 0 }) => `${{ stage: 'Staged', unstage: 'Unstaged', discard: 'Discarded' }[to] || 'Changed'} ${plural(count(lines), 'line')}`,
  discard: ({ files = [] }) => (count(files) === 1 && Array.isArray(files) ? `Discarded your changes to ${base(files[0])}` : `Discarded your changes to ${plural(count(files), 'file')}`),
  resolve: ({ file, left = 0 }) => (count(left) ? `Resolved ${base(file)}. ${plural(count(left), 'file')} still ${count(left) === 1 ? 'needs' : 'need'} a choice` : `Resolved ${base(file)}`),
  unresolve: ({ file }) => `${base(file)} is in conflict again`,
  continue: ({ kind, done }) => (kind === 'conflicts' ? 'Finished applying the stash'
    : done ? `Finished the ${OP_WORD[kind] || 'operation'}` : `Carried on with the ${OP_WORD[kind] || 'operation'}`),
  skip: ({ subject }) => `Left out ${quoteName(subject || 'the commit')}`,
  abort: ({ kind }) => (kind === 'conflicts' ? 'Stopped applying the stash' : `Aborted the ${OP_WORD[kind] || 'operation'}`),
};

export function said(act, facts) {
  const f = SAID[act];
  return f ? f(facts || {}) : 'Done';
}

/** Why a menu item is unavailable, kept under it. */
export const REASONS = {
  'current-branch': () => 'This is the branch you are on',
  'checked-out-elsewhere': ({ worktree }) => `Checked out in ${home(worktree)}`,
  'in-progress': ({ kind }) => (kind === 'conflicts' ? 'Finish applying the stash first' : `Finish the ${OP_WORD[kind] || 'merge'} first`),
  'no-remote': () => 'No remote',
  'need-parent': () => 'A merge commit needs a side',
  unsupported: () => 'Not supported by this server',
};

export function reason(code, facts) {
  const f = REASONS[code];
  return f ? f(facts || {}) : '';
}

// ─── What is under way ───

/**
 * The `doing` of a repository: what is under way, in words, or null.
 * op: state.js's operation. names: { branch, short(hash) → subject } where known.
 */
export function doing(op, { branch = null, subjectOf = null, ontoName = null } = {}) {
  if (!op || op.kind === 'bisect') return null;
  const s = (h) => (h ? String(h).slice(0, 7) : '');
  const what = (h) => (h ? (subjectOf && subjectOf(h) ? `${s(h)} ${quoteName(subjectOf(h))}` : s(h)) : 'a commit');
  switch (op.kind) {
    case 'merge': return { kind: 'merge', step: 0, of: 0, label: `Merging ${op.source || s(op.current) || 'a branch'} into ${branch || 'HEAD'}`, canSkip: false };
    case 'rebase': return { kind: 'rebase', step: op.step || 0, of: op.total || 0, label: `Rebasing ${op.headName || branch || 'HEAD'} onto ${ontoName || s(op.onto)}`, canSkip: true };
    case 'cherry-pick': return { kind: 'cherry-pick', step: op.step || 0, of: (op.step || 0) + (op.left || 0), label: `Picking ${what(op.current)}`, canSkip: true };
    case 'revert': return { kind: 'revert', step: 0, of: op.left || 0, label: `Reverting ${what(op.current)}`, canSkip: true };
    case 'am': return { kind: 'am', step: op.step || 0, of: op.total || 0, label: 'Applying a series of patches', canSkip: true };
    case 'conflicts': return { kind: 'conflicts', step: 0, of: 0, label: 'Applying a stash', canSkip: false };
    default: return null;
  }
}

// ─── A file's diff: the note ───

export const NOTES = {
  binary: () => 'A binary file: there are no lines to show',
  eol: ({ from, to }) => `Only the line endings changed: ${from} to ${to}`,
  mode: ({ from, to }) => `Only its mode changed: ${from} to ${to}`,
  renamed: ({ from }) => `Renamed from ${from}, with no other change`,
  submodule: ({ from, to }) => (from && to ? `Its commit moved from ${from} to ${to}` : to ? `It is now at ${to}` : 'Its commit moved'),
  truncated: () => 'It is too long to show all of it',
};

export function note(key, facts) {
  const f = NOTES[key];
  return f ? f(facts || {}) : '';
}

// ─── Titles of running operations ───

export const TITLES = {
  'branch-create': ({ name }) => `Making the branch ${name}`,
  'branch-rename': ({ name, to }) => `Renaming ${name} to ${to}`,
  'branch-delete': ({ name }) => `Deleting ${name}`,
  upstream: ({ branch }) => `Setting what ${branch} follows`,
  'tag-create': ({ name }) => `Making the tag ${name}`,
  'tag-delete': ({ name }) => `Deleting the tag ${name}`,
  'stash-save': () => 'Stashing your changes',
  'stash-apply': () => 'Applying the stash',
  'stash-pop': () => 'Applying the stash',
  'stash-drop': () => 'Dropping the stash',
  'stash-branch': ({ name }) => `Making ${name} from the stash`,
  commit: () => 'Committing',
  amend: () => 'Amending the last commit',
  lines: ({ to }) => ({ stage: 'Staging lines', unstage: 'Unstaging lines', discard: 'Discarding lines' }[to] || 'Changing lines'),
  discard: () => 'Discarding your changes',
  resolve: ({ file }) => `Resolving ${base(file)}`,
  unresolve: ({ file }) => `Putting the conflict in ${base(file)} back`,
  continue: () => 'Continuing',
  skip: () => 'Skipping a commit',
  abort: () => 'Aborting',
  fetch: ({ remote }) => `Fetching ${remote || 'every remote'}`,
  pull: ({ branch }) => `Pulling into ${branch || 'HEAD'}`,
  push: ({ branch, remote }) => `Pushing ${branch} to ${remote || 'the remote'}`,
  'tag-push': ({ name, remote }) => `Pushing the tag ${name} to ${remote || 'the remote'}`,
  'remote-branch-delete': ({ name }) => `Deleting ${name}`,
  checkout: ({ ref }) => `Checking out ${ref}`,
  merge: ({ source, target }) => `Merging ${source} into ${target || 'HEAD'}`,
  rebase: ({ branch, onto }) => `Rebasing ${branch || 'HEAD'} onto ${onto}`,
  'cherry-pick': ({ commits = 0 }) => `Picking ${plural(count(commits), 'commit')}`,
  revert: ({ short }) => `Reverting ${short}`,
  reset: ({ branch, short }) => `Resetting ${branch || 'HEAD'} to ${short}`,
};

export function title(act, facts) {
  const f = TITLES[act];
  if (f) return f(facts || {});
  return act.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

// ─── Examples: every row, for words.json and test-git-words ───

export const EXAMPLES = {
  errors: {
    'not-a-repo': {}, 'main-gone': {}, 'no-commits': {},
    dirty: { files: ['a.js', 'b.js', 'c.js'] },
    conflict: { files: ['a.js', 'b.js'] },
    'checked-out-elsewhere': { branch: 'fix/login', worktree: '~/wt/fix' },
    'current-branch': { branch: 'dev' },
    'not-merged': { name: 'feature/x', commits: 3 },
    'no-upstream': { branch: 'dev' },
    'no-remote': {},
    'non-fast-forward': { upstream: 'origin/dev' },
    diverged: { branch: 'dev', upstream: 'origin/dev' },
    'remote-moved': { upstream: 'origin/dev' },
    'other-name': { branch: 'feature', upstream: 'origin/main' },
    rejected: {}, auth: {}, network: {}, busy: {}, locked: {},
    'in-progress': { kind: 'merge' },
    'nothing-in-progress': {},
    unresolved: { files: ['a.js', 'b.js'] },
    markers: {}, 'nothing-staged': {},
    empty: { branch: 'dev' },
    exists: { name: 'feature/x', what: 'branch' },
    'bad-ref': {}, 'bad-path': {}, 'not-found': {}, 'no-identity': {}, hook: {}, 'need-parent': {},
    stale: {}, cancelled: {}, timeout: {}, unsupported: {}, git: {},
    overlap: { files: ['src/a.js', 'src/b.js'] },
    'stash-kept': { part: 'index', cause: 'locked' },
    confirm: {}, 'bad-input': {}, 'too-large': {},
  },
  questions: {
    discard: { files: [{ file: 'src/a.js', status: 'modified' }] },
    'discard-partly': ['discard', { files: [{ file: 'src/a.js', status: 'modified', partly: true }] }],
    'discard-new': ['discard', { files: [{ file: 'src/a.js', status: 'untracked' }] }],
    'discard-several': ['discard', { files: [{ file: 'a', status: 'untracked' }, { file: 'b', status: 'untracked' }, { file: 'c', status: 'modified' }, { file: 'd', status: 'modified' }, { file: 'e', status: 'modified' }] }],
    discardLines: { lines: 3, file: 'src/a.js' },
    checkoutDiscard: { ref: 'dev', files: 3 },
    checkoutCommit: { short: '3f2a1c9' },
    leaveCommits: { commits: 2, short: '3f2a1c9' },
    'leaveCommits-one': ['leaveCommits', { commits: 1, short: '3f2a1c9' }],
    'leaveCommits-discard': ['leaveCommits', { commits: 2, short: '3f2a1c9', files: 3 }],
    reset: { mode: 'mixed', branch: 'dev', short: '3f2a1c9', commits: 2 },
    'reset-hard': ['reset', { mode: 'hard', branch: 'dev', short: '3f2a1c9', commits: 2, files: 3 }],
    deleteBranch: { name: 'feature/x', current: 'dev', commits: 0 },
    'deleteBranch-not-merged': ['deleteBranch', { name: 'feature/x', current: 'dev', commits: 3 }],
    'deleteBranch-kept': ['deleteBranch', { name: 'feature/x', current: 'dev', commits: 0, keptOn: 'origin/feature/x' }],
    'deleteBranch-remote': ['deleteBranch', { name: 'feature/x', current: 'dev', commits: 0, remote: 'origin' }],
    'deleteBranch-remote-other': ['deleteBranch', { name: 'feature/x', current: 'main', commits: 0, remote: 'origin', remoteName: 'dev' }],
    movedBranch: { act: 'cherry-pick', was: 'dev', now: 'main', commits: 2 },
    'movedBranch-revert': ['movedBranch', { act: 'revert', was: 'dev', now: null, short: '3f2a1c9' }],
    deleteRemoteBranch: { name: 'feature/x', remote: 'origin' },
    deleteTag: { name: 'v1.2' },
    'deleteTag-remote': ['deleteTag', { name: 'v1.2', remote: 'origin' }],
    dropStash: { message: 'Before the rewrite', files: 4 },
    rebase: { branch: 'feature/x', onto: 'dev', commits: 5 },
    'rebase-pushed': ['rebase', { branch: 'feature/x', onto: 'dev', commits: 5, pushed: 3, remote: 'origin' }],
    amendPushed: { remote: 'origin' },
    forcePush: { upstream: 'origin/dev', remote: 'origin', commits: 2 },
    'forcePush-none': ['forcePush', { upstream: 'origin/dev', remote: 'origin', commits: 0 }],
    skip: { subject: 'Fix the header' },
    abort: { kind: 'merge' },
    'abort-resolved': ['abort', { kind: 'merge', resolved: 2 }],
    'abort-stash': ['abort', { kind: 'conflicts', resolved: 1, files: 2 }],
    'abort-stash-unknown': ['abort', { kind: 'conflicts', resolved: 0, files: 1, known: false }],
    merge: { source: 'feature/x', target: 'dev', commits: 4, files: 12, state: 'merge', conflicts: ['src/b.js'] },
    push: { branch: 'dev', remote: 'origin', dst: 'dev', commits: 2, state: 'fast-forward' },
  },
  results: {
    checkout: { branch: 'dev' },
    'branch-create': { name: 'feature/y' },
    'branch-rename': { name: 'feature/x', to: 'feature/y', upstream: 'origin/feature/x' },
    'branch-delete': { name: 'feature/x', short: '3f2a1c9' },
    'remote-branch-delete': { name: 'origin/feature/x' },
    upstream: { branch: 'dev', upstream: 'origin/dev' },
    merge: { outcome: 'merged', source: 'feature/x', target: 'dev' },
    'merge-up-to-date': ['merge', { outcome: 'up-to-date', source: 'feature/x', target: 'dev' }],
    rebase: { outcome: 'rebased', commits: 5, onto: 'dev', branch: 'feature/x' },
    'cherry-pick': { commits: 2 },
    revert: { short: '3f2a1c9' },
    reset: { branch: 'dev', short: '3f2a1c9' },
    'tag-create': { name: 'v1.2' },
    'tag-delete': { name: 'v1.2' },
    'tag-push': { name: 'v1.2', remote: 'origin' },
    'stash-save': { files: 4 },
    'stash-save-staged': ['stash-save', { files: 3, what: 'staged' }],
    'stash-save-unstaged': ['stash-save', { files: 2, what: 'unstaged' }],
    'stash-save-file': ['stash-save', { files: 1, what: 'staged', name: 'src/login.js' }],
    'stash-apply': {}, 'stash-pop': {}, 'stash-drop': {},
    'stash-branch': { name: 'from-stash' },
    fetch: { remote: 'origin', branches: 2 },
    pull: { outcome: 'fast-forward', commits: 3, branch: 'dev' },
    push: { outcome: 'pushed', commits: 2, upstream: 'origin/dev' },
    commit: { short: '3f2a1c9' },
    amend: { short: '3f2a1c9' },
    lines: { to: 'stage', lines: 3 },
    discard: { files: ['src/a.js'] },
    resolve: { file: 'src/a.js', left: 1 },
    unresolve: { file: 'src/a.js' },
    continue: { kind: 'rebase', done: true },
    'continue-stash': ['continue', { kind: 'conflicts', done: true }],
    skip: { subject: 'Fix the header' },
    abort: { kind: 'merge' },
  },
  reasons: {
    'current-branch': {},
    'checked-out-elsewhere': { worktree: '~/wt/fix' },
    'in-progress': { kind: 'merge' },
    'no-remote': {},
    'need-parent': {},
    unsupported: {},
  },
  doing: {
    merge: { kind: 'merge', source: 'feature/clash' },
    rebase: { kind: 'rebase', step: 2, total: 5, headName: 'feature/x', onto: 'dev' },
    'cherry-pick': { kind: 'cherry-pick', current: '84a5168aa', step: 1, left: 1 },
    revert: { kind: 'revert', current: '84a5168aa', left: 0 },
    conflicts: { kind: 'conflicts' },
  },
  notes: {
    binary: {}, eol: { from: 'LF', to: 'CRLF' }, mode: { from: '100644', to: '100755' },
    renamed: { from: 'docs/old name.md' }, submodule: { from: '9f3c1a2', to: 'c062048' }, truncated: {},
  },
};

/** Every row with its example and its words: the content of words.json. */
export function allWords() {
  const pick = (v, key) => (Array.isArray(v) ? v : [key, v]);
  const out = { errors: {}, questions: {}, results: {}, reasons: {}, doing: {}, notes: {} };
  for (const [k, x] of Object.entries(EXAMPLES.errors)) out.errors[k] = { example: x, error: errorText(k, x) };
  for (const [k, v] of Object.entries(EXAMPLES.questions)) { const [key, x] = pick(v, k); out.questions[k] = { ask: key, example: x, ...ask(key, x) }; }
  for (const [k, v] of Object.entries(EXAMPLES.results)) { const [key, x] = pick(v, k); out.results[k] = { act: key, example: x, said: said(key, x) }; }
  for (const [k, x] of Object.entries(EXAMPLES.reasons)) out.reasons[k] = { example: x, reason: reason(k, x) };
  for (const [k, x] of Object.entries(EXAMPLES.doing)) out.doing[k] = { example: x, doing: doing(x, { branch: 'dev', ontoName: x.onto, subjectOf: (h) => (h ? 'Add the login form' : '') }) };
  for (const [k, x] of Object.entries(EXAMPLES.notes)) out.notes[k] = { example: x, note: note(k, x) };
  return out;
}
