# Build spec: Redesign phase 7b, Git and Files

Base `c062048b72ee` on `dev`; line numbers are at that commit. W = `src/webapp-html.js`, S = `src/webapp.js`, A = `android/app/src/main/java/mv/obitech/crundi/`.

Sources: the change request; the cards `982a11e5d3843bae` (several repositories) and `e5b1d2be365c8df1` (full git management); `docs/worktrees.md`; `docs/design-system.md`; `docs/build/redesign-7a.md` 1.2 and 1.3 (the shared components this phase reuses); today's code on every client. The Director's engine contract (`redesign-7b-engine.md`) is folded in as section 2, which now wins; 2.8 says what changed.

**Layout and look are not here.** `mockups/git-redesign.html` (being drawn beside this spec) places everything. This spec names each screen and what it must hold. Where the mockup lacks something listed here, it is still built.

Out of scope: worktree management itself, the other tabs (7c), the PC client (phase 8), pushing, tagging and releasing.

## 0. Questions

Nobody waits: the recommendation is built unless the answer differs.

### 0.1 For the owner

| | Question | We build |
| --- | --- | --- |
| **O1** | **Collaborators and Git.** The server lets a collaborator read, stage and commit in their own copy. The web hides the Git tab from them; the Android app shows it. | Show it on both, cut down: their own changes, diffs, stage, unstage, commit, their branch's history. No other branches, no graph, no stash, nothing that moves or discards. Push your branch and "Ask the owner to merge", the two buttons the web's top bar gives them today, are here too, and Android gains them. |
| **O2** | **Discard.** Today, discarding a file that is partly staged throws the staged part away too. | Discard returns the file to what is staged; the staged part stays (as VS Code does). The question says exactly what goes. |
| **O3** | **How much of a file a diff shows.** The web shows the whole file; Android shows only the changed parts. | Both: changed parts first, with **Whole file** beside it, remembered per device. |
| **O4** | **Files in several windows.** On the desktop web, files open in floating windows that tile, snap and resize. Android has one file, full screen. | Windows stay on the web at 641 wide and over. Android and the phone web show one file full screen. This is the one difference we keep: floating windows need a mouse. Say if you want them on a tablet. |
| **O5** | **Graph colours.** The palette of eight was for charts only. | The graph's lanes use it too. It is written into the design system as the second place it may appear, never for a status. |
| **O6** | **Pull when both sides have new commits.** | Your git setting decides. With none set, it asks once: Merge or Rebase. It never picks for you. |
| **O7** | **Force push.** | Never offered first. It is in Push's menu, and after a push is refused because the remote moved. It lists the commits on the remote that would go, and git refuses if the remote moves again meanwhile. |

### 0.2 For the Director

| | Question | Recommendation |
| --- | --- | --- |
| **D1** | Split into two deliveries? | **Keep one run, built in two steps, with a clean cut between them.** It is about the size of 7a, perhaps a little more. Step A is Files, plus everything the Git tab does today for every repository, plus what cannot be left half done (6.3). Step B is the actions that join or rewrite history. The early look is step A. If A comes late, or the owner wants it merged first, stop there: A stands alone and loses nothing. Two full UAT rounds would cost more than they save, so I would not plan them. |
| **D2** | Who lays out the graph | The server. It answers each row with its lanes already placed, so web and Android only draw. This drops a second copy of the algorithm in Kotlin (2.8). |
| **D3** | Who words the questions | The server, once (section 4). Clients show `title`, `body` and the button as sent. |
| **D4** | One route for all the new actions | `POST /api/git/do` with an `act`. Collaborators are refused by one rule, and an older server answers 404 for all of it. |
| **D5** | The shared diff view | Belongs to Git on both clients (PC builder 2, Android 2), because only Git screens use its new parts. The chat keeps its own (phase 3, D22) and is not touched. |

### 0.3 The Director's rulings after the mockup (22 Dec)

`mockups/git-redesign.html` is the visual spec: it wins on layout, look and control placement; this file wins on features, data, words and routes. Its `#states` lists every state; pictures are in the run's shared folder.

- **Stashes** open from the bar as a list (a sheet on the phone), not as a third view (G2). The switch is Changes / Graph.
- **Graph sizes** are `scripts/fixtures/git/geometry.json`, three sets: wide, panel, phone. **Bends** are not a cubic (2.5): a line leaves or meets the dot level, runs sideways, and turns once with a rounded corner (`corner`). `segs` stay as in 2.5. A dot is filled, a merge a ring, HEAD a ring with a dot.
- **Files, wide:** a tree or a list on the left, the open files in tabs on the right (web and an Android tablet alike). "Open in a window" keeps the floating windows, web only (O4). Narrow and phone: one screen at a time.
- **Several files at once** (new, both clients): Cut, Copy, Download, Delete for the selection.
- **File icons** are the set's shapes in grey, not the coloured letters (F1). Code colours come from the palette.
- **A diff on the wide web** opens beside the list. Its floating window stays as "Open in a window", so several can still be open.
- What the mockup does not draw is built from the forms it does: Rename, Set upstream, Push to, the tag list, the Skip and Check out a commit questions, submodule and line-ending-only diffs, "Part of a larger repository".
- `lines` in the `lines` act are 0-based indexes into that hunk's `lines` array as answered.
- `CrundiDS.ask(preview, { onOk })` changes an open question in place when `onOk` gives back `{ stale: true, preview }`, and says "This changed since you were asked".
- Put in place already (Director): `GIT_CSS` and `FILES_CSS`, `src/design-system/files.css` (empty), the script tags of `crundi-diff.js` and `crundi-git.js`, the new icons of the web set (`git-merge`, `git-commit`, `git-compare`, `git-cherry-pick`, `git-rebase`, `swap`, `tree`, `window`, `filter`), `geometry.json`. Side by side uses `split-right`.

## 1. Shared shapes

### 1.1 Files and names

| What | Where | Prefix |
| --- | --- | --- |
| Git engine | `src/git/*` | |
| Routes | `src/git-routes.js` (new); S 8652–8814 becomes one call | |
| Git tab, web | `app/vendor/crundi-git.js` (new, `window.CrundiGit`), `src/design-system/git.css` (new, `GIT_CSS`) | `gt-` |
| Diff view, web | `app/vendor/crundi-diff.js` (new, `window.CrundiDiff`), its CSS in `git.css` | `gd-` |
| Files tab and file windows, web | `app/vendor/crundi-files.js` (new, `window.CrundiFiles`), `src/design-system/files.css` (new, `FILES_CSS`) | `fl-`, windows `fw-` |
| Shared question and form dialogs, web | `crundi-ds.js`: `CrundiDS.ask`, `CrundiDS.form`; `ds.css` | `ds-` |
| Android Git | `A/ui/workspace/git/*`, `A/api/GitApi.kt` and `A/api/model/Git.kt` (new, moved out of `WorkspaceApi.kt` and `Workspace.kt`), `A/ui/ds/DsDiff.kt` | `Git…`, `DsDiff…` |
| Android Files | `A/ui/workspace/files/*` | `File…` |
| Android question dialog | `A/ui/ds/DsAsk.kt` (`DsAsk`), with the same anatomy as `CrundiDS.ask` | |

Both web modules mount once on their panel node (`#git-panel`, `#files-panel`), which the workbench moves between the tab and its panel as today (W 10485–10510):

```js
CrundiGit.mount(el, ctx)   // { show(), hide(), setProject(alias), event(name, data), openFile(path, view), destroy() }
CrundiFiles.mount(el, ctx) // { show(), hide(), setProject(alias), openFolder(path), changed() }
CrundiFiles.open(project, file, { asSource, line, onSaved })   // the file windows, used by chat links, Cru and Git
CrundiFiles.windows()      // [{ project, file, dirty }] ; CrundiFiles.closeTop(), CrundiFiles.saveTop()
CrundiDS.ask(preview, { onOk })   // -> Promise<boolean>; stays open and busy while onOk runs
CrundiDS.form({ title, fields, okLabel, required, extra })     // kanDialog (W 19897) made shared; the Kanban then uses it
CrundiDiff.render(el, file, opts)                              // file = the JSON of 3.4; opts: mode, whole, actions, onAct
```

