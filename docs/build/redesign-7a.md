# Build spec: Redesign phase 7a, Kanban and Factory

Base `47bac06d07f1` on `dev`. Line numbers are at that commit. Phase 7a is the first of three runs of phase 7 (owner, 21 Dec): Kanban and Factory. 7b is Git and Files; 7c is the rest (other tabs, Settings, Inbox, the kid card, removing the old aliases). The PC client (`native-v2/`) is phase 8.

Sources:
- `docs/design-system.md`: Rules; Components; Patterns: Kanban, Factory (the approved spec and the Factory flow section); Decided in phases 1 to 6, especially phase 3's question card, wait line and sheet rows, phase 4's auto-compact, and phase 6's dialog, submenu and Retry.
- `mockups/factory-redesign.html`. The owner approved it as the spec for the Factory screens: `#list`, `#editor`, `#run`, `#detail`, `#bench`, `#bench,canvas`, each at 1920 and at 390.
- `mockups/workbench-alt-controls.html`, its Kanban panel. A visual reference only.
- `docs/factory-branches.md` (the model built in Stage A).
- `docs/build/redesign-1.md` 6.2: the shared pieces the factory spec needs.
- `docs/build/features-that-stay.md`, "Kanban and Factory (phase 7)".
- The two cards below, and today's code on every client. Section 4 lists every feature found.

```
RUN=/home/crundi/crundi-factory-worktrees/crundi/run_mxwkjk6pa86a1b
SHARED=/home/crundi/.config/crundi/data/factory-runs/run_mxwkjk6pa86a1b/shared
```

**The result.** The Kanban and every Factory screen are built on the design system's tokens and shared components, on the web, on the compact chat page (where the Director's chat shows), and on Android, as the approved mockup draws them. That means:
- the board;
- the factories list;
- the editor, with Director and manager nodes, department frames (returns drawn inside them), the legend, and the node and person panel;
- the live run view, with the Director's chat docked beside it;
- the branch run view, run detail, and the workbench Factory panel (Tree | Canvas);
- the phone states.

Each employee gets an Auto-compact setting, passed to that employee's chat as `--autocompact` at launch. A department's Finish can lead on into more steps of its parent's branch. Factories and journals from before run exactly as they did. Every feature Kanban and Factory have today stays on every client, and where one client has a feature the other lacks, both get it (section 4).

The todos. From the phase 7 card `dd1c8cfb85b8a039` (only these; the card's other todos stay open for 7b and 7c, and the card says so) and the department Finish card `1ba204a09220cf80` (all of it):

| | Item | Spec | Part |
| --- | --- | --- | --- |
| P1 | Kanban and Factory as in the spec (the Kanban and Factory half of "Kanban and Factory as in the spec") | 3.1 to 3.9 | WS, PB1, A1, A2 |
| P2 | Factory branches restyled: Director and manager nodes, department frames, returns inside frames, branch run view | 3.3, 3.4, 3.6 | PB1, A2 (canvas); WS, A1 (tree) |
| P3 | Factory screens to `mockups/factory-redesign.html` (`#list`, `#editor`, `#run`, `#detail`, `#bench`, `#bench,canvas`, phone states). The PC client is phase 8 | 3.2 to 3.7 | WS, PB1, A1, A2 |
| P4 | Factory: an Auto-compact setting per employee (Auto, or 100k to 1M), passed as `--autocompact` at launch. Web and Android | 2.2, 3.3.5 | WC, PB1, A2 |
| P5 | Android matches; checks and tests pass, for these screens | 4, 7 | A1, A2 |
| F1 | Validator: a manager's Finish may go on into its parent's branch; the branch must still close at the parent | 2.1.1 | WC |
| F2 | Engine and journal: the finished department's result flows to the next step; a route back into it starts a new round | 2.1.2, 2.1.3 | WC |
| F3 | Fault-injection recovery tests at every new point; old journals replay unchanged | 2.1.5, 7.1 | WC |
| F4 | `factory_guide` and the crundi-factories skill describe the new shape | 2.1.4 | WC |
| F5 | Editor and run view on web and Android (the PC client in phase 8) | 3.3.6, 3.4, 3.6 | PB1, A2, WS, A1 |

Out of scope (from the change request): Git and Files (7b); the other tabs, Settings, Inbox, the kid card and removing the old aliases (7c); the PC client (phase 8); pushing, tagging, releasing, or restarting the live server. `.kanban-toolbar` and `.kanban-btn` are also used by Mindmap, Schedules, Secrets, Settings and Backup. They stay as they are (7b and 7c). The new Kanban stops using them.

## 0. Decisions and open questions

**Size.** The change request asked to be told early if the spec turns out bigger than phase 4 or 5. It does, mainly because of the parity backlog section 4 found. Android lacks the Kanban's attachments, the Dry run, the run replay, the webhook preview and the change request's attachments. The web lacks Move to this server, the run's permission modes and a factory detail view. Several things the approved spec draws are new too: the person answering a permission in the Director's chat, the run detail's history lanes, and the Kanban List. Expect about phase 5 plus a third. The split in section 6 keeps it to one run. (D7)

### 0.1 The owner's (what he sees; for the Director to relay)

Each question has a recommendation. Building goes ahead on the recommendation unless he says otherwise, so no one waits.

| | Question | Recommendation |
| --- | --- | --- |
| **O1** | **Editing a factory on the phone.** The mockup's phone editor says "The flow is edited on a wider screen. Here you can read it as a tree, change a person and fix the problems listed", and draws nothing more. But today's Android phone has a full canvas editor: add steps, connect, drag, Team, Issues, settings. By his rule an existing feature stays. | Phone (under 641, and Android under 641 dp): the factory opens as the mockup's **read view**. It holds the line above; the department and branch **tree** of the definition (3.3.8); **Team** (tap a person to edit them in a sheet: everything in the side panel, including Auto-compact); **Issues** (tap one to go there); and **Settings**. A full-width default button, **Edit the flow**, opens today's canvas editor, restyled. The web at phone width does the same (today it also has a phone canvas editor). Nothing is lost. |
| **O2** | **Kanban List view.** The design system names Board / List, but no List exists today and no mockup draws one. | List = one column of cards' rows, grouped by column under section heads (name, mono count, a chevron that folds the group). Each row is a two-line list row: title, then one line of "Subtasks 2/5 · 1 attachment · 3 days ago" in `--t2`. Rows hold a tap (Edit), the menu ("…") and drag to reorder or move between groups. It is also the phone's default view, where columns side by side do not fit. If he does not want it: drop "List" from the design system and keep "Board" alone. |
| **O3** | **A factory run on a Kanban card.** The approved mockup's `#bench` draws a Kanban card with "Factory r7, phase 1 of 3" and a live dot. Today a card shows nothing of a run it started. | Yes: a card whose move started a run (a kanban trigger) shows the run in its meta row: dot (live green running, amber waiting on you, `--t3` over, `--bad` failed), "Factory r7" (the id mono), and the run's one-line state. Tapping it opens the run. The server already knows which card a trigger used (2.4). |
| **O4** | **"Phase 1 of 3"** in the run header, the bench tiles and the list. A run has no phases today: they are this redesign factory's own plan. | Show **Time** ("1:52 of 8:00", as the mockup's phone Detail does), Handoffs and Cost everywhere the mockup has Phase. If he wants phases, that is a new Director tool field (`factory_handoff` `phase: { n, of }`), shown only once a Director has said one. Not built unless he asks. |
| **O5** | **Where the phone puts Pause, Stop, Run detail, the figures and Canvas.** The spec's phone panel has none of them; every client needs all of them (features-that-stay). | They go in the panel's "…" sheet, in this order:<br>1. One info row: "Time 1:52 of 8:00 · Handoffs 34 of 200 · $18.40", figures in mono.<br>2. **Tree** and **Canvas**, a ticked pair. Canvas makes the panel's body the live canvas, read-only, with pan, pinch and fit.<br>3. **Run detail**, which opens the run's Detail in the Factories tab.<br>4. **Pause** or **Resume**.<br>5. **Stop**, the destructive row, last, in `--bad`; it asks first.<br>The same rows sit in the Factories tab's run screen sheet on the phone, where Live / Detail is the segmented control the mockup draws. |
| **O6** | **Values off the system's scales** in the approved mockup. Type 11.5, 13.5, 14.5 and 18. Gaps of 10 and 6, and 3 by 5 padding. Colours that are not tokens: `#e0a19b` (errors), `#575a62` (wires), `#1e1716` and `#1d1a14`. | Snap to the scale: 11.5 → 11 (canvas sub-lines) or 12; 13.5 → 13; 14.5 → 14 on the phone; 18 stays only for the detail's large figures (mono 18/500, as `ds-stat--lg`). Gaps of 10 → 8 or 12; 6 → 4 or 8 by context, written per component in 1.2. `#e0a19b` → `--bad`. Wires → `--line-2` at full strength (an idle wire), and `--t3` for a used one. The two issue backgrounds → `--bad-dim` and `--warn-dim`. |
| **O7** | **Selection in accent.** The mockup marks the selected factory with a 2 px `--accent` bar and the selected node with a 3 px `--accent` ring. The system's "selected" is `--bg3` and keeps the accent for focus. | Keep both as the spec draws them. Written into the design system as one rule: "selected in a list whose detail shows beside it" and "selected on a canvas". `--bg2` fill plus the 2 px bar inside the left edge; on a node, a 1 px `--bg0` gap and a 2 px accent ring. Nowhere else. |
| **O8** | **The question card's size** in the docked Director chat. The mockup draws 18/600 with 14/500 labels; the design system's (phase 3, built) is 20/600 with 16/500. | The design system's. The docked chat is the chat panel itself (3.4.4), so one card. |
| **O9** | **Checkbox size.** 14 on the Kanban in the workbench mockup, 16 in the factory mockup. | 16 everywhere (`ds-check`, `DsCheckbox`), with a 44 reach on touch. |
| **O10** | **Auto-compact choices for an employee.** The card says "Auto, or 100k to 1M". The model menu offers Auto, 200k, 300k, 400k, 600k, 800k, 1M (D13). | The same list as the model menu, capped at the employee's model's window. "Auto" means no flag: the employee uses Claude Code's own setting for its model, as any chat does (phase 4). A factory file may name any size from 100000 to 1000000 and the editor shows it inserted in order. |
| **O11** | **Answering a team member's permission request from the Director's chat.** The approved spec draws it: "Panel dev, in Web shell, wants to run a command", with Allow once, Allow for this run, Deny. Today only the Director decides these, with its tool; the person sees them only as text in the Director's chat. | Build it. A request that has gone all the way up to the Director shows as this card to the person: in the docked chat, the "Waiting for you" card, the compact chat page, and Android. The Director can still answer it with its tool, and whoever answers first decides. The Director is told what the person chose. "Allow for this run" adds a rule for this run, as the Director's own "allow with a rule" does. |

### 0.2 The Director's (technical)

| | Question | Recommendation |
| --- | --- | --- |
| **D1** | Finish onward and older servers | A factory that uses Finish onward fails an older server's validator (`finish-not-parent`). The older server stores it, lists it as a draft "N to fix", and refuses to start it. The file stays readable; nothing is lost. Name it in CAPABILITIES as `factory-finish-onward`. Clients offer connecting a manager's Finish anywhere but its parent only when the capability is there; on an older server the editor keeps today's rule. |
| **D2** | A route back into a finished department | It starts the department's **next round** (2.1.2). Its branches' loop limits and no-progress counts reset. Branch round numbers keep counting up (Shell "round 3", not "round 1 again"), so history reads straight. |
| **D3** | Where the run view's model comes from | The server works it out once, as an optional `view` in the run summary (1.5.2). It holds the tree rows, Out now, Returns to read, the waiting items and the figures. Web and Android draw it; neither derives it. This is how the two clients stay alike. Capability `factory-run-view`; without it, clients keep today's run screens. |
| **D4** | The Director chat's wait line | The server adds kind `factory` to the Director chat's `waitingOn` (phase 3, D14) while a permission request or an Ask me is waiting on the person. Then the wait line, the header word ("Needs input"), the strip chip, the bubble and the notification all say "Waiting for you: allow `pnpm build` and 1 more", the same everywhere. |
| **D5** | Dry run on Android | A stateless server route, `POST /api/factories/dry-run`, steps the pure engine (2.3.4). Android's editor uses it. The web keeps its bundled engine (same results; a shared fixture holds them equal). Capability `factory-dry-run`. |
| **D6** | Polls | These go:<br>- the web viewer's 3 s refetch (it runs even for finished runs and redraws the whole flow);<br>- Android's 3 s pane poll and 10 s run poll.<br>All refresh on the `factoryRun` and `factories` events. One safety net stays on each client: a refetch every 60 s, only while the screen is shown and the run is live, which redraws nothing when nothing changed (equal data). |
| **D7** | Size | One run, split as in section 6. Tell the owner early (0, Size). If he prefers, Android's parity backlog (4, rows marked ◆) can go to a 7a-2 run; the spec is written so it splits cleanly. |
| **D8** | Class prefixes and CSS files | New shared components are `ds-` in `src/design-system/ds.css`. The Kanban is `kan-`, in a new `src/design-system/kanban.css` (`KANBAN_CSS`). The Factory screens of `crundi-factories.js` are `fac-`, in a new `src/design-system/factory.css` (`FACTORY_CSS`); today's injected `fx-` CSS (CF 18–132) is removed. The flow bundle keeps `ff-` in `tools/factory-flow/src/styles.css`. `fx-` stays the mockup's own. |
| **D9** | Kanban live update in a workbench panel | Fixed: the `kanban` event reloads the board when `kanbanVisible()` (tab or panel), not only on the tab (W:12490–12497). |
| **D10** | `Running for` and timers | One shared 1 s tick, as the chat header's (phase 3, D15). It runs only while a shown timer belongs to something live (a working step, a wait), and only for the mono figures it changes. A finished, paused or idle run shows still times. |

## 1. Shared pieces (built first; everyone builds against this section)

### 1.1 Files and names

