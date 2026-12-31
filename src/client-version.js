// Which clients this server will talk to.
//
// A server and the things that connect to it are updated separately: the web
// page by a reload, the desktop client by its own updater, a phone app by a
// store. So each side states the oldest version of the other it can work with,
// and refuses below that:
//
//   - the SERVER holds MIN_CLIENT, the oldest client of each kind it accepts.
//     That check is here.
//   - a CLIENT holds the oldest server it accepts, and makes that check itself
//     from what /api/handshake returns. Nothing here can do it for them.
//
// /api/handshake is the one contract every past and future version has to
// understand, because it is what an out-of-date client is told to update BY.
// Its shape is therefore frozen: add fields, never rename or remove one.
//
// This is a compatibility check and not a security one. A client states its
// own version, so anything that matters still depends on the login.
//
// THE RULE (the owner's, from 1.21.1, for every client and server: the web
// page, the desktop apps, the Android app, the phone's chat page, the relay):
// minor changes stay backwards compatible both ways, so that the minimums
// here and in each client can be pinned broadly. Only a major upgrade raises
// them, and the release says so.
//   - A new feature is a NEW endpoint or an optional field, never a changed
//     meaning of an existing one: an older client on a newer server goes on
//     working as it did.
//   - It also adds its name to CAPABILITIES below, so a newer client on an
//     older server can hide or disable it before anyone taps it.
//   - A client that still meets a missing endpoint (404, unknown route) fails
//     that one action gracefully: "This server does not support this yet.
//     Update the server to use it." The rest of the screen keeps working.

import { compareVersions, parseVersion } from './whatsnew.js';
import { NATIVE_WIDGETS } from './widget-native-flag.js';

export const HANDSHAKE_PATH = '/api/handshake';

/**
 * The oldest client of each kind this server accepts. '' means any.
 *
 * Raise one ONLY for a real incompatibility (a major upgrade, see THE RULE
 * above): every raise interrupts whoever is below it. Where a newer client can simply do without something, list it in
 * CAPABILITIES instead and let the client hide what is missing.
 */
export const MIN_CLIENT = Object.freeze({
  // 1.20.0-dev.1 is the first build that has this check at all. Starting
  // strict was deliberate: everything from here on can assume the other side
  // knows about the handshake. It is written as the dev build so that the dev
  // builds leading up to 1.20.0 are not refused by their own server; 1.20.0
  // itself sorts above it.
  web: '1.20.0-dev.1',
  desktop: '1.20.0-dev.1',
  // The first Android release is 1.0.0. The oldest build let in is the last
  // dev build before it, the first that knows a notification can be marked
  // quiet: an older one would buzz for everything while the owner is here.
  // Written as the dev build so the build that was tested is not shut out
  // of the server it was tested against; 1.0.0 itself sorts above it.
  android: '1.0.0-dev.10',
  // No release yet. Set this when the first one ships.
  ios: '',
});

/**
 * What this server can do, for clients newer than it. A phone app is updated
 * by a store and a server by hand, so "app newer than server" is the ordinary
 * case, not the exception: the app reads this and hides what is not listed
 * rather than refusing the server outright.
 */
