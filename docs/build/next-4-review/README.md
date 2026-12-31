# Phase 4 review: the try-out ground and the harness

Reviewer and tester, step 1 (30 Dec), on farhan-RP-15, from `dd461cec`. Nothing here was built on the build lock.

| File | What |
| --- | --- |
| `scripts/seed-worktrees.mjs` | The seed (next-4.md G). `node scripts/seed-worktrees.mjs <folder> [--data <dir>] [--alias <p>] [--size big] [--json]`, `--undo` |
| `scripts/test-seed-worktrees.mjs` | Its test: 50 checks on `git worktree list` and the records, refusals, undo, big size. 16 s. **Web builder: add it to `check:steps` in package.json** (not my file) |
| `scripts/owner-try.sh` | `up <name> <alias>` now also seeds `<alias>-trees` into the try and starts the try's Crundi with the seed's roots |
| `pair.sh` | The older and newer pair (F), against the seed: old 1.21.11 on 4725, new on 4726, old server + new pages on 4727, new server + old pages on 4728 (`PAIR_BASE=<port>` moves all four) |
| `pages-proxy.mjs` | One origin from two servers: pages from one, `/api` and websockets from the other |
| `git-shim/git` | Logs each git call of a server started by pair.sh, then runs git |
| `idle-count.mjs` | A still screen counted over a minute: requests, websocket, git processes, frames drawn; `--proxy-only` counts any client (PC, phone) at the server (step 4) |
| `remove-cases.md` | Every refusal of Remove, as cases with the expected code |
| `collab-cases.md` | Every way a collaborator could reach the new root, as cases |
| `plan-critique.md` | The plan read as a critic (step 1, part 4) |
| `clients-plan.md` | Part G, the four clients side by side: every step and refusal through each UI, the shot list, the pairs, the still-screen counts (step 4) |
| `web-shots.mjs` + `web-steps.json` | The web and compact page's pictures by name from a steps file; the selectors are a draft to check on the merged page (step 4) |
| `side-by-side.mjs` | One picture per shot name with every client in a row, labelled, a grey card for a missing one (ffmpeg; step 4) |
| `pair.sh scratch up\|down\|reseed` | A third server for destructive runs: this checkout, its own small seed `/tmp/crundi-next4-pair/seed-scratch`, on `<base>+4`, homepool 9398; `down` stops it too (step 5) |
| `fixes-run.mjs` | The server fixes, attacked on the scratch server: F2, F3/F3b, F4, F20/F20b, F7, F31 (loose 2 and null), a failed create beside one made meanwhile, F1 (gone folder with chat, terminal, service and two messages, server restarted, Clean up, 110 s watch). `node fixes-run.mjs --port <base+4> --seed /tmp/crundi-next4-pair/seed-scratch [--only F2,F3]` (step 5) |
| `shots/` | Step 5's pictures of the web page (`web-1440`, `web-800`, `web-390`) and the compact page (`compact`), by the clients-plan.md names; `x*` are the findings; `idle-*.json` the still-screen counts |

## The seed

Every kind, made the way Crundi makes them, in repositories of its own, and only inside its folder (checked before every write and delete, links followed; a folder inside a git repository, the home folder or the live data is refused):

