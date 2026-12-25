# Build spec: Redesign phase 3, Chat panel

Base `2ab68f5ad0db` on `dev`. One run for the whole phase (owner, 16 Dec); the 3a / 3b line below is only the build order. Sources: `docs/design-system.md` (Rules, Components, Panels and the chat header and composer folds, Phone, Patterns › Chat panel in full, Parked chat for the auto-compact tick, Writing, Decided in phases 1 and 2), `docs/redesign-plan.md` (phase 3, the two rules), `docs/build/features-that-stay.md` (Chat panel and Terminal panel), `docs/build/android-live-race.md`, `docs/build/redesign-2.md` (how phase 2 built the header, `ds.css`, `shell.css`, `crundi-ds.js`, the compact page's sheet list Q20, Android `ui/ds`), the mockup `mockups/workbench-alt-controls.html` (visual reference only; its permission menu has three modes, the spec has six), the layout preview `src/style-layout.js` (frozen; its page-local `dsp-` drawings of the chat are the nearest picture of this spec), the five cards, today's code on every client, and Claude Code 2.1.347 itself (2.7). Line numbers are at `2ab68f5a`.

The result: the chat panel is in the design system on the web, the compact chat page (and so the Android bubble's web twin) and Android: transcript, cards, composer bar and its menus, header tools, phone sheet, launcher. Every chat feature of today stays (section 4). New: permission modes with Bypass in a running chat and a default for new chats, the model menu with Fable, Effort, Ultracode and Auto-compact, the context meter, what a chat waits on, pull up for a side question, chat icons, homepool requests answered in the chat, the header timer, day markers.

```
RUN=/home/crundi/crundi-factory-worktrees/crundi/run_mxqfjmny779f53
SHARED=/home/crundi/.config/crundi/data/factory-runs/run_mxqfjmny779f53/shared
```

Card items are cited as **P1..P19** (phase card `5d900d476056b436`, in its order), **I1..I5** (chat icons `66cdb2f5b9d5ac7d`), **H1..H5** (homepool in chat `d66ef8402d8fe6e5`), **U1..U5** (Android upload error `e18876699a8e8028`), **L1..L5** (Android live race `2a6e6e94c0762203`):

| | Card item | Spec | Part |
| --- | --- | --- | --- |
| P1 | Messages, tool rows, diffs and day markers | 3.1 | W1, AT |
| P2 | Composer bar: attach, permission menu (Bypass greyed with the reason where it cannot), model, context meter, send-key hint and toggle, voice recorder, Stop and queue | 3.3, 3.4 | W3, AC |
| P3 | Split Send with Send later and the scheduled-message row | 3.5 | W3, AC |
| P4 | Header tools: secrets popover with pre-authorise, text size, pin, full screen, close | 3.7 | W2, AT |
| P5 | Phone sheet with all of them | 3.8 | W2, AT |
| P6 | Compact chat page and the phone bubble match | 3.9 | W2, AT |
| P7 | The mapped cards done and moved to Done | I, H, U, L rows | all, Director |
| P8 | Android matches; checks and tests pass | 3.11, 6 | A0, AT, AC |
| P9 | Model menu offers Fable (`claude-fable-5-2`, alias `fable`) with a one-line description; the "Now:" line shows it | 3.6 | S1, W3, AC |
| P10 | Question card | 3.2.4 | W1, AT |
| P11 | Pull up for a side question | 3.10 | W1, AT |
| P12 | What it waits on | 3.2.6, 2.4 | S1, W1, AT |
| P13 | Permission modes (all Claude Code's, Bypass in a running chat, CAPABILITIES; greyed where the server cannot) | 3.4, 2.2 | S1, W3, AC |
| P14 | Every model the plan supports, Fable included | 3.6, 2.3 | S1, W3, AC |
| P15 | Effort switchable in a chat | 3.6, 2.3 | S1, W3, AC |
| P16 | Model menu as Claude's own: descriptions, Effort row, Ultracode switch | 3.6 | S1, W3, AC |
| P17 | Per turn, never mid-turn; the cost before the change | 3.6, 2.7 | S1, W3, AC |
| P18 | Agents and background commands in the header | 3.7.2 | W2, AT |
| P19 | Launcher: one Chat, one Terminal; every chat and Claude terminal launched with `--allow-dangerously-skip-permissions`; Use as default for new chats | 3.12, 2.2 | S1, W2, AC |
| I1 | Decided: the flat set, no emoji | 1.2 | W0 |
| I2 | Server: icon stored with the chat and terminal, in lists and live updates, compatible | 2.5 | S2 |
| I3 | Picker: grouped, colours (O8), search, recent; from the chat's title menu | 3.13 | X |
| I4 | Shown with the title everywhere; What's new step | 3.13, 8 | W0, W2, AT, X |
| I5 | Test: set, shown in every list and head, survives a restart, Claude's rename keeps it | 6 | S2, X |
| H1 | Server: a pending card in the asking chat's stream and in approvals, decided via `decideRequest`; capability | 2.6 | S2 |
| H2 | Card: kind, networks, reason, editable limits, Approve / Refuse; answered everywhere at once | 3.14 | X |
| H3 | Web and compact page; Android card and notification opening it (native client in phase 8) | 3.14 | X |
| H4 | The waiting tool call returns as soon as it is decided | 2.6 | S2 |
| H5 | Tests | 6 | S2, X |
| U1 | Android: close (and swipe) on the error box; cleared on the next good upload or send and on leaving the chat | 3.3.6 | AC |
| U2 | Retry with the same file | 3.3.6 | AC, W3 |
| U3 | One clear line, no repeated reason | 3.3.6 | AC, W3 |
| U4 | Same behaviour on the web (native client in phase 8) | 3.3.6 | W3 |
| U5 | Robolectric test | 6 | AC |
| L1 | Read the drop counter before the connection opens | 3.11.1 | L |
| L2 | A test holding the loop's thread after the subscription: a second connection every time | 6 | L |
| L3 | Check the web and PC clients for the same gap | 3.11.1 | L, W2 |
| L4 | `ChatNetworkSwitchTest` 20 times in a row under load | 6 | L |
| L5 | Read `docs/build/android-live-race.md` first | 3.11.1 | L |

## 0. Open questions

The spec is written on the recommendation in each case; a line that changes with a different answer names its question.

### 0.1 The owner's (what he sees)

| # | Question | Recommendation |
| --- | --- | --- |
| O1 | **The permission pill's short label for Manual** (a panel under 520 wide and the phone). | **"Ask"**, as phase 1 drew it. The others: Accept edits → "Edits", Plan, Auto, Don't ask, Bypass checks → "Bypass". Under a composer of 345 the pill is its icon alone |
| O2 | **The idle placeholder.** Today "Message Claude…  (Enter to send, Shift+Enter for newline)". | **"Message Claude"** on every client; the send key now has its own hint in the bar. While working: "Queue a message, it goes in after this step" |
| O3 | **Agents and background commands, the five points the proposal leaves to you** (design system, Chat panel). | All as proposed: (a) the set's `network` icon for Agents (today's small robot is not in the set); (b) Agents, then Background commands (today commands sit left); (c) no Close button in the list (Esc, a press outside, the phone's scrim or drag); (d) no one-shot pulse when one starts or ends (the count and the dot change); (e) on the phone one mark on the "…" (live green while any runs, grey when all listed have finished), not two counts in place of "Working" |
| O4 | **The phone's Context row and model sheet.** | As drawn on `/dev/style/layout` (`#sheet`, `#model`): the model pill stays in the composer bar and opens the model sheet; the context meter is the panel sheet's first row, "136.0k of 1M" |
| O5 | **Auto-compact.** Claude Code 2.1.347 cannot change a running chat's auto-compact window without writing your own Claude Code settings: `/autocompact` saves the size into `~/.claude/settings.json` for **every** session of that model on the server, terminals included (found by test, 2.7); the session-only route (`apply_flag_settings`) is accepted and ignored. The launch option `--autocompact` works per chat. | **A default in Settings › Chats (Auto unless you set one), and per chat a fourth row in the model menu, "Auto-compact" with the size as its value, that takes effect when the chat next starts** (a resume, Compact and resume, or Crundi coming back), saying so: "From the next start". Crundi never sends `/autocompact`. The alternative, "at once", would change your Claude Code setting for every chat and terminal of that model |
| O6 | **The model pill's text.** | **The model's name alone** ("Opus 5.5"; "Opus" in a narrow bar). Effort and Ultracode are in the menu's "Now:" line and the pill's tooltip ("Opus 5.5, high effort, Ultracode on") |
| O7 | **Bypass in a collaborator's chat.** Every chat gets the flag (your decision of 15 Dec). Today a collaborator's permission asks are sent to you; in Bypass checks nothing would be. | The flag on every chat as decided, and **only you can switch a collaborator's chat into Bypass checks**: in the collaborator's own menu the item stays, greyed, "Only the owner can turn this on" |
| O8 | **Chat icon colours.** The card proposed a colour per icon from 6 to 8 theme tokens; the design system spends colour only on status (`--ok`, `--warn`, `--bad` each mean one thing). | **No colour choice: the icon in the text's own colour**, the shape alone tells chats apart, and green, amber and red keep their meaning. If you want colour: six tints that no status uses (indigo `#8b8ef5`, sky `#38bdf8`, violet `#c084fc`, teal `#2dd4bf`, rose `#f472b6`, slate `#a2a4ac`), as a row in the picker |
| O9 | **The voice recorder's Done.** The design: "Done puts the words in the field". Today: letting go of a hold sends, and voice mode sends each thing you say after a pause. | **Both**: today's sending stays, and the recorder gains **Done** (stop listening, leave the words in the field to edit) beside **Cancel** |

### 0.2 The Director's

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | Where the chat's CSS lives. It is a string array inside `app/vendor/claude-chat.js` (30 to 514) that three people would edit at once. | Part S0 moves it out, unchanged, into three real files under `src/design-system/`: `chat-log.css` (transcript and cards), `chat-composer.css` (composer, menus, voice, upload, queue, schedule), `chat-agents.css` (agents and commands). `src/design-system.js` exports `CHAT_CSS` (the three joined); the main page puts `${CHAT_CSS}` after `${SHELL_CSS}`, the compact page gets it as `chatCss`. `ensureStyles` goes. Classes stay `cc-`; new chat classes are `cc-` too (the chat's prefix; checked free of `ds-` and `shl-`) |
| D2 | `claude-chat.js` is one closure of 5206 lines with three owners. | S0 also reorders `mount()` into contiguous regions with marker comments, no behaviour change: `// ═══ Region K: core` (state, scroll, `setState`, reconcile, history, events, view), `// ═══ Region T: transcript (W1)`, `// ═══ Region C: composer (W3)`, `// ═══ Region A: agents and commands (W2)`. Each region's DOM is built in its own `buildX()` called from K. `scripts/test-chat-regions.mjs` holds the markers' order. After S0, a person edits only their region; a change K needs goes through the Director |
| D3 | The flat icons from inside a vendor script. `ic()` and `ICON_PATHS` are page-local; `claude-chat.js` draws its own inline SVG and Unicode marks. | A served script `/vendor/crundi-icons.js` (S0), built once per version from the page's `ICON_PATHS` (`iconPathsFromPage`, `src/style-page.js:28`), sets `window.CRUNDI_ICONS`; both pages load it before `crundi-ds.js`. `CrundiDS.ic(name, cls)` (W0) returns the same markup as `ic()`. Every inline SVG and Unicode mark in the chat body is replaced by it |
| D4 | The `ds` scope on the chat body. | `.cc-root` carries `ds` (the workbench, the parked peek and the compact page), so `--accent` and `--mono` take their new values inside; the old names alias as in phase 1. Removes the body's reads of `--accent-hover`, `--accent-dim`, `--accent-grad`, `--surface-hi`, `--ring`, `--glow` |
| D5 | The model list. | From Claude Code itself: the `initialize` answer has `models` (value, `displayName`, `description`, `supportedEffortLevels`, `overflow`), which is the plan's own list (2.7). The server keeps the latest one (and on disk), and the menu shows the entries without `overflow`, `default` left out: today Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5, in that order and those words. Before any chat has started, a fallback table with the same four (2.3) |
| D6 | The default permission mode. | Stored on the server (`/api/chat-defaults`, 2.2) so every client and every launch agrees, applied by the server when a create has no `permissionMode` (so an older client's launcher gets it too). Not set: today's behaviour, Claude Code's own `permissions.defaultMode` |
| D7 | Where the flag cannot be given. Claude Code refuses the skip flags as root (`skipPermissionsBlocker`, `src/claude-terminals.js:326`). | The chat starts without the flag, and Bypass checks is greyed: "Claude Code refuses it while Crundi runs as root". On an older server: "This server cannot switch to it in a running chat" |
| D8 | Send later's choices. The design: In 1 hour, Tonight, Tomorrow morning, Pick a date and time. Today: At a time, Turn ends, Limit resets. | All of them, one menu: In 1 hour, Tonight (22:00), Tomorrow morning (09:00), Pick a date and time…, a separator, When this turn ends, When the usage limit resets (unavailable with the reason while the limit warmer is off). Times as the mockup draws them |
| D9 | The scheduled-message row and today's project list. | This chat's waiting messages are dashed rows above the field (at most three, then "and 2 more"); the project's list (today's panel) opens from "Scheduled messages" in the "…" menu and sheet. Edit puts the text back in the field and opens Send later; the old one is cancelled when the new one is saved |
| D10 | The session id chip and the cost, which today sit in the meta line the design removes. | An info row at the top of the chat's "…" menu and sheet: "Session 1a2b3c4d · $0.4210", pressing it copies the id ("Session id copied"). The cost now follows each turn's result (today it is set only from history) |
| D11 | Queue. Today Send reads "Queue" while working. | The split's main half shows `layers` in place of `arrow-up` while the chat works, title "Queue: it goes in after this step"; the placeholder says the same |
| D12 | Effort's words. | Low, Medium, High, Extra high, Max (Crundi's voice settings already say "Extra high" for `xhigh`) |
| D13 | Auto-compact sizes (with O5). | Auto, 200k, 300k, 400k, 600k, 800k, 1M, and only those not over the model's window |
| D14 | The "what it waits on" words. | Worked out on the server in one place (`waitingOn`, 2.4), so the chat line, the strip chip's tooltip, the bubble and the notification say the same words |
| D15 | The header timer (Q12 of phase 2, left to this phase). | `Working 0:42` (mono figures) in the header's state, counted from the server's `workingSince`; one shared 1 s timer, running only while a visible panel's chat works (2.8) |
| D16 | Today's streaming effects (the cursor's blink, the thinking label's shimmer, its caret). | All still: no blink, no shimmer. A thinking block that is live has the spinner; the streaming text has no cursor (it grows) |
| D17 | Day markers. No message carries a time today. | The server adds `at` to every entry (2.4); a marker before the first message of each local day: "Today", "Yesterday", the weekday within six days ("Monday"), else "Mon 14 Dec", with the year when not this year ("14 Dec 2025"). Mono 11/500 `--t3`, centred, 12 above and below. History from an older server has no `at`: no markers |
| D18 | The jump button's nudge, which today runs until you scroll back. | Three times, then still (rule 2); the dot stays |
| D19 | The upload error's words (U3). | One table, both clients (3.3.6) |
| D20 | What effort and Ultracode do to the cache. | Effort: Claude Code sends it per turn on these models (`per_turn_effort_active: true`), so a change keeps the cache; when Claude Code reports `per_turn_effort_changed` false, the menu says a change re-reads the conversation. Ultracode: S1 measures it (2.7) and the menu's closing line follows the result |
| D21 | Pull up on which devices. | On touch (coarse pointer) at any width, tablets included; never with a mouse |
| D22 | The Edit tool's diff. Today every old line is shown removed and every new one added. | A real line diff of `old_string` against `new_string` (LCS over lines, capped at 400 lines, no new dependency), the file path as its head and "+n −m" as the tool row's result; one fixture for both clients |
| D23 | Android's PC bar (a pill, the branch, Bring changes back, inside a pane only). | Its contents go where the web has them: the PC in the header's kind ("On Studio PC"), the branch with it in the sheet's info row ("Runs on Studio PC · branch crundi/chat-1a2b"), Bring changes back in the "…" list, on both clients |
| D24 | `native-v2/` and L3's PC check. | Out of this phase (no Native). L3's PC half is written into the phase 8 notes of `docs/redesign-plan.md` by W2 |

## 1. Shared pieces (built first; everyone builds against this section)

### 1.1 New shared components

Web: `src/design-system/ds.css` and `app/vendor/crundi-ds.js`, **built by the Web shell builder in W0**. Android: `ui/ds/`, **built by Android developer 1 in A0**. Same values on both; phase 1's rules hold (prefixed, forced states `is-hover` / `is-focus` / `is-active`, hover only under `(hover: hover)`, reduced-motion twins under `.ds-still`, touch reach by `--ds-reach`, a test in `scripts/test-design-system.mjs` for each). Each is added to `/dev/style` (the component page; the layout preview stays frozen).

| Component | Web | Android | Anatomy and states |
| --- | --- | --- | --- |
| Two-line row | `ds-row--2`, `ds-row__st` (12 status slot), `ds-row__main`, `ds-row__name`, `ds-row__sub`, `ds-row__time`, `ds-row__chev`, and a sibling `ds-ib--row` for the row's own action | `DsRow2(status, name, sub, time, onOpen, action)` | 48 high (56 on the phone), radius 6, padding 0 8; status slot 12 wide (a `ds-dot`); name 13/500 `--t1` over sub 12 `--t2`, each one line with an ellipsis; time mono 12 `--t2` and `chevron-right` 13 `--t3` right; the part that opens is one `<button>`, the action (Dismiss, `x`, "Dismiss") a separate 24 row icon button beside it. Hover `--bg3` on the open part only |
| Sheet row with a description and a tick | `ds-sheet__row` gains `ds-sheet__body`, `ds-sheet__desc`, `ds-sheet__tick` (16 column, `check` 14), `ds-sheet__row--2` | `DsSheetRow(description=, checked=)` (exist; checked draws the tick column) | 56 high with a description (title 14/500, description 12.5 `--t2`, wraps to two lines), 48 without; the tick column on every row of a sheet or on none, as the menu |
| Sheet separator, group label, closing note | `ds-sheet__sep` (1 px `--line`, 4 0), `ds-sheet__grp` (12 `--t3`, 8 16 4), `ds-sheet__note` (12.5 `--t2`, 12 16 4) | `DsSheetSeparator()`, `DsSheetGroup()` (exists), `DsSheetNote(text)` | The web promotes `shl-sheet__sep` and `shl-sheet__grp` (`shell.css`) to these; `shl-` names stay as aliases for the shell until phase 7 |
| Popover dialog | `ds-pop`, `ds-pop__head`, `ds-pop__title`, `ds-pop__desc`, `ds-pop__act` (a head action: "Dismiss all"), `ds-pop__body`, `ds-pop__note`; `CrundiDS.openPop(trigger, pop, { align: 'end' })`, `closePop()` | `DsPopover(anchor, title, description, headAction, note, onDismiss, content)`; on a phone it is a `DsBottomSheet` with the same parts | The menu's surface (`--bg2`, `--line-2`, radius 12, 6 padding, shadow, min 240, max 392 and the window less 16), 180 ms fade and 4 rise; `role="dialog"`, `aria-labelledby` the title; Tab moves through it, no arrow keys; Esc or a press outside closes it and gives focus back to the trigger; opened by keyboard, focus to its first control; by pointer, the dialog holds focus with no ring |
| Context meter | `ds-ctx`, `ds-ctx__bar`, `ds-ctx__fill`, `ds-ctx__tick`, `ds-ctx__v`; `CrundiDS.ctx(el, { tokens, window, compactAt })` | `DsContextMeter(tokens, window, compactAt, long)` | Bar 40 × 4 (48 in a sheet row), radius 2, `--bg3`; fill `--t2` (`--warn` past 100k, `HEAVY_TOKENS`, as the gauge); tick 2 × 10 `--t2` at the auto-compact point; value mono 12 `--t3` "136.0k" (the sheet row: "136.0k of 1M"). Title "Context: 136.0k of 1M, auto-compact at 400k". No window known: the bar is hidden and the value alone shows. Writes the DOM only when a value changed |
| Send-key toggle | `ds-keys-tg` (a `<button>`: `ds-kbd` keycaps + "sends", 12 `--t3`, 28 high, padding 0 8) | `DsSendKeyToggle(enterSends)` | "Enter sends" or "Ctrl Enter sends" ("⌘ Enter" on a Mac), `aria-pressed`, title "Click for Ctrl Enter" / "Click for Enter"; hover `--bg3` |
| Wait line | `ds-wait`, `ds-wait__ring`, `ds-wait__words` | `DsWaitLine(words, onClick)` | A `<button>` the composer's width, 28 high, no fill; `--warn` dot (6) in a 16 ring of `--warn` at 40%; words 14/500 `--warn`, one line, ellipsis; mono spans (`code`) in Geist Mono; focus ring; hover underline |
| Alert line | `ds-alert`, `ds-alert__ic`, `ds-alert__t`, `ds-alert__act`, `ds-alert__x` | `DsAlertLine(text, actionLabel, onAction, onDismiss)` | One row above the field: `alert-triangle` 14 `--bad`, the words 12.5 `--t1` (wraps to two lines at most), an optional small default button ("Retry"), then a 24 row icon button `x` "Dismiss"; `--bad-dim` background, radius 8, padding 6 8; `role="alert"`. Swipe sideways on touch dismisses it (web: a pointer drag over 80 px; Android: `SwipeToDismissBox`) |
| Pull hint | `ds-pull`, `ds-pull__ring` (an SVG ring), `ds-pull__t` | `DsPullHint(progress)` | 40 high under the last message: a 20 ring with the `aside` icon 12 inside, the ring's stroke `--accent` drawn to `progress` (0 to 1), "Pull up for side chat" 13 `--t2`; drawn from the finger's position only (no loop) |
| Recorder | `ds-rec`, `ds-rec__dot`, `ds-rec__t`, `ds-rec__wave` (5 bars), `ds-rec__words` | `DsRecorder(seconds, levels, words, onCancel, onDone)` | In the field's place, 40 high: a still 8 `--bad` dot, the timer mono 12 `--t1` (m:ss), five bars 2 wide, 4 to 16 high, `--t2`, then what was heard (13 `--t2`, one line, from its end), then Cancel (ghost small) and Done (default small) |
| Chat icon | `CrundiDS.chatIcon({ name, color }, size)` → `<span class="ds-chic">` with `ic(name)`; sizes 13, 15, 20 | `DsChatIcon(icon, size)` | The icon in the text's colour (O8; with colour, the token's colour); nothing when the chat has no icon |