`ctx` is `factoryCtx`'s shape: `apiFetch, ic, toast, project(), projects(), role(), caps(), canDrag, openMenu, openChatWith, download`.

No bare newlines in browser JS inside W. The new code is in vendor files for that reason; W keeps only the hooks.

### 1.2 Icons

In the set today: `git-branch`, `git-commit`, `tag`, `archive` (stash), `undo`, `rotate-ccw`, `plus`, `minus`, `refresh`, `search`, `filter`, `download`, `upload`, `history`, `user`, `external-link`, `scissors`, `copy`, `clipboard`, `folder`. To add once on both clients, on the 24 grid at 1.5: `git-merge`, `git-rebase`, `git-cherry-pick`, `git-compare`, `cloud-branch` only if the mockup uses it, `columns` (side by side), `folder-open`. The web set is the Web shell's; Android's `IconPaths` is Android 2's (Android 1 asks for any it needs). Status letters and "↑2 ↓1" are text, not icons.

## 2. The git engine (`src/git/`, PC builder 1)

A library: no HTTP, no screens, no projects or aliases.

### 2.1 Rules

- Every function takes `dir`, an absolute path of any working copy: a project's root, a repository in a sub-folder, a linked worktree. **Git is the only record**; a cache in memory only.
- Every git call is asynchronous (`execFile` or `spawn`, never `execFileSync`), `windowsHide: true`, arguments as an array, a timeout for local reads (15 s), `AbortSignal`. Environment: `GIT_TERMINAL_PROMPT=0`, `GIT_EDITOR=true`, `GIT_SEQUENCE_EDITOR=true`, `LC_ALL=C`; reads also `GIT_OPTIONAL_LOCKS=0`. SSH gets `-oBatchMode=yes` unless the repository or the environment sets its own SSH command.
- Names from outside are checked first: refs by `git check-ref-format` and never starting with `-`; hashes `^[0-9a-f]{4,64}$`; paths after `--` as `:(literal)`, resolved to stay inside `dir`, symlinks included.
- `-z` output wherever paths appear. Spaces, quotes, non-ASCII names, renames and CRLF work. Diffs and hunks keep CRLF exactly.
- Works on git 2.25 and later on Linux, macOS and Windows. A newer feature needs a fallback (`merge --write-tree` prediction is 2.38: without it the preview says `conflicts: null`, "not known").
- One writing operation at a time per repository, keyed by its common git dir, in order. Reads are never blocked.
- Anything shown to a person has credentials removed: `user:token@` in a remote's address and in git's own output.
- **Losing work needs a token.** A preview says exactly what goes; the operation takes its `token` back and refuses with `stale` when that changed since. The token is worked out again, never stored: a hash of the act, its arguments, HEAD, the refs involved, and each listed file's size and time. There is no way round it.
- A force push is only ever `--force-with-lease=<ref>:<expected hash>`.

### 2.2 Files

| File | Exports |
| --- | --- |
| `run.js` | `git(dir, args, { signal, timeout, input, maxBuffer, onProgress })`, `GitError { code, message, detail, … }`, `withRepoLock(dir, fn)`, `scrub(text)` |
| `words.js` | Every error, question and result sentence (section 4), as pure functions |
| `jobs.js` | Running operations: `runJob({ dir, kind, title, canCancel }, fn)`, `jobOf(id)`, `runningIn(dir)`, `cancel(id)`, `onJob(cb)`. In memory; a finished one is kept 10 minutes |
| `discover.js` | `findRepos(root, { depth = 4, limit = 50, skip = [], signal })`, `invalidate(root)`, `worktreeOf(dir, path)` (3.1) |
| `state.js` | `repoState(dir)`, `status(dir)`, `rev(dir)` (5) |
| `graph.js`, `lanes.js` | `graph(dir, { limit, cursor, refs, search })`; `layoutLanes(commits, carry)`, pure, in its own file |
| `refs.js` | branches, remotes, tags, checkout, create, rename, delete, upstream |
| `merge.js` | **The one reusable merge**: `previewMerge({ dir, source, target })`, `merge({ dir, source, message, noFf, squash, signal })`. Worktrees' "Merge back" calls it later with `dir` the main working copy |
| `ops.js` | commit, amend, rebase, cherry-pick, revert, reset, `continueOp`, `skipOp`, `abortOp`, with previews |
| `stash.js` | save, list, show, apply, pop, drop, branch from. Always by hash: another session may push in between |
| `remote.js` | fetch, pull, push, delete on the remote; progress and cancel |
| `conflicts.js` | list, one file in parts, resolve, unresolve |
| `inspect.js` | commit details, one file's diff (3.4), compare, file history, blame; `applyLines` |

`src/git-log.js` stays until the routes move onto the engine, then goes; `test-git-log.mjs` moves with it, its cases unchanged.

### 2.3 Finding repositories

- The root first, then sub-folders breadth first to depth 4, at most 50 (`truncated: true` past it). Skipped: ignored folders (`git check-ignore` where a parent repository exists), `node_modules`, `.git`, `dist`, `build`, `target`, `.next`, `.venv`, `venv`, `__pycache__`, `.gradle`, symlinked folders, and the worktree roots.
- The worktree roots, passed in by the routes: the factory's (`FACTORY_WORKTREES_DIR` or `~/crundi-factory-worktrees`), collaborators' (`COLLAB_WORKTREES_DIR` or `~/crundi-worktrees`), the workers' (`<data>/workers/worktrees`), and `~/crundi-project-worktrees`.
- A `.git` **file** pointing into another repository's `worktrees/` is a linked worktree. When its main repository is in the project, it goes under that repository, never as one of its own.
  - When the main one is outside the project, the worktree is one of the project's repositories, with `linkedTo` the main working copy (null for a bare one):
    - the root repository, when it is the root itself;
    - `nested`, in a sub-folder, whether the project's folder is a plain folder or a repository.
  - Two worktrees of the same outside repository are both listed, neither under the other.
  - When the project's folder is itself a worktree, the other worktrees of its repository inside it stay under it, as do those of a repository the project is a sub-folder of.
  - (Owner, 29 Dec, card `479bbbd8bfca876e`: a folder that holds worktrees of repositories kept elsewhere. Until then, a worktree in a sub-folder whose main repository was outside the project was left out, F16.)
- A `.git` file pointing into `modules/` is a `submodule`. One that is not checked out is left out.
- The project may be a sub-folder of a larger repository. That repository is then the root one: `dir` is its real top, `above: true`, and its paths are from that top. (Today this case shows but staging fails.)
- Cached 60 s per root; `fresh=1`, any write of ours and a missing folder clear it.

### 2.4 Files of a repository

- A nested repository is never listed as a file of its parent. Today `nested/` shows as one untracked entry, and staging it is a trap.
- A **submodule whose commit moved** stays listed in the parent, with `submodule: true`: it is a real change that has to be committed. Its inner changes show in its own repository only.
- A conflicted file is one row, `status: "conflicted"`.
- At most 5,000 rows, then `more: n`.

### 2.5 The graph

- `git log --topo-order` over every local branch, remote branch, tag and HEAD (a detached one included), or over the chosen `refs`. Stashes are not drawn.
- `layoutLanes` gives each row `lane`, `color` (0 to 7, by the order lanes start, never two neighbours the same while eight suffice), `width` (lanes in use) and `segs`:

```jsonc
"segs": [ { "from": 0, "to": 0, "color": 0, "part": "through" },   // top edge at lane `from` to bottom edge at lane `to`
          { "from": 1, "to": 1, "color": 2, "part": "in" },        // top edge at `from` to the dot
          { "from": 1, "to": 0, "color": 0, "part": "out" } ]      // the dot to the bottom edge at `to`
```

  The dot is at the row's middle in `lane`. A bend is one cubic with upright ends. The lane spacing, the dot and the most lanes drawn come from the mockup; they are written once, in `scripts/fixtures/git/geometry.json`. Lanes past the most drawn share the last column at 40%.
- **Paging.** `cursor` is opaque. The server keeps the lanes' state for the pages it answered and works it out again when it has to. When the refs moved, it answers `stale` and the client starts again from the top, keeping its place by the first visible commit.
- `search` matches message, author, email or hash. A search answers a flat list with no lanes.

### 2.6 Conflicts

