package mv.obitech.crundi.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mv.obitech.crundi.AppGraph
import mv.obitech.crundi.ServerCaps
import mv.obitech.crundi.Servers
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.DataSocket
import mv.obitech.crundi.api.ListenEvent
import mv.obitech.crundi.api.SocketListener
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.api.VoiceReply
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** What the voice screen shows. */
data class VoiceUi(
    val state: VoiceState = VoiceState(),
    /** Why the assistant can't run at all (turned off, no server, a server without it, no key). */
    val blocked: String = "",
    /** The microphone permission is missing: the screen offers to ask. */
    val needsMic: Boolean = false,
    /** The server's host, for "Crundi on dev.example.com". */
    val server: String = "",
    /** The voice settings and this month's spend, for the screen's usage arcs. */
    val spend: mv.obitech.crundi.api.VoiceSettings? = null,
    /** The server's capabilities (empty: not known), for what the screen offers. */
    val caps: Set<String> = emptySet(),
    /** Keyboard mode: no microphone, a text field; Cru's replies still said and shown. */
    val keyboard: Boolean = false,
    /** The chat view: the conversation as messages, in place of the field. */
    val chat: Boolean = false,
    /** The chat view's messages, oldest first, and whether older ones can be loaded. */
    val history: List<CruMsg> = emptyList(),
    val moreHistory: Boolean = false,
    val historyLoaded: Boolean = false,
    /** Why the history could not be loaded, or "". */
    val historyError: String = "",
    /** Cru's live screen (capability "voice-screen"); null: nothing on it. */
    val screen: mv.obitech.crundi.api.LiveScreen? = null,
    /** Kid mode as the server has it (capability "voice-kid"); null: not known, or a server without it. */
    val kid: mv.obitech.crundi.api.KidStatus? = null,
    /** The last command for the game on screen, numbered so the same one twice is still sent twice. */
    val gameCommand: GameCommand? = null,
    /** Files and shared text waiting to go with the next turn (capability "voice-attach"). */
    val attachments: List<CruAtt> = emptyList(),
    /** The chat view's key of the turn being answered now ("" when none): its Workings row runs (capability "cru-workings"). */
    val askingKey: String = "",
    /** The chat view's key of the last turn when it never reached the server ("" when it did): the voice view's Resend. */
    val lost: String = "",
    /** How many servers this app is paired with: the header names the server only when there is more than one (phase 2 Q9). */
    val servers: Int = 1,
    /** The mic is held (push to talk, O4); [holdCancel]: slid off it, letting go cancels. */
    val holding: Boolean = false,
    val holdCancel: Boolean = false,
    /**
     * Voice can't be used here: no Deepgram key, or the month's Deepgram limit reached with no recogniser on this
     * phone to fall back to (the web's !voiceUsable). The header says Unavailable, but for a typed turn (UAT F73).
     */
    val noVoice: Boolean = false,
)

/** Kid Cru's command for the game on screen (next, easier, harder, hint, pause, resume, end). */
data class GameCommand(val seq: Int, val action: String)

/** What the live screen and the kid-mode note can ask the voice session to do. */
class LiveActions(
    /** The panel's X. */
    val onClose: () -> Unit = {},
    /** The top bar's "Normal view", while Cru's UI has the whole content area. */
    val onNormal: () -> Unit = {},
    /** The panel's expand button: Cru's full view again (capability "voice-screen-expand"). */
    val onFull: () -> Unit = {},
    /** Something Cru's page or game posted. */
    val onFrame: (mv.obitech.crundi.api.FrameMessage) -> Unit = {},
    /** Kid mode from the phone: "pause", "resume", "end", "time". */
    val onKid: (String) -> Unit = {},
    /** What kid Cru asks the parent, where it is answered: Approvals. */
    val onAsk: () -> Unit = {},
)

/** What a session runs on: this phone's server, its clock and its threads. A test gives its own. */
class CruWorld(
    val server: (Context) -> mv.obitech.crundi.Server? = Servers::current,
    val services: (Context, mv.obitech.crundi.Server) -> mv.obitech.crundi.ui.shell.AppServices = AppGraph::forServer,
    val now: () -> Long = System::currentTimeMillis,
    val io: kotlin.coroutines.CoroutineContext = Dispatchers.IO,
)

/**
 * One voice session: the side-key overlay (CrundiSession) or the Cru
 * screen (VoiceActivity). Runs [VoiceMachine]'s effects:
 *
 *   microphone ──PCM──▶ /api/voice/listen (Deepgram, through the server)
 *        └─ utterance ──▶ /api/voice/turn (Claude) ──▶ Speaker
 *
 * and calls /api/voice/warm the moment it opens, so Claude's cache is warm
 * by the time the owner has finished the sentence. Main thread only, except the
 * microphone callback.
 */