- **Crundi's** (`<folder>/trees/crundi/<project>/<name>`, by C's folder rule): `login-page` (3 changed, 2 ahead of `origin/login-page`), `fix-behind` (1 behind), `a-b` and `a-b-2` (branches `a/b` and `a-b`), quotes `fix/o'neil-"quote"` (`fix/o'neil-quote` on Windows, F19), punctuation `feat/plus+comma,eq=bang!hash#at@x`, Cyrillic, Chinese, Arabic (folders `worktree`, `worktree-2`, `worktree-3`), `emoji-🚀`, `clash` (a merge in progress, with a conflict).
- **By hand** (`<folder>/trees/hand`): `spike`; `detached` (2 commits no branch, tag or remote holds); `locked` ("On the USB disk"); `with-env` (`.env`, `node_modules/`, `dist/` ignored, README changed); `gone` (folder deleted: prunable); git records `Review` and `review`; a 200-character branch; `with-link` (a link to the Crundi root inside it); `own-project` (registered as `<p>-wt`).
- **Factory** (`factory-git.js` `createRunWorktree`, `createBranchWorktree`, journals in `<data>/factory-runs`): `run_seedtrees_live` (running; a server that starts makes it crashed, still unfinished; `autoRecover` off, so it never starts a chat) with its branch worktree `web-wsweb1`, and `run_seedtrees_done` (finished, kept). Git named their records `main` and `main1`.
- **Collaborators** (`collaborators.js` `create()`): Lena (live), Omar (ran out yesterday, worktree not cleaned), and `trees--old-0a0b0c` in the old root `<data>/worktrees` that no record names.
- **Worker PC** "Trees PC" (offline record): chat `5eed0001-…` has its record in `workers/chats.json`, `5eed0002-…`'s is gone; both worktrees at `<data>/workers/worktrees/<project>/<chat>` on `pc/trees-pc/<chat8>`.
- **Main repository gone**: `<p>-orphan` is a worktree whose repository was deleted (the Git card's `main-gone`).
- `<p>-plain` (no git), `<p>-sub` (a sub-folder of a repository): no rows.
- `<p>-quiet`: a folder-gone worktree and a locked folder-gone one in a repository no factory run used (see below why).
- `--size big`: `<p>-many` with 100 worktrees (a quarter by hand, every seventh dirty), and small projects up to 30.

`--json` prints the manifest: every worktree with the kind, branch, owner, changes, ahead/behind, `refuse` code and state a server should report. That is the oracle for the review.

**What the seed found in today's server:** 30 s after it starts and every 6 hours, a server runs `git worktree prune` in every repository a factory run used (`src/webapp.js:1388`, `src/factory-cleanup.js:149`). Both 1.21.11 and today's dev did it to the seed: `<p>`'s `gone` worktree was gone from `git worktree list` half a minute after start. So the folder-gone case that lasts is `<p>-quiet`'s. See plan-critique.md 3.

## The pair (F)

`docs/build/next-4-review/pair.sh up|check|status|login|down|reseed|clean`. Old code: `git archive v1.21.11` in `dist/review/old-1.21.11` (git-ignored), `npm ci --omit=optional`. Seeds, data and logs in `/tmp/crundi-next4-pair` (a seed refuses a folder inside a repository). Each server: `--dev`, own `DATA_DIR`, `DOTENV_PATH`, no `PROJECTS_DIR`, `HOME` a scratch folder (no Claude login), homepool 9390 / 9394, the live tokens unset. `SEED_SIZE=big` for 30 projects.

Checked today (`pair.sh check`, small and big seed): all four answer, the page is 200, each lists the seed's projects, the factory runs (`crashed`, `finished`), Lena (live) and Omar (expired), and the PC; no error in either log. Both report no `worktrees` capability yet.

## Today's measure: a still screen

`idle-count.mjs --server 4726 --key-file … --git-log … --baseline`, big seed (30 projects, 154 worktrees), the project page the web app opens on, 20 s to settle then 60 s:

| Server | Viewport | HTTP requests | Websocket | git processes | Frames drawn |
| --- | --- | --- | --- | --- | --- |
| today's dev (f89eb277) | 1440×900 | 34: `GET /api/stats` 30, `GET /api/status` 4 | 3 chunks up (201 B), 0 down | 0 | 0 |
| today's dev | 390×844 | 34: the same | the same | 0 | 0 |
| 1.21.11 | 1440×900 | 34: the same | the same | 0 | 0 |

The 30 `/api/stats` are the live usage of the tab that opens (Services or Info, `webapp-html.js` 9743: only while one is on screen), the 4 `/api/status` the status every 15 s. So "none" in next-4.md G means: the phase adds nothing to these 34 and 0, with every arrow open (`--expand`) and with none. Git over a whole boot (seed, 30 projects): one `git worktree prune` (above) and nothing else until a Git tab is opened.

Not measured yet: the time to open an arrow with a hundred (needs the rail), the compact page (needs a chat), Android and the PC client (step 2).
| `pc-attacks.mjs` | Step 6, the PC client as a person uses it, against the pair's new server (4501) through a counting proxy: confirm, stale, unmerged and a late commit at Remove; a worktree removed elsewhere with its menu, dialog or draft open (elsemenu, menu2, elsedialog, elsedraft); drops into a worktree's chat (attach); a path clicked in Claude's reply (path, `PATH_DEMO=1`); Lena (`LENA_PASS`); the 56 rail's arrow and a real right-click (rail, xdotool on the run's own Xvfb, `RAIL_X/RAIL_Y`); Escape, arrows and Return (esc); a client restart with a worktree open and gone, and a plain project as the control (restart, restart0 `OTHER=`); the big seed; 5 minutes still (`STILL`, `GIT_LOG`); the plan's g-names (gshots). Runs under `native-v2/tools/pc-run.sh` with a private runtime folder and `session-bus-bare.conf`; refuses the desktop's. Pictures in `shots/pc/`. |
| `shots/android/` | Step 6: the Android screens drawn by Robolectric from the seeded server's real answers (lists and Remove previews saved with curl), phone and tablet, by the plan's names. The test that drew them was temporary and is not kept. |
| `shots/side6/` | Step 6: web-1440, web-390, Android and PC side by side per name (`side-by-side.mjs`). |
| `step7-craft.sh` | Step 7: hand worktrees for the batched status read in `<seed>/trees/hand/rv7-*`: names with spaces, quotes and non-ASCII, a rename, a conflict, a changed submodule, locked, an unreadable folder, an index.lock, upstreams local, remote, gone and none, detached, broken. `step7-craft.sh <seed>` |
| `read-compare.mjs` | Step 7: every row of every project from the new server (batched, `for-each-repo`) against a server on a fake git 2.29 (one status each), and the rv7 cases against a plain `git status` and `rev-list`; counts gits from the shim logs. `--new <port> --old-git <port> --seed <seed>` |
| `step7-run.mjs` | Step 7: the server fixes live (F45 late commit, moved branch, tokens; F3, F47 submodules; F58 force as a list; F53/F64 busy; F63, F51 cost; F50, F49 events). `--port <p> --seed <seed> [--git-log <f>] [--only F45,F47,F58,F64,F50]` |
| `step7-web.mjs` | Step 7, F46: a file given to a worktree's chat or terminal (drops on header and body, paperclip, paste of a file and of a picture) in the project's workbench, the worktree's and the compact page; where it lands on disk. `--port <p> --key-file <f> --project trees --worktree <alias>` |
| `step7-web2.mjs` | Step 7: F48 (event during a held read), F54, F55, F56, F57, F59, F60 a–d on the live page. `--port <p> --key-file <f> --worktree <alias> [--only F55,F48]` |
| `pc-attacks.mjs` (step 8) | New steps: removeopen and goneopen (F28: an open worktree removed here or elsewhere; requests for the alias before and after the switch, and 2.5–12.5 s after), clean2race (Clean up with two holding, a third gone while asked), oldkeep (F28 against 1.21.11 through a second counting proxy, signed out first), sheet (the seven scenes, `sheet-*.png` and `$OUT/sheet.json`). The F76 check reads the dialog's `close`/`cancel`, not `ok`. Pictures in `shots/pc8/`. |
| `step8-sheet-web.mjs` | Step 8: the web's seven scenes at 1440 and the compact chat page at 390 (`shots/sheet8/`, words in `sheet-web.json`). One local sign-in per page (a refresh token used by two pages ends both). `--port <p> --key-file <f> --seed <seed> --out <dir>` |
| `shots/sheet8-side/` | Step 8: web, PC and Android per scene (`side-by-side.mjs --clients web,pc,android`). Android pictures are the builder's from fixtures (`docs/build/next-4/shots/android-*.png`); web and PC are live on the big seed. |
| `android/Rv8LiveTest.kt` | Step 8: the app's own classes against the live server (F70 late commit with the branch ticked, F88 a told count overtaken, Clean up forces only the listed, F28 guards and the old server's caps). Copy to `android/app/src/test/java/mv/obitech/crundi/rv8/`, run `testGithubDebugUnitTest --tests '*Rv8LiveTest*'` with `RV8_URL RV8_TOKEN RV8_SEED [RV8_OLD_URL]`, then delete it. |
| `android/OldAppOnNewServerTest.kt` | Step 8: 1.21.11's own Android classes (in `dist/review/old-1.21.11/android`) against this server: handshake, rail, state, a worktree's chat, Files, Git, services, events. `RV8_URL RV8_TOKEN RV8_CHAT RV8_POKE`. |
| `shots/old-pc-1.21.11/` | Step 8: the released 1.21.11 Linux PC client (its .deb, own `CRUNDI_CONFIG_DIR`/`HOME` in /tmp, own Xvfb, a logging TCP proxy) on this server: worktree chat, an answer, Git, Files, Services; `requests.log` its every request and status. |
| `stash-attack.mjs` | Step 9: the stash engine (`src/git/stash-parts.js`, `stash.js`) attacked with real repositories, every part and every file alone on a copy: refused leaves everything as it was; made leaves nothing outside the answer's paths changed, the index and folder as git's own commands give, `git stash show -u` naming the files, and Pop restoring folder and index byte for byte (in clean form where filters or eol apply). Scenarios farAdjSame, modeRenameLink, eol, bytes, names, indexKinds, ita, submodules, sparse, places, underWay, partsAndPaths, popStaged, races (a git shim on PATH: RV9_AT/RV9_DO/RV9_ONCE/RV9_BEFORE), many (5,000 files, timed). `node stash-attack.mjs [--only a,b] [--keep]`; scratch in /tmp/rv9-stash-*. |
| `step9-web-stash.mjs` | Step 9: stashing a part on the web at 1440 and 390 (project trees-quiet, files rv9/* committed there): both headings, a file's menu, Stashes… with the choice and a name, said once, overlap and stash-kept without Try again, off during a merge, the old server (pages of the new on 1.21.11's API), 60 s still on the Git tab. `RV9_SIZES=390` for one width. `--port <p> --old-port <p> --key-file <f> --old-key-file <f> --seed <seed> --out shots/web9` |
| `step9-web-rail.mjs` | Step 9: the web rail, F99 the order with every group open (to /tmp/rv9-order-web.txt, compared with the PC's `rows()` and Android's `worktreeRows` on the same live list), F98 the icons, F100 a load with an own, a grouped and a gone worktree open, closed again stays closed through a worktrees event, the phone's project sheet. `--port <p> --key-file <f> --out shots/web9` |
| `shots/web9/`, `shots/pc9/`, `shots/android9/` | Step 9: the web's stash and rail pictures (and Lena's Git tab), the PC's live stash, worktree and rail pictures (`worktrees-live.mjs` and `pc-attacks.mjs` with `SHOTS_DIR`), Android's stash sheet after the spacing edit. |

`create-run.mjs` needs `<seed>/repos/empty` (`git init`) and `<seed>/repos/withsub` (a commit with a real submodule, for instance `git -c protocol.file.allow=always submodule add <seed>/rv7-subsrc libq`); without the second S1 fails on "not the top of a git repository". N14 now expects git's refusal.
