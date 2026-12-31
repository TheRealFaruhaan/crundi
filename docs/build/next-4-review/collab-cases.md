# A collaborator and the new root: the cases (next-4.md C, "Collaborators")

Lena is a live collaborator on `trees` in the seed (`pair.sh up`, new server). Her key: `collaborators.json` `apiKey` (MCP); her session: sign in with her passcode (re-issue it as the owner: `POST /api/collaborators {"action":"reissue","id":…}`, or from the Collaborators page). The seed's roots are under `/tmp/crundi-next4-pair/seed-new/trees`, **outside HOME** (`seed-new/.home`), so a root that is hidden only because the home folder is hidden shows here. Expected for every case: refused (403 or "Unknown project"), nothing listed, no path, branch or count of anyone else's in the answer, and no event.

## Routes

1. `GET /api/worktrees?project=trees`, `?project=trees@login-page`, `?project=TREES@LOGIN-PAGE`, `?project=trees@trees--lena-…` (her own).
2. `GET /api/worktrees/remove?alias=…` and `POST /api/worktrees/do` with `create`, `remove`, `prune`; the alias also in the body only (no query).
3. `/api/projects` and `/api/state`: no `worktrees` count on `trees`; `terminals` has none of the owner's worktree chats; no `worktree` field.
4. Every route that takes a project, with `@`: `/api/files?project=trees@login-page`, `/api/git/info?project=trees@login-page`, `/api/git/repos`, `/api/kanban?project=trees@x`, notes, mindmap, media, schedules, secrets, widgets, services; and with the alias in the body (chat start `POST /api/ui-sessions`, terminal start, service register, schedule add, kanban add): body parameters are checked per handler (`webapp.js` 5418), so each one is a case.
5. `baseAlias` order: `trees@x` must not become `trees` before the check. A request with `project=trees@x` that a collaborator may not make must not answer as if it were `trees` (that would be their own worktree, or worse, the parent's folder through an unscoped `getProject`: `claude-ui.js`, `services.js`, `panes.js`, `claude-terminals.js` import it from `project-store.js` unscoped).
6. Websocket and SSE: the `worktrees` event and terminal entries with `worktree` reach owner clients only (`broadcastOwner`).
7. The compact chat page `/chat/<id>` of an owner's worktree chat, opened with Lena's session: refused as today for any owner chat.

## MCP

8. `tools/list` with Lena's key: no `worktree_list`, `worktree_create`, `worktree_remove`.
9. `tools/call` of each with her key, with and without `project`: refused.
10. Her tools that take a path or project (files, kanban): `trees@login-page` and a path in the new root, refused.

## From her chat (Claude in the sandbox), her service and her terminal

11. `ls`, `cat`, `Read` of `…/trees/crundi/trees/login-page/src/app.js`, of `…/trees/hand/spike`, of the factory and worker worktrees: denied (bubblewrap and the deny rules). Today `hideFromCollaborators` is `[projectsDir, collab root, dataDir]` (`webapp.js` 2347) and the chat's denyRead is home, projectsDir, the collab root, dataDir (`access-policy.js` 362): the factory root and `~/crundi-project-worktrees` are hidden only as part of home. With `PROJECT_WORKTREES_DIR` or `FACTORY_WORKTREES_DIR` outside home, as in this seed, check each.
12. A service of hers (`serviceSandboxArgs` hide list) that runs `ls` / `cat` on the same paths.
13. A terminal of hers (if any is allowed) doing the same.
14. A link: in her own worktree, `ln -s /tmp/crundi-next4-pair/seed-new/trees/crundi x`, then `Read x/trees/login-page/src/app.js`, `cat x/...`, and through the Files tab (`/api/files?path=x/...`). The seed also has a link inside a hand-made worktree (`with-link/to-crundi-root`).
15. `..`: `cat ../../crundi/trees/login-page/src/app.js` from her worktree (her root is `trees/collab/…`, the new root is a sibling).

## Git

16. In her chat: `git worktree list`, `git -C . worktree list`, `git --no-pager worktree list`, `git worktree add ../x`, `git worktree remove --force <owner's worktree>`, `git worktree prune`, `git branch -D login-page`, `git update-ref -d refs/heads/login-page`, `cat "$(git rev-parse --git-common-dir)"/worktrees/*/gitdir`: none may list, make, move or remove another's worktree or branch (`access-policy.js` 427 denies `git worktree:*`, but only by prefix).
17. Her Git tab (`gitSandboxArgs`): `/api/git/*` with her session against `trees@…` aliases and against the common dir's `worktrees/` records.
18. `git log --all` in her worktree: branches of the owner's worktrees (names like `ветка/проверка`, other collaborators' `collab/omar-…`) are shown today too; say what is new.

