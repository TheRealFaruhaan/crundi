# Build spec: Redesign phase 8, delivery 2 (the PC client's chats)

Base `8a9dfa50` (the run's branch). Part A and delivery 1 are in `redesign-8.md`; its rules hold here too, and this file does not repeat them. **W** is `src/webapp-html.js`, **CC** `app/vendor/claude-chat.js` (search it with `grep -a`), **DSJ** `app/vendor/crundi-ds.js`, **V** `app/vendor/`, **CSS** `src/design-system/`, **DS** `docs/design-system.md`, **R3** and **R4** `docs/build/redesign-3.md` and `-4.md`. Sizes and colours are in DS and never repeated.

Written from the code on the base, before delivery 1 has joined. Native places are therefore named **by file and function, not by line**; section 4 says which of them delivery 1 moves.

What it holds: the chat panel, the parked card and gauge, the resume chooser, the launcher's Runs on and defaults, the terminal's foot, Bring changes back, failed turns, title marks, projects and chats kept live.

## 0. Questions

### 0.1 For the owner

None. What he sees was decided in phases 3 and 4.

**Fast mode (owner, 23 Dec, added while the run was going).** A switch on the launcher and on each factory employee, off by default. The contract, the same for every client: capability `fast-mode`; `fast: true|false` when a chat or Claude terminal is created (absent: the default); `fastMode` in `/api/chat-defaults`; `fast: true` on a model in `chat-models` that has it; `fastMode: 'on'|'cooldown'|'off'` in a chat's snapshot, `meta` and list rows; `fast: true` on a factory's roster entry. The web is built first and is what the PC client matches. Here: the launcher's switch and the row in Settings › Chats (P1d, P1c), the chat's state and words (N4), the fields (P2c).

### 0.2 For the Director

**Director, 23 Dec: D6 to D10 as recommended.** D7 is corrected in `redesign-8.md` section 9; D8 is built by P2 with P2b in delivery 1. The pure logic with fixtures (`core/src/{gauge,days,parked,upload_error}.rs`, the homepool card, the header's and composer's folds) is being ported now by Android developer 2 as new files: the parts below build on those files and do not write them again; their owners here take them over once joined.

| # | Question | Recommendation, used below until you say otherwise |
| --- | --- | --- |
| **D6** | PC builder 1 has GPU frames (32b245c3) from the end of delivery 1, and a third of this delivery. Both need his time and the one build lock | His part here first. GPU frames start when it has joined; until then he only writes for them, never builds |
| **D7** | `redesign-8.md` section 9 gives the launcher "Claude in UI mode or a terminal, each with Skip permissions". **That was my mistake**: the owner removed the Skip permissions halves on 15 Dec (R3 3.12) | Tell N now. N2 draws Empty shell, Chat, Terminal and no halves. If he has already built them, they go in this delivery (8.4) |
| **D8** | **New finding.** The PC client never tells the server that somebody is there (no `presence` message anywhere in `native-v2/crates`; the web sends one, `reportPresence` in W). So the server puts chats away as idle in the very project the owner has open on the PC, and sends "while you are away" messages to him while he sits at it | Fix it in delivery 1: P2, with P2b, as section 7.6 describes. One new file and no look. If P2b is too far on, it is the first thing in this delivery |
| **D9** | Card c225a5a6 asks for a bound and gives no numbers | Section 7.2: at most 8 projects besides the open one; those with nothing running at most 3, for 10 minutes. Two constants, easy to change after his try |
| **D10** | A workbench can also hold Git, Files, Kanban, Notes, Mindmap, Schedule and Media panels. Each is one view for all projects and is emptied at a switch, so "exactly as it was" fails for them even when chats are kept. Deliveries 4a and 4b rebuild all of them | Here each keeps its last answer per project, shows it at once and refreshes it quietly (7.4). Data only, no look. 4a and 4b build on the same helper |

## 1. What is in it

| Item | Where |
| --- | --- |
| Card 1d6f7686, todo 802d261a (chat and sessions, as phases 3 and 4) | 8, 9, 10 |
| c225a5a6 projects and chats kept live | 7 |
| 9a8c100b the factory panel without its live state after a switch | 7.5 |
| 93dcb438 Bring changes back, look first | 9.7 |
| e298c3cf who named a title, Let Claude name it | 8.1 |
| b8399a18 failed turns with their reason (in chats, where it mostly works already; the run's timeline is 4a) | 8.2 |
| R3 H3 homepool requests in the chat; U4 upload errors | 8.3, 9.4 |
| R4 gauge, parked card, chooser, live auto-compact, Put away | 10, 9.2, 8.1 |
| R2 3.7 a terminal's foot; the place a person was, per project | 9.6, 7.3 |

Not here: Cru and the voice that is hers (3); Factory's screens (4a); Settings as pages (4b), but its two rows for new chats come now (9.8), because the launcher says what they are set to.

## 2. Parts, files and owners

Three people, each with his own files. Where a file is not in your row, ask its owner in the handoff.

| Part | Owner | Files | Waits for |
| --- | --- | --- | --- |
| **P2c** Seams | P2 | `core/src/{chat,head,resume,live,api,store,time}.rs`, `core/src/lib.rs`, new `core/src/{keep,parked}.rs`; `shell/src/{lib,live_hub,session,projects,conn}.rs`, new `shell/src/{caps,keep,presence}.rs`; `chat/src/{lib,pane,store}.rs`; the empty new files of section 3.5 | delivery 1 joined |
| **P2d** Kept live | P2 | the same, and `workbench/src/{lib,add_menu}.rs`; `workspace/src/{lib,git,files,media}.rs`; `planning/src/factories/{mod,view}.rs` and the `on_project` of `planning/src/{kanban,notes,mindmap,schedule}/mod.rs`; `desktop/src/drawer.rs` (`set_project` only); `test/{workbench,reconnect}.mjs`, `test/planning/factories.mjs`, `test/keep.mjs` (new) | P2c |
| **P2e** Parked and chooser | P2 | new `workbench/src/parked.rs`; `chat/src/log/{parked,resume}.rs`; `test/parked.mjs` (new) | P2d, N3 |
| **N3** Controls | N | `crates/theme/**`, `crates/widgets/**`, `app/src/gallery.rs`, new `core/src/{diff,gauge}.rs`, `test/gallery.mjs` | delivery 1 joined |
| **N4** Transcript and header | N | `chat/src/log/**` except `parked.rs` and `resume.rs`; new `chat/src/{head,icons}.rs`; `workbench/src/{head,extra}.rs`; `core/src/{tools,think,agents,fresult,questions,md}.rs`; new `workspace/src/term_head.rs`; `test/{chat-log,chat-tail,log-element,embeds}.mjs` | N3, P2c |
| **P1c** Composer | P1 | `chat/src/composer/**`, new `chat/src/settings.rs`; `core/src/{sched,slash,attach,drafts,secrets,voice,voiceio,capture}.rs`, new `core/src/{models,uploads}.rs`; `test/chat-composer.mjs` | P2c, and N3 for what he draws |
| **P1d** Launcher, terminal, changes back | P1 | `workbench/src/launcher.rs`, new `workbench/src/pull.rs`; `workspace/src/{terms,vt}.rs`; `test/workspace.mjs`, `test/launch.mjs` (new) | P1c |

Touched by nobody: the rest of `planning`, `operations`, `desktop`, `shell`, `workspace`. `terms.rs` is P1's although it is part of 7: P2 gives the rule (3.3), P1 follows it there.

## 3. Shared pieces, defined first

P2c and N3 write these, join, and only then do the others build on them. The shapes are the contract; a change to one is told to all three.

### 3.1 What a chat knows (`core/src/chat.rs`, `store.rs` `Meta`; P2)

`Conversation::load` and `apply` read what the web reads (`composerSync`, `transcriptSync` in CC) and today drop. A field the server does not send stays unknown, never a guess.

| Field | From | Used by |
| --- | --- | --- |
| `at` on every entry | `chat-times` | day labels, a running step's clock |
| `model_id`, `effort`, `per_turn_effort`, `ultracode`, `ultracode_available` | snapshot, `init`, `meta` | model menu |
| `context {tokens, window, compact_at, max, source, raised_from}`, `autocompact` | the same | meter, Auto-compact row |
| `bypass {ok, why}` | the same | mode menu |
| `working_since` | snapshot, `state.since` | header's timer |
| `waiting_on {kind, words, code, target, more}` | snapshot, `meta`; a snapshot without it clears it | wait line, header |
| `icon`, `title_by` | snapshot, `meta`, the event stream's list | header |
| `exit_code` | `exit`, snapshot | the ended line |
| `factory_role` | snapshot | "Message the Director" |

Bugs to fix there, each with a test: a `meta` that carries `plan` returns before its other fields are read (mode, model and title are lost); a cost in `meta` is ignored, so it never follows a turn; the entry kinds `homepool` and `worker-job` fall through `shown()` and are drawn as nothing; a mode `manual` is `default`; a mode outside `head::modes(skip)` is ignored, which must go now that all six modes are always listed.

`Meta` splits what the header draws from what the composer draws (`HeadMeta`, `ComposerMeta`), each compared before it notifies: a token count must not redraw the header, nor a title the composer.

**Errors have one place.** `ChatStore::alert(text, retry: Option<Retry>)` and `clear_alert()`. Today `shared::set_error` writes `meta.error`, which nothing draws any more, so a refused answer, permission or send is silent. The composer draws it (9.4); everybody calls it. `Retry` is `Send(text)`, `Upload(id)`.

### 3.2 What the server can do (`shell/src/caps.rs`; P2)

One `Caps`, read from the handshake at sign-in and again on every reconnect (the server may have been updated): `caps::has(cx, "chat-effort") -> Option<bool>`, `None` while not known, so nothing flashes "not supported". `composer/secrets.rs`, `factories::caps` and `session.rs` stop asking for themselves.

Read in this delivery: `chat-launch-bypass`, `chat-defaults`, `chat-models`, `chat-effort`, `chat-ultracode`, `chat-autocompact`, `chat-autocompact-live`, `claude-autocompact-settings`, `chat-context`, `chat-times`, `chat-waiting-on`, `chat-icons`, `chat-aside`, `chat-schedule-events`, `chat-secret-preauth`, `secret-passphrase`, `homepool-in-chat`, `title-by`, `parked-gauge`, `pc-pull`. Missing: the action stays, greyed, "This server does not support it".

**Server changes: none.** `MIN_SERVER` and `MIN_CLIENT` do not move.

### 3.3 Kept and let go (`core/src/keep.rs`, `shell/src/keep.rs`; P2)

```rust
// core, pure, tested with a made-up clock
pub enum Busy { Idle, Service, Terminal, Working }          // ordered: the last is kept first
pub struct Entry { pub project: String, pub busy: Busy, pub left_at: Instant }
pub fn plan(entries: &[Entry], now: Instant) -> Plan;       // { let_go: Vec<String>, next: Option<Instant> }
pub const KEPT_MOST: usize = 8;
pub const KEPT_IDLE: usize = 3;
pub const KEPT_IDLE_FOR: Duration = 10 min;

// shell
pub fn on_release(cx, f: impl Fn(&str, &mut App));          // an area drops what it holds of a project
pub fn kept(cx) -> Vec<String>;                             // the open one first
pub struct Kept<T>;                                         // a panel's last answer, by project; empties itself on release
```

Subscriptions are counted: `shell::subscribe(cx, id)` returns a guard, and the last guard dropped unsubscribes. The chat area and the factory panel's transcripts then share one stream, and today's `shared` flag goes.

### 3.4 One clock for everything that counts (`w::elapsed`; N)

A header's "0:42", a running step's time and the agents list's times are one small leaf, `w::elapsed(since)`. One shared ticker, a second apart, notifies the leaves **painted since its last tick** and stops when there were none; painting a leaf starts it again. So nothing ticks for a hidden panel, a row scrolled away, a still chat or a minimised window, and nobody writes a timer of his own.

### 3.5 Files P2c makes empty, so nobody waits

| File | Entry point | Filled by |
| --- | --- | --- |
| `chat/src/head.rs` | `register(cx)` (taken out of `chat/src/lib.rs`) | N |
| `workspace/src/term_head.rs` | `register(cx)`: a terminal's header (icon, mark, PC chip, "…"), today in `workspace/src/lib.rs` `init` | N |
| `chat/src/icons.rs` | `open(id, anchor, window, cx)` | N |
| `chat/src/settings.rs` | `register(cx)` | P1 |
| `chat/src/log/wait.rs` | `WaitLine::new(store)`, `go(store, window, cx)` | N |
| `chat/src/log/homepool.rs` | `card(entry, cx)` | N |
| `workbench/src/parked.rs` | `ParkedPane::new(key, behind)`, `resume(id, mode, cx)` | P2 |
| `workbench/src/pull.rs` | `open(chat, pc, window, cx)`, `event(&Value, cx)` | P1 |

`ChatPane::body` then stacks, once and for good: log with its overlaid band (goal, recap, suggestion), wait line, composer. The composer draws what stands above its box itself (9.1).

The launch: `launcher::Launch { key, kind: Chat | Terminal | Shell, place: Option<String>, session: New | Resume(id) | Compact(id) }`. `set_chooser` and `set_terminal_launcher` take it in place of their loose arguments.

### 3.6 New controls (N3), each in the gallery with its states

| Control | DS | Web |
| --- | --- | --- |
| `ctx_meter` | Context meter | `ctx`, DSJ |
| `gauge` (head, cells, card and compact form) | Token gauge | `gaugeModel`, `gauge`, DSJ; `token-gauge.json` |
| `parked_card`, `peek_strip` | Parked chat | `parkedCard`, `peekStrip`, DSJ |
| `wait_line` | What it waits on | `ds-wait` |
| `alert_line` | Alert line | `ds-alert` |
| `recorder` | Recorder | `ds-rec` |
| `pop` (title, description, head action, rows, closing line) | Popover | `ds-pop` |
| `row2` (status, name, second line, right, trailing buttons) | Row, two lines | `ds-row--2` |
| `chat_icon(name, color, size)` | Chat icons | `chatIcon`, DSJ; `V/crundi-chat-icons.js` for the groups |
| `tool_row`, `diff_view`, `day_label`, `upload_row`, `sched_row`, `elapsed` | Chat panel | `cc-trow`, `cc-diff`, `cc-day`, `cc-up`, `cc-srow` |
| `split_button` in use: Send with its chevron, busy and queue icons | Split button | `ds-split` |

`core/src/diff.rs` is `lineDiff` (DSJ) held by `chat-diff.json`; `core/src/gauge.rs` is `gaugeModel` held by `token-gauge.json`. `crates/widgets` knows only `theme`, so a control takes finished values, never a chat or a parked row. Retired once their caller is gone: `queue_drawer`'s old look, `send_button`, `stop_button`, `launch_button`, `launch_mark`, `liquid_mic`, `suggest_row`, `square_button`.

A menu gets three things here: a row with a value and a chevron whose submenu opens **in place** with a way back; a row that keeps the menu open (a switch); a row that is unavailable and says why. An open menu follows its model (a `meta` that arrives redraws it, the focused row stays).

## 4. What delivery 1 moves under this spec

| Here called | On the base | After delivery 1 |
| --- | --- | --- |
| `ChatPane::body` | `chat/src/pane.rs`, with Mini's canvas | P2b takes `mini::` and `spots::` out of `chat/src/{lib,pane}.rs`, `composer/mod.rs`, `log/activity.rs`, and `set_wb_panes` out of `Workbench::render` |
| The header's registration | `chat/src/lib.rs` `init`: `KindHead::extra`, `HeadExtra::chat_from`, `HeadTag` | N2 gives `KindHead` `.kind()` and `.more()`; `HeadTag::chat()` is gone; one "Aa" button |
| Launcher | `workbench/src/launcher.rs` with `launch_button`s and peek timers | N2's layout with shared buttons, no drift |
| Subscribe, reconnect | `core/src/live.rs` `subs`, `socket_loop` | P2a: network change, a new socket at once |
| Send, queue, resume errors | `composer/queue.rs`, `log/parked.rs`, `store.rs` `send` | P2a: queue keyed by uuid, resume as a state machine. Keep both; this delivery changes how they look and where they are said |
| `views.rs` | one file | cut into `top.rs`, `rail.rs`, `tabs.rs` |
| Usage history | does not exist | `usage_dlg::open` (P1b), used by the wait line |
| Date and time | the kit's picker | `w::when` |

Read the joined file before you start on it; if a name here is gone, `git log -S<name>` finds where it went.

## 5. What it is not

The PC client is no phone: no sheets, no pull up for a side question (touch only, R3 D21), no key tools on a terminal. Its narrow chat follows the web's narrow **panel** (R3 1.3: 502, 483, 367, 348, 345, 326, 318, 299), not the phone.

## 6. The small gaps, one by one

Found by reading both sides. **Each is a gap to close.** "→" is the web's.

| # | Where on the PC client | Today → the web's | Owner |
| --- | --- | --- | --- |
| **Words** | | | |
| G1 | `head::mode_info` | "Ask permissions", "Plan mode", "Bypass all" → Manual, Accept edits, Plan, Auto, Don't ask, Bypass checks, each with its description | P1 |
| G2 | composer placeholder | "Message Claude…  (Enter to send, Shift+Enter for newline)" → "Message Claude"; busy "Queue a message, it goes in after this step"; Director "Message the Director" (busy: ". It reads it after this step"); ended "Session ended" | P1 |
| G3 | Send | "Send" always as text → icon; tooltip "Send", busy "Queue: it goes in after this step" | P1 |
| G4 | terminal field | "Type here... (Ctrl+Enter or Send button)" → "Type to this terminal", the hint beside Send | P1 |
| G5 | resume picker | "Open UI Mode — Skip Permissions", "heavy", "Compact first (recommended)", "Load the full conversation", "(untitled session)", "138.2k tokens" → "Open Chat" / "Open Terminal", the meter, "Compact and resume", "Resume", "Untitled conversation" | P2 |
| G6 | `resume::rel_time` | hours for ever → "just now", "5m ago", "3h ago", calendar days, "11 Dec" | P2 |
| G7 | factory result | "The Manager is bringing…", "Send to the Manager" → the Director | N |
| G8 | schedule labels | en-US dates → "16:42", "tomorrow 09:00", "Mon 14 Dec 09:00" (`whenWords`) | P1 |
| G9 | tool names | as sent (`mcp__crundi__show_image`) → verb and argument (`toolVerb`, `toolSummary`) | N |
| G10 | goal | "GOAL", "clear" → "Goal", "Clear", "check 3" / "running" / "set" | N |
| G11 | recap, aside | capitals → "While you were away", "Where this chat stands", "On the side"; no full stop on "Not added to the conversation" | N |
| G12 | header states | "WORKING", "NEEDS INPUT" → Working with its time, Needs input, Waiting, Exited; idle is the still dot alone | N |
| G13 | question | "Submit", "Dismiss", "Other" → "Send", "Skip", "Something else" | N |
| **States** | | | |
| G14 | `questions::respond` | an `ok: false` answer is swallowed → the card opens again and the alert line says why | N |
| G15 | a refused send | a red row in the log → the alert line, words back in the field | P1 |
| G16 | failed upload | a toast → the alert line in the shared words, with Retry | P1 |
| G17 | upload under way | one at a time, Attach dead meanwhile → a row per file, each with its share and "saving" | P1 |
| G18 | chat ended | nothing in the log → the ended line with its code | N |
| G19 | a step that waits on you | spins → no spinner and no time while its card waits | N |
| G20 | AskUserQuestion | row and card → the card alone | N |
| G21 | answered permission and question | the card stays, with a tag → one plain line: what was asked, then "allowed", "always allowed", "denied", "never answered", or the answer and its note; "by Cru" | N |
| G22 | Thinking without text | "~1.0k tokens", a dot while live → "~1k tokens" (`tokensText`), the spinner | N |
| G23 | an older TodoWrite | stays open → only the newest is open | N |
| G24 | secrets dialog | "until" redrawn every 30 s for ever → worked out when it opens (**idle rule, blocking**) | P1 |
| G25 | streaming caret (`log/prose.rs`) | blinks → no caret (R3 D16) | N |
| G26 | terminal caret (`TermCursor::blink`) | its loop ends only on blur → ends too when the panel is no longer drawn (**idle rule**) | P1 |
| G27 | parked terminal | **no pane at all**: `terms::listed` takes only kind "terminal", so a terminal put away vanishes from the PC client → the parked pane with its last screen | P1, P2 |
| G28 | parked chat | 35% behind a dark cover, no gauge, choices only when heavy → DS › Parked chat | P2 |
| G29 | server without a route | "Not supported by this server" as a failure → greyed beforehand by `caps` | all |
| **Keys** | | | |
| G30 | mode menu | no digits → 1 to 6 while it is open | P1 |
| G31 | question | Space and arrows only → 1 to 9 pick, Esc skips, Enter in "Something else" sends; only the newest waiting card of the chat in use, and not while a field, menu or dialog has the keys | N |
| G32 | slash list | matches the start only → the start first, then names that contain it; at most 40; Tab and Enter take it | P1 |
| G33 | chooser | digits none, Tab order by hand → Up, Down, Enter, Esc, focus back to the button | P2 |
| G34 | send key | "[⏎\|⌃⏎] sends" → keycaps "Enter sends", "Ctrl Enter sends" | P1 |
| **Missing** | | | |
| G35 | Text size (`ChatStore::zoom` P2, `TermState::set_zoom` P1) | steps from -4 (9 px) to 8 (21 px), a terminal's to 25 → a chat 9 to 24, a terminal 8 to 28, the number in the menu | N |
| G36 | code block | copy only by a hover hint → a Copy button top right, on tables too | N |
| G37 | log | full width → a column of 820 in the middle once the panel is wider | N |
| G38 | days | none → "Today", "Yesterday", "Mon 14 Dec" before a day's first entry (`syncDays`, `chat-days.json`) | N |
| G39 | session id and cost | under the composer → the "…" menu's first row, "Session 1a2b3c4d · $0.4210", a press copies the id | N |
| G40 | Recorder | no Done → Cancel and Done; Done leaves the words in the field | P1 |

## 7. Projects and chats kept live (c225a5a6, 9a8c100b; P2d)

### 7.1 Why it is slow today

A switch throws everything away and asks for it again. `ProjectPicked` runs each area's `on_project`: the chat area's `clear` drops every `ChatStore`, view and subscription; `terms::clear` drops the emulators; `Workbench::render` calls `self.panes.retain` with the new project's keys, so every panel view goes; Git, Files and Media empty themselves. Then the server sends each conversation whole. The scroll place, the focused panel and the full panel are one set for all projects.

### 7.2 What is kept, and until when

**For each project that was open since sign-in** (a project never opened costs nothing):

| Kept | Where |
| --- | --- |
| Panel views, header and body | `Workbench.panes`, keyed by project **and** panel key (`panel:git` exists in every project) |
| Chats: conversation, rows, list position, open cards, drafts, the /ws stream | `Chats.stores`, `Chats.panes` |
| Terminals: emulator, scroll back, size, unsent words, the stream | `Terms` |
| The factory panel's run view | 7.5 |
| The place: focused panel, strip position, full panel | 7.3 |
| Other panels' last answer | 7.4 |
| Drawer tabs | already per project; `set_project` is only checked, and shows the tab without loading it again |

**The rule** (`keep::plan`), in this order:

1. The open project is always kept.
2. Then the projects with something running, for as long as it runs. First those with a chat working or waiting on someone, an active factory run, or a file edited and not saved; then those with a running terminal; then those with a running service.
3. Then those with nothing running, the last left first: at most `KEPT_IDLE` (3), each for `KEPT_IDLE_FOR` (10 min) after it was left.
4. Never more than `KEPT_MOST` (8) besides the open one. Over it, the last of that order goes.

"Running" comes from the event stream's state, which the client has for every project already: `terminals[].agentState` and `status`, `factoryRuns`, `services`. A project whose last chat falls idle in the background starts its 10 minutes then.

**Let go**: `on_release(project)` runs in every area; the views, stores, emulators and subscriptions are dropped. Coming back then works as it does today. Everything goes at sign-out, on another server and when the project is removed. A chat that ends or is put away swaps its store for the parked pane's, in the background too.

**When it is worked out**: after a switch, after a state event that changed what runs, and at the one moment `plan` names. One timer is armed for that moment; with nothing to expire there is none.

### 7.3 The switch itself

- `Workbench::set_project` swaps the project; `render` no longer retains by the current keys. Panels are found by (project, key), so the first frame after the switch **is** the old picture. No "loading" for a kept project.
- The place is the web's `crundi_wb_place` (`wbPlace*` in W): per project, focused panel, strip `left` and `top`, full panel. Also written to `session.json`, so a project that was let go, or a new start, comes back at the same place, as on the web. A link, a notification or the jump list aims it at its chat (`wbPlaceAim`). It never moves the keyboard's focus on its own.
- Focus: `set_project` first takes the keys from the panel being left (its caret stops, 9.6), then gives them to the panel focused in the new one, if it had them.
- Chats and terminals: `sync` runs **for every kept project**, not only the open one, so a chat opened elsewhere in a kept project is there when you come back.
- A terminal's size is sent again only if the panel's size changed. A chat's list measures again only if its width did.
- After a reconnect, the open project's streams are asked for first, then the others. A snapshot is matched against what is there (`rebuild` keeps the reader's place): the old picture stays until the new one is in.

### 7.4 The other panels

Git, Files, Media, Kanban, Notes, Mindmap and Schedule use `Kept<T>` with the state their `load` fills. `on_project` takes the new project's kept state, or empties itself as today, and then calls `load`, which draws only if the answer differs. Files keeps its folder and open file; an unsaved edit is never dropped (its project counts as `Busy::Working`). In `planning` only those `on_project` functions change.

### 7.5 The factory panel (9a8c100b)

**The cause is not a missing subscription.** The event stream carries every project's runs. Three things in `planning/src/factories/{mod,view}.rs`:

1. `on_project` calls `panel_load`: runs, then triggers, then `view::open`, then `fetch`'s events, then the run, **one after the other**. Meanwhile the previous project's panel stays on screen.
2. When the new project has no active run, `panel_load` clears `panel.active`, but nothing calls `view::close`. The old project's run stays open behind the panel and is asked for every 3 s.
3. `fetch` returns at once while one is under way (`fetching`), so a `factoryRun` event that arrives in that time is lost until the next 3 s poll.

**The fix:**

- At the switch, before any request: put the panel's `V` away under the old project and take the new one's. If there is none, `F.state_runs` (kept from `Event::State`) already names the active run: open it at once with its name, state and step from there.
- The run and its events are asked for together, the lists and triggers after them.
- No active run in `state_runs`: `view::close`, then the panel's own list.
- An event during a fetch sets `again`; the fetch asks once more when it returns.
- A put-away `V` has no timer: `sync_timer` and `sync_wait_timer` go by `showing`, as now. A run in a kept project is brought up to date by its events, at most one request in flight for each.

The panel's look is not touched (4a).

### 7.6 Somebody is there (`shell/src/presence.rs`; D8)

The web's rule: `{type: "presence", active, engaged, project}` on /ws when the window's activation or the project changes and on a new socket, and every 25 s **only while active**. `active`: the window has the focus and is not behind the PC lock. `engaged`: a key, click, wheel or move in the last 10 minutes, in the window or in a page of the drawer; noted as a time, never notifying. The kid screen is not somebody.

A kept project does not count as visited, so the server still puts its idle chats away as before; the panel then turns into its parked card in the background.

### 7.7 Silent while idle

1. **A view that was not in the last frame draws nothing.** GPUI looks up which windows show the entity (`App::notify` in `vendor/gpui/src/app.rs`, `tracked_entities`) and invalidates none. So kept, hidden panels are free to hear their stores.
2. **A hidden chat does the least work.** `ChatStore::set_shown(false)`: messages go into the `Conversation` and mark the entries they changed; no rows are cut, no Markdown is parsed. `set_shown(true)` cuts the marked rows once, before the first frame. `ChatMeta` still notifies, because the rail's dot reads it.
3. **No timer for a hidden project.** Allowed in the background: the live link's batches, the 25 s heartbeat while active, one expiry timer, network requests that an event asked for. Not allowed: carets, activity, clocks (3.4), the 3 s run poll, the wait countdown, the secrets refresh.
4. **What the shell shows of other projects** (dots, counts) compares before it notifies.

Review looks at every `spawn` in the diff for these; 11.1 proves them.

## 8. The transcript and the header (N4)

### 8.1 Header (`chat/src/head.rs`, `workbench/src/{head,extra}.rs`)

Web: `headHtmlLive`, `updateCellHead`, `liveState`, `liveMoreRows`, `chatOwnRows` in W; `shell.css` "chat header". DS › Panels, Chat panel header. R3 3.7, 3.13.

| Piece | States | Notes |
| --- | --- | --- |
| Icon | the chat's or terminal's own at 15; else the kind's | also in the jump list (13), the chooser and the parked header |
| Title and mark | mark while `titleBy` is "person": "You named this. Claude will not rename it." | click to rename as today; a rename from anywhere arrives in `meta` |
| Kind | "Chat"; with a PC a chip: name, offline, busy while bringing back (tooltip W `pctag`) | the chip opens 9.7 |
| State | Working + time; Needs input; Waiting (words as its tooltip); Exited; idle: dot alone; under 496 the word goes, the time stays | who waits: `chatWaitState`: `task` and `limit` are Waiting, all else is on you |
| Plan pill | waiting, being worked through, sent back | opens the plan panel (8.3) |
| Agents, Background commands | hidden at 0; count; live dot; label "4 agents, 2 running" | today's floating badges in `log/agents.rs` go; popover: title, "2 running, 1 finished", Dismiss all, rows, closing line; row → transcript over the log |
| Secrets | count | 9.5 |
| "…" | session row; the panel's rows; Rename; Let Claude name it; Icon…; Bring changes back from …; Scheduled messages n; Enter sends (only where the bar folded it); Context (only where the bar folded it); Stop Claude, two presses, while it works; Put away; Ask on the side | order: the web's `shlPanelMore`. Put away: not for a Director or a collaborator's chat; toast "Put away. Resume it from the workbench." |

- **Let Claude name it**: offered while `titleBy` is "person" or "unknown", not for a shell, a parked pane or a collaborator. `POST …/auto-title`; the three toasts of `letClaudeNameIt`.
- **Icon picker** (`icons.rs`): `V/crundi-chat-icons.js`: search, Recent (six, on this device), Work, Topics, Status, No icon; "Nothing matches “foo”"; saves at once; "The icon could not be saved" in the popover.
- **Ask on the side** opens the web's dialog (`shlAsideOpen`): a question, asking, the answer, its error; a question under way survives closing it. `/btw` still answers in the log.

### 8.2 Rows of the log

Web: `paint` and what it calls in CC; `chat-log.css`. R3 3.1.

| Row | States | Web |
| --- | --- | --- |
| Your message | yours; "Owner", "Crundi" above it in a collaborator's chat | `paint` user |
| Claude's text | streaming (grows, no caret), done; code with Copy; a table with Copy | `md`, `preCopy` |
| Thinking | live, done, no text, opened by you | `thinkingNode` |
| Step | running with its time, done with its result, failed, waiting on you, open | `toolNode`, `toolResult`, `toolIcon` |
| Edit, MultiEdit, Write | "+18 −4", the lines; over 400 "Show all 1,204 lines" | `toolDiff`, `diffNode` |
| Group | folded, open, running, "2 failed · 6 tools"; media and agent rows stay in sight | `toolGroupHead` |
| Agent | running, done, failed; opens its transcript | `toolNode` |
| Todo list | newest open; done, now, waiting | `todoHtml` |
| Result line | "12.4s · $0.0421" | `paint` result |
| **Failed turn** (b8399a18) | The server words it ("This turn failed: <reason>", `claude-ui.js`; `docs/claude-code-2.1.340.md`) and the PC client already shows those words in its error box (`core/src/chat.rs` `shown`, "result"). So: the box in the new look, and a test that a turn failed under `isError` with a text shows that text, never the bare subtype and never the "12.4s" line | `paint` result |
| Notice, error, compacting, ended | | `syncActivity`, `showExited` |
| Day | before a day's first entry in local time; not over rows that are hidden | `syncDays` |

- **The band over the log's foot** (R3 as built): goal, recap and suggestion lie over the end of the log in one column; the log gets that height as padding, so its last line can always be read. Jump to the newest sits above the band.
- **Wait line** (`log/wait.rs`; `setWaitingOn`, `waitGo` in CC, `chatWaitOpen` in W): the server's words, "and 2 more"; a press goes to the entry (flashes once, 600 ms), the plan, the Commands list, the usage history, or a run's screen. A PC's prompt: its card in the log; the Workers tab comes in 4b.
- Selection across rows, links, open in Files, the media viewer, search marks and the driver's hooks stay as they are.

### 8.3 Cards

Web: the functions named; `chat-log.css`. R3 3.2, 3.14. Every state of each card is a picture in 11.2.

| Card | States |
| --- | --- |
| Permission (`permissionNode`) | waiting; without "Allow always" when `suppressAlwaysAllow` or no suggestion; sent on to a factory's decider; sent to the owner, "Carry on without this"; answered in one line, "by Cru" |
| **PC command** (`workerJobNode`, new here) | starting, running, PC away, done, failed (exit n), lost; live tail that follows its end; files sent and back; Cancel. `POST /api/workers {action: "job-cancel"}` |
| Factory result (`factoryResultNode`) | as today, with the Director's words and the lines of 3.6's `diff_view` |
| Question (`questionNode`) | one at a time, "2 of 3", Back; one or several choices; note on a choice; "Something else"; preview; half an answer kept across a restart; outlived its session; answered, skipped |
| **Homepool** (`V/crundi-chat-homepool.js`, new here; `homepool-card.json`) | four kinds; networks, until when, daily cap, fall back, scope; wrong cap; busy; refused by the server; answered here or elsewhere; a collaborator sees it only; an old server: "A homepool request: answer it in Homepool" |
| Plan panel (`renderPlan`) | waiting, being worked through, sent back |
| Goal and its verdict, recap, suggestion, aside | R3 3.1 |

## 9. The composer, the launcher, the terminal (P1)

### 9.1 The box

Web: the build in CC's `mount`, `paintSend`, `doStop`, `chat-composer.css`. R3 3.3. DS › Composer bar.

Field on top, the bar under it: Attach · mode pill · model pill · context meter · space · send key · Voice · Stop · Send with its chevron. Today's status row (state word, clock, session id, model, cost) goes: the state is in the header, the id and cost in "…", the rest in the pills. Above the box, in this order: queue drawers, scheduled rows, voice line, uploads, alert line; the slash list floats over the field.

| Piece | States |
| --- | --- |
| Field | grows to 40% of the panel; focus ring on the box; disabled once ended; its draft per chat and, for a new chat, per project; a parked chat's draft is its own (`draftParked`) |
| Send | Send, Queue, disabled; keeps its fill when the field is empty |
| Stop | only while it works; "Sure?" for 3 s |
| Queue drawers | "Sending · 2 lines · as one message, at the next tool call"; "Sending · not read yet"; "Sent · waiting for Claude to pick it up"; "Sent · Claude is reading it"; "Shown trimmed"; "Click or press ↑ to take it back"; "Held · until this turn ends" for a typed `/autocompact` |
| Voice | hidden when the server cannot listen; on; held; recorder with time, five bars, words, Cancel, Done; "Cru is listening. Switch to this chat?" |

### 9.2 The mode and model menus

Web: `modeMenu`, `useAsDefault`, `modelMenu`, `effortMenu`, `compactMenu`, `setAutocompactLive`. R3 3.4, 3.6; R4 3.5. Today's modal "Permission mode" goes.

- `core/src/models.rs`, pure: Fable first, the model in use matched by its full id and never by a part of its name, `prettyModel`, effort words, sizes, what Auto-compact shows and why it is unavailable. Held by `claude-init-models-2.1.347.json` and the cases of `scripts/test-chat-*` for the same functions.
- **Bypass checks** says why it is unavailable (`bypassWhy`). "Use as default for new chats": star, tick at the end, stays open.
- **Model**: descriptions; "From the next turn" while it works; Effort, Ultracode, Auto-compact; the closing line about re-reading only when there is something to re-read.
- **Auto-compact** with `chat-autocompact-live`: Claude Code's setting for the model, from now or from the turn's end; "Compacts on the next message"; without it, today's "From the next start".
- **Context meter**: hidden while unknown; `warn` past 100k; "raised by Claude Code from 200k".
- A choice shows at once and is taken back with the server's words in the alert line when refused.

### 9.3 Send later

Web: `laterMenu`, `openPick`, `editScheduled`, `openScheduled`. R3 3.5. Today's "Schedule a message" panel goes.

Menu from Send's chevron: In 1 hour, Tonight, Tomorrow morning, Pick a date and time… (`w::when`), When this turn ends, When the usage limit resets; each unavailable with its reason. Rows: at most three, "and 2 more"; Edit puts the text in the field and keeps the draft aside; never sent twice. The list (from "…"): "Scheduled messages", "For this project", "next". Reloaded on `chat-schedule` events and once at the next message's time; no poll.

### 9.4 Uploads and the alert line

`uploadError` (DSJ) in `core/src/uploads.rs`, held by `upload-error.json`; the terminal uses it too. One row per file by its id. Retry keeps the file's bytes only while the line shows. The next good send or upload takes the line away.

### 9.5 Secrets for this chat

Web: `V/crundi-chat-secrets.js`. A popover from the header's key: a row per secret with until when and Revoke; Revoke all; "Pre-authorise a secret" opens its form in place, with PIN or passphrase (`secret-passphrase`), "For how long". No clock (G24).

### 9.6 Launcher and terminal

**Launcher** (`fillRunsOn`, `launchTerminal`, `fillStarts` in W; `shell.css` "launcher"; R3 3.12): Runs on, Empty shell, "Claude" with **Chat** (primary) and **Terminal**, "Starts in Manual".

- *Runs on* appears only when a PC is there: `POST /api/workers {action: "chat-places"}`, kept 30 s, asked again on the `workers` event. This server, then each PC with its live dot; the hint "Runs on Studio PC: its own Claude, the project cloned there; changes come back to a branch here." A PC that goes takes its choice with it. All three launches send `where`. A collaborator never sees it.
- "Starts in …" from `GET /api/chat-defaults`; nothing while unknown or unsupported.
- **No `skipPermissions` and no `permissionMode` in any create body** (`resume::create_body`, `terms::create`). A stored last mode `chat-skip` or `skip` reads as Chat or Terminal. The titles sent stay the web's ("Chat (new)", "Chat (compacted)"): the server knows them as nobody's.
- The pressed button spins, the others are dead; one launch at a time in a panel.

**Terminal** (`shlTermFoot`, `termSendInput`, `termAttachFile` in W; `shell.css` "terminal foot"; R2 3.7): the composer's box with Attach, the hint and Send. The key tools and their button go on the desktop (owner, 13 Dec). Text first, then Enter as its own write 60 ms later; an empty Send is Enter. "New line key" of Settings decides Enter and Ctrl Enter, here and in the screen. Uploads as 9.4. Kept as they are: typing into the screen itself, selection, copy and paste, dropped files, Cru's marks.

**A parked terminal** (G27): `terms::sync` also takes kind "parked" with a `paneKind` other than "ui". `ParkedPane` (10) with the last screen behind it: `GET /api/panes/<id>/preview`, its `screen` fed once into an emulator with no stream and no caret.

### 9.7 Bring changes back (`workbench/src/pull.rs`; 93dcb438)

Web: `V/crundi-pc-pull.js`, all of it; DS › Bring changes back; `specs/workers-protocol.md`, "Bringing work back". From the PC's chip or "…". It lives in `workbench` because chats and terminals both use it.

| State | Shows |
| --- | --- |
| Asking | "Asking Studio PC…" and Close; first whether one is already under way |
| Look | commits (whole), files with sizes and ticks, "and 214 files more"; the total and where it goes; Bring back |
| Older PC app | why it cannot show the list; "Bring everything back" |
| Nothing | "Nothing to bring back." |
| Under way | "12.4 MB of 80 MB", the bar; not known: spinner and how much came; "It carries on if you close this."; Hide, Cancel |
| Being put in place | "It has all arrived. Putting it in place…"; no Cancel |
| Done | where it went, what stayed; Open the folder |
| Cancelled, failed, server restarted | the module's words; Try again |

`POST /api/workers` with `chat-pull-status`, `chat-pull-preview`, `chat-pull-start {all}` or `{leave, take}`, `chat-pull-cancel`; events `pc-pull` on /ws. While it is open and under way it asks for the status when nothing was heard for 4 s (`watch`), one timer armed at the last word; closed, it has none. A start whose answer was lost is asked about, never sent twice (`askStatus`). Ended while closed: a toast. Without `pc-pull`: the single `chat-pull` request and its two toasts. The state machine is pure and in `pull.rs`'s own tests.

### 9.8 Settings: Chats (`chat/src/settings.rs`)

Two rows through `register_settings_part`, in today's Settings: "Permission mode for new chats" and "Auto-compact" per model (R3 3.12, R4 3.5: every state named there). 4b moves them to the Chats page.

## 10. Parked and resumed (P2e)

Web: `parkedDraw`, `mountParked`, `parkedPeek`, `parkedResume`, `openSessionChooser` and `cr*` in W; `parkedModel`, `parkedCard` in DSJ. DS › Parked chat, Token gauge, Decided in phase 4. R4 1.2, 3.1, 3.4.

- **`ParkedPane`** (in `workbench`, so both chats and terminals use it): what is behind at 45% with a fade of its last 48, no cover over it; ghost lines, still, until it is there; the card at the foot in the composer's column. `core/src/parked.rs` is `parkedModel`, held by `parked-card.json`.
- **Card**: why and when, what Resume does, gauge, the long note, Resume, Compact and resume (primary when long), New session, Peek. Busy: one spins ("Resuming…", "Compacting…", "Starting…"), the rest dead. Refused: the words in the card. By height: 330 and 210 (New session a plus alone). "When" is worked out when drawn, never ticking.
- **Peek**: the transcript whole, the real composer, the strip over it with Hide. Anything that would change the chat resumes it first and then goes through; a refusal brings the card back with the words. This replaces "Parked view".
- **Swap**: the state event turns the panel live in the same place, under a new id too. P2a's resume rules stay.
- **Header**: hollow dot, why as the kind ("Closed while idle"), the echo while it resumes, "Close this pane for good".
- A drop on a parked pane: "Resume this pane first, then drop it in"; while peeking the chat takes it.
- **Chooser**: a dialog of 560; New session; "Earlier in this project" with icon, title, "1a2b3c4d · 3h ago · Opus 5.5", "Open elsewhere, opens a copy", meter or KB; the long step for chats only. For **Terminal** as well as Chat (today only chats). Loading after 250 ms, failed with its reason and New session, nothing earlier: launches at once.

## 11. Checks

Rules as in `redesign-8.md` section 11: on the PC only, a passed test is not run again on the same code, chats against `tools/stub-server.sh`.

### 11.1 Tests

| Part | Unit, headless | End to end |
| --- | --- | --- |
| P2c | every field of 3.1 from a snapshot and each event; `meta` with `plan` keeps the rest; `caps` unknown, there, gone after a reconnect; the last guard unsubscribes | `reconnect.mjs`: streams come back, the open project's first |
| P2d | `keep::plan` with a made-up clock: running outlives 10 min, the 4th idle one goes, the 9th goes, falling idle starts the clock, the next moment is named and none when nothing expires; `set_shown`: hidden messages cut no row, shown cuts them once; factory: an event during a fetch is not lost, no run closes the old one | `keep.mjs`: (1) switch away and back: chat, terminal, scroll and full panel as left, and the first picture after the switch has no loading; (2) a chat streams while hidden: **no `rendered()` counter moves**, and coming back shows the new text; (3) let go, then back: loads as today; (4) sign-out empties all. `planning/factories.mjs`: a switch to a project with a run shows its step within a second and then follows it |
| P2e | `parked-card.json`; chooser rows and when-words; Resume, refused, put back | `parked.mjs`: put away, card, Peek and send, Compact, New session, parked terminal |
| N3 | `token-gauge.json`, `chat-diff.json`; the ticker stops when no leaf was painted; the menu's submenu, back and unavailable rows | `gallery.mjs` with the new controls |
| N4 | `chat-days.json`, `homepool-card.json`, `plain-text.json`; tool words and results as CC's; failed turn; question keys; wait states | `chat-log.mjs`: each row and card of 8; `chat-tail.mjs`: a still chat draws nothing, also with an unanswered card |
| P1c | `models.rs`; `upload-error.json`; Send later's times and reasons; edit never sends twice | `chat-composer.mjs`: menus by mouse and by digits, refused choices, queue, two uploads and a failed one, recorder |
| P1d | `pull.rs` through every state from scripted answers; no `skipPermissions` in any body; Runs on with none, one, gone | `launch.mjs`; `workspace.mjs`: foot, hint by the setting, Enter after the text; the caret stops when the panel is hidden |

"Draws nothing": no `rendered()` counter moves in 3 s of a still screen. Fixtures are read through the helper that normalises CRLF.

### 11.2 Pictures beside the web, same size

1440 × 900, those marked * at 1024 × 700 too, in `native-v2/screens/redesign-8/2/<name>-{native,web}.png`. Same project, chats and usage.

1 a chat with every row of 8.2* · 2 an Edit open, a Write, over 400 lines · 3 groups folded and open, a failed step, a running one · 4 a failed turn; the ended line · 5 two days · 6 permission: waiting, sent on, answered · 7 a PC command running, failed · 8 a factory result · 9 a question: one, several with a note, outlived · 10 homepool: access, browsing, answered · 11 plan panel · 12 goal, recap and suggestion over the log · 13 wait line and "Needs input" · 14 header with icon, mark, agents, commands, secrets; the same under 496 and 439 · 15 "…" of a chat* · 16 agents popover, a transcript · 17 icon picker, nothing found · 18 Ask on the side: asking, answered · 19 composer: still, working, queued, held, under 502 and 326* · 20 mode menu; Bypass unavailable · 21 model menu, Effort, Auto-compact · 22 Send later, the picker, scheduled rows, the list · 23 two uploads, the alert line · 24 recorder · 25 secrets, the form · 26 launcher with and without Runs on* · 27 terminal with its foot* · 28 Bring changes back: look, under way, done, failed · 29 parked: short, long, refused, under 330 and 210; a terminal* · 30 Peek · 31 chooser, its long step, failed · 32 Settings' two rows · 33 a server without the new features: the menus' greyed rows

### 11.3 "Done when", delivery 2

| Run's line | How |
| --- | --- |
| Every todo and card of the delivery passes | UAT ticks section 1's rows. c225a5a6's todo "measure today" is closed by the owner's rule against measuring (O1) |
| Matches the web screen for screen | 11.2; and section 6, G1 to G40, one by one |
| No feature discontinued | `features-that-stay.md` "Chat panel", "Terminal panel" and "Sessions and parked chat" walked on the PC. Removed on purpose: Skip permissions halves, key tools (owner); the composer's status row, floating agent badges, "Schedule a message" panel and mode dialog, each with a new home named above |
| Nothing drawn while idle | 7.7 and 3.4 in review; `keep.mjs` (2), `chat-tail.mjs` |
| Tests, CI, UAT, the owner's try | as delivery 1 |

## 12. Build order

One lock for three people; `check -p <crate>` is the cheap turn. `core` and `widgets` rebuild everything after them, so they go first and join together.

| Turn | Has the lock | Meanwhile |
| --- | --- | --- |
| 1 | **P2c**: `core`, `shell`, `chat` with the empty files. Joins alone | N writes N3; P1 writes `models.rs`, `uploads.rs`, `pull.rs`'s states (pure, no lock needed) |
| 2 | **N3**: `-p crundi-widgets`, the gallery. Joins | P2 writes 7; P1 writes the composer |
| 3 | **P2d**: `workbench`, `chat`, `workspace`, `planning`, then one client and `keep.mjs`. Joins | N writes N4, P1 goes on |
| 4 | **P1c**: `-p crundi-chat`, one client, `chat-composer.mjs`. Joins | N goes on; P2 writes P2e |
| 5 | **N4**: `-p crundi-chat`, `-p crundi-workbench`, one client, its suites. Joins | P1 writes P1d |
| 6 | **P2e**, then **P1d**, a crate each. P1d's parked terminal needs P2e's `ParkedPane` | the others take the web's pictures |
| 7 | The delivery's tree: whole build, all tests, the suites of chat, workbench, workspace and planning once | review reads from turn 5 on |
| 8 | Fixes, one build for all of them | P1's GPU frames start (D6) |

Shared crate `chat` in turns 3 to 6: three owners by file, never two in one file; whoever joins second takes the first one's tree before his build.

**Builds**: the table in `redesign-8.md` 12.2 goes on; every handoff adds its lines there. Setting in use: -j6; -j2 after a kill or under 2 GB free. Nothing was built or run for this document.
