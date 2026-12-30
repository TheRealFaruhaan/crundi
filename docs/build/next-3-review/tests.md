# Phase 3, part I: the tests that failed by chance

Reviewer and tester, 30 Dec, on the PC (farhan-RP-15), from `a650ab12`. Cards `3ce09ff7720bb492` and `9eb48e45726df8d5` (its first two items; the third, the PC client's, is part G and the Apps builder's).

## The tools

- `load.mjs`: the load, the same for everyone in the run. 16 busy processes at normal priority and about 20 MB/s of fsync'd writes into `logs/load-scratch/<pid>` in the tree (git ignores `logs/`; `/tmp` is tmpfs on the PC and would take memory). `kill <pid>` stops it, its children and its folder; killed hard, the children stop on their own. It stops itself after `--minutes` (180).
- `stall.mjs`: a delay put where the race is, inside one test's own process: `node --import ./docs/build/next-3-review/stall.mjs scripts/test-x.mjs`. `STALL_MS` holds the event loop that long every `STALL_EVERY` ms (a process descheduled on a busy PC); `STALL_FS_MS` holds every synchronous file write (a disk busy with someone else's writes). It moves when things happen, never their order, so a test that waits for the thing passes under it and one that waits a fixed time does not.
- `scripts/settle.mjs`: the one shared wait of the browser tests. `PAGE_WATCH` goes at the top of the page and keeps count of what the page has under way: requests until their bodies are read, timers not yet fired, frames asked for. `settle()` returns once none of that is left, nor an animation with an end. It is used after the fixed `idle()` that was there, never instead of it, so no check is looser: it waits for what that idle waited out on an idle machine, and a page that never settles is still checked after 10 s and fails as it should. Used by `test-tabs-ui` and `test-workbench-place`.
- Two knobs in `test-tabs-ui`, off by default, to show a fixed wait: `TABS_UI_SLOW=<ms>` (every answer of its server that late) and `TABS_UI_STALL=<ms>` (the page's thread held that long every 5 ms).

## The baseline (as it is, `a650ab12`)

| Run | Beside it | Took | Result |
| --- | --- | --- | --- |
| 1 | nothing of the run's (load average 2 to 6: the owner's own work, the other builders) | 50 min | 213 of 213 steps passed |
| 2 | the load: mine, or the Apps builder's own 16 busy processes while theirs ran, never both (`logs/keep-load.sh` switched between them); load average 20 to 25 | 62 min | 213 of 213 steps passed |

Neither run had a failure, so the list to mend is the cards' list. What did not run in full on this PC, in both runs:
- `test-compose-stats`: SKIP "live check: no compose containers on this machine". Not a pass: the live half is not checked here.
- `test-collab-chat-sandbox`: "SKIPPED: a collaborator's chat was not tried here; it needs Claude Code" (no `claude` in PATH on the PC). Not a pass.
- Everything else ran: Chrome (`/usr/bin/google-chrome`), bwrap and Docker are on the PC.

## The tests

