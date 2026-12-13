# Roadmap: server work, then the redesign

Every card on the crundi board has a place here, and the Backlog is ordered to match: top to bottom is the order of work. Two stages:

- **Stage A, server and platform first.** Fixes and features that live in the server, the worker or the release, built in today's look, on the **Stage A (Fable)** factory: a Manager, a Developer and a Reviewer, all on Fable. Each run's change request names the cards it builds (one or several, in order); the Manager takes them one at a time. Factory branches (A8) is the one big item and is best given a run of its own.
- **Stage B, the redesign.** UI-side fixes and features ride with the redesign phase that rebuilds that screen, so nothing is built twice. One phase per run of the **Crundi redesign** factory, started from the Factories tab with the phase card as the brief (never by moving a phase card to To do).

Spec: `docs/design-system.md`. Mockup: `mockups/workbench-alt-controls.html`. The web UI, the compact chat page and the Android app move together in every phase; the PC client (`native-v2/`) follows in phase 8.

## Stage A: server and platform

| # | Card | Why here |
| --- | --- | --- |
| A1 | Empty Shell fails on the server: "node-pty is not available" | Release pipeline: the next update brings the broken build back. Needs a restart (owner) and a dev release |
| A2 | Worker PC: factory step fails when the run's commit is not on GitHub | Factory steps on the PC (Android and native builds in Stage B) depend on it |
| A3 | Worker PC chat: one unreadable file makes the chat hang 10 minutes | Server copy to the PC; fail fast and skip unreadable files |
| A9 | Worker PC chat: show_image, show_file and other path-taking tools look on the server, not the PC | Worker and server: the PC uploads the files a call names before it is relayed. Done after A3, in the same area; numbered A9 because it was added later |
| A10 | Worker PC chat: "Bring changes back" previews files and size, can leave big files behind, shows progress | Worker and server pull, with its screen on web and Android in today's look (PC client in phase 8). Done after A9; numbered A10 because it was added later |
| A4 | A chat title the person typed always stays over Claude's automatic titles | Server title logic |
| A5 | Resume chooser: show each session's last chat title | Server title source; the chooser is restyled in phase 4 |
| A6 | Cru browser_do scroll: scroll like a real user | Tool behaviour, no screen |
| A7 | Worker PCs: storage stats and cleanup (server and worker side) | The worker reports storage and takes cleanup commands, the server exposes them. Its screens come in phase 7 (web) and phase 8 (PC client) |
| A12 | Stage A run 1 follow-ups: scroll after a cancelled wheel tick, output-path tools in PC chats, chat records kept while a PC folder exists, stale browser profiles in /tmp, the phone Select button over A+ | Small issues run 1 left open; done first in run 2, before A8. Numbered A12 because it was added later |
| A8 | Factory: branches (departments), with a Director | Full design: `docs/factory-branches.md`. The top Manager becomes the Director (its chat stays in the workbench). A person made a manager in the factory's design gets a department at once and can have branches; its Finish reports to its parent. Each branch is its own loop and can be sent out again as soon as it returns; an employee belongs to one department. The Director messages anyone, a manager only its own department; escalations and permissions go to the nearest manager, then up. Each department is drawn as its own framed flowchart. Recovery from restarts, crashes, pauses and resumes is exact, proven by fault-injection tests. Engine, validator, editor and run view on the web and Android in today's look; phase 7 restyles them, phase 8 brings them to the PC client |
| A11 | Claude Code: raise the pin from 2.1.321 to 2.1.340 and handle its breaking changes | Server: accept-edits now asks before `mv` (allow it for factory employees and collaborators), auto mode's new `is_error` exit and MCP browser blocks, `isSynthetic` on relayed mid-turn messages, background work ending when the host is gone, exact-name `.mcp.json` approvals. Tested on the dev Crundi before the pin moves. Last in Stage A: nothing breaks while the pin stays; numbered A11 because it was added later |

## Stage B: the redesign

