# Phase 8: jobs for cloud sessions

Jobs A to E are done and joined (24 Dec). **The second batch, F to K, is at the
end, with rules of its own; read "For every job" first, then those.**

Five jobs the owner runs as Claude cloud sessions, beside the factory. Each is
code that waits for nobody and that nobody else is writing. Your prompt names
one job, A to E. Do that one only.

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

