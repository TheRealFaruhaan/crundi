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

Found in redesign phase 3 (Tech lead, 16 Dec; their places are in `docs/build/redesign-3.md`, section 4)

- Transcript: a selection stays inside the conversation (Select All picks the log, not the page); the scroll position kept when a panel moves; following the bottom with the phone's keyboard; the "Thought for ~12k tokens" chip and a thinking block folding itself 5 s after it ends; a tool's result cut at 6000 characters; subagent rows never folded into a group; media kept in view while its group is folded; "Starting Claude…"; the exited notice and the disabled composer ("Session ended").
- Media in the chat: pictures that enlarge with previous and next; video (Android rotates it full screen); one sound at a time; a file's Download (Android saves it to Downloads); a live frame with "Open on YouTube" (the provider's name).
- Long press on touch: Open and Copy for a path, a link and a code block (Android today; the web gains it).
- Questions: the orphaned question ("This question outlived the session that asked it…") answered as a message; half-made answers kept per chat and restored; Skip sends Claude Code's own deny words.
- Permissions: "Allow always" only when Claude Code offers suggestions; the escalation words (to the factory's Gatekeeper, or "Sent to the project owner").
- Composer: drafts per chat and per project, carried across a wake (Android adopts a project draft into a new chat); a dropped local path is inserted on the same machine and uploaded otherwise; a picture pasted from the phone's keyboard; ↑ on the top line takes back the queued message; "Claude already has it" when a take-back was too late; "Shown trimmed" on a long queued message.
- Voice: the mic shared between chats (one listens at a time); paused while Cru listens; "Cru is listening. Switch to this chat?" with Switch and Not now; spoken replies in voice mode; the "voice input:" prefix on what was spoken.
- Schedule: a new time defaults to 30 minutes ahead; the "next" mark on the first; the notes when a time is past or the limit warmer is off; the count on Android's schedule button (9+), now on the rows and the sheet row.
- Agents and commands: a dismissed agent kept for 90 days on the server; the agent's own transcript view; "Dismissing one does not stop it".
- Android: an asleep chat and "waking…", a send that wakes it; the chat watchdog that resyncs a stale socket; the factory line ("Part of a factory · Open the live graph", also on the compact page); the PC bar (its PC and branch, Bring changes back) inside a pane.
- Compact page: the secret asks bar (`#cp-ask`).
- The session id (copy) and the chat's total cost; Mini in the chat (`CrundiMini.attach`, Android `MiniChat`).

Client differences found in phase 3 (each a finding; section 4 of `redesign-3.md` closes it)

- The web and compact page have no model menu (a label only); Android has one.
- Android has no goal bar (it draws only the "Goal not yet met" entries) and no "Compacting the conversation…" row.
- Android lists Bypass only when it is the current mode and never lets you choose it; the web offers it only in a chat started with Skip permissions.
- An upload error is a toast on the web and the compact page, and a banner on Android that cannot be closed.
- Android dismisses agents all at once only; the web per row too.
- Android's PC bar exists only there.
- The chat's cost on the web is set from history only and never follows a turn.

## Terminal panel (phases 2 and 3)

- Rename, split, drag to reorder and the two-step Close, as on the chat's header.
- Text size on a terminal, with its Reset.
- Upload progress.
- On a phone: the "Select" switch for selecting text, and "Scroll to bottom".
- On a phone: the switch for the column layout of the workbench (it sits among today's keys).
- The launcher of a new pane: Empty shell; Claude as a Chat or in a Terminal, each starting in the default permission mode set in Settings › Chats (phase 3, 3.12: the Skip permissions halves were removed on every client by the owner's decision of 15 Dec; Bypass checks stays in each chat's mode menu and as a default); Runs on (this server or a PC).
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

## Sessions and parked chat (phase 4)

Found by the Tech lead, 18 Dec, from today's code on every client; their places are in `docs/build/redesign-4.md`, section 4.

Parked pane and asleep chat

- A parked pane keeps its id, slot, title and who named it, icon, permission mode, model, effort and PC, and comes back in place (or under another id when its own is taken, and the screen follows it).
- Parked by idleness (Settings' auto-park minutes, only while nobody is at that project), by hand ("Put away", the chat's "…" and the compact page), or by a restart; a scheduled message keeps a chat awake, and wakes a parked one to deliver.
- Why and when it closed: "Closed while idle", "Closed", "Closed when Crundi restarted", and how long ago; what Resume does ("Resume picks up this conversation", "Resume opens a new shell in the same folder" and the others).
- Resume, Compact and resume, New session (the old conversation stays and the chooser offers it), each echoing itself while it works ("Resuming…", "Compacting…", "Starting…") with the other buttons dead until the answer.
- The long warning with the tokens, in two lengths by the pane's height; the card fits panes of any height and scrolls rather than cut Resume off.
- Peek: the conversation read without resuming it; anything done in it (a reply, an answer, a permission) resumes the chat first; the draft shows there.
- Put away in a pane's "…" on every client (the workbench pane, the compact chat page, Android's pane and chat screen, the PC client): it parks the pane by hand, and the card says "Closed".
- A parked terminal shows its last screen; a shell resumes as a new shell.
- Android: the asleep chat on the chat screen and the bubble, a send that wakes it and then sends, with its failure words ("This chat is asleep and could not be woken: …", "it did not start in time"); "Waking…".
- The header of a parked pane: the hollow dot, why as the kind, Close for good in two presses, Pin, Full screen, move.
- A drop on a parked pane is refused: "Resume this pane first, then drop it in" (while peeking, the chat takes it and resumes).
- Parked chats in the jump list after the live ones, with why; the phone strip's chip with the hollow dot.
- Mini on a parked pane: it stands on Resume, or frets over a long conversation (web `crundi-mini.js`, Android `MiniParked`), until phase 5.
- Cru's voice tools list and resume parked chats.

Resume chooser

- Every Claude launch asks first: New session, or an earlier conversation of the project; with none earlier, it launches at once.
- Each row: the chat's icon, its last title (Stage A), the short id, how long ago, its tokens (or its size in KB), the long mark, and "open elsewhere, opens a copy" (the server forks it).
- A long conversation in Chat mode asks first: compact it, or load all of it, or go back; Terminal mode resumes at once (the CLI asks its own question).
- A failed load says why and still offers New session; the pressed button's spinner; one launch at a time.

Auto-compact and the context

- The model menu's Auto-compact row, Settings › Chats' auto-compact row, and the context meter's tick at the compaction point (phase 3), on every client where they apply.

Client differences found in phase 4 (each a finding; section 4 of `redesign-4.md` closes it)

- The compact chat page has no parked card: a parked chat reads "Chat closed: This chat is no longer open on the server".
- Android's parked body uses other words ("Put away to resume later", "The conversation is kept. Resume starts its Claude again where it left off") and no "when"; the web's says why and when.
- Android's chat screen and bubble say "Asleep" and "Waking…"; the panes say why it closed.
- Android's Peek has a "Reply to resume the chat" pill; the web's peek has the chat's own composer.
- Android blurs the parked copy under a 72% veil; the web dims it with no blur.
- Compact and resume is offered only for a long chat on both; the design offers it on every parked chat.

## Cru (phase 5)

Found by the Tech lead, 18 Dec, from today's code on every client (web `app/vendor/crundi-voice.js`, `src/webapp-html.js`; Android `voice/`); their places are in `docs/build/redesign-5.md`, section 4. Voice first: every one stays.

Opening and closing

- The mark opens Cru (owner only; a collaborator sees the plain logo); on the web a click toggles it, hovering opens it and leaving closes it after 700 ms (not while something is typed), and Ctrl+Space held (the push-to-talk key, set in Settings) talks; Android also opens it from Hey Cru, a notification (`?cru=chat` opens the chat view), the Share sheet's "Cru", the side key, the lock screen (over it, turning the screen on) and Settings' "Try".
- Unread reports: the sky dot on the mark, "Cru, 3 unheard" in its title and label; cleared when the chat view is shown; Android also a dot on Cru's "…" and "Chat view (new)".
- Cru closes by close, Esc, the mark, after `screenCloseSeconds` idle (60), 8 s after a news-only opening has spoken, or when the server asks; Android also folds into a bubble on Home and lets the screen sleep after a set time.

Talking

- Hey Cru: the PC's wake word (trained in Settings) and the phone's (with its listening plans of 15 to 120 minutes); "Hey Cru" while Cru is open gets a "here" line; a loud "Hey Cru" during a video brings Cru back.
- The mic: a tap interrupts Cru while it speaks, wakes it when asleep, or listens again; the listening, sent and thinking tones (thinking at 1.4 s, then every 4 s).
- Cancel what was heard: the `x` by the heard words, the `x` on a faded "queued" or "hearing" bubble, or saying "scratch that" / "never mind"; a cancelled turn says "Cancelled. Already done: …".
- Spoken replies (Deepgram streaming, or the device's voice), barge-in over Cru while it speaks, the echo gate (Cru's own voice removed), the speaker's voice check (only the owner's voice acts, with a notice when it cannot tell).
- Cru's voice off (per device): replies shown, not said; a typed turn is answered silently, and unprompted news follows how the owner last spoke.
- Keyboard mode (per device): "Type to Cru", up to four lines, Enter or Send; Stop while a typed turn runs.

