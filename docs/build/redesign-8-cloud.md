# Phase 8: jobs for cloud sessions

Jobs A to AL are done and joined (24 Dec). Out: AM,
at the end of this file. Read "For
every job" first, then the second batch's rules, then the third batch's, then
wave two's: a later rule wins over an earlier one.

Jobs the owner runs as Claude cloud sessions, beside the factory. Each is
code that nobody else is writing. Your prompt names one job. Do that one only.

## For every job

- Start from the branch `factory/crundi-redesign-director-517113`. Push only to
  a branch of your own, never to that one, `dev` or `main`. No pull request, no
  tag, no release. The factory's Director fetches your branch and joins it.
- This repository is public: no secrets, no private addresses, in code or commits.
- What it is: `native-v2/` is Crundi's PC client, Rust on GPUI. Read
  `native-v2/ARCHITECTURE.md` and `AREAS.md` first, then your sections of
  `docs/build/redesign-8-4a.md` (A to C) or `redesign-8-4b.md` (D and E). The web
  page is the reference for behaviour.
- **Only your files**, listed in the job. Others are changing `crates/chat`,
  `shell`, `widgets`, `theme`, `core`, `webview`, `desktop` and `operations` now.
- The new shared controls are not there yet. Use what `crates/widgets` has
  today, build no control of your own, and restyle nothing. A small marker
  `// 4a: …` where a shared control comes later.
- Existing features stay. Nothing may be drawn while idle (section 5).
  Never `cx.refresh_windows()` or `window.refresh()`.
- Building, in the cloud only. Packages:
  `sudo apt-get update && sudo apt-get install -y --no-install-recommends pkg-config libxcb1-dev libxkbcommon-dev libxkbcommon-x11-dev libwayland-dev libfontconfig1-dev libfreetype-dev libasound2-dev libssl-dev`.
  Then, in `native-v2`:
  `export CARGO_PROFILE_DEV_DEBUG=0 CARGO_INCREMENTAL=0`, and
  `cargo check -p <your crate> -j4`, `cargo test -p <your crate> -j4`. Run them
  in the background with a log. At the end `cargo check -j4` (the whole client)
  and `tools/check.sh`. Do not use `tools/build.sh` or `pc-build.sh`, and do not
  build `crundi-browser-host` or anything needing CEF: its download is blocked.
- You cannot see the screen there. Say in your last message what was not tried.
- Commit in small steps and push after each: an idle cloud machine can be lost.
  Commit messages end with the line `Made with Crundi (https://crundi.faruhaan.com)`.
- End with: the branch's name, what is done, what is not, and anything you
  needed in a file that is not yours.

## Job A: Files that never lose your text, and Git and Files cut into parts

Files: `native-v2/crates/workspace/src/{lib,git,files,wins,frames}.rs` and what
they become; one new `native-v2/crates/core/src/files.rs` with its `mod` line.
Not `terms.rs`, `vt.rs`, `media.rs`, `diff.rs`, `diffview.rs`, nor `git/diff/`.

1. **P2f round 0** (section 2.1): `git.rs` to `git/mod.rs`, `files.rs` to
   `files/mod.rs` with `git mv`; `lib.rs`'s driver actions into `git::act`,
   `files::act`, `wins::act`. Nothing changes on screen. A commit of its own.
2. `core/src/files.rs`, pure, as the list under section 12's table says, with tests.
3. **Not saved** and **Changed on disk** (the two rows of section 12): Esc loses
   typed text today, and a save writes over a file that changed meanwhile. Both
   with today's windows and dialogs; the tabs come later. Server: `files-guard`
   in 3.1, with the way for an older server. The text is kept over a restart.
4. Git's endless 8 s question becomes the timer of section 5.

## Job B: Factory screens that redraw only what changed

Files: `native-v2/crates/planning/src/factories/**` and `planning/src/lib.rs`.
Not `kanban`, `notes`, `mindmap`, `schedule` or `media`, and nothing in `core`.

1. **N5's split for the factories** (section 2.1, 3.2): `mod.rs` keeps the area's
   hooks, `store.rs` holds one entity per thing (`Lists`, `RunStore`, `EditStore`,
   `Folds`). The old screens go on working. Nothing changes on screen.
2. Section 5's rows for the factories: no fetch every 3 s (events, one safety
   read every 60 s while shown and live, an equal answer notifies nobody), and
   one change no longer redraws list, editor, canvas and dialogs together. The
   clock of each second waits for a shared control: leave it, but let it redraw
   only its own small view.
3. The editor turns an employee's model Fable into Default when it opens and
   saves a factory. Keep it, and offer Fable in the lists; keep every field the
   client does not know, byte for byte. Tests for both.
4. `words.rs`: the words and times of a run (section 3.4), pure, with tests.
   Not the empty files of 3.5, and not `core/src/flow`: others write those.

## Job C: the diff's engine

Files: new files in `native-v2/crates/workspace/src/git/diff/` only
(`mod.rs`, `model.rs`, `rows.rs`, `legacy.rs`, `select.rs`), and one line
`pub mod diff;` in `crates/workspace/src/git.rs`. Leave today's `src/diff.rs`
and `diffview.rs` as they are; copy what you need. No screen, no GPUI types.

1. Section 11.5's rows from the server's `parts=1` answer (`diff` and `show`):
   unified and side by side, changed parts and whole file, changed words, line
   numbers, folds. The web's `src/` counterpart is `crundi-diff.js` (find it with
   `git ls-files`); fixtures are `scripts/fixtures/git/diff-*.json` and
   `show-merge.json`.
2. `legacy.rs`: the same rows from an older server's answer (`fromTexts`,
   `parsePatch`) and the patch its Stage needs (`patchFor`), equal to the web's.
3. `select.rs`: choosing lines (press, drag, Shift, Ctrl), a change's lines, and
   what is sent (`docs/build/redesign-7b.md` 3.3, `lines`).
4. Every state of 11.5 as data: binary, too large, no differences, line endings
   only, no newline, submodule, renamed. A 20,000 line diff makes its rows once,
   and rows are taken by index without copying the text.
5. Colours of the code by `core/src/syntax.rs`, as a function that can run off
   the UI thread. Tests against every fixture, with the web's result as the truth.

## Job D: Notes that never lose a word

Files: `native-v2/crates/planning/src/notes/**` and `native-v2/test/planning/notes.mjs`.
Read `docs/build/redesign-8-4b.md` 6.1 and 7.3. Today's look stays; the screen is
redrawn later.

1. **H1 to H4**: every request carries the project and page it was made for; the
   answer to a page that was left is not dropped; on a conflict the copy is made
   first; a trash, a project switch and a sign-out save first; no editor without
   a page. Quitting as ruling B12 (0.2) says, as far as it can be done in
   these files; say what is needed elsewhere.
2. **H14**: only blocks that were touched are written again. Its four cases.
3. The retry every 4 s for ever (6.2, the Notes row).
4. Put the line of saves in its own `save.rs`, with no GPUI in the part that
   decides, so each of these has a unit test that fails on today's code.

## Job E: small faults in five tabs that do harm

Files: `native-v2/crates/operations/src/{homepool,info,docker}.rs` with their
folders, `native-v2/crates/planning/src/{mindmap,schedule}/**`. Not `settings*`,
`extras.rs`, `panels*`, `services*` or `notes`. Read `docs/build/redesign-8-4b.md`
6.1, 8.3, 9.2 and the rows of 14 and 15 named there. Today's look stays.

1. **H5, H6** Homepool: a change of a key never sends its kind and keeps its
   lists; an expiry or a cap that cannot be read is an error under the field.
2. **H7** Info: Merge shows the commits and conflicts and asks; Revoke and New
   passcode ask. **H8** Docker's and Homepool's Public forward and Refuse ask.
   Use today's `w::ask`, and run every answer in `cx.defer`: a dialog's answer
   that updates its own view from inside its listener crashes the client.
3. **H10** Mindmap: a refused idea stays with everything under it, a refused edit
   is kept, Details closes only when the save was accepted.
4. **H11** Schedule: drawing the editor never changes the draft.
5. A unit test for each that fails on today's code.

---

# The second batch: F, G, H, I, J

The shared controls (buttons, fields, menus, dialogs, forms, lists of choices) are
in `crates/widgets` now, in the design system's look. Every rule of "For every
job" holds, but for these:

- **Now you build the new look.** `docs/design-system.md` is the spec; the web
  page is the reference, screen for screen. Colours and sizes only from
  `crates/theme` (`T::`). A size that is missing there goes into a `sizes.rs` of
  your own module, read from the web's CSS, never typed by eye; `theme` is not
  yours. Icons are Crundi's (`tools/icon-map.json`), never emoji.
- A control you miss: look in `crates/widgets` and the gallery first
  (`crundi-v2 --gallery`). If it is not there, name it in your last message and
  use the nearest one. Job F alone writes new ones.
- **Look at your work.** The client runs on a virtual screen: also install `xvfb
  mesa-vulkan-drivers dbus-x11 imagemagick libnss3 libgbm1`, `npm ci` at the
  root, and follow the head of `native-v2/test/lib.mjs`
  (`VK_ICD_FILENAMES=…/lvp_icd.json`, `tools/stub-server.sh`, a build of your own
  with plain cargo). Server and client ports 4780 to 4799, on 127.0.0.1. For the
  web's picture beside yours: the head of `native-v2/test/tools/web-shots.mjs`.
  Where the browser host is missing, web pages stay blank: that is expected.
- Pictures go in `native-v2/screens/redesign-8/cloud/<job>/`, at most 20, 1440
  wide. No picture, no "looks right": say what you did not look at.
- Everything is reached by keyboard as on the web, one Esc closes one layer, and a
  listener that updates its own view defers (`cx.defer`): it panics otherwise.
- Rows, lines and cells that repeat are painted or in a `uniform_list`; only what
  is in view exists. Unit tests with the fixtures in `scripts/fixtures`.

## Job F: the page parts

Files: new files in `native-v2/crates/widgets/src/`, one a part, their `mod` and
`pub use` lines in `lib.rs`, and their sections in
`native-v2/crates/app/src/gallery.rs` in a new `gallery/parts.rs`. Do not change a
control that is there, nor the shell's controls (pacing meters, rail item, panel
header, jump list, crop view, connection dot, reconnect line, project picture):
the Native client developer writes those now.

1. `docs/build/redesign-8.md` 6.3, the row "Card, Row, Setting row…": `set_row`,
   `lrow`, `row2`, `sect`, `stat`, `notice`, `alert_line`, `output_box`, `kv`, `crumbs`,
   `tree`, `view_page`, `cols`, the meter line, `empty`. Words and numbers from
   `scripts/fixtures/page-components.json` and `planning-components.json`; the
   web's are in `app/vendor/crundi-ds.js` and `src/design-system/ds.css`.
2. `docs/build/redesign-8-4a.md` section 4: `drop_mark`, `foot_band`, `split_pane`,
   `code_view`, `CodeRow`, `issues_pill`.
3. `docs/build/redesign-8-4b.md` section 4, those that are in neither list.
4. Each in the gallery in every state, beside `/dev/style` of the web.

## Job G: the factory's canvas

Files: new `native-v2/crates/planning/src/factories/canvas/**`; its `mod` line and one
new driver action for the tests in `factories/mod.rs`. Today's editor and run keep
their old canvas: the new one is not put in their place yet.

Read `docs/build/redesign-8-4a.md` 3.5, 5, 7 and 8, the mockup
`mockups/factory-redesign.html`, and the ported rules in
`crates/core/src/flow/{tree,model,route,words,tidy,live}.rs`: places, routes and
words come from there and are not worked out again.

1. `CanvasView::new(source, mode, cx)` with the modes Edit, Run, Panel and Dry:
   cards, department frames open and closed, lines with their labels, decisions,
   waits, the Director; pan, zoom, fit; the legend; what is chosen, by pointer and
   by keyboard.
2. In Edit: drag a card, draw and drop a line, the menus of a card, a line and the
   ground, tidy, undo. It hands changes out as `flow` edits; it saves nothing.
3. In Run: who is at work, the hot edge, badges, the figures; still but for the
   small dots of people at work that are in view.
4. Section 8.3: a pan or a zoom builds nothing again; a token count redraws one
   card. A test that counts what is drawn.
5. Pictures of the mockup's `#editor`, `#run` and `#bench,canvas` beside yours.

## Job H: Git's graph, branches and stashes

Files: new files in `native-v2/crates/workspace/src/git/`: `store.rs`, `acts.rs`,
`menus.rs`, `graph.rs`, `commit_view.rs`, `branches.rs`, `stashes.rs`, `asks.rs`,
`sizes.rs`, with their `mod` lines and one driver action in `git/mod.rs`. Not
`git/poll.rs`, `git/diff/**`, the rest of `git/mod.rs`, `files/**` or `wins*`:
another builder is in them.

Read `docs/build/redesign-8-4a.md` 3.1, 3.2 and 11 to 11.3, `docs/build/redesign-7b.md`
2 to 5, `app/vendor/crundi-git.js`, and the ported `crates/core/src/git_lanes.rs` and
`git_graph.rs`.

1. `git::GitStore` by project (3.2): repositories, info, refs, graph pages, running
   operations; an equal answer notifies nobody; a late one is dropped.
2. `acts.rs`: the one table of `can` and `why`; `menus.rs`: the five lists.
3. G6 the graph as 11.3 says; G7 a commit; G8 branches, remotes, tags; G9 stashes;
   G16 their questions, with `preview` first where work can be lost, and the
   server's own words.
4. The mark of a branch that is checked out in another worktree.
5. A driver action shows each screen with a project of the test server
   (`scripts/seed-git-try.mjs`). Git's tab keeps today's screen: it is put
   together when the changes and the diff are there.

## Job I: native widgets, drawn by the client

Files: the new crate `native-v2/crates/native-widgets/**`, its lines in
`native-v2/Cargo.toml`, `Cargo.lock` and `crates/app` (a section
`gallery/native.rs`), and a row in `AREAS.md`.

Read `docs/build/redesign-8-3.md` 3.4 and 9 (not 9.9), `docs/design-system.md` "Native
widgets", `app/vendor/crundi-native-widgets.js`, `src/design-system/widget-native.css`, and the ported
`crates/core/src/nw_*.rs`: binding, formats, layout, chart scales and the graph's
places come from there.

1. The crate with `Host`, `Native` and `Place` exactly as 3.4 has them. It depends
   on `core`, `theme`, `widgets` and gpui-component, never on `shell` or `operations`,
   and makes no request itself.
2. Every content component, list, table, calendar, heatmap and timeline; then the
   inputs with their checks and saving; then the charts, the diagram and svg; then
   the chip's face. In that order: a part that is not reached is left out whole.
3. 9.2: a value that changes redraws only what is bound to it. A test that counts.
4. `capture/`: only an empty `mod.rs`; others write it.
5. The web's `/dev/style#native-widgets` at 360, 560 and 960 wide beside yours.

## Job J: the factory editor never loses an edit

Repairs from the Tech lead's reading of job B; no new look, so the first batch's
"restyle nothing" holds here. Files: `native-v2/crates/planning/src/factories/**` but
`canvas/` (job G is there; of `mod.rs` leave its one line to it),
`native-v2/crates/core/src/{time,days}.rs` (added to, nothing changed), one feature in
`native-v2/Cargo.toml` (17), `native-v2/test/planning/factories.mjs`. Found by reading,
none reproduced: check each in the code first, and say so if one is wrong. Each of 1
to 9 gets a test that fails on today's code. In this order:

1. `edit.rs` `save_now`: nothing stops a second save while one is out (autosave,
   Ctrl S, Back): the same `baseVersion` goes twice, our own save comes back as
   "Changed elsewhere", or its answer is dropped and the edits are gone. A `saving`
   flag; "again" is remembered and sent with the new version; `then` runs after the last.
2. `edit.rs` `"e-back"` ignores the save's answer. Close only when saved; else stay,
   show the reason, offer "Leave without saving" and "Stay". The error page's own
   Back still closes.
3. `edit.rs` `open` replaces the editor's state without looking at `dirty`
   (`mod.rs` `open_run_in_tab`, `open_sub` leave it behind): the same save-or-ask first.