| What | Where | Prefix |
| --- | --- | --- |
| New shared components (web) | `src/design-system/ds.css`, builders in `app/vendor/crundi-ds.js` | `ds-` |
| Kanban (web) | `src/design-system/kanban.css` (new, `KANBAN_CSS` in `src/design-system.js`), the Kanban JS in `src/webapp-html.js` | `kan-` |
| Factory screens (web): list, start, triggers, cleanup, the bench panel, the run's chat column | `src/design-system/factory.css` (new, `FACTORY_CSS`), `app/vendor/crundi-factories.js` | `fac-` |
| Factory cards (permission, ask, waiting card), shared by the run view, the bench panel and the compact chat page | `app/vendor/crundi-factory-cards.js` (new, `window.CrundiFactoryCards`), its CSS in `factory.css` | `fac-` |
| The flow (editor, live canvas, run detail, dry run) | `tools/factory-flow/src/*`, built to `app/vendor/factory-flow.js` and `.css` | `ff-` |
| Android shared components | `android/app/src/main/java/mv/obitech/crundi/ui/ds/` | `Ds…` |
| Android screens | `ui/planning/` | |

Every screen of this phase sits inside the `ds` scope: the Kanban root, the Factories tab root, the Factory panel's body, the flow's mount and its sheets. They read no `--accent-hover`, `--accent-dim`, `--accent-grad`, `--surface-hi`, `--ring` or `--glow`. Android's planning files move from `CrundiColors`, `CrundiType`, `Dimens` and the old `ui/components` to `DsColors`, `DsType`, `DsDimens` and `ui/ds`. No planning file imports an old theme object at the end (a test holds it, 7.2).

### 1.2 Shared web components to add (WS round 0)

These are the controls `redesign-1.md` 6.2 found missing. Each is built once in `ds.css` (and in `crundi-ds.js` where it needs a builder), shown on `/dev/style` in each state at desktop and phone width (`src/style-page.js`, a `#planning` section), and used by WS and PB1. The sizes are the spec's, snapped as in O6.

