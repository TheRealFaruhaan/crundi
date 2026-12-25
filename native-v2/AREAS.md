# native-v2: the areas' contract

Who owns which crate, how an area plugs into the window, what is shared,
how to build and test. Read `ARCHITECTURE.md` first: its seven rules bind
every crate. The spec is `docs/design-system.md` (and the approved build
specs in `docs/build/`) and the web page built from it, screen for screen,
as on Android: the same layout, controls, interactions, states and wording
(the Electron app and `native-gpui/` are no longer references). Nothing
invented; when the reference is unclear, ask the Director.

## The crates

| Crate | Owner | What |
|---|---|---|
| `crates/core` (`crundi-core`) | Architect | No GPUI. API and sign-in, the live link (heartbeat, one channel), saved login, `Conversation` (changed-entry tracking), mosaic, head / tool / markdown / question rules, the driver's protocol. Ported from `native-gpui/crates/core` |
| `crates/theme` (`crundi-theme`) | Architect (phase 8: Native client developer) | The design system's tokens `T`, the registered theme, Geist and Geist Mono, Crundi's icons `Ico` (an area adds named sizes only in its own section at the end of `T`) |
| `crates/widgets` (`crundi-widgets`) | Architect (phase 8: Native client developer) | Every control once, from tokens (ported from native-gpui; the list below) |
| `crates/native-widgets` (`crundi-native-widgets`) | Native client developer (phase 8, Job I) | A widget whose view is data, drawn by the client from the design system: `Native` (one copy of a widget), `Host` (what Operations gives it: its data, its store, its actions), every component of the design system's "Native widgets". Depends on `core`, `theme`, `widgets`; makes no request itself. `capture/` is the captures' own |
| `crates/shell` (`crundi-shell`) | Architect (Shell area) | `Stores` (Session, Projects, Usage, Nav), the live hub, the registry; Shell, TopBar, Sidebar, ProjectBar, SignIn, the drawer's place |
| `crates/workbench` (`crundi-workbench`) | Workbench area | The pane host: Workbench, PaneHead, pane kinds, gutters, empty panes, moving panes, the "+" menu, launcher, live state |
| `crates/chat` (`crundi-chat`) | Chat area | `Chats`, `ChatStore` + `ChatMeta`, ChatPane, LogView, Composer, the streaming path. The log's features (2.13-2.23) and the composer's (2.5-2.12b, 2.24) are added here, one module each (`log/…`, `composer/…`) |
| `crates/app` (`crundi-app`) | Architect | The binary `crundi-v2`: makes the stores, inits the areas, the window, the test driver |
| `crates/browser-link`, `crates/browser-host` | Desktop area | The browser host process (the only CEF), its link. Ported from native-gpui; not a default member |
| `crates/webview`, `crates/desktop` (to come) | Desktop area | The browser bridge, the drawer, Browsers tab, native host, tray, Inbox, passwords, homepool node, Cru |
| `crates/workspace` (to come) | Workspace area | Git, Files, Media |
| `crates/planning` (to come) | Planning area | Kanban, Mind map, Notes, Schedules, webhooks, Factories |
| `crates/operations` (to come) | Operations area | Services, Docker, Secrets, Skills, Usage, Settings, Homepool, Info, Panels, What's new |

