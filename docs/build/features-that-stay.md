# Features that stay

13 Dec 2026, redesign phase 1. What today's app has that `docs/design-system.md` and the layout preview (`/dev/style/layout`) do not show yet.

Why this list: the owner's rule for every redesign phase says an existing feature stays even if neither the design system nor any mockup shows it; it just gets restyled to match. The agents and background commands were the first such gap to be noticed. These are the others found so far. Each one stays, is restyled in the phase that rebuilds its screen, and is written into `docs/design-system.md` when it is. None is an open question.

What this list is: a list of what was found, not a proof that nothing else is missing. It was made in phase 1 by reading today's code (`app/vendor/claude-chat.js`, `src/webapp-html.js`, `src/claude-ui.js`, `src/webapp.js` and the other vendor scripts) against the design document; the Design system lead looked up 40 of its items by their words in the code and UAT's tester another 35, and UAT added eight things from a sampling of three areas (marked "UAT"). It covers the chat panel, the terminal panel and the shell, not every tab. The run kept it in its shared folder as `features-that-stay.txt`; this is the same list, in the repo so later phases have it. The phase that rebuilds a screen still starts from what that screen does today.

## Chat panel (phase 3; the header items with the panel headers in phase 2)

Header

- The plan pill ("plan", "planning") and the plan panel it opens (waiting for your approval, approved, sent back).
- The title: click to rename; the mark "You named this" and "Let Claude name it".
- Split right and Split down; drag to reorder; Close in two steps ("Sure?"); on Android, open as a floating bubble.

Composer

- While working, Send reads "Queue"; the queue drawer of lines waiting (taken back by a click or the Up arrow) and its "sent" state; "Shown trimmed" on a long queued or sent line (UAT).
- Stop in two taps ("Sure?").
- Upload progress (name, bar, percent); dropping and pasting files and images.
- Slash-command autocomplete.
- The session id chip (click to copy); the total cost; the ended chat ("Session ended").
- The unsent message is kept per chat and comes back (UAT).
- Send later: the triggers "Turn ends" and "Limit resets", the limit-warmer note, the project's list of scheduled messages with cancel.
- Voice: tap for voice mode and hold to talk; slide to cancel; the live line of what was heard with Switch and Not now; paused while Cru listens; in voice mode the replies are spoken (UAT).
- The permission mode "Don't ask" ("Never asks. Anything not already allowed is refused."). Decided on 13 Dec: it stays, as the fifth of six modes; `docs/design-system.md` has it now.

Conversation

- Go to the newest message, with its dot when something new arrived.
- The suggestion ("Suggested, tap to send") and the recap ("While you were away", "Where this chat stands").
- The goal bar (the condition, checks, clear) and the "Goal not yet met" entries.
- Copy on hover for code, links and paths; file paths that open in the file viewer.
- The "Compacting the conversation" row; error and notice rows; the turn's result line (time and cost).
- Author labels on messages (Owner, Crundi) where a collaborator is in the chat.
- The thinking block that folds; tool calls grouped and folded; the TodoWrite checklist.
- What Claude shows in a chat: pictures that enlarge (previous and next on Android), video and audio players, a file to download, a live frame (UAT).

Cards in the transcript

- The permission card: Allow, Allow always, Deny; its answered and escalated states ("by Cru", "Carry on without this").
- The PC job card: the PC, the state, the command, the output's tail, Cancel.
- "Bring changes back" from a chat on a PC: the look first (file by file, sizes, tick boxes), then the pull; on the workbench and on the compact chat page (UAT).
- The factory result card: summary, changed files, the full diff, Merge, Request changes, Keep branch, Discard, Send to the Director, Undo.

## Terminal panel (phases 2 and 3)

- Rename, split, drag to reorder and the two-step Close, as on the chat's header.
- Text size on a terminal, with its Reset.
- Upload progress.
- On a phone: the "Select" switch for selecting text, and "Scroll to bottom".
- On a phone: the switch for the column layout of the workbench (it sits among today's keys).
- The launcher of a new pane: Empty shell; Claude in UI mode or in a terminal, each with Skip permissions; Runs on (this server or a PC).
- In Settings, restyled with Settings in phase 7: Terminal, New line key (Shift+Enter or Ctrl+Enter) (UAT).

Not a gap: the key tools on the desktop are left out by the owner's decision of 13 Dec.

## Shell (phase 2)

Top bar

- The Telegram badge ("tg: offline").
- A collaborator's two buttons: push your branch, ask the owner to merge it.
- "Things waiting on you": the approvals button with its count and its panel.
- The reconnect line: "Reconnecting", "Still trying. Crundi may be restarting", "This device is offline", "Connected again".
- The PC app's window buttons (minimise, maximise, close).
- The What's new tour (UAT).

Projects

- On a phone, the way to the project list (today a button that opens the sidebar over the page).
- Collapsing the list.
- On a project: the services heartbeat ("N of M services running"), the mark for scheduled tasks, the factory's mark; Remove project; drag to reorder.
- App settings, on Android.

Tabs and workbench

- Marks on tabs: Factories, Secrets, and "Update available" on Settings (the design document's count badge is for the Inbox only) (UAT).
- The "+" menu: add a Terminal, Files, Git, Kanban, Notes, Mindmap, Media, Factory or Widget panel; "Share the width out again"; the layout presets (2 columns, 3 columns, cross, left-right, top-bottom).
- Refresh on panels other than widgets; Mindmap's "?" for its shortcuts; the Notes header (Pages, text size).
- The empty workbench ("Select a project to open the workbench").

Found in redesign phase 2 (Tech lead, 14 Dec; their places are in `docs/build/redesign-2.md`, section 4)

- Android: the new-inbox-message flash in the project name (3.5 s); Move left and Move right in a pane's menu; the Opus and Sonnet weekly cards on the Usage screen; the Browser pane kind; "Connect to another server"; the double back to exit.
- Web: a collaborator's access meter in the top bar (the share of their access window gone and of their token limit used); the browser drawer toggle at the tab bar's end (desktop app); the Settings' New line key applying to the terminal input; dropping a file row or a panel item onto the terminal input to insert its path; the usage "updated" time and the "last known" state (web and Android).

## Kanban and Factory (phase 7)

- The Factory panel of a running factory, on a phone: Pause, Stop and Run detail, the run's Phase, Handoffs and Cost, and the flow view (Canvas). The approved spec's phone panel (`mockups/factory-redesign.html`, `#bench` at phone width) shows none of them, and the layout preview's `#factory` at 390 follows it. Every client has the same features, so phase 7 gives them a home on the phone (the panel's "…" sheet is the likely one).
- A danger button with no box (the spec's Stop): the shared button has no such variant on the web or on Android yet (`docs/build/redesign-1.md`, 6.2, Button). Phase 7 needs it built first.

Notes on the layout preview, left as drawn (the page is frozen at phase 1; the reviewer's, 14 Dec). Phase 7 builds these screens from the document and the approved spec, not from the preview:

- Factory tree: a row's kind ("manager", "round 2 of 3") sits 3 px after its name in the preview (a space); the spec has 6.
- Factory tree on a phone: a row is 53 high in the preview where the spec draws 50 (the system's 1.6 line height on the phone).
- Kanban panel: its toolbar (Add task, Trash, History, Board | List) cuts Board | List in a panel under about 400 wide (seen at 367). The real toolbar needs a fold for a narrow panel.