- Kinds: `both-modified`, `both-added`, `deleted-by-us`, `deleted-by-them`, `added-by-us`, `added-by-them`, `both-deleted`; plus `binary` and `submodule` flags.
- In a rebase git swaps "ours" and "theirs". Nothing a person sees says ours or theirs: each side carries a `label` (a branch's name, or a commit's hash and subject) and `yours: true` on the person's own work.
- Resolving writes the file with its own line endings and stages it. `unresolve` puts the conflict back (`git checkout -m`).

### 2.7 Progress and cancel

`onProgress` reads git's own lines ("Receiving objects: 42%") to `{ line, pct }`. Fetch, pull (while fetching) and push can be cancelled; merge, rebase and the rest cannot, because a stop half way leaves a mess that Abort is for. Cancelling a push may come too late: the result then says it was pushed.

### 2.8 What changed from the contract

1. The server lays out the lanes and answers rows; clients do not run `lanes.js` (D2). It stays pure and tested.
2. `words.js` and `jobs.js` are new. `refs.js` and the rest return data; the sentences are in one file.
3. Previews return the whole question (title, body, what is lost, button), not only the facts.
4. A losing act called without a token answers `confirm` with its preview. A client has one path: do, ask if told to, do again.
5. A diff is answered in parts with changed words marked and a token for staging lines (3.4). The client never writes a patch.
6. Submodule pointer changes stay in the parent's list (2.4). `above` for a project inside a larger repository (2.3).
7. `rev(dir)` for quiet refreshes (5). More error codes (4.1).
8. Nothing changed in `merge.js`, the locking or the safety rules.

## 3. HTTP

### 3.1 Common to every route

**Addressing.** `project` (alias), `repo` (relative path with `/`; none or `""` is the root), `worktree` (optional absolute path). GET in the query, POST in the body.

- `repo` is resolved under the project's root for this caller, symlinks followed, and must be a repository's top; else `not-a-repo`. Outside the project: 403.
- `worktree` is accepted only when `git worktree list` of that repository names it (both sides resolved, case ignored on Windows) and it is not prunable. Everything then runs there. Nothing in a screen sends it yet; the tests do.
- A collaborator's project is already their worktree. `worktree` is refused for them, and `above`, `linkedTo` and `worktrees` are left out of their answers.
- Git for a collaborator runs in the sandbox of their chats (`collab-sandbox.js` `gitSandboxArgs`; F183, F226, F227): it writes their worktree, its record, the object store and `refs/heads/collab`, and has no network. Their hooks run there. Filters, diff and merge drivers are off, so staging a file kept through a filter (git-lfs) is refused with the code `filtered`. A machine without the sandbox switches hooks off too. "Push your branch" starts in the project's own folder, so the owner's pre-push hook runs, not theirs.

**Answers.** `{ ok: true, … }`, or `{ ok: false, error, code, detail, … }`. `error` is the plain sentence, `detail` git's own words (scrubbed, at most 4,000 characters). As today a git failure is HTTP 200 with `ok: false`; 400 for a request that makes no sense, 403 not allowed, 404 no such project. Every write that worked carries the repository's new `rev`.

**Older and newer.** Two capabilities, after `kanban-card-run` in `src/client-version.js`: `git-repos` (repos, and `repo` on every route), `git-graph` (everything else here). MIN_SERVER and MIN_CLIENT stay.

- **New client, older server:** no list, the root repository only, today's routes and today's features, on the new screens. `repo` is never sent: an older server ignores it and would act on the root. Amend is an act, not a flag on `commit`, for the same reason. The views the server lacks say: "This server does not support it yet. Update the server to use it". History uses `/api/git/log`, a plain list with no lanes.
- **Older client, new server:** today's ten routes and `stageHunk` answer as today. They differ in three ways, all fixes: nested repositories are not listed as a file, a conflicted file is one row, non-ASCII names are not quoted.

### 3.2 Reads

| Route | Answer |
| --- | --- |
| `GET /api/git/repos` `[since] [fresh=1]` | below. `since=<rev>` unchanged: `{ ok, same: true, rev }` |
| `GET /api/git/info` `[since]` | today's `branch, files, ahead, behind`, plus one entry of `repos` spread in. `files[]`: today's `file, xy, staged, status, add, del`, plus `from` (old name), `conflict` (kind), `submodule`, `binary`; `more` |
| `GET /api/git/diff` | today's; with `parts=1`, 3.4 |
| `GET /api/git/log` `[limit, skip]` | today's |
| `GET /api/git/show` `hash [parts=1]` | today's; with `parts=1` no patch: `commit: { hash, short, parents, author, email, date, committer, committedAt, subject, body, refs: [ref], files: [{ file, from, status, add, del, binary }], more }`. A stash's hash works too |
| `GET /api/git/graph` `[limit=100 (at most 300), cursor, refs=<a,b>, q]` | below |
| `GET /api/git/refs` | below |
| `GET /api/git/stash` | `{ ok, stashes: [{ hash, message, branch, date, files }] }` newest first |
| `GET /api/git/compare` `from, to` | `{ ok, from, to, base, ahead: [commit], aheadCount, behind: [commit], behindCount, files: [as show], filesCount }`: `ahead` is in `to` and not in `from`; 100 of each at most; files are from the common base to `to` |
| `GET /api/git/file-history` `file [cursor]` | `{ ok, commits: [commit + { file, from, status, add, del }], cursor }`, 50 a page, following renames |
| `GET /api/git/blame` `file [rev, start=1, count=500]` | `{ ok, file, rev, lines, start, text: [string], blocks: [{ start, count, hash, short, author, date, subject, uncommitted, previous: { hash, file } }] }` |
| `GET /api/git/conflicts` | `{ ok, doing, files: [{ file, kind, binary, submodule, hunks }], resolved: [file], canContinue }` |
| `GET /api/git/conflict` `file` | `{ ok, file, kind, binary, token, eol, sides: { a: { label, sub, yours }, b: { … } }, parts: [{ t } \| { n, a, b, base }], text }`; over 1 MB: `tooBig: true`, no parts |
| `GET /api/git/op` `id` | `{ ok, op }` |

```jsonc
// GET /api/git/repos
{ "ok": true, "rev": "b71c…", "truncated": false, "repos": [ {
  "repo": "", "name": "crundi", "dir": "/home/me/crundi", "kind": "root",       // root | nested | submodule
  "above": false, "linkedTo": null,                                            // { dir, branch } when the project is itself a linked worktree
  "rev": "9f3c…",
  "head": { "branch": "dev", "detached": false, "hash": "c062…", "short": "c062048", "unborn": false },
  "upstream": { "name": "origin/dev", "gone": false }, "ahead": 2, "behind": 0, // upstream null when none
  "counts": { "files": 5, "staged": 1, "unstaged": 3, "untracked": 1, "conflicted": 0 },
  "stashes": 1,
  "doing": { "kind": "rebase", "step": 2, "of": 5, "label": "Rebasing feature/x onto dev", "canSkip": true }, // or null; merge | rebase | cherry-pick | revert
  "worktrees": [ { "dir": "/home/me/wt/fix", "name": "fix", "branch": "fix/login", "head": "…", "detached": false, "locked": false, "prunable": false, "current": false } ],
  "op": null,                                                                  // the running operation, 3.3
  "error": "…" } ] }                                                           // only when this one could not be read; the others still show
```

```jsonc
// GET /api/git/graph
{ "ok": true, "rev": "…", "cursor": "…", "total": null, "flat": false, "rows": [ {
  "hash": "…", "short": "c062048", "parents": ["…"], "author": "Ada", "email": "…", "date": "2026-12-22T12:31:00+05:00", "subject": "…",
  "refs": [ { "name": "dev", "kind": "branch", "current": true, "remote": "origin/dev", "worktree": null },    // remote: its upstream stands on this commit too
            { "name": "v1.21.8", "kind": "tag" }, { "name": "HEAD", "kind": "head" } ],                         // head only when detached; origin/HEAD is never sent
  "lane": 0, "color": 0, "width": 2, "segs": [ … ] } ] }
// GET /api/git/refs
{ "ok": true, "rev": "…", "head": { … },
  "branches": [ { "name": "dev", "hash": "…", "short": "…", "subject": "…", "date": "…", "current": true, "upstream": "origin/dev", "gone": false,
                  "ahead": 2, "behind": 0, "merged": false, "worktree": { "dir": "…", "name": "fix" } } ],      // merged: into the current branch
  "remotes": [ { "name": "origin", "url": "github.com/x/y", "fetchedAt": "…", "branches": [ { "name": "origin/dev", "hash": "…", "subject": "…", "date": "…", "local": "dev" } ] } ],
  "tags": [ { "name": "v1.21.8", "hash": "…", "annotated": true, "message": "…", "date": "…" } ] }
```

