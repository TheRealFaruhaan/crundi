# Phase 4: worktrees under each project

Run of 30 Dec, from `f89eb277`. Rules: `next-runs.md`. Spec: `docs/worktrees.md`. This says how it is built, who owns what, the server's shape every client builds to, and the checks.

## Who owns which files

| Who | Files | Steps |
| --- | --- | --- |
| Web and server builder | `src/`, `app/`, `skills/`, `package.json`, new tests for them | 1: A, B, C and D (server). 2: E (web, compact page), What's new |
| Apps builder | `android/`, `native-v2/` | 1: D and F in both apps, then E's models and API from the shape below. 2: E's screens in both apps |
| Reviewer and tester | `scripts/seed-worktrees.mjs`, `docs/build/next-4-review/`, `scripts/owner-try.sh` | 1: G, then the server's review. 2: the clients' review |

In `src/webapp-html.js` (one owner, still by section): the rail, the project menu and switcher, the phone's project sheet, the top bar, the workbench's list of panels. Ports on the PC: Web 4720-4724, Apps 4480-4499, Reviewer 4725-4729.

## A. A worktree is a project whose folder is the worktree

`getProject(alias)` in `project-store.js` is where every route, chat, terminal, service and pane finds its folder. So a worktree gets an **alias of its own**, `<project>@<id>`, that `getProject` answers with the worktree's folder: `{ alias, path, name, parent: '<project>', worktree: { id, branch } }`. No `worktree` parameter is added to every route.

- `id` is the name of git's own record (`<common dir>/worktrees/<record>`), which stays the same when the branch or the folder changes. Used as it is when it matches `[a-z0-9][a-z0-9._-]*`; otherwise lower case, other characters as `-`, then `-` and 6 hex of its sha-1 (two records that differ only in case must not meet).
- Resolved without starting git: read the record's `gitdir` file. `getProject` is called often and must stay cheap. A real project of that alias wins. An alias whose record or folder is gone answers null.
- It is **never in `listProjects()`**: nothing that walks the projects sees more than today, and older clients get today's list.
- **What belongs to the project, not the folder**, uses the parent: Kanban, mind map, notes, media, schedules, secrets, factories, widgets, homepool grants, worker rules, the system prompt, the icon, the sidebar order. One function, `baseAlias(alias)`, applied where a request or an MCP call enters, for the owner, so no store ever holds an `@` alias of a worktree. **The folder's own:** chats, terminals, services, Files, Git, the resume list, project skills.
- Collaborators: an `@` alias is not in their `principal.projects`, so it is refused everywhere. Check that no path maps it to the parent **before** the check: `baseAlias` comes after `aliasDenied`, never before.
- A project whose folder is not the top of a main working copy (a plain folder, a sub-folder of a repository, itself a linked worktree) has no rows. A linked worktree that is itself a project in the list keeps its own project: its row names it (`project`), and opening it opens that.
- A worktree's pane that comes back after a restart (`panes.js`), a service (`alias::name`) and a scheduled message find it again by the alias.

### Every place that takes a project or an alias (Web, step 1)

Gone through: each `getProject(` and each store keyed by a project, over HTTP and MCP. **Folder** = the worktree's own (resolves `<project>@<id>` to the worktree's folder); **project** = `baseAlias` (the parent).