`crundi-ds.js` also gets `CrundiDS.ic(name, cls)` (D3) and `CrundiDS.dayLabel(atMs, nowMs)` (D17, pure; Android `ChatDays.label(at, now)`), `CrundiDS.lineDiff(a, b, { max: 400 })` (D22, pure; Android `ChatDiff.lines(a, b)`), and `CrundiDS.uploadError(name, err)` (3.3.6, pure; Android `UploadWords.line(name, error)`), each held to one fixture file shared by both clients (6.1).

### 1.2 Icons

Added to `ICON_PATHS` (`src/webapp-html.js` 3897 to 3984) by **W0**, Feather's drawings on the set's grid and stroke; then A0 runs `android/tools/gen-icons.mjs` and drops from `android/tools/icons-extra.json` what is now in the set. Nobody else edits the block in this phase.

- Chat: `aside` (Feather `message-circle`), `alert-triangle`, `circle`, `check-square`, `slash` (Don't ask), `corner-down-left` (not drawn as a keycap; for the in-log "sent" mark), `chevron-up`, `code` (W0 checks each against the set first and adds only the missing ones; `arrow-up`, `layers`, `paperclip`, `mic`, `stop` are used as they are).
- Chat icons picker (I1, I3), grouped. **Work**: `code`, `bug`, `rocket`, `flask` (test), `book` (docs), `pen-tool` (design), `database` (data), `server`, `tag` (release), `shield`, `git-branch`, `terminal`, `cpu`, `cloud`, `package`, `tool`. **Topics**: `message-square`, `lightbulb` (idea), `music`, `film`, `image`, `dollar-sign`, `shopping-bag`, `home`, `send` (travel), `heart` (health), `smile` (kids), `gamepad`, `globe`, `calendar`, `users`, `mail`. **Status**: `star`, `flag`, `pin`, `alert-triangle`, `check`, `clock`, `eye`, `zap`. 40, of which these are new: `bug`, `rocket`, `flask`, `book`, `pen-tool`, `database`, `tag`, `cpu`, `cloud`, `package`, `tool`, `lightbulb`, `dollar-sign`, `shopping-bag`, `home`, `heart`, `smile`, `gamepad`, `calendar`, `users`, `star`, `flag`. The list of ids lives once in `app/vendor/crundi-chat-icons.js` (`CHAT_ICONS`) and Android's `ChatIcons.kt`, held equal by a test (6.1).
- Mode icons: Manual `shield`, Accept edits `pencil`, Plan `list`, Auto `zap`, Don't ask `slash`, Bypass checks `shield-alert`.

### 1.3 Breakpoints and folds

Phase 2's: phone `(max-width: 640px)` / under 641 dp; panel folds by the header's container (`ds-ph`, `(max-width: P − 19px)`). New, **the composer's own container**: `.ds-composer` gets `container: cc-bar / inline-size` (the composer is the container, as the header is), so a fold under a composer width C is `@container cc-bar (max-width: C − 1px)` with the design's numbers (Panels, "What the composer bar gives up"): under 588 the send-key hint; under 502 (a panel under 520) the context meter and the pill's short label; under 367 the model's family alone; under 345 the permission pill's icon alone; under 318 no chevron on the model pill; then the model name's ellipsis. Android measures the composer's own width the same way. Voice, Stop and Send never move.

*As built (UAT round 1, F1):* the composer's container measures its content box (8 + 8 padding, 1 + 1 border), so a fold under a composer of C is written `(max-width: C − 19px)`, as the header's are: 569 for the send-key hint and 483 for the context meter (`ds.css`); the composer's own three (the model's family, the pill's icon, the chevron) become 348, 326 and 299 in `chat-composer.css` (the composer's half of F1). When the meter has folded on the desktop, the panel's "…" menu gains the Context row (F75).

### 1.4 Host contract of the chat body (`CrundiChat.mount(el, opts)`)

Fixed now so W1, W2 and W3 build against one shape. W2 writes the hosts (workbench `mountChat` 8577, the parked peek `mountParked` 8935, the compact page `start()` 1159); W1 and W3 read these opts in their regions.

New opts (all optional; an older host passes none and the body still works):

- `caps: () => Set` the server's capabilities (`chat-effort`, `chat-defaults` and the rest of 2.1).
- `onAgents(summary)` → `{ agents: { n, running, failed }, tasks: { n, running, failed } }`, called when a count or a running state changes (never on a timer). The host draws the header buttons (3.7.2).
- `onWaiting(waitingOn | null)` the chat's wait (2.4), for the host's header and lists.
- `onState({ state, since })` for the header timer.
- `layout: 'panel' | 'page'` (the compact page passes `'page'`).

