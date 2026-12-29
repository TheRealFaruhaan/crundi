# Phase 2: what people see

Run of 29 Dec, from `fa9dc7dd`. Rules: `next-runs.md`. Screenshots the owner sent are described here; the originals are on the server.

## Who owns which files

| Who | Files | Parts |
| --- | --- | --- |
| Web and server builder | `src/`, `app/vendor/`, `scripts/`, **all of `android/`** | A, B, C, D (server, web, Android), H |
| Apps builder | **all of `native-v2/`** | D (PC client), E, F, G, C (PC client) |
| Reviewer and tester | `docs/build/next-2-review/`, tests it adds | I, then the review |

`android/` goes to the Web builder in this run, so that one person builds with Gradle and one with Rust, and one person owns long messages on the web and Android. Two builders never edit the same file.

## A. Android: Inbox stuck in Workbench (`bb9d07a541a4907e`)

Cause, read in the code: `Navigator.to(INBOX)` puts the Inbox **on top of** Workbench. `Navigator.area(Workbench)` then does `popUpTo(start) { saveState }` with `restoreState`, which saves the Inbox under Workbench and at once restores it. So the tab does nothing, for ever.

- The Inbox is a place of its own in the bottom bar: opening it, another tab or Workbench always shows what was tapped. Workbench keeps its own state (panel, scroll). Tapping the tab one is on does no harm.
- The same for **every** route opened over a tab while the bar or the rail is in sight (App settings, an Inbox thread, links from a notification): look, and fix the class of it, not the one route.
- An Inbox thread's back goes to the list; the system back from the Inbox goes to the tab one came from. The owner asked for a close control of its own: a `×` in the Inbox's head, back to that tab, phone and tablet.
- Test on the real `NavHost` with the real `Navigator`: Workbench, Inbox, tap Workbench. Red before.
- **As built (F26, F34, F46, F51)**:
  - A link from outside goes through one function, `Navigator.open(route)`: notifications, Inbox items and links in a chat. It picks a tab change (`tab`), the Inbox (`inbox`), or a page over what is shown (`to`). A page of another tab's is that tab, then the page. This is one move, so a leave check (the factory editor's unsaved changes) is asked once for it.
  - Another project (`projectChanged(from)`, called by the shell) drops what the project tabs kept of the old project, but never a page the person just opened:
    - With no project before (the saved one arriving as the app starts, after a notification opened a page), nothing is dropped.
    - On the tab one is on, only that tab's own pages directly over its page are dropped (an open file, a card, a git page), and only when nothing else is over them. A chat, the Inbox, Approvals, Settings or another tab's page stays, and so does everything under it.
    - A page a link opened stays through the project change that comes with it, while it is still on top.
    - The other project tabs' saved pages are dropped, except when there was no project before.

## B. Android: the bubble's menu has no way back (`bc0daefd4fe05691`)

In a bubble the sheet (12 rows) fills the whole window: no scrim is left to tap, the grab handle does nothing, and `ChatMenuOverlay` has no back handler.

- System back closes the menu (from its Text size page: back to the menu first), and never the bubble under it. The grab handle can be dragged down. A strip of scrim at least 56 high is always left above, and the rows scroll. In the head, a `×` (back arrow on the Text size page).
- The same for the chat's other sheets there (`SheetOverlay` in `Chat.kt`): each has the same ways out.
- Test: bubble-sized window, each way out. Red before.
- **As built (F27, F29)**: it is fixed once, in the shared sheet (`DsBottomSheet`):
  - every sheet, at every size, leaves a strip of scrim `DsDimens.SheetScrimTop` (56) above it;
  - a form's, popover's or content sheet's head has a `×` (`closeButton`) when the sheet has no Cancel or Close of its own: `DsDialog` and `DsPopover` on a phone, and an agent's own view. A sheet whose foot has Cancel (Close chat, Rename) passes `closeButton = false`;
  - a menu's sheet has no `×`, as its rows close it when one is chosen. The strip, a drag down and back still close it;
  - in a short window, under 360 dp high (a phone on its side), the strip is 24 dp, so a title and 5 rows still fit (F52). A 320 x 420 bubble keeps 56;
  - the chat's menu is the shared sheet drawn in place (`inPlace`), with the shared drag. The menu's own drag is gone.