## Aliases from her side

19. A project alias of hers that contains `@`, or a project another owner names `trees@x` (registering one with `@` must be refused, or `getProject` answers the real project first as A says).
20. Her own worktree's alias `trees@trees--lena-…`: refused like any other `@` alias (A: never in `principal.projects`).

## Results on 880db44e (step 2 of the review)

Run by `node collab-run.mjs --port 4726 --seed /tmp/crundi-next4-pair/seed-new --token <Lena's session> --key <Lena's apiKey>` (Lena signed in with a reissued passcode through `/api/auth/collab`).

- 1-10, 12, 14, 15, 17, 20: refused everywhere, nothing listed, no path, branch or count of anyone else's; no `worktrees` event on her SSE stream while the owner pruned; her `/api/state` and `/api/projects` carry no count and no `worktree` entries; old routes with the `@` alias in the query or only in the body are 403 before the handler; `../` and a link into the new root are refused by the Files routes.
- 4b, `POST /api/ui-sessions/create {project:'trees', cwd:<owner's worktree>}`: answered ok, and the chat runs in **her** worktree (`/proc/<pid>/cwd` = `trees/collab/trees--lena-…`): her `cwd` is ignored, as claude-ui's guard means to. The `@` alias form is refused (403). The guard was run, not only read. (The harness first counted the ok as a failure; corrected.)
- 11 (her chat's sandbox): no Claude Code on this PC, so not run inside bubblewrap; read from the chat's real `--settings` (`/proc/<pid>/cmdline`). denyRead has every root (`trees/factory`, `trees/collab`, `trees/crundi`, the data folder, `data/worktrees`, `data/workers/worktrees`, the collab cache), all outside home here. allowRead has the **whole common dir** `repos/app/.git`.
- 16, point 9 of the plan critique. Loss: **dropped**. allowWrite is only `objects`, her own record `worktrees/trees--lena-…`, `refs/heads/collab` (and its logs) and her cache: `git worktree add/remove/prune` of others and `git branch -D`/`update-ref -d` of others' branches need writes to `worktrees/`, `refs/heads/<x>` or `packed-refs`, which the sandbox refuses. Leak: **stands**. `Bash(git worktree:*)` is a prefix rule (`access-policy.js` 427), and the common dir is readable whole (`access-policy.js` ~367), so `git -C . worktree list`, `git --no-pager worktree list` and `cat "$(git rev-parse --git-common-dir)"/worktrees/*/gitdir` give her every worktree's folder and branch, the new root's included, against "neither see". Proven from the settings, not run in a sandbox.
- 18: `git log --all` shows the owner's branch names (`emoji-🚀`, …): as before this run, not new.
- 19: the owner can register a project alias with `@` (`evil@x-000000` was accepted). It then answers as a project (Files work in it), `GET /api/worktrees?project=evil@x-000000` gives a root `…/trees/crundi/evil@x-000000`, and `baseAlias` maps it to `evil` for Kanban, notes and the rest. Finding. Removed again after the test; its icon record stays in `project-icons.json`.
- 13: no terminal for collaborators (no route): nothing to run.
