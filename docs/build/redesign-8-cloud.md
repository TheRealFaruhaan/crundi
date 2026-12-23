# Phase 8: jobs for cloud sessions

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