| Test | What it waited on | What it waits on now | How it was made to fail before | Runs of the new file with the load, in a row |
| --- | --- | --- | --- | --- |
| `test-voice-queue` (the timer check near line 66, and the queue cases) | the fake brain's turn lasted a fixed 120 ms (60, 30) against a report that waits 6 × 5 ms; who came first was the clock's | each turn ends when the test ends it (`end(text)`), `started(text)` says it began; the owner's turn is held past the report's own wait | old file under `STALL_MS=25 STALL_EVERY=5`: "reproduced: … dropped as busy" FAIL 3 of 3; the new one passes 3 of 3 under the same | 10 of 10 (the 1-minute load average was still rising, 11.5 to 14.3, with the 16 busy processes running) |
| `test-homepool-chat-card` ("returns within 100 ms of the decision") | the wall clock from the decision to the answer, < 100 ms; the store writes its file on a decision, and a busy disk took longer | the order of events: the call has its answer before a 0 ms timer set at the decision fires. A poll of any length answers on a timer, so the old 1.5 s poll would still fail | old file under `STALL_MS=0 STALL_FS_MS=60`: both 100 ms checks FAIL (550 ms, 362 ms), 2 of 2; new passes 2 of 2 under the same | 10 of 10 (load average 14.3 to 14.8, rising) |
| `test-stats-sampler` ("the event loop is never held for long", "a read straight after another reuses it") | the worst gap of a 5 ms interval, < 150 ms; and the time the test took to reach the second read | turns of the loop: a probe that runs once per turn gets one between batches (`turns >= batches - 1`, `PROC_READ_BATCH <= 200`); the reuse is checked inside its gap set from now, and once past it a new read is made (one check more) | old file under `STALL_MS=200`: FAIL (203 ms worst gap); new passes 3 of 3 under the same. The new check is red for a read that never yields: with the yield taken out of `src/stats.js` (then put back), "0 turns for 60 batches" FAIL | 10 of 10 (14.8 to 15.5, rising) |
| `test-workers-jobs` ("the PC is told to remove what it got of that file", card 9eb48e45726df8d5) | the file was cut when the fake PC saw its first piece, which is before the server read the last only while the link buffers less than the file. The server sends with no pause until the socket's buffer and its own 8 MB `HIGH_WATER` are full; the fake PC is in the same process; a loopback buffer that had grown let all 12 MB be read first | the server's own read: the file is cut as tar-lite reads its second piece (seen through `node:fs`, `openSync`/`readSync`, put back after). "While it copies, the job says how far it is" is also read at that moment, since it had the same race | `HIGH_WATER` raised to 32 MB in `src/workers-jobs.js` (a link that buffers more; put back): old file FAIL on both checks (`{"removed":[]}`), new passes | 10 of 10 (15.7 to 16.9) |
| `test-workbench-place` (chats come back parked; the widget's pane that comes late) | `nap(700)` / `nap(900)` after a reload or a push, then the place was read; the widget list answers 500 ms late on purpose, later still on a busy PC. The frame sampler ran 2.5 s from the page's start | `settle()` after each of those naps (the widget list answered); the sampler runs 2.5 s from the first frame that draws the panels, with the browser's own frames (not counted by `settle`) | old file under `STALL_MS=80`: 3 FAIL ("a widget's pane whose list arrives late keeps its place", "a reload comes back to it", "the chats come back parked in the same place"); new passes under the same | 10 of 10 (17.7 to 22.7) |
| `test-tabs-ui`, the check at rest of every tab (the frame's `still()`) | `idle(300)`, then 1.2 s watched | `idle(300)`, `settle()`, then the same 1.2 s watched | (see Settings below: the same race, per page) | in every tab of the full check |
| `test-tabs-ui` Settings ("the page … draws, fits, rests", a different page each run) | `idle(300)` after the page drew, then 400 ms watched | `idle(300)`, `settle()` | `TABS_UI_SLOW=300`, old: 6 pages FAIL "rests" (phone, server, voice at different widths); new: none | 3 of 3 (16.4 to 17.4); stopped there at the Director's word |
| `test-tabs-ui` Mindmap, "drag onto the middle of an idea nests it there" | a drag to a point measured before it: on the way the pointer crosses other ideas' edges, and held there a moment (a busy machine makes the moment longer than the map's 70 ms) the map opens a gap and the ideas move; then a fixed `idle(500)` for the move to be sent | after the move, `settle()` (the 70 ms timer and the redraw are done), then on to where the idea is now, as a hand does; after the drop, `settle()` for the answer | old file under `STALL_MS=80` (the test's process, which drives the mouse): FAIL; new passes under the same | not run in the series (stopped before it); passed alone, and under `STALL_MS=80` once |
| `test-tabs-ui` Mindmap, "two quick edits of one idea" | `idle(900)` for two saves, the first answered after 500 ms | the same idle, then `settle()` (both answered) | not made to fail: it passed under every stall and slow server I tried. Mended for the same cause (a fixed time for two answers), on the card's word | not run in the series (stopped before it); passed alone, and under `STALL_MS=80` once |
| `test-tabs-ui` Schedule (4 checks: the switch turns it on; a deleted service and card; another project keeps the conditions; a switch says whose it is) | `idle(250..400)` after a step that asks the server, then the answer was read | the same idle, then `settle()` | `TABS_UI_SLOW=300`, old: these 4 FAIL at each of the 3 widths (12); new: 108 of 108 | not run in the series (stopped before it); passed alone, and with `TABS_UI_SLOW=300` once |
| `test-tabs-ui` parts, "a day opens on its month, the focus on the day" at 390 | `idle()` (250 ms) after the sheet appeared; at 390 it rises (`ds-sheet-rise`), and a box measured while it moves is lower than the window | the same idle, then `settle()` (no animation running) | not made to fail on the PC (it passed in both runs, and under the stalls); it also fails on 1.21.11 on the server, where it is likely this. If it fails again with `settle()` in, it is a real fault in `crundi-ds.js` and goes to the Web builder | 10 of 10 (`TABS_UI_ONLY=parts`, load 16.8 to 18.9) |

## Not mended

- `test-workers-storage`: not seen failing (both full runs, `STALL_MS=80` and `STALL_FS_MS=40` on the file as it is). The one fixed wait that reads a result, `saved()` (900 ms for a write due 500 ms after the change), cannot lose by timer: both are timers of one loop, the write's set first and due first. No race found in the code, so no change: a change without a red test before it is not a fix. (The 10 runs under the load in `runs.log` were of a change to `saved()` that waited for the write itself; it is taken out again, for want of a red test before it.) The file is as it was.
- `test-files-ui` ("one timer while the file is still"): not seen failing (both runs, `PAGE_STALL=40` and `=100` in the page, `STALL_MS=80` on the test, a server 300 ms slow on every answer, with the stack of each timer recorded). Unchanged. If it fails again, the stack of the timer is what to look at: the frame's idle check could take `settle()` as `test-tabs-ui` does.
- Settings under a server 300 ms slow on every answer still has 9 checks per width that read an answer at a fixed time (the update while the server is away, the voice limit, a wake-up changed elsewhere, the ticker, the PC lock, an older server). At 100 and 150 ms per answer all 180 pass. Not seen under the load; left as they are.
- The PC client's checks (third item of 9eb48e45726df8d5): part G, the Apps builder's.

## The whole check at the end

Not run in part I, at the Director's word. The three final runs, 30 Dec, on the final tree `27a511ce` (clean, no `.env`), one after another with `load.mjs --minutes 300` beside them (started 12:43, the runs once the one-minute load average was 16.0), the same `npm run check` each time, nothing changed between them; the PC to the run alone (no build, no VM):

| Run | Time | Load average (1 min) start / middle / end | Result |
| --- | --- | --- | --- |
| 1 | 12:48 to 13:43, 3284 s | 16.2 / 17.7 / 17.0 | all 220 steps passed |
| 2 | 13:43 to 14:38, 3316 s | 17.0 / 17.4 / 17.1 | all 220 steps passed |
| 3 | 14:38 to 15:33, 3309 s | 17.1 / 18.0 / 16.8 | all 220 steps passed |

SKIPs (not passes), the same four in each run:
- `test-compose-stats`: "live check: no compose containers on this machine". Not checked: matching a real compose container to its working folder and service, and a live sample's memory and CPU rate against `docker stats` (the parser part runs).
- `test-collab-chat-sandbox`: "a collaborator's chat was not tried here; it needs Claude Code" (`claude` is not on the check's PATH here). Not checked: what a collaborator's real Claude Code chat, in its bubblewrap sandbox, can read of the server's home.
- `test-workers-real`: "no crundi-worker binary built (worker/)": the real Rust worker binary end to end (the folder was reset; no build in this step).
- `test-voice-speaker`: "the real model (set CRUNDI_SPEAKER_MODEL_DIR …)": the real speaker model.

Afterwards: the load stopped by its PID ("stopped (SIGTERM)", no `--spin` child left); no headless Chrome, `crundi-chrome-*` folder, dev server or port of the checks left (the listening ports as before the runs). The runs' own leftovers in `/tmp` (98, all from 12:43 to 15:40: 47 `com.google.Chrome.*`, three each of `cru-*`, `panes-test-*` (6), `waiting-*`, `voice-cli-test-*`, `factory-trg-*`, `crundi-skills-gh-*`, `crundi-kid-screen-*`) are removed: some suites leave their temporary folders behind, three per run each. `logs/` (the runner and the logs) is removed; `logs/load-scratch` was left empty by `load.mjs` and went with it.

## The test server's .env (the Director's fix, `27a511ce..f620dce3`), 30 Dec

`test-server.sh` (and kid-restart's own restart, the two widget seeds, shots-seed-3, win-check) named `<D>/config/crundi/.env`, which is the test server's app folder (`XDG_CONFIG_HOME=<D>/config`), a live place to a dev Crundi since F1: it left it out and took the checkout's own `.env`. Red before, at config level: that old layout gives `envPath` = `<checkout>/.env`; the new `<D>/.env` gives `<D>/.env`. No other harness that sets `DOTENV_PATH` or `DATA_DIR` names one inside its own app folder (all of them read).

With the client the Apps builder built at 11:21 (`231a9141` with the kid card's fix in its tree), each on a fresh `tools/stub-server.sh`:
- `kid-restart`: 35 passed, 0 failed. The server's log says "settings from /tmp/crundi-devtest-4330/.env"; the server it started again ran with `DOTENV_PATH=<D>/.env`; `<D>/config/crundi` stayed empty; no `.env` in the checkout.
- `operations`: 906 passed, 2 failed: "kid: two quick presses of Add 15 min are 15" and "…at the server too" (`test/operations/cru.mjs:230-233`). The `cru` section again alone, on a fresh server: 71 passed, 0 failed. My reading: the test's own race, the one the desktop kid card had. The two presses are two driver commands, and the second is read only once the first is answered; the Settings note (`crates/operations/src/settings/kid/note.rs` `send`) drops a press only while the first is `going`, so a server that answers in between lets the second through (+30, rightly for two clicks). Not the `.env` fix. No `.env` in the checkout after either.
- `shots-seed-3`, `win-check`, `nativewidgets`, `widgets-idle`: not run, `node --check` only (and `bash -n` on `test-server.sh`).

The suites' screenshots (`native-v2/screens/`) were put back as the tree has them; the servers stopped by their PIDs, their `/tmp` folders removed.

## Left on the PC

The load and the proof scripts are stopped by their PIDs: no `--spin` child left, `logs/load-scratch` gone, no headless Chrome of these tests running. The scratch copies (`scripts/.old-test-*`, `scripts/.dbg-test-*`) and `logs/` are removed; `runs.log` here is what they said. Four `/tmp/crundi-tabs-ui-*` folders from earlier days are not this step's and are left.

## Files

Mine: `scripts/test-voice-queue.mjs`, `test-homepool-chat-card.mjs`, `test-stats-sampler.mjs`, `test-workers-jobs.mjs`, `test-workbench-place.mjs`, `test-tabs-ui.mjs`, the new `scripts/settle.mjs` (a helper, not named test-*), and this folder. Nothing in `src/` or `app/` changed; the three temporary edits to `src/` to show a race (`stats.js`, `workers-jobs.js`) were put back with `git checkout`. No fault in `src/` or `app/` was found, so nothing goes to the Web builder.
