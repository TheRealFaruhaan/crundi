# Build spec: Redesign phase 2, Shell

Base `8c8ca0554294` on `dev`. Sources: `docs/design-system.md` (Rules, Brand and Cru, Layout, Components, Usage pacing, Patterns › Chat panel header, Terminal panel, Project icon, Widgets › chip, Tokens and migration, Decided in phase 1), `docs/redesign-plan.md` (Stage B, phase 2), `docs/build/redesign-1.md` (scope, `ds.css`, `crundi-ds.js`, `/dev/style`, Android `ui/ds`), `docs/build/features-that-stay.md`, the mockup `mockups/workbench-alt-controls.html` (looked at 1440 and 390, `#full`, `#sheet`), the two cards: the phase card `e20671aa4eead540` (10 items) and the project icon card `a52e415236aa7feb` (8 items), and today's code on every client (line numbers below are at `8c8ca055`).

The result: the whole frame of the app is in the design system on the web, the compact chat page and Android: top bar, pacing meters, rail, grouped tabs, panel headers, full screen, terminal panels with their own input, and the phone shell. The screens inside panels and tabs look as they do today (phases 3 to 7). A project can have its own icon.

```
RUN=/home/crundi/crundi-factory-worktrees/crundi/run_mxmwzwlj2c25f6
SHARED=/home/crundi/.config/crundi/data/factory-runs/run_mxmwzwlj2c25f6/shared
```

Card items are cited as **P1..P10** (phase card, in its order) and **I1..I8** (icon card):

| | Card item |
| --- | --- |
| P1 | Top bar: the mark (opens the current Cru), project switcher, jump search on Ctrl K, connection dot |
| P2 | Usage meters: week 7 segments, 5 hours 5, pace tick, over-pace colour, pace word, hover sentence, click opens the history chart |
| P3 | Rail with status dots; tabs grouped (project / This server) and folding into More |
| P4 | Panel headers in the fixed tool order, folding into a "…" menu under about 360 wide; full screen |
| P5 | The bottom message bar removed (chat and terminal panels keep their own input) |
| P6 | Phone shell: open-panels strip, bottom bar (Workbench, Kanban, Git, Inbox, More), panel sheets |
| P7 | Android shell matches; checks and tests pass |
| P8 | Phone top bar: both meters stacked (5h, Wk, same width, pace tick, over-pace colour); tapping opens a sheet with the full meters, pace sentences, reset times and history chart. Android the same |
| P9 | Terminal panel's own input: desktop field, attach, Send; phones (web and Android) add the key tools tray and keep the hold ring. Settle one phone breakpoint |
| P10 | From phase 1's review: a long project name truncates at every width; a row of small controls closer than 16 apart sets its own `--ds-reach`; any screen with a busy button, a menu or a sheet loads `app/vendor/crundi-ds.js` |
| I1 | Server: upload, replace, remove; stored in Crundi's data folder; owner only; size and type checked |
| I2 | Order: your own > found in the folder > letters; folder not searched while your own is set |
| I3 | Never writes, moves or deletes anything in the project's folder (test it) |
| I4 | Icon URL changes with the picture; removing a project removes its uploaded icon |
| I5 | Capability and backwards compatibility both ways |
| I6 | Web: project menu › Icon… sheet with source line, square crop, Replace, Remove yours |
| I7 | Android: the same |
| I8 | Tests in `scripts/test-project-icon.mjs` |

## 0. Open questions for the Director

The spec is written on the recommendation in each case; a line that changes with a different answer names its question. Q1 is the one the phase card asks to settle. Q1 to Q12 change what the owner sees and are his; Q13 to Q24 are yours.

**Status (Director, 14 Dec):** decided. The owner answered "all as recommended" for Q1 to Q12 and Q19 to Q22 (14 Dec); the Director took Q13 to Q18, Q23 and Q24 as recommended. Every recommendation below is the decision, recorded in `docs/design-system.md` under "Decided in phase 2".

