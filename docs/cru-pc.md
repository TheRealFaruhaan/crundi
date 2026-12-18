# Cru on the PC

Cru sees the PC's screen, points, clicks and types, answers at once, and speaks up on its own, like Claude Duet. It follows OpenAI's Skydive (14 Dec 2026: voice and live screen video in the ChatGPT Mac app, acting in real time) and borrows from the open-source clones of it.

**When:** after the redesign ships, as a later part of the same project as Code mode (`docs/code-mode.md`), not a redesign phase (owner, 18 Dec).

**Reference:** Freefall (owner confirmed, 18 Dec). We write it into the existing Cru by referring to Freefall's code, not by running Freefall. Windows comes first.

**Where:** the PC client (`native-gpui/`, Windows and Linux) and the PC install, which brings the PC client with it. The web and Android do not act on the PC. From the phone, Cru can still be asked to do something on the PC, which then needs the approvals below.

## What exists already

Cru already has most of what Skydive needs, apart from eyes and hands outside the browser:

- **Voice:**
  - wake word ("Hey Cru", `desktop/src/wake`);
  - microphone and socket (`core/src/voiceio.rs`);
  - Deepgram speech to text and Aura voices (`src/voice/stt.js`, `tts.js`).
- **Brain:** the API brain (`voice/agent.js`) or the owner's own `claude` (`voice/agent-cli.js`).
- **Speaking up and acting on its own:**
  - `say_now`, to speak during a turn;
  - tickers and triggers (`wakeups.js`);
  - following chats (`watches.js`);
  - running unattended with approvals (`autonomy.js`).
- **Instant lines with no model call:** `kid-reflex.js`.
- **Seeing and acting:**
  - `capture_window` and `capture_display` give screenshots, not a live feed;
  - real mouse and touch work in the browser drawer only (`desktop/src/pointer.rs`);
  - marks and pointing work in the browser drawer only (`marks.rs`, `browser_point`).

## What the clones teach (researched 18 Dec)

| Project | Licence | What's worth taking |
|---|---|---|
| **Freefall** (walidboulanouar/freefall, about 28k stars) | MIT | The **Rust clients for Windows and Linux** (`clients/`), the most useful part for us:<br>• Windows: Windows.Graphics.Capture; UI Automation (password fields never read); background acting through UIA patterns; `SendInput` for Drive; Esc twice and takeover through low-level hooks; held keys always released.<br>• Linux: X11 and Wayland portals; AT-SPI; XTest and RemoteDesktop.<br>• Also a safety gate and a command-line grammar in Rust (`brain/gate`, `brain/lines`), plus fakes so tests never touch the real screen. |
| **Opensky** (saadkamal/opensky, about 5k stars) | MIT | The fast path: local speech to text starts during the pause, and an exact command ("scroll down") runs with no model call. Measured at about 266 ms from the end of speech to the page moving. |
| **open-skydive** (Rikinshah787) | Apache-2.0 | One Rust binary with three engines (agent loop, Live, Reflex at up to 120 fps), and a decision model that checks unsure clicks in about 0.1 s. Mostly macOS. |
| **iCode Dive** (icodehq/icode-dive) | Apache-2.0 | A voice harness that hands coding work to Claude Code and others. Its Confirm Pill sits next to the target. Policies are dry-run, review or auto, with loop guards. |
| **Opendive** (BOT-HARI-01 and zicojiao) | MIT | Electron and Swift prototypes. Nothing beyond the above. |

What makes them feel instant is not one fast model but layers, each skipping the slower one when it can:

1. **Reflex (milliseconds, no model):** a fixed command grammar, run from the partial transcript.
2. **Decision (about 0.1 to 0.4 s):** a small model answers bounded questions: is this speech for me, is the step done, is this risky, did the click land.
3. **Planner:** the main model writes one command per line, and each line runs as soon as it is complete, without waiting for the whole answer.
4. **Live (optional):** one realtime model hears and watches continuously. Only Gemini Live and OpenAI Realtime offer this today. Claude has no realtime voice model.

## Requirements

### Seeing
- A live, change-gated screen feed in the PC client: only changed frames, scaled down and timestamped, and nothing captured while Cru is idle.
- The accessibility tree first (UI Automation on Windows, AT-SPI on Linux), with pixels as the fallback. Cru names what it acts on.
- Crundi's own windows are left out of capture. Password fields are never read. Any app can be excluded.
- Private mode: Cru sees and acts in one chosen app only, and everything outside it is black.

### Acting
- **Four modes, from the Cru menu:**
  - **Guide** (the default): Cru explains, points, rings and draws on the desktop with the drawer's pointer and marks, now over the whole screen. It never clicks.
  - **Background:** acts inside the target app through accessibility, without moving the owner's pointer.
  - **Drive:** uses the real mouse and keyboard. It is off until turned on in Settings.
  - **Dry run:** shows each action without doing it.
- **Stop and take over:** Esc twice stops everything. Touching the mouse or keyboard in Drive mode hands control back, and every held key and button is let go.
- **Confirmation:** before sending, deleting, paying or entering a password, a confirm pill appears next to the target with a countdown, Cancel and Now.
- **Unattended turns:** when nobody spoke, acting on the PC goes through `autonomy.js`, which asks on the phone unless the owner ticked it.
- **Cru's cursor:** one cursor, drawn the same as in the drawer, shows where Cru is about to act.