export const CAPABILITIES = Object.freeze([
  'handshake',
  'pairing',
  // An app may sign in through the browser: /api/auth/app/start, the web
  // page's "Sign in … on this computer?", /api/auth/app/poll (src/app-login.js).
  'app-login',
  'mobile-push',
  // The phone app may hold its page's login itself and renew it for every
  // page it shows (POST /api/pair/page-login gives it one), instead of
  // handing the page a refresh token of its own. See src/webapp.js.
  'app-page-login',
  // Webhooks for schedules ("When called": POST /api/schedule-hook/<id>,
  // rotateHook) and signed factory webhook triggers (auth, signatureHeader,
  // timestampHeader, idempotency, ifBusy 'manager', rotate which=secret).
  // 1.21.1 has them but does not list this, so a client also accepts that
  // version (1.21.1-dev.12 and later) or the webhook fields in the data.
  'webhooks',
  // Skills installed from a GitHub link or a pasted "npx skills add" line
  // (POST /api/skills/install-from-link), remembering their source, and
  // updated from it (POST /api/skills/update-from-source).
  'skills-install-link',
  // Factory pause options: POST /api/factory-runs action 'pause' takes mode
  // 'now' (stop the turns in progress; they carry on at resume) and
  // resumeOnReset (carry on by itself once the usage window resets). An older
  // server ignores both and does a plain pause, so clients offer the choices
  // only when this is listed.
  'factory-pause-options',
  // Factory run limits: a run's summary carries loops ([{ edgeId, from, to,
  // maxRounds, used, reopened }]) and caps ({ maxMinutes, usedMinutes,
  // maxHandoffs, handoffs }), and POST /api/factory-runs action 'runLimits'
  // { id, edges: { edgeId: rounds, 0 = no limit }, maxMinutes, maxHandoffs }
  // changes them for that run only. An older server answers "Unknown factory
  // run action", so clients show the editor only when this is listed.
  'factory-run-limits',
  // Factory secrets: a factory lists secrets it may use (settings.secrets,
  // ids only); POST /api/factory-runs action 'start' takes secretPins
  // ({ secretId: PIN }, kept in memory for that run), and POST /api/secrets
  // action 'check' says whether a PIN is right without the value. An older
  // server drops the list and the PINs, and every use asks for the PIN as
  // before, so clients show the picker and the start prompts only when this
  // is listed.
  'factory-secrets',
  // The alert_user MCP tool: pushes of kind "alert" that may carry
  // urgent: true (ring until seen) or downgraded: true (the server's hourly
  // limit turned an urgent one into a normal one). Both are optional fields;
  // an app that does not know the kind shows it as an ordinary notification.
  'alert-user',
  // Factory triggers that need cards: needsCards names a board column
  // ("todo") that must hold a card for the trigger to start a run; an empty
  // one skips it (and drops queued firings). An older server drops the field,
  // so clients offer it only when this is listed.
  'trigger-needs-cards',
  // Factory usage pacing: settings.limits.paceOnly, paceCeiling and
  // paceResumeBehind (pause only when ahead of pace; resume so many points
  // behind). An older server drops them and pauses at the line as before;
  // clients show the controls only when the factory's limits carry paceOnly.
  'factory-pace-limits',
  // Server self-update says why it stopped: GET /api/update/status's update
  // carries failure ({ version, reason, at }, or null) after an update that
  // did not finish (not installed, or installed and not restarted), until the
  // next one starts. reason is the whole sentence: clients show it as it is.
  // An older server has no such field; its clients show nothing for it.
  'update-failure',
  // More than one desktop app attached as a native host at once: each keeps
  // its own pages, tunnel and homepool endpoint; new pages go to the one used
  // last (register-native-host may carry name, clientKind and version; a
  // native-host-active message marks it used). browser_open on
  // "desktop:<device>" and browser_drawer_open device pick one. An older
  // server keeps one host, the last to register.
  'browser-hosts',
  // Workers (src/workers.js, specs/workers-protocol.md): GET/POST /api/workers
  // (list, join codes, rename, allow switches, pause, labels, revoke, remove,
  // history), the {type:"workers"} push, and worker-term-* terminal messages
  // on the UI websocket. Owner only.
  'workers',
  // Who gave a chat or a terminal its title. Every pane in the session and
  // terminal lists and in the state push carries titleBy: 'person' (typed by
  // the person: held, no automatic title replaces it, and clients mark it as
  // theirs), 'auto' (Claude's), 'unknown' (from a save made before this was
  // recorded: held, not marked) or '' (nobody named it yet). "Let Claude name
  // it": POST /api/ui-sessions/<id>/auto-title and
  // /api/terminals/<id>/auto-title clear the hold and answer
  // { ok, when: 'now' | 'next-turn', title }. A rename from a client
  // (.../rename { title }) is the person's, as before. An older server has
  // neither the field nor the routes: clients then show no mark and no
  // "Let Claude name it".
  'title-by',
  // "Bring changes back" from a chat on a PC, looked at first and in the
  // background (specs/workers-protocol.md, "Bringing work back: look, choose,
  // cancel"): POST /api/workers actions 'chat-pull-preview' (what would come:
  // rows with size, large and cache marks, ticked as last chosen),
  // 'chat-pull-start' { leave, take } or { all: true } (answers at once; a
  // second start joins the running one), 'chat-pull-status' (how it is going,
  // or how the last one ended) and 'chat-pull-cancel'; progress and the result
  // as {type:"pc-pull", id, pull} on the UI websocket and the SSE event
  // 'pc-pull' { chat, pull }. An older server has only 'chat-pull', which
  // answers when the pull is over.
  'pc-pull',
  // What Crundi keeps on a worker PC, and cleaning it up. POST /api/workers
  // (owner): 'worker-storage' { id } starts a scan of that PC and answers at
  // once with the last report and its time; 'worker-storage-status' { id }
  // says how a scan or cleanup is going, or how the last one ended;
  // 'worker-storage-clean' { id, copies, confirm, stale, caches } removes
  // copies, finished or stale ones, and caches (a copy in use, or with work
  // that was not brought back, only when confirmed by name). The fresh
  // report and a cleanup's results arrive as {type:"worker-storage", id,
  // storage} on the UI websocket and the SSE event 'worker-storage'. The
  // shapes are in specs/workers-protocol.md ("Storage"). A worker without
  // the cap "storage" answers that the PC app needs an update.
  'worker-storage',
  // Urgent alerts carry alertId; the phone reports what happened to one
  // (POST /api/alerts/answer: ringing with ringMs, attended, dismissed,
  // snoozed with minutes) and alert_user waits for it. An older server sends
  // no alertId, and the phone then reports nothing.
  'alert-answers',
  // Secrets pre-authorised for one chat: GET/POST /api/secrets/chat
  // (grant with PINs and a duration, revoke, revokeAll; names and expiry
  // only), the SSE event 'chat-secrets' { sessionId, grants }, and the
  // optional allowForChat on POST /api/secrets action 'approve'. PINs in
  // memory only; secret_run from that chat uses them, secret_get never. An
  // older server has none of it, so clients show the lock, the menu entry
  // and the "Allow for this chat" choice only when this is listed.
  'chat-secret-preauth',
  // Passphrases: every secret in GET /api/secrets and every secret request
  // carries lock ('pin' = 6 digits, 'passphrase' = any text) and
  // needsUpgrade. New secrets (action 'add') take a passphrase of at least 8
  // characters, not digits only; old 6-digit PINs still open their secrets.
  // Clients show a text field instead of the 6-digit one for a passphrase,
  // and a passphrase field when creating. An older server has only PINs.
  'secret-passphrase',
  // Edit a secret: POST /api/secrets action 'edit' { id, pin (the current
  // lock), newPin?, value?, name?, description? }. Re-locking needs a
  // passphrase as above. An older server answers "Unknown secrets action".
  'secret-edit',
  // Upgrade an old lock on use: approve, check, reveal, the chat grant and
  // the factory start say needsUpgrade / upgradable when the lock just given
  // is an old one; the client then offers "set a passphrase" right there and
  // sends action 'edit' with that lock and a newPin.
  'secret-upgrade',
  // Claude Code's own summaries in a chat. 'chat-recap': a session gets
  // `recap` {text, at, why} after sitting idle 5 minutes or being resumed,
  // with a 'recap' event and POST /api/ui-sessions/:id/dismiss-recap.
  // 'chat-aside': POST /api/ui-sessions/:id/aside {question} answers from
  // the conversation without adding to it. Field-only, no capability needed:
  // tool entries may carry `group` and `groupSummary` (a batch's one-line
  // label), and an agent `progress` (its model-written status line).
  'chat-recap',
  'chat-aside',
  // The owner's voice assistant (specs/voice-assistant.md): /api/voice/*
  // (settings, turn with optional locked, warm, speak, voices, transcribe
  // with optional ?locked=1) and the WebSocket /api/voice/listen, which takes
  // optional ?encoding=linear16&sample_rate=N for raw PCM (a browser's WebM
  // needs neither). An older server has none of it, so a client offers voice
  // (and its spend in the usage view) only when this is listed.
  'voice-assistant',
  // Speech streamed as it is made: POST /api/voice/speak?stream=1 answers
  // raw 16-bit mono PCM (audio/L16, rate in X-Sample-Rate) piped from
  // Deepgram. An older server ignores ?stream and sends a whole mp3, so a
  // client streams only when this is listed.
  'voice-tts-stream',
  // GET /api/voice/account-usage: what Anthropic reports the whole account
  // has cost this billing month (an Admin API key in Voice assistant
  // settings); clients show it only when this is listed.
  'voice-account-usage',
  // The voice assistant's memory (Phase 2): GET/POST /api/voice/memory (the
  // notebook's files), GET /api/voice/memory/search?q=.
  'voice-memory',
  // Phase 6: a turn's reply may carry phoneActions, e.g.
  // { type: 'background-listening', minutes } (0 = off), for the phone to do.
  'voice-phone-actions',
  // Talking over Cru: /api/voice/listen's 'ready' carries echoFilter: true,
  // and the stream takes { type: 'saying', text } / { type: 'said' } so audio
  // keeps flowing while Cru speaks with its own words dropped. A client
  // checks the 'ready' flag (an older server just pauses, as before).
  'voice-barge-in',
  // GET /api/voice/cues (the "one moment, Sir" clips for the voice in use)
  // and GET /api/voice/cues/clip. An older server has neither: a client
  // plays no cue, or says it with the device's own voice.
  'voice-cues',
  // POST /api/voice/cancel stops the turn in progress (the owner's "scratch
  // that" or the x); a cancelled /api/voice/turn answers { ok: false,
  // cancelled: true, acted } with 200. The listen socket sends
  // { type: 'discard' } for a phrase the owner cancelled, and takes
  // { type: 'discard' } to drop what it has heard so far.
  'voice-cancel',
  // Cru's volume (settings.volume, set_volume) and the voice screen's Compact button (POST /api/voice/compact).
  'voice-volume',
  'voice-compact',
  // GET /api/voice/history: Cru's turns as chat messages (the voice screen's chat view).
  'voice-history',
  // Keyboard mode: /api/voice/listen?keyboard=1 carries reports and settings only (no mic, no Deepgram).
  'voice-keyboard',
  // Cru's unread reports: GET /api/voice/unread, POST /api/voice/seen, SSE 'voice-unread' {count}; pushes carry cruChat (open Cru's chat view), not the inbox.
  'voice-unread',
  // Cru's own tickers and triggers (src/voice/wakeups.js): GET /api/voice/wakeups,
  // POST /api/voice/wakeups { id, action: 'enable'|'disable'|'delete' }, SSE 'voice-wakeups'.
  'voice-wakeups',
  // The owner's voice (src/voice/speaker.js): GET /api/voice/speaker,
  // POST /api/voice/speaker/enrol (one phrase, audio/wav or audio/L16;rate=N;
  // ?restart=1 starts over), POST /api/voice/speaker/finish, DELETE
  // /api/voice/speaker; settings ownerOnly. Utterances on /api/voice/listen
  // carry owner (true/false/null); /api/voice/turn takes typed:true for typed
  // text and answers with speaker { owner, unrecognised }.
  'voice-speaker',
  // Short replies (voice/speaker.js ENROL_WORDS): GET /api/voice/speaker adds
  // shortWords { trained, words, clips, at }, wordPrompts, wordRepeats,
  // minWords; POST /api/voice/speaker/words?word=N[&restart=1] (one reply said
  // a few times, audio as for enrol), POST /api/voice/speaker/words/finish,
  // DELETE /api/voice/speaker/words. With them taught, a bare "yes" is checked.
  'voice-short-words',
  // Cru's live screen (voice/screen.js): GET /api/voice/screen -> { screen },
  // POST /api/voice/screen/close, POST /api/voice/screen/event { text } (a
  // tap on Cru's page, answered as a turn), and { type: 'screen', screen } on
  // /api/voice/listen whenever it changes (screen null: gone).
  'voice-screen',
  // Cru's UI over the whole content area of the Cru screen: `full: true` on
  // the screen (show_screen / update_screen full), the bottom bar kept; the
  // top bar's button POSTs /api/voice/screen/normal (back to the normal view,
  // the content kept as the panel). Older clients just show the panel.
  'voice-screen-full',
  // POST /api/voice/screen/full: the live panel's expand button puts it back
  // over the whole content area (not in kid mode, not a video).
  'voice-screen-expand',
  // Cru's replies carry what it showed in them (voice/reply-media.js):
  // media: [...] on /api/voice/turn, on a 'report', and on each turn of
  // /api/voice/history: pictures, video, audio, files to download, frames
  // (stored under the chat-media session 'cru-voice') and cards (blocks).
  // Older clients just show the words.
  'voice-reply-media',
  // Cru moves the owner's Crundi page (voice/ui-nav.js, desktop and web
  // only): POST /api/voice/turn takes page (the page's own id); the move is
  // the owner SSE event 'cru-ui' { id, page, project?, tab?, chat?, card?,
  // node?, file?, widget?, highlight?, note? }, acted on by that page alone,
  // which answers POST /api/voice/ui/ack { id, ok, error?, found?, where? }.
  'voice-ui-nav',
  // POST /api/voice/turn takes requestId: the same id sent again (a resend
  // after a dropped connection) gets that turn's result, never a second run;
  // a turn that finds Cru busy waits for it (up to 3 min) instead of
  // answering "Still answering the last request".
  'voice-turn-id',
  // Cru says things during its turn, each as its own message (voice/say-now.js):
  // POST /api/voice/turn takes sayNow: true (with its requestId); each line comes
  // as { type: 'update', requestId, id, speak } on /api/voice/listen, and the
  // screen whose request it is answers POST /api/voice/update/ack { id, how:
  // 'said' | 'shown' | 'cut' } once said. The turn's answer carries them all
  // (updates: [{ id, speak, at }]); /api/voice/history turns carry updates:
  // [text]. Reports send them as reports before the report. A screen without
  // sayNow gets them in front of the reply's words.
  'voice-say-now',
  // Cru's background-listening order (set_background_listening, confirmed on
  // any client) also goes to every open app as the owner SSE event
  // 'voice-phone-action' { type: 'background-listening', minutes } (0: off).
  'voice-phone-action-push',
  // Cru's thinking effort: settings effort (low|medium|high|xhigh|max,
  // default low), efforts, and models[].efforts / apiDefaultEffort; set with
  // POST /api/voice/settings { effort }, or by voice (set_voice_setting effort).
  'voice-effort',
  // Kid mode (voice/kid.js): GET /api/voice/kid, POST /api/voice/kid/pin
  // { pin } | { remove }, /kid/start { by }, /kid/exit { pin } (429 locked),
  // /kid/play (game events -> { reflex }), GET /kid/progress?range=&area=,
  // POST /kid/progress/reset, GET|POST /kid/games, GET|DELETE /kid/friend;
  // settings kidMode, kidVoice, kidSpeechRate, kidReflex, kidChattiness,
  // kidPauseMs, kidGames; SSE 'voice-kid', socket { type: 'kid' },
  // { type: 'game-command' }, desktop { type: 'kid-mode' }.
  'voice-kid',
  // Which device shows the kid screen (voice/kid-screen.js): kid mode's state
  // (GET /api/voice/kid, /kid/start's answer, SSE 'voice-kid', socket
  // { type: 'kid' }, desktop { type: 'kid-mode' }) has screen { page, device,
  // kind: 'pc'|'web'|'' }. A PC client says its window on /ws ?page=<id>
  // (&device=<the PC's name>); POST /kid/start { by, page? }. Started away
  // from a PC client, the PC client used last shows it; none connected:
  // 409 { ok: false, error } (kid-screen.js NO_PC), not started. Only an
  // older PC client (no page) to show it: /kid/start's answer has note
  // (kid-screen.js OLD_PC, "If it does not appear, update the PC client.").
  'voice-kid-screen',
  // Cru on its own (voice/autonomy.js, jobs.js): settings away { on, allow }
  // and awayClasses [{ id, label }]; /api/approvals items with source 'cru'
  // (choices yes/no) answered by POST /api/voice/ask { id, choice };
  // POST /api/voice/away/stop { everything } (stop everything);
  // GET /api/voice/jobs -> { jobs }, SSE 'voice-jobs'; push tag 'cru-ask'.
  // The heartbeat is a built-in ticker (id 'heartbeat', builtin: true) in
  // /api/voice/wakeups: it can be switched off, not deleted.
  'voice-away',
  // Files for Cru (voice/attachments.js): POST /api/voice/attach { name, type,
  // data (base64), preview? (base64 JPEG of a picture, up to 4 MB), from } ->
  // { ok, id, name, kind, size }; GET /api/voice/attach?id=&preview=1 (the file);
  // POST /api/voice/turn takes attachments: [id] and refs: [text] (a dragged
  // card or file: "[Kanban Task ID: …]"); the history shows them as lines
  // "[The owner attached: "name" (kind, …), id att_…]" / "[The owner dropped in: …]".
  'voice-attach',
  // The PC lock (one PIN with kid mode): GET /api/lock -> { on, mode
  // ('visible'|'full'), since, by, pinSet }; POST /api/lock/start { mode, by };
  // POST /api/lock/unlock { pin } (429 locked out); POST /api/lock/end (from
  // the owner's other device, no PIN); SSE 'pc-lock', desktop { type: 'pc-lock', lock }.
  'pc-lock',
  // Voice mode in a chat: the composer's mic sends "voice input: …" (spoken
  // through /api/voice/listen), and the chat's 'voice-say' events (Claude's
  // speak tool) are said aloud by the screen in voice mode, through
  // /api/voice/speak. Shown only when the voice assistant has a Deepgram key.
  'chat-voice',
  // Crundi's own inbox (contract at the top of src/inbox-store.js):
  // GET /api/inbox?limit=&before=, POST /api/inbox/read { ids } | { all },
  // POST /api/inbox/delete { ids } | { allRead }, GET /api/inbox/media/<id>/<name>,
  // and the SSE event 'inbox' { type, unread, item? }. Pushes may carry
  // inboxId. An older server has none of it, so a client shows the inbox
  // only when this is listed.
  'inbox',
  // Homepool, the shared exit (docs/homepool.md): GET/POST /api/homepool for
  // the owner's screen (networks, nodes, access keys, requests from chats),
  // POST action 'self-node' for this device's own node key, and the node
  // socket /api/homepool/node. A client shows Settings › Homepool and "Share
  // this connection" only when this is listed.
  'homepool',
  // Managers, departments and branches in factories (docs/factory-branches.md).
  // A definition may carry: on a roster entry role: 'manager' and department;
  // on a node of type 'manager' employeeId (a manager's own node; the
  // Director's has none) and branches: [{ id, name }], each an output handle
  // of that node. A run's summary carries branches: [{ nodeId, rosterId,
  // name, status, unread, list: [{ id, name, out, round }] }], a token may be
  // 'idle' (a manager waiting for its branches) and carry branch: { home,
  // id, round }, and factory_handoff takes send: [{ branch, message }]. All
  // optional: a factory without them is stored and run exactly as before.
  // An older server drops those fields when saving and runs no branches, so
  // a client offers the manager role and branches only when this is listed.
  'factory-branches',
  // Phase 7a (docs/build/redesign-7a.md, 1.5), in this order:
  // A manager's Finish may lead on to a step of its parent's branch, not only
  // back to the parent; a route back into a finished department starts its
  // next round. An older server refuses such a factory (finish-not-parent):
  // it stores it as a draft to fix and does not start it. A client offers
  // connecting a Finish onward only when this is listed.
  'factory-finish-onward',
  // A roster entry may carry autocompact: a whole number of tokens from
  // 100000 to 1000000 (absent = Auto, Claude Code's own setting); that
  // employee's chats launch with --autocompact <n>. POST /api/factories save
  // refuses any other value with the reason. An older server drops the field.
  'factory-autocompact',
  // GET /api/factory-runs/get and each row of GET /api/factory-runs carry an
  // optional view (short, line, lineTone, figures, tree, out, returns,
  // waiting, departments, and the optional working: true only while somebody
  // is at work on a step, false when only a Wait, an Ask me, a permission or
  // a join is out; the list rows only short, line, lineTone, working and
  // figures), and every run summary a short id ("r7": the run's place among
  // its factory's runs, the one short id every client shows) and the optional
  // canDiff (the worktree is there to read the diff from); the run alone also
  // an optional edgeCounts ({ edgeId: times taken }) and, on each of its
  // history lines, an optional at (when it was made). GET /api/factories
  // rows carry an optional stepCount (nodeCount without Start and End), GET
  // /api/factories/get an optional tree, autocompactSizes and modelWindows.
  // The Director chat's waitingOn may hold kind 'factory'. Without it a
  // client keeps today's run screens.
  'factory-run-view',
  // POST /api/factory-runs action 'permission' { id, runId, allow, scope:
  // 'once' | 'run', note? }: the person decides a request that went up to the
  // Director. Whoever answers first, the person or the Director, decides.
  'factory-person-permission',
  // POST /api/factories/dry-run { definition, state?, log?, action } → { ok,
  // state, log, needs }: one pure step of the engine, no run, no disk, no
  // chat. The client sends back the state and the log it holds; the answer's
  // log is that log plus this step's lines. Each needs entry carries the
  // engine's requirements spread flat and whole under `requirements`.
  'factory-dry-run',
  // GET /api/kanban: a card whose kanban trigger started a run carries
  // run: { id, short, status, line, tone } (read side only, nothing stored).
  'kanban-card-run',
  // Files: New folder and Rename (POST /api/files/mkdir { project, dir, name }, /api/files/rename { project, file, name };
  // docs/build/redesign-7b.md 3.5). An older server answers 404, so clients show the two only when this is listed.
  'files-rename',
  // Git, several repositories (docs/build/redesign-7b.md 3.1, 3.2): GET /api/git/repos [since, fresh]
  // → { ok, rev, truncated, repos: [entry] } or { ok, same: true, rev }; an optional `repo` (a
  // repository's top, from the project's root) and `worktree` on every /api/git/* route; info
  // answers today's fields plus one entry spread in and files[] rows with from, conflict,
  // submodule, binary. Without it a client shows the root repository only and never sends `repo`.
  'git-repos',
  // Git, the rest of 3.2 and 3.3: graph (lanes laid out here), refs, stash, compare, file-history,
  // blame, conflicts, conflict, op; diff and show with parts=1; POST /api/git/do { act, token? },
  // /api/git/preview, /api/git/cancel; events git and git-op. Without it a client keeps today's
  // routes and says the server does not support the rest.
  'git-graph',
  // A commit as an act (F201): POST /api/git/do { act: 'commit', message, all? } runs as a job (op, events
  // git-op) that can be cancelled while a hook runs, answering busy behind it like the others. Writes stop
  // after 30 minutes. Without it a client commits by POST /api/git/commit, as before, with no Cancel.
  'git-commit-act',
  // The branch an act was asked on, and a merge's other parent. POST /api/git/do cherry-pick and revert take an optional
  // `on` (the branch checked out when the person was asked, '' for none): another one now is a question with code
  // 'stale', like merge's `into`. GET /api/git/show?parts=1&against=<a parent> lists the files against that parent and
  // answers commit.against. An older server ignores both: a client that gets no `against` back asks compare instead.
  'git-asked-on',
  // Files guarded on the server (contract 1): GET /api/files/read
  // answers rev (16 hex of the sha-256 of the bytes); POST /api/files/write takes base (that rev,
  // or 'none' for a new file only) and answers 409 code 'stale' or 'gone' instead of writing over
  // a newer copy, with the new rev when written; POST /api/files/upload takes fresh: true and
  // answers 409 code 'exists' instead of replacing a file, and takes an empty file (data '');
  // POST /api/files/transfer refuses more than 200 items (400 'too-many') instead of cutting.
  // An older server ignores base and fresh, so clients list the folder or compare first there.
  'files-guard',
  // A project's own icon, uploaded by the owner (src/project-icon-routes.js):
  // PUT /api/project-icon/own?project=<alias> with the picture's bytes (PNG,
  // JPEG, WebP, SVG or ICO, square, 2 MB at most; 413 past it, 400 with the
  // reason, 403 for a collaborator, 404 for an unknown project) →
  // { ok, icon, iconSource: 'own' }; DELETE the same address → { ok, icon:
  // url | null, iconSource: 'found' | null }. Projects in GET /api/projects
  // and the state may carry iconSource ('own' | 'found') and, for the owner,
  // iconFoundAt (the found file's path inside the project). The picture is
  // fetched through the same GET /api/project-icon address as before, so an
  // older client shows it with no change. A client offers "Icon…" only when
  // this is listed; otherwise it says the server does not support it.
  'project-icon-own',
  // Each chat in GET /api/ui-sessions may carry projectName, its project's
  // display name (absent where the project is unknown). The compact chat page
  // shows it and draws the project's letters from it, as the workbench does;
  // without it (an older server) it falls back to the alias.
  'chat-project-name',
  // Every chat is launched with --allow-dangerously-skip-permissions (unless
  // Claude Code refuses it, as root), so Bypass checks can be switched on in a
  // running chat. The snapshot, meta() and GET /api/ui-sessions carry bypass:
  // { ok: true } | { ok: false, why } (the words to grey the item with). POST
  // .../permission-mode { mode: 'bypassPermissions' } in a collaborator's chat
  // by the collaborator: 403 "Only the owner can turn this on". Without it
  // (an older server) a client says "This server cannot switch to it in a
  // running chat".
  'chat-launch-bypass',
  // GET /api/chat-defaults → { ok, permissionMode, autocompact }; POST the
  // same with either field → the record (owner only, 403 for a collaborator;
  // 400 for a value it does not take). permissionMode: '' (Claude Code's own
  // setting) or default | acceptEdits | plan | auto | dontAsk |
  // bypassPermissions; autocompact: '' | 'auto' | 100000..1000000. An SSE
  // 'chat-defaults' event carries the record when it changes. A create with no
  // permissionMode takes the default (not a collaborator's, a factory's or a
  // scheduled job's chat), so an older client's launcher gets it too.
  'chat-defaults',
  // GET /api/chat-models → { ok, models: [{ id, full, name, description,
  // efforts, window }], source: 'claude' | 'fallback' }: the account's models
  // from Claude Code's initialize answer (default and older ones left out),
  // or the fallback four before any chat has started.
  'chat-models',
  // POST /api/ui-sessions/<id>/effort { effort: low|medium|high|xhigh|max }
  // → { ok, effort, nextTurn? } (400 for another value; nextTurn: true when a
  // turn is running, Claude Code applies it from its next request). Chats
  // carry effort and perTurnEffort (true: an effort change keeps the prompt
  // cache; false after Claude Code fell back) in the snapshot and meta events.
  // POST .../model answers nextTurn too while working.
  'chat-effort',
  // POST /api/ui-sessions/<id>/ultracode { on } → { ok, ultracode,
  // ultracodeAvailable, nextTurn? }; 409 "Not available on this model" when
  // the model has none. Chats carry ultracode and ultracodeAvailable (asked
  // again after a model change). Measured on 2.1.347: switching it keeps the
  // prompt cache (docs/build/redesign-3.md, 2.7).
  'chat-ultracode',
  // POST /api/ui-sessions/<id>/autocompact { window: 'auto' | '' |
  // 100000..1000000 } → { ok, autocompact, from: 'next-start' }: the choice is
  // stored with the chat (and its parked pane). Since phase 4 nothing launches
  // with it (no chat or terminal gets --autocompact; the window is Claude
  // Code's own setting): a phase 4 client sends live: true instead
  // ('chat-autocompact-live'). Owner only since phase 4 (403 "Only the owner
  // can change this"). Chats carry autocompact.
  'chat-autocompact',
  // Chats carry modelId (the resolved model) and context: { tokens, window,
  // compactAt } (compactAt: where Claude Code compacts), in the snapshot and
  // a meta event when it changes; asked after start, each turn's result, a
  // compaction and a model change, never mid-turn or on a timer.
  'chat-context',
  // The state event is { type: 'state', state, since }; snapshot, meta() and
  // each chat of GET /api/ui-sessions (and the SSE state) carry workingSince
  // (ms, 0 unless working): the header's "Working 0:42" counts from it.
  'chat-working-since',
  // waitingOn: null | { kind, words, code, target, more } in the snapshot, a
  // meta event when it changes, and each chat of GET /api/ui-sessions: what
  // the chat has stopped for, in the design's words (src/chat-waiting.js;
  // kinds permission, question, plan, homepool, pc, task, limit). code is the
  // end of words a client sets in mono. The needs-input notification says the
  // same words.
  'chat-waiting-on',
  // Every entry carries at (ms): live entries when emitted, history from the
  // transcript's timestamps, subagents' entries too. The clients' day
  // markers; history without it (an older server) has no markers.
  'chat-times',
  // POST /api/ui-sessions/<id>/icon and /api/terminals/<id>/icon { name,
  // color } → { ok, icon } (name one of the picker's ids, '' clears it; color
  // '' as O8 decided; 400 for an unknown one; a collaborator only on their own
  // chat, 403 otherwise). icon: { name, color } (absent when none) on chats
  // and terminals in GET /api/ui-sessions, the SSE state (parked panes too),
  // the snapshot, meta events and the rows of /api/ui-sessions/resumable.
  // Kept by chat id: a restart, a park and a resume keep it; Claude's renames
  // never touch it.
  'chat-icons',
  // A homepool request made from a chat is an entry in it: { kind:
  // 'homepool', requestId, req: { kind, name, networks, reason, project },
  // networks: [{ id, name }], status: 'pending' | 'approved' | 'refused',
  // decided?: { by: 'chat' | 'settings' | 'approvals', key } }, patched when
  // decided wherever. POST /api/homepool { action: 'request-decide', by:
  // 'chat' } records where. GET /api/approvals lists pending ones as source
  // 'homepool' (sessionId, title, detail); POST /api/approvals { source:
  // 'homepool', id, approve } decides them, a dismiss refuses. The chat's
  // waitingOn says "Waiting for you: homepool access".
  'homepool-in-chat',
  // A scheduled message added, cancelled, sent or dropped is announced: an SSE
  // event 'chat-schedule' { projects, chats } to the owner's pages, and a
  // { type: 'schedule', mine } event in the stream of every live chat of that
  // project (mine: one of its own changed). A client refreshes its rows on it;
  // an older server sends neither, so a client also reloads after its own
  // actions and when a turn ends, as before.
  'chat-schedule-events',
  // An ended chat's snapshot carries exitCode (a number, or null when the
  // process gave none), so the transcript says "This chat's Claude has ended
  // (code 1)" after a reload as well as on the exit event's own code.
  'chat-exit-code',
  // The phones' live cards (the silent 'state' push and GET
  // /api/push/mobile/states) carry the chat's own icon (chat.icon: { name,
  // color }) and what it waits on (chat.waitingOn, as the chat has it), both
  // absent when there is none; a change of either sends the card again. A
  // working chat waiting on the owner (homepool, a PC) is sent as needs-input.
  'live-card-waiting-on',
  // A chat's title changing (a rename by anyone, a title Claude gave it, or
  // one given back) is also a { type: 'meta', title, titleBy, long? } event in
  // that chat's stream, so a page showing only this chat follows it; an older
  // server sends none and the page keeps the title it loaded with.
  'chat-rename-meta',
  // Phase 4 (docs/build/redesign-4.md, 2.6). Parked rows (the state's
  // terminals, kind 'parked') carry gauge: { tokens, model, modelName, window,
  // compactAt, lastUsedAt } (window 0: the model is not known; compactAt 0:
  // no auto-compact tick) and long: { tokens } (over 100k; size only, the
  // owner's O2), for a chat or Claude terminal with a conversation; tokens
  // and heavy stay as before. /api/ui-sessions/resumable rows carry model,
  // modelName, window, compactAt, lastUsedAt and long. GET /api/panes/<id> →
  // { ok, pane: <the parked row, with icon> }, 404 "This pane is not parked".
  'parked-gauge',
  // POST /api/ui-sessions/<id>/autocompact { window: 'auto' | 100000..1000000,
  // live: true } sends Claude Code's /autocompact to the chat: it applies at
  // once and becomes Claude Code's setting for every chat and terminal of that
  // model. Idle → { ok, autocompact, from: 'now', said, context } (said:
  // Claude Code's words, also one notice entry in the chat, live and from
  // history, command: 'autocompact'); working → { ok, autocompact,
  // from: 'turn-end' } and sent when the turn ends (the last pick wins).
  // 403 for a collaborator; 409 when CLAUDE_CODE_AUTO_COMPACT_WINDOW is set.
  // context also carries max (the window in force), source ('settings',
  // 'env', or 'model-default' for Auto, Claude Code's 'experiment' included)
  // and raisedFrom (when Claude Code raised this conversation's window).
  'chat-autocompact-live',
  // GET /api/claude-autocompact → { ok, models: [{ id, full, name, window,
  // value: 'auto' | n, from: 'model' | 'all' | 'none' }], env: n | null,
  // sizes } (Claude Code's saved window per model; env: the server's
  // CLAUDE_CODE_AUTO_COMPACT_WINDOW, which then wins); POST { model, value }
  // saves it as /autocompact would and answers the same. Owner only (403
  // "Only the owner can set this"); a settings file that is not valid JSON
  // → 409 { ok: false, invalid: true, error }. SSE 'claude-autocompact' with
  // the same answer after any change (Settings, or a chat's /autocompact).
  'claude-autocompact-settings',
  // GET /api/homepool names the chat of each request, and of each key for
  // one chat, as chatTitle (its long title, else its title), while the server
  // knows that chat; absent otherwise. Settings › Homepool shows it in place
  // of the chat's id; an older server has no chatTitle and the id stays.
  'homepool-chat-title',
  // Cru's workings (phase 5, C2): each turn's steps (tool calls and their
  // results) are kept with it. POST /api/voice/turn answers workings: [{ tool,
  // what, ok, result, ms }] (result the first 400 characters; at most 40,
  // then "and N more"); GET /api/voice/history's turns carry workings when
  // they took steps; SSE 'voice-step' { requestId, i, tool, what } when a step
  // starts and { requestId, i, ok, ms } when it ends, to the owner's pages.
  // An older server sends none of these, and Cru shows no Workings rows.
  'cru-workings',
  // Phase 6 (docs/build/redesign-6.md 1.3): a widget names a short value shown
  // beside its title in its header ("3 of 4"). publicMeta (GET /api/widgets and
  // the doc's widget) carries meta: a template string or { source, path,
  // format }, worked out by the client from the data it already has; the chip
  // may carry tone { path, map, else } for its status dot; a complex widget's
  // frame may post { t: 'meta', text } (crundi.meta). An older server sends no
  // meta, and the header shows the title alone, as before.
  'widget-meta',
  // Phase 7c: GET /api/maintenance also lists a task this machine has but
  // cannot run, available: false with reason (why, in words). An older server
  // leaves such a task out.
  'maintenance-reason',
  // Phase 7c: a service in the state push and in GET /api/services carries
  // createdByName, the name of the collaborator who registered it ('' for the
  // owner's own, and never sent to a collaborator). An older server says only
  // byCollaborator, and the clients then say "a collaborator".
  'service-created-by',
  // Phase 7c: GET /api/whatsnew carries palette, the colours (token name to
  // value) a step's art may use, so a client that draws the art itself does
  // not keep its own copy. An older server has none and the client's own are used.
  'whatsnew-palette',
  // POST /api/forwards takes replace: true: the forward of that name, if there
  // is one, becomes the one asked for in one step (its watch goes with it, and
  // its project and description where the body names none). Refused, it is as it
  // was. A collaborator's public one answers 202 pendingApproval as before, and
  // the old one stands until the owner approves, which makes the change. An
  // older server ignores the field and answers that the name is in use: there
  // the old one is removed first and made again when the new one is refused or
  // waits for the owner.
  'forward-replace',
  // Phase 4 (docs/build/next-4.md B, C): worktrees under each project. Each
  // project in /api/projects and /api/state carries worktrees (how many, for
  // the rail's arrow; the owner's only), a worktree's chat, terminal or
  // service keeps project (alias for a service) its project's own and carries
  // worktree { alias `<project>@<id>`, id, branch } beside it, and
  // GET /api/worktrees, GET /api/worktrees/remove, POST /api/worktrees/do and
  // the `worktrees` event are there. Without it a client asks nothing and
  // shows nothing extra.
  'worktrees',
  // Card 60a28b402c67eb2b: the stash-save act takes what: 'staged' | 'unstaged' (the Changes section: unstaged
  // changes and untracked files) and files: [paths], stashing only that part and leaving the other exactly as
  // it is (docs/build/redesign-7b-engine.md). An older server ignores what and files and stashes everything,
  // so a client offers the parts only with this.
  'git-stash-parts',
  // (widgets-native comes after widget-meta: NATIVE_CAPABILITY below, named only while native widgets are on.)
]);

