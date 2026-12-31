# Part G: the four clients, side by side (the plan)

Reviewer and tester, step 4 (30 Dec), on farhan-RP-15, from `28d6db5f`. Written before Web and Apps are merged, so it can start the moment they are. It reuses the step 1 harness (README.md): the seed, `pair.sh`, `idle-count.mjs`, and the server-level cases (`remove-cases.md`, `collab-cases.md`, `remove-run.mjs`, `create-run.mjs`, `collab-run.mjs`). What G adds is the same cases **through each client's UI**, the pictures, and the counts.

The four clients: **web** (the main page at 1440×900 and 390×844), the **compact chat page** (`/chat/<id>`, 390×844), **Android** and the **PC client**. "Pass" is next-4.md E and C, the section "Changed after the plan's review", and the seed's manifest (`seed-worktrees.mjs --json`: every row's kind, branch, owner, changes, ahead/behind, `refuse` code).

## 0. Before

1. `git log -1` is the merged commit the Director names. Read next-runs.md again.
2. Ports: the step's own. `PAIR_BASE=<first> pair.sh` puts the four servers on `<first>` to `<first>+3`. `idle-count.mjs --listen <first>+4`. Nothing on 80, 443, 8888, 22, 53, or 7480-7599.
3. Builds go through the build lock only, one at a time. **PC client:** `native-v2/tools/pc-build.sh` (shared `CARGO_TARGET_DIR`); no build of mine if the Apps builder has one at the merged commit. **Android:** `./gradlew --no-daemon` with `JAVA_HOME`/`ANDROID_HOME` as next-runs.md says, under `timeout`.
4. A clean ground: `PAIR_BASE=… pair.sh reseed` (big: `SEED_SIZE=big`). A seed reused from an earlier step still has its parked shells and chats, and the page opens on them (seen today: the web page opened on `trees-wt`'s shell).
5. Clients run in their harnesses, never on the owner's desktop:
   - web and compact page: the server's headless Chrome (`web-shots.mjs`, `idle-count.mjs`);
   - PC client: Xvfb with its own runtime folder and bus (`native-v2/test/worktrees-shots.mjs` explains why);
   - Android: Robolectric/Roborazzi (Pixel 7, 412×915 dp), since this PC has no emulator image and no device. See 6 for what that leaves open.

## 1. The ground: the seven kinds and the big one

`pair.sh up` (small) and then `SEED_SIZE=big pair.sh reseed` (30 projects, `trees-many` with 100).

| Kind (CR "Done when") | Seed rows (project `trees` unless named) | Expected |
| --- | --- | --- |
| factory run | `main-…` (run_seedtrees_live, running), `web-wsweb1-…` (its branch), `main1-…` (run_seedtrees_done, kept) | group "Factory runs", the run's name; Remove refused `factory` for the live one |
| collaborator | Lena's (live), Omar's (expired), `trees--old-0a0b0c` (old root) | group "Collaborators", the person; Remove refused `collaborator` for Lena |
| worker PC | `5eed0001-…` (chat there), `5eed0002-…` (chat gone) | group "PCs", "Trees PC · chat"; refused `worker` for the first |
| Crundi's | `login-page` (3 changed, ↑2), `fix-behind` (↓1), `a-b`/`a-b-2`, quotes, punctuation, Cyrillic, Chinese, Arabic, emoji, `clash` (merge in progress) | rows by name, with `3 changed`, `↑2 ↓1` |
| made by hand | `spike`, `detached` (2 loose), `locked`, `with-env`, `Review`/`review`, 200-character branch, `with-link`, `own-project` (= project `trees-wt`) | rows by name, Crundi's and by hand together |
| folder gone | `trees-quiet`'s two (one locked) | dimmed, "folder gone", menu Clean up only |
| main repository gone | project `trees-orphan` | its Git tab: "The repository this worktree belongs to is gone", with its path |

Projects with none (`trees-plain`, `trees-sub`, `trees-03`): no arrow.

## 2. The pictures: same names, same sizes

Folder `docs/build/next-4-review/shots/<client>/<name>.png`, clients `web-1440`, `web-390`, `compact`, `android`, `pc`. Then `side-by-side.mjs --shots shots --out shots/side` lays each name out in a row at one height, with a label above each and a grey card saying "none" where a client has none. Sizes:

- web-1440: 1440×900, device pixel ratio 1.
- web-390 and compact: 390×844, mobile.
- android: 412×915 dp (Robolectric Pixel 7, 420 dpi; Roborazzi writes it at device pixels).
- pc: a 1440×900 window under `xvfb-run -s "-screen 0 1440x900x24"`.

| Name | What is on screen | web | compact | android | pc |
| --- | --- | --- | --- | --- | --- |
| g01-rail-closed | `trees` with its arrow, closed; `trees-plain` without one | ✓ | - | project sheet | ✓ |
| g02-arrow-open | the rows under `trees`, in next-4.md B's order | ✓ | - | sheet | ✓ (240 list) |
| g03-groups-open | Factory runs, Collaborators and PCs opened | ✓ | - | ✓ | ✓ |
| g04-gone-row | `trees-quiet`: dimmed "folder gone" | ✓ | - | ✓ | ✓ |
| g05-row-words | the tooltip (desktop) or the menu's one line (phone) of `login-page`: changes, ahead, who and where | ✓ | - | ✓ | ✓ |
| g06-wt-menu | a worktree's menu: Open, New chat, New terminal, Open in Files, Merge back…, Remove… | ✓ | - | long press | ✓ |
| g06b-factory-menu | the same with Open the run | ✓ | - | ✓ | ✓ |
| g07-project-menu | the project's menu with New worktree… | ✓ | - | ✓ | ✓ |
| g08-new-worktree | New worktree…: branch, From, the folder it will get | ✓ | - | ✓ | ✓ |
| g09-new-refused | create `fix/behind` (checked out elsewhere): the server's words with where | ✓ | - | ✓ | ✓ |
| g10-opened | `login-page` opened: top bar `trees / login-page`, the project's picture, its own workbench | ✓ | - | ✓ | ✓ |
| g11-project-chats | the project's workbench listing a worktree's chat, the branch beside the title (phone: in the strip) | ✓ | - | ✓ | ✓ |
| g12-remove-clean | Remove… on a clean one (`a-b-2`): nothing to lose, the branch tick | ✓ | - | ✓ | ✓ |
| g13-remove-lose | `with-env`: changes, `.env` ignored, `node_modules/` and `dist/` skipped with sizes | ✓ | - | ✓ | ✓ |
| g13b-remove-loose | `detached`: the two loose commits | ✓ | - | ✓ | ✓ |
| g13c-remove-unmerged | `login-page` with the branch tick off, "2 commits dev does not have" | ✓ | - | ✓ | ✓ |
| g14-refused-busy | `spike` with a terminal in it: refused, naming it | ✓ | - | ✓ | ✓ |
| g15-refused-factory / g16-refused-collaborator / g17-refused-worker / g18-refused-locked / g18b-refused-project | each refusal's words | ✓ | - | ✓ | ✓ |
| g19-stale | a file written after the preview: the new list | ✓ | - | ✓ | ✓ |
| g20-cleanup | `trees-quiet`'s gone row: Clean up only, then the rows after it | ✓ | - | ✓ | ✓ |
| g21-narrow-rail | the 56 rail: the small arrow under the square and its menu | ✓ (collapsed rail) | - | - | ✓ |
| g22-main-gone | `trees-orphan`'s Git tab | ✓ | - | ✓ | ✓ |
| g23-merge-back | Merge back…: the compare view, then the merge | ✓ | - | ✓ | ✓ |
| g24-compact-header | a chat in `login-page`: "trees · login-page · …", its "…" menu, Open in Crundi | - | ✓ | - | - |
| g25-big-arrow | `trees-many` opened (100 rows), and the time it took | ✓ | - | ✓ | ✓ |
| g26-new-on-old | new client on 1.21.11 (`<first>`, or `<first>+2` for the web): no arrow, no error | ✓ | ✓ | ✓ | ✓ |
| g27-old-on-new | old client on today's server (`<first>+1`, or `<first>+3` for the web): the worktree's chats under `trees` | ✓ | ✓ | (6) | (6) |
| g28-collaborator | Lena signed in: her project, no arrow, no row, no menu item | ✓ | ✓ | ✓ | ✓ |

**Scripted:**

- web and compact: `web-shots.mjs --steps web-steps.json` (once at 1440, once with `--width 390 --height 844`). `web-steps.json` is a draft: its selectors (`data-worktree-toggle`, `data-worktree-row`, `data-worktree-group`, `data-worktree-kind`) are a proposal to the Web builder, checked against the merged page first. A step whose selector finds nothing fails by name, and the picture is kept, so a wrong selector is seen and never taken for a pass.
- pc: `native-v2/test/worktrees-shots.mjs` (the Apps builder's), pointed at the seeded server rather than its fixtures. One run with the shot names above, `SHOTS_DIR=shots/pc`.
- android: `WorktreesScreens.kt` (Roborazzi), from **real answers**: the seeded server's `/api/worktrees?project=trees`, `/api/worktrees/remove?alias=…` for each case and `/api/projects`, saved as fixtures (`curl -H "X-Api-Key: …"`) with the shot names. Then `exportScreens -PscreensDir=shots/android`.

Before laying the pictures side by side, check each client's own picture first: the right project, the right row, at rest (no spinner).

## 3. Every step and every refusal, through each UI

Each row is done in every client, from its own menu or button (not by the route), and is passed only on the picture plus the server's answer (`pair.sh` logs each request). The cases and seed rows are `remove-cases.md`'s and `collab-cases.md`'s; here is what each client must show.

| Case | Do | Every client must |
| --- | --- | --- |
| open the arrow | press it; press the project | rows open; the project still opens on its own press; open or not kept per device and project after a restart of the client |
| order | - | Crundi's and by hand together by name, then the groups (closed at first, with count and the strongest dot), then the gone ones |
| project's dot | a chat in `login-page` waiting for an answer, `trees` closed | `trees`'s dot shows it |
| open a worktree | row, or menu Open | folder things (chats, terminals, Files, Git, services, attachments) in the worktree; project things (Kanban, mind map, notes, media, schedules, secrets, widgets, factories, icon) the project's |
| New chat / New terminal in it | menu | its `cwd` is the worktree (the server's `/api/ui-sessions`, `/api/terminals`: `worktree.alias`) |
| Open in Files | menu | Files at the worktree's folder |
| New worktree… | type `g-new`, From HEAD, Create | created; the rows refresh by the `worktrees` event; the typed name survives a refresh that lands while typing |
| create refused | `fix/behind` (`checked-out-elsewhere`), `bad..name` (`bad-ref`), From `nosuch` (`not-found`), in `trees-plain` (`not-a-repo`, or no menu item), in `trees-empty` (F16's words) | the server's words, with where; the dialog keeps what was typed |
| Remove…, refused | R1 main (no Remove item, or its why); R2 `project`; R3 `locked`; R4 `factory`; R5 `collaborator`; R6 `worker`; R7, R9, R11 `busy` (terminal, service, chat); R14 `main-gone`; a gone row (`gone`, Clean up only) | the reason in words, naming what is in the way; no Remove button to press |
| Remove…, something to lose | L1 to L7 | the list first, then Remove (force with the preview's token); `skipped` alone needs no force |
| stale | T1: preview, write `late.txt`, Remove | 409 `stale` shown with the new list; nothing removed |
| busy in between | T2: preview clean, open a terminal in it, Remove | refused `busy` |
| branch | B1 (tick on: gone), B2 (tick off for unmerged, the count), B3 (only after turning it on and saying so) | the tick and its words as E says |
| removed while open | open `spike` in a second window/tab, Remove it from the first | the second leaves the worktree (to the project) and says so; no tab left on a missing folder |
| two at once | Remove the same worktree from two clients | one removes, the other is told (F2: the server's 500 must be gone first) |
| Clean up | `trees-quiet` | `cleared` names; the gone rows go; locked gone stays |
| Merge back… | `login-page` after committing its changes; `detached` | the Git tab's compare and merge in the parent; the uncommitted warning; not offered for detached or nothing to merge |
| collaborator | Lena on each client (`pair.sh login`, then her passcode) | no arrow, no rows, no New worktree…, her own worktree is just her project; `collab-cases.md` 1–15 still refused at the server |

## 4. Older and newer (F), both ways

| Pair | Web | Compact | PC client | Android |
| --- | --- | --- | --- | --- |
| new client, 1.21.11 server | `<first>+2` (new pages, old API) | `<first>+2` `/chat/<id>` | `CRUNDI_TEST_SERVER=http://127.0.0.1:<first>` | real answers of `<first>` as fixtures; handshake without `worktrees` |
| old client, today's server | `<first>+3` (old pages, new API) | `<first>+3` | the 1.21.11 release's PC client (6) | the 1.21.11 APK (6) |

- **New on old:** no arrow, no request to `/api/worktrees*` (the server log), no error or toast, and the rest as before.
- **Old on new:** a worktree's chats are listed under `trees` (`project` stays the parent), a worktree's service is under `trees`, nothing breaks. Write down what each shows for a chat whose `worktree` it does not know (title, cwd).

## 5. The still screen, each client

Today's baseline (step 1, big seed, web): 34 requests a minute (`/api/stats` 30 for the Info/Services tab's live usage, `/api/status` 4), 0 git, 0 frames. The phase must add nothing to that, with every arrow open and with none. Choose a screen without Info or Services for the count, so the baseline is the status alone.

| Client | How | Counted |
| --- | --- | --- |
| web 1440, 390 | `idle-count.mjs --server <first>+1 --key-file … --git-log $PAIR_DIR/run/new.git.log --listen <first>+4 [--width 390 --height 844] --expand` and without `--expand` | requests, websocket, git, frames, animations |
| compact | the same with `--path /chat/<id>` (a chat in a worktree) | the same |
| PC client | `idle-count.mjs --proxy-only --client pc --server <first>+1 --listen <first>+4 --git-log …`, the client's server set to the proxy; the PC harness's `T.settle()` / `T.frames.since()` for frames, with the rows open | requests, websocket, git; frames from its meter |
| Android | `CountingTransport` at rest in a Roborazzi test with the rows open (`RestingScreenshotTest`): requests after rest, over 60 s of the main looper | requests |

Also measure the time to open `trees-many`'s arrow (100 rows):

- web: `g25-big-arrow` logs it;
- PC: the driver's time from the press to the rows in its state, plus the frames;
- Android: not timed in Robolectric, only the rows drawn.

## 6. What cannot be done on this PC, and who decides

- **Android on a real device or an emulator** (an old APK on the new server, the still screen through the proxy, touch): this PC has neither an emulator image nor a device. Either the Director lets the system image be downloaded (about 1.5 GB, under `~/android-toolchain/sdk`), or the owner's phone is pointed at a forward of the dev server. Until then, Android is Robolectric on real answers, and old-on-new for Android is not tried.
- **The old PC client** (1.21.11) on today's server: from the 1.21.11 release's download, never built here (the lock belongs to the Apps builder). If there is none to download, say so and do not build one.
- **Windows:** no VM in G unless the Director plans one.

## 7. The scripts in this folder

| Script | Use in G |
| --- | --- |
| `pair.sh` | the four servers; `PAIR_BASE` for the step's ports |
| `web-shots.mjs` + `web-steps.json` | the web and compact pictures by name (new in step 4) |
| `side-by-side.mjs` | one picture per name with every client (new in step 4; ffmpeg) |
| `idle-count.mjs` | web and compact counts; `--proxy-only` for the PC client and a phone (new in step 4) |
| `remove-run.mjs`, `create-run.mjs`, `collab-run.mjs` | the server's answers for each case, run once on the merged tree, so the UI review can read the server's side from them |
| `native-v2/test/worktrees-shots.mjs`, `WorktreesScreens.kt` | the PC client's and Android's pictures (their builders') |

Tried today on `28d6db5f`, with `PAIR_BASE=4770`:

- `pair.sh check`: all four answer, and the new server has `worktrees`.
- `web-shots.mjs`: `g01` at 1440 and 390; `g07` with the right-click; `g02` fails by name, because the web page has no arrow yet.
- `side-by-side.mjs` on two of the builders' pictures.