### 3.3 Writes

Today's stay as they are: `stage`, `unstage`, `commit`, `push`, `pull`, `discard`, `stageHunk`. The new screens use `stage`, `unstage` and `commit`, and the acts for the rest.

`POST /api/git/do` `{ project, repo, worktree?, act, token?, … }`. It answers when finished, or after 2 s with the operation still running:

```jsonc
{ "ok": true, "rev": "…", "op": { "id": "g_7f2", "act": "push", "repo": "", "title": "Pushing dev to origin", "state": "done",   // running | done | failed | cancelled
  "line": "Writing objects", "pct": 42, "canCancel": true, "startedAt": 1797800000000, "endedAt": 0,
  "said": "Pushed 2 commits to origin/dev", "result": { … }, "error": null } }           // error: { error, code, detail, … } as a failed answer
```

- A failure within the 2 s is a plain `ok: false` answer. Later ones arrive in `op.error`, by the event or `GET /api/git/op`. A client that lost its connection asks `op`; it never sends the act again by itself.
- `code: "confirm"` with `preview`: ask, then send the same body with `preview.token`. `code: "stale"` also carries the new `preview`: the open question changes in place and says so.
- `code: "conflict"` is not an error on screen: the merge or rebase stopped and the conflicts view opens.
- `POST /api/git/cancel` `{ id }` → `{ ok }`, or `ok: false` when it cannot be.
- `POST /api/git/preview` takes the same body as `do`, changes nothing and answers `{ ok, preview }`. The merge and rebase dialogs use it to show what will come before the person chooses options.

```jsonc
"preview": { "act": "reset", "title": "Reset dev to 3f2a1c9?", "body": "2 commits leave dev and the changes in 3 files are lost.",
  "note": "No other branch has these commits.", "confirm": "Reset and discard", "danger": true, "token": "…",
  "files": [ { "file": "src/a.js", "status": "modified", "add": 4, "del": 1 } ], "moreFiles": 0,
  "commits": [ { "hash": "…", "short": "…", "subject": "…", "date": "…" } ], "moreCommits": 0,       // 20 of each at most
  "conflicts": ["src/b.js"] }                                                                       // merge, rebase, cherry-pick: foreseen; null not known
```

**Asks**: always (A), only when something would be lost (L), never (–).