New view methods: `view.openAgents(kind, trigger)` (the popover from a header button; on the phone a sheet), `view.agentsSummary()`, `view.openScheduled(trigger)` (3.5), `view.setEnterSends(on)` / `view.enterSends()` (the phone sheet's switch), `view.context()` (`{ tokens, window, compactAt }` for the phone's Context row), `view.openModel(trigger)` (the model sheet from elsewhere), `view.askAside(question?)` (pull up and "Ask on the side"), `view.scrollToEntry(id)`.

Android: the same split as functions on `ChatUi` / `ChatActions` (A0 writes the fields and the action names; A1 and A2 fill them).

### 1.5 Plug points for the cross-cutting parts (X)

- Web transcript: `paint()` hands an entry of kind `homepool` to `window.CrundiChatCards.homepool(entry, ctx)` when that exists (`ctx`: `apiFetch`, `toast`, `caps`, `patch(entry)`), else draws a one-line notice "A homepool request: answer it in Homepool". W1 writes the hand-off; X writes `app/vendor/crundi-chat-homepool.js`.
- Web picker: the chat's "…" (workbench and compact page) has a row "Icon…" (`smile`) calling `window.CrundiChatIcons.open(chatId, trigger, current)`; W2 adds the rows, X writes `app/vendor/crundi-chat-icons.js`. Both pages load the two new scripts (S0 adds the tags).
- Android: `ChatEntryView` hands kind `homepool` to `HomepoolCard(entry, actions)` (A1 writes the call, X the file); the chat's "…" and the pane's "…" have "Icon…" calling `onChatIcon()` → `ChatIconSheet` (A1 the rows, X the file).

## 2. Server and capabilities

**Built by the Web chat builder** (S1 and S2). Backwards compatible both ways: every new route and field is optional and named in `CAPABILITIES`; a client meeting a missing route (404 or 405) or a missing capability says "This server does not support it" on the control that needs it (Android `routeMissing()`); `MIN_CLIENT` and Android's `MIN_SERVER` are not raised.

### 2.1 Capabilities (`src/client-version.js`, after `chat-project-name`, each with its comment)

`chat-launch-bypass` (2.2), `chat-defaults` (2.2), `chat-models` (2.3), `chat-effort` (2.3), `chat-ultracode` (2.3), `chat-autocompact` (2.3), `chat-context` (2.3), `chat-working-since` (2.4), `chat-waiting-on` (2.4), `chat-times` (2.4), `chat-icons` (2.5), `homepool-in-chat` (2.6).

### 2.2 Launch, modes and the default (P13, P19)