## C. Every client: long messages fold (`14802f66d1d1d1d2`)

One rule, the same words and numbers everywhere:

- **What**: the bubble of a message sent *to* Claude (`kind: 'user'`), whoever wrote it: him, a collaborator, Crundi (a factory's prompts). Everywhere the chat log is drawn: panels, the compact page, a phone's bubble, the factory Director's chat, an agent's or parked chat's log, a PC client's panel window. Claude's own answers do not change. Cru's own conversation is not part of this card.
- **When**: more than **10 lines as drawn** (wrapped at the width it has, at the text size he chose) shows the first **6**, then `Show more`. 10 or fewer is shown whole, so a fold always saves something. Drawn lines, never characters.
- **Control**: a quiet text button with a chevron under the text, inside the bubble, `Show more` / `Show less`; a shared component, 44 high to a finger, a keyboard stop, `aria-expanded` (and the like on the others). The sixth line fades out or is cut clean; never half a line.
- **State**: folded at first, a message just sent too. Opened by him, it stays open while the chat is open on that client, through new messages, scrolling away and back, a redraw, a reconnect. Not saved, not shared between devices.
- **Scroll**: opening keeps the bubble's top where it is. `Show less` at the end of a long one leaves that bubble in view, never somewhere else in the log. A log that was following the end still does.
- **Nothing is hidden for good**: copy gives the whole text; find in chat, and a jump to a message, open the fold when the match is in the hidden part; a link reached with Tab in the hidden part opens it.
- **Cheap**: measured once per message and width, in one pass for a whole history (no layout thrash on the web), nothing while idle, and no jump as a history loads. A log of 500 messages opens as fast as before.
- Tests: 10 lines stays, 11 folds, wrap and resize, the open state kept through an update, copy, find.
- **As built on the web** (`app/vendor/claude-chat.js`): the web has the browser's own find only (there is no find in chat and no jump to a message on the web, so the jump function that took a match is gone). The browser's find reaches the hidden part, as the text is in the page, and opening the fold keeps the match in view. `Show more` is never in the clipboard (its words are drawn by CSS); a fold's ids are unique on the page, and the same chat in two views (a panel and the Director's dock) opens and closes in both.
  - A view that is hidden (another tab, a hidden panel) measures and paints nothing: its log has no height, which is not "following the end" (F47). When it is shown again, it first goes back to the reader's place, then does in one pass what waited, keeping that place. That covers a message opened or closed in the other view, a long message that came, and a font that arrived while it was hidden (F48).
  - The control's label names the message by its first words, cut at a word with an ellipsis (`Show more: The lanes, in the order they light: 1. Grilled…`, F49).
