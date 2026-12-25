# Phase 7b: the git engine as built

Every export of `src/git/` with its JSON shape, by its builder. `docs/build/redesign-7b.md` is the spec and wins where the two differ.

## As built (PC builder 1, 22 Dec)

Built to this contract with the Director's mid-step changes from the spec (lanes on the server, `jobs.js`, `words.js`, the preview shape, the diff in parts, sides `a` and `b`, the new codes). `src/git/index.js` exports everything below. Tested on git 2.53 and 2.25.1 (Ubuntu 20.04 in a container): `scripts/test-git-lanes.mjs`, `test-git-read.mjs`, `test-git-ops.mjs`, `test-git-remote.mjs`, `test-git-lines.mjs`, all in `npm run check`.

**Every losing act** takes `token`. Without it: `GitError { code: 'confirm', preview }`. With a token that is not the preview's any more: `{ code: 'stale', preview }` (the new one). A preview, whatever the act:

```
{ act, title, body, note, confirm, danger, token,
  files: [≤20], moreFiles, commits: [≤20 { hash, short, subject, author, date }], moreCommits, conflicts: [paths],
  ...fields of that act }
```

Acts: `reset`, `discard`, `delete-branch` (also on a remote), `delete-tag` (also on a remote), `drop-stash`, `abort`, `push` (a lease), and `merge` and `rebase` (danger false unless commits are published; they need no token). Errors are `{ code, message, detail, ...extra }` (`toJSON()`); `detail` and progress lines have `user:token@` scrubbed. Codes: `words.js` `ERRORS` (all of the spec's list, plus `not-a-repo`, `no-commits`, `dirty` +files, `conflict` +files +operation, `checked-out-elsewhere` +worktree, `not-merged`, `no-upstream`, `non-fast-forward` +preview, `auth`, `busy`, `in-progress`, `cancelled`, `bad-ref`, `bad-path`, `bad-input`, `stale`, `too-large`).

| Export | Answer |
| --- | --- |
| `git(dir, args, { signal, timeout, input, maxBuffer, truncate, onProgress, write, ok, env })` | `{ stdout, stderr, code, truncated }`. Unix: its own process group, so a cancel stops ssh and helpers too; Windows: `taskkill /T`. A cancelled write clears an `index.lock` it left. |
| `withRepoLock(dir, fn)` | queued per common git dir, in call order |
| `findRepos(root, { depth=4, limit=50, skip, signal, fresh })` | `{ repos: [{ path, dir, name, kind: 'root'\|'nested'\|'submodule', above, linkedTo, worktrees: [{ dir, branch, head, detached, locked, prunable, current, main, bare }] }], truncated }`; cached 60 s, `invalidate(root)`; `worktreeOf(dir, path)` → a worktree entry or null |
| `listWorktrees(dir)` | `[{ dir, branch, head, detached, bare, locked, prunable, current, main }]` |
| `repoState(dir)` | `{ dir, gitDir, commonDir, branch, detached, head, short, empty, upstream, upstreamGone, ahead, behind, operation, counts: { staged, unstaged, untracked, conflicted }, stashes, linkedTo, superproject }`; `operation`: null or `{ kind: 'merge'\|'rebase'\|'cherry-pick'\|'revert'\|'am'\|'bisect'\|'conflicts', step?, total?, onto?, headName?, current?, source?, left? }` (`conflicts`: unmerged files with no operation, a stash apply that stopped) |
| `status(dir, { maxRows=5000 })` | `{ staged, unstaged: [{ path, oldPath?, status, add, del, binary, submodule? }], untracked: [{ path, status: 'untracked', add, del: 0, binary }], conflicted: [{ path, status: 'unmerged', kind }], more }` |
| `rev(dir)` | 16 hex; moves only when HEAD, refs, stash, operation files, status or a changed file's size/time does |
| `graph(dir, { limit=100 (≤500), cursor, refs, search })` | `{ rows: [{ hash, short, parents, author, email, date, subject, refs: [{ name, kind: 'branch'\|'remote'\|'tag'\|'head', current, worktree }], lane, color, width, segs: [{ from, to, color, part: 'through'\|'in'\|'out' }] }], cursor, more, filtered, head: { branch, hash, detached } }`. Search rows have `lane: null, color: null, width: 0, segs: []`. A cursor after refs moved, or one the server forgot: `stale`. |
| `layoutLanes(commits, carry)` | `{ rows: [{ hash, lane, color, width, segs }], carry: { lanes: [{ hash, color } \| null], next } }` |
| `branches(dir)` | `[{ name, hash, short, current, upstream, upstreamGone, ahead, behind, worktree, date, subject, author }]` |
| `remoteBranches(dir)` / `remotes(dir)` / `tags(dir)` | `[{ name, remote, branch, hash, short, date, subject, author }]` / `[{ name, fetch, push }]` / `[{ name, hash, short, annotated, target, message, date, tagger }]` |
| `createBranch({ dir, name, from, checkout })` · `renameBranch({ dir, from, to })` · `setUpstream({ dir, branch, upstream\|null })` | `{ name, hash }` · `{ name }` · `{ branch, upstream }` |
| `previewDeleteBranch({ dir, name, remote })` · `deleteBranch({ dir, name, remote, token })` | preview + `branch, hash` · `{ deleted, hash }`; `confirm` carries `reason: 'not-merged'`; `current-branch`, `checked-out-elsewhere` |
| `createTag({ dir, name, at, message })` · `previewDeleteTag` / `deleteTag({ dir, name, remote, token })` · `pushTag({ dir, name, remote })` | `{ name, hash }` · `{ deleted, remote }` · `{ tag, remote }` |
| `checkout({ dir, ref })` | `{ branch, head, detached, created }` |
| `previewMerge({ dir, source, target })` | preview + `exact, source, target, sourceHash, targetHash, base, state: 'up-to-date'\|'fast-forward'\|'merge'`; conflicts from `merge-tree --write-tree` (2.38+), else files changed on both sides with `exact: false` |
| `merge({ dir, source, message, noFf, ffOnly, squash })` | `{ outcome: 'up-to-date'\|'fast-forward'\|'merged'\|'squashed', head }` |
| `previewRebase({ dir, onto })` · `rebase({ dir, onto })` | preview + `published: [hash], onto, ontoHash, branch, state` · `{ outcome: 'rebased'\|'up-to-date'\|'fast-forward', head }` |
| `cherryPick({ dir, commits, parent, recordOrigin })` · `revert({ dir, commits, parent })` | `{ outcome: 'picked'\|'reverted', head, commits }`; a merge commit without `parent`: `need-parent` |
| `previewReset({ dir, to, mode })` · `reset({ dir, to, mode, token })` | preview (commits with `kept`, hard: files) + `mode, to, toHash, from, branch` · `{ head, mode }` |
| `commit({ dir, message, amend, all, allowEmpty })` | `{ hash, short, subject }`; `nothing-staged`, `unresolved`, `hook`, `no-identity` |
| `continueOp({ dir, message })` · `skipOp({ dir })` · `previewAbort({ dir })` · `abortOp({ dir, token })` | `{ done, operation, head }` ×2 · preview + `operation, back` · `{ operation, head }` (token needed only when files would be lost) |
| `stashList(dir)` · `stashSave({ dir, message, untracked, paths })` · `stashShow({ dir, hash })` | `[{ hash, short, index, message, branch, date }]` · `{ hash }` · `{ ...entry, base, files, untracked: [{ file, status }] }` |
| `stashApply` · `stashPop` · `previewDropStash` / `stashDrop` · `stashBranch` (all by `hash`) | `{ applied }` · `{ applied, dropped }` (conflict keeps it: `kept: true, stash`) · preview + `stash` / `{ dropped }` · `{ branch, hash }` |
| `fetch({ dir, remote, prune, tags, signal, onProgress })` | `{ fetched: [names] }` |
| `pull({ dir, mode: 'ff-only'\|'merge'\|'rebase', signal, onProgress, cancellable })` | `{ outcome: 'up-to-date'\|'fast-forward'\|'merged'\|'rebased', head }`; `diverged` on ff-only |
| `previewPush({ dir, remote, branch })` · `push({ dir, remote, branch, setUpstream, tags, lease, token })` | preview (commits: what a lease replaces) + `going, moreGoing, remote, branch, dst, expect, state: 'new'\|'up-to-date'\|'fast-forward'\|'diverged'` · `{ remote, branch, dst, outcome: 'pushed'\|'up-to-date' }`; only ever `--force-with-lease=refs/heads/<dst>:<expect>` |
| `conflicts(dir)` | `{ operation, a: { label, sub, yours }, b: { label, sub, yours }, files: [{ file, kind, binary }] }` (a is git's ours) |
| `conflictFile({ dir, file })` | `{ file, kind, binary, eol, a, b, parts: [{ text } \| { n, a, b, base }], count }` |
| `resolve({ dir, file, choices \| take \| text \| action })` · `unresolve({ dir, file })` | `{ file, resolved, left }` · `{ file }` |
| `showCommit(dir, hash)` | today's `gitShow` shape; files also have `status` and `from` |
| `fileDiff(dir, { file, of: 'work'\|'index', between: [a\|null, b], context })` | `{ file, from, status, binary, submodule, eol, add, del, note, truncated, token, hunks: [{ id, oldStart, oldLines, newStart, newLines, head, lines: [{ k, o, n, t, w }] }] }` |
| `applyLines(dir, { file, of, to, diff, hunks: [{ id, lines? }] })` | `{ file, applied, diff }` (lines index the hunk's own `lines`, context counted) |
| `stage` / `unstage(dir, { files })` · `previewDiscard` / `discard(dir, { files, token })` | `{ files }` |
| `compare(dir, { a, b, direct })` · `fileHistory(dir, { file, limit, cursor })` · `blame(dir, { file, rev, start, end })` | `{ a, b, aHash, bHash, base, onlyA, onlyB, files }` · `{ commits: [{ hash, short, subject, author, date, file, status, from? }], cursor, more }` · `{ file, rev, start, end, lines: [{ n, hash, t }], commits: { [hash]: { short, author, date, subject } } }` |
| `runJob({ dir, kind, title, canCancel }, fn)` · `jobOf` · `runningIn` · `cancel` · `onJob` | `{ id, dir, kind, title, state: 'running'\|'done'\|'failed'\|'cancelled', canCancel, started, ended, line, phase, percent, result, error }` (+ `done` promise) |

**Changed from the contract.** `findRepos` skips ignored folders but keeps a folder its parent ignores when it is itself a repository (a nested repository listed in the parent's `.gitignore`). A graph page continues from the commits still waiting, so pages are a valid topological order with joined lanes but not always the same order as one long page. Deleting a merged branch needs no token; a given token is always checked. Pull is a fetch then a local merge or rebase (not `git pull`), so the fetch part alone can be cancelled. A stash apply that stopped is `operation: { kind: 'conflicts' }`; resolving its last file ends it (nothing to continue). `words.js` is the thin first version.
