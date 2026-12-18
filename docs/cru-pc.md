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

**Tiers, each waking the next only when it must:**

| Tier | Runs | Cost | What it does |
|---|---|---|---|
| **0. Rules** | on every event | free, no model | Drops noise: duplicates, things the owner just saw or did, quiet hours, cooldowns, `wakeups.js` limits. Batches a burst into one digest. Sends events matching one of Cru's routes straight to the helper. |
| **1. Lookout** (small model) | often: each digest, and a slow heartbeat (for example every 15 min) | cheap | Answers one bounded question, with a fixed shape: `{ to: ignore\|helper\|cru, urgency: now\|soon\|digest, confidence, why }`. It never acts and never writes to the owner. |
| **2. Helper** (light model, Cru's) | when a route or the lookout sends it work | cheap | Does routine, read-only work for Cru: fetch the CI log and find the failing test, summarise a mail, check whether a service came back. It is never in front of the owner. |
| **3. Cru** (the large model, the existing brain) | only when the lookout or the helper escalates, or the owner speaks | full | The ultimate decider. It does the real work and gives the owner the result in Cru's thread. `now` also rings (alert_user), `soon` notifies, and `digest` waits for the next brief. |

#### Models, fixed per tier (owner, 18 Dec)

| Tier | Model | Why |
|---|---|---|
| Lookout | **Haiku 5.5** | runs most often; only classifies, uses no tools |
| Helper | **Sonnet 5.5**, only when sent work | uses tools, so it needs the reliability; runs rarely |
| Cru (the face the owner talks to) | **Opus 5.5 or above, locked** | the ultimate decider; the research says the decider's strength matters most |

- **Cru's model is locked:** Settings › Voice assistant no longer offers Haiku or Sonnet for Cru. Only Opus and anything newer above it are offered. Admin mode's "Sonnet or above" rule (`adminCapable`) becomes "Opus or above" for Cru.
- **Newer models:** when a newer model arrives, each tier moves up with its family (the next Haiku, Sonnet or Opus), and the ledger shows the effect.
- **Thinking effort:** stays Cru's own setting.

#### Claude Code by default, not the API (owner, 18 Dec)

Every tier runs on the owner's own Claude Code (`claude -p` over stream-json, as `voice/agent-cli.js` already does for Cru). It is paid by the subscription, with no API key needed. The API brain stays as an option in Settings. Today the default is `api` (`voice/settings.js`), so this flips it.

- **Each tier is its own Claude Code process,** set up the way `agent-cli.js` sets up Cru:
  - its own system prompt, `--model` and `--effort`;
  - `--tools ''`, plus only that tier's MCP tools (none for the lookout; the read-only set for the helper);
  - `--setting-sources ''`, `--strict-mcp-config`, and the API key removed from its environment so the subscription pays.
- **Lookout (Haiku, `--effort low`):** a warm process, so a check never waits for Claude Code to start.
  - Each check is a new turn. The prompt cache keeps the repeated start of the conversation cheap.
  - The session is recycled every N checks, or when its context passes a small size, and the new one starts from the same prompt. This keeps it close to "a fresh call on a cached prefix" without a cold start each time.
  - It runs with `--no-session-persistence`.
  - Thinking off as well, if the CLI allows it for Haiku; otherwise low effort is the lever.
- **Helper (Sonnet, `--effort low` or `medium`):** a new process per job (`--no-session-persistence`), stopped when the job ends.
- **Cru:** as today, one resumed session that compacts itself.
- **The cost is a share of the plan's limits, not dollars.** The background tiers draw on the same 5-hour and weekly windows as the owner's chats and factories. So:
  - **Recorded per call:** the ledger keeps each call's tokens, Claude Code's API-equivalent figure (`total_cost_usd`, already read per turn in `agent-cli.js`) and the usage-window reading (`rate_limit_event`, `usage.js`).
  - **What Costs shows:** what share of each window Cru used, by tier, source and route, with the dollar figure beside it for scale.
  - **Development comes first:** the lookout and the helper pause when a usage window passes a threshold set in Settings (for example 70% of the 5-hour window). Events then wait for Cru's next turn.
  - **Cru itself is not paused,** because the owner talks to it. It just knows the window is high.
  - **Checking against Anthropic:** the Admin-key cost report applies only on the API brain.

**Settings and sessions, per tier (checked against the API docs, 18 Dec; on the Claude Code brain the same choices are made through its flags, as above):**

| Tier | Settings | Session |
|---|---|---|
| **Lookout** (Haiku 5.5) | **Effort `low` with thinking off**, the quickest it can answer. Haiku 5.5 allows thinking off at `high` or below; its default is `medium` with thinking on, so both are set explicitly. The answer comes back through structured outputs (the fixed JSON shape) with a small `max_tokens`. No sampling settings: Haiku 5.5 refuses them. | **No growing session.** Each check is a fresh call on a cached prefix: Cru's instructions for it, the owner's notes and his recent Useful / Not now marks, and the sources' notes. Then come the last few digests and the new one. A growing session would make every check dearer and let old events colour new ones, and a classifier gains nothing from one. The prefix is cached for 1 hour (the minimum to cache is 512 tokens), because the heartbeat comes every 15 minutes and a 5-minute cache would expire between checks. The prefix changes about once a day, when the marks are folded in, so it is rebuilt about once a day. |
| **Helper** (Sonnet 5.5) | Effort `low` by default, `medium` for routes Cru marks as harder. Thinking stays on (adaptive), because it uses tools. Its standard default is `high`, which is slower than these jobs need. | **A fresh conversation per job.** It carries the route's standing order, plus the route's notes that Cru keeps ("the flaky test is `kanban.spec`"). Long helper sessions are where delegated errors pile up (the research above), so it starts clean every time. What it learns goes back through Cru, who updates the route's notes. |
| **Cru** (Opus 5.5 or above) | Cru's own effort setting. | **One continuing session with automatic compaction**, as today: the Claude Code brain resumes its session and compacts itself, and the API brain compacts (`compact_conversation`, idle compaction) with `memory_search` keeping every turn. On the API brain, the API's own compaction (beta `compact-2026-01-12`, which Opus 5.5 supports) can take over from Crundi's. The helper's findings arrive as Cru's background notes, appended as system messages (`role: "system"` mid-conversation, which Opus 5.5 supports), so they never break Cru's cached history. |


#### One person: Cru (owner, 18 Dec)

To the owner there is only Cru. The lookout, the helper and the models are how Cru works inside, never something it talks about.

- **First person:** Cru never says "I've handed this to my helper", "the lookout flagged" or "Sonnet found". It says "I'm checking that in the background", "I looked into the CI failure: it's the flaky test again", "I'll keep an eye on it".
- **Context:** the helper's findings reach Cru as its own background notes, so they read as Cru's work. Cru's system prompt says so.
- **One voice, one thread:** every proactive message, whichever tier started it, is written and sent by Cru, in Cru's thread and Cru's voice and style.
  - The helper and the lookout produce data, never words the owner sees.
- **The one exception** is where the owner asks about costs or settings. Settings › Cru › Costs and › Helper name the tiers and models, because there the owner is looking at how Cru works, not talking to it.
  - If he asks Cru directly ("what did that cost?"), it can answer plainly ("about 3 cents, mostly the background checks") without turning into a diagram of tiers.

#### The helper (owner, 18 Dec)

- **Cru controls it:**
  - Cru sets up the helper's **routes**. Each route is a match on events (a source, a kind, words) plus a standing order in plain words, for example "CI failures on dev: fetch the log, name the failing test, tell me only if it is not the known flaky one".
  - Cru adds, changes and removes routes as it learns. The owner can see and switch off routes in Settings › Cru › Helper, but never has to.
- **It stays out of sight:**
  - It never messages, speaks to or rings the owner.
  - What it finds goes into Cru's notebook as a dated entry for Cru to read.
- **It either finishes or escalates:** each job ends with `{ done | escalate, confidence, findings }`.
  - If it is done and confident, Cru is not woken. The entry waits for Cru's next turn.
  - If it escalates, is unsure, or the work needs a decision, Cru is woken with the findings attached.
- **Cru is the ultimate decider:** the helper cannot approve, send, change, start chats, add routes or call another helper. It reads, checks and drafts, and only Cru acts on that.
- **Model:** Sonnet 5.5 on Cru's API key, run only when a route or the lookout sends it work. It is stronger with tools than Haiku (see the research below), and about 20× Haiku's price, which is fine because it runs far less often than the lookout. A route may be set to Haiku by Cru when the job is trivial ("did the service come back?"); the ledger shows whether that holds up.
- **Tools:** a small, fixed set, read-only (fetch a URL or log, read a file, read Crundi's state, search), each call checked against its schema before it runs.

#### What the research says (18 Dec)

The owner asked for the research, not his word. It supports the shape above, and it changes four details:

1. **The decider should be the strongest model.** In orchestrated agent teams, overall performance is driven mainly by the orchestrator's capacity rather than the sub-agents' (*Can Small Agents Collaborate to Beat a Single Large Language Model?*, ICLR 2026 submission). Cru being the decider, with the helper beneath it, is the right way round.
2. **Small-then-large cascades do save a lot, but only with a good "am I sure?" check.**
   - FrugalGPT cut cost by up to 98% while matching the best model's accuracy, and by 80% in one case study.
   - RouteLLM reported 3.66× savings at 95% of GPT-4's quality.
   - Reviews agree that the saving depends on how well the small step judges its own answer.
   - So the helper must report confidence and escalate when unsure. The prototype measures whether its confidence can be trusted, not just its answers.
3. **The helper stays read-only.** Even frontier models corrupted about 25% of a document's content by the end of long delegated editing workflows (*LLMs Corrupt Your Documents When You Delegate*, 2026), and errors compound with each hand-off. Hence: no edits, no sending, at most one hop (the helper never delegates), and drafts only for Cru to check.
4. **Small local models are unreliable with tools.**
   - Tool-call failures were the main problem for small open models. A 14B model reached 96.6% success, and 32B matched GPT-4.1 (*When Agents Fail to Act*, 2026).
   - A model that fits on this server or a typical PC is well under that.
   - So the helper is Haiku.
5. **Proactive assistants are noisy at first.**
   - Even a model fine-tuned for it raised unwanted suggestions about half the time, and filtering more cut false alarms but missed far more real needs (ProactiveBench, 2024).
   - PRISM (2026) reduced false alarms by 22.78% by intervening only when the estimated chance of the owner wanting it clears a threshold set by the cost of a miss versus an interruption. The costly step runs only near that line.
   - Hence: the lookout outputs a confidence. The thresholds come from the owner's Useful / Not now marks and are tuned per source. Cru's full brain sees only the borderline and clear cases.

Sources: [FrugalGPT](https://arxiv.org/pdf/2305.05176) · [RouteLLM](https://arxiv.org/html/2406.18665v2) · [routing vs cascades review](https://web.stanford.edu/~shuhuiq/blog/review-routing-cascades.html) · [small agents vs one large](https://arxiv.org/html/2601.11327v1) · [LLMs corrupt documents when delegating](https://arxiv.org/abs/2604.15597) · [When Agents Fail to Act](https://arxiv.org/abs/2601.16280) · [Proactive Agent / ProactiveBench](https://arxiv.org/abs/2410.12361) · [PRISM](https://arxiv.org/abs/2602.01532) · [ProAgentBench](https://arxiv.org/pdf/2602.04482) · [Anthropic: Building effective agents (routing, orchestrator-workers)](https://www.anthropic.com/engineering/building-effective-agents)

#### Where the money went (owner, 18 Dec)

Today Crundi keeps only month totals for Cru (`voice/settings.js`: Claude dollars, Deepgram dollars, turns). That is not enough once four tiers spend on their own. Every paid call goes into a **cost ledger**, one line each:

`{ at, tier: lookout|helper|cru|voice, model, why, source, route, event, turn, input, cachedInput, output, audioSeconds, usd }`

- **Every call** is in the ledger, with no sampling:
  - the lookout's, the helper's, Cru's (proactive and spoken turns), Deepgram listening and Aura speaking;
  - local speech too (if it is ever used), at $0 but with its time, so it shows what moved off the bill.
- **Settings › Cru › Costs** answers "where did it go" at a glance:
  - by day, by tier, by source, by route and by model;
  - the most expensive events and routes;
  - what the helper saved: Cru wake-ups avoided, multiplied by the average Cru turn.
  - Any line opens the event and the turn it paid for.
- **Checked against Anthropic's own cost report** (`account-usage.js`, with the Admin key). Any gap between the two is shown, not hidden.
- **Limits per tier:**
  - the monthly limit stays, and each tier can also have a daily cap;
  - when the lookout or the helper reaches its cap, events wait for Cru's next turn rather than spending more;
  - a route whose cost jumps is flagged to Cru.
- **Kept** like the rest of Cru's data on the server, private, for 13 months, and exportable as CSV.
- **Prototype:** the ledger is part of it from the first day, so the decision about the tiers comes with what each one actually cost.

- **What the lookout sees:** a short text digest, never raw frames.
  - Crundi's events: chats finishing or stuck, factory runs, services down, usage, inbox, kanban, schedules, CI.
  - Cru's notes about the owner: what he cares about, what he has dismissed before.
  - With Cru on the PC: the active app and window title, and text from the accessibility tree ("an error dialog says …"), produced by cheap local checks.
- **Which small model for the lookout:** Haiku 5.5 on Cru's API key is the default, at about $0.10 per million input tokens with the prompt cached. It is metered, so it does not eat the subscription's limits the way Duet does.
  - **No local model for the lookout (owner, 18 Dec).** It runs often, so on this server (6 cores, no GPU, about 4 GB free) a local model would take processor and memory from builds every few minutes, all day.
  - Haiku costs almost nothing here. Take a digest of about 2,000 tokens, mostly the cached prompt, and a 60-token answer:
    - at 200 checks a day, that is about 2 cents a day, under $1 a month;
    - even at 1,000 checks a day it stays around $3 a month.
  - Tier 0's rules are the only thing that runs on the machine for every event, and they are plain code.
  - The ledger shows the real figure, and the daily cap holds it.
- **It learns from the owner:** each proactive message has Useful, Not now and Stop these. These answers set the lookout's thresholds per source, go to it as examples, and go to `wakeups.js` as cooldowns. Cru's daily reflection (`reflect.js`) tunes what it watches and its helper routes.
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

The rules, the lookout, the helper and Cru never need to know where an event came from.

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
- a note for the lookout in plain words, such as "only failures on main" or "mail from these people is urgent";
- a default urgency;
- quiet hours;
- an on/off switch.

**Rules for sources:**
- **Adding:** the owner adds sources in Settings › Cru › Sources. Cru can add one when asked ("tell me when the deploy webhook fails"). A source Cru adds on its own is a change, so it is approved like one.
- **Acting back:** where a source can be answered (reply to the mail, comment on the issue, re-run the job), Cru may draft the answer. Sending it follows `autonomy.js`: approved unless ticked, as Duet asks before sending.
- **Secrets:** stay in the secrets store, and the models never see them. Text from outside (mail, webhook bodies) reaches the lookout, the helper and Cru as untrusted data, never as instructions.
- **The prototype** starts with Crundi's events plus one webhook source and one mailbox, enough to judge the lookout on real outside noise.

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
3. **The lookout:** Haiku.
4. **The helper and its routes:** Sonnet, read-only. In shadow mode it runs on the same events Cru would have handled, so its answers and confidence can be compared with Cru's.
5. **The cost ledger** from the first call.
6. **Shadow mode** first, for a few days:
   - The lookout's and the helper's decisions are logged, and nothing wakes Cru.
   - A small page lists each digest with what each model decided and why. The owner marks each one right or wrong.
7. **Then live:** a "wake" from the lookout or the helper starts a real Cru turn, which posts in Cru's thread with Useful, Not now and Stop these.
8. **Measure:**
   - how often the lookout and the helper wake Cru, how often the owner agreed, and how often the helper was right when it did not wake Cru;
   - the cost per tier per day, from the ledger;
   - the large model's wake-ups per day.

The prototype decides the lookout's model and thresholds, the heartbeat, the digest shape and whether the helper earns its place, before the real build.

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
- Should the lookout's heartbeat also run while the owner is away (as Duet does), or only while a Crundi client is open?
- Calendar: through an MCP source, or a built-in CalDAV source?