- **Measured on the PC client (F40, round 3, 29 Dec)**: release build (`.bin/release`, 2997e69b and round 3's changes), `node test/fold-probe-shots.mjs <front> 500-only` against `500-short` (the same 500 entries, the 70 long user messages cut to one line), under Xvfb on farhan-RP-15, where GPUI draws in software (Mesa, no GPU): every frame of both is over 16 ms (about 40 ms), so the 16 ms rule cannot be judged on this machine, only the difference. Scroll end to top, p95 (max), ms:
  - before (each long message laid out whole and clipped): long 42.2 (238.3), 43.2 (58.8); short 39.5 (46.3), 41.9 (44.3). Long over short: +2.7 and +1.3, over 1 ms.
  - so, as asked, a folded message now lays out and paints only its shown lines (`crates/chat/src/log/long.rs`: the body is made from the text up to the sixth drawn line's end, kept per width in the memo). After: long 43.7 (52.8), 44.6 (53.2), 43.1 (49.1); short 39.3 (50.5), 37.4 (38.6), 41.0 (41.7), 38.5 (47.8). The 238 ms spike is gone, but the gap (about +4 ms, the runs vary by 2 to 4 ms) did not shrink: it is what a folded bubble shows (six lines, its fade and its Show more, against one short line), not its hidden lines.
  - Opening the 500-entry chat: one frame of 26 to 45 ms in both, long and short alike, its rows there in 15 to 61 ms; no row jumps and no frames while still in any run (one 500-only run after the change never got its rows from the front, a 20 s wait each time: not counted).
  - Not measured: a GPU-backed desktop (the owner's), where the absolute numbers mean something.
- **H. What's new**: one step in `app/vendor/whatsnew/next/` with its animation (README there). None for the fixes.

## D. Kid mode with no kid screen on the PC (`a9fd5d4549e205bb`)

The owner was in the native client (its pictures of that evening, and the card at the top is `kid_card.rs`). Electron showed the kid screen whenever kid mode was on. The native client shows it only when *it* was marked as the child's device, which only its tray and its Settings do. Cru's `start_kid_mode` says to nobody where the screen belongs; the phone's "Start kid mode on the PC" neither.

**Server** (Web builder; capability `voice-kid-screen`):

- Kid mode's state (`GET /api/voice/kid`, the answer of `/start`, the `voice-kid` event, `kid-mode` on `/ws` and the `kid` message of the voice socket) gains `screen: { page, device, kind }`. `kind`: `pc` (a PC client), `web` (a browser's own "Start kid mode here"), or `''` (not known: started by an older client). `page` is the id of the page or window that is to show it. Kept with `kidMode`, so a restart keeps it.
- A PC client tells its page id on its socket: `/ws?…&client=desktop/x&page=<id>` (the same id it sends with a turn).
- Who shows it: started from a PC client (a turn's `page`, or `page` in `/start`) → that one. Asked of Cru elsewhere, or started on the phone → the PC client the owner used last of those connected. A browser's Settings → that browser, as today.
- No PC client connected → not started. Cru's tool and `/start` say: `The kid screen runs in the Crundi PC client, and none is connected. Open it on the PC and try again.` Cru's tool says in its note which device shows it. A connected PC client that sent no page (older) → started as today, `page: ''`.
- The parent's card (web, Android, PC client) says where: `On the PC` with the device's name when known, `In a browser`.

**As built on the server** (Web builder, `src/voice/kid-screen.js`, test `scripts/test-kid-screen.mjs`). The shape above, plus two things the PC client may use:

- `/ws?…&client=desktop/<version>&page=<id>&device=<the PC's name>`. `device` is optional and new: it is the name the parent's card shows (`On the PC, farhan-RP-15`); without it the card says `On the PC`. Only a socket the server knows as the PC client (`client=desktop/…`, which a `0.x` dev build does not send) counts as connected.
- `POST /api/voice/kid/start { by, page }` from a PC client (`X-Crundi-Client: desktop/…`): that window. With no PC client connected the answer is **409** `{ ok: false, error: "The kid screen runs in the Crundi PC client, and none is connected. Open it on the PC and try again." }`.
- `screen` is `{ page: '', device: '', kind: '' }` while kid mode is off. Started again while on: the state as it is, the same `screen`.
- "Used last" is the latest of: its socket opening, and what a person does on it (F21): a Cru turn from its `page`, a message to a chat sent from it (`POST /api/ui-sessions/<id>/send`, `respond`, `aside` with `X-Crundi-Client: desktop/…`; it marks the PC client sockets of that sign-in), input to a terminal or a container's shell on its socket. What a client sends by itself (subscribe, presence, pings) does not count. One that sent a page comes before an older one that did not.
- Only an older PC client (no page) to show it (F22): Cru's tool's note and the answer of `/start` add `If it does not appear, update the PC client.`: the tool's result has `old: true` and says it in its note; `/start` answers `{ ok: true, …state, note: "If it does not appear, update the PC client." }`. No `note` otherwise.
- Card words, every client: `On the PC, <device>` / `On the PC` / `In a browser`, first in the card's line, before the minutes (`On the PC, farhan-RP-15 · 12 min · Letters`).

**PC client** (Apps builder): sends its page id on `/ws`; on a state with `screen.page` its own, marks itself and opens the kid screen, full screen and locked, over everything (panel windows close as now). Already on, or started again: no second one. A state without `screen` (older server) → as today. The whole way is tested against the stub: Cru's turn → the event → the kid screen up, window locked → PIN → out.

## E. PC client: text over text (`81f5ba0665af5828`)

- **Secret prompt**: `secrets/request.rs` puts the command's `output_box` in a flex column with only `max_h`; it is squeezed and its text drawn over the two lines and the row under it. The box wraps, scrolls inside its own height, and pushes the rest down.
- **Tool rows in a chat**: a folded Bash row whose command has line breaks draws three lines in a row one line high. One line, cut with an ellipsis, line breaks as spaces.
- Look for the same two shapes in every other place (approvals, questions, homepool and PC job cards, run steps, notices, kanban's run line). A helper for "one line" text, not a patch per place. Tests by measured bounds: no overlap, with a 20-line command, narrow and wide, at 100% and the largest text size.

## F. PC client: Cru's input off centre (`8722c8db903a4703`)

`Type to Cru` sits low in its box. Placeholder and text centred against the box, the mic, the paperclip and send, with one line; as it grows to four, equal space above and below. Check the chat's composer and every other growing text box for the same.

## G. PC client on Windows: held Ctrl or Shift (`1d1c2d01c0435cac`)

`native-v2/screens/redesign-8/windows/README.md`, "Not mended": the modifiers report goes from the task that already reports the active state, after the message, not from inside `handle_activate_msg`; and `WindowsWindow::drop` lets go of the activation and input callbacks. A unit test where one is possible on Linux (`cargo check` for `x86_64-pc-windows-msvc` with its tests at least).

**A Windows build without a push**: nobody pushes, so CI cannot make it. Apps builder: find out early whether the PC can cross-build `crundi-v2` for `x86_64-pc-windows-msvc` (cargo-xwin, or the way redesign-8-gpu.md checked it), inside the shared folder and the disk limits. An hour at most; if it does not go, say so at once with what is missing and the Director asks the owner. The VM run itself: `tools/pc-win.sh` with `tools/win-check.mjs`, once, for everything that waits.

**Answer (Apps builder, 29 Dec, 05:40): yes, `crundi-v2.exe` cross-builds on the PC.** `native-v2/tools/build-windows.sh` (through `tools/build.sh`: the shared folder, the lock, 4 jobs, the cap) made a debug `crundi-v2.exe` (PE32+ x86-64, 182 MB) into `native-v2/.bin/windows/` in 3 min 48 s, peak rustc 2.8 GB (the `windows` crate), 3.8 GB in all. No sudo; the tools in `~/.cache/crundi-native-tools` (1.3 GB): Ubuntu's clang-21, lld-21 and llvm-21 debs unpacked with `dpkg -x` (`clang-cl`, `lld-link`, `llvm-lib`; they use the system's own libLLVM 21), cargo-xwin 0.25.0's release binary (sha256 checked), and the MSVC CRT and Windows SDK that cargo-xwin fetched (1.2 GB). Fetching those accepts Microsoft's licence for them, as CI's runner does: the Director may want the owner to know. Not made: `crundi-browser-host.exe` (CEF's Windows files, cmake and ninja, none here), so the VM check's browser-drawer step has no host; every other step, and G's, need only the client.

## I. What's new, walked through (`ea0ef800bcaf3413`)

The Reviewer, first: the real 1.21.11 tour in a dev Crundi on the PC, all 41 steps at 1440x900 and 390x844: text cut off, wrong or dated words, an animation that is empty, broken or runs outside its stage, buttons, keys, back, close and "seen" after. All pictures in one or two contact sheets.

- **As built (F53, F54)**: in the fold step's art, the log starts 16 px higher, so the reply's last line stays whole while the message is open. The last page says where to open the tour again as the page lays it out: `from Settings`, or on a phone `from More, then Settings` (`CrundiWhatsNew.open(d, { where })`). The released editions' words are left as they shipped.
- **A factory result's follow-ups (F60, web)**: they keep the line breaks they were written with (`.cc-fr__fu`, `white-space: pre-line`), as on the PC client. Android's result card was not changed this round.
- **Secrets waiting at start (F50)**: a secret Claude asked for before the page opened floats over the page at once (`sec-dock`), as on the PC client. The page loads the Secrets list with its requests each time its event stream starts, as it does the Inbox.

## J. Git: a folder of worktrees (`479bbbd8bfca876e`)

The owner's layout: the repositories in `~/projects`, the project a plain folder `~/worktrees/feature-name/` holding a linked worktree of each. The Git tab said there was no repository: `findRepos` (`src/git/discover.js`) left out a worktree in a sub-folder whose main repository is outside the project (F16's rule), and kept only the first of two worktrees of the same outside repository.

- **As built (owner, 29 Dec)**: a linked worktree anywhere in the project's folder whose main repository is not in the project is one of its repositories, `kind: 'nested'` (or `'root'` for the folder itself), its own path, `linkedTo` the main working copy (null for a bare repository's). The same whether the folder is a plain folder or a repository. Two of the same outside repository are both listed, neither under the other. As before: one whose main repository is in the project stays under that repository only; when the folder is itself a worktree, the others of its repository inside it stay under it, and so do those of a repository the folder is a sub-folder of; `worktreeRoots` and a collaborator's view are unchanged. Spec: `redesign-7b.md` 2.3.
- No route or field is new: `/api/git/repos` lists more entries, and each already took `repo` = its path. Clients unchanged: the web, Android and the PC client draw `linkedTo` ("This is a worktree of …") on any entry, and name two folders of the same name apart by their path in the list and the picker.
- A worktree whose main repository was deleted is listed on its own row with "Not a git repository" (`error`, no head); the others are read as ever.
- Pictures: `next-2-shots/web/worktrees-*.png`, 1440 and 390 (the list, the picker, one opened, its changes, its branch menu).
- **PC client, seen (Reviewer, 29 Dec, round 9)**: `.bin/final` on a test server from 802daa32 (`tools/test-server.sh 4470`), project `feature-name` = a plain folder holding worktrees `microservice1`, `microservice2` and `second/microservice1` of repositories in a sibling `projects`, each with a change: `native-v2/test/worktrees-probe.mjs` sees all three listed with their branches and changes, "This is a worktree of /tmp/r9/projects/microservice1" for the one open, the picker's two microservice1 told apart ("feature/ms1" against "second/microservice1, feature/ms1-second"), and stage and commit in `second/microservice1` moving only `feature/ms1-second` (main, feature/ms1 and microservice2 unchanged). Pictures: `next-2-shots/pc/worktrees-tab.png`, `worktrees-picker.png`.
- **Android, from that server's real `/api/git/repos` answer** (`app/src/test/resources/git/repos-worktrees.json`): `GitWorktreesTest` (3) checks the three repositories with their branches and changes, each one's "This is a worktree of" place, and the picker's second lines; every Git test class passed (`testGithubDebugUnitTest --tests '…git.Git*Test'`: 110, 5 live ones skipped as always), under the build lock.

