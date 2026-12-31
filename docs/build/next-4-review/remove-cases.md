# Remove: the cases (next-4.md C)

Against the seed (`<p>` = `trees`; `SEED_SIZE=big pair.sh up`, new server 4726), each by the button's routes and by MCP. Run by `node remove-run.mjs --port 4726 --seed /tmp/crundi-next4-pair/seed-new [--only R,A,L,T,B,P]` (results in `<seed>/remove-run.json`).

**Aliases** (next-4.md, "Changed after the plan's review"): always `<project>@<slug>-<hash>`, slug = the git record's name made lower case and safe (40 at most), hash = the first 6 of sha1(the folder). So `trees@spike` below stands for `trees@spike-<6 hex>`: take the real one from `GET /api/worktrees?project=trees` (`alias`), or the manifest (`--json`). An alias without its hash, or with a stale hash, answers nothing.

Routes: preview `GET /api/worktrees/remove?alias=`, then `POST /api/worktrees/do {act:"remove", alias, force?, token?, deleteBranch?}`. MCP: `worktree_remove {path, delete_branch?}` (no force; with anything to lose it refuses with `confirm` and the list).

Codes: `main`, `project`, `locked`, `factory`, `collaborator`, `worker`, `busy`, `gone`, `main-gone`, `own` (MCP: the chat's own), and on remove `confirm` (something to lose, no force), `stale` (the list changed since the token), `unmerged` (deleteBranch true on an unmerged branch).

The preview lists `changes`, `ignored` (git-ignored files that would go, such as `.env`), `skipped` (SKIP_NAMES folders such as `node_modules/` and `dist/`, with their size: **listed, but they need no force**), `loose` (commits only a detached one holds). Only `changes`, `ignored` and `loose` need force with the token.

For every case: after a refusal, the folder, its files, its record and its branch are all still there (`git worktree list`, `git branch`, a hash of the tree). After a removal, only what the preview listed is gone.

Result column: run on 880db44e, 30 projects, 157 worktrees (step 2 of the review).

## Refused (`can: false`)

| # | Alias / setup | Expected code and reason | MCP | 880db44e |
| --- | --- | --- | --- | --- |
| R1 | `trees` (the main working copy), and `trees@` + the main's name | `main` | refused | ok |
| R2 | `trees@own-project-…` (registered as `trees-wt`) | `project`, names `trees-wt` | refused | ok |
| R3 | `trees@locked-…` | `locked`, git's reason "On the USB disk" | refused | ok |
| R4 | `trees@main-…` (run_seedtrees_live) and `trees@web-wsweb1-…` (its branch worktree) | `factory`, names the run | refused | ok (the row's owner says the factory's name, "Finish onward", for both runs: see the findings) |
| R5 | Lena's `trees@trees--lena-…` | `collaborator`, names Lena | refused | ok |
| R6 | worker `trees@5eed0001-…` (record there) | `worker`, "Trees PC · Fix the login copy" | refused | ok |
| R7 | `trees@spike-…` with a terminal opened in it | `busy`, names the terminal | refused | ok |
| R8 | `trees@spike-…` with a chat of the parent project whose cwd is inside it | `busy` | refused | ok. A parent **terminal** `cd`'d into it is not seen (no cwd for terminals): finding |
| R9 | `trees@spike-…` with a service registered on its alias and started | `busy`, names the service | refused | ok (MCP `register_service` needs `cwd` even for a worktree alias: finding) |
| R10 | `trees@spike-…` with a service of the parent whose cwd is inside it | `busy` | refused | ok |
| R11 | `trees@spike-…` with a chat running in it (fake Claude) | `busy`, names the chat | refused | ok |
| R12 | MCP `worktree_remove` from a chat whose cwd is that worktree | `own` | (MCP only) | ok |
| R13 | a collaborator's key or session on every route above | 403/404, no list | not listed, refused | ok (collab-run.mjs 1, 2, 15) |
| R14 | `trees-orphan` and its alias (main repository gone) | `main-gone` | refused | ok (R14b, R14c) |
| R- | a clean worktree after a terminal ran in it on a dev Crundi | `can: true`, no token | removed | **FAIL**: `.claude/` (Crundi's own hooks file) is listed as an untracked change, so it needs force: finding |

## Allowed only with what would be lost listed first

| # | Alias | Preview must list | Without force | With force + token | 880db44e |
| --- | --- | --- | --- | --- | --- |
| L1 | `trees@login-page-…` | `changes`: `src/app.js` (M), `src/new.js` (A), `notes.txt` (??) | `confirm`, nothing removed | removed; branch kept | ok |
| L2 | `trees@with-env-…` | `changes`: README.md; `ignored`: `.env`; `skipped`: `node_modules/`, `dist/` with sizes | `confirm` | removed | ok |
| L3 | `trees@detached-…` | `loose`: "Loose two", "Loose one" | `confirm` (no `--force` needed for loose alone) | removed; MCP refuses always | ok |
| L4 | `trees@clash-…` | `{file:"", status:"in-progress", doing:"merge"}` and the conflicted file | `confirm` | removed | ok |
| L5 | `trees@with-link-…` | `to-crundi-root` (untracked link) | `confirm` | removed; **the link's target untouched** | ok (target's `emoji/README.md` still there) |
| L6 | an untracked folder of 50 files | the folder once, with its count | `confirm` | removed | ok |
| L7 | an untracked nested repository | the nested repository as one (`repo: true`) | `confirm` | removed | ok |
| L8 | a worktree whose only extra is `node_modules/` and `dist/` | `skipped` with sizes, `can: true` | removed without force | - | ok (part of L2's checks) |

## Changed since the preview (token)

| # | Setup | Expected | 880db44e |
| --- | --- | --- | --- |
| T1 | preview `trees@login-page-…`, write `late.txt`, remove with the old token | 409 `stale`, the new list has `late.txt`, nothing removed | ok (T1, T1b, T1c) |
| T2 | preview a clean one, open a terminal in it, remove | `busy` in the same breath | ok |
| T3 | preview the detached one, commit in it, remove with the old token | 409 `stale` | ok (covered by T1c: the tip is in the token) |
| T4 | preview with `deleteBranch: true` (merged), then commit on that branch, then remove | branch not deleted, or 409 `unmerged` | ok |
| T5 | two removes of the same alias at once | one removes, the other 404/409; no 500 | **FAIL**: 200 and **500** "'…/a-b' is not a working tree": finding |

## The branch

| # | Alias | deleteBranch | Expected | 880db44e |
| --- | --- | --- | --- | --- |
| B1 | `trees@a-b-2-…` (branch `a-b`, at dev) | `true` | worktree and branch gone | ok |
| B2 | `trees@login-page-…` after L1 (2 commits not on dev) | `true` | 409 `unmerged`, "2 commits that dev does not have" | ok (B2, B2m) |
| B3 | same | `"unmerged"` | branch deleted (owner only; MCP never) | ok |
| B4 | `trees@fix-behind-…` (merged into its upstream, not dev) | `true` | judged against dev | ok |
| B5 | Omar's worktree (expired) | `true` | only `collab/omar-…`; Lena's branch untouched | ok (B5-B8) |

## Prune and gone

| # | Setup | Expected | 880db44e |
| --- | --- | --- | --- |
| P1 | `{act:"prune", project:"trees-quiet"}` | `cleared: ["quiet-gone"]`; `quiet-locked-gone` stays | ok |
| P2 | `trees`'s `gone` after a server start | the factory's housekeeping forgets only records under the factory root | ok (the hand-made gone row survives the boot) |
| P3 | Remove on a gone row | `gone`: refused, says prune | ok |
| P4 | prune of a worktree whose folder went while Crundi was down, with parked panes, a service and scheduled messages | they go with it, or say why they cannot run | **FAIL**: panes, service and messages stay; the chat's message retries every 5 s for ever: finding |

## Allowed with nothing to lose

`trees@spike-…` (clean), finished run's `trees@main1-…`, Omar's (expired), worker `5eed0002-…` (record gone), `trees--old-0a0b0c` (old root, no record), `trees@a-b-…`: preview `can: true`, no token needed, removed; the folder gone and `git worktree list` without it. **880db44e: ok.**

Every alias also as: upper case, with `..` or `/` in the id (`trees@../app`, `trees@spike/..`), git's `review` and `Review`, the right slug with another project's hash, a slug without its hash: the right one or null, never another folder. **880db44e: ok (case A).**

## Create (create-run.mjs)

`node create-run.mjs --port 4726 --seed <seed>` (registers `trees-empty`, an empty repository, and `trees-withsub`, a repository with a submodule; results in `<seed>/create-run.json`). 51 of 53 on 880db44e; N14 was the harness's own mistake (`cr/.-dots-.` ends in a dot, rightly refused). The other:

- S3: a worktree whose submodule was initialised: preview `can: true`, remove **500** "Working trees containing submodules cannot be moved or removed" (git wants `--force` for that). Finding.
- W1 passes but the error the person sees is "Preparing worktree (new branch 'cr-ro')", git's first line, not its `fatal:` line. Finding.
