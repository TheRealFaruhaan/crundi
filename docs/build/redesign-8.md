# Build spec: Redesign phase 8, the PC client

Base `c7de9a79` (the run's branch, on `b6f124c2` of `dev`). Everything is in `native-v2/` (Rust, GPUI). Line numbers are at that commit. **W** is `src/webapp-html.js`, **DSJ** `app/vendor/crundi-ds.js`, **CSS** `src/design-system/`, **DS** `docs/design-system.md`, **V** `app/vendor/`. Sizes are never repeated here: "DS › X" is where they are.

Sources: the change request; card `1d6f7686f1e40b21` with its 15 todos; the 17 PC client cards; the open PC todos of three finished cards; DS; `docs/redesign-plan.md` row 8; `docs/build/redesign-1..7c.md` and `features-that-stay.md`; `mockups/factory-redesign.html` and `mockups/git-redesign.html` (approved specs, for their screens); `native-v2/ARCHITECTURE.md` (seven rules) and `AREAS.md`.

- **Part A** (sections 1 to 4): the whole phase, short. Every item, its delivery and its owner.
- **Part B** (sections 5 to 12): delivery 1 in full. Deliveries 2, 3 and 4 get their own part while the one before is built.

## 0. Questions

### 0.1 For the owner

**Owner, 23 Dec: yes to all**, and on GPU frames:

- **O1**: measure only where a fix depends on it (Cru's slow wake, the browser's lag, before and after). No comparison with Electron, no time budgets in tests.
- **O2**: five deliveries, in the order of section 1.
- **O3**: the Director pushes **only the run's branch**, so CI builds and tests all three systems. Never `dev`, a tag or a release.
- **O4, GPU frames (32b245c3): on Linux, Windows and macOS**, each falling back to today's path when the import fails. Linux is tested on the PC. Windows is tested to work, not for speed, in the VM on the PC (ssh and browser); the VM takes the PC's memory, so it is booted for the test and shut down after, with no build or test run beside it: `tools/pc-win.sh <command>` does all of that. macOS needs no test: it must build in CI.

| # | Question | Recommendation |
| --- | --- | --- |
| **O1** | Four cards ask for measuring (GPU frames: probes, a comparison with Electron; Cru's wake: a budget test; cached projects: memory and switch times; Windows first start: times). Your rule for the redesign is no performance testing | Keep your rule. Build the improvements, check in review that nothing is redrawn while idle and that work is done once, and you judge speed in the try. Tick the measuring todos as "by the owner's rule". Tests that ask whether something *works* (the picture arrives, the CPU path takes over) stay |
| **O2** | Delivery 4 is by far the largest: Kanban, Factory, Git and Files were three builds of their own on the web | Two deliveries to try: **4a** Kanban, Factory, Git, Files; **4b** the other tabs, Settings, workers, inbox, browser drawer, GPU frames |
| **O3** | The check on Linux, Windows and macOS runs on GitHub, only for a pushed branch, and nobody in a run may push | You push the run's branch once at the end of each delivery (the Director says when). Nothing is merged or released by it |

### 0.2 For the Director

**Director, 23 Dec: D1 to D5 as recommended.** The three builders were told; GPU frames start after delivery 1.

| # | Question | Recommendation, used below until you say otherwise |
| --- | --- | --- |
| **D1** | Mini: which delivery takes it out? Your cut does not name it | Delivery 1. The mark is Mini's home today and becomes Cru's button in the new top bar; both cannot stand. It is retired by the owner (phase 5, O8) and its going closes 32b245c3's Mini todo |
| **D2** | Card 93a92872 (web pages' lifetimes) needs `operations/src/panels.rs` and `panels/view.rs`, which nobody has | PC builder 1 owns both in delivery 1. The rename and the frames in them wait for delivery 3 |
| **D3** | The usage history does not exist on the PC client (no `/api/usage/history` call), so todo 4f11a166's draw-in has nothing to draw in | Built in delivery 1, because the new meters open it |
| **D4** | `AREAS.md` still says "suites run on the Crundi server only" and "exactly the same user experience as Electron"; `ARCHITECTURE.md` names Electron as the spec | Native client developer corrects both in part N1: PC only, and the web page with DS is the spec |
| **D5** | The two builders' round now running was given old colours to build on | They keep going. Their files take the new look with everybody's when N1 joins; they restyle nothing |

# Part A: the whole phase

## 1. Deliveries

Each is mergeable and can be tried alone. Screens a delivery has not reached keep their layout, but take the new colours, type and controls at once, because the controls are restyled **in place** (section 6). So no control ever exists twice, and there is no old and new half.

| | Holds | Leaves for later |
| --- | --- | --- |
| **1** | Tokens, Geist, Crundi's icons, every shared control, the gallery; the shell (top bar, meters, rail, project menu, tabs with More, jump search, panel headers, full screen, project icon, sign-in and first run, dialogs, toasts, usage history); Mini out; the bug cards; the browser cards; web pages' lifetimes | What is inside a panel or a tab |
| **2** | Chat panel (transcript, composer, model and mode menus, header tools, homepool card, chat icons, Send later, side question), parked card and gauge, resume chooser, launcher's Runs on and defaults, terminal panel, Bring changes back, failed turns, title marks, projects and chats kept live | |
| **3** | Cru (floating, docked, header, field, rings, drafts, workings), wake cards, kid screen and kid mode card, lock screen, widgets: frames, the native renderer, the rename | |
| **4a** | Kanban, Factory with branches (list, editor, run, detail, panel), Git (repositories, graph, conflicts), Files | |
| **4b** | Notes, Mindmap, Media, Schedule, Services, Docker, Homepool, Workers (new tab), Browsers and the drawer, Info, Secrets, Settings, Inbox; GPU frames; old token names removed | |

Changes to the proposed cut, and why: 4 is cut in two (O2); Mini moves to 1 (D1); the usage history and the shared date picker are in 1, the first because the meters open it, the second because it is a control. **GPU frames (32b245c3)** touch none of the redesign's files (`vendor/gpui`, `browser-host`, `webview/frames.rs`), so PC builder 1 starts them right after delivery 1 beside deliveries 2 and 3, and they land in 4b at the latest, or earlier when done.

## 2. Every item

**N** Native client developer, **P1** PC builder 1, **P2** PC builder 2. Owners of deliveries 2 to 4 are proposals until their part is written.

### 2.1 Card 1d6f7686f1e40b21, the 15 todos

| Todo | What | Delivery | Owner |
| --- | --- | --- | --- |
| 20729412 | Tokens and shared controls on the system's values | 1 (names removed at the end of 4b) | N |
| 802d261a | Shell, chat, sessions, Cru, widgets as phases 2 to 6 | 1 shell, 2 chat and sessions, 3 Cru and widgets | all |
| 58d65498 | The backlog cards | 2.2 below | |
| 41d0366c | Tests pass, every changed screen snapshotted | every delivery | each part; UAT |
| b1ad6e41 | Worker storage and cleanup screens | 4b | P1 |
| 64851947 | Factory branches | 4a | N |
| 0ce4b69d | Inbox: select and Copy | 4b | P2 |
| 93dcb438 | Bring changes back, `pc-pull` | 2 | P2 |
| e298c3cf | Title mark, Let Claude name it, `title-by` | 2 | N |
| 6583b3b3 | Trusted wheel, `browser-wheel` | 1 (running) | P1 |
| fe2e4a70 | Factory editor: Fable in both lists, "Director", `factory-branches` | 4a. Until then the server's reason is shown plainly: checked in 1 | N |
| b8399a18 | Failed turns with the reason | 2 in chats, 4a in a run's timeline | P2, N |
| 8198f4ec | Native widgets' renderer | 3 | N |
| c9e0cb1b | Mind map by keyboard | 4b | N |
| 4f11a166 | Date and time picker; usage chart's draw-in | 1 | N (picker), P1 (chart) |

### 2.2 The 17 cards

| Card | What | Delivery | Owner | State found in the code |
| --- | --- | --- | --- | --- |
| 8ae9afae | Add Project crash | 1 | P2 | Fixed in `af8ab308` (`add()` deferred). Left: the audit of other dialogs, the click and Enter tests in both modes |
| 3eff8fe8 | Compact and resume leaves the UI stuck | 1 | P2 | open |
| dabc3906 | This PC as a worker does not open | 1 | P2 | open |
| fd291355 | Queued message twice | 1 | P2 | open (key by the server's uuid) |
| d25b0d2b | "Earlier messages" note wraps | 1 | P2 | open |
| 69a19e4d | Spinners still on Windows | 1 | P2 | open |
| 389cbd68 | Copy and paste in the drawer | 1 | P1 | open |
| aeefa9cb | The Server network never applies | 1 | P1 | open |
| f1731062 | Touch emulation | 1 | P1 | open |
| 93a92872 | Web pages: one copy, 10 min, cap of 5, warm option | 1 | P1 | open; its two settings are drawn in today's Settings now, restyled in 4b |
| f9edc334 | Windows slow first start | 1 (check only) | P1 | Fixed in `0184397f`. Left: a saved `localhost` session is replaced by `127.0.0.1` without signing in again; times by O1 |
| c225a5a6 | Projects and chats kept live | 2 | P2 | open |
| 9a8c100b | Factory pane stale after a switch | 2 | P2 | open; the pane's data only, its look is 4a |
| 237c806c | Message while Cru is closed | 3 | P2 | open |
| 29bf4034 | Cru slow to wake | 3 | P2 | open; a budget test by O1 |
| 74b8778a | Settings parity: Tickers and triggers, PIN and PC lock | 4b | P2 | `/api/lock/auto` and `/api/voice/kid/pin` are not called anywhere in `native-v2` |
| 32b245c3 | GPU frames, drawing lag | starts after 1, lands by 4b | P1 | open; Mini's todo closes in 1 |

### 2.3 Open PC todos of finished cards

| Card | Todo | Delivery | Owner |
| --- | --- | --- | --- |
| b5b22548884531d9 | 4d71baa9 GPUI renderer | 3, with 8198f4ec | N |
| ddbc35a858d494a3 | bb995af4 widgets, not panels | 3 | N |
| 6efdc2e4fc5215e9 | 91ee1095 shared textures | with 32b245c3 | P1 |

### 2.4 The plan's row 8, what no card names

| Item | Delivery | Owner |
| --- | --- | --- |
| Kid screen on the tokens and Cru's phase 5 look; the kid mode card in phase 7's frame (`redesign-7c.md` 2.4) | 3 | P1 |
| Own project icon | 1 | P1 |
| Git: several repositories and the graph | 4a | P2 |
| A department's Finish continuing: editor and run view (`redesign-7a.md` 3.3.6, 3.4) | 4a | N |
| Network change: a new live socket at once, at most once a second | 1 (running) | P2 |

### 2.5 Phase 8 notes in the build docs

| Note | Delivery |
| --- | --- |
| redesign-2 "Not built": the shell on `native-v2`; F167 menus beside the rail item; F231 no key tools on the desktop; F307 one Esc does one thing; 3.7 the terminal's own foot | 1, but the terminal foot 2 |
| redesign-3 H3 homepool requests in the chat; U4 (3.3.6); L3, D24 | 2; 2; 1 |
| redesign-4: gauge, parked card, resume chooser, auto-compact (Android and web had them first) | 2 |
| redesign-5 D7, O8: Mini and "Show Mini" go | 1 |
| redesign-6 R7, N5, widget frames, D3 to D6 (`widget-meta`, `widgets-native`, the graph's layout from its fixture) | 3 |
| redesign-7a P3, F5, auto-compact per employee | 4a |
| redesign-7b and DS › Git: a conflict's Edit wraps at every width, on the PC client too | 4a |
| redesign-7c 1.4 picker, O5 chart; O6 mind map; 2.3 lock screen; 2.4 kid card | 1, 1; 4b; 3; 3 |
| features-that-stay: "Put away" in a pane's "…"; "Show Mini" kept "until phase 8" | 2; 1 |

## 3. What the PC client lacks, screen by screen

Read in the code (a missing endpoint, word or state in `native-v2/crates`). Each is a gap to close, never a choice. The per-delivery parts list the small ones.

| Phase | Missing today | Delivery |
| --- | --- | --- |
| 1 | The tokens (`theme/lib.rs` has the old palette), Geist (DejaVu Sans and Mono), Crundi's icon set (it draws the kit's Lucide), primary buttons in `--t1` (indigo today), toast with an icon and no coloured edge, focus ring rule | 1 |
| 2 | The mark as Cru's button (Cru is at the right, the mark is the logo); `crundi / Project ▾`; jump search and Ctrl K; pacing meters (two fills behind the whole bar today); usage history; chips folding; approvals only while over 0; Telegram only while offline; connection dot with its popover; rail of 56 with letters or picture, names toggle, project menu, Icon…; tabs grouped, "This server", More; panel headers of 40 with kind, state word, Text size, "…" on every panel, Move left and right; frame radius and 8 gap; a collaborator's Access meter | 1 |
| 2 | The place a person was, kept per project (`crundi_wb_place`: focused pane, scroll, full screen); terminal foot in the composer pattern without key tools; the launcher's Runs on (this server or a PC) | 2 |
| 3 | Model menu with effort and Ultracode, context meter, auto-compact (none of `chat-models`, `ultracode`, `autocompact` is in the code); mode menu's six modes as decided; Send later as the split button's menu (a "Schedule a message" panel today); live agents and commands counts in the header; wait line; day labels; chat icons; homepool request card; title mark and Let Claude name it; new chats' defaults; upload errors in the shared words; pull up for a side question; failed turns' reason | 2 |
| 4 | Token gauge, the parked card at 45% without a dark cover, Peek strip, resume chooser with meters and its long step, Put away | 2 |
| 5 | Cru floating from the left mark and docked; header states, rings, still field, drafts, workings, hold and slide to cancel | 3 |
| 6 | Widget frames, chip tones and native chip faces, Keep, native components, "widgets" | 3 |
| 7a | Kanban list view, media, a run on a card; Factory list, editor, run, detail and panel of the mockup; branches, dry run, run view data (`factory-run-view`), person's permission, auto-compact per employee, Finish onward | 4a |
| 7b | The whole Git screen (it calls `info`, `diff`, `stage`, `commit`, `push`, `pull` and a hunk only: no repositories, history, graph, branches, stash, conflicts); Files' tree, windows and search as rebuilt | 4a |
| 7c | The page frame on every tab; the Workers tab; Settings as pages with a list, Skills as rebuilt, Phone app, PIN and PC lock; Cru's page (brains compared, notebook, tickers); inbox; secrets with passphrase and edit; page frames of Docker, Services, Homepool, Info, Media, Schedule, Notes, Mindmap; lock screen; the start-up, sign-in and version screens | 4b, but start-up, sign-in and version in 1, lock screen in 3 |

## 4. What only the PC client has, and all of it stays

Tray, its menu, closing to the tray; start with the system; the all-in-one's own server (status screen, setup wizard, its log); update and trial of the app; This PC as a worker; saved passwords and filling them; this PC as a homepool node; the browser drawer with real pages, DevTools, history, annotate, device sizes, networks, hidden browsers for Claude, the native host; push to talk and its key, Hey Cru with training; the kid screen's lock on the whole PC and the PC lock over the screen; drag a pane by its header, drop a file, card or idea on a chat or terminal; double click on a header maximises the pane; pane zoom kept per pane; window buttons, dragging the window by the top bar; desktop notifications; downloads into a folder; the choice of server on the sign-in page.

Its own terminal input stays (owner): it becomes the web's foot in delivery 2, and the key row goes on the desktop (owner, 13 Dec; F231).

# Part B: delivery 1

## 5. Parts, files and owners

Six parts, two each. A file has one owner in the delivery; where a part takes a file over from an earlier part, the earlier one has joined first. Nobody edits a file that is not in his row; what he needs there he asks its owner for in the handoff.

| Part | Owner | Files | Waits for |
| --- | --- | --- | --- |
| **N1** Tokens, controls, gallery *(running)* | N | `crates/theme/**`, `crates/widgets/**`, `crates/app/src/gallery.rs` (new) and its line in `main.rs` and `driver.rs`, `tools/gen-icons.mjs` (new), `tools/check.sh`, `ARCHITECTURE.md`, `AREAS.md`, `test/gallery.mjs` (new) | nothing |
| **P1a** Browser *(running)* | P1 | `crates/browser-host/**`, `crates/browser-link/**`, `crates/webview/**`, `crates/desktop/src/{host,pointer,drawer}.rs` (input only in `drawer.rs`), `test/desktop/{drawer,host,hostproc}.mjs`; then card 93a92872: `crates/operations/src/panels.rs`, `panels/view.rs`, `test/operations/panels.mjs` | nothing |
| **P2a** Bug cards *(running)* | P2 | `crates/core/src/{live,chat}.rs` and what they need in `core`, `crates/chat/src/{log,composer}/**`, `crates/chat/src/store.rs`, `vendor/gpui` animation, `crates/operations/src/{settings,extras}.rs` (the two cards' spots), `crates/desktop/src/local/**`, `test/{chat-*,reconnect}.mjs`, `test/operations/extras.mjs` | nothing |
| **N2** Panels | N | `crates/workbench/**`, `test/workbench.mjs` | N1 round 3 |
| **P2b** Shell frame, Mini out (builds on `core/src/{pace,jump,fit,project}.rs`, already in) | P2 | `crates/shell/src/{lib,views,registry,nav,slots,conn,projects,usage,usage_rows,spots}.rs`; new there: `top.rs`, `rail.rs`, `tabs.rs`, `jump.rs`, `project_menu.rs`, `conn_pop.rs`; `crates/chat/src/{lib,pane}.rs`, `chat/src/mini/**` (deleted) and Mini's callers; `operations/src/settings.rs` ("Show Mini"); `test/{shell,chat-mini}.mjs` | P2a, N1 round 3 |
| **P1b** Around the tabs | P1 | `crates/shell/src/{signin,local_ui,local,session}.rs`; new there: `usage_dlg.rs`, `icon_dlg.rs`, `notices.rs`; `crates/operations/src/extras.rs`; `crates/desktop/src/updater.rs` (its banner); chips in `operations/src/panels.rs`; `test/toast.mjs`, `test/around.mjs` (new), `test/electron/{local,updates}.mjs` | P1a, P2b round 0, N1 round 3 |

Not touched in delivery 1 by anyone: `crates/planning/**`, `crates/workspace/**`, the rest of `operations` and `desktop`. They must still compile and work: section 6.1's rule.

`crates/shell` has two owners by file. P2b's **round 0** makes it safe: the module lines in `lib.rs`, `views.rs` cut into `top.rs`, `rail.rs`, `tabs.rs` with nothing changed on screen, `spots.rs` gone (its calls in `signin.rs` too), and empty `usage_dlg::open(window, cx)`, `icon_dlg::open(alias, window, cx)`, `notices::layer(cx)` for P1b to fill.

## 6. Shared pieces (N1; everyone builds on this)

### 6.1 Tokens (DS › Foundations, Tokens and migration)

`T` gains the system's names, one to one with W's first `:root` block (W 69): `bg0 bg1 bg2 bg3 line line_2 t1 t2 t3 accent ok warn bad ok_dim warn_dim bad_dim brand_1 brand_2 brand_warm cru_listen cru_think cru_speak scrim series(1..=8)`; `R_CTL R_CARD R_PANEL R_SHEET`, `S_05` to `S_8`, `H_PILL H_SM H_CTL H_FIELD H_ROW`, `ICON_*`, `EASE`, `FAST`, `ENTER`, one `shadow_float()`; the shell's sizes `SHL_TOP SHL_RAIL SHL_RAIL_WIDE SHL_TABS SHL_PH` (W's `shell.css` 28).

- **An old name becomes an alias with the new value** (the table in DS › Tokens and migration): `T::bg_secondary()` returns `bg1()`, `T::green()` `ok()`, and so on. Every old screen takes the new colours the moment N1 joins and still compiles. `accent_dim`, `accent_hover` and the like, which have no successor, become `bg3()` as a fill and `t1()` as text, so nothing on an old screen stays indigo but focus.
- Old area sections (`ws_*`, `pcl_*`, `launch_*`, `cru_*`, `kid_*`, `factories_*`) go with the delivery that rebuilds their screen: `launch_*` in 1. `syn_*` takes the web's code colours (`codeLook`, DSJ 1520) at once.
- `tools/check.sh` gains: no `rgb(`, `rgba(` or `hsla(` outside `crates/theme`; and from 4b on, no old name anywhere.
- The kit's own theme (`widgets::init`) is set from the same tokens: focus ring `accent`, selection, scrollbar, popover.

### 6.2 Type and icons

- **Geist** and **Geist Mono**: the static files Android ships (`android/app/src/main/res/font/geist_*.ttf`), copied to `crates/theme/assets/fonts/geist/` with `V/fonts/Geist-OFL.txt`. `T::FONT` "Geist", `T::MONO` "Geist Mono"; DejaVu stays as fallback for scripts Geist lacks, Noto Emoji as today. Numerals tabular. The type styles of DS › Type as `T::type_*()` helpers.
- **Icons**: the web's `ICON_PATHS` (W 1063) is the one set. `tools/gen-icons.mjs` writes `crates/theme/assets/icons/<name>.svg` from it (stroke and caps as `.ic`), the generator Android already has as its model (`android/tools/gen-icons.mjs`), and `Ico`, an enum with one entry per name. `IconName` names used today (124) map to an `Ico` in one table; a Lucide drawing stays only where Crundi's set has none, listed there. The generator run with `--check` in `tools/check.sh` fails if the files are stale (CRLF normalised).

### 6.3 Controls, restyled in place

The function keeps its name and arguments, so no screen changes; the look becomes DS › Components. New controls get one new file each. **Retired** ones become thin calls to the control that replaces them, so nothing looks two ways, and go when their last caller's screen is rebuilt.

| DS component | In `crates/widgets` | |
| --- | --- | --- |
| Button, small button, busy | `button`, `icon_label_button`, `primary*`, `danger`, `ghost`, `sized`, `topbar_act`, `label_icon_button` | in place; `Ctl::Small`, `.busy(words)`. `success`, `outline_button`, `tone_button`, `square_button`, `toggled` retired |
| Icon button, with count | `icon_button`, `icon_toggle`; `icon_count` new | `round_button*` retired but for Cru's |
| Split button | `split_button` new (`send_button`, `stop_button` drawn by it in 2) | |
| Pill, Plan pill, Tag, Count badge, Status dot | `pill_button`, `tag`, `badge`, `count_badge`, `dot(tone, live)`; `plan_pill` new | `status_pill`, `status_badge`, `count_pill`, `quiet_pill`, `tone_pill`, `chip`, `filter_chip` retired |
| Segmented control | `segmented`, `segmented_icons` | `seg_tabs*`, `option_buttons` retired |
| Tab | `nav_tab`, `tab_with` | |
| Text field, area, hidden, number, search | `input`, `textarea`, `code_input`, `number_input`; `secret_field`, `search_field` new | every text box through `w::text_box` and `w::watch_focus` |
| Select, menu, menu item, menu at a place, submenu | `select`, `dropdown*`, `pick_menu*`, `more_menu`, `menu_at`, `menu_panel`, `menu_item` | one drawing: `menu.rs` new; the others call it. Title, one-line description, tick column, keycap, separator, danger last, closing line, `Placement::{Below, Beside, At}` |
| Question and form, leave | `ask`, `ask_buttons`, `confirm`, `modal*`, `overlay_dialog`, `dialog`; `form` new | one layer. `CrundiDS.ask`, `form`, `leave` (DSJ 2940, 3025, 2990): list of files or commits, refused, stale, "Keep editing" |
| Toast | `toast` | `V/crundi-toast.js`: 3.5 s, one at a time, takes no clicks, at the place that covers no control |
| Switch, check, option, slider | `switch`, `check`, `choice_card`, `slider` | |
| Card, Row, Setting row, list row, section head, stat, notice, empty, loading, output, key and value, crumbs, tree, meter line, view, page, two columns | `card`, `list_row`, `empty*`, `loading`, `error_state`, `meter`; new `set_row`, `lrow`, `sect`, `stat`, `notice`, `output_box`, `kv`, `crumbs`, `tree`, `view_page`, `cols` | the words from `scripts/fixtures/page-components.json` and `planning-components.json` |
| Date and time picker | `date_input`, `time_input`, plus `datetime_input` | the kit's picker goes; see 6.4 |
| Keycap, tooltip, spinner, live dot, scrollbar | `kbd`, `tip`, `spinner`, `dot`, `scrollbar` | capped, only while visible (rule 6) |
| Pacing meters, project picture, rail item, panel frame and header, jump list, crop view, connection dot, reconnect line | new `pace_meter`, `project_pic`, `rail_item`, `panel_head`, `jump_list`, `crop_view`, `conn_dot`, `reconn_line` | `rail_avatar`, `sidebar_item`, `project_icon`, `dashed_button`, `head_button`, `head_tag`, `state_badge`, `ecg_mark` retired |
| The mark | `brand_mark`, `brand_head`, `boot_mark` | the head of DS › Brand and Cru; `cru_mark` (the old wordmark) goes in 3 |

Rest: `launch_button`, `liquid_mic`, `queue_drawer`, `suggest_row`, `chat_controls`, `pin_pad` take the new colours now and their look in 2 or 3. Painted twins in `paint.rs` (`button_at`, `check_at`, …) are changed with their live control, in the same commit.

**States, every control**: rest, hover (mouse only), pressed (.98 on buttons, `bg3` elsewhere), keyboard focus (the 2 px ring 2 away, only after a key), on or selected, open, disabled at 40%, busy, invalid. A pointer never leaves a ring.

**Keys**: Enter and Space press; arrows move in a segmented control, tabs, menu and tree; Esc closes the top layer only; Tab stays inside a dialog; focus goes back to what opened it. A menu opened by the pointer shows no ring until an arrow is pressed (F165).

### 6.4 The date and time picker (`CrundiDS.when`, DSJ 3621 to 3926; `redesign-7c.md` 1.4)

`w::when(id, WhenKind::{Date, Time, DateTime}, value, WhenOpts { min, max, optional }, on_change)`, values as text (`YYYY-MM-DD`, `HH:MM`, `YYYY-MM-DDTHH:MM`). The pure part (`core/src/when.rs`: text, value, typed, grid, clamp) is held by `scripts/fixtures/when.json`, the fixture the web and Android pass. `date_input` and `time_input` keep their signatures over it, so Schedule and Send later take it without a change.

### 6.5 The gallery

`crundi --gallery` (debug and test builds; the driver's `ui gallery <section>`): every control in every state, in DS › Components' order and with the words of `/dev/style` (`src/style-page.js`), so the two are laid side by side. It has no clock: a live dot and a spinner are drawn in one section of their own.

### 6.6 N1's rounds

1. **Tokens, aliases, Geist, icons.** Joins at once, so nobody builds longer on old colours.
2. **Buttons, fields, menus, dialogs, form, toast, segmented, switch, check, tags, cards, rows; when.**
3. **The shell's controls** (the last but one row of 6.3), then the page parts and the gallery's rest.

### 6.7 Round 12 (Native, 25 Dec): one set of controls, the theme's names

1. **The screens' copies into crundi-widgets.** New in the set: `btn` (any look, any size), `face_button` (a face the caller draws), `small_face` / `Face` (Git's, with a tint for Mindmap), `ico_button_tint`, `icon_button_busy`, `ico_toggle`, `canvas_tool`, `mono_link`, `tag_link`, `row_tagged` and `pressable`; `tab_with` lights under the pointer. No `Button::new` outside the set but kanban's two (PC builder 1's). Copies that stay say why in a line: the kid lock, the start pill's ×, Notes' caret menu, Git's branch list, Cru's work head, the file tabs, Thinking's head.
2. **Dead code out**: every widgets function nobody calls, push to talk's `begin_capture`, the sidebar's ease, `show_list`, `Api::put` and `request`, 255 theme tokens, `LUCIDE_KEPT`, the mic's `Liquid`, the wake steps' eprintln.
3. **The old names to the new ones** (`tools/old-names.py`, 764 uses; a branch written before it runs it before its join). `check.sh --names` stops at the areas' tokens.
4. **Idle**: a widget's height report bumps only on a change; the icon dialog redraws for its own project alone; the secrets' look runs only while a grant can run out.

Left for the next round, shared by crate (the Director's): the literals that equal a token or repeat (item 4) and `check.sh`'s gate on raw `px()` and colours (item 5).

## 7. P1a and P2a, the running cards

As the Director briefed them, on their files above. What the spec adds:

- **P2a, audit (8ae9afae).** A listener that calls code which reads or updates its own view must defer. Look at every `w::modal`, `w::form` and `w::ask` caller; the list (`grep -rn "w::modal\|w::ask" crates`): `planning/src/{media,schedule/mod,kanban/ask,factories/dlg,mindmap/mod}.rs`, `operations/src/{vault,info,homepool,skills/common,services}.rs`, `chat/src/composer/{mode,secrets}.rs`, `desktop/src/{updater,ctx}.rs`. Better once than thirty times: N1's one dialog layer runs every answer in `cx.defer`; P2a tells N which case needs it and does not patch the callers.
- **P2a, network change.** The check to match is `LiveDropRaceTest` (`docs/build/android-live-race.md`) and `netChanged` (W 8516): a change opens a new socket at once, at most once a second, and a drop heard while the first is connecting is not lost.
- **P1a, 93a92872 in `panels.rs`.** Key `_global`; 10 min for the Widgets tab and a pane of its own, 30 s elsewhere; at most 5 pages; the host's own idle end is never shorter. Two settings and the warm browser switch (off) go in the client's `client.json` and are shown in today's Settings › Desktop app rows through `register_settings_part`, not by editing `settings.rs`.
- **P1a, aeefa9cb.** Never a silent fall back: a tab whose network could not be applied says so in the page's place, with Try again.
- A plain refusal of the server for the factory editor (fe2e4a70) is shown whole: checked by P2 with one line in `test/planning/factories.mjs`; no code expected.

**P2a is in (767af398).** What the later parts take from it: `core/src/netwatch.rs`, `Live::offline()` and `Event::Network{offline}` for the reconnect line (P2b). For N1's one dialog layer: an answer runs in `cx.defer`, and an `ask` that replaces an open one must not run the old one's callback inside the caller (`widgets/ask.rs` 124, met by `shell/src/local_ui.rs` 75 and 83). Five listeners that update or read their own view (`planning/src/media.rs` 315; `operations/src/info.rs` 638, 737, 753, 822) are repaired with P2b's round 0.

**P1a's browser cards are in (e87db1f4).** Rulings: a site's own HTTP sign-in shows the site's 401 page, as in the earlier Electron client (Chrome's prompt was never visible in a windowless page); `cef-dll-sys` stays as `Cargo.lock` holds it until the GPU work moves CEF to 156.0.35. Still to prove: the pinch end to end, and a homepool network with a real homepool (UAT).

**The pure modules against the web** (`redesign-8-2-ports.md`, Web chat, 23 Dec). Whoever builds on one reads its rows there first. Rulings: the two faults of `usage_chart.rs` (day labels where clocks move at midnight; the read-out lists only the layers that are drawn) are Android developer 2's now. One rule for a project's dot: `project::facts`; P2b moves `shell/projects.rs` to it, delivery 3 `desktop/cru.rs`, then `head.rs`'s goes. `fit` is not called before the first layout. "Working" stays on a phone-wide chat, as in the port and on Android; the long title starts at 560.

## 8. P2b: the shell's frame

Web to match: W 540 to 625 (markup), 2652 to 3010 (top bar and its fit), 3104 to 3372 (rail, menus), 8604 to 8838 (tabs, More), 10100 to 10226 (jump), `shell.css` 28 to 222. DS › Layout › Desktop shell, Components, Usage pacing, Brand and Cru.

The client's smallest window is 800 × 500, so the phone's shell never applies; there is no strip and no bottom bar.

### 8.1 Top bar (`top.rs`), left to right

| Piece | States | Does | Web |
| --- | --- | --- | --- |
| **The mark** (56 column over the rail) | rest; hover, press; Cru open `bg3`; Cru floating a 1 px `cru_listen` ring; unread a sky dot, its count in the tooltip | Opens Cru: the web's "Talk to Cru". Today's CruButton at the right goes, with its hover-open kept here (owner, phase 5 O6). A collaborator's mark is the logo and does nothing | W 541, 2711 |
| **`crundi / Project ▾`** | name cut last; no project "No project"; a new inbox message's first line in its place for 3.5 s, once | The switcher (8.3) | W 543, 2763, 3239 |
| **Jump search** "Jump to a panel, card or chat", keycaps Ctrl K | gone under 1180 | 8.4 | W 546 |
| Spare room | | Drags the window; a double click maximises | |
| **Widget chips** (the "chips" item) | folded to "Widgets n" with a dot when they do not fit | P1b draws them; P2b gives the slot its width | W 2841 |
| **Push**, **Ask to merge** (collaborator) | busy | as today | W 8281 |
| **Telegram offline** | only while set up and not connected | | W 2816 |
| **Things waiting on you** | only while over 0 | the "approvals" item, P1b | W 8097 |
| **Meters** | 8.2 | opens the usage history | W 1493 |
| **Connection** | "Connected", "Reconnecting", "Offline"; the dot never pulses | its popover (`conn_pop.rs`), the web's two lines: "Connected to <host>" (Reconnecting to, Not connected to) and Telegram's state, which a collaborator does not see | W 2787, 2800 |
| **Window buttons** | close has a `bad` hover | | W 558 |

The old "updated … ago" pill, the bar-wide usage fills and the always-shown bell go (`redesign-2.md` 3.1, Q7). **Fold by fit** (W 2886 to 2940, one rule for the web and Android): the steps `shl-top--f1` to `f6` in the web's order; the name is the last to give way. Pure function `fit(widths, room) -> step` with tests.

**Reconnect line** at the bar's foot: DS › Reconnect line. `Conn` keeps its timings (1.2 s, 9 s) and gains "This device is offline" from P2a's network signal. The sweep runs only while reconnecting.

### 8.2 Meters (DS › Usage pacing)

`core/src/pace.rs`: the rules of `redesign-2.md` 2.7 in one pure function, held by `scripts/fixtures/usage-pace.json`. "5 hours", then "Week", the week's reset, the pace word, "last known" when stale; "Usage unavailable" when there was never a sample. The tooltip is the sentence (`paceSentence`, DSJ 808). A collaborator has one, "Access" (W 1558). Redrawn when a sample arrives, never by a clock: the 30 s timer of `Usage` goes. The model compares before it notifies.

### 8.3 Rail and project menu (`rail.rs`, `project_menu.rs`)

- **Rail**: a picture or two letters per project (the one letter rule, W 3047), its dot (W 3126), dashed "Add project"; at the foot App settings, the names toggle, Inbox with its count. The tooltip is the whole line (W 3133): "Atlas · 2 of 3 services running · Has scheduled tasks · Factory sprint: needs you".
- **Names shown**: 240 wide, rows with the marks as still icons: schedule, factory (`warn` when it needs you), services "2/3". The heartbeat's sweep goes. Under 1024 the list lies over the workbench and closes after a choice (F224). Today's saved fold (open or folded) is carried over.
- **Menu**: right-click on an item (beside it), and `Project ▾`: the switcher's rows with a tick, then Icon…, Remove project… (as today's rights; asks "Remove Atlas? Its files stay where they are."), Add project. The hover × goes: Remove is in the menu.
- Drag to reorder as today, on the rail and in the list, a 2 px `t1` line.

### 8.4 Jump list (`jump.rs`, DS › Jump list)

Ctrl K anywhere, also in a text box, but not while a dialog is open, a page in the drawer has the keys, or a terminal's own screen has them: there Ctrl K is the shell's, as on the web (Director, 23 Dec; the terminal panel's input box is a text box, so it opens there). Groups, order, matching and words of `redesign-2.md` 3.9: Panels, Chats, Cards (fetched once when it opens), Projects, Tabs; at most 8 a group, then "Show 12 more"; empty: the last five places, then open panels; "Nothing matches “foo”". Up, Down, Enter, Esc. The recent five are kept in `session.json`. Filtering is a pure function in `core`.

### 8.5 Tabs (`tabs.rs`, `registry.rs`)

`TABS` gains a group. Project: Workbench, "+", Git, Files, Kanban, Notes, Mindmap, Media, Widgets, Factories, Schedule; a divider and "This server": Services, Docker, Homepool, Workers, Browsers, Info, Secrets, Settings; at the far right Browser (the drawer). The icons are the web's. **"Workers" is listed only once an area draws it (4b), and "Panels" keeps its word until the rename (3)**, so no tab leads nowhere. Marks: `register_tab_badge` as today, a mono count or the `ok` dot.

They no longer scroll sideways: machine tools fold into **More** first, from the right, then project tools; Workbench, "+" and the active tab never (W 8710 to 8838). Widths are measured when a label, mark or the window changes. Today's keys stay.

### 8.6 Body and drawer

`views.rs` keeps the row Shell → tab, drawer, layers. The drawer's splitter: 6 on `bg0`, an accent line while hovered or dragged. The drawer's own bar is 4b.

### 8.7 Mini out

`chat/src/mini/**` and `test/chat-mini.mjs` deleted; `mini::` in `chat/src/{lib,pane}.rs`; `shell/src/spots.rs` and every `spots::` call (`views.rs`, `signin.rs`, `composer/mod.rs`, `log/activity.rs`); `mini_on` in `shell/src/local.rs`; "Show Mini" in `settings.rs` (98, 147, 1240 to 1254, 1965, 2072, 2114); the `mini-*` actions; its tokens. `brand_mark` stays: Mini only borrowed it. The queue, waiting chats and usage events Mini acted out all have their own place (`redesign-5.md` 3.12). A setting stored by an older version is ignored, never an error.

## 9. N2: panels

Web to match: W 5362 to 5760 (one header, "…", pin, full screen), 4270 to 4830 (grid, empty leaf), 6731 to 7160 (layout), 6893 to 6918 ("+" menu), `ds.css` 577 to 608, `shell.css` 277 to 315, 347, 460. DS › Panels.

- **Frame**: DS › Panel header and frame; 8 between panels and around them. Today's leaf inset and gutter of 7 go; the drag area of a gutter stays at least 8.
- **Header** (`w::panel_head`), one for every kind: icon (the handle), title, kind, state, the kind's own buttons, "…", pin, full screen, close. The table of `redesign-2.md` 3.6 says each kind's words. Kept: click a chat's or terminal's title to rename; a drag from the icon or the empty part; double click maximises; "Sure?" for 3 s.
- **`KindHead` and `HeadExtra`**, additive so every area compiles: `.kind("Terminal")`, `.more(|key, cx| rows)`. `HeadTag::plan` draws the plan pill, `collaborator` and `factory` move into the kind's word ("Chat, Aisha", "Director"), `chat()` goes. `HeadInfo.state` maps to the web's words (W 5933, `redesign-2.md` Q12): Working, Needs input, Waiting, Idle, Exited, Starting.
- **Text size**: one "Aa" button with a menu (A−, the size, A+, Reset) in place of A- ↺ A+.
- **"…"** on every panel, in the web's one order: what folded, then Split right, Split down, Move left, Move right, Rename, the kind's rows. The hovered split buttons in the corner stay for an empty pane only, as on the web.
- **Folds** by the panel's width: DS › Panels, 520 and 360 for all, and the chat's 591, 531, 496, 439. The order is the web's; the old narrow row of tools under the header goes.
- **Full screen**: on `bg0`, "Leave full screen", close hidden, a chat's column centred at 820. Esc leaves it only when nothing else used the key (F307): menus, dialogs, rename, a terminal and the slash list come first.
- **Empty pane** and **no project**: `redesign-2.md` 3.12. with no project chosen the client goes where the web goes: Info, with only the server's tabs (picture `no-project`; Director, 23 Dec). "Select a project to open the workbench", "Or add a new project" with Add project stay for a workbench that is asked for all the same.
- **"+" menu**: W 6893; "Share the width out again" for "Fit to screen", Layout as a submenu. "Panel" says "Widget" from delivery 3.
- **Launcher**: the web's layout with the shared buttons (`shell.css` 460): Empty shell, Chat, Terminal, with **no Skip permissions halves** (the owner removed them on 15 Dec, `redesign-3.md` 3.12; corrected 23 Dec, D7); "Last used for this project" stays. Still: no drift, no caret. Runs on: delivery 2.

### 9.1 Added to P2b on 23 Dec (D8, `redesign-8-2.md` 7.6)

The PC client tells the server that somebody is there (the web's `reportPresence`): new `shell/src/presence.rs`, no look, sent on the person's own input and never by a timer that runs while he is away.

### 9.2 Added to N2 on 24 Dec

- `redesign-8-windows.md` section 1.
- `Workbench::full(&self) -> Option<&str>`, so Git's poll rests while another panel is full screen (`git/poll.rs` `on_screen` asks it).
- The launcher redraws about 18 times a second while a terminal cannot start (seen by PC builder 1, node-pty missing): the busy look is still, or ends.

### 9.3 The web's own faults (owner, 24 Dec: "yes fix the web faults in this run too")

Changes "Out of scope" of the change request: the faults found in the web while building this phase are fixed in this run, on Android too where it has the same one (the clients match in one release). Only the listed todos; nothing else of the web or Android is touched.

| Card | Who |
| --- | --- |
| a3b5ec5fe57f00f9 widgets, Cru, saved file names; ce9f48c1f618d82e chat; 5825c40882115766 factory editor; of f5b0fe2a072d5a8f the factory's points | Web chat and server |
| Of f5b0fe2a072d5a8f Git, file windows, Kanban; 3687a22d7fc69ab5 Services; ae11c69456db0b57 and b7ece24b0b056f69 Notes, Mindmap, Schedule; 702d26609482bf1b words | Web shell |
| 2c1d065ee9847314 small faults and the alias (24 Dec, seen in 4b's pictures); "Locked since 14:02" (4b's B5) on the web | Web shell |
| The Android lines of all of them | Android developer 1, after delivery 4b's pictures |

Then: `npm run check`, the Android tests, the web pictures that changed taken again for the pairs, UAT of these cards with the next delivery's.

## 10. P1b: around the tabs

| Screen | States | Web to match | DS |
| --- | --- | --- | --- |
| **Start-up** | nothing said; "Starting your workbench" from 1.5 s; "The server is taking a while to answer" from 6 s; from 12 s still, with Try again | W 2603, `V/crundi-signin.js` | Around the tabs |
| **Server choice**, **sign-in** (password and code, Google, GitHub, Telegram, in the browser, collaborator), **first run**, **restore** | idle, busy, wrong, slow, unreachable, waiting for a provider, enrolling an authenticator | `V/crundi-signin.js`, `around.css` | the same |
| **This PC's server**: status and log, setup wizard | starting, running, stopped, failed; each step, Skip | none (PC only): the column of 360, `ds-pre` for the log, one primary button | the same |
| **Too old for the server** | covers everything | `V/crundi-notices.js` 36 | the same |
| **New app version** | available, downloading, ready, failed | the notice of `V/crundi-notices.js` 25; today's updater states and words stay | Notice |
| **Add project** | alias, folder, name; single mode a folder; not there: "Make this folder?"; a name with a path refused | W 8553 to 8583 | Question and form |
| **Things waiting on you** | the button; the list; empty closes it; deciding | W 8087 to 8280, `shell.css` 148 | |
| **What's new** | steps, dots, a live page | W 2573, `V/crundi-whatsnew.js`, `whatsnew.css` | Around the tabs |
| **Icon…** (`icon_dlg.rs`) | Your own, Found in …, Letters; picking, crop, saving, failed; server without `project-icon-own`: unavailable, saying so | W 3374 to 3517, `shell.css` 441, `PUT /api/project-icon/own` | Project icon, Crop view |
| **Usage history** (`usage_dlg.rs`) | loading, a sample, last known, unavailable with Retry; Day, Week, Month; metric; hover read-out; Opus and Sonnet; voice spend; a collaborator's Access | W 1615 to 1742, 2204 to 2571, `info.css` `inf-uc`, `/api/usage/history` | The usage chart |
| **Widget chips** and their fold | | W 2841 to 2893, `widgets.css` `wf-chip` | Slot frames |
| **Toasts** | the words of every caller stay | `V/crundi-toast.js` | Toast |

- **The chart draws in once** (4f11a166): the lines from left to right in 600 ms when it opens or its range changes, never on a refresh, not under reduced motion. A task that runs 600 ms, capped by `with_max_fps`, then ends: afterwards the chart is a cached leaf that draws nothing.
- **The crop** follows `CrundiDS.crop` (DSJ 986): untouched pictures are sent as they are. SVG and ICO are accepted; what the client cannot decode is sent whole and the server's reason shown.
- Questions at start-up come one after the other (W 2650).
- The Docker, homepool and other tabs' dialogs change only through the shared layer.

**Server changes: none.** Every endpoint is there. The client reads one new server capability in delivery 1, `project-icon-own`, and declares one of its own to the server, `browser-wheel` (`src/browser-scroll.js` 38; P1a). A missing server capability: the action is unavailable with "This server does not support this yet. Update the server to use it." `MIN_SERVER` and `MIN_CLIENT` do not move. What's new: the owner's release, not a run's.

## 11. Checks

### 11.1 Tests

Headless with GPUI's `TestAppContext`, or pure; run on the PC with `tools/pc-build.sh test -p <crate>`. A fixture from `scripts/fixtures/` is read through one helper in `core` that normalises CRLF, so Windows passes too.

| Part | Unit | End to end (`test/*.mjs`, under Xvfb on the PC, against `tools/stub-server.sh` where a chat starts) |
| --- | --- | --- |
| N1 | tokens equal W's `:root` (read from the file); old names equal their successor; contrast of `t2` on `bg2`; `when.json`; menu keys, one Esc one layer, focus back; form refused and stale; toast one at a time; the icon check | `gallery.mjs`: every section drawn, and at rest no frame is drawn after it settles |
| P1a | proxy answer decided; page cap and grace with a fake clock; key `_global` | `desktop/drawer.mjs`: paste four ways, copy, touch, wheel (its handler and the `browser-wheel` capability); `desktop/hostproc.mjs`; `operations/panels.mjs` |
| P2a | queue keyed by uuid; network change race; resume state machine | `chat-composer.mjs`, `reconnect.mjs`, `operations/extras.mjs` (click and Enter, single and multi), `operations/settings.mjs` (the worker part opens) |
| N2 | fold by width; "…" rows and order; state words; Esc order | `workbench.mjs`: move, pin, full, split, rename, Sure?, presets |
| P2b | `usage-pace.json`; `fit`; tab fold keeps the active tab; letters; jump filter; dot of a project | `shell.mjs`: every piece of 8, jump by keyboard, project menu, More; a still shell draws nothing |
| P1b | crop maths; chart paths and draw-in ends; add project rules; sign-in words by state | `around.mjs`: each row of 10; `toast.mjs`; `electron/{local,updates}.mjs` |

`rendered("…")` counters stay on every new view; "draws nothing" means no counter moves in 3 s of a still screen. That is a correctness check of rule 2, not a measurement. Nobody runs a suite that passed on the same code: the handoff names the commit. The whole workspace, `tools/check.sh` and the suites of shell, workbench, desktop and operations run once on the delivery's final tree. `npm run check` only if a file outside `native-v2/` changed (this document alone does not count).

### 11.2 Screens to photograph beside the web, at the same size

1440 × 900, and those marked * at 1024 × 700 as well. The web from the same server in Chrome with a window of the same inner size; native by the driver's snapshot. The same project, chats and usage on both (the stub server's seed). Kept in `native-v2/screens/redesign-8/1/<name>-{native,web}.png`; the old pictures of these screens are replaced, not kept beside them.

1 gallery against `/dev/style`, section by section · 2 workbench with a chat, a terminal and a Git panel* · 3 top bar: ahead of pace, stale, Telegram offline, things waiting, two chips* · 4 reconnecting, back, offline · 5 connection popover · 6 rail · 7 rail with names* · 8 project menu from the rail; the switcher · 9 tabs with More open* · 10 jump: empty, results, nothing found · 11 panel "…" and Text size; a panel under 520, under 360, a chat under 439 · 12 "Sure?", a renamed title, a pinned and a focused panel · 13 full screen, a chat and a terminal · 14 empty pane, no project, launcher, "+" with Layout open · 15 Icon…: found, letters, crop, unsupported · 16 usage history: day, week, unavailable · 17 things waiting, open · 18 Add project, and "Make this folder?" · 19 a question, a form refused, a toast of each kind · 20 date picker, time picker · 21 start-up slow, sign-in, wrong password, waiting for a provider, first run, restore · 22 this PC's server: running, failed, a wizard step *(no web twin: against DS)* · 23 too old, new version · 24 What's new · 25 one old-look screen of each area (Kanban, Factories, Git, Settings, Cru, drawer): nothing broken, unreadable or still indigo.

### 11.3 "Done when", delivery 1

| Run's line | How it is checked here |
| --- | --- |
| Every todo and card of the delivery passes | 2.1 to 2.5's rows marked 1: UAT ticks each with its test or its try |
| Matches the web screen for screen | 11.2's pairs, by UAT; a difference is a finding |
| No PC feature discontinued | Section 4 walked by UAT on the PC; removed on purpose, each with its decision: Mini, the updated pill, the hover × |
| Nothing drawn while idle | Review: every `spawn` with a timer, `with_animation`, `request_animation_frame` in the diff has an end or a visible live state; the still-screen checks above |
| Tests on the PC and CI on three systems | 11.1; CI by O3 |
| UAT green, then the owner's try | On his PC, from the delivery's build |

Windows: the spinners (69a19e4d) and the delivery's other Windows items are checked by CI's Windows job and, on CI's Windows build, in the VM through `tools/pc-win.sh` (0.1, O4): one visit for everything, late in the delivery.

## 12. Build order and builds

### 12.1 One build at a time

**Nobody does large builds on their own (owner, 23 Dec).** Everyday turns are `check -p` and `test -p` of your own crates. The whole client at most once a step, when your work is ready to try (`CRUNDI_FULL="why"`). `--workspace` and `--release` only by the Director or UAT, once, on the joined tree. `tools/pc-build.sh` refuses the rest.

The PC has one build lock. Write first, `tools/build.sh check -p <crate>` through `pc-build.sh` for errors, a full client only to try it. `cargo check` is the cheap turn; hand the lock back between turns. No suite with CEF runs beside a build.

| Turn | Has the lock | Meanwhile |
| --- | --- | --- |
| 1 | **N1 round 1** (theme: it rebuilds every crate, so it goes first and once) | P1a and P2a write their fixes |
| 2 | **P2a**: `core`, `chat`, then the client once; its suites | N1 round 2 written; P1a writes |
| 3 | **P1a**: `browser-host`, `webview`, then the drawer suites | N1 checks in the gaps |
| 4 | **N1 round 2**, then **round 3** (`-p crundi-widgets`, the gallery, one client) | P2b round 0 written on P2a's joined tree; P1a writes 93a92872 |
| 5 | **P2b round 0**, small, joins alone | N2 writes; P1a's 93a92872 waits its turn, next |
| 6 | **P1a** 93a92872 | N2, P2b and P1b write |
| 7 | **P2b**, **N2**, **P1b** in turn, a crate each: `shell`, `workbench`, `shell` and `operations` | the two others write or take pictures of the web |
| 8 | The delivery's tree: whole build, all tests, the suites once | review reads the code from turn 7 on |
| 9 | UAT's fixes, one build for all of them | |

Joins: N1 1 → P2a → P1a → N1 2 and 3 → P2b 0 → the rest. N1's rounds 1 and 2 change every screen's look, so each joiner after them looks at his own screens once.

### 12.2 Builds

From `~/.cache/crundi-native-logs/builds.tsv` on the PC (`tools/pc-build.sh` writes it). Builders put their lines in the handoff; the Director adds them here (two parallel branches met in this table on 24 Dec).

| When (PC) | HEAD | What | -j | Time | Peak | Least free | Exit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 23 Dec 22:48 | 590f5737 | client | 4 | 211 s | 2.5 GB | 8.3 GB | 0 |
| 23 Dec 22:49 | 590f5737 | `-p crundi-browser-host` | 4 | 30 s | 0.7 GB | 10.5 GB | 0 |
| 23 Dec 22:51 | 590f5737 | `test --workspace --no-run` | 4 | 137 s | 2.2 GB | 8.9 GB | 0 |
| 23 Dec, P2a | 247e5393 | `check -p crundi-core -p crundi-chat --tests` | 6 | 45 s | 1.1 GB | over 8 GB | 0 |
| 23 Dec, P2a | 69749b01 | `test -p crundi-core` | 6 | 24 s | 0.8 GB | over 8 GB | 0 |
| 23 Dec, P2a | 8d1b784e | client | 6 | 94 s | 1.5 GB | over 8 GB | 0 |
| 23 Dec, P2a | 06486e11 | `test -p crundi-core -p crundi-chat` | 6 | 83 s | 2.2 GB | 8.1 GB | 0 |
| 23 Dec, P2a | 06486e11 | `test -p crundi-operations settings::` | 6 | 64 s | 1.5 GB | over 8 GB | 0 |
| 23 Dec 23:12, P1a | e87db1f4 | client | 6 | 86 s | 2.0 GB | 8.5 GB | 0 |
| 23 Dec, P1a | e87db1f4 | check of `browser-link`, `webview`, `desktop` | 6 | 69 s | 1.5 GB | over 8 GB | 0 |
| 23 Dec, P1a | e87db1f4 | test of the three | 6 | 51 s | 1.9 GB | over 8 GB | 0 |
| 23 Dec, P1a | e87db1f4 | `-p crundi-browser-host`, eight times | 6 | 3 to 6 s | 0.2 GB | over 8 GB | 0 |
| 23 Dec 23:54, P2b r0 | ccbb40f7+ | `check -p shell chat operations workbench planning --tests` (errors) | 6 | 53 s | 2.0 GB | 8.4 GB | 101 |
| 23 Dec 23:55, P2b r0 | ccbb40f7+ | the same, fixed | 6 | 33 s | 0.7 GB | 9.8 GB | 0 |
| 23 Dec 23:57, P2b r0 | ccbb40f7+ | client | 6 | 73 s | 2.0 GB | 8.6 GB | 0 |
| 24 Dec 00:09, P2b r0 | ccbb40f7+ | `test -p shell chat operations planning` | 6 | 70 s | 1.9 GB | 7.5 GB | 0 |
| 24 Dec 02:32, N2 | 0f9c579e+ | `test -p crundi-shell --test gpui_patch` (patch i; 9 tries to make it fail without the fix, then pass) | 6 | 40 to 59 s | 1.6 GB | 8.0 GB | 0 |
| 24 Dec 03:06, N2 | 5478b7c5+ | `test -p crundi-workbench`, `test -p crundi-core mosaic` | 6 | 58 s, 16 s | 1.4 GB | 7.3 GB | 0 |
| 24 Dec 03:22 to 04:26, N2 | ee5a07d6 to e43f300f+ | client, five times (header; workbench.mjs fixes; wb-layout; picture fixes twice) | 6 | 70 to 90 s | 2.2 GB | 5.8 GB | 0 |
| 24 Dec 04:20, N2 | e43f300f+ | `test -p crundi-workbench` | 6 | 40 s | 1.5 GB | 7.3 GB | 0 |
| 24 Dec 04:43, P1b-3 | 337a272b+ | `check -p operations -p desktop` | 6 | 55 s | 0.7 GB | 8.6 GB | 0 |
| 24 Dec 04:46 to 06:01, P1b-3 | 337a272b+ | client, nine times | 6 | 52 to 117 s | 1.4 to 2.2 GB | 6.2 to 7.9 GB | 0 |
| 24 Dec 05:05, P1b-3 | 337a272b | `-p crundi-browser-host` (the shared one was stale: "unknown variant Mode") | 6 | 248 s | 0.8 GB | 8.8 GB | 0 |
| 24 Dec 05:14, P1b-3 | 337a272b+ | `test -p operations panels:: extras::` | 6 | 77 s | 1.4 GB | 7.8 GB | 0 |
| 24 Dec 05:22 to 06:10, P1b-3 | 337a272b+, cbe68195+ | `check -p operations` / `-p shell`, five times (two with errors) | 6 | 28 to 55 s | 0.7 GB | 8.3 to 8.5 GB | 0 |
| 24 Dec 06:14, P1b-3 | cbe68195+ | client, Icon… | 6 | 91 s | 1.8 GB | 7.0 GB | 0 |
| 24 Dec 06:17, P1b-3 | cbe68195+ | `test -p core -- usage_` | 6 | 17 s | 0.9 GB | 7.9 GB | 0 |
| 24 Dec 06:19 to 06:31, P1b-3 | cbe68195+ | `check -p shell` / `-p operations`, four times (one with errors) | 6 | 11 to 34 s | 0.7 GB | 7.6 to 8.5 GB | 0 |
| 24 Dec 06:24 and 06:32, P1b-3 | cbe68195+ | client, usage history | 6 | 93 s, 79 s | 2.0 GB, 2.2 GB | 7.0 GB, 5.8 GB | 0 |
| 24 Dec 07:03, P1b-3 | cbe68195+ | `test -p core -p widgets -p shell -p operations` (did not compile) | 6 | 63 s | 1.4 GB | 6.6 GB | 0 |
| 24 Dec 07:07, P1b-3 | cbe68195+ | the same (core: 4 fixture checks fail, as on 337a272b) | 6 | 95 s | 1.4 GB | 6.7 GB | 0 |
| 24 Dec 07:11, P1b-3 | cbe68195+ | client, Icon… and usage history and the switcher's press | 6 | 106 s | 1.5 GB | 6.6 GB | 0 |
| 24 Dec 07:25, P1b-3 | cbe68195+ | `-p crundi-browser-host` (the shared one was another tree's again: What's new's page crashed) | 6 | 9 s | 0.2 GB | 8.3 GB | 0 |
| 24 Dec 07:32 to 07:39, P2d | 807309e6+ | `check` of core, shell, chat, planning, workspace (the last with `--tests`), three times | 6 | 38 to 52 s | 0.7 to 0.9 GB | 7.9 to 8.1 GB | 0 |
| 24 Dec 07:45, P2d | 807309e6+ | `test -p core -p shell -p chat -p planning -p workspace` (core: the same 4 fixture checks) | 6 | 135 s | 1.8 GB | 6.1 GB | 0 |
| 24 Dec 07:49, P2d | 807309e6+ | client | 6 | 119 s | 1.8 GB | 6.2 GB | 0 |
| 24 Dec 06:40 to 07:00, P1k (Android 2) | d7a3d8c1+ | client, twice (the worker key by env; the browser-suite fixes) | 6 | 102 s, 63 s | 2.1 GB | 6.3 GB | 0 |
| 24 Dec 07:13 to 07:28, P1k | d7a3d8c1+ | `check` and `test -p crundi-desktop`, six times (three refused by the compiler) | 6 | 32 to 93 s | 1.6 GB | 7.0 GB | 0 (3 × 101) |
| 24 Dec 07:31 to 08:12, P1k | d7a3d8c1+ | client, twice (the Browsers tab, the panels, the BD rows; a bisect) | 6 | 100 s, 98 s | 2.1 GB | 6.1 GB | 0 |
| 24 Dec, P1k | d7a3d8c1+ | `-p crundi-browser-host`, twice | 6 | 6 s | 0.2 GB | 8.9 GB | 0 |
| 24 Dec 07:21, P1k | d7a3d8c1+ | `worker/`: `cargo test --no-default-features --test basics` (the tray needs GTK headers the PC lacks) | 6 | 25 s | 0.7 GB | over 8 GB | 0 |
| 24 Dec 08:29 to 09:12, P1d/P2d r6 (PC builder 2) | d95ac6a6+ to 87a8af1d+ | `check` of workbench, core, widgets, operations, planning, workspace, eleven times (four refused by the compiler) | 6 | 4 to 52 s | 0.8 GB | 7.3 GB | 0 (4 × 101) |
| 24 Dec 09:14 to 09:34, P1d/P2d r6 | 87a8af1d+ to 75cc6822+ | `test` of core, workbench, workspace, shell, widgets, chat, operations, seven times (gpui's `test` macro by a glob import; one stale count) | 6 | 51 to 87 s | 2.0 GB | 6.0 GB | 0 (5 × 101) |
| 24 Dec 09:39 to 11:07, P1d/P2d r6 | 648a8839 to 8fa57363+ | client, seven times (the round; the pull's Close; the reconnect; two merges; the shared binary taken back; the terminal box) | 6 | 92 to 125 s | 2.1 GB | 6.1 GB | 0 |
| 24 Dec 10:11 to 10:28, P1d/P2d r6 | 648a8839, 7cbf15fd | `test` of workbench; planning, workbench, shell; operations, three times (two settings tests failing on the joined head) | 6 | 41 to 109 s | 1.8 GB | 6.8 GB | 0 (3 × 101) |
| 24 Dec 09:13 to 09:29, N4 | 7cf97bb2+ | `check -p crundi-chat`, three times (the rows) | 6 | 27 to 37 s | 0.7 GB | 7.3 GB | 0 |
| 24 Dec 09:36 and 09:40, N4 | 7cf97bb2+ | `test -p crundi-widgets ask:: modal:: pop:: chat_rows` (one expectation wrong), then `ask::` | 6 | 57 s, 43 s | 1.6 GB | 6.3 GB | 0 |
| 24 Dec 09:45, N4 | 7cf97bb2+ | `test -p crundi-core -p crundi-chat` | 6 | 79 s | 1.5 GB | 6.1 GB | 0 |
| 24 Dec 10:04 to 10:17, N4 | c646f23d+ | `check -p crundi-chat`, six times (the header; four with errors) | 6 | 28 to 37 s | 0.7 GB | 7.7 to 8.2 GB | 0 (4 × 101) |
| 24 Dec 10:22 to 10:38, N4 | c646f23d+ | `test -p crundi-widgets ask:: menu:: pop:: modal::`, four times (three did not compile) | 6 | 53 to 63 s | 1.4 GB | 6.8 GB | 0 (3 × 101) |
| 24 Dec 10:44 and 10:50, N4 | 47cf5a14 (merged with the run's 8fdaf446) | `check -p crundi-chat -p crundi-workbench`; `test` of chat, workbench, widgets | 6 | 33 s, 73 s | 1.5 GB | 6.8 GB | 0 |
| 24 Dec 10:59, N4 | 47cf5a14+ | `test -p crundi-core chat::` | 6 | 22 s | 0.7 GB | 7.7 GB | 0 |
| 24 Dec 11:05 to 11:28, N4 | 47cf5a14+ | client, four times (one refused: planning's `Ask` literals; the Settings slot fix; the popover's place) | 6 | 58 to 135 s | 1.8 GB | 6.3 to 7.5 GB | 0 (1 × 101) |
| 24 Dec 12:30 to 13:51, N4 | bd9d66ad to 52024376+ | client, four times (the count's open look; again, the shared binary having been another tree's; the column centred; the transcript sheet). Waited 30 min for 8 GB first (four builders queued, the owner's work at 4.6 to 7 GB free) | 6 | 127 to 164 s | 2.3 GB | 5.9 to 6.9 GB | 0 |
| 24 Dec 12:46 and 13:45, N4 | bd9d66ad+, 52024376+ | `test -p crundi-chat -p crundi-workbench`; `test -p crundi-core agents::` | 6 | 83 s, 9 s | 1.5 GB | 6.7 GB | 0 |
| 24 Dec 14:05 to 14:24, N5 | 01038cd6, 01038cd6+ | `check` of chat, workbench, planning, workspace; `check -p crundi-chat` | 6 | 69 s, 47 s | 0.7 GB | 9.0 GB | 0 |
| 24 Dec 14:30, N5 | 01038cd6+ | client (A1, the log's cards) | 6 | 164 s | 2.0 GB | 7.7 GB | 0 |
| 24 Dec 14:40 and 14:50, N5 | 74c7665a+ | `check` of chat, workspace, workbench, planning, twice (A2 to A6) | 6 | 62 s, 62 s | 0.7 GB | 8.2 GB | 0 |
| 24 Dec 14:56, N5 | 74c7665a+ | `test --lib` of core, chat, workspace, workbench, widgets | 6 | 124 s | 1.6 GB | 7.3 GB | 0 |
| 24 Dec 15:02 to 16:14, N5 | 74c7665a+ | client, six times (part A; one refused: a second `kind_shown`; the parked head in the driver; the composer's height twice; the chat's ground). One started at 6 GB available, under the 8 GB rule, by mistake | 6 | 84 to 161 s | 2.4 GB | 5.1 to 7.6 GB | 0 (1 × 101) |
| 24 Dec 16:53, N5 | e12be2b2+ (the run branch merged in) | `test --lib` of planning, shell, widgets (`open`, `jump`). Started at 7 GB available: the wait loop timed out with other builders holding the PC at 7 GB | 6 | 132 s | 1.9 GB | 6.6 GB | 0 |
| 24 Dec 17:11, N5 | a834009f | client (joined AK and AL: open_run at a card, the jump list's icons), after waiting for 8 GB | 6 | 142 s | 2.4 GB | 6.1 GB | 0 |
| 24 Dec 17:27, N6 | 05a5b7d8 | client, the joined tree | 6 | 161 s | 2.4 GB | 7.7 GB | 0 |
| 24 Dec 17:31, N6 | 05a5b7d8 | `test --lib` of core, chat, workspace, workbench, widgets (684 passed) | 6 | 95 s | 1.5 GB | 8.2 GB | 0 |
| 24 Dec 17:37 to 18:07, N6 | 05a5b7d8+, e0ef782a+ | client three times (A; B: widgets in chats, the inline card's margins); `check` of chat, operations, desktop. B's first client started at 7.9 GB available | 6 | 140 s, 141 s, 81 s; 68 s | 2.5 GB | 7.1 GB | 0 |
| 24 Dec 18:39, N6 | e0ef782a+ | `test -p crundi-chat --lib` (32) | 6 | 52 s | 1.5 GB | 7.3 GB | 0 |
| 24 Dec 18:56 to 19:39, N6 | 87e03669+ | `check` of widgets, planning, operations, desktop three times (one refused: Ask's new fields); `test -p crundi-widgets --lib` (one refused: a new test's own mistake), then `-- menu:: form::`. The 19:00 check started at 7.6 GB | 6 | 28 to 66 s | 1.4 GB | 5.9 GB | 0 |
| 24 Dec 19:49, N6 | 87e03669+ | `test --lib` of planning, operations, desktop (kanban, schedule, editor, settings, skills, workers, inbox, ctx: 204). **Started at 7.4 GB**: below the 8 GB rule; least free 4.4 GB | 6 | 161 s (10 min with the lock) | **4.1 GB** | **4.4 GB** | 0 |
| 24 Dec 19:58 and 20:11, N6 | 809ec4c2 (C, the run branch 1d5644bc merged) | client twice with a band and workbench trace (thrown away) | 6 | 166 s, 110 s | 2.4 GB | 5.9 GB | 0 |
| 24 Dec 20:23, N6 | 0197f68c | client, the join committed, the traces gone: no warning | 6 | 153 s | 2.4 GB | 5.6 GB | 0 |
| 24 Dec 20:53 to 21:38, N6 | 7e329b49+ | client four times: a vendored-gpui a11y trace (thrown away: the submenu's ids), the ids, the pane's menu under "…", the cell's Move to, the picture box and the message box | 6 | 104 to 163 s | 2.5 GB | 5.8 GB | 0 |
| 24 Dec 22:10 and 22:16, N6 | 7e329b49+ (= 4c3500d3) | `test --lib` of widgets, workbench, chat (158); `test -p crundi-operations --lib -- panels` (48) | 6 | 73 s, 135 s | 1.5 GB | 6.6 GB | 0 |

| 24 Dec 12:31, r7 (PC builder 2) | 80b772f3+77c1ca5d | client, the joined tree's first build (A; 24 min in the lock queue behind an 8 GB wait) | 6 | 147 s | 2.4 GB | 6.9 GB | 0 |
| 24 Dec 12:5x, r7 | 80b772f3+ | `check -p crundi-shell -p crundi-desktop` (Escape anywhere) | 6 | 70 s | 0.8 GB | over 7 GB | 0 |
| 24 Dec 13:07, r7 | 1c7c6da8 | client, the run head b5e75bca merged (B's suites ran on it) | 6 | 150 s | 2.3 GB | 6.3 GB | 0 |
| 24 Dec 13:22, r7 | b463cf59+ | `check -p crundi-operations -p crundi-planning -p crundi-desktop` | 6 | 58 s (155 s with the lock wait) | 1.0 GB | 7.6 GB | 0 |
| 24 Dec 13:48, r7 | 78b6be40 | client (the floor's project, mindmap tags, Notes, the editor's palette held, Settings busy) | 6 | 156 s | 2.2 GB | 7.1 GB | 0 |
| 24 Dec 14:06, r7 | 07a8daa7+ | `-p crundi-app --example windows_probe` (E, throwaway; refused by the compiler: an import) | 6 | 137 s | 1.9 GB | over 7 GB | 0 (101) |
| 24 Dec 14:12, r7 | 7b7b90d3 | client, N4 (01038cd6) merged: the Director's hand-resolved workbench/{extra,head}.rs and chat/head.rs compile with no warning | 6 | 152 s | 2.4 GB | 7.4 GB | 0 |
| 24 Dec 14:17, r7 | 7b7b90d3+ | `-p crundi-app --example windows_probe` (E) | 6 | 75 s | 1.6 GB | 8.4 GB | 0 |
| 24 Dec 14:24, r7 | 1cb7549f+ | client with a top-bar trace (thrown away) | 6 | 107 s | 2.4 GB | 7.5 GB | 0 |
| 24 Dec 14:29, r7 | 1cb7549f+ | client (the driver's nameFlash) | 6 | 73 s | 2.1 GB | 7.9 GB | 0 |
| 24 Dec 14:40 to 15:06, r7 | a1ac5387+ | client four times (two factory-cards traces, thrown away; the cards cached; docker-list) | 6 | 75 to 146 s | 2.4 GB | 7.2 GB | 0 |
| 24 Dec 15:10, r7 | a1ac5387+ | `test -p crundi-planning -p crundi-operations -p crundi-desktop -p crundi-shell` | 6 | 169 s | 4.1 GB | 5.6 GB | 0 (101: one test) |
| 24 Dec 15:29, r7 | aafe9e99 | client, the run head 9cc40b36 merged (AL, AK, core/src/api.rs's new agent): no warning | 6 | 144 s | 2.4 GB | 6.8 GB | 0 |
| 24 Dec 15:35, r7 | aafe9e99 | `test` of planning, operations, desktop, shell, core, workspace | 6 | 211 s | 4.5 GB | 4.2 GB | 0 (101: one test) |
| 24 Dec 15:41, r7 | aafe9e99+ | `test -p crundi-planning --lib -- factories::editor` | 6 | 118 s | 1.7 GB | 7.5 GB | 0 |
| 24 Dec 16:39 and 16:51, r7 | a87febc3+ | client (Files' git ask, Continue's state; the rail's marks) | 6 | 142 s, 67 s | 2.4 GB | 5.6 GB | 0 |
| 24 Dec 17:18 to 17:53, r8 | b32d4ec1, b63f5c09 | client ×7: factory-cards and pin traces (all reverted), then clean | 6 | 23 to 174 s | 2.4 GB | 5.4 GB | 0 |
| 24 Dec 18:05 to 18:36, r8 | 9e608857+ | client ×4: a GPUI cache-miss, notify-origin and drawer-copy trace for the pin (reverted; one compile error, 101) | 6 | 17 to 166 s | 2.5 GB | 6.7 GB | 0 (101 once) |
| 24 Dec 18:46, r8 | 9e608857+ | `test -p crundi-planning -- factories` | 6 | 154 s | 2.1 GB | 6.4 GB | 0 |
| 24 Dec 18:53, r8 | 9e608857+ | client, traces gone (the factory panel's rows and tiles) | 6 | 175 s | 2.4 GB | 5.3 GB | 0 |
| 24 Dec 19:02, r8 | a8477e73+ | `test -p crundi-workspace -- git::` | 6 | 92 s | 1.6 GB | 5.8 GB | 0 |
| 24 Dec 19:53, r9 | 1d5644bc+ | `check --tests` workbench, chat, operations, planning, workspace (PanelId) | 6 | 74 s | 1.3 GB | 7.0 GB | 0 |
| 24 Dec 19:59, r9 | 1d5644bc+ | `test -p crundi-workbench` (no gpui test-support: added) | 6 | 61 s | 1.4 GB | 6.6 GB | 101 |
| 24 Dec 20:08, r9 | 1d5644bc+ | `test -p crundi-workbench` | 6 | 74 s | 1.4 GB | 7.0 GB | 0 |
| 24 Dec 20:13, r9 | 1d5644bc+ | `check -p crundi-app --bins` | 6 | 83 s | 1.0 GB | 8.2 GB | 0 |
| 24 Dec 20:20, r9 | 9c543996+ | `check --tests -p crundi-workspace` (a name clash) | 6 | 52 s | 0.8 GB | 7.9 GB | 101 |
| 24 Dec 20:26, r9 | 9c543996+ | `check --tests -p crundi-workspace` | 6 | 41 s | 0.7 GB | 8.2 GB | 0 |
| 24 Dec 20:35, r9 | 9c543996+ | `check --tests` workspace, planning, chat, shell | 6 | 69 s | 1.0 GB | 7.0 GB | 0 |
| 24 Dec 20:44, r9 | 9c543996+ | `test -p crundi-workspace -p crundi-planning` | 6 | 136 s | 2.0 GB | 6.4 GB | 0 |
| 24 Dec 20:47, r9 | cfdde39f | client | 6 | 144 s | 2.4 GB | 6.3 GB | 0 |
| 24 Dec 20:55, r9 | cfdde39f+ | `test -p crundi-workbench` (the close deferred) | 6 | 48 s | 1.6 GB | 7.6 GB | 0 |
| 24 Dec 20:58, r9 | cfdde39f+ | client (the close deferred: 2ad67d1b) | 6 | 181 s | 2.4 GB | 6.1 GB | 0 |
| 24 Dec 21:21, r10 | 9eddec87+ | `check --tests` core, shell, workspace, desktop and the rest of the Download's callers | 6 | 75 s | 1.5 GB | 7.7 GB | 0 |
| 24 Dec 21:23, r10 | 9eddec87+ | `check --tests -p crundi-workspace` | 6 | 42 s | 0.7 GB | 8.5 GB | 0 |
| 24 Dec 21:30, r10 | 9eddec87+ | `check --tests -p crundi-operations` | 6 | 61 s | 0.7 GB | 8.4 GB | 0 |
| 24 Dec 21:33, r10 | 9eddec87+ | `test -p crundi-shell -p crundi-core -- download viewer` (refused by the compiler) | 6 | 93 s | 1.6 GB | 7.6 GB | 101 |
| 24 Dec 21:35, r10 | 9eddec87+ | the same, again | 6 | 91 s | 1.6 GB | 7.5 GB | 0 |
| 24 Dec 21:39, r10 | 291784e7+ | `check --tests -p crundi-planning` | 6 | 52 s | 0.9 GB | 8.8 GB | 0 |
| 24 Dec 21:44, r10 | 291784e7+ | `test -p crundi-planning -- schedule` | 6 | 110 s | 2.7 GB | 6.4 GB | 0 |
| 24 Dec 21:49, r10 | 2251a2d7+ | `check --tests` desktop, webview, widgets, workspace | 6 | 54 s | 0.8 GB | 8.2 GB | 0 |
| 24 Dec 22:01, r10 | 2251a2d7+ | client (after 20 min in the lock queue) | 6 | 169 s | 2.4 GB | 6.7 GB | 0 |
| 24 Dec 22:11, r10 | 2251a2d7+ | client, again | 6 | 72 s | 2.4 GB | 5.8 GB | 0 |
| 24 Dec 22:18, r10 | 2251a2d7+ | `test -p crundi-desktop -- pclock` | 6 | 146 s | 2.4 GB | 6.6 GB | 0 |
| 24 Dec 22:40, r10 | 9eddec87 | client, the joined tree as it came (a baseline for the cru and inbox parts) | 6 | 153 s | 2.4 GB | 6.1 GB | 0 |
| 24 Dec 22:53, r10 | 39c79243 | client, back to the head | 6 | 172 s | 2.2 GB | 6.3 GB | 0 |
| 24 Dec 21:42, r11 (Android 2) | 789e323a+ | client (rows 11-16, old names out) | 6 | 164 s | 2.3 GB | 7.4 GB | 0 |
| 24 Dec 21:59, r11 (Android 2) | 789e323a+ | client (the live screen's box, the mic's focus) | 6 | 124 s | 2.4 GB | 6.0 GB | 0 |
| 24 Dec 22:09, r11 (Android 2) | 789e323a+ | `check -p crundi-desktop` | 6 | 47 s | 0.8 GB | 7.3 GB | 0 |
| 24 Dec 22:14, r11 (Android 2) | 789e323a+ | client (the box's scrollbar, tabs findable) | 6 | 157 s | 2.4 GB | 5.8 GB | 0 |
| 24 Dec 22:20, r11 (Android 2) | 789e323a+ | client (the spotlight's note) | 6 | 95 s | 2.2 GB | 6.9 GB | 0 |
| 24 Dec 22:31, r11 (Android 2) | 789e323a+ | `test -p crundi-desktop -- cru` | 6 | 138 s | 2.4 GB | 6.1 GB | 0 |
| 24 Dec 22:49, r11 (Android 2) | 789e323a+ | client (the spotlight's ring) | 6 | 145 s | 2.4 GB | 6.2 GB | 0 |
| 25 Dec 00:02, r12 (Android 2) | cb3b2f14 | client, the joined tree as it came (the audit's build) | 6 | 190 s | 2.5 GB | 6.8 GB | 0 |
| 25 Dec 00:39, r12 (Android 2) | cb3b2f14+ | client (a chat's text size kept, wizard step 6, the log file line, Cru over the lock, the frame diagnostics) | 6 | 164 s | 2.4 GB | 6.7 GB | 0 |
| 25 Dec 00:54, r12 (Android 2) | cb3b2f14+ | `test` of desktop, chat, shell, webview (233) | 6 | 156 s | 2.5 GB | 7.5 GB | 0 |
| 25 Dec 01:30, r12 (Android 2) | cb3b2f14+ | client (Cru as the web's f572d1b4; her history keeps what came while it loaded). 25 min in the queue: a Gradle build held the lock, then under 8 GB available | 6 | 145 s | 2.4 GB | 6.8 GB | 0 |
| 25 Dec 01:33, r12 (Android 2) | cb3b2f14+ | `-p crundi-browser-host`, copied into `.bin/debug` before the suites | 6 | 5 s | 0.2 GB | 9.2 GB | 0 |
| 25 Dec 02:12, r12 (Android 2) | cb3b2f14+ | `test -p crundi-widgets -p crundi-desktop`, stopped half way by the session's time limit (not a kill by memory) | 6 | | | | |
| 25 Dec 02:48, r12 (Android 2) | cb3b2f14+ | `test -p crundi-widgets -p crundi-desktop` (112, 124) | 6 | 112 s | 2.5 GB | 6.7 GB | 0 |
| 25 Dec 03:27, r12 (Android 2) | cb3b2f14+ | `test -p crundi-desktop -- cru::` (10) | 6 | 121 s | 2.4 GB | 6.8 GB | 0 |
| 25 Dec 03:33, r12 (Android 2) | cb3b2f14+ | client (Cru's history keeps only what came since it was asked for) | 6 | 166 s | 2.3 GB | 7.6 GB | 0 |
| 25 Dec 04:04, r12 (Android 2) | cb3b2f14+ | client (wizard step 6's Set up now a default button). Round 12's builds all at -j6: 112 to 190 s, peaks 2.3 to 2.5 GB, least free 6.7 to 7.6 GB, no out-of-memory kill; -j6 stays | 6 | 143 s | 2.4 GB | 7.6 GB | 0 |
| 25 Dec 04:29, r13 (Android 2) | 2fbe0ad9+ | `test -p crundi-widgets -- pin_pad` (7) | 6 | 75 s | 1.5 GB | 7.7 GB | 0 |
| 25 Dec 04:32, r13 (Android 2) | 2fbe0ad9+ | `test -p crundi-desktop -- cru::` (12) | 6 | 152 s | 3.0 GB | 6.7 GB | 0 |
| 25 Dec 04:37, r13 (Android 2) | 2fbe0ad9+ | client (Cru's socket comes back, the PIN box's eye) | 6 | 220 s | 2.4 GB | 7.5 GB | 0 |
| 25 Dec 04:48, r13 (Android 2) | 2fbe0ad9+ | `test -p crundi-desktop -- cru`, one test failing (mine, mended) | 6 | 61 s | 1.7 GB | 8.0 GB | 0 |
| 25 Dec 04:53, r13 (Android 2) | 2fbe0ad9+ | `test -p crundi-desktop -- cru` (38) | 6 | 70 s | 1.6 GB | 7.8 GB | 0 |
| 25 Dec 05:02, r13 (Android 2) | 2fbe0ad9+ | client (Cru's link as the web's, the driver checks' acts) | 6 | 153 s | 2.4 GB | 7.1 GB | 0 |
| 25 Dec 05:37, r13 (Android 2) | 2fbe0ad9+ | `test -p crundi-desktop -- cru` (38) | 6 | 84 s | 2.6 GB | 6.6 GB | 0 |
| 25 Dec 05:43, r13 (Android 2) | 2fbe0ad9+ | client (Cru's link asleep, the reads count, copied files' paste) | 6 | 148 s | 2.5 GB | 6.6 GB | 0 |
| 25 Dec 06:06, r13 (Android 2) | 2fbe0ad9+ | `test -p crundi-workspace -- pasted_paths` (its filter matched no test: wasted) | 6 | 101 s | 1.6 GB | 7.0 GB | 0 |
| 25 Dec 06:29, r13 (Android 2) | 2fbe0ad9+ | `test -p crundi-workspace -- copied_files` (1) | 6 | 54 s | 1.5 GB | 7.2 GB | 0 |
| 25 Dec 07:24, r13 (Android 2) | 2fbe0ad9+ | `test -p crundi-desktop -- cru` (38) | 6 | 68 s | 1.8 GB | 7.8 GB | 0 |
| 25 Dec 07:33, r13 (Android 2) | 2fbe0ad9+ | client (no retry of Cru's socket while the server is gone; the cover's Check during a check) | 6 | 147 s | 2.5 GB | 7.0 GB | 0 |
| 25 Dec 08:13, r13 (Android 2) | 2fbe0ad9+ | `test -p crundi-core --lib` (357) | 6 | 28 s | 0.8 GB | 8.4 GB | 0 |
| 25 Dec 08:30, r13 (Android 2) | 2fbe0ad9+ | client (Cru's socket given up at 15 s by her own timer; the updater's check in the driver's state). Round 13's builds all at -j6: 28 to 220 s, peaks 0.8 to 3.0 GB, least free 6.6 to 8.4 GB, no out-of-memory kill; -j6 stays | 6 | 149 s | 2.5 GB | 6.9 GB | 0 |
| 25 Dec 09:49, r14 (Android 2) | 13027535+ | `test -p crundi-webview` (a test built a panel with private fields: no test ran) | 6 | 66 s | 1.4 GB | 7.9 GB | 101 |
| 25 Dec 10:01, r14 (Android 2) | 13027535+ | `test -p crundi-webview` (20, three new: the waker, its race, a hidden panel's messages) | 6 | 50 s | 1.5 GB | 7.8 GB | 0 |
| 25 Dec 10:08, r14 (Android 2) | 13027535+ | client and host (the hops of the host's messages, the pump task without its window) | 6 | 144 s | 2.4 GB | 6.8 GB | 0 |
| 25 Dec 10:43, r15 (Android 2) | 15d17299+ | client and host (a temporary trace of the address bar, for the pin check; not kept) | 6 | 149 s | 2.5 GB | 6.9 GB | 0 |
| 25 Dec 12:31, r15 (Android 2) | 15d17299+ | client and host (without the trace: host.mjs's pin check, the probes) | 6 | 151 s | 2.4 GB | 6.4 GB | 0 |
| 25 Dec 11:41, r14 (P1) | e18f2706+ | client (kanban press logging, temporary) | 6 | 148 s | 2.5 GB | 6.3 GB | 0 |
| 25 Dec 11:59, r14 (P1) | e18f2706+ | client (kanban press logging 2, temporary) | 6 | 71 s | 2.3 GB | 6.6 GB | 0 |
| 25 Dec 12:34, r14 (P1) | e18f2706+ | client (kanban press logging 3, temporary) | 6 | 209 s | 2.1 GB | 6.6 GB | 0 |
| 25 Dec 13:02, r14 (P1) | e18f2706+ | client (the card at rest's press keeps the focus: the fix, e39b1248) | 6 | 146 s | 2.4 GB | 6.2 GB | 0 |
| 25 Dec 13:39, r14 (P1) | e39b1248 | `test -p crundi-operations --lib panels::words` (2) | 6 | 127 s | 1.6 GB | 6.9 GB | 0 |
| 25 Dec 14:18, r14 (P1) | e39b1248+ | `test -p crundi-planning --lib` (347) | 6 | 111 s | 1.6 GB | 7.2 GB | 0 |
| 25 Dec 14:21, r14 (P1) | e39b1248+ | client (hit-test logging in gpui, temporary) | 6 | 144 s | 2.5 GB | 6.4 GB | 0 |
| 25 Dec 14:48, r14 (P1) | e39b1248 | client (the final tree). Round 14's builds all at -j6: 71 to 209 s, peaks 1.6 to 2.5 GB, least free 6.2 to 7.2 GB, no out-of-memory kill; -j6 stays | 6 | 196 s | 2.5 GB | 7.1 GB | 0 |
| 25 Dec 15:33, r15 (P1) | 0752ff23+ | `test -p crundi-operations --lib --no-run` (the old mute test held 2 s, temporary: the race shown) | 6 | 350 s | 1.8 GB | 7.2 GB | 0 |
| 25 Dec 15:54, r15 (P1) | 0752ff23+ | the same, `one_sound_a_widget` begun 0.5 s late (temporary: the Mac's panic at tests.rs:434 shown); most of the 1217 s was the wait for the lock | 6 | 1217 s | 1.7 GB | 7.4 GB | 0 |
| 25 Dec 15:55, r15 (P1) | 0752ff23+ | `test -p crundi-operations --lib --no-run` (the fix: the mute kept per test thread, the sound tests wait for the thing itself; panels::host 10 of 10). Round 15's builds all at -j6, no out-of-memory kill; -j6 stays | 6 | 17 s | 1.7 GB | 8.5 GB | 0 |
| 25 Dec 14:34, r16 (Android 2) | de0255da+ | client and host (a temporary trace of the idle redraw; not kept) | 6 | 145 s | 2.4 GB | 6.3 GB | 0 |
| 25 Dec 15:06, r16 (Android 2) | de0255da+ | client and host (a meta nobody shows draws nothing; panel windows fit their screen) | 6 | 146 s | 2.5 GB | 6.5 GB | 0 |
| 25 Dec 15:31, r16 (Android 2) | de0255da+ | client and host (a meta in a pane draws its own head only). Round 16's builds all at -j6, no out-of-memory kill; -j6 stays | 6 | 148 s | 2.5 GB | 7.2 GB | 0 |

**The Windows VM** (Android 2, r11, 24 Dec; `tools/win-check.mjs` through `tools/pc-win.sh`, which takes the build lock, waits for 9000 MB and always stops win11): four starts, about 20 minutes of VM in all. (1) 35 s: the script refused the desktop bus (run it under `dbus-run-session`). (2) about 5 min: through `ssh -L` the driver's port answers at once even before the app listens, so the link hung (the script now counts a link only once a state question is answered, and every question has a time limit). (3) about 4 min: a `Remove-Item` of a missing file ends PowerShell with exit 1 over ssh, which failed every picture (now `; exit 0`). (4) about 7 min: the whole check, results and pictures in `screens/redesign-8/windows/`. The VM held 6 GB; the least available on the PC was 8.4 GB before each start. The owner's own Crundi runs in the VM's session: the script stops only crundi-v2 and crundi-browser-host, by id.

**The Windows VM, round 13** (Android 2, 25 Dec): one start, CI's build of 2fbe0ad9 (run 51684928531), no change to the script; about 16 minutes in all, most of it waiting for the build lock, the VM itself about 4 minutes. 9.0 GB available on the PC before the start; the script's own memory 88 MB. Every step works but the drawer's page (`screens/redesign-8/windows/README.md`, redesign-8-gpu.md).

**The Windows VM, round 15** (Android 2, 25 Dec): one start, CI's build of 15d17299 (run 51733035198), 21.6 minutes in all with the wait for the lock, the script's own memory 87 MB, 9.0 GB available at the start. The drawer's page came late, not lost: the browser host's first start took about 75 s there (redesign-8-gpu.md, round 15). A second start, for three misses of the script's, was tried twice and never started: the PC stayed under 9 GB free for both 20-minute waits (`pc-win.sh`), which held the build lock 40 minutes. The VM was stopped after the one start; no setting changed, nothing installed.
**Never on the owner's desktop** (Director, round 8): every program a worker starts on the PC, the client above all, runs through `tools/pc-run.sh`, which unsets Wayland and, unless DISPLAY is an Xvfb already, starts an Xvfb of its own; the suites and picture scripts stop unless DISPLAY is an Xvfb (`test/virtual.mjs`). A client started by hand once opened its windows on the owner's screen (P2, round 7: WAYLAND_DISPLAY inherited).

**The client binary is shared too** (N4, 24 Dec): `~/.cache/crundi-native-target/debug/crundi-v2` is whoever built last; a suite or a shots run right after your build can run another builder's tree (N4's first delivery-2 pictures did). Copy it aside as the build ends (`cp … /tmp/<step>/crundi-v2`) and run with `NATIVE_BIN` on the copy.

**Setting in use: -j6** (Director, 23 Dec, the default in `tools/pc-build.sh`; N2, 24 Dec: kept, peaks 2.2 GB, though the least free fell to 5.1 to 5.9 GB with three builders and the owner's work on the PC, so the 8 GB wait in `pc-build.sh` held some starts): the three builds at -j4 left over 8 GB free; back to -j2 after any kill or under 2 GB free. The peak is far under the 7 GB rustc once took; the cap of 10 GB stays. Shared target folder: `~/.cache/crundi-native-target`, never another. A client build links the target's `crundi-browser-host` into `.bin`, and with one target that is whoever built it last (P1k, 24 Dec: another branch's host ran a whole suite, "not on this OS", GPU mode off): before a browser suite, `tools/pc-build.sh -p crundi-browser-host` and copy it into `.bin/debug` (a copy, not a link). A CEF suite run takes the build lock as `flock -o` (the lock stays with flock, never with the run's children) and starts its test server outside it: a server started inside held the lock for 14 minutes. One target also means one client binary: another builder's client build replaces `debug/crundi-v2` under a suite that has not started yet (P1d r6, 24 Dec: the Director's build at 10:40 made a picture run draw another tree). Right after your client build, hard-link it into your clone (`ln -f ~/.cache/crundi-native-target/debug/crundi-v2 .bin-<you>/crundi-v2`, the folder in `.git/info/exclude`) and run suites and pictures with `NATIVE_BIN` on that link; a link keeps your build when the target's file is replaced.
