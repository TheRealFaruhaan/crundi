package mv.obitech.crundi.voice

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.DataSocket
import mv.obitech.crundi.api.ListenEvent
import mv.obitech.crundi.api.SocketListener
import mv.obitech.crundi.api.VoiceHistory
import kotlin.coroutines.CoroutineContext

/**
 * Cru's one socket to the server (/api/voice/listen: the microphone's stream, or keyboard mode's line), brought
 * back whenever it is lost, by the web's rule (app/vendor/crundi-voice.js openLink; docs/design-system.md, "Cru's
 * socket lost"): at once, then after 1, 2, 4 and 8 s, then every 15 s, each up to a tenth earlier or later, the
 * first step again once it was up [STEADY_MS]; a try that hangs is given up after [OPEN_MS]. At once when the
 * phone's network or the app's own connection is back, or Cru is on screen again ([retry]). Nothing while
 * [Host.wants] says none (closed, asleep, off screen): one coroutine waits between tries, no wake lock, nothing drawn.
 *
 * On [scope]'s thread, but for [Host.open]. No Android in it, so CruLinkTest runs it on a clock moved by hand.
 */
internal class CruLink(
    private val scope: CoroutineScope,
    private val now: () -> Long,
    private val host: Host,
    private val io: CoroutineContext = Dispatchers.IO,
    private val chance: () -> Double = { Math.random() },
) {
    /** What the socket is for: keyboard mode's reports, or the microphone. */
    enum class Kind { Keys, Mic }

    /** Why it is tried now ([retry]). */
    enum class Why {
        /** Cru, or the app, is in front again. */
        Shown,
        /** The app's own connection had dropped and is back. */
        Line,
        /** The phone is on another network: what was open on the old one is dead without knowing it. */
        Network,
    }

    interface Host {
        /** What it is wanted for now; null: nothing (closed, asleep, off screen, a server without the line). */
        fun wants(): Kind?
        /** Open one. Blocking, off the main thread; throws when it cannot. */
        fun open(kind: Kind, listener: SocketListener): DataSocket
        fun event(ev: ListenEvent)
        /** The one in use is gone. Nothing is said yet: the first try goes at once. */
        fun lost()
        /** That try failed too (or hangs): Offline. Told once, until it is up. */
        fun offline()
        /** The server is ready. [was]: it had been lost. [missed]: news may have come with no socket to bring it. */
        fun up(kind: Kind, ready: ListenEvent.Ready, was: Boolean, missed: Boolean)
    }

    /** The socket while it is up, else null. */
    var socket: DataSocket? = null
        private set
    /** News may have come while none was open: read once, on [Host.up] (or by [takeMissed]). */
    private var missed = false
    /** When it went: news before that was brought. 0: never yet. */
    var goneAt = 0L
        private set
    private var down = false
    private var said = false
    private var tries = 0
    private var timer: Job? = null
    /** Each try is numbered: what an older one still says is not heard. */
    private var gen = 0
    private var trying = false
    private var conn: DataSocket? = null
    private var ready: ListenEvent.Ready? = null
    private var triedAt = 0L
    private var upAt = 0L
    private var heardAt = 0L

    /** Open it now, for what [Host.wants] it for. */
    fun open() {
        val kind = host.wants() ?: return
        drop()
        val me = ++gen
        trying = true
        triedAt = now()
        timer = scope.launch {
            // Lost before, and this try hangs: said soon. A first opening may take its time.
            if (down && !said) { delay(BLIP_MS); say(); delay(OPEN_MS - BLIP_MS) } else delay(OPEN_MS)
            if (me == gen) failed()
        }
        val listener = object : SocketListener {
            override fun onOpen() { if (kind == Kind.Keys) scope.launch { if (me == gen) { ready = ready ?: ListenEvent.Ready(); up(kind) } } }
            override fun onMessage(text: String) {
                val ev = ListenEvent.parse(text) ?: return
                scope.launch {
                    if (me != gen) return@launch
                    heardAt = now()
                    if (ev is ListenEvent.Ready) { ready = ev; up(kind); return@launch }
                    host.event(ev)
                    // The server ends a stream it reports an error on.
                    if (ev is ListenEvent.Failed && me == gen) failed()
                }
            }
            override fun onClosed(code: Int, reason: String) { scope.launch { if (me == gen) failed() } }
        }
        scope.launch(io) {
            val s = try { host.open(kind, listener) } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
            scope.launch {
                if (me != gen) { runCatching { s?.cancel() }; return@launch }
                if (s == null) { failed(); return@launch }
                conn = s
                up(kind)
            }
        }
    }

    /** Up once the socket is here and the server said it is ready, whichever is told first. */
    private fun up(kind: Kind) {
        val s = conn ?: return
        val r = ready ?: return
        if (upAt > 0) return
        timer?.cancel(); timer = null
        trying = false
        upAt = now(); heardAt = upAt
        val was = down
        down = false; said = false
        socket = s
        host.up(kind, r, was, takeMissed() || was)
    }

    /** It is lost, or the try failed: the next one's wait. */
    private fun failed() {
        gen++
        val s = conn
        drop()
        runCatching { s?.cancel() }
        settle()
        gone()
        if (tries > 0) say()
        if (host.wants() == null) return
        timer = scope.launch { delay(wait(tries++, chance())); open() }
    }

    /** Up long enough: the next loss starts from the first step. */
    private fun settle() {
        if (upAt > 0 && now() - upAt >= STEADY_MS) tries = 0
        upAt = 0L
    }

    private fun gone() {
        if (down) return
        down = true; missed = true; goneAt = now()
        host.lost()
    }

    private fun say() { if (!said) { said = true; host.offline() } }

    /** Forget the connection at hand, its timer and its try. */
    private fun drop() {
        timer?.cancel(); timer = null
        trying = false; conn = null; socket = null; ready = null
    }

    /** Let go of it politely. */
    private fun close() {
        gen++
        val s = conn
        drop()
        if (s != null) { missed = true; if (!down) goneAt = now() }
        runCatching { s?.send("""{"type":"stop"}"""); s?.close() }
    }

    /** For something else now (typing to voice and back). Lost, it is still lost, and tried now. */
    fun renew() { close(); settle(); open() }

    /** Closed or asleep: none, and no more tries. */
    fun stop() {
        close()
        if (!down) goneAt = now()
        down = false; said = false; missed = true; tries = 0; upAt = 0L
    }

    /** Nothing of Cru is on screen: the wait to the next try ends ([retry] on being shown again). An open one stays. */
    fun hidden() { if (!trying && upAt == 0L) { timer?.cancel(); timer = null } }

    /** Try now, if it is lost; for [Why.Line] and [Why.Network] also when it looks open but cannot be trusted. */
    fun retry(why: Why) {
        if (host.wants() == null) return
        val idle = when {
            trying -> why == Why.Shown || now() - triedAt < JUST_MS
            down -> false
            // Never tried yet: it was not wanted until now.
            upAt == 0L -> false
            why == Why.Network -> now() - upAt < JUST_MS
            else -> why == Why.Shown || now() - heardAt <= SILENT_MS
        }
        if (idle) return
        if (upAt > 0) { gen++; val s = conn; drop(); upAt = 0L; runCatching { s?.cancel() }; gone() }
        else { gen++; val s = conn; drop(); runCatching { s?.cancel() } }
        tries = 1
        open()
    }

    /** Whether news may have been missed, asked once. */
    fun takeMissed(): Boolean = missed.also { missed = false }
    /** It could not be read: ask again when the line is back. */
    fun stillMissed() { missed = true }
    val isUp: Boolean get() = upAt > 0

    companion object {
        private val STEPS = longArrayOf(0, 1_000, 2_000, 4_000, 8_000, 15_000)
        /** Up this long, the next loss starts from the first step again. */
        const val STEADY_MS = 10_000L
        /** Not ready by then: a failed try (a dead network can leave it hanging). */
        const val OPEN_MS = 15_000L
        /** A try this long after a loss says Offline; a blip does not. */
        const val BLIP_MS = 1_200L
        private const val JUST_MS = 1_000L
        /** Silent this long when the app's line dropped: open only by looks. */
        private const val SILENT_MS = 3_000L

        /** The wait before try [n] (0 the first after a loss); [chance] 0..1. */
        fun wait(n: Int, chance: Double): Long = Math.round(STEPS[n.coerceIn(0, STEPS.size - 1)] * (0.9 + 0.2 * chance))
    }
}

