# Redesign plan

How the design in `docs/design-system.md` (mockup: `mockups/workbench-alt-controls.html`) gets built, one phase per run of the **Crundi redesign** factory. Each phase is a kanban card in Backlog. The web UI, the compact chat page and the Android app move together in every phase (one release, parity). The native client follows in its own phase once the web shape has settled.

Rules for every phase:

- Base branch `dev`; runs merge back into `dev`. Nothing is pushed, tagged or released by the team.
- Old CSS variable names stay as aliases until the last phase that reads them is done.
- Backwards compatible both ways: new endpoints or optional fields, named in CAPABILITIES; an older server makes a newer client say "not supported by this server".
- `src/webapp-html.js` is one template literal: no bare newlines in browser JS, even in comments.
- Flat icons from `ic()` / `ICON_PATHS`, never emoji.
- Every class a phase adds carries a component prefix (the mockup broke on reused names).
- A genuinely new user-visible feature gets a What's new step at release time; the Manager lists which are due.

## Before the redesign

| Card | Why first |
| --- | --- |
| Worker PC: factory step fails when the run's commit is not on GitHub | Factory steps on the PC (Android and native builds) depend on it. A normal Board runner card, not a redesign phase |

## Phases

| Phase | Builds | Backlog cards it closes |
| --- | --- | --- |
| 1. Foundations | Tokens with aliases, Geist and Geist Mono bundled, the shared prefixed components (buttons, icon buttons, pills, segmented control, tabs, fields, keycaps, menus, sheets, switches, cards, rows, status dots, badges), a living style page in dev, the Android theme (colours, type, shapes) matching | |
| 2. Shell | Top bar (mark as Cru's button, jump search Ctrl K, segmented pacing meters, connection), rail, grouped tabs with "More" folding, panel headers with fixed tool order and "…" folding, full screen, the bottom message bar removed, the phone shell (open-panels strip, bottom bar, sheets), Android's equivalents | |
| 3. Chat panel | Messages, tool rows, diffs, the composer bar (permission mode menu, model, context meter, send key, voice, Stop and queue, split Send with Send later and the scheduled row), header tools (secrets popover, text size), the phone sheet, the compact chat page, Android | A chat title the person typed always stays over Claude's automatic titles · Chat icons · Homepool requests answered in the chat · Android app: an upload error in a chat can't be closed |
| 4. Sessions | Parked chat card and token gauge against the model's window (model table with the model list), resume chooser restyled, Android | Resume chooser: show each session's last chat title |
| 5. Cru | The mark becomes Cru (unread dot, open state), Mini and the old Cru wordmark retired, floating / docked / phone forms, side panels side by side with the browser drawer, the field with segmented usage rings, Android | Cru: remember unsent input text · Cru: hide workings by default · Cru: improve animation performance · Cru browser_do scroll like a real user |
| 6. Widgets | `kit.css` with aliases, GUIDE.md, the crundi-widgets skill, the slot frames (chip, dock, inline, cell, tab), chips as rows in the phone Panels sheet, `widget_render` frames | |
| 7. Everything else | Kanban, Factory, Git, Files, Notes, Mindmap, Media, Panels, Schedule, Services, Docker, Homepool, Workers, Browsers, Secrets, Info, Settings, Inbox restyled with the shared components; old variable aliases removed where nothing reads them | |
| 8. Native client | In native-v2/ (the tree the release builds the installers from; native-gpui/ is the older attempt and stays untouched). The native client's theme tokens and shared controls follow the system; the shell, chat, sessions, Cru and widgets match phases 2 to 6 | Native client chat: the "earlier messages" note doesn't wrap · Native client chat: a queued message shows twice · Native client: factory pane shows stale state after switching project · Native client: keep running projects cached · Native client browser: copy and paste don't work · Native client browser: touch emulation should give real touch input · Native client Cru: a message while Cru is closed doesn't wake it · Native client Cru: takes too long to wake · Native browser: lower drawing lag (GPU frames) |

Order matters: 1 before everything; 2 before 3 to 7; 3 before 4; 8 last. Phases 6 and 7 can swap.
