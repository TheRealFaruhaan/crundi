# Build spec: Redesign phase 4, Sessions

Base `3ee4ec2bacf3` on `dev`. One run, no split (owner). Sources: `docs/design-system.md` (Rules; Components: Token gauge, Status dot, Button, Menu, Bottom sheet; Patterns › Parked chat; Chat panel › Model menu and its Auto-compact bullet, the context meter tick; Writing; Decided in phases 1 to 3, especially O5, D4, D13, Settings › Chats, the phone strip), `docs/redesign-plan.md` (the two rules), `docs/build/redesign-3.md` (2.3, 2.7, 3.6, 3.12: what exists), `docs/build/features-that-stay.md`, the mockup `mockups/workbench-alt-controls.html` right-hand panel "Crundi connection outage" (`shared/shots/mockup-parked.png`; visual reference only), the phase card `3e634d8dfd18ed56` (ten todos), the Director's relays of the owner's answers of 18 Dec, today's code on every client, and Claude Code 2.1.347 itself (section 2.8). Line numbers are at `3ee4ec2b`.

The result: a parked chat (and a parked terminal) shows the parked card over its transcript at 45%, on the workbench, the compact chat page and Android (pane, chat screen, bubble); the token gauge measures the conversation against its own model's window with a tick at 100k and a tick where auto-compact happens; the primary action follows the chat's length; the resume chooser is in the design system on the web and Android; auto-compact is Claude Code's own setting, shown as Claude uses it and changed only through `/autocompact` (per chat, at once) and Settings › Chats (per model). Nothing a parked or resumed chat does today is lost (section 4).

```
RUN=/home/crundi/crundi-factory-worktrees/crundi/run_mxs2wc0b6aac92
SHARED=/home/crundi/.config/crundi/data/factory-runs/run_mxs2wc0b6aac92/shared
```

The card's todos, cited **T1..T10** in its order:

