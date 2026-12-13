# Crundi UI design system

29 Nov 2026. The working copy is the Claude doc "Crundi UI design system"; this file is its copy in the repo for the team and the factory. The mockup is `mockups/workbench-alt-controls.html` (add `#cru`, `#cruside,browser`, `#widgets`, `#perm`, `#secrets`, `#size`, `#later,typed`, `#voice,sched`, `#full` or `#sheet` at phone width to see each state).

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
| Phone | Full screen | Whole viewport | As floating, reply text 17 |

- A dock button in Cru's header switches floating and side panel; its icon swaps between "dock" and "float". Remembered per device. No side panel on the phone.
- Header, in order: mark, "Cru", state (dot + word), then admin shield (when on), dock, "…" menu (Chat view, Cru's voice off, Compact), close.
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
| `--accent` | `#8b8ef5` | Focus ring, the current selection. Never a button fill |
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

- 4 px grid: 4, 8, 12, 16, 20, 24, 32 (2 inside small controls). Panel gap 8; panel header 40; body padding 12 (chat 16); card padding 12; control heights 24 pill, 28 small button and icon button, 32 button, 40 composer; phone rows 48.
- Radii: `--r-ctl` 8, `--r-card` 12, `--r-panel` 12, sheets 16 on top. Inner = outer − padding, never under 4. Round pills for toggles and counts only.
- Elevation: surface steps `--bg0` to `--bg3` with hairlines. Floating layers get `0 12px 32px rgba(0,0,0,.45)`; phone sheets sit over `rgba(0,0,0,.55)`.
- Icons: the existing `ic()` / `ICON_PATHS` set, stroke 1.5. 16 in tabs and buttons, 14 in icon buttons, 13 in rows, 18 to 20 on the phone. They take their text's colour.
- Motion: one curve `cubic-bezier(.2,.7,.2,1)`; 120 ms feedback, 180 ms entering. Animate colour, background, opacity, transform only. Only live things loop (the working dot, a running spinner), and both stop under reduced motion.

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

- Header 40: icon, title 500, kind in `--t3`, live state (working dot + mono timer), tools right in a fixed order: per-panel items (secrets, text size), pin, full screen, close. Under about 360 wide the tools fold into "…".
- Full screen hides the top bar, rail and tabs; the panel fills the window on `--bg0`; chat content centres in at most 820.

### Phone (under 640)

Top bar 48 (mark, project, the two usage meters stacked, connection dot) · open-panels strip 44 (a chip per open panel) · one panel full width · bottom bar 60 (Workbench, Kanban, Git, Inbox, More). Panel tools become "…" + close; "…" opens the panel's sheet. The compact chat page (`/chat/<id>`) uses the chat panel pattern alone.

## Components

| Component | Anatomy | States | Rules |
| --- | --- | --- | --- |
| Button | 32, 12 padding, radius 8, icon 14, label 13/500 | hover `--bg3`, press .98, disabled 40%, busy ("Resuming…") | primary (`--t1` fill, `--bg0` text), default (`--bg2` + `--line-2`), ghost, danger. One primary per view |
| Small button | 28, 10 padding, 12/500 | as Button | Toolbars, menus, cards |
| Icon button | 28 square (24 in rows), icon 14 | idle `--t3`, hover `--bg3`+`--t1`, on `--t1`, open `--bg3` | Always `title` and `aria-label` |
| Icon button with count | Icon + mono count | as Icon button | Secrets (key + 2); hidden at 0 |
| Split button | Send 28 + 22 chevron, one fill | halves hover alone | Chevron opens Send later |
| Pill | 24, radius 6, 12 | `--bg3`; selectable: `--line-2` + chevron | Model, permission mode ("Ask" on the phone) |
| Segmented control | 2 px track on `--bg0`, items 24 | on `--bg3`+`--t1` | Two to four options |
| Tab | 28, icon 15 + 8 | idle `--t2`, hover `--bg2`, on `--bg3` + inner top highlight | |
| Text field / composer | 40; composer grows from 36, radius 12, `--bg2`+`--line-2` | focus: 2 px `--accent` ring, offset 2 | Placeholder says what happens |
| Keycap | Mono 11/500, radius 4, `--line-2`, 2 px bottom | clickable ones hover `--bg3` | Never decoration |
| Menu / popover | `--bg2`, `--line-2`, radius 12, 6 padding, shadow, min 240 | 180 ms fade + 4 px rise | Optional title and one-line description |
| Menu item | Tick column 16, title 13/500, description 12 `--t2`, keycap or value right | hover/selected `--bg3`; unavailable all `--t3` with the reason | Unavailable items stay and say why |
| Bottom sheet | `--bg2`, top radius 16, grab 36×4, rows 48, icons 18 | over a scrim | Destructive row last, `--bad` |
| Switch | 36×22, knob 16 | on `--t1`, off `--bg3` | Phone sheets and settings only |
| Card | `--bg2`, `--line`, radius 12, 12 padding | hover `--bg3` if clickable | Title 13/500, body 12.5 `--t2` clamped to 4 lines, meta 12 `--t3` |
| Row | dot or icon, name, mono value right | hover `--bg2` | Runs, triggers, secrets, tool calls |
| Token gauge | 40 cells across the chat's model window | fill `--t3`, past 100k `--warn` | See Parked chat |
| Status dot | 6 (8 on the rail with a `--bg0` ring) | `--ok`, `--warn`, `--bad`, `--t3`, hollow parked | The signature |
| Count badge | 16, `--t1` fill, mono 10 | | Inbox only |

**Name every component's classes with a prefix** (as the widget kit does with `c-`). The mockup broke three times on reused names (`pbar`, `seg`).

### Usage pacing

- A meter = label ("5 hours", "Week"), a segmented track, usage % in mono `--t1`, the pace word, and for the week the time to reset ("3d 10h").
- **Track.** Week: 7 segments, one per day (112 wide). Five hours: 5, one per hour (80 wide). Segments 6 high, radius 2, 2 apart, on `--bg3`, no outlines. The fill is usage in `--t2`. A 2×12 `--t1` tick stands inside its own segment (gaps counted) at the share of the window already gone. Only fill past the tick is coloured.
- **Over-pace colour** shades from amber `#f59e0b` just ahead to `--bad` at 25 points ahead.
- **Pace word**: "19 ahead" in the over-pace colour; "13 under" or "on pace" in `--t3`.
- **Phone.** In the top bar's free space between the project and the connection dot, the two meters stack: short mono labels ("5h", "Wk"), both tracks 72 wide so they line up, segments 5 high, the percentage in mono 10 (in the over-pace colour when ahead). The pace word and reset time are left out; tapping the meters opens a sheet with both full meters, the pace sentences, the reset times and the history chart.
- No reset time known: no tick, no word, no colour. Hover gives the sentence ("Week: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h"); click opens the usage history chart.

## Patterns

### Chat panel

Header tools: Secrets (key + count → popover "Secrets for this chat", a row per secret with remove, "Pre-authorise a secret"), Text size ("Aa" → A−, size, A+, Reset), Pin, Full screen, Close.

Messages: yours right-aligned on `--bg3`, radius 12 with bottom-right 4, max 85%. Claude's as plain text. Tool calls one 28-high row each along a 1 px rule: icon, verb `--t1` 500, argument mono `--t2`, result mono `--t3` right ("4 files", "+18 −4"); a running step on `--bg2` with spinner and timer. Diffs on `--bg0`, radius 10, added on `--ok` 8%, removed on `--bad` 8%.

Composer bar, in order: Attach · Permission mode pill · Model pill · Context meter · spacer · send-key hint ("Enter sends", click for Ctrl+Enter) · Voice · Stop (while working) · Send split button.

- Permission mode menu: Ask before edits, Accept edits, Plan (each with a description and a 1–3 keycap); Skip permissions greyed: "Nothing asks. Only when a chat starts, so this opens a new one".
- Send later: In 1 hour, Tonight, Tomorrow morning (times in mono), Pick a date and time. A waiting message shows above the field in a dashed row: clock, time, message, edit, cancel.
- Voice: the field becomes a recorder (red dot, timer, waveform, Cancel, Done); Done puts the words in the field.
- While working the placeholder reads "Queue a message, it goes in after this step".
- **Question card** (a chat asking the owner, AskUserQuestion), in the transcript where the question was asked, not in a popup:
  - One `--bg2` card, radius 16, 1 px `--line`, padding 20. The question as its title: 20/600 `--t1` on desktop, 22 on the phone, wrapping freely.
  - Options as rows, a hairline between them, the whole row the tap target (min 56 high). Left: a number keycap (32 square, radius 8, `--bg3`, mono 14 `--t2`, vertically centred). Right: the label (16/500 `--t1`) over its description (14 `--t2`, wraps). A recommended option comes first, as Claude orders it; no badge.
  - Last row: a pencil keycap and an inline "Something else" field (typing in it answers in your own words, Enter sends), and a ghost pill "Skip" right.
  - Desktop: keys 1–9 pick, Esc skips. Hover lifts a row to `--bg3`; the picked row stays on `--bg3` with a check in the keycap while it sends.
  - Several choices allowed: the keycaps become checkboxes and a primary "Send" pill joins Skip. Several questions: a mono "1 of 3" over the title, each answer moving to the next; Back on the left.
  - Answered: the card shrinks to one line (the question in `--t2`, the answer in `--t1`), so the transcript keeps the decision.
  - Same card on the compact chat page, in the Android app and in the PC client.
- **What it waits on**: one line just above the composer, whenever the chat has stopped for something other than working, saying exactly what. The amber dot (the waiting signature) in a ring, the words in `--warn` 14/500, nothing else on the line. Tapping it goes to the thing itself. The words, from the chat's real state (never guessed):
  - "Waiting for you: allow `npm test`" (a permission; the tool and its argument, mono, cut to one line); "Waiting for your answer: Which should I do first?" (a question card); "Waiting for you to approve the plan" (plan mode). Tap: scrolls to the card.
  - "Waiting for you on your PC" (a prompt in a worker PC chat that can only be answered there); "Waiting for you in the terminal" (a terminal panel prompt). Tap: the PC or the panel.
  - "Waiting for a background task: `npm run build`" (the turn parked on its own background work, the waiting state of `test-waiting-state.mjs`); "Waiting for the usage limit: resumes at 14:00" (a limit, the time mono). Tap: the task, the usage meter.
  - Several at once: the one that needs the owner first, then "and 2 more".
  - It replaces "Working" while it lasts and goes the moment the wait ends. The same words are the chat's line in the chat list, the bubble and the notification, so they agree everywhere.
- **Pull up for a side question** (`/btw`, "Ask on the side", capability `chat-aside`): on touch, at the end of the transcript, pulling up past the last message shows a hint under it: the side-chat icon in a ring that fills as you pull (`--accent`), and "Pull up for side chat" (13 `--t2`). Released past the threshold (about 72 px), the side-question sheet opens with its field focused; released short, it springs back. Works while Claude is working, which is when it is most useful. A light haptic tick when the ring is full (Android). Only when the server answers side questions; never on desktop, where /btw and the header menu do it.
- Phone sheet ("…"): Text size, Secrets for this chat, Pin to the workbench, Full screen, Scheduled messages, Enter sends (off by default on phones), Close panel.

### Parked chat

- Transcript stays readable at 45% with a fade; no blur. In place of the composer one `--bg2` card: hollow dot, "Closed while idle" and when, Peek (ghost) right, then what Resume does.
- **Token gauge**: bold mono count, "of 1M, Opus 5.5" right, 40 cells spanning the chat's context window. The window comes from the model named in the transcript's assistant records (e.g. `claude-opus-5-5`), looked up in a small table kept with the model list: 1M for current Opus, Sonnet, Haiku 5.5 and Fable, 200K for Haiku 4.5. Unknown model: one cell per 10k, no "of".
- A `--t2` tick marks 100k, where Crundi calls a chat long (`HEAVY_TOKENS` in `src/claude-ui.js`); cells past it are `--warn`. A chat is also long when last used 24 h or more ago (`HEAVY_AGE_HOURS`), and the note says so.
- Long: note "A long conversation. Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small." and Compact and resume is primary. Otherwise Resume is primary. Actions: Resume, Compact and resume, New session.

### Project icon

- Each project shows one picture wherever it appears (rail square, `crundi / Project ▾`, project lists, Cru's strands, the PC client), in this order: **the owner's own icon** if one is set; otherwise the icon **found in the project's folder** (`src/project-icon.js`); otherwise the two letters.
- Set from the project's menu (right-click or long-press on its rail square, and `Project ▾`): **Icon…** opens a small sheet: the current picture at 64 with where it comes from in `--t2` ("Your own", "Found in assets/icon_512x512.png", "Letters"); **Upload an image** (PNG, JPEG, WebP, SVG or ICO, up to 2 MB, square-cropped in the preview: drag to place, pinch or scroll to zoom); **Replace** and **Remove yours** when one is set. Remove goes back to what is found in the folder, or the letters.
- While the owner's own icon is set, the folder is not searched for that project at all; removing it searches again.
- Kept in Crundi's own data (`project-icons/` in the data folder, the record with the project), never written into the project's folder: the project's own icon and logo files are never created, changed, moved or deleted. Removing a project removes its uploaded icon, not anything in its folder.

### Kanban, Factory

- Kanban: Add task (primary small), Trash and History (ghost), Board / List right; column name + mono count; cards with title, 4-line body, subtasks under a hairline, meta row (done count, progress line, attachments). New cards go to Backlog.
- Factory: a two-line explanation, "Start a factory" as the one full-width primary; Triggers and Earlier runs as collapsible groups; runs as rows with a status dot and mono date.
- **Approved by the owner (13 Dec): `mockups/factory-redesign.html` is the spec for the Factory screens.** Unlike the older mockups it is current: where it and the lines below differ, it wins, and its new controls are part of the system:
  - Header bar per screen: breadcrumb (Factories / factory / run), Editor | Runs (count) or Live | Detail segmented, Saved time, Open all / Close all (department frames), errors and warnings as one pill, Save, Start a factory (the one primary).
  - Run header: run id and state dot, Phase n of m, elapsed against the time limit (mono), Handoffs n of max, cost, Pause, Stop.
  - Editor: an "Add to the flow" palette (Step, Decision, Branch, manager only, Join, Wait, Ask me, Note) and the Team tree by department with counts and Add a person; department frames each with an Open/Close toggle; edge labels on the line (Finish, "<Branch> back", "no, max n"); a legend card (Sends work, Returns to its manager, Finish to the parent, Round limit); zoom and fit at the bottom right.
  - Node and person side panel: Employee | Manager segmented, Department, Reports to, Persona, Model, Memory Keep | Fresh with the recommendation line, Tools as chips, Branches with their people and loop limits, "Finish goes to" (the steps after a Finish), inline warnings.
  - Run view: the same canvas live (state dots, timers, "n of m out, k unread", round chips), an "Out now" and a "Returns to read" card, the Director's chat docked right with the permission card (Allow once, Allow for this run, Deny), the question card and the "Waiting for you" line.
  - Run detail: timeline of handoffs, a department's history, run limits, cost and usage, the merge result.
  - Workbench panel (`#bench`): a running factory as a panel with Tree | Canvas, a "Waiting for you" card, Phase, Handoffs and Cost tiles, Departments and branches as a collapsible tree (including "After Finish" steps), Pause, Stop, Run detail.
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

Sentence case, no trailing periods on labels, no exclamation marks, emoji or hype. Buttons say what they do and results echo them ("Compact and resume" → "Compacting…"). States say what and when ("Closed while idle, 3 days ago"). Warnings say why and what to do. Unavailable options say why. Counts are bare mono numbers ("Trash 12"). Tokens one decimal + k (272.2k); percentages whole; timers mono (0:42); 24-hour times. Errors say what failed and the next step, without apology. Cru's spoken voice is the one place with personality.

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
  --ok: #5fb98a;  --warn: #d6a24a;  --bad: #d0736c;  --warn-dim: rgba(214,162,74,.14);
  --brand-1: #818cf8;  --brand-2: #4f46e5;  --brand-warm: #fbbf24;      /* the mark only */
  --cru-listen: #38bdf8;  --cru-think: #c084fc;  --cru-speak: #10b981; /* Cru's field only */
  --r-ctl: 8px;  --r-card: 12px;  --r-panel: 12px;  --r-sheet: 16px;
  --shadow-float: 0 12px 32px rgba(0,0,0,.45);
  --sans: "Geist", ui-sans-serif, system-ui, sans-serif;
  --mono: "Geist Mono", ui-monospace, "Cascadia Code", monospace;
  --ease: cubic-bezier(.2,.7,.2,1);  --t-fast: 120ms;  --t-enter: 180ms;
}
```

| Current (`src/webapp-html.js`) | Becomes |
| --- | --- |
| `--bg-primary` / `--bg-secondary` / `--bg-tertiary`, `--bg-card` / `--bg-hover` | `--bg0` / `--bg1` / `--bg2` / `--bg3` |
| `--border` / `--border-subtle` | `--line-2` / `--line` |
| `--text-primary` / `-secondary` / `-muted` | `--t1` / `--t2` / `--t3` |
| `--accent` `#6366f1` | `--accent` `#8b8ef5` (no longer a fill) |
| `--accent-hover`, `--accent-dim`, `--accent-grad` | removed |
| `--accent-deep`, `--amber` | `--brand-2`, `--brand-warm` (the mark only) |
| `--green`, `--yellow`, `--red` (+ `-dim`) | `--ok`, `--warn`, `--bad` |
| `--sky` | `--cru-listen` |
| `--radius` 10, `--radius-sm` 6 | `--r-card` 12, `--r-ctl` 8 |
| `--shadow-sm/md/lg` | `--shadow-float` |

Keep the old names as aliases during the move so nothing breaks mid-way; remove them once nothing reads them.