4. `mod.rs` `on_signed_out` uses `reset_quiet`: up to 1.2 s of edits go. Save first; a
   dirty editor counts as unfinished work. Give one function that says whether
   something is unsaved and one that saves it: quitting and sign-out call them
   (another builder writes that side).
5. `view.rs` `typing in a run's Usage limits` (854, 541; `parts.rs` 388): the old
   number comes back in the box while Apply sends the typed one.
6. `parts.rs` `sync` fights the typing wherever the model cleans the value at each
   key: numbers (`edit.rs` 856 to 903: "8" becomes 50), lists (rules 892, pinned, allow
   and deny 809: a new line, comma or space is eaten). While the box has the focus its
   own text stands; clamp and tidy on leaving. One repair in `parts`; tests: typing
   "80", a new line in rules.
7. `parts.rs` 337 `look` compares only the number of rows, so old names stay drawn
   while Enter picks from the new list. Compare the whole `Slash`.
8. `view.rs` 207 `showing` leaves out a hidden or minimised window: the 60 s read,
   the minute words and the waits go on. As `workspace/src/git/poll.rs` does; one read
   when it comes back.
9. `mod.rs` 325 `run_event`: a `factories` event without a project is dropped while a run
   is on (`app/vendor/crundi-factory-bench.js`); a burst is gathered for 250 ms, one
   request out plus one "again"; triggers are read only when idle.
10. `mod.rs` 559 `panel_load`, 391 `load_library`: a failed read is taken for an empty list.
    Keep what is shown; with nothing shown, say it could not load, with Retry.
11. `mod.rs` 598: any event opens Triggers again after it was folded. Only on a
    project's first load.
12. `edit.rs` 1151, the Gatekeeper's models in the web's order: Haiku, Sonnet, Opus,
    Fable, then an unknown one.
13. `edit.rs` 693: Ctrl S saves only when something changed; only the button forces.
14. After a conflict "Changed elsewhere" and Reload stay, and nothing is saved by
    itself until it is reloaded.
15. `reload`: a failed read says why, in a toast.
16. `dlg.rs`: the forms that hold a PIN, a passphrase or a webhook's secret get a
    `Debug` that leaves them out.