| | Todo | Spec | Part |
| --- | --- | --- | --- |
| T1 | Parked card replaces the blurred overlay; transcript readable at 45% | 3.1, 3.2 | W0, W1, CP, A2 |
| T2 | Model read from the transcript; window table kept with the model list; unknown model: 10k cells, no limit | 2.2, 1.1 | S, W0, A2 |
| T3 | Gauge: 40 cells across the window, tick at 100k, amber past it; the 24-hour age rule in the note | 1.1, 3.1 | W0, A2 |
| T4 | Compact and resume primary for long chats, Resume otherwise | 3.1 | W0, A2 |
| T5 | Resume chooser restyled (it shows each session's last title since Stage A) | 3.4 | W1, A1 |
| T6 | Android matches; checks and tests pass | 3.6, 6 | A1, A2 |
| T7 | Auto-compact is the owner's: a default in Settings and a choice per chat; gauge and meter mark it; CAPABILITIES; web, compact page, Android; placement confirmed | 2.3 to 2.5, 3.5 | S, CP, W1, A1 |
| T8 | Check against Claude Code whether a running chat can change it; if so, at once | 2.8 | S (done in this spec, rechecked by S) |
| T9 | The per-chat row changes it live with `/autocompact` | 2.4, 3.5 | S, CP, A1 |
| T10 | F287: the indigo filled Resume restyled with the shared button | 3.1 | W0, W1, A2 |

## 0. Open questions

The spec is written on the recommendation in each case; a line that changes with another answer names its question.

**Answered (owner, 18 Dec, relayed by the Director). These win over anything below that says otherwise:**

- O1, O3, O4, O5, O6, O7: **as recommended.**
- **O2: size only.** A parked chat is long only by its tokens (over 100k, `HEAVY_TOKENS`). Age is ignored, as today: no age wording in the note, and age alone does not make Compact and resume the primary. The note has one wording, the design's: "A long conversation. Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small." Drop the age variants of O2 and 3.1, `long.age`, and the age half of D10 (`long` is `{ tokens }`, or just `heavy` as today: S decides and says so). The card's own age line ("Closed while idle, 3 days ago") stays: it says when, not why. The design-system's 24 h age sentence in Parked chat is replaced by this ruling (D part records it).
- Director's rulings: D1 to D14 **as recommended**. D3: write `"auto"` as the command does. D7: S measures it first (about a dollar is fine).
- Android split (Director, replacing A1 and A2 in 5.1). **A2** (Android developer 2, PC) owns everything parked and the chooser: `DsGauge.kt`, `DsParked.kt`, `ParkedPane.kt` (moved out of `Launchers.kt`), `PaneBodies.kt` 34 to 43, `ParkedPreview.kt`, `ChatSleep.kt`, `Chat.kt` (`SleepingChat`, `chatHead`), `ui/workbench/SessionChooser.kt`, `WorkbenchRoute.kt` 81, `WorkbenchController.kt` (the chooser's state). It also owns the new parked-pane and resumable-row fields in `api/model/Chats.kt` (those classes only) and the pane and resumable calls in `api/ChatsApi.kt` (`GET /api/panes/<id>`, resumable), placed next to the existing pane and resumable functions. **A1** (Android developer 1, server) owns auto-compact on Android: `ComposerSheets.kt` and `ComposerWiring.kt` (the model row), `ui/operations/Settings.kt` (the Chats group, O6), the context meter's tick if it changes, `api/ChatReducer.kt` (`pendingAutocompact`, the notice row of D5), and in `Chats.kt` and `ChatsApi.kt` only the autocompact and `/api/claude-autocompact` classes and calls, placed next to the existing autocompact code. Neither waits for the other: each adds its own fields and calls. The fixture copies under `android/app/src/test/resources/` are A2's.

### 0.1 Already answered by the owner (18 Dec, relayed by the Director)

| # | Question | Answer, as this spec builds it |
| --- | --- | --- |
| A1 | How the per-chat window applies in a running chat | **Through `/autocompact`, which is global.** A pick in the model menu sends Claude Code's `/autocompact <size>` to that chat: it applies at once and Claude Code saves it as `modelSettings[<model>].autoCompactWindow` in `~/.claude/settings.json`, so every chat and terminal of that model takes it. The row says so. Sent only when the person picks a size |
| A2 | How chats are launched | **Crundi no longer passes `--autocompact`** to chats or Claude terminals (new, resumed, Compact and resume, Crundi coming back). The window is Claude-managed; Crundi shows the value Claude actually uses (from `get_context_usage`) and changes it only through `/autocompact` or Settings › Chats. Factory employees get a per-employee setting in phase 7 (it will use the flag; not built now) |
| A3 | Settings › Chats "Auto-compact for new chats" | **Kept, and it shows Claude Code's own setting**: Claude's saved window per model (`modelSettings.<model>.autoCompactWindow`, then the top-level `autoCompactWindow`, Auto when none), and a change writes what `/autocompact` writes. Owner only, named in CAPABILITIES; an older server: the client keeps today's row |
| A4 | Placement | As built in phase 3: the default in Settings › Chats, the model menu's fourth row per chat, the tick on the context meter and on the parked card's gauge. **No Auto-compact row on the parked card** |

### 0.2 The owner's (what he sees; for the Director to relay)

| # | Question | Recommendation |
| --- | --- | --- |
| O1 | **The gauge's two ticks.** The design has a `--t2` tick at 100k and "a second tick" at the auto-compact point, without saying how they differ | Both 2 wide and 14 high (2 above and below the 10-high cells), in the gap at their exact share of the window: **100k in `--t2`, auto-compact in `--t1`**. The gauge's tooltip and label say which is which ("Long from 100k. Auto-compact at 367k"); no legend line on the card |
| O2 | **The note when a chat is long by age alone** (last used 24 h or more ago, under 100k). The design gives only the size wording, and the card wants the age rule in the note | By what made it long: size "A long conversation. Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small." (the design's); age "Last used 3 days ago. Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small."; both "A long conversation, last used 3 days ago. Resuming …". Long by age alone also makes Compact and resume the primary, as the design says (today age is ignored for parked panes, `src/webapp.js` 1407) |
| O3 | **Tokens in the resume chooser's rows** (the brief: a small gauge or a figure) | **The context meter itself** (`ds-ctx`, 40 × 4, the tick at the auto-compact point, `--warn` past 100k) with its figure "123.9k", right-aligned on the row; the row's second line "1a2b3c4d · 3h ago · Opus 5.5". The full gauge appears on the step that offers Compact and resume (3.4) |
| O4 | **A parked chat on Android's chat screen and bubble.** Today the asleep chat keeps its composer under the sleeping view, and a send wakes it then sends. The design puts the card in the composer's place | **The card in the composer's place on every client**, and the send that wakes moves into **Peek**: peeking shows the real composer, and a send there resumes the chat, then sends (as the web's peek does today). The draft is kept per chat as it is today. Android's "Reply to resume the chat" pill becomes that composer |
| O5 | **The header's words for a parked chat.** Workbench and Android panes: the kind says why ("Closed while idle") with the hollow dot. Android's chat screen and bubble: "Asleep", "Waking…" | One wording everywhere: the hollow dot and why it closed ("Closed while idle", "Closed", "Closed when Crundi restarted"); while coming back, the button's echo: "Resuming…", "Compacting…", "Starting…". "Asleep" and "Waking…" go |
| O6 | **Settings › Chats' per-model list** | One row "Auto-compact" (title changes from "Auto-compact for new chats"), description "Claude Code's setting for each model. Every chat and terminal of that model uses it", value "Auto" when every model is Auto, else "Set for 2 models". It opens a menu (desktop) or sheet (phone) "Auto-compact", description "Claude Code's setting for each model", with the plan's models in the model menu's order (Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5), each its value right ("Auto", "400k") and a chevron opening the sizes in place (Auto, then D13's sizes not over the model's window; the current one ticked). Closing line: "Saved in Claude Code's settings on the server. A running chat takes a change from its model menu at once" (its second sentence follows S's check in 2.8, item 9) |
| O7 | **Peek's strip.** Today a floating "Parked view" button (web) or a top-right button (Android) | While peeking, one 32-high strip above the composer in the card's column: hollow dot, "Closed while idle · yesterday", "Sending resumes it" `--t3`, and a ghost small **Hide** (`eye-off`, title "Back to the parked card") right. The transcript at full strength and scrollable |

### 0.3 The Director's

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | One parked card and one gauge on the web | Two pure builders in `crundi-ds.js`, used by the workbench and the compact page alike: `CrundiDS.gauge(el, o)` and `CrundiDS.parkedCard(el, model, on)`, with the card's words chosen by a pure `CrundiDS.parkedModel(row, nowMs)`; Android `DsTokenGauge`, `DsParkedCard`, `ParkedCardModel.of(pane, now)`. Held equal by two fixtures (6.1) |
| D2 | The old per-chat route and the old default field | `POST /api/ui-sessions/<id>/autocompact` applies live only when the body says `live: true` (a phase 4 client); without it (a phase 3 client) it answers as today (`from: 'next-start'`, stored on the chat) and nothing launches with it any more. `GET/POST /api/chat-defaults` keep `autocompact` readable and stored, unused for launches. So an older client never writes the owner's Claude settings without its words saying so, and never breaks |
| D3 | What "Auto" writes. The owner: "the same thing `/autocompact` writes"; the Director's note: "auto clears it". Measured: `/autocompact auto` writes `"autoCompactWindow": "auto"` (2.8) | **Write `"auto"`**, as the command does: it also overrides a top-level `autoCompactWindow` for that model, as the command's would |
| D4 | A pick while the chat works | The server holds it (the last pick wins) and sends `/autocompact` the moment the turn ends; the row says "From the end of this turn". Claude Code holds a mid-turn command itself in the measured case (2.8), but a message sent mid-turn can be read into the running turn at its next tool call, so Crundi does not rely on that |
| D5 | How the command shows in the chat | No user bubble and no result line. Claude Code's reply becomes one notice row ("Auto-compact window for Opus 5.5 set to 300k tokens", its own words), live and in history. The auto-titler, the recap and the suggestion ignore it |
| D6 | The auto-compact point of a parked chat (no process to ask) | **Claude's saved window for its model at the time the card shows** (it is what the chat will run with when it resumes, A2), less the model's autocompact buffer; the server learns each model's buffer and its Auto window from every `get_context_usage` answer and keeps them with the model list (2.2). Unknown: no second tick. Not the `compactAt` stored at park: a later `/autocompact` or a Settings change would make it wrong |
| D7 | Auto's real point. Under Auto `get_context_usage` reports `maxTokens` 1M (`model-default`, so `compactAt` 967k), while the bare `/autocompact` says "auto (400k tokens)" (2.8) | **S measures it first** (one Haiku 5.5 chat under Auto grown past 400k in a few large reads, watching for `compact_boundary`; about a dollar) and writes it in 2.8. If it compacts near 367k, Auto's window is taken from the bare command's answer, read once per model by a throwaway session and kept with the model list; if near 967k, `get_context_usage` stands. Until then the meter keeps phase 3's reading |
| D8 | The compact page meeting a parked chat (today "Chat closed: This chat is no longer open on the server") | New `GET /api/panes/<id>` (the parked row, 2.6) and the page draws the parked card over `/api/panes/<id>/preview`; Resume posts the existing route; same id: the page reconnects in place; another id: `location.replace('/chat/<new id>')` |
| D9 | Mini (until phase 5) finds the card by `.parked-cell`, `.pk-veil`, `.pk-resume` and `.pk-alt[data-mode="compact"]` (`crundi-mini.js` 1791 to 1922); Android by `miniTarget(id, "pk-resume" / "pk-compact" / "pk-veil")` | The new card keeps these as hooks: the card's root also carries `pk-veil`, the Resume button `pk-resume`, Compact and resume `pk-alt` with `data-mode="compact"`, whichever of them is primary. Android keeps the three `miniTarget` keys. `crundi-mini.js` is not edited |
| D10 | `heavy` on parked rows (size only) against the design's long (size or age) | `heavy` stays as it is for older clients; a new `long: { tokens: bool, age: bool }` is what the new card reads |
| D11 | The card on short panes (today's container folds at 330 and 210 high) | The card shrinks by its pane's height, never cut: under 330 high, "what Resume does" goes and the note becomes one line ("A long conversation" / "Last used 3 days ago"); under 210, the gauge keeps its cells and loses its head row, the note goes, and the buttons stay on one row. The card scrolls if still taller |
| D12 | Where Claude's settings file is read and written | One new module `src/claude-settings.js` (2.5). The config folder is `CLAUDE_CONFIG_DIR` when set, else `os.homedir()/.claude` (`USERPROFILE` on Windows through `homedir`) |
| D13 | Live chats launched with the old flag, after the update | Nothing to do: measured, `/autocompact` changes a flag-launched chat at once (2.8). At its next start it runs without the flag |
| D14 | The resume chooser on the compact page | It has no launcher, so no chooser; nothing to build there |

## 1. Shared pieces (built first; everyone builds against this section)

### 1.1 Token gauge

Web `CrundiDS.gauge(el, { tokens, window, compactAt, model, mode })` in `app/vendor/crundi-ds.js`, CSS in `src/design-system/ds.css`; Android `DsTokenGauge(tokens, window, compactAt, modelName, compact = false)` in `ui/ds/DsGauge.kt` with `DsGauge.cells(...)` pure. **Built by W0 and A2 first.** Phase 1's rules hold (prefixed, no hover, `role="img"`, writes only what changed, nothing animates).

| Part | Web class | Spec |
| --- | --- | --- |
| Root | `ds-gauge` | Block, gap 6 between head and cells; `role="img"`, `aria-label` and `title` the sentence below |
| Head | `ds-gauge__head`, `ds-gauge__n`, `ds-gauge__u`, `ds-gauge__of` | Count bold mono 13/600 `--t1` ("123.9k", Writing's one decimal + k; under 1000 the bare number; "1.2M" from a million), then " tokens" 12 `--t3`; right "of 1M, Opus 5.5" 12 `--t3` (the window by `tokRound`, then the model's name). Unknown model: no "of" part; a known window with no model name: "of 1M" |
| Cells | `ds-gauge__cells`, `ds-gauge__cell`, `is-on`, `is-warn` | A grid of 40 equal cells across the width, gap 2, height 10, radius 1.5. Empty `--bg3`; filled `--t3`; filled past 100k `--warn`. Cell *i* (0 to 39) spans `[i·W/40, (i+1)·W/40)`; it is filled when `tokens > i·W/40`; it is warn when filled and its end is past 100k. Tokens over the window: all 40 filled |
| Ticks | `ds-gauge__tick`, `ds-gauge__tick--ac` | 2 × 14, centred on the cells' line (2 above and below), at `left: share%` of the cells' width: 100k at `100000 / W` in `--t2` (`HEAVY_TOKENS`); the auto-compact point at `compactAt / W` in `--t1` (O1), only when `0 < compactAt ≤ W`. A tick past the window is not drawn |
| Unknown model | `ds-gauge--free` | No window: one cell per 10k, `ceil(tokens / 10000)` cells (at least 1), each the width a cell has in the 40-cell grid; past 40 they wrap to a second and third row (gap 2), no limit. The 100k tick after the tenth cell, warn past it; no auto-compact tick |
| Row form | `mode: 'row'` | Head left out (the caller shows the figure); used by the chooser's heavy step at the dialog's width |
| Sentence | | "123.9k tokens of 1M, Opus 5.5. Long from 100k. Auto-compact at 367k" (parts left out when unknown) |

Fixture: `scripts/fixtures/token-gauge.json` (W0), cases of `{ tokens, window, compactAt, model }` → `{ cells, on, warn, tick100, tickAc, head, of, sentence }`, including 0 tokens, exactly 100k, 123.9k of 1M, 180k of 200k (Haiku 4.5), over the window, unknown model at 9k, 123.9k and 1.2M, compactAt over the window. Android reads a copy (A2).

### 1.2 Parked card

Web `CrundiDS.parkedCard(el, model, on)` and the pure `CrundiDS.parkedModel(row, nowMs)`; Android `DsParkedCard(model, onResume, onPeek)` in `ui/ds/DsParked.kt` and `ParkedCardModel.of(pane, now)`. **W0 and A2.**

`parkedModel(row, now)` from a parked row (2.6) → `{ why, when, what, gauge: {…} | null, long: 'tokens' | 'age' | 'both' | '', note, primary: 'resume' | 'compact', actions: ['resume', 'compact', 'new'] subset, peek: bool }`:

- `why`: "Closed while idle" (`reason` idle), "Closed" (manual), "Closed when Crundi restarted" (restart): today's `parkedWhy`.
- `when`: from `parkedAt`: "just now", "5 minutes ago", "3 hours ago", "yesterday", "3 days ago", then "14 Dec" ("14 Dec 2025" another year). Worked out when drawn, never ticking.
- `what`: chat with a conversation "Resume picks up this conversation"; chat without "Resume starts a new conversation"; Claude terminal with one "Resume picks up this conversation in the terminal"; without "Resume starts a new Claude session"; shell "Resume opens a new shell in the same folder" (today's words, no full stops: single lines).
- `gauge`: when the row has `gauge` (2.6) and is not a shell.
- `long` and `note`: O2's words, the age as `when` words ("3 days ago").
- `primary`: `compact` when long and a chat with a conversation; else `resume`.
- `actions`: a chat with a conversation: Resume, Compact and resume, New session (the design's three, always; today Compact only when heavy). A Claude terminal with one: Resume, New session (a terminal cannot compact on resume: `src/panes.js` 219). A shell, or no conversation: Resume.
- `peek`: a chat with a conversation.

Anatomy (`ds-pk` in `ds.css`): a `ds-card` (`--bg2`, `--line`, radius 12, padding 12) at the panel's foot in the composer's place and column (at most 820, centred, 8 from the panel's edges; phone: the screen less 16, above the safe area).

| Row | Classes | Content |
| --- | --- | --- |
| 1 | `ds-pk__head`, `ds-dot ds-dot--parked`, `ds-pk__why`, `ds-pk__when` (its words in `ds-pk__when-t`: shown whole or not at all), `ds-pk__peek` | Hollow dot; why 13/500 `--t1`; when 12 `--t3` (6 after); spacer; **Peek** ghost small (`eye`, title "Read the conversation without resuming it") |
| 2 | `ds-pk__what` | 12.5 `--t2`, 6 under the head |
| 3 | the gauge | 12 under; card form (head + cells) |
| 4 | `ds-pk__note` | 12.5/1.45 `--t2`, its first words ("A long conversation", "Last used 3 days ago") in `--warn`; 8 under the gauge |
| 5 | `ds-pk__acts` | 12 under: **Resume, then Compact and resume** in that order, whichever is primary (the mockup's order), each `ds-btn ds-btn--sm` (primary or default), Resume with `play`; then **New session** (`ds-pk__new`, `is-lead` when it starts a row) ghost small (`plus`, title "Start a fresh conversation in this pane. The old one stays and can be resumed from the session list") on the same row when it fits, else under. Never indigo (T10) |

- Busy: the pressed button shows the spinner in its icon's place and its echo ("Resuming…", "Compacting…", "Starting…"); the others go to 40% and are disabled until the answer; a failure puts the buttons back and shows the alert line (`ds-alert`, phase 3) in the card under the buttons with the server's words.
- Folds by the pane's height (D11): the card's host is a size container; `@container (max-height: 329px)` and `(max-height: 209px)`.
- The transcript behind: at 45% (`opacity: .45` on the log, no blur, no filter), with a fade: the log's last 48 above the card goes from transparent to the panel's ground (a mask on the log, not a layer over it). Not selectable, not scrollable, no pointer events. Peek (O7) lifts it to full and drops the card.
- Mini hooks (D9).

Fixture: `scripts/fixtures/parked-card.json` (W0): rows → models (every reason, chat, terminal, shell, no conversation, long by tokens, by age, by both, unknown model, no gauge). Android reads a copy (A2).

### 1.3 Icons

All in the set already (`play`, `eye`, `eye-off`, `plus`, `archive`, `message-square`, `terminal`, `chevron-right`, `arrow-left`, `layers`). Nobody edits `ICON_PATHS` in this phase.

### 1.4 New class names

`ds-gauge*`, `ds-pk*` (ds.css, W0); `shl-cr*` for the chooser dialog (shell.css, W1); `ds-pk-strip*` for the peek strip (ds.css, W0). Checked free of today's names. The old `.pk-*` and `.cr-*` rules in `src/webapp-html.js` go when their screens move (W1), except the Mini hooks (D9) which stay as bare class names with no rules.

## 2. Server and capabilities

**Built by the Web chat builder (S).** Backwards compatible both ways: every new route and field optional and named in CAPABILITIES; a client meeting a missing route (404 or 405) or capability says "This server does not support it" where it needs it and falls back to today's behaviour; `MIN_CLIENT` and Android's `MIN_SERVER` are not raised.

### 2.1 Capabilities (`src/client-version.js`, after `chat-rename-meta`, each with its comment)

- `parked-gauge`: parked rows carry `gauge` and `long`; `/api/ui-sessions/resumable` rows carry `model`, `modelName`, `window`, `compactAt`, `lastUsedAt`, `long`; `GET /api/panes/<id>`.
- `chat-autocompact-live`: `POST /api/ui-sessions/<id>/autocompact { window, live: true }` sends `/autocompact`; `context` carries `max`, `source`, `raisedFrom`.
- `claude-autocompact-settings`: `GET/POST /api/claude-autocompact` and the SSE event `claude-autocompact`.

The comment of `chat-autocompact` (436 to 441) is rewritten: the route without `live` stores the choice; nothing launches with it since phase 4.

### 2.2 The model, the window and the point of a conversation on disk (T2, D6)

- `src/claude-ui.js`: `estimateTranscriptTokens(file, size)` (291) becomes `transcriptStats(file, size)` → `{ tokens, model }` in the same single bounded tail read: `model` is `message.model` of the last main-thread assistant record that has `usage` (skip `"<synthetic>"` and empty); falls back to the last sidechain record's, then ''. `estimateTranscriptTokens` stays as a wrapper. If the tail read has no assistant record (a huge last tool result), `model` is '' (not a second read).
- `src/chat-models.js` gains:
  - `nameOf(modelId)` → "Opus 5.5" from the model list's `full` / `id`, else from the id itself (`claude-haiku-4-5-20251001` → "Haiku 4.5", `claude-fable-5-2` → "Fable 5.2"), else ''.
  - a learnt table `limits[full] = { buffer, autoMax, at }` kept in `chat-models.json`: after each `get_context_usage` answer (`refreshContext`, claude-ui 1386), `buffer` = the `autocompact_buffer` category's tokens; when `autocompactSource` is `model-default`, `autoMax` = `maxTokens` (or D7's result). Written only when a value changes.
  - `pointOf(full, saved)` → the auto-compact point: `W = saved is a number ? min(saved, windowOf(full)) : limits[full].autoMax`; `W − limits[full].buffer` when both are known, else 0.
- `sessionGauge(cwd, uuid, saved)` (claude-ui, exported) → `{ tokens, model, modelName, window, compactAt, lastUsedAt, ageHours }`: `window = windowOf(model)` (0 when unknown), `compactAt = pointOf(model, saved(model))` (0 when the window is unknown), `lastUsedAt` the transcript's mtime in ms. `saved` is 2.5's reader. `long = { tokens: tokens >= HEAVY_TOKENS, age: ageHours >= HEAVY_AGE_HOURS }`.

### 2.3 Launch without the flag (A2)

- `src/claude-ui.js` `create` (1516 to 1598): `autocompactArgs` is no longer pushed; `givenAutocompact` and the default are still read into `s.autocompact` for the meta field (older clients), and nothing else. `autocompactLaunched` (1955) is ''.
- `src/claude-terminals.js` 537: the `autocompactArgs(d.autocompact)` push goes.
- `src/panes.js` 124, 230: the record still carries `autocompact` (an older record stays readable), resume no longer hands it to `create` as a launch option.
- `CLAUDE_CODE_AUTO_COMPACT_WINDOW` is never set by Crundi (checked: no use in `src/`); a test holds it (6.1).

### 2.4 Live auto-compact per chat (T7, T9, D2, D4, D5)

`POST /api/ui-sessions/<id>/autocompact { window: 'auto' | 100000..1000000, live: true }` (`setAutocompact`, claude-ui 1444):

- Owner only: a collaborator's principal gets 403 "Only the owner can change this" (it writes the owner's Claude settings); `src/access-policy.js` 118 drops `autocompact` from the collaborator's list.
- Values: `auto` or a whole number 100000 to 1000000 (D13's sizes are what clients offer); sent as `/autocompact auto` or `/autocompact <n>` (the plain count; 2.8 shows `250`, `500k`, `1M` also work).
- `context.source === 'env'`: 409 with Claude Code's words "CLAUDE_CODE_AUTO_COMPACT_WINDOW is set and takes precedence. Unset it to change this setting."
- Idle: the server writes the command to the CLI as a user message marked internal (`s.internalCommand`), waits for its `result` (15 s), then `refreshContext`; answers `{ ok, autocompact, from: 'now', said: '<the result text>', context }`, emits `meta { context, autocompact }`.
- Working: kept as `s.pendingAutocompact` (the last pick wins), answered `{ ok, autocompact, from: 'turn-end' }`; sent when the state leaves working (the place `flushQueue` runs on the state change), then as idle. A chat that exits first drops it.
- Internal command (D5): its user record never becomes a user entry; its `result` never draws a result line nor counts toward the chat's cost line; one `notice` entry with `said` is emitted live and is rebuilt from history (the transcript's `<command-name>/autocompact</command-name>` and `<local-command-stdout>` records become that notice; a person's own `/autocompact` typed in the composer reads the same). `autoTitler.maybe`, `makeRecap` and the suggestion skip it.
- Without `live`: today's behaviour (stored, `from: 'next-start'`), D2.
- `context` (meta and snapshot) gains `max` (`maxTokens`), `source` (`autocompactSource`: `settings`, `model-default`, `env`, or what Claude Code says) and `raisedFrom` (Claude Code's internal `fromWindow` when present: it raised this conversation's window itself, 2.8). `compactAt` stays `max − buffer` (or D7's).

### 2.5 Claude Code's saved window per model (A3, D3, D12)

`src/claude-settings.js` (new):

- `configDir()` = `process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')`; the file `settings.json`.
- `readAutocompact()` → `{ all: 'auto' | n | null, models: { [full]: 'auto' | n } }` from `autoCompactWindow` and `modelSettings.*.autoCompactWindow`; cached by the file's mtime; a missing file is empty; invalid JSON → `{ error: 'Claude Code’s settings file is not valid JSON. Fix it on the server first.' }`.
- `savedFor(full)` → `models[full] ?? all ?? 'auto'`.
- `writeAutocompact(full, value)`: read, parse, set `modelSettings[full].autoCompactWindow = value` (`'auto'` written as the string, D3), leave every other key and key order as parsed, write with the file's own indent (detected; 2 when new) and its trailing newline, to a temp file in the same folder (mode 0600, the server's rule for every file it writes atomically, held by test-secrets-hardening) then `rename`; a symlinked file is written through its real path, so the link stays. Refuses when the file is not valid JSON (409, the words above) rather than overwrite it.
- Routes (owner only; 403 for a collaborator): `GET /api/claude-autocompact` → `{ ok, models: [{ id, full, name, window, value, from: 'model' | 'all' | 'none' }], env: n | null, sizes: [200000, …] }` for the plan's models of `GET /api/chat-models` (Fable first); `POST /api/claude-autocompact { model: <full>, value: 'auto' | n }` → the same answer, and an SSE `claude-autocompact` event. `env`: the server's own `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (then every row is unavailable with those words).
- The parked rows and the chooser's rows read `savedFor` (2.2). A write invalidates the weights cache's `compactAt` (2.6).

### 2.6 Where the card's data is served (T1, T2, D8, D10)

- **Parked rows** (`listParked`, panes.js 253, in every state broadcast's `terminals`): add `gauge: { tokens, model, modelName, window, compactAt, lastUsedAt }` and `long: { tokens, age }` from `sessionGauge` (a chat or a Claude terminal with a conversation; none for a shell). `weightOf` (266) caches the transcript part per `<id>|<sessionId>` as today; `compactAt` and `long.age` are worked out at listing time (cheap: the settings reader is mtime-cached), so a settings change shows without a re-read. `tokens` and `heavy` stay as they are (D10).
- **`GET /api/panes/<id>`** (new, beside the pane routes 6640; owner only as they are): `{ ok: true, pane: <the parked row, with icon> }`, or 404 `{ ok: false, error: 'This pane is not parked' }`.
- **`/api/ui-sessions/resumable`** rows (`listResumable`, claude-ui 389): add `model`, `modelName`, `window`, `compactAt`, `lastUsedAt`, `long` from the same tail read (no second read of a transcript).
- `/api/panes/<id>/preview` unchanged (200 messages, 400 kB).
- `/api/ui-sessions/preflight` unchanged (kept for older clients).

### 2.7 Tests the server part adds (6.1)

`test-parked-gauge.mjs`, `test-claude-settings.mjs`, `test-chat-autocompact-live.mjs`, `test-chat-launch.mjs` extended.

### 2.8 What Claude Code 2.1.347 does (measured on this server, 18 Dec)

Throwaway stream-json sessions on Haiku 5.5 in a temp folder; `~/.claude/settings.json` checked byte-identical (md5) after every case, its `modelSettings` removed after each command; transcripts and the folder removed.

1. **`/autocompact` over stream-json works**, sent as a user message: a local command, no model call (cost 0), one `result` with Claude Code's words, applied at once (`get_context_usage` read back):

| Sent | Reply | `maxTokens` / source after | Written |
| --- | --- | --- | --- |
| `/autocompact 300000` | "Auto-compact window for Haiku 5.5 set to 300k tokens" | 300000 / settings | `modelSettings["claude-haiku-5-5"].autoCompactWindow: 300000` |
| `/autocompact 250` | "… set to 250k tokens" | 250000 | 250000 |
| `/autocompact 500k` | "… set to 500k tokens" | 500000 | 500000 |
| `/autocompact 1M` | "… set to 1m tokens" | 1000000 | 1000000 |
| `/autocompact auto` | "… set to auto" | 1000000 / model-default | `"auto"` (the key stays) |
| `/autocompact` | "Auto-compact window for Haiku 5.5: auto (400k tokens)", and two lines on what Auto is | unchanged | nothing |

2. **A chat launched with the flag changes too**: launched `--autocompact 200000` (source settings, 200k), `/autocompact 300000` → 300k at once, saved. Launched `--autocompact auto`: the same. (The docs say the flag overrides every settings scope; on 2.1.347 the command still changes the running session.) Hence D13.
3. **The environment variable wins**: with `CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000` (source env) the command answers "CLAUDE_CODE_AUTO_COMPACT_WINDOW is set and takes precedence. Unset it to change this setting.", nothing changes, nothing is written. Crundi never sets it.
4. **Mid-turn**: sent 0.1 s into a 400-word reply (no tool calls), the turn's own result came 3.6 s later and the command's 0.09 s after it: Claude Code held it to the end of the turn. With tool calls a mid-turn message can be read into the turn (Crundi's own queue says "at the next tool call"), hence D4.
5. **Auto's point is unclear (D7)**: under Auto `get_context_usage` reports `maxTokens` 1000000, `rawMaxTokens` 1000000, `autocompactSource: 'model-default'`, `autocompact_buffer` 33000; the bare command says "auto (400k tokens)", and the binary has "Auto will now compact near {size} tokens instead of 1M". S settles it first.
6. `get_context_usage` also carries `model` (the resolved id, `claude-haiku-5-5`) before any turn.
7. **No session-only route** in the binary: "Raised this conversation's auto-compact window" is Claude Code raising a window by itself when what is left after a summary fills more than half of the compaction size (its internal `fromWindow` / `toWindow`); the "autocompact offer" (`tengu_autocompact_offer_*`) is an interactive dialog that saves to the user's settings and is not offered over stream-json. Per session there is only the launch flag, `--settings` and the environment variable.
8. **A restart in place** (measured before the owner's ruling, kept for the record): ending a session and starting it again with `--resume` and a new `--autocompact`: process gone 0.58 s, `initialize` answered 0.86 s and `get_context_usage` 0.91 s after the kill, `maxTokens` 400k → 200k, the conversation went on (it remembered its word), and the next turn read 39918 tokens from the cache and wrote 2910. Not built (A1).
9. **Checked by S (18 Dec, 2.1.347, Haiku 5.5, `~/.claude/settings.json` md5 identical after; about $1.30):**
   - **D7, Auto's point: near 367k**, not 967k. On this account Auto is a 400k window set by Claude Code's own experiment: `get_context_usage` answers `maxTokens` 1000000 / `model-default` before the first turn (with `autoWindowAhead: 400000`), and `maxTokens` 400000 / **`autocompactSource: 'experiment'`** (with `autoWindow: 400000`) from the first turn on. Grown by ~215k messages, Claude Code started an auto-compaction when the next message crossed 367k (400k − the 33k buffer); it failed there (`compact_result: failed`, `too_few_groups`: two huge messages cannot be split), and Claude Code then ran that conversation at the 1M model default (`model-default`, the "raised this conversation" case of item 7, with no field naming the old window) until it compacted for real at 996k (`compact_boundary`, `trigger: auto`, `pre_tokens` 996320, `post_tokens` 43617), after which it read 400k / `experiment` again. **Built:** Auto's window is `autoWindow`, else `autoWindowAhead`, of `get_context_usage` (no throwaway session needed); `limits[full].autoMax` learns it; the live `compactAt` uses it while the source is `model-default` before the first turn; `source` `experiment` counts as Auto on every client (the row says "Auto"). `raisedFrom` is filled only when Claude Code names the old window (`fromWindow` / `raisedFrom`); 2.1.347 does not, so it stays absent.
   - **A direct write to `settings.json` is not taken by a running chat**: written `modelSettings["claude-haiku-5-5"].autoCompactWindow: 300000` beside a live chat; `get_context_usage` right after, 2.5 s after and after another turn still said 400000 / `experiment`. And `/autocompact 250000` is kept in the session's memory: after the file was put back, the bare command still said "250k tokens (from settings)". So O6's closing line stands: "Saved in Claude Code's settings on the server. A running chat takes a change from its model menu at once"; a Settings change reaches a running chat only at its next start.
   - **The command over stream-json, live** (corrected after the owner's try, 18 Dec; measured again on 2.1.347 with Crundi's exact flags, `--replay-user-messages` included, both in a resumed chat right after `initialize` and idle): `command_lifecycle` queued and started, `system` `init`, then a `<synthetic>` **assistant** message whose top level carries `local_command_run: { command: 'autocompact', args }` and `local_command_source: '<local-command-stdout>…</local-command-stdout>'`, its text the same words as the stdout; then the replayed user record (`isReplay`, our uuid, content the `<command-name>` / `<command-args>` lines); then one `result` (`num_turns` 0, `duration_api_ms` 0, `result` the same words, cost unchanged); then `command_lifecycle` completed. The earlier note here (no replay, no system record) was wrong. Crundi takes the result as the command's answer and draws one notice; the synthetic assistant message of its own /autocompact is never drawn and never makes the chat working (it did, which drew the words twice and left every client at 'Working…'). `scripts/fake-claude.mjs` emits this sequence.

## 3. Screens and states

"Web" is the workbench; "Compact" is `/chat/<id>`; "Android" the app's pane, chat screen and bubble.

### 3.1 The parked pane (T1, T3, T4, T10; Patterns › Parked chat)

Today: web `buildCellEl` parked branch (`src/webapp-html.js` 8520 to 8541), `parkedWhy`, `headHtmlParked`, `mountParked`, `parkedChoicesHtml`, `resumePane` (8980 to 9081), CSS 756 to 837, actions `pane-resume`, `pane-peek`, `pane-unpeek` (18467 to 18469); Android `ParkedBody` (`ui/workbench/Launchers.kt` 253 to 318), `GhostLines` (320), `ParkedChatPreview`, `ParkedChatPeek`, `ParkedChatCopy` (`ui/chats/ParkedPreview.kt`), `PaneBodies.kt` 34 to 43, `TerminalPreview`.

Becomes, on every client:

- **Header**: unchanged from phase 2 (the chat's icon or `message-square` / `terminal`, title, the kind = why, the hollow dot, "…", Pin, Full screen, Close in two presses "Close this pane for good").
- **Body**: the transcript (a chat: the chat body fed the preview, as `mountParked` does; Android the `ChatEntryView` list) or the terminal's last screen (web xterm, Android `TerminalPreview`), at 45% with the fade (1.2); until it loads, or with no copy, the still `GhostLines` (no shimmer). The parked card (1.2) at the foot.
- **Resume** posts `/api/panes/<id>/resume { mode }` as today (`resume`, `compact`, `new`); the state push swaps the pane in place (`sameSlot`). The busy and failure states of 1.2.
- **Peek** (chat with a conversation; O7): the transcript at full, selectable and scrollable; the card gives way to the peek strip and the chat body's real composer (web: the parked mount's own composer with `peekFetch`, as today: any change resumes first, then goes; Android: `Composer` wired to `ChatSleep.wake(text)`); answering a card in the peeked transcript resumes the chat (Android's actions today) and, where the server keeps it pending, it is asked again there. Hide returns to the card.
- A drop on a parked pane is refused as today ("Resume this pane first, then drop it in"); while peeking the chat body takes it and resumes (web today).
- Text size applies to the transcript as today (`cellFont`, Android's `ChatTextSize`).
- Phone (390) and the phone strip: the chip has the hollow dot; when the parked pane is alone on screen it has no header row (phase 3's strip rule) and its chip carries "…" and Close.
- Nothing animates: the card, the gauge and the transcript are still; the only motion is a pressed button's spinner while a resume is under way.

### 3.2 The compact chat page and the Android chat screen and bubble (T1, D8, O4, O5)

- **Compact** (`app/vendor/crundi-chat-page.js` `loadMeta` 642, `note` 420, `goneFromHere` 1146; `src/chat-page.js`): when the chat is not among `/api/ui-sessions`, ask `GET /api/panes/<id>`: parked → the header (Back, picture, title with icon, the state line "project · Closed while idle"), the transcript from `/api/panes/<id>/preview` drawn by the chat body (as `mountParked`) at 45%, and the parked card at the foot; Peek, Resume, Compact and resume, New session as 3.1; after a resume, D8. 404 (or a server without `parked-gauge`): today's "Chat closed" note. The `exit` event of a chat that the server then lists as parked (put away from another device, or parked for idleness) shows the card in place; the page's own Put away keeps today's behaviour (the bubble goes, or "Put away" note).
- **Android chat screen and bubble** (`ui/chats/Chat.kt` `SleepingChat` 515 to 522, `chatHead` 652 to 655; `ChatSleep.kt`): the sleeping view becomes 3.1's body and card, the composer replaced by the card (O4); Peek shows the composer that wakes on send (`ChatSleep.wake`, all its failure words kept); the header's state words by O5 (`ChatSleep` keeps its logic; only the words of `chatHead` change).

### 3.3 The gauge and the context meter's tick (T3, T7)

- The parked card's gauge (1.1) from the row's `gauge`.
- The composer's context meter (`CrundiDS.ctx`, `DsContextMeter`) unchanged in look; its tick now follows the live point (the `context` of 2.4, after every `/autocompact`), and its title adds "raised by Claude Code from 200k" when `raisedFrom` is set. The phone sheet's Context row the same.

### 3.4 Resume chooser (T5; Components › Menu, Bottom sheet, Row)

Today: web `openSessionChooser`, `renderChatResume`, `renderHeavyChoice`, `closeChatResume`, `relTime` (`src/webapp-html.js` 7754 to 7846), the modal (2981 to 2989), CSS 494 to 559 (`.cr-*`, keeping `cr-busy` and `crSpin` which every launch button uses), actions `cr-new`, `chat-resume-cancel`, `cr-back`, `chat-resume-pick`, `cr-resume` (18643 to 18677); Android `SessionChooser.kt` (whole file) and its call in `WorkbenchRoute.kt` 81.

Becomes (web and Android alike):

- **Desktop**: a dialog (`ds-pop` surface, centred, 560 wide and at most the window less 32, at most 70vh, `role="dialog"`), title "Open Chat" / "Open Terminal" (`CR_MODE_LABEL`), description "A new conversation, or an earlier one from this project". **Phone**: a bottom sheet with the same parts (rows 56 high).
- First row **New session** (`plus` 14), "Start a fresh conversation" as its second line.
- Then a group label "Earlier in this project", and one `ds-row--2` per conversation (newest first, up to 30 as today): the chat's icon (or `message-square`) in the status slot; the name = the last chat title (Stage A); the second line mono where it is data: "1a2b3c4d · 3h ago · Opus 5.5", then " · Open elsewhere, opens a copy" in `--t2` when `inUse`; right: the context meter (O3) with its figure, or "142 KB" when tokens are unknown. Long (by 2.2's rule) shows by the meter's `--warn`; no "heavy" word.
- Keyboard: Up and Down move, Enter opens, Esc closes and gives focus back; opened by a pointer, the dialog holds focus with no ring (the menu rule).
- **The long step** (a chat mode, a long conversation; a terminal resumes at once as today, the CLI asks its own question): the dialog's body becomes: Back (`arrow-left` ghost small "Back to the list"), the title of the conversation 13/500, the full gauge (1.1, card form) against its model, the note (O2's words), then **Compact and resume** (primary) and **Resume** (default), in that order. "Open elsewhere, opens a copy" stays when `inUse`. These replace "Compact first (recommended)" and "Load the full conversation" (the same choices, the card's words).
- Loading: the rows' place shows the spinner and "Loading earlier conversations"; failed: "Could not load earlier conversations: <the reason>" with New session still offered (today); nothing earlier: no dialog, the launch goes at once (today).
- The pressed row's spinner (`cr-busy`), the launch-in-flight guard and the pending pane's id (`crPendingLid`) as today.
- Cancel: the dialog's Esc and its `x` head action; the sheet's scrim and drag.

### 3.5 Auto-compact controls (T7, T9; Chat panel › Model menu)

- **The model menu's fourth row** (web `claude-chat.js` Region C 3171 to 3357: `items.push` 3266, the sizes 3300 to 3307, `setAutocompact` 3349; Android `ComposerSheets.kt` 278 to 330, `ComposerWiring.kt`): value from `context`: "Auto" when `source` is `model-default`, else the size of `max` ("300k"); description **"Claude Code's setting for every Opus 5.5 chat"** (the model's name); while working "From the end of this turn". The sizes (Auto, D13's sizes not over the window; a current size not in the list is inserted in order, ticked); the submenu's closing line **"Applies now, and becomes Claude Code's setting for every Opus 5.5 chat and terminal"**; a size whose point is under the chat's tokens says "Compacts on the next message" as its description. A pick posts `live: true`; the answer's `said` is shown as a toast and the notice row arrives in the log (D5); a `turn-end` answer keeps the row's "From the end of this turn" until the meta event comes.
- Unavailable, the row stays, greyed, saying why: a collaborator "Only the owner can change this"; `source` env "Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW"; a server without `chat-autocompact-live`: today's row ("From the next start"), unchanged; without `chat-autocompact`: "This server does not support it".
- **Settings › Chats** (web `src/webapp-html.js` 17875 to 17962, Android `ui/operations/Settings.kt` Chats group): O6. A pick posts `/api/claude-autocompact` and saves at once (toast "Opus 5.5: auto-compact at 400k" / "Opus 5.5: auto-compact Auto"); refused words shown in the alert line. Unavailable: a server without `claude-autocompact-settings` keeps today's row as it is (on `/api/chat-defaults`); a collaborator "Only the owner can set this"; the environment variable "Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW"; a failed load "Could not load it" with Retry; an invalid settings file "Claude Code's settings file is not valid JSON. Fix it on the server first." The permission-mode row is unchanged.
- The compact page has the model menu (the same body, Region C) and no Settings.

### 3.6 Android (A1, A2)

| Screen | Today | Becomes | Part |
| --- | --- | --- | --- |
| Shared model and API | `api/model/Chats.kt` (`Pane` 205 to 212, `ResumableSession` 236, the chat's `context`), `api/ChatsApi.kt`, `api/ChatReducer.kt` | 2.4 to 2.6's fields and routes; `routeMissing()` → not supported | A1 (first) |
| Gauge | none (the context meter in `ui/ds/DsChat.kt` 287) | `ui/ds/DsGauge.kt` (1.1) | A2 (first) |
| Parked card | `ParkedBody` in `ui/workbench/Launchers.kt` 253 to 318 | moved to `ui/workbench/ParkedPane.kt`, built on `ui/ds/DsParked.kt` (1.2), 3.1 | A2 |
| Parked transcript | `ui/chats/ParkedPreview.kt` (blur, 72% veil) | 45% and the fade, Peek with the composer (O4, O7) | A2 |
| Chat screen and bubble asleep | `Chat.kt` `SleepingChat`, `chatHead`; `ChatSleep.kt` words | 3.2 | A2 |
| Pane body | `ui/workbench/PaneBodies.kt` 34 to 43 | calls `ParkedPane` | A2 |
| Chooser | `ui/workbench/SessionChooser.kt`, `WorkbenchRoute.kt` 81 | 3.4 (`DsPopover` dialog on a tablet, `DsBottomSheet` on a phone) | A1 |
| Model sheet row | `ComposerSheets.kt`, `ComposerWiring.kt` | 3.5 | A1 |
| Settings › Chats | `ui/operations/Settings.kt` | 3.5, O6 | A1 |

## 4. Every sessions feature of today, on every client, and its place

"W" workbench, "C" compact page, "A" Android (pane, chat screen, bubble). Each one is kept and built in this spec's look; a gap is closed where it says so. `docs/build/features-that-stay.md` gains the section "Sessions and parked chat (phase 4)".

| Feature (today) | W | C | A | Place |
| --- | --- | --- | --- | --- |
| A parked pane keeps its id, slot, title (and who named it), icon, mode, model, effort and PC, and comes back in place | ✓ | − | ✓ | server; 3.1 |
| Parked by idleness (Settings' auto-park minutes, only while nobody is at the project), by hand (Put away), by a restart; a scheduled message keeps a chat awake or wakes it | ✓ | Put away | ✓ | unchanged |
| The card over the parked pane with Resume | ✓ (blur gone, indigo button) | − ("Chat closed") | ✓ (blur, 72% veil) | 1.2, 3.1, 3.2: C gains it |
| Why and when it closed | why · when | − | pane: why in the header; body "Closed when Crundi restarted" or "Put away to resume later", no when | 1.2: one wording |
| What Resume does | ✓ | − | other words | 1.2 |
| Long warning with the tokens (two lengths by pane height) | ✓ (size only) | − | ✓ one line (size only) | gauge and note, O2, D11 |
| Compact and resume | long only | − | long only | always for a chat, primary when long |
| New session (the old conversation stays for the chooser) | ✓ (a quiet link) | − | ✓ (ghost and a line) | 1.2 |
| Busy echo (Resuming…, Compacting…, Starting…), the other buttons dead, the error | toast | − | ✓ | 1.2: the alert line |
| Peek: read without resuming; anything done resumes first | ✓ (with composer) | − | ✓ (a reply pill; answers resume) | O4, O7 |
| A parked terminal's last screen; a shell resumes fresh | ✓ | − | ✓ | 3.1 |
| Draft shown and kept while parked | ✓ (peek) | − | ✓ (composer) | 3.1, 3.2 |
| Send to an asleep chat wakes it, then sends; its failure words | peek | − | ✓ (chat screen, bubble) | O4: in Peek everywhere |
| Header: hollow dot, why as the kind; Close for good in two presses, Pin, Full screen, move | ✓ | − | ✓; chat screen "Asleep" / "Waking…" | O5 |
| A drop on a parked pane refused, "Resume this pane first, then drop it in" | ✓ | − | ✓ | unchanged |
| Parked chats in the jump list (after the live ones) with why | ✓ | − | ✓ | unchanged |
| Phone strip chip with the hollow dot; alone on screen, its "…" and Close | ✓ | − | ✓ | unchanged |
| Mini on a parked pane (stands on Resume, frets over a long one) | ✓ | − | ✓ | D9, until phase 5 |
| Text size on the parked transcript | ✓ | − | ✓ | unchanged |
| Every Claude launch asks: New session or an earlier conversation; none earlier: straight in | ✓ | n/a | ✓ | 3.4 |
| Chooser rows: icon, last title, id, age, tokens or KB, heavy mark, "open elsewhere — opens a copy" (forks) | ✓ | n/a | ✓ | 3.4 |
| Chooser's long step (chat mode, 100k): Compact first, Load the full conversation, Back | ✓ | n/a | ✓ | 3.4 (the card's words) |
| Terminal mode resumes at once (the CLI asks its own question) | ✓ | n/a | ✓ | unchanged |
| Chooser failed load; New session still offered | ✓ | n/a | ✓ | 3.4 |
| The pressed launch button's spinner; one launch at a time | ✓ | n/a | ✓ | unchanged |
| Model menu's Auto-compact row ("From the next start") | ✓ | ✓ | ✓ | 3.5: live |
| Settings › Chats "Auto-compact for new chats" | ✓ | n/a | ✓ | 3.5, O6 |
| Context meter with the auto-compact tick | ✓ | ✓ | ✓ | 3.3 |
| `/api/ui-sessions/preflight` (unused by today's clients) | − | − | defined, unused | kept |
| Cru's voice tools list and resume parked chats | server | | | unchanged |

## 5. Parts and file ownership

### 5.1 The parts

No two parts edit one region; a region not listed is not touched. `src/webapp-html.js` is one template literal: no bare newline in browser JS, even in comments.

| Part | Owner | Files and regions | Depends on | Done when |
| --- | --- | --- | --- | --- |
| **S** Server | Web chat builder | `src/claude-ui.js` (`transcriptStats` 285 to 320, `sessionGauge`, `listResumable` 389 to 420, `create`'s autocompact 1516 to 1598 and 1954, `refreshContext` 1386, `setAutocompact` 1444, the internal command and its history notice, `pendingAutocompact` on the state change), `src/claude-terminals.js` 537, `src/panes.js` (`listParked`, `weightOf`, resume 230), `src/chat-models.js` (`nameOf`, `limits`, `pointOf`), new `src/claude-settings.js`, `src/chat-defaults.js` (comments; `autocompactArgs` unused for launches), `src/webapp.js` (the pane routes 6640 to 6665 and `GET /api/panes/<id>`, resumable 6788 to 6801, the autocompact action 6982 to 6990, new `/api/claude-autocompact`, the `sessionWeight` hook 1405 to 1409), `src/access-policy.js` 118, `src/client-version.js`, tests of 6.1 marked S, 2.8 of this file | none | 2.1 to 2.6; 2.8 item 9 written first (D7 before the clients' Auto words) |
| **CP** Compact page and the model row | Web chat builder | `app/vendor/crundi-chat-page.js` (`loadMeta`, `note`, the `exit` event, a new parked view), `src/chat-page.js` (markup for the card's host), `app/vendor/claude-chat.js` Region C 3171 to 3357 only (3.5's row) | W0 (builders), S (shapes) | 3.2 compact, 3.5 row on both pages |
| **W0** Shared web pieces | Web shell builder | `app/vendor/crundi-ds.js` (`gauge`, `parkedModel`, `parkedCard`, the peek strip), `src/design-system/ds.css` (`ds-gauge*`, `ds-pk*`, `ds-pk-strip*`), `src/style-page.js` (the gauge and the card in every state at 1440 and 390), `scripts/fixtures/token-gauge.json`, `parked-card.json`, `scripts/test-design-system.mjs`, `scripts/test-parked-shared.mjs` (new) | none (builds against 2.6's row shape) | 1.1, 1.2 |
| **W1** Workbench parked pane, chooser, Settings | Web shell builder | `src/webapp-html.js` sections: CSS "Resume picker" 494 to 559 (keeping `cr-busy` and `crSpin`), the parked CSS 756 to 837; the modal HTML 2981 to 2989; JS "Choosing a conversation" 7754 to 7846; `buildCellEl`'s parked branch 8520 to 8541; `parkedWhy` to `resumePane` 8980 to 9081; the delegation's cases 18467 to 18469 and 18643 to 18677; "Settings › Chats (phase 3)" 17875 to 17962; `src/design-system/shell.css` (`shl-cr*`) | W0; S shapes | 3.1 web, 3.4 web, 3.5 Settings web |
| **A1** Android shared, chooser, model row, Settings | Android developer 1 (this server) | `api/model/Chats.kt`, `api/ChatsApi.kt`, `api/ChatReducer.kt` (first, one commit), then `ui/workbench/SessionChooser.kt`, `WorkbenchRoute.kt` 81 (the call), `WorkbenchController.kt` (the chooser's state only, around 258), `ui/chats/ComposerSheets.kt`, `ComposerWiring.kt`, `ui/operations/Settings.kt` (Chats group), their tests and pictures | S shapes; A2's `DsGauge.kt` for the long step | 3.4, 3.5 on Android |
| **A2** Android parked card, gauge, bubble | Android developer 2 (the owner's PC) | `ui/ds/DsGauge.kt` (first, one commit), `ui/ds/DsParked.kt`, new `ui/workbench/ParkedPane.kt` (`ParkedBody` and `GhostLines` moved out of `Launchers.kt` 253 to 327 in A2's first commit; nobody else edits `Launchers.kt`), `ui/workbench/PaneBodies.kt` 34 to 43, `ui/chats/ParkedPreview.kt`, `ui/chats/ChatSleep.kt` (words), `ui/chats/Chat.kt` only `SleepingChat` (508 to 522) and `chatHead` (652 to 655), the fixture copies under `android/app/src/test/resources/`, their tests and pictures | A1's model commit | 1.1, 1.2, 3.1, 3.2 on Android |
| **D** Docs | Web shell builder, after W1 | `docs/design-system.md` ("Decided in phase 4": section 0's answers, the as-built numbers), this file's as-built notes, `docs/build/features-that-stay.md` (what UAT finds) | all | |

### 5.2 Order

```
round 1   Web chat builder:  S (2.8 item 9 first, then 2.1 to 2.6)  ──►  CP
          Web shell builder: W0  ──►  W1
          Android dev 1:     A1 model and API commit  ──►  chooser, model row, Settings (long step's gauge last)
          Android dev 2:     A2 DsGauge commit  ──►  parked card, pane, chat screen, bubble
```

- **First to land**: S's route shapes are fixed by section 2 now, so everyone starts at once against them; W0's builders and fixtures before W1 and CP draw anything; A1's model commit and A2's `DsGauge.kt` commit before either uses the other's.
- What can start at once: S, W0, A1's model commit, A2's gauge.
- A2 works on the owner's PC in its own branch from the run's commit; its files are its alone. The PC folder is reset to the run's head between rounds (A16).
- Early look (CR, factory v37): as soon as the parked card shows on the workbench, the compact page and Android, `scripts/owner-try.sh up phase4` and `apk phase4`, and the notes go to the owner before the first UAT review.

House rules that bite here: probes against Claude Code in a temp folder only, `~/.claude/settings.json` checked byte-identical afterwards (a `/autocompact` test removes its write at once); tests never touch the real Claude settings (a temp `CLAUDE_CONFIG_DIR`, and `HOME` and `USERPROFILE` pointed at a temp folder); a dev Crundi with `--dev` on a free port in the range your step message gives you, 127.0.0.1, `DATA_DIR` in the run's notes, `TELEGRAM_BOT_TOKEN` and the Cloudflare variables unset (a dev Crundi started from a Crundi chat otherwise connects the live bot), stopped by PID; Gradle through `flock /tmp/crundi-build.lock`, one at a time, `df -h /` first (under 20 GB: clean and say so); every new class prefixed; flat icons only.

## 6. Tests

### 6.1 `npm run check` (Windows-safe: files read are normalised `\r\n` → `\n` before any comparison; temp folders passed as `HOME`, `USERPROFILE` and `CLAUDE_CONFIG_DIR`; nothing needs bubblewrap, what would is skipped without `bwrap`)

| Test | Part | It checks |
| --- | --- | --- |
| `scripts/test-parked-gauge.mjs` (new) | S | `transcriptStats` on fixture transcripts: the model of the last main-thread assistant record, `<synthetic>` skipped, sidechain fallback, a tail without one; `nameOf`; `pointOf` with a saved size, with Auto and a learnt `autoMax`, with nothing learnt (0); parked rows carry `gauge` and `long` (age from mtime: `utimes` sets it), `heavy` unchanged; a settings change moves `compactAt` without a transcript re-read; `GET /api/panes/<id>` 200 and 404; resumable rows' new fields |
| `scripts/test-claude-settings.mjs` (new) | S | read: per model, top-level, none, invalid JSON; write keeps every other key, the order, the indent (2 and 4 spaces, tabs) and the trailing newline, writes `"auto"`, is atomic (a temp file, then rename; no partial file left on a thrown write), creates the file with 0600 when missing (mode skipped on Windows); the routes: owner only, 403 for a collaborator, the SSE event, the `env` case |
| `scripts/test-chat-autocompact-live.mjs` (new) | S | with `scripts/fake-claude.mjs` taught `/autocompact` (it answers as 2.8 and changes its `maxTokens`): `live: true` while idle sends exactly `/autocompact 300000` (and `auto`), answers `from: 'now'` with `said`, emits `meta { context }`; while working answers `turn-end` and sends after the state change, the last pick only; no user entry, no result line, one notice live and from history; the auto-titler not called; collaborator 403; `env` 409; without `live`: `next-start` and nothing sent |
| `scripts/test-chat-launch.mjs` (extended) | S | no `--autocompact` on a new chat, a resumed one, Compact and resume, a Claude terminal, a pane brought back, with or without a stored default or per-chat value; `CLAUDE_CODE_AUTO_COMPACT_WINDOW` never in a spawned env set by Crundi |
| `scripts/test-chat-effort.mjs` (edited) | S | its autocompact case follows D2 |
| `scripts/test-client-version.mjs` | S | the three names |
| `scripts/test-parked-shared.mjs` (new) | W0 | `CrundiDS.gauge`'s cell maths and `CrundiDS.parkedModel` (in a `vm` context) against `token-gauge.json` and `parked-card.json`; the Android copies identical |
| `scripts/test-design-system.mjs` (extended) | W0 | the new classes (prefix, no hover outside `(hover: hover)`, no animation in `ds-gauge*` and `ds-pk*`) |
| `scripts/test-chat-page.mjs` (extended) | CP | the page's parked view: `GET /api/panes/<id>` used when the chat is not listed; "Chat closed" kept for a 404 |
| `scripts/test-webapp-parked.mjs` (new, source checks) | W1 | no `blur(` and no `--accent` fill in the parked and chooser CSS; the Mini hooks present (D9); `cr-busy` kept; no `setInterval` or `requestAnimationFrame` in the parked and chooser code |

### 6.2 Android (`testPlayDebugUnitTest`, through the lock, `--no-daemon`, the run's build folder)

- A1: `ChatsApiTest` (the new routes; 404 / 405 → not supported), `SessionChooserTest` (rows, the meter, open elsewhere, the long step's words and order, failed load, Back), `ModelSheetAutocompactTest` (value from `context.source` / `max`, the words, "From the end of this turn", unavailable cases, an older server's row), `SettingsChatsTest` (the per-model list, values, unavailable cases, an older server keeps today's row).
- A2: `DsGaugeTest` and `ParkedCardModelTest` (the two shared fixtures), `ParkedPaneTest` (primary by length, three actions, terminal and shell, busy echo, alert line, folds at 330 and 210, Peek with the composer, Hide), `ChatSleepTest` (wake from Peek, the words of O5), `AtRestTest` extended: a parked pane, the chat screen asleep and the chooser run no animation.
- Pictures (`exportScreens` to `$SHARED/screens/android/`, phone and tablet), the changed screens only: `p4-parked` (long, short, terminal, shell), `p4-parked-short` (folds), `p4-parked-peek`, `p4-parked-busy`, `p4-chat-asleep`, `p4-bubble-asleep`, `p4-chooser`, `p4-chooser-long`, `p4-model-autocompact`, `p4-settings-autocompact`.

### 6.3 Browser checks (a dev Crundi and Chrome; not in `npm run check`)

`scripts/ui-self-check.mjs` gains a parked set at 1440, 1024, 641, 640, 390 and 360: the card at the foot, the gauge's 40 cells and two ticks at their shares (±1 px), the transcript's opacity .45 and no `filter`; folds at pane heights 329/330 and 209/210; the chooser by keyboard (Up, Down, Enter, Esc, focus back); nothing animates 2 s after a parked pane is drawn (`document.getAnimations()` empty). Pictures to `$SHARED/screens/web/` and `$SHARED/screens/chat-page/`, the names of 6.2.

## 7. Done-when checks

### 7.1 Per part

| Part | Done when |
| --- | --- |
| S | its tests; 2.8 item 9 written (D7, the settings-file pickup, the history notice) |
| CP | the compact page shows the parked card for a parked chat and after a put-away elsewhere; resume to the same and to a new id; the model row live on both pages |
| W0 | its tests; `/dev/style` shows the gauge (known, unknown, over the window, two ticks) and the card (each state and fold) at 1440 and 390 |
| W1 | 3.1, 3.4 and 3.5 (Settings) on the workbench at desktop and phone width; the indigo Resume and the blur gone (T10) |
| A1, A2 | their tests and pictures, matching the web picture by picture |

### 7.2 For every part

- **The same on the web, the compact page and Android**, side by side at desktop (1440, and a 641 dp tablet) and phone (390): the parked card (chat long and short, terminal, shell), Peek, the chooser and its long step, the model menu's row, Settings' per-model list; every difference is a finding (section 4 row by row).
- **Nothing drawn while idle** (held in review): the card, the gauge, the chooser and the rows are still. What moves, and when it stops:

| Thing | Moves | Stops |
| --- | --- | --- |
| A pressed button's spinner (Resuming…, Compacting…, Starting…, the chooser's `cr-busy`) | the spinner loop | at the answer |
| The chooser's loading spinner | the spinner loop | when the list comes |
| Dialog, menu and sheet | 180 ms in, 120 ms out | at their end |
| "When" words ("3 hours ago") | never: worked out when drawn | |

  Removed: the parked veil's radial gradient, Android's `blur(6.dp)` and 72% veil, the parked Resume's glow.
- `npm run check` and the Android unit tests pass; the Windows rules of 6.1 read in each test.
- UAT green with nothing open, then the owner's try.

## 8. What's new

Genuinely new things a person sees (steps in `app/vendor/whatsnew/next/`, as earlier phases; the version folder is the owner's): the parked card with the token gauge against the chat's own model and the auto-compact tick; Compact and resume offered on every parked chat, first when it is long; the parked card on the compact chat page; the model menu's Auto-compact applying at once (Claude Code's setting for that model); Settings › Chats showing and setting Claude Code's auto-compact window per model. Not steps: the chooser's restyle, the new words, the indigo button and blur gone.
