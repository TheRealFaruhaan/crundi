# Build spec: Redesign phase 6, Widgets

Base `ac39f817377a` on `dev`. **Two deliveries** (owner, 19 Dec): **Part A (6a)** the kit, the slot frames, the guide, the skill and the rename to "widget", on the web, the compact chat page and Android, with its own UAT and owner's try, ready to merge first; **Part B (6b)** native widgets, built at the same time in files of its own and delivered second. Line numbers are at `ac39f817`.

Sources: `docs/design-system.md` (Rules; Components; Patterns: Widgets, rewritten with this spec: Slot frames, Kit, Native widgets: the components; Tokens and migration, now with `--series-1` to `--series-8`; Decided in phases 1 to 5, especially phase 1's "The widget guide" and phase 2's Q23; Decided in phase 6, the owner's answers of 19 Dec), `docs/redesign-plan.md` (the two rules), `docs/build/redesign-5.md` (what Cru and the shell own), `docs/build/features-that-stay.md` (its new section "Widgets (phase 6)", written with this spec), the owner's reference `crundi_attachments/1797493507946-widget-rules.md` (its restriction and discipline only: no CDN, no `position: fixed`, auto height, no nested scroll, sentence case, two weights, input checks, chart mark rules, a fixed series order; never its format, Tabler icons or palette), the mockup `mockups/workbench-alt-controls.html` `#widgets` at 1440 and 390 and `#sheet` at 390 (`$SHARED/shots/mockup-widgets-1440.png`, `mockup-widgets-390.png`, `mockup-sheet-390.png`; visual reference only), the cards below, and today's code on every client (section 5 lists every widget feature found).

```
RUN=/home/crundi/crundi-factory-worktrees/crundi/run_mxtjj5by64412c
SHARED=/home/crundi/.config/crundi/data/factory-runs/run_mxtjj5by64412c/shared
```

The result. **6a:** every complex widget of today draws as before in the new frames, on the new tokens through `kit.css` with the old names aliased; the chip, dock, inline, cell and tab frames are drawn as the design system's table on the web, the compact chat page and Android (Android gains the inline card it lacks today); chips are rows of the phone's More sheet; `widget_render` shows the new frames; the guide and the skill teach the new kit; every screen, tool, prompt, skill, tour and help text says widget(s) for a widget, with stored keys and endpoints unchanged. **6b:** a native widget, a JSON description built from Crundi's components, draws as plain DOM on the web and the compact page and in Compose on Android, with one look, data binding, layout that reflows by its own width, inputs that save to the widget's store on every client, captures, downloads and actions with no script, nothing drawn while idle; the server lints it against the schema and refuses anything outside it with the reason; an older client shows "needs a newer Crundi".

The phase card `4a9a23c39c24eda6` **T1..T7**, the rename card `ddbc35a858d494a3` **R1..R7**, the native widgets card `b5b22548884531d9` **N1..N9**, in their order:

| | Item | Spec | Part |
| --- | --- | --- | --- |
| T1 | `kit.css` on the new tokens, old names aliased; `c-h`, `c-title`, `c-card`, `c-btn`, `c-dot`, `c-progress`, `c-chip-meter` restyled | 1.1, 3.1 | WS (6a) |
| T2 | GUIDE.md: semantic colours, slot frames table, rules updated | 3.2 | WC (6a); its native part 4.15, PB2 (6b) |
| T3 | crundi-widgets skill updated to match | 3.3 | WC (6a); its native part 4.15, PB2 (6b) |
| T4 | Chip, dock, inline, cell and tab frames drawn as in the spec; chips as rows in the phone's sheet | 1.2, 3.4 to 3.11 | WS, WC, A1 (6a) |
| T5 | `widget_render` shows the new frames; existing widgets render without changes | 3.12, 7.3 | WC (6a) |
| T6 | Android widget views match; checks and tests pass | 3.13, 7 | A1 (6a), A2 (6b) |
| T7 | Native widgets (the N card): spec and schema lint, `"complex": true`, the web, compact page and Android renderers, skill and guide. PC client renderer is phase 8 | 4 | 6b, every part |
| R1 | Web: the tab, toggle, menus, empty states, errors and picker say Widgets/widget | 3.14 | WS (6a) |
| R2 | Compact chat page (`/chat/<id>`) wording | 3.14 | WC (6a) |
| R3 | Android: the screen, model and strings say Widgets/widget | 3.14 | A1 (6a) |
| R4 | Cru ui-nav: the tab is "widgets"; "panels" means workbench panels (no alias) | 3.14 | WC (6a) |
| R5 | Tool descriptions, system prompt, skills and GUIDE.md: no widget called a panel | 3.14 | WC (6a) |
| R6 | Stored keys and endpoints unchanged (or old ones read too) | 3.14, table "Kept" | every 6a part |
| R7 | PC client (`native-v2/`) renamed | **Phase 8: out of this run**, left unticked, the card says so | none |
| N1 | Spec: the component list, the JSON format, data binding and actions, in `docs/design-system.md` and the guide; the schema the server lints against | design system; 4.1 to 4.9, 4.15 | this spec; PB2 |
| N2 | `"complex": true` keeps today's format; existing widgets default to complex; old clients meeting a native widget say it needs a newer client | 4.1, 4.10 | PB2 |
| N3 | Web and compact page renderer (plain DOM, no frame) | 4.11 | PB1 |
| N4 | Android renderer (Compose), matching the web screen for screen | 4.12 | A2 |
| N5 | PC client renderer (GPUI) | **Phase 8: out of this run**, left unticked, the card says so | none |
| N6 | Skill and `widget_guide`: native first, complex only when it needs scripts; `widget_render` checks native widgets too | 4.14, 4.15 | PB2 |
| N7 | Nothing drawn while idle: no appear animation, redraw only on new data | 4.13 | PB1, A2 (review) |
| N8 | Tests: schema lint, each component with sample data on every client, a complex widget unchanged | 7 | every part |
| N9 | One look in the redesign's style: each component designed once in `docs/design-system.md` with a live example on `/dev/style`, built from each client's shared components; the fixed series palette; complex widgets get the tokens through `kit.css`; UAT compares every component side by side (dark only, owner 19 Dec; the PC column is phase 8) | design system; 4.16 | PB1, A2 |

Out of scope (the change request): the other tabs (phase 7), the PC client (`native-v2/`, phase 8: its widget frames, the rename there, the GPUI renderer), pushing, tagging, releasing or restarting the live server.

## 0. Decisions and open questions

### 0.0 Decided by the owner (19 Dec), written into `docs/design-system.md` ("Decided in phase 6")

1. **Two deliveries.** 6a, then 6b, built at the same time in separate files (section 6 says who owns what, and which part lands first where a file is shared).
2. **The card's whole component list, and more.** The expanded list is in 0.1, O1, each with a recommendation; every one is built by default. Inputs include drawing, camera and microphone (4.7).
3. **Dark only.** No light theme for widgets; UAT compares dark only. The card's "light and dark" (N9) reads as dark.
4. **Downloads and exports** (4.8).
5. **Two levels of layout** (4.2): the widget's layout and each component's own options, reflowing by the container's own width, declarative and lintable.
6. **Saving what the person enters** (4.5): inputs bind to the widget's store, the one complex widgets have; forms; write-back through approved actions; captures kept with the widget; `widget_get` and `widget_set_data` read and set them.

### 0.1 The owner's (what he sees; for the Director to relay)

**Decided (owner, 19 Dec): all of O1 to O11 approved as recommended**, including the whole expanded component list with camera video, the node graph and our own calendar (written into `docs/design-system.md`, "Decided in phase 6"). Each line below is now the decision. Pictures of the proposed components: `$SHARED/shots/native-components-1440.png` and `native-components-390.png` (a static drawing on the real tokens; the live page comes with 6b).

| # | Question | Decided (as recommended) |
| --- | --- | --- |
| O1 | **The native component list.** The card's set, kept whole, and the additions he asked for | Build all of these (the look of each is in the design system's "Native widgets: the components"). **Layout:** stack, row, grid (spans), split (sidebar and main), section, tabs, accordion, card (header, body, footer), divider, and `form` (a group of inputs with one submit, 4.5). **Content:** text, heading, metric (stat with delta and spark), key-value list, list, table, badge, progress in five kinds (bar, segmented, ring, gauge, steps), checklist, timeline, calendar, heatmap, countdown, log, code, image, icon, alert, empty state. **Charts:** bar (grouped, stacked, horizontal), line, area (several series, stacked), pie (donut), scatter, spark. **Diagrams:** a limited SVG, a node-and-edge graph. **Inputs:** button, choice (single and multi), text input (text, number, email, url, multiline), date and time, slider, switch, number stepper, rating, colour, file, drawing pad, camera (photo and video), microphone. **Actions:** prompt (with captured files), link, set or toggle state, sort and filter a table, copy, run a named action, a note for Claude, download, save. Three are the costliest; each is still built unless he says otherwise: **camera video** (a recorder of our own on both clients; photo alone would halve it), **the graph** (one layout algorithm written twice, held equal by a fixture), **calendar and date** (our own month grid, since the browser's and Material's pickers show their own look) |
| O2 | **The series palette**, which the design system did not have | Eight colours at one lightness, in this fixed order: blue `#68b2ef`, orange `#e5955d`, teal `#52bfb9`, magenta `#e38ab5`, violet `#b699eb`, yellow `#c0aa54`, green `#7dbd7f`, rose `#e39096`; a ninth series folds into "Other" in `--t3`. All read 7 : 1 or more on `--bg1` and `--bg2`. A chart whose colours mean a status uses `--ok`, `--warn`, `--bad` instead, never mixed with series colours. Tokens `--series-1` to `--series-8`, for charts only (in the design system's token block) |
| O3 | **"Existing widgets render unchanged"** | Every existing widget keeps working with no change to its files: every class and token it uses still resolves. Its look moves to the new palette through the aliases (indigo `#6366f1` accents become `#8b8ef5`, the kit's uppercase section labels become sentence case, the primary button becomes off-white, cards lose their highlight), as the phase card asks. No widget can opt out. Tested with real widgets of this server (7.3) |
| O4 | **The dock's and the inline card's header** | Dock: grid icon, title, meta (a short value the widget names, "3 of 4"), "…" and close. The "…" is a menu: Move to (the slots, ticked), Collapse or Expand, Open in the Widgets tab, Keep. Today's collapse stays: a click on the title, and the menu row. Inline: grid icon, title, meta, "…" (Move to, Open in the Widgets tab), then Open as a pane (new: the widget moves to a pane beside the chat). Today's "Open in the Panels tab" button moves into the "…" |
| O5 | **Two kinds of pin.** Today "Pin" on a widget (Panels tab) keeps it after its task, and "Pin" on a pane header keeps the pane's size and place | The widget's own pin is called **Keep** ("Keep after the task", the `star` icon, on wherever it shows), so "Pin" means the workbench's pin only. Stored as today (`lifecycle: 'pinned'`) |
| O6 | **The Widgets tab** | A 232 list on `--bg1`, one row per widget (status dot, title, a word or badge right: "global", "approve", "error", or where it sits), grouped: In the top bar first (Android's strip of chips today, made a group on both clients), then the rest; the stage on `--bg0` with a 40 bar of small ghost buttons (Move to, Keep, Make global, Refresh, Checks, History, Close or Reopen, Delete) over the widget. Delete asks in the shared dialog, not the browser's. Phone: the list is a strip of chips, the bar's buttons in a "…" sheet |
| O7 | **Chips on the phone** | Rows of the More sheet's Widgets group (phase 2, Q23), each the title and, on the right, the labelled value, or a native widget's chip face (6b), at most 200 wide; a tap opens the widget in a sheet. A complex widget's own face shows in the top bar only (desktop and tablet): drawing it in a sheet row would take a live frame per row on Android, and both clients must match. The design system's "Panels sheet" is this group |
| O8 | **The compact chat page's "Open" buttons.** Today the inline card's "Open in the Panels tab" does nothing there (the page has no tab) | On the compact page, Open in the Widgets tab and Open as a pane open the workbench page (`/?widget=<id>`) in a new tab (on Android's bubble: the app, at the widget). The workbench page learns `?widget=<id>`: the Widgets tab at that widget |
| O9 | **Meta beside the title** (the design system's "mono meta") | A widget names it: `"meta"` in its manifest (a source and path with a format, or a template), or `crundi.meta(text)` from a complex widget's script. No meta, nothing shows |
| O10 | **The camera and microphone.** Where the picture is taken | Inside the widget on every client: a preview with a shutter of our own (the browser's camera on the web and the compact page, CameraX on Android, which the app already has for the QR scanner), so it looks and behaves the same everywhere. The camera is asked for only when the person starts one. On the web over plain http, or where the browser refuses, the widget says why and offers "Choose a photo instead" (the device's picker) |
| O11 | **Saved state on a field** | Saving says nothing unless it takes over 400 ms ("Saving…"); after such a wait "Saved" stays until the next edit or 3 s. A failed save is the field's error line with Retry. Everywhere the same |

### 0.2 The Director's (technical)

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | Geist in a complex widget's frame: the frame's CSP allows only `data:` fonts | Inline both woff2 files as `data:` `@font-face` in the doc, built once and cached (about 190 KB per frame load). No CSP change. The alternative (a font route allowed by the CSP) fails on Android, whose frame has an opaque origin |
| D2 | Where the kit's aliases live | In the frame only: kit.css opens with a `:root` block that gives `--accent` and `--mono` their new values and maps every old name as the design system's scope does, plus frame-only values for the names with no successor (design system, Kit). The app's own `:root` is untouched (the phase 1 guard stays green) |
| D3 | How a client tells a native widget, and what an old client gets | `GET /api/widgets/doc` keeps its shape. For a native widget it adds `kind: 'native'`, `view` (the linted, normalised description), `chipView`, `state`, `storeDefaults`, and keeps `html`: a small complex page in the kit's style saying "This widget needs a newer Crundi. Update the app, or reload this page." (the chip: the `refresh` icon and "Update Crundi"). Old web, compact page, Android and PC clients put `html` in their frame as today, so they show the message and never break. A new client draws `view` when `kind === 'native'`. `publicMeta` gains `kind`. Nothing keys on the client's version |
| D4 | Capability names | 6a: `widget-meta` (the optional `meta` field of `publicMeta` and the doc). 6b: `widgets-native` (the doc's `kind`, `view` and the rest; `POST /api/widgets/upload`; `GET /api/widgets/file`; store-bound inputs; the `sqlite` and `file` write actions). One name for 6b because it ships as one. A new client with an older server: no `kind` arrives, every widget is complex, nothing changes; the download and upload controls never appear because no native widget does |
| D5 | Where the schema and the lint live | One data file, `src/widget-runtime/native-schema.json` (every component, its fields, their types and allowed values), read by `src/widget-native.js` (`lintNative(manifest) → { ok, errors, warnings, view }`, pure, no I/O). It runs whenever the source is written or saved (`widget_open`, `syncSource`) and on every doc build; errors go into `problems` and `faults` as today, and an invalid native widget's doc has `view: null` and the reason, which every new client draws as the failed state |
| D6 | The graph's layout must be the same on both clients | One deterministic algorithm, written in the web module (`CrundiNative.layoutGraph`) and ported to Kotlin, held equal by `scripts/fixtures/native-widgets/graph-layout.json` (inputs and exact positions): longest-path layers, then one barycentre pass down and one up, ties by input order; sizes from the design system, a node's width from its text's length in characters (never measured, so both clients agree; the fixture's comment has the formula). The reference is `layoutGraph` in `src/widget-native.js` |
| D7 | The limited SVG on Android (no SVG in Compose) | Our own small reader of the allowed elements into `Path`s drawn on a Canvas (`androidx.core.graphics.PathParser` for `d`), text with the text measurer. No new library. The lint limits SVG to what both readers draw |
| D8 | Date and time pickers | Our own calendar (the `calendar` component in a popover, a sheet on the phone) and two mono fields for the time, on both clients, so no browser or Material picker look shows |
| D9 | One web renderer for the workbench and the compact page | `app/vendor/crundi-native-widgets.js` (window `CrundiNative`), loaded by both pages; `crundi-widgets.js` calls it from `createView` when the doc is native. CSS in `src/design-system/widget-native.css` (`wv-`), carried by both pages with the frame CSS |
| D10 | `widget_render` for native widgets | The harness page loads the same renderer module and CSS and draws the view in the page (no frame), with the same frames and fixtures; the layout checks of `lint.js` run against the widget's root (it gains a `root` argument); the schema's problems head the report |
| D11 | Where uploads are kept | `<dataDir>/widgets/<projectKey>/<id>/files/`, beside the widget's store (4.7): 20 MB a file (60 MB a video), 200 MB a widget; deleted with the widget, copied with it by `widget_scope`. Not `crundi_attachments`: the project folder is the person's, and the owner asked for them to be kept with the widget |
| D12 | The file route for images and downloads | A new `GET /api/widgets/file` scoped to the widget (its source folder, its `files/` and its project folder, nothing outside, no grant can widen it). The project-wide `/api/files/download` takes absolute paths for the owner, so a widget's data could name any file through it |
| D13 | Folded chips and hidden frames | A chip folded into "Widgets n" (or hidden on the phone) has its frame removed, not hidden with `visibility`: today's `shl-chips--all` keeps live frames running unseen. Its labelled value still comes from the data events |
| D14 | PC builders | Two: PB1 the web renderer (large, self-contained, its tests end to end in Chrome) and PB2 the native server (schema, lint, doc, render, upload and file routes, write actions, GUIDE and skill native parts, seeds). If the PC is offline, either moves to a server builder rather than wait (change request) |
| D15 | Android file and class names | Kotlin names stay (`Panels.kt`, `PanelsApi`, `PanelFrame`); only what a person sees changes. Renaming files would churn every import for nothing a person sees |

## 1. Shared pieces (built first; everyone builds against this section)

### 1.1 Tokens

- **The series palette** (O2): `--series-1` to `--series-8` join the first token block of `src/webapp-html.js` (after `--h-row`, H:≈101 region) and `DS_TOKEN_NAMES` in `src/design-system.js` (34 to 46), in that order; `scripts/test-design-system.mjs` checks the block against the list (WS). Android: `DsColors.Series1` … `Series8` and `DsColors.series: List<Color>` in `ui/theme/DsColors.kt` (A1). `guideTokenLines` lists them.
- **The kit's alias block** (D2, WS): the first rule of `kit.css`:

```css
:root {
  --accent: #8b8ef5;  --mono: "Geist Mono", ui-monospace, "Cascadia Code", monospace;
  --bg-primary: var(--bg0); --bg-secondary: var(--bg1); --bg-tertiary: var(--bg2); --bg-card: var(--bg2); --bg-hover: var(--bg3);
  --border: var(--line-2); --border-subtle: var(--line);
  --text-primary: var(--t1); --text-secondary: var(--t2); --text-muted: var(--t3);
  --green: var(--ok); --yellow: var(--warn); --red: var(--bad); --green-dim: var(--ok-dim); --yellow-dim: var(--warn-dim); --red-dim: var(--bad-dim);
  --radius: var(--r-card); --radius-sm: var(--r-ctl);
  --shadow-sm: none; --shadow-md: var(--shadow-float); --shadow-lg: var(--shadow-float);
  --ring: 0 0 0 2px var(--accent); --glow: none;
  --accent-hover: var(--accent); --accent-dim: rgba(139,142,245,.14); --accent-grad: var(--t2); --surface-hi: none; --sky: var(--cru-listen);
}
```

  `--bg-primary-rgb` (read by `lint.js` 59) is set to `14,15,17`. `guideTokenLines` (`src/widget-api.js` 51 to 59) stops leaving out `DS_TOKEN_NAMES` and lists the new names first, then the old ones under a line "Older names, kept as aliases" (WC).
- **The frame document** (WS for kit.css; WC for `src/widget-doc.js`): the doc's style block becomes `@font-face` (D1) + `:root{tokens}` + kit.css. `FALLBACK_TOKENS` (`widget-doc.js` 77 to 83) gains the new names.

### 1.2 Frame names (WS writes the CSS; WC and A1 build to the same anatomy)

Web, in a new `src/design-system/widgets.css` (`WIDGETS_CSS` in `src/design-system.js`, carried by the workbench after `CHAT_CSS` and by the compact page after its chat CSS; the frame classes are inside the `ds` scope), prefix `wf-` (checked free):

| Class | What |
| --- | --- |
| `wf-card` | The card frame (dock, inline, popover): `--bg2`, 1 px `--line`, radius 12 |
| `wf-card--dock`, `wf-card--inline`, `wf-card--pop` | Where it sits; `--dock` gets `margin: 8px 8px 0` and the side form `wf-card--side` (a chat panel 900 or wider: a 400 column, 42% at most, left hairline) |
| `wf-head` | The 36 header: `wf-head__ic` (grid 14 `--t3`), `wf-head__t` (13/500), `wf-head__meta` (12 mono `--t3`), `wf-head__tools` (`ds-ib ds-ib--row`) |
| `wf-body` | The body: complex → the frame `wf-frame`; native → `wv-root` |
| `wf-collapsed` | The dock folded to its header |
| `wf-alert` | The approval line and the failed state (the `ds-alert` look; `--warn` for approval) |
| `wf-chip` | The top-bar chip (replaces `wg-chip` and shell.css 95 to 103): `wf-chip__dot`, `wf-chip__l`, `wf-chip__v`, `wf-chip__face` |
| `wf-tab`, `wf-tab__list`, `wf-tab__bar`, `wf-tab__stage` | The Widgets tab |
| `wf-pick` | The pane picker |

Media (`show_*`) keeps its `wg-` classes: not widgets (W 132 to 201, 736 to 1291 untouched).

Android (A1, in `ui/panels/`): `WidgetCardFrame(kind: Dock|Inline|Pop, icon, title, meta, tools, collapsed, body)`, `WidgetHead`, `WidgetChip` (replacing `TopChip`'s widget use), all on `DsColors`/`DsType`/`DsDimens` and `ui/ds` (`DsIconButton(row = true)`, `DsMenu`, `DsAlertLine`, `DsBottomSheet`, `DsRow`, `DsTabs`, `DsDialog`). The old `PanelHeader`, `CrundiButton`, `StatusBadge` and `CrundiColors` leave these screens.

### 1.3 Meta and Keep (O4, O5, O9)

- Manifest `meta`: a template string (`"{{task.progress.done}} of {{task.progress.total}}"`) or `{ source, path, format }`; `widget_open` takes `meta` too (WC adds it to the schema, `src/mcp-tools.js` 545 to 565). `publicMeta` (`widget-api.js` 134 to 150) gains `meta` (the template or object); the client works out the value from the data it already has (the same path reader as the chip's value), so no extra request. A complex widget may also call `crundi.meta(text)` (`runtime.js`: posts `{ t: 'meta', text }`, 80 characters at most); the host shows the latest, until the frame reloads. Capability `widget-meta` (D4).
- **Keep** is the UI word for `lifecycle: 'pinned'`; `/api/widgets/user` keeps `{ pinned }`.

### 1.4 The native format (6b; frozen by PB2 first, section 6.2)

Section 4.1 to 4.9 is the format; `src/widget-runtime/native-schema.json` is its machine copy and `scripts/fixtures/native-widgets/` its samples. PB2 lands both before PB1 and A2 build components; PB1 and A2 can start on layout, binding and formats from this document at once.

### 1.5 Names, keys and events

- **Kept, unchanged** (R6): every `/api/widgets*` route and field; the SSE event `widget` and its kinds; the tab id `widgets` (`data-tab`, `UI_TABS`); `crundi_wb_cells` and `crundi_wb_mosaic` entries `widget:<id>` and `{ kind: 'wpick' }`; Android prefs file `crundi-panel-panes` and `crundi.workbench` (`wb.cells.*` with `kind: "widget"`); Android `Area.Panels`'s id `"panels"` (its label changes); MCP tool names (`widget_*`); `lifecycle: 'pinned'`; `slot` values; `crundi.*` runtime names. No key is renamed, so nothing is read two ways.
- **New**: manifest and `publicMeta` `meta` (6a); `kind`, `view`, `chipView`, `state`, `storeDefaults` on the doc, `kind` on `publicMeta`, routes `POST /api/widgets/upload` and `GET /api/widgets/file`, action kinds `sqlite` and `file` (6b). The `store` SSE kind already reaches every copy.
- Web per-device keys: none new.

## 2. Server and capabilities

Backwards compatible both ways; `MIN_CLIENT` and Android's `MIN_SERVER` are not raised.

### 2.1 6a (WC)

- `meta` (1.3): `widget-store.js` `upsert` (466 to 495) keeps it (≤ 200 characters as a string, or `{ source, path, format }`); `publicMeta` sends it; `widget_open` takes it.
- `widget-doc.js`: fonts (D1), tokens (1.1), the harness (3.12); the frame's `<title>` fallback "Widget".
- `widget-render.js` 134: "This widget has no chip face. …".
- The rename of every server string (3.14).
- `src/client-version.js`: `'widget-meta'` after `'cru-workings'` (549), with its comment; `scripts/test-client-version.mjs` asserts it comes after `cru-workings`.

### 2.2 6b (PB2)

- `src/widget-native.js` (new): `isNative(manifest)`, `lintNative(manifest) → { ok, errors: [{ at, message }], warnings, view, chipView }`, `fallbackHtml({ chip })`, `writeActionPlan(action, params)`.
- `src/widget-runtime/native-schema.json` (new).
- `widget-doc.js` `buildDoc`: for a native widget returns the fallback page as `html` (D3) and leaves the frame parts out; `widget-api.js` `/doc` (274 to 286) adds `kind`, `view`, `chipView`, `state`, `storeDefaults`; `publicMeta` adds `kind`.
- `POST /api/widgets/upload` and `GET /api/widgets/file` (4.7, 4.8) in `widget-api.js` `handleHttp`, after `/rollback` (343 to 347).
- `frameCall` (199 to 243): action kinds `sqlite` and `file` (4.5); `privileged()` (`widget-store.js` 395 to 418) lists them, so they need the owner's approval.
- `widget_set_data` gains `store: { key: value }` (sets store keys, tells `store`); `widget_get` returns the store, the files (name, size, absolute path) and the events; `widget_open` and the GUIDE describe `view`.
- `widget-store.js` delete removes `files/` with the state (it already removes the state folder; a test holds it); `moveScope` copies it.
- `src/client-version.js`: `'widgets-native'` after `'widget-meta'`, with its comment; ordering asserted.

## 3. Part A (6a): kit, frames, guide, skill, rename

### 3.1 kit.css (T1, WS)

`src/widget-runtime/kit.css`, as the design system's "Kit": the alias block (1.1); body `font-family: var(--sans)`, 13/1.5, `--t1` on `--bg0`; `c-h` 12/400 `--t3`, no transform or tracking; `c-title` 15/500; `c-stat-label` 12/400 `--t2` (no uppercase); `c-stat-value` 22/500 mono tabular (20 narrow); `c-card` `--bg2`, `--line`, radius 12, no shadow; `c-btn` 32, radius 8, 13/500, `--bg2` + `--line-2`, hover `--bg3`, press scale .98; `primary` `--t1` fill, `--bg0` text, hover `#fff`; `ghost`; `danger` `--bad` label; `small` 28 / 12; focus: 2 px `--accent` outline, offset 2 (no box-shadow ring); `c-input` 32, radius 8, `--bg2` + `--line-2`, invalid `--bad` border; `c-tabs`/`c-tab` the segmented control; `c-badge` 20, radius 6, `--bg3`, 12 `--t2`, tones on their `-dim`; `c-dot` 6, `pulse` the live dot's slow pulse (the design system's, not the indigo ring), stopped under reduced motion; `c-progress` 4 (`thick` 6), radius 2, `--bg3` track, `--t2` fill, `transition: width 180ms var(--ease)`; `c-chip-meter` the same neutral; `c-table` head 12/400 `--t3` sentence case on `--bg1`; `c-log` mono 12 on `--bg1`; `c-skel` still `--bg3` (no animation); `c-empty`, `c-error` (the alert line's `--bad` look); scrollbars thin `--line-2`. Every class name stays (no widget breaks); every rule reads only new names. Mobile sizes (`html[data-platform="mobile"]`) stay: 44 targets.

### 3.2 GUIDE.md (T2, WC)

`src/widget-runtime/GUIDE.md`: "panel" goes (3.14); the Design section's semantic line becomes the design system's ("`--ok` good or done, `--warn` waiting, `--bad` failed; `--t2` labels, `--t3` meta only; the accent is focus and selection, never a fill; status colours mean one thing; charts take `--series-1` to `--series-8` in order"); the token list is the new names first (1.1); the kit classes list matches 3.1 (`c-h` "section label, sentence case"); a **Slot frames** table (the design system's, with what the host draws so the widget does not repeat it: the title and meta are in the header, so a widget does not draw its own title row in a dock or inline card); **Rules** add: sentence case, two weights, nothing under 11, no `position: fixed`, height fits content, no scroll inside (sideways for wide tables only), check required input with an inline error, motion only for live things and none while idle, no remote fonts or CDN; `crundi.meta(text)` and `meta` documented; "Keep" for the lifecycle. 6b adds the native part (4.15) as its own file.

### 3.3 The skill (T3, WC)

`skills/crundi-widgets/SKILL.md` is the only copy (no `src/widget-runtime/SKILL.md` exists; `scripts/test-skills-ship.mjs` holds the shipping). 6a: "panels" go from the description (3, 46): "Build live widgets inside Crundi …", the triggers keep "panel" and "dashboard" as words a person may say ("or when they say "widget", "dashboard", "panel", …"); the frames and the kit as 3.2. 6b adds "native first" (4.15).

### 3.4 Chip (T4)

Web (WS): `paintChips` (W 1324 to 1374) builds `button.wf-chip` (28, padding 0 10, radius 8, 1 px `--line`, 12 `--t2`; hover `--bg2`; press `--bg3`): `wf-chip__dot` (6, the tone when the chip names one: `chip.tone` `{ path, map }`, optional new field, else none), `wf-chip__l` (`--t3`), `wf-chip__v` (mono `--t1`, 60 characters at most), or `wf-chip__face` (a complex widget's live face, 24 high, 16 to 260 wide; a native widget's `chipView`, 6b). "approve": a `--warn` badge (`ds` badge look) after the value. Title and label: "<title>" (", waiting for your approval"). Folding (phase 2 Q23, `shlChips` H 6878 to 6902): unchanged rules; a folded chip's frame is removed (D13: `shl-chips--all` at shell.css 102 to 103 goes). The fold menu's rows (H 6897): the `grid` icon, the title and the value as the row's value. Popover (`openPop` W 1389 to 1405): `wf-card wf-card--pop` (440 × 560, under the top bar, right 12, the shadow, `--line-2`), header as 1.2 with "…" (Move to, Open in the Widgets tab, Keep) and close ("Close"); Esc and a press outside close it. Phone: the More sheet's Widgets group (H 13378 to 13379) rows: `grid` 18, the title, the labelled value right (or, in 6b, a native chip face; at most 200; O7); a tap opens the widget in a `ds-sheet` (its head: title, meta, "…"; the body the widget). Compact page: no chips (it has no top bar; unchanged).

Android (A1): `TopChip` (`Shell.kt` 608 to 625) for widgets becomes `WidgetChip` (as above; `DsDimens.TopChipMaxW` 260 stays); the fold `ChipFold` (628 to 649) rows likewise; phone More sheet rows (`Shell.kt` 1334 to 1335) gain the value on the right (`DsSheetRow(value = …)`; a complex face is not drawn in a sheet row on Android, only the labelled value: **the same on the web's phone rows**, so the two match: a phone row shows the labelled value, a face only in the top bar); `PanelChipsPopover` (`Panels.kt` 538 to 599) becomes the card frame on a tablet and a `DsBottomSheet` on the phone, "All panels" → "All widgets".

### 3.5 Dock (T4)

Web (WS, `syncDock` W 600 to 688): `wf-card wf-card--dock` first in the chat's body (side form at 900 and wider, as today's `wg-side`); header 1.2: title click toggles collapse; tools: "…" (`ds-ib--row`, "More", `aria-haspopup="menu"`) opening a `ds-menu` (Move to ▸ the movable slots with ticks; Collapse or Expand; Open in the Widgets tab; Keep or Kept), close (`x`, "Close widget"). Today's tools row and `<select>` go (their jobs are in the menu). Height: as today (≤ 44% of the chat body less the header); the collapsed state is the 36 header. Compact page (WC, `crundi-chat-page.js` 361 to 368): the same frame (the page loads `widgets.css`), the menu a sheet on the phone; "Open in the Widgets tab" per O8.

Android (A1, `PanelDock` / `DockHead`, `Panels.kt` 491 to 529): `WidgetCardFrame(Dock)`; the title in sentence case (today's `uppercase()` goes); "…" a `DsMenu` (tablet) or `DsBottomSheet` (phone) with the same rows; close "Close widget". The 42% cap stays.

### 3.6 Inline (T4)

Web (WS, `inlineNode` W 692 to 705; the compact page uses it through `toolExtra`): `wf-card wf-card--inline`, max 460 wide, height to content up to 460 then the body scrolls; header: icon, title, meta, "…" (Move to, Open in the Widgets tab), Open as a pane (`max`, "Open as a pane": `POST /api/widgets/user { slot: 'cell', closed: false }`, and the workbench places it beside the chat as `beside: 'right'` does, `placeNewWidgetCells` H 8873 to 8890). On the compact page, O8.

Android (A1): **new**: `ChatLog.kt` draws a `widget_open` tool call with `slot: 'inline'` (when done) as `WidgetCardFrame(Inline)` with `PanelFrame(autoHeight, maxHeight = 460.dp)`, in the transcript where the call is, as the web does (H 8909; the chat page's 261). Open as a pane on a phone opens it as a pane in the workbench and switches to it.

### 3.7 Cell (T4)

Web (WS, `cellHeadHtml` W 548 to 569; `mountCell` 583 to 594): the panel header (`panelHeadHtml`), icon `grid`, title, kind "Widget", tools: Refresh (`refresh`, "Refresh"; was "Reload"), the "…" rows: Move to… (a submenu of slots), Open in the Widgets tab, Keep, separator, Split right, Split down, Move left, Move right; Pin (the pane's), Full screen, Close ("Close widget"). The raw `shl-ph__slot` select (W 548 to 594) and its phone hiding (W 277; H 9375 to 9377) go: on the phone the sheet has Move to…. The approval badge stays after the title. The picker (`paintPicker` W 1413 to 1442; header H 8834): "Choose a widget to open here", rows `ds-row` (icon, title, a `--t3` word right: "closed", "already open", "docked to a chat", "in the top bar", "in the Widgets tab"), the open one unavailable with "Already in the workbench"; empty: "No widgets in this project yet" / "Ask Claude for one in a chat: "make a widget showing…", or "show me a live widget of this task"."

Android (A1): `PaneHead("grid", title, "Widget", …, "Close widget")` (`PaneFrame.kt` 184); its menu (692) gets Move to…, Open in the Widgets tab, Keep before today's rows; `PanelPicker` (`Panels.kt` 440 to 466) as the web's.

### 3.8 The Widgets tab (T4, R1)

Web (WS, `mountTab` W 1584 to 1597, `renderTabList` 1461 to 1481, `paintTabBar` 1483 to 1522, `showPane` 1524 to 1575): as O6: `wf-tab` with `wf-tab__list` (232, `--bg1`, right hairline; group heads 12 `--t3` "In the top bar", "Widgets"; rows `ds-row ds-row--click`: status dot (`--ok` open, hollow closed, `--bad` with faults, `--warn` needs approval), title, right: badge "global" / "approve" / "error" or the slot word), `wf-tab__bar` (40, the title 13/500, then `ds-btn ds-btn--sm ds-btn--ghost`: Move to (menu), Keep/Kept, Make global/Global (or the "global · from <project>" note with its tooltip), Refresh, Checks, History, Close/Reopen, Delete in `--bad`), `wf-tab__stage` (`--bg0`; Checks and History panes in `ds-card`s; History rows `ds-row` with "Restore" small buttons). Delete: the shared dialog ("Delete "Server"?", "Its source files go too. This cannot be undone.", Cancel, Delete in `--bad`), replacing `window.confirm` (W 1520). Phone (≤ 640): the list becomes a `ds-strip` of chips (today's horizontal strip, W 258 to 270), the bar's buttons go into a "…" sheet (a `ds-ib` at the bar's end). Tab button (H 2731): `grid` icon, "Widgets", title "Widgets built by Claude". + menu (H 2757), empty leaf (H 8603) and phone Workbench sheet (H 13400): "Widget", title "Open a widget Claude built". `loadWidgetsTab` failure (H 8894): "Widgets did not load. Reload the page." Empty: "No widgets yet" + today's sentence; no project: "No global widgets yet" + "Select a project to see its widgets. Any of them can be made global from here, to show in every project." Closed: "This widget is closed." / "Reopen it to see it here and wherever it was placed." Deep link `?widget=<id>` (O8): on load, `switchTab('widgets')` + `selectInTab(id)` (WS, near H 6192's `selectInTab`).

Android (A1, `PanelsScreen` `Panels.kt` 125 to 199 and on): the same layout from `ui/ds` (list in a `DsRow` column on a tablet, a `DsStrip` on the phone), the "In the top bar" `ChipStrip` (202 to 227) becomes the list's first group on both clients (O6), the bar's tools as small ghost `DsButton`s (tablet) or a `DsBottomSheet` (phone), Delete in `DsDialog`; `Area.kt` 23: label "Widgets", icon `grid`, id `panels` kept.

### 3.9 Approval, errors, did not start (T4)

Web (WS, `grantNode` W 441 to 466; `createView` 347 to 351): `wf-alert` as the design system's "Approval"; the failed doc: `wf-alert` `--bad`, "This widget could not be loaded: <server's words>" with Retry; the iframe's title the widget's title, fallback "Widget". Android (A1, `GrantBanner` `PanelFrame.kt` 405 to 423, the stall banner 282 to 294): the same words on `DsAlertLine`.

### 3.10 Phone (T4)

At 640 and under on the web and under 641 dp on Android: chips are More sheet rows (3.4); a dock is the full-width card under the strip's panel header area (as today), its "…" a sheet; a cell is a panel (its "…" the panel's sheet with Move to…); the tab as 3.8; the chip popover a sheet. Every desktop control has a home (Move to, Keep, Open in the Widgets tab, Refresh, Checks, History, Delete).

### 3.11 The compact chat page (T4, R2; WC)

`src/chat-page.js` carries `WIDGETS_CSS` (after `chatCss`, 89) and the frames: dock (3.5) and inline (3.6), the approval and error lines (3.9); `crundi-chat-page.js` 361 comment "Widgets docked to this chat …"; `configure` (1657 to 1665) gains `openTab(id)` → `window.open('/?widget=' + id, '_blank')` (O8; on Android's bubble the page runs in the app, which opens its own workbench at the widget through the existing `crundi://` hand-off if present, else the same URL). Nothing else: the page has no chips or tab (it is a chat window).

### 3.12 widget_render (T5, WC)

`src/widget-doc.js` `HARNESS_CSS` (241 to 272) and `buildHarnessPage` (296 to 350) draw the new frames from the real `DS_CSS` + `WIDGETS_CSS` (no copy of the frame look): dock (above a sample chat; beside it at 900 and wider), inline (in a sample transcript, max 460), chip (the top bar with `wf-chip`; phone: the More sheet's Widgets group with the row), cell (the panel header with "Widget"), tab (the Widgets tab's bar and stage). Words: `TAB_ICONS` (274) "Widgets"; 308 "Progress is in the widget."; 321 "Widgets"; 323 "Another widget"; 329 "Tapping it opens the whole widget." Frame sizes (`FRAMES` 228 to 239) unchanged. The meta shows when the widget names one. Fonts real (D1).

### 3.13 Android (T6; A1)

Everything above on Android, in `ui/panels/` (`Panels.kt`, `PanelsModel.kt`, `PanelFrame.kt`), `ui/shell/Shell.kt` (chips, fold, More rows), `ui/workbench/PaneFrame.kt` 184 and 692, `ui/workbench/Panes.kt` 29 (`PaneKind.Panel` label "Widget"), `WorkbenchController.kt` 96, 108, 397, `ui/chats/ChatLog.kt` (inline, 3.6), `api/model/Panels.kt` (`SLOT_LABELS` 200 with "inline" added: "Inline in chat"; `meta`), `ui/theme/DsColors.kt` (series, 1.1). `PanelFrame`'s WebView host is unchanged except its host page's `title="Widget"` (107 to 120) and the strings. Screens move to `DsColors`/`DsType`/`DsDimens` and `ui/ds`. Roborazzi pictures (7.2).

### 3.14 The rename (R1 to R6)

"Panel" means a workbench panel only. Every string below changes; the owner of each file changes it. "Pin" for the widget's lifecycle becomes "Keep" (O5).

| Where | Today | Becomes |
| --- | --- | --- |
| H 2731 | tab "Panels", title "Panels built by Claude" | "Widgets", "Widgets built by Claude" |
| H 2757, 8603, 13400 | "Panel", "Open a panel Claude built", "Add Panel" | "Widget", "Open a widget Claude built", "Add a widget" |
| H 8894 | "Panels did not load. Reload the page." | "Widgets did not load. Reload the page." |
| H 12979 to 12980 | strip chip fallback "Panel" for a widget pane | the widget's title, fallback "Widget" |
| W 32 | `SLOT_LABEL`: "Panels tab only" | "Widgets tab only" (the others stay: "Docked to chat", "Workbench pane", "Inline in chat", "Top bar chip") |
| W 309, 354 | frame title "Panel" | the title, fallback "Widget" |
| W 350 | "This panel could not be loaded." | "This widget could not be loaded." |
| W 443 | "This panel is asking for more …" | "This widget is asking for more …" |
| W 525 | "Could not update the panel" | "Could not update the widget" |
| W 532 to 533 | "Where this panel sits" | gone with the select; the menu row "Move to" |
| W 567, 642 | "Close panel" | "Close widget" |
| W 698 | "Open in the Panels tab" | "Open in the Widgets tab" (in the "…") |
| W 1419 to 1423 | "No panels in this project yet", "make a panel showing…", "show me a live panel of this task", "Choose a panel to open here" | "No widgets in this project yet", "make a widget showing…", "show me a live widget of this task", "Choose a widget to open here" |
| W 1430 | row words "top bar", "Panels tab" | "in the top bar", "in the Widgets tab" |
| W 1492 | "Pinned"/"Pin", "… Click to unpin.", "Keep this panel after the task is done" | "Kept"/"Keep", "Kept after the task. Click to let it go with the task.", "Keep this widget after the task is done" |
| W 1496 to 1511 | "Show this panel in every project …", "A global panel. …" | "widget" for "panel" |
| W 1514 to 1517 | "… of this panel", "Close this panel …", "Show this panel again" | "widget" |
| W 1518 to 1520 | "Delete this panel and its files", confirm | "Delete this widget and its files", the shared dialog (3.8) |
| W 1534, 1537 | "… checked this panel.", "… renders a panel …" | "widget" |
| W 1571, 1588, 1590 | "This panel is closed.", "No global panels yet.", "Select a project to see its panels. …", "No panels yet" | "widget(s)" (3.8) |
| Android `Panels.kt` 176, 179 to 189, 205, 306, 313 to 315, 339, 362, 366, 384, 430, 443, 446 to 449, 526 to 527, 582 to 594 | "Panels", "global panels", "N panels · …", "Loading panels…", "No global panels yet", "Pick a project to see its panels …", "No panels yet", "In the top bar", "This panel is closed.", "Delete panel", "Where this panel sits", "… checked this panel.", "… renders a panel …", "Each time Claude saves this panel …", "Could not open the panel: ", "No panels in this project yet", "make a panel showing…", "Choose a panel to open here", "Close panel", "Panels", "No panels in the top bar. …", "All panels" | "widget(s)" in each; "Where this panel sits" → the "Move to" row; "All widgets" |
| Android `PanelFrame.kt` 292, 411, 435 | "This panel did not start.", "This panel is asking …", "panel HTML" | "This widget did not start.", "This widget is asking …", "widget HTML" |
| Android `PanelsModel.kt` 56 to 59, `api/model/Panels.kt` 200 | "top bar", "Panels tab", "Panels tab only" | "in the top bar", "in the Widgets tab", "Widgets tab only" |
| Android `WorkbenchController.kt` 96, 108, 397; `Panes.kt` 29; `Area.kt` 23 | "Panel", "Could not close the panel", `PaneKind.Panel` "Panel", tab "Panels" | "Widget", "Could not close the widget", "Widget", "Widgets" |
| `src/system-prompt.js` 75 | "A widget is a live panel you design …" | "A widget is a live view you design …" |
| `src/mcp-tools.js` 392, 553, 609 | "build a panel (widget_*)", "full-size in the Panels tab", "asks for a panel to be available everywhere" | "build a widget (widget_*)", "full size in the Widgets tab", "asks for a widget …" |
| `src/workers-chats.js` 616 | "asks for a panel …" | "asks for a widget …" |
| `src/widget-render.js` 134 | "This panel has no chip face. …" | "This widget has no chip face. …" |
| `src/voice/tools.js` 403 | "The widgets (live panels Claude built …)" | "The widgets (live views Claude built …)" |
| `src/voice/ui-nav.js` 78, 92 | "widget (a panel id)", "A panel (widget) id: the Panels tab opens at it" | "widget (a widget id)", "A widget id: the Widgets tab opens at it". `UI_TABS` keeps `widgets` and gains no `panels`; `list_panels` stays (workbench panels: chats and terminals), its description says so |
| `skills/crundi-widgets/SKILL.md` 3, 46; `GUIDE.md` 169 to 247 (15 lines) | "panel(s)" for a widget | "widget(s)" |
| `widget-doc.js` 274, 308, 321, 323, 329, 345 | harness "Panels", "panel" | "Widgets", "widget" (3.12) |
| Code comments (`widget-api.js` 142, 205 to 206; `runtime.js` 13 to 15, 334, 358 to 359; `kit.css` 187 to 190) | "panel" for a widget | "widget" (not seen, but read by the next builder) |
| What's new | none of the steps names the Panels tab | nothing to change; 8 adds the new steps |

Left as they are (workbench panels): "Jump to a panel, card or chat", the jump group "Panels", "Open panels", "Drop a panel here or launch a new one", "New panel", "Close panel" on chats, terminals and other panes, "Add a panel", "Layouts: how the panels are grouped into columns", "Give every panel the same room", Cru's "Dock as a side panel", the factory's "Team panel", and `list_panels`. Tests: `scripts/test-widget-words.mjs` (7.1) greps every file above for `panel` in a widget string.

### 3.15 /dev/style (WS)

`src/style-page.js`: a section `#widgets` after `#cru` ("Widgets: the five frames, the kit and the chip"): the chip (labelled, with a spark face, folded "Widgets 3", approve), the dock (open, collapsed, its menu open), the inline card, the cell header, the tab (list, bar), the approval line, the failed state, the phone's More sheet rows; and a complex widget's frame drawn with the kit (`c-card`, `c-h`, `c-title`, `c-btn` primary and default, `c-badge` tones, `c-dot`, `c-progress`, `c-chip-meter`, `c-table`), so the kit is seen on the page. A `DECIDED_6` list from "Decided in phase 6".

## 4. Part B (6b): native widgets

The look of every component is in `docs/design-system.md` ("Native widgets: the components"); this section is the format, the behaviour and the code. Every name below is in `native-schema.json`, so the lint can refuse anything else.

### 4.1 The format (N1, N2)

A widget is **native** when its `widget.json` has `view` and does not say `"complex": true`. It is **complex** when it says `"complex": true`, or has no `view` (every widget of today, and a push-only widget with only `index.html`). A native widget needs no `index.html`; one that has both gets a warning ("index.html is not used: this widget is native. Set "complex": true to use it.").

```json
{
  "title": "Server",
  "slot": "cell",
  "icon": "server",
  "density": "regular",
  "meta": "{{stats.cpu.pct|pct}}",
  "sources": { "stats": { "kind": "crundi", "what": "stats" } },
  "actions": { "note": { "kind": "file", "path": "./notes.jsonl", "write": "append-json" } },
  "store": { "threshold": 80 },
  "state": { "tab": "cpu", "expanded": false },
  "chip": { "view": [ { "type": "text", "text": "CPU", "tone": "meta" }, { "type": "text", "text": "{{stats.cpu.pct|pct}}", "mono": true }, { "type": "chart", "kind": "spark", "series": [ { "values": "stats.history.cpu" } ] } ] },
  "view": { "type": "stack", "children": [ "…components…" ] }
}
```

- Today's fields keep their meaning (`title`, `slot`, `icon`, `sources`, `actions`, `allow`, `background`, `chip` with `source`, `path`, `label`).
- `density`: `regular` (default) or `compact`.
- `store`: defaults for store keys (used while a key has never been saved).
- `state`: local keys, per copy, never saved (the shown tab, an expanded layout, a filter); reset when the copy reloads.
- `chip.view`: a native chip face: a list of `text`, `icon`, `badge`, `chart` (`kind: "spark"`), `progress` (`kind: "bar"`, 34 × 5) only, on one line, 24 high, 11.5 text.
- `view`: one component (usually a layout). Limits: depth 12, 600 components, the manifest 64 KB (today's `LIMITS.manifest`).
- `when` (owner, 19 Dec): `[{ "if": <condition>, "do": <a sound or speak action, or a list of them> }]`, at most 20: sound or speech when a condition becomes true (4.5). The doc carries it beside `view` (4.10).

**A component** is `{ "type": "<name>", …its options…, "children": [ … ] }` (or the named slots a layout has: `header`, `body`, `footer`, `sidebar`, `main`, `items`). Common options on every component: `id` (unique, for checks and sort), `show` / `hide` (a condition, 4.3), `span`, `rowSpan`, `width`, `minWidth` (4.2), `label` (for assistive tech when there is no visible text).

### 4.2 Layout at two levels (owner, 19 Dec)

**The widget's layout** is built from `stack`, `row`, `grid`, `split`, `section`, `tabs`, `accordion`, `card`, `form`, `divider` (design system, Layout):

| Option | Where | Values |
| --- | --- | --- |
| `gap` | stack, row, grid, card, section, form | 0, 4, 8, 12, 16, 20, 24, 32 (nothing else: the lint refuses 10) |
| `align` | stack, row, grid | start, center, end, stretch (row also baseline) |
| `justify` | row | start, center, end, between |
| `wrap` | row | true (default), false |
| `stackBelow` | row, split | a width (240 to 1200) under which it is a stack; split default 600 |
| `columns` | grid | 1 to 6, or responsive (below); with `min` (80 to 480, default 140) it auto-fits instead |
| `span`, `rowSpan` | any child of a grid | 1 to 6 (responsive allowed); `"full"` spans the row |
| `width` | any child of a row | `"auto"` (default), `"fill"`, `"1fr"` to `"6fr"`, or a width 24 to 960; `minWidth` 0 to 960 |
| `sidebar`, `main`, `side`, `sidebarWidth`, `sidebarAt` | split | components; start, end; 200, 240, 280, 320; first, last (when stacked) |
| `title`, `meta`, `icon`, `actions`, `collapsible`, `collapsed` | section | text; text; an icon; buttons; true, false; true, false (or a state path) |
| `items`, `selected` | tabs | `[{ "label", "icon", "count", "view" }]`; a state path (default its own) |
| `items`, `multiple` | accordion | `[{ "title", "sub", "open", "view" }]`; true, false |
| `header`, `body`, `footer`, `clickable`, `action` | card | `{ "title", "meta", "icon", "actions" }` or components; components; components; true, false; an action |

**Width classes, per container.** Every option above can be one value or `{ "narrow": v, "medium": v, "wide": v }`, resolved by **the width of the component's own container**, never the window: `narrow` under 480, `medium` 480 to 899, `wide` 900 and over (a missing class takes the next wider one given, then the next narrower). Examples: `"columns": { "wide": 4, "medium": 2, "narrow": 1 }`, `"stackBelow": 480`, `"span": { "wide": 2, "narrow": "full" }`, `"sidebarWidth": { "wide": 280, "medium": 240 }`.

**Defaults that need none:** a grid with no `columns` auto-fits columns of at least `min` (140); a row wraps; a split stacks under 600, sidebar first; a table of more than three columns becomes a list under 480 (`narrowAs`); tabs become a segmented control under 480 when the labels fit; a metric in a narrow grid takes `size: "sm"`; a chart takes `height: "sm"` under 360. No sticky or fixed parts exist in the format.

**How each client resolves it.** Web: every layout component is a CSS container (`container-type: inline-size` on a `wv-box` wrapper) and its options become classes (`wv-cols-w4 wv-cols-m2 wv-cols-n1`, `wv-gap-12`, `wv-span-n-full`) with `@container (min-width: 480px)` / `(min-width: 900px)` rules in `widget-native.css`: no script measures, nothing redraws on resize. Android: each layout component measures its own constraints (`BoxWithConstraints` or a `Layout` reading `constraints.maxWidth` in dp) and picks the class; the same numbers.

**Each component's own layout** (the options that change its inside; all in the schema):

| Component | Options |
| --- | --- |
| metric | `size` sm, md, lg; `icon` and `iconAt` start, top; `labelAt` top, bottom; `align` start, center, end; `delta` with `good` up, down; `spark` (a series) |
| text, heading | `size`, `tone`, `mono`, `lines` (1 to 12), `align`, `level` |
| list | `item` (a component template drawn per row, with `row.*`), or the simple fields `title`, `sub`, `value`, `dot`, `icon`; `dense` |
| table | `columns: [{ key, label, align, format, width, narrow (shown when narrow, default true), cell (a template) }]`, `sortable`, `filter` (a state or store path), `limit`, `narrowAs` list, scroll |
| card | `header`, `body`, `footer`, `density`, `clickable` |
| chart | `height` sm, md, lg or 80 to 400; `legend` top, bottom, end, none; `density` |
| progress | `kind`; `size` sm, md, lg; `label`; `showValue`; `labelAt` top, start |
| kv | `columns` 1, 2 (responsive); `keyWidth` auto or 80 to 240 |
| button | `size` sm, md; `block` (full width); `align` |
| input fields | `labelAt` top, start (start only when medium or wide); `width` |

**Worked examples** (complete files in `scripts/fixtures/native-widgets/examples/`, PB2):

1. *A one-line status* (chip, and a dock when opened): `"chip": { "view": [ { "type": "badge", "dot": true, "tone": { "path": "ci.state", "map": { "passed": "ok", "failed": "bad", "running": "warn" } }, "text": "{{ci.state}}" }, { "type": "text", "text": "{{ci.duration|duration}}", "mono": true } ] }`, `"view": { "type": "row", "children": [ … the same, larger … ] }`.
2. *Task progress in a dock*: `stack` of `row` (a live dot, `text` "{{task.now}}", `badge` "{{task.counts.tools}} steps"), `progress` `kind: "bar"` on `task.progress.pct`, `progress` `kind: "steps"` from `task.todos` (`status` mapped), with `meta` "{{task.progress.done}} of {{task.progress.total}}".
3. *Release builds inline*: `list` from `builds.items`, `dot` by status, `title` `row.name`, `sub` `row.note`, `value` `{{row.ms|duration}}`, a `download` row for the artefacts list.
4. *A dashboard with a sidebar* (the seed "Server", 4.17): `split` (sidebar: `list` of hosts with `select` setting `state.host`; main: `stack` of a `grid` of four `metric`s, `columns: { wide: 4, medium: 4, narrow: 2 }`, then `tabs` (CPU, Memory, Disk) each a `chart` line or area, then a `section` "Top processes" with a `table` that becomes a list when narrow). Wide in the tab: sidebar 280 and four metrics in a row; a cell of 560: stacked, the hosts as a list first, the metrics still four in a row; the phone: metrics two by two, the table a list.

### 4.3 Data binding

- **Paths**: `<source>.<a>.<b>[0]` reads source `<source>`'s value (`data[source].value`); `store.<key>`, `state.<key>`; inside a template `row.<key>` and `index`; `error.<source>` a source's error text; `now` (the time the view was last drawn, never ticking).
- **Values in text**: a template `"{{path|format}} of {{path}}"` (always text, never HTML: nothing a source says can become markup), or `{ "bind": "path", "format": "pct", "empty": "–" }`. Formats: `num` (grouped, up to 2 decimals), `int`, `compact` (1.2k, 3.4M), `pct` (whole, "34%"; input 0 to 100), `pct1`, `money` (USD 2 decimals), `bytes` (KB, MB, GB, one decimal), `duration` (ms → "42s", "4m 12s", "1h 04m"), `clock` ("0:42", "1:04:10"), `ago` ("just now", "2 minutes ago", "yesterday" by calendar day, then "14 Dec"; worked out when drawn, never ticking), `time` ("14:00"), `date` ("19 Dec", the year when not this year), `datetime`. One table of cases, `scripts/fixtures/native-widgets/formats.json` (inputs, a fixed `now`, expected strings), holds the web and Android to the same words.
- **Exact rules** (held by `bind.json` and `formats.json`): a missing value is "–" in text (`""` stays `""`); a number with no format is written as it is (at most 4 decimals); rounding is half away from zero; a date or month (`"2026-12-24"`, `"2026-12"`, an ISO time) in a value field is itself, never a path; a time is epoch ms or ISO 8601 (no offset: the shown zone); truthy is anything but missing, null, false, 0, `""` and an empty list; `gt` and the rest compare numbers (a numeric string counts); a comparison value holding `{{ }}` is filled first; a tone map's keys are the value as text; `set`'s `value`, `emit`'s `payload` and `run`'s `params` are JSON as written with their `{{ }}` strings filled. The server's `src/widget-native.js` is the reference implementation of all of it.
- **Conditions** (`show`, `hide`, `disabled`, tone maps): a path (truthy) or `{ "path": …, "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "empty": … }`, or `{ "not": cond }`, `{ "all": [ … ] }`, `{ "any": [ … ] }`.
- **Tones from data**: `{ "path": "row.status", "map": { "passed": "ok", "failed": "bad" }, "else": "default" }`.
- **Lists from data**: `list`, `table`, `timeline`, `checklist`, `grid` (`each` + `item`) take `items: "<path>"` (an array) and a template per item; at most 500 items drawn (then "and 120 more" as a last row).
- **What reaches the client**: as today (`GET /api/widgets/data`, the SSE `widget` kinds `data` and `store`); nothing new on the wire for binding.

### 4.4 Local state and the store

- `state.<key>`: per copy, in memory, starts from the manifest's `state`; set by actions (`set`, `toggle`), tabs, accordions, sorts and filters. Never saved; the person's tab choice in a chip popover does not move the pane's.
- `store.<key>`: the widget's store (`store.json`, 256 KB, today's), shared by every copy and client and by complex widgets (`crundi.store`). Read and written through today's `/api/widgets/call` ops `store.set` (`frameCall`, 199 to 243); every copy hears the SSE `store` and redraws what reads it.

### 4.5 Inputs, forms and actions (owner, 19 Dec)

**Every input binds to a store key**: `"bind": "store.<key>"` (default `store.<id>`; an input with neither `bind` nor `id` is refused). `"bind": "state.<key>"` keeps it local (a filter field). When it saves (O11): switch, choice, rating, colour, date, stepper on change; slider on release; text and multiline on blur, on Enter (single line), or 800 ms after the last key. While saving: nothing for 400 ms, then "Saving…" (12 `--t3`, the end of the label's line); after a wait, "Saved" until the next edit or 3 s (one `setTimeout`, one change). Failed: the error line "Not saved: <reason>" with Retry; the field keeps the value. **Conflicts**: the last write wins; a `store` event redraws every field that is not being edited; a field with focus and unsaved keys keeps them, and its own save then wins.

**Checks**: `required`, `min`, `max`, `minLength`, `maxLength`, `pattern` (a JS-and-Kotlin-compatible subset: no look-behind, no named groups; the lint compiles it both ways' rules), `error` (the widget's own words). Checked when a form submits or a button names the field in `check`; the error shows as the design system says and goes on the next edit; focus moves to the first field in error.

**`form`**: `{ "type": "form", "id": "order", "children": [ …inputs… ], "submit": { "label": "Send", "icon": "send", "action": [ … ] }, "reset": true }`. Inputs inside a form bind to `store.<form>.<field>` by default and **save on submit**, not on change (the form is one write: `store.set` with the form's object). Submit checks every field, then runs its actions in order, stopping at the first failure (the button shows the failure as the alert line under the form). `reset` clears the fields after success.

**Actions** (on `button`, `card`, a list or table row, a graph node, a checklist tick, a form's submit; one action or an array run in order):

| `kind` | Fields | What happens | Approval |
| --- | --- | --- | --- |
| `prompt` | `text` (a template), `attach` (store paths of captured files) | Sends the text to the widget's chat (`/api/widgets/call` op `prompt`, today's); each attached file's absolute path goes on its own line after the text, as the composer adds an attachment | yes, as today (`allow: ["prompt"]`) |
| `link` | `url` (http or https only) | Opens it (the page's `openLink`, today's checks) | no |
| `set`, `toggle` | `key` (`state.` or `store.`), `value` | Sets local state or saves a store key | no |
| `save` | `keys` (store paths) or the form | Saves the form's fields now | no |
| `copy` | `text` | Copies to the clipboard; toast "Copied" | no |
| `sort`, `filter` | `table` (its id), `by`, `order`; `value` | Sorts or filters a table (local state) | no |
| `emit` | `name`, `payload` (a template object) | Leaves a note for Claude (`widget_get`), today's op `emit` | no |
| `run` | `name` (a manifest action), `params` (a template object) | Runs a declared action: `command`, `tool`, `prompt`, `event` (today's) or the write kinds below | the action's own |
| `download` | 4.8 | | no |
| `sound` | `sound` (`chime`, `success`, `warning`, `error`, `tick`) or `src` (a widget file, a capture, an https address), `maxSeconds` (at most 10) | Plays it once, cut at 10 s; from a press, or from `when` (below) | no |
| `speak` | `text` (a template, at most 300 characters when written out) | Says it aloud: Crundi's voice (the server's speech, Cru's) when voice is set up, else the device's (`speechSynthesis`, Android `TextToSpeech`) | no |

**Sound rules** (owner, 19 Dec). `when` entries fire when their condition goes from false to true on new data or a store change: at most once per change, never on the first load (the first values only set the starting point), never while the widget's sounds are muted. Only `sound` and `speak` run from `when`. "Mute sounds" is a row in the widget's "…" menu on every frame (ticked when muted), stored per device (web: the page's local storage, one key per widget; Android: the app's preferences), muting sound and speech. The web plays a sound that is not from a press only once the page has had a user gesture; until then it is skipped and the client posts op `emit` with the name `$sound-skipped` (the reason in its payload), so `widget_get` shows it. One sound plays per widget at a time: a new one stops the last (an `audio` player included).

**Write-back** (new manifest action kinds; complex widgets can call them with `crundi.action` too): `{ "kind": "sqlite", "path": "./data.db", "sql": "insert into notes (text, at) values (:text, :at)" }` (one statement, `:name` parameters bound from the call's params, never pasted into the SQL; `insert`, `update`, `delete` or `replace` only) and `{ "kind": "file", "path": "./log.jsonl", "write": "append-line" | "append-json" | "set-json", "key": "…" }` (a line, a JSON object, or one key of a JSON file set atomically). The path is the manifest's own, inside the widget's folder or its project (`resolveDataPath`, `widget-store.js` 364 to 389, with no outside files even when granted); 64 KB a write. Both are `privileged()`, so the owner approves them once, as a command.

**Claude's side**: `widget_get` returns `store` (every key), `files` (4.7), and the events; `widget_set_data { id, store: { key: value } }` sets store keys (an input shows it at once on every copy).

### 4.6 The components and their fields

Every component's look is the design system's; its fields:

- **Content**: `text { text, tone, size, mono, lines, align }`; `heading { text, level: lg | md | label, meta }`; `metric { label, value, format, sub, delta: { value, format, good }, spark: { values }, icon, iconAt, labelAt, size, align }`; `kv { items | pairs: [{ key, value, format, mono }], columns, keyWidth }`; `list { items, item | title, sub, value, dot, icon, action, empty }`; `table { items, columns, sortable, sort: { by, order }, filter, limit, narrowAs, action, empty }`; `badge { text, tone, dot }`; `progress { kind: bar | segmented | ring | gauge | steps, value, max, tone, label, showValue, segments, target, items (steps: [{ text, status: done | current | failed | todo }]), live, size }`; `checklist { items, text, done, bind, action }`; `timeline { items, time, title, sub, tone, order: newest-first | oldest-first }`; `calendar { month, marks: { path, date, tone }, select: { bind } }`; `heatmap { items, x, y, value, columns: week | category }`; `countdown { to, from, label, size, endText }`; `log { lines, level: { field } | { patterns: { bad, warn, ok } }, wrap, show (default 12, at most 40; then "Show all"), max (500) }`; `code { text, language, wrap }`; `image { src, alt (required), fit: contain | cover, height | ratio }`; `icon { name (the set's), size: 13 | 14 | 15 | 18 | 20, tone }`; `alert { tone: bad | warn | info, text, action, actionLabel }`; `empty { icon, text, action, actionLabel }`; `audio { src (a widget file, a capture in the store, a project file, an https address, or a path naming one), title, loop }` (owner, 19 Dec: no `autoplay`, refused by the lint; the bar and time move only while playing).
- **Charts**: `chart { kind: bar | line | area | pie | scatter | spark, items (rows) and x (a field) and series: [{ name, y (a field) | values (a path), tone }] | slices: [{ label, value }], horizontal, stacked, xType: category | time | number, yMin, yMax, format (axis and tooltip), ref: [{ value, label }], lastPoint, total, height, legend, empty }`. At most 8 series (then "Other"), 2000 points a series (the client thins to its pixel width), pie 8 slices.
- **Diagrams**: `svg { svg (a string, 64 KB), alt, width }`; `graph { nodes: [{ id, title, sub, tone, action }], edges: [{ from, to, label }], direction: lr | tb }` (at most 60 nodes, 120 edges).
- **Inputs**: `button { label, icon, variant: primary | default | ghost | danger, size, block, action, check, disabled }`; `choice { options: [{ value, label, icon }] | from: { items, value, label }, multiple, style: auto | segmented | pills | menu, bind, required, label, error }`; `input { kind: text | number | email | url | multiline, label, placeholder, bind, required, min, max, minLength, maxLength, pattern, error }`; `date { kind: date | time | datetime, label, bind, min, max, required }`; `slider { label, bind, min, max, step, format, showValue }`; `switch { label, description, bind }`; `stepper { label, bind, min, max, step }`; `rating { label, bind, max, required }`; `color { label, bind, colors, other }`; `file { label, bind, accept, maxSize, multiple, required }`; `draw { label, bind, ratio, background: bg0 | bg2, required }`; `camera { label, bind, mode: photo | video, facing: back | front, maxSeconds (60), required }`; `mic { label, bind, maxSeconds (120), required }`; `download` (4.8, as a button or a row).

### 4.7 Captures: file, draw, camera, mic

The whole path, the same on every client:

1. **Start.** File: the device's picker (web `<input type=file>`, Android `GetContent`). Draw: the pad (pointer or touch strokes; drawing only while the pointer moves). Camera: ask for the camera now, not before (web `navigator.mediaDevices.getUserMedia({ video: { facingMode } })`, which needs a secure page: https, or localhost; Android the `CAMERA` permission the app already declares, then CameraX `Preview` + `ImageCapture` / `VideoCapture` in the widget, as `ScanActivity` binds it). Mic: ask for the microphone now (web `getUserMedia({ audio })` + `MediaRecorder`, `audio/webm;codecs=opus`; Android `RECORD_AUDIO`, already declared, `MediaRecorder` AAC in `.m4a`).
2. **Refused or not possible**, said in the widget as the alert line, and the control stays: "The camera needs a secure connection to Crundi (https). Choose a photo instead." (with the picker as its action); "Camera access is blocked. Allow it in the browser's site settings, then try again."; on Android "Camera access is blocked. Allow it in Settings." (the web's words, Settings in place of the browser; Director, 19 Dec) with Settings (the app's details, as `SettingsActivity` 195 to 197 does); "No camera was found."; the same three for the microphone. The compact page is the web (in Android's bubble it is the app's WebView, which asks through the app; the app grants `onPermissionRequest` for camera and microphone only after the system permission, asking for it then).
3. **Keep.** Photo: JPEG at most 2048 on its long side, quality .85. Video: at most 60 s (the timer shows it), 60 MB. Audio: at most 120 s. Drawing: PNG at twice the pad's size on its background. Then `POST /api/widgets/upload { project, id, name, mime, data (base64) }` → `{ ok, file: { ref: "files/<ts>-<name>", name, size, mime, at, path } }`, stored in `<dataDir>/widgets/<projectKey>/<id>/files/` (D11). Limits: 20 MB a file (60 MB video), 200 MB a widget (refused with "This widget keeps 200 MB of files at most. Remove some first."). The store key gets `{ ref, name, size, mime, at }` (a list when `multiple`), and a microphone recording also its length in `seconds` (whole seconds), shown in its row before the size ("0:12 · 48 KB"). While uploading: the row with the name, size mono and a 4 bar (the client's own upload progress, as the chat composer's); failed: the alert line "Could not upload photo.jpg: <reason>" with Retry, the capture kept until it succeeds or is removed.
4. **Use.** A `prompt` action with `attach: ["store.photo"]` sends the files' absolute paths with the text; `emit` and `run` can name `{{store.photo.ref}}`; `image` shows it (`src: "store.photo"`, through `GET /api/widgets/file`); `widget_get` lists every file with its absolute path.
5. **Clean up.** Removing a capture (its row's remove) deletes its file once the store no longer names it and no event does; deleting the widget deletes `files/` with its state; `widget_scope` copies them.
6. **Windows.** Paths are the server's own (`C:\…` on a Windows server) and are passed as given; file names follow one rule on the server, the web and Android, held by `scripts/fixtures/native-widgets/safe-names.json`: anything not a letter, mark or digit of any script, `_`, `.` or `-` becomes `_`; cut to 80 keeping an extension of up to 16; all dots or empty is `file` (Director, 19 Dec, UAT 6b F253); tests compare paths with `path.join`.
7. **Older client.** It never draws a native widget (D3), so it never meets a capture. A newer client on an older server never meets one either (no native widgets there).

### 4.8 Downloads and exports (owner, 19 Dec)

`{ "type": "download", "label": "Orders as CSV", "from": { … }, "name": "orders.csv", "style": "button" | "row" }`; or the action `{ "kind": "download", "from": { … } }`.

| `from` | What | How it is served |
| --- | --- | --- |
| `{ "path": "<a template>" }` | A file the widget's data names: `./x` (the widget's folder), `files/x` (its uploads) or project-relative | `GET /api/widgets/file?project&id&path&download=1` (D12): resolved like a source path; anything outside the widget's folder, its `files/` and its project is refused (404 "Not found", the reason in the server log), whatever is granted; a folder is refused; at most 200 MB; `Content-Disposition: attachment` with the file's name |
| `{ "url": "<https address>" }` | A web address | Opened as a link (the browser or Android's `DownloadManager` saves it, the system's notification shows it) |
| `{ "table": "<id>", "as": "csv" \| "json" }` | A table's rows as shown (filtered and sorted), its visible columns | Made by the client from the data it has; CSV with a header row, RFC 4180 quoting, UTF-8 with no BOM, `\r\n` line ends; JSON an array of objects |
| `{ "chart": "<id>", "as": "png" \| "svg" }` | A chart as drawn | Web: the chart's SVG, or drawn to a canvas at 2× for PNG, on `--bg1`; Android: its drawing to a bitmap (PNG) or the same SVG built from the same model |
| `{ "draw": "store.<key>" }` or any capture | A saved capture | The file route, `files/…` |
| `{ "data": "<path>", "as": "json" }` | A source's value | JSON, pretty-printed |

- **Shown**: a button (small default, `download` icon) or a list row (icon, the name, "48 KB" mono as the second line; for a file route the size comes from a `HEAD` request when shown, "size unknown" if it fails). Generated files show no size until made.
- **Pressed**: busy ("Preparing…" on the button, the row's spinner) until handed over; then for 2 s "Saved" on the web or Android's own message ("Saved to Downloads", or nothing when the person picked a place).
- **Failed**: the alert line under it, "Could not download orders.csv: <reason>" (the server's words: "the file is no longer there", "it is larger than 200 MB"; or "the server cannot be reached"), with Retry.
- **Limits**: 200 MB from the file route; 20 MB generated (refused before making with "Too large to make here (over 20 MB)").
- **Web**: a file route URL fetched with the session (the page's fetch, then a blob and an `<a download>`), or for large files the existing short-lived share link pattern (`/api/files/download-link`'s `shareFile`, 5 min) adapted to the widget route, so the browser streams it; generated files as a blob URL with `download` set, revoked after the click.
- **Compact page**: the same code; in Android's bubble the page's `download` hook (`configure`'s `download`, `crundi-chat-page.js` 1657 to 1665) hands it to the app.
- **Android**: the system's save dialog (`ACTION_CREATE_DOCUMENT` with the name and MIME type), the bytes streamed from the route or the generated data into it; Share beside Save in a small menu on the button (`DsMenu`: Save…, Share), Share through a `FileProvider` URI of a cache copy, deleted when the cache is cleared.
- **Older clients**: never meet it (D3). A newer client on a server without `widgets-native` meets no native widget.

### 4.9 Schema and lint (N1; PB2)

`src/widget-runtime/native-schema.json`: `{ "version": 1, "widthClasses": { "narrow": 0, "medium": 480, "wide": 900 }, "gaps": [0,4,8,12,16,20,24,32], "formats": [ … ], "icons": "from ICON_PATHS", "components": { "<type>": { "kind": "layout" | "content" | "chart" | "diagram" | "input", "slots": [ … ], "fields": { "<name>": { "type": "string" | "number" | "boolean" | "enum" | "path" | "template" | "cond" | "action" | "components" | "responsive<…>" | "object" | "array", "values": [ … ], "min", "max", "required" } } } }, "actions": { … } }`.

`lintNative(manifest)` checks, and refuses with the reason (the agent sees each as `view.children[2].columns: 7 is more than 6 (1 to 6, or { narrow, medium, wide })`):

- the top level (unknown keys warned, `view` required for native, `complex` a boolean);
- every component's `type` is in the list: else `"map" is not a native component. Native components: stack, row, … Set "complex": true to build this widget in HTML instead.`;
- every field is the component's, with an allowed value (enums, ranges, the gap scale, the width classes, icon names from `ICON_PATHS`, formats);
- paths: the first part is a declared source, `store`, `state`, `row` (inside a template), `error`, `now`; an undeclared source is a warning (it may be pushed);
- required fields (`image.alt`, an input's `label` or `label`-less `aria` text, `bind` or `id` on inputs, `form.submit.action`), unique `id`s, `check` naming inputs that exist, actions naming declared manifest actions, `pattern` compiling under both rules;
- size limits (depth 12, 600 components, 500 drawn items is a run-time cap not a lint), `svg` against its allowed elements and attributes (no `script`, `style`, `foreignObject`, `image`, `a`, `use` with an outside `href`, `on*` attributes; colours only the token names), `graph` limits;
- `chip.view` only the chip's five types;
- one primary button per widget (a warning).

Where it runs: on `widget_open` (its `problems`), on every source save (`syncSource` → faults), on every `/doc` (an invalid widget's `view` is `null` with `problems`, and new clients draw "This widget could not be drawn: <the first error>"), in `widget_render` (the head of the report), in `widget_get`. Tests: `scripts/test-widget-native.mjs` (7.1) with `scripts/fixtures/native-widgets/lint.json` (a valid and an invalid case per rule, the expected message).

### 4.10 Delivery and older clients (N2; PB2)

As D3. `GET /api/widgets/doc` for a native widget: `{ ok: true, kind: 'native', view, chipView, when, state, storeDefaults, html: <fallback>, rev, widget, problems, grant, actions }`; `chip=1` gives the chip's fallback. The fallback page is built by `buildDoc` from the kit (complex format, CSP as today): `c-empty` with the `refresh` icon, "This widget needs a newer Crundi", and "Update the app, or reload this page if Crundi was just updated." Its chip face: `data-chip` with the `refresh` icon and "Update Crundi". Old clients (today's web and compact page, Android before 6b, the PC client until phase 8) draw it in their frame, so they never break. A test (7.1) holds that the doc of a native widget still has an `html` a frame can show, and that a complex widget's doc is byte for byte what it was before 6b (apart from the kit and the fonts, which 6a changes).

### 4.11 The web renderer (N3; PB1)

`app/vendor/crundi-native-widgets.js`, browser script, one template-free file (not inside `webapp-html.js`), sets `window.CrundiNative`:

```js
CrundiNative.mount(host, {
  view, chipView, chip: false,          // the doc's
  data: { src: { value, error } }, store: {}, storeDefaults: {}, state: {},
  context: { frame: 'dock' | 'inline' | 'cell' | 'tab' | 'chip' | 'pop', platform: 'desktop' | 'mobile', touch: bool },
  call(op, args) -> Promise,             // POST /api/widgets/call (store.set, prompt, emit, action)
  upload(file, meta) -> Promise,         // POST /api/widgets/upload
  fileUrl(ref) -> string,                // GET /api/widgets/file
  openLink(url), toast(text), download(blob | url, name)
}) -> { data(name, value, error), store(obj), context(ctx), destroy() }
CrundiNative.layoutGraph(nodes, edges, dir) -> { nodes: [{ id, x, y, w, h }], edges: [{ points }] }   // D6
CrundiNative.format(value, fmt, now) -> string                                                       // 4.3
CrundiNative.version
```

- Plain DOM from the design system's own pieces (`ds-btn`, `ds-ib`, `ds-seg`, `ds-tabs`, `ds-field`, `ds-switch`, `ds-menu`, `ds-sheet`, `ds-row`, `ds-pill`, `ds-alert`, `ds-dot`, `ds-spin`, and `CrundiDS.ic` for icons); its own parts `wv-` in `src/design-system/widget-native.css` (`WIDGET_NATIVE_CSS` in `src/design-system.js`, carried by the workbench and the compact page). Charts and diagrams are SVG built in code (no library). No `innerHTML` with data (text through `textContent`; the limited SVG is parsed by the browser's `DOMParser` as `image/svg+xml`, walked against the allowed list, coloured by replacing token names with values, and drawn as an `<img>` from a `data:` URL, so it runs nothing). No `eval`, no `Function`, no frame.
- `crundi-widgets.js` `createView` (W 290 to 436): when `d.kind === 'native'` and `window.CrundiNative` exists, it mounts into a `div.wv-root` in place of the iframe, feeds `data` and `store` from the same fetches and events (W 1606 to 1631), and uses the same height rules (the frame grows with the content; a dock's cap and an inline card's 460 make the frame's body the one scroll). Without `CrundiNative` (a page loaded before 6b): the doc's `html` in the frame, as an old client.
- **Redraw only what changed**: the mount builds the DOM once and keeps a list of bindings (node, path, the last value drawn). `data(name)` re-evaluates only bindings whose path starts with that source (and `store`/`state` likewise), and touches a node only when its value changed. A chart redraws only when its bound series changed (compared by a cheap hash of the values it read). A list or table with an `id` per row patches rows by key.
- **Nothing drawn while idle** (N7, 4.13).
- Tests: `scripts/test-native-widgets.mjs` (7.1).

### 4.12 The Android renderer (N4; A2)

`android/app/src/main/java/mv/obitech/crundi/ui/widgets/native/` (new package, A2's alone): `NativeWidget(doc: NativeDoc, data: WidgetDataState, store, context, onCall, onUpload, …)`, `NativeLayout.kt` (the width classes, 4.2), `NativeBind.kt` (paths, templates, formats, conditions: pure, unit-tested against `formats.json` and `bind.json`), `NativeComponents.kt`, `NativeCharts.kt` (Canvas with `drawWithCache` keyed on the series; the tooltip by `pointerInput` hover and tap), `NativeGraph.kt` (the layout port, D6), `NativeSvg.kt` (D7), `NativeInputs.kt`, `NativeCapture.kt` (CameraX, `MediaRecorder`, the pad), `NativeDownload.kt`, `NativeStore.kt` (save rules, 4.5). Built from `ui/ds` (`DsButton`, `DsIconButton`, `DsSegmented`, `DsSegmentedToggles`, `DsTabs`, `DsTextField` at the small size, `DsSwitch`, `DsMenu`, `DsBottomSheet`, `DsRow`, `DsRow2`, `DsPill`, `DsSelectPill`, `DsAlertLine`, `DsStatusDot`, `DsSpinner`, `DsIcon`, `DsCard`, `DsRecorder`) and `DsColors`/`DsType`/`DsDimens`: no Material default shows (no `Slider`, `DatePicker` or `Checkbox` from Material without our colours; the slider and the calendar are drawn by us). The model types in `api/model/NativeWidget.kt` (A2's); the doc's new fields parse as optional (`kind`, `view` as a `JsonObject`).

The host: `PanelFrame` (A1's after 6a) chooses: `if (doc.kind == "native") NativeWidget(…) else` today's WebView. That branch, the `WidgetsApi` additions (`upload`, `fileUrl`) and the data feed hook are A2's lines in A1's files, landing after 6a (6.3).

Recomposition: each source and the store are their own `State`; a component reads its path through `derivedStateOf`, so new data recomposes only its readers. No `rememberInfiniteTransition` except the spinner of a live step or a busy button while shown; no appear animation; the countdown ticks with one `LaunchedEffect` only while it runs, is in the composition and the window is resumed.

### 4.13 Nothing drawn while idle (N7)

Held in review, on both renderers and in the kit:

- No appear, enter or value animation on any component or chart; a value changes in one step. The only motion: a pressed control's 120 ms feedback, a collapsible's chevron turn (120 ms), a sheet's rise (the shared sheet's), the spinner of a live step or a busy button, the live dot of a `live` progress step, and the countdown's once-a-second figure while it runs.
- The countdown and a recording's timer tick only while running, shown (web: `document.visibilityState` and an `IntersectionObserver`; Android: in the composition, the window resumed), and stop at the end.
- Tooltips and crosshairs exist only while a pointer is over the plot or a finger is down; no hover state on touch.
- The drawing pad draws only on pointer moves; the camera preview runs only while the camera is open (closed on Use, Retake's second shot, Cancel, leaving the widget or the screen); the recorder's level only while recording.
- Holders hide with `display: none` or `hidden` (web) and leave the composition (Android), never `visibility`, opacity or a transform.
- The kit: `c-skel` still, `c-dot.pulse` and `c-spin` only for live things and stopped under reduced motion (a complex widget's own script is its own business; the host never hides a live frame with `visibility`, D13).

### 4.14 widget_render for native widgets (N6; PB2)

As D10: `buildHarnessPage` loads `CrundiNative` and `WIDGET_NATIVE_CSS`, draws the view into the same frame surroundings as 3.12 (dock, inline, cell, tab, chip, phone), feeds live data or a fixture, and runs `__crundiLint(crundi, root)` against `.wv-root` (`lint.js` gains the `root` argument, default `document.body`). The report starts with the schema's problems, then each shot as today. Inputs show their empty state, a fixture may set store values (`{ "$store": { … } }`), and a check's error state can be asked for (`"$check": "formId"`).

### 4.15 GUIDE and skill, native first (N1, N6; PB2)

- `src/widget-runtime/GUIDE-native.md` (new), served by `widget_guide` after GUIDE.md (`widget-api.js` 372 to 381 reads both): when to use native (almost always) and complex (maps, generative art, Mermaid, simulations, anything that needs code); the format (4.1); layout with the worked examples (4.2); binding (4.3); state and store (4.4); inputs, forms, actions (4.5); every component with its fields (4.6, generated from the schema so it cannot drift: `{{COMPONENTS}}`); captures (4.7); downloads (4.8); the lint's messages; `widget_render` for native.
- GUIDE.md (6a's) gains one line at the top: "Build native widgets first (below); write HTML only when the widget needs script."
- `skills/crundi-widgets/SKILL.md`: a "Native first" paragraph and the native loop (write `widget.json` with `view`, render, read the lint).

### 4.16 /dev/style (N9; PB1)

A section `#native-widgets` after 6a's `#widgets`, from `src/style-native-widgets.js` (new, PB1; `style-page.js` gains its import and one `${nativeBlocks}` line after 6a lands): every component with sample data, each state (empty, error, busy, checked with an error, saved, failed save, uploading, disabled), every chart kind with one and several series and the tooltip shown, the progress set, the inputs, the capture controls (their idle and refused states; no real camera on the page), a download in each state, and the four worked examples (4.2) at their widths. Drawn by `CrundiNative` itself on the page, with fixed data and a fixed `now`, at desktop and phone width (the page's own phone width). Android's Roborazzi pictures follow this page (7.2).

### 4.17 Seed widgets for the owner's try (PB2)

`scripts/seed-widgets.mjs <dataDir> <project>` (run by `scripts/owner-try.sh up` after the dev Crundi starts; idempotent; never on the live server's data): writes into the try's project folder `.crundi/widgets/`:

- **complex**: `pomodoro` and `system-stats` copied from `~/projects/sam-cv/.crundi/widgets/` (real widgets of today; `system-stats`'s command asks for approval, which the try shows), unchanged;
- **native**: `server` (the dashboard with a sidebar, 4.2 example 4, on the `crundi` `stats` source: reflows from the tab to the phone), `task-progress` (a dock bound to `session`), `release-builds` (inline: list, badges, downloads), `charts` (every chart kind on a file source of samples), `progress-set` (the five progress kinds and checklist, timeline, calendar, heatmap, countdown), `inputs` (a form with every input, checks, saving to the store, a prompt and an event, the write-back to `./notes.jsonl`), `capture` (file, draw, camera, mic), `diagram` (svg and graph), `content` (text, heading, metric, kv, table, log, code, image, icon, alert, empty), and `ci-chip` (a native chip face). Each with fixtures for `widget_render`.

## 5. Every widget feature of today, on every client, and its place

Found in today's code (W = `app/vendor/crundi-widgets.js`, H = `src/webapp-html.js`, P = the compact page, A = Android `ui/panels/` and the shell). Each stays; the column says where it lives after 6a. Also in `docs/build/features-that-stay.md`, "Widgets (phase 6)".

| Feature today | Clients today | After 6a |
| --- | --- | --- |
| The tab (list, bar, stage), its toggle in the tab bar, on the phone in More | W, A | The Widgets tab (3.8), web and Android |
| Pane picker ("Choose a panel to open here") from +, the empty leaf, the phone's Workbench sheet | W, A | "Choose a widget to open here" (3.7) |
| Move to another slot (`<select>` in the dock's tools, the cell header, the popover header, the tab bar; Android's slot picker) | W, A | "Move to" in every "…" and the tab's bar (3.4 to 3.8); on the phone in the sheets (today hidden there on the web: a gap closed) |
| Dock collapse (title click, the chevron button), state on the server | W, P, A | Title click and the "…" row (3.5) |
| Dock "…" showing its tools row | W, P | The "…" menu (3.5) |
| Dock side by side with the chat at 900 and wider | W | Kept (`wf-card--side`); Android has no side form (its chat is one column), as today |
| Close a dock or a cell (closed, reopen in the tab) | W, P, A | "Close widget" (3.5, 3.7); Reopen in the tab |
| Inline card in the transcript, with "Open in the Panels tab" | W, P (button does nothing there) | Inline with "…" and Open as a pane, on Android too (new there, 3.6); the compact page opens the workbench (O8) |
| Checks row (render screenshots) under a `widget_render` call | W, P | Kept, restyled as a `ds-row` with thumbnails (W 707 to 734) |
| Cell header: Reload, slot select, split and move rows, Pin (layout), Full screen, Close | W, A | Refresh, "…" (Move to, Open in the Widgets tab, Keep, split, move), Pin, Full screen, Close (3.7) |
| Keep (lifecycle "Pin") | W, A (tab only) | Keep, in the tab's bar and every "…" (O5) |
| Make global / back to the project, "global · from X" | W, A | The tab's bar (3.8) |
| Refresh / Reload a widget | W, A | Refresh |
| Checks pane (render pictures), History pane (versions, Restore = rollback) | W, A | The tab's stage (3.8) |
| Delete with a confirmation | W (`window.confirm`), A (dialog) | The shared dialog on both (3.8) |
| Approval banner (Approve, Not now), "approve" badges | W, P, A | `wf-alert` and badges (3.9) |
| Load error, "did not start" with Retry (Android), stall | W, A | 3.9; the web gains Retry on its error line |
| Top-bar chips: labelled (label and value) or the widget's live face; "approve" | W, A (tablet) | `wf-chip` (3.4) |
| Chip fold "Widgets n" (under 1180 two, under 900 all) with its menu | W, A | Kept; folded frames removed (D13) |
| Chip popover (the widget opened from a chip) with slot picker and close; Android's list view with "All panels" | W, A | The card frame (desktop) or a sheet (phone); "All widgets" |
| Phone: chips as rows of the More sheet's "Widgets" group | W, A | Rows with the value right (3.4, O7) |
| Android's "In the top bar" strip in the tab | A | The list's first group on both (O6) |
| Global chips kept across project switches | W, A | Kept |
| Grant revoke (API only, no UI) | none | Unchanged (not a feature on screen) |
| Keep-alive watch every 25 s while shown, skipped when hidden | W, A | Kept (network, not drawing) |
| Frame protocol: data, store sync between copies, actions, prompt, emit, toast, openLink (http and https only), 40 calls per 10 s | W, P, A | Kept; `meta` added (1.3) |
| Jump list (Ctrl K) lists widget panes in "Panels" with kind "Widget" | W, A | Kept (a widget pane is a workbench panel) |
| Phone strip chip of a widget pane | W, A | Its title, fallback "Widget" |
| Cru: `show_in_crundi` with `widget` opens the tab at it; `list_widgets`, `view_widget` | server, W, A | Kept, words 3.14 |
| Collaborators see no widgets | W | Kept |
| The compact page: dock and inline of its chat, SSE, approval | P | Kept in the new frames (3.11) |

## 6. Parts and file ownership

### 6.1 The parts

No two parts edit the same region; where two parts touch one file, the region and the order are named. 6b's lines in 6a's files are written in 6b's last round, after 6a is joined (6.3).

| Part | Delivery | Where it runs | Owns |
| --- | --- | --- | --- |
| **WS** Web shell | 6a | server | `src/widget-runtime/kit.css`; `src/design-system/widgets.css` (new) and its `WIDGETS_CSS` export in `src/design-system.js` (after `CRU_CSS`, 107) and `DS_TOKEN_NAMES` (34 to 46: the series); `src/design-system/shell.css` 94 to 111, 131 to 137, 370; `app/vendor/crundi-widgets.js` 1 to 131 and 202 to 734 (setup, injected frame CSS moved to `widgets.css`, `createView`, grant, router, keep-alive, list and placement, cell, dock, inline, shots) and 1293 to 1631, 1720 to 1754 (chips, popover, picker, tab, events, public API; media 132 to 201 and 736 to 1291, 1633 to 1718 untouched); `src/webapp-html.js` sections: the first token block (the series lines after `--h-row`), the `${CHAT_CSS}` lines (122 to 123: `${WIDGETS_CSS}` after them), 814, 2690 to 2691, 2731, 2757, 2783, 6192 region (`?widget=`), 6878 to 6917, 8603, 8788 to 8911, 9375 to 9377, 12979 to 12980, 13374 to 13400, 18834 to 18835, 19047 to 19048; `src/style-page.js` (`#widgets` section, `DECIDED_6`); `app/vendor/whatsnew/next/` 6a steps; `scripts/test-design-system.mjs` (its additions), `scripts/test-shell.mjs` (the tab's label), `scripts/ui-self-check.mjs` (widget states) |
| **WC** Web chat and server | 6a | server | `src/chat-page.js` (the CSS line after `chatCss`, 89; nothing else); `app/vendor/crundi-chat-page.js` 361 to 380 and 1657 to 1665; `src/widget-doc.js` (fonts, tokens, `FALLBACK_TOKENS`, `HARNESS_CSS` 241 to 272, `buildHarnessPage` 296 to 350, words); `src/widget-api.js` 51 to 59 (`guideTokenLines`), 134 to 150 (`publicMeta`), 456 to 495 (`widget_open` meta), 372 to 381 (guide); `src/widget-store.js` 466 to 495 (meta); `src/widget-render.js` 134; `src/widget-runtime/runtime.js` (`crundi.meta`, comments); `src/widget-runtime/GUIDE.md`; `skills/crundi-widgets/SKILL.md`; `src/mcp-tools.js` 392, 545 to 616; `src/system-prompt.js` 75; `src/workers-chats.js` 616; `src/voice/tools.js` 403; `src/voice/ui-nav.js` 78, 92; `src/client-version.js` (`widget-meta`); `scripts/test-widgets.mjs` (its additions), `scripts/test-widget-words.mjs` (new), `scripts/test-voice-ui-nav.mjs`, `scripts/test-client-version.mjs`, `scripts/test-chat-page.mjs` additions; `package.json` `check` (adds `test-widget-words.mjs`) |
| **A1** Android 1 | 6a | server | `ui/panels/Panels.kt`, `PanelsModel.kt`, `PanelFrame.kt` (6a's lines); `ui/shell/Shell.kt` widget parts (608 to 649, 1334 to 1335); `ui/shell/CrundiApp.kt` 203, 252 to 253; `ui/workbench/PaneFrame.kt` 184, 692; `Panes.kt` 29; `WorkbenchController.kt` 96, 108, 397; `ui/chats/ChatLog.kt` (the inline card); `api/model/Panels.kt` (meta, `SLOT_LABELS`); `api/PanelsApi.kt` (nothing beyond the model); `Area.kt` 23; `ui/theme/DsColors.kt` (series); tests `PanelsLogicTest`, `screens/PanelsScreens.kt`, `FakeApi` fixtures, `ShellTest`, `Shell2Screens`, `WorkbenchScreens` |
| **PB2** Native server | 6b | PC builder 2 (or a server builder) | `src/widget-runtime/native-schema.json`, `src/widget-native.js`, `src/widget-runtime/GUIDE-native.md` (all new); `scripts/fixtures/native-widgets/` (new: `formats.json`, `bind.json`, `layout.json`, `graph-layout.json`, `lint.json`, `components/*.json`, `examples/*.json`); `scripts/seed-widgets.mjs` (new) and its call in `scripts/owner-try.sh`; `scripts/test-widget-native.mjs` (new); in 6b's last round, after 6a: `src/widget-api.js` (`/doc` 274 to 286 additions, the two routes after 347, `frameCall` 223 to 241 write kinds, `widget_set_data` and `widget_get`, the guide reading `GUIDE-native.md`), `src/widget-store.js` (`privileged`, files, delete and scope), `src/widget-doc.js` (`buildDoc`'s native branch and the harness's native drawing, after WC's), `src/widget-render.js`, `src/widget-runtime/lint.js` (`root`), `src/mcp-tools.js` (`widget_open`'s `view` words, `widget_set_data`'s `store`), `skills/crundi-widgets/SKILL.md` (the native paragraph), `GUIDE.md`'s one line, `src/client-version.js` (`widgets-native`), `package.json` `check` |
| **PB1** Web native renderer | 6b | PC builder 1 (or a server builder) | `app/vendor/crundi-native-widgets.js`, `src/design-system/widget-native.css`, `src/style-native-widgets.js`, `scripts/test-native-widgets.mjs` (all new); in 6b's last round: the `WIDGET_NATIVE_CSS` export in `src/design-system.js` (after `WIDGETS_CSS`), `src/webapp-html.js` (the CSS line after `${WIDGETS_CSS}` and the script tag after H 3028), `src/chat-page.js` (the CSS line and the script tag after 241), `app/vendor/crundi-widgets.js` (`createView`'s native branch and the feed, W 340 to 383), `src/style-page.js` (the import and one line), `scripts/check-syntax.mjs` (the new vendor file), `package.json` `check` |
| **A2** Android 2 | 6b | the owner's PC | `ui/widgets/native/` and `api/model/NativeWidget.kt` (new); its tests and Roborazzi pictures; the fixtures' copies under `android/app/src/test/resources/native-widgets/`; in 6b's last round: `PanelFrame.kt`'s native branch, `api/PanelsApi.kt` (`upload`, `fileUrl`), the data and store feed |

No Native client part (phase 8).

### 6.2 What each depends on

- **WS round 0** (short, first): the series tokens and `DS_TOKEN_NAMES`, `widgets.css` with every class of 1.2, the `WIDGETS_CSS` export, the kit's alias block. Joined before WC builds the harness and the compact page's frames. WC's server rename, GUIDE, skill, `meta` and `crundi.meta`, and every A1 item can start at once.
- **PB2 round 0** (first in 6b): `native-schema.json` and the fixtures (`formats.json`, `bind.json`, `layout.json`, `graph-layout.json`, a sample per component, the examples). Joined before PB1 and A2 build components. PB1 and A2 start at once on what this spec fixes without them: the width classes, binding, formats, the graph layout, chart drawing.
- **The owner's word on O1** (the component list) before renderers build the additions beyond the card's first set (the change request: ask before building renderers). The card's own set can start at once.
- **6b's last round** after 6a is joined: PB2's server lines, PB1's hooks, A2's host branch (6.1).
- A2 and A1 share no file in 6a; A2's `PanelFrame.kt` lines follow A1's.

### 6.3 Order

1. WS round 0, PB2 round 0 (both at once).
2. 6a: WS, WC, A1 build at once (WC's frame work after WS round 0 joins). Meanwhile 6b: PB1 and A2 build on the fixtures; PB2 writes `widget-native.js`, `GUIDE-native.md`, the seeds, its tests.
3. 6a joined: its early look (owner-try `up`, `apk`), its UAT (side by side at 1440 and 390, web, compact page, Android), its fix round, then the owner's try; ready to merge first.
4. 6b's last round (the hooks), joined: its early look, its UAT, its fix round, the owner's try with the seeds.

## 7. Tests

### 7.1 `npm run check` (Windows-safe: files read are normalised `\r\n` → `\n`; temp `HOME` and `USERPROFILE`; nothing needs bubblewrap; headless Chrome checks skip loudly when no browser)

6a:
- `scripts/test-design-system.mjs` (WS): the series in the token block and `DS_TOKEN_NAMES` in order; the phase 1 guard (old names' values on `:root`) still green; `guideTokenLines` now lists the new names first (T7 updated); kit.css: its first rule is the alias block (1.1); no other rule reads an old name (`--bg-card`, `--accent-hover`, `--green` …); every class of the base commit's kit still exists (the list taken from `ac39f817`); no `text-transform: uppercase`, no `letter-spacing` on `c-h`, `c-stat-label`, `c-table th`; no `animation` on `c-skel`; `widgets.css` selectors all start `.wf-` (or `.ds`).
- `scripts/test-widgets.mjs` (WC): the doc carries both fonts as `data:` and no remote URL; the alias block before the author's CSS; CSP and sandbox unchanged; `meta` kept, capped, in `publicMeta` and the doc; `crundi.meta` posts at most 80 characters; the harness page contains `WIDGETS_CSS` and the five frames' classes; the harness's words say widget.
- `scripts/test-widget-words.mjs` (WC, new): no "panel" in a widget string in the files of 3.14 (an allow-list of the workbench strings it keeps, by file and text); `UI_TABS` has `widgets`, not `panels`; `show_in_crundi`'s `tab: 'panels'` fails with "No tab "panels"".
- `scripts/test-client-version.mjs`: `widget-meta` after `cru-workings`.
- `scripts/test-chat-page.mjs`: the page carries `WIDGETS_CSS`; `configure` sets `openTab`.
- `scripts/test-shell.mjs`: the tab bar's "Widgets" label; no `shl-chips--all` (D13).

6b:
- `scripts/test-widget-native.mjs` (PB2): every case of `lint.json`; the schema names every component of the design system's list (the test reads the table rows' first column) and nothing else; a native doc has `kind`, `view`, `html` (the fallback, showing "needs a newer Crundi"); a complex widget's doc unchanged by 6b (byte for byte against a 6a build of the same files); upload limits, names made safe, the files folder, delete removes it, scope copies it; the file route refuses `..`, absolute paths, a symlink out, a path outside the project with a grant, a folder, over 200 MB; `sqlite` binds parameters (a value with a quote stays data), refuses a `select` or two statements, needs approval; `file` appends a line and sets a key atomically, needs approval; `widget_set_data { store }` reaches `store.json` and tells `store`; `widget_get` lists files with paths; seeds run twice to the same result; `widgets-native` after `widget-meta`.
- `scripts/test-native-widgets.mjs` (PB1): loads `crundi-native-widgets.js` in a `vm` with a small DOM-free stub for `format`, binding and `layoutGraph`: every case of `formats.json`, `bind.json`, `graph-layout.json`; then in headless Chrome (skipped loudly without one) on a page with `DS_CSS` + `WIDGET_NATIVE_CSS`: every component sample mounts at 390 and 1440 with no console error; a data change to one source touches only its bindings (a `MutationObserver` counts nothing elsewhere); after mount and after a data change `document.getAnimations()` is empty (a live step's spinner excepted); a hostile value (`<img onerror>`) shows as text; the width classes switch at 479/480 and 899/900 by the container (a narrow column in a wide page stays narrow); a table's CSV export (quotes, commas, `\r\n`); an input saves on the rules of 4.5 (a stub `call` records `store.set`), a form refuses with the error words and focuses the first; the fixtures' Android copies equal the originals (CRLF-normalised).

### 7.2 Android (`testPlayDebugUnitTest` through `flock /tmp/crundi-build.lock`, `--no-daemon`, the run's build folder)

- 6a (A1): `PanelsLogicTest` (words, the Move to rows, Keep, the inline placement, the tab's groups); Roborazzi `panels-*` redrawn in the new frames, plus `widget-dock-menu`, `widget-inline`, `widget-chip`, `widget-more-rows`, `widgets-tab-phone`; `ShellTest` (chip rows with values); `DsColors` series test.
- 6b (A2): `NativeBindTest` (`formats.json`, `bind.json`), `NativeLayoutTest` (`layout.json`), `NativeGraphTest` (`graph-layout.json`), `NativeStoreTest` (save timing, last write wins, a focused field keeps its text), `NativeLintMirrorTest` (the doc parser rejects nothing the server accepts: every `components/*.json` parses); Roborazzi `native-<component>` for every sample at 390 and a tablet width, and the four examples.

### 7.3 Existing widgets unchanged (T5, N2; WC in 6a, PB2 in 6b)

Copies (never the originals) of real widgets of this server: `sam-cv` `pomodoro`, `system-stats`, `pulse`, `crundi` `factory-native-board`, `dhivo` `embedder-progress`, into a dev Crundi's project; `widget_render` at every frame before (the base commit) and after: the same content and layout, no new lint error or script fault; differences only those of O3 (palette, sentence case). The same widgets open on Android (the WebView) and the compact page. Pictures in `$SHARED/shots/existing-*`.

### 7.4 Browser checks (a dev Crundi and Chrome; not in `npm run check`)

`scripts/ui-self-check.mjs` states for each frame (chip, chip folded, popover, dock open, collapsed and its menu, inline, cell, the tab with each pane, approval, failed) at 1440 and 390, the compact page with a dock and an inline card, and in 6b every seed widget; pictures to `$SHARED/shots/`.

## 8. Done-when checks (the change request)

| Check | How it is shown |
| --- | --- |
| Every todo of the three cards passes, apart from the PC client items (R7, N5) | The table at the top, each row's section built and tested; R7 and N5 left unticked with "phase 8" on the card |
| Web, compact page and Android draw the same widgets, frames and native components with the same behaviour | UAT side by side at desktop and phone width: 7.4's pictures beside Android's Roborazzi and a device run, per frame (6a) and per seed widget (6b), dark only |
| Existing widgets render unchanged (tested with real ones) | 7.3 |
| No existing feature is discontinued | Section 5 and `features-that-stay.md`'s "Widgets (phase 6)", checked row by row in UAT |
| Nothing is drawn while idle | Review against 4.13 and D13 (blocking finding if broken); 7.1's `getAnimations` check |
| `npm run check` and the Android unit tests pass; nothing breaks on Windows | 7.1, 7.2; the PC builders run `npm run check` on Windows too |
| UAT green with nothing open, then the owner's try | Per delivery: 6a, then 6b with the seeds (4.17) |

## 9. What's new

New user-visible features only (the bug fixes and the rename are not steps), in `app/vendor/whatsnew/next/` (the version folder is the owner's): 6a: "Open a widget as a pane" (the inline card's new button) and "Widgets on Android in the chat" (the inline card there). 6b: "Native widgets" (drawn by Crundi, no browser frame), "Widgets that remember what you enter", "Take a photo, draw or record in a widget", "Download from a widget".