What Cru shows

- The field: the logo in a disc, contour rings with the voice, the projects as cells on strands with their status dots, the usage arcs (week, 5 hours, Claude API spending, Deepgram spending) and the legend line with the four figures.
- Heard words, the queued line, the reply with its detail card and a notice; Yes / No for a pending confirmation; the status word (Unavailable, Offline, Waking, Asleep); "Ask me anything, Sir." when empty; the push-to-talk hint on a desktop; Android "Unlock the phone".
- The chat view (per device, the default): history with "Earlier messages", the owner's words with attachment chips, Cru's replies (spoken part, then the shown part as Markdown), say-now lines as their own messages, a speaker button per reply ("say it again"), reply media (cards, pictures, videos opening full screen, files to download), the typing bubble while thinking.
- The header: Cru's name, the admin-mode shield and its tip, Normal view while a screen is full, the "…" menu (Chat view, Mute or Unmute Cru's voice, Compact the conversation with its confirm row, Android: Float as a bubble), close, the kid lock; Android the server's name after Cru's.
- Attachments: the paperclip, drop and paste on the web, Camera / Photos and videos / Files on Android; at most 10 files of 50 MB; chips with remove; hidden in kid mode and while the PC is locked.

Cru's screen and kid mode

- Cru's screen (`show_in_crundi`): cards, sandboxed frames, pictures; Normal view and Full view; closed by its `x`; the video gate.
- Kid mode: the kid screen full screen with its own palette and cursor, games, the break screen, Pause / Resume, Add 15 minutes, End with a confirm, the PIN pad to leave; the kid card in the shell.
- The PC lock hides the chat and attachments; the PIN (Settings) guards kid mode and the lock.