### Instant
- **Reflex commands** run on the PC with no model call: scroll, next tab, back, zoom, press a key, type, open an app, "again" and "a little more". They follow the `kid-reflex.js` approach.
- **Planner:** Cru's brain streams command lines that the PC runs one by one, and `say_now` keeps talking meanwhile.
- **Decision model:** Haiku, with offline rules when it is unsure.
- **Live:** an option in Settings, never the default, because it would send the screen and voice to Google or OpenAI.
- Every action logs its timings, so speed can be measured.

### Proactive, like Claude Duet (owner, 18 Dec)

Claude Duet (out of preview 10 Dec 2026) messages you first, in one thread. It checks connected tools through the day and does routine steps (reading, searching, drafting) itself. It asks before sensitive ones (sending, paying). It flags what is urgent and lets the rest wait, and it uses the plan's limits, so it checks every few hours rather than constantly. Cru should feel the same, but react in seconds, because it lives on this machine and hears Crundi's events directly.

**Three tiers, each waking the next only when it must:**

| Tier | Runs | Cost | Decides |
|---|---|---|---|
| **0. Rules** | on every event | free, no model | Drops noise: duplicates, things the owner just saw or did, quiet hours, cooldowns, `wakeups.js` limits. Batches a burst into one digest. |
| **1. Gate** (small model) | often: each digest, and a slow heartbeat (for example every 15 min) | cheap | Answers one bounded question with a fixed shape: `{ wake: bool, urgency: now\|soon\|digest, why, ask }`. It never acts and never writes to the owner. |
| **2. Cru** (the large model, the existing brain) | only when the gate says wake | full | Does the work (reads, checks, drafts, fixes within what is allowed) and gives the owner the result in Cru's thread. `now` also rings (alert_user), `soon` notifies, and `digest` waits for the next brief. |

- **What the gate sees:** a short text digest, never raw frames.
  - Crundi's events: chats finishing or stuck, factory runs, services down, usage, inbox, kanban, schedules, CI.
  - Cru's notes about the owner: what he cares about, what he has dismissed before.
  - With Cru on the PC: the active app and window title, and text from the accessibility tree ("an error dialog says …"), produced by cheap local checks.
- **Which small model:** Haiku 5.5 on Cru's API key is the default, at about $0.10 per million input tokens with the prompt cached. It is metered, so it does not eat the subscription's limits the way Duet does.
  - A local model can be tried in the prototype too (for example a small Qwen through llama.cpp).
  - The server (6 cores, no GPU, about 4 GB free) can only take a tiny one. On the PC it could be larger.
  - Pick by the prototype's numbers, not by guess.
- **It learns from the owner:** each proactive message has Useful, Not now and Stop these. These answers go to the gate as examples and to `wakeups.js` as cooldowns. Cru's daily reflection (`reflect.js`) tunes what it watches.
- **Rules that stay:**
  - Routine steps happen without asking: reading, searching, checking, drafting.
  - Anything that changes something on its own goes through `autonomy.js`: approved on the phone unless ticked.
  - The `wakeups.js` budget caps the large model's wake-ups per hour.

**Screen triggers on the PC:** new kinds in `wakeups.js` ("an error dialog appears", "this window finishes", "the build turns red").
- They are watched only while opted in.
- They are found by local checks, not by a model on every frame, and they feed tier 0 like any other event.

### Prototype first (owner, 18 Dec)

Before any of the above is built, build a prototype of the proactive tiers on the server, with no PC parts:

1. **A tap on Crundi's events:** the same events the SSE stream sends. They feed tier 0, and its digests are kept in a log.
2. **The gate:** Haiku, plus one local model, run side by side on the same digests.
3. **Shadow mode** first, for a few days:
   - The gate's decisions are logged, and nothing wakes Cru.
   - A small page lists each digest with what each model decided and why. The owner marks each one right or wrong.
4. **Then live:** a "wake" from the gate starts a real Cru turn, which posts in Cru's thread with Useful, Not now and Stop these.
5. **Measure:**
   - how often the gate wakes Cru, and how often the owner agreed;
   - the gate's time and cost per day;
   - the large model's wake-ups per day.

The prototype decides the gate model, the heartbeat and the digest shape before the real build.

### For chats too
- **Tools for chats:** the same bridge becomes MCP tools (`pc_look`, `pc_find`, `pc_act`, `pc_point`), passing through the same gate and modes. They sit alongside the existing `capture_*` tools.
- **Coding work:** Cru hands coding to a Claude chat rather than typing into editors, and with Code mode it points inside the editor.

### How it is built
- **The bridge:** a crate of its own in `native-gpui`, written by referring to Freefall's Windows and Linux backends (preview quality, so read and tested rather than trusted). Its MIT licence and NOTICE are kept wherever code is taken.
- **No second brain process:**
  - the planner is Cru's existing brain;
  - the gate and command lines (Freefall's Rust `brain/gate` and `brain/lines`) run in the PC client.
- **Tests:** the fakes stay, so tests never touch the real screen or input.
- **The house rules for the PC client apply:**
  - no Agent SDK;
  - nothing drawn while idle;
  - compiled screens only;
  - builds on the shared lock with memory limits.

## Open questions
- Should Live (Gemini or OpenAI realtime) be offered at all, given that everything else is Claude and Deepgram?
- Should speech to text stay on Deepgram, or should a local model (Whisper or Parakeet) run on the PC for the reflex path?
- Should Background, rather than Guide, be the default mode once trusted?
- Should the gate's heartbeat also run while the owner is away (as Duet does), or only while a Crundi client is open?
- Will Duet's sources (email, calendar) come in? They need connectors that Crundi does not have today.