/**
 * What came while Cru had no socket (lost, asleep, folded away): the server's conversation read once and put into
 * the one on screen, each message once and in its place ([CruChat.merge]). Shown, never said: its moment is gone.
 * As the web's catchUp.
 */
internal class CruMissed(
    private val ui: MutableStateFlow<VoiceUi>,
    private val scope: CoroutineScope,
    private val now: () -> Long,
    /** The server's last turns; null: a server without them. */
    private val fetch: suspend () -> VoiceHistory?,
    /** The key of the message still being answered, or "": its answer comes by its own way. */
    private val mine: () -> String,
    /** The conversation as it now is was read: what it brought is seen if it is in view. */
    private val done: () -> Unit,
    /** The newest news in it, for the voice view. */
    private val show: (CruMsg) -> Unit,
    /** Messages whose lost answer it brought. */
    private val found: (Set<String>) -> Unit,
    /** Trying again soon makes sense: the line is up. */
    private val up: () -> Boolean,
    private val failed: () -> Unit,
) {
    private var job: Job? = null
    private var more = false
    private var caught = emptyList<String>()
    private var caughtAt = 0L

    /** Read it; news from [since] on counts as new to the voice view (0: none does). */
    fun read(since: Long) {
        if (job?.isActive == true) { more = true; return }
        job = scope.launch {
            var n = 0
            while (true) {
                more = false
                val r = try { fetch() ?: return@launch } catch (e: CancellationException) { throw e } catch (_: Exception) {
                    if (n++ < TRIES && up()) { delay(AGAIN_MS); if (up()) continue }
                    failed()
                    return@launch
                }
                take(r, since)
                if (!more) return@launch
            }
        }
    }

    private fun take(r: VoiceHistory, since: Long) {
        val u = ui.value
        val m = CruChat.caught(u.history, CruChat.fromTurns(r.turns), mine())
        if (m.filled.isNotEmpty()) found(m.filled)
        ui.update { it.copy(history = m.list, moreHistory = if (u.historyLoaded) it.moreHistory else r.more, historyLoaded = true, historyError = "") }
        val news = m.added.filter { it.said.isEmpty() && (it.speak.isNotEmpty() || it.show.isNotEmpty()) }
        caught = news.map { CruChat.sameKey(it) }
        caughtAt = now()
        news.lastOrNull()?.takeIf { since > 0 && it.at >= since }?.let(show)
        done()
    }

    /** News read just now that comes down the new socket as well: it is in the conversation already. */
    fun already(speak: String, show: String, media: kotlinx.serialization.json.JsonArray?): Boolean {
        val k = CruChat.sameKey(CruMsg(0, "", speak, show, media = media ?: NoMedia))
        if (now() - caughtAt >= TWICE_MS || k !in caught) return false
        caught = caught - k
        return true
    }

    companion object {
        private const val TRIES = 3
        private const val AGAIN_MS = 2_000L
        private const val TWICE_MS = 10_000L
    }
}