Around Cru

- Cru moves the page (`show_in_crundi`, the spotlight `#cru-spot`); reports said or notified while Cru is closed; wake-ups; Cru's approvals in the inbox; Cru first in the browser drawer's "send to" (a screenshot and text into Cru's typing field); a pane's reference dropped into Cru.
- Settings › Voice assistant (web) and Settings › Voice and the phone's Voice settings (Android): brain, model, effort, voice, speed, volume, pause, auto-close, admin mode, Cru on its own and Stop everything, spending limits, keys, conversation reset, memory and notebook, tickers and triggers, PIN and PC lock, kid mode, your voice (enrolment), the push-to-talk key, the PC wake word and its training.

Client differences found in phase 5 (each a finding; section 4 of `redesign-5.md` closes it)

- The compact chat page has no Cru.
- Android has no floating or docked Cru on a tablet, no hover or push-to-talk key (no keyboard), and no open state on the mark.
- Neither client has hold the mic or slide to cancel in Cru (the chat composer has them), a draft of typed text (Android keeps it through a rotation only), or any workings.
- The web has no "Float as a bubble" (Android only; the web offers bubbles only inside a native shell).
- Both draw Cru's field every frame while idle and asleep, and neither reads reduced motion in Cru.
- The web's floating Cru is placed by the mark's right edge, from when the mark sat on the right.

## Mini (phase 5, retired)

Found by the Tech lead, 18 Dec. The design system retires Mini; nothing of it is rebuilt. Each behaviour, what it told the owner, and where that is already on screen:

| Mini did | It told | Already on screen |
| --- | --- | --- |
| Walked out of the top bar's logo and back (web, Android) | Mini is busy elsewhere | nothing to tell |
| Paced and knocked on a queued message for 12 s and more; startled at another; fell when it went | A queued message is not taken yet | the queue row and the header's "Working" timer |
| Sat on a suggestion after 25 s; fell when it went | A suggested reply waits | the suggestion chip |
| Nudged to type after 90 s idle (pointing, miming, "?", sleeping) | nothing new | |
| Eyes after the cursor, fled or was annoyed when tapped, stormed off (web) | nothing | |
| Stood on Resume on a parked chat; fretted over a long one and pressed Compact and resume | Resume here; this one is long | the parked card's primary button, gauge and note (phase 4) |
| Panicked at the 5-hour or week meter at 90% | Usage is nearly out | the meters' colour, percentage and pace word |
| Hauled the tabs to Settings when an update waited (at most every 4 h) | An update waits | the update badge |
| Pointed at the bell | New in the inbox | the inbox count |
| Climbed down to a project that needs input (web, 900 wide) | A project needs input | the rail's `--warn` dot |
| A party when a limit reset | Usage reset | the meters |
| "Show Mini" in Settings › Voice assistant (web, per device); off under reduced motion | | removed (D7 of `redesign-5.md`) |

Android's `MiniChat` (`ui/mini/MiniHost.kt` 319) was the chat screen's link to Mini's watcher, the twin of the web's `CrundiMini.attach` in `claude-chat.js`; both go. `native-v2` keeps its own "Show Mini" until phase 8.

## Widgets (phase 6)

19 Dec, found in today's code for the phase 6 build spec (`docs/build/redesign-6.md`, section 5, which says where each lives after the phase). Web is `app/vendor/crundi-widgets.js` and `src/webapp-html.js`, the compact page `app/vendor/crundi-chat-page.js`, Android `ui/panels/` and the shell.

The tab

- The tab (today "Panels"): a list of every widget with a word or badge ("global", "approve", "error", or where it sits), a bar (where it sits, Pin for keeping it after the task, Make global or Global or "global · from X", Reload, Checks, History, Close or Reopen, Delete), and the stage. Web and Android; on the phone it is in More, the list a sideways strip.
- Checks: the pictures from Claude's last `widget_render`. History: earlier versions, each with Restore (rollback).
- Delete asks first (the web's browser confirm, Android's dialog).
- No project selected: global widgets only, with its own empty words.
- Android only: an "In the top bar" strip of the chip widgets at the head of the tab (made a group of the list on both clients in phase 6).

Placement and frames

- Move to another place (docked to the chat, a workbench pane, the tab only, the top bar), from the dock, the pane's header, the chip's popover and the tab; the person's choice wins over Claude's. On the web's phone width the pane's slot picker is hidden today (a gap phase 6 closes).
- The dock: above the chat, beside it in a chat panel 900 or wider (web); collapse by its title or its chevron, kept on the server; close; at most about 44% of the chat (42% on Android).
- The inline card in the transcript (web and the compact page; Android has none today) with "Open in the Panels tab" (which does nothing on the compact page today).
- The Checks row under a `widget_render` tool call (web, compact page).
- A widget pane: its header with Reload, the slot, the panel's own split and move rows, Pin (size and position), Full screen, Close; the pane picker from +, the empty leaf and the phone's Workbench sheet.
- A widget placed `beside` a chat splits that chat's pane.

Chips

- Top-bar chips: a label and a value, or the widget's own live face; "approve" when it waits for approval; a tap opens the widget in a popover (web 440 by 560; Android a card with a list view and "All panels").
- The fold "Widgets n" with its menu (phase 2, Q23); global chips stay across project switches.
- On the phone, chips are rows of the More sheet's "Widgets" group.

Behind every frame

- Approval of a widget's commands, web addresses, outside files and prompts: the banner with Approve and Not now, the "approve" badges.
- Load errors in the frame's place; Android's "did not start" after 8 s with Retry.
- The frame protocol: live data, the store kept in step between every copy (chip, dock, pane, tab, compact page), actions, prompts, notes for Claude, toasts, links (http and https only), 40 calls per 10 s.
- A keep-alive every 25 s while shown, skipped while the page is hidden.
- Cru's `show_in_crundi` opens the tab at a widget; `list_widgets` and `view_widget`.
- Widget panes in the jump list (Ctrl K) and the phone's strip.
- Collaborators see no widgets.

## Kanban and Factory (phase 7)

- The Factory panel of a running factory, on a phone: Pause, Stop and Run detail, the run's figures (Time, Handoffs, Cost) and the flow view (Canvas). The approved spec's phone panel (`mockups/factory-redesign.html`, `#bench` at phone width) shows none of them. Settled in 7a (O5): they are in the panel's "…" sheet, in this order: the info row with the figures, Tree and Canvas (ticked), Run detail, Pause or Resume, then the panel's own rows (Pin, Full screen, Split, Move), and Stop, the destructive row, last (webapp-html.js `facPhoneOrder`, tested in `scripts/test-factory-bench.mjs`). The run screen's phone sheet has the same rows, with Open all and Close all for its tree.
- A danger button with no box (the spec's Stop). Settled in 7a: `ds-btn--ghost ds-btn--danger` (its label in `--bad`, on `--bg3` at hover, never a red fill), and `DsButton` ghost with danger on Android.

The Factory panel, the run screen and the Director's chat, rebuilt in phase 7a (`app/vendor/crundi-factory-bench.js` and `crundi-factory-cards.js`; docs/build/redesign-7a.md section 4). What they kept, each now in the shared parts:

- Panel with no run: the explainer, Start a factory, Earlier runs (8) and Triggers with its count (0 too) and Add a trigger.
- Panel with a run: Tree | Canvas (Canvas only on a server without the run's view), the Waiting for you card, the tiles (Time with its limit, Handoffs, Cost), the tree with Open all and Close all, the foot (Pause or Resume, Recover, Stop, Move to this server, Run detail), the narrow fold, the dock to the Director's chat on the phone.
- Run: the pause choice, Resume, Stop (asks), Recover with a note, Let it carry on, Move to this server (cancelling it does nothing); Ask cards and Wait cards; findings; the run limits and usage limits (Detail); permission modes per run (Detail); the working strip, transcripts in place, Follow, the minimap, the timeline; the replay slider and Back to live; the finish card's summary, diff, Merge, Request changes, Keep, Discard and Undo (Detail's Merge result).
- Run, new in 7a: Out now, Returns to read, round chips, state dots and timers; department history lanes, cost by department and model.
- The Director's chat docked in the run screen, with its whole chat header (folding as any chat's: Text size, Pin and Full screen into the "…" under 591, Secrets under 439) and the factory's cards in its band (the permission card, the question card); a wait line elsewhere (the workbench Director chat's, the panel's Waiting row) opens the run screen at that card.
- Chat page: the Director's band to its run, and the factory's cards between the transcript and the wait line (3.9).
- The Director chat's "Factory" tag; it cannot be closed while its run goes. The composer says "Message the Director" (and "It reads it after this step" while it works).
- Notifications: a factory's always. The Factories tab badge and the rail's "needs you" mark; `#factory-run=` opens a run.
- Collaborators: no Factories.

The Factories tab, rebuilt in phase 7a (`app/vendor/crundi-factories.js`, 3.2 and 3.8). What it kept from today's tab, each now in the shared parts:

- Start form: the Project choice (hidden with one project), the factory's template sections, attachments (drop, paste, Attach; 10 files of 25 MB), the draft kept per factory, the precheck (already running with Open it, a dirty checkout's warning, its errors), "When the work is done", "Recover by itself after a crash" (saved to the factory as before), Clear form, secret PINs before starting, missing skills with Start anyway, the field errors.
- Saved factories: Edit, Open the running run, Start (picks it in the form), Duplicate, Export, Delete with today's words; filter by name, department or person; sort by Last run or Name; Templates with Use this.
- New factory: Blank, From a template, A copy of (Android's sheet, now on the web too); Import.
- Runs: Recent runs, All runs with the status filters (Running, Waiting on you, Paused, Crashed, Finished: your decision, Finished, Stopped, Failed).
- Triggers: Kanban, Time and Webhook kinds; the CR placeholders; When the work is done, If a run is already going, Start a run (needs cards), On; the webhook's security, headers, idempotency, Try it with a sample payload and its preview, the address and key with copy, show and New key or New secret; What it did; Run now; Delete.
- Cleanup: the days setting, the kept branches, stopped worktrees and stray folders with size and age, the uncommitted-work warning, Delete selected with the lost-work count.
- The phone: Start a factory opens the form full screen; Running, Saved factories (four, then Show all), Templates, Earlier runs and Triggers fold, and stay as left; All runs, Cleanup, Import and New factory are in the bar's "…" sheet.

The Kanban, rebuilt in phase 7a (`src/webapp-html.js` with `src/design-system/kanban.css`, 3.1). What it kept from today's board, each now in the shared parts:

- Add task with its column choice, the last column remembered; the dashed Add task at each column's foot turns into the inline blank card (Enter adds and stays open, Esc cancels, blur saves, the draft survives a refresh).
- Board, Trash with its count, History, and Media (all the Kanban's media in today's media modal); the toolbar folds by its own width (480, 360, 300), Board | List never cut.
- The "Other" column for a status the board does not have, its head in `--warn`.
- A card's title, description (four lines), subtasks with their checkbox, the done count and progress line (`--ok` only when all are done); a compact card's "…" in its title row and "+ Subtask".
- Card and subtask attachments: the paperclip count, the thumbnails popover (a sheet on the phone) with "+" to attach, a thumbnail opening the viewer.
- The Mind map link count, opening the Mind map; Brainstorm in the Mind map.
- The card menu: Add subtask, Attach media, Brainstorm in the Mind map, Edit, Move to (new on the web), Delete (to Trash, no question). The subtask menu: Mark done or not done (new on the web), Attach media, Rename, Delete.
- Edit: one dialog with Title, Column and Description (it replaced the web's two questions in a row).
- Drag to reorder and to move between columns (and between List's groups); a card or subtask dropped on a chat or terminal as `[Kanban Task ID: …]` or `[Kanban Subtask ID: …]`; edge auto-scroll only while dragging.
- Trash with Restore for tasks and for subtasks; History newest first.
- Ctrl K jumps to a card, Cru moves to a card, the card flashes once.
- The live update (the `kanban` event), now in a workbench panel too (D9); scroll, open menus and drafts kept across a redraw.
- New in 7a: List (O2, the phone's default, remembered per device) and a factory run's line on the card that started it (O3).

Notes on the layout preview, left as drawn (the page is frozen at phase 1; the reviewer's, 14 Dec). Phase 7 builds these screens from the document and the approved spec, not from the preview:

- Factory tree: a row's kind ("manager", "round 2 of 3") sits 3 px after its name in the preview (a space); the spec has 6.
- Factory tree on a phone: a row is 53 high in the preview where the spec draws 50 (the system's 1.6 line height on the phone).
- Kanban panel: its toolbar (Add task, Trash, History, Board | List) cuts Board | List in a panel under about 400 wide (seen at 367). Settled in 7a: the real toolbar folds by its own width (under 480 Trash, History and Media are icons, under 360 Board | List are icons, under 300 Add task is its plus), so Board | List is whole in a 367 panel and down to 320 (`scripts/test-kanban-ui.mjs`).

## Git and Files (phase 7b)

Read from the code of 22 Dec (`src/webapp-html.js`, `src/webapp.js`, `app/vendor/crundi-chat-page.js`, Android's `ui/workspace/git` and `ui/workspace/files`). Section 8 of `redesign-7b.md` says where each one goes. "Web only" and "Android only" are client differences: 7b closes them.

Git

- The branch with ↑ ahead and ↓ behind; Staged and Changes with their counts; each file's letter, its folder dimmed, +/−.
- Stage, Unstage, Stage all, Unstage all; Discard, which asks and deletes a new file; the commit message, Commit, Pull and Push with their busy words.
- A changed file dragged onto a chat, a terminal or a notes page gives its absolute path.
- The diff: line numbers, Stage on each chunk of an unstaged file, previous and next chunk with "2/5"; a CRLF file does not read as changed on every line; a new file shows as all added.
- Web only: the diff side by side with both sides scrolling together, the whole file, changed words marked, several diffs open in windows.
- Android only: Commit off with nothing staged; Refresh; the history (50 at a time, Load older commits, merges marked, branches and tags); a commit with its message, author, email, time, hash, files and diffs ("cut short" past 400 KB); "Binary file" and "No differences"; what to do in a folder that is no repository; Try again.
- Git as a tab, a workbench panel and the phone's bottom bar. A collaborator: hidden on the web, shown on Android; the server allows reading, staging and committing in their own worktree. Their Push your branch and Ask the owner to merge are on the web only.

Files

- The folder: every part of the path a button, Up and "..", folders first, a mark by type, sizes. The owner may look above the project (reading and downloading only); a collaborator never leaves their own folder.
- Search by name in the project, with the count, "400+" and the note on ignored files; Esc clears it (web).
- The row menu (right-click, hold, "…"): Open, New file, Cut, Copy, Paste, Copy path, Download, Delete with its question. The empty space's menu: New file, Paste here.
- Web only: Edit the source of an SVG; Open externally and Reveal in the file manager (only on the server's own machine); Paste in the current folder from a row; New file and Upload hidden outside the project.
- One click selects and a double click opens with a mouse; one tap opens on touch.
- Cut, copy and paste, once; a row dragged onto a folder asks Move or Copy; dragged onto a chat or a terminal it gives its path. Nothing is overwritten: the copy is renamed and said so.
- New file: one name, never over one that is there, opened at once; "not supported by this server" on an older one.
- Upload of several files (Android with progress, the web without); downloads with progress in the app (the web's can be cancelled, and past 600 MB the browser does it), to the phone's Downloads folder on Android.
- A folder that went away: the project's folder, or the nearest above it, with a line saying so.
- The file: coloured by language, line numbers, editing, Save, Saving…, Saved. Web: CodeMirror (find, undo, folding), Ctrl S. Android only: asks before losing unsaved text; "too large" and "not a text file" with Download; pictures with zoom and pan.
- Web only: PDFs; the floating windows (drag, resize, snap to sides and corners, expand, Tile, Grid, Cascade, the same file comes to the front, Esc closes the front one). Under 641 wide one window, full screen.
- Files opened from a path in a chat, by Cru, and "Open the folder" after a pull from a PC (`#pc-open` from the compact page).
- The compact chat page has no Git or Files tab. A path in its chat opens there: a picture, text, or why it cannot be shown, with Download.

## The remaining tabs, Settings and the kid card (phase 7c)

23 Dec, read from today's code on both clients for `docs/build/redesign-7c.md`. The tables there are this list, by screen, with what each client has, lacks and gains: Settings, the PIN and PC lock, the kid card (section 2), Notes, Mindmap, Media, the Widgets tab, Schedule, Services, Docker, Homepool, Workers, Browsers, Secrets, Info, Usage, Inbox and approvals (section 3), and the screens around the tabs: sign-in, restore, add project, import, notices, downloads, What's new, phone pairing, the lock screen, the browser drawer, Bring changes back (section 4). Each stays.

## Phase 7c: Workers

Read from the code of 23 Dec (`app/vendor/crundi-workers.js` before 7c, the Workers lines of `src/webapp-html.js`, Android's `ui/operations/Workers.kt`). Each one is kept in the rebuilt tab and drawn as `docs/design-system.md`, Patterns, Workers says. "Android only" were client differences: the web has them now.

The list and adding a PC

- Every PC with its dot and its state in words (online, paused, running a job, offline with when it was last seen, never connected, revoked), what it is, and its labels in its details; "4 PCs", "2 online" in the bar.
- Add a PC: the PC client's Settings, Use this PC as a worker (no code); a code that works once, the `crundi-worker join` command with Copy, when it ends and "This code has expired." with a new one, the `install-service` hint for a Linux server. The ticking countdown became "until 17:08" (nothing redraws a still screen).
- Android only: the join codes still waiting, each with Copy.
- "This server does not support workers yet", "No connection to the server right now", "Connecting…", "Loading…", and Retry.

A PC

- The head: name, state, connected since, version and how it updates (the old "Updates" figure), Rename (a form; "Renamed").
- The figures: Runs as (Tray app, Headless, Crundi PC client), System, CPU, Memory, GPU, Free disk, Work folder, Load. Android only: Power, Claude signed in, Host name, Joined.
- Labels: the PC's own and yours told apart, Edit (a form; "Labels saved").
- What it may do: Allow chats, Allow commands, Paused (and paused from the PC itself), Not on battery, Only when I am away with its idle times and the note when the PC cannot tell it is idle. A switch takes effect at once.
- Jobs: the newest 15 with state, project, branch and commit, files brought back, duration and age; open one for its log and notes; Cancel (Cancelling); "This worker is too old to run commands".
- Terminal: Open a terminal, New terminal, Close, "When the PC is online", "The shell ended", "Could not open a terminal.", "The terminal component did not load on this page."
- Tools found, From the PC (its log, warnings and errors marked), History (Show, Refresh, "Nothing yet.").
- Its key: Revoke its key (asks), Let it join again with the join command and Copy, Remove (asks). Copy says "Copied" or "Could not copy".
- Live: the `workers` event redraws what changed, keeping scroll, the open job and the terminal.

New in 7c: Storage

- The disk (free of total, with Crundi's share), when it was measured and how long it took, Measure again, a partial scan said plainly.
- The copies by project: kind, size, cache part, last used, in use or why, holds work (yes, no, may), not on the server's record; the worker's own files.
- Free space (finished chats' copies, optionally only those unused for N days), clear caches (one, chosen, all), remove one or several copies, remove its own files; each says what it frees before asking. Work not on the server, or that nobody can vouch for, is removed only by its folder's name.
- Every refusal in words with what to do (in-use, work, work-unknown, has-chats, not-found, busy); a cleanup's progress per item, then what it freed and what stayed.
- An offline PC shows its last report with its age and no actions; an older PC app or server says "Not supported by this version" and loses nothing else.

## Phase 7c: Services

Read from the code of 23 Dec (the Services lines of `src/webapp-html.js` before 7c, Android's `Services.kt` and `Forwards.kt`). Each one is kept in the tab rebuilt as `app/vendor/crundi-services.js` and drawn as `docs/design-system.md`, Patterns, Services says.

- Every service of the open project, or of all projects with none open; its state, command, uptime, CPU (of one core) and memory with their last minutes, the pid or the containers it was measured by.
- Start, Stop, Restart, Delete (asks first; a collaborator only on their own), Register (name, command, working folder, stop command, port), the log (last 100 lines).
- The port, set or cleared (clearing takes the tunnel down); Off, Tunnel, Subdomain, Path, one at a time; a subdomain or a path named in the page, checked, private by default, Public as the forward has it, asked before it is published; the address with its link, "public" and Remove; the tunnel's state in words.
- Forwards no service shows, owner only: address, port, project (owner may set it), Remove.
- A collaborator: changes only services they added; a service, a tunnel or a public address they ask for waits for the owner.
- The sidebar's service marks follow the list.
- New in 7c on the web: All projects with one open; "2 of 3 running"; the state followed live (no reload after a press); stderr marked in the log; who added a service; Remove of a forward asks first; Copy on the address, command and folder; a loose forward's Open, Copy and "Warn me if it goes down" (Android had it); "sent to the owner" a notice, not an error; the open page, the typed name and the log kept through a refresh. The collaborator's port now travels with their request (it was dropped) and shows in the owner's approval.
- Round 3 (23 Dec): a subdomain or a path is named in the shared add-forward form (`app/vendor/crundi-forward-form.js`, the same in Info and Docker and as Android's), not a card under the row; kept: the name checked, private by default, Public as the forward has it and asked first, the port fixed, the other way taken down.

## Phase 7c: Docker

Read from `app/vendor/crundi-docker.js` before 7c; the same routes are called (`/api/docker/*`, `/api/forwards*`). Kept: containers (start, stop, restart, pause, resume, kill, rename, remove with force and anonymous volumes, CPU and memory, ports, forwards), stacks (up, down, pull, build, their containers), images (pull, remove, untagged), volumes (remove, folder), networks (remove, built in), forwards (add with name, port, how and Public, project, warn me if it goes down, open, copy, remove, remove orphaned), System (engine, contents, warnings, disk use, every clean), a container's Overview, Logs (follow, colours, filter, copy), Stats, Shell (xterm), Inspect, a job's output, the filter per view, the live events, an older server's missing routes said. New: the counts line, the view's count in the bar, the fold of a stack kept, forwards grouped by what is behind them, the right-click menu, Copy on ids and folders, the job drawer that blocks nothing, asks before every removal and clean, no native select, confirm or prompt.
Round 3 (23 Dec): Add a forward is the shared add-forward form (name, port, address, project, Public asked first, and now "Warn me if it goes down" at once); the groups' dots as Android's (Nothing behind it `--warn`, Container stopped `--bad`).

## Phase 7c: Homepool

Kept (✓):
- Networks: Server, the standalone homepool bridge (its switch, nodes up, its error), own networks (add, rename, remove), nodes not in a network.
- Nodes: add (name, network), state (connected, paused with why, offline with last seen, switched off), platform, Wi-Fi or mobile, public address, up since, open streams, slots, data today; switch on and off; rename; move to another network (or none); new key; remove.
- A node's mobile data of its cap (a meter, `--bad` past the cap).
- A node's setup shown once: QR, code, Docker line, Copy; the note when the server has no public address.
- This device as a node (desktop app): share it (choose its network), start and stop (its switch), its state, node and network, address, since when, open now, data since start, slots carried, today's data and connections, which keys used it, its activity log, stop sharing (asks); "This PC runs the server" when local.
- Keys (Access): for software, a project or a chat; who, networks, on and off, exit state in all three forms (up, using the server, none with why), usage today (data, connections, refused, open), last used, data cap, expiry, fall back to the server, port block and who may use it.
- How to use a key: login, SOCKS5, HTTP proxy, status, from a container, the port block lines for docker compose, each with Copy; what a chat's or project's key is for.
- Give access and change access; kind fixed once made; new secret (software only, asks, shown once); revoke (asks).
- An exact expiry (now the shared date and time picker).
- Requests: from which chat (its title, else its id) and project, when, the reason, networks; Approve, Change and approve, Refuse; where and when each was answered (in the chat, here, in Things waiting on you).
- Activity: the change log with names of nodes, keys and networks.
- The summary: nodes up, keys in use, data today, waiting for you.
- An older server without homepool says so.

Gained (◆):
- Opens on Requests whenever one waits; Requests is first in the segment, with its count, only while some wait.
- Slots shown on every key row and in its page, and the slots in use (which node carries which slot).
- Quick expiries: 1 day, 7 days, 30 days, Never, beside the exact one.
- Share the setup: Copy the setup (a node's code and Docker line, or a key's login and lines) in one press.
- A key's own page (Back on the phone and in the browser).
- Refuse asks first; leaving the access page with changes asks first.
- Row menus by right-click or hold.
- No redraw while still: a same poll answer writes nothing; clock times instead of "ago".
- Round 3 (23 Dec): every node shows its data today at the right; a chat's or a project's key has What it is for first and How to use it folded (open for software), every line of it kept.

## Phase 7c, round 3: Info, Notes, Mindmap, Secrets, the compact chat page

23 Dec. Kept, with what each gained:
- Info: forwards (Open, Copy, Warn me, Project, Remove) now grouped by what is behind them, as Android (Nothing behind it, Container stopped, Running container, Another program, each with its help), the address and the container as tags; Add a forward (the shared form; Info had none). A new passcode's Copy everything has the projects and Access ends. The CPU line grey, `--warn` past 60, `--bad` past 85; the core bars grey.
- Notes: the trash shows when each page was trashed, newest first.
- Mindmap: on the phone the bar starts with "Mindmap"; from 1000 wide "N ideas hidden" with Show all sits in the bar; a note's bullets `--t3`; a dragged idea stays lifted through the map's redraws (it lost the look when a gap opened). Drag to nest, reorder, make top level and drop on a chat, all kept, now in `scripts/test-tabs-ui.mjs` with real mouse input.
- Secrets: the Waiting for you head has the warn dot.
- The compact chat page: a widget Check's picture opens the shared media viewer (`CrundiMedia.view`), its script fetched the first time a picture is opened.

## Phase 7c: Bring changes back

Read from `app/vendor/crundi-pc-pull.js` before 7c. All kept, on the main page and the compact chat page, drawn on the design system's dialog: the look first (commits, each file or folder with its size, new or removed, cache and large marked, ticks, caches unticked, the totals of what comes and what stays, where it goes), an older PC app's Bring everything back, nothing to bring, the bar with how much of how much and the file count, Hide and Cancel, putting it in place without Cancel, the end with Open the folder and what stayed, cancelled, failed with Try again, a dropped request asked about (never called a failure), a server restart said in words, the toast at the end when shut, Esc, the scrim, Tab kept inside, the keyboard back where it was. New: a size not known shows the shared spinner, not an endless sliding bar; the bar's share in figures beside it.