/**
 * Phase 6b (docs/build/redesign-6.md 2.2, 4, D3, D4): native widgets, a widget.json with a view of
 * Crundi's components that each client draws itself, with no frame. GET /api/widgets/doc for one adds
 * kind: 'native', view (linted and normalised; null with problems and error when the lint refuses it),
 * chipView, when, state, storeDefaults, density and voice (Crundi's voice is set up: a speak action uses
 * POST /api/voice/speak, else the device's), and keeps html: a page saying the widget needs a newer
 * Crundi, which an older client shows in its frame. publicMeta gains kind ('native' or 'complex').
 * POST /api/widgets/upload { project, id, name, mime, data } keeps a capture in the widget's files
 * ({ ok, file: { ref, name, size, mime, at, path } }); GET (and HEAD) /api/widgets/file?project&id&path
 * [&download=1] serves a file of the widget's folder, its files or its project, nothing else.
 * /api/widgets/call's prompt takes attach: [refs]; manifest actions gain the write kinds sqlite and file
 * (approved once). widget_set_data takes store; widget_get returns store and files. An older server has
 * no native widgets, so a new client never meets one there.
 *
 * Named in the handshake, after widget-meta, only while NATIVE_WIDGETS (src/widget-native-flag.js) is on;
 * the 6b hook round turns it on. Off, none of the above is served.
 */