## Checks

1. Per part: the tests above, only what changed.
2. Review: one round of findings per builder, then only what changed.
3. On the final tree, once: `npm run check` (Director, server), the Android suite, native-v2's full suites, the comparison with the web screen by screen at the same sizes (`60082c5c99fa0954`): each difference fixed or carded in Backlog, and the VM check.
4. The owner's try, after a rebase on local `dev`.

## Full suites, PC client

Round 5 (Apps builder, 29 Dec), the final tree: 438a30a5 with round 4 merged (024ebf9d), F64 and F66. On the PC
(farhan-RP-15) under Xvfb (software drawing), each end-to-end suite alone on a fresh `tools/stub-server.sh` (ports
4520 to 4527), through `tools/pc-run.sh`. **Final client** below means `.bin/debug` built from this tree (14:14);
the rows of round 4 further down ran on 7ade4b7f's client or round 4's final one, which differs from this tree only
by F64 (the test driver's `find()`) and the Reviewer's picture tools.

| Suite | Client | Count | Result | Time |
|---|---|---|---|---|
| Unit tests of the crates this run changes (widgets 121, native-widgets 117, operations 263, desktop 133, chat 37, shell 49 and its gpui_patch 20) | final tree | 740 (1 ignored) | pass | 131 s (build and run; peak 3.2 GB) |
| `gpui-pre-windows` tests, built for Windows (run in the VM only) | final tree | built | pass (built; `.bin/windows/gpui_windows-test.exe`) | 15 s |
| chat-composer | final | 190 | pass (F64; 1 failed before, the old fault below) | 86 s |
| electron, with WORKER_BIN = the released crundi-worker 1.21.12-dev.3 | final | 224 | pass (the local part too) | 197 s |
| cru-socket | final | 31 | pass | 97 s |
| reconnect (now on 127.0.0.1, F66) | final | 25 | pass | 22 s |
| kid-page | final | 11 | pass | 12 s |
| kid-restart | final | 35 | pass | 78 s |
| kid-signin-probe (the Reviewer's) | final | 19 | pass | 56 s |
| windows | final | 97 | pass | 43 s |
| desktop | final | 773 | 772 pass; host's "the pin redraws the page, no bar" failed once (the address bar redrew once), then host passed 3 of 3 alone (load) | 442 s |
| operations | final | 892 | 890 pass; info's and panels' idle checks failed once (as in round 4), then `ONLY=info,idle` passed 3 of 3 alone (load) | 619 s |
| desktop `ONLY=host` on the try build (`~/crundi-work/build/try-next2/pc-client/crundi-v2`, release, its CEF links) | try build | 50 | pass (the browser host starts from that folder) | 16 s |

Builds of the final tree (`tools/pc-build.sh`, 4 jobs, the shared folder): `.bin/debug` 82 s (peak 3.0 GB),
`.bin/release` 459 s (peak 3.5 GB), `.bin/windows` 88 s (peak 3.1 GB), `.bin/windows-before` (G and F59 taken out)
45 s (peak 2.2 GB). Least free memory 5.3 GB.

The owner's try of the PC client (Linux): `~/crundi-work/build/try-next2/pc-client/run.sh`. That is the release
build of this tree with its browser host and links to CEF (`~/.local/share/cef/cef_linux_x86_64`). run.sh keeps
the login, settings, log, single-instance lock, CEF profile and autostart entry in `data/` next to it, and unsets
`CRUNDI_SERVER*`, `CRUNDI_WORKER` and `CRUNDI_EDITION`, so it runs beside the installed client without touching
it. It opens on the Server page: the address, then sign in. It never updates itself (`crundi-v2`). Tried once
under Xvfb: the Server page shown, nothing written outside the folder, stopped by its PID, `data/` removed.

Round 4 (Apps builder, 29 Dec), on the PC (farhan-RP-15) under Xvfb (software drawing), each end-to-end suite alone
on a fresh `tools/stub-server.sh` (ports 4770 to 4777), through `tools/pc-run.sh`. The unit tests as CI runs them
(`cargo test --release --workspace --no-fail-fast`), on 7ade4b7f. The end-to-end suites: those F56 to F59 touch (and
those not run before) on the final client (7ade4b7f with F56 to F59); the rest on 7ade4b7f's client (F56 to F59 change
nothing they reach). Time is the suite's own, or the build's and the run's together for the unit tests.

| Suite | Count | Result | Time |
|---|---|---|---|
| `tools/check.sh` (no refresh, no conflict markers, icons) | 4 checks | pass | 1 s |
| Unit tests, the workspace, release (7ade4b7f) | 1,718 (3 ignored) | pass | 1,245 s (build and run; peak 4.8 GB) |
| Unit tests of the crates F56 to F59 change (widgets 120, native-widgets 117, operations 263, desktop 133, chat 37, shell 49 and its gpui_patch 20), final tree | 739 | pass | 194 s |
| Renderer tests (`gpui-pre-wgpu`: page_texture, page_slots), release | 4 | pass | 7 s |
| `throttled_animation` (chat; skipped by CI, needs a display), on Xvfb | 1 | pass (41 frames in 2 s, cap 48) | 3 s |
| `gpui-pre-windows` tests, built for Windows (run in the VM only) | built | pass (built) | 41 s |
| `tools/smoke.mjs`, release and debug, final | 2 × 3 checks | pass (idle: no frames) | 8 s each |
| log-element | 18 | pass | 21 s |
| slice | 42 | pass | 49 s |
| shell | 80 | pass | 52 s |
| around | 48 | pass | 64 s |
| outdated | 16 | pass | 33 s |
| cru-socket | 31 | pass | 99 s |
| toast | 6 | pass | 13 s |
| launch | 24 | pass | 12 s |
| keep | 32 | pass | 14 s |
| parked | 55 | pass | 19 s |
| chat-park | 30 | pass | 17 s |
| chat-queue | 19 | pass | 57 s |
| chat-tail | 29 | pass | 58 s |
| chat-log | 99 | pass | 68 s |
| chat-composer | 190 | **1 fails, an old fault** (below) | 91 s |
| embeds | 30 | pass | 47 s |
| reconnect | 25 | pass | 23 s |
| workbench | 106 | pass | 49 s |
| open-run | 41 | pass | 16 s |
| kid-signin-probe (the Reviewer's, F56), final | 19 | pass (17 and 2 fails before F56) | 48 s |
| kid-page, final | 11 | pass | 12 s |
| kid-restart, final | 35 | pass | 66 s |
| windows, final | 97 | pass | 43 s |
| desktop, final | 773 | pass | 480 s |
| operations, final | 892 | pass but for its 2 kid checks, fixed in the test and run again (cru 71: pass); info and panels each failed once, then passed 3 of 3 alone (load) | 642 s |
| workspace, final | 100 | pass | 57 s |
| planning, final | 832 | pass | 469 s |
| electron, final | 224 | **1 fails, not this run's** (below); browserstart's 200 ms key check failed once (223 ms), then passed 3 of 3 alone (load) | 225 s |

Not in the full run: the picture tools (`*-shots.mjs`, `chat-shots-2`, `next2-pictures`, `pairs`, `gallery`), and
`states.mjs`, the comparison's (the Reviewer's).

Changed for this run's own behaviour (next-2.md D, F19, F57), not loosened: `test/desktop/kidcard.mjs`,
`test/desktop/pin.mjs` and `test/operations/cru.mjs` started kid mode "elsewhere" with a call that says nothing of
where it comes from, which since D goes to the PC client used last, this one: they now start it from a browser's own
Settings (`x-crundi-client: web/…`), and the card and the Settings note say where first ("In a browser · 0 min").

Old faults of round 4 (evidence in `docs/build/next-2-shots/pc/`), both settled in round 5: chat-composer's is
fixed (F64), and electron's local part passes with the released worker (the toolchain fault is Backlog card
`3bb5b003f629ff04`, F65):
- chat-composer, "picked: a row, the field empty": the driver's `find('Schedule')` takes the top bar's Schedule tab
  over the open dialog's button, so the test's click closes the dialog. The same on fa9dc7dd's client
  (`old-fault-chat-composer.txt`).
- electron, local part, "the worker: joined, crundi-worker running and online": no current crundi-worker on the PC
  (the packed one is 1.21.8-dev.8 and wants `--key`), and the worker crate needs rustc 1.95, the PC has 1.93.1
  (`old-fault-electron-worker.txt`).