17. serde_json's `float_roundtrip`, so a long number goes back as it came.
18. A Reload during a drag ends the drag first.
19. What `words.rs` has twice goes, and `core/src/flow/live.rs` is called: `clock`
    (`work_time`), `money`, `run_short` (`short`), `LIVE`, `is_live` and `model.rs`'s `ACTIVE`,
    `is_active` (`active`), `waiting_of` (`open_waiting`), `WaitLine`, `wait_line`, `Tone`,
    `RunTime` (`Figures`: core's clock is the right one). `MONTHS` and `days_back` are in
    `core/src/days.rs`. `day_word`, `when`, `ago`, `short_ago`, `to_midnight` move to
    `core/src/time.rs`, held by the web's cases.

## Job K: the ported rules' repairs

Files: `native-v2/crates/core/src/{nw_view,nw_chart,nw_layout,nw_format,cru_forms,workers,sched_words,plain_text}.rs`, a new
`core/src/local_time.rs` with its `mod` line, a new `core/src/json.rs` with its `mod` line, `scripts/fixtures/**` (rows added). Not
`nw_names`, `api.rs`, `live.rs`, `time.rs`, `days.rs`: others are in them. No screens and no pictures: `test -p crundi-core` only.

Read `docs/build/redesign-8-3-ports.md` first: its table numbers are used here. Each repair has a test that fails before it. The
web's side is run in node to get the expected values, never worked out by hand.

1. Row 1: no filter on declared sources; `chipView` read beside `chip.view`. Tested with an answer as `/api/widgets/doc` gives it
   (`src/widget-api.js`, about 492), not only with a manifest. Keep today's function names: job I's crate calls them.
2. Row 2: a table's `filter`: its cells are marked too (the fixture with `filter: "state.q"`).
3. Rows 3 and 4: a guard for a step of 0; ticks rounded half away from zero at 12 digits.
4. Rows 5, 6: stay as they are (the web is put right later). Say so in a comment with a test each.
5. Row 8: one helper `local_time` for a time without an offset: both offsets tried, the earlier instant when the hour repeats, the
   offset before the change when it is skipped; used by `nw_format` and `sched_words`. Berlin, Cairo, Beirut, New York, Lord Howe,
   both changes of a year, each beside node's answer for the same zone.
6. Rows 9, 10: `clamp_width` takes the drawer; the form is asked with the stored width as it is; a stored width outside 320 to
   560 is 380. One function gives form and width together, so a caller cannot take them in the wrong order.
7. Row 11: no `width` and `"auto"` are two values.
8. Row 12: a small type that remembers copies' names over reports.
9. `json::parse(&[u8])`: a lone surrogate escape (`\ud83d` without its other half, either half) becomes U+FFFD, everything else is
   untouched, a good text is parsed without a copy. With tests on escapes of escapes (`\\ud83d` is text). PC builder 1 calls it
   from `api.rs` and `live.rs` afterwards.
10. "Left to the caller" of the same document: each of those a line in the module's own documentation, where the caller looks.
11. `plain_text`: thousands of nested marks do not end the client: a depth limit, a test with 100,000.

## Job L: the factories' second repair, and the canvas's first

Files: `native-v2/crates/planning/src/factories/**` (of `mod.rs` leave the keeper: PC builder 1 adds it now),
`native-v2/crates/core/src/flow/{edit,live}.rs` (`edit.rs` new), `native-v2/test/planning/factories.mjs`. From the Tech lead's reading of
jobs J and G; none reproduced: check each in the code first, and say so if one is wrong. Each point whose number is **bold** gets a test
that fails on today's code. F is `factories/`, C is `factories/canvas/`. The web's canvas is `tools/factory-flow/src/`.

Saving (F/edit.rs):

1. **J1** `on_signed_in`: a kept factory leaves `Kept` only when it is really shown (inside the closure), not before `leave` runs.
2. **J2** `leave`, `ask_leave`: with the question up a second leave only replaces the destination; `let_go` only when there is one. A
   replaced question's "cancelled" must not take the new destination away.
3. **J4** `unsaved`: for a sign-out this person's only; for quitting everybody's, with whose it is.
4. **J5** a sign-out answers the waiting callers of `save_unsaved` with false.
5. **J8** text that is no number is empty, not the smallest value: "abc", "80%" (80), "7.5"; `clamp_num`, F/view.rs `percent`.
6. J10 a full stop after the server's words in the question (`flow::live::sentence`).

The canvas, worst first:

7. **G1** C/map.rs: the minimap moves the view only for a press that began on it, never while something is held. As on the web it is dragged
   relatively and takes the wheel.
8. **G2** `take_scene`: a new scene that comes late does not leave the dropped step drawn "in hand".
9. **G4** arrow keys: presses on one step within 1.5 s are one undo step.
10. **G5** in Edit the view is fitted when opened, on Tidy, on Fit and on a new size, not at every change of the outline.
11. **G6** leading an output to the step it already leads to is no edit, and that step is not offered in "Connect somewhere else…".
12. **G9** closing a department moves the choice to it; Delete does nothing to a step that is not seen.
13. G3 `glide_to` obeys `cx.reduce_motion()`.
14. G7 one tooltip for the canvas with the web's words (nodes.jsx 83 to 176): questions, warnings and their fix, frames, note ports.
15. G8 a note port on a closed department. G10 in a run the view is fitted again when Out now comes or goes. G11 a click without a drag
    does not stop a glide. G12 the time of a return in Returns to read. G13 a second line where two steps have one name.
    **G14** every line break and control character in a name is one space.
16. **G17** C/edit.rs moves to `core/src/flow/edit.rs` with its tests, as `redesign-8-4a.md` 7 says; the old editor's own `can_connect`,
    `connect`, `remove_nodes`, `tidy` and `lanes` go, and it calls core's.
17. G18 `keep_folds` keeps one watcher. 
18. A step's card in a run shows the server's own row where there is one ("Panel dev waits for a permission"), as on the web; core's
    words only without it (`flow/live.rs`, about 1037).
19. Pictures of what changed on screen, in `native-v2/screens/redesign-8/cloud/L/`.

## Job M: Git's repairs

Files: `native-v2/crates/workspace/src/git/**` and `native-v2/crates/core/src/git/**`. Nothing on the server or the web: their half is done by
the web builder. From a reading of job H by the web builder, not run: check each in the code first and say so if one is wrong. Paths are in
`workspace/src/git/`. A test that fails on today's code for H2, H3, H5, H6, H7, H8, H9, H11, H12, H13, H14 and H20. The web's code is
`app/vendor/crundi-git.js` and `src/git/`. Pictures of what changed on screen in `native-v2/screens/redesign-8/cloud/M/`.

- **H1** "On origin too" of Delete: the server (being repaired by the web builder in this run) deletes the remote branch the local
  one FOLLOWS, which can have another name. Where the names differ, the choice and the question name it ("Delete feature/x here
  and dev on origin"); take the server's own title and body where it sends them.
- **H2** asks.rs:650 (w::modal) with modal.rs:77. A press outside the question closes it while the act is still going; the web
  locks it. If the answer is then `stale`/`confirm`, asks.rs:190 draws on a closed sheet: nothing is said, and the person believes
  the reset or delete was done. The same act can also be started again. Repair: refuse the scrim (and Esc) while busy; if the
  sheet is gone when an answer comes, ask again or say it was not done. Also free `busy` if the session ends during the act, or
  Esc stays dead.
- **H3** asks.rs:387-396 (with_refs), 398, 409, 427, 458-522, 92-99, 154-175. An answer that comes after the person went to
  another project or repository still opens its form or question over the new one, and acts in the one they left (branch names are
  often the same). The web checks the project after each read. Repair: after each await compare the store's project and repository
  with what is on screen; drop it, or name the project in the title.
- **H4** asks.rs:833-851 (Is::Tiles). Reset's three choices stand side by side, about 133 wide each in the 440 question, with
  `.truncate()` titles: "Keep the changes, not staged" and "Throw the changes away" are cut, so the destructive one cannot be told
  from the others. The web stacks them (ds-opts--col). Repair: a column, titles whole.
- **H5** branches.rs:153-158 (derive). The row under the keys is found again by `*r == w`, the whole row. When the read started by
  opening brings a new count or date, the row is "lost"; Enter with something typed then takes "Create <typed>" and makes and
  checks out a new branch instead of the chosen one. Repair: find it by kind and name.
- **H6** store.rs:936 with asks.rs:261-262. On an older server Push and Pull never go: the old route is used only when args has no
  keys, but `go` always sends {"how":null} or {"remote":null,...}, so it answers "does not support it yet". Repair: count only
  args that are not null, as `body` does.
- **H7** asks.rs:274 with store.rs:932-937. On an older server Discard answers "not supported", though the menu shows it live. The
  web's olderAct asks, then uses /api/git/discard per file with "This server also throws away what is staged." A feature of today
  is lost. Repair: the same path and note.
- **H8** asks.rs:464. A merge into the branch checked out sends no `into`; a terminal or another chat may check out another one
  meanwhile. Always send `into` (the server accepts the current one). For cherry-pick and revert: read the branch again just
  before, and ask again when it changed.
- **H9** asks.rs:413-416. Upstream for a branch not on the remote yet: the guess is not in the list, so the FIRST remote branch is
  chosen and Save makes the branch follow an unrelated one. Start on "None" (the web is changed the same way).
- **H10** asks.rs:141-143. After "Stash them, then try again" nothing says the changes are in the stash; the web does ("Your
  changes wait in the stash..."). They look lost. Repair: say it, also when the retry stops on a conflict.
- **H11** asks.rs:103-104. An operation the store no longer has (server restarted) counts as done: `then` hears Ok, so picks are
  cleared and a stash-then-retry goes on. The web drops it. Repair: end it as unknown, without then(Ok). The subscription kept in
  MINE stays after such a reset too: drop it.
- **H12** acts.rs:117 with store.rs:416, 932, 952. Until capabilities are known (caps None), every act is greyed "Not supported by
  this server" and refused. Repair: `older` only when caps are known to lack it.
- **H13** asks.rs:387-396. Refs read are given to the caller but not stored, so at.now(cx) after it knows no remotes when no graph
  was shown: New tag has no "Push it to origin", Merge no "Into", tag Delete no "On origin too", Push to says "origin" when the
  only remote has another name, and no-upstream offers no way on (127, 130). Repair: store what was read, or give it to Now.
- **H14** graph.rs:152 (`picks.retain`). A search or filter that hides a commit chosen for cherry-pick drops it without a word;
  the web keeps it. Repair: keep picks until Clear, Esc or Picked, and order those not in the rows by date (asks.rs:371-375 puts
  them last).
- **H15** commit_view.rs:288 (failed: None) with asks.rs:166. With nobody listening, the server's detail (hook output, why the
  remote refused) is never shown, only a toast, and Try again is dropped. Repair: a way out for the detail and for Try again,
  which the bands of 4a take. Also pass(Do::Conflicts) names no repository; when that screen is gone a conflict leaves only a
  toast. The web opens the repository's conflicts.
- **H16** asks.rs:192-193. A checkout that answers `dirty` after a confirmed question offers only the general "Stash them, then
  try again"; the checkout's own "Discard them..." (292-303) is missing. Repair: send that answer through `checkout`'s own arm.
- **H17** asks.rs:394, 412, 431. The retry is an empty closure, so "Try again" can show and do nothing. Repair: no retry (the web
  gives null), or the real one.
- **H18** commit_view.rs:296-308. After Pop or Drop of the open stash, the view stays with live buttons on a stash that is gone;
  the web closes it (crundi-git.js:3967). Repair: Says::Close when they succeed.
- **H19** asks.rs:155. A cancelled operation ends without a word; the web says "Cancelled".
- **H20** branches.rs:141. News for all repositories comes with repo "", and only stashes.rs:28 handles that. For a nested
  repository "Your n changed files come with you" goes stale. Repair: the same condition as stashes.rs.
- **H21** graph.rs:207-233. The filter menu opens with the refs held (none the first time) and does not fill when they come.
  Repair: read, then open, or redraw on Kind::Refs.
- **H22** menus.rs:139. "Copy the message" copies the subject only; the web adds the body. commit_view.rs:138 (as_row) drops it.
- **H23** diff/model.rs:331 (Commit). The server's `truncated` is not read, so "Cut short: the commit is too large to show whole"
  (crundi-git.js:2365) is missing.
- **H24** asks.rs:847. Danger buttons ignore their icon (web: trash, rotate, arrow up).
- **H25** asks.rs:553 with form.rs lose_list. A lost commit's date at the row's end and its full text as a tooltip are missing.
- **H26** asks.rs:437 with 799-804. Push to's branches lack their second line ("Follows ...", "Not pushed yet"); the dropdown
  takes labels only.
- **H27** commit_view.rs:193. The open stash's Drop is a solid danger button; the web's is ghost danger.
- **H28** commit_view.rs:290-293. Lists (Stashes, Tags, branches) open at the mouse even when opened by the keys. Repair: the
  button's bounds.
- **H29** The commit's hash button shows twice when the view is narrow (commit_view.rs).

## Job N: the page parts' repairs

Files: the part files of `native-v2/crates/widgets/src/` that job F wrote (`code_row`, `code_view`, `cols`, `crumbs`, `drop_mark`, `figure`,
`foot_band`, `kv`, `log_buf`, `log_view`, `lrow`, `meter_line`, `notice`, `row2`, `sect`, `sel_text`, `set_row`, `split_pane`, `stat`,
`tile_grid`, `tree`, `view_page`, `watch`, `zoom_view`), new files beside them, their lines in `lib.rs`, their sizes in `sizes.rs`,
`app/src/gallery/parts.rs`, and the `Dirty` of F24 in `form.rs` and `modal.rs`. No other shared control: the Native client developer works on
those. From a reading of job F, not run: check each first and say so if one is wrong. **F1 and F2 first: they draw while idle.** A test that
fails on today's code for F1, F2, F3, F8, F11, F14, F15, F16, F20 and F30. Every changed part is shown in the gallery in its new states.
Pictures in `native-v2/screens/redesign-8/cloud/N/`. A caller in another crate that no longer compiles is adjusted, and named in your last
message. Also the five small widget repairs job F named in its own last message, if they are in these files.

- **F1** code_view.rs:23 (code_ready). Called only by the gallery (app/src/gallery/parts.rs:146). The app keeps
  theme/src/lib.rs:1397, a caret blinking each 500 ms until 10 s without typing, so a still screen draws. 4a section 4 wants a
  still caret for every field, set in widgets::init. Repair: call it from init (lib.rs:185), remove the theme's blinking and the
  gallery's call, which hides this. Blocking by the idle rule. You may change those lines of theme/src/lib.rs.
- **F2** log_view.rs:75 (`set`). It compares the cleaned words (no colour codes, tabs expanded, no \r, old lines dropped) with the
  raw text. An output with any of these, or over 4000 lines, is never "the same": each poll clears it, drops the selection and
  draws again though nothing changed. Blocking by the idle rule. Repair: keep the last text given and compare that; when the new
  text starts with the old, append the rest.
- **F3** log_view.rs:109-111 (`gone`). The selection is dropped each time old lines leave the top, even if its lines are still
  there: in a busy full log nothing can be selected for long. Repair: move it by the rows dropped; clear only if it was in them.
- **F4** code_row.rs. Painted code cannot be selected or copied; the web bars only the numbers and the sign. Code in a diff, blame
  or conflict can no longer be copied. Repair: a selection over the list's rows, as log_view has.
- **F5** code_row.rs:152-233. The numbers scroll away sideways with the text (4a 11.5: text scrolls under still numbers, both
  halves together), and only a press on a number is told, not a drag over them. Repair: a text offset with the numbers held and
  the text clipped after them, and moves told while the button is held.
- **F6** cols.rs:37. The list side is itself the scroller, so a uniform_list cannot stand in it and every row is laid out (images,
  secrets, schedules, media). Repair: let the caller give a list that scrolls itself.
- **F7** cols.rs:14-37. Under 760 with a detail open, the view's own bar must stand back (ds.css `.ds-bar:has(+
  .ds-cols.is-open)`), but the bar is outside cols and its caller does not know the width: a narrow panel shows two bars. Repair:
  cols(..).bar(..), left out then.
- **F8** foot_band.rs:52. The band's id is its words. While a job runs they change ("Rebasing ..., 2 of 5"), so Cancel or Stop
  loses focus, tooltip and a press in progress: take a key. foot_band.rs:30 drops a fourth button silently: a git failure has its
  helps, Details and Dismiss, so Dismiss can vanish; keep all. Its lead can be a spinner (the web's running band). Two sizes as on
  the web: the page's 48, and Files' slim one, 40/12.5/14 (files.css:125).
- **F9** lrow.rs:37 (`rt`). Takes words only, so it cannot hold a figure with its line (4b SV4, the web's service rows) or an
  elapsed (a live run's clock). Repair: let a right line be an element.
- **F10** tree.rs:44 (TreeRow). No "…", right click or Menu key per row; Docker's stacks need them (4b DK4). Repair: an optional
  RowMenu per row.
- **F11** tree.rs:190 (`go`). Arrows, Home and End move the ring but never bring the row into view: in a long tree the keys leave
  the screen. Repair: scroll to the row.
- **F12** field.rs:14. "Search in a bar" is half there: under 560 the web folds it to an icon that opens a row of its own under
  the bar, and Esc clears, then closes. No part offers this. Repair: a shared bar_search.
- **F13** notice.rs:100-102 (not_loaded). One `what` for two sentences and no icon: a missing route reads "This server does not
  support the notes" (web: "support notes", with the tab's icon). Repair: add name and icon.
- **F14** watch.rs:43, 63. `now()` while a request is out asks nothing until the next turn, so after an own change the old answer
  can stand a whole period. Repair: remember it and ask when Asked is let go.
- **F15** view_page.rs:76. The keys are taken when `alone` first becomes true, so a panel narrowed under 760 while one types loses
  the field. Back does not return the keys to the row (web crundi-services.js:539). Repair: take them only on opening; give them
  back.
- **F16** tile_grid.rs:72-98. A click does not move the keyed tile, so after the viewer closes the arrows start at tile 0. It is
  kept by index, so a new file at the front moves the ring to another file. `menu` (65) gives no place, so by the keys it opens at
  the mouse. Repair: set it on mouse down, keep it by id, pass the tile's bounds.
- **F17** tile_grid.rs:18 (media). Under 560 the web has three across, 8 apart (media.css:52-58); missing. A cut tile name has no
  tooltip.
- **F18** lrow.rs:80 and tree.rs. A cut second line has no tooltip with the whole of it (the web has).
- **F19** view_page.rs:86, cols.rs:37, tile_grid.rs. No scrollbar, though the web shows a thin one and redesign-8.md:210 lists
  w::scrollbar.
- **F20** split_pane.rs:29. Only the LEFT keeps its width. The graph's commit detail (the web's 720 on the right) must keep the
  right one. Repair: say which side is held.
- **F21** log_view.rs:465. "Copy the log" copies only the filtered lines; the web copies all. PRE_MAX is 4000 against 5000 for the
  web's Docker log.
- **F22** zoom_view.rs:74 (`set`). The replaced picture is never dropped from the window's atlas, so going through many photos
  likely keeps their memory (read, not measured). A GIF or moving WebP stands still. Repair: drop_image on the old one; frames
  while it is on screen.
- **F23** figure.rs:30, 41. Past its limit always `bad`; Docker's stats are `warn` on the web. Repair: a tone. Docker's larger
  chart (300 by 60, two series) is not offered.
- **F24** view_page.rs (Dirty). Not used by form or modal; 4b 4.2 wants a form with three changed fields to ask at Esc, scrim and
  Cancel.
- **F25** code_row.rs:214. The removed sign is "-"; the web's is "−" (U+2212). Hover lights both numbers of a row; the web only
  the one pointed at.
- **F26** lrow.rs:66. A quiet or off row with a warn or bad line stays coloured; the web makes it t3.
- **F27** log_view.rs / log_buf.rs. Bold is ignored; End at the end with Follow off follows again but the button still shows off
  (140); set_find (95-100) turns Follow on though it was turned off; the filter stays 280 under 560; selecting past an edge
  scrolls only while the pointer moves; tabs are copied as spaces.
- **F28** kv.rs:23. Copy on an empty value is a dead button (web hides it). kv.rs:41 opens any address unchecked; other places
  allow only http(s).
- **F29** set_row.rs:39. A field is always 200; a date and time field is 240 on the web.
- **F30** sel_text.rs:24. The selection is byte places, so when the value changes it covers other letters. Repair: clear it when
  the text differs.
- **F31** log_view.rs. One very long line is copied and wrapped whole at each draw. Kept in mind, not blocking.

## Job O: native widgets' repairs

Files: `native-v2/crates/native-widgets/**`; new states in `native-v2/crates/app/src/gallery/native.rs`. Core's `nw_*` only for I9
(one function that names the sources a view reads). No shared control in `crates/widgets`. From a reading of job I, not run: check
each first and say so if one is wrong. A test that fails on today's code for I1 to I14, I17 and I18. Pictures in
`native-v2/screens/redesign-8/cloud/O/` (job I's folder is a lower-case `i`: never add an `I` beside it).

**Serious**
- **I1** leaf.rs:158-160 with 45-57 (`Hand::press`). A press acts on the wrong row. When a row's data changes but the button looks
  the same, `set` stores the new row and returns without drawing, so the drawn click still holds the OLD row. Rows known by place
  (`i:0`): a new item comes in front, "Open" with `params: {id: "row.id"}` runs for the item that stood there before. The same for
  an alert's, an empty state's and a download's button. Repair: read the row at press time (keep it in a shared cell the click
  reads), or draw again when the row changed.
- **I2** inputs.rs:248 (`later`). Text typed less than 800 ms ago is lost when its field goes: the widget closes, a new view
  comes, its row goes, a tab turns (runtime.rs:210). 9.4 asks for a save "when it goes". Repair: on release and before a part is
  dropped, send an unsaved draft straight to the host (the `Native` may be gone by then). A form's draft is not sent.
- **I3** runtime.rs:210, 307, 317, 331. A folded section, another tab or a shut accordion item inside a ROW loses its parts:
  drafts, form drafts, a table's sort, an opened log. `recs.retain` drops every unvisited key with `@`. Outside rows they are
  kept, and the web keeps bodies built and hidden. Repair: drop a part only when its row is gone.
- **I4** runtime.rs:451-456 (`r.visited`), 505-522. A form split over tabs or sections leaves out what was typed on a tab that is
  not showing: neither checked nor saved, and it says "Saved". The web sends every field built so far. Repair: count fields that
  are only folded away; leave out those a `show` hides, as now. When a folded one is wrong, open its tab or section first, then
  focus it.
- **I5** layout.rs:372, 405; table.rs:159, 188. A press on a control inside a clickable card, list row or table row also runs the
  card's or row's action. Only `Hand::press` stops the click. These do not: switch, slider, pills, segments, stars, swatches, the
  stepper, text and date fields (placing the caret is enough), section and accordion heads, tabs, sort heads, calendar arrows and
  days, "Show all", Copy, a field's Retry. The web ignores presses on `button, a, input, select, textarea, label`. Repair: one
  helper that stops the click, on every control of this crate.
- **I6** runtime.rs:384 and inputs.rs:231. gpui-component's button takes no focus (button.rs:878), so a field does not blur when a
  button is pressed. Two harms. (a) Type, then press "Send" at once: `run`, `prompt` and `emit` read the value from before the
  last 800 ms; the web's blur saves first. (b) A button that empties the field (`set store.q ""`) does nothing visible: the field
  is still `editing`, ignores the new value and keeps the old words. Repair: before a press's actions run, send all due drafts
  into the store. A key set by an action always replaces what a field shows.
- **I7** runtime.rs:485-486. A form inside a row submits with `row: None`: `row.id` in its actions is empty or null, and so is a
  label with `row.*`. Repair: keep the row with the form's key and pass it.
- **I8** svg.rs:24, `walk`, `marks`; draw.rs:110. A drawing can end or freeze the client, and the server's check has no limit on
  nesting or on numbers (src/widget-native.js:818). `walk` calls itself per level: thousands of nested `<g>` fit in the 64 KB
  allowed, more when the svg comes by a path, and would overflow the stack (surely on Windows' 1 MB, not sure on Linux).
  `stroke-dasharray="0.0001"` makes millions of dashes at each draw. A viewBox of 1 by 1000000 is that high. Repair: no more than
  64 KB also for one by a path, 32 levels, 5000 elements, a dash no shorter than 0.5 px as drawn (else a solid line), at most 2000
  high. Tests with each.
- **I9** host.rs:36-58, runtime.rs:94-99, chip.rs:35-41. What `/api/widgets/doc` really answers cannot be used. It has no
  `sources`, so `world_of` reads none: every value already pushed is missing until it next changes, in a second copy and in the
  chip too. Also `chipView` (not `chip.view`), `storeDefaults` (not `store`) and `when` are not read. Repair: `Doc::of_answer`,
  tested with an answer of src/widget-api.js:492; at the start read every source the view, the chip's face and `when` name,
  declared or not; `Doc` gets `when`.
- **I10** runtime.rs:395-406. A checklist with `bind` and an action never marks its row busy: a quick second press unticks it and
  sends the action again while the first runs. Repair: the same busy guard as other presses, from before the save.

**Medium**
- **I11** runtime.rs:372, 466. `check` (and sort, filter, download by id) finds only parts outside rows. A button in a row with
  `check: "note"`, the field beside it, checks nothing and sends an empty required field. The other way round, a field hidden by
  `show` IS checked: the press then does nothing and says nothing. Repair: look in the press's own row first, then outwards; count
  only fields that `show` lets be.
- **I12** inputs.rs:637-658 with layout.rs:318; layout.rs:320; inputs.rs:478, 502, 513; calendar.rs:84. Arrows (9.4). In tabs
  drawn as segments the first arrow turns the tab but focus stays behind, so the second does nothing. The tab bar, pills, stars,
  swatches and the calendar's days have none, and each item is a Tab stop of its own (42 in a calendar). Repair: one stop a group
  and arrows that move the focus; Home and End; in the calendar a day, a week, Page Up and Down a month, as the date picker.
- **I13** content.rs:414, 439; graph.rs:74; inputs.rs:473; layout.rs:320; table.rs:199; heatmap.rs:118. The wheel up and down over
  a wide table, log, code, graph, heatmap, tab bar or segments moves it sideways too: GPUI turns the wheel unless
  `restrict_scroll_to_axis` is set. 9.3 says the wheel goes on to the page. Repair: set it on all seven (planning's notes do).
- **I14** inputs.rs:552-571. A choice with `from`: the picked row's NUMBER is looked up in the options of now. If the data changed
  while the menu was open, another option is chosen. Repair: keep the values with the menu. Also its `opener` is the bare
  component key ("12"), the same in two widgets: opening B's menu within 300 ms of closing A's is swallowed. Put the copy's entity
  id in it.
- **I15** leaf.rs:264-269. Each mouse move over a chart paints its lines, axis and legend again (9.5: only the tip and the
  crosshair). tests.rs:319 expects today's behaviour and changes with it. Repair: a small view of its own for tip and crosshair,
  told only when another point is hit. svg.rs:24 parses and works out the drawing at every draw and measure (9.6: kept while
  nothing changes): keep it with the leaf, as `plot` is.
- **I16** layout.rs:395-412, 204-226; content.rs:409, 438. `list` with `item`, `grid` with `items`, a wrapped log and code lay out
  all rows or lines on every change (up to 500 rows, code with no limit), seen or not. Repair: `cull_of` with remembered heights
  for lists and for logs and code that do not wrap; a cap on words drawn from data (about 20,000 characters a part, "…" after).
- **I17** inputs.rs:231. A value that comes from another device while the person only stands in the field, nothing typed, is not
  shown after he leaves either; the old one stays until the next change. Repair: on blur, when nothing was typed, show what the
  key holds. The web has the same fault (inputCtl).
- **I18** inputs.rs:264. A second save of the same value while the first is still under way answers "done" at once, also if the
  first then fails: `[save, run]` runs on a value that was not saved. Repair: wait for the save under way.
- **I19** leaf.rs:65-68; runtime.rs:390, 454. When two rows failed, a list shows either one's line, by chance; a table's and a
  graph's line does not say which row. The failure of a row that is gone is never forgotten, and one kept by place moves to
  another row. Fields in rows are ordered by key as text ("i:10" before "i:2"), so the wrong "first" bad field gets the focus.
  Repair: all failed rows, each under its own; forget a row's failure with its row; order by place.
- **I20** layout.rs:287-347. Section and accordion open at once; 9.3 and 9.11 want 120 ms, once, none under reduced motion.

**Small**
- **I21** inputs.rs:326-331: a placeholder that reads data is set once and never again.
- **I22** inputs.rs:364-370: past `maxLength` the whole text is set again and the caret jumps to the end; typing in the middle
  breaks.
- **I23** runtime.rs:527: after a form's save every field counts as saved, also one typed in while it went; a reset clears it too.
  Compare with what was sent.
- **I24** download.rs:46: its Retry has no refresh icon (a field's Retry and the web's have).
- **I25** heatmap.rs: a column's name is cut to two letters with no tooltip (the web gives the whole name).
- **I26** table.rs:216-227: rows with cells are as high as the tallest of 16; a taller one further down is cut.
- **I27** runtime.rs:561, 567 and leaf.rs:233: a tab, a fold or a calendar day kept in the store whose save fails says nothing
  (the web too). At least a line in the log.
- **I28** inputs.rs:584-600, not sure: a slider let go outside the window may stay "in drag" and ignore new values. Check on the
  PC.

One more, small: a chart's click runs no action (struck from `redesign-8-3.md` 9.5: no client has it, the schema neither). Date fields keep the
design system's words ("Not set", "Thu 24 Dec 2026"); the web follows.

## Job P: native widgets' missing parts

After job O has joined, not before (it needs O's `Doc` with `when`). Files: `native-v2/crates/native-widgets/**`,
`native-v2/crates/app/src/gallery/native.rs`. `docs/build/redesign-8-3.md` section 9 is the spec, `app/vendor/crundi-native-widgets.js` the web.

1. The **audio player**: every look, the position, the line when it fails; playing goes through a new call of the host (a fake one in the
   gallery and the tests). The position is told four times a second, only while it plays and is in view.
2. The **`when` rules**, as logic: never at the first values, only `sound` and `speak`, once for all copies of a widget by revisions, as the
   web's `whenTriggers`.
3. The **`file`** and **`draw`** fields up to `Host::upload`: size and kind checked as on the web, progress, failure with Retry, removal.

Not in it: mic, camera, the sound behind `Do::Sound` and `Do::Speak`, and the widgets on the screens (delivery 3).

## Job Q: core follows the rules the web corrected

Files: `native-v2/crates/core/src/{nw_names,sched_words,hp_words,nw_chart}.rs`, `native-v2/crates/core/src/flow/model.rs`, one new file for a
table if you need it with its `mod` line, `scripts/fixtures/native-widgets/chart-ticks.json` (a row). No screens, no pictures: `test -p
crundi-core`, then `check` of the whole client. On this branch four fixture tests of core are red, because the web's faults were
repaired and the fixtures with them; the code follows, never the fixtures.

1. `nw_safe_names_fixture`: a saved file's name keeps every combining mark (`\p{M}`) of any script beside letters and digits. std has no
   general category: a table of ranges, made by a small script in `native-v2/tools/` from node's own `\p{M}`, and a test that the table is
   what the script gives.
2. `schedule_words_fixture` and `homepool_words_fixture`: what the web says when a value is missing or odd. The web's code is
   `app/vendor/crundi-schedule.js` and `crundi-homepool.js` as they are now; port what changed, not row by row.
3. `canvas_fixture` (`flow/model.rs`), two rules of `tools/factory-flow/src/convert.js`: a note's words stand in the middle of its line, else in
   the nearest free place along it, else beside it; in the editor a card of errors (8 right of the step, 148 wide, 14 and 16 for each line
   of 17 letters) is in the way of words like a step.
4. Two nearly equal values on a chart's axis: the web widens the range by 10%, core draws it flat. As the web, with a row in the fixture;
   Android's test reads its own copy, leave that.

---

# The third batch: whole tabs (deliveries 4a and 4b)

Wave one is R to W, then "Wave two and after" with X to AJ, all in full. Each wave's message
for the owner's coordinator is there too.

## Rules for the third batch

"For every job" and the second batch's rules hold, but for these:

- **A job is a whole tab**, new look and behaviour, put together and shown: the old
  screen goes with the last step. Two rules decide every doubt. Every client matches:
  the web page is the reference, screen for screen and word for word. No feature of
  today goes, also when neither the web nor the spec names it: list it, and keep it in
  the design system's style.
- **The spec** is the section your job names, with `docs/design-system.md` over it and
  `redesign-8-windows.md` 6 beside it. Read `native-v2/ARCHITECTURE.md` and `AREAS.md`
  first. Where a picture and the spec's list differ, the list is right.
- **The shared controls are all there** (`w::…`): `view_page`, `cols`, `sect`, `set_row`,
  `lrow`, `row2`, `kv`, `stat`, `notice`, `form`, `leave`, `not_loaded`, `row_menu`, `menu`,
  `tile_grid`, `zoom_view`, `log_view`, `figure`, `watch`, `elapsed`, `split_pane`, `foot_band`,
  `drop_mark`, `code_view`, `code_row`, `issues_pill`, `crumbs`, `tree`, `empty`, `segmented`.
  See them with `crundi-v2 --gallery`. You write no control and change none.
- **Files.** Only yours. Another job runs in the same crate at the same time, so where
  this file gives you one line in a shared file, change that line and no other. Do not
  touch `theme`, `widgets`, `Cargo.lock`, `ARCHITECTURE.md`, `docs/`, or `test/workspace.mjs`:
  where your part of an old suite lies in a shared file, copy its checks into your own new
  suite with the new words, and say which of the old ones are now yours. The Director
  takes them out when your branch is joined.
- **Panels.** A view under a panel is given its project. Nothing under it calls
  `shell::project(cx)`: the same panel can stand in a window of its own, with another
  project open. "Is it seen" is: this window is visible, and this tab or panel is on it.
- **Capabilities** by `crundi_shell::caps::has(cx, name)`: `Some(true)`, `Some(false)`, or `None`
  while nothing is known, which is not "no". A missing one: the act stays, greyed, "Not
  supported by this server", and nothing is asked that would answer 404.
- **An answer is not a success because it came.** `ok: false` keeps the form with what was
  typed and says why. `pendingApproval: true` (status 202, with `ok: false`) is a notice
  "Sent to the owner to approve", neither green nor an error.
- **Idle.** No timer unless the thing is seen. An equal answer notifies nobody. A late
  answer is dropped by project and by load number. No blinking caret, no pulse. Each
  leaf calls `rendered("…")`, and your suite holds the tab still, open for 3 s, with no
  counter moving. A timer or an animation that redraws a still screen sends the job back.
- **Another builder's `load()`.** PC builder 2 has made projects kept live: `on_project` and
  `load` of Kanban, Schedule, Git, Files, Media and Factories show the kept answer
  (`Kept<T>`) at once and read again. That is on the branch. He may still change a few
  lines there. So: keep the names `load`, `on_project` and `switched`, their arguments and
  their place, keep `Kept`, and put new code in new files. Merge the factory's branch
  into yours at the start, when your coordinator says so, and once before the end. In a
  conflict take his body and lay yours round it, and say so.
- **The first commit cuts, and changes nothing on screen**: today's large file into the
  modules of your section. What follows can then be read.

**Running it on your machine**, from the repository's root. Ports 4780 to 4799 on
127.0.0.1; check first that yours are free.

```
export VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json NATIVE_BIN=$PWD/native-v2/target/debug/crundi-v2
# a suite, on a fresh server with a stand-in Claude (never your own account)
native-v2/tools/stub-server.sh 4780
CRUNDI_TEST_SERVER=http://localhost:4780 CRUNDI_TEST_PORT=4781 dbus-run-session -- \
  xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/<suite>.mjs
kill $(cat /tmp/crundi-devtest-4780/server.pid)
# a picture beside the web's, on the server the web's pictures were taken from
node native-v2/test/tools/shots-server.mjs up 4784        # its front on 4785
curl -s http://127.0.0.1:4785/__shots                     # how to sign in, and the scenes
node native-v2/test/tools/shots-server.mjs down 4784
```

`native-v2/test/workbench-shots.mjs` is the example of the native half: it signs the
client in to the front, sets a scene (`POST <front>/__shots {"scene":"4a-old"}`: an older
server; `4a-collaborator`, for Services `4b-collaborator`: somebody else's rights) and takes the window. Copy its way into
your own new file `native-v2/test/<tab>-shots.mjs`. Stop servers by their PID, never by name.

**The web's pictures** are in `native-v2/screens/redesign-8/web/<state>-web.png`, 1440 × 900
(`-1024-`: 1024 × 700). They are made of invented data. A state you miss: with Chrome on your
machine (`CRUNDI_CHROME`), `node native-v2/test/tools/web-shots.mjs http://127.0.0.1:4785 1440x900
<state> --of 4a --out <dir>` (`--of 4b` for Media and Services, `--list` names them all). Yours
go in `native-v2/screens/redesign-8/cloud/<job>/<state>-native.png`, same state, same size, with
invented data only, at most 30 for these jobs. Look at each pair yourself and mend what
differs before you hand in.

**What to report**, in your last message: the branch and its head; every gap of your job by
its number, done or not and why; the features of today you walked through, and where each
is now; the tests you ran with their counts, and the ones you did not run; the pairs you
looked at and what still differs; what you could not see there (web pages, the system's
dialogs, a second screen, dragging to another program); each line you changed outside your
folder; anything you need in a file that is not yours; doubts about the spec, as questions.

## What was still missing of the two rounds 0

Read on the joined tree of 24 December (df571873).

| Round | There | Missing | Who |
| --- | --- | --- | --- |
| **N5** (4a, 2.1 and 3) | the stores, `core/src/flow/**`, `words.rs`, `core/src/time.rs`, every shared piece of section 4, `git/` and `files/` as folders, `git/poll.rs`, the canvas (built, not shown) | the files of 3.5 and `mod.rs` cut to the area's hooks | R |
| | | `wins::open_view` | T, its first commit |
| | | `workspace/src/lib.rs`: Git's events to `git::store`, its own `caps` gone | U |
| **N9** (4b, 2.1, 3, 4) | the `core` files, every shared piece of section 4 (`watch` in `widgets`) | Workers in the tabs' lists; the hidden list as the web's; `operations/src/workers/`; `settings::open`, the slots, `NodeHost`; empty `secrets/dock.rs` and `settings/{pages,pin,wakeups,kid}.rs`; `check.sh --names` | R |
| | | `shell/src/viewer.rs` | V |
| | | the add-forward form | W |
| | | `shell_term.rs` | the Docker job, wave two |
| | | sizes per screen in `theme` | nobody: a `sizes.rs` in each job's folder; the sweep (N13) moves them |
| | | a collaborator's "+" menu and its chips without Notes and Factory; the copy of `GLOBAL_TABS` in `desktop/src/cru.rs` 899 without `workers` | not a cloud job: `workbench/**` is PC builder 2's, `desktop/**` Android developer 2's. R makes shell's list the one to use |

## Job R: the rest of the two rounds 0

Small. **Joined first**; nobody in wave one waits for it, five later jobs do. Nothing
changes on screen but point 1.

Files: `native-v2/crates/shell/src/{registry,nav,tabs}.rs`; `crates/operations/src/{lib,compat}.rs`,
new `operations/src/{workers/mod.rs,homepool/node.rs,secrets/dock.rs,settings/{pages,pin,wakeups,kid}.rs}`,
of `homepool.rs` and `settings.rs` only what 2 names; `crates/planning/src/factories/**` but `canvas/`;
`native-v2/tools/check.sh`; `native-v2/test/planning/factories.mjs`. Not `services*` (job W),
`shell/src/lib.rs` (job V), `kanban/**`, `workbench/**`, `desktop/**`.

Read `redesign-8-4a.md` 2.1, 3.2, 3.5 and `redesign-8-4b.md` 2.1, 3.3, 3.4.

1. **The tabs.** "Workers" after Homepool in `registry::TABS`, group "This server", the web's icon and
   tooltip; in `nav::GLOBAL_TABS`. `tabs::COLLAB_HIDDEN_TABS` becomes the web's (`COLLAB_HIDDEN_TABS` in
   `src/webapp-html.js`): `notes` and `workers` in, **`git` out**. A test reads both of the web's lists from
   that file and holds ours to them (its `widgets` is our `panels`).
2. **`operations`.** `workers` in `TABS`, `screen`, `each!`, `test_ui` and `state`. Its view is `w::not_loaded`'s empty
   state "This server does not support Workers" without the capability; with it "Workers come to this
   client in a later version", until its job lands. `settings::open(page, cx)` beside `set_open`, which calls it;
   it takes the new page names and the old section names (Cru and `open-usage` use those).
   `register_settings_part` takes the slots of 3.3; the two in use go on. `homepool::set_node_host(cx,
   Rc<dyn NodeHost>)` with `status`, `share`, `start`, `stop`, `forget`, `move_to`, `log`, in `homepool/node.rs`: the trait and its
   place, nobody calls it yet. The other files are empty with one line of what comes.
3. **`factories/mod.rs` (1,164 lines) keeps only the area's hooks**, `Screen`, and one chain each for the
   driver's actions and state (`list::test_ui`, `panel::test_ui`, …), so that no later job edits it. By moving,
   not rewriting: the tab's page, its loads, New, Import, Export, Delete and Use a template to `list.rs`; clean-up
   to `cleanup.rs`; the panel's switch, its idle page and answers to `panel.rs`. Entries that forward to today's
   code: `start.rs` and `triggers.rs` (`dlg.rs`), `run.rs` and `transcript.rs` (`view.rs`), `editor/mod.rs` (`edit.rs`).
   `cards.rs`, `run_tree.rs`, `detail.rs`: their types and entries of 3.5, drawing nothing, called by nobody.
   Everything outside goes through these entries.
4. Keep what jobs B and J repaired: no edit is lost (`save_tests.rs`, `typing_tests.rs`), one redraw per part
   (`redraw_tests.rs`), the gathering of events, the kept panel at a switch (`swap_panel`). Those tests pass unchanged.
5. `tools/check.sh --names <path…>` lists the old names of `theme` (below "The names of before") used under the
   paths and fails only for them. Without it the script does as today.

Tests: `test -p crundi-shell -p crundi-operations -p crundi-planning`; `test/planning/factories.mjs`,
`test/operations.mjs`. Pictures: the tab strip with Workers, its page, the Factory tab and panel before and after
(they must be equal), 5 at most.

## Job S: Kanban

Large. Waits for nobody. Files: `native-v2/crates/planning/src/kanban/**`; in `planning/src/lib.rs` only the line
that reads `kanban::ask` (63), with the driver's words beside it; `native-v2/test/planning/{kanban,kanban-look,drops}.mjs`,
new `native-v2/test/kanban-shots.mjs`. Not `planning/src/media.rs` (job V): go on calling `crate::media::{open, lightbox, Scope}`.

**Spec**: `redesign-8-4a.md` 6, gap 1 of 13, 5's Kanban row, 14's Kanban; `redesign-7a.md` 3.1; design system › Kanban.
**Web**: "Kanban (phase 7a)" in `src/webapp-html.js` (`loadKanban`, `renderKanban*`, `kan*`), `src/design-system/kanban.css`.
**Android**: `ui/planning/Kanban.kt`. **Pictures**: `web/kanban-*` (13).

**Stays**: the store and its kept boards, one painted element per resting card, drafts that are not lost, drag and
drop of cards, subtasks and files, the flash of a card (once), scrolling at the edge only while dragging, the
collaborator's rights, `show_card`, `load_now` and `state` as `desktop` calls them, every action of the driver.

1. **Toolbar** (`bar.rs`): Add task, Trash with its count, History, Media, and new **Board \| List**, kept on this PC
   (`crundi_kanban_layout`) and never cut; it folds by the panel's own width at 480, 360 and 300.
2. **Board**: columns 272 to 360; under 700 stacked, folding, the folds kept (`crundi_kanban_fold`); "To do", "In progress";
   "Other" for a status that is not known.
3. **Card**: the run line (`kanban-card-run`: a still dot, "Factory r7", its line; a press opens the run through the
   factories' own entry; plain for a collaborator), also in the painted twin; a done subtask in `t3`, not struck through.
4. **List** (`list.rs`), new: a folding section per column; a row's second line; virtual; rows drag within, between and
   out onto a chat. "Add subtask" there shows the board for this visit and says so.
5. **Menus** (`menus.rs`): the card's, with **Move to** and the current column ticked; the subtask's, with **Mark done** and
   **Mark not done**. By "…", right click and the Menu key. The row of buttons in the card goes. A menu stays open over
   a live update and follows its card.
6. **Forms** (`dlg.rs`): Add and Edit are one `w::form` with Title, Column, Description. Today's Edit is two questions and
   two posts, and the second can fail after the first was saved: one post, and a refusal keeps the form. `ask.rs` goes.
7. **Trash and History** (`pages.rs`), **Attachments** as a popover of 56 squares.
8. **States**: "Could not load the board: …" with Retry when nothing is there, a toast when a board stays. Today a
   failed load throws the board away (`kanban/mod.rs` `load`).

Harm and idle: none of 4b's section 6 is Kanban's. A board that is not seen takes the answer and draws nothing.
Tests: columns, orphans, the list's lines, folds; labels from `scripts/fixtures/planning-components.json`; `scripts/fixtures/factory-view/kanban-tasks.json`;
one post for an edit. End to end: today's checks, List, Move to by keyboard, a run line that opens its run, still for 3 s.

## Job T: Files

Large. Waits for nobody. **Its first commit goes alone and is pushed at once: job U needs it.** Files:
`native-v2/crates/workspace/src/files/**`, `wins.rs`, `wins/**`, `frames.rs`, `crates/core/src/files.rs`; new
`native-v2/test/workspace/files.mjs` and `native-v2/test/files-shots.mjs`. Not `workspace/src/lib.rs` (job U): keep the names it and
`desktop` call: `files::{view, ensure, act}`, `wins::{init, layer, act, props, unsaved_under, open_file}` and the layer's `reopen`, `signed_in`, `keep_now`.

**First commit**: `wins::open_view(project, title, icon, view, cx)` puts any view in a window of the layer; the same project
and title comes to the front. `add_diff` goes through it and stays, until U is joined.

**Spec**: `redesign-8-4a.md` 12, gaps 14 and 15, 3.1's `files-rename` and `files-guard`, 3.2's `FilesStore` and `Doc`, 3.3, 5's last
row, 14's Files; `redesign-7b.md` 7.2; design system › Files. **Web**: `app/vendor/crundi-files.js`,
`src/design-system/files.css`. **Android**: `ui/workspace/files/`. **Pictures**: `web/files-*` and `web/files-1024-*` (20).

**Stays**: what job A built and its tests (a text not saved is never lost: Save and close, Discard, Cancel; a file that
changed on disk; the texts kept over a restart), the windows with halves and quarters, Tile, Grid, Cascade and the bar's
3.5 s, every form `open_path` takes, drops from the system, AVIF, a PDF as a page of the browser host, Files as a panel.

1. **F1** the folder as a tree or a list, 400 beside the open files from 900 of its own width; crumbs, New folder.
2. **F2** search with its counts and every row's acts. **F3, F4** menus, Rename…, several chosen, the web's keys (`onKey`).
   File history, Blame and Open in Git ask job U's screens: call one function of your own that today shows the Git tab,
   and say in your report where U's entry goes.
3. **F5, F6** move, copy, uploads and downloads as bands at the foot, each failure by name; a name that is taken is asked.
4. **F7, F8** a file in a tab beside the folder, or in a window; read first, then Edit; find and replace. A `Doc` is shown in
   one place, and its editor moves with it.
5. **F9** eight edges, a double click fills, Dock, a tab out to a window. The layer is a cached view of its own: moving
   one window draws only that one.
6. **F10** pictures by `w::zoom_view`. **F11** too large, not text, not UTF-8, read only. **F12** outside the project. **F13** a folder or a
   file that went.
7. `core/src/files.rs`: paths of both slashes and a drive letter, `bad_name`, line ends, `follow`, the zones of `wins.rs`.

Harm and idle: gap 14 is repaired (job A), keep its tests. Files has no poll and gets none.
Tests: what 15.1 names for P1g. End to end: `files.mjs` as 15.1, and still for 3 s with a tree, a file and two windows open.

## Job U: Git's screens, put together

Very large, the largest of the wave. Starts today; **joined after T**, whose `wins::open_view` it uses in its last step. Files:
`native-v2/crates/workspace/src/git/**`, `diff.rs`, `diffview.rs`, `workspace/src/lib.rs` (you alone in this wave), `crates/core/src/git*.rs`
and `core/src/git/**`; new `native-v2/test/workspace/git.mjs` and `native-v2/test/git-shots.mjs`.

**There, from jobs H and M**: the store, `acts.rs`, `menus.rs`, the graph (G6), a commit (G7), branches (G8), stashes (G9), the
questions (G16), `git/diff/model.rs`, and `git/poll.rs`. They are shown only by a driver's action. The tab is still
today's: one repository, a list of files, a diff in a window.

**Spec**: `redesign-8-4a.md` 11 whole, gaps 11 to 13, 3.1's four `git-*`, 3.2's `GitStore`, 14's Git; `redesign-7b.md` 2 to 5 and 7.1;
design system › Git. **Web**: `app/vendor/crundi-git.js`, `app/vendor/crundi-diff.js`, `src/design-system/git.css`. **Android**:
`ui/workspace/git/`, `GitTabStore.kt` first. **Pictures**: `web/git-*` (27) and, for what H built, `cloud/H/`.

**Stays**: every act of today's tab, the panel, the text of a commit kept per repository, staging by change, the diff in a
window with several at once, a file dragged onto a chat, terminal or note, and 28 repairs of job M with their tests.

Work in this order, one commit or more each:
1. `lib.rs`: Git's events go to `git::store::event` too; its own `caps` module goes for shell's. Kept lists go on.
2. **The diff** (`git/diff/{rows,view}.rs`, G5, 11.5): side by side and unified, whole file, choosing lines, Stage, Unstage and Discard
   of a change or of lines, colours off the UI thread, wrapped when narrow, every state. `diff.rs` moves to
   `git/diff/legacy.rs` for an older server.
3. **Changes and commit** (`changes.rs`, `commit.rs`, G1, G3, G4) with several repositories, several files chosen, Amend, Cancel.
4. **Head and frame** (`head.rs`, `mod.rs`, G2, G17, G18, 11.1): two halves from 900 of its own width, else one with Back; Esc
   goes back one; H's screens come in here. **From here the tab and the panel show the new Git.**
5. **Bands** (`bands.rs`, G10, G15): an operation outlives its screen; Cancel, Details, Try again.
6. **Conflicts** (`conflict.rs`, G11, 11.4): Choose and Edit, wrapped at every width, no height worked out by hand.
7. **Compare, file history, blame** (`tool.rs`, G12 to G14). Give one entry `git::show(project, what, cx)`, for Files' menu.
8. "Open in a window" by `wins::open_view`: merge the factory's branch once T is joined, or T's first commit alone when your
   coordinator names it. Then `diffview.rs` goes; `wins::add_diff` and its use in `wins.rs` go too, if T is joined by then.

If the machine or the time ends early: stop after a whole step, push, and say which steps stand. 1 to 4 are of use alone;
until 4 the tab keeps today's screen.

Harm and idle: the poll that never stopped is repaired (`git/poll.rs`: only while seen, `since`, one at a time); each panel now
counts as "seen" for its own project. Tests: what 15.1 names for P2f. End to end: `git.mjs` on `scripts/seed-git-try.mjs`'s
repositories, with "an unchanged repository draws nothing over two polls".

## Job V: Media and the one viewer

Medium to large. Waits for nobody. Files: `native-v2/crates/workspace/src/media.rs` → `media/**`; `crates/planning/src/media.rs`; new
`crates/shell/src/viewer.rs` with its one `pub mod viewer;` line in `shell/src/lib.rs`; new `native-v2/test/workspace/media.mjs` and
`native-v2/test/media-shots.mjs`. Not `workspace/src/lib.rs` (job U): it calls `media::{init, view, ensure}` and `MediaView`'s `load`, `switched`,
`props`, `lb`, `close_lightbox` and its `media-*` actions, so keep those names, with `lb` saying whether your viewer is open.

**Spec**: `redesign-8-4b.md` 10 whole, 3.2, 3.3's two `viewer` hooks, 4.1, 4.3, 4.6; `redesign-7c.md` 3.3; design system › Media. **Web**:
`app/vendor/crundi-media.js`, `src/design-system/media.css`. **Android**: `ui/workspace/media/`. **Pictures**: `web/media-*` (14).

**Stays**: a tile dragged onto a chat or terminal, the system's open and save dialogs, scrolling at the edge, Media as a
panel, the strip's Attach, the dialog's `after`, `back`, `upload_link`, `upload_project`, and what Kanban and the mind map call:
`planning::media::{open, lightbox, Scope}` keep their arguments.

1. **The viewer** (`shell/src/viewer.rs`, 10.3, MD9): `open(items, at, back, cx)` over the whole window; Previous, "2 of 6", Next, Download,
   Close; a picture by `w::zoom_view`; a PDF, a video, a sound by the page host, made when shown and let go when passed;
   Esc closes it and the focus goes back. `set_page_host(cx, f)`: `media::init` gives it `frames::page`, so `desktop` needs no
   change. Media, a card's and an idea's media use it. The chat's own viewer and the Inbox come later.
2. **The store by project** and `bar`, `grid`, `upload`, `dialog`, `strip` (10.1). `planning/src/media.rs` keeps its hooks and opens
   `dialog.rs`; its own grid and viewer go.
3. **MD1 to MD8**: the kinds on what is loaded; the scope; tiles of `w::tile_grid` with `w::row_menu`; uploads said by place, "2 of 5",
   with Retry; files dropped on the tab and the dialog; Delete with its name and what goes.
4. **MD5**: the "media" event. `media::init` registers an area of its own (`crundi_shell::register`, as `operations` does twice), so
   `lib.rs` stays as it is. Only the tiles that differ change.
5. **H15** (open, yours): `load` has no load number, so a late answer for another project wins, and a failed load reads "No
   media here yet". Two tests that fail on today's code first.

Idle: the data of a project that is not seen, nothing drawn; pictures as they come into view, six at a time, never whole for
a small tile. Tests: what 22.1 names for P1h. End to end: `media.mjs`: drop, a failure with Retry, the event, the viewer
with a picture and a file it cannot show, Next, Esc, the focus back. Without the browser host a PDF, a video and a sound show
"Open": say that you have not seen them play.

## Job W: Services and the add-forward form

Medium. Waits for nobody; Docker, Info and Homepool wait for its form. Files: `native-v2/crates/operations/src/services.rs` → `services/**`, with
`services/forward_form.rs` in it (not at the crate's root: `operations/src/lib.rs` is job R's); `native-v2/test/operations/services.mjs`, new
`native-v2/test/services-shots.mjs`. Not `docker*`, `info*`, `homepool*`.

**Spec**: `redesign-8-4b.md` 11 whole, H12 and H13 of 6.1, the "Stats every 2 s" row of 6.2, 3.1's `service-created-by`, 4.4, 4.5, 4.7;
`redesign-7c.md` 3.6; design system › Services. **Web**: `app/vendor/crundi-services.js`, `app/vendor/crundi-forward-form.js`,
`src/design-system/services.css`. **Android**: `ui/operations/{Services,Forwards}.kt`. **Pictures**: `web/services*` (16).

**Stays**: the reload after a reconnect, `last_url`, every `services-*` action of the driver, the collaborator's rights, a service's
own icon and colour if it has one, all four ways to reach a service, "Warn me", the project of a forward.

1. **SV1, SV2**: the list beside the service from 760 of its own width, narrower with Back; "2 of 3 running"; the project or All.
2. **SV3 to SV6, SV8, SV12**: the dot, never capitals, "Starting…" until the state says so; `w::figure`; Start or Stop and `w::row_menu`,
   greyed with the reason; the service's page with its facts; its log by `w::log_view`, on the page.
3. **SV7 with H12** (open, yours): `expose_now` and `save_expose` delete the old address first, so a refusal leaves the service with
   none. The web is repaired: port its `expose`, `before`, `after`, `putBack` and `clearRoutes`. The new address is there before the old
   one goes; only one of the same name goes first, and comes back when refused. Off asks. Nothing happens to the one that is on.
4. **SV9**: forwards with a menu; Remove asks. The owner's only.
5. **SV10 with H13** (open, yours for Register; Pull and Invite go with Docker and Info): `register_submit` closes the form whatever
   the answer is. A `w::form` that stays.
6. **SV11** is proven: the server answers 202 with `ok: false` and `pendingApproval: true` for Register, a tunnel and a public
   forward, and `kit::refused` does not look for it. The notice, for all three.
7. **The form** (`open(Opts { port, service, container, project }, done)`, `pub(crate)`): the web's words; the name checked as it is typed, with
   the address it will have; Public asks; "Warn me if it goes down".

Idle: the figures by `w::watch`, only while the tab and the window are seen (today they go on in a hidden window), and
only the figure that changed is drawn. Tests: H12 and H13 on today's code first; `crashed`; the states until confirmed; a
forward's name. End to end: `services.mjs` in the new words; Public asks; a refused address leaves the old one; still for 3 s
with figures that do not change.

## Joining wave one

| Order | Job | Size | Waits for | Touches outside its folder |
| --- | --- | --- | --- | --- |
| 1 | **R** round 0 | small | nobody | `shell/{registry,nav,tabs}.rs`, `operations/{lib,compat}.rs`, `tools/check.sh` |
| 2 | **T** Files; its first commit as soon as it is there | large | nobody | `core/files.rs` |
| 3 | **W** Services, **V** Media, **S** Kanban, as they come | medium; medium to large; large | nobody | V: one line in `shell/lib.rs`; S: one in `planning/lib.rs` |
| 4 | **U** Git | very large | T | `workspace/lib.rs`, `core/git*` |

No two write the same file, but U's last step in T's `wins.rs`, after T is joined. After each join, on the PC: `check` of the whole client, the
job's own suites once, then the checks it took over out of `test/workspace.mjs`.

## The message for wave one

The owner pastes this to his coordinator:

> Please start six cloud sessions side by side on the repository crundi, one for each job R, S, T, U, V and W of
> `docs/build/redesign-8-cloud.md` on the branch `factory/crundi-redesign-director-517113`. Tell each one: "Do job <letter> of
> docs/build/redesign-8-cloud.md, and only that one. Read 'For every job', then the second batch's rules, then 'Rules for the third batch', then your
> job. A later rule wins. Work on a branch of your own from factory/crundi-redesign-director-517113, push small commits, open no pull
> request, and end with the report the rules ask for."
> Two things to watch: tell me when R is finished, it is small and is joined first. Tell me, and session U, as soon as T has pushed its first
> commit (`wins::open_view`), with T's branch name and the commit. Report each session's branch and its last message to me when it ends.

# Wave two and after

Nine jobs in wave two, then four. All in full below; a session starts when what it waits for is joined.

| Job | What | Part | Size | Starts |
| --- | --- | --- | --- | --- |
| **X** | Notes | N10 | large | now, waits for nobody |
| **Z** | Schedule | N12 | medium | now, waits for nobody |
| **Y** | Mindmap | N11 | large | now; its media strip last, after V |
| **AA** | Factories: list, start, triggers, clean-up | P1f | large | after R |
| **AB** | Factories: the editor on job G's canvas | N7, rest of N6 | very large | after R |
| **AC** | Factories: the panel and the cards | P2g | medium | after R |
| **AI** | Settings: the frame and eleven pages | P2i | large | after R; **its first commit alone, at once** |
| **AJ** | Settings: Cru, Kid mode, PIN and PC lock, Skills, Backup | P2j | large | after AI's first commit |
| **AE** | Docker, with `shell_term.rs` | P1i, second half | large | after R and W |
| **AD** | Factories: the run | N8 | very large | after AA, AB, AC and U |
| **AF** | Workers | P1j | large | after AE |
| **AG** | Homepool and Info | P2k | large | after R and W |
| **AH** | Secrets and Inbox | P2h | large | after R and V |

## Rules for wave two

All of "Rules for the third batch" holds. Added:

- **Start from the branch as it is once your wait is joined**, not from an older copy. The line numbers below are of
  24 December, before job R: find the names.
- **R left the seams.** Your files have their entries already, forwarding to today's code. Keep the entry's name and arguments and
  put the new body in. Nobody edits `planning/src/lib.rs`, `factories/mod.rs` or `operations/src/lib.rs`, but for the one line your
  job names.
- **What earlier jobs repaired is kept with its tests.** Where a gap below says "repaired", the rule is there already: carry it into the
  new screen, do not write it again. A test moves with its code. It is never dropped because a name changed.
- **An old suite that your tab shares with another job** is not yours: copy its checks into your own suite, as before.
- **Pictures**: the most telling ones are in `web/`. Take a state you miss yourself with `web-shots.mjs`, as said above.
- **Sizes** of your screen stay in a `sizes.rs` in your folder.

## Job X: Notes

Large. Waits for nobody. Files: `native-v2/crates/planning/src/notes/**`; `native-v2/test/planning/{notes,notes-code}.mjs`; new
`native-v2/test/notes-shots.mjs`. Not `planning/src/lib.rs`: what it calls keeps its name and
arguments (`init`, `tab`, `on_batch`, `on_project`, `on_signed_in`, `on_signed_out`, `on_tab`, `add_pane`, `test_ui`, `state`).

**Spec**: `redesign-8-4b.md` 7 whole, 3.5, 3.6, 4.1, H1 to H4 and H14 of 6.1, the Notes and caret rows of 6.2; `redesign-7c.md` 3.1; design
system › Notes. **Web**: `app/vendor/crundi-notes.js`, `src/design-system/notes.css`. **Android**: `ui/planning/{Notes,NotesModel,NoteEditor,NoteText}.kt`.
**Pictures**: `web/notes*` (12).

**Stays**: all of 7.4. One text box for the block with the caret, the virtual lists, `splice_diff` and the drag layer, as built. Every
key there is today. Notes as a panel, one page in one pane. The last page of each project, the text size.

**Repaired, keep**: the line of saves that outlives its editor (`save.rs`, pure, with its tests), every request with its own project
and page, a conflict's copy made once and first, no editor without a page, a block that was not touched goes back as it
came, a page deleted for good whose unsent words become a page of their own, a failed read said once, a hidden window tries again
seldom. The quit goes through `shell::session`'s keepers.

1. **First commit**: `mod.rs` (2,683 lines) cut into the files of 7.1.
2. **The frame** (NT1 to NT3): `w::cols` from 760 of its own width, else one at a time with Back; the page's bar with title,
   save words, smaller, larger, "…"; Trash as a row at the foot of the list with its count, and a view with Back.
3. **The list** (NT4, NT13): `w::lrow`, times by `core::day`, never "5m ago"; the row's menu; the panel's chooser with its two empty texts.
4. **Saving as it is seen** (NT5, NT6, NT17): "Saving…", "Saved", "Not saved", "Offline, kept here" (**in `bad`**); the alert over the page
   with Retry; the question stays until deleting is answered.
5. **States** (NT7): loading, `w::not_loaded`, the web's empty texts, no project.
6. **Blocks** (NT8 to NT12): the menu complete with keycaps and the reason of each greyed row; the "/" menu and the format bar with icons of
   the set; the tools at the block's own level; a code block's head always there.
7. **Keys** (NT14 to NT16): Ctrl+Enter leaves a code block, Tab and Shift+Tab move its lines, Tab indents a heading and a quote. Read
   the web's `onKey` once more, key by key, and put your list in the report.

Idle: no caret blinks; a page that waits for the server draws nothing between two tries. Tests: 22.1's N10 row, those there are kept.
End to end: words typed, the project switched at once and back; the same with the server stopped; a page changed by a second
client; the web's keys; still for 3 s with a page open, with one that is not saved, and in a panel.

## Job Y: Mindmap

Large. Starts at once; **point 8 last, when V is joined**. Files: `native-v2/crates/planning/src/mindmap/**`;
`native-v2/test/planning/{mindmap,mindmap-look,mindmap-press,map-view}.mjs`; new `native-v2/test/mindmap-shots.mjs`. Not `planning/src/lib.rs`, `planning/src/media.rs`
(V), nor `desktop/src/{cru,cru_spot}.rs`: they call `has_node`, `flash_node` and read `state()["nodes"][].box`, which keep their shape.

**Spec**: `redesign-8-4b.md` 8 whole, 4.1, H10, the hidden project's row of 6.2; `redesign-7c.md` 3.2; **design system › Mindmap: its list and
its key table are the whole of it**. **Web**: `app/vendor/crundi-mindmap.js`, `src/design-system/mindmap.css`. **Android**:
`ui/planning/{MindMap,MindMapCanvas,MindMapDetails}.kt`. **Pictures**: `web/mindmap*` (17).

**Stays**: all of 8.5 and the way it draws (8.1): the painted idea, the pan that renders nothing, its own hit test, kept line
paths. The tab and a pane both alive, each with its own zoom and selection. Cru's marks on ideas.

**Repaired, keep**: a refused idea stays with what is under it, one save at a time, words that outlive a deletion, a refused delete puts
back, a failed refresh keeps the map, "Leave this page?" in the details, a link to a deleted card reads "removed" with no Open.

1. **First commit**: the files of 8.1, by moving.
2. **The bar** (MM1 to MM5): its folds at 1000, 760, 600 and 560; projects in a menu with ticks; Show finished; the count of what is
   found, what does not match dimmed, the first one brought into view; zoom out, zoom in, Fit.
3. **States** (MM6, MM7): loading, `w::not_loaded`, the line over a map that is kept, the empty map with Add idea.
4. **The idea** (MM8 to MM10): the node, lines and "add idea" boxes of the design system, tags with their icons, the fold with its count. The dot
   pattern goes, and `mindmap-dots` with it.
5. **Details** (MM11, MM12): a 320 column beside the living map, a sheet under 600, all of design system › Details; "edited 2 h ago" worked out when
   it opens, no clock.
6. **Move, Link, Delete** (MM13 to MM17), each awaited, with its words.
7. **Keys and focus** (8.4). `map_key`, `draft_key`, `edit_key` are kept, not written anew. One table feeds the help (MM19) and the
   test, so no key can be missing. The two *prove first* rows: a test on today's code before you change them.
8. **MM18**: the idea's media as job V's strip, and its viewer.
9. **MM20**: ideas glide to their place, once, only those on screen, never under reduced motion or while dragging. It ends, and then nothing asks for a frame.

Idle: a hidden project's event changes the data only; it is laid out when shown. Tests: 22.1's N11 row. End to end: every key of the table;
Move, Link, details; a refused idea that survives a reload; still for 3 s after a glide has ended.

## Job Z: Schedule

Medium. Waits for nobody. Files: `native-v2/crates/planning/src/schedule/**`; `native-v2/test/planning/schedule.mjs`; new `native-v2/test/schedule-shots.mjs`.

**Spec**: `redesign-8-4b.md` 9 whole, B3, 4.1, H11; `redesign-7c.md` 3.5; design system › Schedule. **Web**: `app/vendor/crundi-schedule.js`,
`src/design-system/schedule.css`. **Android**: `ui/planning/Schedules.kt`. **Pictures**: `web/schedule*` (10).

**Asked for by the owner in this run, kept whatever you change**: the shared date and time picker `w::when` (card 4f11a166: Monday first, 24
hours, today as the least), nowhere a field to type a date in; the zone goes with every save (`tz`); the list kept by project (`KeptLists`).

**Stays**: every kind (Daily, On days, Once, When called) and every action (Chat, Service, Command, Kanban or what the server names); an extra
condition of each kind; New key and New secret; the driver's `sched-*` actions; a schedule with fields this client does not know.

**Repaired, keep**: drawing never changes the draft (H11), the zone, the numbers when a form opens, a second save while one is under way is
refused, the web's `check()`, a list that did not load says so, another project keeps the Kanban conditions.

1. **First commit**: `list.rs`, `page.rs`, `draft.rs`, `called.rs` out of `mod.rs`. The words come from `core::sched_words` and `core::day`; `rules.rs`
   goes where they say the same.
2. **The list** (SC1 to SC5): the design system's row with its menu; when, if, does, "Ran 07:05", ", past"; the old project's rows never stay; loading,
   failed with Retry, empty. **`list.reset` goes from every load** (three places in `mod.rs`): rows by id, so an event keeps the scroll.
   A failed load does not replace a list that is there.
3. **The page** (SC6, SC7): "Schedule / Morning review", there at once, Save in the foot, the board's part loading in its place.
   The dialog goes.
4. **When called** (SC8, SC9): Chat and Service only; address and secret hidden, with eye and Copy; New key and New secret ask.
5. **Conditions** (SC10 to SC12): "Add a condition"; "Start a new one", made at Save; an unknown model under its own name.
6. **Saving** (SC13 to SC15): each reason under its field and the first one focused, the server's over the foot in a row of its own;
   "Leave this page?"; "This schedule is gone. It may have been deleted elsewhere."; the switch at once and back when refused; Delete awaited.

Idle: no "in 5 min" anywhere, so no clock. Tests: 22.1's N12 row. End to end: each kind made and edited, two presses save once,
refused, gone, an event with the list scrolled down; still for 3 s on the list and on the page.

## The factories: who does what

Four jobs share `planning/src/factories/`. After R each has its own files; the old ones go like this:

| Old file | Used by, after R | Deleted by |
| --- | --- | --- |
| `dlg.rs` | list, start, triggers, `cp_head` (one call), `view` (one call) | **AA**: PIN and passphrase move to `secrets.rs`, and it turns those two calls to it |
| `edit.rs`, `data.rs` | the editor | **AB** |
| `save_tests.rs`, `typing_tests.rs` | | **AB** moves them to `editor/`, not a check lost |
| `parts.rs` | today's canvases, `view`; what `list` and `dlg` take from it | **AD**. AA, AB and AC stop using it |
| `view.rs`, `cp_head.rs`, `journal.rs` | the run | **AD** |
| `engine.rs`, `valid.rs` | after AB only `journal.rs` (through `engine`) | **AD** |
| `model.rs` | all; its rules are in `core/src/flow/**` | each job stops using what it needs; **AD** deletes the file |
| `redraw_tests.rs` | all four | each moves the cases of its screen; **AD** the rest and the file |
| `canvas/demo.rs` | the driver | **AD**, when all three screens show the canvas |

`store.rs` is **AA**'s. AB changes in it only what names `edit::` (`EditStore` moves to `editor/store.rs`), AC nothing (it has `run_store.rs`).
`canvas/**` and `core/src/flow/**` are **AB**'s; what AC needs there it asks for in its report, and draws without it.
`words.rs` is nobody's: new words stand in your own file. **`w::form`, `w::view_page` and `core`'s `api`** replace the
helpers of `parts.rs`.

For all four: "Director" by `flow::tree::shown_*`, never "Manager" in a sentence, and the stored name is never rewritten by it. A factory and a run
stay `serde_json::Value` with readers over them, so an unknown field, model or kind survives a save. Nothing that can stand in a panel
asks for the project on show.

## Job AA: the factories' list, start, triggers, clean-up

Large. Waits for R. Files: `native-v2/crates/planning/src/factories/{list,start,triggers,cleanup,store,dlg}.rs`, new `factories/{secrets,sizes}.rs`; of
`cp_head.rs` and `view.rs` the one call each to `dlg`; `native-v2/test/planning/factories.mjs`; new `native-v2/test/factories-shots.mjs`.

**Spec**: `redesign-8-4a.md` 10.1, gap 10 and "From the web's last fault round" of 13, 5's third row, 14's Factory; `redesign-7a.md` 3.2, 3.8;
`mockups/factory-redesign.html` `#list` (approved, it wins for its screens). **Web**: `app/vendor/crundi-factories.js` (`mountTab`, `startForm`, `openTrigger`,
`openCleanup`, `newFactory`), `src/design-system/factory.css`. **Android**: `ui/planning/{Factories,FactorySecrets,Webhooks}.kt`.
**Pictures**: `web/{factories*,start-*,trigger-*}` (10).

**Stays**: the draft of a change request for each factory with its files, a picture pasted into it, PINs one at a time and the upgrade to a
passphrase, missing skills with Start anyway, "already running" with Open it, import and export by the system's dialogs, the badge and the rail's "needs you",
every driver action (Library, Runs and Cleanup become places in one screen: their old names go on working).

1. **One screen for three tabs**: three columns from 1280 of its own width, Start, Saved factories, Recent runs over Triggers; two
   under it; the folds stay as they were left. The bar: count, All runs, Cleanup, Import, New factory with its menu.
2. **Start** (`start.rs`): every state of 10.1's row; attachments, 10 of 25 MB, each with its own error; a refusal keeps the form with
   what was typed. When the owner must approve: the notice.
3. **Saved factories** (`list.rs`): filter, "Last run | Name", the chosen row open with its departments and "Draft · 2 to fix"; Templates.
   Export, Duplicate and Start from an open editor save first: "Not exported", "Not copied", "Not started", with the reason.
4. **Recent and All runs**: a still dot, never a running clock; an old server's row by `runLine`.
5. **Triggers** (`triggers.rs`): Kanban, Time by `w::when`, Webhook; Preview; New key and New secret ask; What it did; Run now; Delete. A trigger whose
   factory is gone reads "No longer there", and Save asks for another.
6. **Cleanup** (`cleanup.rs`): days, size, age, warning; Delete selected says what is lost.
7. **`store.rs`**: `Lists` by project, compared before it is put in; `dlg::D` goes, each form is an entity of its own. `secrets.rs`: `ask(run, cx)` and
   `upgrade(cx)`, used by the run and by AC.

Tests: run and trigger words, old rows, drafts, attachment limits, "No longer there". End to end: start with an error, a warning and a
missing skill; a trigger of each kind; clean-up; export; a list open while a run goes on: only its own row is drawn.

## Job AB: the editor, on the new canvas

Very large. Waits for R. Files: `native-v2/crates/planning/src/factories/{editor/**,canvas/**,edit.rs,data.rs,save_tests.rs,typing_tests.rs}`; in
`factories/store.rs` only what names `edit::`; `native-v2/crates/core/src/flow/**`; new `native-v2/test/planning/factory-editor.mjs` and
`native-v2/test/editor-shots.mjs`.

**Spec**: `redesign-8-4a.md` 7, 8 whole, 3.1, K2, K3, K7, gaps 2 to 6, the web's last fault round, "For the joining of the canvas and the
editor" (above its section 1), 5's fourth row; `redesign-7a.md` 3.3; the mockup's `#editor`. **Web**: `tools/factory-flow/src/` (`Editor.jsx`, `Panel.jsx`,
`Inspector.jsx`, `DryRun.jsx`, `convert.js`, `saver.js`, `typed.js`), `src/design-system/factory.css`. **Android**: `ui/planning/{FactoryEditor,FactoryEdit,FactoryDryRun,FactoryGraph*}.kt`.
**Pictures**: `web/editor*` (13).

**Stays**: minimap, Follow, Fit, 100 steps of undo and redo, "/" for skills, persona templates, the toast of a loop that gets a limit, unsaved
factories kept and asked about at quit, sign-out and a switch, every action and state key of the driver.

**Repaired by jobs J and L, keep with their tests**: no edit is lost at any leaving, typed numbers by the web's rules, one save at a time, a
conflict that keeps both, the gathering of typed words into one undo.

1. **First commit**: `edit.rs` (2,136 lines) into `editor/{mod,store,bar,left,save,side_person,side_node,side_edge,side_factory,issues,dry}.rs`.
2. **The canvas in the editor.** `CanvasView` with `Source` and `Mode::Edit`. **`EditStore` stays the one owner** of the factory, its version, save and
   conflict; the canvas hands edits back. A save's answer never goes through `set_factory`, which empties the undo. Reload lets go of what the canvas
   holds. "Step" on the ground opens the Team pane. The old canvas is not used here any more.
3. **The frame**: `208 | canvas | 380`, always three columns (K7). The bar with "Saved 21:14", "Saving…", "Unsaved", "Not saved" and Retry, "Changed
   elsewhere" and Reload, "· draft".
4. **The left column** (8.7): palette, the Team tree by department, Add a person.
5. **The side panel** (8.5). **Gap 4 first, with a test on today's code**: a model is a text, never a place in a list; both lists have Fable; an unknown one
   stays. Then Reports to, Finish goes to, auto-compact, branches with counts.
6. **Issues** (8.6): from the server's answer at the last save (K2), the pill keeps its count while a save is under way, the card beside its node.
7. **Dry run** (8.8, K3) by `POST /api/factories/dry-run`, the canvas in `Mode::Dry`: nothing can be edited in it, an edit ends it.
   A moment's questions come from `flow::replay::open_at`. The client's own `engine.rs` is used no more here.
8. **The keyboard** (8.4's table), "Connect to…" for the port. **An older server** without `factory-branches`: greyed, "Not supported by this server".
9. **Leaving**: opening a run from anywhere over unsaved changes asks first; Stay keeps the editor.

Idle: a pan inside the margin renders nothing, a hover changes one thing, no line ever flows, the save's words are not a clock. Tests:
15.1's N6 and N7 rows; the canvas's own (job G) stay. End to end: `factory-editor.mjs` as 15.1; still for 3 s on a factory of 60 steps.

## Job AC: the factory panel and its cards

Medium. Waits for R. Files: `native-v2/crates/planning/src/factories/{panel,cards,run_tree}.rs`, new `factories/run_store.rs`; new
`native-v2/test/planning/factory-panel.mjs` and `native-v2/test/factory-panel-shots.mjs`. Not `canvas/**` (AB), `view.rs` (the tab's run, until AD), `crates/chat`, `crates/workbench`.

**Spec**: `redesign-8-4a.md` 10.2, 10.3, 9.1, 3.1, 3.2, gaps 7 (the panel's half) and 8, 5's first two rows; `redesign-7a.md` 3.6, 3.7; `redesign-8-windows.md` 6; the
mockup's `#bench` and `#bench,canvas`. **Web**: `app/vendor/crundi-factory-bench.js` (`mountPanel`, `treeBody`, `waitingCard`),
`app/vendor/crundi-factory-cards.js`, `src/design-system/factory.css`. **Android**: `ui/planning/{FactoryPane,FactoryCards}.kt`. **Pictures**: `web/bench-*` (6).

**Stays**: the kept run of a project at a switch (`swap_panel`), no run of another project ever, no event lost while a read is under way, the run a panel
shows being its own choice, `panel:factory` as the workbench knows it.

1. **One store for each run** (`run_store.rs`): `get` and `events?from=n` together, on its own `factoryRun` event, once more after an event that came during a read; one
   safety read every 60 s, only while shown, live and the window active; an equal answer tells nobody. Its parts: figures, tree, waiting, canvas. AD uses it for the
   tab. **The 3 s and the 1 s timers do not come along**: `w::elapsed` for a time that runs.
2. **The panel** (10.2): header with its folds at 564, 504, 447 and 370; Tree | Canvas, the canvas in `Mode::Panel`; the foot; nothing running, with Start a factory,
   Earlier runs and Triggers. Start opens AA's entry `start::open`.
3. **The tree** (`run_tree.rs`): Waiting for you, the tiles, departments with their folds kept for each run, rows of 44 with a guide a level, "After Finish" inside its
   department. Live dots and clocks only on rows at work and in view.
4. **The cards** (`cards.rs`): `Cards::new(run, cx)` with the kinds of `waiting-kinds.json`: a permission with who, department, command and why (Allow once, Allow for this
   run, Deny), a question, one line with one action. The pressed one echoes, the others are dead; a refusal brings the card back with the server's
   words; answered elsewhere, it goes; what was typed stays over an update. Used in the panel now. The chat's band takes them later: leave the call ready
   and say in your report what the chat must add.
5. A PIN goes through AA's `secrets.rs`. Until AA is joined, through today's `dlg`; say so.

Tests: `waiting-kinds.json`, `r7-running.json`, `r7-paused.json`, `finish-onward-*`; folds by width; two projects' panels at once, each with its own run. End to end: tree, canvas,
a permission answered, refused and answered elsewhere, no run, a switch. **A run that waits draws nothing in 3 s; one at work only its dots and clocks.**

## Settings: two sessions side by side

The pages are cut in two. The seam is one table and one file a page; AI makes both in its **first commit, pushed at once**:

```rust
// settings/pages.rs: the web's ORDER, tested against app/vendor/crundi-settings.js
pub struct Page { id, group, title, icon, when: fn(&App) -> bool, news: fn(&App) -> Option<SharedString>, make: fn(&mut Window, &mut App) -> Box<dyn PageView> }
pub trait PageView {
    fn view(&self) -> AnyView;
    fn opened(&self, cx: &mut App);                    // loads when older than 5 s and nothing in it is touched
    fn dirty(&self, cx: &App) -> bool;                 // "Leave this page?"
    fn save(&self, window: &mut Window, cx: &mut App);
    fn act(&self, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool;   // the driver
    fn state(&self, cx: &App) -> Value;
}
```

Every page has its file and its `make` from then on; one that is not rebuilt shows today's fold body from `settings/legacy.rs`. So neither session edits
`pages.rs` or `frame.rs` for the other, and the tab works after every commit.

| Page | Id | File | Job |
| --- | --- | --- | --- |
| Updates, Configuration | `server`, `config` | `settings/{server,config}.rs` | **AI** |
| Backup and restore | `backup` | `skills/backup.rs` | **AJ** |
| New chats, System prompt | `chats`, `prompt` | `settings/{chats,prompt}.rs` | **AI** |
| Skills | `skills` | `skills/**` | **AJ** |
| Usage and idle panes | `general` | `settings/general.rs` | **AI** |
| Voice assistant, Kid mode | `voice`, `kid` | `settings/{voice,wakeups,speaker,kid}.rs` | **AJ** |
| Notifications, Sign-in | `notifications`, `signin` | `settings/{notify,signin}.rs` | **AI** |
| PIN and PC lock | `pin` | `settings/pin.rs` | **AJ** |
| Signed-in devices, Phone app, This PC, What's new | `sessions`, `phone`, `device`, `whatsnew` | `settings/{sessions,phone,device,local}.rs` | **AI** |

**Asked for by the owner in this run; both jobs keep it, whatever a picture shows:**

- Card 74b8778a: **Tickers and triggers** under Cru, the heartbeat included; **PIN and PC lock** a page of its own under Access with auto lock; Kid mode points to it (AJ).
- Card 93a92872: the two settings for widget pages (minutes, how many) and the warm browser's switch, today in the slot `device-widgets`: This PC, part
  "Widgets and browser" (AI).
- Card dabc3906: This PC as a worker opens, and its suite stays green. The slot is registered as `pc-worker`, R's list says `device-worker`: take
  both (AI).
- The New line key (Shift+Enter or Ctrl+Enter) under This PC › Terminals; the app's own updates, channel and start with the system (AI). Push to
  talk's key, Hey Cru with its training (AJ).
- Auto-compact for each model and the permission mode for new chats, the owner's wish of 18 December: the page New chats draws the slot `chats`, which another
  builder fills from `crates/chat`. Empty until then: the page is hidden (AI).
- The What's new row (AI). Nothing of "Show Mini": it is gone.

## Job AI: Settings, the frame and eleven pages

Large. Waits for R. **Its first commit goes alone and is pushed at once: job AJ needs it.** Files:
`native-v2/crates/operations/src/settings.rs` → `settings/{mod,pages,frame,legacy,server,config,chats,prompt,general,notify,signin,sessions,phone,device,rules,local,sizes}.rs`;
`native-v2/test/operations/{settings,pc-worker}.mjs`, `native-v2/test/electron/{lifecycle,local,updates}.mjs` (their words for Settings); new `native-v2/test/settings-shots.mjs`. Not
`settings/{voice,wakeups,speaker,kid,pin}.rs` and `skills/**` after the first commit (AJ), `operations/src/lib.rs`, `crates/chat`, `desktop/**`: its parts come by the slots.

**Spec**: `redesign-8-4b.md` 16.2, 16.3, 3.3, B10, H9 (its last two sentences), 6.2's rows for Settings, pairing and the sign-in test, 4.1, 4.3; `redesign-7c.md`
2; design system › Settings. **Web**: `app/vendor/crundi-settings.js`, `src/design-system/settings.css`. **Android**:
`ui/operations/{Settings,SettingsKit,SettingsServer,SettingsClaude,SettingsNotify,SettingsAccess,SettingsPhone,SignIn}.kt`. **Pictures**:
`web/settings-{server,update*,general,prompt,chats-page,notifications,signin,phone,device-app,leave,narrow*}` (13).

**Stays**: every field, switch and button of today's seventeen folds: write them down from `SECTIONS` before you begin, and say in the report which page each
is on. `settings::open(page, cx)` with the old section names. Every `settings-*` action of the driver.

1. **First commit**: the table, the trait, the frame (list beside page from 760, else one with Back; "Leave this page?"), `legacy.rs`. A test holds the table to
   the web's `ORDER`.
2. **H9, open and yours.** Today `on_tab` and `render_done` fill every field again, at a tab switch and after another section's save: what
   was typed is gone. A test on today's code first. Then: each page an entity with its own load, its own dirty state, its own Retry. A
   change of notifications sends the changed one only.
3. **The frame** (ST1 to ST6): second lines only where there is news; an update as a notice; times by `core::day`; a refused switch goes back with
   its reason in its row; sign out, Revoke, Sign out the others and removing the push key ask.
4. **Updates**: why one failed, with its log; "Updating Crundi" until the new server answers, then the page is read again. **Configuration**: the older
   server's three Telegram fields, the file's path, an example of the **server's** system, Restart after Save.
5. **System prompt, Usage, Notifications** (19 kinds of event with one select each, `factory` among them), **Sign-in, Devices, Phone app** as 16.3. A clock counts nowhere:
   "until 14:12". The pairing question every 1.5 s runs only while its dialog shows; the sign-in test ends with the page and by "Stop waiting".
6. **This PC**: App, Terminals, Worker, Widgets and browser. A part from a slot that is not filled is not there.

Idle: a write redraws its own page only; a tab switch asks for nothing. Tests: 22.1's P2i row. End to end: each page opened alone; typed on one, another one saved, the text is still there;
leaving with a change; a server without each capability; still for 3 s on every page of yours.

## Job AJ: Cru, Kid mode, PIN and PC lock, Skills, Backup

Large. Starts when **AI's first commit** is pushed: merge that commit into yours. **Joined after AI.** Files:
`native-v2/crates/operations/src/settings/{voice,wakeups,speaker,kid,pin}.rs`, `operations/src/{skills.rs,skills/**,ptt.rs}`; at the end what is left of `settings/legacy.rs`; in
`crates/desktop/src` only the state and settings of `{pclock,idle,hotkeys}.rs` and `wake/mod.rs` `settings_part` (another builder changes the kid screen, the lock screen and Cru
there: small commits, no moving of code); `native-v2/test/operations/skills.mjs`, new `native-v2/test/desktop/pin.mjs`,
`native-v2/test/settings-cru-shots.mjs`; words in `test/desktop/{kid,lock,wake}.mjs` and `test/electron/voice.mjs`.

**Spec**: `redesign-8-4b.md` **16.1 (the owner's card) first**, 16.3's Backup and Skills, 16.4, 16.5, B5, H9 (its first sentence), 6.2's rows for Skills and the microphone;
design system › Settings, › Voice assistant. **Web**: `app/vendor/crundi-settings-cru.js`, `crundi-settings-store.js` (Skills, Backup), `src/design-system/settings.css`. **Android**:
`ui/operations/{Settings*,Skills,Backup}.kt`. **Pictures**: `web/settings-{voice*,kid*,pin-*,skill*,backup*}` (21).

**Stays**: the backup notice over the app at the web's corner and the restore at first sign-in (`open_login_restore`); a skill uploaded by the system's dialog; push to talk
with its key; Hey Cru with training and voice check; `register_login_restore`; Usage warm-up.

1. **PIN and PC lock** (16.5), missing today: `/api/lock/auto` and `/api/voice/kid/pin` are called nowhere. Set and change the PIN; Lock now with "Screen visible" or "Full"; Unlock with
   since when; auto lock with After and As, each saved at once and taken by `idle.rs` (`set(on, after)`). `pclock` keeps `pinSet`, `since`, `by`, `autoMinutes`. The hints name a key only where it can
   be had. Each of the five wrong tries and 423 has its words. A PIN is never logged, nor in the driver's state.
2. **Tickers and triggers** (16.4): the server's `summary` as it is sent; the heartbeat without a bin; hidden until there was a good answer.
3. **Cru's page** (16.4): brains, voices as a step further in with Hear, spending. **H9's first half is open and yours**: a blank limit is saved as 0 and a bad day as 1. Blank means
   no limit, a bad value is an error under the field. Test on today's code first. Saving keys never clears limits.
4. **Kid mode**, a new page, all of the web's; "Uses your PIN" opens the PIN page. While it runs: off, with the line.
5. **Skills** (`skills/{page,list,store}.rs`): by scope, a skill's page, a file's page, Add as a menu.
6. **Backup** (`skills/backup.rs`): hours, how many are checked, Test, the runs, waiting and staged as notices; the hour by `w::when`. The notice alone is drawn when it
   changes, not a layer over the window.
7. **Last commit**, after AI is joined and merged into yours: `legacy.rs`, `voice_*` and what else no page uses any more go.

An older server: the page says "Not supported by this server" and asks for nothing. Idle: the level of the microphone and the training are a leaf of their own, only while
recording; `idle.rs` keeps its 15 s look, it draws nothing. Tests: 22.1's P2j words. End to end: PIN set, changed, refused, locked out; lock both ways; auto lock with a clock of the
test's own; a ticker switched and refused; still for 3 s on each page. Say what needs a real desktop: the keys, the lock over other programs.

## Job AE: Docker, with the shell terminal

Large. Waits for R (its line in `lib.rs`) and W (the forward form). Files: `native-v2/crates/operations/src/{docker.rs,docker/**}`, new `operations/src/shell_term.rs` with its one `mod shell_term;` line in
`operations/src/lib.rs`; `native-v2/test/operations/docker.mjs`; new `native-v2/test/docker-shots.mjs`.

**Spec**: `redesign-8-4b.md` 12 whole, 4.1, 4.4, 4.5, 4.7, B6, H8 and H13 of 6.1, 6.2's Docker rows and its caret row; `redesign-7c.md` 3.7; design system › Docker.
**Web**: `app/vendor/crundi-docker.js`, `src/design-system/docker.css`. **Android**: `ui/operations/{Docker,DockerContainer}.kt`. **Pictures**: `web/docker*` (17).

**Stays**: the real terminal in Shell with its choosing, paste and 5,000 lines, alive while the tab is hidden; colours in a log; the forwards kept 15 s; no Docker, no tab; every
`docker-*` action; all that `features-that-stay.md` › "Phase 7c: Docker" names.

1. **First commit**: the files of section 12. **`shell_term.rs`** next, pushed early: today's `docker/shell.rs` with the four message names, the target and the size as parameters
   (`ShellTerm::new(ShellMsgs, target, cx)`), at most one caret and it stands still. Job AF uses it.
2. **One store for each view** (6.2): `w::watch` while the tab and the window are seen; an equal answer tells nobody; filter and Inspect worked out when they change. The five loops go. A job is
   asked every 0.7 s only while its drawer or its tab shows, else every 5 s; its end is a toast.
3. **DK1 to DK6**: the bar, the count line, `ask` with what it means, stacks as a tree, filters as the web's, folder and use of volumes and networks.
4. **DK7, DK8**: W's form and rows; orphans by name, and which failed. Public asks (repaired, keep).
5. **DK9 to DK12**: System with warnings and Retry; a container's page, read again after each act; `core::day`; `w::figure`, kept while the tab lives.
6. **DK13**: `w::log_view`: it follows only when at its end, and keeps its place at 5,000 lines.
7. **DK14, DK15**: a failed poll keeps the list; a view keeps its scroll.
8. **DK16 with H13** (open, yours for Pull): a `w::form` that keeps the name when refused; the job's drawer folds and goes on unseen.

Tests: states until confirmed; `shell_term` with both sets of messages; a log at 5,000 lines; Pull refused. End to end: `docker.mjs` with a played engine, as today; say if you had a real
one. Still for 3 s with figures that do not change, and with a log that is quiet.

## Joining wave two

| Order | Job | Why then | Touches outside its folder |
| --- | --- | --- | --- |
| 1 | **AI**'s first commit | AJ starts from it | nothing |
| any | **X**, **Z** | nobody waits, they wait for nobody | nothing |
| any | **AE** | AF waits for its `shell_term.rs` | one `mod` line in `operations/lib.rs` |
| 2 | **AA** | the PIN's home; its two calls in the run's old files | `cp_head.rs`, `view.rs`, one call each |
| 3 | **AB** | | `store.rs`: what names `edit::`; `core/flow/**` |
| 4 | **AC** | takes AA's `secrets.rs` and AB's canvas when merged | nothing |
| 5 | **AI**, then **AJ** | AJ takes the old bodies out | `desktop/{pclock,idle,hotkeys,wake/mod}.rs` |
| last | **Y** | its strip, after V | nothing |

Only `factories/store.rs` is written by two, AA and AB, in different parts: AB merges AA in when it is joined. After each join, on the PC: `check` of the whole client and the
job's own suites once.

# After wave two

The files that wave two is still writing are not touched before it is joined. No pictures of these four are in the folder yet (it is near its 10 MB): take them with
`web-shots.mjs`, or the Director copies them when wave one's have done their work.

## Job AD: the factory's run

Very large. Waits for AA, AB, AC and U (`DiffView`). Files: `native-v2/crates/planning/src/factories/{run,detail,follow,transcript}.rs`; `run_store.rs` and `cards.rs` from AC, `canvas/**` from AB; the old
files of the table above, deleted; new `native-v2/test/planning/factory-run.mjs` and `native-v2/test/factory-run-shots.mjs`. The chat's band needs one hook in `crates/chat`: ask the Director who
puts it in.

**Spec**: `redesign-8-4a.md` 9 whole, K3, K5, gaps 7 to 9, 5, 14; `redesign-7a.md` 3.4, 3.5, 4; the mockup's `#run` and `#detail`; `redesign-8-windows.md` 6. **Web**: `tools/factory-flow/src/{Viewer,Detail}.jsx`,
`live.js`, `app/vendor/crundi-factory-bench.js` `mountRun`. **Android**: `ui/planning/FactoryRun.kt`. **Pictures**: `run`, `run-waiting`, `run-paused`, `run-crashed`, `run-finished`, `run-replay`,
`run-transcript`, `run-detail`, `run-lanes` and the rest of `--of 4a --list`.

**Stays**: transcripts as live chats that can be written in, replay, findings, wait cards with End now and the signal's address, usage limits, Recover with a note, every way in: a card's
run line, a chat's line, the jump list, a notification, `#factory-run=`.

1. The bar and the needs line (9.2). 2. **Live** (9.3): the canvas in `Mode::Run`, Out now, Returns to read, the replay from `flow::replay`, the Director's chat docked at 420 with AC's cards in its band, a
   transcript over the canvas. 3. **Detail** (9.4): Handoffs as a virtual list with a failed turn's own row, department history with its painted lanes, limits, cost, merge result; the diff in U's `DiffView`.
4. A run opened over an editor with unsaved changes asks first. 5. The old files go, `canvas/demo.rs` with them; `check.sh` finds no old name in the folder.

Idle: a run that waits draws nothing; one at work only its dots and clocks; a past moment has neither. Tests: 15.1's N8 row.

## Job AF: Workers

Large. Waits for AE (`shell_term.rs`). Files: `native-v2/crates/operations/src/workers/**` (R made its `mod.rs`), `native-v2/crates/core/src/workers.rs`; new
`native-v2/test/operations/workers.mjs` and `native-v2/test/workers-shots.mjs`.

**Spec**: `redesign-8-4b.md` 13 whole, 3.1, 4.4, 6.2's caret row; `redesign-7c.md` 3.9; design system › Workers; `features-that-stay.md` › "Phase 7c: Workers". **Web**: `app/vendor/crundi-workers.js`,
`src/design-system/workers.css`. **Android**, the nearest model: `ui/operations/{Workers,WorkersModel}.kt`.

New on this client, so the web is copied whole, WK1 to WK12. In this order: the store and the list; a PC's page; storage with its eight states; removing (one copy with work in it: its folder's
name is typed; several: each ticked by name), free space, a clean-up and its result; jobs; the terminal, which ends with the connection and says so; add a PC and its code; its key.
**Nothing is removed on a guess**: `removeCheck` and the seven refusals are the fixture's word for word, and a test runs **every `expect` of `workers-storage-ui.json`**. Opening a PC asks for its status, never for a new scan.
Idle: the list at most once a second and only while shown; the code's "until 14:12" is one timer at its end. End to end: a PC played by the test, as `scripts/test-workers-ui.mjs` does. No real PC is joined.

## Job AG: Homepool and Info

Large. Waits for R (`node.rs`) and W (the forward form). Files: `native-v2/crates/operations/src/{homepool,homepool.rs,info,info.rs}` as folders; `native-v2/crates/desktop/src/homepool.rs`;
`native-v2/test/operations/{homepool,info}.mjs`, `native-v2/test/desktop/node.mjs`; new `native-v2/test/homepool-shots.mjs`. Not `desktop/src/hpdrawer.rs`, nor its `lib.rs`: the line that calls
`set_node_host` is asked for in your report.

**Spec**: `redesign-8-4b.md` 14 and 15 whole, H5 to H8 and H13 of 6.1, 6.2's Homepool and Info rows; `redesign-7c.md` 3.8, 3.12; design system › Homepool, › Info. **Web**:
`app/vendor/{crundi-homepool,crundi-info}.js`, `src/design-system/{homepool,info}.css`. **Android**: `ui/operations/{Homepool*,Info}.kt`.

- **Homepool**, HP1 to HP14: **HP4 is missing whole**, "This PC" (15.3), by R's `NodeHost`. First the stream that is taken off twice when it closes. H5 and H6 are repaired (job E): keep their
  tests. Words by `core::hp_words`.
- **Info**, IN1 to IN11: **IN9 is missing whole**, Forwards, grouped by what is behind them, with W's rows. Merge shows its commits and conflicts and asks (H7, repaired, keep). An invitation keeps its form when
  refused (H13, yours for Invite). The passcode is shown once and wiped at sign-out.
- **Stays**: 14's and 15.2's lists; private addresses are refused by the node as today. Never a real address in a test or a picture.

Idle: `w::watch` for both; lines of the server's log go into their buffer and tell nobody while the page is not seen. Tests: 22.1's P2k row.

## Job AH: Secrets and Inbox

Large. Waits for R (`secrets/dock.rs`) and V (the viewer). Files: `native-v2/crates/operations/src/{vault.rs,vault/**}` → `secrets/**`, with its one line in `operations/src/lib.rs`; `native-v2/crates/desktop/src/{inbox,inbox_ui}.rs` → `inbox/**`;
`native-v2/crates/core/src/{sreq,secrets}.rs`; `native-v2/test/operations/vault.mjs`, `native-v2/test/desktop/inbox.mjs`; new `native-v2/test/secrets-shots.mjs`. The module's line in `desktop/src/lib.rs` is the Director's.

**Spec**: `redesign-8-4b.md` 18 and 19 whole, 3.1 (`secret-passphrase`), 4.1; `redesign-7c.md` 3.11, 3.13; design system › Secrets, › Inbox. **Web**:
`app/vendor/{crundi-secrets,crundi-secret-lock,crundi-chat-secrets,crundi-inbox}.js`, `src/design-system/{secrets,inbox}.css`. **Android**: `ui/operations/{Secrets,SecretLock}.kt`, `inbox/`.

- **Secrets**, SE1 to SE13. **SE9 is missing whole**: a request floats over every other tab, bottom right, and can be answered there. SE5: a value hides after 30 s, by one timer each, and when he leaves. SE12: an
  older server gets six digits, never a passphrase.
- **A value, a PIN or a passphrase never goes into a log, an error, the driver's `props`, a clipboard history hint or a picture.** Pictures show the seeded one.
- **Inbox**, IX1 to IX11. IX1: Copy (`plain_text::whole`), and words that can be chosen and stay chosen through an event. IX8: read only when on screen in an active window. IX9: older pages stay.
- **Stays**: 18's and 19's lists.

Idle: no timer but the 30 s of a shown value; ages as of the last draw. Tests: 22.1's P2h row.

## The message for wave two

If there are fewer sessions than jobs, in this order: AI, AA, AB, AC, X, AJ, Y, Z, AE. After them AG and AH can start as soon as W and V are joined, AF after AE, AD after AA, AB, AC and U.

The owner pastes this to his coordinator, **when job R is joined and pushed**. X, Y and Z wait for nobody and may start before that.

> Please start wave two of the cloud sessions on the repository crundi, one session for each job of `docs/build/redesign-8-cloud.md` on the
> branch `factory/crundi-redesign-director-517113`. Start X, Y, Z, AA, AB, AC and AI now, side by side. Start AJ when AI has pushed its first commit, and AE when I
> tell you that W is joined. Tell each one: "Do job <letter> of docs/build/redesign-8-cloud.md, and only that one. Read 'For every job', then
> the second batch's rules, then 'Rules for the third batch', then 'Rules for wave two', then your job; for AA, AB and AC also 'The factories: who does what', for AI and AJ
> also 'Settings: two sessions side by side'. A later rule wins. Work on a branch of your own from factory/crundi-redesign-director-517113, push small
> commits, open no pull request, and end with the report the rules ask for."
> Three things to watch. Tell me, and session AJ, as soon as AI has pushed its first commit, with its branch name and the commit. Tell AA, AB and AC when one of them is joined, so
> that the others merge the branch. Tell session Y when V is joined: its last point waits for it. Report each session's branch and its last message to me when it ends.

## Jobs AK and AL (24 Dec): what is left that a cloud session can do

The rules: "For every job", the second and the third batch's and wave two's, but for
these. Start from `factory/crundi-redesign-director-517113` as it is on GitHub when you
start: every tab is joined there. All the shared controls are there and you change none.
Docker and a real browser host are not needed for either. Side by side the two never
meet in a file.

## Job AK: the notices' place, the kid mode card, and every way to a run

**Files:** `crates/shell/src/{notices,jump}.rs`; `crates/desktop/src/kid_card.rs` (an empty file since 24 Dec, already registered),
`crates/desktop/src/notify.rs`;
in `operations/src/skills/backup.rs` the notice only (`Due`, and where it is placed);
in `planning/src/factories` one public function that opens a run (`open_run(id, cx)`), and
the area's `jump_go`; `core/src/jump.rs` for the rows; new `test/desktop/kidcard.mjs`,
`test/open-run.mjs`. Not yours: `desktop/src/{cru*,wake,pclock,tray}`, `shell/src/{views,slots,lib}.rs`.
If the strip needs a line in `views.rs`, name it in your report instead.

1. **One place for the notices** (web: `.shl-notices` in `src/design-system/shell.css` 211,
   `kid.css`, `settings.css` 85; `docs/build/redesign-8-3.md` 7.4's last paragraph). The strip
   between the tab bar and the page (`notices::Strip`) takes notices from the other areas:
   `notices::provide(cx, key, order, view, shows)`. No height when empty, one line each from
   720 wide, folded below as the web's, and one notice that changes redraws itself alone.
   The new-version notice stays the first.
2. **"A backup is due"** moves there from the bottom left, with the web's words, Run now,
   Skip and Close; not on the page Settings, Backup and restore, as on the web (`noticesFit`).
3. **The kid mode card** (`redesign-8-3.md` 7.2; `app/vendor/crundi-kid.js` `frames`, `line`,
   `build`): in the same place, on this client while the child is on **another** device;
   never on the child's own, never for a collaborator, not on Settings, Kid mode. Pause or
   Resume, Add 15 min, End kid mode (asks), "Asking you: …" with Open. Folded, the pill.
   "12 min" changes once a minute, by one timer, only while it is on screen.
4. **A run opens from everywhere**, as on the web: the jump list has the running and waiting
   factories (web: `shlJump` in `src/webapp-html.js`; if the web's list has none, leave the
   list as it is and say so), a system notification about a factory opens its run, a link
   `#factory-run=<id>` in a message, the inbox or a notification opens it in the client, not
   the system's browser (web: 2986, 6105), and a Kanban card's run line. A run of another
   project switches to it first; one that is gone says so. Never for a collaborator.

**Done when:** each of the four has its test; a suite holds the shell with the strip empty,
and with the kid card in it, still for 3 s (but the minute); pictures of the card and the
backup notice beside the web's at 1440 and 1024.

## Job AL: the host of the native widgets, and the microphone field

**Files:** new `crates/operations/src/panels/host.rs` and `host/` beside it (its parts), one
`mod` line in `operations/src/panels.rs`, the dependency in `operations/Cargo.toml`; in
`crates/native-widgets/src/capture/` new `mic.rs` and its line in `mod.rs`; new
`test/operations/nativewidgets.mjs`; the gallery's page for the field. `Cargo.lock` as cargo
writes it for that one line. The rest of `panels.rs` and `panels/view.rs` is PC builder 1's
at this moment: he builds the frames that show your host's widgets.

1. **The real host**: `native-widgets/src/host.rs` is the contract, `redesign-8-3.md` 3.4,
   9.7, 9.8, 9.13 and 9.14 say what it answers, `app/vendor/crundi-native-widgets.js` and
   `crundi-widgets.js` (`mountCell` and what it hands a native body) are the reference, and
   `src/widget-api.js` the server. One host per widget, not per copy; values and revisions
   from the server's events, first the values, then the copies told; saves of one key one
   after the other; files only from the widget's own address, our sign-in to no other one;
   downloads, uploads with progress and stop, the system's file dialog; actions, prompts,
   events, grants refused with the server's words. A sign-out or a closed widget ends its
   sound, its uploads and its actions.
2. **The player** behind `play`, `Do::Sound` and `Do::Speak` (what plays a sound in
   `core/src/voiceio.rs` or the chat today, reused; no new sound library without asking):
   one sound a widget, mute per widget kept on this PC, length, position from memory, ended
   and failed words. Tested without a sound device: say how.
3. **`mic`** (9.9; Android's and the web's field as the reference): record, stop, play,
   again, take away; at most the field's time; "No microphone was found." and the other words
   of the web's `mediaRefusal`; it shares the microphone with Cru and the chat's recorder by
   the one rule in `core/src/voiceio.rs`. Tests record from a file (`CRUNDI_TEST_MIC_WAV`).
4. **A small door for PC builder 1**: `panels::host::body(project, id, place, window, cx) ->
   AnyElement`, which draws a native widget at a place, with its first loading, "could not be
   loaded" and `set_seen`. He builds against that name from now on; do not change it.

**Done when:** unit tests against a fake server for each row of 9.14's table, with two copies
and a slow first answer; `nativewidgets.mjs` on the stub server shows the four examples from
the server, a form saved and seen in a second copy, an action, a refused grant; a widget that
shows, and one that plays while hidden, draw nothing for 3 s beyond what 9.11 allows.

## Job AM (24 Dec): the child's screen, the PIN pad and the lock

The rules of "Jobs AK and AL" hold: start from `factory/crundi-redesign-director-517113` as it
is on GitHub when you start. Android developer 2 works on Cru's other forms at the same time
(`desktop/src/{cru,cru_ui,cru_field,cru_bar,cru_blocks,cru_screen,cru_spot,cru_mic}.rs`,
`shell/src/{slots,views}.rs`, `core/src/voiceio.rs`): change none of those; if you need a line
there, name it in your report. The kid mode card is done (job AK) and stays.

**Files:** `crates/desktop/src/{cru_kid,cru_kid_ui,pclock,kidlock,idle}.rs`, and in
`passwords.rs` and `tray.rs` the words only; new `crates/widgets/src/pin_pad.rs` with its `mod`
and `pub use` line in `lib.rs` and its page in the gallery; in `operations/src/extras.rs` the
words of the kid approvals; in `theme/src/lib.rs` the sizes you add, beside the `kid_*` ones;
`test/desktop/{kid,lock,pin}.mjs`.

**Spec:** `docs/build/redesign-8-3.md` 4.2 (K1 to K4, K6, K7), 7.1, 7.3, 7.4, 6.2 for what may
move, 10 for what must stay, 11.2 rows 17 to 22; `docs/design-system.md` on the lock and on the
child's palette. The web: `KID_CSS` and `render` in `app/vendor/crundi-voice.js`, `lock` and the
keypad in `app/vendor/crundi-kid.js`, `src/design-system/kid.css`.

1. **`w::pin_pad`**: the web's keypad as one shared control: digits, the left key (Back or a
   chevron), the right key (OK or a check), a filled dot for each digit typed, words under it,
   dead while a time runs. Typing digits, Backspace and Enter work without a click; Tab stays
   inside; the digits are never logged, never in the driver's state, never in a picture's name.
   Used by the kid screen and the lock, and by nothing of its own kind beside them any more.
2. **The kid screen** (7.1): the mark 44 and "Cru" bold 24, the grown-ups' lock at the right,
   words big in the middle, Talk to Cru, "Wait for me!", the way back from a game, the PIN pad
   with its 60 s, the break. The palette, the font, the cursor and the background stay.
   It moves only as 7.1 says; at rest, on a break and with the pad open it draws nothing.
3. **The lock** (7.3): the clock 24 h with the date, the keypad, "Say Hey Cru to talk to Cru"
   when it is on, a wrong PIN by words and no shake, too many tries with until when. The glows,
   the badge, the wordmark and the animation go. One timer, for the next full minute. The
   visible lock: the strip with Locked, the PIN field and Unlock.
4. **Nothing gets weaker.** Every way out that is shut today stays shut: keys, focus, other
   windows and displays, a restart while locked, the tries counted by the server and kept over
   a restart. If you find a way round the lock that exists today, do not write it into a commit
   message or a public file: say in your last message only that there is one, and in which file.
5. **Words** (7.4): "Settings, PIN and PC lock", wherever these files still say another place.

**Done when:** unit tests for the pad (typing, too many digits, dead time) and the clock's timer;
the suites `kid`, `kidcard`, `lock` and `pin` pass; the kid screen at rest, the break and the lock
draw nothing for 3 s but the minute; pictures of rows 17 to 22, native beside web, 1440 x 900 and
those with * at 1024 x 700 too, all with invented names. Say what was not tried: two displays,
system-wide keys, Windows and macOS.
