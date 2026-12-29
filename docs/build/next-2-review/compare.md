# The PC client beside the web, on the final build (card `60082c5c99fa0954`)

Prepared 29 Dec at `2d5f33f4`, before anything of phase 2 was built: nothing here has been run yet. On the final
tree it is **one run**, then a read of its pictures. Rules: `docs/build/next-runs.md` (build lock, memory cap,
shared Rust folder), `native-v2/AREAS.md` (suites under Xvfb in `tools/pc-run.sh`, against the stub server, never the
owner's `claude`).

## 0. Before the run

| What | How | Whose result |
| --- | --- | --- |
| The final client | `native-v2/tools/pc-build.sh` (the Apps builder's last build of the final tree; `native-v2/.bin/debug/FROM` names the commit). Not built again by me if `FROM` is the final commit | Apps builder |
| The web tree | the same worktree at the final commit, `git status --porcelain -- src app` empty | — |
| Disk and memory | `du -sh ~/.cache/crundi-native-target`, `df -h ~`, `free -g` (8 GB available or wait) | me, at the start |
| Nobody building | `flock -n /tmp/crundi-build.lock true` succeeds; `pairs.mjs` takes the lock per part itself | me |

## 1. The whole comparison: one command

```
NATIVE_BIN=$PWD/native-v2/.bin/debug/crundi-v2 \
  native-v2/tools/pc-run.sh node native-v2/test/pairs.mjs --out ~/crundi-work/pairs-next-2 --port 4600
```

`test/pairs.mjs` already drives every native `test/*-shots*.mjs` script, then the web's rows of the same names
(`test/tools/web-shots.mjs`, the rows of `test/tools/shots-states-*.mjs`), each half from a freshly seeded
`test/tools/shots-server.mjs`, at the rows' sizes (1440x900, and 1024x700 / 1200x900 / 1600x900 for rows marked so),
and writes `index.html` / `index.tsv` with the pairs, the halves missing, and what did not come out. Ports 4600-4606
(check free first). Parts, in its order: shell, around, workbench, chat-2, parked, cru, kid, widgets, kanban, files,
editor, factories, factory-panel, factory-run, docker, workers, homepool, secrets, settings, settings-cru, media, notes,
mindmap, schedule, services, git, then web-only.

Reading it: every pair side by side, at 100%; a difference is a finding with the pair's name, the size, and the
file on the side that is wrong. Each one is fixed in the run or carded in **Backlog** (never To do). The pairs of the
1.21.11 run (`~/crundi-work/pairs`, if still on the PC) are the "before": a difference already there on 25 Dec is
marked so, not counted as phase 2's.

## 2. The screens phase 2 changes, and where each comes from

The full run covers what exists. These are the states phase 2 adds or changes; for each, the size, how the web and the
native side reach it, and **what is missing today** (to be added by the builder of that part, as part of the part, so
the final run needs nothing by hand).

| # | Part | State | Size | Web side | Native side | Missing today |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | C | A user message of **10 drawn lines** (shown whole) and one of **11** (folded to 6, `Show more`) | 1440x900, 1024x700 | a row in `shots-states-2.mjs` with a new scene (`chat-fold`) whose `messages` hold the two (and one from a collaborator, one sent by Crundi) | `chat-shots-2.mjs`, same scene name | the scene in `shots-states-2.mjs` and its seed messages; the native script's row |
| 2 | C | The same opened (`Show less` at the end) | 1440x900 | row: click `.cc-fold` (the shared control's class, whatever it is named) | same, by the driver's click on the control | both rows |
| 3 | C | A 40-line message folded, at the **largest text size** | 1440x900 | row with the text size set in the scene's settings | script sets the client's text size | text size as a scene setting (neither `shots-server.mjs` nor `test/lib.mjs` has one today: missing) |
| 4 | C | Narrow: the fold at a narrow panel (wrap changes the count) | 1024x700, panel ~360 wide | row with two panels side by side | same | rows |
| 5 | C | **Director's chat** with a long factory prompt, folded | 1440x900 | `factory-panel-shots.mjs` / its web rows, scene `factory-ask` extended with a long `kind: 'user'` prompt | `factory-panel-shots.mjs` | the long prompt in the scene |
| 6 | C | A **panel window** of its own (PC client) with a folded message | its window, 900x700 | the compact chat page `/chat/<id>` at 900x700 (the nearest web twin) | `windows.mjs` opens a panel window; a shot of it | a shot step in `windows.mjs`; the web half by `web-page.mjs` at `/chat/<id>` |
| 7 | C | Compact chat page | 390x844 and 1440x900 | `/chat/<id>` via `test/tools/web-page.mjs` | — (web only) | a row; Android counterpart in §3 |
| 8 | D | Kid screen opened **by the server's state** (`screen.page` = this client) | full screen 1920x1080 (Xvfb) | the web's kid screen started with "Start kid mode here" (`kid-listening`, scene `kid-listen`) | `kid-shots.mjs` today marks the device itself (`act('kid-device')`, then `kid-state`); needs a variant where only the server's state with `screen.page` = the client's page id opens it | the stub's `screen` field (`tools/stub-server.sh` / `claude-stub.mjs`) and the script variant |
| 9 | D | Parent's card: `On the PC` with the device name / `In a browser` / none connected message | 1440x900 | `settings-kid-running` (scene `4b-kid-on`) with `screen` added to the answer in `shots-answers-4b.mjs` | `settings-shots.mjs`, same scene | `screen` in the `4b-kid-on` answer, plus a scene `4b-kid-no-pc` |
| 10 | E | Secret prompt with a **20-line command** | 1440x900 and 1024x700, 100% and largest text | `secrets-request` (scene `4b-secret-asked`) | `secrets-shots.mjs`, same | a long command in the scene's `wanted()` request (today short) |
| 11 | E | Folded **Bash row with line breaks** in the command | 1440x900, 1024x700 | a `chat-rows` variant with a multi-line `Bash` input | `chat-shots-2.mjs` | the message in `C` (shots-states-2) |
| 12 | E | Approvals, questions, homepool and PC job cards, run steps, notices, kanban run line, each with a long multi-line text | 1440x900 | scenes `perm-waiting`, `q-several`, `hp-access`, `pc-running`, `factory-ask`, `4a` kanban with a run | the matching native scripts | one long text in each of those scenes (one place: the seed's sample command) |
| 13 | F | Cru's input: empty (placeholder), one line, four lines | 1440x900 | `cru-ready`, `cru-typing` (scene `cru`) plus a four-line row | `cru-shots.mjs` | the four-line row on both |
| 14 | F | The chat composer: empty, one line, four lines; other growing boxes (the side question, Peek) | 1440x900 | `composer-typed` plus a four-line row; `aside-in-chat` | `chat-shots-2.mjs` | four-line rows |
| 15 | H | The What's new step for folding | 1440x900, 390x844 | `docs/build/next-2-review/tour/walk.mjs` on a dev Crundi | `shell-shots.mjs` row `whats-new` (`extras-wn-auto`: the tour with the step's `page`, `/whatsnew/<v>/<art>.html`, in its frame) | the row shows the first step only: a way to step to the new one (the driver's next, or an `extras-wn-at` act) |

G (held Ctrl or Shift on Windows) has nothing to picture; it is checked in the VM (§4).

### 2a. Built (Reviewer, step 2): rows 1-14, by name

All of these come up in the one run of §1 (pairs.mjs picks rows by name; the 390x844 and 900x700 ones are web-only,
taken by `web-shots.mjs <front> 390x844 fold-page` and `… 900x700 fold-page`).

| Row | Web (file: rows) | Native (script: rows) | Scene |
| --- | --- | --- | --- |
| 1, 2, 4 | `shots-states-2.mjs`: `fold-10-11` (small), `fold-open`, `fold-40-open`, `fold-end`, `fold-shared`, `fold-narrow` (360 px panel, small) | `chat-shots-2.mjs`: same names | `chat-fold`: 10 lines (`shot-f10`), 11 (`shot-f11`), one long paragraph (`shot-fwrap`), the owner's 12 (`shot-fown`), a collaborator's 14 (`shot-fcol`), Crundi's 20 (`shot-fsys`), 40 (`shot-f40`) |
| 3 | `fold-largest` (small): the store's `crundi_font_default` = `{"chat":24}`, the largest | `fold-largest`: needs `chat-font max` | `chat-fold` |
| 5 | `shots-states-4a.mjs`: `fold-director` (the Director's chat, its first message the factory's prompt, 28 lines) | `chat-shots-2.mjs`: `fold-director` (project Orchard, `$director` alone in the workbench) | the seed's own |
| 6, 7 | `fold-page`: `/chat/<pics>`, at 1440x900, 390x844 and 900x700 (the panel window's web twin) | a shot step in `windows.mjs` (not mine: Apps builder) | `chat-fold` |
| 8 | (none: a browser's kid screen is the one it started; the web twin is `kid-listening`) | `kid-shots.mjs`: `kid-screen-this-pc` (opens), `kid-screen-other-pc` (stays shut); no `kid-device`, the client's page id `CRUNDI_TEST_PAGE_ID=shots-pc-page` | `kid-screen-this-pc`, `kid-screen-other-pc` (`shots-states-3.mjs`, `screen` in the state) |
| 9 | `shots-states-4b.mjs`: `settings-kid-this-pc`, `-other-pc`, `-browser`, `-unknown`; the card on the workbench `kid-card-other-pc`, `kid-card-browser` | `settings-cru-shots.mjs`: the four `settings-kid-*` | `4b-kid-<n>` (`shots-answers-4b.mjs`, `KID_SCREENS`, said on SSE as `voice-kid` too) |
| 9 (no PC) | none: "none connected" is said by Cru's tool and `/start`, never on a card; the settings button starts it in that browser | Android (§3) | — |
| 10 | `secrets-request-long` (small) | `secrets-shots.mjs`: same | `4b-secret-long`: a 20-line `scp` command, a 3-line reason |
| 11 | `chat-bash-lines` (small), `chat-bash-lines-narrow` | `chat-shots-2.mjs`: same | `chat-bash-lines`: a 6-line Bash, with and without a description, a 3-line notice, a 20-line one running |
| 12 | `perm-long` (small), `question-long`, `homepool-long`, `pc-long`, `factory-long`; `kanban-run-long`, `kanban-run-long-470` | `chat-shots-2.mjs` (the chat's five), `kanban-shots.mjs` (the two) | `perm-long`, `q-long`, `hp-long`, `pc-long`, `factory-long`; `4a-run-long` (each run's line 3 lines) |
| 13 | `cru-input-empty`, `cru-input-one`, `cru-input-four` (`shots-states-3.mjs`, the draft in the store) | `cru-shots.mjs`: same, typed with shift-Return | `cru` |
| 14 | `composer-one`, `composer-four`, `aside-four` (the side question, 4 lines) | `chat-shots-2.mjs`: `composer-one`, `composer-four` (the side question: needs a driver action to type in it) | `chat` |
| D, older server | — | `outdated.mjs`, first part: `GET /api/voice/kid` answered as an older server (no `screen`): shut on another device, open on the one that started it (`kid-old-server-native`), closed when off | the proxy |

**Driver actions the native rows need** (Apps builder). A row whose action is missing prints `SKIP <row>: the
driver has no <action> yet` and takes no picture, never a wrong one:

- `log-show <message id>`: the message's top at the top of the log (rows 1-4).
- `fold-toggle <message id>`: its Show more / Show less, as a press. Without it the row presses the first
  `Show more` on screen by `find` and the mouse, so the control's words must be `Show more` / `Show less`.
- `chat-font <px|max|reset>`: the chat's text size, as the web's `crundi_font_default` (row 3; and 10 at the largest).
- `CRUNDI_TEST_PAGE_ID`: the page id the client sends on `/ws` (row 8), or the driver reports it in `state`.
- A shot step in `windows.mjs` for a panel window with a folded message (row 6).
- A way to type into the side question (row 14's `aside-four`).
- The tour's step forward (row 15, `extras-wn-at <n>` or the driver's next).

The web rows `fold-open` and `fold-40-open` wait for `.cc-fold-btn` and fail until the Web builder's fold is merged;
every other row comes up today.

**Run on 29 Dec (HEAD dc317b5e), web of today, native the 25 Dec debug binary** (`~/crundi-work/pairs-next-2-web`,
`~/crundi-work/pairs-next-2-native`): all web rows came up except those two. Native: taken where the old binary allows;
the fold rows skip on `log-show` / `chat-font`, `kid-screen-this-pc` skips (no page id), the kid row of `outdated.mjs`
is written and not run. Pairs already different on 25 Dec, so not phase 2's: the Bash rows with line breaks and the
secret prompt's 20-line box draw over the rows under them (E, as next-2.md says); the native top bar has no Docker tab
and a Browser button; Harbour's workbench has Shell alone on the right natively, Shell over Git on the web; Cru's
four-line field shows its end natively and its start on the web; the waiting line under an approval is cut with no
ellipsis natively.

### 2e. Round 7 (29 Dec, f67be555; the client `.bin/final`, FROM 438a30a5 14:14:37)

**The rows rounds 4 and 5 changed, taken again**: `pairs.mjs settings-cru chat-2 widgets --port 4750`, into
`~/crundi-work/pairs-next-2-r7`. 188 pairs, 6 native only, 0 web only, 35 minutes. One new row,
`widget-text-one-line`: a widget whose text has line breaks, shown once with `lines: 1`, once with `lines: 2` and
once in full (`gate-notice` in `test/tools/shots-widgets-3.mjs`, scene `w-line`, rows in `widgets-shots.mjs` and
`shots-states-3.mjs`). No row showed one before.

| Pair | What it shows | Verdict |
|---|---|---|
| `settings-kid-other-pc` | "On the PC, Studio PC · 18 min · Count the boats" on both | **F19 fixed** (the Settings note now says where, first) |
| `settings-kid-browser`, `-running`, `-unknown` | "In a browser · 18 min …" and "18 min · Count the boats" on both; the same buttons and the same line under the card | fine |
| `settings-kid-this-pc` | the PC: its own kid screen over everything (by design, the screen is this PC's); the web: "On the PC, harbour-desk · 18 min …" | fine |
| every settings-kid row | the PC's column starts 5 px further right (508 against 503 at 1440); the same offset in round 5's pictures | not new |
| `later-menu` | the same menu, the same items and times (each taken at its own minute) | fine |
| `later-pick` | the PC opens the dialog with its date field closed and 400 px wide, with a ×; the web opens it 560 px wide with the calendar and the times already open, and no × | the row's staging differs (the web opens the picker as well). The widths and the × were not compared before (no earlier pair of this row): nit, below |
| `widget-text-one-line` | `lines: 1`: one line on both, its breaks as spaces (F58 fixed on the PC). `lines: 2` and in full: **the PC keeps the text's line breaks; the web runs them into one line** (`.wv-text` has no `white-space: pre-line`, `src/design-system/widget-native.css:152`) | finding (Web, nit): the same as F60 was for the factory's follow-ups |

![PC above, web below: the same widget text, kept to one line, to two lines, in full](vm-29dec/widget-one-line-pc-over-web.jpg)

The one-line text fits at 1440, so its "…" is not in the picture. The unit test
`a_text_kept_to_one_line_lays_its_breaks_out_on_that_line` covers the cut.

**The VM run** (vm.md, "The run, 29 Dec"): G fails on the build without its hunk and passes on the final one (F38).
Typing by real keys into a panel window fails on both builds: Windows had no front window to send the keys to. Not
proven to be the app.

## 3. Android beside the web (C, A, B)

No device or emulator on the PC (`~/android-toolchain/sdk` has no `emulator` or system image; `adb devices` empty).
Android is seen through its Robolectric screen tests (`android/app/src/test/.../screens/*Screens.kt`, pictures by
Roborazzi) at 412x915, beside the web at the same size:

- C: a new `*Screens.kt` with the same 10 / 11 / 40-line messages, folded and opened, phone and bubble size
  (`Shell2BubbleScreens.kt` is the bubble's), largest font scale. Web half: `/chat/<id>` and the panel at 412x915.
- A: Inbox over Workbench, then Workbench (pictures of the bar and what is shown).
- B: the bubble's menu sheet at bubble size, with its 56 px of scrim, the `×` and the Text size page's back arrow.

The real phone is the owner's try.

## 4. The full suites and the VM

- `native-v2` unit tests: `native-v2/tools/pc-build.sh test` (whole workspace), inside the lock.
- End-to-end: every `native-v2/test/*.mjs` that is a suite (not `*-shots*`, not `pairs`, `gallery`, `lib`, `png`,
  `launch`), each `tools/pc-run.sh node test/<name>.mjs` against `tools/stub-server.sh <port>`, one at a time,
  the frame meter's idle = 0 checked. The list is taken from the folder on the final tree, so a suite added in phase 2
  is in it. A suite a builder already ran on the final commit is not run again; its result is named.
- Windows: `tools/pc-win.sh` with `tools/win-check.mjs`, once, for E, F and G together, when the lock is free and 8 GB
  are available; `docker stop win11` after, also on failure.

## 5. What this cannot see

- Real GPU and HiDPI: Xvfb at scale 1 only.
- The owner's real data (long histories): the 500-message log of C is a seed, measured with the frame meter, not
  a feeling.
- The PC client against an **older** server (no `voice-kid-screen`): `test/outdated.mjs` and the `old-server` scene
  are the way; a kid row on the old server needs adding to `outdated.mjs`.

### 2b. The PC client's part, 29 Dec (client 2d5f33f4+, `native-v2/.bin/debug-apps`)

- Native halves of rows 1-14 taken with the new client: `~/crundi-work/pairs-next-2-native-new` (the web halves of
  step 2 in `~/crundi-work/pairs-next-2-web`; the Web builder's fold was not in that web).
- `native-v2/test/fold-probe-shots.mjs` (not in pairs.mjs): the fold in the virtual list (500 entries: open, scroll end
  to top, row jumps, idle frames; across the limit by width and text size; several open; a message arriving under an
  open one; Show more while Claude writes; a press on a hidden link; a drag over a folded bubble, copied), and its
  `boxes` (the composer at 1, 2, 4, 10 lines, caret at the start and end) and `cards` (row 12 at the largest text,
  1440 and 1024) modes. Scenes `probe-*` in `shots-states-2.mjs`.
- The parts this phase does not change, by `pairs.mjs`: `~/crundi-work/pairs-next-2-unchanged` (index.html there).
- `settings-kid-*`: this PC's row runs last (its kid screen, once up, stays up by design, and covered the others).

### 2c. The parts this phase does not change, judged (Round 4, 29 Dec, HEAD 63672c0b)

Pairs in `~/crundi-work/pairs-next-2-unchanged` (web half and PC half side by side; `index.html` there). The
ranking is the mean pixel difference; every pair above 2 was looked at, the rest skimmed.

**homepool** (29 pairs) and **secrets** (16):

| Pair | What differs | Verdict |
|---|---|---|
| `homepool-node-once` (10.0) | the PC dialog has no QR | the fixture, not the client: the stub's QR was a hand-made path (`v5h5v-5z` in the eyes) that `homepool/rules.rs qr_runs` cannot read; the real server's `src/qr.js` writes only `M x y h n v1 h-n z` runs, which it reads. `shots-answers-4b.mjs` now sends `src/qr.js`'s own SVG. Taken again below. |
| `inbox-conversation-1024` (9.8), `inbox-narrow` (7.9), `inbox-narrow-page`, `inbox-1024`, `inbox-chat`, `inbox-copied`, `inbox-chosen`, `inbox` | the PC client floats the two waiting secret requests over the Inbox; the web shows none | real, the web's: `crundi-secrets.js drawDock()` runs only from `draw()`, which runs after `load()` or a `secret-requests` event, and `load()` only when the Secrets tab is opened (`webapp-html.js` 8536, 8707). A request already waiting when the page opens floats on the PC at once and on the web only after a new request or a visit to Secrets. Finding (Web, nit, pre-existing). |
| `homepool-node-menu` (6.7) | the menu opens a few px lower on the PC; the PC's "Move to…" row has a chevron | same items, same order; the chevron is the PC's submenu mark. Fine. |
| `secrets-request-long-1024` (5.0) | the PC's command box is a little wider (no pane scrollbar beside it) | fine |
| `start-secret` (3.4) | the web scrolled the Start form to its end before the dialog, the PC kept it at the top | the dialog itself is the same; the page behind differs in scroll only. Fine. |
| the rest of homepool (`-1024`, `-add`, `-activity`, `-key*`, `-form*`, …) | clock times (the two halves were taken minutes apart), anti-aliasing | fine |
| the rest of secrets (all ≤ 1.5) | anti-aliasing | fine |

`homepool` taken again after the fixture fix (30 pairs): `homepool-node-once` now has the same QR on both; the PC
focuses Done when the dialog opens (its ring shows), the web after a mouse click does not show it. Fine.

**settings** (20 native), **media** (14), **notes** (16), **mindmap** (19), Round 4 with the client in
`native-v2/.bin/debug-apps`:

| Pair | What differs | Verdict |
|---|---|---|
| `settings-password`, `settings-pairing`, `settings-oauth`, `notes-row-menu`, `notes-block-menu` | no web half: `pairs.mjs` finds no web row of that name in `shots-states-4b.mjs` | not compared; the web scenes are missing (test gap, mine) |
| `media-card` (17.6) | the web half shows the **Task media** dialog; the PC half shows only the card's **Attachments** popover (two thumbnails and +), drawn left of the card | not judged: `media-shots.mjs` opens the popover through the driver (`planning:kanban-clip`, no real click, so its place proves nothing) and then clicks at its + to open the dialog; the dialog did not come up before the picture. Either that click missed or + did nothing: to be taken again with a real click on the card's clip and a check that the dialog is up (mine). |
| `settings-device-app` (7.7) | web: "Crundi app 4.8.2, 4.9.0 available", worker on; PC: its own build "1.21.12-dev.1, Up to date", worker greyed ("this build has no worker program") | the PC reads its own version and build, not the scene's: staging. Fine. |
| `media-viewer-video` (5.7) | the web shows the browser's video controls at the end; the PC's still shows none | the controls are the page engine's own (the PC viewer shows a video as a page, `shell/src/viewer.rs`); hover not tried. Not judged. |
| `mindmap-help` (5.1) | the PC's dialog sits about 15 px lower and is a little wider; same rows, same words | fine |
| `notes-panel` (5.0) | pages in another order (PC: Snippets 2nd, web: 3rd); the chat's mode pill says "Ask" on the web and "Manual" on the PC | order: the halves were taken minutes apart and the order follows times; the pill: both clients have name Manual / short Ask (`models.rs` 27, `claude-chat.js` 3478) and the panel is right at the 483 px step. Fine. |
| `settings-narrow-page` (4.1) | web shows PIN and PC lock, PC shows Updates | the two halves are on different sections, so this pair compares nothing; each section has its own pair (`settings-*`), which match. Not judged (staging). |
| everything else in these four (≤ 3.2) | clock times, anti-aliasing, a scrollbar | fine |

**Not taken this round:** `schedule`, `services`, `git`. `pairs.mjs` waited about 25 minutes for the build lock
(held by the Apps builder's PC suites) and was stopped by PID, as the Director allowed ("do not wait for the last
pairs"). Their comparison card stays open for those three: `NATIVE_BIN=$PWD/.bin/debug-apps/crundi-v2
tools/pc-run.sh node test/pairs.mjs schedule services git --out ~/crundi-work/pairs-next-2-unchanged --port <n>`.

**Fold probe, mended (Round 4):** `fold-probe-shots.mjs` finds the linked message by its first line (a folded
message now lays out only its shown lines) and takes the line height from the rect's own lines; "three opened"
brings each of the five rows into view before reading it (the driver reports a fold only for drawn rows: that was
the fail on a good build). Run once on `debug-apps`: every check ok, none skipped; 500 entries open in 91-102 ms,
0 idle frames.

### 2d. Round 5 (29 Dec, HEAD 3f3be570, the PC client's round 3: `native-v2/.bin/r3`, FROM 2997e69b 10:20)

**Rows round 3 changed, taken again** (`~/crundi-work/pairs-next-2-r3`, both halves from this tree):
`perm-long` (+1024), `pc-long`, `factory-long`, `factory-ask`, `homepool-access`, `question-one`, `chat-bash-lines`,
the `fold-*` rows (10-11, open, 40-open, end, shared, largest, narrow, director; 1024 where marked), and
`settings-kid-running`, `-other-pc`, `-this-pc`. Also the fold probe's `cards` mode (`/tmp/rv-cards`, the six long
cards at the largest text, 1440 and 1024).

| Pair | What it shows | Verdict |
|---|---|---|
| `perm-long`, `perm-long-1024`, `max-perm-long-*` | the wait line ends in "…" inside the column on both; its code is the web's 12 px mono (crop compared at 1.6x) | F37, F18 fixed |
| `factory-long` | the card's edge is the web's line colour (40,41,45 against 40,41,46 at the same pixel), no accent | F44 fixed. The follow-ups keep their line breaks on the PC (F42) and run on in one line on the web: `.cc-fr__fu` has no `white-space: pre-line` (finding, Web, nit) |
| `fold-10-11` and the other fold rows | the sixth line fades on both; same lines, same "Show more" | F17 fixed |
| `fold-largest-1024` | the same lines at the largest text | fine |
| `settings-kid-other-pc`, `-this-pc` | the web: "On the PC, Studio PC · 18 min · Count the boats"; the PC: "18 min · Count the boats" | the Settings page's own card (`operations/src/settings/kid/note.rs` 27-28) has no where at all; only the desktop card (`kid_card.rs`) was put in the web's order. F19 reopened (nit) |

**F55, the rows that had no web half** (`~/crundi-work/pairs-next-2-f55`; the web rows added to `shots-states-4b.mjs`):

| Pair | Verdict |
|---|---|
| `settings-oauth`, `settings-password`, `settings-pairing` | the same dialog, words and state on both. Fine. |
| `notes-row-menu` | the PC's menu has a title ("Moorings") and "Open in a workbench pane"; the web's has neither (Open, Move to trash). Real (finding, nit) |
| `notes-block-menu` | the same items once both take the second block (the web's row now presses the second grip). The PC menu has a "Block" title; its place comes from the driver's `grip` act, not a press on the grip, so it proves nothing |
| `media-card` | `media-shots.mjs` now presses the card's clip where the board's boxes say it is, then the popover's + (after the attachments): the PC opens the same **Task media** dialog as the web. The popover opens under the card's clip. Fine. |

**schedule** (15), **services** (18), **git** (34), with `pairs.mjs` on the round-3 client (304 pairs in
`~/crundi-work/pairs-next-2-unchanged` now; every part of the comparison is judged):

| Pair | What differs | Verdict |
|---|---|---|
| schedule, all (≤ 2.9) | `schedule-does`: the page scrolled a little further on the PC; same fields, words and state | fine |
| services, all (≤ 2.9) | `services-off`, `-port`: the page behind the dialog scrolled differently; the dialog the same | fine |
| `services-add-forward` | no web half | not compared (the same gap as F55: no web row of that name) |
| `git-running` (7.9), `git-repo-picker` (7.5), `git-menu-file`, `git-branches`, `git-branch-new`, `git-stashes`, `git-failed` | the web shows `new-name.md` on the right, the PC `server.js`; in `git-running` the web's box says "Another git operation is running here", the PC's "Committing…" | staging: `git-shots.mjs` runs every row in one client, so the file chosen in an earlier row stays chosen; each web row starts fresh on the first file. The menus, lists and boxes themselves match. Not a client difference. |
| `git-whole` (7.4) | the web in Side by side, the PC in Unified | the two halves were taken in different modes; each mode has its own pair (`git-unified`, 3.6, matches). Not judged. |
| the rest of git (≤ 4.5) | anti-aliasing, the chosen file as above | fine |

**What I could not do this round:** a desktop notification pressed while the kid screen is aside for the sign-in
(the probe covers Ctrl K, the tray's picks, a panel window and Cru); the release build's scroll cost (F40: debug only).
