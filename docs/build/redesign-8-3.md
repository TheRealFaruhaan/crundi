# Build spec: Redesign phase 8, delivery 3 (Cru, the kid screen, the PC lock, widgets)

Base: the run's branch at `a540dcb6`; the web and the PC client were read at `498a0657`, before deliveries 1 and 2 have joined. The rules of `redesign-8.md` (Part A, and sections 11 and 12.1 of Part B) hold here and are not repeated. **W** is `src/webapp-html.js`, **DSJ** `app/vendor/crundi-ds.js`, **V** `app/vendor/`, **CV** `app/vendor/crundi-voice.js`, **CK** `app/vendor/crundi-kid.js`, **WG** `app/vendor/crundi-widgets.js`, **NW** `app/vendor/crundi-native-widgets.js`, **CSS** `src/design-system/`, **DS** `docs/design-system.md`, **R5**, **R6**, **R7c** `docs/build/redesign-5.md`, `-6.md`, `-7c.md`. Sizes and colours are in DS and never repeated.

Native places are named by file and function, not by line; deliveries 1 and 2 move many of them. Paths are under `native-v2/crates/`. Nothing was built or run for this document.

**Pure logic is not specified here.** Cru's rings and forms and the native widgets' layout are being ported now by Android developer 2, as new files in `core/src/`, held by the web's own fixtures (`scripts/fixtures/`). They had not landed when this was written, so they are called "the ported module". The parts below draw what those files say and never write the sums again; once joined, the owner in section 2 keeps them.

## 0. Questions

### 0.1 For the owner

| # | Question | Recommendation, used below until he says otherwise |
| --- | --- | --- |
| **O5** | Card 237c806c says that after a message woke Cru she "stays open, as after a normal reply". The web closes her again 8 s after the last word when nobody answers and she was opened only for the message; docked, or once he speaks, types or presses anything in her, she stays | The web's rule, so every client is the same |

### 0.2 For the Director