export const NATIVE_CAPABILITY = 'widgets-native';

/** The capabilities this server names now: CAPABILITIES, and widgets-native while native widgets are on. */
export function serverCapabilities() {
  return NATIVE_WIDGETS ? [...CAPABILITIES, NATIVE_CAPABILITY] : [...CAPABILITIES];
}

const KINDS = new Set(Object.keys(MIN_CLIENT));

/**
 * MIN_CLIENT, with anything in CRUNDI_MIN_CLIENT laid over it
 * ("web=1.20.0,desktop=1.19.30"). That variable is for trying the refusal out
 * on a dev server without editing this file; a release sets MIN_CLIENT.
 */
export function readMinimums(env = process.env) {
  const out = { ...MIN_CLIENT };
  for (const part of String(env.CRUNDI_MIN_CLIENT || '').split(',')) {
    const [kind, version] = part.split('=').map((x) => (x || '').trim());
    if (KINDS.has(kind) && parseVersion(version)) out[kind] = version;
  }
  return out;
}
const ACTIVE = readMinimums();

// How each client names itself in its User-Agent. The desktop ones are what
// Electron writes unasked (productName/version), which is why clients released
// before this file existed can still be told apart and gated.
const UA_MARKS = [
  [/\bCrundiAndroid\/(\S+)/, 'android'],
  [/\bCrundiIOS\/(\S+)/, 'ios'],
  [/\bCrundiClient\/(\S+)/, 'desktop'],
  [/\bCrundi\/(\S+)(?=.*\bElectron\/)/, 'desktop'],
];