- `src/claude-ui.js` `create` (1263): every chat, the owner's, a collaborator's and a factory employee's, gets `--allow-dangerously-skip-permissions` unless `skipPermissionsBlocker()` refuses (D7). `s.bypassOffered = true` when given. A create with `skipPermissions: true` (an older client's launcher) still launches with `--dangerously-skip-permissions` as today.
- `src/claude-terminals.js` (`flagList`, 506): a Claude terminal gets `--allow-dangerously-skip-permissions` too (Bypass through Claude Code's own mode cycle), and `--permission-mode <default>` when a default is set (2.2 below) and the create named no mode.
- `setPermissionMode` (3329): Bypass is allowed when `s.bypassOffered` (or `s.skipPermissions`); otherwise today's refusal, reworded "This chat was started without the bypass option. Start a new chat to use it". A collaborator principal asking for Bypass in a collaborator's chat is refused with 403 "Only the owner can turn this on" (O7); the route passes `principal` down.
- Snapshot and `meta()` gain `bypass: { ok: true }` or `{ ok: false, why: '<words>' }` (D7's words), and a `meta` event when it changes.
- Claude Code 2.1.347 calls the first mode "manual" and answers `default`; the wire keeps `default`; the label is Manual.
- **Default for new chats**: `src/chat-defaults.js` (new): a record in `config.dataDir/chat-defaults.json` (mode 0600) `{ permissionMode: '' | 'default' | 'acceptEdits' | 'plan' | 'auto' | 'dontAsk' | 'bypassPermissions', autocompact: '' | 'auto' | <tokens> }`. Routes (owner only; 403 for a collaborator): `GET /api/chat-defaults` → `{ ok, permissionMode, autocompact }`; `POST /api/chat-defaults` with either field → the record, and an SSE `chat-defaults` event. `create` uses the default when its body has no `permissionMode` (not for a collaborator, whose mode is forced, nor for a factory chat, whose runner sets its own). Bypass as the default launches with the allow flag and `--permission-mode bypassPermissions` (S1 checks this on 2.1.347 and writes the result in 2.7).

### 2.3 Models, effort, Ultracode, auto-compact, context (P9, P14 to P17)

- `src/chat-models.js` (new): `FALLBACK_MODELS` (Opus 5.5 "For complex work and everyday tasks", Fable 5.2 "For your toughest challenges", Sonnet 5.5 "Most efficient for simpler tasks", Haiku 5.5 "Fastest for quick answers", each with `full` id and the five effort levels), `MODEL_WINDOWS` (1M for current Opus, Sonnet, Haiku 5.5 and Fable; 200k for Haiku 4.5; phase 4's gauge reads it too), `modelsFromInit(models)` (drops `default` and `overflow`), `windowOf(modelId)`, saved to `config.dataDir/chat-models.json` when an `initialize` answer brings a different list.
- `GET /api/chat-models` → `{ ok, models: [{ id: 'opus', full: 'claude-opus-5-5', name: 'Opus 5.5', description, efforts: [...], window: 1000000 }], source: 'claude' | 'fallback' }`.
- Snapshot and `meta` events: `model` (as today), `modelId` (the resolved full id from `system/init`), `effort` (from `get_settings` → `applied.effort`, asked once after `initialize` and after each change), `perTurnEffort` (from `init.per_turn_effort_active`; `system/per_turn_effort_changed` sets it false), `ultracode`, `ultracodeAvailable` (from `get_settings` → `applied`; asked again after a model change), `autocompact` (the chat's own choice: '' for the default), `context: { tokens, window, compactAt }`.
- `POST /api/ui-sessions/<id>/effort { effort }` (low, medium, high, xhigh, max; else 400) → `control_request` `apply_flag_settings { settings: { effortLevel } }`, then `get_settings`; `{ ok, effort }`. While a turn runs Claude Code applies it from the next request: the answer carries `nextTurn: true`.
- `POST /api/ui-sessions/<id>/ultracode { on }` → `apply_flag_settings { settings: { ultracode: on } }`, then `get_settings`; refused with 409 "Not available on this model" when `ultracodeAvailable` is false.
- `POST /api/ui-sessions/<id>/autocompact { window: 'auto' | <100000..1000000> }` → stored on the session and its pane record (`src/panes.js`, so a park, resume or restart keeps it), passed as `--autocompact` at the next launch; `{ ok, autocompact, from: 'next-start' }` (O5). New chats take the default's `autocompact` at launch. Never sends `/autocompact`.
- `model` (existing, 6838): unchanged route; the answer gains `nextTurn` while working.
- Context: after `initialize` and after each `result`, and after a compaction notice, the server sends `get_context_usage { detail: 'summary' }` and keeps `tokens` = `totalTokens`, `window` = `windowOf(modelId)`, `compactAt` = `maxTokens − <the autocompact_buffer category's tokens>` (the point where Claude Code compacts; S1 confirms it against one compaction on a scratch chat and writes it in 2.7). A `meta` event `{ context }` when it changes. Never asked while a turn runs, never on a timer.

### 2.4 State, times, waits (P1, P12, D14, D15, D17)

- `workingSince`: set when `setState(s, 'working')` comes from another state, cleared otherwise; in the snapshot, `meta()`, the `state` event (`{ type: 'state', state, since }`) and each chat of `GET /api/ui-sessions` and the SSE state. Claude terminals carry it where the server knows the change (the `needs-input` / working detection of `claude-terminals.js`).
- `at` (ms) on every entry: `Date.now()` when emitted live; from a transcript record's `timestamp` when history is read (`readTranscriptTail` and the entry builders at 214 to 253); a subagent's entries the same.
- `waitingOn`: `src/chat-waiting.js` (new) `waitingOf(session) → null | { kind, words, target, more }`, one function, used by the snapshot, a `meta` event when it changes, `GET /api/ui-sessions`, the bubble's state (`/api/ui-sessions` list for Android's `LiveCards`), and the notification text (`notifyEvent` for needs-input). Kinds in the order of who must act first, the words exactly the design's:

| kind | When | words | target |
| --- | --- | --- | --- |
| `permission` | a pending permission entry | "Waiting for you: allow `npm test`" (the tool's display name and its argument: the Bash command, the file path, else the tool's name; cut at 80) | `{ entryId }` |
| `question` | a pending question entry | "Waiting for your answer: Which should I do first?" (the first question, cut at 80) | `{ entryId }` |
| `plan` | plan proposed, not answered | "Waiting for you to approve the plan" | `{ plan: true }` |
| `homepool` | a pending homepool request of this chat (2.6) | "Waiting for you: homepool access" | `{ entryId }` |
| `pc` | a worker PC chat whose prompt can only be answered on the PC (the worker's report) | "Waiting for you on your PC" | `{ pc: '<id>' }` |
| `task` | state `waiting` on its own background work (the turn parked; `activeTriggers`) | "Waiting for a background task: `npm run build`" (the command's description, else its command, cut at 60) | `{ taskId }` |
| `limit` | a rate-limit event with a reset time ahead | "Waiting for the usage limit: resumes at 14:00" (local 24-hour time, mono) | `{ resetsAt }` |

  Several at once: the first by the table's order, `more` = how many others ("and 2 more" is the client's). A terminal panel's own `needs-input` uses "Waiting for you in the terminal" (no server change; the clients write it).

### 2.5 Chat icons (I2, I5)

- `POST /api/ui-sessions/<id>/icon { name, color }` and `POST /api/terminals/<id>/icon { name, color }`; `name` one of the picker's ids (1.2) or `''` (no icon); `color` `''` or one of O8's tints (only if he takes them). Owner and the chat's own collaborator; 400 for an unknown name.
- Stored with the chat's title record (`src/chat-title.js`, keyed by the chat id, so a restart, a park and a resume keep it, and Claude's renames never touch it; the auto-titler never sets an icon).
- `icon: { name, color }` (absent when none) in the snapshot, `meta()` and `meta` events, `GET /api/ui-sessions` and its parked panes, the SSE state `terminals`, the resume chooser's rows (`/api/ui-sessions/resumable`), the jump search's data, factory run views' chat links, and Kanban card links to a chat where they exist. An older client ignores the field.

### 2.6 Homepool requests in the chat (H1, H4)

- `src/homepool-store.js`: `onChange(cb)` called with the request after `addRequest` and `decideRequest`.
- `src/homepool-service.js`: `homepool_request` and `browserAsk` stop polling every 1.5 s: they wait on a promise the store's change resolves (the 10 minute limit stays), so the tool call returns the moment it is decided, wherever.
- `src/webapp.js` wires a listener: a request with a `chatId` of a live chat emits an entry in that chat (`claudeUi.emitHomepool(chatId, entry)`, a new export of `claude-ui.js`): `{ id, kind: 'homepool', at, requestId, req: { kind, name, networks, reason, project }, networks: [{ id, name }], status: 'pending' }`; a decision patches it (`status: 'approved' | 'refused'`, `decided: { by: 'chat' | 'settings' | 'approvals', key: { networks, expiresAt, dailyCapMb, fallbackToServer } }`). The entry is kept with the chat's messages (a reload shows it), so `waitingOn` sees it.
- Decided through today's `POST /api/homepool { action: 'request-decide', id, approve, changes }` (owner only), which now also records `by`.
- `approvalsSnapshot` (webapp.js) lists pending homepool requests as `source: 'homepool'` with `sessionId`, `title` ("Homepool: access for <chat title>"), `detail` (the reason); `POST /api/approvals` with `source: 'homepool'` decides them (approve with no changes, or dismiss = refuse). `broadcastApprovals()` on each change.
- The owner's notification says "Approve it in the chat, or in Homepool" and carries the chat (`chat: { id, project, title }`, as today), so tapping it opens that chat.

### 2.7 What Claude Code 2.1.347 does (tested on this server, 16 Dec)

A throwaway stream-json session in a temp folder (`--allow-dangerously-skip-permissions`, control requests only, nothing left running; transcripts removed):

- `set_permission_mode bypassPermissions` succeeds in a session launched with `--allow-dangerously-skip-permissions` (also the 15 Dec test); `set_permission_mode manual` answers `{ mode: 'default' }`. `--permission-mode` choices: acceptEdits, auto, bypassPermissions, manual, dontAsk, plan.
- **Effort changes in a running session**: `apply_flag_settings { settings: { effortLevel: 'low' } }` succeeds and `get_settings` then reports `applied.effort: 'low'`. The `init` message carries `per_turn_effort_active: true` (Opus 5.5, Haiku 5.5): an effort change keeps the prompt cache, because the effort is sent inside the conversation; Claude Code says it falls back (cache-rewriting) after `system/per_turn_effort_changed`.
- **Ultracode changes in a running session**: `apply_flag_settings { settings: { ultracode: true } }` succeeds; `get_settings` → `applied: { ultracode: true, ultracodeRequested: true, ultracodeAvailable: true }`. Claude Code's own words: "Hosts should offer an Ultracode control only while [`ultracodeAvailable`] is true". The `/effort` command also takes `ultracode [on|off]`. **Measured by S1 (16 Dec): switching Ultracode keeps the prompt cache.** One Haiku 5.5 session, six one-word turns, `cache_read_input_tokens` / `cache_creation_input_tokens` per turn: 1st 0 / 27127 (a new conversation); 2nd 14710 / 14637; Ultracode switched on, 3rd 29347 / 6631 (everything before it read from the cache, its own instructions written once, about 6.6k); 4th 35978 / 208; Ultracode switched off, 5th 36186 / 68 (nothing rewritten); effort set to low, 6th 36254 / 39 (nothing rewritten). So the menu's closing line says a change keeps the cache, and turning Ultracode on adds its instructions (about 6.6k tokens) to the conversation once.
- **Auto-compact**: `--autocompact <auto|tokens>` at launch sets the session's window (`get_context_usage` → `maxTokens: 250000`, `autocompactSource: 'settings'`) and writes nothing. `apply_flag_settings` with `autoCompactWindow` (top level or in `modelSettings`) is accepted and has no effect (`maxTokens` unchanged). The `/autocompact 200000` command works at once (`result`: "Auto-compact window for Haiku 5.5 set to 200k tokens") **and writes `modelSettings[<model>].autoCompactWindow` into `~/.claude/settings.json`**, so every later session of that model on the server takes it (the test's write was found and taken out of the file at once). Hence O5.
- **Models**: the `initialize` answer's `models` is the account's list: `default` (Opus 5.5, "Default (recommended)"), `opus` Opus 5.5, `fable` Fable 5.2, `sonnet` Sonnet 5.5, `haiku` Haiku 5.5, each with `description` (the design's words) and `supportedEffortLevels` (low to max), then `overflow: true` older ones (Fable 5.1, Haiku 4.5, Sonnet 5 …).
- **Context**: `get_context_usage { detail: 'summary' }` answers at once, without a turn: `totalTokens`, `maxTokens`, `rawMaxTokens`, `autocompactSource`, and categories including `autocompact_buffer` (33000 there).
- **The compaction point, against real compactions (S1, 16 Dec)**: Haiku 5.5 launched with `--autocompact 100000` (`maxTokens` 100000, `autocompact_buffer` 33000, so `compactAt` = 67000). Turns of about 9k tokens each: the context read 25378, 35702, 46498, 55159, 63772 between turns with no compaction; the turn sent at 63772 compacted first (`status: compacting`, then `compact_boundary` with `trigger: 'auto'`, `pre_tokens: 68822`, `post_tokens: 15426`), and the context read 38311 after it. A second run with turns of about 30k agreed: a turn sent at 84391 compacted (it failed once with `compact_error: 'too_few_groups'`, the conversation being one huge message, and succeeded on the next turn at 143702), and turns sent at 72539, 72827 and 72671 compacted each time. So Claude Code compacts when the conversation **with the message being sent** passes `maxTokens − autocompact_buffer`: `compactAt` is that point, and a meter near it means the next message will likely compact. (The very first turn of a conversation is not compacted however big it is: nothing before it to summarise.) `get_context_usage` keeps reporting `maxTokens` as the `--autocompact` window, `rawMaxTokens` the same, and `autocompactSource: 'settings'`.
- **Bypass as the default (S1, 16 Dec)**: `--allow-dangerously-skip-permissions --permission-mode bypassPermissions` starts the session in Bypass checks: the `initialize` answer has `current_permission_mode: 'bypassPermissions'`, nothing is asked first, and `set_permission_mode` moves out of it and back as in a session launched with the allow flag alone. That is the launch Crundi gives a new chat when Bypass checks is the default.
- **Models' fields**: each entry of `initialize`'s `models` has `value`, `resolvedModel` (the full id, which `full` takes), `displayName`, `description`, `supportsEffort`, `supportedEffortLevels`, and `overflow: true` on the older ones. `get_settings` → `applied.model` is the resolved model too, before any turn (`system/init` brings it with the first turn). Captured as `scripts/fixtures/claude-init-models-2.1.347.json`.

## 3. Screens and states

"Web" is the workbench chat panel; "Compact" is `/chat/<id>` (the same body, `layout: 'page'`); "Android" is the app's chat (bubble, full screen, pane). Each subsection names the design-system section it follows and today's code.

### 3.1 Transcript (Patterns › Chat panel, Messages; P1; W1, AT)

Today: `claude-chat.js` `paint` 1754, `toolNode` 1912, `toolGroupHead` 1889, `thinkingNode` 1855, `toolDetailHtml` 695 (module level); CSS 31 to 127, 178 to 180, 282 to 285, 304 to 316, 372 to 374, 398 to 401, 435 to 448. Android `ChatEntries.kt` (`ChatEntryView` 178, `UserBubble` 212, `Assistant` 232, `Thinking` 240, `Tool` 276, `MediaGroup` 333, `ResultLine` 439, `ErrorBox` 476, `ActivityRow` 485), `ChatSummaries.kt` (`ToolBatchRow` 189), `Chat.kt` LazyColumn 416.

- **Log**: `--bg0` on the phone and in full screen, the panel's `--bg1` framed; padding 16 (chat body padding), entries 12 apart; in full screen centred in 820. Text 13/1.5 (phone 15/1.6), scaled by the text size (`--cc-fs`, Android `ChatTextSize`).
  *As built (Director, F26):* in any panel wider than 820, not only in full screen, the transcript, the wait line and the composer centre in a column of at most 820.
- **Day markers** (D17): `cc-day`, before the first entry of each local day.
- **Yours**: right, `--bg3`, radius 12 12 4 12, padding 8 12, max 85%; author label (Owner, Crundi, a collaborator's name) 12 `--t3` above it when the chat has a collaborator (today's `by` rule, 1761); links and paths as today.
- **Claude's**: plain text `--t1`, Markdown as today (`md()`), code blocks on `--bg0` (`--bg1` inside a `--bg0` log), radius 8, Geist Mono 12; copy on hover for code, links and paths (`copyHint`, 1241) with `CrundiDS.ic('copy')` / `check`; on touch a long press opens Open / Copy (Android's `PathMenu`, `LinkMenu`, `CodeMenu`; the web gets the same as a small `ds-menu` on a long press).
- **Thinking**: a row 28 high: `chevron-right` 13 (turned when open), "Thinking" 13 `--t2` with the spinner while live (D16), "Thought for ~12k tokens" when it has no text; opens to its text 12.5 `--t2` with a 1 px `--line` left rule; folds itself 5 s after it ends (today's `THINK_LINGER_MS`).
- **Tool rows**: one 28-high row each along a 1 px `--line` left rule at 12: icon 13 `--t3` (by tool: Bash `terminal`, Read `file-text`, Edit/MultiEdit/Write `pencil`, Grep/Glob `search`, WebFetch/WebSearch `globe`, Task/Agent `network`, TodoWrite `list`, an MCP tool `server`, else `zap`), verb 13/500 `--t1` (the tool's label, `mcp__x__` stripped), argument mono 12 `--t2` (ellipsis), result mono 12 `--t3` right. Results: Read "212 lines", Grep/Glob "4 files" / "12 matches", Edit "+18 −4" (`--ok` / `--bad` figures), Write "+40", Bash "exit 1" in `--bad` when not 0 (else nothing), a failed call "failed" `--bad`. A running step: `--bg2` row, the spinner in the icon's place, its timer mono (m:ss) right, ticking once a second while the row runs and is on screen (2.8). A click opens the detail below the row (`--bg2`, radius 8, the input and the result, result cut at 6000 as today).
- **Groups**: a run of tools folds into one row "6 tools" with `chevron-right`; open shows the rows. Media stays visible while folded; subagent rows never fold (Android's rule; the web gets it).
- **Diffs** (D22): `cc-diff` on `--bg0`, radius 10, 1 px `--line`, Geist Mono 12; head: the path 12 `--t3` and "+18 −4"; lines: context `--t2`, added on `--ok` 8% with `--ok` text, removed on `--bad` 8% with `--bad` text, `+` / `−` in a 12 gutter; over 400 lines "Show all 1,204 lines". Write: the content as added. The factory card's full diff uses the same lines.
- **TodoWrite**: the checklist inside the row's detail and shown open while it is the latest: `check-square` `--ok` done, `play` `--t2` in progress, `square` `--t3` pending; done items `--t3` (no strike-through: the design has no text decoration; the icon says it).
- **Rows of the turn**: the result line, mono 12 `--t3`, centred, "12.4s · $0.0421" over a `--line` hairline; an error row (`--bad` text on `--bad-dim`, radius 8, padding 8 12); a notice row (12.5 `--t3`, centred); "Compacting the conversation… this can take a while on a long session" with the spinner, and "Working…" / "Thinking" as the activity row (today's `syncActivity` 1721; Android gains the compacting words).
- **Goal bar** (`/goal`): kept, above the composer, `--bg2` card radius 8: "Goal" 12 `--t3`, the condition 13 `--t1`, checks "check 3" mono, the spinner while it loops, Clear (ghost small); "Goal not yet met · check 2" entries as a `--warn-dim` row. Android gains the bar (today it parses the goal and draws only the entries).
- **Suggestion**: "Suggested, tap to send" 12 `--t3` over a dashed `--line-2` bubble (radius 12, the text 13 `--t1`), `x` to dismiss; right, above the composer (today in the dock).
- **Recap**: a `ds-card` above the composer: `clock` 13, "While you were away" or "Where this chat stands" 12 `--t3`, the text 12.5 `--t2` (scrolls past 120), `x` "Dismiss".
- **Side question answered in the log** (`/btw`): a `ds-card` with `aside` 13 and "On the side" 12 `--t3`, the question 13/500, the spinner and "Asking…", the answer as Markdown, "Not added to the conversation" 12 `--t3`, `x`.
- **Go to the newest**: a 32 round `ds-ib` (`arrow-down`) at the log's bottom right, 12 in, with a 6 `--accent` dot when something new arrived; its nudge three times (D18).
- **Media** (from `toolExtra`, `crundi-widgets.js` `toolMedia`, and Android's `MediaGroup`): pictures in a radius 8 frame (enlarge; previous and next in the viewer on both clients), video and audio players, a file as a `ds-card` row (`file` icon, name, size mono, Download), a live frame in a radius 8 frame with "Open on YouTube" 12 `--t3`; loading shows the still `--bg2` frame (no shimmer loop: Android's `shimmer` and `LoadingRing` become a still frame with `DsSpinner`, which runs only while loading).
- **Selection stays in the conversation** (1471), **scroll kept across re-parenting** (1430), **follow the bottom** and the keyboard (Android `ChatFollow`, `KeepBottomInView`): unchanged behaviour.
- **Exited**: the notice "This chat's Claude has ended (code 1). Put it away and resume it from the workbench, or start a new chat" (Android's words, now on the web too) and the composer disabled (40%, placeholder "Session ended").

### 3.2 Cards in the transcript (P1, P10, P12; W1, AT)

Every card is a `ds-card` (`--bg2`, `--line`, radius 12, padding 12) unless said; buttons are `ds-btn--sm`.

**3.2.1 Permission card** (`permissionNode` 1967; Android `PermissionCard`, Cards.kt 98): title 13/500 ("Claude wants to run a command" / today's `e.title`), the description and reason 12.5 `--t2`, the command or input in a mono `--bg0` block (radius 8, max 12 lines, scrolls); buttons Allow (primary), Allow always (only with suggestions and not `suppressAlwaysAllow`), Deny (danger). Escalated: the explanation 12.5 `--t2` (to the factory's Gatekeeper, or "Sent to the project owner. You will see the answer here."), and "Carry on without this" (default) where today has it. Answered: one line, the name `--t2` then "allowed", "always allowed", "denied", "never answered" `--t1`, " by Cru" `--t3`.

**3.2.2 PC job card** (`workerJobNode` 2048; `WorkerJobCard.kt`): "On Studio PC" 12 `--t3`, the state as a plan-pill-like pill with a status dot (running `--ok` live, done `--ok`, failed `--bad`), the command mono, the meta line, the output's tail (`--bg0`, mono 12, max 220, follows the end), "Saved on the server: <path>", Cancel while running.

**3.2.3 Factory result card** (`factoryResultNode` 2081; `FactoryResultCard`, Cards.kt 306): "Factory result · <name>" 13/500, the summary, "+a −r in N files on <branch>" (opens the file list, then "Show the full diff" in the D22 lines), the state's message, the usage line, "N follow-ups from review"; Merge into <parent> (primary), Request changes (opens the shared text field "What should change?" and Send to the Director), Keep branch, Discard (two presses, "Sure? Discard", 3 s) or Close the run; merged: Undo.

**3.2.4 Question card** (3b; design system › Question card; `questionNode` 2212; `QuestionCard` Cards.kt 169). As the design: `--bg2`, radius 16, `--line`, padding 20; the question 20/600 (22 on the phone); "1 of 3" mono 12 `--t3` over the title when several; option rows min 56, a hairline between, the whole row the target: keycap 32 (radius 8, `--bg3`, mono 14 `--t2`, a checkbox look when `multiSelect`), label 16/500 over description 14 `--t2`; each row ends in the note button (`pencil`, "Add a note to this choice") which picks the row without sending and opens the shared text field "Note for Claude about this choice" with "Remove the note"; the note follows the pick. Last row: a pencil keycap and the inline "Something else" field (Enter sends that text), and Skip (ghost pill) right; Send (primary small) joins Skip while a pick waits (several choices, or a note). Desktop keys 1 to 9 pick (only while the card is the newest pending one and focus is not in a field), Esc skips; Back on the left for several questions. Answered: one line, the question `--t2`, the answer `--t1`, "Note: for sorting" `--t2`; the answer never truncates first. Kept from today: half-made answers saved (`crundi_chat_ans_` keys, `ChatDrafts`), the orphaned card ("This question outlived the session that asked it. Answering sends your choice as a message.") answered through `answer-closed`, "by Cru", Skip sending today's deny words.

**3.2.5 Agent row in the log** (today "transcript ›", 1916): a tool row with `network`, the agent's name and type, and "Transcript" + `chevron-right` right; opens the agent's view (3.7.2).

**3.2.6 What it waits on** (3b; P12; design system › What it waits on): `ds-wait` just above the composer, shown while `waitingOn` is set (from the snapshot and `meta` events; never guessed on the client), replacing the header's "Working" word while it lasts; "and 2 more" appended when `more`. A press: `entryId` → `view.scrollToEntry` (the card flashes its border `--line-2` once, 600 ms); `plan` → the plan panel; `pc` → the PC's row in Workers; `task` → the Commands popover with that row; `limit` → the usage meters' sheet or history. An older server: no line.

**3.2.7 Homepool card** (X; 3.14).

**3.2.8 Plan panel** (`renderPlan` 4841; Android `ChatSheet.Plan`): from the header's plan pill, a `ds-pop`-look panel over the log (desktop) or a sheet (phone): "Plan" title, the state words as today ("Awaiting your approval", …), the plan as Markdown, Close.

### 3.3 Composer (Patterns › Chat panel, Composer bar; Components › Text field / composer, Split button, Pill; P2; W3, AC)

Today: `claude-chat.js` 981 to 1190 (build), `syncEnterMode` 1338, `syncWidth` 1362, `setSessionId` 1390, queue 2585 to 2681, `doSend` 2868, Stop 2903, voice 2923 to 3770, uploads 3777 to 3856, drop and paste 3858 to 3995, slash 4004, keys 4069, drafts 4100; CSS 182 to 293, 403 to 421, 449 to 513. Android `Composer.kt` (`Composer` 167, `MicButton` 306, `RecordingBar` 372, `EnterToggle` 529, `QueueCard` 560), `ComposerField.kt`, `Chat.kt` 1086 to 1366.

**3.3.1 Layout.** `ds-composer` (`--bg2`, `--line-2`, radius 12, focus ring on the box only while the field has focus), padding 8, at the panel's foot 8 from its edges (phone: the screen less 16, above the safe area). Field on top (36 to 40% of the panel, then scrolls; 13 / phone 15), the bar under it, 28 high, gap 4: **Attach** (`paperclip`, "Attach a file (uploads to crundi_attachments)") · **permission pill** (3.4) · **model pill** (3.6) · **context meter** (`ds-ctx`) · spacer · **send-key toggle** (`ds-keys-tg`) · **Voice** (`mic`) · **Stop** (while working) · **Send** split (`ds-split`: main `arrow-up` / `layers` while working, D11; chevron "Send later"). Above the field, in this order when shown: the queue drawer, scheduled rows (3.5), the voice line, upload progress, the alert line, the slash list. Folds by 1.3.

**3.3.2 Field.** Placeholder O2. Enter or Ctrl/⌘ Enter sends by the toggle (stored per device as today: `crundi_chat_enter`; Android prefs); phones default to Enter making a new line. Up on the top line takes back the queued text (today's `recallQueued`). Drafts kept per chat and per project as today. Drop and paste files and pictures (a local path on the same machine, else an upload), keyboard picture paste on Android (`contentReceiver`, which `DsComposerField` gains). Dropping a Files row or a panel item inserts its path (today's `wbDropTargetAt`, Android `PaneDrop`).

**3.3.3 Slash list.** A `ds-menu` above the field, items title "/name" (mono) and description, up to 40, prefix matches first; `/btw` when `chat-aside`. Keys as today (Up, Down, Tab, Enter, Esc).

**3.3.4 Stop and the queue.** Stop: `ds-ib` `stop`, "Stop this turn (press twice)"; the first press arms it for 3 s ("Sure?" 12/500 `--bad` on `--bad-dim`, the shared armed look), the second interrupts. The "…" Stop Claude row keeps its two presses. Queue drawer (`renderQueue` 2662, `renderSent` 2807; Android `QueueCard`): `--bg2` rows radius 8 above the field: "Sending · 2 lines · as one message, at the next tool call", the text 12.5 `--t2` (cut, "Shown trimmed"), "Click or press ↑ to take it back" / "Tap to take it back"; the sent state "Sent · Claude is reading it" / "waiting for Claude to pick it up"; "Claude already has it" when a take-back was too late. The queue flushes on the state event, not on a 300 ms ticker (2.8).

**3.3.5 Voice** (O9). `mic` `ds-ib`, shown only when the server can listen (today's checks); tap: voice mode (the button `on`), hold 350 ms: push to talk, slide onto Cancel to cancel. Recording: the field becomes `ds-rec` (dot, timer, bars, the words heard so far, Cancel, Done); letting go of a hold sends; voice mode sends after a pause as today; Done stops and leaves the words in the field. The voice line above the field (`cc-vline`: what is heard live; "Cru is listening. Switch to this chat?" with Switch and Not now), paused while Cru listens, replies spoken in voice mode, the mic shared between chats: all today's behaviour.

**3.3.6 Uploads and the alert line** (U1 to U4). Progress as today (name, `ds-ctx`-thin bar 4 high `--t2`, percent mono) above the field, keyed by an upload id (not the file name). A failure shows `ds-alert`: one line from `CrundiDS.uploadError(name, err)` / `UploadWords.line`:

| Cause | Line |
| --- | --- |
| HTTP 5xx (520 from the tunnel included) | Could not upload Screenshot.jpg: the server had a problem (520). Try again |
| No connection | Could not upload Screenshot.jpg: the server cannot be reached. Check the connection and try again |
| 413 | Could not upload Screenshot.jpg: the file is too large for the server |
| 401 / 403 | Could not upload Screenshot.jpg: you are signed out. Sign in again |
| No project | Could not upload Screenshot.jpg: this chat has no project |
| Anything else | Could not upload Screenshot.jpg: <the server's own message, its first sentence, no full stop> |

  Retry (the same file, kept in memory while the line shows), Dismiss (`x`, "Dismiss"; swipe on touch). The line goes by itself on the next successful upload or send, and when the chat changes or the panel closes. The same line (no Retry) carries the composer's other errors: "The message did not go: …", "Could not cancel it: …" and the others today's banner shows. The web's upload toasts go (U4).

**3.3.7 Session details** (D10): the "…" info row.

### 3.4 Permission mode menu (Patterns › Permission mode menu; P2, P13, P19; W3, AC)

- **Pill**: `ds-pill ds-pill--select` with the mode's icon 14, the name (Manual, Accept edits, Plan, Auto, Don't ask, Bypass checks), `chevron-down`; short label by O1 under 502; icon alone under 345. Title "Permission mode: Manual. Change". Bypass checks shows `shield-alert` in `--bad`.
- **Menu** (`ds-menu`, desktop) / **sheet** (phone, Android): title "Permission mode", description "How Claude asks before it acts" (one line, the same wherever it opens). Items with the tick column, the keycap 1 to 6 right (desktop), and each description in Claude Code's words (the design's):
  1. Manual "Asks before edits and most commands"
  2. Accept edits "Edits and deletes project files without asking"
  3. Plan "Explores and presents a plan before editing"
  4. Auto "Runs what it judges lower-risk, blocks the rest, rarely asks"
  5. Don't ask "Never asks. Anything not already allowed is refused."
  — separator —
  6. Bypass checks "Claude never pauses, even for unsafe actions"; unavailable with the reason when `bypass.ok` is false (D7, O7), or on a server without `chat-launch-bypass` ("This server cannot switch to it in a running chat").
  — separator —
  - **Use as default for new chats** (`ds-mi` with the tick when the chat's mode is the stored default), description "New chats start in Manual" (the stored default's name; "New chats start as Claude Code's own setting" when none). Choosing it stores this chat's current mode (`POST /api/chat-defaults`). Unavailable without `chat-defaults` ("This server does not support it"), and for a collaborator.
- A choice posts `permission-mode` (today's route) at once, also while working; the menu closes; a refusal shows the alert line with the server's words. Keys 1 to 6 work while the menu is open.

### 3.5 Send and Send later (P3; W3, AC)

- **Split**: main half sends (or queues, D11); the chevron opens **Send later** (`ds-menu` / sheet): title "Send later", items In 1 hour (time right, mono "16:42"), Tonight ("22:00"; unavailable "Already past 22:00" after it), Tomorrow morning ("09:00"), Pick a date and time… (a small dialog: date and time fields, the shared `ds-field`, Android the native pickers as today), separator, When this turn ends, When the usage limit resets (unavailable "Needs the limit warmer, which is off. Turn it on in Settings" while off). A choice schedules the field's text (`POST /api/chat-schedule` as today, with `at` or trigger) and clears the field; an empty field makes the items unavailable "Write a message first".
- **Scheduled rows** (D9): this chat's waiting messages above the field, each a dashed (`1px dashed --line-2`) row 32 high, radius 8: `clock` 13 `--t3`, the time mono 12 (or "when this turn ends" / "when the limit resets"), the message 12.5 `--t2` (one line), Edit (`pencil` row icon button), Cancel (`x`). At most three, then "and 2 more" opening the list.
- **Scheduled messages** (the project's list, today's `openSched` 4731 and Android `SchedulePanel`): a `ds-pop` (desktop) / sheet (phone), title "Scheduled messages", description "For this project", rows (time mono, the message, the chat's name, Cancel), "next" on the first; "Nothing scheduled for this project."; reachable from the "…" menu and the phone sheet. Android's clock button and its "9+" count go (the rows and the sheet row carry it).
- Desktop and Android refresh the list on the `chat-schedule` change events where the server sends them; Android's 60 s reload stays as a poll that changes nothing on screen unless the list changed.

### 3.6 Model menu (3b; Patterns › Model menu; P9, P14 to P17; W3, AC)

- **Pill**: `ds-pill ds-pill--select` "Opus 5.5" (O6), family alone under 367, no chevron under 318; tooltip "Opus 5.5, high effort, Ultracode on".
- **Menu** (desktop) / **sheet** (phone): title "Model", description "Now: Fable 5.2, high effort" (P9's "Now:" line; ", Ultracode on" when on). Items (tick column): the models of `GET /api/chat-models` (or the snapshot), each name 13/500 and description 12 `--t2`, the current one ticked (matched by `modelId` / `full`, never by substring). Separator. **Effort** row: value "High" and a chevron, opening the levels the current model supports (a submenu; on the phone a sheet in place, as Text size), the current ticked. **Ultracode** row: a switch (the row is the control), description "For big tasks. Not available on older models."; unavailable with "Not available on this model" when `ultracodeAvailable` is false. **Auto-compact** row (O5): value "Auto" / "400k", a chevron to D13's sizes, description "From the next start" (always, by O5). Closing line (`ds-menu__note` / `ds-sheet__note`, `--t2`): "Changing the model re-reads the whole conversation once (272.2k tokens)", shown only when `context.tokens` > 0; plus, when `perTurnEffort` is false, "Changing the effort re-reads it too"; Ultracode's by S1's finding (2.7): switching it keeps the cache, so the line says nothing about it (no warning for Ultracode).
- **Per turn** (P17): while the chat works, each of the model, Effort and Ultracode rows says "From the next turn" in its description, and the choice is sent at once (Claude Code applies it from the next request).
- Without `chat-models`: the menu lists today's choices (Opus, Sonnet, Haiku, plus Fable when the server answers it) without descriptions; without `chat-effort` / `chat-ultracode` / `chat-autocompact` the row stays, unavailable, "This server does not support it".
- **Context meter** (`ds-ctx`): from `context`; the tick at `compactAt`. Its phone home is the sheet's Context row (O4).

### 3.7 Header tools (Panels; Patterns › Chat panel header; P4, P18; W2, AT)

Phase 2 built the header (`panelHeadHtml` 9034, `headHtmlLive` 9549, `updateCellHead` 9564; CSS 689 to 730; Android `DsPanelHeader`, `PaneFrame.kt`, `ChatHeader` Chat.kt 531). This phase adds:

**3.7.1 Order**: icon (the chat's icon when set, else `message-square`, 3.13), title, the "You named this" mark, kind, state (dot, word, timer), spacer, then tools: plan pill, **Agents**, **Background commands**, Secrets, Text size, "…", Pin, Full screen, Close. The folds keep phase 2's numbers (they were measured with the two counts); the missing **377** rule (the title's ellipsis) is checked present (phase 2 wrote it only in a comment).

**3.7.2 Agents and Background commands** (O3; today `claude-chat.js` 4184 to 4634, `.cc-agbadges` 319 to 325; Android `AgentBadge`, `ChatSheet.Agents`, `ChatSheet.Agent`): two `ds-ib ds-ib--count ds-ph__tool` buttons, `network` "Agents" and `terminal` "Background commands", each with its count (what has not been put away), hidden at 0, the live green dot after the count while any of its kind runs; title "4 agents, 2 running". Never fold on the desktop. Each opens a `ds-pop` (`view.openAgents`): title "Agents" / "Commands", description "2 running, 1 finished" (failed count among finished), head action "Dismiss all"; `ds-row--2` rows, running first then the most recently finished: status dot (live `--ok` running, `--t3` finished, `--bad` failed), name over what today's row says (type and current step, or how it ended and its tokens), running time mono (from the agent record's start and end; it ticks once a second only while the popover is open and that row runs), chevron; Dismiss beside it. Closing line: "A finished agent leaves this list after 5 minutes. Its transcript stays on its Agent row in the chat." / "A finished command leaves this list after 5 minutes. Its output stays on its row in the chat. Dismissing one does not stop it." A row opens the agent's view: over the chat body (desktop: a panel the body's width less 48 from the right, `--bg1`, `--line-2` left; phone: a full sheet) with today's header ("‹ Agents", the name, one line: type, current step or how it ended, "14 tools", tokens; Close) and its transcript drawn with 3.1's rows. Dismiss posts `dismiss-agents` as today; Android gains per-row Dismiss (today all only). On the phone: the "…" carries one 8 dot with a `--bg0` ring at its corner (O3e), and the sheet has the two rows (3.8).

**3.7.3 Secrets** (`chatSecretsBtnHtml` 9496, `app/vendor/crundi-chat-secrets.js`; Android `ChatSecrets.kt`): the key button opens a `ds-pop` "Secrets for this chat" (phone: sheet): a row per pre-authorised secret (`key` 13, the name, until when mono `--t3`, Revoke `x`), "Revoke all" as the head action when more than one, then "Pre-authorise a secret" (a default small button) opening, in the same popover, today's form (secrets to tick, the PIN or passphrase box, fingerprint on Android, "For how long" as a `ds-seg`, Pre-authorise primary). Times shown are worked out when it opens (Android's 30 s refresh goes, 2.8).

**3.7.4 Text size, Pin, Full screen, Close**: as phase 2 built them (the Aa menu with A−, size, A+, Reset; Pin; Full screen; Close with "Sure?"), restyled nothing.

**3.7.5 State and timer** (D15): "Working" + `0:42` mono `--t2` after it (`aria-live` off for the figures; the word stays `polite`); under 496 the word goes, dot and timer stay; while `waitingOn` is set the word is "Waiting" and no timer. Android the same in `DsPanelHeader` and the bubble header.

*As built (UAT round 1, F2, F30, F64, F65, F37):* the word follows who must act. A wait of kind permission, question, plan, homepool or pc reads **"Needs input"**; task and limit read **"Waiting"**. Both have the `--warn` dot and no timer, and the wait's words (with "and n more") are the state's tooltip: `chatWaitState` in `src/webapp-html.js` (the header's `liveState` and the strip chip's `shlCellTitle`, whose tooltip is the title then the words), `paintHead` in `app/vendor/crundi-chat-page.js`, and Android's `ChatWaitingOn.onYou`. The timer stays while the chat works and is shown (D15, Director).

**3.7.6 The chat's "…" menu** (desktop; phone sheet 3.8): the D10 info row, then phase 2's rows (Split right, Split down, Move left, Move right, Rename, Let Claude name it, Open as a bubble, Bring changes back, Ask on the side), plus **Icon…**, **Scheduled messages**, and the folded tools as phase 2 lists them (Enter sends joins them when the bar folded its hint).

*As built:* a tab change closes an open menu or popover (F70). Icon… stays in the menu on a server without `chat-icons`, greyed, "This server does not support it" (F69), on both pages.

### 3.8 Phone sheet (Patterns › Phone sheet; P5; W2, AT)

One order for the workbench's chat sheet, the compact page and Android's bubble (Q20 extended; a row only where it applies): **Context** (`ds-ctx` + "136.0k of 1M"; O4) · **Agents** (count, dot) · **Background commands** (count, dot) · Show the plan · Secrets for this chat (count) · Text size · Pin (workbench) · Full screen (workbench) · **Scheduled messages** (count) · **Enter sends** (switch; off by default on phones) · the D10 info row's "Copy session id" · Rename · Let Claude name it · **Icon…** · Open as a bubble · Bring changes back · Ask on the side · Stop Claude (two presses) · Open in Crundi (bubble) · Put the bubble away (bubble) · Put away · Close (two presses, last, `--bad`). Info rows first, as phase 2 (Runs on, the PC note, the collaborator tag, Factory, Planning). Agents and Commands open their lists as sheets; Context opens nothing (a row of information with its figure).

*As built (UAT round 1, F3, F71, F80, F36, F43):* the D10 row in a sheet is **Copy session id**, after Enter sends: `copy` icon, the id mono on the right, the cost as its second line ("$0.4210 so far", the figure mono); the desktop "…" menu keeps the D10 info row at its top. Enter sends' description is "When off, Enter makes a new line" on all three clients (agreed with Android in `shared/agreed-chat-sheet-rows.md`). Context has the `layers` icon everywhere; on the compact page its meter is a child of the row's value, so it follows the chat. A factory manager's chat has no Put away on the compact page. A row's second line is `ds-sheet__t` / `ds-sheet__sub`; the sheet's title and description stand 4 apart, and a popover that becomes a sheet is full width (F23, F68).

### 3.9 Compact chat page and the bubble (P6; W2, AT)

`src/chat-page.js` (ROWS 22 to 35, header 167 to 178, scripts 196 to 204) and `app/vendor/crundi-chat-page.js`: the body is the same `claude-chat.js` (`layout: 'page'`), so 3.1 to 3.6 and 3.10 come with it. The header follows 3.7 at 641 and wider (Agents, Commands, Secrets, Aa, "…"; Back first, as phase 2 built it) and the phone header (Back, picture, title with the chat icon, state with timer, "…" with the O3e dot). ROWS becomes 3.8's list. Loads `crundi-icons.js`, `crundi-chat-icons.js`, `crundi-chat-homepool.js` (S0). The secret asks bar (`#cp-ask`, polled 2.5 s) stays and writes the DOM only when the asks changed. Android's bubble (`BubbleChat.kt`, `ChatHeader`, `chatMenu`) matches the page.

### 3.10 Pull up for a side question (3b; P11; W1, AT)

On touch (D21), with `chat-aside`, when the log is at its end: pulling up past the last message (an overscroll on the web: `touchmove` with the log at `scrollTop` max; Android: `NestedScrollConnection` post-scroll at the end) shows `ds-pull` under it, its ring filling with the pull's distance (threshold 72); released past it: the side-question sheet opens with its field focused (web: phase 2's `shlAsideOpen` / compact page's aside; Android `AsideSheet`), a light haptic tick when the ring fills (Android `HapticFeedbackType.TextHandleMove`; the web `navigator.vibrate(8)` where offered); released short: it springs back in 120 ms (none under reduced motion). Works while Claude works. Never with a mouse.

### 3.11 Android (A0, L, AT, AC)

| Screen | Today | Becomes | Owner |
| --- | --- | --- | --- |
| Chat screen | `ChatScreen` (Chat.kt 336) | 3.1 log, 3.3 composer, sheets as `DsBottomSheet` / `DsPopover` | AT (screen), AC (composer) |
| Entries | `ChatEntries.kt`, `ChatSummaries.kt` | 3.1 | AT |
| Cards | `Cards.kt`, `WorkerJobCard.kt`, `PcPull.kt` card | 3.2 | AT |
| Composer | `Composer.kt`, `ComposerField.kt` | 3.3 (`DsComposerField` with `contentReceiver`) | AC |
| Mode and Model sheets | `ChatSheetContent` Mode, Model (Chat.kt 774 to 787), `OptionRow` | 3.4, 3.6 (`ComposerSheets.kt`) | AC |
| Schedule | `ChatSchedule.kt` | 3.5 | AC |
| Error banner | `Banner` (Chat.kt 457) | `DsAlertLine` (3.3.6) | AC |
| Header, bubble header | `ChatHeader`, `PaneFrame.kt` | 3.7 | AT |
| Agents | `AgentBadge`, `ChatSheet.Agents`, `.Agent` | 3.7.2 | AT |
| Secrets | `ChatSecretsCard` | 3.7.3 | AT |
| "…" sheet | `ChatMenu.kt` | 3.8 | AT |
| Launcher | `Launchers.kt` (`TerminalLauncher` 150, `SkipButton` 234) | 3.12 | AC |
| Settings › Chats | `ui/operations/Settings.kt` | 3.12 | AC |
| Live socket | `api/Live.kt` | 3.11.1 | L |

**3.11.1 The live race** (L1 to L5; `docs/build/android-live-race.md`): in `LiveSocket.run()` (Live.kt 262 to 331) read `val d0 = drop.value` at the top of the loop's turn, before the connection opens, and leave the watch as it is. Test: `LiveDropRaceTest` (the write-up's scratch test made real: a transport holding the loop's thread 400 ms after the subscription; `networkChanged()` in the gap → a second connection within 3 s, every time; after the gap and with no hold-up, still exactly two). Web (L3): the compact page's `netChanged()` (crundi-chat-page.js 649) makes a new socket at once, so it has no gap; the **main page has no network-change reconnect at all** (`online` only reconnects a socket already closed, 11914): W2 gives it the compact page's handling (a `navigator.connection` type change or `online` → a new socket, at most once a second). The PC client's half goes to phase 8 (D24).

### 3.12 Launcher and Settings › Chats (P19; W2, AC)

- **Launcher** (`buildCellEl` pending branch 8426 to 8456, `launchTerminal` 7627, `LAUNCH_MODES` 7484; CSS 475 to 499, 661 to 671; Android `TerminalLauncher`): Runs on (`ds-seg`), Empty shell (`ds-btn`), then "Claude": **Chat** (primary, `message-square`) and **Terminal** (`terminal`), the shield halves gone; under them 12 `--t3`: "Starts in Manual" (the stored default; "Starts with Claude Code's own setting" when none). A remembered last mode of `chat-skip` / `skip` reads as Chat / Terminal. Chat posts `create` with no `permissionMode` and no `skipPermissions` (the server applies the default); Terminal the same on `/api/terminals/create`. The resume chooser (`openSessionChooser` 7705) passes nothing more.
- **Settings › Chats** (new group at the end of the Settings panel, web and Android): "Permission mode for new chats" (a select: Claude Code's own setting, Manual, Accept edits, Plan, Auto, Don't ask, Bypass checks) and "Auto-compact for new chats" (Auto, D13's sizes), both on `/api/chat-defaults`; unavailable with "This server does not support it" without `chat-defaults`.

*As built (UAT round 1, F5, F42):* two rows as on Android, each a `ds-sheet__row--2` with its explanation under the title and the value on the right, opening the choice (a menu on the desktop, a sheet on the phone, the current one ticked; Auto's description "As Claude Code decides for the model"; the note "Takes effect when a chat starts. Each chat can choose its own in its model menu."). Unavailable: "This server does not support it", "Only the owner can set this". "Not supported" only on a 404 or 405; any other failure says "Could not load it" with Retry. A pick saves at once (toast "New chats: …").

### 3.13 Chat icons (I2 to I5; X, with the display by W2 and AT)

- **Picker** (`app/vendor/crundi-chat-icons.js`; Android `ui/chats/ChatIconSheet.kt`): from "Icon…" in the chat's "…" (and a terminal's), a `ds-pop` (desktop) / sheet (phone) titled "Chat icon": a search field (filters by name and group, "Nothing matches “foo”"), "Recent" (the last six used, per device), then Work, Topics, Status as groups of 32 `ds-ib` cells (44 on touch) in a wrap, the current one `--bg3` with a `--line-2` ring; the O8 colour row only if he takes it; "No icon" (ghost small) at the foot. A choice posts the icon (2.5) and closes.
- **Shown** wherever the chat's title shows, before it: the panel header's icon slot (15), the phone strip chip (13), the jump list's rows (13), the compact page and bubble header (15, beside the project picture), the resume chooser's rows and the parked panel's header, Android's pane header, strip chip and `LiveCards` bubble title, factory run views' chat links and Kanban card links where a chat is named. Drawn by `CrundiDS.chatIcon` / `DsChatIcon`. The places are written by their owners (W2 the web shell and compact page, AT Android); X lists every place at its start (an inventory in its first handback) and checks them at its end.

### 3.14 Homepool card (H2, H3; X)

`app/vendor/crundi-chat-homepool.js` (the plug of 1.5) and Android `ui/chats/HomepoolCard.kt`: a `ds-card` with `homepool` 13 and "Homepool" 12 `--t3`; the title 13/500 by kind ("This chat asks for access", "This chat asks for a software key "scraper"", "This chat asks for access for its whole project", "This chat asks to browse through the PC browser's homepool tabs"); the reason 12.5 `--t2`; then the limits the owner can set before approving, as Settings › Homepool's "Change and approve" has them (`keyDialog`, crundi-homepool.js 419): networks (toggles, `ds-seg` multi), expiry (a select: 1 hour, 1 day, 7 days, 30 days, Never), daily cap (MB, a `ds-field`, empty for none), "Fall back to the server" (switch row), and for the browser kind "This chat" / "The whole project"; Approve (primary small) and Refuse (default small). Answered (wherever it was): one line "Homepool access approved, through Home Wi-Fi, until Fri 14:00" / "Homepool request refused", ending with " in Settings" or " in Things waiting on you" when decided there ("Homepool access approved, through Home Wi-Fi, until Fri 14:00, in Settings"; F72). The answered line is plain, with no frame, as the answered permission row (F7). Approvals: a `homepool` item in the web's "Things waiting on you" (`renderApprovals` 11518: Open the chat, Approve, Refuse) and Android's `Approvals.kt`; Android's notification for it opens the chat at the card (`Notifier.kt`). Settings › Homepool (`crundi-homepool.js` `renderRequests` 332) shows a request answered in the chat as answered.

## 4. Every chat feature of today, on every client, and its place

What the chat does today on any client; each one is kept and built in this spec's look. "W" web, "C" compact page, "A" Android; a gap is closed where it says so (rule 1). `docs/build/features-that-stay.md` gains the items found in this phase (its "Found in redesign phase 3" list).

| Feature (today) | W | C | A | Place |
| --- | --- | --- | --- | --- |
| User and Claude messages, Markdown, links, paths to the file viewer, author labels | ✓ | ✓ | ✓ | 3.1 |
| Copy on hover (code, links, paths) / long-press Open and Copy | hover | hover | long press | 3.1: both on every client by input |
| Thinking that folds, "Thought for ~Nk tokens", folds 5 s after it ends | ✓ | ✓ | ✓ | 3.1 |
| Tool rows, grouped and folded, the result cut at 6000, subagent rows never folded | ✓ | ✓ | ✓ (never folded) | 3.1 |
| Edit and Write shown as lines | − / + | − / + | − / + (60 lines) | 3.1 D22 |
| TodoWrite checklist | ✓ | ✓ | ✓ | 3.1 |
| Result line (time and cost), error rows, notices, "Starting Claude…" | ✓ | ✓ | ✓ | 3.1 |
| "Compacting the conversation…" | ✓ | ✓ | − | 3.1, A gains it |
| Goal bar and "Goal not yet met" | ✓ | ✓ | entries only | 3.1, A gains the bar |
| Suggestion, recap | ✓ | ✓ | ✓ | 3.1 |
| Side question in the log (`/btw`) and Ask on the side | ✓ | ✓ | sheet | 3.1, 3.10 |
| Go to the newest, its dot | ✓ | ✓ | ✓ | 3.1 |
| Selection kept in the conversation; scroll kept when re-parented; follow with the keyboard | ✓ | ✓ | follow | 3.1 |
| Pictures that enlarge (prev / next), video, audio, file download, live frame | ✓ | ✓ | ✓ (+ Downloads, rotate, one sound at a time) | 3.1 |
| Permission card: Allow, Allow always, Deny; escalated; answered; by Cru; Carry on without this | ✓ | ✓ | ✓ | 3.2.1 |
| Question card: several questions, multi-select, notes, Other, Dismiss, orphaned, kept answers | ✓ | ✓ | ✓ | 3.2.4 |
| PC job card with Cancel | ✓ | ✓ | ✓ | 3.2.2 |
| Factory result card (all its actions) | ✓ | ✓ | ✓ | 3.2.3 |
| Agent row "transcript ›" and the agent's view | ✓ | ✓ | sheet | 3.2.5, 3.7.2 |
| Bring changes back (look first, then pull) | "…" | "…" | "…" + pane PC bar | 3.7.6, D23 |
| Session id chip (copy) and total cost | ✓ (cost from history only) | ✓ | cost only | D10 |
| State words ("working…", "needs your input", "idle", "exited", "asleep", "waking…") | meta line | header | status row | 3.7.5 header; asleep / waking (A) kept |
| Permission mode chooser (5 modes; Bypass only for a skip-launched chat) | ✓ | ✓ | 5, Bypass shown, never choosable | 3.4: 6, A gains Bypass |
| Model chooser | label only | label only | sheet (Opus, Sonnet, Haiku, "Now:") | 3.6: W and C gain the menu |
| Enter-sends toggle | ✓ | ✓ | ✓ | 3.3.1, 3.8 |
| Send / Queue, Stop in two taps, the "…" Stop | ✓ | ✓ | ✓ | 3.3.4 |
| Queue drawer, take back (click, ↑), sent state, "Shown trimmed", "Claude already has it" | ✓ | ✓ | ✓ | 3.3.4 |
| Schedule: At a time, Turn ends, Limit resets; limit-warmer note; the project's list with cancel and "next" | ✓ | ✓ | ✓ (+ count badge) | 3.5 |
| Voice: tap mode, hold to talk, slide to cancel, live words, Switch / Not now, paused while Cru listens, spoken replies, mic shared between chats | ✓ | ✓ | ✓ | 3.3.5 |
| Upload progress; drop and paste; keyboard picture paste; drop a Files row | ✓ | ✓ | ✓ | 3.3.2, 3.3.6 |
| Upload error | toast | toast | banner, cannot close | 3.3.6 (U) |
| Slash autocomplete (with /btw) | ✓ | ✓ | ✓ | 3.3.3 |
| Drafts per chat and per project, carried across a wake | ✓ | ✓ | ✓ | 3.3.2 |
| Agents and commands: two badges, list, per-row Dismiss, Dismiss all, 5 minutes, dismissed kept | ✓ | ✓ | badges, all-only dismiss | 3.7.2: A gains per-row |
| Plan pill and plan panel | ✓ | ✓ | ✓ | 3.2.8 |
| Secrets for this chat (pre-authorise, revoke, PIN or passphrase, fingerprint) | dialog | dialog | card | 3.7.3 |
| Text size per chat | ✓ | ✓ | ✓ | 3.7.4 |
| Asleep chat, wake on send (A); watchdog resync (A) | − | − | ✓ | kept; the web has no asleep state (parked is phase 4) |
| Factory line "Part of a factory · Open the live graph" | − | ✓ | ✓ | kept; the workbench shows "Factory" in the header kind |
| Secret asks bar on the compact page | − | ✓ | bubble prompt | 3.9 |
| Mini in the chat (`CrundiMini.attach`, `MiniChat`) | ✓ | ✓ | ✓ | unchanged until phase 5 |
| Launcher with Skip permissions halves | ✓ | − | ✓ | 3.12 |

## 5. Parts and file ownership

### 5.1 The parts

**Shared first** (round 1): S0, S1, W0, A0, L. **3a** before **3b** inside each part (3b items are marked). No two parts edit one region; a region not listed is not touched.

| Part | Owner | Files and regions | Depends on | Done when (traced) |
| --- | --- | --- | --- | --- |
| **S0** Chat regions, chat CSS, icon script | Web chat builder | `app/vendor/claude-chat.js` (whole file, once: D1, D2, D3's script use stays for W1/W3); new `src/design-system/chat-log.css`, `chat-composer.css`, `chat-agents.css` (the moved rules, unchanged); `src/design-system.js` (`CHAT_CSS`); `src/webapp-html.js` **only** the import line 12 and one line `${CHAT_CSS}` after `${SHELL_CSS}` (121), and the two script tags `crundi-icons.js` (before `crundi-ds.js`) and `crundi-chat-icons.js`, `crundi-chat-homepool.js` (after `claude-chat.js`) in 3137 to 3155; `src/chat-page.js` (`chatCss` param, the three script tags); `src/webapp.js` the chat page build (486 to 499) and the `/vendor/crundi-icons.js` route beside the vendor routes; empty stubs `app/vendor/crundi-chat-icons.js` and `crundi-chat-homepool.js` (a header comment, `window.CrundiChatIcons = null`); `scripts/test-chat-regions.mjs`, `scripts/test-chat-page.mjs` (script list), `scripts/check-syntax.mjs` | none | no visual change (screenshots before and after equal at 1440 and 390); markers in order; `npm run check` |
| **S1** Server: chat core | Web chat builder | `src/claude-ui.js`, `src/claude-terminals.js`, `src/chat-models.js` (new), `src/chat-defaults.js` (new), `src/chat-waiting.js` (new), `src/panes.js` (autocompact kept), `src/webapp.js` (`/api/ui-sessions` routes 6609 to 6840, new `/api/chat-defaults`, `/api/chat-models`, the needs-input notification words), `src/client-version.js`, tests of 6.1 marked S1, 2.7 of this file (the measurements) | none (clients code against section 2 at once) | P13, P15 to P17, P19 server; 2.1 to 2.4; T-S1 tests |
| **S2** Server: icons and homepool | Web chat builder | `src/chat-title.js` (icon store), `src/claude-ui.js` (`emitHomepool`, the icon on snapshot and meta: after S1, the same owner), `src/webapp.js` (icon routes, approvals snapshot and POST 6369 to 6420, the homepool listener), `src/homepool-service.js`, `src/homepool-store.js`, `src/claude-terminals.js` (terminal icon), tests marked S2 | S1 | I2, I5 server, H1, H4, H5 server |
| **W0** Web shared components and icons | Web shell builder | `src/design-system/ds.css` (1.1), `app/vendor/crundi-ds.js` (1.1, `ic`, `dayLabel`, `lineDiff`, `uploadError`, `chatIcon`, `openPop`, `ctx`), `src/design-system/shell.css` (the `shl-sheet__sep` / `__grp` aliases only), `src/webapp-html.js` **only** the `ICON_PATHS` block (3897 to 3984), `src/style-page.js` (the new components), `scripts/fixtures/chat-days.json`, `chat-diff.json`, `upload-error.json` (6.1), `scripts/test-design-system.mjs`, `scripts/test-chat-shared.mjs` (new) | none | 1.1, 1.2; T-W0 |
| **A0** Android shared, data and split | Android developer 1 | `ui/ds/` (1.1's components, `DsComposerField` `contentReceiver`), `ui/theme/DsDimens.kt`, `ui/icons/IconPaths.kt` (regenerated after W0), `android/tools/icons-extra.json`, `api/model/Chats.kt` and `api/ChatReducer.kt` (every field of section 2), `api/ChatsApi.kt` (every route of section 2), `api/HomepoolApi.kt` (decide with changes), new `ui/chats/ComposerWiring.kt` and `ComposerSheets.kt` (moved out of `Chat.kt`: the composer callbacks 1086 to 1366 and the Mode and Model cases of `ChatSheetContent` 774 to 787, unchanged), `ui/chats/ChatDays.kt`, `ChatDiff.kt`, `UploadWords.kt`, `ChatIcons.kt` (ids), the fixture copies under `android/app/src/test/resources/` | W0's icons (for the regeneration only) | 1.1 on Android; `DsComponentsTest`, fixture tests |
| **L** Live race | Android developer 1 | `api/Live.kt`, `src/test/.../api/LiveDropRaceTest.kt`, `ChatNetworkSwitchTest.kt` (no change expected) | none | L1, L2, L4, L5; L3 Android half |
| **W1** Web transcript and cards | Web chat builder | `claude-chat.js` Region T, `src/design-system/chat-log.css`, the module-level helpers `md`, `linkify`, `toolSummary`, `toolDetailHtml` (526 to 720) | S0, W0; S1 shapes | P1, P10 (3b), P11 (3b), P12 (3b), 3.1, 3.2, 3.10 web |
| **W2** Web header, sheet, compact page, launcher | Web shell builder | `claude-chat.js` Region A, `chat-agents.css`; `src/webapp-html.js` sections: CSS "Terminal Area" launcher rules 475 to 499 and 661 to 671, "Live panel headers" 689 to 730; JS `LAUNCH_MODES` to `beginLaunch` (7484 to 7527), "Runs on" 7528 to 7691, "Choosing a conversation" 7692 to 7888 (its mode passing only), `launchTerminal` (7627 to 7683), `buildCellEl`'s pending branch (8426 to 8456), `mountChat` and `mountParked` (8577 to 8602, 8935 to 8970), "One panel header for every kind" 9016 to 9230, "Ask on the side" 9373 to 9456, "Secrets pre-authorised for one chat" 9457 to 9516, "The live chat and terminal headers" 9517 to 9721, "WebSocket" 11045 to 11122 and "Reconnect ONLY when disconnected" 11870 to 11931 (L3), the delegation's chat cases (17693 to 17848) and the "Web chat block" (17898 to 17941), a new subsection `// ─── Settings › Chats (phase 3)` at the end of "Settings Panel"; `app/vendor/crundi-chat-secrets.js`; `src/chat-page.js` (except S0's lines), `app/vendor/crundi-chat-page.js`; `src/design-system/shell.css` (header and launcher rules); `docs/redesign-plan.md` (D24 note) | S0, W0; S1 shapes | P4, P5, P6, P18, P19 (web), L3 web, 3.7 to 3.9, 3.12; the chat icon's places on the web |
| **W3** Web composer | PC builder 1 | `claude-chat.js` Region C, `src/design-system/chat-composer.css` | S0, W0; S1 shapes | P2, P3, P9, P13 to P17 (3b: 3.6), U2 to U4 web, 3.3 to 3.6 |
| **AT** Android transcript, header, sheet | Android developer 1 | `ui/chats/Chat.kt` (after A0's split), `ChatEntries.kt`, `Cards.kt`, `ChatSummaries.kt`, `ChatJump.kt`, `ChatMenu.kt`, `ChatSecrets.kt`, `WorkerJobCard.kt`, `PcPull.kt`, `AudioCard.kt`, `MediaPlayer.kt`, `ImageViewer.kt`, `LiveEmbed.kt`, `MediaLoading.kt`, `BubbleChat.kt`, `ParkedPreview.kt`, `Common.kt`, `ui/workbench/PaneFrame.kt`, the strip chip in `ui/workbench/Workbench.kt` (the chat icon only), `LiveCards.kt` (the bubble's title and words), their tests and pictures | A0 | P1, P4 to P6, P10 to P12, P18 on Android; 3.11 |
| **AC** Android composer, menus, launcher, upload error | Android developer 2 | `ui/chats/Composer.kt`, `ComposerField.kt`, `ComposerWiring.kt`, `ComposerSheets.kt`, `ChatSchedule.kt`, `ChatVoice.kt` (the recorder's drawing only), `ChatDrafts.kt`, `ui/workbench/Launchers.kt`, `SessionChooser.kt`, `ui/operations/Settings.kt` (the Chats group), their tests and pictures | A0 | P2, P3, P9, P13 to P17, P19 on Android; U1 to U3, U5 |
| **X** Chat icons and homepool cards, clients | PC builder 2 | `app/vendor/crundi-chat-icons.js`, `app/vendor/crundi-chat-homepool.js`, `src/webapp-html.js` "Approvals inbox" 11511 to 11690, `app/vendor/crundi-homepool.js` (`renderRequests` and the answered state), Android `ui/chats/ChatIconSheet.kt`, `ui/chats/HomepoolCard.kt`, `ui/chats/Approvals.kt`, `Notifier.kt` (the homepool notification's target), `ui/operations/Homepool.kt` (answered state), `app/vendor/whatsnew/next/` (the steps of section 8), their tests and pictures | S2, W0, A0 | I3 to I5, H2, H3, H5 clients |
| **D** Docs | Web shell builder | `docs/design-system.md` ("Decided in phase 3": section 0's answers and the as-built numbers), this file's as-built notes, `docs/build/features-that-stay.md` (what UAT finds) | all | |

Plug points (1.5) are written by the region's owner (W1, W2, AT) against X's names; X never edits those regions.

### 5.2 Schedule (at most three at work)

```
round 1   Web chat builder:  S0 ──► S1 ───────────────► S2
          Web shell builder: W0 ─────────────► (rests, or starts W2 when the Director frees a place)
          Android dev 1:     A0 ──► L
round 2   Web chat builder:  W1 (3a: 3.1 to 3.3 cards, then 3b: question card, waits line, pull up)
          PC builder 1:      W3 (3a: bar, modes, send, voice, uploads; then 3b: the model menu)
          Android dev 2:     AC (3a first, then 3b: the model sheet)
round 3   Web shell builder: W2
          Android dev 1:     AT (3a first, then 3b: question card, waits line, pull up)
          PC builder 2:      X (icons, then homepool)          then D (Web shell builder)
```

- S0 is first and small (no visual change): W1, W2 and W3 wait for it before editing `claude-chat.js`. W0 runs beside it.
- S1 does not block the clients' start: they build against section 2 and test against a dev server once S1 is in. S2 must be in before X tests.
- A0 must be in before AT and AC; its icon regeneration needs W0's `ICON_PATHS`.
- Round 2 and round 3 swap freely when a place frees (a slot passes to the next part, never a fourth person). W2 and AT are the header and sheet of each client, so the side-by-side compare of 3a waits for round 3.
- Developers on the PC (Android developer 2, PC builders) commit in their own branch from the run's commit and come back through git; their files are theirs alone, so their merges are clean.

House rules that bite here: `src/webapp-html.js` is one template literal (no bare newline in browser JS, even in comments; `\\n` in strings as today); `claude-chat.js`, `crundi-chat-*.js` and the CSS files are real files; every new class prefixed (`ds-`, `shl-`, `cc-`); icons from `CrundiDS.ic` / `ic()` / `DsIcon`, never emoji or Unicode marks; nothing pushed, tagged, merged; a dev Crundi with `--dev` on a free port in 4690 to 4699 (check with `ss -ltn` first), bound to 127.0.0.1, stopped by PID; never the live server; Claude Code probes in a temp folder, never `/autocompact` against the real settings.

## 6. Tests

### 6.1 `npm run check` (Windows-safe: every file read normalised `\r\n` → `\n` before comparing; temp folders passed as both `HOME` and `USERPROFILE`; nothing needs bubblewrap, and what would is skipped when `bwrap` is missing)

| Test | Part | It checks |
| --- | --- | --- |
| `scripts/test-chat-regions.mjs` (new) | S0 | `claude-chat.js` has no CSS array and no `ensureStyles`; the four region markers in order (K, T, C, A), each once; `CHAT_CSS` holds the three files; every selector in them starts with `.cc-`, `.ds` or `html.cc-` |
| `scripts/test-chat-page.mjs` (edited) | S0, W2 | the script list (crundi-ds, crundi-icons, … crundi-chat-icons, crundi-chat-homepool, crundi-chat-page); `chatCss` present; ROWS in 3.8's order |
| `scripts/test-chat-launch.mjs` (new) | S1 | with a fake `claude` (a node script that records its argv and answers control requests, as `scripts/test-voice-cli.mjs` fakes one): a chat and a Claude terminal get `--allow-dangerously-skip-permissions`; none when the blocker refuses, and `bypass.ok` false with D7's words; an old `skipPermissions: true` still gets `--dangerously-skip-permissions`; `permission-mode bypassPermissions` accepted for a flagged chat, refused for a collaborator principal (403), refused for an unflagged one; the default mode applied to a create with no mode, not to a collaborator or a factory chat |
| `scripts/test-chat-defaults.mjs` (new) | S1 | GET / POST, owner only, the file's mode 0600, an SSE event, bad values refused |
| `scripts/test-chat-effort.mjs` (new) | S1 | `effort`, `ultracode`, `autocompact` routes send exactly the control requests of 2.3 (never a `/autocompact` message), read `get_settings` back, emit `meta`; `nextTurn` while working; 409 when Ultracode is unavailable; `--autocompact` given at the next launch; `context` from a `get_context_usage` answer |
| `scripts/test-chat-models.mjs` (new) | S1 | `modelsFromInit` on a captured `initialize` answer (a fixture from 2.7): four models in order, no `default`, no overflow; the fallback; `windowOf` |
| `scripts/test-chat-waiting-on.mjs` (new) | S1 | every kind of 2.4 from built sessions, its words exactly, the order and `more`; the parked-turn fixture of `test-waiting-state.mjs` gives `task`; the notification text equals the words |
| `scripts/test-chat-times.mjs` (new) | S1 | live entries carry `at`; transcript entries take the record's `timestamp` |
| `scripts/test-chat-icons.mjs` (new) | S2 | set, clear, unknown name refused; in the snapshot, the list, the SSE state, the resumable list; survives a restart (a new store on the same folder); Claude's automatic rename keeps it; a collaborator only on their own chat |
| `scripts/test-homepool-chat-card.mjs` (new) | S2 | a request from a chat emits the entry; deciding through `request-decide`, through `/api/approvals` and through the store patches it with `by`; the waiting MCP call returns within 100 ms of the decision (no 1.5 s poll); refusing returns refused; Settings' overview shows it decided; approvals list it while pending |
| `scripts/test-chat-shared.mjs` (new) | W0 | `CrundiDS.dayLabel` against `chat-days.json`, `lineDiff` against `chat-diff.json`, `uploadError` against `upload-error.json` (each read in a `vm` context); the Android copies of the three fixtures are identical |
| `scripts/test-design-system.mjs` (extended) | W0 | T6 and T11 for every class of 1.1; reduced-motion twins; the only infinite animations in `ds.css` and the three chat files are `ds-dot.is-live`, `ds-spin` and the reconnect sweep |
| `scripts/test-chat-body.mjs` (new) | W1, W3, W2 | `claude-chat.js` in a jsdom-free `vm` with a minimal DOM stub, or by source checks where a DOM is needed: no inline `<svg` and no Unicode icon marks (▾ ▸ ☑ ☐ ✕ × ⏎ ⌃ ‹ ›) left in the file; no `setInterval` and no `requestAnimationFrame` loop that runs without a live state (the recorder's bars draw on a level change only); the six modes and their words; the Send later items; the model menu's rows; the placeholder words |
| `scripts/test-agent-dismiss.mjs` (existing) | W2 | still passes with the header buttons (the server's five minutes) |
| `scripts/test-client-version.mjs` (existing) | S1 | passes with the new names |
| `scripts/test-whatsnew.mjs` (existing) | X | the new steps in `next/` are valid |

### 6.2 Android (`testPlayDebugUnitTest` through `flock /tmp/crundi-build.lock`, `--no-daemon`, one Gradle run at a time; the shared build folder `$RUN/build/android`; `df -h /` first, under 20 GB clean and say so)

- A0: `DsComponentsTest` (1.1's components: sizes, states, the popover's focus), `ChatDaysTest`, `ChatDiffTest`, `UploadWordsTest` (the three shared fixtures), `ChatIconsTest` (the ids equal the web's list, read from `crundi-chat-icons.js`), `IconPathsTest`, `ChatsApiTest` (every new route; 404 / 405 → not supported).
- L: `LiveDropRaceTest` (L2); L4: `ChatNetworkSwitchTest` run 20 times in a row while a load script keeps four cores busy (a node busy loop started and stopped by PID), the 20 outputs in `$SHARED/screens/android-live-race/`.
- AT: `ChatEntriesTest` (day markers, tool results, diff lines, compacting row, goal bar), `QuestionCardTest` (keys, notes, multi, several, answered line), `WaitLineTest`, `AgentsListTest` (per-row Dismiss, order, dots), `ChatMenuTest` (3.8's order), `PullUpTest` (threshold, only at the end, only with `chat-aside`), `HeaderTimerTest` (`FixedClock`; ticks only while working).
- AC: `ComposerTest` (U5: an upload error shows, closes with its X, swipes away, clears after a later good upload and after a good send, Retry uploads the same file; the folds by width; the six modes, Bypass unavailable with the reason; Use as default), `ModelSheetTest` (models from the snapshot, ticks by id, Effort levels, Ultracode unavailable, "From the next turn", the cost line), `SendLaterTest`, `LauncherTest` (Chat and Terminal only; "Starts in …").
- `AtRestTest` and `WorkbenchRestTest` extended: an idle chat (and a chat with finished agents) runs no animation; the jump nudge stops after three; the header timer and the agents' running times tick only while working / open.
- Pictures (`exportScreens` to `$SHARED/screens/android/`, phone and tablet): `chat3-log`, `chat3-tools`, `chat3-diff`, `chat3-question`, `chat3-question-answered`, `chat3-permission`, `chat3-wait`, `chat3-composer` (idle, working, narrow), `chat3-modes`, `chat3-model`, `chat3-effort`, `chat3-sendlater`, `chat3-scheduled`, `chat3-recorder`, `chat3-upload-error`, `chat3-agents`, `chat3-agent`, `chat3-secrets`, `chat3-sheet`, `chat3-bubble`, `chat3-pull`, `chat3-launcher`, `chat3-icon-picker`, `chat3-homepool`.

### 6.3 Browser checks (need Chrome and a dev Crundi; not in `npm run check`)

`scripts/ui-self-check.mjs` gains a chat set at 1440, 1024, 641, 640, 390 and 360: the composer folds at 1.3's widths (exact checks at 587/588, 501/502, 366/367, 344/345, 317/318) with Voice, Stop and Send at the same x; the header folds as phase 2's plus the 377 rule; the permission and model menus open from the keyboard with focus on the first item; keys 1 to 6 and 1 to 9; the agents popover's Tab order and Esc; the pull hint on a touch emulation; nothing animates 2 s after a still idle chat (`document.getAnimations()` empty but for live dots of working chats). Pictures to `$SHARED/screens/web/` and the compact page's to `$SHARED/screens/chat-page/`, the same names as Android's.

## 7. Done-when checks

### 7.1 Per part

| Part | Done when |
| --- | --- |
| S0 | 6.1's S0 tests; before and after pictures of a chat (workbench at 1440, compact at 390) identical; `node --check` on every moved file; `src/webapp-html.js` still one template literal (the page renders; `scripts/check-syntax.mjs`) |
| S1 | its tests; 2.7's two open measurements written (Ultracode and the cache; `compactAt` against a real compaction; Bypass as the default launch) |
| S2 | its tests |
| W0 | its tests; `/dev/style` shows each new component in each state at 1440 and 390 |
| A0, L | their tests; L4's 20 runs green |
| W1 | 3.1 and 3.2 on the web and compact page at 1440 and 390, pictures; question card keys; waits line words from the server only |
| W2 | 3.7 to 3.9 and 3.12 on both pages; the main page reconnects on a network change (L3) |
| W3 | 3.3 to 3.6; U2 to U4 on the web |
| AT, AC | their tests and pictures, matching W1 to W3 picture by picture |
| X | the inventory of places (3.13) and every place showing the icon on every client; H2, H3 on every client; the What's new steps |
| D | the design system's "Decided in phase 3" written |

### 7.2 For every part

- **The same chat panel on the web, the compact page and Android**, compared side by side at desktop (1440, and a 641 dp tablet) and phone (390) width; every difference or missing feature is a finding (section 4 row by row).
- **Nothing drawn while idle** (held in review). What this phase adds that may move, and when it stops:

| Thing | Moves | Stops |
| --- | --- | --- |
| Header timer (web, compact, Android) | text, once a second | when the chat is not working, or the panel is hidden (`display: none`, a background tab, Android not composed) |
| A running tool row's timer and spinner | once a second; the spinner loop | when the step ends; off screen (an `IntersectionObserver` pauses rows out of view; Android draws only visible rows) |
| Agents' running times | once a second | when the popover closes or no row runs |
| Live green dot (header counts, rows, "…" mark) | `ds-live` pulse | when nothing of its kind runs; none under reduced motion |
| Recorder | timer once a second; bars on a level change only | when recording ends; still in silence |
| Pull hint ring | with the finger | when the finger lifts (120 ms spring, none under reduced motion) |
| Menus, popovers, sheets | 180 ms in, 120 ms out | at their end |
| Jump button nudge | three times | after the third |
| Spinner of a live thinking block, Compacting, Asking… | `ds-spin` | when the state ends |
| Card flash on a wait-line tap | one 600 ms change of border | at its end |

  Removed: the cursor blink, the thinking shimmer and caret (D16), the 300 ms queue ticker (flush on the state event), the recorder's every-frame loop in silence, the mic pulse while voice mode merely listens (the button's `on` state is still; the live dot of the voice line pulses only while words come in), the never-ending jump nudge, Android's shimmer and `LoadingRing` loops on media (a still frame), the 30 s refresh of times in Android's secrets card. Polls that draw nothing stay (the compact page's asks and presence, the native "seen", Android's watchdog and schedule reload), each writing the screen only when its answer changed.
- `src/webapp-html.js` stays one template literal: no bare newline in browser JS, even in comments.
- Flat icons only (`ic`, `CrundiDS.ic`, `DsIcon`); no emoji, no Unicode marks as icons.
- Every new class prefixed (`ds-`, `shl-`, `cc-`); no old variable name read in the chat body for `--accent-hover`, `--accent-dim`, `--accent-grad`, `--surface-hi`, `--ring`, `--glow`.
- `npm run check` and the Android unit tests pass; the Windows rules of 6.1 read in each test's code.
- UAT green with nothing open, then the owner's try.

## 8. What's new

Genuinely new things a person sees (steps in `app/vendor/whatsnew/next/`, as phase 2's; the version folder is the owner's): the new chat panel; Bypass checks in a running chat and a default mode for new chats (the launcher's single Chat and Terminal); the model menu with Fable, Effort, Ultracode and Auto-compact, and the context meter; agents and background commands in the header; what a chat waits on; pull up for a side question; Send later's quick times; chat icons; homepool requests answered in the chat. Not steps (fixes and restyles): the upload error line, the live race, the question card's new look, day markers, the header timer.