**Director, 23 Dec.** (These numbers are this file's own; `redesign-8-gpu.md` has its D11 to D14.) **D11: all of it in this delivery, none in delivery 1.** Once the client says it is the PC app, the server hands it messages and stops counting them as unread, so the tag may never ship without the whole of 5.2 and 5.3; `presence` in delivery 1 does not need it. D12 to D15 as recommended. Android developer 2's modules land from delivery 1 on. **O5**: the web's rule is built, the owner was told.

| # | Question | Recommendation, used below until you say otherwise |
| --- | --- | --- |
| **D11** | **New finding, the main cause of card 237c806c.** The server sends a message for a closed Cru only to connections that say they are the PC app (`desktopSockets` in `src/webapp.js`, by `identifyClient`). The native client never says so: its User-Agent is `CrundiNative/0.1.0` and its `/ws` has no tag. So no message ever reaches it; it goes to the phone. It also makes Cru's turns from the PC say "an unknown device", and the version check never applies | Section 5.1: the client's own tag, a small change in `core/src/api.rs` and `tools/build.sh`, no server piece. **Do it in delivery 1, with `presence` (P2b)**: both tell the server who is there. It must then bring the plain queue of 5.3 with it, because a message the PC takes is no longer kept as unread. If P2b is too far on, it is the first thing in this delivery |
| **D12** | You asked for charts from gpui-component 0.10.0. Read in its source: `LineChart` and `BarChart` hold **one** series; no line can be dashed; no stacked or grouped bars, no stacked area, no label on a reference line | Its charts where they can say it all (single bar, area with several series, pie, single line); **one own plot** (`plot.rs`) on the scales, axis, grid and shapes of `gpui-base`, which it brings along, for the rest and for scatter. One tooltip and one legend, ours, for both. No new dependency |
| **D13** | A native widget's `camera`. The PC client has no camera access and no camera crate | A small page of ours in the lazy browser host, opened when he presses to start the camera and closed when he has the picture. No new dependency, the same on all three systems. The host allows the camera for that page only. The alternative, a crate such as `nokhwa`, means three system back ends to look after |
| **D14** | `redesign-8.md` 2.3 gives N both the renderer and the rename. The renderer is the largest part of this delivery (4,081 lines on the web), and P1 owns `operations/src/panels.rs` and `panels/view.rs` since delivery 1 | P1 takes frames, chips, Keep and the rename, plus the camera and captures; N the rest of the renderer. P1's GPU frames wait while he has the lock for this |
| **D15** | A web page of a complex widget is reloaded today whenever its data changes; what was typed or scrolled in it is lost (W7) | Post the data to the page as the web does. It stays inside `panels.rs`; if delivery 1's card 93a92872 already does it, nothing is left |

**Server pieces: none.** Every endpoint and event is there and named in `CAPABILITIES`: `voice-unread`, `cru-workings`, `voice-reply-media`, `voice-say-now`, `voice-kid`, `pc-lock`, `voice-ui-nav`, `widget-meta`, `widgets-native`. `MIN_SERVER` and `MIN_CLIENT` do not move. A card that seems to need the server is escalated, not worked around.

## 1. What is in it

| Item | Where |
| --- | --- |
| Card 1d6f7686, todo 802d261a (Cru and widgets, as phases 5 and 6) | 6, 8 |
| 237c806c a message while Cru is closed | 5.1 to 5.3 |
| 29bf4034 slow to wake | 5.4 |
| Kid screen on the tokens; the kid mode card in phase 7's frame; the PC lock screen | 7 |
| 8198f4ec, and b5b22548 todo 4d71baa9: the native widget renderer | 9 |
| ddbc35a8 todo bb995af4: widgets, not panels | 8.6 |

Not here: Cru's settings page, Tickers and triggers, setting the PIN, "PIN and PC lock" (74b8778a) and the Inbox: 4b. The launcher row "Widget" of the workbench's "+" is here.

## 2. Parts, files and owners

Three people, each with his own files, one build lock. A file not in your row: ask its owner in the handoff.

| Part | Owner | Files | Waits for |
| --- | --- | --- | --- |
| **P2f** Seams, waking, messages | P2 | `core/src/{api,live,voice,voiceio}.rs`, `core/src/lib.rs`; `tools/build.sh` (the version only, D11); `desktop/src/{cru,cru_screen,lib,ctx}.rs`, `desktop/src/wake/{mod,engine}.rs`; new `desktop/src/{cru_mic,cru_news}.rs`; the split of 3.2 | delivery 2 joined |
| **P2g** Cru's screen and forms | P2 | `desktop/src/{cru,cru_ui,cru_field,cru_blocks,cru_frame,cru_screen,cru_spot}.rs`, new `desktop/src/{cru_chat,cru_bar}.rs`; `shell/src/{views,slots,lib}.rs` (Cru's column, the mark); `desktop/src/{hotkeys,marks}.rs`; the ported rings and forms in `core`; `test/desktop/{cru,cruscreen,wake}.mjs`, new `test/desktop/crunews.mjs` | P2f |
| **P1e** Widget frames and the rename | P1 | `operations/src/panels.rs`, `operations/src/panels/view.rs`, new `operations/src/panels/{tab,chip,frame}.rs`; the words in `shell/src/registry.rs`, `shell/src/views.rs` (tab titles only) and `workbench/src/add_menu.rs`; `test/operations/panels.mjs` | delivery 2 joined; N5a for a native body |
| **P1f** Kid and lock | P1 | new `desktop/src/cru_kid_ui.rs`, `desktop/src/cru_kid.rs`, new `desktop/src/kid_card.rs`; `desktop/src/{pclock,kidlock,idle,passwords,tray}.rs` (the last two: words only); `operations/src/extras.rs` (the kid approvals' words); the Settings words of 7.4; `test/desktop/{kid,lock}.mjs` | P2f; N5a for `w::pin_pad` |
| **P1g** Captures | P1 | `native-widgets/src/capture/**` (file, draw, camera, mic, upload); `browser-host/**`, `browser-link/**` and `webview/**` for the camera page only | N5b |
| **N5a** Renderer: base | N | new crate `native-widgets/` except `capture/`; the ported native layout in `core`, new `core/src/nw_{bind,format,names}.rs` (those that have not landed as ported modules); workspace `Cargo.toml`; `theme/**`; `widgets/**`; `app/src/gallery.rs` | delivery 2 joined |
| **N5b** Renderer: components and inputs | N | the same | N5a |
| **N6** Charts, diagrams, sound, downloads | N | the same | N5b |

Touched by nobody: `planning`, `chat` (except the one call of 8.3), `workspace`, the rest of `operations`. `desktop/src/cru.rs` is P2's alone, through the whole delivery.

**Why a crate of its own** for the renderer: only `operations`, the gallery and the harness need it, so N's everyday turn is `check -p crundi-native-widgets`, which rebuilds nothing of the others; `operations` and `desktop` are not touched while it grows. It depends on `core`, `theme`, `widgets` and gpui-component, never on `shell` or `operations`: what it needs of them comes in through the host of 3.4. `AREAS.md` gets its row.

## 3. Shared pieces, defined first

### 3.1 The microphone and the voice socket (`desktop/src/cru_mic.rs`; P2)

Today three things own a microphone (the wake worker, Cru, the training), and two sockets carry Cru's words. After P2f:

```rust
pub struct OpenMic { /* the running capture, its last 1.5 s of sound, its sample rate */ }
pub fn take_from_wake() -> Option<OpenMic>;      // the wake worker's own device, still running
pub fn give_back();                              // Cru closed: the wake worker goes on with it, or opens its own
pub fn listen(how: Listen, cx) -> VoiceSocket;   // Listen::{Mic, Keyboard}
```

One `VoiceSocket` at a time, `/api/voice/listen`, with the mic or `?keyboard=1`; it carries **everything** the server sends there: `ready`, words, `report`, `update`, `screen`, `game-command`, `kid`, `say`, `speaker`. `core/src/voice.rs` `parse` gets a kind for each; an unknown one is logged once and dropped. `cru_screen::start_events` and its second socket go.

A socket's read timeout is set for **both** plain and TLS streams (`Rustls` is left out in `cru_screen::start_events` today), so that a closed Cru lets go of it at once.

### 3.2 The kid screen leaves `cru_ui.rs` (P2, first commit of P2f)

`kid_view` and what only it uses move to a new `cru_kid_ui.rs` with one entry, `pub fn view(cx) -> AnyElement`, unchanged in look; the PIN pad's drawing goes with it. From then on it is P1's. The phases and the words stay in `cru.rs`; the kid screen reads them and calls `cru_kid`.

### 3.3 Cru's place in the window (`shell/src/slots.rs`; P2)

`shell::cru_column(cx, Option<CruColumn { width, min, max, view }>)`: the shell draws it as a column between the workbench and the browser drawer, with its splitter; `desktop` fills it. Floating stays a top overlay (`register_top_overlay`). The drawer's clamp counts Cru's column when it is there. `cru_anchor` gives the mark's rectangle, so she opens from it.

### 3.4 What draws a native widget (`native-widgets`; N)

```rust
pub trait Host: 'static {                      // made by operations: one per widget, not per copy
    fn doc(&self) -> Rc<Doc>;                  // view, chipView, state, storeDefaults, meta, icon, title
    fn data(&self, source: &str) -> Option<Rc<Value>>;
    fn store_set(&self, key: &str, v: Value, done: Done, cx: &mut App);
    fn act(&self, a: Action, cx: &mut App);    // prompt, open, tool, command, event, download, focus
    fn file(&self, path: &str) -> FileRef;     // /api/widgets/file
    fn upload(&self, f: Upload, cx: &mut App) -> UploadId;
}
pub struct Native;                             // an Entity: the runtime of one copy
impl Native {
    pub fn new(host: Rc<dyn Host>, place: Place, cx) -> Entity<Self>;      // Place::{Dock,Inline,Pop,Cell,Tab,Render}
    pub fn data_changed(&mut self, source: &str, cx);
    pub fn store_changed(&mut self, key: &str, cx);
    pub fn set_seen(&mut self, on: bool, cx);   // hidden: nothing ticks, plays on only what plays
}
pub fn chip_face(host: Rc<dyn Host>, cx) -> Entity<ChipFace>;
```

`Place` gives the surface (`--bg2`, `--bg1`, `--bg0`) and so what a card inside looks like. `operations` never looks into a view; the crate never makes a request itself.

### 3.5 Empty files P2f and N5a leave, so nobody waits

| File | Entry | Filled by |
| --- | --- | --- |
| `desktop/src/cru_kid_ui.rs` | `view(cx)` (moved, 3.2) | P1 |
| `desktop/src/kid_card.rs` | `register(cx)`: a card slot of the shell's side bar and its small form | P1 |
| `native-widgets/src/lib.rs` | 3.4 with a body that says "Not drawn yet" | N |
| `native-widgets/src/capture/mod.rs` | `field(kind, cx)`, `upload_row(id, cx)` | P1 |

## 4. The gaps, one by one

Found by reading the two side by side. UAT walks this list.

### 4.1 Cru

| # | The web | The PC client today | Part |
| --- | --- | --- | --- |
| C1 | Floating from the left mark, over everything but the kid screen; docked beside the drawer from 1280 | One window under the old mark at the right, over half the shell; no docking | P2g |
| C2 | Two sizes: compact, and 580 × 760 with a live screen; Full view to 1000 | Fixed sizes of the old design | P2g |
| C3 | Header: mark, "Cru", the state with its colour; "…" (what she cost, Chat view, Cru's voice, Compact); Dock or Float; close | Wordmark, a menu of three rows, no cost, no dock | P2g |
| C4 | Docked, the 40 tab band is her header; no field; a chat with a small orb by the composer | none | P2g |
| C5 | Rings are the usage (session, week, model); still cells; no legend | Four arcs with a legend, 22 contours, cells that drift | P2g |
| C6 | The field moves only while she listens to sound, thinks or speaks | `next_frame` is always asked for while she is open: it draws every frame when idle and asleep | P2g |
| C7 | A bar: Attach at the left, the mic in the middle, Keyboard, Stop listening, Chat view | An old 64/112 mic with a hint under it | P2g |
| C8 | Hold the mic to talk, slide away to cancel | Only the push to talk key | P2g |
| C9 | Heard words in quotes, live, then hers; "Ready" in keyboard mode | Words with no quotes; "Listening" in keyboard mode | P2g |
| C10 | Workings: a running step under the words, then "3 steps" that opens; Details folds | Not asked for (`voice-step`, `workings` ignored) | P2g |
| C11 | Chat view: days, times, Markdown, media, cards, files, Resend, workings; older ones on scroll | Plain text, US dates, a list that is not virtualised, "Older" button only | P2g |
| C12 | What is typed is kept as a draft, per form, over a close and a restart | Lost | P2g |
| C13 | An answer always ends: held for at most 8 s, a lost one says so with Resend | A turn can hang at "Thinking" | P2f |
| C14 | A message while closed opens her, once | 5 | P2f |
| C15 | Unread on the mark from `voice-unread`; read only once shown or said | Asked for once at the start; opening marks all as read, also those never shown | P2f |
| C16 | `screenCloseSeconds` closes a screen she no longer talks about | Setting read, never used | P2g |
| C17 | Where Cru was spoken to from: "PC app", "Phone", "Web" | Words of the old design; this PC is "an unknown device" (D11) | P2g |
| C18 | Cru opening the Widgets tab works (`voice-ui-nav`) | `cru::ui_go` passes `widgets` on, the tab here is `panels`: a page with nothing on it | P2f |
| C19 | The spotlight is still: a ring placed again when things move | The same; keep. Only its colours and words | P2g |
| C20 | Esc: floating closes and gives the focus back to the mark; docked goes to the workbench. The splitter by keys | Esc closes; no docked form | P2g |
| C21 | Words name "Settings, Voice assistant" nowhere | `cru.rs` says it in two places | P2g |
| C22 | Under reduced motion the field is still | It moves | P2g |

### 4.2 Kid and lock

| # | The web | The PC client today | Part |
| --- | --- | --- | --- |
| K1 | Mark 44 and "Cru" bold 24 on the kid screen; the grown-ups' lock at the right | The old wordmark | P1f |
| K2 | The field moves while listening, thinking, speaking; dots only while thinking | Everything always | P1f |
| K3 | PIN pad with the system's keys, Back, 0, OK, 60 s | Its own old look | P1f |
| K4 | Break scene, "Wait for me!", Talk to Cru | Old look, or missing words | P1f |
| K5 | **The kid mode card** on a grown-up's screen: how long, what the child does, what it asks, Pause, Add 15 min, End; folded to a pill | **None at all** | P1f |
| K6 | Lock screen of R7c 2.3: clock 24 h, one line, keypad, no movement | Glows, a badge, a shake, clock by the system's locale | P1f |
| K7 | "The PC lock needs your PIN: set it in Settings, PIN and PC lock" | "Settings, Voice assistant…" in `pclock.rs`, `passwords.rs`, `tray.rs`, `cru_kid.rs` | P1f |

### 4.3 Widgets

| # | The web | The PC client today | Part |
| --- | --- | --- | --- |
| W1 | Native widgets drawn by the host | Never reads `kind: "native"`: shows the page that says "needs a newer version of Crundi" | N5a |
| W2 | "Widget" everywhere | "Panel" everywhere | P1e |
| W3 | One head for every card frame: icon, title, meta, "…", close | Capitals, tags ("GLOBAL", "APPROVE"), slot `<select>`s, six buttons | P1e |
| W4 | Meta beside the title | Never read | P1e |
| W5 | Move to in the "…" menu | Two selects | P1e |
| W6 | Keep and Kept, a star | Pin and Pinned | P1e |
| W7 | New data is posted to the page | The page is loaded again after 300 ms (D15) | P1e |
| W8 | A chip has a dot of the widget's tone; a widget with its own face shows that | Label and value only | P1e, N5a |
| W9 | A chip opens at the chip, with "All widgets" and the pictures of the last check | A box at the right with a dark layer behind it | P1e |
| W10 | Chips fold into "Widgets n" when the bar is short, and a folded one runs no frame | Cut off | P1e |
| W11 | The tab: "In the top bar" first, a dot per row, one word at the right; a bar that folds | Two groups by project and global, no dots | P1e |
| W12 | Loading shows nothing; failed has Retry; "did not start" after 8 s with Retry | Spinner; no Retry; waits for ever | P1e |
| W13 | Dock beside the chat from 900 | Always above it | P1e |
| W14 | Inline: Open as a pane, and a line in its place while it is there | "Open in the Panels tab" only | P1e |
| W15 | Mute sounds of a native widget, in its "…" and the tab's bar | none | P1e, N6 |
| W16 | Approval words, "Not now" | Older words in capitals | P1e |
| W17 | "20 Dec, 14:02" | `20/12/2026, 14:02:31` | P1e |
| W18 | The pane chooser: newest first, its place, "approve", an open one greyed; its own empty and not loaded words | A plain list; keep `panel:widget:<n>` and the automatic one | P1e |
| W19 | Delete asks: "Delete “Build status”?" "Its source files go too. This cannot be undone." | Other words | P1e |

## 5. Waking Cru, and messages while she is closed (P2f)

### 5.1 The client says what it is (D11)

- `core/src/api.rs`: every request carries `X-Crundi-Client: desktop/<version>`; `/ws` and `/api/voice/listen` also `&client=desktop/<version>` in the address (`parseClientTag` in `src/client-version.js` reads both). The User-Agent stays.
- **The trap**: `refusalFor` turns away a desktop client older than `MIN_CLIENT`. A development build calls itself 0.1.0 and would lock itself out. So `tools/build.sh` sets `CRUNDI_VERSION` from the root `package.json` when it is not given, and a build whose version starts with `0.` sends **no** tag. One function, `client_tag() -> Option<String>`, beside `lifecycle::version()`, with a test for both.
- A 426 answer is then possible for the first time: `conn.rs` shows the server's own words and Update, as the web app does. Check that the path is there; it is delivery 1's screen.

### 5.2 One message, once

`V`: `report`, `tell`, `canTell`, `whenQuiet`, `nextReport` in CV. `desktop/src/cru_news.rs`, pure but for its two outputs (`Open`, `Say`), so that it is tested without a window:

1. **In**: from `/ws` (`voice-report`, Cru closed) and from the voice socket (`report`, Cru open). Messages carry no id: each one that arrives is one message, in the order they arrive (what she said on the way comes as its own, first). The server sends to the voice screen **or** to the PC app, never both, so a message is doubled only by a second listener of ours: hence one socket (3.1).
2. **Wait** while he speaks, she thinks or speaks, a held answer is under way, or a video plays. Then the next one, one at a time.
3. **Closed**: she opens in her own form (docked stays docked; if the shell is locked, floating) with `reportOnly`. The window is brought to the front **only** when the message `needsOwner`; otherwise she opens in the window as it is, and a hidden window stays hidden and she still speaks.
4. **Said** when her voice is on, he did not last type and she is not in keyboard mode (`speaks(…, 'unprompted')`); else shown only. It is a turn in the history already: the chat view must not hold it twice once history loads, and nothing in the history is ever said again by opening her.
5. **Read**: a message the PC took is not counted as unread by the server (`cruDeliver`); one that nobody took is. `POST /api/voice/seen` goes out only when the chat view is on show (`markSeen`), never by opening her in voice.
6. **After**: opened only for the message, floating, nobody answered: closes 8 s after the last word (O5). She listens during those 8 s, as on the web. Anything he does in her makes it an ordinary opening.
7. **Kid mode**: the server sends none, it keeps them as unread. **PC lock**: she floats over it and speaks; history, files and the chat view are hidden, and `locked` is sent with each turn as it is.

The mark's count follows `voice-unread` on the event stream (C15), never a timer.

### 5.3 What made it fail, all to be fixed together

1. Not known as the PC app (5.1): nothing arrives.
2. Over https the old events socket outlives Cru (3.1). The server then believes a voice screen is open and sends the message there.
3. That socket's thread passes on `screen`, `game-command`, `kid` and `say` only, and `voice::parse` drops `report`: a message is lost even while Cru is open.
4. `cru::report` opens and speaks in one breath: over his words, over her own, and with her voice off.
5. `cru::open` marks everything as read at once, also what the chat view never showed.

Once 5.1 is in, a message that this client takes no longer counts as unread, so 2 to 4 must be in the same delivery: until then a message taken and dropped would show nowhere but in the history and on the phone. **If D11 goes into delivery 1, the parts of 3 and 4 that open her and queue the message go with it** (`voice::parse` passing on `report`, and the queue in its plainest form).

### 5.4 Slow to wake: where the time goes

Read, not measured. From "Hey Cru" to listening, today, one after the other:

| Step | What waits | What to do |
| --- | --- | --- |
| 1 | The phrase's end, then the check of his voice, both in the wake worker | Keep: both are what makes it safe |
| 2 | The worker closes the microphone; Cru opens it again cold | The device is handed over running, with the last 1.5 s (3.1), so words said right after "Hey Cru" are not lost |
| 3 | `kit::raise`, then `open()`; on Windows and Wayland the raise can take long | Draw first, raise beside it. Listening never waits for the window |
| 4 | **Listening starts only after `GET /api/voice/settings` has answered** | Start with the settings last known (kept from sign-in, refreshed by `voice-settings`), ask beside, and apply a change when it comes |
| 5 | `fresh_access`, then a new TCP, TLS and websocket | The token refreshed ahead (it is known when it ends), never in this road; one TLS config for all sockets, so that a second connection resumes the first one's session (`tungstenite::client_tls` in `core/src/live.rs` makes a new one each time) |
| 6 | The server opens Deepgram, then `ready` | `POST /api/voice/warm` at the trigger, not after the settings. Sound taken meanwhile is sent once `ready` is there |
| 7 | Six more requests at once (seen, history, services, screen, unread, warm) and a second socket | Only the socket and `warm` first; the rest after `ready` or 1 s, whichever comes first. The second socket is gone |
| 8 | The speaker is opened cold at the first tone | Opened at the trigger and kept while Cru is open. Closed after, so an idle client holds no audio device |

The mark, the push to talk key and an incoming message take the same road from step 3.

**To measure, before and after, on his PC** (the owner's rule O1: only because the fix needs it). `cru::mark_time(step)` writes one line per wake to the client's log: trigger, first picture with Cru on it, microphone running, `ready`, first word heard, first sound of the answer. Four ways: Hey Cru, the mark, push to talk, a message. Five of each, cold (first after a start) and warm. The handoff has the two tables. Not compared with Electron, no limit in any test; the card's todos that ask for these are ticked "by the owner's rule".

## 6. Cru's screen (P2g)

Web: CV (`markup`, `render`, `moving`, `drawField`, `layoutCells`, `drawRings`, `drawMenu`, `attach`, `setForm`, `renderChat`, `workingsHtml`), W (`cruFormNow`, `cruShowFrames`, `cruRefit`, `cruSetWidth`), CSS `cru.css`; the test page `scripts/cru-vm-page.mjs`. DS › Cru on the mark, Cru's three forms, Cru is the one place with full colour, Decided in phase 5. R5 sections 1 to 4.

### 6.1 Forms and room

- Which form, and the widths, come from the ported module (`cruForm`). What the shell hands it: window width, whether the drawer is open and how wide, the workbench's least width, locked, kid.
- **Docked** is a column at the window's right edge, as on the web: right of the drawer when the drawer is open at the right, right of the workbench when the drawer sits at the left (`d.left`) or is closed. If there is no room for both she floats, and goes back when there is; his choice is stored, not the form of the moment. `DRAWER_RESERVE` stays 420; the drawer's own least becomes the web's 480 with Cru beside it.
- **Stored in the client's local settings**: form, width, chat view or voice, keyboard or mic. Names as the web's keys.
- **Floating**: from the left mark, over dialogs and the PC lock. Opened by hovering the mark for 350 ms, by a click, the key, Hey Cru or a message. A hover that leaves for 700 ms closes her, unless anything in her was pressed. **Docked never opens or closes by a hover.**
- **Screen**: floating grows to 580 × 760; docked it takes the field's place, the words under it; Full view as today. `screenCloseSeconds` counts from her last word about it, one timer, only while a screen is there. `cru_frame` keeps its page while she is closed for as long as today.
- **Focus**: opened by hand, the composer in keyboard mode, else the panel; opened by a message, nowhere (he may be typing). Splitter: Left and Right by 16, Home back to 380.
- Window under 640 high or a small one: her least form, the words scroll, the bar never leaves.

### 6.2 What she draws, and when it stops

| Piece | Draws | Stops |
| --- | --- | --- |
| Rings | On new usage only, from the ported module, `path_cache`d | always still |
| Cells (services, chats, schedules) | On a change of their list. Hover through `.id`; press goes there | always still |
| Field | A `with_max_fps(30)` leaf of its own, while there is sound to show, she thinks, or she speaks | In the state "listening" with silence, after the level has fallen: the last picture stays. Idle, asleep, keyboard, chat view, window hidden or not on screen: **no frame is asked for** |
| Words | On new words | still |
| Running step | One small spinner by `w::spinner` | with the step |

One gate, `cru_field::moving(state) -> bool`, is the web's `moving`, and is the only place that asks for a frame. Tested by the still screens of 11.1.

The orb in a docked chat and by the composer is the same field with six contours. Under reduced motion (`cx.reduce_motion()`) it changes colour only.

### 6.3 Header, bar and words

- Header by form: R5 1.2, 1.3. Usage bars are **left out on the PC**: the top bar with its meters is always there (DS: only where they are not on screen). While she glows in chat view, the header carries the state.
- "…": what this conversation cost; Chat view (not docked); Cru's voice, a switch; Compact the conversation. Rows and words from `drawMenu`.
- Bar: Attach · Keyboard · **mic** · Stop listening (while listening) or Stop (while she speaks or thinks) · Chat view. No text under it.
- **Hold and slide** (C8): pressed 350 ms it listens while held: "Listening while held: let go to send, slide away to cancel". 80 px away: "Let go to cancel", in `--bad`. Let go sends 700 ms after the last sound. A short press is on or off as today. The push to talk key goes the same way; Esc cancels it. A pointer that leaves the window counts as sliding away; if the window loses focus while held, it is let go **and cancelled**.
- Words: heard "in quotes", `--t2`; hers `--t1`; the written detail under them in Markdown, by the chat's own. What waits has its cross, as today.
- **Drafts** (C12): `core/src/drafts.rs` of delivery 2 with the key `cru`. Files that were attached are kept only while the client runs.
- Also from `render` in CV: "Ask me anything, Sir." while nothing was said; "Queued, answered next: “…”"; Yes and No to a question ("Say yes or no", in keyboard mode "Type yes or no"); more than four lines of an answer: a button to the chat view; admin mode always in view while it is on; Stop listening greyed, not gone, while the mic sleeps; Send is Stop while a typed turn runs.
- **Take back**: Esc or the cross while she thinks puts the words back in the field, if nothing was done yet (`acted`), as today's notice says.

### 6.4 Chat view and docked chat (`cru_chat.rs`)

- A virtualised `list`, like the chat log's: day labels, time and where ("PC app · 14:02"), his at the right, hers with the mark; media through `chat`'s own media cards; files; blocks (`cru_blocks`); refs. Older ones when he scrolls up, with the place kept.
- Rows are built from the same Markdown and card leaves as the chat log (`crundi_chat`); none is copied.
- **Workings** (C10): `voice-step {requestId, i, tool, what}` adds a line to the running turn; the turn from the history carries `workings`. Running: the last step and a spinner. Done: "3 steps" folded; open, each with its icon, words and time; "Details" folds the long text of one. Capability `cru-workings`; without it nothing shows.
- Resend on a turn that was lost; the answer comes in its place.
- Speaking: her row's mark carries the glow; the rest is still.
- Shown here, the unread are marked read (5.2), only while the window itself is on show (`shownNow`).

### 6.5 The mark, and everybody who opens her

The mark (delivery 1) shows by itself: listening, thinking, speaking (glow, `with_max_fps`), muted, off, a count. While Cru is closed it is still, also with unread. A tap on it: closed → opens; floating → closes; docked → hides the column. `set_cru_mark` compares before it notifies.

The old `cru_mark` wordmark, `CruButton` at the right, `legend`, `arcs`, and the `cru_*` sizes of the old set in `theme` go at the end of P2g, once nothing uses them.

### 6.6 Checked by hand and by test in every form

Open, talk, type, hold, attach, drop a file, paste a picture, a workbench ref, a screen, a video with talk over it, a pop-up over Cru, a message, the PC lock over Cru, sign-out while open, server gone while listening ("Crundi is not answering", Try again).

## 7. The child's screen, the card, the lock (P1f)

### 7.1 Kid screen

Web: `KID_CSS` and `render` in CV; DS: "its own bright palette and cursor; it is outside this system". So:

- **Kept**: the palette (`kid_*` in `theme`), Comic Sans with its fallbacks, the background, the two colours per state, the big cursor, everything of 10.
- **New**: mark 44 and "Cru" bold 24; words big and in the middle; Talk to Cru and the way back from a game; "Wait for me!" when he talks while she speaks; sizes as `KID_CSS` has them.
- **Moves**: the field through `cru_field::moving`; the dots only while thinking; the break's face is still. Nothing else.
- **PIN pad**: `w::pin_pad`, one component in `widgets` (N draws it from CK's keypad in N5a), used here and on the lock; here with Back, 0, OK, "Grown-ups: enter the PIN to leave kid mode", closed after 60 s by one timer.
- **Break**: the face and "Break time! See you soon."; microphone and speaker off; ends when the grown-up ends it.

### 7.2 The kid mode card (`kid_card.rs`; new)

Web: CK `frames`, R7c 2.4, `kid.css`. Shown to the owner on this client while the child is on **another** device; never on the child's own, never to a collaborator.

- In the side bar above its foot; with the bar folded, the pill "Kid mode · 12 min".
- Rows and words as CK (`line`, `build`): "Kid mode is on"; "12 min, +15 added · Letters · paused"; "Asking you: …" with Open when something waits; Pause or Resume, Add 15 min, End kid mode (asks); one action at a time, the pressed one says so, a refusal in the card.
- `POST /api/voice/kid/pause {paused}`, `/time {minutes: 15}`, `/end {}`. State from `GET /api/voice/kid` and `voice-kid`.
- Folded or open is kept while the client runs. "12 min" changes once a minute, one timer for the next minute, only while the card is on screen.
- The approvals for games (`extras.rs`) take the same frame and stay where they are.

### 7.3 Lock screen (`pclock.rs`)

Web: CK `lock`, R7c 2.3. The clock 24 h, "Wednesday 23 December" under it, the keypad with chevron-left and check, "Say Hey Cru to talk to Cru" when Hey Cru is on. Wrong PIN: the words, no shake. Too many: until when, and the pad dead. The clock is written once a minute, by one timer for the next full minute. Glows, badge, wordmark and the animation go. Typing digits, Backspace and Enter work without a click; Tab stays inside.

**Visible lock** (nothing hidden, but nothing can be used): the strip with the lock, "Locked", the PIN field and Unlock.

### 7.4 Words

"Settings, PIN and PC lock" in the files of K7. The page itself is 4b; until then Settings opens at the section that has the PIN today.

**Changed on 24 Dec (the web's repair):** the kid card no longer floats. It and "A backup is due" stand in a place of their own between the tab bar and the page (shell.css `.shl-notices`), one line from 720 wide, no height when empty; Settings' Kid mode page has the same card with its buttons instead. A lost turn's Resend is the small button beside the words; Cru's voice being off is seen in her header (volume-x, 14, `t3`).

## 8. Widget frames, chips, the tab, and the name (P1e)

Web: WG (`mountCell`, `syncDock`, `inlineNode`, `cellMoreRows`, `metaFrom`, `mountChipFace`, `paintChips`, `openPop`, `paintPicker`, `renderTabList`, `tabActions`, `paintTabBar`, `grantNode`, `shotsNode`, `createView`), CSS `widgets.css`; `/dev/style#widgets`. DS › Widgets, Slot frames. R6 1.2 to 1.5, 3.4 to 3.14.

### 8.1 One frame (`panels/frame.rs`)

`head(w, place)` and `body(w, place)`; dock, inline and popover are the same card, the cell has the panel header of delivery 1, the tab its own bar. The body is a `Native` (3.4), a web page (as today, with the lifetimes of 93a92872), or one of the states:

| State | Shows |
| --- | --- |
| Loading | nothing; the frame keeps its last size |
| Wants more | the warn line in full, what it asks for, Approve, Not now; the widget under it goes on with what it may do |
| Failed | "This widget could not be loaded: …", Retry |
| Did not start | web pages only, 8 s after loading: the web's words, Retry |
| Server too old | `widgets-native` missing: the page the server sends says it; nothing of ours |
| Error of its own | the bad line with its text, over the body |

### 8.2 Menus and actions

"…" by place, in the web's order: Move to › (the slots, the current one ticked), Collapse or Expand (dock), Open as a pane (inline: also the button), Open in the Widgets tab, Keep, Mute sounds (native only, ticked when on), Refresh where the web has it; in a cell then the panel's own rows. All through `POST /api/widgets/user {project, id, patch}` (`slot`, `closed`, the lifecycle, whose stored words stay), and `/api/widgets/scope`, `/delete`, `/rollback`, `/grant` as today. After a move the frame appears in the new place and the menu closes; a refusal is a toast.

Delete is in the tab only, with W19's words.

### 8.3 Dock and inline

- **Dock**: above the messages, at most 45% of the panel; from 900 beside them, 400 wide and at most 42%, with a line at its left. Its own scroll. Several: one after the other, as the web. The title folds it. The pane gives its width; `chat` calls the same slot as today, now with the width (the one change in `chat/src/pane.rs`, by P2's leave).
- **Inline**: at most 460. While it is open as a pane its place holds "In a pane" and "Go to pane". A row scrolled away keeps its height and lets go of its page as today.

### 8.4 Chips

A dot of its tone (`toneOf`), label, value; or a native face from `chip_face`, 24 high in the same button; the `spark`. Fold: chips go into "Widgets n" from the last, by the room delivery 1's top bar gives; the folded ones run nothing. The popover hangs at the chip: the widget, its head with "All top bar widgets" (`chevron-left`), "…" and Close; the list step has every chip's widget as a row with its value or "approve", then All widgets, which goes to the tab. Opened from "Widgets n" it starts at that list. A complex widget's own face (`data-chip`) needs a web page in the bar: it is one of the five of 93a92872 and has the label as its fallback. No dark layer. Esc and a press outside close it, focus goes back to the chip.

A chip notifies only itself: the bar does not redraw for a value.

### 8.5 The Widgets tab and the chooser

- List 232: "In the top bar", then the rest; dot, title, one word (`whereWord`). Virtualised over 50. Its choice is kept.
- Bar 40: title, meta, then small buttons that fold into "…" from the right when it is narrow (`foldTabBar`): Move to, Keep, Make global (or Global; "global · from X" elsewhere), Mute sounds, Refresh, Checks, History, Close or Reopen, Delete (`tabActions`).
- Under it when there are any: the last check's pictures; a press opens one large.
- Empty and not loaded: `emptyNode`, `notLoadedNode` with their words.
- **Chooser** (in a new pane; `paintPicker`): newest first, each with its place at the right and "approve"; one already open as a pane is greyed. The PC's automatic choice stays as its first row. Keys stay `panel:widget:<n>` and `panel:widget:@<id>`.

### 8.6 The name

| Where | Today | Becomes |
| --- | --- | --- |
| `shell/src/registry.rs`, `views.rs` | tab "Panels", "Panels built by Claude" | "Widgets", "Widgets built by Claude" |
| `workbench/src/add_menu.rs` | "Panel", "Open a panel Claude built" | "Widget", "Open a widget Claude built" |
| `operations/src/panels.rs` `SLOT_LABEL` | "Panels tab only" | "Widgets tab only" |
| the same and `view.rs` | "Close panel", "No panels yet", "Open in the Panels tab", fallback "Panel" | the web's words with "widget"; fallback "Widget" |
| Pin, Pinned, Unpin of a widget | | Keep, Kept |
| Chat log, `cards.rs` | "panel" for a widget in a tool's words | "widget" (N4 did the Checks row; what is left is told to him) |
| Settings, the wording of 93a92872's two rows | "panel" where a widget is meant | "widget" |

**Stay as they are**: the tab's id `panels` (`registry`, `GLOBAL_TABS`, `TABS`, `COLLAB_HIDDEN_TABS`, the test driver's `props`), pane keys `panel:…`, stored choices, API paths, file and module names, and "panel" for a workbench panel. **C18**: `desktop/src/cru.rs` `ui_go` and `ui_where` map `widgets` ↔ `panels` at the door, in one function, with a test over the server's list `UI_TABS` (`src/voice/ui-nav.js`): each one is a tab here or is answered "not in this app".

A test reads every string literal of the client for "panel" beside a list of allowed ones, as `scripts/test-widget-words.mjs` does on the web.

## 9. The native widget renderer (N5a, N5b, N6; captures P1g)

Web: NW, CSS `widget-native.css`, `/dev/style#native-widgets`; the phone's `ui/widgets/native/Native*.kt`, which already solved most questions of a client without a page. DS › Native widgets: the components (every component, option, width class, density and rule is there). R6 4.1 to 4.13. Schema: `src/widget-runtime/native-schema.json`; the server has linted every view, so the client draws what is there, says nothing about what it does not know, and draws an unknown component as nothing with one line in the log.

### 9.1 Files

| File | Holds |
| --- | --- |
| `lib.rs`, `runtime.rs` | 3.4; state, store, which source feeds what |
| `core/src/nw_bind.rs`, `nw_format.rs`, `nw_names.rs` | paths, conditions, templates, formats, safe file names; fixtures `bind`, `formats`, `safe-names` (if not landed already) |
| `layout.rs` | the ported layout module turned into elements |
| `content.rs`, `list.rs`, `table.rs`, `calendar.rs` | content |
| `inputs.rs`, `form.rs` | inputs, checks, saving |
| `chart/{mod,plot,tip,legend,spark,heatmap}.rs` | 9.5 |
| `graph.rs`, `svg.rs` | 9.6 |
| `sound.rs`, `actions.rs`, `download.rs` | 9.7, 9.8 |
| `capture/` | 9.9 (P1) |
| `chip.rs` | 9.10 |

### 9.2 Data, and what is drawn again

- Parsing a view, reading paths and working out charts happens off the frame, once per change: a source's new value marks the components bound to it (`tracker` in NW), and only those are built again. Each component that is bound is an `Entity` or a cached leaf; the root is not notified for a value.
- The same value again changes nothing: compared before `notify`. Test: `rendered("nw:…")` moves for the bound one only.
- `each` over a list keeps its rows by `key`. A widget is as high as its content (no scroll inside it), at most the 500 rows the schema allows; rows outside the visible part of the tab or the cell are not built (`uniform_list` where all are one height).
- A value that is missing, null or empty: "–", never "null" or 0, for display only: in an action's payload it is null, in text it is empty (DS, Decided in phase 6). A component with no data: its `empty` words.
- `when` hides without room; its triggers for sounds are 9.7.
- Local state (`state`) belongs to one copy; the store to all copies.

### 9.3 Layout

- Width classes go by the container, so a component is told its width by its parent during layout, not by the window. Measured once, compared, and only a change of class builds again: **never** `notify` from a paint that depends on the notified size (loop).
- `row` wraps as flex; `stackBelow`, `split`, spans and "columns by width" come from the ported module. Tabs become segments by the module's rule.
- Section, accordion and the dock's fold: 120 ms once, none under reduced motion.
- A sideways scroll for tables and the graph only. The wheel up and down goes on to the page behind.

### 9.4 Inputs

All from the shared set (`w::text_box`, `segmented`, `select`, `switch`, `slider`, `stepper`, delivery 1's date picker). To be added to the shared set, once: `toggle_pill`, `rating`, `swatches`, `slider` with ticks, if they are not there.

- Every one bound to the store by default, or to `state`. **Saving** (`save` in NW): 800 ms after the last key, at once on blur, Enter and when it goes; the last value wins. "Saving…" only after 400 ms, then "Saved" for 3 s; failed: the words and Retry, the value stays.
- What comes from another copy or device replaces the value, except in the field he is in.
- `check` and `form`: every field, first bad one gets the focus and is brought into view; the web's words. Reset after success when asked.
- A button's `busy` lasts until its last action ended. A second press while busy does nothing. Keyboard: Tab through all, Enter and Space, arrows in choice, tabs, slider, rating, calendar.

### 9.5 Charts

By D12:

| Kind | Drawn by |
| --- | --- |
| bar: one series, upright | gpui-component `BarChart` |
| line: one series, no reference line, no last point | `LineChart` |
| area: one or more, not stacked | `AreaChart` |
| pie | `PieChart` (`inner_radius_ratio` 0.6, `pad_angle`), the total drawn over it by us |
| bars in groups or stacked; lines of several series (dashes), with a last point or a reference line; stacked area; scatter | `chart/plot.rs`, on `gpui_base::plot` (`scale`, `axis`, `grid`, `shape::{line, area, bar, stack}`) |
| horizontal bars (rank look) | plain elements, as the web's `drawHBars` |
| spark, heatmap | small canvases of ours |

- **Always**: `.appear(false)`; `y_domain` and `y_tick_count` from `niceTicks` (`chart-ticks.json`), so both kinds have the web's lines; colours only `T::series(i)`, `T::LINE…`, `T::T3`: nothing from the library's theme. A test in the gallery sets the library's own chart colours to pure magenta and finds none in the picture.
- **Tooltip, crosshair, legend**: ours for both kinds, `tip.rs`; the library's `tooltip_content` hands over the index and nothing else. If that shows the library's own box or line in any state, that kind moves to `plot.rs`: one look counts for more than using the library.
- **Hit areas of scatter** (the web's `pick`: the nearest point) **and of the graph** (cards and edges) are ours. The mouse moving over a chart redraws the tip's leaf and the crosshair, never the lines; `path_cache`.
- Ninth and later series fold into "Other". Labels thin out by the web's rule. (A chart's click runs nothing: no client has it, nor the schema. 24 Dec.)
- Checked against the web's pictures at three widths with the component fixtures.

### 9.6 `svg` and `graph`

- **svg**: the server's cleaned elements written as a string with our colours in place of the names and drawn by GPUI's own full-colour SVG (resvg), at the pixel size it is shown. Kept while nothing changes. Text needs Geist: hand resvg the two fonts of delivery 1; if GPUI gives no way to do so, texts are drawn over the picture by us. Found out first thing in N6, not at the end.
- **graph**: positions from the ported layout (`graph-layout.json`); cards are elements, edges one canvas. Wider than its room: scrolls sideways. A node with an action is a button.

### 9.7 Actions and sound

- `runActions` in NW, in order, stopping at the first that fails: prompt (with the captures), link, set, toggle, save, copy, sort, filter, emit, run, download, sound, speak. A failure says what was done before it ("Saved and ran note, but could not tell the chat: …"). What needs a grant and has none: the server's refusal under the button.
- `link` goes through the same check as a link in a chat: http and https, in the person's browser or the drawer by his setting.
- **Sound**: `rodio` through `voiceio`'s speaker, opened when needed and closed after; at most 10 s. The built-in ones are the notes of `SOUNDS` in NW (pitch, start, length, wave), made here the same way; no files. A widget's own file comes from `/api/widgets/file`, an https address is fetched **without** our sign-in. A sound on a condition plays when it **becomes** true on new data, never at the first values, once for all copies (`whenTriggers`: by the sources' revisions). A new one stops the one before in that widget. Skipped (no sound device): told to Claude as `$sound-skipped`, as the web. Mute is per widget, kept on this device.
- `speak` uses Cru's voice through `POST /api/voice/speak`. The web falls back to the browser's own voice when that is not there; the PC has none, so it is skipped with its reason.

### 9.8 Tables, copies and downloads

`table`: sort by head, filter by state, row action, `limit`; numbers at the right; a table as CSV or JSON. `download` from a file, an address or the widget's own data; chart as SVG (written by us from the plot's own numbers) and PNG (that SVG through resvg). It asks where with `rfd` (`crundi_core::driver::take_pick()` in tests), writes beside and then renames, shows size and progress, then "Saved" with Open and Show in folder. Names by `safe-names.json`, on Windows too (`CON`, a trailing dot).

### 9.9 Captures (P1g)

| Field | How |
| --- | --- |
| `file` | `rfd`, drop on the field, paste; type and size checked before anything is read |
| `draw` | A canvas with strokes as paths; only the running stroke is drawn anew; Undo, Clear; PNG by resvg. Pen and mouse |
| `mic` | `voiceio::capture`; it shares the microphone with Cru the way the chat's recorder of delivery 2 does (one rule, P1c's). No microphone or refused: the words of `mediaRefusal`. Then a clip with play |
| `camera` | D13: a page of ours in the browser host with `getUserMedia`, in the field's box; shutter, still, Retake, Use; video to 60 s. Opened by a press only, closed after Use, Retake opens it again, and when the widget is hidden or goes. The host answers the camera question yes for that one address and that page's life, no for all others, as today. No camera, or refused by the system: `mediaRefusal`'s words ("No camera was found."; for a refusal the system's settings are named, not a browser's) |

Upload: `POST /api/widgets/upload` once, with a bar; failed: Retry with the same bytes while the client runs. The store keeps name, size and place. Shown again through `/api/widgets/file`.

### 9.10 Chip face

`chipView`, the components the schema allows there, 24 high, at most 200 wide, no inputs. Its data goes on while it is in the bar, stops when folded.

### 9.11 What may move, and when it stops

| What | While |
| --- | --- |
| `countdown` | it runs and is on screen: once a second through `w::elapsed`'s shared clock; at the end one last picture |
| `audio`, a playing clip | it plays and is on screen, four times a second; hidden it goes on with no picture |
| `mic`, `camera`, a stroke | it is in use |
| `busy`, uploads | the action runs, and it is on screen |
| fold, switch, chevron | 120 ms |
| "3 minutes ago" | when the words change: one timer for the next change, not every second |

Everything else is still. No chart, list or number appears with a movement. `set_seen(false)` when hidden, scrolled away, another tab, minimised.

### 9.12 The gallery

`app/src/gallery.rs` gets a page `native-widgets`: all 46 component fixtures at 360, 560 and 960, and the four examples in each of their places, from the same JSON files as the web's page. That is what the pictures of 11.2 come from; it needs no server.

### 9.13 What the host keeps, found in the reading of job I (24 Dec)

- saves of one key go one after the other, and an older echo never replaces a newer value not yet answered (else a quick second tick on a checklist can be lost);
- images and file downloads come from the widget's file address only, never this PC's own disk; no sign-in is sent to other addresses;
- `set_seen(false)` when hidden; progress, "where", Open and Show in folder of downloads are the host's.
- The crate's repairs are cloud job O, its missing parts job P (`redesign-8-cloud.md`). Mic, camera, the player behind `Do::Sound` and `Do::Speak` with mute per widget, and the widgets on the screens are this delivery's.

### 9.14 What job P needs from the real host (24 Dec)

`native-widgets/src/host.rs` is the contract; the gallery and the tests have a host in memory. The real one, one per widget and not per copy, in
`operations`, answers these too:

| Call | What the real host does |
| --- | --- |
| `play(Play { track, looped, told })` → `Rc<dyn Player>` | plays at once. One sound a widget: the one before is paused and told `Paused`, also when a `Do::Sound` starts. `Track::File` goes to `/api/widgets/file` with our sign-in, `Track::Web` to its https address **without** it. Tells `Length` once known (never for a stream), `Ended`, or `Failed(words)`, and lets go then |
| `Player`: `play`, `pause`, `seek`, `at` | `at` is asked four times a second while it plays and is in view: it answers from memory, with no request. Dropped: it stops and tells nothing more |
| `upload(Upload)`, `stop_upload(id)` | `progress` from 0 to 1, then `done` with what the server keeps (`{ ref, name, size, mime, at }`, or that in `file`) or why not. Stopped: the request is ended and neither is called. The bytes stay with the field, so Retry sends the same ones |
| `pick(Pick { many, endings, done })` | the system's own dialog, off the UI thread; `done` with an empty list when the person leaves it |
| `rev(source)` | the server's revision of the source, **already the new one when the copies are told of the value**. By it a `when` rule plays once for all copies of a widget. `None` only for a source without one: then the same rule within 2 s counts as the same change |
| `loaded()` | false until the widget's first values were handed to the copies, then true: what stood there at the start makes no sound. It stays true over a reconnect: what turned true meanwhile sounds once, as on the web |

- Order at an event: take the new values and revisions, then tell the copies. The other way round, one change sounds once per copy, or not at all.
- The trait's own answers for `rev` (`None`) and `loaded` (`true`) are for the samples. A real host that forgets them compiles and plays as the first values come in: test both, with two copies, and once with a slow first answer.
- The mute per widget lies here, over `Do::Sound`, `Do::Speak` and `play`. A `when` rule comes with `press: false`: it may only sound and speak.
- A widget that is closed, and a sign-out: its player is let go, its uploads are stopped. Hidden: `set_seen(false)`, the sound goes on, the position is not asked.

## 10. What the PC client has that must stay

Walk this beside `features-that-stay.md` "Cru" and "Widgets".

| Feature | Note for this delivery |
| --- | --- |
| Push to talk, the key of his choice, held anywhere in the window; choosing it in Settings | Same road as the held mic (6.3) |
| Hey Cru: training with five takes, the voice check, its test, Forget | Untouched but for handing over the microphone. After Cru closes it listens again |
| Hey Cru pauses on battery and when the PC is locked, if set; the tray says so | |
| Tray: Lock (visible), Lock (full), Kid mode, "Listen for “Hey Cru” while plugged in" and its note | Words of K7 |
| Microphone and speaker chosen on this device; one that is pulled out falls back | The handed-over mic must follow a change |
| Talking over her stops her; talk over a video | |
| Queue and hearing with a cross each; take back; "she had already …" | |
| Files dropped and pasted into Cru; a workbench ref dropped on her or on the mark; the drawer's "Send to Cru" | On both forms |
| Cru moves the app, rings a place with a note, opens a card, an idea, a file, a chat, a widget | C18 |
| Cru above dialogs and above the PC lock | Docked she hides under the lock and floats instead |
| Live screen: games, pages, video, Full view, its keys | |
| Kid mode takes the **whole PC**: full screen on every display, on top, watchdog, system keys, start with the system, leaving only by PIN or the grown-up's device (`kidlock.rs`) | Not touched. Its tests run on all three systems |
| Kid mode by voice, from the tray, from another device; the Inbox rings over it for a grown-up | |
| PC lock: by key (Ctrl or Super, Shift, L), tray, idle time, with the system's own lock, from the phone; × only hides; restart comes back locked | `idle.rs` as it is |
| Visible lock | |
| Widgets: web pages kept for 10 minutes, five at most, the warm option (93a92872); 2 s of grace when hidden; one page moves with the widget | A native widget needs none of it, and does not count |
| Widgets: approve what they ask for; history and going back; global and project ones; automatic pane | |
| Links, prompts, focus and events from a widget's page | |
| Test driver: `props`, `rendered`, `take_pick` | New screens join it |

**Goes, on purpose** (each has its new place above): the legend and hint under the field, the drifting cells, the old wordmark, the slot selects, the capitals and tags, the lock's glows and shake.

## 11. Checks

Rules as in `redesign-8.md` 11: on the PC only; a passed test is not run again on the same code; Cru's server is `tools/stub-server.sh` with the voice stub (words, answers and messages from a script; no Deepgram, no Claude). A test about sound gives samples from a file, never the room.

### 11.1 Tests

| Part | Unit, headless | End to end |
| --- | --- | --- |
| P2f | `client_tag`: given, from the package, none for 0.x; every kind of the voice socket parsed; `cru_news` through 5.2 with a made-up clock: two in a row keep their order, waits while she speaks, voice off, typed last, `seen` only from the chat view, closes after 8 s only if untouched; each of `UI_TABS` maps; a held answer ends at 8 s | new `crunews.mjs`: (1) closed, a message: opens, said once, closed after, and the count did not move; (2) opened again: **not** said again; (3) docked: stays; (4) voice off: shown; (5) `needsOwner` raises, others do not; (6) over TLS, Cru closed: the server has no listener left within 2 s. `wake.mjs`: as today, and words said right after the phrase arrive |
| P2g | ported fixtures `cru-forms`, `cru-rings`; `moving` for every state; hold, slide, short press, lost focus; drafts; workings folded and running | `cru.mjs`, rewritten: forms by width with and without the drawer, dock and float, splitter by mouse and keys, menu, hold and slide, drafts over a restart, chat view, Esc and focus. Kept from today: closed draws nothing, the key, over dialogs, drops, refs, pasted files. `cruscreen.mjs`: both forms, auto close |
| P1f | when the card shows, and to whom; minutes; lock's words and clock at a day's end | `kid.mjs`, `lock.mjs`: today's checks kept, looks renewed; card: break, 15 minutes, end, refused |
| P1e | tone, where-word, meta, menu rows by place, fold of bar and chips; the words test of 8.6 | `panels.mjs`: each place, move, Keep, approve, fail and Retry, did not start, chip popover, delete; typed text in a web page survives new data |
| N5a, N5b | all fixtures of `native-widgets/` (bind, formats, layout, components, examples); one bound value redraws one component; saving: last wins, failure, other device; form checks | `gallery.mjs` page `native-widgets`; new `test/operations/nativewidgets.mjs`: the four examples from the server, a form saved and seen in a second copy, an action, a grant refused |
| N6 | `chart-ticks`, `graph-layout`, `safe-names`; the magenta test; which kind is drawn by whom; a sound plays once when true | the same file: tooltip by mouse, download, export, sound counted by the driver |
| P1g | size and type refused; upload retried; PNG of a drawing | file, draw; the mic with samples from a file; the camera with the browser host's fake device; the host refuses every other page |

**Still screens**: no `rendered()` counter moves in 3 s for: Cru open and idle, listening to silence, asleep, chat view, docked; kid screen waiting; break; lock screen (inside one minute); kid card (the same); Widgets tab with every component; chips. Fixtures through the helper that normalises CRLF; `USERPROFILE` beside `HOME`.

Windows: `tools/pc-win.sh` runs `crunews`, `wake` (with samples), `kid`, `lock` and the camera page once, at the end.

### 11.2 Pictures beside the web, same size

1440 × 900, those with * at 1024 × 700 too, in `native-v2/screens/redesign-8/3/<name>-{native,web}.png`. The web's from the workbench with the same stub, or `/dev/style` where named. The field is frozen by `cru::test_state` and the web's test page.

**Cru**: 1 floating: ready*, listening, thinking, speaking, off, muted · 2 heard words, her answer, a waiting line · 3 keyboard mode with a draft and two files · 4 "…" open · 5 held, and slid away · 6 running step; steps open; Details · 7 chat view: two days, media, a card, a lost turn* · 8 docked, the drawer closed · 9 docked beside the drawer* · 10 1200 wide with the drawer: she floats · 11 live screen: floating, docked, Full view · 12 a message, opened by it · 13 the mark in every state · 14 the spotlight with a note · 15 over a dialog; over the lock · 16 server gone.

**Kid and lock**: 17 kid: listening, thinking, speaking, with a game* · 18 PIN pad, wrong PIN · 19 break · 20 card: open, on a break, asking, folded · 21 lock: clock, digits, wrong, too many tries* · 22 visible lock.

**Widgets**: 23 the tab: list and stage, empty, not loaded* · 24 tab bar folded, "…" with Move to · 25 a cell, with its menu · 26 dock above, folded, beside at 960 · 27 inline, and its place while in a pane · 28 chips: label, tones, faces, folded into "Widgets 3" · 29 popover: widget, list · 30 approval, failed, did not start, own error · 31 last check's pictures · 32 Delete · 33 chooser, "+" menu.

**Native components** (`/dev/style#native-widgets`): 34 to 43, each at 360, 560 and 960: layout · content · lists and tables · calendar, heatmap, timeline · inputs · inputs with errors, saving, failed · every chart · charts with the tip · svg and graph · captures. 44 the four examples in their places.

No web twin, so to the owner alone: 45 tray menu · 46 Hey Cru's training · 47 the kid lock over two displays · 48 the camera asking the system (macOS, Windows).

### 11.3 "Done when", delivery 3

| Run's line | How |
| --- | --- |
| Every todo and card of the delivery passes | UAT ticks section 1's rows. 237c806c: `crunews.mjs`, then a real message on his PC with Cru closed. 29bf4034: the two tables of 5.4. Todos asking for a time limit or a comparison: "by the owner's rule" |
| Matches the web screen for screen | 11.2; and section 4 one by one, C1 to C22, K1 to K7, W1 to W19 |
| No feature discontinued | section 10, on all three systems where it says so |
| Nothing drawn while idle | 6.2, 9.11 in review; the still screens of 11.1 |
| Tests, CI, UAT, the owner's try | as delivery 1 |

## 12. Build order

One lock for three people. Large builds as in 12.1 of `redesign-8.md`: everyday turns are `check -p` and `test -p` of one's own crates, a whole client at most once a step with its reason.

| Turn | Has the lock | Meanwhile |
| --- | --- | --- |
| 0 | nobody: the "before" times of 5.4 with delivery 2's client, with `mark_time` in it | all read |
| 1 | **P2f**, first the split of 3.2 and the empty files (joins at once), then `core`, `desktop`. One client, `crunews.mjs`, `wake.mjs`, the "after" times. Joins | N writes `core/src/nw_*` and N5a (pure first); P1 writes 8.1 and 8.4 |
| 2 | **N5a**: `core`, the new crate, `w::pin_pad`, the gallery. Joins | P2 writes Cru's screen; P1 goes on with 8 |
| 3 | **P1e**: `-p crundi-operations`, one client, `panels.mjs`. Joins | N writes N5b; P2 goes on |
| 4 | **P2g**: `shell` first (everything above it is rebuilt, so once), then `desktop`; one client, `cru.mjs`, `cruscreen.mjs`. Joins | N writes N5b and N6; P1 writes 7 |
| 5 | **N5b**: its crate only, the gallery. Joins | P1 finishes 7 and writes 9.9 |
| 6 | **P1f**: `-p crundi-desktop`, one client, `kid.mjs`, `lock.mjs`. Joins | N writes N6; P2 takes the web's pictures |
| 7 | **N6**, then **P1g** (the browser host is a build of its own) | review reads from turn 4 on; P2 fixes |
| 8 | The delivery's tree: whole build, all tests, the suites of `desktop` and `operations` once; Windows by `pc-win.sh` | |
| 9 | Fixes, one build for all of them; `theme`'s old `cru_*`, `pcl_*` and `PANELS_*` go here (N) | P1 back to GPU frames |

- `core` and `theme` rebuild everything: only in turns 1, 2 and 9.
- Crate `desktop` has two owners by file. P1 begins on it only when P2f has joined, and takes P2g's tree before his build.
- `shell/src/views.rs` is P2's; P1's tab titles in it go into turn 3 as two lines, told to P2.
- If N falls behind, the order of worth is: layout, content, inputs, charts, then graph, svg, captures. A component that has not landed is drawn as nothing and named in the handoff; the delivery is not done until all are there.
- Every handoff adds its builds to the table in `redesign-8.md` 12.2. Setting: -j6; -j2 after a kill or under 2 GB free.