/** 'android-play/1.2.0' -> { kind: 'android', flavor: 'play', version: '1.2.0' }, or null. */
export function parseClientTag(tag) {
  const m = /^([a-z]+)(?:-([a-z0-9]+))?\/([0-9A-Za-z.+-]{1,40})$/.exec(String(tag || '').trim());
  if (!m || !KINDS.has(m[1])) return null;
  return { kind: m[1], flavor: m[2] || '', version: m[3] };
}

/**
 * Who is calling, from what the request says about itself.
 *
 * @returns {{ kind: string, flavor: string, version: string, web: string }}
 *   kind is '' for a caller that does not say (curl, the MCP bridge, a hook, a
 *   page from before this existed). Those are never refused: there is nothing
 *   to compare, and refusing them would break every script on the machine.
 *   `web` is the version of the PAGE, which a desktop or phone shell carries as
 *   well as its own, since the page inside it can be stale independently.
 */
export function identifyClient(req) {
  const headers = (req && req.headers) || {};
  let query = null;
  try { query = new URL(req.url, 'http://localhost').searchParams; } catch { /* no url */ }

  // An explicit tag wins: a header for ordinary calls, a query parameter for
  // sockets and for anything that cannot set a header.
  const tagged = parseClientTag(headers['x-crundi-client']) || parseClientTag(query && query.get('client'));
  const web = cleanVersion(headers['x-crundi-web'] || (query && query.get('web')) || '');

  if (tagged && tagged.kind !== 'web') return { ...tagged, web };
  if (tagged) return { kind: 'web', flavor: '', version: tagged.version, web: tagged.version };

  const ua = String(headers['user-agent'] || '');
  for (const [re, kind] of UA_MARKS) {
    const m = re.exec(ua);
    if (m) {
      const flavor = kind === 'android' ? ((/\bCrundiAndroid\/\S+ \((play|github)\)/.exec(ua) || [])[1] || '') : '';
      return { kind, flavor, version: cleanVersion(m[1]), web };
    }
  }
  if (web) return { kind: 'web', flavor: '', version: web, web };
  return { kind: '', flavor: '', version: '', web: '' };
}