| `act` | Arguments | Asks | Notes |
| --- | --- | --- | --- |
| `checkout` | `ref` (local or remote branch) or `hash`; `changes`: `keep` (default), `stash`, `discard` | L; a `hash`: A | A remote branch makes a tracking one, or takes the local one that exists. `keep` refused by git: `dirty` with `files`, and the client offers the other two. `checked-out-elsewhere` when it is |
| `branch-create` | `name, at?, checkout?` | – | |
| `branch-rename` | `name, to` | – | The remote's name stays; `said` says so |
| `branch-delete` | `name, remote?` (also on the remote) | A | Current or checked out elsewhere: refused. Commits only it has are listed |
| `remote-branch-delete` | `name` (`origin/x`) | A | |
| `upstream` | `name, upstream` or null | – | |
| `merge` | `ref, message?, noFf?, squash?` | – | The dialog shows its preview |
| `rebase` | `onto, branch?` | A | Rewrites the branch's commits; says which are already pushed |
| `cherry-pick` | `hashes` (oldest first), `parent?` | – | A merge commit needs `parent` |
| `revert` | `hash, parent?` | – | |
| `reset` | `hash, mode`: `soft`, `mixed`, `hard` | L; `hard`: A | |
| `tag-create` | `name, at, message?, push?` | – | |
| `tag-delete` | `name, remote?` | A | |
| `tag-push` | `name` | – | |
| `stash-save` | `message?, untracked?` | – | |
| `stash-apply`, `stash-pop` | `hash` | – | Pop keeps the stash when it conflicts |
| `stash-drop` | `hash` | A | |
| `stash-branch` | `hash, name` | – | |
| `fetch` | `remote?` (none: all), `prune?` (default true) | – | |
| `pull` | `how?`: `ff`, `merge`, `rebase`; none: git's setting | – | `diverged` when none is set and both sides moved (O6) |
| `push` | `branch?, remote? (wins over the upstream), setUpstream?, tags?, force?` | `force`: A | No upstream: `no-upstream`, and the client offers "Push and track origin/x" |
| `amend` | `message?, staged?` (default true) | L | Asks when the commit is on a remote |
| `lines` | `file, of`: `work`, `index`; `to`: `stage`, `unstage`, `discard`; `diff` (3.4's token); `hunks: [{ id, lines? }]` | `discard`: A | No `lines`: the whole hunk |
| `discard` | `files` or `all: true` | A | Back to what is staged; an untracked file is deleted (O2) |
| `resolve` | `file, conflict` (its token), `how`: `parts`, `a`, `b`, `text`, `keep`, `delete`; `choices: ["a","b","ab","ba"]`, `text?` | – | `text` still holding conflict markers: `markers`; the client may send `anyway: true` |
| `unresolve` | `file` | – | |
| `continue`, `skip` | `message?` | `skip`: A | |
| `abort` | | A | Says how many files were already resolved |

Every act may be tried on every kind of working copy. Reasons a client greys an item out come from data it has (the current branch, `worktree`, `doing`), with the words of 4.3.

### 3.4 A file's diff in parts

`GET /api/git/diff?…&file=…&parts=1&of=<what>&context=3|all[&from=<old name>][&full=1]`, `of`: `work` (against what is staged), `index` (staged against HEAD), `commit:<hash>[:<parent>]`, `range:<a>..<b>`, `stash:<hash>`.

```jsonc
{ "ok": true, "file": "src/a.js", "from": null, "status": "modified", "binary": false, "submodule": false, "eol": "lf",   // lf | crlf | mixed
  "add": 4, "del": 1, "note": "", "truncated": false, "token": "…",
  "hunks": [ { "id": 0, "oldStart": 10, "oldLines": 6, "newStart": 10, "newLines": 7, "head": "function load()",
    "lines": [ { "k": " ", "o": 10, "n": 10, "t": "…" },
               { "k": "-", "o": 11, "t": "let a = 1;", "w": [[8, 9]] },      // w: the changed parts, UTF-16 offsets
               { "k": "+", "n": 11, "t": "let a = 2;", "w": [[8, 9]] },
               { "k": "\\", "t": "No newline at end of file" } ] } ] }
```

An untracked file is one hunk, all added. `t` has no line ending. A change of line endings alone says so in `note`. Over 5,000 lines or 400 KB: `truncated`, and "Show all of it" asks with `full=1`. Side by side pairs the nth removed line with the nth added one in a run. With `context=all` a hunk is still one change for staging: `lines` picks from it, and the arrows step between runs of changed lines.

### 3.5 Files

**New (owner, 22 Dec): New folder and Rename**, on both clients. `POST /api/files/mkdir` `{ project, dir, name }` and `POST /api/files/rename` `{ project, file, name }` answer `{ ok, path }`; a taken name is 409 with “x” already exists, a bad one 400 with its reason (built, `src/file-transfer.js`). Capability `files-rename`: without it neither shows. Collaborators may do both in their own folder. New folder sits beside New file (the bar's plus opens a menu: New file, New folder; also in the row and space menus); Rename is in the row menu, F2 on the desktop, and in the selection bar for one item. Renaming offers the name with everything before the extension selected; an open tab, window or cut mark follows the new name. A renamed file's Git history stays reachable.

Every other Files route stays as it is, with two small fixes in `GET /api/files/search`: it reads git's list with `-z` (non-ASCII names were not found), and it covers the nested repositories, which it skipped. It also starts from the caller's root (`fsRootFor`).

### 3.6 Collaborators

`src/access-policy.js`: add `GET /api/git/repos` to the allowlist. `do`, `preview`, `cancel`, `graph`, `refs`, `stash`, `compare`, `op`, `conflicts`, `conflict`, `blame` and `file-history` go on `COLLABORATOR_NEVER` beside `push`, `pull`, `discard` and `stageHunk`: the graph and the stash are shared by the whole repository, and hold other people's work. A test holds each name.

They see (O1): their repository with its branch (a label, not a button), Changes with stage, unstage and diffs, the commit box, History from `/api/git/log`. Commit is there; Amend, Discard, Stash, line staging, the graph and the branch list are not shown. A mid-merge state is shown with "Ask the owner to finish it". In place of the sync buttons: **Push your branch** and **Ask the owner to merge** (`/api/collab/push`, `/api/collab/request`): the web has them in its top bar and keeps them there; Android has neither today and gains them here.

`show` and `diff` stay open to them, but for a commit it must be one their own branch holds, and `range:` and `stash:` are refused. Otherwise a hash would open anyone's work.

### 3.7 Events

Owner only, on the existing stream: `git` `{ project, repo, rev }` after every write by any route (150 ms after the last), and `git-op` `{ project, repo, op }` when an operation starts, moves (at most four a second) and ends. Android's `changes("git", "git-op")` needs no new code.

## 4. The words

All in `src/git/words.js`, held by `scripts/fixtures/git/words.json` (every row with an example), shown as sent by both clients. Plain English, sentence case, no full stop on a single sentence.

### 4.1 Errors

| Code | Sentence |
| --- | --- |
| `not-a-repo` | Not a git repository |
| `dirty` | Your changes to 3 files are in the way (`files`) |
| `conflict` | 2 files have changes on both sides. Choose what to keep, then continue (`files`) |
| `checked-out-elsewhere` | fix/login is checked out in another folder: ~/wt/fix (`worktree`) |
| `current-branch` | dev is the branch you are on. Check out another one first |
| `not-merged` | feature/x has 3 commits no other branch has (`commits`) |
| `no-upstream` | dev does not follow a remote branch yet |
| `no-remote` | This repository has no remote |
| `non-fast-forward` | origin/dev has commits you do not have. Pull first |
| `diverged` | dev and origin/dev both have new commits. Merge or rebase? |
| `remote-moved` | origin/dev changed since you were asked. Nothing was pushed |
| `rejected` | The remote refused the push (`detail` has its reason) |
| `auth` | The remote did not accept this server's sign-in |
| `network` | The remote cannot be reached |
| `busy` | Another git operation is running here |
| `locked` | Another program is using this repository (index.lock). Try again in a moment |
| `in-progress` | A merge is under way here. Continue or abort it first |
| `nothing-in-progress` | Nothing is under way here |
| `unresolved` | 2 files still need a choice |
| `markers` | The text still has conflict markers |
| `nothing-staged` | Nothing is staged |
| `empty` | dev already has these changes |
| `exists` | A branch named feature/x is already there |
| `bad-ref` | That name will not work: spaces and ~ ^ : ? * [ \ are not allowed |
| `bad-path` | That file is not in this repository |
| `not-found` | That commit is not here |
| `no-identity` | Git does not know who you are. Set user.name and user.email |
| `hook` | A hook of this repository stopped it (`detail` has its output) |
| `need-parent` | This is a merge commit. Choose which side to follow |
| `stale` | This changed since you were asked. Check it again |
| `cancelled` | Cancelled |
| `timeout` | Git took too long and was stopped |
| `unsupported` | This needs a newer git on the server |
| `git` | Git could not do it (anything else; `detail` shown) |

A failure shows as `ds-alert` in the place it happened, with **Details** opening `detail` when there is one, and the action that helps: Try again, Pull, Push and track, Stash and check out, Merge or Rebase, Continue or Abort.

### 4.2 Questions

The button repeats the verb. Lists come under the body: files with their +/−, commits with hash and subject, eight shown and "and 12 more". Cancel is always the other button and has the focus.

| When | Title | Body | Button |
| --- | --- | --- | --- |
| Discard one file | Discard your changes to a.js? | This cannot be undone. *Partly staged:* What is staged stays. *New file:* The file is new, so it is deleted | Discard |
| Discard several | Discard your changes to 5 files? | 2 of them are new and are deleted. This cannot be undone. | Discard |
| Discard lines | Discard 3 lines of a.js? | This cannot be undone | Discard |
| Check out, discarding | Check out dev and discard your changes? | Your changes to 3 files are lost. | Discard and check out |
| Check out a commit | Check out 3f2a1c9 without a branch? | New commits here belong to no branch. Make a branch first if you mean to keep working. | Check out |
| Leave commits made without a branch | Leave 2 commits behind? | No branch has them. Make a branch at 3f2a1c9 to keep them. | Leave them |
| Reset, keeping changes (`mixed`, `soft`), commits only here | Reset dev to 3f2a1c9? | 2 commits leave dev. Their changes stay in your files. | Reset |
| Reset, hard | Reset dev to 3f2a1c9? | 2 commits leave dev and your changes to 3 files are lost. | Reset and discard |
| Delete a branch | Delete feature/x? | *Merged:* Its commits are in dev. *Not:* 3 commits are only on this branch | Delete |
| …with the remote's | Delete feature/x here and on origin? | as above | Delete both |
| Delete a remote branch | Delete feature/x on origin? | Everyone who uses origin loses it. Your own copies stay. | Delete on origin |
| Delete a tag | Delete the tag v1.2? | *Remote:* It goes from origin too | Delete |
| Drop a stash | Drop this stash? | "Before the rewrite", 4 files. This cannot be undone. | Drop |
| Rebase | Rebase feature/x onto dev? | 5 commits are written again on top of dev. *Pushed:* 3 of them are on origin already, so the next push has to be forced. | Rebase |
| Amend a pushed commit | Amend a commit that is on origin? | The next push has to be forced. | Amend |
| Force push | Overwrite origin/dev with yours? | 2 commits on origin are not in your branch and are lost for everyone. *None:* Nothing on origin is lost | Force push |
| Skip a commit | Leave out "Fix the header"? | Its changes are not carried over. | Skip it |
| Abort | Abort the merge? | Everything returns to how it was before. *Some resolved:* The 2 files you resolved are undone. | Abort |

Forms (not questions about loss): Merge ("Merge feature/x into dev": what comes in, "4 commits, 12 files"; foreseen conflicts; message; "Always make a merge commit"; "Squash into one change": then nothing is committed by itself), New branch, Rename, New tag, Stash, Set upstream, Reset (the three modes as option tiles, each with one line), Pull (Merge or Rebase).

### 4.3 Results and reasons

- Results are `op.said`, as a toast: "Checked out dev", "Merged feature/x into dev", "dev is already up to date", "Pulled 3 commits", "Pushed 2 commits to origin/dev", "Fetched. origin has 2 new branches" (or "3 new commits", or both), "Rebased 5 commits onto dev", "Stashed 4 files", "Deleted feature/x (it was at 3f2a1c9)".
- An unavailable menu item keeps its place and says why under it: "This is the branch you are on", "Checked out in ~/wt/fix", "Finish the merge first", "No remote", "A merge commit needs a side", "Not supported by this server". Kept in the same fixture.

## 5. Learning of changes without redrawing

- One quiet question serves the whole tab: `GET /api/git/repos?since=<rev>` every 8 s, **only while the tab or its panel is on screen and the page is visible** (web: `visibilityState`; Android: `repeatOnLifecycle(STARTED)`), and at once on showing, on a `git` event and after an own write. One request at a time.
- `rev` of a repository is a hash of HEAD, all refs, the stash's ref, the state files of an operation in progress, `status`, and each changed file's size and time. The list's `rev` covers all of them. No line counts are worked out for an unchanged repository.
- `same: true`: the client writes nothing: no DOM, no Compose state. Changed: only the repositories whose own `rev` changed are asked for `info`, and the open view (diff, graph, refs) for its data. Rows are keyed and only those that differ are rewritten. Scroll, folds, the commit text, a selection of lines and an open menu stay.
- An open diff whose file changed underneath does not jump: it reloads when no lines are selected; otherwise a line says "The file changed" with **Reload**.
- On an older server: `info` every 8 s, compared as text; equal is the same as `same`.
- Files has no poll, as today. It reloads after its own actions, on showing, and when a file of the folder on view was saved in a window. **Refresh** is new on both clients.

**Still while idle** (review holds this):

| Today | Now |
| --- | --- |
| The web redraws the whole Git panel every 8 s and loses a half-typed commit message; it keeps polling in the background | Above. The text is kept per repository, per device, until committed |
| Android polls every 8 s and rewrites its state | Above |
| Infinite progress lines on Android | A line only while something moves, with a figure where one is known |

A spinner or a progress line exists only while an operation runs and is then removed. Times ("3 days ago") are worked out when drawn and never tick. The graph draws only rows in view and only on data or scroll. No animation when a graph page arrives. `getAnimations()` is empty on every still state.

## 6. Parts and order

### 6.1 Who owns what

At most 4 at once: 3 on the PC, the rest on the server.

| Part | Where | Owns |
| --- | --- | --- |
| **PB1** PC builder 1: server | PC | `src/git/*`, `src/git-routes.js`, S 8300–8354 (search) and 8652–8814, `src/access-policy.js` with its test, `src/client-version.js`, removal of `src/git-log.js`; `scripts/git-fixture.mjs`, `scripts/gen-git-fixtures.mjs`, `scripts/fixtures/git/*`, `scripts/fixtures/git-graph/*`, `scripts/test-git-*.mjs`; `scripts/seed-git-try.mjs` and its lines in `scripts/owner-try.sh`; `specs/` words for the routes |
| **PB2** PC builder 2: web Git | PC | `app/vendor/crundi-git.js`, `crundi-diff.js`, `src/design-system/git.css`; W: Git JS 13528–14021, `.git-*`, `.gf-*`, `.gb-*`, `.gs-*`, `.diff-*` CSS, 2535, 7466–7467, 10496, 11847–11848 (O1), 12840, 18984–18993, the `git` and `git-op` listeners after 12495; `scripts/test-git-ui.mjs`; "Git" in `docs/design-system.md` |
| **WS** Web shell: shared pieces, then web Files | server | first `CrundiDS.ask` and `CrundiDS.form`, icons, the `GIT_CSS` and `FILES_CSS` imports and script tags in W and `src/design-system.js`, both on `/dev/style`; then `app/vendor/crundi-files.js`, `src/design-system/files.css`; W: Files JS 14023–14160, 14373–14502 and 14562–15015 (the downloads, context menu, back button and link menu between them stay), `.files-*`, `.file-item`, `.fi-*`, `.fe-*`, `#fe-*` CSS, 2536, 2584–2592, 6047–6051, 7464–7465, 7642, 8667–8679, 10495, 12841, 18648, 18995–19003, 19352–19357, 19897–19945 (`kanDialog`); `scripts/test-files-ui.mjs`; "Files" in `docs/design-system.md` |
| **A2** Android 2: Android Git | PC | `A/ui/workspace/git/*`, `A/ui/ds/DsDiff.kt`, `DsAsk.kt`, `A/api/GitApi.kt`, `A/api/model/Git.kt` (and taking those parts out of `WorkspaceApi.kt`, `Workspace.kt`), the Git lines of `WorkspaceGraph.kt`, icons; tests `GitModelTest`, `GitGraphTest`, `GitDiffTest`, screens `GitScreens.kt`; test resources `git/`, `git-graph/` |
| **A1** Android 1: Android Files | server | `A/ui/workspace/files/*`, the Files part of `WorkspaceApi.kt` and `Workspace.kt` after A2's move, `DsAsk` as it is; tests `FilesLogicTest`, screens `FilesScreens.kt` |

Stays where it is in W, used by all: the context menu (it becomes the shared `ds-menu` and sheet: WS), `crundiDownload` and its tray, the back button (`backCloseTop` asks `CrundiFiles`), link menus. `.git-empty` stays: the Schedule tab uses it (7c). The `check:steps` line of `package.json` is one line: at a join keep both sides' steps.

**Changed from the Director's plan.** The diff view and Android's question dialog go to the two Git builders, so nobody waits for a shared round on Android; Android 1 starts when PB1 frees a seat.

### 6.2 Order

1. **Now:** PB1 the engine, WS the mockup, this spec.
2. **PB1 round 1a, short:** `scripts/fixtures/git/*.json` from the engine and this spec, before the routes. **WS round 0, short:** the shared pieces. Both joined at once.
3. PB1 the routes; PB2, A2 and WS their screens against the fixtures, then the real routes. When PB1 is done, A1 starts.
4. The early look at the end of step A. His notes go in the next send-back.
5. Step B, UAT once, one fix round, a check of what changed, his try.

### 6.3 The two steps

| Step A | Step B |
| --- | --- |
| Files, both clients, all of it | Merge, rebase, cherry-pick, revert, reset |
| Repositories; changes; diffs; stage, unstage and discard files, hunks and lines; commit, amend | Rename and delete branches, upstream, tags |
| Fetch, pull, push with progress and cancel; `diverged`; force push | Compare; file history; blame |
| Check out and create a branch; stash | The rest of the commit and branch menus |
| The graph to look at, with commit details (today's History on Android) | |
| Conflicts whole, with Continue, Skip and Abort: a pull or a stash can already start one | |

## 7. Screens

Same screens, order and words on web and Android. Desktop menus are sheets on the phone. Every row menu opens by right-click, by hold and by its "…" button, with the keyboard too.

### 7.1 Git

| | Screen | Holds |
| --- | --- | --- |
| **G1** | Repositories | With one repository: not shown, the tab is that repository. Several: one row each: name, path when it differs, branch or "No branch, at 3f2a1c9", changed-file count, ↑ and ↓, a warning when something is under way, "Submodule". Each unfolds to its own changes, commit box and sync (folds kept per project). On the phone and in a narrow panel: a picker, one repository at a time. "Only the first 50 are shown". One that cannot be read says why in its row |
| **G2** | Repository head | The branch as a button (opens G8), upstream, ↑↓, Fetch, Pull, Push with its menu (Push with tags, Push and track, Force push), Refresh; the view switch Changes / Graph / Stashes (count). "This is a worktree of ~/crundi" when `linkedTo`; "Part of a larger repository: ~/mono" when `above` |
| **G3** | Changes | Conflicts, Staged, Changes, each with a count and its action for all (Unstage all; Stage all, Discard all; Stash). A row: letter with a `title` in words, name before folder, old name on a rename, +/−, actions Stage or Unstage and Discard. Tap opens G5. Drag onto a chat, a terminal or a notes page gives the absolute path. Row menu: Open the diff, Open the file, Show in Files, Stage or Unstage, Discard, File history, Blame, Copy path. States: loading, "No changes", over 5,000 files |
| **G4** | Commit | Message (grows), Commit, **Amend** (fills in the last message; the button says Amend), Ctrl or ⌘ Enter. Commit with nothing staged is off and says why. The text is kept per repository |
| **G5** | Diff | File, +/−, "Change 2 of 5" with previous and next, Unified or Side by side (wide only), Changed parts or Whole file, Open the file. Line numbers, changed words marked. Per change: Stage, Unstage or Discard. Lines: click or tap numbers, Shift-click a range, hold and drag on touch; the bar then says "3 lines" with the same actions. States: binary, too large with "Show all of it", no differences, line endings only, no newline at the end, submodule ("9f3c1a2 to c062048"), changed underneath |
| **G6** | Graph | Lanes, subject, ref marks, author, time, short hash; HEAD marked; "Uncommitted changes" as the first row when there are any, opening Changes. Search (message, author or hash) and a branch filter with a way to clear both. More on scrolling. A branch checked out in another worktree has its mark with the folder in the `title`. Keyboard: arrows, Enter, the menu key |
| **G7** | Commit | Subject, body, author with email, committer when different, time, full hash with copy, parents (each opens), refs, files with +/−; a file opens its diff. A merge: against which parent. Cut short: says so |
| **G8** | Branches | Search; Local, then each remote; the current one ticked, ↑↓, last commit and time, "Checked out in ~/wt/fix". Tap checks out. No match offers "Create feature/y". Remotes with their address and when they were last fetched |
| **G9** | Stashes | Message, branch, time, files; opens its files and diffs. Apply, Pop, Branch from it, Drop |
| **G10** | Under way | A bar over every view: "Rebasing feature/x onto dev, 2 of 5", the count still to resolve, Continue, Skip (rebase, cherry-pick), Abort. Always shown while git says so, however it began |
| **G11** | A conflicted file | Each conflict with both sides under their labels, "Use dev", "Use feature/x", "Both", "Both, feature/x first", the common base on request; previous and next; the result as it will be; **Edit by hand** (the file's editor, with a warning on left-over markers); for the whole file either side; for a deletion Keep or Delete; binary: either side, no text. Then "Mark as resolved" and the next file. A resolved file can be put back |
| **G12** | Compare | Two refs with a swap; commits each way with counts; files; diffs |
| **G13** | File history | The file's commits across renames, each opening that file's diff; Blame at that commit |
| **G14** | Blame | Lines with commit, author and age beside each block; tap opens the commit; "Before this" goes to the version before |
| **G15** | Running | One line under the head: what, how far, Cancel where possible. Actions that would clash are off meanwhile. A phone back from sleep finds the result |
| **G16** | Question and forms | Section 4.2 |
| **G17** | Empty and failed | No project; "Not a git repository" with "Run git init in a terminal to start one"; no commits yet; could not read git, with Try again; the older server's note |
| **G18** | Collaborator | 3.6 |

**Commit menu** (graph, compare, history): Check out, New branch here, New tag here / Merge into *dev*, Rebase *dev* onto this, Cherry-pick (several selected with Ctrl or a hold: "Cherry-pick 3 commits"), Revert / Reset *dev* to here / Copy hash, Copy message. **Branch menu** (the mark in the graph, G8): Check out, Merge into *dev*, Rebase *dev* onto this, Compare with *dev*, New branch here / Push, Pull (current), Set upstream, Rename / Copy name / Delete. A remote branch: Check out, Merge, Rebase onto, Compare, Delete on the remote. **Tag menu**: Check out, New branch here, Push, Copy name, Delete. A destructive row is last, in `--bad`.

In a workbench panel everything opens inside the panel with a way back; on Android today a diff leaves the workbench. Android's Back closes the innermost screen first.

### 7.2 Files

| | Screen | Holds |
| --- | --- | --- |
| **F1** | Folder | Breadcrumb of every part, each a button, scrolled to its end; Up; New file; Upload; Paste when something waits (its name or count and move or copy in the `title`); Refresh. Rows: folders first, icon by type in the set's shapes (today's coloured letters stay as marks), name, size, "…". ".." row. Selected, cut (dimmed), drop target. Mouse: click selects, double click opens. Touch: tap opens. Empty folder with Upload |
| **F2** | Search | Files and folders by name in the project, 220 ms after typing, Esc clears; "12 matches", "400+", "Ignored files are not searched"; the folder beside each name; every row action works. Only inside the project |
| **F3** | Row menu | Open, Edit the source (SVG) / New file (in the folder, or beside the file) / Open externally, Reveal in *Finder* (only on the server's own machine) / Cut, Copy, Paste inside "x", Paste here / File history, Blame (a file in a repository) / Copy path, Download (files) / Delete |
| **F4** | Space menu | Right-click or hold on empty space: New file, Paste here |
| **F5** | Move and copy | Cut or copy, then paste once. Drag a row onto a folder, the ".." row or a crumb: Move or Copy is asked. Drag onto a chat, terminal or notes page: its path. Never overwrites: "renamed: that name was taken". What failed is said by name |
| **F6** | Transfers | Upload several, one after another, each with its progress; a failure stays with Retry and does not stop the rest. Dropping files from the computer on the folder uploads them. Downloads: progress and Cancel (web tray), the phone's own Downloads folder on Android |
| **F7** | A file | Coloured by language, line numbers, name with its path, Edit, Download, Find (the web's editor has it), Copy path; "Open in Git" when it is changed |
| **F8** | Edit | Save off until something changed, "Saving…", Ctrl or ⌘ S, a failed save keeps the text; closing with changes asks "Discard your changes?" |
| **F9** | Windows (web, 641 and over) | Several, dragged by the head, resized by edges and corner, snapped to sides and corners, expand, Tile, Grid, Cascade; the same file comes to the front instead of opening twice; Esc closes the front one. Under 641 one, full screen |
| **F10** | Picture, PDF | Picture with zoom and pan. SVG opens as a picture, with Edit the source. PDF pages |
| **F11** | Cannot be shown | Over 1 MB, or not text: why, and Download |
| **F12** | Outside the project | The owner may look above it (crumbs, Up): read and download only, and the bar says so. A collaborator never leaves their own folder |
| **F13** | Went away | "That folder no longer exists. Showing *x* instead"; a file that went: Close, or Save to put it back |
| **F14** | Compact chat page | A path in a chat opens there: picture, text, or Download. It has no Files or Git tab today and gets none; its viewer keeps every state, with F11's words |

Names: "New file" asks for one name, no slash, never an existing one. Delete asks 'Delete "x"?', "This permanently removes it from disk and cannot be undone", with "It is a folder: everything in it goes too" for a folder.

## 8. Every feature of today, and its place

✓ has it. ◆ lacks it today and gains it: a finding the owner's rule closes. Copied into `features-that-stay.md`.

| Feature | Web | Android | Place |
| --- | --- | --- | --- |
| **Git** | | | |
| Branch, ↑ ahead, ↓ behind | ✓ | ✓ | G2 |
| Staged and Changes with counts; letter, folder dimmed, +/− | ✓ | ✓ | G3 |
| Stage, Unstage, Stage all, Unstage all | ✓ | ✓ | G3 |
| Discard, asking; a new file is deleted | ✓ | ✓ says so | G3, 4.2 |
| Commit message, Commit, Pull, Push with their busy words; one at a time | ✓ | ✓ | G2, G4 |
| Commit off with nothing staged | ◆ | ✓ | G4 |
| Drag a changed file onto a chat, a terminal, notes | ✓ | ✓ | G3 |
| Refresh by hand | ◆ | ✓ | G2 |
| Diff: line numbers, stage a chunk, previous and next, "2/5" | ✓ | ✓ | G5 |
| Diff: side by side with scrolling together (wide) | ✓ | ◆ wide | G5 |
| Diff: whole file | ✓ | ◆ | G5 |
| Diff: changed words marked | ✓ | ◆ | G5 |
| Diff: CRLF against LF is not a change of every line | ✓ | ✓ | 3.4 |
| Diff: binary, no differences, +/− totals | ◆ | ✓ | G5 |
| Several diffs open at once (windows) | ✓ | – (O4) | "Open in a window" in G5 |
| History, 50 at a time, Load older; merges marked; refs | ◆ | ✓ | G6 |
| A commit: message, author, email, time, hash, files, diffs, "cut short" | ◆ | ✓ | G7 |
| Not a repository, with what to do; could not read, Try again; no project | part | ✓ | G17 |
| Git as a workbench panel; the bottom bar's Git; Ctrl K and Cru open it | ✓ | ✓ | kept |
| A diff opened in a panel stays in the workbench | ✓ | ◆ | 7.1 |
| A collaborator's Git | hidden ◆ | ✓ | G18 (O1) |
| A collaborator's Push your branch, Ask the owner to merge | ✓ top bar | ◆ | G18 |
| Asks before discarding in the page's own dialog | ◆ (browser's) | ✓ | G16 |
| **Files** | | | |
| List, breadcrumb, Up, "..", sizes, type marks | ✓ | ✓ | F1 |
| Look above the project | ✓ | crumbs only ◆ Up | F12 |
| No writing outside the project (buttons hidden) | ✓ | ◆ | F12 |
| Search with count, cap, ignored note; Esc clears | ✓ | ✓ | F2 |
| Row menu, space menu | ✓ | ✓ | F3, F4 |
| Paste in the current folder from a row's menu | ✓ | ◆ | F3 |
| New file, opens at once; "not supported by this server" | ✓ | ✓ | F3 |
| Edit the source of an SVG | ✓ | ◆ | F3 |
| Open externally, Reveal (server's own machine) | ✓ | never applies | F3 |
| Cut, Copy, Paste; one paste | ✓ | copy stays ◆ | F5 |
| Drag onto a folder: Move or Copy; onto a chat or terminal: the path | ✓ | ✓ | F5 |
| Upload several; progress | no progress ◆ | ✓ | F6 |
| Download with progress; Cancel; very large files by the browser | ✓ | no Cancel ◆ | F6 |
| Copy path; Delete, asking | ✓ | ✓ | F3 |
| Folder went away | ✓ | ✓ | F13 |
| View with colours and numbers; edit; Save; Saved | ✓ | ✓ | F7, F8 |
| Ctrl S, find, undo, folding (CodeMirror) | ✓ | keyboard ◆ Ctrl S, find | F7, F8 |
| Asks before losing unsaved text | ◆ | ✓ | F8 |
| Too large, not text: says so, Download | ◆ | ✓ | F11 |
| Pictures; zoom and pan | no zoom ◆ | ✓ | F10 |
| PDF | ✓ | ◆ (`PdfRenderer`) | F10 |
| Windows: drag, resize, snap, tile, grid, cascade, expand, front | ✓ | – (O4) | F9 |
| Opened from a chat's path, Cru, a pull from a PC ("Open the folder"), a link `#pc-open` | ✓ | ✓ | `CrundiFiles.open`, `openFolder`; `FilesOpen` |
| Two loads at once: the last one asked for wins; switching project resets | ✓ | ✓ | F1 |
| Compact page: picture, text, too large, not text, a folder, not found, download | ✓ | its bubble | F14 |

Replaced, not lost: the web's "Original" and "Modified" captions (now "Staged" or the commit's short hash, and "Working copy"); `feOpenContent` (nothing calls it).

## 9. Fixtures

Written by `scripts/gen-git-fixtures.mjs` from the real routes on `git-fixture.mjs`'s repositories (fixed names, dates and time zone, so hashes never change); `--check` in `npm run check` compares. Android's copies are byte for byte under `android/app/src/test/resources/`; `test-git-fixtures.mjs` holds them equal, line endings normalised.

- `git-graph/`: `linear`, `one-merge`, `crossing`, `octopus`, `many-branches` (12 lanes), `detached`, `two-roots`, `paged` (three pages equal one long one), each `{ commits, rows }`.
- `git/`: `geometry.json`; `repos-one`, `repos-several` (nested, a submodule, a linked worktree), `repos-doing`, `repos-error`; `info-mixed`, `info-conflicts`; `diff-*` (words, CRLF, no newline, binary, renamed, new, submodule, truncated); `refs`; `stash`; `show-merge`; `compare`; `file-history`; `blame`; `conflict-text`, `conflict-delete`, `conflict-binary`, `conflict-rebase`; `op-running`, `op-failed`; `words.json`.

Both clients draw from these: the same rows, lanes, labels and sentences.

## 10. The try's seed

`scripts/seed-git-try.mjs <dataDir> <alias> <tryFolder>`, run by `owner-try.sh up` when an alias is given, before the server starts. `scripts/try-guard.mjs` refuses anything outside the try's folder. It registers two projects:

- **`<alias>-git`** in `$TRY/gitproj`: about 60 commits on 6 branches with merges; tags; `feature/ready` (merges cleanly), `feature/clash` (certain to conflict in two files, and in a rebase); a stash; uncommitted work with several hunks in one file, a partly staged file, a rename, a new file, a CRLF file, a name with spaces and one with accents; a repository in `tools/helper` with its own changes; a submodule in `libs/shared`; a linked worktree beside it in `$TRY/gitproj-fix` holding `fix/login`; a bare "origin" in `$TRY/gitproj-origin.git`, two commits ahead, so Pull and Push are real.
- **`<alias>-two`** in `$TRY/twoproj`: not a repository itself, holding `web` and `api`, each one.

Identity is set in those repositories only. `owner-try.sh git <name>` (new) makes both again from nothing once he has taken them apart. `down` removes them with the rest. The notes for the owner name both projects and suggest what to try.

## 11. Tests

Only what a change touches, each once; the full `npm run check` and Android suite once, on the final tree. On repositories built in a temporary folder, `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_SYSTEM` pointed at an empty file, `HOME` and `USERPROFILE` set; never on this repository or any project. `git-fixture.mjs` refuses a folder outside the temporary folder or the try's.

| Test | Holds |
| --- | --- |
| `test-git-discover` | depth, ignored, limit, symlinks, nested, submodule, linked worktree under its main one, worktree as root, `above`, the four roots skipped |
| `test-git-state` | counts, renames, odd names, conflicted, unborn, detached, each operation in progress; `rev` moves on a commit, a stage, a second edit of a changed file, a fetch, a stash, and not otherwise |
| `test-git-graph` | the graph fixtures, paging, `stale`, filter, search |
| `test-git-ops` | every act of 3.3 done and undone on scratch repositories: merge (fast, no-ff, squash), rebase, cherry-pick of several, revert of a merge, the three resets, amend, branches, tags, stash by hash while another is pushed |
| `test-git-conflicts` | merge, rebase, cherry-pick, pull and stash pop; each kind; choices, whole file, text, markers, unresolve; Continue, Skip, Abort; labels in a rebase; CRLF kept |
| `test-git-remote` | a bare folder as the remote: fetch, prune, pull three ways, `diverged`, push, upstream, tags, force with a remote that moved, cancel, progress |
| `test-git-safety` | every losing act without a token is refused and changes nothing; `stale` after a change; the preview lists exactly what then goes; refs and paths starting `-`, `..`, symlinks out; credentials removed |
| `test-git-lines` | stage, unstage and discard of a hunk and of single lines, CRLF, no newline, a new file |
| `test-git-routes` | every route with `repo`, and with `worktree` (accepted, unknown, another repository's); 2 s then `op`; today's routes as recorded from the base commit; the collaborator's list; no route blocks another |
| `test-git-fixtures`, `test-git-words` | section 9; every code and question has its sentence |
| `test-git-ui`, `test-files-ui` | headless Chrome (skipped loudly without one): the fixtures at 390, 700 and 1280 and in a 367 panel; a `same` answer changes nothing in the DOM (a MutationObserver over two rounds); no timer while hidden; `getAnimations()` empty; menus by keyboard |
| Android | the fixtures to models and rows; lane geometry; diff rows, pairing and line selection; questions as sent; older server's fallbacks; `same` writes no state; no old theme object in `ui/workspace/git` or `files`; pictures of each screen of 7 at 390 and 1280 dp |

**Windows:** normalise CRLF before comparing files git checked out; set `core.autocrlf` in fixtures, once false and once true; paths with `path.join`, compared without case; `file://` remotes by `pathToFileURL`; no `chmod`, no symlink test without the right to make one; delete temporary folders with retries (`rmSync` `maxRetries`), git's object files are read-only.

## 12. Done when

| Check | Shown by |
| --- | --- |
| Git and Files of the phase card; every item of both Git cards | The table below |
| Web and Android the same, side by side at 1920 and 390 | UAT, section 7 screen by screen and section 8 row by row |
| Tested on throwaway repositories | 11 |
| Nothing discontinued | 8, `features-that-stay.md` |
| Nothing drawn while idle | 5, in review; the DOM and animation checks |
| `npm run check`, Android tests; Windows | Once on the final tree; `npm run check` on the PC too |
| UAT green, then the owner's try | 10 |

| Card item | Section |
| --- | --- |
| Find the repositories, cached, with limits | 2.3 |
| `repo` on every route, paths inside, `git-repos` | 3.1 |
| Repository list, each on its own; one looks as today | G1 to G4 |
| Phone and Android: pick a repository | G1 |
| Tests: discovery, routes, both ways compatible | 11, 3.1 |
| Worktrees: found by folder, recognised, roots skipped | 2.3 |
| Graph data and every route, `git-graph` | 3.2, 3.3 |
| Conflicts: state, per hunk, editor, Continue, Abort | 2.6, G10, G11 |
| Web: graph, details, menus, switcher, stash, conflicts | G6 to G11 |
| Phone and Android: vertical graph, sheets, the same acts | 7 |
| Safety, no unchosen force push, progress and cancel | 2.1, 2.7, 4.2 |
| Tests on scratch repositories; older clients | 11, 3.1 |
| Worktrees: any folder, git the only record, marked branches, plain words, one merge | 2.1, 3.1, G6, 4.1, `merge.js` |

**What's new** (`app/vendor/whatsnew/next/`): several repositories; the graph and what it does; resolving conflicts; staging single lines. Not the restyle.