A crate's owner is its only editor. A part that needs something from
another crate asks its owner (the run's `shared/requests.md`), never
edits it. A new area crate is added to the workspace by the Architect.

## How an area plugs in

### Init and the stores

The app calls `crundi_shell::init(cx)`, which makes the shared stores and
returns their handles (`Stores`: `session`, `projects`, `usage`, `nav`),
then each area's `init(cx)`. An area keeps the handles it needs in its own
views' fields (rule 1: handles, not lookups); `crundi_shell::stores(cx)`
gives them to handlers that have no view (never call it in `render`).
An area's own data lives in its own entities, made in its init or when its
tab first shows.

### The registry (`crundi_shell::register(cx, Area::new("name")…)`)

```rust
crundi_shell::register(cx, Area::new("planning")
    .tab("kanban", |stores, window, cx| cx.new(|cx| Board::new(stores.clone(), window, cx)).into())
    .on_batch(|stores, batch: &[live::Event], cx| …)   // this frame's live events, in order
    .on_project(|stores, alias, cx| …)
    .on_signed_in(|stores, cx| …).on_signed_out(|stores, cx| …)
    .action("add-project", |stores, window, cx| …)      // a shell button's action
    .test_ui(|stores, name, args, window, cx| Some(json!({"ok": true})))
    .state(|stores, window, cx| json!({ … })));          // merged into the driver's state
```

- **The driver's state** is merged one level deep: an area's own keys go
  under `areas.<name>` (`json!({ "areas": { "planning": { … } } })`) or
  under a top-level key only it uses (`planningArea`, `workspace`); two
  areas never return the same top-level key with a plain value (F68).
- **The window's close**: the window's × and the system's close (Alt+F4)
  run the `window-close` action when an area registered one (Desktop's:
  hide to the tray while it is up, kept while the kid screen is locked),
  else the app quits (`crundi_shell::close_window`, F113).

- **Tabs**: `registry::TABS` (the web's order). A tab's view is made once,
  when first shown; it is a *layout* view (not cached by the shell), its
  parts are the cached leaves (rule 3). A tab nobody registered says it
  isn't built yet.
- **Live events**: the hub hands each area the whole frame's batch once
  (`on_batch`). Handle it in one pass: group by what it changes, update
  each store once, notify once. Never notify per event.
- **Shell actions** by name (`registry::run_action`): `add-menu` (the
  project bar's "+", Workbench), `browser` (the Browser button, Desktop),
  `cru` (Cru's mark, Desktop), `open-usage` (the usage badge, Operations),
  `add-project` (Operations), `wb-chip:<kind>` (an empty pane's chips),
  `open-path` (Workspace's Files: open `crundi_shell::OpenPath`'s path in
  the file viewer, a path clicked in a chat).
- **The launcher's hooks** (`crundi_workbench::launcher`): `set_chooser`
  (the chat area's resume picker, asked before UI Mode or Terminal start a
  conversation) and `set_terminal_launcher` (the terminal area: Empty
  Shell, Terminal and its Skip Permissions, given the launcher's pane key;
  the started pane takes the launcher's place with `Workbench::replace`).
- **Pane kinds** (`crundi_workbench::register_kind(cx, PaneKind { prefix,
  chat, make, close, zoom })`): `make` returns the pane's `body` (a
  function building its elements in the Workbench's render: layout only,
  its views placed `.cached(…)`; one view alone is `view.cached(size_full)`;
  never a layout view of its own, ARCHITECTURE.md rule 3), the head's `info` (title, long
  title, state) and `watch` (the subscriptions that make the head redraw:
  observe only what the title and dot read). Keys: `live:<chat>`,
  `term:<id>`, `panel:<kind>[:<item>]`, `pend:<n>` (the workbench's own
  "New terminal" launcher).
- **Chat text** (`core::webmd`, drawn by `chat::log`): Claude's markdown as
  the web draws it, one log row per block, one selection across the log.
  By the owner's call (19 Nov) two things differ from the web: tables are
  drawn as tables and code blocks keep syntax colours (`core::syntax`, the
  theme's `syn_*` tokens), with no language label. Any area showing
  Claude's text in the web's way uses `core::webmd`, not a TextView.
- **The shell's slots** (`crundi_shell::slots`): `register_top_item(cx, "approvals" | "chips", &entity, draw)` (the top bar's approvals button beside the connection badge; the panel chips after the spacer), `register_tab_badge(cx, tab, &entity, draw)` (a project-bar tab's badge: Secrets, Factories, Settings), `register_login_restore(cx, &entity, open, draw)` (the sign-in page's "Restore from a backup instead"; while open, `draw` gives the form the box shows in the setup form's place, titled "Restore from a backup", F158). Each slot redraws only its own piece when its entity notifies.
- **Pane heads** (`crundi_workbench::register_head(cx, prefix, KindHead)`): a kind's icon, its word (`.kind("Terminal")`; a chat's comes from its tags: "Chat", "Chat, Aisha", "Director"), its head buttons (`HeadButton::icon` / `text`, run through `on_action`), its own "…" rows (`.more(|key, cx| rows)`, after Rename), its text size for "Aa" (`.size(|key, cx| TextSize)`), and per pane its tags and lock (`HeadExtra`: the plan pill, collaborator and factory tags, "Secrets for this chat"). Every kind's header is `w::panel_head` (PaneHead, redesign-8 §9): icon, title (a click renames), the pencil when the person named it, the kind's word, a chat's or terminal's state (Q12 words, the working clock), the tools, "…" (what folded at 520/360, a chat's 591/531/496/439; then Split right, Split down, Move left, Move right, Rename, the kind's rows), Pin, Full screen, × ("Sure?" for chats and terminals).
- **A panel's host** (redesign-8-windows.md §1): `make_panel(key, stores, Host, window, cx)` makes a `PanelFrame` (head and body, nothing of the panel in the Shell or a thread_local); the host sets its `Frame` (width, full, pinned, focused, can move left/right) and the head asks the host through `Host::head_act(HeadAct)` (focus, press, close, pin, full, split, move, maximise, text size, own window). `PanelId`, `place_of(project, key)`, `keys()` (all) and `keys_here()` (what the workbench lays out: `layout_without` leaves out panes held elsewhere), `drop_at(key, point) -> Dropped` (`Outside` for a drop beyond the grid). `Host::Window` is a panel in a window of its own (`workbench/src/window.rs`, W-B): the same frame moved, never made again; `place_of` and `window::window_of(cx, project, key)` find it, `window::raise` brings it to the front. A kind's code never asks for "the first window": `crundi_widgets::win::here(cx)` is the window being updated (a deferred callback keeps its window: GPUI patch (k)), `shell::main_window(cx)` the main one (`tools/check.sh` refuses the rest).
- **Field invalid** (`w::invalid(e, on)`, `SelectField::invalid(on)`, `w::field_msg(id, text)`): the `bad` edge and the reason under it, read out as an alert. `T::AR_COL` (360) is the column of the pages before the app (around.css `ar-`). A menu row can be a switch item (`MenuRow::switch(on)`).
- **The "+" menu** is the workbench's (`add-menu`); `add-pane <kind>` is its driver action.
- **The drawer**: Desktop gives the shell its view
  (`Shell::set_drawer_view(Some(Drawer { view, left }))`); the shell draws
  it, cached (F151: it redraws only when it notifies, so it observes all it
  shows, its address field's focus included), beside the project area with
  the divider; `nav.set_drawer(open)`.
- **The chat outside a workbench pane** (crundi_chat): `ChatPane::plain(store,
  window, cx)` is a chat's log and box with no workbench pane round it (the
  factory panel's transcript, F169), placed with `body(cx)`;
  `log::media::reply_media(session, id, items, host, window, cx)` draws a
  session's stored media items as a chat's (Cru's replies, F149: `host` is
  the view redrawn when a picture lands) and `log::media::host_overlay`
  its picture viewer and download rows.
- **Settings kept on this PC** (`core::store::Saved`): `chat_enter` (the
  chats' Enter switch), `term_newline` (the terminal's newline key, "ctrl"
  or Shift: Operations' Settings writes it, Workspace's terminals read it,
  F147), the drafts, the server.

### What every view does (ARCHITECTURE.md's rules, in practice)

- Holds the handles it shows; `cx.observe`s exactly those (or subscribes
  to a narrower event); notifies itself only when what it draws changed.
- Is either layout (holds child views, not cached, cheap) or a cached leaf
  (no cached view inside it). A part that changes often is its own leaf.
- Lists longer than a screen: `gpui::list` / `uniform_list`, spliced per
  change, never rebuilt per event.
- Parses on data change, not in render; big work on `cx.background_spawn`.
- Animations: `w::spinner`, `w::shimmer`, `w::cru_mark` (capped at
  `T::ANIM_FPS`); a new one uses `with_max_fps` and runs only while shown.
- Every element with hover or a tooltip has an `.id(…)`.
- No `refresh_windows()`, no `window.refresh()` (`tools/check.sh`, CI).
- A cached view that is replayed on every frame (a bar, a head, a list)
  paints in a layer (`w::layer`), its text boxes through `w::text_box` with
  `w::watch_focus` (ARCHITECTURE.md, "Paint layers": what may go in one).
- A layout view (not cached) never reads a store in `render`: it keeps a
  copy of what it lays out, set by an observer that notifies on a change
  (GPUI draws a frame for any notify on an entity read during the last draw).

### The tokens (`crates/theme`)

`T` holds the design system's tokens (docs/design-system.md, "Foundations"
and "Tokens and migration"), under the web's names: colours `bg0()`..`bg3()`,
`line()`, `line_2()`, `t1()`..`t3()`, `accent()` (focus and selection only,
never a fill), `ok()` / `warn()` / `bad()` and their `_dim()`, `series(n)`
(charts, the Git lanes, an open file's code; nowhere else), `scrim()`,
`selection()`, `shadow_float()`; spacing `S_05`..`S_8`; the five control
heights `H_PILL` 24, `H_SM` 28, `H_CTL` 32, `H_FIELD` 40, `H_ROW` 48; radii
`R_CTL` 8, `R_CARD` 12, `R_PANEL` 12, `R_SHEET` 16 (`R_ITEM` 6, `R_KEY` 4
inside them); type `TX` 13, `TX_DESC` 12.5, `TX_META` 12, `TX_SMALL` 11
(Geist, `T::SANS`; Geist Mono, `T::MONO`, with `mono_font()`'s tabular
figures); icons `IC` 14, `IC_TAB` 15, `IC_ROW` 13; motion `EASE`
(`T::ease(t)`), `FAST` 120 ms, `ENTER` 180 ms. The names of before (`bg`,
`border`, `text_muted`, `red`, `accent_dim`, `R_CONTROL`…) are aliases of
the new values marked OLD: new code never takes them; they go in phase 8's
last delivery.

Icons are Crundi's own (`crundi_theme::Ico`, the web's ICON_PATHS at the
system's 1.5 stroke, generated by `tools/gen-icons.mjs`). The lucide
`IconName`s screens use today are drawn as their Crundi twins
(`tools/icon-map.json`, one table; a new name must be added there, mapped or
kept, or `tools/check.sh` fails); new code takes `Ico`.

### The shared controls (`crates/widgets`)

Every control comes from here (ported from native-gpui, the owner's rule:
never a copy in an area, never a gpui-component control used directly in a
screen): `button`, `primary`, `danger`, `ghost`, `icon_button`,
`icon_toggle`, `toggle`, `switch`, `check`, `segmented`, `input`,
`field_label`, `menu_button`, `more_menu`, `pick_menu`, `dropdown`,
`select` (one control with `dropdown`: `dropdown::choices`), `toggled` (the web's `.kanban-btn` / `.toggled`), `dot`, `state_color`, `badge`, `count_badge`, `tag`, `chip`,
`status_badge`, `card`, `panel` / `panel_box`, `pane_head`, `head_button`, `menu_item`,
`menu_panel`, `toolbar`, `title_bar`, `page`, `tab_row`, `tab`, `nav_tab`,
`dashed_button`, `outline_button`, `empty`,
`error_state`, `loading`, `list_row`, `confirm`, `ask`, `ask_confirm`,
`menu_at` (the ask layer), `modal` / `modal_pinned` (the modal layer): one
set of layers for each window (`win.rs`: dialogs, toast, menu and questions,
drawn by `w::layers(window, cx)`; a call with only `cx` goes to the window
being updated now, outside any window to the main one), `overlay_modal`,
`overlay_dialog`, `dialog`, `modal_head`, `modal_foot`,
`toast` (DS › Toast: a `bg2` card, a check in `ok` or an alert in `bad` before a result, no coloured edge, under the top bar on the right, 3.5 s; one at a time), `divider`, `rule`, `tip` / `tooltip`, `send_button`,
`stop_button`, `tone_button`, `square_button`, `suggest_row`,
`queue_drawer`, `textarea` / `message_box`, `code_state` / `code_editor`,
`spinner`, `shimmer`, `markdown`, `icon`, `brand_mark`, `cru_mark`,
`primary_icon`, `liquid_mic`, `meter`, `spark`, `kbd`, `key_row`, `link`,
`disclosure`, `filter_chip`, `seg_tabs`, `segmented_icons`, `icon_tag`,
`page_item`, `round_button`, `arm_button`, `choice_row`, `choice_mark`,
`choice_card` (a question card's option), `tone_pill` (a bordered pill in a
tone: the chat head's PLAN), `icon_switch` (a two-way switch that is one
button, its label inside: the composer's Enter switch), `status_line` /
`LineTone` (the voice line), `link_sized` / `muted_link`, `edge_step` /
`EDGE_TICK` (the edge ramp for a drag a view tracks itself: a pane moved by
its head),
`label_icon_button`, the chat's own controls (`chat_controls`: `log_jump`, `log_copy`, `call_mark`, `call_head`, `call_aside`, `call_card`, `agent_row`, `agent_list_row`, `dock_badge`, `pick_card`, `suggest_caption`, `suggest_bubble`, `id_link`, F159), `leaf_chip` / `leaf_act` (an empty pane's launch chips and actions), `launch_button` (the launcher's Empty Shell, UI Mode, Terminal and shields), `drag_ref` / `drag_ref_row` / `ref_target` / `ref_target_drag` / `edge_scroll` (dragging a reference, dropping one, scrolling at the edges while dragging), `layer` / `text_box` / `watch_focus` (paint layers: ARCHITECTURE.md),
`number_input`, `date_input` (date, and date with time), `time_input`, `option_buttons` (the web's wrapping `.sm-seg`), `ReadOnly` / `readonly_box` (a URL or secret, selected whole on a click), `armed` (a danger button kept red), and `paint` (a row painted as one element: `Draw`, `Txt`, and the controls at rest: `button_at`, `check_at`, `count_badge_at`, `icon_tag_at`, `lite_button`).

**Phase 8, round 2 (DS › Components; seen side by side with `/dev/style` in
the gallery: `crundi-v2 --gallery` or `CRUNDI_GALLERY=1`, debug builds,
`ui gallery <section>`, test/gallery.mjs).** Every button wears one look
(`looks::look(b, Kind)`, `Kind::{Default, Primary, Ghost, Danger, Icon,
IconOn, Open, Armed}`; `looks::div_look` for a box drawn as a `Div`). New:

- `small_button(id, label, icon, kind)`: the 28 button, for toolbars and rows, so an old screen's bars do not swell.
- `busy(id, words, kind, ctl)`: a button at work: off, our capped spinner and its words ("Saving…").
- `disabled(b, off)`: off at 40%; the only way to turn a button off.
- `row_icon_button(id, icon, tip)`: the 24 icon button in a row (a row's remove, its "…").
- `icon_count(id, icon, n, tip, on)`: an icon button with a mono count (Secrets, 2).
- `split_button(id, icon, tip, open, off, main, more, window, cx)`: two halves, the main action and a chevron that opens a menu under it (Send and Send later).
- `search_field(state)`, `secret_field(state)` with `secret_state(state)`: the search box with its icon; a masked value with its eye.
- `pill(id, label)`, `pill_box(id)`, `select_pill(id, icon, label, open)`: a 24 pill naming a thing; one that opens a menu (permission mode, model).
- `plan_pill(id, state, label)`: a plan's pill with its dot (planning, proposed, executing).
- `status_dot(tone, live)`: the 6 dot by tone (`ok`, `warn`, `bad`, `idle`, `parked`); `live` breathes, a working chat only.
- `count(text)`: the Inbox's count badge. `tag(text, tone)` / `badge(text)`: the mono tag.
- `ds_card(id, title, body, meta)`: the card on `bg2`, its body clamped to four lines. `row(id, icon, name, sub, value, on, small)`: the 32 row (28 small).
- The one menu: `open_menu(cx, Placement::{Below(bounds), Beside(bounds), At(point)}, rows, MenuOpts { select, keyboard, opener, closed }, then(id))`, rows `MenuRow::item(id, label)` with `.icon .desc .value .key .on .danger .off .armed .sep`, `MenuRow::title / desc_line / group / note`; all its keys (arrows wrap, Home, End, Page, letters, Enter, Space, Esc, Tab) without moving the focus. `Anchor::of(id, window, cx)` + `.measure()` keeps a button's bounds to open it under. `menu_opener`, `menu_close`. `still_menu(id, rows, hi, ring)` draws the card in place, not open (a screen that shows a menu as it would open).
- `form(window, cx, Form { title, intro, fields: [FormField::new(name, label, value).required().desc(..)], lose, more, ok, danger, cancel, wide }, submit(values, reply), gone(done))`: the dialog stays busy until `reply.done(window, cx)`, `reply.refused(reason, field, cx)` (under its field: the button stays off until its words change) or `reply.stale(title, intro, cx)` (asked again with "This changed since you were asked"). `Lose::file(mark, path, add, del)` and `Lose::commit(hash, subject)`: what is lost, 8 then "and N more". `leave(window, cx, words, then(go))`: "Leave this page?", Leave or Stay. `alert_line(text)`, `lose_list(rows, more)`.
- `when(id, WhenKind::{Date, Time, DateTime}, value, WhenOpts { min, max, optional }, on_change(text))` with `.full()`: the date and time picker over `crundi_core::when` (held by scripts/fixtures/when.json); Esc keeps the old value. `date_input`, `time_input` and the new `datetime_input` draw it over their states.
- `looks::ring(ground)`: the focus ring as a shadow, filled controls only; `looks::ring_box(radius)`: the same ring as an outline child, for any control.
- `spinner(size)`: the DS ring (`.color()`, `.ring()`); `.icon(i)` keeps an old turning icon.

**Phase 8, round 3: the shell's controls (redesign-8.md 6.3; in the gallery
beside the web's c-meters, c-panel, c-rail, c-jump, c-crop, c-conn and
c-crumark).** Drawn from the ported core models (`crundi_core::{pace,
project, jump, crop, fit}`), never by hand:

- `pace_meters(id, Meters { five, week, stale, unavailable, open, compact })`: the top bar's one button for both meters, 28 high (`compact`: the phone's pair stacked in 44); `pace_meter(label, &Pace, empty, show_reset)` and `pace_meter_compact(short, &Pace, empty)` one at a time; `meter_track(&Pace)`, `over_colour(mix)`, `no_sample(n)`.
- `project_pic(letters, image, Pic::{S16, S24, S36, S64, Rail})`: a project drawn the same everywhere, its picture or its two mono letters (`letters(name)`).
- `rail()`, `rail_item(id, inner, on, dot)`, `rail_dot(tone)`, `rail_add(id)`, `rail_foot_box()`, `rail_foot(id, icon, count)`: the 56 project rail, its 36 items, the add button and the foot's buttons.
- `panel_head(id, icon, title)` (a builder: `.mark .kind .state .tool .width .full .armed .pinned .more_open .title_focus .on_title .on_more .on_pin .on_full .on_close .on_icon_down`) and `panel_frame(focused, full)`: every panel's 40 header and frame; it folds by its own width (under 520 the kind goes, under 360 the tools join "…"), "Sure?" for 3 s on Close.
- `jump_dialog(field, list, scroll, window)`, `jump_field(state, on_esc)`, `jump_list(rows, active, query, lead, pick)`, `jump_row(id, Lead, title, meta, selected)`: Ctrl K's dialog, 560 wide.
- `crop_view(id, image, place, zoom)` (`.disabled .focus .zoom_focus .on_drag .on_wheel .on_key .on_zoom`), `crop_frame()`: Icon…'s square stage and its zoom range; `range(..)` (slider.rs) the plain range it uses.
- `conn_dot(id, Conn, word, open)`: the top bar's connection dot and word; `reconn_line(id, Reconn::{Busy, Off, Back})`: the 2 line at its foot (the sweep runs only while reconnecting; back fades once), `reconn_still(r, t)` a still picture of it.
- `mark_button(id, open, float, unheard, logo)`: Cru's button, top left; `brand_word()` the name beside it; `boot_mark()`, `sign_in_mark()`, `sign_in_mark_with(compact)`: start-up and signing in.
- `win_row()` and `win_button(id, Ico, tip, close)`: the window's own buttons (Minus, Square, X), Close hovering `bad`; `col_split(id, on)`: a side column's 6 splitter, its line `accent` on hover or drag.
- `MenuRow::pic(letters, image)` and `.dot(tone)`: the project menu's picture before and status dot after.
- `field(state)`: the lone 40 text field (`input` stays the form's 32); `word_button(id, word, tip)`: a 28 icon button holding a word ("Aa"); `ico_button(id, Ico, tip)` and `ico(Ico, size)`: our own icons (`crundi_theme::Ico`).
- `segmented` and its kinds take the arrow keys (`seg::keys`): Left and Right move the focus and wrap, Home and End, Enter or Space picks; the ring shows after a key (`looks::key_focused`, `looks::key_focus`).
- `looks::faded(c, under, ground, o)`: a disabled control with a fill is drawn in flat faded colours (GPUI fades each primitive, so a faded box under faded words dimmed them twice).
- Tokens: `METER_*`, `PIC_*`, `RAIL_*`, `PH_*`, `JUMP_*`, `CROP_*`, `RANGE_*`, `RECONN_*`, `MARK_*`, `SHL_*` (the shell's sizes: the top bar 44, 48 on the phone; the rail, tabs, header, strip and nav; the window buttons, the splitter, Cru's dock width, the shell's menus).

The shell is on these: `rail_avatar`, `sidebar_item`, `project_icon` and
`ecg_mark` are gone (P2b). The old counterparts that stay, unchanged, until
the panels move onto the new ones (then they go): `dashed_button`
(`rail_add`; still in notes, kanban, mindmap), `head_button`, `head_tag`,
`state_badge` (`panel_head`; still in workbench/head.rs and notes). New code
uses the new ones.

Every answer and close of a dialog or menu runs in `cx.defer`, and an ask
that replaces an open one tells the old one "cancelled" after the caller has
returned (ask.rs tests). Retired, each now a thin call to its replacement
(names and signatures kept): `success` = `primary`, `toggled` = `toggle`,
`count_pill`, `chip`, `status_badge` (pill looks), `pill_button`,
`quiet_pill`, `tone_pill`, `tone_outline`, `filter_chip`, `status_pill`
(pill, tag and dot looks), `seg_tabs`, `segmented_icons`, `option_buttons`
(the segmented look), `topbar_act` (the small button), `square_button`,
`tone_button`, `send_button`, `arm_button`, `label_icon_button` (the one
look), `menu_item` / `menu_panel` (the menu's item and card), `dropdown`,
`dropdown_groups`, `pick_menu` (the one menu).

- **Dialogs** (the web's): a press on the scrim closes a dialog, Esc does
  not (a dialog the web closes with Esc, such as Add project or a help sheet,
  handles it in its own keys); the title as written (not in capitals); at
  most 90% of the window tall; a long form opens with `modal_pinned` and draws
  `w::dialog(head, body, Some(foot))`: the head and footer stay in view and
  the body alone scrolls.
- **Danger buttons** (`danger`, an `arm_button` with the danger look) are
  quiet at rest, bordered as `button`, and red on hover or once armed (the
  web's `.svc-btn.danger`, `.dk-btn.armed`): never a red fill at rest.
- **Drag and drop between panels** works as on the web (the owner, 20 Nov):
  a row that carries a reference is a `drag_ref` source (Files, Git, Kanban
  cards and subtasks, Mindmap ideas, Media cards, Notes blocks); a chat's box,
  a terminal's screen and input, a notes page and Cru are `ref_target`s; a
  container that scrolls while something is dragged over its edge uses
  `edge_scroll`.

- Every control's dimensions are the theme's (`T::BTN_H`, `ICON_BTN`,
  `INPUT_H`…); an area never sizes a control (no `.h`, `.px`,
  `.text_size`, `.small()` on a control outside widgets).
- A new control (two areas need it, or it is a control by nature) is its
  own file in `crates/widgets/src/`, asked of the Architect in
  `shared/requests.md`. An existing control's look is extended (a builder
  method), never changed without the Architect.
- Tokens only: nothing is typed into a screen but 0 and `px(1.)` hairlines.

### The test driver

`CRUNDI_TEST_PORT=<port>`: `state` (and `props`, the same), `snapshot` (xwd and ImageMagick; on a PC without them, put `tools/pc-snap` first on PATH: ffmpeg grabs the virtual display),
(xwd under X11), `ui`, `mouse` (move, click, dblclick, tripleclick,
down, up, leave, wheel, `drag` from x,y to toX,toY in `steps`; a `move`
with `buttons: ["left"]`; `mods`), `key`, `resize`. The chat's
`log-texts` gives the log's texts on screen with their rects, the
selection and the clipboard. The window's own `ui`
actions: `check-server`, `sign-in-password`, `sign-out`,
`select-project`, `tab`, `drawer`, `stub`, `dialog-answer`, `menu-pick`,
`toasts-clear`, `toast <info|error|success> <text>`, `window-close` (the ×),
`usage-clock off|on` (the top bar's minute tick held: `test/lib.mjs`
holds it after sign-in, so an idle check never catches it, F122); every other name goes to the areas' `test_ui`
(unprefixed: each in turn; `<area>:<name>`: that area). The state holds
`signedIn`, `online`, `live` (`connects`, `silentDrops`, `streams`),
`projects`, `project`, `tab`, and every area's own (`panes`,
`focusedPane`, `chat`, `entries`, `rows`, `chatState`, `batches`,
`spliced`…; an area's `state()` returns one object whose keys are merged
one level deep with the others', so an area keys its own under a name of
its own, e.g. `{"areas": {"ops": …}}` beside Desktop's `{"areas":
{"desktop": …}}`, F68), and `renders` (each counted view's renders: a view that
should redraw only on its own changes calls `crundi_core::driver::rendered`
at the top of its `render`). The driver never redraws the window.

The window has the keys, as a person's does (F109): at its first command
the driver gives the window the X input focus (under Xvfb there is no
window manager to do it). So focus and blur events, a text box's caret and
`watch_focus` behave as on a display: a box that loses the keys stops its
caret; a focused box blinks until the theme's 10 s rest (`CursorBlink`
with an idle timeout, pushed to gpui_base by `Theme::sync_base`); a focused
terminal's cursor blinks (redrawing its leaf). An idle check therefore
blurs first (or waits out the rest).

## Building and testing

- **Build** on the owner's PC only (never on the Crundi server), only with
  `native-v2/tools/pc-build.sh [cargo args]`: `tools/build.sh` (the shared
  `CARGO_TARGET_DIR=$HOME/.cache/crundi-native-target`, the 20 GB floor,
  `tools/check.sh` first) on the machine's build lock, in a memory cap, with
  `oom_score_adj 1000`, each build timed and its peak recorded. One build at
  a time. `tools/pc-build.sh check -p crundi-chat` checks one crate,
  `tools/pc-build.sh test -p crundi-chat` runs its tests; the whole client
  at most once in a step, when the work is ready to photograph (the
  Director runs the workspace and release builds on the joined tree).
  README.md says the same (F72).
- **The binary**: `$CARGO_TARGET_DIR/debug/crundi-v2` is the last build's,
  whichever worktree made it. A client build also links it (with the
  browser host and CEF's files) into this worktree's own
  `native-v2/.bin/<debug|release>/` (`FROM` says whose); `test/lib.mjs` and
  `tools/measure-pc.mjs` run that copy unless `NATIVE_BIN` / an argument
  says otherwise (F118).
- **Unit tests** are headless (`gpui::TestAppContext` with the
  `test-support` dev feature): the stores, the hub's batching, the rules.
- **End-to-end suites** (`native-v2/test/<area>.mjs` on `test/lib.mjs`)
  run **on the owner's PC only** (never on the Crundi server), under Xvfb
  (`xvfb-run`, inside `dbus-run-session`), each started in a capped group
  of its own (`tools/pc-run.sh`: a 5 GB cap, `oom_score_adj 1000`), against
  a fresh `tools/stub-server.sh <port>` on the step's ports, with the frame
  meter on (`T.frames`); never `test-server.sh --bare` there (the PC's
  `claude` is the owner's own CLI: F142), never the owner's installed
  client, its config or his Claude account. No suite heavy on CEF while a
  Rust build runs. The test servers have their own fresh accounts.
- **Frames**: `ZED_MEASUREMENTS=1` (set by `test/lib.mjs` and
  `tools/smoke.mjs`); `tools/frames.mjs` sums them up. Every suite reports
  the frames of its scrolling and streaming steps and checks idle = 0;
  the 7 ms budget is checked with `CRUNDI_FRAME_BUDGET=1` (the owner's PC,
  release build, when allowed).
- **Disk**: keep 20 GB free on `/`; scratch in one /tmp folder you remove.
- **Before handing off**: your crate builds warning-free, `tools/check.sh`
  passes, your unit tests pass, your suite passes on the PC, and the
  screens you changed are photographed beside the web's at the same size.

## Changing a shared file

Architect's files: the workspace `Cargo.toml` (a new dependency is a
request), `crates/core`, `crates/theme` (outside the area sections),
`crates/widgets`, `crates/shell`, `crates/app`, `tools/`, `test/lib.mjs`,
`ARCHITECTURE.md`, this file, `PLAN.md`. Ask in `shared/requests.md`: one
line (area, file, what and why); work around it in your crate meanwhile.