function cleanVersion(v) {
  const s = String(v || '').trim().replace(/^v/, '');
  return parseVersion(s) ? s : '';
}

const below = (version, minimum) => !!minimum && (!version || compareVersions(version, minimum) < 0);

/**
 * Why this client is refused, or null if it is welcome.
 *
 * A shell is checked twice: itself against its own minimum, and the page it is
 * showing against the web minimum. The shell is reported first, since updating
 * it is the slower of the two and the one somebody has to do by hand.
 */
export function refusalFor(client, minimums = ACTIVE) {
  if (!client || !client.kind) return null;
  if (client.kind !== 'web' && below(client.version, minimums[client.kind])) {
    return { kind: client.kind, flavor: client.flavor || '', version: client.version, minimum: minimums[client.kind] };
  }
  if (client.web && below(client.web, minimums.web)) {
    return { kind: 'web', flavor: '', version: client.web, minimum: minimums.web };
  }
  return null;
}

// What an out-of-date client must still be able to reach: the page and its
// files (the refusal is drawn by the page), the handshake, and signing in.
// Everything else under /api, and the socket, is closed to it.
const OPEN_PREFIXES = ['/api/auth/'];

/** Does the gate apply to this path at all? */
export function isGated(path) {
  if (path === HANDSHAKE_PATH) return false;
  if (path === '/ws') return true;
  if (!path.startsWith('/api/')) return false;
  return !OPEN_PREFIXES.some((p) => path.startsWith(p));
}