| Phase | Builds | Cards it closes |
| --- | --- | --- |
| 1. Foundations | Tokens with aliases, Geist bundled, shared prefixed components, living style page, Android theme | |
| 2. Shell | Top bar (mark as Cru, jump search, pacing meters; on the phone the two meters stacked), rail, grouped tabs, panel headers, full screen, no bottom bar, phone shell, Android | Project icon: set your own (the folder is not searched while it is set; the project's files never touched) |
| 3. Chat panel | Messages, tool rows, diffs, composer bar, header tools, phone sheet, compact chat page, Android | Chat icons · Homepool requests answered in the chat · Android: an upload error in a chat can't be closed |
| 4. Sessions | Parked card, token gauge against the model's window, resume chooser restyled, Android | |
| 5. Cru | The mark becomes Cru, Mini retired, floating and docked, side by side with the browser, segmented usage rings, Android | Cru: remember unsent input text · Cru: hide workings by default · Cru: improve animation performance |
| 6. Widgets | kit.css, GUIDE.md, crundi-widgets skill, slot frames, Android | Call widgets "widgets" everywhere (the UI still says "Panels") |
| 7. Everything else | Kanban, Factory (including the Director and manager nodes, department frames and the branch run view, as in the design system), Git, Files and the other tabs; worker storage and cleanup screens in the server's worker list; Settings: PIN and PC lock moves from Cru › Voice assistant to its own Access section; old aliases removed | Inbox: copy a message (long-press select, Copy button) · (screens of A7 and A8) · Git tab: several repositories and repositories in sub-folders · Git tab: full git management with a branch graph (checkout, merge, cherry-pick, rebase, stash, tags) · Factory: a department's Finish can continue into more steps of its parent's branch |
| 8. PC client (`native-v2/`) | The system's tokens and controls; shell, chat, sessions, Cru and widgets as in phases 2 to 6; worker storage and cleanup screens; factory branches (Director, managers, departments, branch run view); widgets called widgets, not panels; inbox copy; your own project icon; Git tab with several repositories and the branch graph; a department's Finish continuing in the editor and run view | PC client crashes when adding a project · Rust PC client: "compact and resume" leaves the UI stuck · Settings › This PC as a worker doesn't open · Queued message shows twice · "Earlier messages" note doesn't wrap · Factory pane stale after switching project · Keep running projects cached · Copy and paste in the browser drawer · Touch emulation gives real touch · A message while Cru is closed doesn't wake it · Cru takes too long to wake · Lower drawing lag (GPU frames) · Settings parity: Cru › Tickers and triggers, Access › PIN and PC lock (auto lock) · Browser drawer: the Server network never applies (the proxy preference is refused) · Windows: slow first start · Windows: spinners don't turn · Web pages: global widgets one copy across projects, 10 min grace and 5-page cap (settings), warm browser option |

## Two rules over every phase (owner, 13 Dec)

- **Every client matches.** The web page, the compact chat page (the phone's bubble), the Android app and the PC client (`native-v2/`) show the same screens with the same layout, controls, wording, states and behaviour, as the design system and the mockups give them. Today they do not, the phone most of all. A phase is not done while one client differs; differences are findings, compared screen by screen against the mockup at desktop and phone width. Where one client cannot do something, it says so plainly, never a different design. (The PC client follows in phase 8, but to the same screens.)
- **Graphically fast.** Smooth scrolling, opening, resizing and animation on every client: 60 frames a second on an ordinary phone and PC, no jank or layout jumps, nothing drawn while idle (no frames when nothing changes), animations capped and paused when off screen, reduced motion respected, long lists virtualised, images and widgets loaded lazily. Each phase measures it (frame times while scrolling the chat, opening panels and running the phase's animations, idle CPU and GPU; on the web with the browser's performance tools, on Android with its frame stats, on the PC client with its frame journal), and a regression is a blocking finding. A VM is never the judge.

## Keeping track

- Runs are started by Claude when the owner asks ("start the next one", "start phase 3"): Stage A cards with factory_start on the Stage A (Fable) factory, the cards named in the change request, Stage B phases with factory_start on the Crundi redesign factory, the phase card's checklist as the brief. Claude follows the run, answers or relays the Manager's questions, and reports back; the owner tries each phase and merges.
- The board is the tracker: Backlog in this order, the card in work in In progress, finished cards in Done. A phase run moves its own card and every card it closes.
- A new card is placed here when it is added: in Stage A if it lives in the server, the worker or the release; otherwise in the phase that rebuilds its screen. Update this file and put the card in the matching place in Backlog.
- Rules for every run: base branch `dev`; nothing pushed, tagged or released by a team; backwards compatible both ways; no bare newlines in browser JS in `src/webapp-html.js`; flat icons; every new class prefixed; old CSS variable names kept as aliases until phase 7; every client matches; graphically fast (both rules above).
