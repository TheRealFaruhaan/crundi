# Crundi UI design system

29 Nov 2026. The working copy is the Claude doc "Crundi UI design system"; this file is its copy in the repo for the team and the factory. The mockup is `mockups/workbench-alt-controls.html` (add `#cru`, `#cruside,browser`, `#widgets`, `#perm`, `#secrets`, `#size`, `#later,typed`, `#voice,sched`, `#full` or `#sheet` at phone width to see each state).

The current render is on a dev Crundi: `/dev/style/layout` is this layout on the real tokens, fonts and shared components (states `#waiting`, `#terminal`, `#factory`, `#wide` and `#agents`, and at phone width `#terminal,ring`, `#sheet` and `#model`), and `/dev/style` shows every token and shared component in each state. The layout page is frozen at phase 1 (owner, 14 Dec): it is a dev-only reference, in effect a mockup, not a spec; the real screens are built in phases 2 to 7 from this document and the approved specs, and the page gets no new state or content.

## Rules for every phase

The owner's, of 13 Dec, for every redesign phase, in his words:

- Every client (web, compact chat page, Android, PC client) has the same features and shows them the same way.
- The mockups are a visual reference only: some are stale and some leave features out. Never drop a feature because a mockup lacks it. This document wins over a mockup.
- An existing feature stays even if neither the design system nor any mockup shows it. It just gets restyled to match.
  - The list for this rule (not the owner's words): what was found so far of today's app that neither this document nor a mockup shows is in `docs/build/features-that-stay.md`, by screen and by the phase that rebuilds it. Each phase starts from that list for its screens and adds what it finds.
- Phase 1: the Android theme and shared components match the web tokens and components exactly.
- Graphically fast: 60 fps, nothing drawn while idle, capped animations. Nothing drawn while idle is a firm rule: when nothing changes on screen no client draws (no timer, loop or animation redrawing a still screen; animations stop when they end or go off screen), and review holds the code to it as a blocking finding, with no performance testing. The rest is kept in mind while building, never measured or blocking: the owner judges performance after the whole redesign.

The same two rules, as the owner recorded them for the plan, are in `docs/redesign-plan.md` under "Two rules over every phase"; where the wording differs, that section is the fuller one. A mockup the owner approved as a spec (such as `mockups/factory-redesign.html` for the Factory screens) is part of the design system and wins for its screens.

So the phase that rebuilds a screen starts from what that screen does today, not from its mockup: what today's screen has and this document does not yet show is still built, restyled, and written here when it is.

## Direction

Crundi is a quiet graphite console where the chrome stays grey and colour is spent only on what needs a decision: a conversation's size, a run's result, a change in a diff.

| | |
| --- | --- |
| Product | A self-hosted workbench where one developer runs many Claude chats, services, boards and factories on a shared server, often from a phone |
| Character | Steady, exact, a little warm |
| World | A machine room on a night shift: instruments, status lights, keycaps |
| Where colour goes | The logo, Cru's voice screen, token gauges on parked chats, run results, diff lines, the live dot on a working chat |
| Signature | The small status dot: green running, amber waiting, red failed, hollow parked. Used on projects, panels, runs and chats, nowhere else |

- Off-white is the primary button. Indigo is the focus ring and the selection, never a fill on chrome.
- Depth comes from three surface steps and hairlines, not shadows. Only floating menus and sheets cast a shadow.
- No gradients, glows, gradient text or emoji. Icons are line icons at one stroke.
- A screen has one strong thing. In a chat it is the composer; in a parked chat, the gauge; in a factory, Start.
- Every control on desktop has a home on the phone, usually in the panel's "…" sheet.

## Brand and Cru

The Crundi robot is the logo and is Cru: the same mark names the product, opens the assistant and shows that Cru is there. Mini, the walking robot, is retired, so the mark no longer leaves the top bar.

### The mark

| Use | File | Size | Rules |
| --- | --- | --- | --- |
| Top bar, Cru button | `assets/logo-head.svg` | 26 in a 36 hit area | Top left, always. Tapping it opens Cru |
| App icon, store, installer | `assets/logo.svg`, `docs/assets/logo-512.png` | Platform sizes | Unchanged |
| Cru's header | Head | 20 | Followed by "Cru" in Geist 13/500 |
| Cru's field | Head | 48 in a 104 disc | The centre of the voice screen |

- The mark keeps its own colours: indigo gradient body (`#818cf8` to `#4f46e5`), amber antenna and arms (`#fbbf24`). It is the only gradient in the interface.
- The wordmark is "crundi" in Geist 13/500 beside the mark, then "/" and the project switcher.
- The old Cru wordmark (bars and a drawn "Cru" in a sky-to-fuchsia gradient) is retired. Cru is written as plain text.
- Never redraw, recolour, outline or put a glow on the mark.

### Cru on the mark

| Cru state | What the mark shows |
| --- | --- |
| Idle | The mark alone |
| Unread report from Cru | A 6 px sky dot (`#38bdf8`) at its top right, ringed in `--bg0` |
| Cru open (floating or docked) | The mark's button on `--bg3`; floating also adds a 1 px sky ring |
| Admin mode on | A shield icon in Cru's header, never on the mark |

### Cru's three forms

| Form | Where | Size | Holds |
| --- | --- | --- | --- |
| Floating | Drops from the mark, under the top bar on the left | 400 × 600, radius 16, the one large shadow | Header, the field, what was heard, Cru's reply, the hint, the bottom bar |
| Side panel | Docked on the right like the browser drawer; the workbench gives up the width | 380 wide, full height under the top bar, `--bg1`, hairline left border | Header, a smaller field (300 high), then the conversation as messages with tool rows |
| Phone | Full screen | Whole viewport | As floating, reply text 17; a floating Back button top left in place of close |

- A dock button in Cru's header switches floating and side panel; its icon swaps between "dock" and "float". Remembered per device. No side panel on the phone.
- Header, in order: mark, "Cru", state (dot + word), then admin shield (when on), dock, "…" menu (Chat view, Cru's voice off, Compact), close.
- **Phone: a floating Back button** (owner, 18 Dec): just the `arrow-left` icon (20, `--t1`), no background, border or shadow, top left over the field, with a 40 round touch area 10 from the edges. It leaves Cru the way close does (and as the system Back gesture does on Android); the header's close goes on the phone, and the header starts after the button. Same on the compact chat page and Android.
- **Side panels sit side by side, never stacked.** With Cru docked and the browser drawer open, each keeps its own full-height column on the right: workbench, browser drawer (480 default), Cru (380) at the window's edge. A 6 px splitter resizes them. The workbench gives up the width and drops panels it cannot fit (they stay in the open-panels list) rather than squeezing them under about 360 each. Under about 1280 wide, opening a second side panel turns the first one floating.

### Cru is the one place with full colour

- **The field.** The head sits in a dark disc. Inside it two segmented rings show usage with pacing: the week outer in 7 segments, the five-hour window inner in 5. Usage up to the pace point is `--t2`, a `--t1` tick marks the pace point, only the stretch ahead of pace takes the over-pace colour. Around the disc, contour rings move with the live voice. Projects sit as two-letter cells on faint strands, each with its status dot.
- **State colours.** Listening sky `#38bdf8` to indigo, thinking violet `#c084fc` to `#4f46e5`, speaking green `#10b981` to sky, waking indigo, asleep `--t3`. Offline `--warn`, a problem `--bad`.
- **The mic.** 56 round, a radial fill in the state's colours with two soft rings. The only round filled button in Crundi.
- **Words.** Heard: 13 `--t3`. Reply: 16 `--t1` (17 phone), centred, at most four lines before the chat view takes over.
- **Hint.** "Say Hey Cru or hold the mic to talk", "Hey Cru" as a keycap.
- Kid mode keeps its own bright palette and cursor; it is outside this system.

## Foundations

### Colour

| Token | Value | Role |
| --- | --- | --- |
| `--bg0` | `#0e0f11` | App floor, full-screen chat, diff background |
| `--bg1` | `#141518` | Panels, the rail, docked side panels |
| `--bg2` | `#1a1b1f` | Raised: cards, inputs, the parked card, menus |
| `--bg3` | `#212226` | Hover, active tab, selected menu item, your message bubble |
| `--line` | `rgba(230,232,238,.07)` | Hairline borders and dividers |
| `--line-2` | `rgba(230,232,238,.12)` | Borders on controls and the focused panel |
| `--t1` | `#e7e8eb` | Primary text, and the primary button's fill |
| `--t2` | `#a2a4ac` | Secondary text, descriptions |
| `--t3` | `#6b6e77` | Muted: meta, counts, idle icons, placeholders |
| `--accent` | `#8b8ef5` | Focus ring, the current selection, and selected text (the accent at 30% behind the characters, on the web and Android). Never a button fill |
| `--ok` | `#5fb98a` | Running, passed, added lines |
| `--warn` | `#d6a24a` | Waiting, a long conversation |
| `--bad` | `#d0736c` | Failed, removed lines, recording, destructive actions |
| `--warn-dim` | `rgba(214,162,74,.14)` | Tinted background behind a warning, rarely |

- Status colours mean one thing each, never decoration.
- `--t3` on `--bg1` is 3.6 : 1: meta and placeholders only, never text someone must read to act.

### Type

| Role | Family | Size / line | Weight |
| --- | --- | --- | --- |
| Body, labels, buttons | Geist | 13 / 1.5 | 400, 500 for names and buttons |
| Descriptions, card text | Geist | 12.5 / 1.55 | 400 |
| Meta, counts, hints | Geist | 12 / 1.5 | 400 |
| Small meta (day markers, keycaps) | Geist Mono | 11 / 1 | 500 |
| Phone body | Geist | 14 to 15 / 1.6 | 400 |
| Figures, paths, commands, timers | Geist Mono | inherits | 400 to 500, `tabular-nums` |

Hierarchy from size and colour, not weight; 600 is rare. Sentence case everywhere; no uppercase tracked labels, no italic. Bundle Geist and Geist Mono with Crundi; never load fonts from a CDN.

### Spacing, radii, elevation, icons, motion

- 4 px grid: 4, 8, 12, 16, 20, 24, 32 (2 inside small controls), as `--s-1` to `--s-8` and `--s-05`; the five control heights as `--h-pill`, `--h-sm`, `--h-ctl`, `--h-field`, `--h-row`. Panel gap 8; panel header 40; body padding 12 (chat 16); card padding 12; control heights 24 pill, 28 small button and icon button, 32 button, 40 composer; phone rows 48.
- Radii: `--r-ctl` 8, `--r-card` 12, `--r-panel` 12, sheets 16 on top. Inner = outer − padding, never under 4. Round pills for toggles and counts only.
- Elevation: surface steps `--bg0` to `--bg3` with hairlines. Floating layers get `0 12px 32px rgba(0,0,0,.45)`; phone sheets sit over `rgba(0,0,0,.55)`.
- Icons: the existing `ic()` / `ICON_PATHS` set, stroke 1.5. 14 in buttons and icon buttons, 15 in tabs, 13 in rows, 18 to 20 on the phone. They take their text's colour.
- Motion: one curve `cubic-bezier(.2,.7,.2,1)`; 120 ms feedback, 180 ms entering. Animate colour, background, opacity, transform only. Only live things loop (the working dot, a running spinner), and both stop under reduced motion. The two loops run for as long as they are drawn, so they are on only while the state lasts (a chat working, a step or an agent running); a holder that hides them uses `display: none` or `hidden`, never visibility, opacity or a transform, which leave them running unseen; and a long list that holds them draws only its visible rows (or uses `content-visibility: auto`).

## Layout

### Desktop shell

| Band | Size | Holds |
| --- | --- | --- |
| Top bar | 44 | The mark (opens Cru), `crundi / Project ▾`, jump search (Ctrl K), widget chips, usage meters (5 hours, Week), connection dot |
| Project rail | 56 wide | Two-letter project squares (36, radius 10) with a status dot; add project; Inbox with count at the foot |
| Tabs | 40 | Project tools left (Workbench to Schedule); after a divider and "This server", machine tools (Services to Settings). When they do not fit, machine tools fold into "More" first. Workbench and the active tab never fold |
| Workbench | Fluid | Panels in the person's layout, 8 gap and padding |
| Side panels | Columns on the right | Browser drawer, Cru docked: side by side |

There is **no global message bar** at the bottom: every chat panel, every terminal panel and Cru have their own input.

### Panels

- Header 40: icon, title 500, kind in `--t3`, live state (working dot + mono timer), tools right in a fixed order: per-panel items (in a chat: agents, background commands, secrets, text size), "…", pin, full screen, close. Under about 360 wide the tools fold into "…"; the chat panel, which has more of them, folds earlier, by the next bullet. The header has no background of its own: it shows the panel's (`--bg1` framed, `--bg0` on the phone and in full screen).
- **How a fold is measured** (as built in phase 2, `ds-ph` in `src/design-system/ds.css`): every number in this section is a panel width, as Android measures it. On the web the header itself is the container (`container: ds-ph / inline-size`), never the panel cell: containment on the cell would hold every `position: fixed` layer inside the panel's body. A container query sees the header's content box, 18 less than the panel (two 1 px borders, the header's 4 + 12 padding), so a fold under a panel width P is written `@container ds-ph (max-width: P − 19px)`: 501 for the kind (under 520), 341 for the tools (under 360); the chat's 591, 531, 496, 439, 396 are 572, 512, 477, 420, 377. Close and "…" never fold; a tool that folds carries `ds-ph__tool`, and the panel's "…" lists the ones that are hidden when it opens.
- **What the chat panel's header gives up, by the panel's width** (as built on `/dev/style/layout`, for the owner to confirm in phase 3), so the title keeps room (120) and the two counts of what is running, Agents and Background commands, never fold on the desktop. The numbers hold for a working chat with agents and commands both running (each count then carries its green dot). In this order:
  - a panel under 591: Text size, Pin and Full screen go into a "…" (a menu of the same rows the phone's sheet has);
  - a panel under 531: the chat's kind goes, ahead of the mockup's 520 (below), so the title keeps its 120 between the two;
  - a panel under 496: the word "Working" goes; its dot and its timer stay;
  - a panel under 439: Secrets goes into the "…" too;
  - last, the title gives way with an ellipsis (a panel under 396). As built in phase 2 (C2), no 120 floor is written: the title is the header's one shrinking item, so the folds above free its room first, and a floor left a short title in an empty 120 box. Both clients the same (Android drops `titleMin`).
- **What a narrow panel folds** (taken from the mockup; drawn on `/dev/style/layout`, the full bar at `#wide`). Under 520 wide: the panel's kind, the composer's context meter and its send-key hint go, and the permission pill takes its short label. Under about 360: the header tools fold into "…" (the rule for panels with few tools; the chat panel's header folds earlier, by the bullet above).
- **What the composer bar gives up, by the composer's own width**, so that Voice, Stop and Send never move (as built on `/dev/style/layout`, for the owner to confirm in phase 3). The rule is on the bar's room, not on the screen, so it is the same in a narrow panel and on a phone (where the composer is the screen less 16). The numbers hold for the widest model name of the plan ("Sonnet 5.5") with Stop showing, so the pills do not change when a chat starts working. In this order:
  - composer under 588 (a panel under about 606): the send-key hint goes;
  - a panel under 520 (the mockup's fold, above): the context meter goes and the permission pill takes its short label;
  - composer under 367 (a phone under 383): the model pill reads its family alone ("Opus");
  - composer under 345 (a phone under 361): the permission pill is its icon alone;
  - composer under 318 (a phone under 334): the model pill loses its chevron;
  - last, the model's name gives way with an ellipsis (no phone of 320 or more gets there).
- Full screen hides the top bar, rail and tabs; the panel fills the window on `--bg0`; chat content centres in at most 820.

### Phone (under 640)

Top bar 48 (mark, project, the two usage meters stacked, connection dot) · open-panels strip 44 (a chip per open panel) · one panel full width · bottom bar 60 (Workbench, Kanban, Git, Inbox, More). A panel alone on screen has no header row (owner's try, phase 3): the only panel of its column in One at a time, or the only panel of the stack in All stacked. The shown panel's strip chip then carries its "…" and close, and "…" opens the panel's sheet. Whenever two or more panels are on screen at once (a stack of several, a column split top and bottom) each keeps its header and the chips stay plain (owner, 17 Dec; Phone strip, under Decided in phase 3). Every control a panel has on the desktop has a home on the phone: in a chat, the model pill stays in the composer bar and opens the model sheet, and the context meter moves to the panel's sheet as its first row, with its figure (both for the owner to confirm in phase 3; drawn on `/dev/style/layout`, the panel's sheet at `#sheet` and the model sheet at `#model`). The phone's composer bar folds by the composer's own width, as a narrow panel's does (Panels, above): on a phone under 383 wide the model pill reads its family alone ("Opus"), under 361 the permission pill is its icon alone, under 334 the model pill loses its chevron; Voice, Stop and Send never move. The compact chat page (`/chat/<id>`) uses the chat panel pattern alone.

## Components

| Component | Anatomy | States | Rules |
| --- | --- | --- | --- |
| Button | 32, 12 padding, radius 8, icon 14, label 13/500 | hover `--bg3` (primary `#fff`), press .98, disabled 40%, busy ("Resuming…": a spinner takes the icon's place) | primary (`--t1` fill, `--bg0` text), default (`--bg2` + `--line-2`), ghost, danger. One primary per view. Danger is the default button with a `--bad` label and icon, never a red fill |
| Small button | 28, 10 padding, 12/500 | as Button | Toolbars, menus, cards |
| Icon button | 28 square (24 in rows), icon 14 (13 in the row one) | idle `--t3`, hover `--bg3`+`--t1`, on `--t1`, open `--bg3` | Always `title` and `aria-label` |
| Icon button with count | Icon + mono count | as Icon button | Secrets (key + 2); hidden at 0 |
| Split button | Send 28 + 22 chevron, one fill, radius 8 | halves hover, focus and press alone | Chevron opens Send later. The plain half alone is Send where nothing can be sent later (a terminal) |
| Pill | 24, radius 6, 12 | `--bg3`; selectable: `--line-2` + chevron | Model, permission mode ("Ask" on the phone) |
| Segmented control | 2 px track on `--bg0`, items 24 | on `--bg3`+`--t1` | Two to four options |
| Tab | 28, icon 15 + 8 | idle `--t2`, hover `--bg2`, on `--bg3` + inner top highlight | |
| Text field / composer | 40, radius 8; composer grows from 36 to 40% of the viewport, then scrolls, radius 12; both `--bg2`+`--line-2` | focus: 2 px `--accent` ring, offset 2, on the box; invalid: `--bad` border; disabled: the box at 40% once, its tools with it | Placeholder says what happens |
| Keycap | Mono 11/500, radius 4, `--line-2`, 2 px bottom | clickable ones hover `--bg3` | Never decoration |
| Menu / popover | `--bg2`, `--line-2`, radius 12, 6 padding, shadow, min 240 | 180 ms fade + 4 px rise | Optional title and one-line description (no full stop on a single line; the same menu carries the same description wherever it opens); an optional closing line in `--t2` (what a choice costs). Opened from the keyboard, focus goes to the first item and its ring shows; opened by a pointer or a tap, the menu or sheet holds focus itself and nothing shows a ring (Down, or Tab in a sheet, reaches the first item). A menu can open beside its source, top to top (a rail item's project menu) |
| Menu item | Radius 6. Tick column 16 (every item of a menu has it, or none), title 13/500, description 12 `--t2`, keycap or value right; on touch at least 44 high | hover/selected `--bg3`; keyboard focus `--bg3` with the focus ring inside the item; unavailable all `--t3` with the reason | Unavailable items stay, take focus and say why. A value or submenu chevron stands in a box the height of the title's line, centred on it |
| Bottom sheet | `--bg2`, top radius 16, grab 36×4, rows 48 with radius 8, icons 18 | over a scrim (`--scrim`); rises from below in 180 ms; drags to close | Destructive row last, `--bad`. A ticked row (`aria-checked="true"`) is filled `--bg3`, except a row that ends in a switch, which carries `ds-sheet__row--switch` (the twin of `ds-mi--switch`) and is left out of that fill. Drag: from the handle or the title, or from the rows when they are at their top; let go 80 down, or thrown down, it carries on down and off in 120 ms, its scrim fading, and is then hidden; thrown back up, or let go sooner, it returns in 120 ms (both at once under reduced motion). Closed by Esc, Back, the scrim or a choice it goes at once. The same numbers on the web and Android, with one difference: on the web a pull must start with the rows at their top (a pull that begins in scrolled rows scrolls them back and stops there), while on Android that pull carries on into the sheet |
| Switch | 36×22, knob 16 | on: `--t1` track, `--bg0` knob; off: `--bg3` track with a 1 px `--line-2` edge, `--t3` knob | Phone sheets and settings only. Inside a sheet row or a menu item the row is the control and the switch is drawn |
| Card | `--bg2`, `--line`, radius 12, 12 padding | hover `--bg3` if clickable | Title 13/500, body 12.5 `--t2` clamped to 4 lines, meta 12 `--t3`. 6 between the title and the body, 12 above the meta, and 12 between a title and a meta with no body between them |
| Row | dot or icon, name, mono value right; 32 high, 28 small | hover `--bg2`, press and selected `--bg3` | Runs, triggers, secrets, tool calls. On the phone a row is 48; a small row stays 28 |
| Token gauge | 40 cells 10 high, gap 2, radius 1.5, across the chat's model window; head: count 13/600 mono, "tokens" 12 `--t3`, "of 1M, Opus 5.5" 12 `--t3` right; two ticks 2 × 14 | empty `--bg3`, fill `--t3`, past 100k `--warn`; 100k tick `--t2`, auto-compact tick `--t1` | `CrundiDS.gauge` / `DsTokenGauge`. Its tooltip and label say which tick is which ("Long from 100k. Auto-compact at 367k"). Unknown model: one cell per 10k, no "of", no auto-compact tick. See Parked chat |
| Status dot | 6 (8 with a ring on the rail, in the rail's `--bg1`, and on the phone's "…" when a chat has agents or commands listed, in `--bg0`) | `--ok`, `--warn`, `--bad`, `--t3`, hollow parked; live (a slow pulse) while the thing itself is working: a working chat, a running agent or command | The signature |
| Count badge | 16, `--t1` fill, mono 10 | | Inbox only |
| Plan pill | The pill (24, radius 6, 12, `--bg3`, `--t2`) with a 6 status dot first: planning, while Claude works one out, "Planning" with a `--cru-listen` dot (sky, the old `--sky`'s successor); proposed `--warn`, executing `--ok`, sent back `--t3`, each "Plan" | planning is a plain pill; a plan to read is a button that opens it (hover `--t1`, pressed `--bg2`, focus ring) | First of a chat header's tools; folds into "…" with them. Today's words and colours, in the system's form (a dot, not a coloured outline) |
| Pacing meters | See Usage pacing, below. One button for both, 28 high (44 on the phone, stacked) | hover, pressed and open `--bg2` (never `--bg3`: the empty segments are `--bg3`); pressed also scales to .98 (none under reduced motion), open has an inset 1 px `--line-2` ring | Drawn by `CrundiDS.meters`, never by hand |
| Panel header and frame | See Panels, above. Frame: `--bg1`, 1 px `--line`, radius 12; frameless `--bg0` on the phone and in full screen | focused panel: `--line-2` border, no accent; Close asks "Sure?" (`--bad` on `--bad-dim`) for 3 s on chats and terminals | `ds-pn`, `ds-ph` |
| Open-panels strip and chip | Strip 44, 0 12 padding, chips 6 apart, no scrollbar; chip 32, 0 12, radius 8, 13 `--t2`, at most 180, optional dot. The shown chip on the phone when its panel is alone on screen (`ds-chip--tools`): at most 260, right padding 4, then its panel's "…" and close (`ds-ib--row`, 24, 2 apart); after its title the header's "You named this" pencil (`ds-chip__mark`, 12 `--t3`) when the person named it, then a working panel's timer, 12 mono `--t2` | hover `--t1`, press and selected `--bg3` + `--t1`; held over while something is dragged: the pressed look; lifted to reorder: its place at .4; the close armed: "Sure?" `--bad` on `--bad-dim` | Phone, and the narrow desktop's dropped columns (plain chips there). The selected chip is scrolled into view once, on change |
| Bottom bar | 60 above the safe area, `--bg1`, hairline on top; five equal items, icon 20 over an 11/500 label, 4 between | `--t3`, current `--t1`, press `--bg3` | The Inbox count at its icon's top right |
| Rail item | 36 square, radius 10, `--bg1` + `--line`, the picture 34 (radius 9) inside, the dot at its corner (−2, −2) | hover `--bg2`; selected `--bg3`, `--line-2` and a 2 × 20 `--t1` bar 10 to its left | Add project is dashed `--line-2`. The foot: App settings (in the app), the names toggle, Inbox |
| Project picture | 16, 24, 36, 64 (radius 4, 6, 10, 16): the picture, or two letters mono 500 in `--t2` on `--bg2` with a 1 px `--line` inner edge, so the tile shows on a raised `--bg2` surface (a menu, a sheet) as on the floor; a picture has no edge (8, 10, 11, 20) | | One drawing of a project everywhere, web and Android |
| Jump list | A dialog 560 (at most the window less 32), 12 under the top bar, `--bg2`, `--line-2`, radius 12; a field, then the list (at most 60vh) of groups (12 `--t3`) and items (icon 13, title, meta `--t3` right) | the item under the keyboard `--bg3` | Phone: the whole screen (100dvh), square at the top, inside the safe areas, with Back (`arrow-left`) before the field and no Esc keycap, since a phone has no Esc and nothing outside to tap. No match: "Nothing matches “foo”". A project is drawn by its own picture (`ds-pic--16`: its icon, or its letters), not a group icon. On the phone rows are at least 44 high, titles 14; on touch every item is 44. Esc closes it wherever focus is inside |
| Key tray | Three groups of keycaps 32 high, 6 apart in a group (across and between its own wrapped rows), 12 between groups across and down, so a wrapped group still reads as one, 8 padding, `--bg1` | keycap states | Phones and touch tablets. Arrows are `arrow-up` turned |
| Hold ring | Eight slots 48 (radius 12, `--bg2` + `--line-2`, mono 11), 80 out from the finger; a 36 dashed `--t3` middle | the slot under the finger `--t1` with `--bg0` text, at 1.2 in 120 ms | Opens and closes at once under reduced motion |
| Crop view | A square stage (240; on the phone the sheet's width less 32, at most 320), `--scrim` outside a square frame 16 in; a zoom range 24 high (44 on touch) between zoom-out and zoom-in; hint 12 `--t3` | range focus ring, disabled 40% | Drag, pinch, wheel or keys; 1× to 8×; the picture always covers the frame |
| Connection dot | A still dot (never the pulse) and a 12 `--t2` word; a 28 button, at least 28 wide with the dot alone (the dot centred) | hover `--bg2`, press and open `--bg3` | The word goes under 740 and on the phone |
| Reconnect line | 2 high at the foot of the top bar | reconnecting: a 30% `--warn` sweep (still and full under reduced motion); offline: still `--bad`; back: `--ok`, fading once in 1.6 s | The sweep is the shell's one loop besides the live dot, and only while reconnecting |

**Name every component's classes with a prefix** (as the widget kit does with `c-`). The mockup broke three times on reused names (`pbar`, `seg`). The shared components are `ds-…` (`src/design-system/ds.css`).

For every control: pressed is scale .98 on buttons and on each half of the split button, and the `--bg3` fill on everything else. Hover styles apply only where there is a hover. On touch a control keeps its size and takes a hit area of at least 44 px; the 24 row icon button reaches 10 each side for it.

### Usage pacing

- A meter = label ("5 hours", "Week"), a segmented track, usage % in mono `--t1`, the pace word, and for the week the time to reset ("3d 10h").
- **Track.** Week: 7 segments, one per day (112 wide). Five hours: 5, one per hour (80 wide). Segments 6 high, radius 2, 2 apart, on `--bg3`, no outlines. The fill is usage in `--t2`. A 2×12 `--t1` tick stands inside its own segment (gaps counted) at the share of the window already gone. Only fill past the tick is coloured.
- **Over-pace colour** shades from amber `#f59e0b` just ahead to `--bad` at 25 points ahead.
- **Pace word**: "19 ahead" in the over-pace colour; "13 under" or "on pace" in `--t3`.
- **Phone.** In the top bar's free space between the project and the connection dot, the two meters stack: short mono labels ("5h", "Wk"), both tracks 72 wide so they line up, segments 5 high, the percentage in mono 10 (in the over-pace colour when ahead). The pace word and reset time are left out; tapping the meters opens a sheet with both full meters, the pace sentences, the reset times and the history chart.
- No reset time known: no tick, no word, no colour. Hover gives the sentence ("Week: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h"); click opens the usage history chart. The two meters are one target (44 high on the phone).
- **As built in phase 2** (`CrundiDS.pace` and Android's `Pacing.kt`, held to the same cases in `scripts/fixtures/usage-pace.json`):
  - The phone's segments are 5 high and the week keeps its 7; the tick there is 2 × 9.
  - A stretch is coloured when usage is above the tick at all; the word says "ahead" (and the phone's percentage takes the colour) only when the gap rounds to 1 or more, so 0.4 ahead is coloured and reads "on pace".
  - Every rounding is half up, toward +infinity (0.5 is "1 ahead", −0.5 "on pace", 2.5% shows 3%), never half to even. Colours are `#rrggbb` on the RGB line from `#f59e0b` to `#d0736c` over 25 points.
  - A reset time already passed counts as not known (no tick, word or colour), and the sentence says "It has reset since this sample". In the last minute the reset reads `<1m` ("Resets in under a minute").
  - Never a sample: "Usage unavailable" with the reason on the desktop, two empty tracks with no percentage on the phone (unknown usage is not 0%).
  - The sentence's parts are joined with a full stop and a space, none at the end; "1 point", "2 points"; the week is "the week", any other window "the window". When the sample was taken ("Updated just now", "2 minutes ago", "3 hours ago", "2 days ago", worked out when shown, never ticking) and why it is stale ("Last known: the live refresh failed (429)") come once, after the last meter's sentence. The button's label: "Usage: 5 hours 3%, 13 under pace, week 70%, 19 ahead of pace" (", last known" when stale).
  - Stale on the phone: a 6 `--t3` dot at the pair's top right, with 8 more room on the right while it shows.

## Patterns

### Chat panel

Header tools: Agents and Background commands (each an icon button with a count, hidden at 0; see below), Secrets (key + count → popover "Secrets for this chat", a row per secret with remove, "Pre-authorise a secret"), Text size ("Aa" → A−, size, A+, Reset), Pin, Full screen, Close.

Messages: yours right-aligned on `--bg3`, radius 12 with bottom-right 4, max 85%. Claude's as plain text. Tool calls one 28-high row each along a 1 px rule: icon, verb `--t1` 500, argument mono `--t2`, result mono `--t3` right ("4 files", "+18 −4"); a running step on `--bg2` with spinner and timer. Diffs on `--bg0`, radius 10, Geist Mono 12, added on `--ok` 8%, removed on `--bad` 8%.

Composer bar, in order: Attach · Permission mode pill · Model pill · Context meter · spacer · send-key hint ("Enter sends", click for Ctrl+Enter) · Voice · Stop (while working) · Send split button.

- Permission mode menu: six modes, each with its description and a 1 to 6 keycap. Five are Claude Code's own, in its order and its words; the sixth, "Don't ask", is one today's app has (`app/vendor/claude-chat.js`, Android's `Composer.kt`, and the server accepts it for a running chat), and it stays by the owner's rule that an existing feature stays:
  - Manual: "Asks before edits and most commands"
  - Accept edits: "Edits and deletes project files without asking"
  - Plan: "Explores and presents a plan before editing"
  - Auto: "Runs what it judges lower-risk, blocks the rest, rarely asks"
  - Don't ask: "Never asks. Anything not already allowed is refused." (today's words)
  - Bypass checks: "Claude never pauses, even for unsafe actions", set apart under a separator
  - Bypass checks can be chosen in a running chat when the server started that chat with Claude Code's `--allow-dangerously-skip-permissions` (the flag that offers bypass without starting in it). Today `src/claude-ui.js` refuses the switch unless the chat was launched in bypass (near lines 1330 and 3335). On a server that cannot, the item stays in the list, greyed, with the reason ("This server cannot switch to it in a running chat"), as the menu item rule says.
  - **Launch and default (owner, 15 Dec; built in phase 3).** The new-panel launcher has one button per mode, no separate "skip permissions" button beside it: Claude in UI mode is **Chat**, Claude in a terminal is **Terminal** (Empty shell stays). Every Claude chat and Claude terminal is started with `--allow-dangerously-skip-permissions`, so Bypass checks is always offered in a running chat (in a terminal, through Claude Code's own mode cycle) and the greyed "cannot switch" case is only for older servers. Choosing a mode in the menu also offers **Use as default for new chats**; new chats then start in that mode. The same on the web, the compact chat page and Android. Every chat gets the flag, the owner's, collaborators' and factory employees' alike (owner, 15 Dec): Crundi starts the chat and sets its mode, and an agent cannot change its own permission mode.
- Open for phase 3, not decided: the pill's short label for Manual (this document says "Ask" today). Who is offered Bypass checks is decided (owner, 15 Dec): every chat, as in Launch and default above.
- Model menu, after Claude's own Model sheet: a menu on desktop, a sheet on the phone, in this system's look (menu items, sheet rows and the switch; the ticked item is on `--bg3` with a tick, no coloured text):
  - The models the plan supports, each with a one-line description, in Claude's words, Fable always first and the rest in Claude's order (owner's try, phase 3), the current one ticked: Opus 5.5 "For complex work and everyday tasks", Fable 5.2 "For your toughest challenges", Sonnet 5.5 "Most efficient for simpler tasks", Haiku 5.5 "Fastest for quick answers". A model the plan has is never shown as "not on this plan".
  - Then, set apart, an **Effort** row showing the current level as its value with a chevron. It opens the five levels: low, medium, high, xhigh, max. Today Crundi sets effort only when a chat starts (`--effort` in `src/claude-ui.js`).
  - Then an **Ultracode** row with a switch and the note "For big tasks. Not available on older models." On an older model the row is unavailable and says why.
  - Effort and Ultracode apply at once when Claude Code allows the change in a running session; otherwise the row says it takes effect from a new start. To be checked against Claude Code in phase 3.
  - Model, effort and Ultracode change per turn, never mid-turn (Anthropic's API reference). A change made while the chat is working applies from the next turn, and the row says so: "From the next turn".
  - The menu says what a change costs before it is made. Changing the model re-reads the whole conversation once at full price, because the cache is kept per model. A plain effort change resets the conversation's cache as well, unless Claude Code changes effort by the per-message route; that, and what Ultracode does to the cache, are to be checked in phase 3. So under the list there is one `--t2` line, in the Writing section's manner, such as "Changing the model re-reads the whole conversation once (272.2k tokens)", shown only when the chat has a conversation to re-read. Auto-compact is not affected.
  - **Auto-compact** is Claude Code's own setting, which Crundi shows and changes (owner, 18 Dec; built in phase 4, `docs/build/redesign-4.md`): Auto, or a window from 100k to 1M tokens. Crundi launches no chat or Claude terminal with `--autocompact`; it shows the window Claude actually uses (from `get_context_usage`) and changes it only through Claude Code's `/autocompact`. The fourth row of this menu, under Effort and Ultracode, "Auto-compact" with the live size as its value ("Auto" while Claude Code's own window applies), sends `/autocompact <size>` when the person picks one: it applies at once (at the end of the turn when the chat is working, "From the end of this turn") and Claude Code saves it as its setting for that model, so every chat and terminal of that model takes it. The row says so: its description "Claude Code's setting for every Opus 5.5 chat", the sizes' closing line "Applies now, and becomes Claude Code's setting for every Opus 5.5 chat and terminal". Sent only on a pick, never on its own; owner only. Settings › Chats shows and sets the same saved window per model. Factory employees get a per-employee setting in phase 7.
  - Open for phase 3: whether effort and Ultracode can change in a running session or need a new start, and the pill's text.
- The context meter marks the point where auto-compact happens with a tick, as the token gauge does.
- Send later: In 1 hour, Tonight, Tomorrow morning (times in mono), Pick a date and time. A waiting message shows above the field in a dashed row: clock, time, message, edit, cancel.
- Voice: the field becomes a recorder (red dot, timer, waveform, Cancel, Done); Done puts the words in the field.
- While working the placeholder reads "Queue a message, it goes in after this step". An idle chat's reads "Message Claude", on the web and on Android (phase 1's wording, for the owner to confirm in phase 3).
- **Question card** (a chat asking the owner, AskUserQuestion), in the transcript where the question was asked, not in a popup:
  - One `--bg2` card, radius 16, 1 px `--line`, padding 20. The question as its title: 20/600 `--t1` on desktop, 22 on the phone, wrapping freely.
  - Options as rows, a hairline between them, the whole row the tap target (min 56 high). Left: a number keycap (32 square, radius 8, `--bg3`, mono 14 `--t2`, vertically centred). Right: the label (16/500 `--t1`) over its description (14 `--t2`, wraps). A recommended option comes first, as Claude orders it; no badge.
  - Last row: a pencil keycap and an inline "Something else" field (typing in it answers in your own words, Enter sends), and a ghost pill "Skip" right.
  - **A note with a choice**, kept from today (one note per question, the tool's `annotations[question].notes`). Every option row ends in a note button (the shared icon button, "Add a note to this choice"). It picks that choice if it is not picked, without sending, and opens a field under the option's description (the shared text field, "Note for Claude about this choice", with a small "Remove the note" button at its end). The note follows the selection: pick another choice and it moves there. While a choice is picked and not yet sent, a small primary "Send" joins Skip.
  - Desktop: keys 1–9 pick, Esc skips. Hover lifts a row to `--bg3`; the picked row stays on `--bg3` with a check in the keycap while it sends.
  - Several choices allowed: the keycaps become checkboxes and a primary "Send" pill joins Skip. Several questions: a mono "1 of 3" over the title, each answer moving to the next; Back on the left.
  - Answered: the card shrinks to one line (the question in `--t2`, the answer in `--t1`, then its note in `--t2`: "Note: for sorting"), so the transcript keeps the decision. When the line is too narrow the question and the note give way, never the answer.
  - Same card on the compact chat page, in the Android app and in the PC client.
- **Agents and background commands** (the owner's ask of 13 Dec on seeing the layout preview; a proposal for him to confirm, built in phase 3). Today the chat floats two count badges over the conversation, one for subagents and one for background commands and Monitors. They move into the header as two icon buttons with a count, before Secrets: Agents (the set's `network` icon) and Background commands (the `terminal` icon). What they do is today's, carried over (`app/vendor/claude-chat.js`; the server's five minutes in `src/claude-ui.js`, held by `scripts/test-agent-dismiss.mjs`):
  - Each counts what of its kind has not been put away, running or finished, and is hidden at 0. **Running or finished shows at a glance**, as today's badge shows it with a spinner or a green dot: the live green dot (the status dot with its pulse, as a working chat's) after the count while any of its kind is running; the count alone when all that are listed have finished. The tooltip gives the numbers ("4 agents, 2 running"). **One dot, the same meaning everywhere in this part**: live green is running, `--t3` is finished, `--bad` is failed, on the header, in the list and on the phone. (Today's badge is the other way round, a spinner while running and a green dot when all have finished; green for finished would make one colour mean two things beside the count's dot.)
  - Each opens a popover titled Agents or Commands, with how many are running and how many finished under the title ("2 running, 1 finished") and "Dismiss all" at its head. The popover has the shared menu's look (surface, title, description, separator, closing line) but it is a **dialog, not a menu**: it holds buttons, Tab moves through it and the menu's arrow keys do not apply; it closes on Esc or a press outside.
  - One row each, in two lines, as today's row: the status in a slot of its own, 12 wide, so the names start on one line (the live green dot while it runs, then the `--t3` dot when it has finished or the `--bad` dot when it failed); the name (13/500) over what today's row says under it (12 `--t2`: the agent's type and its current step, or how it ended and its tokens); the running time in mono and a chevron; and Dismiss (the row icon button) beside it. Radius 6, as a menu's item. The part that opens is one button and Dismiss another beside it, never one inside the other. Running ones first, then the most recently finished; a failed one counts among the finished in the line under the title, as today ("2 running, 2 finished"), and its second line says how it ended. The shared row has no two-line form yet: phase 3 adds it, on the web and on Android.
  - A row opens that agent's transcript or that command's output. The opened view keeps today's header: the name, then one line with the agent's type, its current step or how it ended, the number of tools it has used ("14 tools") and its tokens, with the way back to the list ("‹ Agents") and Close. Dismiss takes one off the list and does not stop it; "Dismiss all" clears the open list only. Its row in the transcript stays, so the transcript or the output is still reachable.
  - The server puts a finished or failed one away five minutes after it ends, and a running one never. The popover's closing line says so: "A finished agent leaves this list after 5 minutes. Its transcript stays on its Agent row in the chat." (for commands: "A finished command leaves this list after 5 minutes. Its output stays on its row in the chat. Dismissing one does not stop it.").
  - With "What it waits on" (below): that line says what the chat itself has stopped for, and "Waiting for a background task: `npm run build`" stays that line's job. The two buttons show what is running whether or not the chat waits on it: a chat can be working, or idle, with agents and commands still going, and the green dot by the count is then the sign of it.
  - **On the phone** the header has no room for two counts (they need about 110 px where 39 are free at 390, and the title would pay for them), so its "…" carries one mark while anything is listed: the status dot in its rail form (8, with a `--bg0` ring) at the button's corner, live green while an agent or a command is running, `--t3` when all that are listed have finished. The panel's sheet has the two rows with their counts after Context, each shown only when it has any, with the same live green dot by a count that has one running; a row opens its list as a sheet.
  - New in the proposal, not in today's list: the running time (the server already keeps each one's start and end; today's row has the type, the step and the tokens).
  - Left for the owner, each a difference from today that the proposal makes on purpose: the Agents icon (today's badge draws a small robot, which is not in the icon set); the order (today commands sit left of agents; the header reads Agents, then Background commands); the list's own Close button (gone: the popover closes on Esc or a press outside, the phone's sheet by its scrim or a drag); the one-shot pulse of a badge when one starts or finishes (not carried: the count and the dot change); and, on the phone, the two counts in the header in place of the word "Working" as the alternative to the one mark.
- **What it waits on**: one line just above the composer, whenever the chat has stopped for something other than working, saying exactly what. The amber dot (the waiting signature) in a ring, the words in `--warn` 14/500, nothing else on the line. Tapping it goes to the thing itself. The words, from the chat's real state (never guessed):
  - "Waiting for you: allow `npm test`" (a permission; the tool and its argument, mono, cut to one line); "Waiting for your answer: Which should I do first?" (a question card); "Waiting for you to approve the plan" (plan mode). Tap: scrolls to the card.
  - "Waiting for you on your PC" (a prompt in a worker PC chat that can only be answered there); "Waiting for you in the terminal" (a terminal panel prompt). Tap: the PC or the panel.
  - "Waiting for a background task: `npm run build`" (the turn parked on its own background work, the waiting state of `test-waiting-state.mjs`); "Waiting for the usage limit: resumes at 14:00" (a limit, the time mono). Tap: the task, the usage meter.
  - Several at once: the one that needs the owner first, then "and 2 more".
  - It replaces "Working" while it lasts and goes the moment the wait ends. The same words are the chat's line in the chat list, the bubble and the notification, so they agree everywhere.
- **Pull up for a side question** (`/btw`, "Ask on the side", capability `chat-aside`): on touch, at the end of the transcript, pulling up past the last message shows a hint under it: the side-chat icon in a ring that fills as you pull (`--accent`), and "Pull up for side chat" (13 `--t2`). Released past the threshold (112 px of drag, owner's try; the hint's height is unchanged), the side-question sheet opens with its field focused; released short, it springs back. Works while Claude is working, which is when it is most useful. A light haptic tick when the ring is full (Android). Only when the server answers side questions; never on desktop, where /btw and the header menu do it.
- Phone sheet ("…"): Context (the meter with its figure, "136.0k of 1M"), Agents and Background commands (each with its count, shown only when it has any), Text size, Secrets for this chat, Pin to the workbench, Full screen, Scheduled messages, Enter sends (off by default on phones), Close panel. The Context row is the context meter's home on the phone, where the composer bar has no room for it; the model pill stays in the bar and opens the model sheet. Both for the owner to confirm in phase 3.

### Terminal panel

- Header as any panel: icon, title, kind "Terminal", then pin, full screen, close ("…" and close on the phone). The output is on `--bg0` in Geist Mono 12.
- **Its own input** at the panel's foot, in the composer pattern: the field on top ("Type to this terminal"), the tools row under it. There is no shared bar under the workbench.
- **Desktop web and the PC client**: the field, the hint "Ctrl Enter sends" (two keycaps), Attach, and Send as the split button's plain half. No key tools.
- **Phones** get the key tools as well. A phone here is the web UI at phone width (the condition today's code uses: `isMobileTerm()` in `src/webapp-html.js`, 768 px wide or less) and the Android app. The foot is the same without the hint, plus:
  - **Key tools**: a keyboard button at the left of the tools row opens a tray above the field with today's seventeen keys in their three groups: Esc, Tab, Shift Tab; Ctrl C, Ctrl Z, Ctrl A, Ctrl E, Ctrl D, Ctrl L, Space; Home, End, Up, Left, Enter, Right, Down. Keys are 32 high.
  - **The hold ring**, kept from today: a long press on the terminal opens eight keys round the finger, 80 out: the arrows on the four sides, Esc, Tab, Ctrl C and Enter on the diagonals. Releasing over one sends it; releasing in the middle cancels. Slots are 48 square, radius 12, `--bg2` with `--line-2`, Geist Mono 11/500. The arrows are drawn with the icon set's arrow (turned), at the size of the keycap text they stand for: 11 in the ring, 12 in the key tray's 32-high keys; the slot under the finger takes the primary look (`--t1` fill, `--bg0` text) and grows to 1.2; the middle is a 36 dashed `--t3` circle. No accent fill.
- Attach uploads to `crundi_attachments` and Send goes to this panel's terminal, as today.

### Parked chat

- Transcript stays readable at 45% with a fade (its last 48 above the card fade to the panel, a mask on the log); no blur, no filter, nothing over it; not selectable or scrollable. In place of the composer, in the composer's column (at most 820), one `--bg2` card: hollow dot, why it closed ("Closed while idle", "Closed", "Closed when Crundi restarted") and when ("yesterday", "3 days ago"), Peek (ghost) right, then what Resume does. Short of room the when gives way before the why.
- **Token gauge**: bold mono count, "of 1M, Opus 5.5" right, 40 cells spanning the chat's context window. The window comes from the model named in the transcript's assistant records (e.g. `claude-opus-5-5`), looked up in a small table kept with the model list: 1M for current Opus, Sonnet, Haiku 5.5 and Fable, 200K for Haiku 4.5. Unknown model: one cell per 10k, no "of".
- A `--t2` tick marks 100k, where Crundi calls a chat long (`HEAVY_TOKENS` in `src/claude-ui.js`); cells past it are `--warn`. A second tick marks the point where auto-compact happens (the chat's auto-compact window, see Chat panel); phase 4 builds it. A chat is long by its size alone (over 100k): age does not make it long and the note never speaks of age (owner, 18 Dec, O2 under Decided in phase 4); the card's own "when" says how long ago it closed.
- Long: note "A long conversation. Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small." ("A long conversation" in `--warn`) and Compact and resume is primary. Otherwise Resume is primary. Actions, small shared buttons, one primary, never indigo: Resume (`play`), Compact and resume, New session (ghost, `plus`). A Claude terminal cannot compact on resume: Resume and New session, its note without the compacting sentence. A shell, or a chat with no conversation yet: Resume alone, no gauge.
- While one is under way its button shows its spinner and echo ("Resuming…", "Compacting…", "Starting…") and the others are dead; a failure brings the buttons back and the server's words in an alert line under them, with a close.
- Short panes fold the card, never cut it: under 330 high what Resume does and the note's sentences go ("A long conversation" stays); under 210 the gauge keeps its cells and loses its head, the note goes; still taller, the card scrolls.
- **Peek** lifts the transcript to full strength, selectable and scrollable, and the card gives way to one 32-high strip above the chat's own composer: hollow dot, "Closed while idle · yesterday", "Sending resumes it" `--t3`, and a ghost small Hide (`eye-off`, "Back to the parked card"). The composer is live: a send resumes the chat, then goes.
- The resume chooser (Open Chat or Open Terminal from a launcher) is the shared dialog on the desktop (560 wide) and a sheet on the phone: New session first, then "Earlier in this project", each row its title, a mono second line "1a2b3c4d · 3h ago · Opus 5.5" and the context meter with its figure right. Picking a long chat opens a step in place with the full gauge, the note, Compact and resume (primary) and Resume; Back returns to the list.

### Project icon

- Each project shows one picture wherever it appears (rail square, `crundi / Project ▾`, project lists, Cru's strands, the PC client), in this order: **the owner's own icon** if one is set; otherwise the icon **found in the project's folder** (`src/project-icon.js`); otherwise the two letters.
- Set from the project's menu (right-click or long-press on its rail square, and `Project ▾`): **Icon…** opens a small sheet: the current picture at 64 with where it comes from in `--t2` ("Your own", "Found in assets/icon_512x512.png", "Letters"); **Upload an image** (PNG, JPEG, WebP, SVG or ICO, up to 2 MB, square-cropped in the preview: drag to place, pinch or scroll to zoom); **Replace** and **Remove yours** when one is set. Remove goes back to what is found in the folder, or the letters.
- While the owner's own icon is set, the folder is not searched for that project at all; removing it searches again.
- Drawn by one component on every client (`ds-pic`, Android's `DsProjectPicture`): 16, 24, 36 or 64, radius 4, 6, 10, 16; the letters mono 500, `--t2` on `--bg2`, at 8, 10, 11 and 20.
- Kept in Crundi's own data (`project-icons/` in the data folder, the record with the project), never written into the project's folder: the project's own icon and logo files are never created, changed, moved or deleted. Removing a project removes its uploaded icon, not anything in its folder.

### Kanban, Factory

- Kanban: Add task (primary small), Trash and History (ghost), Board / List right; column name + mono count; cards with title, 4-line body, subtasks under a hairline, meta row (done count, progress line, attachments). New cards go to Backlog.
- Factory panel while no factory runs (the approved spec below does not draw this panel, so it keeps this content in the spec's look): the spec's two-line explanation, "Start a factory" as the one full-width primary; Earlier runs above Triggers as collapsible groups, as the spec orders them; a run or a trigger is the spec's list row, two lines: a status dot or an icon, the name and the mono run id over one line of how it ended, the mono date over its time and cost at the right. A run that is over has the `--t3` dot and a failed one `--bad`; green is for what is running.
- **Approved by the owner (13 Dec): `mockups/factory-redesign.html` is the spec for the Factory screens.** Unlike the older mockups it is current: where it and the lines below differ, it wins, and its new controls are part of the system:
  - Header bar per screen: breadcrumb (Factories / factory / run), Editor | Runs (count) or Live | Detail segmented, Saved time, Open all / Close all (department frames), errors and warnings as one pill, Save, Start a factory (the one primary).
  - Run header: run id and state dot, Phase n of m, elapsed against the time limit (mono), Handoffs n of max, cost, Pause, Stop.
  - Editor: an "Add to the flow" palette (Step, Decision, Branch, manager only, Join, Wait, Ask me, Note) and the Team tree by department with counts and Add a person; department frames each with an Open/Close toggle; edge labels on the line (Finish, "<Branch> back", "no, max n"); a legend card (Sends work, Returns to its manager, Finish to the parent, Round limit); zoom and fit at the bottom right.
  - Node and person side panel: Employee | Manager segmented, Department, Reports to, Persona, Model, Memory Keep | Fresh with the recommendation line, Tools as chips, Branches with their people and loop limits, "Finish goes to" (the steps after a Finish), inline warnings.
  - Run view: the same canvas live (state dots, timers, "n of m out, k unread", round chips), an "Out now" and a "Returns to read" card, the Director's chat docked right with the permission card (Allow once, Allow for this run, Deny), the question card and the "Waiting for you" line.
  - Run detail: timeline of handoffs, a department's history, run limits, cost and usage, the merge result.
  - Workbench panel (`#bench`): a running factory as a panel with Tree | Canvas, a "Waiting for you" card, Phase, Handoffs and Cost tiles, Departments and branches as a collapsible tree (including "After Finish" steps), Pause, Stop, Run detail.
    - Drawn on the real tokens and shared components in the layout preview, `/dev/style/layout#factory` (14 Dec), at 1920 and at 390; sizes as the spec has them: the waiting card's rows 48 (52 on the phone), tiles with 8 by 10 padding and a mono 13/500 figure, tree rows 44 (48 on the phone) with 16 of indent and one guide line a level, the foot's small buttons. On the phone the spec's panel is the run's name in the header, the waiting card, the tree and a dock to the Director's chat: it has no tiles, no Tree | Canvas and no Pause, Stop or Run detail, and where those live on a phone is phase 7's to settle (every client has the same features).
    - A narrow panel (the spec gives no fold; proposed in the preview for phase 7): under 564 wide Open in Factories, Pin and Full screen go into a "…"; under 504 the timer goes and the live dot stays; under 447 Tree | Canvas keeps its two icons; under 370 the run's name truncates. The run's name stays where other panels' kind goes (under 520): it says which run this is.
    - The shared components do not have every control the spec draws (a two-line row and the tree, a stat tile, a section head, a breadcrumb and others): the list, with the spec's sizes, is in `docs/build/redesign-1.md`, 6.2, for the owner to place in phase 1 or phase 7. Until then they are page-local in the preview.
  - Factory icon additions (crown, branch, join, decide, flag and the rest), drawn on the same grid and stroke as ICON_PATHS.
- **Factory mockup: `mockups/factory-redesign.html`**, states by URL hash: `#list` (factories and runs), `#editor` (the flow canvas with department frames, a node and person side panel, validation in place, the legend), `#run` (live: branches out, rounds against limits, returns to read, the Director's chat docked with permission and Ask me cards), `#detail` (timeline, history, limits, cost, merge), `#bench` and `#bench,canvas` (a running factory as a workbench panel, Tree or Canvas, beside the Director's chat and other panels). Phone states fold the canvas into a collapsible tree of departments and branches. It shows a department's Finish continuing into a Test step (the card for that) and the Panels tab still under its old name (the widgets rename card applies).
- Factory flow (editor and run view), with branches (`docs/factory-branches.md`):
  - **Director** node: the top of the factory, a crown and "Director" in `--warn`, its Finish output in `--ok`. One per factory.
  - **Manager** node: the same shape with "Manager", for a person the designer made a manager. Ordinary employees keep the employee node.
  - **Department frame**: created when someone is made a manager. A rounded frame (radius 16, 1.5 px dashed `--accent` at 50%, fill `--accent` at 5%) around the manager and its branches, titled with the department's name (13/600 `--accent` text) and one muted line under it. The Director's department is the whole factory: the same frame in `--warn` at 45%. Frames nest.
  - **Returns** from a department's branches are drawn inside its frame back to its manager, in `--accent`, labelled "<Branch> back"; never routed round the canvas. Only the manager's Finish leaves its frame.
  - **Run view**: each branch shows out or back, its round and its current step; a manager shows which of its branches are out.

### Widgets

| Slot | Frame | Header | Size |
| --- | --- | --- | --- |
| `chip` | Top-bar button, 28, radius 8, hairline; left of the usage meters | dot, label `--t3`, value mono `--t1`, optional 44×14 spark | up to 260 (phone: rows in the Panels sheet, face max 200) |
| `dock` | `--bg2` card, radius 12, inset 8, above the chat's messages | grid icon, title, mono meta, "…" (move), close | content up to ~45% of the panel |
| `inline` | `--bg2` card in the transcript, max 460 | as dock, "Open as a pane" instead of close | content |
| `cell` | A normal panel; kind "Widget" | refresh, pin, close | resizable |
| `tab` | Full size in Panels on `--bg0` | the Panels tab's header | whole area |

Kit and guide changes (`src/widget-runtime/kit.css`, `GUIDE.md`, the crundi-widgets skill): new tokens with the **old names kept as aliases** so existing widgets keep working; `c-h` sentence case 12/400 `--t3`; `c-title` 15/500; Geist served from Crundi; `c-card` on `--bg2` + `--line`, radius 12; `c-btn primary` off-white; `c-dot pulse` only for live things; neutral `c-progress` / `c-chip-meter` unless the value is a status; the guide's semantic line and slot list updated to this table.

## Writing

Sentence case, no trailing periods on labels or on any single line (a menu's one-line description, a menu item's, a closing note); only text of two sentences or more keeps its full stops. No exclamation marks, emoji or hype. Buttons say what they do and results echo them ("Compact and resume" → "Compacting…"). States say what and when ("Closed while idle, 3 days ago"). Warnings say why and what to do. Unavailable options say why. Counts are bare mono numbers ("Trash 12"). Tokens one decimal + k (272.2k); percentages whole; timers mono (0:42); 24-hour times. Errors say what failed and the next step, without apology. Cru's spoken voice is the one place with personality.

## Accessibility and checklist

Contrast: `--t1` on `--bg0` 15.7:1; `--t2` on `--bg1` 7.3:1; `--accent` on `--bg1` 6.3:1; `--warn` on `--bg2` 7.5:1; `--t3` on `--bg1` 3.6:1 (meta only). 2 px `--accent` focus ring via `:focus-visible`. Never colour alone. Every icon button has `title` and `aria-label`; toggles report state; menus use menu roles. Esc closes the top layer; Ctrl K jumps. Reduced motion stops loops and rises. Phone targets ≥ 44. Cru's state word and a chat's timer are `aria-live="polite"`.

Before a screen ships, on every client (web, compact chat page, Android, PC client): the same features, layout, controls, wording and states on every client, compared side by side at desktop and phone width (mockups are a visual reference only; no existing feature is ever discontinued, even when neither a mockup nor this document shows it: it is kept and styled to this system; this document wins where an older mockup differs; a mockup the owner approved as a spec, listed here as such, counts as part of this document); nothing drawn while idle (a firm rule, held in code review, not tested) and the rest of performance kept in mind (animations capped and paused off screen, long lists virtualised). Then: 4 px grid; only ramp colours on chrome; one primary; one icon set; sentence case; mono tabular figures; nested radii; works at 390 wide with a home in the "…" sheet; works on the compact chat page, Android and the native client; side panels side by side; focus ring and reduced motion.

## Tokens and migration

```css
:root {
  --bg0: #0e0f11;  --bg1: #141518;  --bg2: #1a1b1f;  --bg3: #212226;
  --line: rgba(230,232,238,.07);  --line-2: rgba(230,232,238,.12);
  --t1: #e7e8eb;  --t2: #a2a4ac;  --t3: #6b6e77;
  --accent: #8b8ef5;
  --ok: #5fb98a;  --warn: #d6a24a;  --bad: #d0736c;
  --ok-dim: rgba(95,185,138,.14);  --warn-dim: rgba(214,162,74,.14);  --bad-dim: rgba(208,115,108,.14);
  --brand-1: #818cf8;  --brand-2: #4f46e5;  --brand-warm: #fbbf24;      /* the mark only */
  --cru-listen: #38bdf8;  --cru-think: #c084fc;  --cru-speak: #10b981; /* Cru's field and the mark; --cru-listen also the plan pill's planning dot (the old --sky's one other use) */
  --r-ctl: 8px;  --r-card: 12px;  --r-panel: 12px;  --r-sheet: 16px;
  --shadow-float: 0 12px 32px rgba(0,0,0,.45);  --scrim: rgba(0,0,0,.55);
  --sans: "Geist", ui-sans-serif, system-ui, sans-serif;
  --mono: "Geist Mono", ui-monospace, "Cascadia Code", monospace;
  --ease: cubic-bezier(.2,.7,.2,1);  --t-fast: 120ms;  --t-enter: 180ms;
  --s-05: 2px;  --s-1: 4px;  --s-2: 8px;  --s-3: 12px;  --s-4: 16px;  --s-5: 20px;  --s-6: 24px;  --s-8: 32px;
  --h-pill: 24px;  --h-sm: 28px;  --h-ctl: 32px;  --h-field: 40px;  --h-row: 48px;
}
```

| Current (`src/webapp-html.js`) | Becomes |
| --- | --- |
| `--bg-primary` / `--bg-secondary` / `--bg-tertiary`, `--bg-card` / `--bg-hover` | `--bg0` / `--bg1` / `--bg2` / `--bg3` (`--bg-tertiary` and `--bg-card` both become `--bg2`) |
| `--border` / `--border-subtle` | `--line-2` / `--line` |
| `--text-primary` / `-secondary` / `-muted` | `--t1` / `--t2` / `--t3` |
| `--accent` `#6366f1` | `--accent` `#8b8ef5` (no longer a fill) |
| `--accent-hover`, `--accent-dim`, `--accent-grad`, `--surface-hi` | removed, no successor. Until each phase has taken its screen's reads out they keep their old value |
| `--accent-deep`, `--amber` | `--brand-2`, `--brand-warm` (the mark only) |
| `--green`, `--yellow`, `--red` (+ `-dim`) | `--ok`, `--warn`, `--bad` (+ `--ok-dim`, `--warn-dim`, `--bad-dim`) |
| `--sky` | `--cru-listen` |
| `--radius` 10, `--radius-sm` 6 | `--r-card` 12, `--r-ctl` 8 |
| `--shadow-sm` | none: cards do not cast shadows |
| `--shadow-md`, `--shadow-lg` | `--shadow-float` |
| `--ring` | `0 0 0 2px var(--accent)`, then removed: focus is the 2 px outline |
| `--glow` | none |
| `--mono` (the Cascadia stack) | `--mono` (the Geist Mono stack) |
| `--sidebar-width`, `--topbar-height` | the shell's own sizes, in phase 2 |

Keep the old names as aliases during the move so nothing breaks mid-way; remove them once nothing reads them.

### Phase 1 to 7 migration

Two names in the block above already exist with other values (`--accent` is `#6366f1` today, `--mono` is the Cascadia stack), and pointing the old names at the new palette would repaint every screen at once. So the move is by scope, one screen at a time:

- **On `:root`** every old name keeps its old value, untouched, until phase 7. The new names that collide with nothing (`--bg0` to `--bg3`, `--line`, `--line-2`, `--t1` to `--t3`, `--ok`, `--warn`, `--bad`, their three `-dim`, `--brand-*`, `--cru-*`, `--r-*`, `--shadow-float`, `--scrim`, `--sans`, `--ease`, `--t-fast`, `--t-enter`, `--s-*`, `--h-*`) are added beside them. The same `:root` block reaches the compact chat page and the widget frame, so they get the new names too and keep the old values.
- **Inside the design-system scope** (class `ds` on the root of a restyled surface, and on every floating layer a shared component opens) `--accent` and `--mono` take their new values, and the old names become the aliases in the table above. The scope also sets Geist, 13 / 1.5 and `--t1` as the surface's text. Shared components (class prefix `ds-`) are only used inside the scope.
- **Phase 1** puts the scope on the dev-only style page and nowhere else, so no screen changes. **Phases 2 to 7** put it on each screen they restyle and remove that screen's reads of the names that have no successor (`--accent-hover`, `--accent-dim`, `--accent-grad`, `--surface-hi`, `--ring`, `--glow`). **Phase 7** moves the scope's values into `:root`, deletes the old names and the scope class.
- A guard in `npm run check` (`scripts/test-design-system.mjs`) fails if an old name's value on `:root` or the body font stack changes before phase 7.
- Android moves the same way: `DsColors`, `DsType` and `DsDimens` sit beside `CrundiColors`, `CrundiType` and `Dimens`; a restyled screen switches to them, and phase 7 removes the old objects.

The exact mechanism, every old variable's fate and the tests are in `docs/build/redesign-1.md`.

## Decided in phase 1

Where this document left something open, the build chose, on the tech lead's recommendation. Each choice is in one place in the code, so a different answer is a small change. They are also listed at the foot of `/dev/style`.

| What | Decided | Where |
| --- | --- | --- |
| Extra tokens | Spacing `--s-05` to `--s-8`, control heights `--h-pill` to `--h-row`, `--scrim`, and `--ok-dim` and `--bad-dim` at the 14% of `--warn-dim` | the first token block of `src/webapp-html.js` |
| Old names with no successor | `--accent-hover`, `--accent-dim`, `--accent-grad` and `--surface-hi` keep their old value inside the scope and each phase removes its screen's reads. `--ring` is `0 0 0 2px var(--accent)`; `--glow` and `--shadow-sm` are none; `--shadow-md` and `--shadow-lg` are `--shadow-float`. `--sidebar-width` and `--topbar-height` wait for phase 2 | the scope block of `src/design-system/ds.css` |
| Five backgrounds into four | `--bg-primary` is `--bg0`, `--bg-secondary` `--bg1`, `--bg-tertiary` and `--bg-card` `--bg2`, `--bg-hover` `--bg3` | the same scope block |
| The widget guide | The new names stay out of `widget_guide`'s token list until the kit is restyled in phase 6; the frame still gets their values | `guideTokenLines` in `src/widget-api.js` |
| Component details | Danger button: the default button with a `--bad` label, never a red fill. Primary hover `#fff`. Pressed: scale .98 on buttons, the `--bg3` fill elsewhere. Text field radius 8, composer 12, split button 8. Nested radii: a menu item is 6 (a menu is 12 with 6 padding), a sheet row is 8 (a sheet is 16 with 8), on the web and Android. Row 32 high, 28 small; on the phone 48, and a small row stays 28. A sheet rises in 180 ms. Hover styles only where there is a hover. On touch a control keeps its size and takes a hit area 44 high; sideways a narrow control reaches 8, or half the gap where controls sit closer (segmented items and tabs grow up and down only), so no area lies on a neighbour; the 24 row icon button reaches 10 (at a text field's end its area lies between the input and the field's edge), and a menu item is at least 44 high. A disabled text field or composer is at 40% once, its tools with it. A sheet's destructive row is `--bad`. A menu item under keyboard focus shows `--bg3` and the focus ring inside it. A box round a text (field, composer) is ringed only when the text has focus. A sheet row or a menu item that ends in a switch is the switch: the whole row flips it. A busy button does nothing, by mouse or keyboard | each component in `src/design-system/ds.css` |
| Focus ring | It stays `--accent`: 2 px, 2 px away, on keyboard focus only. The one place indigo shows on chrome. The owner asked why it has colour; unchanged unless he says otherwise | the `:focus-visible` rules in `src/design-system/ds.css` |
| Icon sizes | 14 in buttons and icon buttons, 15 in tabs, 13 in rows and in the 24 row icon button, 18 in sheet rows, as the Components table and the mockup have them (the Foundations sentence said 16 for both and is corrected) | each component in `src/design-system/ds.css` |
| The off switch (Director, 13 Dec) | Off, the `--bg3` track gains a 1 px `--line-2` edge and the knob is `--t3`; on is unchanged (`--t1` track, `--bg0` knob). The same for the switch drawn inside a sheet row or a menu item, and on Android. This document and the mockup drew a `--bg0` knob on a bare `--bg3` track, which is too faint for a control on `--bg2` and vanishes on a hovered row. The Director's reading of a gap, for the owner to overrule when he tries it | `.ds-switch` in `src/design-system/ds.css` |
| Permission modes (owner, 13 Dec) | The menu shows six modes: Claude Code's five in its words (Manual, Accept edits, Plan, Auto, Bypass checks) and "Don't ask", which today's app has on the web and on Android. It was missing from the first decision and stays by the owner's rule that an existing feature stays even where no design shows it; it sits fifth, before the separator and Bypass checks, with keycaps 1 to 6. Bypass checks can be chosen in a running chat where the server allows it, and is greyed with the reason where it cannot. Who is offered Bypass checks: every chat, the owner's, collaborators' and factory employees' (owner, 15 Dec; Chat panel, Launch and default) | Chat panel, above. Phase 3 builds it; phase 1 only shows it as sample content on `/dev/style`: the menu with Bypass checks available, and a second one with it greyed |
| Short pill label, idle placeholder (for the owner to confirm in phase 3) | The permission pill reads "Manual"; in a panel under 520 wide and on the phone it takes its short label, "Ask". An idle chat's composer says "Message Claude", on the web and on Android. Both are phase 1's wording on its samples, not the owner's yet | Chat panel, above; the samples on `/dev/style` and `/dev/style/layout`, and Android's `ds-fields` and `ds-pills-tabs` pictures |
| Panel folds, phone homes (Director, 13 Dec; for the owner to confirm in phase 3) | A panel under 520 wide folds its kind, the context meter and the send-key hint, and the pill takes its short label: the mockup's fold, kept. On the phone the model pill stays in the composer bar and opens the model sheet; the context meter is a row with its figure in the panel's sheet; the composer bar folds by the composer's own width, with numbers that hold for the widest model name with Stop showing (under 588 the send-key hint; under 367 the model's family alone; under 345 the permission pill's icon alone; under 318 no chevron on the model pill; then an ellipsis), so Voice, Stop and Send never move. The two usage meters are one target | Panels, Phone and Chat panel, above; drawn on `/dev/style/layout` (`#wide`, `#sheet`) |
| Sheet drag (Director, 13 Dec) | A sheet drags to close on the web as on Android, with the same numbers: 80 down or thrown down closes, and the sheet then carries on down and off in 120 ms before it is hidden; thrown back up, or less, returns in 120 ms; neither motion under reduced motion | `app/vendor/crundi-ds.js`; `DsBottomSheet` in `android/.../ui/ds/DsSheet.kt` |
| A pull that starts in scrolled rows (Director, 13 Dec; for the owner to confirm when he tries it) | The one difference between the two sheets, left as it is: on the web a pull must start with the rows at their top, so a pull that begins in scrolled rows scrolls them back to the top and stops, and a second pull moves the sheet. On Android the same pull carries on into the sheet once the rows are at their top. The web's is what a browser's own scrolling gives; making them one is a small change on either side | the Bottom sheet row of Components, above; `dragMove` in `app/vendor/crundi-ds.js`; `onPostScroll` in `DsSheet.kt` |
| All sixteen components on Android (Q6) | Android has every shared component of the Components table as a Compose component, not only those the first phases need, with the same values and a picture of each | `android/app/src/main/java/mv/obitech/crundi/ui/ds/`; `docs/build/redesign-1.md`, section 8.3 |
| The compact chat page carries the whole stylesheet (Director) | From this phase on `/chat/<id>` includes the design system's stylesheet whole, though nothing on it uses the scope yet, so phase 3 finds one copy in place. Before compression the page goes from about 16 KB to about 52 KB at the end of phase 1 (15.8 KB to 46.9 KB when the Director chose it, before the full review's additions). Rounded on purpose: the stylesheet grows with every phase, and no test holds the figure | `getChatPageHtml` in `src/chat-page.js` (`dsCss`) |
| Model menu (owner, 13 Dec) | After Claude's own Model sheet: the plan's models with their descriptions in Claude's order and words (Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5), then an Effort row (low, medium, high, xhigh, max), then an Ultracode row with a switch. A menu on desktop, a sheet on the phone, in this system's look. Changes apply per turn ("From the next turn" while the chat works), and the menu states the cost of a model change before it is made (one `--t2` line with the tokens to re-read). Open: whether effort and Ultracode can change in a running session, what they do to the cache, and the pill's text | Chat panel, above. Phase 3 builds it and wires the phone's sheet. Phase 1 shows it as samples: the menu on `/dev/style`, whose live example is the desktop menu at any width (on a phone too), and the phone's sheet drawn on `/dev/style/layout` (`#model`). That drawing needs three parts the shared sheet does not have yet (a row with a description and a tick, a separator, a closing note; the menu has all three): they are page helpers in phase 1, and phase 3 adds them to the shared sheet on the web and on Android |
| Auto-compact (owner, 13 Dec) | The owner sets the auto-compact window (Auto, or 100k to 1M tokens); in a running chat it changes at once, as `/autocompact` does. The token gauge and the composer's context meter mark the point with a tick. Proposed, to confirm when built: a default in Settings and a fourth row in the model menu | Chat panel and Parked chat, above. Phase 3 builds the menu, phase 4 the gauge. The tick is drawn on the context meter of `/dev/style/layout` (the composer bar at `#wide`, the Context row at `#sheet`): a sample window of 400k on a 1M model, the chat at 136.0k |
| Agents and background commands (owner, 13 Dec; a proposal for him to confirm, built in phase 3) | The chat keeps its indication of agents and background commands. Today's two count badges over the conversation become two icon buttons with a count in the chat panel's header, before Secrets, each hidden at 0, with the live green dot by the count while any is running, and each opening a list in two-line rows: status (live green running, grey finished, red failed), name over what it is doing, running time, Dismiss; a row opens the transcript or the output; "Dismiss all"; put away five minutes after it ends, as today. On the phone the "…" carries one mark (live green while any runs, grey when all listed have finished) and the panel's sheet has the two rows. "Waiting for a background task" stays the job of the "What it waits on" line. With two more tools the header folds by the panel's width (Panels, above) | Chat panel and Panels, above; today's behaviour in `app/vendor/claude-chat.js` and `src/claude-ui.js` (`scripts/test-agent-dismiss.mjs`); drawn on `/dev/style/layout` (every state of the working chat, the list at `#agents`, the rows at `#sheet`) |
| Question card note, terminal input (owner, 13 Dec) | The question card keeps today's note with a choice. A terminal panel has its own input: field, attach and Send on the desktop; phones add the key tools tray and the hold ring | Chat panel and Terminal panel, above; drawn on `/dev/style/layout` (`#waiting`, `#terminal`, `#terminal,ring`) |

## Decided in phase 2

14 Dec. The phase 2 build spec (`docs/build/redesign-2.md`, section 0) asked 24 questions. The owner answered "all as recommended" for Q1 to Q12 and Q19 to Q22. The Director took Q13 to Q18, Q23 and Q24 as recommended. Each answer is written in full in that section; in short:

| What | Decided |
| --- | --- |
| Phone breakpoint (Q1) | 640 for the shell on every client: `(max-width: 640px)` on the web, a window under 641 dp on Android. The key tools and the hold ring follow the device: width 640 or less, or a coarse pointer, and always on Android. The 768 rules inside tabs stay until the phase that restyles that screen |
| Phone workbench (Q2) | One panel at a time (Columns), driven by the open-panels strip. A column with a split shows both of its panels. Stack ("All stacked") is the other choice, in the Workbench's own sheet, on the web and Android |
| Project list (Q3) | The 56 rail is the default. A foot button widens it to a 240 list with the name, services heartbeat, schedule mark and factory mark, remembered per device. Remove project moves to the project menu. The phone's project sheet always shows the full rows |
| Project dots (Q4) | Needs input and waiting `--warn`; working `--ok` live; running and idle `--ok`, still; parked hollow; none, no dot. The same on panel headers, strip chips and Android |
| Jump search (Q5) | Ctrl K finds open panels, chats of every project, this project's Kanban cards, projects and tabs. On the phone it is the More sheet's first row, "Jump to…" |
| The mark and Mini (Q6) | The mark is Cru's button now and the mic button goes; the sky dot shows unheard reports, with the count in the tooltip and label. Mini stays until phase 5 |
| Usage freshness (Q7) | No "updated" badge. The sample's time is in the hover sentence and the meters sheet, never ticking; a stale sample shows "last known" (desktop) or a `--t3` dot (phone) |
| Telegram (Q8) | A `--warn` "Telegram offline" pill only while the bot is configured and offline. The connection dot's popover or sheet gives the server and Telegram state, on the web and Android |
| One-client features (Q9) | Each goes to every client. Exceptions, written down as "cannot": Connect to another server (Android only) and the Browser pane (Android only; the web has the drawer) |
| Collaborator on Android (Q10) | Not built: Android has no collaborator sign-in |
| Panel header extras (Q11) | Every panel has a "…" before Pin for split, move, rename, Let Claude name it, bubble and Bring changes back. Order: per-panel buttons, "…", pin, full screen, close. Under the fold width the rest joins the "…"; close never folds |
| Header timer (Q12) | The dot and word in phase 2; the timer in phase 3 |
| Chat header folds (Q13) | Built now with the numbers in Panels, above |
| Where `ds` goes (Q14) | The shell's own surfaces only, never on `#app`, a tab's panel or a panel's body |
| Shell CSS (Q15) | `src/design-system/shell.css`, classes `shl-` |
| Icon upload (Q16 to Q18) | Raw bytes to `PUT /api/project-icon/own`. The crop uploads a square PNG of up to 512, or the original when untouched and already square. An SVG with scripts is refused; uploaded SVGs are served sandboxed |
| Compact chat page (Q19, Q20) | Shows the project icon, no Icon… sheet. One "…" sheet list for the web page and Android's bubble, each row shown where it applies |
| What's new (Q21) | Steps for the jump search, your own icon, and the meters and shell together; the version folder is the owner's |
| Android tablet (Q22) | 641 dp and up gets the desktop shell |
| Widget chips (Q23) | Under 1180 at most two show and the rest fold into "Widgets n"; under 900 all fold into it. On the phone they are rows in the More sheet |
| Launcher loops (Q24) | Stopped; the launcher takes the shared button look, with today's layout and words |
| Panel fold container (as built) | The header (`ds-ph`) is the container, never the panel cell; every fold number is a panel width, written `(max-width: P − 19px)` (Panels, above) |
| Header background (as built) | None of its own: the panel's, `--bg1` framed, `--bg0` on the phone and in full screen |
| Meters, as built | Phone segments 5 high; half-up rounding everywhere; coloured above the tick, "ahead" from a rounded 1; a passed reset is not known; `<1m` in the last minute; no sample shows no percentage; the sentence's wording and the stale dot as in Usage pacing, above; pressed and open stay on `--bg2`, pressed scaling to .98 and open with an inset `--line-2` ring, so neither reads as hover |
| Rail dot ring (as built) | The rail's `--bg1`, so no dark halo sits round the dot |
| Project picture letters (as built) | 8, 10, 11, 20 at 16, 24, 36, 64 |
| Jump list on the phone (as built) | The whole screen, square at the top, Back before the field, no Esc keycap |
| Plan pill (as built) | Today's four states kept: "Planning" (sky dot, `--cru-listen`, not a control) and "Plan" with a `--warn`, `--ok` or `--t3` dot, a button that opens the plan; the colour moves from today's outline to the dot |
| Hidden means hidden (as built) | One rule, last in `ds.css`, makes the `hidden` attribute hide any element with a `ds-` class, whatever display the component gives it |
| Scope on the launcher and the empty leaf (Director, F199) | The `ds` scope also sits on the launcher (`.term-launch`) and the empty leaf (`.mosaic-empty`), inside a panel's body: this phase restyles both (3.12, Q24). Every other panel body stays outside the scope until its phase (Q14) |
| Stale on the desktop (Director, F221, F330) | At every desktop width (641 and up) a stale sample says "last known" in words after the meters, the stacked pair included; only the phone (640 or less) shows the 6 dot instead. If even the words cannot fit, they are the top bar's last fold (after the connection's word and the Telegram pill) and the dot shows |
| Icon… before capabilities are known (Director, F182) | On both clients Icon… is unavailable, saying why, until the server's capabilities are known; then it is offered when `project-icon-own` is listed |
| Reset times (Director, F162) | One format on both clients: "Resets in 4h 8m, Sat 14:00", the day and a 24-hour time, the figures in mono and the words in Geist |
| The old sidebar choice (Director, F225) | Carried over: someone who kept the old sidebar's names showing gets the expanded list; everyone else the rail (Q3's default) |
| The web's sleeping Mini (Director, F220) | Its "z" plays a fixed number of times and then stops, so nothing loops on a still screen; Mini goes in phase 5 |
| Mini's endless scenes (Director, F278, F291) | The scenes that would last as long as their reason (waiting on a queued message, sitting on a suggestion, pressing a compact chat's button) play six rounds, then settle a pose and doze: no frame is drawn until something new happens (another message, the scene over, a newer scene). Its finite walks in and out are accepted until phase 5, when Mini goes |
| Usage chart ticks (Director, F300) | On both clients the day ticks sit on local midnights whose day number (local days since the epoch) is a multiple of the step, the step being ceil(48 / px per day): every day, every other day, or fewer on a narrow Month, and the same days at every redraw. A span of a day or less is cut in quarters |
| Two removals (owner's, F231) | No 5-hour reset in the top bar (the spec's: only the week shows its reset; the 5 hours' is in its sentence and the meters sheet), and no key tools on the desktop (the owner's decision of 13 Dec: the tray and hold ring are for phones and touch tablets) |
| Focus when a layer opens (UAT, F165) | From the keyboard the first item takes focus with its ring; by a pointer or a tap the menu or sheet holds focus itself, with no ring, so nothing looks chosen. The same rule for Android (no focus indication after a touch) |
| Shared component fixes (UAT round 1) | Letters tiles have a 1 px `--line` edge (F174); jump rows 44 on the phone (F156); jump items carry a project picture (F155); a submenu chevron centred on its row (F166); the jump list's Esc works wherever focus is inside it (F194); key tray groups 12 apart across and down (F175); a menu can open beside its source (F167) |
| Style page (D4) | `/dev/style` shows every shell component in each state at desktop and phone width; its meters are drawn by `CrundiDS.meters` itself, run on the server at a fixed time |

## Decided in phase 3

16 and 17 Dec. The phase 3 build spec (`docs/build/redesign-3.md`, section 0) asked nine questions of the owner (O1 to O9) and the Director answered twenty-four of his own (D1 to D24). The owner took O1 to O9 as recommended; the Director took D1 to D24 as recommended. Each is written in full in that section; in short, then the rulings of UAT round 1 and the numbers as built.

| What | Decided |
| --- | --- |
| Short pill labels (O1) | Under a panel of 520 and on the phone: Manual reads "Ask", Accept edits "Edits", Bypass checks "Bypass"; Plan, Auto and Don't ask keep their names. Under a composer of 345 the pill is its icon alone |
| Placeholder (O2) | "Message Claude" on every client; while working "Queue a message, it goes in after this step" |
| Agents and background commands (O3) | As proposed: the `network` icon for Agents; Agents first, then Background commands; no Close button in the list; no pulse when one starts or ends; on the phone one mark on the "…" (live green while any runs, grey when all listed have finished) |
| Phone Context row and model sheet (O4) | The model pill stays in the composer bar and opens the model sheet; the context meter is the panel sheet's first row, "136.0k of 1M" |
| Auto-compact (O5) | As built in phase 3: a default in Settings › Chats (Auto unless set) and a fourth row of the model menu per chat, taking effect when the chat next starts ("From the next start"), Crundi never sending `/autocompact`. **Replaced in phase 4 (owner, 18 Dec)**: see "Decided in phase 4" |
| Model pill (O6) | The model's name alone ("Opus 5.5"; "Opus" in a narrow bar); effort and Ultracode in the menu's "Now:" line and the pill's tooltip |
| Bypass in a collaborator's chat (O7) | Every chat has the flag; only the owner switches a collaborator's chat into Bypass checks. In the collaborator's own menu the item stays, greyed: "Only the owner can turn this on" |
| Chat icon colours (O8) | No colour choice: the icon in the text's own colour, so green, amber and red keep their meaning |
| Voice recorder (O9) | Both: today's sending stays, and the recorder gains Done (stop listening, the words left in the field) beside Cancel |
| Chat CSS and regions (D1, D2) | The chat's CSS lives in `src/design-system/chat-log.css`, `chat-composer.css` and `chat-agents.css` (`CHAT_CSS`), classes `cc-`. `claude-chat.js` is in marked regions K, T, C and A, held in order by `scripts/test-chat-regions.mjs` |
| Icons in vendor scripts (D3) | `/vendor/crundi-icons.js` sets `window.CRUNDI_ICONS` from the page's set; `CrundiDS.ic(name, cls)` draws them. No inline SVG or Unicode mark in the chat body |
| Scope (D4) | `.cc-root` carries `ds` on the workbench, the parked peek and the compact page |
| Models (D5) | From Claude Code's `initialize` answer, entries without `overflow`, `default` left out; a fallback table of the same four before any chat has started |
| Default permission mode (D6) | Stored on the server (`/api/chat-defaults`) and applied when a create has none; not set, Claude Code's own `permissions.defaultMode` |
| Where the flag cannot be given (D7) | The chat starts without it and Bypass checks is greyed: "Claude Code refuses it while Crundi runs as root"; on an older server "This server cannot switch to it in a running chat" |
| Send later (D8) | One menu: In 1 hour, Tonight (22:00), Tomorrow morning (09:00), Pick a date and time…, a separator, When this turn ends, When the usage limit resets |
| Scheduled messages (D9) | This chat's waiting messages as dashed rows above the field (three, then "and 2 more"); the project's list from "Scheduled messages" in the "…" menu and sheet |
| Session id and cost (D10) | The desktop "…" menu's first row: "Session 1a2b3c4d · $0.4210", which copies the id ("Session id copied"). In a sheet it is the row "Copy session id" (see Phone sheet rows, below). The cost follows each turn's result |
| Queue (D11) | While the chat works Send's main half shows `layers`, title "Queue: it goes in after this step" |
| Effort's words (D12) | Low, Medium, High, Extra high, Max |
| Auto-compact sizes (D13) | Auto, 200k, 300k, 400k, 600k, 800k, 1M, only those not over the model's window |
| What it waits on (D14) | Worked out once on the server (`waitingOn`: kind, words, target, more), so the wait line, the header's tooltip, the strip chip's tooltip, the bubble and the notification say the same words |
| Header timer (D15) | "Working 0:42" (mono figures, `--t2`) from the server's `workingSince`, one shared 1 s timer that runs only while a shown panel's chat works. It stays: no timer only while the chat waits (UAT round 1) |
| Streaming (D16) | Still: no blinking cursor, no shimmer; a live thinking block has the spinner |
| Day markers (D17) | Before each local day's first message: "Today", "Yesterday", a weekday within six days, else "Mon 14 Dec" (with the year when not this year). Mono 11/500 `--t3`, 12 above and below. None in history without `at` |
| Jump button (D18) | Its nudge plays three times, then it is still; the dot stays |
| Upload errors (D19) | One table on both clients. Whenever the server answered, the words say the server refused it (with the status when known); "cannot be reached" only when no answer came (UAT round 1) |
| Effort and the cache (D20) | Effort is per turn and keeps the cache; when Claude Code says otherwise, the menu says a change re-reads the conversation. Ultracode's closing line follows what was measured |
| Pull up (D21) | On touch at any width, tablets too; never with a mouse |
| Edit diff (D22) | A real line diff of the old against the new text (capped at 400 lines), the path as its head and "+n −m" as the tool row's result |
| PC bar (D23) | On both clients: the PC in the header's kind ("On Studio PC"), the branch in the sheet's info row, Bring changes back in the "…" list |
| Native (D24) | Out of this phase; the PC client's half of the live race is in phase 8's notes |
| The header's word (UAT round 1) | While the chat waits on the owner (a wait of kind permission, question, plan, homepool or pc) the word is **"Needs input"**; while it waits on a background task or the usage limit (task, limit) it is **"Waiting"**. Both have the `--warn` dot and no timer, and the wait's words (with "and 2 more") are the state's tooltip. The same on the workbench header, the compact page's header, the phone's strip chip (its tooltip: the title, then the words) and Android (`ChatWaitingOn.onYou`) |
| Centred chat in a wide panel (UAT round 1, F26) | The transcript, the wait line and the composer centre in a column of at most 820 in any panel wider than that, as in full screen |
| Phone sheet rows (UAT round 1) | One order on the workbench sheet, the compact page and Android's bubble (3.8 of the spec). Context has the `layers` icon everywhere and opens nothing. Enter sends has one description on every client, "When off, Enter makes a new line", which is true on a phone too (it names no Shift key). The D10 row in a sheet is "Copy session id": `copy` icon, the id mono on the right, the cost as its second line ("$0.4210 so far", the figure mono) |
| A row's second line | A sheet row or menu item may carry a one-line description under its title: in a sheet `ds-sheet__t` holds the title and `ds-sheet__sub` (12/1.45 `--t2`; `--t3` when unavailable) |
| Sheet head (UAT round 1) | Padding 12/12/4: the sheet's title and its one-line description stand 12 in from each side, with 4 between them, so they read as one group as in a menu. A popover that becomes a sheet on the phone (`ds-pop--sheet`) is the full width of the screen |
| Settings › Chats (UAT round 1) | Two rows, as on Android: "Permission mode for new chats" and "Auto-compact for new chats", each with its explanation under the title and the value on the right, opening the choice (a menu on the desktop, a sheet on the phone, ticked on the current one). Unavailable: "This server does not support it" (no `chat-defaults`), "Only the owner can set this". A failed load says "Could not load it" with Retry; "not supported" only on a 404 or 405 |
| Unavailable, never missing | A menu row the server cannot do stays in the menu, greyed, saying why: Icon… on a server without `chat-icons` reads "This server does not support it" |
| A layer and a tab change | Switching tabs closes an open menu or popover |
| Panel header folds (as built) | Container `ds-ph`, written `(max-width: P − 19px)`: under a panel of 591 the Aa, Pin and Full screen join the "…" (572); under 531 the kind goes (512); under 496 the state's word goes, the dot and the timer stay (477); under 439 Secrets joins the "…" (420); under 396 the title takes its ellipsis (377) |
| Composer bar folds (as built) | Container `cc-bar` on `.ds-composer`, which measures its content box (8 + 8 padding, 1 + 1 border), so a fold under a composer of C is written `(max-width: C − 19px)`: under 588 the send-key hint (569); under 502 the context meter (483). When the meter has folded, the panel's "…" menu gains the Context row, as the phone's sheet has it |
| Mode rows (owner's try, issue 2) | Each permission mode row carries its mode's icon at the start, as the pill does; the tick sits on the trailing edge; "Use as default for new chats" has the `star` icon on every client (not `pin`, which already means a pinned pane). This reverses UAT round 1's F4 and F76 (no icons, tick leading). Web, the compact page and Android |
| Phone strip (owner's try, issue 5; owner, 17 Dec) | Under 641 a panel alone on screen has no header row: in One at a time the only panel of its column, in All stacked the only panel of the stack (as Android's `Mosaic.phoneAlone`). Whenever two or more panels are on screen at once, they keep their header rows and every chip stays plain (icon, dot, title), so nothing is drawn twice: a stack of several, and a column of One at a time split top and bottom. When the shown panel is alone, its chip carries that panel's "…" (the same menu or sheet the header's opens) and its close (the same close: a chat or terminal asks "Sure?" on the chip for 3 s); an empty pane's chip carries Remove pane. Other chips stay icon, dot and title. That chip also says what the header said: the "You named this" pencil after the title when the person named the panel; "Needs input" or "Waiting" in place of the title while the panel waits, in the title's own style (13, `--t1` on the shown chip; UAT ruling (b)), the pencil going with the title; a working panel's timer (D15) after the title. In both layouts: a finger no longer swipes between panels, a chip switches (or scrolls the stack to its panel), and a touch in a panel makes it the shown one. A long press on a chip lifts it to reorder (the order kept as Move left and right keep it): let go, it takes the place of the panel it lands on and the panels between shift one place towards where it was; a pinned pane keeps its panel and is stepped over, and only dragging a pinned pane, or dropping onto one, is refused, with "A pinned pane stays where it is. Unpin it to move it." (UAT ruling (d), as Android's `Mosaic.moveInOrder`); anything dragged (a chip, a file, a card, a reference) and held over another chip for 600 ms shows that panel, and the drag goes on through the switch: what is held stays under the finger and drops into the panel now shown (a chat's composer takes it), whether it came from another panel or from outside the page; dropped on a parked pane, which runs nothing, it is not sent anywhere and says "Resume this pane first, then drop it in" (owner's try, issue 13); while a drag lasts the strip scrolls near its ends (40 from each), and only then. A chip scrolled into view (the shown one, a new panel, an armed close) keeps the strip's 12 at either end. A panel in full screen keeps its header (the way back), as does one being renamed. Desktop and tablet panels keep their headers; the compact page keeps its own header. Web and Android |
| Over the transcript's foot (owner's try, issue 11, reopened; owner, 17 Dec) | The recap card, the goal card and the suggestion row overlay the bottom of the transcript: they sit in one band (`.cc-over` on the web) laid over the log in the composer's column, and the log runs on to the composer behind and beside them. The band has no fill; only each card or chip has its own (the suggestion chip `--bg2` and a hairline). The log's bottom padding grows by the band's height (`--cc-over-h`, measured as it changes), so the last message can scroll clear of the band; the jump button sits above the band and the pull hint slides out from behind it. The wait line ("Waiting for you: …") is not in the band: it has no fill, so it stays in flow as the composer's top line. The composer's own rows (the queue, scheduled messages, the voice line, uploads, the alert line) stay in the composer. The order is unchanged: recap, goal, suggestion, wait line, field. The same on the web, the compact page and Android |
| Pull distance (owner's try, issue 8) | A pull up opens past 112 px of drag (was about 72), for the chat's side question and for a terminal's pull up wherever one exists; the open height does not change. The web terminal has no pull up today, so only the chat's changes there |
| Fable first (owner's try, issue 12) | Fable is the first choice in the model menu and sheet on every client, whichever model is the default or the one selected; the tick and the default mark stay on their own rows, only the order is fixed |
| Pull hint (owner's try, issue 1) | The pull hint slides out from behind the composer as on Android, never drawn over it, and moves with the finger without jumping |
| Phone backgrounds (owner's try, issue 9) | The phone's chat screen (the transcript and around the composer) and the terminal screen (its output and its input) are on `--bg0`, code blocks on `--bg1`, on every client; the web is the reference |
| Code block Copy (owner's try, issue 14; UAT round 6) | A chat code block's Copy sits in its top right corner, 6 in: a 24 icon button on `--bg2` with a `--line-2` hairline, a tick for 1.5 s once copied. On touch (no hover) every block shows it at rest, on the web, the compact page and Android alike; with a pointer the web shows it while the block is hovered. A long press on a block still opens the small menu with Copy code. A block with no language has no header band |

## Decided in phase 4

18 Dec, the owner's answers to the phase 4 run's two questions (relayed by its Director), written before the build; the build spec is `docs/build/redesign-4.md`, which lists the questions still open.

| What | Decided |
| --- | --- |
| Auto-compact is Claude Code's setting (replaces O5) | Crundi launches no chat or Claude terminal with `--autocompact` (new, resumed, Compact and resume, brought back after a restart). The window is Claude-managed: Crundi shows the value Claude uses for the chat (`get_context_usage`: its window, where it comes from, the compaction point) and changes it only through `/autocompact`, which applies at once in the running chat and saves the size into Claude Code's user settings for that model (`modelSettings.<model>.autoCompactWindow` in `~/.claude/settings.json`), so other chats and terminals of that model take it. The model menu's fourth row sends it on a pick and says so ("Claude Code's setting for every Opus 5.5 chat"). Factory employees get a per-employee setting in phase 7, which will use the flag |
| Settings › Chats, auto-compact | The row stays and shows Claude Code's own saved window per model (the model's `modelSettings` entry, then the top-level `autoCompactWindow`, Auto when none), for the plan's models; changing one writes what `/autocompact` writes for that model, safely (read, merge, atomic write, every other key kept). Owner only; named in CAPABILITIES; an older server keeps phase 3's row |
| Placement | As built in phase 3: the default in Settings › Chats, the fourth row of the model menu per chat, and the tick on the context meter and on the parked card's token gauge. No Auto-compact row on the parked card |
| The gauge's two ticks (O1) | Both 2 × 14, centred on the 10-high cells, at their exact share of the window: 100k in `--t2`, the auto-compact point in `--t1`. Told apart by the gauge's tooltip and label ("Long from 100k. Auto-compact at 367k"); no legend |
| Long is size only (O2) | A parked chat is long only by its tokens (over 100k, `HEAVY_TOKENS`); age neither makes it long nor makes Compact and resume the primary, and the note has the one wording. Replaces the 24 h age rule written in Parked chat before phase 4. The card's "Closed while idle · 3 days ago" stays: it says when, not why |
| Chooser rows (O3) | The context meter (`ds-ctx`, 40 × 4, `--warn` past 100k, the auto-compact tick) with its figure, right on the row; the full gauge only on the long step |
| The card in the composer's place (O4) | On every client, the workbench pane, the compact chat page and Android's chat screen and bubble; the send that wakes an asleep chat moves into Peek |
| One wording (O5) | The hollow dot and why it closed ("Closed while idle", "Closed", "Closed when Crundi restarted"); coming back, the pressed button's echo "Resuming…", "Compacting…", "Starting…". "Asleep" and "Waking…" go |
| Settings › Chats (O6) | One row "Auto-compact", "Claude Code's setting for each model. Every chat and terminal of that model uses it.", value "Auto" or "Set for 2 models" ("Loading…" while it loads). It opens a menu (desktop) or sheet (phone) "Auto-compact", "Claude Code's setting for each model": the plan's models in the model menu's order, each its value and a chevron opening its sizes in place under "Claude Code's setting for every Opus 5.5 chat" (first the back row "‹ Auto-compact", then Auto, then the sizes up to the model's window, its own size inserted in order, the current one ticked); the list reloads when the server says it changed (the `claude-autocompact` event); closing line "Saved in Claude Code's settings on the server. A running chat takes a change from its model menu at once." A pick saves at once (toast "Opus 5.5: auto-compact at 400k"); refusals in an alert line under the group. Unavailable, saying why: for a collaborator ("Only the owner can set this"), with `CLAUDE_CODE_AUTO_COMPACT_WINDOW` set on the server, with Claude Code's settings file not valid JSON ("Claude Code's settings file is not valid JSON. Fix it on the server first.", that line alone, no "Could not load it" beside it); a failed read says "Could not load it" with Retry. A server without the capability, or whose route answers 404, keeps phase 3's row |
| Peek's strip (O7) | 32 high above the chat's composer in the card's column: hollow dot, why · when, "Sending resumes it" `--t3`, Hide (ghost small, `eye-off`) right. Peek and Hide move focus to the composer and back to Peek |
| Shared builders (D1) | `CrundiDS.gaugeModel`, `gauge`, `parkedModel`, `parkedCard`, `peekStrip` on the web (the workbench and the compact page), `DsTokenGauge`, `DsParkedCard`, `ParkedCardModel` on Android, held equal by `scripts/fixtures/token-gauge.json` and `parked-card.json` (copies under Android's test resources) |
| Mini's hooks (D9) | Until phase 5 the card keeps Mini's hook classes: its root `pk-veil` in a `.parked-cell`, Resume `pk-resume`, Compact and resume `pk-alt` with `data-mode="compact"`, whichever is primary |
| Short panes (D11) | The folds at 330 and 210 high of Parked chat, by the pane's own height (a size container) |
| Send with an empty field (owner, 18 Dec) | The split Send button keeps its one fill with the field empty: no disabled look. As the web has it; Android changes to match |
| Sizes lists have a back row (fix round) | Every auto-compact sizes list starts with its back row, on every client, desktop menu and phone sheet alike, shown in place: "‹ Model" in the model menu, "‹ Auto-compact" in Settings › Chats. Replaces the earlier ruling of no back row |
| New session under 210 (fix round) | Under the 210 fold the card's buttons stay on one row: New session is the plus alone, its title and accessible name "New session" (on every client) |
| When-words count calendar days (fix round) | "yesterday" and "3 days ago" (the chooser's "1d ago", "3d ago") count calendar days, not 24-hour spans, then "14 Dec" ("14 Dec 2025" another year), on every client |
| Chooser rows (fix round) | Only the conversation's id is mono on the second line ("1a2b3c4d · 3h ago · Opus 5.5": the when and the model in the row's sans); no chevron on the rows; older conversations as "11 Dec"; the long step has no description under the title. A long row of a model whose window is not known (no meter) has its figure in `--warn`. Long is past 100k everywhere (the meter's `--warn`, the long step, the card) |
| A ghost action starting a row (owner, 18 Dec) | On the parked card New session stays a ghost (no border); when it starts a row (wrapped under Resume, at phone width or in a narrow pane) its plus lines up with the card's content edge, under Resume's left border, not indented by the ghost's padding (`ds-pk__new.is-lead`, set from the layout). Its hover and press fill and its reach stay. The same for any ghost action that starts a row in the card (the chooser's long step has none). On every client |
| Short of room (fix round) | The card's when shows whole or not at all, never cut to an ellipsis, and the why always carries both as its tooltip (web) or content description (Android), "Closed when Crundi restarted, 5 minutes ago", so a when that gave way stays reachable; the peek strip's "Sending resumes it" goes first and whole, then why and when are cut (`ds-pk__when-t` and `ds-pk-strip__hint-t` hold the words in one-line boxes). The strip sits in the card's column (8 in from the pane's edges, at most 820). On touch the card's buttons and the strip's Hide reach 44 (`--ds-reach: 8px` in the design system's one `pointer: coarse` block) |
| As built (web, round 1) | Card: radius 12, 12 padding, `calc(100% - 16px)` wide up to 820, 8 above the pane's foot; what Resume does 6 under the head, the gauge 12 under it, the note 8 under the gauge, the buttons (small, 28) 12 under that and 8 apart. Gauge: cells `repeat(40, 1fr)`, 10 high, gap 2; a free gauge wraps after 40. Chooser: the shared dialog 560 wide up to 70% of the screen high, a sheet under 641; its long step is 40 cells at the dialog's width. Nothing animates but a pressed button's spinner; nothing is drawn while idle |

## Decided in phase 5

18 Dec, the owner's answers to the phase 5 run's questions (relayed by its Director), written with the build; the build spec is `docs/build/redesign-5.md` (section 0 has every question with its reasoning).

| What | Decided |
| --- | --- |
| Cru has no compact page (O1, owner) | No `/chat/cru`. The compact chat page (`/chat/<id>`) is a chat window only and keeps today's interplay with Cru (the chat's mic paused while Cru listens, "Cru is listening. Switch to this chat?"). Cru is the workbench's (floating, docked, phone) and Android's (Activity, bubble, side-key overlay, the tablet's floating and docked forms). Nothing links to `/chat/cru` |
| Android's forms (O2) | Phone (under 641 dp): the full-screen Activity, restyled. Tablet (641 dp and up): floating and docked inside the app as on the web, the dock remembered per device. The bubble shows the phone form; its Back collapses the bubble. Hey Cru, a notification, Share, the side key and the lock screen open the full-screen Activity when the app is not in front, else the app's own form |
| The bottom bar (O3) | Left: Attach (`paperclip`), Type to Cru (`keyboard`); the mic 56 in the middle; right: Chat view (`message-square`, on while it shows) and Stop listening (`mic-off`: the mic sleeps until Hey Cru or a tap). Type to Cru turns the bar into the text field |
| Hold the mic (O4) | Pressed past 350 ms it listens while held, release sends, sliding 80 off cancels (the chat composer's numbers); a tap does what it did. Web and Android |
| Spending (O5) | The field shows the two usage rings only; their title and label are the two pace sentences, and a click or tap opens the top bar's meters popover (desktop) or sheet (phone). Spending is the "…" menu's first line, an info row "Claude $1.20 of $20 · Deepgram $0.40 of $5"; the legend line goes |
| Docked and idle (O6) | Floating and phone: as before (closes itself after the idle time, opens on hovering the mark, closes 700 ms after the pointer leaves a hover open). Docked: never closes itself (the mic sleeps, "Asleep"), and hovering the mark does nothing; a click opens it |
| Workings (O7) | One row per turn under the owner's words: `chevron-right` 13, "Workings" 12/500 `--t2`, the step count 12 mono `--t3`, the turn's time right; folded by default, the spinner and the step under way while the turn runs; opened, one row per step with its result (mono 12, at most 12 lines). The voice view shows none |
| Mini (O8) | Retired with nothing in its place: no nudges, no outings, no replacement animation. Its setting ("Show Mini") goes; the web clears `crundi_mini_off`, `crundi_mini_pct` and `crundi_mini_update_at`, Android its `crundi_mini` prefs; the hooks it read (`ts-input`, `cc-narrow`, the parked card's `pk-veil`, `pk-resume`, `pk-alt`) go with it |
| Cru's screen (O9) | Floating: grows to 580 × 760 while a screen shows, Full view up to 1000 wide. Docked: the screen takes the field's place at the column's width. Phone: the whole screen. Normal view and Full view as before in every form. Cru marks its host `data-screen="on"` or `"full"` and the frame grows (`shl-cru-float`) |
| Admin shield (O10) | `shield` 14 in `--bad` in Cru's header; a tap shows the tip |
| One Cru, three frames (D1) | The shell owns the frames (`shl-cru-float`, `shl-cru-dock`, `shl-cru-phone`, each with a `.shl-cru__host`), Cru draws into the host it is given. The form is `CrundiDS.cruForm` on every change (Cru opened, its dock button, the drawer opened or closed, a resize: events only, no polling); a switch moves the live session (`CrundiVoice.setForm`) without animation: no reconnect, the mic, the turn and the draft carry on |
| Docked beside the drawer (D2, D3) | Checked in this order: with the drawer open under 1280 Cru floats; otherwise, when the workbench would keep less than 420 beside the rail, Cru's column, the drawer and the two 6 splitters, it floats. The reason is the browser whenever the drawer is open ("Too narrow to dock beside the browser", `why` `browser`, 1280 to 1347 included), and "Too narrow to dock" (`narrow`) only with the drawer closed (the Director's ruling, 18 Dec; `scripts/fixtures/cru-forms.json`). At the defaults (rail 56, Cru 380, drawer 480) docking needs 1348 wide with the drawer, 862 without. Floating for either reason keeps the dock choice; the dock button is unavailable with the reason, and Cru docks again when there is room |
| The mark (3.1) | Open: `--bg3`; floating adds a 1 px inset `--cru-listen` ring (`.shl-mark.is-float`). It follows Cru's own `crundi-voice-open` and `crundi-voice-close` events (`detail.form`), not a watch of the page. Clicked while open it closes Cru, docked too |
| Phone Back (T8) | On the web the phone frame draws Back (`shl-cru-back`): `arrow-left` 20 `--t1`, no background, border or shadow, a 40 round area at 10, 10 inside the safe areas, "Back"; Cru's header starts 56 in with no close and no dock. The browser's own Back (the page's spare history entry) leaves Cru the same way |
| A turn always ends (owner, early look) | Whatever order the events come in (an answer while a line is still said, a resend, a cancel from another device, a lost connection), a turn leaves Thinking: the answer, an error, or "Cancelled". A held answer waits at most 8 s for quiet. No client keeps the dots or the Workings spinner after the turn is over |
| The written detail (owner, early look) | A reply's written part beyond what is said (a long list, a table) is folded under a **Details** row by default, in the Workings row's style (`chevron-right` 13, "Details" 12/500 `--t2`, the count 12 mono `--t3`), in the voice view and the chat view, every form, every client; opened it is rendered as Markdown. Neither Workings nor Details has a left rule or an extra indent |
| Cru's background with the keyboard up (owner, early look) | Cru keeps its own dark background (`--bg0` phone and floating, `--bg1` docked) while the keyboard is up and the visual viewport shrinks: no scrim, page or lighter layer shows through, on every client |
| Cru's words on both clients (UAT round 1) | The compact confirm in full: "Compact Cru's conversation? It carries on from a summary; its notebook and memory search keep everything." The mic while the mic sleeps: "Wake Cru". The Chat view button's title while on: "Back to the voice view". Heard words in quotes (“…”). Keyboard mode: Send (28, `send`) inside the field's right end, the empty prompt "Ask me anything, Sir.". The mark: "Talk to Cru", or "Talk to Cru, 3 unheard" (title and label alike). Holding the mic: "Listening while held: let go to send, slide away to cancel", then "Let go to cancel" once slid 80 off. Under a clamped reply in the voice view, the Chat view takeover is `message-square` with its text. A pending confirmation: "Say yes or no", or "Type yes or no" in keyboard mode. The header word: "Unavailable" (problem tone) when voice cannot work (no Deepgram key, or the month's limit reached); "Ready" in keyboard mode while Cru waits for typing, since the mic is stopped (owner, 18 Dec: never "Listening" without the mic); Thinking and Speaking during a turn as always. Menu icons: "Cru's voice off" `volume-x`, "Float as a bubble" `message-circle`; a reply's Say it aloud `speaking-head` (both in `ICON_PATHS`, Android's paths) |
| Cru's chat view (owner, 18 Dec, his try) | In the chat view, in every form (float, dock, phone) and on every client, the field (disc, rings, project nodes) is not shown: the chat starts under the header. The usage moves into the header, between the state and the admin shield: two thin segmented bars stacked, the week on top and the five hours under it, the rings' own segments, colours and pace tick straightened (from `CrundiDS.cruRings` / `CruRings`), the rings' hover and click (the usage dialog). The state is also shown by a glow behind the header in the state's colour (`--crv-a`), cross-fading on a change and still otherwise: nothing drawn while idle. The dot and word stay. The voice view is unchanged |
| Keyboard and focus (UAT round 1) | Esc in floating Cru closes it and focus goes back to the mark; Back on the phone the same. Esc in docked Cru gives the keys back to the workbench (the page's `focusWorkbench`: the active panel's input, else the active tab) and the column stays. The usage dialog opened from the rings sits above floating Cru, its scrim over Cru too (z 1000, the shared scrim's level), and closed it gives focus back to the rings. Cru's splitter is a separator in the tab order (`aria-valuenow` its width; Left widens 16, Right narrows 16, Home gives 380) |
| Docked header (UAT round 1) | The docked header is the tab rows' 40 band, centred on their line (`.shl-cru-dock .crv-head`: height `--shl-tabs`, no top padding), so the workbench's tabs, the drawer's and Cru's header read as one row |
| As built (web shell, round 1) | Floating: fixed at 10, 52, 400 × min(600, window − 60), `--bg0`, 1 px `--line-2`, radius 16 (`--r-sheet`), `--shadow-cru` (`0 18px 60px rgba(0,0,0,.6)`, in `ds.css`), z 900 (under menus and sheets at 1000 and up); opens with `shl-cru-drop` (180 ms, `--ease`, a 4 px drop and a fade), at once under reduced motion. Docked: `<aside id="shl-cru-dock">` after `#brd` in `.main-layout`, `--shl-cru-w` 380 (320 to 560 by its splitter, the workbench keeping 420; double-click 380), `--bg1`, a 1 px `--line` left border, full height under the top bar. Splitters: one class for the drawer's and Cru's (`shl-colsplit`), 6 on `--bg0`, a 2 wide accent line while hovered or dragged. The drawer: 480 by default, a 1 px `--line` border on its inner edge; its widest leaves the workbench 420 beside every other column. Phone: fixed over the whole viewport on `--bg0`, padded by the safe areas, a 180 ms fade in. Kept per device: `crundi_cru_dock` (`'1'` docked), `crundi_cru_w` |