| Where | Decision |
| --- | --- |
| `getProject` (project-store) | Real project first; else `<project>@<id>` from git's record (no git). Gives the parent's `name`, `systemPrompt`, icon. Null while being removed (`markRemoving`), when the record or folder is gone, or the id is malformed |
| Chats (`claude-ui` create), terminals (`claude-terminals`), PC chats (`workers-chats` launch) | Folder. A PC chat's source is the worktree (its branch); its bring-back folder is named from `slug(alias)` (a per-chat folder, not a store) |
| `.mcp.json` / hooks written into a linked worktree | `ensureGitignore` puts the three names in the repository's shared `info/exclude`, never in the worktree's tracked `.gitignore`; Remove does not count Crundi-only `.mcp.json` / `.claude/settings.local.json` as lost |
| Services (`alias:name`), service cwd default, Files, Git routes, resume list, parked panes (`panes.js`), `chat-schedule` (a chat's message) | Folder |
| Project skills (`skills-store`, `skill_*`), browser drawer tabs (`browser_*`), `secret_run` cwd, `worker_run` | Folder |
| Kanban, mind map, notes (folder name), media, schedules (`schedule-store`), widgets (`projectKey`, `projectRoot`), homepool grants (`homepool-store`), system prompt (`system-prompt.js`), icon (`project-store`, `project-icon-routes`), sidebar order, factories (`factory-runner` startRun), forwards' project | Project: `baseAlias` in the store itself, so no store holds an `@` alias (notes and widgets made a folder name of it before), and at the entry for the owner: HTTP `PROJECT_LEVEL_ROUTE` (query and body `project`/`alias`), MCP every tool but the folder ones |
| Secrets (`secret_get`'s project) | Project (the request is shown in the project) |
| `markOf`, ui-sessions `projectName` | Project's colour, picture and name |
| Collaborators | `aliasDenied` first: an `@` alias is never in `principal.projects`, so every route and tool refuses it before anything maps it; the body's `project`/`alias` are checked in `readBody` as the query's are (403, the handler never goes on). `collaborators.create` refuses a worktree's alias (a worktree is never shared on its own). The unscoped `getProject` in `claude-ui` create refuses an `@` alias for a collaborator; a collaborator's service never launches under one (`services.js`); terminals and parked panes are never a collaborator's (no route, `restorableChat`). `collaboratorHidden` (worktree-roots.js) is the one list for the chat sandbox's denyRead, services and git. Their state and `/api/projects` carry no `worktrees` count, nor a worktree's chat or service |
| `/api/state`, `/api/terminals`, `/api/ui-sessions`, `/api/panes/<id>`, chat objects in notifications, the inbox and approvals | `project` is the parent's alias; a worktree's entry adds `worktree: { alias, id, branch }`. Services: `alias` the parent's, `worktree` beside it, `key` keeps the `@` alias |

## B. Reading them

`GET /api/worktrees?project=<alias>` `[&since=<rev>]` (owner only; the parent's or a worktree's alias) →

```
{ ok, rev, project, repo: true|false, branch: "dev",       // the project's own branch, null when detached
  root: "~/crundi-project-worktrees/crundi", gone: 1,       // how many Clean up would clear
  worktrees: [{
    alias: "crundi@login-page", id, name: "login-page",     // name: the branch, or the short commit
    dir, short, branch: "login-page"|null, head, detached,
    kind: "crundi"|"hand"|"factory"|"collaborator"|"worker",
    owner: { label, runId?, running?, chat?, worker? },      // label: the run's name, the person's, "PC · chat title"
    state: "ok"|"gone",                                      // gone: its folder is not there
    changes: 3,                                              // files, untracked counted; null when not read
    ahead: 2, behind: 0, against: "origin/x"|"dev",          // its upstream; without one, the project's branch
    locked: false, lockReason, doing: "merge"|null, project: "<alias>"|null, error: null|"..."
  }] }
or { ok, same: true, rev }
```

- Order on every client: Crundi's and by hand together by name, the groups (by `kind`), then the gone ones, whatever their kind.
- `kind` from the folder it lives in, real paths compared, with the same roots as `git-routes.js` `worktreeRoots()` (one list, `FACTORY_WORKTREES_DIR` and `COLLAB_WORKTREES_DIR` honoured, and `PROJECT_WORKTREES_DIR` for tests; the old collaborator root is a collaborator too). A run, person or chat that is no longer known: `label` null, still that kind.
- One worktree that git cannot read never fails the list: its row has `error`.
- `projects` in `/api/projects` and `/api/state`: each entry gains `worktrees: <n>`, read from the folder names in `<common dir>/worktrees` (no git, cached a few seconds). It decides the arrow.
- `terminals` in `/api/state`, `/api/terminals` and `/api/ui-sessions`: an entry of a worktree gains `worktree: { parent, id, branch }`. `project` stays the `@` alias. `projectName` in ui-sessions is the parent's name.
- **No polling.** A client asks when the rows come on screen (expanded, sheet or menu opened), when one of these events comes while they are shown, and when its window comes back. Event `worktrees` `{ project, rev }` after a create, remove, prune or a worktree's `git` event; a chat in it ending its turn does the same. Status is read four at a time, one read per project at once, the rest join it.
- Capability **`worktrees`**. Without it a client asks nothing and shows nothing.

## C. Changing them

`POST /api/worktrees/do` (owner only):

- `{ act: "create", project, branch, from? }` → `{ ok, worktree }`. `branch` that exists: checked out; only on a remote: a local one that follows it; else new, from `from` or HEAD. Checked by `git check-ref-format`. One checked out elsewhere is refused with where (code `checked-out-elsewhere`).
  - Folder `~/crundi-project-worktrees/<project>/<name>`: `name` is the branch with everything outside `[A-Za-z0-9._-]` as `-`, runs of `-` one, `.` and `-` off both ends, 60 at most, a Windows device name with `-1` after it, `worktree` when nothing is left. If that folder or a record of that name exists (letter case aside), `-2`, `-3`… The name never decides the branch: `a/b` and `a-b` get `a-b` and `a-b-2`.
  - The folder is made 0700 like the other roots. A create that fails leaves nothing behind, no new branch either.
- `GET /api/worktrees/remove?alias=` → what Remove would do: `{ ok, can, code?, reason?, changes: [{file, status}], moreChanges, ignored: [..], loose: [{short, subject}], closed: n, services: [names], branch, merged, into, unmerged: n, token }`.
  - `can: false` with a reason: the main working copy; a project of its own; locked (git's reason); a factory run that is not finished (`factory`); a collaborator's open session (`collaborator`); a worker chat that still exists (`worker`); a chat, terminal or service running in it, by alias or by a folder inside it (`busy`, naming them).
  - `changes` (uncommitted, untracked, an operation in progress), `ignored` (what git ignores and Remove would delete with it, such as `.env`; not `node_modules` and build output, discover.js `SKIP_NAMES`) and `loose` (commits of a detached one that no branch, tag or remote holds) are what would be lost.
- `{ act: "remove", alias, force?, token?, deleteBranch?: true|"unmerged" }`. Anything to lose needs `force: true` with the `token` of what was listed; if that changed since, 409 `stale` with the new list. It refuses again by itself, in the same breath as removing: a chat started in between counts. Closed panes and stopped services of it go with it (`closed`, `services`). Branch: only when asked; an unmerged one only with `"unmerged"`.
- `{ act: "prune", project }` → `git worktree prune`, `{ ok, cleared: [names] }`.
- **Merge back** has no endpoint of its own: the Git tab's compare for the diff and its `merge` act in the parent's project, `on` and `into` as it has them. The client says when there are uncommitted changes that are not in it, and does not offer it for a detached one or without commits to merge.
- Never `--force` twice (a locked one stays), never `rm`.

**MCP**, for the owner's chats only: `worktree_list` (project?), `worktree_create` (branch, from?, project?), `worktree_remove` (path, delete_branch?). `worktree_remove` has no force: with anything to lose it refuses and lists it, and it never deletes an unmerged branch. A chat cannot remove the one it runs in. The descriptions say: only when the person asked for parallel work in a worktree. Not listed for, and refused to, collaborators. `skills/crundi` names them.

**Collaborators:** the new root joins what `collab-sandbox.js`, `access-policy.js`, `services.js` and `webapp.js` (`hideFromCollaborators`) hide, by one list, in chats, services, terminals and git. The routes are not in `COLLABORATOR_ROUTES`; their `/api/projects` and `/api/state` carry no `worktrees` count.

## D. The two Git cards

- `cfe17c00207401d1` (1), server: a `.git` file that names a repository that is not there answers code `main-gone`, "The repository this worktree belongs to is gone", with its path, in the Git tab's info, repos and the worktree routes. Clients show the server's words already: check it on each.
- `cfe17c00207401d1` (2): each entry of `/api/git/repos` gains `label`: its name, or, when two share it, the shortest end of the path that tells them apart (`work/api`, `old/api`). The repository button shows `label`, or works the same out itself from the paths when an older server gives none.
- `312160ec33f87685`: the PC client (`git/store.rs`) and Android (`GitTabStore.kt`). The failing test first.

## E. What the person sees, the same on every client

Drawing: `next-4/rail-mock.png`. Shared controls and tokens only; icons `git-branch`, `factory`, `users`, `monitor`, `chevron-right`, `chevron-down`.

- **Arrow** on a project with `worktrees` over 0. In the 240 list and in the phone's project sheet: at the row's end, the rows open under it. In the 56 rail: a small one under the square, and it opens the same rows as a menu beside the rail. Open or not is kept per device and project; pressing the project still opens the project.
- **A row** (32 high, indented): `git-branch`, the branch (13, cut at the end), the status dot of its chats, then in mono `--t3` what applies: `3 changed`, `↑2 ↓1`. The tooltip, and the menu's one line, say it in words, with who made it and where. Gone: dimmed, "folder gone", its menu is Clean up only.
- **Groups** after them (the gone ones last), each one row, closed at first: Factory runs, Collaborators, PCs, with their count and the strongest status dot inside. An opened group's rows are the run's name, the person, "PC · chat", their branch in the tooltip.
- The **project's own dot** counts its worktrees' chats too, so one that needs an answer shows on a closed project.
- **Opened**, a worktree is like a project: its own workbench and layout, Files, Git, services, Terminal; the top bar reads `crundi / <branch>` with the project's picture. Kanban, mind map, notes, media, schedules, secrets, widgets and factories stay the project's, also for the events that refresh them.
- **The project's workbench lists its worktrees' chats** (chats, not terminals) as panels too, the branch beside the title in the panel's header and in the phone's strip. The same panel in either place, not a copy. New chat there still starts in the project.
- **Menus** (right-click, long press, and the top bar's switcher). Project: adds New worktree…. Worktree: Open, New chat, New terminal, Open in Files, Merge back…, Remove…, and for a factory's, Open the run. A row that cannot be used says why, as Icon… does.
- **New worktree…**: the branch (typed, or chosen from the list), From (HEAD by default), and the folder it will get. **Merge back…**: the diff, then the merge, by the Git tab's own views. **Remove…**: what is in the way, or what would be lost, listed; then Remove; and the branch's deletion as a tick, off for an unmerged one, with how many commits it holds.
- **Compact chat page**: the branch after the project in the header, "crundi · login-page · Working", in its "…" the same words, and Open in Crundi opens the worktree. It has no rail.
- Phone labels, desktop labels and the words of the refusals come from the server or from this text, not made up per client.

## F. Older and newer

- New client, server 1.21.11: no arrow, no request, no error. Old client, new server: chats of a worktree do not break it; what it shows for a project it does not know is looked at and written down.

## G. The try-out ground and the review

- `scripts/seed-worktrees.mjs <folder>`: repositories of its own with every kind: a factory run (running, finished), a collaborator (open session, none), a worker chat (there, gone), Crundi's, by hand, detached with loose commits, locked, folder gone, main repository gone, branch names with slashes, quotes, spaces' neighbours and other scripts, a hundred worktrees in one project, and thirty projects. Used by the tests, the review and the owner's try. Never a real worktree of this machine.
- The review: every refusal, by the button's route and by MCP, and that a changed list since the preview stops it; a collaborator against every new route, tool, alias and folder, from a chat, a service, a terminal and git; the requests and git processes of a still screen counted over a minute (none), with thirty projects; the time to open the arrow with a hundred; the four clients side by side, wide and narrow; F in both directions.

## Built (Web)

Step 1, the server (A, B, C, D server half). Files: `src/worktree-records.js` (records, no git), `src/worktree-roots.js` (the one list of roots and kinds), `src/worktrees.js` (list, create, remove, prune), `project-store.js` (`getProject`, `baseAlias`), wiring in `webapp.js`, MCP tools in `mcp-tools.js`.

Differs from, or adds to, the text above (additions only; nothing above changed meaning):
- **rev**: the event's `rev` and the list's are one sequence: a client holding the event's rev has the list. `since` saves the payload, not the git reads.
- **B**: `short` is `~/…` under the home, else the full path. `owner.running`: a run not finished, a collaborator's access open, a PC chat that exists. `gone` counts unlocked gone ones (what prune clears). A project that is itself a worktree of a gone repository: `repo: false, code: "main-gone", error, path`.
- **C, preview** also has `alias`, `dir`, `busy` (with `code: busy`: `[{ kind: chat|terminal|service, id, title }]`), `moreIgnored`, `moreLoose`; an operation under way is a `changes` entry `{ file: "", status: "in-progress", doing }`. `closed` is a count, `services` names.
- **C, refusals**: 409 `{ ok: false, code, error, preview }` with code `main`, `project`, `locked`, `factory`, `collaborator`, `worker`, `busy`, `confirm` (something to lose, no force), `stale`, `unmerged` (deleteBranch true on an unmerged branch: refused before anything is removed), `own` (MCP: the chat's own worktree). Create: 409 `checked-out-elsewhere` with `worktree`, `worktreeShort`, `branch`; 400 `bad-ref`, `not-found` (from), `not-a-repo`.
- **C, remove** answers `{ ok, removed, closed, services, branchDeleted }`. `--force` is given only when files would go (an ignored `.env` or untracked ones); loose commits alone need the token but no `--force`.
- **MCP** `worktree_remove` takes the folder, relative to the chat's folder too.
- **D**: `main-gone` also in `scripts/fixtures/git/words.json`; repos' error entries carry `code` and `path`. `label` on every `/api/git/repos` entry.

Tests (in `check:steps`): `scripts/test-worktrees-store.mjs` (records, ids, folder names, getProject, baseAlias in the stores, list order and kinds, create, every refusal of Remove, what would be lost, the races, prune), `scripts/test-worktrees-routes.mjs` (a real server, the owner and a real collaborator: every new route and tool refused to her, a worktree's alias on old routes refused, the count, the event, no git on a still screen, Remove by route and MCP, main-gone, labels). Port 0 (a free one), like the other server tests. Red before: both fail on `f89eb277` (no capability, 404); `repoPaths` of a worktree whose repository is gone answered `not-a-repo` there and `main-gone` now.

**After the review's changes** (the Director's list, kept under "Changed after the plan's review"):
- **Id** (worktree-records.js `idOfRecord(record, folder)`): `slug(record, 40) + '-' + sha1(folder git names).slice(0, 6)`, always; a hash that no longer fits answers null. Folder as git wrote it, `/` separators, so a gone one keeps its id.
- **Payloads**: `worktreeField`/`chatProject`/`withWorktree`/`serviceWithWorktree` in webapp.js. A collaborator's state and `/api/services` drop any entry with `worktree` (it names her project now).
- **Merged**: `merge-base --is-ancestor refs/heads/<branch> refs/heads/<into>` read at remove time; `unmerged` is still the count for the words. The token adds the branch's tip.
- **Factory**: `runHolds(run)` (worktrees.js): held while known and its outcome is not merged/kept/discarded (stopped and failed too; a merge undone too). Collaborator: `live = !isExpired` (revoked or expired), signed in or not.
- **Preview** new fields: `skipped: [{ file, bytes, capped? }]` (SKIP_NAMES folders git ignores, node_modules and the like: named with their size, walked async up to 50 000 entries, then `capped`; no force for these alone); an untracked folder is one `changes` entry `{ file: "notes/", status: "untracked", files: 3 }`; a repository of its own inside adds `repo: true`. The token still covers every untracked file (`--untracked-files=all`), so a change inside a folder listed once is `stale`.
- **Gone**: preview `can: false, code: "gone"`, Remove 409 `gone`; Clean up only. Count 0 when `.git` is a file (`mainCommonDir`).
- **factory-cleanup prune** and `factory-git removeWorktree`: `Git.pruneOwn(repo, root)` forgets only gone, unlocked records whose folder was in the factory root (rmSync of the record, as git does); never a whole-repository `git worktree prune`. Red before: the store test's prune check fails on the old `prune()`.
- Tests added: ids (same record name, two ids), a stale hash, runHolds, collaboratorHidden with every root outside home, gone, skipped, a folder once with its count, a nested repo, a change inside a folder, the tip, merged by a merge commit while ahead of its upstream, the factory's prune; routes: `project` the parent's and `worktree.alias` in state and ui-sessions, services' `alias`/`worktree`/`key`, Ann sees no worktree service, Ann's body naming another project refused. `scripts/test-seed-worktrees.mjs` is in `check:steps`; the file is the Reviewer's and comes with the run branch.

### Step 2 (Web): the gaps, the server review, the web page

**Shape changes for the apps** (additions; nothing above changes meaning, except the factory label):
- Preview: `ignoredFolders: [{ file: "data/", files, bytes, capped? }]`, one per ignored folder of `ignored` (the folder is still one `ignored` entry; its token entry covers the files inside, the first 2 000).
- Preview, submodules (F3): `changes` entries `{ file: "lib/s.txt", status, sub: "lib" }` and `ignored` entries `lib/.env` for an initialised submodule's own files; `loose` entries `{ short, subject, sub: "lib" }` for its commits no remote of its own has (they live in the worktree's record and go with it). A worktree with a submodule is removed with `--force` (git asks it); no `force` from the client unless something is listed.
- List rows: `loose: n` on a gone detached row (commits only it holds; 0 when none or when that commit no longer exists; **null when git could not count them**, a timeout or another error: the clients say it may hold commits).
- Prune: `{ act: "prune", project, force? }` → `{ ok, cleared: [names], kept: [{ alias, name, loose }], closed: n, services: [names] }`. A gone detached record that alone holds commits is `kept` unless `force: true`; so is one whose count git could not give, with `loose: null` (unknown is kept, never cleared: the record may be all that holds them). Each cleared record's parked panes and stopped services go, as Remove's do (F1; `closed`, `services`).
- Remove: a second remove of the same worktree while one runs → 409 `removing`, "It is being removed already" (F2).
- Create: 400 `no-commit`, "This repository has no commit yet: make one, then a worktree can start from it"; a branch held by a gone record → 409 `checked-out-elsewhere` with `gone: true`, "<branch> is held by a worktree whose folder is gone (<short>): Clean up frees it" (F16).
- Busy (F7): `busy` entries may have `kind: "process"`, `id` the pid, `title` "bash (pid 1234)": a program of the server standing in the folder though its alias is another's, such as a terminal of the project `cd`'d into the worktree. Read on Linux only, from `/proc/<pid>/cwd` of the server's own descendants (git left out), and only when nothing is found by alias. **Elsewhere (macOS, Windows) what runs in a worktree is known by its alias alone.** Clients show it as "Program bash (pid 1234)".
- Factory rows (F10): `owner.label` is "<factory> · <run title>" (the CR's title or the task's first line, 48 at most), else "<factory> · <short id>".
- `POST /api/ui-sessions/create` and `/api/terminals/create` in a worktree answer `project` the parent's and `worktree: { alias, id, branch }`, as the lists do (F12); they gave the `@` alias.
- MCP `worktree_remove` answers carry no `token`, at the top or in `preview` (F15).
- Crundi's own files (`.mcp.json` naming only Crundi's server, `.claude/settings.local.json` holding only its hooks, a `.claude/` holding only that) are no change and no loss when untracked too (its `.gitignore` lines may not have been written: a link, read-only): not in a row's `changes`, not in the preview, no reason to confirm; git is given `--force` for them. A `.claude/` that also holds the person's own files is listed, with their count (F20).
- Panes: `awayFor` (closed while idle) counts the person's presence at the parent project for a worktree's chat too.
- The chat's snapshot (`ui-history` on the socket, its `history` events, and `GET /api/ui-sessions/<id>/history`): a worktree's chat answers `project` the parent's and `worktree: { alias, id, branch }`, as the lists do (F34); it gave the `@` alias. A client takes its folder (uploads, paths, Git) from `worktree.alias ?? project`, never from `project` alone.
- Create's failure takes back only its own record (the one whose folder is its `dir`, new since the call began) and its branch only when the branch is still at the commit the call started it from and git did not refuse it as already there (Director, step 3): a worktree another made in the same repository meanwhile keeps its record, files and branch.
- **The live review (Director, step 3), for the apps** (additions; `force: true` and every earlier field keep their meaning):
  - Event `worktrees`: `{ project, rev, worktree?, count? }`. `worktree`: the alias of the one that changed (a git op, a turn end or a terminal's exit in it); none when the project itself changed: a merge, commit, pull or switch in the project's own folder that moved one of its branches tells its worktrees changed too (F49). `count`: its worktrees now, as `/api/projects` gives it, so a client that never read the list updates its arrow from the event alone (F60 d).
  - List: `GET /api/worktrees?project=&since=&worktree=<alias>`: with `worktree`, that one's status is read again and the others keep theirs from the last read, their ahead and behind fresh for all (one `for-each-ref` with `%(ahead-behind:)` where git has it, git 2.41 and later); without it, or with nothing read before, every one. The answer's shape is the same. A client asks with `worktree` for an event that names one, and for a worktree's menu as it opens (F50, F51). An event that comes while a read is under way is read after it (F48).
  - Remove with `deleteBranch: "unmerged"` (or `true` on a branch not merged) now needs the preview's `token` (the branch's tip is in it): 409 `stale` with a fresh `preview` when the branch moved since; the branch is deleted only at the tip that was shown (`update-ref -d refs/heads/<b> <tip>`), else kept (`branchDeleted: false`) (F45). A merged branch still goes without a token.
  - Prune: `force` is `true` (every gone one, as before) or `["<alias>", …]`: only those it names are cleared with their commits; any other gone one that holds commits (or whose count git could not give) is `kept` and named, as without force. Clients send the aliases they listed and the person agreed to (F58). The answer always has `closed` and `services`.
  - Preview, submodules (F47, F3): an initialised submodule's ignored files are in `ignored` (`lib/.env`) and in the token, nested submodules too (`lib/inner/.env`); an ignored folder in one is one `ignored` entry with its `ignoredFolders` entry (`lib/cache/`), a build folder in one is in `skipped`.
  - Busy: the reason is a sentence ("The chat …, the terminal … run in it. Close them first"), each busy thing once however it was found (F53, F64). Clients drop the kind word when the title already starts with it ("Chat (new)", not "Chat Chat (new)").
  - Words the server writes about a worktree name its project and branch, never the `@` alias (F61, F62): a scheduled message for a worktree that is gone ("The worktree login-page of the project Harbour is gone, so this message cannot be sent."), the needs-input and finished notifications, service up and down, homepool requests, scheduled chats, approvals: "(Harbour · login-page)" (`folderWords` in project-store.js).
  - Cost (F51, F63), measured on the seeded `trees-many` (100 worktrees, this PC, git 2.53): a full read was 1.1 s (100 status + 100 rev-list, one program each) and is 0.21 s (one `for-each-ref`, and the statuses through `git for-each-repo`: four programs of 25 statuses each; a batch git cannot read, or a git without it, falls back to one status each; collaborators' confined folders are always read one by one). A `since=` answer with `worktree=` (an event, a menu) is 0.11 s: the records (files), one `for-each-ref`, one status. A `since=` answer with nothing changed is the same reads and a `{ same: true }`. A still screen asks for nothing (no timer, no polling).

**Server, inside**: `worktreeField` is cached by alias 3 s and forgotten on every `worktrees` event (F11, `aliasCache` in worktrees.js). Remove sizes nothing and reads the token last (gap 3); a create that fails takes back only its own record (gap 1). `src/proc-cwd.js` is new (F7). F8 is in with the merge: a failed create says git's own reason (test-worktrees-store, "the failure carries git's own reason").

**Web (part E)**: `app/vendor/crundi-worktrees.js` (the store with rev/since, the words, New worktree, Remove, Clean up), wiring in `src/webapp-html.js`, `shell.css`. The folder of a chat or terminal is `worktree.alias ?? project`; project-level tabs use the project (`curBase()`), folder-level ones (Workbench, Git, Files, Services, Browsers) the opened alias. Panel headers take `tagHtml` (the branch tag); ds menus keep open on a row with `data-stay`; the Git tab's mount gained `compare(from, to)` and `merge(ref)` for Merge back; the Services tab filters by the folder; the compact chat page shows "Project · branch" (`.cp-where`). Stable attributes for scripted pictures (F43): `data-worktree-toggle="<project>"` on the arrow of the 240 list and of the phone's project sheet (with `aria-expanded`; at 390 the rail is hidden, so scope to the sheet), `data-worktree-menu="<project>"` on the 56 rail's arrow (it opens a menu), `data-worktree-row="<alias>"` and `data-worktree-kind="<kind>"` on rows, `data-worktree-group="<kind>"` on groups (with `aria-expanded`). Remove asked again (409 `stale`, `confirm` or `unmerged`, each with `preview`): the whole new list, title and tick are drawn again from it, the tick off unless merged, and only then can the new token be sent. Merge back is refused for nothing to merge only when `against` is the project's branch, and merges into the project's branch, never the row's `against`. The arrow of the 240 list is a `<button>` of its own after the project's row, laid over the room the row keeps for it (no button in a button), and keeps focus when pressed (F55); the 56 rail's menu rows and groups carry the same `data-worktree-*` hooks (F56). A row keeps the word "changed" while its name keeps 64 px; a bare count only below that, its tooltip then saying the whole line (F57). A file window of a worktree says its branch first in its header (`ctx.mark` of crundi-files.js); like another project's, it stays open across a switch of project (F60 a). A reload opens the worktree that was open (owner, a server with worktrees), or its project with "That worktree is gone" (F59). An older server: no arrow, no request. Tests: `scripts/test-worktrees-ui.mjs` (in `check:steps`: the whole page on a stub server with its event stream and socket, at 1440, 1280, 800 and 390).

## Checks at the end

`npm run check` once on the final tree on the PC (about 55 minutes), the Android suite and the `native-v2` suites once, the new tests on Windows in the VM if paths changed for it.

## Changed after the plan's review (Director, 30 Dec)

From `next-4-review/plan-critique.md`. These win over A to F above.

1. **The id.** Git reuses record names (every factory run's folder is `main`), so an alias could come to mean another worktree. `id` = the record's name as a slug (40 at most), `-`, then 6 hex of the sha-1 of the folder git's record names: `crundi@login-page-3fa91c`. Always with the hash. A folder that is moved gets another alias, as it is another folder to Claude too. An alias whose hash no longer fits answers null.
2. **`project` stays the parent.** In every payload with a chat or terminal (`state`, `terminals`, `ui-sessions`, notifications, inbox, approvals): `project: "crundi"`, `worktree: { alias, id, branch }`. Older clients then list a worktree's chats under its project, as the owner wants of the new ones. A new client takes the folder from `worktree.alias ?? project` for everything the folder owns (A). Services: `alias` is the parent's too, `worktree` beside it, and `key` keeps the `@` alias. Requests that create or open something in the worktree send the `@` alias as their project.
3. **Branch deletion.** Merged means `merge-base --is-ancestor` into the project's branch at the moment of removing, never `git branch -d`'s own idea; the token covers the branch's tip.
4. **Factory:** refused while the run is known and has no outcome (merged, kept, discarded), a stopped one too. **Collaborator:** refused while an access to that worktree has not run out and is not revoked, signed in or not.
5. **What is listed** also has: build folders (`SKIP_NAMES`) by name and size (they need no `force`, being made again), an untracked folder with its number of files, a nested repository named as one (`repo: true`).
6. **The factory's housekeeping** (`factory-cleanup.js`) runs `git worktree prune` over the whole repository every six hours, which forgets worktrees that are not the factory's. It forgets only records whose folder was in the factory's own root. How the factory cleans up its own does not change.
7. **Hidden from collaborators:** `worktreeRoots()` whole, everywhere, also when a root is not under home. The body parameter of every route is checked as the query is, and `getProject` as imported by `claude-ui`, `services`, `panes` and `claude-terminals` never answers a collaborator's request for an `@` alias.
8. A gone row has Clean up only; Remove refuses it. The arrow's count is 0 for a project whose `.git` is a file. Real paths on both sides when a folder's kind is worked out.
