/**
 * git/index.js — the git engine in one import. A library: no HTTP, no screens,
 * nothing about projects. Every function takes `dir`, an absolute path of a
 * working copy (a project's root, a repository in a sub-folder, a linked worktree).
 */
export { git, GitError, CODES, withRepoLock, repoPaths, gitVersion, gitAtLeast, scrub, checkRefName, checkHash, checkPath } from './run.js';
export { findRepos, invalidate, worktreeOf } from './discover.js';
export { listWorktrees } from './worktrees.js';
export { repoState, status, operation, currentOp, rev } from './state.js';
export { graph, refMap } from './graph.js';
export { layoutLanes } from './lanes.js';
export { branches, remoteBranches, remotes, tags, createBranch, renameBranch, previewDeleteBranch, deleteBranch, setUpstream, createTag, previewDeleteTag, deleteTag, pushTag, checkout } from './refs.js';
export { previewMerge, merge } from './merge.js';
export { previewRebase, rebase, cherryPick, revert, previewReset, reset, commit, continueOp, skipOp, previewAbort, abortOp } from './ops.js';
export { stashList, stashSave, stashShow, stashApply, stashPop, previewDropStash, stashDrop, stashBranch } from './stash.js';
export { fetch, pull, previewPush, push } from './remote.js';
export { conflicts, conflictFile, resolve, unresolve } from './conflicts.js';
export { showCommit, fileDiff, applyLines, stage, unstage, previewDiscard, discard, compare, fileHistory, blame } from './inspect.js';
export { runJob, jobOf, runningIn, cancel, onJob } from './jobs.js';
export { errorText, ask } from './words.js';
