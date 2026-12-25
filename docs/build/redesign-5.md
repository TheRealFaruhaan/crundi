# Build spec: Redesign phase 5, Cru

Base `c93137540416` on `dev`. One run, no split. Sources: `docs/design-system.md` (Brand and Cru: The mark, Cru on the mark, Cru's three forms with the Back button of 18 Dec, Cru is the one place with full colour; Usage pacing; Phone; Rules; Decided in phases 2 to 4, especially Q6, F220, F278, D9), `docs/redesign-plan.md` (the two rules), `docs/build/redesign-4.md` (D9), `docs/build/features-that-stay.md` (its new sections "Cru (phase 5)" and "Mini (phase 5, retired)", written with this spec), the mockup `mockups/workbench-alt-controls.html` states `#cru`, `#cruside`, `#cruside,browser` and `#cru` at 390 (`$SHARED/shots/mockup-cru.png`, `mockup-cruside.png`, `mockup-cruside-browser.png`, `mockup-cru-390.png`; visual reference only), the phase card `e5f150d62f946242`, the cards `35a25785fcaffeac`, `0b02b5710ff08117`, `47620c128da3a00e`, and today's code on every client. Line numbers are at `c9313754`.

The result: the mark opens Cru on every client; Cru floats from the mark, docks as a 380 column beside the browser drawer, or fills the phone with a Back arrow; its field has the two segmented usage rings with pacing and draws only while something moves; its chat view folds each turn's workings; its typed text is kept; Mini and the old wordmark are gone, with nothing that hooked them left dangling. Every Cru feature of today stays (section 4).

```
RUN=/home/crundi/crundi-factory-worktrees/crundi/run_mxsrwfs1a5e98f
SHARED=/home/crundi/.config/crundi/data/factory-runs/run_mxsrwfs1a5e98f/shared
```

The card's todos **T1..T8** in its order, and the folded cards **C1..C3**:

| | Item | Spec | Part |
| --- | --- | --- | --- |
| T1 | The mark opens Cru; unread dot; open state | 3.1 | WS, A1 |
| T2 | Mini and the old Cru wordmark retired; the Mini setting removed cleanly | 3.12, D7, D8, D13 | WS, WC, A1, A2 |
| T3 | Floating (drops from the mark), side panel (dock toggle, per device), phone full screen | 1.1, 3.2 to 3.4 | WS, WC, A1, A2 |
| T4 | Docked Cru and the browser drawer side by side, never stacked; under about 1280 the first turns floating | 1.1, 3.3, D2, D3 | WS |
| T5 | The field with segmented usage rings and pacing | 1.2, 3.6 | WC, A2 |
| T6 | The three cards done (C1..C3) and moved to Done | 3.8, 3.9, 3.6, 7 | all |
| T7 | Android matches; checks and tests pass | 3.11, 6 | A1, A2 |
| T8 | Phone: Back arrow top left in place of the header's close; web phone width, compact page, Android (system Back the same) | 3.4 | WS, WC, A2 |
| C1 | Cru keeps unsent text: across close and reopen, form switches, chat and voice view, reload | 3.9, D4 | WC, A1 |
| C2 | Workings (tool calls, results, steps) hidden by default, one collapsed section per turn | 2, 3.8, D6 | S, WC, A1, A2 |
| C3 | The visualiser and Cru's other animations draw only while something moves; none idle, hidden, closed or off screen; reduced motion | 1.3, 3.6, D10 | WC, A2 |

## 0. Open questions

The spec is built on each recommendation; a line that changes with another answer names its question.

### 0.1 The owner's (what he sees; for the Director to relay)

| # | Question | Recommendation |
| --- | --- | --- |
| O1 | **Cru on the compact chat page.** Today the page (`/chat/<id>`) has no Cru at all; Android has a Cru bubble (`CruBubble.kt`) | `/chat/cru` is Cru's own compact page: the phone form (3.4) at every width, content at most 560 wide centred, Back top left (returns to the previous page, else the workbench). It is the web twin of Android's Cru bubble. An older server serves its old page there, which says "Chat closed" |
| O2 | **Android's forms.** Today one full-screen Activity at every width | Phone (under 641 dp): full screen, as today's Activity, restyled. Tablet (641 dp and up, the desktop shell): floating and docked **inside the app**, like the web, the dock remembered per device. The bubble shows the phone form; its Back collapses the bubble. Hey Cru, a notification, Share, the side key and the lock screen open the full-screen Activity when the app is not in front, else the app's own form |
| O3 | **The bottom bar** (the design names it, not what it holds) | Left: **Attach** (`paperclip`), **Type to Cru** (`keyboard`); the mic in the middle; right: **Chat view** (`message-square`, on while the chat view shows) and **Stop listening** (`mic-off`: puts the mic to sleep until Hey Cru or a tap on the mic). Type to Cru turns the bar into the text field (3.5), as today's keyboard mode |
| O4 | **Hold the mic.** The hint says "hold the mic to talk", but Cru's mic is tap only on both clients today (the web has Ctrl+Space held) | Build it: press and hold the mic past 350 ms listens while held, release sends, sliding 80 off the mic cancels (the chat composer's gesture and numbers, `ChatVoice.kt` `HOLD_MS`); a tap keeps today's `tapMic`. Web, compact page and Android |
| O5 | **Spending.** Today's field has four arcs (week, 5 hours, Claude API $, Deepgram $) and a legend line ("wk 70%, 5h 3%, Claude $1.20 / $20, Deepgram $0.40 / $5"); the design has the two windows only | The two rings only. Their tooltip and label are the two pace sentences (`paceSentence`); a click or tap on them opens the top bar's meters popover (desktop) or sheet (phone). The spending moves to the "…" menu's first line, as an info row "Claude $1.20 of $20 · Deepgram $0.40 of $5" (today's figures and period). The legend line goes |
| O6 | **Docked Cru and idleness.** Today Cru closes itself after `screenCloseSeconds` (60) idle, and opens on hovering the mark | Floating and phone: as today (auto-close, hover open and the 700 ms hover close). Docked: never closes itself (the mic sleeps, "Asleep"), and hovering the mark does nothing (a click opens it) |
| O7 | **Workings' look** | One row per turn, under the owner's words and above Cru's reply: `chevron-right` 13, "Workings" 12/500 `--t2`, "4 steps" 12 mono `--t3`, the turn's time right; collapsed by default. While the turn runs: the spinner in the chevron's place and the step under way ("Reading the board"). Opened: one `ds-row` per step (13 icon by tool kind, Cru's words for the step, result mono right: "done", "failed" in `--bad`, or a short figure); a step opens to show its result (mono 12, at most 12 lines, scrolls). The voice view shows no workings |
| O8 | **Mini goes with nothing in its place.** Each behaviour carried information already on screen (`features-that-stay.md`, "Mini (phase 5, retired)") | Agreed: all of Mini goes; no nudges, no outings, no replacement animation |
| O9 | **Cru's screen** (the live panel for `show_in_crundi`: cards, frames, kid games; today 580 × 760 and a Full view up to 1000 wide) | Floating: grows to 580 × 760 while a screen shows (today's); docked: the screen takes the field's place at the column's width; phone: the whole screen; Full view and Normal view as today in every form |
| O10 | **Admin shield** | `shield` 14 in `--bad` (today's red meaning), tap shows today's tip; the mockup's grey shield read as idle chrome |

### 0.2 The Director's (technical)

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | One Cru, many frames | `crundi-voice.js` draws Cru into a host it is given and knows its form; the shell (workbench) or the page (`/chat/cru`) owns the frames. A form switch moves the same session's DOM to the other host: no reconnect, the mic, the turn and the draft carry on. Contract in 1.1 |
| D2 | The 1280 rule when the drawer opens second or first | Under 1280 Cru is always the one that floats (the drawer has no floating form), whichever opened first. The dock choice is kept; Cru goes back to its column when the drawer closes or the window widens to 1280. While it floats for this reason, the dock button is unavailable: "Too narrow to dock beside the browser" |
| D3 | Docked Cru on a narrow desktop | Cru docks only when the workbench keeps at least 420 (the drawer's `MIN_AREA`) beside the columns; otherwise it floats, the dock kept, the button unavailable "Too narrow to dock" |
| D4 | Where the draft lives | Per device and per server, as chats' drafts: web `localStorage` `crundi_cru_draft` `{ v, t }` (pruned after 30 days with the chats', `pruneDrafts`); Android the chats' drafts file `crundi_chat_drafts_<host>`, key `crundi_cru_draft`. No server. Written on every change, cleared on send, restored on open. The workbench and `/chat/cru` share it (one origin) |
| D5 | What unread means | Unchanged: the server's count of Cru's reports not yet seen (`voiceUnread`; `GET /api/voice/unread`, SSE `voice-unread`); cleared by `POST /api/voice/seen` when the chat view is on screen. New only in that a docked Cru whose chat view shows marks a report seen when it arrives |
| D6 | Workings data | Kept per turn on the server (section 2), shown by the clients; live steps by SSE. `cru-workings` in CAPABILITIES; an older server: no Workings rows, as today |
| D7 | The Mini setting | It was client-only (`crundi_mini_off` in `localStorage`, Settings › Voice assistant › "Show Mini"); Android and the server never had one. The checkbox and its action go; the web removes `crundi_mini_off`, `crundi_mini_pct`, `crundi_mini_update_at` once at load; Android deletes its `crundi_mini` prefs once. No server field, route or capability changes, so no client or server of either age breaks. `native-v2`'s own "Show Mini" is phase 8's |
| D8 | What hooked Mini (phase 4's D9 and the rest) | The parked card's hooks go: `pk-veil` on its root, `pk-resume`, `pk-alt` with `data-mode` (`crundi-ds.js` 1776, 1801 to 1807) and the foreign-child keeping for `cm-layer` (`k.own`, 1820); Android's `hook` parameter (`DsParked.kt` 226, 239, 281) and `miniTarget` keys. Also `.sidebar-item.ts-input` (`src/webapp-html.js` 6965 to 6967, Mini's only reader), `cc-narrow` (`claude-chat.js` 5128 to 5135, Mini's only reader). Stay: `.parked-cell` (other uses), `.topbar .logo` (`crundi-whatsnew.js` 129) |
| D9 | Testing T4 | The drawer exists only in the PC app (`window.api.wbrowser`). `ui-self-check.mjs` stubs `window.api.wbrowser` to lay the drawer out in Chrome; the owner's try checks the real one on his PC |
| D10 | The visualiser's one rule | A frame loop runs only while `moving()` is true (1.3); every start goes through one `kick()`, every frame asks `moving()` and stops when false. No other loop in Cru |
| D11 | Cru's CSS | Moves out of the string in `crundi-voice.js` (422 to 546) into `src/design-system/cru.css` (`CRU_CSS` in `src/design-system.js`), prefix `crv-` (free; `cru-` has old uses), on the workbench and `/chat/cru`. Kid mode keeps its own palette (`cv-kid*` stays as is) |
| D12 | New icons | `dock`, `float`, `mic-off` (1.4), in `ICON_PATHS` (WS) and, the same paths, in Android's generated `IconPaths.kt` (A1) |
| D13 | The old wordmark | Gone: `cruIcon`, `CRU_WORD`, `liveMark`, `CrundiVoice.icon` and the attach-time icon (`crundi-voice.js` 2603 to 2655), `shell.css` 61; Android `voice/CruIcon.kt` and its tests (`CruChatTest` 113 to 125). Headers use the mark at 20 and the word "Cru" |
| D14 | PC builders | Not used: no long part with files of its own besides Android 2's, which runs on the PC already |
| D15 | Android and the drawer | Android has no browser drawer (phase 2 Q9: "cannot"), so T4 is the web's; Android's docked Cru is a column at the shell's right edge |
| D16 | Esc | Floating and phone: Esc inside Cru closes it (today). Docked: Esc gives focus back to the workbench; the column stays |

## 1. Shared pieces (built first; everyone builds against this section)

### 1.1 Forms

Pure `CrundiDS.cruForm({ width, phone, dock, drawerOpen, rail })` in `crundi-ds.js` (WC builds it; WS calls it) and Android `CruForms.of(widthDp, dock)` in `voice/CruForms.kt` (A1) → `'phone' | 'float' | 'dock'` plus `why` (`''`, `'narrow'`, `'browser'`):

- `phone` (web `(max-width: 640px)`, Android under 641 dp) → `phone`.
- `dock` false → `float`.
- docked width 380 (or the person's, 1.5); browser 480 (or its own) when open: `width − rail − cru − (drawerOpen ? browser + 6 : 0) − 6 < 420` → `float`, `why` `browser` while the drawer is open, `narrow` while it is closed (the Director's ruling, 18 Dec: the reason is the browser whenever the drawer is open).
- `drawerOpen && width < 1280` → `float`, `why` `browser` (D2).
- else `dock`.

Fixture `scripts/fixtures/cru-forms.json` (WC; A1's copy under `android/app/src/test/resources/`, Android cases without the drawer).

`CrundiVoice.open(opts)` gains (`crundi-voice.js`, WC; called by WS and the page): `host` (the element Cru draws into; it fills it), `form` (`'float' | 'dock' | 'phone'`), `onDock(form)` (the header's dock button: the caller saves and moves), `onClose()`, `formWhy` (`'narrow' | 'browser'`, the dock button's reason), `usage()` → the top bar's sample `{ five: { used, resetsAt }, week: { used, resetsAt }, updatedAt, stale }` (what `drawMeters` reads, `src/webapp-html.js` 4559 to 4575) and `spend()` → `{ claude: { used, limit }, deepgram: { used, limit } }` (today's `loadApiSpend`). New `CrundiVoice.setForm(form, host, why)` moves the live session (D1); `CrundiVoice.isOpen()`; events `crundi-voice-open` / `crundi-voice-close` stay, with `detail.form`. Old callers without `host` get today's fixed layer (an older page never meets a newer file, but tests may).

Android: `@Composable fun CruScreen(form: CruForm, onDock: (() -> Unit)?, dockWhy: String, onClose: () -> Unit, usage: UsageSample?, modifier: Modifier)` in `voice/CruScreen.kt` (A2), holding its own `VoiceController`; A1's host and A2's Activity, bubble and side-key overlay call it. A1 builds against this signature with a stub until A2's lands.

### 1.2 Usage rings

Pure `CrundiDS.cruRings({ five, week, now })` (WC) and Android `CruRings.of(five, week, now)` in `voice/CruRings.kt` (A2), both on the phase 2 pace model (`CrundiDS.pace`, `Pacing.pace`); nothing re-derives pace.

- The disc: 104, `--bg0` with a 1 px `--line` edge; the mark 48 in its middle. Week the outer ring, radius 46; five hours the inner, radius 38 (centre lines); stroke 3, butt ends.
- Segments: n = 7 (week), 5 (five hours), clockwise from 12 o'clock. Segment i spans `[i·360/n + 3, (i+1)·360/n − 3]` degrees (6° gaps). Its track `--bg3`; `pace().segs[i].fill` of it from its start in `--t2`; then `segs[i].over` in `overColor`.
- Tick: in segment `tick.seg` at `start + tick.at · span`, a radial `--t1` line 2 wide from radius − 5 to radius + 5. No tick, no over colour when the reset is not known; never a sample: tracks only.
- Output `{ week: { arcs: [{ a0, a1, kind: 'track' | 'fill' | 'over', color }], tick: { a } | null }, five: { … }, label }`, degrees to 2 decimals; `label` = the two `paceSentence`s, week first, joined by ". ".

Fixture `scripts/fixtures/cru-rings.json` (WC): cases from `usage-pace.json`'s inputs (under, on pace, ahead 1, ahead 25+, passed reset, no sample, 0% and 100%). A2's copy byte for byte once WC's lands (until then its own cases from this section).

### 1.3 Moving (C3)

One gate per client, the only way Cru draws over time (D10):

- `moving()` is true while: the shown level (after `shownLevel`, below 0.02 counted as 0) is above 0, or the contour rings' drawn amplitude is more than 0.5% from its target; Thinking (the slow spin, a live state like a spinner); a state colour cross-fade (240 ms); the mic's press feedback (120 ms); and only when Cru is open, its host shown (not `hidden`/`display: none`, `document.visibilityState` visible; Android: the composable in the composition and the window resumed) and the field on screen (an `IntersectionObserver` on the field; Android `onGloballyPositioned` bounds inside the window). Asleep, Offline, idle Listening with a still level, closed, hidden, off screen: false.
- Reduced motion (web `prefers-reduced-motion: reduce`; Android `motionStill()`, `ui/components/Motion.kt` 15 to 19): no contour motion, no spin, no cross-fade; one still frame per state change; the mic's rings still.
- Web: one `requestAnimationFrame` chain started by `kick()`; no `setInterval` in Cru (the 1 s `refreshData`/`tick` interval, `crundi-voice.js` 732, becomes the idle timeout's single `setTimeout` and the usage sample's own change events). No infinite CSS animation in `cru.css` but the spinner of a running step; nothing hidden by `visibility` while it runs. Android: one `LaunchedEffect` with `withFrameNanos` keyed on `moving`; no `rememberInfiniteTransition` in `voice/` except a shown spinner (`FluidMic`'s throb, `statusRing` composed while hidden, `StatusPill` go).
- Following the spoken reply (`followSpeech`, Android `SpeechFollow`) runs inside the same gate while Speaking.

### 1.4 Icons (WS; A1 copies into `IconPaths.kt`)

```
dock:      '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>'
float:     '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="7" width="6" height="6" rx="1"/>'
'mic-off': '<path d="M2 2l20 20"/><path d="M18.9 13.4A7 7 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.3V5a3 3 0 0 0-5.7-1.3"/><path d="M9 9v3a3 3 0 0 0 5.1 2.1"/><path d="M12 19v3"/>'
```

`arrow-left`, `shield`, `paperclip`, `keyboard`, `message-square`, `mic`, `more`, `x`, `chevron-right`, `tool`, `play` exist.

### 1.5 Names and per-device keys

- Web classes: `crv-*` (Cru's insides, `cru.css`, WC); `shl-cru*` (the frames: `shl-cru-float`, `shl-cru-dock`, `shl-cru-split`, `shl-cru-phone`, shell.css, WS); `.shl-mark.is-open`, `.shl-mark.is-float` (WS). Checked free.
- Keys: `crundi_cru_dock` (`'1'` docked), `crundi_cru_w` (docked width), `crundi_cru_draft` (D4); Android prefs `crundi`: `cru.dock`, `cru.w`. Kept: `crundi_cru_keyboard`, `crundi_cru_chat_view`, `crundi_cru_voice_off`, `crundi_cru_last_typed`, `crundi_voice_ptt`, Android `voice.*`.

## 2. Server and capabilities (S, the Web chat builder)

Backwards compatible both ways; `MIN_CLIENT` and Android's `MIN_SERVER` not raised.

- **Workings recorded** (`src/voice/agent.js` `runVoiceTool` 211 to 240 and the turn 359 to 415; `src/voice/agent-cli.js` around 289 and its tool path through `/api/voice/cli-tool`, `src/webapp.js` 8754): every tool call of a turn adds `{ tool, what, ok, result, ms }` to `signals.workings` (`what` from `describeAct`, Cru's words; `result` the first 400 characters of its text, images as "(picture)"; at most 40 a turn, then "and 12 more" as a last entry). `say_now` and reply-media calls are listed too (they are steps), their words not repeated.
- **Kept with the turn**: `onTurnDone` carries `workings`; `src/voice/memory-index.js` adds a `workings TEXT` column (as `media` and `updates`, 121 to 124), written in `add` (147 to 153) and returned by `splitTurn` (87 to 108) when present. A cancelled turn keeps what was done.
- **Served**: `POST /api/voice/turn` (6014 to 6053) answers `workings`; `GET /api/voice/history` (6160 to 6165) turns carry `workings`.
- **Live**: SSE `voice-step` `{ requestId, i, tool, what }` when a step starts and `{ requestId, i, ok, ms }` when it ends, only to the owner.
- **CAPABILITIES** (`src/client-version.js`, after `homepool-chat-title`, with its comment): `cru-workings`.
- Nothing else: unread, history, settings, attachments, reply media, kid mode and every other route are unchanged; the draft and the forms are client-side.

Tests: `scripts/test-voice-workings.mjs` (6.1).

## 3. Screens and states

"Web" the workbench; "Compact" `/chat/cru`; "Android" the app (phone Activity, tablet forms, bubble, side-key overlay).

### 3.1 The mark (T1; Cru on the mark)

Today: web `#shl-mark` (`src/webapp-html.js` 2682), `attachVoice` 4812 to 4836, `shlMarkHead`/`shlMarkLabel`/`shlWatchMark` 6555 to 6585, collaborator 11596 to 11601, `shell.css` 48 to 63; Android `ShellMark` (`ui/shell/Shell.kt` 459 to 485), `CrundiApp.kt` 184 to 186.

- 26 in a 36 hit area, top left, always. A click or tap opens Cru in its form (1.1); clicked while open, closes it (docked too). Hover opens the floating form only (O6). Ctrl+Space held: push to talk (today, kept, `crundi_voice_ptt`).
- Unread: the 6 sky dot ringed in `--bg0`, title "Cru, 3 unheard" (today's words). Open: the button on `--bg3`; floating adds a 1 px `--cru-listen` ring (`.is-float`). Admin mode never on the mark.
- Collaborator: the plain logo (today). Android: the mark is offered when the voice capability is there (today).
- The open state follows Cru's own open and close events (not a watch for `.cv-ov`).

### 3.2 Floating (T3)

- 400 × min(600, window − 60), left 10, top 52 (under the top bar, from the mark); `--bg0`, `--line-2`, radius 16, shadow `0 18px 60px rgba(0,0,0,.6)` (the one large shadow, `--shadow-cru` in `ds.css`). Opens with the 180 ms fade and 4 px drop; under reduced motion at once. Grows to 580 × 760 with a screen (O9).
- Holds, top to bottom: header (3.5), the field (flex, at least 220), heard, reply, hint, the bottom bar. In the chat view: header, the field 160 high, the conversation, the bottom bar.
- From 641 wide (today 900): web `shl-cru-float`; Android tablet: a `DsFloatingLayer` under the mark.

### 3.3 Docked, and beside the browser (T3, T4)

- A column on the right under the top bar: 380 (320 to 560 by its splitter, `crundi_cru_w`, double-click resets), `--bg1`, a hairline left border, full height. Header, the field 300 high, then the conversation (always the chat view's messages with workings), the bottom bar. Heard and reply show as the conversation's last messages; the hint under the field.
- Web: `<aside id="shl-cru-dock">` after `#brd` in `.main-layout` (`src/webapp-html.js` 313 to 317, 2795 to 2798), its own 6 splitter before it. Order: workbench, splitter, browser drawer, splitter, Cru at the window's edge. The drawer's splitter becomes 6. The drawer's `maxWidth()` (`crundi-browser-drawer.js` 332 to 336) counts Cru's column, so the workbench keeps 420; the workbench drops panels it cannot fit at about 360 each into the open-panels strip (phase 2's rule). Panels refit on every change (`fitAllTerms`, as the drawer does).
- The form is `CrundiDS.cruForm` on every change: Cru opened, the dock button, the drawer opened or closed, a resize (one `ResizeObserver`/`resize` listener, no polling). A switch moves the session (D1) without animation.
- Full screen (a panel's): Cru's column does what the drawer does.
- Android tablet: a 380 column at the shell's right edge, beside the workbench (D15).

### 3.4 Phone (T3, T8)

- The whole viewport on `--bg0`, inside the safe areas; reply 17. Web under 641: `shl-cru-phone`; Compact: the page; Android: the Activity, the bubble, the side-key overlay.
- **Back**: `arrow-left` 20 `--t1`, no background, border or shadow, a 40 round touch area at 10 from the top and left; title and label "Back". It leaves Cru as close does. The header starts after it (56 in), and has no close and no dock. Android's system Back does the same (`BackHandler` in `CruScreen`); in the bubble it collapses the bubble. Compact: back in history, else `/`.

### 3.5 Header, menu, bottom bar

- **Header** (48; 12 16 0 16 as the mockup): the mark 20, "Cru" 13/500, state = a 6 dot in the state's colour + word 12 `--t2` (Listening, Thinking, Speaking, Waking, Asleep, Offline, Unavailable; today's status words, `StatusWord` and `.cv-stw`, move here); spacer; admin shield (O10); Normal view (with a screen in Full view, today); dock (`dock` / `float`, titles "Dock as a side panel" / "Float", unavailable with D2/D3's words; desktop forms only); "…"; close (`x`, "Close (Esc)"; not on the phone). Kid lock as today. Android's "· server" after the state when the app has more than one server (phase 2 Q9 exception).
- **"…"** (`DsMenu` / `ds-menu`; a sheet on the phone): the spending info row (O5); **Chat view** (ticked when on; "Chat view (new)" while unread, the menu's dot today); **Cru's voice off** (switch row; today's Mute); **Compact the conversation** (today's inline confirm row kept: "Compact Cru's conversation?" Compact / Cancel); **Float as a bubble** where the client can (Android; no web shell can float Cru as a bubble, see 9.1), as the chat's row.
- **Bottom bar** (O3): 8 12 16 padding; icon buttons 28 (44 reach on touch) and the mic 56. Keyboard mode: back to voice (`mic`), Attach, the field "Type to Cru" (`ds-field`, 1 to 4 lines, Enter sends, Shift+Enter a new line on desktop; Android IME Send), Send (28, `send`; Stop while a typed turn runs). Attach: today's file input, drop and paste (web), Camera / Photos and videos / Files (Android), chips above the bar (today's).
- The hint (voice view, floating and phone): "Say [Hey Cru] or hold the mic to talk", the keycap `ds-kbd`; on a desktop with push to talk, "or hold Ctrl Space" after it (today's `.cv-ptt`).

### 3.6 The field (T5, C3)

- The disc and rings (1.2) in the middle; around it 12 contour rings in the state's colours at 6% to 30% alpha, perfect circles when the level is 0, deformed by the shown level (today's shapes, fewer), drawn only by the gate (1.3).
- Projects as cells on faint strands: up to 12 (today's `cells()`), two letters mono 10/500 in a 28 × 20 `--bg2` + `--line-2` cell, radius 6, its status dot (phase 2 Q4 colours) at its top right; strands 1 px `--line-2` to the disc, still. The moving sparks and drifting cells go.
- State colours (Cru is the one place with full colour): Listening `--cru-listen` → indigo, Thinking `--cru-think` → `#4f46e5`, Speaking `--cru-speak` → `--cru-listen`, Waking indigo, Asleep `--t3`, Offline `--warn`, a problem `--bad`.
- The mic: 56 round, a radial fill in the state's colours, two soft rings (6 and 12 out at 12% and 7%); the rings follow the level inside the gate, still otherwise. Unavailable: 40%.
- Under the field (voice view): heard 13 `--t3` (with its cancel `x`, today), the queued line, the reply 16 `--t1` (17 phone) centred, at most four lines then "Chat view" takes over (the design), its detail card and notice, Yes / No for a pending confirmation (today), "Unlock the phone" (Android, today).

### 3.7 Words that stay

Every message and word of today's Cru stays as written unless this spec changes it: "Ask me anything, Sir." (the empty prompt), the cancel notice "Cancelled. Already done: …", "Earlier messages", the PIN pad, kid mode's lines, the reasons for Unavailable and Offline.

### 3.8 Chat view and workings (C2)

- The conversation: day markers (phase 3 D17's words), the owner's bubbles right (`--bg3`, attachments as chips), Cru's replies left (16 / 15 phone, `speak` then `show` as Markdown), say-now lines as their own messages, the speaker button per reply, reply media under it, the typing bubble while thinking, faded "queued" and "hearing" bubbles with their `x` (all today's, restyled).
- **Workings** (O7): per turn with `workings` (2). A turn is one owner message (or one report or wake-up) and everything Cru did until its reply. Opened state per turn for the session only; every turn starts closed; nothing is persisted. While a turn runs, the row shows the current step from `voice-step`; at the reply it becomes the finished row from the answer's `workings`.
- An older server (no `cru-workings`): no row, as today.

### 3.9 Draft (C1)

The field's text is saved on every change (D4) and restored when Cru opens, the keyboard mode reopened when a draft exists. Kept across close and reopen, a form switch (D1 moves the same field), chat and voice view, a reload, and between the workbench and `/chat/cru`. Cleared when the text is sent. Text dropped or shared into the field (`dropRef`, `share`, the drawer's send to Cru) is part of the draft. Attachments are not kept (the card asks for text). Kid mode never shows or saves it.

### 3.10 What else stays as it is, in the new frames

Cru's screen (O9: cards, frames, kid games, the video gate), kid mode (its full screen, palette, cursor, PIN pad and exit; outside the system), the PC lock (`isLocked` hides the chat and attachments), the phone lock (Unlock), Cru moving the page (`cruUiGo`, `#cru-spot`), reports while closed (`voice-report`, spoken or a notification), wake-ups, approvals for Cru in the inbox, drag and drop and Share into Cru, the drawer's send to Cru, `?cru=chat`, Hey Cru on the PC and on the phone, spoken replies, barge-in and the echo gate.

### 3.11 Android (A1, A2)

| Screen | Today | Becomes | Part |
| --- | --- | --- | --- |
| Model and API | `api/VoiceApi.kt` `VoiceTurn` 607 | `workings`, the `voice-step` event, `cru-workings` → not supported | A1 (first) |
| The mark | `Shell.kt` `ShellMark` 459 to 485 | 3.1; open state from Cru's host | A1 |
| Forms on a tablet | none (the Activity) | `voice/CruHost.kt` (new): floating layer and docked column in `CrundiApp`, `CruForms`, dock and width per device | A1 |
| Draft | `typed` in `rememberSaveable` (`VoiceScreen.kt` 663) | `voice/CruDraft.kt` (new, D4); A2's field reads and writes it | A1 |
| Mini | `ui/mini/`, its callers | 3.12 | A1 |
| Cru's screen | `VoiceScreen.kt`, `VoiceField.kt`, `VoiceMic.kt`, `CruIcon.kt` | `voice/CruScreen.kt` (new) and the restyled files on `DsTheme` and `ui/ds`: 3.4 to 3.8, the gate | A2 |
| Rings | arcs in `VoiceScreen.kt` 135 to 147, `VoiceField.kt` 254 to 268 | `voice/CruRings.kt` (1.2) | A2 |
| Phone Activity, bubble, overlay | `VoiceActivity.kt`, `CruBubble.kt`, `CrundiVoiceService.kt` 113 to 130 | `CruScreen` in the phone form, `BackHandler` | A2 |
| Chat view and workings | `VoiceScreen.kt` `ChatList` 376 to 441, `CruChat.kt` | 3.8 | A2 |
| Hold the mic | tap only (`FluidMic`) | O4, with `ChatVoice.kt`'s numbers | A2 |
| Cru's screen panel | `LiveScreen.kt` `LivePanel` 82 to 132 | restyled header and buttons | A2 |
| Train "Hey Cru" | `WakeTrainActivity.kt` 290 (old wordmark) | the mark and "Cru" | A2 |

### 3.12 Mini retired (T2)

- Web: `app/vendor/crundi-mini.js` deleted; its tags (`src/webapp-html.js` 3008, `src/chat-page.js` 237); `claude-chat.js` 1106 to 1110, 1186 to 1187, 1226, `cc-narrow` 5128 to 5135 (read with `grep -a`); Settings › Voice assistant "Show Mini" (17602 to 17605) and `mini-toggle` (18677 to 18681); `shlMarkHead`'s "Mini walks out of it" comments; D7's keys; D8's hooks. `src/style-page.js` 606's demo card title stays (it is a card's text).
- Android: `ui/mini/` deleted (`Actor`, `Fx`, `MiniDraw`, `MiniHost`, `Scenes`, `Top`, `Watchers`) and `ActorTest`; callers: `CrundiApp.kt` 60, 163 to 164; `ChatActivity.kt` 67 to 68; `Shell.kt` 114 to 116, 232 to 233, 319, 400, 456, 477, 638, 1201; `Chat.kt` 167 to 169, 411, 420 to 425, 462, 628; `ChatLog.kt` 153 to 155, 308, 460, 469; `Composer.kt` 82, 367, 409 to 410, 421, 424, 435, 447, 461, 487, 723, 727; `ParkedPane.kt` 35 to 37, 111 to 115, 127; `DsParked.kt` 226, 239, 281; `ShellAtRestTest.kt` 45 to 53; prefs `crundi_mini` deleted once (D7).

## 4. Every Cru and Mini feature of today, on every client, and its place

"W" workbench, "C" compact (`/chat/cru`, new), "A" Android. Each kept and built in this spec's look; a gap closes where it says so. Lists: `docs/build/features-that-stay.md`, "Cru (phase 5)" and "Mini (phase 5, retired)".

| Feature (today) | W | C | A | Place |
| --- | --- | --- | --- | --- |
| The mark opens Cru; unread dot with count in the label; open state | ✓ | − | ✓ (no open state) | 3.1 |
| Hover opens, leaving closes; Ctrl+Space push to talk | ✓ | − | − (no hover, no key) | 3.1, O6 |
| Floating dropdown (web ≥ 900), full screen otherwise | ✓ | − | full only | 3.2 to 3.4 |
| Docked side panel | − | − | − | 3.3: new |
| Hey Cru (PC wake word, phone wake word, "Hey Cru" while open answers) | ✓ | − | ✓ | unchanged |
| Tap the mic: interrupt, wake, listen again | ✓ | − | ✓ | 3.6 |
| Hold the mic, slide to cancel | − (key only) | − | − | O4: new everywhere |
| Cancel what was heard (`x`, "scratch that", faded bubbles' `x`) | ✓ | − | ✓ | 3.6, 3.8 |
| Spoken replies (Deepgram stream, device voice), barge-in, echo gate | ✓ | − | ✓ | unchanged |
| Cru's voice off (menu, per device) | ✓ | − | ✓ | 3.5 |
| Chat view, history, "Earlier messages", speaker button per reply, say-now lines | ✓ | − | ✓ | 3.8 |
| Compact the conversation with a confirm | ✓ | − | ✓ | 3.5 |
| Keyboard mode, typed turns silent | ✓ | − | ✓ | 3.5 |
| Admin mode shield and tip | ✓ | − | ✓ | 3.5, O10 |
| Attachments (pick, drop, paste; camera on Android; 50 MB, 10 files) | ✓ | − | ✓ | 3.5 |
| Reply media (cards, pictures, video, files) | ✓ | − | ✓ | 3.8 |
| Cru's screen, Full view, Normal view | ✓ | − | ✓ | O9 |
| Kid mode (screen, games, PIN pad, break, time, exit) | ✓ | − | ✓ | 3.10 |
| PC lock / phone Unlock | ✓ / − | − | − / ✓ | 3.10 (platform) |
| Yes / No for a pending confirmation | ✓ | − | ✓ | 3.6 |
| Status word (Unavailable, Offline, Waking, Asleep) | ✓ | − | ✓ | header state, 3.5 |
| Usage arcs (week, 5h, Claude $, Deepgram $) and legend | ✓ | − | ✓ | rings 1.2, spending O5 |
| Projects as cells on strands, with dots | ✓ | − | ✓ | 3.6 (still) |
| Auto-close when idle; news-only open closes after the news | ✓ | − | ✓ | O6 |
| Float as a bubble | − | − | ✓ | 3.5 where the client can |
| Share into Cru; drawer's send to Cru; drop a pane's ref into Cru | ✓ | − | Share | unchanged |
| Cru moves the page (`show_in_crundi`, spotlight) | ✓ | − | ✓ | unchanged |
| Reports while closed, `?cru=chat` / notification opens the chat view | ✓ | − | ✓ | unchanged |
| Draft of typed text | − | − | rotation only | C1: new everywhere |
| Workings | − | − | − | C2: new everywhere |
| "· server" label | − | − | ✓ | Android only (Q9) |
| Settings › Voice assistant (brain, voice, PIN, kid mode, tickers and triggers, notebook, memory, speaker, push-to-talk key, PC wake word) | ✓ | n/a | ✓ | unchanged (phase 7 restyles Settings) |
| Mini: every scene and outing, "Show Mini" | ✓ | ✓ (chat) | ✓ | retired, O8 |
| The old Cru wordmark | ✓ | − | ✓ | retired, D13 |

## 5. Parts and file ownership

### 5.1 The parts

No two parts edit one region; a region not listed is not touched. `src/webapp-html.js` is one template literal: no bare newline in browser JS, even in comments.

| Part | Owner | Files and regions | Depends on | Done when |
| --- | --- | --- | --- | --- |
| **S** Server | Web chat builder | `src/voice/agent.js`, `src/voice/agent-cli.js`, `src/voice/memory-index.js`, `src/webapp.js` (voice turn 6014 to 6053, history 6160 to 6165, cli-tool 8754, the `voice-step` emit), `src/client-version.js`, `scripts/test-voice-workings.mjs` | none | 2 |
| **WC** Cru's insides | Web chat builder | `app/vendor/crundi-voice.js` (all), new `src/design-system/cru.css`, `src/design-system.js` (`CRU_CSS`), `src/webapp-html.js` 118 to 124 (adding `${CRU_CSS}`) and the SSE cases 12244 to 12256 (`voice-step`), `app/vendor/crundi-ds.js` (`cruForm`, `cruRings`; the parked hooks out, D8), `app/vendor/claude-chat.js` (Mini lines, 3.12, and `pruneDrafts` 263 to 290 for `crundi_cru_draft`), `app/vendor/crundi-chat-page.js` and `src/chat-page.js` (`/chat/cru`, Mini's tag, `CRU_CSS`), fixtures `cru-forms.json`, `cru-rings.json`, tests marked WC | S's shapes (section 2) | 1.1 to 1.3, 3.4 to 3.10 on W and C, C1 to C3 on the web |
| **WS** Web shell | Web shell builder | `src/webapp-html.js`: `.main-layout` CSS 313 to 317; the mark 2682; the layout's asides 2795 to 2798; Mini's tag 3008; `ICON_PATHS` 3768 to 3888 (1.4, first commit); `openVoice`/`attachVoice` 4806 to 4840; `voiceOpts` 6027 to 6047; `shlMark*` 6550 to 6590; `ts-input` 6965 to 6967; the drawer 10310 to 10372; Settings › Voice assistant's "On this device" 17589 to 17615 (Mini row only); actions 18677 to 18690; `src/design-system/shell.css` (mark, `shl-cru*`), `src/design-system/ds.css` (`--shadow-cru` only), `app/vendor/crundi-browser-drawer.js`, `app/vendor/crundi-mini.js` (deleted), `src/style-page.js` (Cru's frames and rings at 1440 and 390), `scripts/ui-self-check.mjs`, tests marked WS | WC's `open` contract (1.1, builds against it with a stub host) | 3.1 to 3.4 frames on W, T4, T2 on the shell |
| **A1** Android shell, forms host, draft, Mini out | Android developer 1 (this server) | `api/VoiceApi.kt` (first commit), `ui/icons/IconPaths.kt` (1.4), `ui/shell/Shell.kt` (the mark and Mini lines), `ui/shell/CrundiApp.kt`, `MainActivity.kt` 146 to 154, `ChatActivity.kt` 67 to 68, new `voice/CruHost.kt`, `voice/CruForms.kt`, `voice/CruDraft.kt`, `ui/mini/` (deleted), `ui/chats/Chat.kt`, `ChatLog.kt`, `Composer.kt` (Mini lines only), `ui/workbench/ParkedPane.kt`, `ui/ds/DsParked.kt` (hooks only), `ui/chats/ChatDrafts.kt` (the prune keeps `crundi_cru_draft` to 30 days), the `cru-forms.json` copy, their tests | A2's `CruScreen` signature (stub until it lands) | 3.1, 3.2 and 3.3 on the tablet, C1 on Android, 3.12 on Android |
| **A2** Android Cru screen | Android developer 2 (the owner's PC) | `voice/CruScreen.kt` (new, first commit: the signature), `voice/CruRings.kt` (new), `voice/VoiceScreen.kt`, `VoiceField.kt`, `VoiceMic.kt`, `VoiceActivity.kt`, `CruBubble.kt`, `CrundiVoiceService.kt`, `CruChat.kt`, `CruReplyMedia.kt`, `LiveScreen.kt`, `VoiceController.kt`, `VoiceMachine.kt` (state for steps and hold only), `WakeTrainActivity.kt` 290, `CruIcon.kt` (deleted), the `cru-rings.json` copy, their tests and pictures | A1's `VoiceApi` commit (workings shape is section 2's) | 1.2, 1.3, 3.4 to 3.10 on Android, C2, C3 on Android |
| **D** Docs | Web shell builder, after WS | `docs/design-system.md` ("Decided in phase 5": section 0's answers, the as-built numbers), this file's as-built notes, `docs/build/features-that-stay.md` (what UAT finds) | all | |

### 5.2 Order

```
round 1   Web chat builder:   S (section 2)  ──►  WC: cruForm + cruRings + fixtures first, then crundi-voice.js, cru.css, /chat/cru
          Web shell builder:  WS: ICON_PATHS first, then the mark, frames, dock column, drawer, Mini out
          Android dev 1:      A1: VoiceApi + IconPaths commit, then CruForms, CruHost, CruDraft, Mini out
          Android dev 2:      A2: CruScreen signature commit, then CruRings, the screen, field, gate, chat view, workings
```

- Everyone starts at once: the contracts of section 1 and the shapes of section 2 are fixed here. WS builds against `CrundiVoice.open`'s new options with today's file until WC's lands; A1 against `CruScreen`'s signature with a stub.
- A2 works on the owner's PC from the run's commit; its folder is reset to the run's head before each step (A16).
- **Early look** (as phase 4): when WS's frames, WC's insides and A1's host with A2's screen all show the three forms, `scripts/owner-try.sh up phase5` and `apk phase5`; the notes, with what to try by voice (Hey Cru, hold the mic, the dock, the drawer, a long turn's workings, a draft across a reload), go to the owner before the first UAT review.

House rules that bite here: a dev Crundi with `--dev` on a port in your step's range, 127.0.0.1, `DATA_DIR` in the run's notes, `TELEGRAM_BOT_TOKEN` and the Cloudflare variables unset, stopped by PID; Deepgram and Claude API keys only through the dev Crundi's own settings (never printed); Gradle through `flock /tmp/crundi-build.lock`, one at a time, `df -h /` first; flat icons only; no emoji.

## 6. Tests

### 6.1 `npm run check` (Windows-safe: files read are normalised `\r\n` → `\n`; temp `HOME` and `USERPROFILE`; nothing needs bubblewrap)

| Test | Part | It checks |
| --- | --- | --- |
| `scripts/test-voice-workings.mjs` (new) | S | `runVoiceTool` adds a step per call (ok and failed, 400-character result, a picture, the 40 cap); a cancelled turn keeps its steps; the column added to an old database; `splitTurn` and `/api/voice/history` carry `workings`; the turn's answer carries them; `voice-step` start and end in order; `cru-workings` listed |
| `scripts/test-cru-shared.mjs` (new) | WC | `CrundiDS.cruRings` and `cruForm` (in a `vm` context) against `cru-rings.json` and `cru-forms.json`; the Android copies identical |
| `scripts/test-cru-idle.mjs` (new, source checks) | WC | `crundi-voice.js`: no `setInterval`; every `requestAnimationFrame` inside `kick`'s chain, which asks `moving()`; `prefers-reduced-motion` read; an `IntersectionObserver` on the field; `visibilitychange` handled. `cru.css`: `crv-` prefix, no `infinite` but the step spinner, no hover outside `(hover: hover)` |
| `scripts/test-cru-draft.mjs` (new) | WC | in a `vm` with a fake `localStorage`: typed text saved, restored on open, cleared on send, kept through `setForm`; `pruneDrafts` (`claude-chat.js`) prunes `crundi_cru_draft` after 30 days |
| `scripts/test-chat-page.mjs` (extended) | WC | no `crundi-mini.js` in the script order; `/chat/cru` mounts Cru in the phone form with Back |
| `scripts/test-parked-shared.mjs`, `test-webapp-parked.mjs` (edited) | WC | the hooks gone (D8) |
| `scripts/test-shell.mjs` (extended) | WS | the mark opens Cru, `.is-open`, `.is-float`; `#shl-cru-dock` after `#brd`; the three icons; Mini's checks (261 to 264) replaced by "no Mini" |
| `scripts/test-mini-retired.mjs` (new) | WS | no `crundi-mini.js`; no `CrundiMini`, `crundi_mini_off`, `mini-toggle`, `ts-input` in served files (`grep -a` on `claude-chat.js`); no `ui/mini` in the Android tree; no `pk-veil`, `pk-resume`, `pk-alt` |
| `scripts/test-client-version.mjs` | S | the name |
| `scripts/test-design-system.mjs` (extended) | WS | `shl-cru*` and `--shadow-cru` |

### 6.2 Android (`testPlayDebugUnitTest` through the lock, `--no-daemon`, the run's build folder)

- A1: `VoiceApiTest` (workings, `voice-step`, an older server), `CruFormsTest` (the fixture), `CruDraftTest` (save, restore, clear, per host), `CruHostTest` (floating and docked on a tablet, the dock remembered, the mark's open state), `MiniRetiredTest` (source: no `ui/mini`, no `miniTarget`), `ShellAtRestTest` edited.
- A2: `CruRingsTest` (the fixture), `CruAtRestTest` (source scan of `voice/`: no infinite transition but a shown spinner, `withFrameNanos` only under the `moving` gate, `motionStill()` read; and composed: asleep and idle listening draw no frame for 1 s), `CruChatTest` (workings fold and open; the wordmark tests out), `CruBackTest` (Back and system Back leave; bubble collapses), `CruHoldTest` (hold, release, slide to cancel), `CruChatScrollTest` kept.
- Pictures (`exportScreens` to `$SHARED/screens/android/`, phone and tablet): `p5-cru-phone`, `p5-cru-phone-chat`, `p5-cru-float`, `p5-cru-dock`, `p5-cru-workings`, `p5-cru-typing`, `p5-cru-menu`, `p5-cru-kid`, `p5-cru-screen`, `p5-mark-unread`.

### 6.3 Browser checks (a dev Crundi and Chrome; not in `npm run check`)

`scripts/ui-self-check.mjs` gains a Cru set at 1440, 1280, 1279, 1024, 641, 640, 390 and 360, with the drawer stubbed (D9): floating 400 × 600 at (10, 52); docked 380 at the right edge; with the drawer, columns side by side (drawer left of Cru, no overlap, each full height); at 1279 with the drawer Cru floats and the dock button says why; the phone's Back at 10, 10 with a 40 area and no close; the rings' arcs as `cruRings` says (±1°). **Nothing drawn while idle**: `requestAnimationFrame` wrapped and counted, zero callbacks between 1 s and 3 s after Cru is Asleep, after Listening with no sound, closed, docked but scrolled off, and the tab hidden; `document.getAnimations()` empty in each. Pictures to `$SHARED/screens/web/` and `chat-page/`, the names of 6.2.

## 7. Done-when checks

### 7.1 Per part

| Part | Done when |
| --- | --- |
| S | its tests |
| WC | its tests; Cru in every form on W and C with workings, the draft, the rings, the gate |
| WS | its tests; the mark, the three frames, T4 with the stub and on the owner's PC; Mini gone |
| A1, A2 | their tests and pictures, matching the web picture by picture |

### 7.2 For every part

- **The same on the web, the compact page and Android**, side by side at desktop (1440, and a 641 dp tablet) and phone (390): the mark and its dot, floating, docked, phone with Back, the header and its menu, the bottom bar and the typing bar, the field and rings, the chat view with workings, the draft; every difference is a finding (section 4 row by row).
- **Every T and C item**: T1 to T8 and C1 to C3 as the table at the top; T6 also moves the three cards to Done.
- **Nothing drawn while idle** (held in review). What moves, and when it stops:

| Thing | Moves | Stops |
| --- | --- | --- |
| Contour rings and the mic's rings | while the shown level or its settle moves | at a still level; never under reduced motion |
| Thinking spin | while Thinking | at the next state |
| State colour cross-fade | 240 ms | at its end |
| A running step's spinner (workings) | while the step runs | at its end |
| Following the spoken reply | while Speaking | at the end of speech |
| Floating and phone open, menu and sheet | 180 ms in, 120 ms out | at their end |

  Removed: Mini, the field's drifting cells and sparks, `FluidMic`'s throb, the hidden pill's `cvp`, the wordmark bars, the send button's rings in keyboard mode, the 1 s interval.
- `npm run check` and the Android unit tests pass; the Windows rules of 6.1 in each test.
- UAT green with nothing open, then the owner's try.

## 8. What's new

Steps in `app/vendor/whatsnew/next/` (the version folder is the owner's): the mark opens Cru, which floats or docks as a side panel beside the browser; the usage rings with pacing in Cru's field; Cru keeps what you typed; Cru's workings folded under each reply; hold the mic to talk (O4). No step for a Cru compact page: the owner ruled it out (O1, no `/chat/cru`). Not steps: Mini's retirement, the restyle, the Back arrow, the still visualiser.

## 9. As built

### 9.1 Web shell (WS, round 1)

What the shell gives Cru and expects of it, beyond 1.1 (`src/webapp-html.js`, "Cru's frames"):

- **Options.** `voiceOpts()` is the page's means plus `cruFrameOpts()`: `host` (the frame's `.shl-cru__host`), `form`, `formWhy`, `onDock(form)`, `onClose()`, `usage()`, `focusWorkbench()` (docked Esc, D16), `openUsage(from)` (the rings' click: the usage dialog, focus back to `from` when it closes). No `spend()` since round 2 (F11): the menu's spending line is Cru's own, from the voice settings it loads as it starts, with today's rules on both clients (the Claude part only with the API brain, Deepgram's limit $200 by default, amounts as $12.50). The server's name, which was `host: location.host` (the device label of `turnWhere`), is now **`serverHost`**: `host` is the element. `kidMode(st, voiceOpts())` gets the same options; the kid screen stays Cru's own full screen whatever host it is given.
- **Forms.** `CrundiDS.cruForm` is called with `{ width, phone, dock, drawerOpen, rail, cru, browser }` (`cru` the docked width, `browser` the drawer's chosen width) and answers `{ form, why }`; crundi-ds.js always has it, so there is one model and no copy in the shell (round 1b). The order: the drawer open under 1280 first, then the workbench keeping 420. The reason is `browser` whenever the drawer is open and Cru cannot dock (1279 and 1280 to 1347 at the defaults), `narrow` only with the drawer closed; docking beside the drawer needs 1348.
- **Events.** The frame shows on `crundi-voice-open` with `detail.form` (`float`, `dock`, `phone`); no form (an older crundi-voice.js, or kid mode) presses the mark only. It hides on `crundi-voice-close` and on `onClose()`, whichever comes first.
- **Moves.** On a change the shell calls `CrundiVoice.setForm(form, host, why)`, also when only `why` changed (the dock button's reason). `isOpen` is a getter, kept so on purpose: the installed PC client's Hey Cru reads it as a property.
- **Back.** On the phone the frame draws Back (`#shl-cru-back`, `data-action="cru-back"`), and the browser's Back leaves Cru too (`shlBackClose`): both call `CrundiVoice.close()`. Cru's phone header leaves 56 at its left and has no close and no dock.
- **Cru's screen.** Cru marks its host `data-screen="on"` while a screen shows and `"full"` in Full view; the floating frame grows to 580 × 760, or up to 1000 wide (`:has()`), with no script.
- **Usage.** `usage()` is `{ five: { used, resetsAt }, week: { used, resetsAt }, updatedAt, stale }` with `used` the utilization in percent (as `CrundiDS.pace` takes it), a window `null` when the sample lacks it, `null` before the first sample. A new sample is announced as `window` event `crundi-usage` (`detail` the same object): no timer. The rings' click calls `openUsage(from)`: the dialog sits above floating Cru (z 1000, its scrim over Cru too) and gives focus back to the rings when it closes; on the phone the sheet (1001) is above the phone frame (900).
- **Browser check.** `node scripts/ui-self-check.mjs <port> --cru [--out <folder>]` (`scripts/ui-cru-check.mjs`) signs in to a seeded dev Crundi, writes the page again with a stand-in drawer API (D9) and checks the real Cru: the forms at 1440, 1348, 1347, 1300, 1280, 1279, 1024, 641, 640, 390 and 360, the move by `setForm`, the docked header on the tab rows' line, the usage dialog over floating Cru, focus on Esc and Back, the splitter's keys, the mark's words, and nothing drawn while idle.
- **Focus (F22, F61).** Floating or phone Cru closing with focus in it (Esc, its close, Back) gives focus to the mark. Esc in docked Cru: Cru calls `opts.focusWorkbench()` (F66), which gives focus to the active panel's input, else the active tab, and answers `false` when there is neither (Cru then lets focus go). The splitter `#shl-cru-split`: `role="separator"`, `aria-orientation="vertical"`, `aria-valuenow` its width, in the tab order; Left and Right move it 16, Home resets; a drag ends on `pointercancel` too, so the shield never stays.
- **The mark's words (F57).** Title and label alike: "Talk to Cru", "Talk to Cru, 3 unheard". The shell writes them from `CrundiVoice.unread` whenever the mark's class or title changes (`setUnread` toggles `cru-unread`), so Cru need not write the title.
- **Float as a bubble (F12): not offered on the web, and it cannot be.** Spec 3.5 named "a web page in a shell with `NATIVE_CAN` `bubble`". No such shell runs Cru: the page bridge `window.CrundiNative` with `bubble` was the old WebView Android app's, and its `openBubble(chatId)` opened a chat's bubble only (Cru had no bubble then). Today's Android app is native and draws Cru itself, with Float as a bubble in its own menu (`CruBubble`); the PC client has no bubbles. So `voiceOpts()` passes no `bubble`, and the row shows on Android only (section 4: "Float as a bubble", Android ✓).
- **Hover.** `attach` keeps the click, hover and push to talk; hovering should open only when `getOpts().form === 'float'` (O6), which is crundi-voice.js's to read.
- **Drawer.** `CrundiBrowserDrawer` takes `reserve()` (the rail and Cru's column with its splitter) and gives `width()` and `fit()`; its splitter is the shared `shl-colsplit`; its default is 480.

### 9.2 Android (A1, UAT round 1)

- **The floating form is not `DsFloatingLayer`.** That layer is a menu's: a focusable `Popup` window that closes on a tap outside it and is placed against an anchor. The floating Cru is not modal (the app round it keeps taking touches, O2), stays put at (10, 52) until it is closed, and must hold the one `CruScreen` that `movableContentOf` moves between the floating and docked frames in the app's own window (D1); a `Popup` is another window. So `CruFloatFrame` (voice/CruHost.kt) draws the frame itself, from the same tokens: `--bg0`, a `--line-2` edge, radius 16, `--shadow-cru` (`cruShadow`), and the layer's 180 ms entry with its 4 drop (none under reduced motion).
- **No 1 s clock.** The controller sets one wake at `VoiceMachine.nextDue` (a held answer, the start timeout, the microphone's time) and sets it again after each change, as the web's `nextDue`/`arm`.
- **A turn always ends.** `CruTurns` (voice/CruTurns.kt) holds the controller's turns: the first answer wins, a resend's copy is not applied twice, a resend goes when the events line or the voice socket is back or an app window resumes (never on a clock), and when the request and its resend both fail the request's error ends the turn.

#### Android, the chat view (owner, 18 Dec)

- No field in the chat view (phone, float and dock): CruField is not composed, so its frames cannot run. The mic has
  its own on-screen flag in the same gate (`CruMotionState.micOnScreen`), so it still follows his voice where no
  field is drawn, and nothing runs when both are off screen.
- The usage in the header (`CruUsageBars`, voice/CruHeadUsage.kt): the week over the five hours, 64 × 3 (56 on the
  phone), radius 1.5, 3 apart; each ring's arcs at the same fraction of the bar as of the circle (`CruHeadUsage.pieces`),
  the pace tick 1 × 7 in --t1. Hidden with no usage sample. A tap opens the usage sheet (touch target 48 high).
- The glow (`Modifier.cruGlow`): the web's `radial-gradient(ellipse 50% 96px at 50% 0)`: centred on the header's top
  middle, half the panel wide either way and 96 deep, so it reaches past the header over the top of the conversation
  (not clipped; the conversation draws over it), the tone's colour at 22% fading to 0; `animateColorAsState` over
  240 ms on a change (at once under reduced motion), still otherwise.
- Docked, the hint moved from under the field to above the bottom bar, as in the voice view.
