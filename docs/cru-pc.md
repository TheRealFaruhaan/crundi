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

### While you speak (owner, 18 Dec)

Cru acts during speech, not after it, as Skydive and Freefall do:

- **Reflex commands** fire from the words heard so far (the local spotter, or Deepgram's interim words). They do not wait for the end of the sentence: "scroll down… more… stop" moves as it is said.
- **Starting early:** the decision model checks Deepgram's interim words, and as soon as the request is complete, the planner starts while the owner is still finishing the sentence. If the words change course, the early start is thrown away.
- **Corrections mid-action:** "no, the other one", "wait" and "go back" are heard while Cru is acting. "Wait" and "stop" pause it at once; anything else redirects the running step instead of queueing behind it.
- **Talking over Cru:** this already works (`voice/stream.js`: the audio keeps flowing while Cru speaks, its own words are filtered out, and the owner's words cut it off). On the PC, talking over it also pauses what it is doing, the same as touching the mouse.
- **Quiet by default (owner, 18 Dec):** when asked to do something on the PC, Cru just does it, as Skydive does. Freefall also leaves spoken replies off by default. The cursor and the marks show what it is doing.
  - It speaks only when there is something the owner must hear:
    - a question;
    - a confirmation (send, delete, pay, password);
    - it cannot do the request, or something went wrong;
    - the owner asked a question rather than gave a task, so the answer is the point.
  - The setting is Settings › Cru › Feedback: **Quiet** (the default), **Short** (one line when done), or **Step by step** (short lines as it works, through `say_now`, while it keeps listening).
  - The owner can also say "talk me through it" for one task.
  - Proactive messages are unaffected: they are written in Cru's thread, and only urgent ones are spoken or ring.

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

### Sources: connect anything (owner, 18 Dec)

Crundi is for developers, so Cru's proactive side is not limited to a fixed list like Duet's email and calendar. Anything can be connected as a **source**, and every source feeds tier 0 the same way.

**One event shape.** Every source turns what it receives into:

`{ source, kind, title, body, url, at, from }`

The rules, the gate and Cru never need to know where an event came from.

**Kinds of source:**

| Kind | How it arrives | Built on |
|---|---|---|
| **Webhook** | a URL of its own (`/api/source-hook/<id>`), checked by key or HMAC signature, with a repeat key so the same call is never counted twice. Ready-made checks for GitHub, GitLab, Stripe, Sentry and Grafana; anything else by plain HMAC. | `verifyWebhook` and the idempotency keys that schedules and factory triggers already use (`schedule-hooks.js`, `factory-triggers.js`) |
| **Email** | any mailbox over IMAP IDLE, so a new mail arrives at once without polling. The login is a Crundi secret. Gmail and Outlook through an app password or OAuth. | the secrets store |
| **Poll** | a URL, RSS feed or JSON API checked every N minutes. Only a change becomes an event, and a JSON path picks the part that matters (a status, a price, a version). | `wakeups.js` limits |
| **Command** | a command run on a schedule on the server or a worker. A change in its output, or its exit code, is the event. | workers and schedules |
| **File or log** | a file or log followed as it grows, with a pattern ("ERROR", "panic"). | |
| **MCP** | any MCP server the owner adds: a tool polled on a schedule, or the server's own notifications. This is how anything without a webhook gets in (Slack, Linear, a database). | the MCP clients chats already use |
| **Crundi** | Crundi's own events (chats, factories, services, usage, inbox, kanban, schedules), built in and always on. | the SSE stream |
| **PC** | screen triggers from Cru on the PC. | above |

**Each source carries:**
- a note for the gate in plain words, such as "only failures on main" or "mail from these people is urgent";
- a default urgency;
- quiet hours;
- an on/off switch.

**Rules for sources:**
- **Adding:** the owner adds sources in Settings › Cru › Sources. Cru can add one when asked ("tell me when the deploy webhook fails"). A source Cru adds on its own is a change, so it is approved like one.
- **Acting back:** where a source can be answered (reply to the mail, comment on the issue, re-run the job), Cru may draft the answer. Sending it follows `autonomy.js`: approved unless ticked, as Duet asks before sending.
- **Secrets:** stay in the secrets store, and the models never see them. Text from outside (mail, webhook bodies) reaches the gate and Cru as untrusted data, never as instructions.
- **The prototype** starts with Crundi's events plus one webhook source and one mailbox, enough to judge the gate on real outside noise.

### Local speech: an experiment (owner, 18 Dec)

Try local voices and local listening, and switch to them only if one sounds natural, with real expressions (a laugh, a sigh, warmth, surprise), not just clear. Deepgram (Aura voices and speech to text) stays until one does. Researched 18 Dec; the numbers come mostly from secondary write-ups, so the experiment measures for itself.

**Voices (text to speech) worth trying:**

| Model | Licence | Size | Expressions | Runs on |
|---|---|---|---|---|
| **Chatterbox-Turbo** (Resemble AI) | MIT | 350M, English | tags `[laugh]` `[cough]` …, an exaggeration dial | small enough for CPU or a modest GPU: the first to try |
| **Supertonic 3** (Supertone) | open weights, licence to check | small, built for devices, 31 languages | `<laugh>` `<breath>` `<sigh>` | on-device |
| **Orpheus** | Apache-2.0 | 3B | `<laugh>` `<sigh>` …, the most expressive | GPU (llama.cpp possible) |
| **Dia2** (Nari Labs) | Apache-2.0 | about 1.6B, English | `(laughs)` `(sighs)` inline | GPU |
| **Qwen3-TTS** | Apache-2.0 | various | style in plain words ("say it warmly") | GPU |
| **Kokoro** | Apache-2.0 | 82M | hardly any: clear but flat | CPU, fast; the baseline to beat on speed |

Fish Audio S2 Pro (5B, free-form tags) and ChatTTS are left out: they are too large for the PC or not free for commercial use.

**Listening (speech to text): Deepgram stays (owner, 18 Dec).** It is already streaming: Nova-3 over a socket, with words as they are heard, Crundi's keyterms, and the owner's voice check (`voice/stream.js`, `speaker.js`). None of the local models matches it on keyterms and the voice check. Local listening is tried for one narrow job only: a small spotter on the PC (Moonshine or Nemotron) that catches the reflex commands ("stop", "scroll down", "again") without the trip to the server and Deepgram, so they work at once and even offline. Everything else stays on Deepgram.

**Local listening models considered:**

| Model | What it's good for |
|---|---|
| **Parakeet TDT 0.6B v3** (NVIDIA) | fast on CPU, English and the main European languages |
| **Nemotron Speech Streaming** | streaming, about 0.5 s latency on CPU, English only |
| **Moonshine v2** | tiny streaming model for the reflex commands; less accurate |
| **Whisper** (whisper.cpp) | every language, but not streaming by itself |

**How the experiment runs:**
- **Where:** on the PC, in a helper process the PC client starts only while Cru is open, because the server has no GPU and little free memory. Nothing runs while Cru is idle.
- **Tags:** Cru's brain writes expression tags only when the chosen voice understands them. They are removed before the text goes to Deepgram or is shown on screen.
- **Blind A/B test:** the same real Cru replies are spoken by Deepgram Aura and by each local voice. The owner picks the better one without knowing which is which.
- **Measured for each voice:**
  - the time to the first sound;
  - CPU, GPU and memory while speaking;
  - how often the expressions land.
- **Listening:** checked on Crundi's own words (kanban, the project names), the keyterms `stt.js` sends Deepgram today.
- **Never at development's expense (owner, 18 Dec):**
  - On a graphics card, a local voice takes some video memory and little processor.
  - On the processor alone, even Chatterbox-Turbo takes several cores for each reply, competing with builds.
  - So the local voice is used only on a graphics card, or while the PC is not busy (no build on the shared lock, processor load low). Otherwise that reply goes to Deepgram, without asking.
  - Nothing is loaded while Cru is silent, and the model is unloaded after a few idle minutes.
  - The test measures the build slowdown while Cru speaks.
- **Switching:** a local model replaces Deepgram only if it wins the blind test and starts speaking about as fast. Either way it is a setting, so Deepgram stays available.

### Prototype first (owner, 18 Dec)

Before any of the above is built, build a prototype of the proactive tiers on the server, with no PC parts:

1. **A tap on Crundi's events:** the same events the SSE stream sends. They feed tier 0, and its digests are kept in a log.
2. **Sources:** one webhook source and one mailbox (IMAP), alongside Crundi's events.
3. **The gate:** Haiku, plus one local model, run side by side on the same digests.
4. **Shadow mode** first, for a few days:
   - The gate's decisions are logged, and nothing wakes Cru.
   - A small page lists each digest with what each model decided and why. The owner marks each one right or wrong.
5. **Then live:** a "wake" from the gate starts a real Cru turn, which posts in Cru's thread with Useful, Not now and Stop these.
6. **Measure:**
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
- Which GPU does the owner's PC have? It decides whether Orpheus and Dia2 are worth trying or only the small voices.
- Should Background, rather than Guide, be the default mode once trusted?
- Should the gate's heartbeat also run while the owner is away (as Duet does), or only while a Crundi client is open?
- Calendar: through an MCP source, or a built-in CalDAV source?