class VoiceController(
    private val ctx: Context,
    /** Where the owner is, for Claude ("side key", "Cru"). */
    private val source: String,
    private val isLocked: () -> Boolean,
    /** The session is over (quiet for a while, or closed): the host hides itself. */
    private val onFinish: () -> Unit,
    /** The owner asked Cru to close: by default the same as [onFinish]. */
    private val onDismiss: () -> Unit = onFinish,
    /** Stop listening put the mic to sleep and the host stays open (the side-key overlay); null: [onFinish] (the phone's screen waits asleep). */
    private val onAsleep: (() -> Unit)? = null,
    /** Something of the app was opened from here: the side-key overlay makes way for it. */
    private val onLeft: () -> Unit = {},
    private val world: CruWorld = CruWorld(),
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val machine = VoiceMachine(silenceMs = VoicePrefs.silenceSeconds(ctx) * 1000L)
    private val speaker = Speaker(ctx, scope)
    private val barge = BargeInDetector()
    /** Is it the owner over Cru? Decided here while nothing is sent ([OwnerGate]). */
    private val gate = OwnerGate()
    /** Is it someone talking, not a noise ([SpeechDetector])? Loaded on the recording thread, at the first chunk. */
    private val speech by lazy { SpeechCheck(SpeechDetector.load(ctx)) }
    @Volatile private var gateFired = false
    /** Cru's voice as speakerphone call audio, so the echo canceller takes it out ([CallAudio]). */
    private val callAudio = CallAudio(ctx)

    private val _ui = MutableStateFlow(VoiceUi())
    val ui: StateFlow<VoiceUi> = _ui
    private val _mic = MutableStateFlow(0f)
    /** The owner\'s voice, 0..1, while listening. */
    val micLevel: StateFlow<Float> = _mic
    /** Crundi's voice, 0..1, while it speaks. */
    val voiceLevel: StateFlow<Float> = speaker.level

    private var api: VoiceApi? = null
    /** Keyboard mode (no microphone); [ownerChose]: he switched it himself, so the server's settings don't switch it back. */
    private var keyboard = false
    private var ownerChose = false
    /** Something of Cru is on screen ([shown]): off it, a lost socket is not tried again. */
    private var onScreen = false
    /** Off screen since: the next opening is a new one, and older news is not news to it. */
    private var fresh = true
    /** When this showing of Cru began. */
    private var openedAt = 0L

    init { _ui.update { it.copy(chat = VoicePrefs.chatView(ctx)) } }

    /** The app's live picture of the server (projects, their state, usage) for the field; null without a paired server. */
    val shell: StateFlow<mv.obitech.crundi.ui.shell.ShellData>? = world.server(ctx)?.let { world.services(ctx, it).shell.state }
    /** The paired server's client and caches, for what Cru shows in its replies (pictures, players, downloads); null without one. */
    val services: mv.obitech.crundi.ui.shell.AppServices? = world.server(ctx)?.let { world.services(ctx, it) }
    /** The microphone's stream while the server takes it ([link]'s); null in keyboard mode and while it is lost. */
    @Volatile private var socket: DataSocket? = null
    private var mic: MicStream? = null
    private var fallback: FallbackRecognizer? = null
    /** The phone's own recogniser stands in while the server is away. */
    private var standIn = false
    /** The server is back while he is in the middle of a sentence to the stand-in: taken once it has ended ([takeBack]). */
    private var back: ListenEvent.Ready? = null
    private var tick: Job? = null
    /** The 'voice-step' events while the session runs (capability "cru-workings"). */
    private var steps: Job? = null
    private var running = false
    /** This session paused the wake word; it lets it listen again when it ends. */
    private var holdsMic = false

    /** Audio goes to the server (not while Crundi speaks). Read on the recording thread. */
    @Volatile private var streaming = true
    @Volatile private var speakingNow = false
    /** The microphone said before the socket was up: sent first once it is. */
    private val preroll = ArrayDeque<ByteArray>()
    /** The microphone held back while paused (Cru talking): the owner's first words when he talks over it. */
    private val held = PreRoll(PREROLL_MS)
    private var sendPreroll = false
    /** Of the pre-roll, how much to send: from just before the owner's voice rose (not Cru's before it). */
    private var prerollTake = PREROLL_MS

    fun open() {
        if (running) return
        // The chat view and its messages, and the last settings, stay from one session to the next; the chat view as
        // last chosen on this device (a notification may have asked for it since this controller began, UAT F21).
        val was = _ui.value
        _ui.value = VoiceUi(chat = VoicePrefs.chatView(ctx), history = was.history, moreHistory = was.moreHistory, historyLoaded = was.historyLoaded, spend = was.spend, screen = was.screen, kid = was.kid, attachments = was.attachments,
            // Cru's voice muted, and how the owner's last message came in: both kept on this phone.
            state = VoiceState(lastTyped = VoicePrefs.lastTyped(ctx), voiceOff = VoicePrefs.voiceOff(ctx)))
        if (!VoicePrefs.enabled(ctx)) { block("The voice assistant is turned off. Turn it on in App settings, Voice assistant."); return }
        val server = world.server(ctx) ?: run { block("Pair this phone with a Crundi server first."); return }
        val caps = ServerCaps.get(ctx, server.id)
        _ui.update { it.copy(server = server.host, caps = caps, servers = runCatching { Servers.all(ctx).size }.getOrDefault(1)) }
        // Known capabilities without the assistant: say so before trying. Unknown (never
        // handshaken since an update): try, and a 404 says the same.
        if (caps.isNotEmpty() && VoiceApi.CAPABILITY !in caps && "handshake" in caps) { block(VoiceApi.UNSUPPORTED); return }
        // Voice or keyboard: keyboard when voice can't work here, else the owner's last choice.
        if (!ownerChose) keyboard = CruMode.startInKeyboard(VoicePrefs.keyboard(ctx), voiceUnavailable(VoicePrefs.deepgramKeySet(ctx), VoicePrefs.deepgramLimitReached(ctx)))
        val noVoice = CruMode.noVoice(VoicePrefs.deepgramKeySet(ctx), VoicePrefs.deepgramLimitReached(ctx), recogniserAvailable())
        _ui.update { it.copy(keyboard = keyboard, noVoice = noVoice, state = it.state.copy(typing = keyboard)) }
        if (!keyboard && !micGranted()) {
            _ui.update { it.copy(needsMic = true) }
            return
        }
        val voice = world.services(ctx, server).api.voice
        api = voice
        speaker.api = voice
        // Cru's voice from the last session until the server's settings arrive (checkServer).
        settingsIn = false
        VoicePrefs.cruVoice(ctx)?.let { (v, r, g) -> speaker.deepgramVoice = v; speaker.rate = r; speaker.volume = g }
        speaker.streams = VoiceApi.TTS_STREAM in caps
        running = true
        streaming = true
        if (fresh) { fresh = false; openedAt = now() }
        // One microphone owner: "Hey Cru" lets go of it before the session takes it.
        holdsMic = true
        HeyCrundi.sessionOpened()
        // A chat in voice mode may ask for the microphone ("Switch to this chat?"): this is how it closes the session.
        HeyCrundi.sessionCloser { close() }
        dispatch(VoiceEvent.Opened(isLocked(), now(), cancellable = VoiceApi.CANCEL in caps))
        scope.launch { voice.warm() }
        scope.launch { checkServer(voice, server.host) }
        if (keyboard) startKeyboard() else startVoice()
        link.open()
        // No interval: one wake at the machine's next due time, set again after every change (arm).
        arm()
        if (inView() && !_ui.value.historyLoaded) loadHistory(false)
        // Awake again on a server with no line for typing: nothing will say it is up, so what came is read now.
        else if (linkKind() == null && link.takeMissed()) readMissed()
        // The live steps of the turn being answered (capability "cru-workings"): its Workings row shows the step under way.
        // Subscribed on every server: it keeps the events line open, whose coming back asks for a lost answer again (below).
        val workings = VoiceApi.WORKINGS in caps
        steps = scope.launch {
            world.services(ctx, server).api.events.changes(VoiceApi.STEP_EVENT).collect { ev ->
                if (!workings) return@collect
                val e = mv.obitech.crundi.api.VoiceStepEvent.parse(ev.data) ?: return@collect
                // Only the turn still waited on: a step (or a step's end) that comes after its answer changes nothing.
                _ui.update { CruTurn.step(it, e) }
            }
        }
        // The events line back after a drop (the network back, the app back in front): the answer waited on is
        // asked for again, in case its response was lost on the way (as the web's resendTurn). On events only, never a clock.
        relink = scope.launch {
            var was = mv.obitech.crundi.api.LiveStatus.Connected
            val client = world.services(ctx, server).api
            // The phone on another network: Cru's socket was made on the old one.
            launch { client.networks.drop(1).collect { link.retry(CruLink.Why.Network) } }
            client.events.status.collect { st ->
                if (st == mv.obitech.crundi.api.LiveStatus.Connected && was != st) {
                    resendTurn()
                    // Dropped and back: Cru's comes back with it. Only made again (the app back in front): if it was lost.
                    link.retry(if (was == mv.obitech.crundi.api.LiveStatus.Reconnecting || was == mv.obitech.crundi.api.LiveStatus.Offline) CruLink.Why.Line else CruLink.Why.Shown)
                }
                was = st
            }
        }
        // Asked for the chat view while open (a notification of unheard reports on a tablet, UAT F21): it switches.
        chatAsks = scope.launch { val at = CruAsks.chats.value; CruAsks.chats.collect { if (it != at && running) setChat(true) } }
        // The app back in front (ON_RESUME of any of its windows): the same (UAT F20, as the web's visibilitychange).
        (ctx.applicationContext as? android.app.Application)?.let { app -> resumed?.let { app.unregisterActivityLifecycleCallbacks(it) }; resumed = OnResume { resendTurn(); link.retry(CruLink.Why.Shown) }.also { app.registerActivityLifecycleCallbacks(it) } }
        // What is on Cru's live screen, and whether kid mode is on (each only on a server that has it).
        readScreen()
        // Cru's unheard reports: seen once the conversation that has them is in view (seenNow), else counted for the chat button's dot.
        if (VoiceApi.UNREAD in caps) {
            if (inView()) { if (VoiceApi.HISTORY !in caps) markSeen() }
            else scope.launch { runCatching { voice.unread() }.getOrNull()?.let { CruUnread.set(it.count) } }
        }
        // Kept unread while the conversation is in view: no socket of hers took it (asleep, or lost), so it is read.
        if (unheard == null) unheard = scope.launch { CruUnread.count.collect { n -> if (n > 0 && onScreen && inView() && _ui.value.historyLoaded && VoiceApi.UNREAD in _ui.value.caps) readMissed() } }
    }
    private var unheard: Job? = null

    /** What is on Cru's live screen, and kid mode, as the server has them. */
    private fun readScreen() {
        val caps = _ui.value.caps
        val kidApi = kidApi() ?: return
        if (mv.obitech.crundi.api.KidApi.SCREEN in caps) scope.launch { runCatching { kidApi.screen() }.onSuccess { sc -> _ui.update { it.copy(screen = sc) } } }
        if (mv.obitech.crundi.api.KidApi.KID in caps) scope.launch {
            val k = try { kidApi.status() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { null }
            _ui.update { kidAnswered(it, k) }
        }
    }

    /**
     * The host's screen of Cru is in front of the owner, or not (another app over it, the overlay hidden, a bubble
     * folded, the display off). Off it nothing is tried; back on it a lost socket is, at once.
     */
    fun shown(on: Boolean) {
        if (onScreen == on) return
        onScreen = on
        if (on) { if (running) { fresh = false; link.retry(CruLink.Why.Shown) } }
        else { fresh = true; link.hidden() }
    }

    /** The conversation is what this screen shows: the chat view, or docked. */
    private fun inView() = _ui.value.chat || conversationOnScreen

    /** The conversation was read: the reports in it are seen, if it is in view. */
    private fun seenNow() { if (onScreen && inView()) markSeen() }

    /** What came while no socket was open, read once and shown, never said. */
    private fun readMissed() {
        if (VoiceApi.HISTORY !in _ui.value.caps) { seenNow(); return }
        // A little earlier than it went: the server's clock is not this phone's.
        missed.read(maxOf(openedAt, link.goneAt - CLOCKS_MS))
    }
    private val missed = CruMissed(
        _ui, scope, ::now,
        fetch = { voiceApi()?.history(40, 0) },
        mine = { turns.asking?.key.orEmpty() },
        done = ::seenNow,
        show = { m -> if (running) dispatch(VoiceEvent.Missed(m.speak, m.show, now())) },
        found = { turns.found(it) },
        up = { link.isUp },
        failed = { link.stillMissed() },
    )

    /** The chat view is open: Cru's unheard reports are read now. */
    private fun markSeen() {
        if (VoiceApi.UNREAD !in _ui.value.caps) return
        val v = voiceApi() ?: return
        CruUnread.set(0)
        scope.launch { v.seen() }
    }

    private fun micGranted() = ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun voiceUnavailable(deepgramKeySet: Boolean?, limitReached: Boolean) =
        CruMode.voiceUnavailable(micGranted(), deepgramKeySet, limitReached, recogniserAvailable())

    private fun recogniserAvailable() = runCatching {
        android.speech.SpeechRecognizer.isRecognitionAvailable(ctx) ||
            (android.os.Build.VERSION.SDK_INT >= 31 && android.speech.SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx))
    }.getOrDefault(false)

    /** The microphone to the server (or the phone's recogniser, once the stream was lost). */
    private fun startVoice() {
        VoiceMicService.start(ctx)
        // Heard at once, but for Cru's own voice if it is talking now (a reply asked by typing).
        streaming = !speakingNow
        if (!streaming) { gate.start(); gateFired = false }
        if (_ui.value.state.offline && recogniserAvailable()) useFallback() else startMic()
    }

    /** Keyboard mode: nothing to wait for (the line for Cru's reports is [link]'s, when the server has one). */
    private fun startKeyboard() {
        if (_ui.value.state.phase == Phase.Starting) dispatch(VoiceEvent.Ready(now(), false))
    }

    /**
     * The keyboard button: switch between voice and keyboard. Remembered on
     * this phone. Asleep, it wakes; voice without the microphone permission
     * asks for it.
     */
    fun setKeyboard(on: Boolean) {
        if (!on && noVoiceSaid()) return
        ownerChose = true
        VoicePrefs.setKeyboard(ctx, on)
        switchMode(on)
    }

    /** Back to voice with no voice here: says why instead, in the web's words (crundi-voice.js keyboard; UAT F73). */
    private fun noVoiceSaid(): Boolean {
        val u = _ui.value
        if (!u.noVoice) return false
        val why = if (u.spend?.deepgramLimitReached == true || (u.spend == null && VoicePrefs.deepgramLimitReached(ctx))) "Voice is off: this month's Deepgram limit is reached."
            else "Voice needs a Deepgram key: add one in Settings, Voice assistant."
        _ui.update { it.copy(state = it.state.copy(notice = why)) }
        return true
    }

    private fun switchMode(on: Boolean) {
        if (!on && noVoiceSaid()) return
        if (on == keyboard && running) return
        keyboard = on
        _ui.update { it.copy(keyboard = on, needsMic = false, state = it.state.copy(typing = on)) }
        if (!running || api == null) {
            // Asleep, or stopped for the microphone: start again in the mode chosen.
            if (_ui.value.blocked.isEmpty()) { stopAll(); open() }
            return
        }
        if (on) {
            stopVoice()
            startKeyboard()
            // A server without a line for typing: nothing to be offline from.
            if (linkKind() == null) { link.stop(); dispatch(VoiceEvent.LineBack(now())) } else link.renew()
        } else {
            // No microphone permission: stopped, asking for it (allowed, open() starts again in voice).
            if (!micGranted()) { stopAll(); _ui.update { it.copy(needsMic = true) }; return }
            startVoice()
            if (running) link.renew()
        }
    }

    /** Typed words (keyboard mode): asked as voice turns are. Asleep, it wakes first. */
    fun send(text: String) {
        val t = text.trim()
        // Files alone may go: Send works with only attachments.
        if (t.isEmpty() && _ui.value.attachments.none { it.ready }) return
        if (!running || _ui.value.state.phase == Phase.Ended) {
            if (_ui.value.blocked.isNotEmpty()) return
            stopAll(); open()
        }
        typedNext = true
        dispatch(VoiceEvent.Typed(t, now()))
    }

    /** Resend, by a message that never reached the server ([key]: the chat view's). Asleep, it wakes first. */
    fun resendLost(key: String) {
        if (!running || _ui.value.state.phase == Phase.Ended) {
            if (_ui.value.blocked.isNotEmpty()) return
            stopAll(); open()
        }
        turns.again(key)
    }

    /** The owner is typing: that counts as activity, so the session does not wind down under him. */
    fun typing() { if (running) dispatch(VoiceEvent.Active(now())) }

    /** The chat view on or off, remembered on this phone. */
    fun setChat(on: Boolean) {
        VoicePrefs.setChatView(ctx, on)
        _ui.update { it.copy(chat = on) }
        if (on) conversationNow()
    }

    /** The conversation comes into view: read if it never was, or if news is in it that this screen has not. */
    private fun conversationNow() = when {
        VoiceApi.HISTORY !in _ui.value.caps -> markSeen()
        !_ui.value.historyLoaded -> loadHistory(false)
        CruUnread.count.value > 0 -> readMissed()
        else -> seenNow()
    }

    /** Docked, the conversation always shows (D5): its history is loaded, and Cru's reports are seen as they come. */
    @Volatile private var conversationOnScreen = false

    fun conversationShown(on: Boolean) {
        conversationOnScreen = on
        if (on) conversationNow()
    }

    /** "Earlier messages". */
    fun moreHistory() = loadHistory(true)

    /** The speaker on one of Cru's replies: said now (a typed turn's reply is not said on its own). */
    fun sayAgain(text: String) { if (running) dispatch(VoiceEvent.SayAgain(text, now())) }

    /** The speaker tapped while its reply is being said: stop, and listen (as tapping over Cru does). */
    fun stopSaying() { if (running && _ui.value.state.phase == Phase.Speaking) bargeIn() }

    private fun voiceApi(): VoiceApi? = api ?: world.server(ctx)?.let { world.services(ctx, it).api.voice }

    private var historyJob: Job? = null
    private fun loadHistory(older: Boolean) {
        if (VoiceApi.HISTORY !in _ui.value.caps) return
        val v = voiceApi() ?: return
        if (historyJob?.isActive == true) return
        val before = if (older) CruChat.before(_ui.value.history) else 0L
        historyJob = scope.launch {
            try {
                val r = v.history(40, before)
                if (r == null) { _ui.update { it.copy(historyLoaded = true, historyError = "Not supported by this server.") }; return@launch }
                _ui.update { it.copy(history = CruChat.merge(it.history, CruChat.fromTurns(r.turns), older, turns.asking?.key.orEmpty()), moreHistory = r.more, historyLoaded = true, historyError = "") }
                if (!older) seenNow()
            } catch (e: Exception) {
                _ui.update { it.copy(historyError = e.message ?: "Could not load the conversation") }
            }
        }
    }

    private fun chatAdd(said: String, speak: String, show: String, media: kotlinx.serialization.json.JsonArray? = null) =
        _ui.update { it.copy(history = CruChat.add(it.history, said, speak, show, now(), media)) }

    /** The Compact button: the conversation so far becomes a summary, the notebook kept. */
    fun compact() {
        val v = voiceApi() ?: return
        note("Compacting the conversation…")
        scope.launch {
            val msg = try {
                val r = v.compact()
                when {
                    r == null -> "Compacting is not supported by this server."
                    r.ok -> "Compacted: Cru carries on from a summary, its notebook kept."
                    else -> "Not compacted: " + r.error.ifEmpty { r.skipped }.ifEmpty { "the server could not" }
                }
            } catch (e: Exception) { "Not compacted: " + (e.message ?: "the server could not be reached") }
            note(msg)
        }
    }

    private fun note(text: String) = _ui.update { it.copy(state = it.state.copy(notice = text)) }

    /** The big button: stop Crundi talking, or wake again once asleep. */
    fun tapMic() {
        when (_ui.value.state.phase) {
            Phase.Speaking -> bargeIn()
            Phase.Ended -> { stopAll(); open() }
            else -> {}
        }
    }

    // ─── holding the mic (push to talk, docs/build/redesign-5.md O4) ───

    private var holdJob: Job? = null

    /**
     * The mic held past [CruHold.HOLD_MS]: listen while it is held. Asleep, Cru wakes; speaking, it stops and
     * listens (as a tap does); listening, it just goes on listening.
     */
    fun holdStart() {
        holdJob?.cancel(); holdJob = null
        when (_ui.value.state.phase) {
            Phase.Speaking -> bargeIn()
            Phase.Ended -> { stopAll(); open() }
            else -> if (running) dispatch(VoiceEvent.Active(now()))
        }
        // After a wake: open() starts the screen's state afresh.
        _ui.update { it.copy(holding = true, holdCancel = false) }
    }

    /** The finger slid off the mic (true) or back onto it: letting go there cancels. */
    fun holdSlide(cancel: Boolean) { if (_ui.value.holding && _ui.value.holdCancel != cancel) _ui.update { it.copy(holdCancel = cancel) } }

    /**
     * Let go: what was heard is asked now (after a moment for the last words, as the web's pttRelease), unless
     * the server ended it meanwhile; slid off the mic, what was heard is dropped instead.
     */
    fun holdEnd(cancel: Boolean) {
        _ui.update { it.copy(holding = false, holdCancel = false) }
        if (!running) return
        if (cancel) { dispatch(VoiceEvent.DropLive(queued = false, now = now())); return }
        holdJob?.cancel()
        holdJob = scope.launch {
            delay(CruHold.SEND_AFTER_MS)
            if (running) dispatch(VoiceEvent.HoldSend(now()))
        }
    }

    /** The bottom bar's "Stop listening": the mic sleeps until "Hey Cru" or a tap on it. */
    fun sleep() {
        if (!running) { _ui.update { it.copy(state = it.state.copy(phase = Phase.Ended)) }; return }
        stopAll()
        _ui.update { it.copy(state = it.state.copy(phase = Phase.Ended, heard = "")) }
        // The host stays open (O3): only the mic sleeps.
        onAsleep?.invoke() ?: onFinish()
    }

    /** Yes or No tapped on a question (or anything typed): sent as if said. */
    fun answer(text: String) { typedNext = true; dispatch(VoiceEvent.Typed(text, now(), tap = true)) }

    /** The menu's "Mute Cru's voice": replies text only, kept on this phone until turned back on. */
    fun setVoiceOff(on: Boolean) {
        VoicePrefs.setVoiceOff(ctx, on)
        if (running) dispatch(VoiceEvent.VoiceOff(on, now()))
        else _ui.update { it.copy(state = it.state.copy(voiceOff = on)) }
    }

    /** The next question asked was typed or tapped, not said: the server's voice check does not apply to it. */
    private var typedNext = false
    /**
     * The turns asked here and how each ends (CruTurns): answered once, asked for again when the line comes back
     * (resendTurn), always settled. Its [CruTurns.asking] is the request this screen waits on (capability
     * "voice-say-now"): the lines Cru says during it (ListenEvent.Update) and its steps match its id.
     */
    private val turns = CruTurns(
        _ui, scope, ::now, running = { running }, dispatch = ::dispatch,
        // Cru may have just turned itself up or down: the reply is said at the new volume.
        before = { r -> r.volume?.let { speaker.volume = mv.obitech.crundi.api.volumeGain(it) } },
        after = { r, current ->
            // The voice was not the owner's: Cru answered, but changed nothing.
            if (r.ok && !r.cancelled && r.speaker?.unrecognised == true && current) note(NOT_RECOGNISED)
            // After the reply, so a note about it (untrained) isn't cleared by the reply's own.
            if (r.ok && !r.cancelled) phoneActions(r.phoneActions)
            // The spend moved: refresh the arcs (and the voice: Cru may just have changed its own speed or voice).
            api?.let { v -> scope.launch { refreshSettings(v) } }
        },
    )
    private var relink: Job? = null
    private var chatAsks: Job? = null
    /** Told when any of the app's windows is back in front (registered while the session runs). */
    private var resumed: OnResume? = null

    /** Only the app's windows coming back in front. */
    private class OnResume(private val onResume: () -> Unit) : android.app.Application.ActivityLifecycleCallbacks {
        override fun onActivityResumed(activity: android.app.Activity) = onResume()
        override fun onActivityCreated(activity: android.app.Activity, savedInstanceState: android.os.Bundle?) {}
        override fun onActivityStarted(activity: android.app.Activity) {}
        override fun onActivityPaused(activity: android.app.Activity) {}
        override fun onActivityStopped(activity: android.app.Activity) {}
        override fun onActivitySaveInstanceState(activity: android.app.Activity, outState: android.os.Bundle) {}
        override fun onActivityDestroyed(activity: android.app.Activity) {}
    }

    /** The answer waited on, asked for again (CruTurns.resend): the events line or the voice socket back, the app back in front. */
    private fun resendTurn() = turns.resend()

    /** Cru's news heard on opening (CruBubble.takePending): said as a report is, once the session listens. */
    fun news(speak: String) {
        if (!running || speak.isBlank()) return
        // Said in Cru's own voice: wait for the server's settings (a few seconds at most) if they are not in yet.
        if (settingsIn) { dispatch(VoiceEvent.Report(speak, "", now())); return }
        scope.launch {
            kotlinx.coroutines.withTimeoutOrNull(4_000L) { while (!settingsIn) delay(100) }
            if (running) dispatch(VoiceEvent.Report(speak, "", now()))
        }
    }
    /** The server's voice settings have come in this session (applySettings). */
    @Volatile private var settingsIn = false

    /** The phone has been unlocked since the session opened. */
    fun unlocked() = dispatch(VoiceEvent.Unlocked(now()))

    /** Close now (the X, the system hid the overlay). */
    fun close() {
        if (_ui.value.state.phase != Phase.Ended) dispatch(VoiceEvent.Close) else stopAll()
    }

    /** The host is going away for good. */
    fun release() {
        stopAll()
        speaker.release()
        fallback?.release(); fallback = null
        scope.cancel()
    }

    // ─── the machine ───

    /** When the one wake ([tick]) is set for; 0: none. */
    private var tickAt = 0L

    /**
     * One wake at the earliest time the machine waits on (VoiceMachine.nextDue: a held answer, the start, the
     * microphone's time), replacing the 1 s interval (UAT F15, as the web's arm). An earlier wake already set
     * stays: the Tick it brings sets the next.
     */
    private fun arm() {
        if (!running) return
        val due = machine.nextDue(_ui.value.state.copy(kid = _ui.value.kid?.on == true))
        if (due == 0L) { tick?.cancel(); tick = null; tickAt = 0L; return }
        if (tick?.isActive == true && tickAt <= due) return
        tick?.cancel()
        tickAt = due
        tick = scope.launch {
            delay(maxOf(50L, due - now()))
            tickAt = 0L
            tick = null
            if (running) dispatch(VoiceEvent.Tick(now()))
        }
    }

    private fun dispatch(e: VoiceEvent) {
        val was = _ui.value.state.phase
        // Kid mode as the server has it: Cru always talks to the child.
        val before = _ui.value.state.copy(kid = _ui.value.kid?.on == true)
        val (s, effects) = machine.on(before, e)
        _ui.update { it.copy(state = s) }
        arm()
        if (s.lastTyped != before.lastTyped) VoicePrefs.setLastTyped(ctx, s.lastTyped)
        // Cru has woken and listens: a soft rising tone.
        if (was == Phase.Starting && s.phase == Phase.Listening) speaker.tone(Tones.of(Tones.LISTEN))
        // The answer came (or the turn was taken back): no more thinking tones.
        if (was == Phase.Thinking && s.phase != Phase.Thinking) thinking?.cancel()
        for (fx in effects) run(fx)
    }

    private fun run(fx: VoiceEffect) {
        when (fx) {
            is VoiceEffect.Ask -> ask(fx.text)
            is VoiceEffect.LineDone -> if (fx.id.isNotEmpty()) api?.let { v -> scope.launch { v.updateAck(fx.id, fx.how) } }
            is VoiceEffect.Say -> {
                speakingNow = true
                barge.reset()
                speaker.say(fx.text) { speakingNow = false; dispatch(VoiceEvent.SpeechDone(now())) }
            }
            // A live stream (barge-in): the server is told what Crundi says, and drops it.
            is VoiceEffect.Saying -> socket?.send(buildJsonObject { put("type", "saying"); put("text", fx.text) }.toString())
            VoiceEffect.Said -> { sendPreroll = false; socket?.send("""{"type":"said"}""") }
            // A soft "sent", then a calm tone while Cru thinks (no spoken "One moment, Sir").
            VoiceEffect.Cue -> thinkingTones()
            VoiceEffect.StopCue -> { thinking?.cancel(); speaker.stopTone() }
            VoiceEffect.StopSaying -> { speakingNow = false; speaker.stop() }
            VoiceEffect.PauseStream -> {
                if (streaming) { gate.start(); gateFired = false }
                streaming = false
                synchronized(preroll) { preroll.clear() }
                held.clear()
                socket?.send("""{"type":"pause"}""")
                fallback?.pause()
                takeBack()
            }
            VoiceEffect.ResumeStream -> {
                val bargedIn = sendPreroll
                sendPreroll = false
                val take = prerollTake
                prerollTake = PREROLL_MS
                val resume = {
                    val s = socket
                    if (s != null) {
                        s.send("""{"type":"resume"}""")
                        // Talked over: The owner\'s first words are in the last moment held back.
                        if (bargedIn) for (b in held.drain(take)) s.send(b)
                    } else if (bargedIn && mic != null) synchronized(preroll) { preroll.addAll(held.drain(take)) }
                    held.clear()
                    streaming = true
                    if (standIn) fallback?.start()
                }
                // After an answer, wait for the speaker and the room to go quiet,
                // or the end of Crundi's own voice is heard as the owner's words.
                if (bargedIn) resume() else scope.launch {
                    delay(RESUME_AFTER_SPEECH_MS)
                    val p = _ui.value.state.phase
                    if (running && (p == Phase.Listening || p == Phase.Thinking)) resume()
                }
            }
            VoiceEffect.UseFallback -> useFallback()
            VoiceEffect.Finish -> { stopAll(); onFinish() }
            VoiceEffect.Dismiss -> { stopAll(); onDismiss() }
            VoiceEffect.DiscardStream -> socket?.send("""{"type":"discard"}""")
            VoiceEffect.CancelTurn -> api?.let { v ->
                scope.launch {
                    val r = runCatching { v.cancel() }.onFailure { Log.i(TAG, "cancel: ${it.message}") }.getOrNull()
                    if (r != null) dispatch(VoiceEvent.Cancelled(r.acted.map { it.what }.filter { it.isNotBlank() }, now()))
                }
            }
        }
    }

    /** The × by the owner's words: take back what he said (or cancel the turn it started). */
    fun cancelWords() = dispatch(VoiceEvent.CancelTapped(now()))

    /** The X on a faded bubble in the chat view: that phrase goes before it is sent ([queued]: the one waiting). */
    fun dropLive(queued: Boolean) = dispatch(VoiceEvent.DropLive(queued, now()))

    private fun ask(text: String) {
        val voice = api ?: return
        val locked = _ui.value.state.locked
        // The machine numbered this turn: its answer is matched to it.
        val turn = _ui.value.state.turn
        val where = if (locked) "$source, phone locked" else source
        // Typed (keyboard mode, Yes / No): said so, or once a voice is enrolled it would lose the owner's powers.
        val typed = keyboard || typedNext
        typedNext = false
        // The files and shared text ready now go with it; the tray keeps those still uploading.
        val att = CruAttach.take(_ui.value.attachments)
        val said = CruAttach.said(att.label, text)
        if (att.label.isNotEmpty()) _ui.update { it.copy(attachments = CruAttach.left(it.attachments), state = it.state.copy(asked = said, heard = said)) }
        // What he said or typed is in the conversation at once, not only when the answer comes (10 Nov:
        // a typed "Yes" never appeared). The id makes a resend of this request get this turn's answer.
        val requestId = java.util.UUID.randomUUID().toString()
        val sayNow = VoiceApi.SAY_NOW in _ui.value.caps && !_ui.value.state.kid
        turns.ask(requestId, turn, typed, said) { voice.turn(text, where, locked, typed = typed, attachments = att.attachments, refs = att.refs, requestId = requestId, sayNow = sayNow) }
    }

    /** The settings again (after a turn, or the server said one changed): the voice, its speed and volume, the spend. */
    private suspend fun refreshSettings(voice: VoiceApi) {
        runCatching { voice.settings() }.getOrNull()?.let { s ->
            applySettings(s)
        }
    }

    private fun applySettings(s: mv.obitech.crundi.api.VoiceSettings) {
        speaker.rate = s.speechRate.toFloat()
        speaker.deepgramVoice = s.ttsVoice
        speaker.volume = mv.obitech.crundi.api.volumeGain(s.volume)
        VoicePrefs.setCruVoice(ctx, s.ttsVoice, speaker.rate, speaker.volume)
        settingsIn = true
        VoicePrefs.setDeepgram(ctx, s.deepgramKeySet, s.deepgramLimitReached)
        val noVoice = CruMode.noVoice(s.deepgramKeySet, s.deepgramLimitReached, recogniserAvailable())
        _ui.update { it.copy(spend = s, noVoice = noVoice) }
    }

    /**
     * What the server asked the phone to do (capability "voice-phone-actions"),
     * already confirmed by the owner (D32). The session is on screen, so Crundi is
     * in front and may start the microphone service (Android 14's rule); the
     * wake word itself waits until this session lets go of the microphone.
     */
    private fun phoneActions(actions: List<mv.obitech.crundi.api.PhoneAction>) {
        for (a in actions) PhoneActions.apply(ctx, a.type, a.minutes)?.let { n -> _ui.update { it.copy(state = it.state.copy(notice = n)) } }
    }

    private fun bargeIn() {
        // Tapped: on a live server the pre-roll is Cru's own voice, never sent.
        sendPreroll = !_ui.value.state.live
        prerollTake = OLD_PREROLL_MS
        dispatch(VoiceEvent.BargeIn(now()))
    }

    /** The gate heard the owner over Cru (or the cue): stop it here, and resume the stream from his first words. */
    private fun ownerHeard() {
        if (!running || streaming) return
        sendPreroll = true
        prerollTake = minOf(PREROLL_MS, gate.loudMs + LEAD_MS)
        dispatch(VoiceEvent.VoiceHeard(now()))
    }

    /** An older server: the level detector heard a voice over Crundi's, and that alone cuts in. */
    private fun voiceHeard() {
        if (_ui.value.state.phase != Phase.Speaking) return
        sendPreroll = !_ui.value.state.live
        prerollTake = OLD_PREROLL_MS
        dispatch(VoiceEvent.VoiceHeard(now()))
    }

    // ─── the tones (in place of the spoken "one moment, Sir" cues) ───

    private var thinking: Job? = null

    /** "Sent" now; then, while this turn is still being thought about, the think tone after 1.4 s and every 4 s. */
    private fun thinkingTones() {
        speaker.tone(Tones.of(Tones.SENT))
        thinking?.cancel()
        val turn = _ui.value.state.turn
        thinking = scope.launch {
            delay(Tones.THINK_FIRST_MS)
            while (isActive && running && _ui.value.state.let { it.phase == Phase.Thinking && it.turn == turn }) {
                speaker.tone(Tones.of(Tones.THINK))
                delay(Tones.THINK_EVERY_MS)
            }
        }
    }

    // ─── listening ───

    private suspend fun checkServer(voice: VoiceApi, host: String) {
        try {
            val s = voice.settings()
            applySettings(s)
            // No Deepgram (or past its limit with no recogniser here): keyboard, unless he chose voice himself.
            if (running && !keyboard && !ownerChose && voiceUnavailable(s.deepgramKeySet, s.deepgramLimitReached)) switchMode(true)
            // Claude Code answers on the owner's subscription: no API key needed then.
            if (!s.anthropicKeySet && s.brain != "claude-code") block("There is no Claude API key on $host yet. Add one in Settings > Voice assistant, under Keys.")
        } catch (e: ApiException) {
            if (VoiceApi.unsupported(e)) block(VoiceApi.UNSUPPORTED)
            // Offline or signed out: the socket says so in its own way (and once it is back, this is asked again).
        }
    }

    /** What Cru's socket is wanted for now; null: closed, asleep, off screen, or typing on a server without a line for it. */
    private fun linkKind(): CruLink.Kind? = when {
        !running || !onScreen -> null
        !keyboard -> CruLink.Kind.Mic
        VoiceApi.KEYBOARD in _ui.value.caps -> CruLink.Kind.Keys
        else -> null
    }

    /** The one socket to the server, brought back whenever it is lost ([CruLink]). */
    private val link: CruLink = CruLink(scope, ::now, object : CruLink.Host {
        override fun wants() = linkKind()
        override fun open(kind: CruLink.Kind, listener: SocketListener): DataSocket {
            val v = api ?: throw ApiException(0, "closed")
            return if (kind == CruLink.Kind.Keys) v.listenKeyboard(listener) else v.listen(listener)
        }
        override fun event(ev: ListenEvent) = heard(ev)
        override fun lost() { socket = null; back = null }
        override fun offline() { if (running) dispatch(VoiceEvent.StreamLost("the server is away", now())) }
        override fun up(kind: CruLink.Kind, ready: ListenEvent.Ready, was: Boolean, missed: Boolean) {
            if (!running) return
            dispatch(VoiceEvent.LineBack(now()))
            if (kind == CruLink.Kind.Mic) {
                back = ready
                // He is in the middle of a sentence to the stand-in: the new stream waits, holding nothing.
                if (standIn && fallback?.hearing == true) this@VoiceController.link.socket?.send("""{"type":"pause"}""") else takeBack(was)
            }
            if (was) {
                resendTurn()
                // What may have changed meanwhile.
                api?.let { v -> scope.launch { checkServer(v, _ui.value.server) } }
                readScreen()
            }
            if (missed) readMissed()
        }
    }, world.io)

    /** The microphone goes to the server's new stream ([back]), from the phone's own recogniser if that stood in: between two sentences. */
    private fun takeBack(was: Boolean = true) {
        val ready = back ?: return
        val s = link.socket
        if (!running || keyboard || s == null) { back = null; return }
        if (standIn && fallback?.hearing == true) return
        back = null
        val waited = standIn
        if (standIn) {
            standIn = false
            fallback?.pause()
            startMic()
            if (!running) return
        }
        dispatch(VoiceEvent.Ready(now(), ready.echoFilter, again = was))
        // A new stream knows nothing of what is being said now: told, so Cru's own words are dropped and the microphone held.
        if (!streaming) {
            val st = _ui.value.state
            if (st.live && st.phase == Phase.Speaking) s.send(buildJsonObject { put("type", "saying"); put("text", st.lastSaid) }.toString())
            s.send("""{"type":"pause"}""")
        } else if (waited) s.send("""{"type":"resume"}""")
        socket = s
    }

    private fun heard(ev: ListenEvent) {
        if (!running) return
        when (ev) {
            // The phone's own recogniser listens (the server's ready is the link's: up).
            is ListenEvent.Ready -> if (_ui.value.state.phase == Phase.Starting) dispatch(VoiceEvent.Ready(now(), false))
            ListenEvent.Speech -> dispatch(VoiceEvent.SpeechStarted(now()))
            is ListenEvent.Interim -> dispatch(VoiceEvent.Interim(ev.text, now()))
            is ListenEvent.Utterance -> {
                dispatch(VoiceEvent.Utterance(ev.text, now(), ev.held))
                if (ev.owner == false && _ui.value.state.phase == Phase.Thinking) note(NOT_RECOGNISED)
            }
            // The server cannot listen (its speech service, or no key): the link tries again, the phone's recogniser
            // stands in. With none here, why. The server is there: what was missed is read.
            is ListenEvent.Failed -> { if (!keyboard && !recogniserAvailable()) note(ev.error); if (link.takeMissed()) readMissed() }
            // What it showed joins the chat view; only words are said (a report of media alone is just shown).
            is ListenEvent.Report -> { if (!missed.already(ev.speak, ev.show, ev.media)) chatAdd("", ev.speak, ev.show, ev.media); if (conversationOnScreen) markSeen(); if (ev.speak.isNotBlank() || ev.show.isNotBlank()) dispatch(VoiceEvent.Report(ev.speak, ev.show, now())) }
            is ListenEvent.Discard -> dispatch(VoiceEvent.Discard(now()))
            // A line Cru says during the turn this screen waits on: its own message, said now (the machine).
            is ListenEvent.Update -> turns.asking?.let { a ->
                if (a.id != ev.requestId || a.turn != _ui.value.state.turn || !a.had.add(ev.id)) return@let
                if (ev.speak.isNotBlank()) { a.shown = true; chatAdd("", ev.speak.trim(), "") }
                dispatch(VoiceEvent.Line(ev.id, ev.speak, now(), silent = a.typed && VoiceApi.HISTORY in _ui.value.caps))
            }
            // A setting changed on the server (Cru's volume, say): picked up at once.
            ListenEvent.Settings -> api?.let { v -> scope.launch { refreshSettings(v) } }
            is ListenEvent.Screen -> _ui.update { it.copy(screen = ev.screen) }
            is ListenEvent.Kid -> {
                val was = _ui.value.kid?.on == true
                _ui.update { it.copy(kid = ev.status) }
                // The owner's conversation is his again: the server gives none of it while kid mode is on.
                if (was && !ev.status.on && _ui.value.historyLoaded) readMissed()
            }
            is ListenEvent.GameCommand -> _ui.update { it.copy(gameCommand = GameCommand((it.gameCommand?.seq ?: 0) + 1, ev.action)) }
        }
    }

    // ─── the live screen (capability "voice-screen") and kid mode (capability "voice-kid") ───

    private fun kidApi(): mv.obitech.crundi.api.KidApi? = world.server(ctx)?.let { world.services(ctx, it).api.kid }

    /** What the live screen and the kid-mode note do. */
    val live = LiveActions(
        onClose = { closeScreen() },
        onNormal = { normalView() },
        onFull = { fullView() },
        onFrame = { frame(it) },
        onKid = { kid(it) },
        onAsk = { CruAsks.openApprovals(ctx); onLeft() },
    )

    /** The panel's X: gone here at once, and for every screen. */
    fun closeScreen() {
        _ui.update { it.copy(screen = null) }
        val k = kidApi() ?: return
        scope.launch { k.closeScreen() }
    }

    /** "Normal view": out of Cru's full UI here at once, and for every screen; what Cru showed stays as the panel. */
    fun normalView() {
        if (_ui.value.screen?.full != true) return
        _ui.update { it.copy(screen = it.screen?.copy(full = false)) }
        val k = kidApi() ?: return
        scope.launch { k.normalScreen() }
    }

    /** The panel's expand button: the full view here at once, and for every screen. */
    fun fullView() {
        val sc = _ui.value.screen ?: return
        if (sc.full || sc.kid || sc.video != null) return
        _ui.update { it.copy(screen = it.screen?.copy(full = true)) }
        val k = kidApi() ?: return
        scope.launch { k.fullScreen() }
    }

    /** Said now (a game's word, an instant cheer), only while Cru listens and nothing is being said. */
    private fun sayNow(text: String) {
        val s = _ui.value.state
        if (!running || text.isBlank() || s.phase != Phase.Listening || s.heard.isNotEmpty()) return
        dispatch(VoiceEvent.Report(text, "", now()))
    }

    private var sayAt = 0L
    private fun frame(m: mv.obitech.crundi.api.FrameMessage) {
        val k = kidApi() ?: return
        when (m) {
            is mv.obitech.crundi.api.FrameMessage.Say -> { if (now() - sayAt >= 600) { sayAt = now(); sayNow(m.text) } }
            is mv.obitech.crundi.api.FrameMessage.Tell -> {
                if (_ui.value.state.phase == Phase.Thinking) return
                scope.launch {
                    val r = runCatching { k.screenEvent(m.text) }.getOrNull() ?: return@launch
                    if (r.ok && (r.speak.isNotEmpty() || r.show.isNotEmpty()) && running) {
                        r.volume?.let { speaker.volume = mv.obitech.crundi.api.volumeGain(it) }
                        chatAdd("", r.speak, r.show)
                        dispatch(VoiceEvent.Report(r.speak, r.show, now()))
                    }
                }
            }
            is mv.obitech.crundi.api.FrameMessage.Game -> {
                val p = _ui.value.state.phase
                val body = m.body + ("speaking" to (p == Phase.Speaking || p == Phase.Thinking))
                scope.launch {
                    val reflex = runCatching { k.play(body) }.getOrNull() ?: return@launch
                    // After the game's own sound.
                    delay(250)
                    sayNow(reflex.text)
                }
            }
        }
    }

    /** Kid mode from this phone: pause, resume, end, or 15 more minutes. */
    private fun kid(action: String) {
        val k = kidApi() ?: return
        scope.launch {
            try {
                val st = when (action) {
                    "pause" -> k.pause(true)
                    "resume" -> k.pause(false)
                    "time" -> k.addTime(15)
                    "end" -> { k.end(); mv.obitech.crundi.api.KidStatus(on = false, pinSet = true) }
                    else -> null
                }
                if (st != null) _ui.update { it.copy(kid = st) }
                if (action == "time") note("15 more minutes added.")
            } catch (e: Exception) { note(e.message ?: "That did not work") }
        }
    }

    /** The phone's own recogniser stands in while the server is away. None here: the microphone stays, and is heard once the server is back. */
    private fun useFallback() {
        if (keyboard || standIn) return
        val f = fallback ?: FallbackRecognizer(ctx, VOCABULARY, onLevel = { _mic.value = it }, onQuiet = { takeBack() }) { ev ->
            if (ev is ListenEvent.Failed) block("No speech recognition: ${ev.error}.") else heard(ev)
        }.also { fallback = it }
        if (!f.available) return
        stopMic()
        synchronized(preroll) { preroll.clear() }
        held.clear()
        standIn = true
        if (_ui.value.state.phase != Phase.Speaking) f.start()
    }

    private fun startMic() {
        val m = MicStream { bytes, level ->
            speech.push(bytes)
            // Drawn only while someone is speaking: the room's noise leaves the mic still (the gates below still get the raw level).
            _mic.value = speech.shown(level)
            if (!streaming && _ui.value.state.let { it.live || it.cue.isNotEmpty() }) {
                // Cru is talking (or a cue plays): nothing goes out; the phone decides if it is him.
                if (!gateFired) {
                    val play = speaker.playLevel
                    if (gate.hear(level, play, 100) { speech.talking() }) { gateFired = true; scope.launch { ownerHeard() } }
                }
            } else if (speakingNow) {
                val voice = if (speaker.measured) speaker.level.value else null
                if (barge.hear(level, voice, 100) { !speech.notTalking() }) {
                    // A live stream keeps listening for his words; a paused one cuts in on this alone.
                    if (_ui.value.state.live) barge.rearm() else speakingNow = false
                    scope.launch { voiceHeard() }
                }
            } else { barge.learn(level); if (!speakingNow && !speaker.cueing) gate.learn(level) }
            val s = socket
            synchronized(preroll) {
                when {
                    // Live: anything held back goes first (said before the socket was up).
                    streaming && s != null -> { for (b in preroll) s.send(b); preroll.clear(); s.send(bytes) }
                    // The socket is still opening: keep it all (up to 10 s).
                    streaming -> { preroll.addLast(bytes); while (preroll.size > 100) preroll.removeFirst() }
                    // Crundi is speaking: keep the last 1.3 s, for when the owner cuts in.
                    else -> held.push(bytes, 100)
                }
            }
        }
        if (!m.start()) { block("The microphone could not be opened. Is another app using it?"); return }
        mic = m
        // Cru's voice joins the microphone's session, as call audio on the speaker when it can.
        speaker.sessionId = m.sessionId
        // A headset in or out mid-session: the next sound goes the new way (in the ears as media, on the speaker as call audio).
        callAudio.onRoute = { r -> speaker.route = r; speaker.device = callAudio.speaker }
        speaker.route = callAudio.start()
        speaker.device = callAudio.speaker
    }

    private fun stopMic() { mic?.stop(); mic = null; _mic.value = 0f }

    private fun stopAll() {
        running = false
        tick?.cancel(); tick = null; tickAt = 0L
        turns.clear()
        steps?.cancel(); steps = null
        relink?.cancel(); relink = null
        chatAsks?.cancel(); chatAsks = null
        resumed?.let { r -> (ctx.applicationContext as? android.app.Application)?.unregisterActivityLifecycleCallbacks(r) }; resumed = null
        holdJob?.cancel(); holdJob = null
        speakingNow = false
        speaker.stop()
        thinking?.cancel(); speaker.stopTone()
        link.stop()
        stopVoice()
        if (holdsMic) { holdsMic = false; HeyCrundi.sessionCloser(null); HeyCrundi.sessionClosed() }
    }

    /** The microphone and the phone's recogniser stop (closed, or keyboard mode). */
    private fun stopVoice() {
        stopMic()
        callAudio.onRoute = null
        callAudio.stop(); speaker.route = CruAudio.Route.Media; speaker.device = null; speaker.sessionId = 0
        socket = null
        standIn = false; back = null
        fallback?.pause()
        synchronized(preroll) { preroll.clear() }
        held.clear()
        streaming = true
        VoiceMicService.stop(ctx)
    }

    // ─── files for Cru (capability "voice-attach") ───

    private var attSeq = 0

    /** The server takes files for Cru (or has not said yet), and kid mode is off: the attach button shows. */
    fun canAttach(ui: VoiceUi = _ui.value): Boolean = VoiceApi.ATTACH in ui.caps && ui.kid?.on != true

    /** Why files can't go to Cru now, or "" (they can, or the server has not said yet). */
    private fun attachRefused(): String {
        if (_ui.value.kid?.on == true) return "Files are off in kid mode."
        val server = world.server(ctx) ?: return "Pair this phone with a Crundi server first."
        val caps = ServerCaps.get(ctx, server.id)
        return if (caps.isNotEmpty() && "handshake" in caps && VoiceApi.ATTACH !in caps) VoiceApi.ATTACH_UNSUPPORTED else ""
    }

    private fun updateAtt(key: String, f: (CruAtt) -> CruAtt) =
        _ui.update { u -> u.copy(attachments = u.attachments.map { if (it.key == key) f(it) else it }) }

    /**
     * Files picked, taken with the camera or shared to Cru: each is uploaded at
     * once, in the tray meanwhile, and goes with the next turn, said or typed.
     * [deleteAfter]: the app's own copy (a photo just taken), removed once sent.
     */
    fun attach(uris: List<android.net.Uri>, deleteAfter: Boolean = false) {
        if (uris.isEmpty()) return
        attachRefused().takeIf { it.isNotEmpty() }?.let { note(it); return }
        if (running) dispatch(VoiceEvent.Active(now()))
        for (uri in uris.take(10)) {
            val key = "a" + (++attSeq)
            _ui.update { it.copy(attachments = it.attachments + CruAtt(key, uri.lastPathSegment?.substringAfterLast('/') ?: "file", up = true)) }
            scope.launch {
                try {
                    val info = withContext(Dispatchers.IO) { CruFiles.info(ctx, uri) }
                    updateAtt(key) { it.copy(name = info.name) }
                    CruAttach.tooLarge(info.size, VoiceApi.ATTACH_MAX).takeIf { it.isNotEmpty() }?.let { why -> updateAtt(key) { it.copy(up = false, bad = why) }; return@launch }
                    val pv = if (CruAttach.previewable(info.mime)) withContext(Dispatchers.IO) { runCatching { CruFiles.preview(ctx, uri) }.getOrNull() } else null
                    if (pv != null) updateAtt(key) { it.copy(thumb = pv.thumb) }
                    val v = voiceApi() ?: throw IllegalStateException("Pair this phone with a Crundi server first.")
                    val r = withContext(Dispatchers.IO) {
                        v.attach(info.name, info.mime, info.size, pv?.jpegBase64) { ctx.contentResolver.openInputStream(uri) ?: throw java.io.FileNotFoundException(info.name) }
                    }
                    updateAtt(key) { it.copy(up = false, id = r.id, kind = r.kind, name = r.name.ifEmpty { it.name }) }
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    // A file too big to read into memory is said plainly, not as a crash.
                    val why = if (e is OutOfMemoryError) "Too large to send from this phone" else (e.message ?: "Could not attach")
                    updateAtt(key) { it.copy(up = false, bad = why) }
                } finally {
                    if (deleteAfter) withContext(Dispatchers.IO) { CruFiles.delete(ctx, uri) }
                }
            }
        }
    }

    /**
     * Text or a link shared to Cru: a short one goes in as a dropped
     * reference, a long one as a text file Cru can read.
     */
    fun attachText(text: String) {
        val t = text.trim()
        if (t.isEmpty()) return
        attachRefused().takeIf { it.isNotEmpty() }?.let { note(it); return }
        if (t.length <= CruAttach.REF_MAX) {
            val ref = CruAttach.refOf(t)
            _ui.update { it.copy(attachments = it.attachments + CruAtt("a" + (++attSeq), ref, ref = ref)) }
            if (running) dispatch(VoiceEvent.Active(now()))
            return
        }
        scope.launch {
            val file = withContext(Dispatchers.IO) { runCatching { CruFiles.textFile(ctx, t) }.getOrNull() }
            if (file == null) note("Could not attach the shared text.") else attach(listOf(file), deleteAfter = true)
        }
    }

    /** The × on a chip: it does not go. */
    fun removeAttachment(key: String) = _ui.update { u -> u.copy(attachments = u.attachments.filter { it.key != key }) }

    /** A small copy of an attached picture, for the chat view's chips. */
    suspend fun attachmentThumb(id: String): androidx.compose.ui.graphics.ImageBitmap? {
        val server = world.server(ctx) ?: return null
        return runCatching { world.services(ctx, server).api.images.load("/api/voice/attach?id=" + java.net.URLEncoder.encode(id, "UTF-8") + "&preview=1", 160) }.getOrNull()
    }

    private fun block(why: String) {
        Log.i(TAG, why)
        stopAll()
        _ui.update { it.copy(blocked = why, state = it.state.copy(phase = Phase.Ended)) }
    }

    private fun now() = world.now()

    companion object {
        /**
         * The kid-status answer at open, [got] null when the request failed (UAT F71): a failure counts as known
         * and not kid, so the owner's draft is shown and kept; a status already pushed meanwhile stays.
         */
        internal fun kidAnswered(ui: VoiceUi, got: mv.obitech.crundi.api.KidStatus?): VoiceUi = when {
            got != null -> ui.copy(kid = got)
            ui.kid == null -> ui.copy(kid = mv.obitech.crundi.api.KidStatus())
            else -> ui
        }

        private const val TAG = "CrundiVoice"
        /** How far the server's clock may be from this phone's, for what counts as new. */
        private const val CLOCKS_MS = 120_000L
        private const val NOT_RECOGNISED = "Not recognised: Cru answers but won't act."
        /** Quiet after Crundi finishes before listening again: the speaker's tail and the room's echo. */
        private const val RESUME_AFTER_SPEECH_MS = 450L
        /** 100 ms chunks kept while Cru talks: 1.3 s. */
        private const val PREROLL_MS = 1_300L
        /** An older server (no barge-in): the last moment only, as before. */
        private const val OLD_PREROLL_MS = 300L
        /** Sent from this long before the owner's voice rose over Cru's (a soft first syllable). */
        private const val LEAD_MS = 600L

        /** Words the phone's own recogniser is hinted with (the server sends Deepgram more). */
        val VOCABULARY = listOf(
            "Crundi", "kanban", "kanban task", "mindmap", "backlog", "to do", "in progress", "done", "subtask",
            "project", "chat", "terminal", "service", "schedule", "usage", "workbench", "panel", "notes",
            "park", "resume", "Claude", "Opus", "Sonnet", "Haiku",
        )
    }

    /**
     * Keyboard mode on or off for now, leaving the owner's saved choice alone (the web's keyboard(on, false)):
     * a draft brought back opens the typing bar, kid mode closes it, and neither is remembered for the next open.
     */
    fun showKeyboard(on: Boolean) = switchMode(on)
}