/**
 * The ways of signing in that are not pairing: Telegram, a password, a
 * collaborator's phrase, first-run setup. Renewing, signing out and asking
 * which methods exist are not sign-ins and are not listed.
 */
const SIGN_IN_PATHS = new Set(['/api/auth', '/auth/telegram/callback', '/api/auth/webapp', '/api/auth/password', '/api/auth/collab', '/api/auth/setup', '/api/auth/oauth/start', '/api/auth/oauth/exchange', '/api/auth/oauth/poll']);

/**
 * Is this the phone app trying to sign in some way other than pairing?
 *
 * The app is two logins tied to one device: the page it shows, and its own,
 * which is what notifications, bubbles and replies run on. Pairing makes
 * both. A password typed into the page makes only the first, and what you
 * get is an app that looks signed in and does half its job: no notification
 * arrives, every bubble says the chat cannot be found. So the app has one
 * way in, and anything else is refused here rather than left to half-work.
 */
export function isUnpairedSignIn(req, path) {
  return SIGN_IN_PATHS.has(path) && identifyClient(req).kind === 'android';
}

export const PAIR_REQUIRED = {
  ok: false,
  code: 'pair_required',
  error: 'The Crundi app signs in by pairing. On another device, open Settings, then Phone app, press Connect, and scan the picture with this app.',
};

/** The body of a refusal, the same on HTTP and in the handshake. */
export function refusalBody(refusal, serverVersion) {
  return {
    ok: false,
    error: 'client_too_old',
    client: { kind: refusal.kind, flavor: refusal.flavor, version: refusal.version },
    minimum: refusal.minimum,
    server: serverVersion,
  };
}

/** What /api/handshake answers. Frozen shape: add, never rename or remove. */
export function handshake(req, serverVersion, minimums = ACTIVE) {
  const client = identifyClient(req);
  const refusal = refusalFor(client, minimums);
  return {
    ok: true,
    server: { version: serverVersion, minClient: { ...minimums }, capabilities: serverCapabilities() },
    client: {
      kind: client.kind, flavor: client.flavor, version: client.version, web: client.web,
      accepted: !refusal,
      refused: refusal ? { kind: refusal.kind, version: refusal.version, minimum: refusal.minimum } : null,
    },
  };
}