| Component | Classes | Anatomy and sizes | States |
| --- | --- | --- | --- |
| Danger with no box (the spec's Stop) | `ds-btn--ghost.ds-btn--danger` (one rule for the pair) | Ghost button with a `--bad` label and icon | hover and press: `--bg3` with the label still `--bad`; disabled 40%. Never a red fill |
| List row, two lines | `ds-lrow`, `__lead`, `__name`, `__id`, `__sub`, `__rt` (two lines), `ds-lrow--sel` | Grid 16 · 1fr · auto, gap 0 12, padding 6 8, min 44, radius 8. Lead: a 6 dot or a 14 icon `--t3`. Name 13/500, then a mono id 12 `--t3` 8 after it, then an optional note 13/400 `--t2` 8 after that (`__note`: a run's change request title, UAT r1 WS-7); the name line ellipsizes as one. Sub 12 `--t2` (`--t3` in `ds-lrow--quiet`), one line with an ellipsis. Right: two lines 12 `--t3`, figures mono `--t2`. Phone: min 56, a hairline between rows, name 15/500, sub 13 | hover `--bg2`; selected: `--bg2` plus a 2 px `--accent` bar inside the left edge (O7); `--warn` and `--bad` sub tones; `ds-lrow--off` all `--t3` |
| Section head | `ds-sect`, `__chev`, `__t`, `__n`, `__r` | 32 high, 12 `--t2`, count mono `--t3`, a 12 `chevron-down` that turns −90° when folded (120 ms; none under reduced motion), a right slot (tools or a word), 8 under it. Phone: 48 high, 15/500, count 13, a hairline under. The whole head is one button with `aria-expanded` when it folds | |
| Screen bar and breadcrumb | `ds-bar`, `ds-crumbs`, `__ic`, `__c`, `__sep`, `__cur` | Bar 48, padding 0 12 0 16, gap 12, a hairline under. Crumbs: a 15 icon `--t3`, earlier steps 13 `--t2` (buttons), "/" `--t3`, the current 13/500 (an id in mono), 8 apart. Then a flex spacer, a meta group (12 `--t3`, `--t1` mono figures, 16 apart, 1 × 20 `--line` separators), then the bar's buttons | |
| Segmented with icon, count, full width | `ds-seg__ic` (13, 6 before the word), `ds-seg__n` (mono `--t3`, 6 after), `ds-seg--full` (items share the width) | As `ds-seg`. Phone items 32 high at 13 | |
| Stat tile | `ds-stat`, `__k`, `__v`, `__of`; `ds-stats` (a grid of 3, 8 gap); `ds-stat--lg`; `ds-stat--bare` (no box) | 8 by 12 padding, radius 8, 1 px `--line`, no fill. Label 12 `--t3` over a mono 13/500 figure (`--lg` 18/500), "of 200" 12 `--t3` 400. Bare: the same without the box | |
| Tree | `ds-tree`, `ds-tn`, `__tg`, `__nm`, `__k`, `__sub`, `__rt`, `ds-tn--l1` to `--l4`, `ds-tn--dept`, `--dframe`, `--idle` | Rows min 44 between hairlines (48 on the phone), padding 4 2. Toggle column 20 with a 16 chevron, gap 8. Name 13/500 behind a 14 icon (6 gap), its kind 12.5 `--t3` 6 after. One line under it 12 `--t2` (13 on the phone), `--warn` when waiting. State at the right 12.5: a dot, a mono timer, a tick, "Unread" with the unread dot, a `ds-tag`. 16 of indent a level, one 1 px `--line-2` guide a level (at 9, 25, 41, 57). Department name `--accent` 500. Rows inside an open department on `--accent` at 4%. Not started at 55%. The focus ring is drawn inside with 2 px of side room, so it never covers the state dot | A row with children is one button (`aria-expanded`). Left and Right fold and unfold; Up and Down move (roving tabindex) |
| Card with a head and rows | `ds-card--list`, `ds-card__head`, `ds-card__row`, `ds-card--warn`, `ds-card--edge2` | No padding of its own. Head 40, 0 12, 13/500, a mono count `--t3`. Rows min 48 (52 on the phone): an 18 icon column, gap 8, padding 6 12, a hairline between them, title 13/500 over a 12 `--t2` line, an action at the right. `--warn`: the edge `--warn` at 35%, the head `--warn`. `--edge2`: the edge `--line-2` (the permission card) | |
| Checkbox | `ds-check` | 16, radius 4, 1 px `--line-2`. On: `--t1` fill and a 12 `check` in `--bg0` (stroke 2). The label 12.5 `--t2`, 8 away. 44 reach on touch | focus ring; disabled 40% |
| Mono tag (not a key) | `ds-tag` | Mono 11/500 `--t2`, padding 2 4, radius 4, 1 px `--line-2`, no foot. "max 3", "2 / 3" | |
| Meter line | `ds-mline`, `__fill`, `__mark`, `ds-mline--seg` | 6 high, radius 3, `--bg3`, fill `--t2`, a 2 wide `--t1` mark 3 above and below; `--seg` in n segments, 2 apart. A status tone only when the value is a status | |
| Issues pill | `ds-issues`, `__bad`, `__warn` | A button 28, 0 8, radius 8, 1 px `--line-2`, no fill, 12. Inside, two groups 8 apart, each an icon 13 (`alert-circle`, `alert-triangle`), a mono count and the word, 4 apart, in `--bad` and `--warn`. One group when the other is 0; hidden when both are 0 | hover `--bg3` |
| Still pill with an edge | `ds-pill--edge`, `ds-pill--off`, `ds-pill--dash` | As `ds-pill` (24, 0 8, radius 6, 12) on `--bg2` with 1 px `--line-2` (`--line` and `--t2` when it names a branch), `--t1`, an optional 12 icon 6 before. `--off`: dashed `--line-2`, no fill, `--t3`. `--dash`: 1 px dashed `--accent` at 40% (a factory's departments) | |
| Unread dot | `ds-dot--unread` | 6, `--accent` | |
| Field sizes and parts | `ds-field--32` (13), `ds-field--28` (12.5), `ds-field--select` (value plus a 12 `chevron-down` at the end; a button that opens a menu at its width, a sheet on the phone: `CrundiDS.select`, never a native select), `ds-label` (12 `--t2`, 8 under), `ds-area` (radius 12, padding 12, 12.5/1.6; in the side panel 8 12), `ds-field__note` (12 `--t3` at the end) | 12 at the start, 8 at the end | as `ds-field` |

**Who:** WS, round 0, joined before WS's own screens and before PB1 builds its panels. PB1 can start on the canvas at once (frames, nodes and edges are flow-only, 3.3.3). `crundi-ds.js` gains `CrundiDS.tree(rows, opts)` (render plus keyboard), `CrundiDS.lrow(o)`, `CrundiDS.stat(o)`, `CrundiDS.sect(o)`, `CrundiDS.crumbs(list)`. The flow bundle uses the classes directly (React).

### 1.3 Shared Android components to add (A1 round 0)

The same list as `Ds…` in `ui/ds/`, with the same values and a Roborazzi picture of each (`ds-planning-*`). A2 builds against them, so A1's round 0 is joined first.

| Web | Android |
| --- | --- |
| `ds-btn--ghost.ds-btn--danger` | `DsButtonVariant.GhostDanger` in `DsButtons.kt` |
| `ds-lrow` | `DsListRow` (new `DsListRow.kt`) |
| `ds-sect` | `DsSectionHead` |
| `ds-bar`, `ds-crumbs` | `DsScreenBar`, `DsBreadcrumb` |
| `ds-seg__ic`, `__n`, `--full` | `DsSegmented` gains `icon`, `count`, `fill` |
| `ds-stat`, `ds-stats` | `DsStatTile`, `DsStatTiles` |
| `ds-tree`, `ds-tn` | `DsTree`, `DsTreeRow` (new `DsTree.kt`) |
| `ds-card--list` | `DsListCard`, `DsListCardRow` |
| `ds-check` | `DsCheckbox` |
| `ds-tag` | `DsTag` |
| `ds-mline` | `DsMeterLine` |
| `ds-issues` | `DsIssuesPill` |
| `ds-pill--edge`, `--off`, `--dash` | `DsPill` gains `edge`, `off`, `dashed` |
| `ds-dot--unread` | `DsDotKind.Unread` |
| field sizes, select, label, area | `DsSmallField` gains `height` 32 and 28, `DsSelectField`, `DsFieldLabel`, `DsTextArea` |

Held equal by sizes in `scripts/fixtures/planning-components.json` (WS writes it in round 0; A1 copies it under `android/app/src/test/resources/`; both test against it).

### 1.4 Icons

Use these from the set (`ICON_PATHS`, Android's `DsIcon`): `crown`, `branch`, `join`, `decide`, `flag`, `flask`, `ask`, `wait`, `note`, `user`, `users`, `shield`, `max`, `min`, `zoom-in`, `zoom-out`, `fit`, `history`, `kanban`, `list`, `paperclip`, `check`, `trash`, `play`, `pause`, `stop`, `factory`, `more`, `chevron-down`, `chevron-right`, `refresh`, `copy`, `download`, `upload`, `key`, `cpu`.

Missing ones are drawn on the same 24 grid at stroke 1.5, added once to `ICON_PATHS` (W, by WS) and to Android's `DsIcon` paths (A1). Each is listed in `/dev/style`'s icon grid. No emoji, and no Unicode marks for icons. This includes the editor's "✓/⚠" skill chips and the Mindmap link's "🔗", which become icons.

### 1.5 Data shapes (WC first; clients start against these at once)

Every field below is optional and named in CAPABILITIES (1.5.6). An older server sends none of them, and the clients keep today's behaviour there, saying so in place ("This server does not support it") where a control would otherwise be missing.

#### 1.5.1 Factory definition

```jsonc
// roster entry: one new optional field
{ "id": "emp_web", "name": "Web lead", "model": "opus", "effort": "high", "memory": "keep",
  "autocompact": 400000 }       // or "auto" is NOT stored: Auto = the field absent (O10)
// a manager's Finish may now target a node of its parent's branch (2.1.1); nothing else changes in the file
{ "id": "e9", "kind": "flow", "source": "weblead", "sourceHandle": "finish", "target": "webtester" }
```

`GET /api/factories/get?id=` gains an optional `tree` (the read view's rows, 1.5.3, for O1's phone read view and the editor's Team tree). It also gains `autocompactSizes: [200000, …, 1000000]` and `modelWindows: { "<model alias or id>": 1000000 }`, so the editor caps the list per model without a table of its own.

#### 1.5.2 Run summary: `view` (capability `factory-run-view`)

`GET /api/factory-runs/get?id=` and each row of `GET /api/factory-runs` (the list rows' `view` carries only `short`, `line`, `lineTone`, `working` and `figures`) gain:

```jsonc
"short": "r7",                                      // also on the list rows, on a card's run and on the Director chat's factory info (factory.short)
"resultEntry": "e123",                              // optional: the result card's entry in the Director's chat, once there is one (Open the result scrolls to it)
"canDiff": true,                                    // optional, on the list rows too: the worktree is there to read the diff from (UAT F199); false once it is merged, kept or discarded
"edgeCounts": { "e3": 2 },                          // optional, the run alone: how often each connection was taken (UAT F245)
"view": {
  "short": "r7",                                    // the run's place among its factory's runs (UAT WC-1): the one short id every client shows, never derived by a client
  "line": "2 waiting on you, Web shell out",        // one line for a run row (list, panel, Kanban card)
  "lineTone": "warn",                               // "" | "warn" | "bad"
  "working": true,                                  // optional: somebody is at work on a step right now (UAT F209, F210)
  "figures": { "elapsedMs": 6730000, "maxMinutes": 480, "handoffs": 34, "maxHandoffs": 200, "costUsd": 18.4,
               "since": 1797800000000 },            // since: start of the live clock while running (its value stays put between changes), else absent (still)
  "tree": [ /* 1.5.3 rows */ ],
  "out": [ { "home": "weblead", "branch": "shell", "name": "Shell", "dept": "Web shell", "round": 2, "of": 3,
             "step": "Web reviewer", "words": "Web reviewer", "tone": "", "since": 1797800400000 } ],
  "returns": [ { "home": "manager", "branch": "design", "name": "Design system", "what": "Finish",
                 "words": "read by the Director now", "at": "2026-12-13T21:02:00Z", "reading": true } ],
  "waiting": [ { "kind": "permission", "id": "p7", "title": "Allow pnpm build", "mono": "pnpm build",
                 "sub": "Panel dev, Web shell", "head": "Panel dev, in Web shell, wants to run a command",
                 "passedBy": "Web lead", "why": "In apps/web. Web lead cannot allow commands in this run",
                 "cwd": "apps/web", "canRule": true },
               { "kind": "permission", "id": "own:req_12", "own": true, "title": "Allow npm test", "mono": "npm test", "sub": "Director",
                 "head": "Director wants to run a command", "why": "Its own request, waiting in its chat: answered once.", "cwd": "", "canRule": false },
               { "kind": "ask", "tokenId": "t9", "nodeId": "owner", "title": "Which goes first in phase 2?",
                 "sub": "Ask me, Owner branch", "head": "Owner, in Phase 2, asks you", "why": "The Phase 2 branch waits here until you answer.",
                 "branch": { "home": "manager", "id": "phase2", "name": "Phase 2" },
                 "prompt": "…", "replies": [ { "id": "r1", "label": "Web chat, then Android", "hint": "…" } ] },
               { "kind": "secret" | "cap" | "crash" | "finish" | "pc-away", "title": "…", "sub": "…" } ],
  "departments": [ { "nodeId": "weblead", "name": "Web shell", "manager": "Web lead", "state": "out",
                     "round": 1, "finishedAt": "", "after": { "nodeId": "webtester", "label": "Web tester" } } ]
}
```

- `waiting` lists what needs the person, first what blocks most: permissions that reached the top (O11), Ask me questions, a secret's PIN, a cap or limit hit, a crash, the finished run's decision, a PC away. It is `[]` once the run is over, and a crashed run has only its `crash` item: nothing else can be answered until Recover (UAT F206, F207).
- `working` is true only while some step's dot is `live`: a person working, deciding or on a job. It is false while only a Wait, an Ask me, a permission or a join is out, and on a paused, finishing, ended or crashed run. A run's live dot and any pulse on a client follow it alone; without it (an older server) a client goes by `figures.since`.
- A permission's `mono` is the command without a leading `cd X &&`; `cwd` is where it runs (the `cd`, or the tool's own `cwd`, shown from the worktree down), and `why` starts "In <cwd>." when there is one.
- `own: true` (UAT WC-9): a request of the Director's own, waiting in its chat while its permission mode is normal. Its `id` is `own:<requestId>`; it is answered through the same `permission` action, once only (`scope: "run"` is refused), and the Director's chat gets the answer as if it was given there. It counts for the run's `line` like any request.
- `out` is empty once the run is over (stopped, finished, discarded, crashed). `dept` is left out for a branch of the Director's own; `round` is the department's round for a branch into a department; `of` is the route back's `maxRounds + 1`, or 0 when it has no cap.
- Dots follow the one rule: `live` working, `warn` waiting on the person, `idle` (`--t3`) done, with the tick, `parked` (hollow) not started or still, a Wait step included. A step whose person is not in a turn (waiting for a seat or a PC, or the Director resting) is `parked`. A department's row, and its After Finish row, is `live` only while somebody inside it is at work (UAT F209).
- A crashed run reads as crashed even when it was paused when Crundi went away ("Paused, then stopped when Crundi restarted"). A run stopped while it was paused reads as stopped.
- On a run that is over the summary itself holds nothing open either (UAT F62, F206): `asks: []`, `waitingOn: ""`, `paused` and `capHit` null, and in `branches[].list[]` no `out: true`: what was out has `out: false, stopped: true`.
- `departments[].state` is one of `not-started` | `out` | `working` (its manager mid-turn) | `waiting` (its manager idle with branches out) | `finished` | `after` (finished and its parent's branch goes on after it, `after` naming the step) | `escalated` (its manager escalated instead of finishing; its round counts as worked: `round` is at least 1) | `stopped`. A client meeting a state it does not know draws it as `finished` without the tick.
- Words are the server's, in the design system's writing rules, so both clients show the same sentence.

#### 1.5.3 Tree rows (the run's, and the definition's read view)

```jsonc
{ "id": "dept:weblead", "parent": "dir", "level": 1, "kind": "director" | "department" | "manager" | "branch" | "step" | "after" | "ask",
  "icon": "crown" | "branch" | "flask" | "ask" | "user" | "decide" | "wait" | "join",
  "name": "Web shell", "k": "round 2 of 3",            // kind words after the name, 12.5 --t3 ("manager", "back", "round 1")
  "sub": "2 of 3 out, 1 to read", "subTone": "" | "warn" | "bad",
  "state": { "dot": "live" | "ok" | "warn" | "bad" | "idle" | "parked" | "unread" | "",
             "since": 1797800400000,                   // a mono timer from here while live; absent = still
             "text": "Unread" | "", "tick": true, "tag": "max 2" },
  "open": true,                                        // the default; clients keep the person's own fold per run id
  "target": { "chatId": "…", "nodeId": "…", "tokenId": "…" } }
```

The definition's tree (`/api/factories/get`, `tree`) uses the same rows with no `state`, and `sub` naming the people ("Web lead, 3 branches, 5 people").

**The order (UAT D-a).** The server's `tree` is the only order: no client re-sorts the rows or builds a tree of its own (Android's and the web's tests compare row for row with `scripts/fixtures/factory-view`). The rows follow the definition's flow order:

1. The Director's row first (`dir`).
2. Then the Director's own branches, in the order its fork sends them (the Director node's `branches` array, as `branchesOf` gives it), each at level 1.
3. A branch that leads into a department is that department's row (`dept:<id>`), in the branch's place. Under it, at the next level: its manager's row (`mgr:<id>`), then the department's own branches in its fork's order (each again a department in place where it leads into one), then the department's "After Finish" row (`after:<id>`) when its Finish leads on.
4. A factory without branches: the Director's row, then a `step:<tokenId>` row for each step at work, in the run's token order.

The run's tree and the definition's tree have the same rows in the same order; the run's adds `state`.

#### 1.5.4 New and changed routes

| Route | Change | Capability |
| --- | --- | --- |
| `POST /api/factory-runs` action `permission` `{ id, runId, allow: true\|false, scope: "once"\|"run", note? }` | The person decides a request that reached the Director (O11). "run" adds a rule for this run, worded as the Director's own rule from the request (`factory-permissions.js`'s rule shape). Refused with the reason if it is no longer waiting, or was not sent to the top. | `factory-person-permission` |
| `POST /api/factories/dry-run` `{ definition, state?, log?, action }` → `{ ok, state, log, needs }` | A pure step of the engine for the Dry run (D5). No run, no disk, no chat. The client keeps `state` and `log` and sends both back with the next action; the answer's `log` is the one sent in plus this step's lines (the last 80; `start` begins a new one). Each `needs` entry is `{ tokenId, nodeId, status, who, name, ask? }` with the engine's requirements spread flat in it (`mode`, `canFinish`, `branches`, `route`, `noteTargets`, `waiting`, `finishTo`) and also whole under `requirements`. The log's words are `dryRunWords` / `dryRunAction` (`src/factory-guide.js`) on every client; `scripts/fixtures/factory-dryrun.json` is the walk both clients replay. | `factory-dry-run` |
| `GET /api/kanban` task fields | `run: { id, short, status, line, tone }` on a card whose kanban trigger started a run (O3) | `kanban-card-run` |
| `POST /api/factory-runs` actions `ask`, `permission`, `endWait` (and a Wait's signal URL, and the Director's own `factory_permission`) | Refused with `ok: false` on a run that is over ("The run is stopped; it takes no more answers") and on a crashed one ("This run crashed: use Recover first, then answer"). Nothing changes in the run (UAT F206) | none (a refusal) |
| `POST /api/factory-runs` action `resume` | Refused on a crashed run: "This run crashed: use Recover first, then resume it"; on a run that is over: "The run is stopped; there is nothing to resume". Recovered and resumed, a Wait that came due meanwhile ends at once (UAT F207) | none (a refusal) |
| `GET /api/factories` rows | `stepCount`: the steps without Start and End (UAT F195); `nodeCount` stays, for older clients | none (optional; without it a client shows `nodeCount`) |
| `GET /api/factories/get` | `tree`, `autocompactSizes`, `modelWindows` (1.5.1) | `factory-run-view` |
| `POST /api/factories` `save` | Refuses a roster `autocompact` that is not a whole number from 100000 to 1000000, with "Auto-compact for "Web lead" is Auto or a number of tokens from 100000 to 1000000" | `factory-autocompact` |
| Director chat `waitingOn` | kind `factory`, words "Waiting for you: allow `pnpm build`" or "Waiting for your answer: Which goes first in phase 2?", `more` for the rest (D4) | `factory-run-view` |

#### 1.5.5 Events

Nothing new. `factories` and `factoryRun` (SSE on the web, `api.events` on Android) already fire on every change that `view` reflects, and `kanban` on a card change. A run's change that changes a card's `run` line also emits `kanban` for that project (WC).

#### 1.5.6 CAPABILITIES (in `src/client-version.js`, after `factory-branches`, in this order)

`factory-finish-onward`, `factory-autocompact`, `factory-run-view`, `factory-person-permission`, `factory-dry-run`, `kanban-card-run`. `test-client-version.mjs` holds the order. MIN_SERVER and MIN_CLIENT are not raised.

## 2. Server (WC)

### 2.1 A department's Finish continuing into its parent's branch

The example to build and test (the card's): Director → branch "Web" → **Web lead** (a manager, branches Shell and Panels) → Finish → **Web tester** → **Approved?** (yes/no, answered by the tester) → *no*, round limit 2: back to **Web lead**, a new round of its department → *yes*: back to the **Director**. The same shape as the mockup's Web shell → Web tester → Approved?. It becomes `scripts/fixtures/factory-finish-onward.json` (definition) and is added to `scripts/factory-fixtures.mjs` as `finishOnward()`.

#### 2.1.1 Validator (`src/factory-model.js`)

- **`branchTree` (W 589–606 region, the walk).** When the walk of a branch reaches a manager node already registered with the same `parent` and `parentBranch`, it has met that department again by a route back into it. That is not `branch-escapes`: carry on (it is seen). Any other second meeting stays `branch-escapes` as today.
- **The Finish rules (889–892 and 1045–1050).**
  - A manager's (`employeeId` set) Finish may go to its parent's node (as today) or to any node of its parent's same branch (`tree.nodeBranch.get(target)` equal to `{ home: parent, id: parentBranch }`). That includes an employee step, a decision, a wait, an Ask me, a Join (subject to the fork rules), or another manager's node in that branch.
  - Refused with `finish-not-parent`, in today's words updated to "The Finish of "Web lead" must stay in "Director"'s branch "Web": go back to "Director", or on to a step of that branch":
    - End, or Start;
    - a node of another branch or department (the walk also reports these as `branch-shared` or `branch-escapes`, and only one message is kept per edge);
    - its own department's nodes (reported as `branch-shared`).
  - The Director's Finish still goes only to End (`finish-not-end`).
- **Loops.** A route back into the finished department makes a cycle through the Finish edge. That edge is not a branch edge, so the cycle needs a round limit on its way back (`loop-no-limit`), as the card asks. Nothing to add: the existing rule catches it. A test says so.
- **`output-unwired` hint** for a manager's Finish: "Connect its Finish to its own manager, or on to the next step of that manager's branch."
- **`cannot-finish` and reachability** are unchanged and already cover the steps after a Finish.
- **Old factories:** every factory that validated before still validates with the same errors and warnings, in the same order and the same words (2.1.5, V-old).

#### 2.1.2 Engine (`src/factory-engine.js`)

Today a manager's Finish walks its seat token along `finish` (`traverse`, 444–449). When that reaches the parent's node, the token becomes the parent branch's return (`branchReturn`). The token keeps `t.branch` (the parent's branch, its round and the parent's seat). So when the Finish leads to a step instead, `arrive` already puts the same token to work there as that branch's token. What changes:

1. **Marking an onward Finish.** In `handoff`, when `atManagerNode && p.finish` and the `finish` edge's target is not the parent's node (`ix.tree.managers.get(node.id).parent`):
   - set `r.deptDone[node.id] = { round: r.deptRounds?.[node.id] || 1 }` (no `at`: a history seq would differ between a live run and one recovered from its journal; the time of the Finish is the `dept-finish` line's, which the view reads as `finishedAt`);
   - log `{ type: 'dept-finish', nodeId, round, to: targetId }`;
   - then traverse as today.

   A Finish straight to the parent sets nothing, so a factory from before runs exactly as it did, and its state never gains these keys. When the parent's branch comes home (`branchReturn` at the parent for that branch), `deptDone` of the departments it led on from is cleared: a later send of the branch is a new round of the branch, not a route back into a finished department (UAT WC-18).
2. **A route back into a finished department** (`arrive` at a manager node with `r.deptDone[node.id]`, the token not being its own branch's return):
   - Its round is `r.deptRounds[node.id] = (r.deptRounds[node.id] || 1) + 1`, and `deptDone` for it is deleted.
   - Every node of its department, nested departments included (`departmentOf` plus their nodes), has its `edgeCounts`, `exhausted` and `fingerprints` cleared.
   - `branchStopped` and `branchEscalated` for its branches are cleared.
   - Log `{ type: 'dept-round', nodeId, round }`.
   - The manager is then activated with a woken context saying so ("Your department is sent back for round 2: <the message on the route>").
   - Its branch round numbers keep counting (D2).
3. **Finish checks** are unchanged: refused while a branch is out or a return is unread (`checkBranchHandoff`), which also guarantees nothing of the department is left out when its token moves on.
4. **Escalations and permissions** from the steps after a Finish go to the parent, as in any branch. `managerNodeOf` and the escalation path find the step's branch as the parent's, since `branchTree` places those steps in the parent's branch. A test proves both (2.1.5).
5. **`requirements()`** for a manager whose Finish leads onward says where it goes. `canFinish` stays true; a `finishTo: { nodeId, label, then: parentLabel }` is added for the prompt.
6. **`branchesIn` and the run summary.** A finished department whose branch goes on shows in `view.departments` as `after` (1.5.2), and the tree draws it as the mockup's "After Finish: Web tester" row under the department.

#### 2.1.3 Journal and runner

- **No new engine event types**, and `JOURNAL_VERSION` stays 2. Everything new in the engine is state it derives from the events already journaled (`handoff`, `ask-reply`, `wait-done`, `escalate`), so `reduce()` folds it deterministically.
  - One runner event is new (auto-compact, 2.2): `autocompact-off { employeeId, where, worker, name }`, journaled when a Claude Code without `--autocompact` started someone without it, so later starts on that machine leave the flag out and the run's history says so once. An older server's `reduce()` skips an event type it does not know (its `default` case), so the run folds the same there except for that history line. `specs/factory.md` lists it with the journal's events.
  - An old run never reaches the new code: its snapshot's validator refused any Finish but the parent's.
  - A run of the new shape started on this server and later replayed by an older server folds without `deptDone` and `deptRounds`, and an onward Finish still walks on (today's `arrive` allows it). The new-round reset is then missing. That is a downgrade case, written in `docs/factory-branches.md` and not supported further.
- **`factory-runner.js`**:
  - `summary()` gains `view` (1.5.2).
  - The recovery overview (`recoveryOverview` in prompts) says when the run was mid-way after a department's Finish ("Web shell finished; its branch is on Web tester").
  - The Director's tick text names a department that finished and went on.
  - Nothing else changes in how effects run.

#### 2.1.4 Words: prompts, guide, skill, spec

- **`src/factory-prompts.js`:**
  - Line 124: a manager whose Finish leads on is told "Your Finish hands your report on to "Web tester"; the branch carries on from there and comes back to "Director"".
  - 232–234 likewise.
  - The woken context for a department round 2 (2.1.2, point 2).
- **`src/factory-guide.js`:**
  - The `finish` paragraphs (128, 159–172, 182–184) gain the new shape, with the example as a JSON snippet.
  - "A route back into a finished department starts its next round; loops after a Finish need a round limit like any loop."
- **`skills/crundi-factories/SKILL.md`**: the same, in its branches section.
- **`specs/factory.md`**: §2.6 (`finish`, 165–178), rule 14 (369–370), the validator codes, §3's runtime with `deptDone` and `deptRounds`.
- **`docs/factory-branches.md`**: a section "A department's Finish can lead on". Also correct the status line ("not built yet" → "built in Stage A; Finish onward in phase 7a").
- **Every `factory_*` tool description in `src/mcp-tools.js` that says a manager's Finish "goes to its parent"** says "reports to its parent, or hands on to the next step of its parent's branch".

#### 2.1.5 Tests (WC; in `npm run check`)

`scripts/test-factory-branches.mjs` (validator):
- **V1** The example validates with no errors.
- **V2** Finish → End refused (`finish-not-parent`, the new words).
- **V3** Finish → a node of a sibling department refused.
- **V4** Finish → a node of its own department refused (`branch-shared`).
- **V5** The route back into Web lead without a round limit is `loop-no-limit`, and with one it passes.
- **V6** Finish → another manager's node in the same parent branch validates, and that manager is the parent's child (`branchTree`).
- **V-old** Every factory in `scripts/fixtures/` and `scripts/factory-fixtures.mjs` from before (listed by name in the test) gives the same `validate()` result as at the base commit: a golden, `scripts/fixtures/validate-golden.json`, recorded from `47bac06d` and compared byte for byte.

`scripts/test-factory-engine.mjs`:
- **E1** Web lead finishes: the token is at Web tester as work in the Director's "Web" branch, and the Director stays waiting.
- **E2** Approved? yes returns to the Director as Web's return.
- **E3** Approved? no enters Web lead as `dept-round` 2: its loops are reset, `deptRounds` is 2, its next `send` is Shell round 2.
- **E4** Approved? no a third time: the limit of 2 is used up and the token escalates to the Director.
- **E5** An escalation from Web tester goes to the Director as Web's return marked as an escalation.
- **E6** The Director cannot finish while Web tester works (a branch is out).
- **E-old** A Finish straight to the parent leaves no `deptDone` or `deptRounds` in the state.

`scripts/test-factory-branches-run.mjs` (fault injection and replay, the runner with fake chats, as `killAt` today), at each new point:
- **K1** the Web lead's onward Finish;
- **K2** Web tester mid-turn;
- **K3** Web tester's handoff;
- **K4** Approved? no into Web lead (`dept-round` written);
- **K5** Web lead's round 2 sending Shell;
- **K6** Web lead's second Finish;
- **K7** the Director's Finish.

Each is killed there and recovered, and must end exactly as the uninterrupted run (`signature` equal), with `replayEqualsLive`, `deliveredOnce` and `notesDelivered`. Also:
- **P1** Pause and resume at K2 and K4, also across a restart.
- **R1** A permission asked by Web tester is sent to the Director (decider `manager`), not to Web lead.

Old behaviour:
- **O-v1**: today's `oldJournal()` and `oldRun()` still pass unchanged.
- **O-v2** (new): a branched version 2 journal recorded with the base commit's code is `scripts/fixtures/factory-journal-v2.json`. It holds the Mobile/Web example run to the end, with a hash after every event, as the v1 fixture does. It folds with today's code to the same hashes after every event. WC records it from a checkout of `47bac06d` in the run's notes folder (deleted after), not from the new code.

### 2.2 Auto-compact per employee

- **Model** (`normalizeFactory`, after `runsOn`, 236): `autocompact` is kept only when `normalAutocompact(r.autocompact)` (`src/chat-defaults.js`) is a number. Otherwise it is absent, so "auto", empty and invalid values are all Auto. It is only written when set, so a factory without it saves byte for byte as before.
  - The save route refuses an invalid value with the reason (1.5.4) rather than dropping it silently.
  - The validator warns `autocompact-over-window` when the size is larger than the person's model's window (from `src/chat-models.js`'s table): "Auto-compact at 1M is past Haiku 4.5's window of 200k; Claude Code uses its own."
- **Launch** (`factory-runner.js` spawn, 924; `agents.spawn` → `claudeUi.create`, 3254): pass `autocompact: r.autocompact || ''`. In `claudeUi.create` a new option `autocompact` adds `autocompactArgs(v)` (`chat-defaults.js` 52) after `--effort`, and sets the session's `autocompactLaunched` (claude-ui 2275) to it. Any later relaunch of that chat by claude-ui (Compact and resume, a restart of the chat) uses it again.
  - This applies to every spawn of that person: a fresh chat, a resume (`resumeId`), recovery after a restart, a worker PC (the args are passed through `workers-chats.js` `chat.spawn` unchanged), the Director too.
  - The Gatekeeper and every other chat in Crundi launch as today: no flag (phase 4's rule stands for them; the comment at claude-ui 1915 is updated to say factory employees are the one exception).
- **An older Claude Code without the flag.** This server's Claude Code has it (phase 4 checked 2.1.345). A worker PC's may not. If a spawn exits at once with Claude Code's "unknown option '--autocompact'", the runner starts it again without the flag and writes one line to the run's log: "Web lead's PC runs a Claude Code without --autocompact; started without it". This is tested with a fake.
- **Older servers** never read the field (their `normalizeFactory` drops it), so a factory with it runs there with Claude Code's own window, and saving it there drops the field. The editor says so beside the control when the capability is missing (3.3.5).
- **Tests** (`scripts/test-factory-autocompact.mjs`, new, in `check`):
  - normalize keeps 400000, drops "auto", "", 50000 and "abc";
  - save refuses 50000 with the words;
  - spawn args contain `--autocompact 400000` exactly once for that person, on a new chat, a resume, a recovery, and a PC spawn;
  - none for a person without it;
  - for a factory without the field, the whole argument list equals the base commit's (a snapshot from `47bac06d`, `scripts/fixtures/factory-spawn-args.json`). The snapshot masks the value of `--append-system-prompt` (the system prompt's words change with the prompts of this phase; the flag and its place in the list are still compared), and nothing else;
  - the retry without the flag;
  - the over-window warning.

### 2.3 Run view data, the person's permission, waits, dry run

#### 2.3.1 `view`

As 1.5.2, built in one place (`factory-view.js`, new, pure, from `summary`'s inputs), so it can be tested without a runner. `scripts/test-factory-view.mjs` (new) runs the Mobile/Web example and the Finish onward example through fixed states and compares with `scripts/fixtures/factory-view/*.json`. The clients test their drawing against the same files (WS and A1 copy them, 7.1, 7.2).

#### 2.3.2 The person's permission (O11)

- `factory-runner.js` gets `personDecides(runId, id, allow, scope)`, beside the Director's path (1922–1957). It is accepted only for a request whose `decider` is the Director (the top).
- It records `decided(…, by: 'person')` and, for `scope: 'run'`, adds the request's rule to the run's rules (the same shape the Director's `rule` uses, refused for a secret's request: a secret is answered each time).
- It tells the Director in its chat: "You (the person) allowed Panel dev's `pnpm build` for this run".
- A Director's later answer to the same id gets "already decided by the person".
- In `view.waiting`, `canRule` is false for a secret.
- Tests in `scripts/test-factory-permissions.mjs`: first answer wins both ways, scope run adds the rule, a secret refuses scope run, a non-top request refuses.

#### 2.3.3 The Director chat's `waitingOn` (D4)

In `src/claude-ui.js`, `waitingOn`, a chat with `factory.role === 'manager'` asks the runner for its run's `view.waiting` (a callback set by the runner, `setFactoryWaits(fn)`). It adds a wait of kind `factory` for a permission or ask, with target `{ runId, id }`. The phase 3 order applies (what needs the owner first). `test-chat-waiting-on.mjs` gains the case.

#### 2.3.4 Dry run route (D5)

- `POST /api/factories/dry-run` runs `factory-engine.js` functions on a state the client sends back each step (`createRun` on first call, then `handoff`, `askReply`, `waitDone`, `escalate` as the action says). The fake treeHash is "nothing changed" when the client says so.
- It returns the state, the last 80 log lines (worded as the web's Dry run, which moves its wording into `factory-guide.js`'s `dryRunWords` so both say the same), and what the next actor must answer (`requirements`).
- Owner only. The same routes as the web's Dry run, held equal by `scripts/fixtures/factory-dryrun.json` (a scripted session; the web's bundled engine and the route give the same log).

### 2.4 A run on a Kanban card (O3)

- `src/factory-triggers.js` records the card's task id on the run's trigger (it has the card when it fills `{{card.*}}`). The run keeps `trigger.cardId` (`summary.trigger`).
- `GET /api/kanban` adds to each task the newest run started from it: `run: { id, short: "r7", status, line, tone }`, using `view.line`.
- A run's status change emits `kanban` for its project.
- In `kanban-store.js` this is read-side only: nothing is stored on the card.

### 2.5 Seeds for the owner's try (WC)

`scripts/seed-factory-try.mjs` (new; called by `scripts/owner-try.sh up`):
- copies this factory (`Crundi redesign (Director)` from the live data, read only) and the Finish onward example into the try's dev Crundi;
- fills a Kanban board with about 12 cards over the four columns, with subtasks, an attachment, and a card that started a run.

It writes only into the try's own data folder.

## 3. Screens

Each screen has its spec section, the shared components it uses, what builds it on each client, and the features that stay (section 4 has the full list). Sizes are the mockup's, snapped as O6; "phone" is under 641 on the web and under 641 dp on Android.

### 3.1 Kanban (WS web, A1 Android)

Design system, Kanban; the workbench mockup's panel; `#bench`'s Kanban panel for the card's run line.

- **Toolbar** (`kan-bar`, 0 0 12): **Add task** (`ds-btn--sm --primary`, `plus`), then ghost small buttons, then **Board | List** (`ds-seg`) at the right:
  - **Trash** (`trash`, count mono `--t3`, hidden at 0);
  - **History** (`history`);
  - **Media** (`image`, kept from today).

  It folds by the bar's own width (container `kan-bar`), never cutting Board | List (features-that-stay):
  - under 480 Trash, History and Media are icon buttons with their counts (`ds-ib--count`, title and label);
  - under 360 Board | List shows their two icons (`kanban`, `list`);
  - under 300 Add task is its `plus` alone (label kept for the screen reader).

  The phone's tab is the same bar at its width.
- **Board** (desktop and panels 700 or wider). Columns side by side:
  - each min 272 and max 360, 8 apart, the board scrolling sideways in its own box;
  - a head per column (`ds-sect`, not folding: name 13/500, mono count `--t3`), today's order and names from the server (Backlog, To do, In progress, Done; "Other" for an unknown status, its head `--warn`);
  - a dashed **Add task** slot (32, radius 8, 1 px dashed `--line-2`, `--t3`, hover `--t2`) at each column's foot, turning into the inline blank card (today's behaviour: Enter adds and stays open, Esc cancels, blur saves, the draft survives a refresh).

  Under 700 the columns stack as folding sections (`ds-sect` with chevron), as today's 700 container rule.
- **Card** (`ds-card`, `kan-card`):
  - title 13/500; the 4-line body (12.5 `--t2`, clamped);
  - subtasks under a hairline (12 above): rows with `ds-check` (16), the text 12.5 `--t2` (done: `--t3`, no strike-through, the design system's checklist rule), the paperclip count, a row "…" (`ds-ib--row`);
  - the meta row 12 under (12 `--t3`, 12 apart):
    - the done count (`check` 13 plus mono "2/5");
    - the progress line (`ds-mline` at 2 high, flex; `--ok` only when all are done);
    - attachments (`paperclip` 13 plus a mono count);
    - the Mindmap link count (`network` 13 plus a mono count; opens the Mind map);
    - the run line (O3: a dot, "Factory" plus a mono "r7", the run's `line` in `--t2`; opens the run);
  - "…" for the card menu, and "+ Subtask" (ghost small) when it has no subtasks.

  Hover `--bg3`. A compact card (no subtasks) keeps today's: its "…" sits in the title row.
- **Card menu** (`ds-menu` desktop, `ds-sheet` phone): Add subtask, Attach media, Brainstorm in the Mind map, Edit, **Move to** (a submenu of the columns, the current one ticked; new on the web, Android's chips become this), a separator, then Delete (`ds-mi--danger`; no confirm, it goes to Trash, as today).
- **Subtask menu**: Mark done or not done, Attach media, Rename, Delete.
- **Edit**: the shared dialog (`ds-dialog`, 560; a sheet on the phone) with title, Column (`ds-field--select`) and Description (`ds-area`), Save. One step replaces today's two-step `askText` on the web; Android's dialog takes the same fields.
- **Attachments**: the paperclip opens a popover (sheet on the phone) of thumbnails, 56 square, radius 8, 8 apart, then "+" (Attach, opens the media modal for this task). A thumbnail opens the viewer. Android gains all of this (◆).
- **List** (O2): `ds-sect` per column (folding), then `ds-lrow` per card: lead `kanban` icon 14, title, sub "Subtasks 2/5 · 1 attachment · Factory r7 running", and at the right "…". Rows drag to reorder or move between groups; tap opens Edit.
- **Trash**: two sections ("Deleted tasks", "Deleted subtasks", each `ds-sect` with its count), rows `ds-lrow--quiet` (name, "Backlog · deleted 3 days ago" or "in <task>"), Restore (`ds-btn--sm`). Each section has its own empty line.
- **History**: rows (mono time 12 `--t3`, the message 13), newest first; "No history yet".
- **Media**: today's media modal for Kanban media, opened by the toolbar's Media.
- **States**: "Select a project to use its Kanban board" (no project), "Loading the board" (no spinner loop: the text only), "Could not load the board: <reason>" with Retry (the one Retry).
- **Drag**: today's pointer drag (6 px threshold, 320 ms touch hold, a tilted clone, a 2 px `--accent` drop line, edge auto-scroll only while dragging), and drops on a chat or terminal as `[Kanban Task ID: …]` and `[Kanban Subtask ID: …]`. Keyboard: Move to in the menu (above).
- **Phone**: the List is the default view (O2), Board one tap away (remembered per device). Menus are sheets; the toolbar is the same bar.
- **Panel**: the Kanban as a workbench panel keeps `ds-ph` (icon `kanban`, title "Kanban", Refresh, "…", Pin, Full screen, Close) and the same body. The live update reaches it (D9).
- **Android** (`Kanban.kt`, A1): the same screen from `Ds…` components. It gains attachments and Media (◆), Move to as a submenu, the run line, List, the per-column inline add, and History and Trash in the same rows.

### 3.2 Factories list (`#list`; WS web, A1 Android)

- **Bar** (`ds-bar`):
  - crumbs "Factories" with a mono count;
  - then **All runs** (ghost, `history`), **Cleanup** (ghost, `trash`; kept from today), **Import** (ghost, `upload`), and **New factory** (default, `plus`). New factory opens a menu or sheet: Blank, From a template…, A copy of… (Android's sheet, now on both).
- **Desktop** (1280 and up): three columns, `400 | 1fr | 1fr`, 8 gap, 8 padding, each a framed panel (`ds-pn`, body padding 16).
  1. **Start a factory**:
     - the two-line explanation;
     - **Factory** (`ds-field--select`, crown 14, "6 departments" note);
     - **Change request**, the factory's CR template as today's start form fields (title, sections, attachments by Attach, drop and paste; the draft kept per factory);
     - **Start from** and **Permissions** as option tiles (`ds-stat` look with a chevron; Start from = the base branch, shown from the precheck; Permissions = "When the work is done": As the factory says, Show me first, Merge automatically);
     - "Recover by itself after a crash" (`ds-check`, the factory's `autoRecover`, editable here as today's start form has the merge mode);
     - **Start a factory** (`ds-btn--primary`, full width);
     - the closing note (12 `--t3`: "Runs in `factory/crundi-redesign-r8`. The Director's chat opens in the workbench; nothing merges into `dev` until you approve.").

     The precheck's three states are kept: already running here, with Open it; the branch note; uncommitted changes. So are the secret PINs, Start anyway for missing skills, and the lock upgrade.
  2. **Saved factories** (`ds-sect` head with a mono count):
     - a filter (`ds-field--28`, `search`, "Filter by name, department or person") and **Last run | Name** (`ds-seg`);
     - rows `ds-lrow` (lead `crown` for a factory with a Director's departments, else `factory`; name; sub "6 departments, 21 people"; right: a dot and the mono last run "13 Dec 03:10", or "Never run", or "Running, r7" with the live dot);
     - the selected row expands (O7 bar): its description, its departments as `ds-pill--dash`, the Ready or "Draft · 2 to fix" mark, then Edit (default small), Open run r7 (ghost, when running), Start, Duplicate, Export, Delete (ghost danger, asks: "Delete "X"? Runs that already started keep their own copy.");
     - the foot "23 factories, 1 running".
     - **Templates** follow as a folding section of rows (name, goodFor, "Use this").
  3. **Recent runs** over **Triggers**, two panels stacked.
     - Runs: rows `ds-lrow` (dot, name plus mono "r7", sub `view.line` with its tone, right: "Today 19:42" over "1:52:10 · $18.40"), with All runs in the head.
     - Triggers: rows (icon by kind: `calendar`, `kanban`, `branch` for a git tag, `link` for a webhook; name "Nightly at 02:00" with the time mono; sub the factory and what it does; right: a dot and "Next 02:00" or "Last 19:42" or "Paused"), with **Add trigger** in the head. A row opens the trigger dialog (3.8).
- **Under 1280**: two columns (Start | Saved), with Runs and Triggers under Saved.
- **Phone** (`#list` at 390):
  - the panel header "Factories" plus a mono count;
  - the explanation;
  - **Start a factory** (primary, full width, 44 high on the phone: the one place the spec's 44 primary is kept, as the design system's phone primary);
  - folding sections:
    - **Running** (rows);
    - **Saved factories** (with "Last run" as its right word, opening the sort; the filter; four rows; "Show all 23");
    - **Earlier runs** (folded);
    - **Triggers** ("1 paused" at its right, folded).

  Start a factory opens the start form as a full-screen sheet. A factory row opens the read view (O1).
- **All runs** (desktop): the runs list full width with the status filter chips of today (all states), rows as above. Opening one goes to its run view.
- **Cleanup**: today's screen in a dialog (sheet on the phone):
  - the auto-delete days (`ds-field--32`, mono);
  - rows with `ds-check`, what (kept branch, unknown worktree, a run's worktree), size and age mono, the warning line in `--warn`;
  - **Delete selected** (danger, asks with the count and the work that would be lost).
- **Android** (`Factories.kt`, A1): the same. Today's tabs Library / Runs / Triggers / Cleanup become this screen. The Library is Saved factories plus Templates.

### 3.3 The editor (`#editor`; PB1 web, A2 Android)

Layout (desktop): the bar, then `208 | 1fr | 380` (palette and team | canvas | side panel), each separated by a hairline.

#### 3.3.1 Bar (`ds-bar`)

- crumbs "Factories / Crundi redesign (Director)";
- **Editor | Runs 7** (`ds-seg` with `ds-seg__n`: Runs opens this factory's runs);
- the save state (12 `--t3`: "Saved 21:14", the time mono; "Saving…", "Unsaved", "Changed elsewhere" with Reload, "Not saved" with Retry, "· draft");
- **Open all** and **Close all** (two ghost small buttons, `max` and `min`; department frames; not a segmented control, 6.2);
- the issues pill (`ds-issues`: "2 errors", "2 warnings"; opens Issues);
- Undo (`ds-ib`, `undo`, Ctrl Z), Redo (Ctrl Shift Z);
- Tidy the layout and Fit (in "…" with the factory's settings, Dry run, Export, Duplicate, Delete);
- **Save** (default small; Ctrl S; autosave stays at 1.2 s, Save is "save now");
- **Start a factory** (primary small, the screen's one primary).

#### 3.3.2 Left column

- **Add to the flow** (`ds-sect`), then one-line rows (`ds-row`, 32, a 14 icon, 8 gap): Step, Decision, Branch (right word "Manager only", `--t3`; unavailable with that reason unless a manager or the Director is selected), Join, Wait, Ask me, Note.
  - Step adds an employee step.
  - Decision opens a small menu: Yes or no, Pick one, Pick any (with its Join).
  - Branch adds a branch to the selected manager.
  - Note starts a note edge from the selected person.
  - Drag onto the canvas or tap to add at the view's centre (today's).
- 16 under it, **Team** plus a mono count (`ds-sect`): the tree by department. Group rows are 28: chevron 12, name 12 `--t2`, count right. Person rows are 28 at 12.5 (icon 12, crown `--accent` for managers, `--warn` for the Director, a 6 `--bad` dot at the end when the person has an error); the selected one is on `--bg3`. Then **Add a person** (ghost small, `plus`), opening the persona templates (today's 14 plus Blank).

#### 3.3.3 Canvas (`--bg0`)

- **Director node:** 56 high, radius 10, `--bg2`, 1 px `--warn` at 45%. "Director" 11/500 `--warn` over the name 12.5/500, sub 11 `--t3` ("Opus 5.5, keeps memory"). Crown 14 `--warn`. Its Finish port and label in `--ok`.
- **Manager nodes:** the same with "Manager" and the crown in `--accent`, 52 high.
- **Employee nodes:** 44 high (40 in a dense department), 128 to 200 wide, icon `user` 14 `--t3`, name, sub (model).
- **Decision:** 32 high, radius 8, `--bg1`, icon `decide` 12, name 12.5 `--t2`, its limit as a `ds-tag` at the right.
- **Ask me:** a dashed edge.
- **Result:** `--bg1` with `flag` `--ok`.
- **Selected:** a 1 px `--bg0` gap and a 2 px accent ring (O7). **Error:** the edge `--bad` at 70%.
- **Ports:** 8 round, 1.5 `--ok` on a Finish, `--line-2` otherwise.
- **Department frames:** radius 16, 1.5 px dashed `--accent` at 50%, fill `--accent` at 5%, padding 12 12 12 16. The title 13/500 `--accent` (the spec's 600 is "rare" in the system, so 500) with one 12 `--t3` line under it ("Web lead, 3 branches, 5 people"), and the Open/Close toggle (`ds-ib--row`, `max` and `min`) at its top right.
  - The Director's frame is the whole factory in `--warn` at 45%.
  - Frames nest.
  - A **closed** department is drawn as a frame alone: its title line, its branches as `ds-pill--edge` chips with `branch` icons, "Finish" in `--ok` with a hollow 8 port at its right, and a warning line in `--warn` when it has one ("Android lead has no branches yet, so it can only report back"). A frame with a warning has its edge `--warn` at 55%.
  - **Open all / Close all** in the bar act on every frame; each frame's own toggle on itself. The state is kept per factory per device.
- **Edges:**
  - 1.5 px, orthogonal with radius 6 corners;
  - flow `--line-2`;
  - returns from a branch to its manager `--accent`, routed **inside** the frame;
  - a Finish `--ok`;
  - notes dashed `--warn`.
- **Labels sit on the line** (`ff-elabel`: 20 high, 0 6, radius 6, `--bg1`, 1 px in the edge's colour at 50%, 11 in the edge's colour): "Finish", "<Branch> back", branch names on the way out ("Shell", "Panels"), "no, max 2", "yes: back to the Director".
- **Inline issues** on the canvas: a card (radius 8, `--bad-dim` fill, `--bad` at 50% edge, `alert-circle` 13, 12 `--bad` text) beside the node, as the spec's "Also in Web chat's Panels branch. A person works in one branch only".
- **The legend:** a card at the canvas's bottom left (`--bg1`, 1 px `--line`, radius 12, padding 12 16, 8 gap, 12 `--t2`). Each item is a 24 sample line then the words: "Sends work", "Returns to its manager", "Finish, to the parent", a frame sample "Department", and `ds-tag` "max 3" "Round limit". It folds to a `help-circle` button under 900 canvas width.
- **Zoom:** at the bottom right, a strip (`--bg1`, 1 px `--line`, radius 8, 2 padding): zoom out, the mono percentage, zoom in, fit (`ds-ib--row`). Pinch and wheel as today, 15% to 200%.
- **Layout.** Tidy (`layoutFactory` in `src/factory-model.js`, the one layout every client uses, always at the open sizes whatever is closed) puts returns inside frames and a department's Finish leaving its frame toward its parent, or toward the step it leads on to (3.3.6).

#### 3.3.4 Side panel (380, `--bg1`)

Head (`ds-ph` without frame): the person's or node's icon, name 13/500, role word 12 `--accent` ("Manager of Web shell"), then Copy as JSON (`copy`) and close. Body padding 12 16, fields 16 apart, labels `ds-label`.

- **Role:** Employee | Manager (`ds-seg--full`, crown icon on Manager) and the hint line ("Has its own department and branches. Switching back is refused while Web shell holds any.").
- **Department** and **Reports to** side by side (`ds-field--32`; Reports to is a select showing the parent with its icon).
- **Persona** (`ds-area`, 8 12, `--t2`; "/" opens the skills menu; chips under it for mentioned skills: `check` installed, `alert-triangle` with the reason when not).
- **Model** (`ds-field--32 --select`: "Opus 5.5, high"; opens the model and effort menu, the chat's own model menu's rows) and **Memory** Keep | Fresh (`ds-seg--full`), with the recommendation line (12 `--t3`: "Keep is recommended for managers: it holds the context of the department.").
- **Auto-compact** (3.3.5).
- **Tools** as `ds-pill--edge` chips with icons (Files, Commands, Browser, Message its department, Secrets as `--off` when not given, then "Add" dashed). Can edit files is the Files chip. Presets and allow/deny rules open from "Add" and "More tool rules" (today's fields).
- **Branches** plus a mono count: one-line rows (32 between hairlines, `branch` 13, name 12.5/500, right: "2 people, loop max 3", or in `--bad` "Panel dev is in two branches"). Tap selects the branch's first edge. "Add a branch" (ghost small).
- **Finish goes to** (3.3.6).
- **Runs on** (the PC field and its notes), **Pinned skills**, "In 6 steps of the flow": today's, under a folding "More" (`ds-sect`).
- Every inline warning of this person or node, as `ds-alert` lines.
- **For a step, decision, wait, ask, join, edge:** today's inspector fields (3.3.9), in this panel's look.
- **For nothing selected:** the factory's settings (today's), as sections: General, Change request form, Permissions, Rules, Secrets, When done, Limits, Usage.

#### 3.3.5 Auto-compact control (P4)

- **Row:** label "Auto-compact", a `ds-field--32 --select` showing "Auto" or "400k" (mono), then one hint line: "When this person's chat compacts its conversation. Auto uses Claude Code's setting for Opus 5.5."
- **The menu** (sheet on the phone), titled "Auto-compact", described "For this person's chats in this factory":
  - Auto, then the sizes up to the person's model's window (O10), the current one ticked;
  - its closing line "Applies from this person's next start in a run".
- **Unavailable** (no `factory-autocompact`): "This server does not support it".
- **The Director has the row too.** The value is saved with the factory (autosave).
- **Android** (`FactoryEditor.kt` person view and the phone's person sheet, A2): the same row and sheet.

#### 3.3.6 Finish goes to (F1, F5)

- For a manager (and only with `factory-finish-onward`): a field showing where its Finish leads. It is shown as "Web tester, then Approved? in the Director's branch" (the next steps in the parent's branch, up to the next decision, then "…"), or "Director" when it goes straight back.
- Its menu lists the parent's node and every step of the parent's branch that a Finish may reach (the validator's rule), plus "Add a step after the Finish", which inserts an employee step between the Finish and its current target.
- Under it, one hint line: "The branch carries on after the Finish and still ends at the Director."
- **On the canvas:** the Finish edge may be dragged to any such step. While dragging a Finish, valid targets are highlighted and others dim. Without the capability the drag accepts only the parent, as today.
- **A closed department** keeps its Finish port at its frame's edge, and the edge leaves to the step after it (the card: "the department frame stays closed").
- **Android:** the same field in the manager's panel. On the canvas, Connect from Finish offers the same targets.

#### 3.3.7 Issues

The pill opens the Issues list: in the side panel's place on desktop, and a sheet on the phone.
- the head "2 to fix" or "Ready to run";
- rows `ds-lrow` with `alert-circle` `--bad` or `alert-triangle` `--warn`, the message, and the hint as the sub;
- tapping one selects and centres its node, edge or person (today's).

The closing note: "Checked by the server each time the factory saves".

#### 3.3.8 Phone read view (O1)

- The panel header: the factory's name, "…" (Edit the flow, Start, Duplicate, Export, Delete, Settings) and close.
- The read view's line, then the definition's **tree** (`ds-tree` from `tree`, 1.5.3): Director, departments, branches, steps, and "After Finish" rows.
- Then **Team** (rows; a tap opens the person's sheet with the side panel's fields), **Issues** (a folding section with a count, rows as 3.3.7) and **Edit the flow** (default, full width), which opens the canvas editor in its phone form: today's bottom tabs Add / Edit / Team / Issues, the sheet at 56%, the connect bar, restyled.
- The web at phone width is the same (today `usePhone` ≤ 760 becomes < 641).

#### 3.3.9 What stays (today's editor features; full list in section 4)

Everything in section 4's editor rows stays, restyled:
- the inspectors of every node kind and edge (labels, decisions with review gate and answerer, waits of four kinds, joins, asks, round limits, required notes, note edges);
- the factory's settings, the CR form editor, the secrets picker;
- the persona templates, SkillText's "/" menu;
- undo/redo with coalescing, autosave and conflict, Tidy, Fit, the minimap (desktop), the keyboard;
- the delete rules, the loop auto-limit toast;
- the error boundary;
- the Dry run (desktop: a tab of the side panel; Android ◆ via the route, D5).

### 3.4 Live run view (`#run`; PB1 canvas and bar, WS the chat column; A1 and A2 Android)

Layout: the bar, then `1fr | 420` (canvas | the Director's chat).

#### 3.4.1 Bar (`ds-bar`)

- crumbs "Factories / Crundi redesign / r7" (the id mono) and the state dot and word ("Running", "Waiting on you", "Paused", "Crashed", "Finished: your decision");
- **Live | Detail** (`ds-seg`);
- Open all and Close all;
- the meta group: Time "1:52:10 of 8:00:00" (O4), Handoffs "34 of 200", the cost "$18.40", all mono `--t1`, words `--t3`, 1 × 20 separators;
- **Pause** (default small, `pause`; the pause choice as today: "Let current steps finish", "Stop them now", "Carry on by itself when usage resets"; Resume when paused);
- **Stop** (`ds-btn--ghost --danger --sm`, `stop`; asks: "Stop this factory? Its team stops; the worktree is kept.").

The needs line under the bar keeps today's one action per state: Recover, Open the result, Let it carry on, Answer, Open its chat, Resume, Move to this server (web regains it, ◆).

#### 3.4.2 Canvas, live

The editor's drawing, read-only. Nodes carry their run state:
- **State dot** (the signature: live green working, amber waiting on the person, `--t3` done, hollow not started) at the top right, and a mono timer under it while live (`since`, D10).
- **Sub line** says what is happening ("Reading a Finish", "2 of 3 out, 1 unread", "Sent round 2", "4:12 reviewing", "12:40 needs you" in `--warn`, "Back 21:38").
- **Not started:** at 55%.
- **Tick:** a done step has a `check` 13 `--t3` before its name.

Branch labels on the way out carry their round as chips: "● Shell r2" (dot plus name plus mono round, `ds-pill--edge` at 20 high). Returns carry "Tokens back, unread" with the unread dot, in `--accent`. A department's frame says "Out, round 1" or "Not started, reviews phase 1" under its name. A decision shows "no, 0 of 2" (rounds used of its limit).

- **Edges:** used ones `--t3`, the hot path (the last taken) `--ok` at full strength, held still. The flowing dash animation goes (5: it ran forever on an idle run). The Director's Job edge is a still dashed line.
- **Out now and Returns to read**, one card (`--bg1`, 1 px `--line-2`, radius 12, padding 8 16 10), anchored at the canvas's bottom right above the zoom, at most 420 wide.
  - "Out now" plus a mono count: rows 22 high, 12: a dot, "**Shell**, Web shell, round 2 of 3: Web reviewer" with the mono timer at the right, waiting words in `--warn`.
  - A hairline, then "Returns to read" plus a mono count: the unread dot, "**Design system** Finish, read by the Director now", with the mono time.

  Both come from `view.out` and `view.returns`. Tapping a row selects that branch's node. It folds to its head under 900 canvas width.
- **Taps:** a person with a live chat opens their transcript (the Director's goes to the docked chat; another's opens over the canvas, as today's overlay, with Back). A department frame selects its manager. Follow mode (fit to the active nodes, 450 ms once per change; off on a manual pan) and the minimap stay. The replay slider stays (desktop, below the canvas, more than one event).

#### 3.4.3 Branch run view (P2)

A manager node shows which of its branches are out ("2 of 3 out, 1 unread"). Each branch's first step label carries its round. A department whose Finish led on shows "Finished 21:02" on its frame, and its onward steps are drawn live in the parent's branch with its round chip. This is the card's "the branch shows the department then the steps after it".

#### 3.4.4 The Director's chat, docked (WS)

The right column is the Director's chat as a chat panel:
- the real chat (`CrundiChat.mount` with the page's socket), its header (`ds-ph`: crown `--warn`, "Director", the run and its mono id, the live dot and timer, then Bring changes back, Pin and Close as the chat panel's tools; Close only hides the column, and the bar's "…" brings it back);
- its transcript, wait line and composer, exactly the chat panel of phase 3 (permission mode and model pills, send later, voice, the question card's look).

`claude-chat.js` gains one option, `opts.band(el)`: a host element the chat places between its transcript and its wait line, in the composer's column (region C; WS). The run view fills it with **the factory's cards** (`CrundiFactoryCards`, from `view.waiting`):
- **Permission card** (`ds-card--edge2`, padding 12):
  - `shield` 14 `--warn` and "Panel dev, in Web shell, wants to run a command" 13/500;
  - the command in a code box (`--bg0`, 1 px `--line`, radius 8, padding 8 12, mono 12);
  - the why (12 `--t2`: "In apps/web. Passed up by Web lead, who cannot allow commands in this run.");
  - **Allow once** (default small), **Allow for this run** (ghost small; absent for a secret), **Deny** (ghost danger small).

  Each answers through 1.5.4. Busy echo: "Allowing…"; on failure the alert line with the server's words.
- **Ask me card:** the design system's question card (O8) with the head line "Ask me, in the Owner branch" (12 `--t3`, `ask` 12). Options are numbered keycaps, the note per choice, "Something else", Skip. The answer goes through today's `ask` action.
- **The rest of `view.waiting`** (secret, cap, crash, finish, PC away) are one-line `ds-alert` rows with their action (Unlock, Let it carry on, Recover, Open the result, Move to this server).

The wait line above the composer is the chat's own, now with the factory waits (D4). The composer's placeholder for the Director: "Message the Director. It reads it after this step" while working (the chat's own queue rule).

#### 3.4.5 Phone (`#run` at 390)

- The panel header: crown `--warn`, the factory's name, the mono run id, the live dot and timer, "…" and close.
- **Live | Detail** (`ds-seg--full`, 32 high).
- The **Waiting for you** card (`ds-card--list --warn`, head "Waiting for you" plus a mono count; rows 52: Allow `pnpm build` with Allow once, the question row opening the Director's chat at its card).
- The run's **tree** (`view.tree`).
- At the foot, the **dock** to the Director's chat (52, radius 12, `--bg2`, 1 px `--line-2`, margin 0 8 8): crown, "Director" 13/500 over its last line 12 `--t2`, then **Chat** (`ds-btn--sm`, `message-square`), which opens the Director's chat as the phone's chat screen.

The "…" sheet holds O5's rows. Canvas there makes the body the live canvas (pan, pinch, fit; a tap on a node selects and shows its step card as a sheet).

### 3.5 Run detail (`#detail`; PB1 web, A1 Android)

- **Bar:** as 3.4.1 with Detail on. In place of the run figures: "Started 13 Dec 19:42 from the kanban card" and "Worktree `factory/crundi-redesign-r7`" (mono), then Pause and Stop.
- **Layout:** three columns, `1fr | 1fr | 400`; under 1280, two (Handoffs | the rest).
- **Handoffs** (a framed panel):
  - head "Handoffs" plus a mono count, and the filter **All | Sent | Back | Needs you** (`ds-seg`);
  - a timeline (today's Timeline words): rows with time mono 12 (`--t1` for the newest, `--t3` for the rest), a 13 icon by kind, "**Panel dev** to **Web lead** to **you** permission" (who in `--t1` 500, "to" `--t3`, the kind word in its tone: `--warn` permission, `--accent` back and unread, `--ok` Finish, `--warn` Ask me), and one line under it 12.5 `--t2`;
  - tapping a row jumps the Live canvas there (the replay), as today's timeline does.
- **Department history:**
  - head with a `ds-field--28 --select` of the departments ("Web shell");
  - the department's line ("Web lead, out since 21:04, round 1 of the Director's branch") with `ds-stat--bare` figures (Branches out "2 of 3", To read "1", Cost "$5.80", mono 18/500);
  - **the lanes**: a `--bg0` box, radius 12, padding 12, one lane per row (the manager and each branch, 32 apart, name 12 at the left in 96). Each lane has bars (8 high, radius 4) for each round: `--t3` at 40% done, `--ok` edge and fill at 14% live, `--warn` edge and fill at 14% waiting. Above each bar, its round "r1" "r2" (mono 11 `--t3`). Manager turns are small `--accent` 12 × 10 blocks. A failed round ends with a `--bad` 2 px tick. An unread return is a `--accent` dot. A time axis (mono 11 `--t3`) runs with "now" at the right. Drawn once per data change (SVG on the web, Canvas on Android), still between changes;
  - **Rounds** plus a mono count: rows (dot, "**Shell, round 2**" over one line 12.5 `--t2`, the time and duration mono at the right; the "after the Finish" round "Not yet").
- **Run limits:**
  - head plus **Change** (ghost small: opens today's run limits editor, per loop, time, handoffs, usage, "Apply to this run");
  - rows of `112 | 1fr | 120`: the name, a `ds-mline` (segmented for a loop of n rounds), the mono "2 of 3" or "70%, pause at 90".
  - The run's permission modes (Director normal or bypass, team ask or bypass) are here too, as two option tiles; the web gains them ◆.
- **Cost and usage:**
  - "$18.40" mono 32/500 with "so far, 6.1M tokens, 82% from cache" 12 `--t3`;
  - rows per department and the Director (name, `ds-mline`, mono cost);
  - the models' shares ("Opus 5.5 78%").
- **Merge result:** rows (dot, "**Design system into the run branch**", "21:03, clean, 18 files +612 −204, tests 214 passed" with the figures mono and +/− in `--ok` and `--bad`), and the final "Run branch into dev" with its state. Then **Open the diff** (ghost small, `branch`).
  - When the run is finishing, the decision (Merge into dev, Request changes with a note, Keep the branch, Discard with Sure?, Undo after a merge) sits here as today's finish card, and in the needs line.
- **Phone** (`#detail` at 390):
  - Live | Detail;
  - three tiles (`ds-stats`: Time, Handoffs, Cost);
  - Department history (the select as the head's right word, the lanes at the width);
  - Handoffs (its filter as the head's right word "Needs you", opening the choice);
  - then Rounds, Run limits, Cost and Merge as folding sections.
- **Android** (`FactoryRun.kt`, A1): the same. Today's Run / Step / Timeline chips become Live and Detail, with the step card as a sheet.

### 3.6 The workbench Factory panel (`#bench`, `#bench,canvas`; WS web, A1 Android)

- **Header** (`ds-ph`):
  - `factory` icon, "Factory", the run's name with its mono id in the kind's place ("Crundi redesign, r7"), the live dot and mono timer;
  - **Tree | Canvas** (`ds-seg` with icons `list` and `network`);
  - then Open in Factories (`ds-ib`, `max`), "…", Pin, Full screen, Close.
- **Narrow fold** (the design system's proposal, now built): under 564 wide, Open in Factories, Pin and Full screen go into the "…"; under 504 the timer goes and the live dot stays; under 447 Tree | Canvas keeps its two icons alone; under 370 the run's name truncates. Container `ds-ph`, written `(max-width: P − 19px)`.
- **Tree body** (padding 12):
  - the **Waiting for you** card (`ds-card--list --warn`, rows 48, 3.4.5's rows; "Allow once" `ds-btn--sm`; the question row opens the Director's chat at its card);
  - the three tiles (`ds-stats`, 8 under the card: Time or Phase (O4), Handoffs, Cost);
  - the head "Departments and branches" plus a mono count (`ds-sect` 32, with Open all and Close all as `ds-ib--row`);
  - the tree.
- **Canvas body:** the wait line ("Waiting for you: allow `pnpm build` and 1 more", tap opens it) at the top, then the live canvas fitted to the panel (the flow bundle's viewer in panel mode: no minimap, no replay; zoom and fit at its bottom right).
- **Foot** (40, padding 0 12, a hairline above): Pause (`ds-btn--sm`), Stop (`ds-btn--ghost --danger --sm`), a spacer, Run detail (`ds-btn--ghost --sm`, `history`).
- **Today's panel features** that stay inside it:
  - the working strip's "who is at work" becomes the tree's live rows;
  - transcripts open over the panel with "‹ Tree" or "‹ Canvas";
  - the details drawer's run and step info goes to Run detail and the step sheet;
  - Follow stays in Canvas;
  - the needs line is the Waiting card.
- **Phone:** the panel header (no header row when alone: the strip chip carries "…" and close, phase 3's rule), the Waiting card, the tree, and the dock to the Director's chat. The "…" sheet holds O5's rows. The panel's "…" on desktop holds the folded tools plus Tree and Canvas.
- **Android** (`FactoryPane.kt`, A1): the same. Today's LiveTopBar, NeedsBar, WorkingStrip and DetailsDrawer become this. The 3 s poll goes (D6).

### 3.7 The Factory panel while nothing runs (WS web, A1 Android)

The design system's paragraph:
- padding 12;
- the two-line explanation (12.5 `--t2`, at most 46ch: "A team you designed takes one change request to a merged result in its own worktree. One runs at a time per project.");
- **Start a factory** (`ds-btn--primary`, full width; opens the start form for this project);
- **Earlier runs** plus a count (`ds-sect`, folding, open), its last 8 as `ds-lrow` (a dot, `--t3` for over and `--bad` for failed, never green; name plus mono id; how it ended; at the right the mono date over its time and cost);
- **Triggers** plus a count (`ds-sect`, folding, open when any), rows as 3.2, plus **Add a trigger**.

The panel header is `ds-ph` with `factory`, "Factory", Refresh, "…", Pin, Full screen, Close.

### 3.8 Start form, triggers, cleanup, templates, import and export (WS web, A1 Android)

Today's behaviour, every field and message kept (section 4), restyled.

- **The start form** is the list's first column on the desktop's Factories tab, and the shared dialog (680 wide; a full-screen sheet on the phone) from the panel, the jump list and the needs line. Fields are `ds-field`, `ds-area` and `ds-field--select`; the attachments are `ds-pill--edge` chips with remove.
- **The trigger dialog** is the shared dialog, with its fields grouped by `ds-sect`:
  - Name and Factory;
  - Start when (`ds-seg`: Kanban, Time, Webhook);
  - kind fields;
  - Change request;
  - When done, If a run is going, Start a run;
  - On (`ds-switch`);
  - the webhook's address with copy, show, New key and New secret (asks);
  - "Try it with a sample payload" and Preview (Android gains it ◆);
  - What it did;
  - then Delete (ghost danger), Run now, Save (primary).
- **Templates, Import, Export:** as 3.2. Android keeps Share or Save as a file for Export.

### 3.9 The compact chat page (WC)

- For a factory **Director's** chat, `/chat/<id>` shows the factory band it has today (`cp-factory`, "Open its run" to the live graph). Under the transcript, through `opts.band`, it shows the same factory cards (`CrundiFactoryCards`, loaded on the page by `src/chat-page.js`), from `GET /api/factory-runs/get?id=<runId>` refreshed on the `factoryRun` event.
- The wait line is the chat's (D4).
- For an employee's chat, nothing new.
- Android's bubble and chat screen for a Director do the same (A1, the chat screen's band slot).

## 4. Every Kanban and Factory feature of today, on every client, and its place

✓ means kept as is, restyled. ◆ means a client that lacks the feature today gains it (a parity gap, the owner's rule). "New" means from the approved spec. Section numbers point to where it is built.

| Feature | Web today | Android today | In 7a |
| --- | --- | --- | --- |
| Kanban: Add task with column choice; last column remembered (web) | ✓ | ✓ (dialog) | Both remember it (3.1) |
| Kanban: per-column dashed Add task, inline blank card, draft survives refresh | ✓ | slot opens a dialog | Inline on both ◆ |
| Kanban: Board, Trash (n), History | ✓ | ✓ | ✓ |
| Kanban: Media button (all Kanban media) | ✓ | — | ◆ Android |
| Kanban: List view | — | — | New (O2) |
| Kanban: "Other" column for unknown statuses | ✓ | ✓ | ✓ |
| Kanban: card title, description, subtasks with checkbox, progress "x of y", green when all done | ✓ | ✓ | ✓ |
| Kanban: card and subtask attachments (paperclip count, thumbnails, add, viewer) | ✓ | — | ◆ Android |
| Kanban: Mindmap link count, opens the Mind map | ✓ | ✓ | ✓ (icon, no emoji) |
| Kanban: card menu: Subtask, Brainstorm, Edit, Delete (to Trash, no confirm) | ✓ | ✓ plus Move to | Both: plus Move to ◆ web |
| Kanban: subtask menu: Attach media, Rename, Delete; Mark done (Android) | ✓ | ✓ | Both have all ◆ |
| Kanban: drag to reorder and move; drop a card or subtask on a chat or terminal as a reference | ✓ | ✓ (pane drops) | ✓ |
| Kanban: Trash with Restore for tasks and subtasks; History newest first | ✓ | ✓ | ✓ |
| Kanban: Brainstorm into the Mind map | ✓ | ✓ | ✓ |
| Kanban: Ctrl K jump to a card, Cru moves to a card, card flash | ✓ | jump | ✓ |
| Kanban: live update (event), state kept across refresh (scroll, menus, drafts) | tab only | ✓ | Panel too (D9) |
| Kanban: a factory run on a card | — | — | New (O3) |
| Kanban: narrow panel fold (Board/List never cut) | cut at 367 | — | New fold (3.1) |
| Factories: library cards: Ready/Draft, people, steps, edited; Edit, Start, Copy, Export, Delete (asks) | ✓ | ✓ | List rows plus expanded row (3.2) |
| Factories: New factory: name prompt (web) / sheet Blank, Template, Copy of (Android) | prompt | ✓ | Sheet on both ◆ web |
| Factories: Import (draft note), Export (download / Share or Save) | ✓ | ✓ | ✓ |
| Factories: templates with Use this | ✓ | ✓ | ✓ |
| Factories: factory detail page: read-only graph, team, issues, Copy, Delete | — | ✓ | Expanded row plus read view (O1) ◆ web |
| Factories: runs list, status chips (all states and waiting variants), needs-you count | ✓ | ✓ | ✓ (rows, `view.line`) |
| Factories: tab badge, rail mark "needs you", hash `#factory-run=` | ✓ | badge, deep link | ✓ |
| Factories: Cleanup: auto-delete days, rows, delete selected (asks with work lost) | ✓ | ✓ | ✓ (dialog) |
| Start: project and factory, drafts disabled; CR title and sections; required marks; list hint | ✓ | ✓ | ✓ |
| Start: CR attachments (attach, drop, paste, 10 × 25 MB), draft per factory, Clear form | ✓ | — | ◆ Android |
| Start: precheck (already running with Open it, branch note, uncommitted changes) | ✓ | ✓ | ✓ |
| Start: secrets PINs one at a time, Skip, passphrase, lock upgrade; Start anyway on missing skills | ✓ | ✓ (no Start anyway) | Both ◆ |
| Start: When the work is done (3 options) | ✓ | ✓ | ✓ plus Recover by itself (New, spec) |
| Triggers: kinds kanban, time, webhook; fields; If busy; Only if a card; On; history; Run now; Delete | ✓ | ✓ | ✓ |
| Triggers: webhook address, key and secret show, copy, rotate (asks), signed headers, idempotency | ✓ | ✓ | ✓ |
| Triggers: sample payload Preview | ✓ | — | ◆ Android |
| Triggers: in the list screen / in the panel | panel only | tab | Both places on both ◆ |
| Editor: canvas, snap 16, zoom, pinch, minimap (desktop), Tidy, Fit, go to current step (Android pin) | ✓ | ✓ | ✓ plus Fit and go to step on both |
| Editor: palette (people, managers, flow items) / Add tab | ✓ | ✓ | Palette rows plus Team tree (3.3.2) |
| Editor: every node and edge inspector field (labels, decisions, review gate, answerer, waits, joins, asks, limits, notes) | ✓ | ✓ | ✓ |
| Editor: person: name, persona with "/" skills, manager and department, model, effort, memory, can edit files, runs on with PC notes, skills, presets, allow/deny, step count | ✓ | ✓ | ✓ plus Auto-compact (P4) |
| Editor: factory settings (all), CR form editor, secrets picker | ✓ | ✓ | ✓ |
| Editor: undo/redo (100, coalescing 1.5 s), autosave 1.2 s, conflict Reload, save errors Retry | ✓ | ✓ | ✓ |
| Editor: keyboard (Ctrl S, Z, Shift Z, Y, Delete) | ✓ | — | ✓ (web) |
| Editor: delete rules, Finish not deletable, loop auto-limit toast, connect rules | ✓ | ✓ | ✓ plus Finish onward (3.3.6) |
| Editor: Issues list, tap to go | ✓ | ✓ | ✓ |
| Editor: Dry run | ✓ | — | ◆ Android (D5) |
| Editor: error boundary "Open it again" | ✓ | — | ✓ |
| Editor: department frames, Open/Close, legend, edge labels on the line, inline issues | partly | frames | New (3.3.3) |
| Run: pause choice, Resume, Stop (asks), Recover with note, Let it carry on, Move to this server | Move only in dead code | ✓ | ◆ web Move to this server |
| Run: Ask cards, Wait card (countdown, gives up in, last output, signal URL plus curl copy, End now, Treat as timed out) | ✓ | ✓ | ✓ |
| Run: findings, run limits editor, usage limits per run | ✓ | ✓ | ✓ (Detail) |
| Run: permission modes (Director, team) per run | — | ✓ | ◆ web (Detail) |
| Run: working strip, transcripts in place, Follow, minimap, timeline newest first | ✓ | ✓ | Tree rows, overlay, ✓ |
| Run: replay slider, Back to live | ✓ | — | ◆ Android (Detail's timeline tap and a slider) |
| Run: finish card: summary, full diff, Merge, Request changes, Keep, Discard (Sure? 3 s), Undo | via chat / result | ✓ | Detail's Merge result on both |
| Run: Out now, Returns to read, round chips, state dots and timers | — | — | New (3.4.2) |
| Run: the Director's chat docked; permission card; question card | — | — | New (3.4.4, O11) |
| Run detail: department history lanes, cost by department and model | — | — | New (3.5) |
| Panel: no-run explainer, Start a factory, Earlier runs (8), Triggers | ✓ | ✓ | ✓ (3.7) |
| Panel: live run with Tree / Canvas, Waiting card, tiles, foot, narrow fold | — | — | New (3.6) |
| Chat page: Director's band to its run | ✓ | bubble | ✓ plus cards (3.9) |
| Director chat: the "Factory" tag, cannot be closed while the run goes | ✓ | ✓ | ✓ |
| Notifications: factory always | ✓ | ✓ | ✓ |
| Collaborators: no Factories | ✓ | n/a | ✓ |

WS copies the rows above that were not in `docs/build/features-that-stay.md` into its "Kanban and Factory (phase 7)" section, and settles its three notes (the phone's homes, the danger button with no box, the Kanban toolbar's fold).

## 5. Nothing drawn while idle

What runs today, and what this phase does with it. Review holds every new screen to the rule: any timer or animation that redraws a still screen is a blocking finding.

| Today | Where | In 7a |
| --- | --- | --- |
| Viewer refetches every 3 s, whatever the status, redrawing the flow | Vw:242 | Removed: events only, plus one 60 s refetch while shown and live that redraws nothing unchanged (D6) |
| Viewer's ResizeObserver re-subscribes on every render | Vw:190–196 | Subscribed once (dependency list) |
| Edge `.pulse` dash flow, forever on the last taken edges | Css:181–183 | Removed; the hot edge is drawn still in `--ok` |
| React Flow `animated: true` on the Job edge | Vw:315 | A still dashed line |
| `.busy > .ff-pulse` 1.4 s | Css:238–241 | The status dot's live pulse, on only while that person works, `display: none` otherwise; none under reduced motion |
| Wait card's 1 s countdown | Vw:159 | The shared tick of D10, only while the card is shown and the wait is live |
| Android pane poll 3 s; run poll 10 s | FactoryPane.kt:466; FactoryRun.kt:105 | Removed (D6) |
| Android pulse dot (infinite) | FactoryGraph.kt:712–728 | `DsStatusDot` live, only while working and on screen |
| Android follow tween 450 ms | FactoryGraph.kt:387–404 | Kept: once per change, ends |
| Kanban edge auto-scroll | Kanban.kt:330–341, W:19580–19636 | Kept: only while dragging |
| Kanban `kc-open`, progress width, `jumpFlash` | W:1679–1785, 2083 | Menus use the shared 180 ms rise; the progress line has no transition; the flash plays once |

New things that must stay still:
- **Timers** (D10): the shared tick only while a shown timer is live.
- **The department lanes**: drawn per data change.
- **The tree's live dots**: only on working rows.
- **Canvas**: no animation while idle. Follow's tween ends.
- **Sheets and menus**: the shared 180 ms rise, then still.

`getAnimations()` is empty after mount on an idle run, a paused run and a finished run, and on the Kanban (7.1).

## 6. Parts and file ownership

### 6.1 The parts

No two parts edit the same region. Where two parts touch one file, the region is named.

| Part | Where it runs | Owns |
| --- | --- | --- |
| **WC** Web chat builder: server | server | `src/factory-model.js`, `src/factory-engine.js`, `src/factory-journal.js` (comments), `src/factory-runner.js`, `src/factory-view.js` (new), `src/factory-prompts.js`, `src/factory-guide.js`, `src/factory-permissions.js`, `src/factory-triggers.js`, `src/kanban-store.js` (read side), `src/mcp-tools.js` (factory tool words), `src/claude-ui.js` (`create`'s `autocompact` option at 1794–1830 and 2022–2023, the comment at 1915, `autocompactLaunched` at 2275, the `waitingOn` factory kind), `src/chat-defaults.js` (comment), `src/client-version.js` (CAPABILITIES), `src/webapp.js` (the routes of 1.5.4 at 5413–5530 and the kanban route 5382–5407), `src/chat-page.js` (the script tag for `crundi-factory-cards.js`), `app/vendor/crundi-chat-page.js` (the factory band 811–818 and the cards' host), `specs/factory.md`, `docs/factory-branches.md`, `skills/crundi-factories/SKILL.md`, `scripts/test-factory-*.mjs` additions, `scripts/test-factory-view.mjs`, `scripts/test-factory-autocompact.mjs` (new), `scripts/test-client-version.mjs`, `scripts/test-chat-waiting-on.mjs`, `scripts/fixtures/factory-*` (new: `finish-onward`, `journal-v2`, `validate-golden`, `spawn-args`, `factory-view/`, `factory-dryrun`), `scripts/factory-fixtures.mjs`, `scripts/seed-factory-try.mjs` (new) and its line in `scripts/owner-try.sh`, `package.json` `check` |
| **WS** Web shell | server | `src/design-system/ds.css` (the new components, appended after the last component and before the closing "hidden" rule), `app/vendor/crundi-ds.js` (new builders), `src/design-system/kanban.css`, `factory.css` (new) and their exports in `src/design-system.js` (after `WIDGET_NATIVE_CSS`); `src/style-page.js` (`#planning`, `DECIDED_7A`); `app/vendor/crundi-factories.js` (all); `app/vendor/crundi-factory-cards.js` (new); `app/vendor/claude-chat.js` (`opts.band` only, region C); `src/webapp-html.js` sections: Kanban CSS 1417–1422, 1522–1786, 1841–1844, 2214–2219, 2386–2391, 2401; the `${CHAT_CSS}`-area import lines (`${KANBAN_CSS}`, `${FACTORY_CSS}`); Factory CSS 821–827; HTML 2731, 2736, 2756, 2760, 2782, 2793–2794, the script tags near 3031; `ICON_PATHS` additions (3820 region); live listener 12490–12497 (D9); `factoryCtx` 16546–16600 (gains `mountChat`); Kanban JS 19253–19574, 19695–19744, 19853–20055; `docs/build/features-that-stay.md`; `docs/design-system.md` ("Decided in phase 7a", after the owner answers); `scripts/test-design-system.mjs` additions, `scripts/test-kanban-ui.mjs` and `scripts/test-factory-screens.mjs` (new), `scripts/check-syntax.mjs` (the new vendor file), `scripts/fixtures/planning-components.json` (new); `app/vendor/whatsnew/next/` steps |
| **PB1** PC builder 1: the flow | the owner's PC (Windows) | `tools/factory-flow/src/*` (Editor, Inspector, Roster, Palette, CrTemplate, DryRun, fields, nodes, Viewer, convert, styles, index, icons) and the build to `app/vendor/factory-flow.js` and `.css`; the run detail screen (a `mountDetail` in the bundle) and the Viewer's `chatSlot(el)` for WS; `scripts/test-factory-flow-build.mjs`, `scripts/test-factory-flow-convert.mjs` additions, `scripts/test-factory-flow-idle.mjs` (new) |
| **A1** Android 1 | server | `ui/ds/` new components (round 0) and `DsButtons.kt`, `DsPills.kt`, `DsCards.kt`, `DsStatus.kt`, `DsFields.kt`, `DsIcon.kt` additions; `ui/planning/Kanban.kt`, `Factories.kt`, `FactoryPane.kt`, `FactoryRun.kt`, `FactorySecrets.kt`, `Webhooks.kt`, `PlanningCommon.kt`, `PlanningPanes.kt`, `PlanningGraph.kt`; `api/PlanningApi.kt` and its models (`view`, tree rows, `run` on a task, the new actions); the Director chat's band slot (`ui/chats/Chat.kt`, one slot); tests: `PlanningLogicTest`, `FactoryLiveTest`, `FactorySecretsTest`, `FactoryViewTest` (new, the `factory-view` fixtures), `DsPlanningTest` (new, `planning-components.json`); Roborazzi `PlanningScreens`, `FactoryPaneScreens`, `WorkbenchScreens` (pane rows), `DsScreens` additions |
| **A2** Android 2 | the owner's PC | `ui/planning/FactoryEditor.kt`, `FactoryEdit.kt`, `FactoryGraph.kt`; `android/app/src/main/resources/mv/obitech/crundi/factory-editor-data.json` and `android/tools/gen-factory-data.mjs` (it gains the Auto-compact sizes); the Dry run screen (new, `FactoryDryRun.kt`); tests: `FactoryEditTest`, `FactoryBranchesTest`, `FactoryDryRunTest` (new, `factory-dryrun.json`); Roborazzi `FactoryEditorScreens`, the live canvas pictures |

No PC builder 2 and no Native part (phase 8).

### 6.2 What each depends on

- **WC round 0** (first, short): the JSON shapes of 1.5 as fixtures (`scripts/fixtures/factory-view/*.json` written by hand from this spec, then produced by `factory-view.js`), the capability names, the roster field in `normalizeFactory`. Joined before the clients wire data. The clients start at once on drawing, against the fixtures.
- **WS round 0** (first, short): the shared web components of 1.2 and `planning-components.json`, `crundi-factory-cards.js`'s API (`render(el, waiting, { onAnswer })`), `claude-chat.js`'s `opts.band`, the icons. Joined before PB1 builds its panels and bars, and before WC hooks the compact page.
- **A1 round 0** (first, short): the Android components of 1.3. Joined before A2 restyles the editor.
- **PB1** starts at once on the canvas (frames, nodes, edges, legend, zoom, Finish onward connect rules against WC's validator via the bundled `factory-model.js`). Its bars and panels follow WS round 0. Its `chatSlot` is used by WS once both are joined.
- **A2** starts at once on `FactoryGraph.kt` (frames, nodes, edges, live state); the editor's panels follow A1 round 0; the Dry run follows WC's route.
- The owner's answers (0.1) arrive while round 1 builds; each recommendation is built by default, and a different answer is a small change in one place.

### 6.3 Order

1. WC round 0, WS round 0, A1 round 0 (all at once). PB1 and A2 start on the canvases.
2. Everyone builds. WC: Finish onward (validator, engine, tests first), auto-compact, `view`, permission, waits, dry run, Kanban run, seeds.
3. Joined: the early look (`scripts/owner-try.sh up 7a <alias>` with the seeds, `apk`), his notes sent back as soon as the link is up.
4. UAT: side by side at 1920 and 390, web, the compact page, and Android, against the mockup's states and section 4's table, row by row. Then one fix round, a check of what changed, and the owner's try.

### 6.4 Each part's "Done when"

Every part's pictures go to `$SHARED/shots/7a/<part>/`, named by screen and width.

| Part | Done when |
| --- | --- |
| WC | Every test of 2.1.5 and 2.2 passes; the old-journal golden (O-v1, O-v2) and V-old pass unchanged. The example factory validates and runs end to end on a dev Crundi (a real run with cheap models, its timeline in `$SHARED`). `view` matches its fixtures. The routes answer as 1.5.4, and an older client (the base commit's web page) still opens every run. Guide, skill, spec, prompts and tool words updated. `npm run check` green on Linux; WC asks PB1 to run it on Windows |
| WS | Every screen of 3.1, 3.2 (with 3.8), 3.4.4, 3.6, 3.7 built from the shared components. `/dev/style#planning` shows each new component in each state. Pictures at 1920 and 390 of: the Kanban board and list (tab and a 367-wide panel), its menus, Edit, Trash, History; the Factories list; the start form; a trigger; Cleanup; the bench panel (Tree, Canvas, narrow at 560, 500, 440, 360, the phone with its sheet); the panel with nothing running; the run view's chat column with a permission and an ask. `getAnimations()` empty on idle screens. No old-alias read in the new CSS. `npm run check` green |
| PB1 | 3.3 (bar, palette and team, canvas, frames with Open/Close, edge labels, legend, zoom and fit, side panel with Auto-compact and Finish goes to, issues, dry run, settings, the phone read view and phone editor), 3.4.1 to 3.4.3, 3.5. The bundle built on Windows and its `srcHash` matching (`test-factory-flow-build`). `test-factory-flow-convert` (frames with a Finish onward, returns inside frames, closed department chips) and `test-factory-flow-idle` pass. Pictures at 1920 and 390 of `#editor` (a manager selected; a closed department; a Finish dragged onward), `#run`, `#detail`, Dry run, beside the mockup's same states. `npm run check` green on Windows (CRLF, USERPROFILE) |
| A1 | Every Android screen of 3.1, 3.2, 3.4.4 (band), 3.4.5, 3.5, 3.6, 3.7, 3.8 on `Ds…` components, with no old theme object in its files. Parity rows ◆ for its screens done. Unit tests and Roborazzi pictures named in 6.1, at a phone (390 dp) and a tablet (1280 dp) width, beside the web's. The polls gone |
| A2 | 3.3 and the live canvas of 3.4.2 and 3.4.3 on Android, Auto-compact and Finish goes to included, the Dry run (◆). Unit tests and pictures named in 6.1 at 390 dp and 1280 dp. `factory-editor-data.json` regenerated and `test-android-factory-data` green |

Windows rules for every part:
- no exact `\n` comparisons on files git checked out (normalise `\r\n`);
- tests set `USERPROFILE` beside `HOME`;
- anything needing bubblewrap is skipped when it is missing;
- headless Chrome checks skip loudly with no browser;
- paths built with `path.join`.

The PC parts reset their folder to the run's head before each step (A16). If the PC is offline, their work moves to a server builder rather than wait.

Heavy builds: Gradle one at a time through `flock /tmp/crundi-build.lock`, `--no-daemon`, in the run's build folder; `df -h` before, cleaning up below 20 GB and saying so.

## 7. Tests

### 7.1 `npm run check`

Additions, all Windows-safe:
- **WC:** the tests of 2.1.5, 2.2, 2.3; `test-client-version` (the six capabilities, in order).
- **WS:**
  - `test-design-system.mjs`: every class of 1.2 exists; `kanban.css` and `factory.css` selectors start `.kan-`, `.fac-` or `.ds`; no old-alias read in them; the phase 1 guard is still green.
  - `test-kanban-ui.mjs` (headless Chrome, skipped loudly without one): the board from a fixture at 390, 700, 1280, 1920; the toolbar folds at 480, 360, 300 by its container; Board | List never cut at 320; Move to moves; `getAnimations()` empty after render; the list view groups.
  - `test-factory-screens.mjs`: the list, the bench panel (Tree from `factory-view` fixtures; the fold widths 564, 504, 447, 370; the Waiting card's actions call the routes, with a stub), the panel with nothing running, and `CrundiFactoryCards` (permission, ask, secret refuses "for this run"); `getAnimations()` empty on idle and finished fixtures.
  - `check-syntax` covers `crundi-factory-cards.js`.
- **PB1:** `test-factory-flow-build`, `test-factory-flow-convert` additions, `test-factory-flow-idle.mjs`: the viewer mounted with a fixture renders, then no React commit happens over 5 s with no events, and `getAnimations()` is empty, on idle, paused and finished runs.
- `test-android-factory-data` (A2's regenerated data).

### 7.2 Android (`testPlayDebugUnitTest`, through the build lock)

- **A1:**
  - `FactoryViewTest` parses every `factory-view` fixture and draws the same rows;
  - `DsPlanningTest` holds 1.3's sizes against `planning-components.json`;
  - `PlanningLogicTest` gains Move to, List grouping and the toolbar's fold;
  - `FactoryLiveTest` gains Waiting, the person's permission and the O5 sheet rows;
  - a source test that no file in `ui/planning/` imports `CrundiColors`, `CrundiType`, `Dimens` or `ui/components`;
  - Roborazzi: every screen of 6.4 A1 at 390 dp and 1280 dp.
- **A2:**
  - `FactoryEditTest` gains Auto-compact (set, clear, sizes capped by the model) and Finish onward connect targets;
  - `FactoryBranchesTest` gains frames with a Finish onward;
  - `FactoryDryRunTest` replays `factory-dryrun.json`;
  - Roborazzi of the editor (bar, panels, a closed department, the phone read view) and the live canvas.

### 7.3 Old factories and runs unchanged

- V-old, O-v1, O-v2 (2.1.5), and the spawn-args snapshot (2.2).
- On a dev Crundi: copies of this factory and three saved factories of this server load in the new editor, validate with the same issues as on the live server (compared via `/api/factories` on both), and a dry run of each gives the same log as the base commit's bundle.

### 7.4 Browser checks (a dev Crundi and Chrome; not in `npm run check`)

`scripts/ui-self-check.mjs` gains the states of 6.4 WS and PB1 at 1920 and 390, written to `$SHARED/shots/7a/`.

## 8. Done-when checks (the change request)

| Check | How it is shown |
| --- | --- |
| The listed todos of the phase 7 card, and every item of the Finish card, pass | The table at the top, each row's section built and tested; the phase 7 card's other todos left open with "7b / 7c" on it |
| Web and Android show the same Kanban and Factory screens with the same features and behaviour | UAT side by side at 1920 and 390 (web, compact page, Android at 390 dp and 1280 dp) against the mockup's states and section 4, row by row |
| Existing factories load, validate and run unchanged; new files readable by an older server or named in CAPABILITIES | 7.3; D1 and 2.2's older-server notes; the six capabilities |
| No existing feature is discontinued | Section 4 and `features-that-stay.md`, checked row by row in UAT |
| Nothing is drawn while idle | Section 5 in review (blocking); 7.1's `getAnimations` and idle-render checks |
| `npm run check` and the Android unit tests pass; nothing breaks on Windows | 7.1, 7.2; PB1 runs `npm run check` on Windows |
| UAT green with nothing open, then the owner's try | 6.3, with the seeds of 2.5 |

## 9. What's new

Only new user-visible features get a step (no restyle, no fix), in `app/vendor/whatsnew/next/` (the version folder is the owner's). Each step goes on the web and Android:
- "A department's Finish can lead on";
- "Auto-compact per factory employee";
- "Answer your team's requests in the Director's chat";
- "Factory runs on Kanban cards" (if O3 stands);
- "Kanban list view" (if O2 stands);
- "Run detail: each department's history".