| # | Question | Recommendation |
| --- | --- | --- |
| Q1 | **One phone breakpoint.** Today the web shell turns phone at 768 (`isMobileTerm()` at `src/webapp-html.js:8134`, 18 `max-width: 768px` rules, the radial at 10254 and 10277); the design's phone layout is "under 640", and `ds.css` already uses `max-width: 640px` for its phone sizes. | **640 for the shell's layout, on every client: `(max-width: 640px)` on the web, a window under 641 dp on Android.** Reasons: it is the design's number and `ds.css`'s, so the shared components and the shell flip together and nothing is drawn half-phone; 641 to 768 (an iPad mini or a small tablet held upright, a narrow desktop window) is wide enough for the desktop shell (56 rail + tabs folding into More + panels of 360); one number on both clients makes the side-by-side compare simple. Two things are kept from 768 so nothing is lost: (a) the **key tools and the hold ring** follow the device, not the width: shown when `(max-width: 640px), (pointer: coarse)` matches on the web and always on Android, so a touch tablet in the desktop shell keeps them (the design system says "phones get the key tools"; a tablet with no keyboard needs them as much); (b) the 768 rules **inside tabs** (Kanban columns stacked, Mindmap nodes, Secrets, Info rows, Services cards, `crundi-widgets.js` and `crundi-docker.js`) are not shell and stay at 768 until the phase that restyles that screen (6 or 7), so no inner screen changes in this phase. What changes at 641 to 768: those widths get the rail, the top bar's desktop form, grouped tabs with More, the mosaic workbench and panel headers in their desktop form, where today they get the overlay sidebar, icon-only tabs and the phone workbench. `isMobileTerm()` is replaced by `isPhone()` (layout, 640) and `wantsKeyTools()` (keys, as (a)) |
| Q2 | **The phone workbench: one panel, or today's layouts.** The design draws one panel full width under the strip. Today the web phone has a stack of all panels and a column layout (columns that snap, top/bottom splits inside a column, the "Layout" key); Android has Columns (a pager, splits inside a column) and Stack. Both are kept features. | One panel at a time is **Columns**, with the strip in place of the swipe-only pager: a chip per open panel, swiping the panel sideways moves to the next chip, and a column that holds a top/bottom split shows both its panels (each has a chip; tapping either shows that column). **Stack** stays as the other choice. The "Layout" switch moves from the key tools to the Workbench's own sheet (a "…" at the strip's right end, 3.8): "One at a time" or "All stacked", on web and Android |
| Q3 | **Collapsing the project list.** The design has a 56 rail only; today's sidebar can be expanded or collapsed (web), and its rows carry the name, the services heartbeat ("N of M services running"), the schedule mark, the factory mark and Remove. | Keep both: the rail is the collapsed form (default, the design's); a button at the rail's foot ("Show project names" / "Hide project names", the `chevrons-left` icon turned) widens it to a 240 list of rows with picture, name, and the three marks; the choice is remembered per device, as today. The marks are also in each rail square's tooltip and at the head of its project menu, so the collapsed rail loses nothing. Remove moves from the row to the project menu (fewer accidents; it is still one press away). Phone: the project sheet (3.4) shows the full rows always |
| Q4 | **Project status dot colours.** Today a project's dot is purple for needs input, amber working, sky waiting, green running. The system has green running, amber waiting, red failed, hollow parked, the live pulse for working. | needs input → `--warn` (amber: waiting on you); working → `--ok` with the live pulse; waiting (Claude waiting on its own background work) → `--warn`; running and idle → `--ok`, still; only parked chats → hollow; none → no dot. Same mapping on panel headers, strip chips and Android |
| Q5 | **What Ctrl K finds.** The mockup's placeholder is "Jump to a panel, card or chat". There is no jump search today on any client. | One list, grouped, filtered as you type: open panels of this project, chats of every project (live and parked, from the state the client has), Kanban cards of this project (titles, fetched once when the search opens), projects, and tabs. Enter goes there. No server change. On the phone and on Android it is the first row of the More sheet ("Jump to…"), opening the same list as a full-height sheet |
| Q6 | **Cru on the mark, and Mini.** The mark opens Cru (today's mic button `#voice-btn` and Android's mic do); Mini walks out of the top bar's head (`app/vendor/crundi-mini.js`, Android `ui/mini/`), and Brand says Mini is retired, but the plan retires it in phase 5. Android's mic shows an unheard count; the design's mark has a dot only. | The mark becomes the Cru button now and the mic button goes (its tooltip, its `aria-label` "Talk to Cru"); the sky dot shows when Cru has something unread, and the count moves into the mark's tooltip and label ("Cru, 2 unheard"), so it is not lost. Mini stays until phase 5: it keeps working from the new mark (its hook on the top bar's head is kept, 3.1) |
| Q7 | **Usage freshness and "last known".** Today the web shows "updated 2m ago" beside the bars (a 30 s timer redraws it), Android shows "2m ago"; both say "last known" when the refresh failed. The design has no such badge. | No badge: the time of the sample goes into the hover sentence and the meters sheet ("Updated 2 minutes ago", worked out when they open, never ticking); a stale sample adds "last known" in `--t3` after the percentages on the desktop and a `--t3` dot at the meters' corner on the phone, with the reason in the sentence |
| Q8 | **The Telegram badge.** Today "tg: @bot" (green) or "tg: offline" (red) in the web top bar while a bot is configured; Android has none. | Desktop top bar: a small `--warn` pill "Telegram offline" only while the bot is configured and offline; while connected it is not in the bar. The connection dot opens a small popover (desktop) or sheet (phone) that says both: "Connected to dev.faruhaan.com", "Telegram: @bot" or "Telegram: offline". Android gets the same pill and the same sheet (it reads `/api/status` as the web does) |
| Q9 | **Things only one client has today** (each a difference that rule 1 says to close). | Close each by giving it to every client, except where the client cannot: (a) Android only: Move left / Move right in a pane's menu → the web panel "…" too; the new-inbox-message flash in the project name (3.5 s) → the web too, once, no loop; Opus and Sonnet weekly cards and the voice spend on the Usage screen → the web meters sheet / history too (the web modal has voice and Deepgram spend, not Opus and Sonnet); Connect to another server → stays Android only (a browser has one server). (b) Web only: Pin, layout presets, Remove project, drag to reorder projects, collapse, Telegram, a collaborator's Push and Ask to merge, Mindmap's "?" → Android gets them (collaborators: see Q10). (c) Android's pane kinds include Browser; the web "+" menu has none (the desktop app has the drawer): leave as is, the web says nothing about it (a browser page cannot host one); written down as the one known difference. (d) The web has Homepool and Workers as tabs under This server; Android has them only as Settings pages → Android's This server group and More sheet gain Homepool and Workers, opening those pages, so the tab lists are the same |
| Q10 | **A collaborator on Android.** The web has a collaborator's top bar (their access meter, Push, Ask to merge). Android pairs with the owner's server only. | Android has no collaborator sign-in, so its collaborator top bar is not built; written down as "cannot" (rule 1 allows a client that truly cannot to say so). The web keeps it, in the system's look (3.2.4) |
| Q11 | **Panel header extras.** The fixed order is per-panel items, pin, full screen, close; but today's headers also carry Split right and Split down, rename, "Let Claude name it", Bubble (Android app), Bring changes back (PC chats), Refresh, Mindmap's "?", Notes' pages and text size, and Android's Move left / right. A header of icon buttons for all of them would not fit. | Per-panel items keep their own icon buttons only where the design names them (in a chat: Secrets, Text size; Mindmap's "?"; Refresh on non-widget panels; Notes' Pages and text size); every other extra (Split right, Split down, Move left, Move right, Rename, Let Claude name it, Open as a bubble, Bring changes back) goes in a "…" menu that every panel has, placed before Pin. Under the panel's fold width the remaining tools join that same "…" (close never folds). So the order is: per-panel buttons, "…", pin, full screen, close |
| Q12 | **The live timer in a panel header.** The design's header has "working dot + mono timer". No client knows when a turn started (no `workingSince` in the state). | Phase 2 shows the dot and the word ("Working", "Needs input", "Waiting", "Exited"); the timer comes with phase 3 (chat panel), which adds the server field. Nothing ticks in a header in this phase |
| Q13 | **The chat header folds.** The design's numbers (591, 531, 496, 439, 396) were measured with Agents and Background commands in the header, which arrive in phase 3. | Build them with those numbers now, so phase 3 adds two buttons without moving a fold. "Working" goes under 496 as written; only the items that exist fold |
| Q14 | **Where the `ds` scope goes.** The scope changes `--accent` and `--mono` for everything inside it. | On the shell's own surfaces only: the top bar, the rail and its expanded list, the tab bar, each panel's header and frame, the terminal panel's input foot, the phone's strip and bottom bar, and every menu and sheet the shell opens. Never on `#app`, a tab's panel or a panel's body, so no inner screen changes (phases 3 to 7). The terminal output (xterm) stays as it is |
| Q15 | **Where new shell CSS lives.** `src/webapp-html.js` is one template literal shared by three departments. | Shell-only rules go in a new real file `src/design-system/shell.css` (classes `shl-…`, prefix checked free; `sh-` is taken by `.sh-title`), read by `src/design-system.js` and interpolated once into the main page after `${DS_CSS}` as `${SHELL_CSS}`. The old shell rules in `webapp-html.js` are deleted where the new markup replaces them (the old names on `:root` stay, by phase 1's guard) |
| Q16 | **How the project icon is uploaded.** | Raw bytes: `PUT /api/project-icon/own?project=<alias>` with the image's `Content-Type`, read with `readBodyBuffer(req, 2 MB)` (413 past it). No base64, no multipart. Section 2.6 |
| Q17 | **What the crop uploads.** | The browser and Android crop to a square and upload a PNG of the crop, 512 square or the crop's own size if smaller (never under 32). When the picture is already square and the person neither moved nor zoomed it, the original file goes as it is, so an SVG or ICO stays itself |
| Q18 | **SVG safety for uploads.** Today's found SVGs are served with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` and `nosniff`. | Same headers for an uploaded one, and the upload is also refused when the SVG holds `<script`, `<foreignObject`, an `on…=` attribute or a `javascript:` URL ("This SVG has scripts in it. Export it without them, or use a PNG") |
| Q19 | **Icon… on the compact chat page.** The card says "the compact chat page where a project icon shows". The page shows the icon in its header (`#cp-mark`) but has no project menu. | The compact page shows the icon (own, found, letters, through the same URL, which changes with the picture) and nothing more: it is a chat page; the project menu and Icon… are on the main page and Android. If you read the card as "the sheet there too", it would be a row "Project icon…" in its "…" sheet |
| Q20 | **The compact chat page's "…" sheet rows.** Today the web page has Show the plan, Rename, Let Claude name it, Secrets, Bring changes back, Stop Claude, Open in Crundi; Android's bubble has Rename, Open as bubble / Open in Crundi, Stop Claude, Secrets, Ask on the side, Put away, Close chat. | One list for both, each row shown when it applies: Show the plan, Rename, Let Claude name it, Secrets for this chat (count), Bring changes back, Ask on the side (capability `chat-aside`), Stop Claude (two taps), Open in Crundi, Put the bubble away (Android bubble only), Close chat (two taps, last, `--bad`). The web page gains Ask on the side and Close chat where the server allows; Android gains Show the plan, Let Claude name it and Bring changes back. **As built (C3, review round 5):** Android's "Put away" is the park ("End its Claude now and keep it to resume later", `POST /api/panes/<id>/park`), not "Put the bubble away"; both stay, so the one list is: Show the plan, Rename, Let Claude name it, Secrets for this chat (count), Text size (icon `type`, Feather's "T", to be added to the one set; the size; only where the header's Aa is folded away, so on every phone), Bring changes back, Ask on the side, Stop Claude (two presses), Open in Crundi, Put the bubble away (in the app's bubble), Put away (the owner's, a running chat; 404/405 says not supported), Close chat (two presses, last, `--bad`). The second press reads "Tap again to stop Claude" / "Tap again to close the chat" in a sheet and "Click again to …" in the desktop menu, for 3 s. Rows carry one line, no detail line, on both clients (the sheet row has none; Android drops its detail lines in A7). **Order (C2, review round 8):** the rows the workbench's chat sheet shares come in its order (3.6 as built), so the list reads: Show the plan, Secrets for this chat, Text size, Rename, Let Claude name it, Bring changes back, Ask on the side, Stop Claude, Open in Crundi, Put the bubble away, Put away, Close chat |
| Q21 | **What's new.** Genuinely new things a person sees in this phase: the jump search, your own project icon, the pacing meters, the new shell. | One step each for the jump search and the project icon; one for the meters and shell together. The folder is named for the version being released, which is the owner's (`app/vendor/whatsnew/README.md`, rule 2: bump `package.json` first). The run writes the steps and leaves the folder name to you; `npm run check` fails if the edition is ahead of the package version |
| Q22 | **Android on a tablet.** With Q1, an Android window of 641 dp or more gets the desktop shell (rail, tabs with More, mosaic, desktop headers), as the web does at that width. Android has no tablet layout today. | Yes, same breakpoint: "every client matches at desktop and phone width" is the rule, and Android's desktop width is a tablet or an unfolded phone. The cheaper alternative, the phone shell at every width on Android with the tablet layout later, is a difference the UAT would have to list |
| Q23 | **Widget chips when the top bar is short.** The design gives chips "up to 260", "left of the usage meters", "phone: rows in the Panels sheet". | Desktop: chips take what room is left after the search; under 1180 at most two show and the rest fold into one chip "Widgets 3" that opens a menu of them; under 900 all fold into that one chip. Phone: rows in the More sheet under "Widgets" (the sheet is the phone's home for Panels until phase 6 renames them) |
| Q24 | **Today's launcher's endless animations** (`.btn-chat` drift and caret blink on the web, the UI Mode hero on Android) and the empty-pane launcher's look. The launcher is a panel's content (features-that-stay lists it for phases 2 and 3). | This phase stops the loops (rule 2: they run on a still screen) and puts the launcher's buttons in the shared button's look; its layout and words stay as today. Phase 3 may restyle it further |

## 1. What is built, and what is not

Built, on the web, the compact chat page and Android: the top bar with the mark as Cru, `crundi / Project ▾`, jump search, widget chips, the pacing meters and the connection dot; the rail with pictures and status dots, its expanded list, the project menu and the project sheet; tabs grouped into the project's and This server's, folding into More; one panel header for every panel kind in the fixed tool order with its fold and full screen; the shared input bar under the workbench removed and each terminal panel given its own input (key tools tray and hold ring on phones); the phone shell (top bar 48, open-panels strip 44, one panel, bottom bar 60, More sheet, panel sheets); the meters sheet and the history chart; your own project icon, server and screens; every shell feature of today on every client (section 4).

Not built: what is inside a panel or a tab (the chat transcript and composer, phase 3; the parked card and gauge, phase 4; Cru's screens, phase 5; widgets and the kit, phase 6; every tab's screen, phase 7); `native-v2/` (phase 8); removing old CSS names (phase 7); a working timer in headers (Q12); Agents and Background commands in the chat header (phase 3).

## 2. Shared pieces (build first; everyone builds against this section)

### 2.1 Breakpoints, one constant each

| Name | Web | Android | Used for |
| --- | --- | --- | --- |
| Phone | `(max-width: 640px)`; JS `isPhone()` = `matchMedia(PHONE_MQ)`, `const PHONE_MQ = '(max-width: 640px)'` written once in `webapp-html.js` and once in `crundi-chat-page.js` | window width `< 641.dp` (`LocalWindowWidth` from `BoxWithConstraints` at the shell's root), `dsPhone()` already in `ui/ds/DsCommon.kt` reads the same number | Every shell layout switch |
| Key tools | `wantsKeyTools()` = `matchMedia('(max-width: 640px), (pointer: coarse)')` | always | Terminal tray and hold ring (Q1) |
| Panel folds | `@container ds-ph (max-width: …)`: the header is the container (`container: ds-ph / inline-size` on `.ds-ph`, in `ds.css`), never the panel cell, whose containment would hold every `position: fixed` layer in the panel's body. The numbers are panel widths: the query sees the header's content box, 18 less than the panel (two 1 px borders, padding 4 + 12), so a fold under a panel width P is written `(max-width: P − 19px)` (as built) | the panel's own width from `BoxWithConstraints` | Header folds (3.6), never the window |
| Top bar folds | window media queries 1180, 900, 740, 380 (3.1) | the same numbers in dp | Search, meters' words, labels, server name |

A window media query never decides a panel's fold, and a container query never decides the shell. An engine without container queries (Chrome and WebView before 105) shows every header tool and clips; nothing breaks.

### 2.2 Shell sizes

On `#app`, a class `shl-app` sets size custom properties only (no colour, so nothing inside repaints): `--shl-top: 44px; --shl-rail: 56px; --shl-tabs: 40px; --shl-ph: 40px; --shl-strip: 44px; --shl-nav: 60px;` and under the phone query `--shl-top: 48px`. Android: `DsDimens.TopBar 44`, `TopBarPhone 48`, `Rail 56`, `RailExpanded 240`, `Tabs 40`, `PanelHeader 40`, `Strip 44`, `BottomNav 60` (added to `ui/theme/DsDimens.kt`). The old `--topbar-height` and `--sidebar-width` keep their `:root` values (phase 1 guard T1); nothing new reads them.

### 2.3 Icons

Added to `ICON_PATHS` (`src/webapp-html.js:4848`), drawn on its grid and stroke, by Design system first: `search`, `chevron-down`, `keyboard`, `key`, `shield` (approvals, today an inline SVG), `minimize` (leave full screen), `homepool` and `workers` (today's tab drawings), `grid` (More, the four squares of the mockup), `crop`, `zoom-in`, `zoom-out`, `move` (the crop's hint), `arrow-down`, `arrow-left` and `minus` where the key tray needs them. Take the drawings already in `EXTRA_ICONS` (`src/style-page.js:49`) and `android/tools/icons-extra.json` so the web and Android draw the same paths; a name `ICON_PATHS` gains wins over `EXTRA_ICONS` (the style pages already do that). Android regenerates `ui/icons/IconPaths.kt` with `android/tools/gen-icons.mjs` and drops from `icons-extra.json` what is now in the set (`IconPathsTest`). No inline SVG in new shell markup: every icon is `ic(name)` / `DsIcon(name)`.

### 2.4 New shared components

Built by Design system in `src/design-system/ds.css` and `app/vendor/crundi-ds.js` (web), and by Android in `ui/ds/` (its first part, against this table). Same values on both; the phase 1 rules hold (prefixed, forced states `is-hover`/`is-focus`/`is-active`, hover inside `@media (hover: hover)`, reduced-motion twins under `.ds-still`, touch areas by `--ds-reach`, T6 inert, T11 coverage extended). Each is added to `/dev/style` (the component page; the layout preview stays frozen).

| Component | Web classes | Android | Anatomy and states |
| --- | --- | --- | --- |
| Pacing meter | `ds-meter`, `ds-meter__l` (label), `ds-meter__s` (short label), `ds-meter__track`, `ds-meter__seg`, `ds-meter__fill`, `ds-meter__over`, `ds-meter__tick`, `ds-meter__v` (percent), `ds-meter__p` (pace word), `ds-meter__r` (reset), `ds-meter__stale`, `ds-meter__track--5` (the 80 track); `ds-meter--compact` (phone); pair `ds-meters` (the one target), `ds-meters--compact`, `ds-meters__none` ("Usage unavailable") | `DsPacingMeter(model, compact)`, `DsMeters(five, week, onClick)` | As Usage pacing: track 7 (112 wide) or 5 (80), segments 6 high, radius 2, gap 2, `--bg3`; fill `--t2`; over-pace fill in the computed colour; tick 2 × 12 `--t1` inside its segment; percent mono `--t1`; pace word in the over colour or `--t3`; reset mono `--t3`. Compact: label "5h"/"Wk" mono 10 `--t3`, track 72, segments 5 high (the week keeps its 7), tick 2 × 9, percent mono 10 (over colour when ahead), no word or reset. No reset known: no tick, no word, no colour. `ds-meters` is a `<button>` holding both meters, 28 high on desktop (44 high on the phone, the two stacked, gap 2), hover, pressed and open `--bg2` (never `--bg3`, the colour of the empty segments), pressed also scales to .98 (not under reduced motion) and open has an inset 1 px `--line-2` ring, focus ring, `title` = both sentences; `aria-label` "Usage: 5 hours 3%, week 70%, 19 ahead of pace". Stale: `is-stale` adds `ds-meter__stale` ("last known", 12 `--t3`; on compact a 6 `--t3` dot at the pair's top right, with 8 more padding on the right while it shows). Never a sample: "Usage unavailable" on the desktop, two empty tracks with no percentage on the phone. The markup is drawn by `CrundiDS.meter(el, model)` (2.5), never by hand in two places |
| Panel header | `ds-ph`, `ds-ph__ic`, `ds-ph__title`, `ds-ph__mark` (the pencil "You named this"), `ds-ph__kind`, `ds-ph__state` (dot + word), `ds-ph__sp`, `ds-ph__tools`, `ds-ph__tool` (a tool that folds into "…"), `ds-ph__fold` (the "…" `ds-ib`), `ds-ph__close` (`.is-armed`: "Sure?"), `ds-ph--full` | `DsPanelHeader(icon, title, kind, state, tools, onMore, onClose)` | 40 high, padding 0 4 0 12, gap 8, no background of its own (as built: the panel's, `--bg1` framed, `--bg0` on the phone and in full screen), hairline `--line` under it; the fold container (2.1); icon 15 `--t3`; title 13/500 `--t1`, truncates (min 120 in a chat, 3.6); kind 12 `--t3`; state: `ds-dot` + 12 `--t2` word; tools are `ds-ib` (28) with gap 2, so the row sets `--ds-reach: 1px` (P10); close last. Focused panel: the panel frame's border goes `--line-2` (no accent) |
| Panel frame | `ds-pn`, `ds-pn.is-focus`, `ds-pn--full` | `DsPanelFrame(focused)` | `--bg1`, 1 px `--line` (`--line-2` focused), radius `--r-panel` 12; on the phone no border, no radius, `--bg0` |
| Open-panels strip | `ds-strip`, `ds-chip`, `ds-chip__dot`, `ds-chip__t`, `ds-chip[aria-selected="true"]` | `DsStrip`, `DsChip(title, dot, selected)` | Strip 44, padding 0 12, gap 6, scrolls sideways, no scrollbar, hairline under. Chip 32 high, padding 0 12, radius 8, 13 `--t2`, max 180 with ellipsis, optional dot first; selected `--bg3` + `--t1`; press `--bg3`. The strip sets `--ds-reach: 3px` (gap 6). Selected chip is scrolled into view by the screen, once, on change |
| Bottom bar | `ds-nav`, `ds-nav__it`, `ds-nav__it[aria-current="page"]`, `ds-nav__n` (the `ds-count`) | `DsBottomNav(items, current)` | 60 + safe area, `--bg1`, hairline on top, five equal items: icon 20, label 11/500, 4 between, `--t3`; current `--t1`; Inbox's count badge at the icon's top right; press `--bg3` on the item |
| Rail item | `ds-rail`, `ds-rail__it`, `ds-rail__it.is-on`, a `ds-pic` inside, `ds-rail__st` (a `ds-dot--rail`, ringed in the rail's `--bg1`), `ds-rail__add`, `ds-rail__foot` | `DsRail`, `DsRailItem(picture, letters, dot, selected)` | Rail 56, padding 8 0, gap 4, `--bg1`, hairline right. Item 36 square, radius 10, `--bg1` + `--line`; letters mono 11/500 `--t2`; picture 34 (radius 9) inside; on: `--bg3`, `--line-2`, `--t1` and a 2 × 20 `--t1` bar 10 left of it; dot at bottom right (-2, -2). Add: dashed `--line-2`, `plus` 16 `--t3`. Foot, top to bottom: App settings where the app has it, the names toggle, Inbox (mail 18 + `ds-count`) |
| Project picture | `ds-pic`, `ds-pic--16`, `--24`, `--36`, `--64` | `DsProjectPicture(icon, letters, size)` | One drawing of a project everywhere: the picture, or the two letters (mono 500, `--t2` on `--bg2`, radius 10 at 36, 6 at 24, 4 at 16, 16 at 64; letters 8 at 16, 10 at 24, 11 at 36, 20 at 64; the picture is `ds-pic__img`). Replaces the colour-from-name letters on Android (`projectMark`), so the two clients draw the letters the same way. **The one letter rule (as built, C2 review round 9):** the workbench's `projectInitials` (`src/webapp-html.js`), from the project's display name: the first letters of its first two words (split on space, `_`, `.`, `-`), or the first two letters of a one-word name, ASCII letters and digits only, upper case, `?` when none ("Atlas" AT, "dhivo-socials" DS). The compact page draws it from the display name (`projectName` on `GET /api/ui-sessions`, capability `chat-project-name`; the alias on an older server); Android's `dsProjectLetters` follows it (through the Director). A chat's own mark (`chatMark`, the bubble head and notifications) is another thing and keeps its recipe **As built (F174):** a letters tile has a 1 px `--line` inner edge, so it shows on `--bg2` (menus, sheets); a picture has none |
| Plan pill | `ds-pill ds-pill--plan` + `is-planning` / `is-proposed` / `is-executing` / `is-rejected`, a `ds-dot` inside | `DsPlanPill(status)` | The plain pill (24, radius 6, 12, `--bg3`, `--t2`) with a 6 dot first, 6 between: as built. Today's four states (`planTagFor`) with their titles: planning, while Claude works one out, "Planning" with a `--cru-listen` dot (the old `--sky`'s successor), a plain pill, not a control; proposed `--warn`, executing `--ok`, rejected (sent back) `--t3`, each "Plan", a button that opens the plan: hover `--t1`, focus ring, pressed `--bg2`, 44 touch area. A `ds-ph__tool`, first of a chat's buttons, so it folds into "…" with them |
| Fold menu | the shared `ds-menu` / `ds-mi` | `DsMenu` | No new component: a header's "…" opens a `ds-menu` (desktop) or a `ds-sheet` (phone) of the same rows |
| Jump list | `ds-jump`, `ds-jump__field` (a `ds-field` with `search` and a `ds-kbd` "Esc"), `ds-jump__list`, `ds-jump__group` (12 `--t3`), `ds-jump__it` (a `ds-mi`), `ds-jump__empty` | `DsJumpSheet` | Desktop: a dialog 560 wide (max `100vw − 32`), `--bg2`, `--line-2`, radius 12, shadow, 12 under the top bar, centred; field on top, list under (max 60vh, scrolls); item: icon 13, title, `--t3` meta right (project, kind). Phone: the whole screen (100dvh, square at the top, inside the safe areas), a bar at its top with **Back** (`ds-jump__back`, `arrow-left`, a 40 `ds-ib` with its 44 touch area, `data-ds-close`; shown only under 640, where there is no Esc key and nothing outside to tap) before the field, the Esc keycap (`ds-jump__esc`) hidden; markup `.ds-jump > .ds-jump__bar > (.ds-jump__back, .ds-jump__field)`, then `.ds-jump__list`. Android's `DsJumpSheet` has the same Back. Up/Down move, Enter goes, Esc closes; the list has `role="listbox"`, items `role="option"` **As built (UAT round 1):** an item may carry `pic: { icon, letters }`, drawn as `ds-pic--16` (the picture, or the letters, which also stand in when the picture fails) in place of the group's icon: the Projects group uses it (F155); on the phone rows are at least 44 high and titles 14 (F156); the keys are the dialog's, so Esc closes it wherever focus is inside, and a click on a heading puts focus back in the field (F194) |
| Key tray | `ds-keys`, `ds-keys__grp`, keys are clickable `ds-kbd` at 32 high (`ds-kbd--key`) | `DsKeyTray` | Three groups of today's seventeen keys (3.7) in a wrap, gap 6 within, 12 between groups, padding 8; `--bg1`; sets `--ds-reach: 3px` **As built (F175):** 12 between groups across and down, 6 within a group across and between its own wrapped rows, so a wrapped group still reads as one |
| Hold ring | `ds-ring`, `ds-ring__slot`, `ds-ring__slot.is-on`, `ds-ring__mid` | `DsHoldRing` | As Terminal panel: eight slots 48 square, radius 12, `--bg2` + `--line-2`, mono 11/500, 80 out from the finger; arrows as the set's `arrow-up` turned, 11; the slot under the finger `--t1` fill `--bg0` text, scale 1.2 (120 ms); middle a 36 dashed `--t3` circle. Opens and closes at once under reduced motion |
| Crop view | `ds-crop`, `ds-crop__stage`, `ds-crop__img`, `ds-crop__frame`, `ds-crop__bar` (the zoom row), `ds-crop__zoom` (the range: 24 high, 44 on touch), `ds-crop__hint` | `DsCropView(bitmap, onChange)` | A square stage (240 desktop, the sheet's width less 32 on the phone, max 320), the picture under a square frame, outside the frame `--scrim`; drag to move, pinch or wheel to zoom (1× to 8×, the picture always covers the frame), a zoom range under it (`zoom-out` … `zoom-in`), hint "Drag to place, pinch or scroll to zoom" 12 `--t3`. `CrundiDS.crop(stage, file)` (2.5) |
| Connection dot | `ds-conn`, `ds-conn__t` | `DsConnection(state)` | `ds-dot` (`--ok` connected, `--warn` reconnecting, `--bad` offline or disconnected; never pulsing) + 12 `--t2` word ("Connected", "Reconnecting", "Offline"); the word goes under 740 and on the phone; a button opening the connection popover or sheet (Q8) |
| Reconnect line | `ds-reconn`, `.is-busy`, `.is-off`, `.is-back` | `DsReconnectLine` | 2 high at the foot of the top bar; reconnecting: a 30% `--warn` segment sweeping (a live state: on only while reconnecting, none under reduced motion, where it is a still full `--warn` line); offline: still `--bad`; back: `--ok`, fading out in 1.6 s once, then `hidden`. Words in a polite live region as today |

### 2.5 `crundi-ds.js` additions

- `CrundiDS.pace({ used, resetsAt, windowMs, now })` → `{ used, gone, gap, tick, over, word, overColor, known }`, pure, the rules of 2.7. `CrundiDS.paceSentence(name, model, { updatedAt, stale, error })` → the hover sentence.
- `CrundiDS.meter(el, model, { compact })` draws or updates one meter in `el`, touching the DOM only where a value changed (it keeps the last drawn numbers on the element).
- `CrundiDS.crop(stage, fileOrUrl, { min: 32, out: 512 })` → `{ blob(): Promise<Blob>, untouched(): boolean, destroy() }`; pointer and wheel listeners live only while the crop view exists; no animation frame loop (moves are drawn in the pointer handlers).
- `CrundiDS.jump(dialog, { items, onGo })`: the keyboard of the jump list (filter, Up/Down, Enter, Esc, focus back); the screen gives the items.
- `CrundiDS.fold(container)`: not needed (the panel fold is CSS, 2.1); the tabs' More fold is the Web shell's (3.5).
- The main page and the compact chat page load `crundi-ds.js` (P10): one `<script src="/vendor/crundi-ds.js?v=…">` before the page's own scripts. `scripts/test-chat-page.mjs` expects 9 scripts, with `crundi-ds.js` first.

### 2.6 Server shapes (project icon)

Built by Web chat (part C1); everyone else builds against these.

| What | Shape |
| --- | --- |
| Capability | `'project-icon-own'` in `CAPABILITIES` (`src/client-version.js`, with the usual comment). A client offers Icon… only when it is listed; otherwise the menu item stays, unavailable, "This server does not support your own icons" (design system: unavailable items stay and say why) |
| Upload or replace | `PUT /api/project-icon/own?project=<alias>`, body the image bytes, `Content-Type` `image/png`, `image/jpeg`, `image/webp`, `image/svg+xml` or `image/x-icon` (`image/vnd.microsoft.icon` accepted). Owner only (`isConfined(principal)` → 403; not in `COLLABORATOR_ROUTES`). Read with `readBodyBuffer(req, 2 * 1024 * 1024)`: over → 413 `{ ok:false, error:'The picture is over 2 MB' }`. The type is taken from the bytes, not the header, and checked with `looksLikeIcon(buf, type)` extended to JPEG (SOI and SOF size) and WebP (VP8/VP8L/VP8X size), square within `SQUARE`, at least `MIN_SIDE`; SVG also as Q18. Wrong → 400 with what is wrong ("Not a square picture (300 × 200)", "Not a PNG, JPEG, WebP, SVG or ICO file"). Unknown project → 404. OK → `200 { ok:true, icon:'<url>', iconSource:'own' }` and a state broadcast |
| Remove yours | `DELETE /api/project-icon/own?project=<alias>`, owner only. Removes the file and the record, clears the found-icon cache entry for that alias so the folder is searched again (`lookForIcon`), → `200 { ok:true, icon:'<url>'\|null, iconSource:'found'\|null }` and a broadcast. Nothing set → `200` with the same body (idempotent) |
| Read | `GET /api/project-icon?project=<alias>&v=…` unchanged in shape: serves the own icon when set, else the found one, else 404. Same headers as today (`Cache-Control: private, max-age=31536000, immutable`, `nosniff`, the sandbox CSP), so older clients show your own icon with no change |
| URL | `projectIconUrl` gains the own case: `v=o<mtime base36>-<size base36>-<first 8 of sha1>`; found stays `v=<mtime>-<size>`. A new picture is a new URL |
| Project fields | each project in `GET /api/projects` and in the SSE state gains two optional fields: `iconSource: 'own' \| 'found'` (absent: letters) and, for `found`, `iconFoundAt: '<path inside the project, forward slashes>'` (for the source line "Found in assets/icon.png"). Owner only: stripped for a collaborator, as `iconFile` already is |
| Storage | files in `config.dataDir/project-icons/` named `<safe alias>-<8 of sha1(alias)>.<png\|jpg\|webp\|svg\|ico>`; the record in `config.dataDir/project-icons-own.json` `{ "<alias>": { "file", "type", "size", "mtimeMs", "sha1" } }`, mode 0600, beside today's `project-icons.json` cache (left as it is). One own icon per project: a replace writes the new file, updates the record, then deletes the old file |
| Order | `ownIcon(alias)` first; only when there is none, `storedIcon` / `findProjectIcon` on the folder. While own is set, `lookForIcon` and `lookOnceForIcons` skip that project (the folder is not read) |
| Project removal | `DELETE /api/projects/:alias` (`src/webapp.js:5233`) also removes that project's own icon file and record; nothing in the project's folder is touched |

### 2.7 Pacing rules (one table for both clients)

`gone` = share of the window already gone, `(now − (resetsAt − window)) / window`, 0 to 100; `used` = the server's `utilization`; `gap = used − gone`.

- Fill: segment i of n covers `[i·100/n, (i+1)·100/n)`; the neutral fill is `min(used, gone)` in `--t2`; the stretch from `gone` to `used` (only when `gap > 0`) in the over colour.
- Tick: inside its own segment, gaps counted: `left = (100% − (n−1)·2px) / n · (si + within) + si · 2px`, `si = min(n−1, floor(gone·n/100))` (the layout preview's `meterTrack`).
- Over colour: `#f59e0b` at gap 0 to `--bad` `#d0736c` at gap 25 and past, linear in RGB.
- Word: `round(gap) ≥ 1` → "19 ahead" (over colour); `≤ −1` → "13 under" (`--t3`); else "on pace" (`--t3`).
- Reset: the week shows "3d 10h"; the five hours "4h 12m"; under an hour "42m" (today's `fmtRemaining`).
- Sentence: "Week: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h" / "5 hours: 3% used, 16% of the window gone, 13 points under pace. Resets in 4h 12m" / "… on pace. …"; no reset known: "Week: 70% used. When it resets is not known"; then (Q7) "Updated 2 minutes ago" and, if stale, "Last known: the live refresh failed (429)".
- No reset known: no tick, no word, no colour.
- One fixture file `scripts/fixtures/usage-pace.json` (about 20 cases: under, on, just ahead, 25 ahead, 40 ahead, 0, 100, no reset, reset in the past, the tick in the first and last segment) is read by `scripts/test-usage-pace.mjs` against `CrundiDS.pace` and by Android's `PacingTest` against `Pacing.kt`; a copy lives at `android/app/src/test/resources/usage-pace.json`, and the Node test fails if the two differ (CRLF normalised).

**When the meters redraw (rule 2).** Only when their output changes: on a usage sample (the SSE `usage` event, the start-up `latest` and live fetch, the existing 90 s `pollStoredUsage` result) the model is worked out again, and `CrundiDS.meter` writes only what differs. The time-driven redraws go: `setInterval(tickResets, 30000)` and `setInterval(updateUsageBadge, 30000)` (`webapp-html.js:19717-19718`) are removed; the tick and the reset text then move when the next sample arrives (at most 90 s apart, and only if a drawn value changed). The `shine` sweep on a change (`.ub-usage.shine`) goes with the old bars. Android the same: recompute on a new `Usage` value, no clock in the top bar.

## 3. Screens and states

Each subsection names the design system section it follows. "Web" is the main page; "Compact" is `/chat/<id>`; "Android" is the app.

### 3.1 Desktop top bar (Layout › Desktop shell; Brand and Cru; P1, P10)

Markup `<header class="ds shl-top" id="topbar">`, 44 high, `--bg0`, hairline `--line` under, left to right:

1. **The mark**: `<button class="shl-mark" id="shl-mark" title="Cru: say Hey Cru, or tap" aria-label="Talk to Cru">` 36 hit area, the head 26 (`headSvg('tb', 'cb-idle')`, its classes kept so Mini finds it, Q6), in a 56 column over the rail. Tap: what `#voice-btn` does today (`voice-open`: `openVoice()`, or the attached Cru). States: unread → `shl-mark__un` 6 sky dot ringed `--bg0`; Cru open → `--bg3`; floating Cru adds a 1 px `--cru-listen` ring. `#voice-btn` is removed.
2. **`crundi / Project ▾`**: the wordmark "crundi" 13/500 (the server's short name today shown in the title stays in the tooltip), "/" `--t3`, then `<button class="shl-proj" aria-haspopup="menu">` with `ds-pic--16`, the name (truncates, min 36: P10 "truncates at every width"), `chevron-down` 14 `--t3` (never truncates). It opens the project menu (3.3). The new-inbox-message flash (Q9a) swaps the name for the message's first line for 3.5 s once.
3. **Jump search**: `<button class="shl-search">` 28 high, `--bg1`, `--line`, radius 8, `search` 14, hint "Jump to a panel, card or chat" truncating, `ds-kbd` "Ctrl K" ("⌘ K" on a Mac); flex up to 320, hidden under 1180 or where it would be under 160. Ctrl K / ⌘ K anywhere opens the jump list (3.9), also when the search is hidden.
4. **Widget chips** `#wg-chips` (the `chip` slot: 28, radius 8, hairline, dot, label `--t3`, value mono `--t1`, optional spark; up to 260; Q23 fold).
5. **A collaborator's** Push and Ask to merge: `ds-btn ds-btn--sm` with `upload` / `git-branch` (only for a collaborator, as today).
6. **Telegram** pill (Q8), only while configured and offline.
7. **Things waiting on you**: `ds-ib ds-ib--count` with `shield` and the count, shown while the count is over 0 (today the button is always there and turns yellow: it keeps its popover `#appr-panel`, restyled as a `ds-menu`-look dialog). Keyboard focus and title as today.
8. **The meters** `ds-meters` (3.2), margin-left auto.
9. **The connection dot** `ds-conn` with a hairline before it (Q8 popover).
10. **The PC app's window buttons** (`#win-controls`, desktop app only): three `ds-ib` with `minus`, `square`, `x`, the last with a `--bad` hover; `-webkit-app-region` as today.

The reconnect line `ds-reconn` sits at the bar's foot.

Folds by window width: under 1180 the search goes; under 900 the meters' pace word and reset go; under 740 the meters' labels become "5h" / "Wk" and the connection word goes; the name truncates last. Under 380 (phone) the wordmark and "/" go.

### 3.2 Usage meters (Usage pacing; P2, P8)

**3.2.1 Desktop**: `ds-meters` holding "5 hours" then "Week" (the mockup's order), each label, track, percent, pace word, and for the week the reset. Hover: the two sentences (2.7). Click: the usage history (3.2.3).

**3.2.2 Phone** (web under 640, Android under 641 dp): in the top bar's free space between the project and the connection dot, `ds-meters` with two `ds-meter--compact` stacked (5h above Wk), one target 44 high. Tap: the meters sheet.

**3.2.3 History**: desktop keeps the modal `#usage-modal` (`webapp-html.js:4063`) with its chart (`renderUsageChart`, 7233), metric toggle and ranges, restyled in place: the modal becomes `ds` (a `--bg2` dialog, radius 12, shadow), the toggle and ranges `ds-seg`, Close a `ds-btn`. Above the chart: both full meters, each with its sentence and its reset time as a date ("Resets Sat 14:00"); under it: Opus and Sonnet weekly when the server sends `weekOpus` / `weekSonnet` (Q9a), then the voice spend blocks as today (`#uc-api`, `#uc-dg`). The chart's entrance animations (`ucRise`, `ucDraw`) end and stay ended; nothing loops. **Phone**: the same content in a `ds-sheet` titled "Usage": the two full meters as rows (label, track, percent, word; under it the sentence 12 `--t2` and "Resets in 3d 10h, Sat 14:00"), then the chart full width with its toggles, then Opus, Sonnet, voice spend. **Android**: the Usage screen (`ui/operations/Usage.kt`) becomes this sheet's content, opened from the meters as a `DsBottomSheet` on the phone and a dialog of the same content on a tablet; the full-screen route stays reachable from Settings where it is today.

**3.2.4 A collaborator** (web): one meter "Access" in the same look: the tick at the share of the access window gone, the fill the share of the token limit used (the over rule applies to the gap between them), the reset "4d 2h left"; no token limit: track with the tick only and "No token limit" in the sentence. As `renderCollabBar` does today, in the new look; no history.

**3.2.5 Failure**: never had a sample: the meters show `--t3` "Usage unavailable" (desktop) or two empty tracks (phone) and the sentence says why; a failed refresh after a good one keeps the last sample, stale (Q7).

*As built (UAT round 4, F344/F345, both clients):* the sheet and the dialog show the account's plan under the two meters, "Max plan" (the server's `subscriptionType` with its first letter capitalised, 12 `--t3`; nothing when it is missing or blank). Never a sample, the sheet's meters give way to one row: "Usage unavailable: <why>", then a small Retry with the refresh icon that loads the usage, its history, the voice spend and the account again (it replaces the old Usage page's Refresh). Retry is never disabled while it loads (a guard and `aria-busy`), so a failed Retry keeps its focus; one that worked hands it to the sheet's Window control (F347). Before the first reading, with nothing failed yet, the sheet says "Claude usage: loading…" with no Retry, as Android's loading state (F348); a first fetch that cannot reach the server is a failure, never loading for ever, in Android's words (ErrorWords.OFFLINE): "Usage unavailable: The server cannot be reached. Check the connection and try again." (F349). The compact chat page shows no usage.

### 3.3 Rail, expanded list, project menu (Layout › Project rail; Patterns › Project icon; P3, P10)

- **Rail** `<nav class="ds ds-rail shl-rail" aria-label="Projects">`: a `ds-rail__it` per project in the person's order (`ds-pic--36` inside; status dot by Q4), then `ds-rail__add` ("Add project", opens today's add-project modal); the foot: App settings (`settings`, only where `NATIVE_CAN` has `settings`, as `#app-settings-btn` today), the names toggle (Q3), Inbox (`mail` + `ds-count`, opens the Inbox tab as today's `#inbox-btn`). Tooltip on an item: "Atlas · 2 of 3 services running · Has scheduled tasks · Factory sprint: needs you" (only the parts that apply). Click selects (`selectProject`), right-click or long-press opens the project menu. Drag to reorder as today (`makeDraggable` + `projectDragHandlers`, the drop line restyled as a 2 `--t1` line), on the rail and in the expanded list.
- **Expanded list** (Q3): 240 wide, rows 36 (`ds-row` with `ds-pic--24`, the name 13/500 truncating, then the marks: `clock` 13 `--t3` for scheduled tasks; `factory` 13, `--warn` when it needs you, `--t3` running; the services as "2/3" mono 12 with `heartbeat` 13, `--ok` while any runs, `--t3` when all are stopped, **still**, never the ECG sweep). The selected row `--bg3`.
- **Project menu** (`ds-menu`, from the rail item and from `Project ▾`): title the project's name, a description line of the marks; items: "Open" (from the rail only), **"Icon…"** (3.10; unavailable with the reason when the server lacks `project-icon-own`), "Remove project…" (multi mode only, as `canRemove` today; asks "Remove Atlas? Its files stay where they are." with Remove (danger) and Cancel; then today's `remove-project` action). From `Project ▾` the menu also lists every project as `menuitemradio` rows (picture 16, name, dot) above a separator, and "Add project" last, so the switcher is a switcher.
- **Status dot**: by Q4 from `terminals` as `renderProjects` works it out today (`webapp-html.js:7585-7591`), plus parked: a project with only parked chats has the hollow dot.

### 3.4 Phone: the project sheet (Layout › Phone; features-that-stay › "the way to the project list")

`Project ▾` on the phone opens a `ds-sheet` "Projects": a row per project (48: `ds-pic--24`, name, status dot, the marks as 3.3, the selected one `--bg3` with a tick), each row with a drag grip (`menu` icon, 24 row icon button, "Drag to reorder") for reordering; long-press a row → the project menu as a sheet (Icon…, Remove project…); then "Add project", "App settings" (where the app has it), "Connect to another server" (Android only). The overlay sidebar, the hamburger and `#sidebar-overlay` go. Android: replaces `ProjectDrawer` (`ui/shell/Shell.kt:560`); on a tablet the rail (3.3).

### 3.5 Tabs (Layout › Tabs; Components › Tab; P3)

`<div class="ds ds-tabs shl-tabs" role="tablist">` 40 high, padding 0 12, hairline under: Workbench, then **"+"** (`ds-ib` `plus`, "Add to the workbench", opens the + menu, 3.12; shown while a project is open), then Git, Files, Kanban, Notes, Mindmap, Media, Panels, Factories, Schedule; then a divider and "This server" (12 `--t3`, the `dsp-group` look), then Services, Docker, Homepool, Workers, Browsers, Info, Secrets, Settings. Each a `ds-tab` (icon 15 + label). Marks keep: Factories' and Secrets' counts as a mono `--t3` count after the label (today's `.secret-badge`), Settings' "Update available" as a 6 `--ok` dot after the label with that title. At the far right, the desktop app's **Browser** toggle (`#brd-toggle`, a `ds-tab`), never folding.

**More**: when the tabs do not fit, the machine tools fold first, from the right (Settings first … Services last), then the project tools from the right (Schedule … Git); Workbench, "+" and the active tab never fold (an active tab that would fold stays in place of the last unfolded one). The folded ones go into a `ds-tab` "More" (`grid` icon, `chevron-down`) that opens a `ds-menu`: the folded project tools, a separator and "This server", the folded machine tools, each with its mark. Fit is measured by the Web shell with one `ResizeObserver` on the tab bar and on mark changes (no timers, no polling), computing from cached widths of each tab.

Which tabs show with no project: as today (`Area.tabs` on Android, the web's own rule).

Phone: no tab bar (3.8).

### 3.6 Panel headers and full screen (Panels; Patterns › Chat panel header, Terminal panel; P4)

One header for every panel kind. **Markup rule (Q14)**: the cell `.term-cell` gets `ds-pn shl-panel` (the frame; no `container` on it: the fold container is the header `.ds-ph`, 2.1; `ds-pn` reads only new names, so it needs no scope of its own: its rule is written as `.ds-pn` with the literal new tokens, which exist on `:root`), the header `.term-head` gets `ds ds-ph`, the terminal input foot gets `ds`; `.term-body` never sits under a `ds` element, so a panel's content keeps today's values until its phase.

| Panel | Icon | Title | Kind | State | Per-panel buttons | "…" menu (Q11) |
| --- | --- | --- | --- | --- | --- | --- |
| Chat (Web chat, C2) | `message-square` | the chat's title, click to rename; the pencil mark "You named this" | "Chat"; a PC chat adds the PC's name, "PC offline" while away | Q12 words | plan pill (`ds-pill--plan`, 2.4: today's four states), Secrets (`key` + count, hidden for collaborators and when unsupported), Text size ("Aa" → a `ds-menu` with A−, the size, A+, Reset) | Split right, Split down, Move left, Move right, Rename, Let Claude name it, Open as a bubble (app), Bring changes back (PC chats) |
| Terminal | `terminal` | the title, click to rename | "Terminal" (+ PC as above) | Q12 words, "Exited" | Text size | Split right, Split down, Move left, Move right, Rename, Let Claude name it (where offered today), Bring changes back (PC terminals) |
| Parked chat | `message-square` | the title | "Closed while idle" | hollow dot | none | Split, Move |
| New pane (launcher) | `plus` | "New panel" | | | none | Split, Move |
| Files, Git, Kanban, Media, Factory | the kind's icon (`WB_KIND_META`) | the kind's name | | | Refresh | Split, Move |
| Mindmap | `mindmap` | "Mindmap" | | | "?" (shortcuts), Refresh | Split, Move |
| Notes | `note` | the page's title or "Notes" | | | Pages, Text size (as today's `headHtmlNotes`) | Split, Move |
| Widget cell (`crundi-widgets.js` `cellHeadHtml`) | `grid` | the widget's title | "Widget" | | refresh (as today) | Split, Move |
| Widget picker cell | `grid` | "Choose a widget" | | | | Split, Move |

Then on every panel: **Pin** (`pin`, "Pin size and position", on: `aria-pressed`), **Full screen** (`maximize`; in full screen `minimize`, "Leave full screen"), **Close** (`x`; two steps for chats and terminals: "Sure?" in `--bad` for 3 s, as today's `term-close-pending` / `disarmClose`; other kinds at once).

**Drag to reorder**: the header's icon is the handle (`cursor: grab`, title "Drag to move"); dragging the header's empty part works too (today's `.term-drag` grip goes).

**Folds**, by the panel's own width (container query on `.ds-ph`, 2.1; written as `(max-width: P − 19px)`: 501 and 341 for every panel, in `ds.css`; the chat's 572, 512, 477, 420 and 377, Web chat's):
- every panel: under 520 the kind goes; under 360 the per-panel buttons, Pin and Full screen join the "…" (close stays);
- the chat panel, by the design's numbers (Q13): under 591 Text size, Pin and Full screen into "…"; under 531 the kind; under 496 the word "Working" (dot stays); under 439 Secrets into "…"; under 396 the title gives way with an ellipsis (min 120 until then). **As built (C2, review round 8):** no 120 floor is written: the title is the header's one shrinking item and the folds free its room first, and a floor left a short title ("Chat") in an empty 120 box; Android drops `titleMin` likewise (through the Director), so the two clients fold the same. The kind also goes on the phone header.

**Full screen** (Panels): hides the top bar, rail and tabs (and on the phone the strip and bottom bar); the panel fills the window on `--bg0`; its header stays with Full screen as "Leave full screen" and Close hidden (as today); a chat's content centres in at most 820 (`.term-cell.pane-full .chat-mount`, phase 3 refines). The page also asks for the browser's full screen as today (`setPaneFull`, `webapp-html.js:9141`), and Esc or the system gesture leaves both. Android: `FullScreen.pane` as today, the header the same.

**Phone**: the header is 48 (`--h-row`), title 15/500; tools are "…" and Close only; "…" opens the panel's sheet (`ds-sheet`): the per-panel buttons as rows, then Pin (switch row), Full screen, the "…" menu's items, Close panel last (`--bad`). A chat's sheet keeps today's items in this order now: Secrets for this chat (count), Text size, plan, Rename, Let Claude name it, Open as a bubble, Bring changes back, Pin, Full screen, Close panel; phase 3 adds Context, Agents, Commands, Scheduled messages and Enter sends. **As built (C2, the one order on every client):** the per-panel tools in the header's order (Show the plan, Secrets for this chat, Text size), then Pin and Full screen, then the "…" items in Q11's order (Split right, Split down, Move left, Move right, Rename, Let Claude name it, Open as a bubble, Bring changes back), then Close last; the compact page (Q20) and Android's bubble sheet keep the rows they share in this same order (plan, Secrets, Text size, Rename, Let Claude name it, Bring changes back, …, Close chat), and Android's PaneMenu follows it. The armed Close reads "Tap again to close the chat" / "… the terminal" (Q20's words).

**Where the person was (as built, O-4, web)**: the workbench comes back to it after a reload, a restart of the server and a switch of project. Kept per project on the device (`crundi_wb_place`): the shown panel (the strip's chip), the focused chat or terminal, the grid's scroll, and a panel over the whole screen (which returns as the page's own cover; the browser gives its full screen only to a press). It is put back in the first drawing, with no motion and without taking the focus. A panel that is gone falls back to the first, and is taken up again if it comes back before the person goes elsewhere. A link, a notification or Cru opening a chat wins and becomes the place. A widget's pane keeps its slot in the layout until its list has been read. Each chat opens where its reader stopped (`crundi_chat_at_<id>`: the entry at the top and how far into it; nothing while it is followed at its newest message; 30 days); the compact page does so for its own reload only (`sessionStorage`). Written on a change, a scroll once it stops, never on a clock.

### 3.7 Terminal panel input (Patterns › Terminal panel; P5, P9)

The shared `#term-input-bar` and `#term-tool-panel` (`webapp-html.js:3842-3876`) are removed, with `syncInputBar` (9933) and every caller. Each terminal cell gets its own foot, built in `renderTermGrid` with the cell, `<div class="ds ds-composer shl-tin">` at the panel's foot, padding 8:

- the field on top: `<textarea class="ds-composer__text shl-tin__text" rows="1" placeholder="Type to this terminal">`, Geist Mono 12, grows to 40% of the panel, then scrolls; the settings' New line key (Shift+Enter or Ctrl+Enter, `webapp-html.js:9491`) still applies; drafts are per terminal (kept in memory per terminal id while the page lives);
- the tools row `ds-composer__bar` under it: on the phone (Q1 `wantsKeyTools()`) a **keyboard** `ds-ib` first ("Key tools", `aria-expanded`) that opens the tray above the field; **Attach** (`paperclip`, "Attach a file (uploads to crundi_attachments)"), with today's upload progress row (name, bar, percent) above the field; spacer; on the desktop the hint "Ctrl Enter sends" (`ds-kbd` Ctrl, `ds-kbd` Enter, 12 `--t3`); **Send** as `ds-split`'s plain half (`ds-split__main` alone, `send`, "Send to terminal"). An empty Send sends Enter (Android does today; the web the same now).
- **Key tray** (`ds-keys`): Esc, Tab, Shift Tab | Ctrl C, Ctrl Z, Ctrl A, Ctrl E, Ctrl D, Ctrl L, Space | Home, End, Up, Left, Enter, Right, Down, as `ds-kbd--key` 32 high; arrows by the set's `arrow-up` turned, 12. Each sends to this panel's terminal (`termSendKey` with this cell's id). The tray's state is per device.
- **Hold ring** (`ds-ring`): a long press on the terminal output, as today's `openRadial` (`webapp-html.js:10315`), in the new look.
- "Select" and "Scroll to bottom" over the output stay, as `ds-btn--sm` and `ds-ib` (`arrow-down`).
- The "Layout" key that sat in the tray goes to the Workbench sheet (Q2).
- Dropping a file row or a panel item onto a terminal's field inserts the path there (today's `wbDropTargetAt` target `#term-input` becomes `.shl-tin__text` of that cell).
- A chat cell has no terminal foot (its composer is its own, phase 3).

Android: `TermInputBar` / `TermToolPanel` (`ui/workspace/terminal/TermTools.kt`) in the same look (`DsComposerField`, `DsKeyTray`, `DsHoldRing`), the gear toggle becoming the keyboard button; the "Layout" switch leaves the tray (Q2).

### 3.8 The phone shell (Layout › Phone; P6, P8)

Under 640 (web) / 641 dp (Android):

- **Top bar 48** (`shl-top`): mark (48 column), `crundi /` (gone under 380), `Project ▾`, the stacked meters (3.2.2), Things waiting on you (only while over 0), the connection dot (no word). The reconnect line at its foot.
- **Open-panels strip 44** (`ds-strip`), on the Workbench only: a chip per open panel of this project in layout order (dot by Q4 for chats and terminals; the title), the shown one selected; at its right end a `ds-ib` "…" ("Workbench") opening the Workbench sheet: Add a panel (the + menu's kinds as rows), Layout: One at a time / All stacked (Q2), Share the width out again (as today's Fit), and the layout presets as rows (today the web phone offers them in the + menu as well; on one-at-a-time they decide how panels are grouped into columns, the same tree as the desktop).
- **One panel** full width, `--bg0`, no border; the header 48 (3.6). Swiping it sideways moves to the next or previous chip (Columns); in Stack all panels scroll vertically and a chip scrolls to its panel.
- **Bottom bar 60** (`ds-nav`): Workbench, Kanban, Git, Inbox (count), More. Each opens that tab (Inbox the Inbox view). Hidden while the keyboard is up (`visualViewport`, as today's keyboard room rule at `webapp-html.js:272`) and in full screen.
- **More** (`ds-sheet` "More"): "Jump to…" (Q5); then the project tools not in the bar (Files, Notes, Mindmap, Media, Panels, Factories with its count, Schedule); "This server" (Services, Docker, Homepool, Workers, Browsers, Info, Secrets with its count, Settings with its update dot); then, when they apply: Widgets (the chips as rows, Q23), Things waiting on you (count), Push your branch and Ask the owner to merge (a collaborator), Telegram offline, What's new.
- **Panel sheets**: 3.6 Phone.
- Empty workbench (no project): the empty state of 3.12, with the bottom bar.

Android: `ShellScaffold` (`ui/shell/Shell.kt:121`) becomes this: `ShellTopBar` (48), the strip over the workbench (replacing the `ColumnIndicator` thumb), `DsBottomNav`; `AreaTabs` (the top icon strip) goes on the phone; on a tablet the desktop shell (Q22). The drawer's red unread dot on the menu button goes (Inbox has its count in the bottom bar).

### 3.9 Jump search (Q5; P1)

Opened by Ctrl K / ⌘ K, the top bar's search, or More › Jump to…. Groups in this order, each only when it has matches, at most 8 per group (a "Show 12 more" item expands): Panels (open in this project), Chats (title, project, state word; live first, then parked), Cards (Kanban cards of this project: title, column), Projects, Tabs. Matching: case-insensitive, every word of the query in the title (or the project for chats). Enter: a panel → focus it (phone: show it); a chat elsewhere → `goToChat`; a card → the Kanban tab with the card opened (today's open-card path); a project → `selectProject`; a tab → `switchTab`. Empty query: the last five places gone to, then the open panels. No match: "Nothing matches "foo"". Android: the same list in `DsJumpSheet`, from More and from a hardware keyboard's Ctrl K.

### 3.10 Icon… sheet and crop (Patterns › Project icon; I6, I7)

From the project menu. Desktop: a dialog in the sheet's look (`ds` dialog 400 wide); phone and Android: a `ds-sheet` / `DsBottomSheet`, titled "Icon for Atlas":

- the current picture at 64 (`ds-pic--64`) and its source in 12 `--t2`: "Your own", "Found in assets/icon_512x512.png" (`iconFoundAt`), or "Letters";
- **Upload an image** (`ds-btn`, `upload`), or **Replace** when one is set: opens the file picker (accept `image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,.ico`); a file over 2 MB is refused before upload ("The picture is over 2 MB"); then the crop view (`ds-crop`) in place of the picture, with **Save** (primary, busy "Saving…") and Cancel;
- **Remove yours** (`ds-btn--danger`, only when the source is "Your own"): at once, then the sheet shows what is found or the letters;
- errors from the server in `--bad` under the buttons, in its words.

After a save or a removal the state broadcast brings the new URL; every client's rail, switcher, lists, compact page header and notifications show it (the URL changed, so no cache holds the old one). Android's notification icon cache (`Icons.kt`) keys on the URL too.

### 3.11 The other top bar features (features-that-stay › Shell)

| Feature | Desktop web | Phone web | Android |
| --- | --- | --- | --- |
| Reconnect line and words ("Reconnecting", "Still trying. Crundi may be restarting", "This device is offline", "Connected again") | `ds-reconn` + `#reconn-say`, the logic at `webapp-html.js:10679` unchanged | same | `DsReconnectLine` from `ReconnectLine` (`Shell.kt:681`), same words and timings |
| Connection dot | 3.1 item 9 | 3.8 | `DsConnection` |
| Telegram | Q8 | More row + connection sheet | Q8 |
| Collaborator Push / Ask to merge | 3.1 item 5 | More rows | cannot (Q10) |
| Things waiting on you + its panel | 3.1 item 7, `#appr-panel` as a dialog | top bar while over 0 + More row; the panel as a sheet | the same; today's dropdown as a sheet |
| PC app window buttons | 3.1 item 10 | n/a | n/a |
| What's new tour | auto once per version (unchanged); its overlay is phase-neutral | same; More row to replay | auto once, Settings to replay (unchanged) + More row |
| App settings (in the app) | rail foot | project sheet row | project sheet row (opens `SettingsActivity`) |
| Cru (the mark) | 3.1 item 1 | same | `RobotHead` becomes the still mark (no blink loop at rest), opens `VoiceActivity` |
| New inbox message flash | Q9a, new | same | as today, in the new look |

### 3.12 Empty workbench, the + menu, layout presets, the launcher

- **Empty workbench** (no project): the placeholder in the system's look: `terminal` 20 `--t3`, "Select a project to open the workbench" 13 `--t2`, "Or add a new project" with a `ds-btn` "Add project"; on the phone the same, with the bottom bar. Android's `EmptyState` the same words (today "Pick a project").
- **+ menu** (`#wb-add-menu`, a `ds-menu` from the tabs' "+"): Terminal, Files, Git, Kanban, Notes, Mindmap, Media, Factory, Panel (Android adds Browser, Q9c), a separator, "Share the width out again" (today's "Fit to screen"; title as today), "Layout" with the five presets (2 columns, 3 columns, 2×2 cross, Left + right split, Top + bottom split) as a submenu (a second `ds-menu` opened from the item, its `lay-ic` drawings kept). Android gains the presets (Q9b).
- **Empty leaf** (`emptyLeafHtml`, 8476) and Android's `EmptySlot`: kind chips as `ds-btn--sm`, Split right, Split down, Remove pane, in the new look.
- **Launcher** (Q24): Empty shell; Claude in UI mode or in a terminal, each with Skip permissions; Runs on (this server or a PC): `ds-btn` (UI mode primary), the skip halves as `ds-btn` with `shield`, Runs on as a `ds-seg`; no drift, no caret blink, on web and Android.
- **Parked card's body** is phase 4; only its header is 3.6.

### 3.13 The compact chat page (Layout › Phone: "uses the chat panel pattern alone"; P4, P10, Q19, Q20)

`src/chat-page.js` + `app/vendor/crundi-chat-page.js`, owned by Web chat:

- `<div id="cp-head" class="ds ds-ph shl-cph">` 48 high: Back (`chevron-left`, "Back"; in the app's bubble "Put the bubble away" as today), `ds-pic--24` (the project's picture or letters, `#cp-mark`), the title 15/500 with the pencil mark (Rename stays in the sheet, as today), under it (`#cp-sub`) the state dot (Q4), project, PC and state word 12 `--t2`; then "…" (`ds-ib`) only. The lock (`#cp-lock`) and the PC button (`#cp-pc`) move into the sheet as rows (the design's phone header is "…" + close; here Back is the close). At 641 and wider (a desktop browser on `/chat/<id>`) the header is the desktop chat panel header: Secrets and Text size as buttons, "…", no Pin or Full screen (no workbench), Back.
- `#cp-menu` becomes a `ds-sheet` (phone) / `ds-menu` (wider) with Q20's rows.
- `#cp-conn` becomes `ds-reconn` with the same words; the page has no top bar, so the line sits at the header's foot, as today.
- `#cp-factory` ("Part of a factory · Open the live graph") and `#cp-ask` stay, as a `ds-row--click` and a `--warn-dim` row.
- Loads `crundi-ds.js` (2.5).
- Android's bubble header (`ChatHeader`, `ui/chats/Chat.kt:436`) and its sheet (`chatMenu`, `ui/chats/ChatMenu.kt`) match this.
- **As built (C3):** Back stays first at every width (a page's Back does not move), so at 641 and wider the order is Back, picture, title, state, Secrets, Aa, "…". The state words are Q12's; an idle chat has the green dot and no word. Put away and Text size are rows of the "…" list (Q20 as built), and Text size opens A−, A+ and Reset to 13 px as a sheet on the phone and a menu wider, sharing the workbench's per-chat size. The armed wording is Q20's. The rename box, the PIN box and the side question's box are the shared `ds-field` and `ds-composer`.

### 3.14 Android, screen by screen

| Screen | Today (Android) | Becomes | Components |
| --- | --- | --- | --- |
| Scaffold | `CrundiApp.kt`, `ShellScaffold` (`Shell.kt:121`) | 3.8 on the phone, 3.1/3.3/3.5 on a tablet (Q22); everything inside `DsTheme` for the shell's own composables only (panel bodies keep `CrundiTheme`, Q14) | `DsTopBar`* (shell-local), `DsRail`, `DsBottomNav`, `DsStrip` |
| Top bar | `ShellTopBar` (`Shell.kt:180`), `UsageBackdrop` (362), `TopBarRight` (253) | 3.1 / 3.8: the still mark, `Project ▾`, `DsMeters` compact, approvals, `DsConnection`, `DsReconnectLine`; usage badge, mic and Panels count go (Q6, Q7, Q23: the Panels count becomes the More sheet's Widgets rows; on a tablet the chips) | `DsMeters`, `DsConnection` |
| Projects | `ProjectDrawer` (`Shell.kt:560`) | the project sheet (3.4), the rail on a tablet; adds Remove project, drag to reorder, Icon… | `DsBottomSheet`, `DsRow`, `DsProjectPicture` |
| Tabs | `AreaTabs` (`Shell.kt:469`), 42 high icons | phone: bottom bar + More; tablet: grouped `DsTabs` with More | `DsBottomNav`, `DsTabs`, `DsMenu` |
| Workbench | `WorkbenchScreen` (`Workbench.kt:86`): Columns pager, Stack | the strip + one panel (Columns) or Stack (Q2); the Workbench sheet; adds Pin and the presets | `DsStrip`, `DsChip` |
| Pane header | `PaneHeader` (`PaneFrame.kt:109`), `PaneMenuBody` (226) | `DsPanelHeader` with 3.6's order; the pane menu as the panel sheet | `DsPanelHeader`, `DsPanelFrame` |
| Terminal input | `TermInputBar`, `TermToolPanel`, `TermRadial` | 3.7 | `DsComposerField`, `DsKeyTray`, `DsHoldRing` |
| Usage | `ui/operations/Usage.kt` | the meters sheet (3.2.3) | `DsPacingMeter` |
| Icon… | none | 3.10 | `DsCropView`, `DsProjectPicture` |
| Bubble header | `ChatHeader`, `chatMenu` | 3.13 | `DsPanelHeader` (phone form) |
| Jump | none | 3.9 | `DsJumpSheet` |

\* shell-local composables live in `ui/shell/`, not in `ui/ds/`.

## 4. Every shell feature of today, on every client, and its place

Rule 1's list for this phase: what today's shell does on any client (walked in `src/webapp-html.js`, `src/chat-page.js`, `app/vendor/crundi-chat-page.js` and `android/.../ui/shell`, `ui/workbench`, `ui/workspace/terminal`, `ui/chats`), with its home in the new shell. "new" marks a client that does not have it today and gains it. UAT checks this table row by row, side by side.

| Feature today | Web desktop | Web phone | Compact page | Android phone | Android tablet |
| --- | --- | --- | --- | --- | --- |
| Logo / Cru (mic button on web and Android) | mark, 3.1 | mark | n/a (chat only) | mark | mark |
| Cru unread (Android count, web voice screen dot) | mark dot + tooltip count | same | n/a | same | same |
| Project name, switch project | `Project ▾` menu | project sheet | project in the sub line | project sheet (was drawer) | `Project ▾` |
| Project picture in the top bar | `ds-pic--16` | same | `#cp-mark` | same (was 18 dp) | same |
| New inbox message flash in the project name | new | new | n/a | kept | kept |
| Usage bars (5 h, week, over-pace slice) | meters 3.2.1 | stacked meters | n/a | stacked meters | meters |
| Usage "updated" badge, stale | Q7 | Q7 | n/a | Q7 | Q7 |
| Usage history chart (web modal, Android Usage screen) | modal 3.2.3 | meters sheet | n/a | meters sheet | dialog |
| Opus / Sonnet weekly, voice and Deepgram spend | in the history (Opus, Sonnet new) | same | n/a | in the sheet (Deepgram where the web has it) | same |
| A collaborator's access meter | 3.2.4 | same | n/a | cannot (Q10) | cannot |
| Widget chips (web) / Panels count + popover (Android) | chips, Q23 | More › Widgets | n/a | More › Widgets | chips |
| Telegram badge | Q8 | More + connection sheet | n/a | new | new |
| Collaborator Push / Ask to merge | top bar | More | n/a | cannot (Q10) | cannot |
| Things waiting on you (count, panel) | top bar | top bar while > 0, More | `#cp-ask` (its own requests) | top bar | top bar |
| Connection badge / dot | `ds-conn` | dot | header sub line state | dot | dot |
| Reconnect line and words | `ds-reconn` | same | `#cp-conn` as `ds-reconn` | `DsReconnectLine` | same |
| PC app window buttons | top bar right | n/a | n/a | n/a | n/a |
| What's new tour | unchanged + new steps (Q21) | same + More row | n/a | unchanged + More row | same |
| Project list: picture, name, status dot | rail / expanded list | project sheet | n/a | project sheet | rail |
| Services heartbeat "N of M running" | expanded list + tooltip, still | sheet rows | n/a | sheet rows (now "N of M") | rail tooltip + list |
| Scheduled tasks mark, factory mark | expanded list + tooltip + menu head | sheet rows | n/a | sheet rows | same |
| Remove project | project menu | project menu sheet | n/a | new | new |
| Drag to reorder projects | rail + list | sheet grip | n/a | new (sheet grip) | new |
| Collapse the project list | names toggle (Q3) | n/a (sheet) | n/a | n/a | new |
| Add project | rail add | sheet row | n/a | sheet row | rail add |
| App settings (in an app) | rail foot | sheet row | n/a | sheet row | rail foot |
| Connect to another server | n/a | n/a | n/a | sheet row | sheet row |
| Inbox with count | rail foot | bottom bar | n/a | bottom bar (was drawer footer + menu dot) | rail foot |
| Tabs (all 18; Android has 16: no Homepool, Workers tabs; they are Settings pages there) | grouped + More | bottom bar + More | n/a | bottom bar + More | grouped + More |
| Tab marks (Factories, Secrets counts, Settings update) | tab / More menu | More rows | n/a | More rows | tab / More |
| Browser drawer toggle (desktop app) | tab bar right | n/a | n/a | n/a | n/a |
| "+" add to workbench, kinds | + menu | Workbench sheet | n/a | Workbench sheet | + menu |
| Fit to screen / Share the width out again | + menu | Workbench sheet | n/a | Workbench sheet (as Fit) | + menu |
| Layout presets (5) | + menu › Layout | Workbench sheet | n/a | new | new |
| Phone column layout switch (web "Layout" key, Android columns/stack) | n/a | Workbench sheet (Q2) | n/a | Workbench sheet | n/a |
| Empty workbench | 3.12 | 3.12 | n/a | 3.12 | 3.12 |
| Empty pane (split, remove, kind chips) | 3.12 | 3.12 | n/a | 3.12 | 3.12 |
| Launcher (shell, UI mode, terminal, skip, runs on) | 3.12, still | same | n/a | same | same |
| Panel: rename (click title) | header | sheet + title tap | sheet | sheet + title tap | header |
| Panel: "You named this" / Let Claude name it | header mark / "…" | same | header mark / sheet | same | same |
| Panel: state badge (working, needs input, waiting, exited) | Q12 state | same | sub line | same | same |
| Panel: plan pill | per-panel | sheet row | sheet row (Show the plan) | sheet row | per-panel |
| Panel: Secrets for this chat (count) | per-panel | sheet row | sheet row | sheet row | per-panel |
| Panel: text size A− / reset / A+ | Text size | sheet row | n/a today (phase 3) | sheet row | Text size |
| Panel: split right / down | "…" | sheet | n/a | sheet | "…" |
| Panel: move left / right (Android) | "…" new | sheet new | n/a | sheet | "…" |
| Panel: drag to reorder | header icon / empty part | n/a (strip order follows layout) | n/a | handle as today | header |
| Panel: pin | header | sheet switch row | n/a | new | new |
| Panel: full screen | header | sheet | n/a | sheet | header |
| Panel: close in two steps | header | sheet row | sheet (Close chat, Q20) | sheet | header |
| Panel: Open as a bubble (app) | "…" | sheet | n/a | sheet | "…" |
| Panel: Bring changes back (PC) | "…" | sheet | sheet row (was a header button) | sheet | "…" |
| Panel: Ask on the side (Android) | phase 3 (chat header menu) | phase 3 | sheet row new (Q20) | sheet | sheet |
| Panel: refresh (non-widget) | per-panel | sheet | n/a | sheet | per-panel |
| Mindmap "?" | per-panel | sheet | n/a | new | new |
| Notes header (pages, text size) | per-panel | sheet | n/a | as today, new look | same |
| Terminal input (field, attach, upload progress, Send) | panel foot | panel foot | n/a | panel foot | panel foot |
| Key tools (17 keys) | n/a (owner, 13 Dec) unless touch (Q1) | tray | n/a | tray | tray |
| Hold ring | n/a unless touch | yes | n/a | yes | yes |
| Select switch, scroll to bottom | yes | yes | n/a | yes | yes |
| Drop a path onto the terminal input | field | n/a | n/a | n/a (no drag of rows today) | n/a |
| New line key setting (Settings › Terminal) | applies to the field | same | n/a | as today | same |
| Jump search | new | new (More) | n/a | new (More) | new |
| Your own project icon | new | new | shows it | new | new |
| Compact page header: back, mark, title, by-mark, dot, project · PC · state | n/a | n/a | 3.13 | bubble 3.13 | bubble 3.13 |
| Compact page menu (Q20) | n/a | n/a | sheet | sheet | sheet |
| "Part of a factory · Open the live graph" | n/a | n/a | kept | as today in the bubble, if present; otherwise new | same |
| Double back to exit (Android) | n/a | n/a | n/a | kept | kept |
| Back button handling (web, `webapp-html.js:12509`) | kept: closes the top sheet or menu first | same | kept | system back | system back |

Additions to `docs/build/features-that-stay.md` (Shell): the new-inbox-message flash in the project name (Android); Move left / Move right in a pane's menu (Android); Opus and Sonnet weekly cards in Android's Usage screen; the collaborator's access meter in the top bar (web); the Browser pane kind (Android); "Connect to another server" (Android); the double back to exit (Android); the browser drawer toggle at the tab bar's end (desktop app); the New line key applying to the terminal input (web); dropping a path onto the terminal input (web). They are in that file now (added with this spec).

## 5. Nothing drawn while idle (rule 2): what goes, and the check for every part

Today's shell loops that run on a still screen, all removed in this phase:

| Where | Loop | Fix |
| --- | --- | --- |
| `webapp-html.js:3450` | the connected badge's `connPulse` (infinite) | `ds-conn`: a still dot |
| `webapp-html.js:563` | the services heartbeat's ECG sweep (infinite while any service runs) | a still `heartbeat` icon in `--ok` |
| `webapp-html.js:965`, `985` | the launcher's `chatDrift` and caret blink | still (Q24) |
| `webapp-html.js:19717-19718` | 30 s timers redrawing the reset bars and "updated" | removed (2.7) |
| `webapp-html.js:374` | the usage bar's `shine` on change | goes with the bars |
| Android `RobotMark.kt:60-80` | the head's endless blink and transition at rest | the mark is still at rest; it may show a state only while Cru is working (phase 5) |
| Android `Launchers.kt:248-251` | the UI Mode hero's drift and caret | still |
| `app/vendor/crundi-mini.js` | the sleeping Mini's "z" (`cm-rise`) every 1.3 s while it sleeps on screen | as built (Director, F220): it plays a fixed number of times and stops |
| `app/vendor/crundi-mini.js` | the endless scenes: `queueLoop` (a message waiting), `sitLoop` (a suggestion), the compact-press loop | as built (Director, F278, F291): six rounds, then `holdStill`, a settled pose and `doze()` with no timer: nothing is drawn until a newer behaviour wakes it. Finite walks in and out are accepted until phase 5 |
| Android `ui/mini/MiniHost.kt` | `host.tick()` every 400 ms forever | as built: the 400 ms watcher poll runs only while the app is on screen (it sleeps while the app is away) and draws nothing; it cannot wait on an actor because the poll is what starts Mini's outings. Accepted by the Director for phase 2 only; Mini and its poll are retired in phase 5 |

What may loop, only while its state lasts: the live dot on a working chat (rail, chips, headers), a busy button's spinner, the reconnect sweep while reconnecting. Hidden with `display: none` / `hidden` or not composed, never by opacity or transform; none under reduced motion.

Every part's checks include: no `setInterval`, `requestAnimationFrame` loop or infinite animation added to the shell; anything measured (tabs' More fold, strip scroll) runs on `ResizeObserver` or an event, never a timer; `CrundiDS.meter` and the panel header write the DOM only when a value changed; Android composables read no clock in the shell (`FixedClock` in tests) and `AtRestTest` / `WorkbenchRestTest` find no running animation at rest. Today's polls that are not drawing stay as they are (`updateTgBadge` every 15 s, presence every 25 s, `CrundiNative.seen` every 3 s); the Telegram poll writes the DOM only when its answer changed.

## 6. Server changes, complete list

- `src/project-icon.js`: `looksLikeIcon` takes JPEG and WebP; new `ownIcon(dataDir, alias)`, `saveOwnIcon(dataDir, alias, buf)`, `removeOwnIcon(dataDir, alias)`, `ownIconUrl(alias, rec)`, `svgHasScript(buf)`; `projectIconUrl` gains the own case.
- `src/project-store.js`: the own-icon record file (`project-icons-own.json`), read once and cached as `iconsCache` is; `getOwnIcon(alias)`, `setOwnIcon(alias, rec | null)`; `listProjects` adds `iconSource`, `iconFoundAt`.
- `src/webapp.js`: the two routes of 2.6 beside `GET /api/project-icon` (5179); `GET /api/project-icon` serves own first; `lookForIcon` / `lookOnceForIcons` skip a project with its own; `DELETE /api/projects/:alias` removes the own icon; `GET /api/projects` and the state strip `iconFoundAt` for a collaborator. The routes take their handler from a new `src/project-icon-routes.js` (`handleOwnIcon(req, res, { principal, dataDir, getProject, broadcast })`) so the test drives it with a fake request.
- `src/client-version.js`: `'project-icon-own'`.
- `src/design-system.js`: exports `SHELL_CSS` (reads `src/design-system/shell.css`).
- Nothing else: no usage, jump or shell endpoint (the jump search reads what the clients have, 3.9). `MIN_CLIENT` and `MIN_SERVER` unchanged.

Backwards compatibility: an older client meets an own icon through the same `GET /api/project-icon` URL and shows it; it never sees the new fields. A newer client on an older server finds no `project-icon-own` and shows Icon… unavailable with the reason; a 404 or 405 from the new routes is "not supported by this server" (Android `routeMissing()`).

## 7. Parts and ownership

Order: **round 1** Design system (D1 to D3) and Web chat's server part (C1) and Android's baseline and components (A0, A1), in parallel; **round 2** Web shell (W1 to W9), Web chat (C2, C3) and Android (A2 to A8), in parallel, building on round 1. Design system's round 2 is the docs and the style page pictures (D4).

### Design system

| Part | Files | Done when (traced) |
| --- | --- | --- |
| D1 Components | `src/design-system/ds.css` (the 2.4 components), `app/vendor/crundi-ds.js` (2.5), `scripts/check-syntax.mjs` if a file is added | P2, P8, P6, P4, P9 look; P10 reach; T13, T11 extended |
| D2 Icons and shell stylesheet | `src/webapp-html.js` **only** the `ICON_PATHS` block (`const ICON_PATHS = {` to its `};`, line 4848 region); `src/design-system.js` (`SHELL_CSS` export) and an empty `src/design-system/shell.css` with its header comment, plus, in `src/webapp-html.js`, `SHELL_CSS` added to the existing `design-system.js` import and the one line `${SHELL_CSS}` directly after `${DS_CSS}` | 2.3; Web shell then owns `shell.css` |
| D3 Pacing model and tests | `scripts/fixtures/usage-pace.json`, `scripts/test-usage-pace.mjs`, `package.json` (`scripts.check`: the new tests, after `test-design-system.mjs`), `scripts/test-design-system.mjs` (T6, T11 for the new classes) | P2 numbers; T12, T13 |
| D4 Style page and docs | `src/style-page.js` (the new components on `/dev/style`; the layout preview `src/style-layout.js` is frozen and not edited), `docs/design-system.md` (Decided in phase 2: every answer to section 0, the breakpoint, the fold numbers as built), `docs/build/redesign-2.md` (as built) | the style page pictures in `$SHARED/screens/style/` |

### Web shell

`src/webapp-html.js` by section (anchors at `8c8ca055`; a section is from its marker comment to the next marker):

| Part | Region of `src/webapp-html.js` (and other files) | Done when |
| --- | --- | --- |
| W1 Top bar, Cru mark, connection, reconnect, Telegram, approvals button, collaborator buttons, window buttons | HTML `#topbar` (3733 to 3770); CSS `/* ─── The mark */` (136), `/* ─── Reconnecting */` (157), `/* ─── Top Bar */` (334 to 460), the top bar rules in `/* ─── UI polish pass */` (3445 to 3452) and their reduced-motion lines (3588); JS `showApp` (7449 to 7503, the Telegram badge), `// ─── Reconnecting line` (10679), `// ─── Approvals inbox` (11183, the button and panel only), `// ─── A collaborator's own actions` (11290); `src/design-system/shell.css` | P1, P10 (name truncation, reach, `crundi-ds.js` loaded: the one `<script>` line, after the vendor scripts block) |
| W2 Meters, meters sheet, history | HTML `#usage-bg` (inside the top bar) and `#usage-modal` (4063 to 4094); JS `// ─── Claude usage meter` (5559 to 5803), `// ─── Usage history chart` (5804) and `openUsageModal` to `setupUsageModal` (7072 to 7364); CSS `#usage-modal` / `.uc-` rules (3352 to 3375); the three timers at 19717 to 19719 | P2, P8 |
| W3 Rail, expanded list, project menu, project sheet, Icon… sheet and crop | HTML `.sidebar` (3772 to 3786); CSS `/* ─── Sidebar */` (468), `/* ── Project initial-avatar */` (499), `/* ─── Collapsed sidebar rail */` (701), the sidebar lines of `/* ─── Mobile */` (2252 to 2269); JS `// ─── Projects` (7514 to 7647), `// ─── Sidebar project reordering` (7648 to 7684), `// ─── Sidebar` (11492), `// ─── Add Project Modal` (11524, the opener only) | P3 rail, I6, P10 |
| W4 Tabs and More, + menu, layout presets | HTML `#tab-bar` and `#wb-add-menu` (3788 to 3832); CSS `/* ─── Tab Bar */` (1615 to 1660); JS `// ─── Tabs` (11654 to 11728) | P3 tabs |
| W5 Panel frame and headers of every non-live kind, full screen, empty leaf, launcher | CSS `/* ─── Terminal Area */` (739 to 999) except the rules Web chat owns (below), `/* ── Launch grid */` (1000), `/* ─── Mosaic layout */` (1409), `/* ── Mobile mosaic */` (1571 to 1614); JS `// ─── Terminal grid` (8122 to 8688: `renderTermGrid`, `emptyLeafHtml`, the launcher), `headHtmlWidgetPick` (8734), `pinBtnHtml` and `headHtmlNotes` (8829 to 8844), `headHtmlPanel` (8975 to 8986), `headHtmlParked` (9013 to 9027), `headTools` (9119 to 9134), `// ─── One pane over the whole screen` (9135 to 9200), `// ─── Mosaic workbench layout` (9743 to 10314); `app/vendor/crundi-widgets.js` (`cellHeadHtml` only); the header builder `panelHeadHtml({ icon, title, kind, state, buttons, more, pin, full, close })` that Web chat calls (written first, its signature as here) | P4 |
| W6 Terminal panel input, key tray, hold ring | HTML `#term-tool-panel`, `#term-input-bar` (3842 to 3876, removed); CSS `/* ─── Terminal overlays */` (2324) and `/* ─── Tool Panel */` (2476 to 2532); JS `syncInputBar` and `fitTerm` (9933 to 9950), `mountXterm` (9469 to 9582, the foot only), `termSendKey` and `// ─── Mobile radial` (10290 to 10412), `// ─── Drag a workbench-panel item onto a terminal` (10413 to 10678, the input target only) | P5, P9 |
| W7 Phone shell | CSS `/* ─── Mobile */` (2250 to 2323, the shell lines), `/* ─── Room for the on-screen keyboard */` (272); new markup for the strip, the bottom bar, the More sheet and the Workbench sheet beside `#tab-bar`; JS `isMobileTerm` (8134, replaced by `isPhone` / `wantsKeyTools`) | P6, P8 |
| W8 Jump search | new JS section `// ─── Jump search (phase 2)` placed directly before `// ─── Event Delegation` (16386); its keydown listener there | P1 jump |
| W9 Event delegation | `// ─── Event Delegation` (16386 to 17004): Web shell owns the switch; Web chat adds its new cases in one block at the switch's end, marked `// Web chat (phase 2)` | |

Also Web shell: `src/design-system/shell.css` (after D2), `app/vendor/whatsnew/<version>/` (Q21, the steps), `scripts/test-shell.mjs` (T14) and its line in `package.json` (after D3's, in round 2).

### Web chat

| Part | Files and regions | Done when |
| --- | --- | --- |
| C1 Project icon server | `src/project-icon.js`, `src/project-store.js`, `src/project-icon-routes.js` (new), `src/webapp.js` (the routes beside 5179, `lookForIcon` 1777 to 1790, `GET /api/projects` 5164 to 5174, `DELETE /api/projects/:alias` 5233 to 5266), `src/client-version.js`, `scripts/test-project-icon.mjs` | I1 to I5, I8 |
| C2 Chat and terminal live headers | `src/webapp-html.js`: `planTagFor`, `planTagHtml` (8994 to 9012), `// ─── Secrets pre-authorised for one chat` through `updateLiveCellHeads` and `applyChatMeta` (9249 to 9468), `NATIVE_CAN` to `nativeChatBtns` (9201 to 9248); CSS: every rule whose selector starts `.term-plan-tag`, `.tby-`, `.chat-secrets-btn`, `.csb-`, `.term-kind-tag`, `.term-agent-badge`, `.term-status-dot`, `.term-title` (in the Terminal Area block) moves to a new block `/* ─── Live panel headers (phase 2, Web chat) ─── */` placed directly before `/* ─── Interactive browser panel ─── */` (1385); calls Web shell's `panelHeadHtml` | P4 chat folds (Q13) |
| C3 Compact chat page | `src/chat-page.js`, `app/vendor/crundi-chat-page.js`, `scripts/test-chat-page.mjs` (9 scripts, the new ids) | 3.13, P10, Q19, Q20 |

Web chat does not edit `app/vendor/claude-chat.js` in this phase (the chat body is phase 3).

### Android

All of `android/`. Builds against sections 2 and 3 of this document.

| Part | Files | Done when |
| --- | --- | --- |
| A0 Baseline | `$SHARED/screens/android-before/` (the shell and workbench pictures of today, for UAT's compare) | first |
| A1 Components | `ui/ds/`: `DsPacingMeter.kt`, `DsPanelHeader.kt`, `DsStrip.kt`, `DsBottomNav.kt`, `DsRail.kt`, `DsProjectPicture.kt`, `DsJumpSheet.kt`, `DsKeyTray.kt`, `DsHoldRing.kt`, `DsCropView.kt`, `DsConnection.kt`; `ui/ds/Pacing.kt` (the 2.7 model); `ui/theme/DsDimens.kt` (2.2); `ui/icons/IconPaths.kt` regenerated after D2, `android/tools/icons-extra.json` | 2.4, 2.7 |
| A2 Scaffold, top bar, meters | `ui/shell/CrundiApp.kt`, `Shell.kt`, `ShellData.kt`, `RobotMark.kt`, `api/LiveShellSource.kt` (Telegram status, `iconSource`), `ui/operations/Usage.kt` | P1, P2, P7, P8 |
| A3 Projects | `Shell.kt` (`ProjectDrawer` → sheet / rail), `ui/chats/ProjectMark.kt` (`MarkTile` → `DsProjectPicture`), reorder and remove calls in the API layer | P3 |
| A4 Tabs, bottom bar, More | `ui/shell/Area.kt`, `Shell.kt` (`AreaTabs`), `ui/nav/Navigation.kt` | P3, P6 |
| A5 Workbench and pane headers | `ui/workbench/Workbench.kt`, `PaneFrame.kt`, `WorkbenchController.kt`, `Launchers.kt`, `Mosaic.kt` (presets), `WorkbenchRoute.kt` | P4, P6 |
| A6 Terminal input | `ui/workspace/terminal/TermTools.kt`, `Terminals.kt`, `TerminalView.kt` | P5, P9 |
| A7 Icon… and the bubble header | new `ui/shell/ProjectIconSheet.kt`, `api/` (the two routes), `ui/chats/Chat.kt` (`ChatHeader`), `ui/chats/ChatMenu.kt`, `Icons.kt` (cache by URL) | I7, 3.13 |
| A8 Tests and pictures | `src/test/...` (8.2 of this document), `$SHARED/screens/android/` | P7 |

Not touched by anyone: `native-v2/`, `native-gpui/`, `src/style-layout.js`, `app/vendor/claude-chat.js`, every tab's screen code.

House rules that bite here: `src/webapp-html.js` is one template literal (no bare newline in browser JS, even in comments; `\\n` in strings as today); every new class prefixed `ds-` or `shl-`; icons from `ic()` / `DsIcon`, never emoji; nothing pushed, tagged, merged; dev Crundi on its own port (4791 to 4799 for this run; 4790 is taken by something else), stopped by PID.

## 8. Tests

### 8.1 `npm run check` (Windows-safe: every file read normalised `\r\n` → `\n` before comparing; temp folders passed as both `HOME` and `USERPROFILE`; nothing needs bubblewrap)

| # | Test | It checks |
| --- | --- | --- |
| T12 | `scripts/test-usage-pace.mjs` (D3) | `CrundiDS.pace` (the vendor file loaded in a `vm` context) against every case of `usage-pace.json`: tick position, fill, over colour, word, sentence; the Android copy is identical |
| T13 | `scripts/test-design-system.mjs` (D1, extended) | T6 inert and T11 coverage for every new class of 2.4; the new components' reduced-motion twins; `ds-reconn`'s sweep and `ds-dot.is-live` are the only infinite animations in `ds.css`; `crundi-ds.js` new functions exist and use no `setInterval` |
| T14 | `scripts/test-shell.mjs` (Web shell) | in the rendered main page: no `#term-input-bar`, no `#term-tool-panel`, no `#voice-btn`, no `.hamburger`; `crundi-ds.js` loaded once; `PHONE_MQ` is `(max-width: 640px)` and `max-width: 768px` appears in no shell section (the sections of 7, by marker); `shell.css` selectors start with `.shl-` or `.ds` and it has no `infinite` animation, no `:root` and no `container` on `.shl-panel` (the fold container is `.ds-ph`); the main page's shell sections contain no `setInterval(tickResets` / `setInterval(updateUsageBadge`; every tab of today is in the tab bar and in the More sheet's list; the bottom bar has the five items in order; the project menu has Icon… and Remove project; `ICON_PATHS` has the 2.3 names |
| T15 | `scripts/test-project-icon.mjs` (C1, extended) | in a temp data folder and a temp project folder: upload PNG, JPEG, WebP, SVG, ICO (each accepted), a 2 MB + 1 body (413), a non-square or tiny one (400), an SVG with a script (400), a collaborator (403), an unknown project (404); order own > found > letters; while own is set `findProjectIcon` is not called (a spy on the folder read) and removing it searches again; the URL changes on replace and on remove; `DELETE /api/projects/:alias` removes the own file and record; **the project folder's every file (name, size, mtime, sha1) is identical before and after upload, replace, remove and project removal, and nothing was created in it**; served SVG carries the sandbox CSP and `nosniff`; `iconFoundAt` stripped for a collaborator |
| T16 | `scripts/test-client-version.mjs` (existing) | passes with `'project-icon-own'` added |
| | `scripts/test-chat-page.mjs` (C3, edited) | 9 scripts, `crundi-ds.js` first; `#cp-head` carries `ds`; the sheet's rows of Q20 by `data-do`; no `#cp-lock` / `#cp-pc` in the header |
| | `scripts/test-whatsnew.mjs` (existing) | the new edition is not ahead of `package.json` |

### 8.2 Android (`testPlayDebugUnitTest`, through `flock /tmp/crundi-build.lock`, `--no-daemon`)

- `PacingTest` (the fixture), `DsShellComponentsTest` (sizes and states of A1's composables), `ProjectIconApiTest` (the two routes, 404/405 → not supported), `ShellTest` (phone vs tablet at 640 / 641 dp; bottom bar items; More's list equals the tabs; Remove and reorder call the API), `TermInputTest` (the 17 keys send today's bytes, `TermKeyMap`).
- Pictures (`exportScreens` to `$SHARED/screens/android`): `shell2-top`, `shell2-top-stale`, `shell2-meters-sheet`, `shell2-projects`, `shell2-project-menu`, `shell2-icon-sheet`, `shell2-icon-crop`, `shell2-more`, `shell2-strip`, `shell2-workbench-sheet`, `shell2-panel-header` (chat, terminal, files; folds at 359 / 438 / 495 / 530 / 590 dp), `shell2-panel-sheet`, `shell2-terminal`, `shell2-terminal-tray`, `shell2-terminal-ring`, `shell2-bubble-header`, `shell2-jump`, and the same at a tablet width (`-tablet`). Existing `ShellScreens`, `WorkbenchScreens`, `WorkbenchPieceScreens` are updated to the new shell.
- `AtRestTest` and `WorkbenchRestTest` extended: the shell at rest (top bar, rail, strip, bottom bar) runs no animation and reads no clock.
- Disk: `df -h /` before the first Gradle run; under 20 GB free, clean first and say so. The shared Android build folder of phase 1's 11 (links removed before every handoff).

### 8.3 Browser checks (not in `npm run check`: they need Chrome and a dev Crundi)

`scripts/ui-self-check.mjs` gains a shell set: at 1440, 1024, 768, 641, 640, 390 and 360 wide: the top bar never overflows and the project name truncates last (P10); the tabs' More holds exactly the tabs that do not fit, Workbench and the active one never; the panel header folds at the container widths of 3.6 (exact pixel checks at 359/360, 519/520 and the chat's five); touch areas at 390 do not overlap a neighbour (P10 reach); the meters' tick lands in its segment; Ctrl K opens and Esc closes the jump list; the crop gives a square PNG; nothing animates after 2 s on a still screen (`document.getAnimations()` is empty or only live dots of working chats). Pictures go to `$SHARED/screens/web/` (desktop and phone, every state of 3) and the compact page's to `$SHARED/screens/chat-page/`.

### 8.4 Each "Done when" line

| Done when | Parts | Proof |
| --- | --- | --- |
| Every item of the phase card and the icon card passes | all | P1 W1 W8 A2 · P2 D1 D3 W2 A2 · P3 W3 W4 A3 A4 · P4 W5 C2 A5 · P5 W6 A6 · P6 W7 A4 A5 · P7 A0 to A8 · P8 W2 W7 A2 · P9 W6 A6 (Q1 answered) · P10 W1 W3 D1 C3 · I1 to I5, I8 C1 (T15, T16) · I6 W3 · I7 A7; each with its pictures and T12 to T16 |
| Web, compact page and Android the same, side by side at desktop and phone width | UAT | section 4 row by row; `$SHARED/screens/web`, `chat-page`, `android` (and `-tablet`) compared; every difference a finding |
| No existing feature discontinued | all, UAT | section 4 and `features-that-stay.md`'s Shell, Terminal panel and chat header items, each checked on each client |
| Nothing drawn while idle | review | section 5, line by line in the code; T13, T14's static checks; `AtRestTest`; the browser check's `getAnimations()` |
| `npm run check` and Android unit tests pass; Windows | all | both outputs in the handoffs; the Windows rules of 8.1 read in the tests' code |
| UAT green, then the owner's try | UAT, Director | the run's findings empty; the owner on a dev Crundi and the app |

## 9. Resources

- One dev Crundi per department at a time, on a free port in 4791 to 4799 (`ss -ltn` first; 4790 is taken), `--dev`, bound to 127.0.0.1, stopped by PID; never the live server, never `~/.local/share/crundi`.
- No new npm dependency (the crop is canvas, the meters are markup). Never `npm install` in a branch folder: link `$RUN/main/node_modules`.
- Android: one Gradle run at a time through the lock, the shared build folder in `$RUN/build/android` as in phase 1 (§11 there), Android tests once per round plus A0's baseline. No Rust in this phase.
- Scratch in the run's notes folder, deleted when done.

## As built: UAT round 1 decisions (Director, 15 Dec)

- **F199, the `ds` scope in two panel bodies:** the launcher (`.term-launch`) and the empty leaf (`.mosaic-empty`) carry `ds`, an exception to Q14 accepted because this phase restyles both (3.12, Q24). No other panel body does.
- **F221, stale at desktop widths:** "last known" in words at every width from 641; the 6 dot only on the phone (640 or less). **F330 (UAT round 3):** the words stay beside the stacked pair too (fold 3); they are the last fold of all (6, after the connection's word and the Telegram pill), taken only if the row truly cannot fit, and then the dot shows. Both clients. **UAT round 4:** the words sit 16 after the stacked pair (Android's MetersGap); the connection with its dot alone is still a 28 square, its dot centred (Android's `widthIn(min = HSm)`); and the fit keeps the bar's own right padding of 8, which the row's last item could run into before the bar itself overflowed. With the fullest bar (stale, the Telegram pill, approvals, two chips, a short name) the dot shows only at the narrowest desktop widths: 641 to 646 on the web, 641 to 644 on Android, the 2 between them being how each draws "Widgets 2" and the words, not a size of either (scripts/shell-check.mjs holds 641, 644 and 660).
- **F182, Icon… while capabilities are unknown:** unavailable on both clients, with its reason, until the capabilities arrive.
- **F162, one reset format:** "Resets in 4h 8m, Sat 14:00", the day and a 24-hour time, mono for the figures only, on both clients.
- **F225, the old sidebar choice:** carried over to the rail's names toggle (the old names-shown choice opens the expanded list).
- **F220, the web's sleeping Mini:** its "z" plays a fixed number of times and stops (rule 2); Mini goes in phase 5.
- **F231, two removals stand:** no 5-hour reset in the top bar (2.4: only the week shows its reset; the 5 hours' is in its sentence and the meters sheet), and no key tools on the desktop (the owner's decision of 13 Dec; Q1: the tray and hold ring follow touch and the phone).
- **F165, focus when a menu or sheet opens:** `CrundiDS.openMenu` / `openSheet` give the first item focus, with its ring, only when opened from the keyboard (or `{ keyboard: true }`); opened by a pointer or a tap the layer holds focus itself, with no ring. Android: no focus indication after a touch, the same.
- **F167, menus beside their source:** `CrundiDS.openMenu(trigger, menu, { beside: true })` opens to the trigger's right (its left where there is no room), top to top, for the rail item's project menu.
- **F300, the usage chart's ticks (UAT round 2):** on both clients the day ticks sit on local midnights whose day number (local days since the epoch) is a multiple of the step, step = ceil(48 / px per day), so every day, every other day, or fewer on a narrow Month; a span of a day or less is cut in quarters.
- **F307, F311 and F314, one Esc does one thing in a full-screen pane:** the page leaves full screen on an Esc only when nothing else used it (an open menu, sheet or dialog, Rename, a terminal, and the chat's slash list, agent and task list, mode dialog and voice mode, which mark the Esc they use), deciding after the key's whole dispatch. In the browser's own full screen the browser takes Esc itself; where the Keyboard Lock API exists (Chromium) the page asks for Esc while a pane is full (holding Esc still leaves), and where it does not (Firefox, Safari) Esc leaves the browser's full screen and the pane with it, as a browser limit. The PC client and a refused full screen have no such limit.
- **F278 and F291, Mini and rule 2 (UAT round 2):** Mini's endless scenes play six rounds, then hold still and doze (no frame until something new happens); its finite walks are accepted until phase 5.

## As built: Android differences the Director accepted (14 Dec)

- The tablet's Usage dialog keeps Close in view while it scrolls (the web dialog scrolls with it); the same controls either way.
- The usage history chart has no hover tooltip on Android; the web has one only where there is a mouse, so the phones match.
- "Connect to another server" stays Android only (Q9a: a browser has one server).
- "Ask on the side" in a chat pane's "…": Android has it, the web pane menu does not. By rule 1 the web gains it (capability `chat-aside`), as a UAT finding for Web chat.
