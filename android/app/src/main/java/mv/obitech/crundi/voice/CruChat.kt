package mv.obitech.crundi.voice

import kotlinx.serialization.json.JsonArray
import mv.obitech.crundi.api.VoiceStep
import mv.obitech.crundi.api.VoiceStepEvent
import mv.obitech.crundi.api.VoiceTurn

/**
 * One exchange in the voice screen's chat view: what the owner [said] (""
 * when Cru spoke up on its own: a report, a ticker, a trigger) and Cru's
 * answer, [speak] said aloud and [show] only shown. [live]: it happened
 * while this screen was open, not loaded from the server's history.
 * [media]: what the reply showed (capability "voice-reply-media"), drawn
 * under it (CruReplyMedia): pictures, players, files, frames, cards.
 */
data class CruMsg(val at: Long, val said: String, val speak: String, val show: String, val live: Boolean = false, val key: String = "", val media: JsonArray = NoMedia, val workings: List<CruStep> = emptyList(),
    /** Sent, and it never reached the server: Resend stands by it. */
    val lost: Boolean = false,
    /** The server's time for it, once its history had it ([at] is this phone's): what paging back counts from. 0: not known. */
    val srv: Long = 0,
) {
    /** Cru's side has something to draw: words, or what it showed. */
    val answered: Boolean get() = speak.isNotEmpty() || show.isNotEmpty() || media.isNotEmpty()
}

/** No media: one shared empty list. */
val NoMedia = JsonArray(emptyList())

/** The chat view's list, with no Android in it (CruChatTest). */
object CruChat {
    /** GET /api/voice/history's turns (oldest first) as messages. */
    fun fromTurns(turns: List<VoiceTurn>): List<CruMsg> =
        turns.flatMap { t ->
            val said = if (t.report) "" else t.said.trim()
            val key = "t" + t.id + "-" + t.at
            val lines = t.updates.map { it.trim() }.filter { it.isNotEmpty() }
            // The turn's workings (capability "cru-workings"): one row under his words, above the reply.
            val steps = CruWorkings.of(t.workings)
            // Lines Cru said during the turn (capability "voice-say-now"): his words, each line, then the answer, each its own message.
            if (lines.isEmpty()) listOf(CruMsg(t.at, said, t.speak.trim(), t.show.trim(), key = key, media = t.media ?: NoMedia, workings = steps))
            else listOf(CruMsg(t.at, said, "", "", key = key, workings = steps)) + lines.mapIndexed { i, l -> CruMsg(t.at, "", l, "", key = "$key-u$i") } +
                CruMsg(t.at, "", t.speak.trim(), t.show.trim(), key = "$key-a", media = t.media ?: NoMedia)
        }.filter { it.said.isNotEmpty() || it.answered || it.workings.isNotEmpty() }

    /**
     * [got] from the server joined to what is shown: [older] pages go before
     * it; the newest are put in it, each message once ([caught]).
     */
    fun merge(current: List<CruMsg>, got: List<CruMsg>, older: Boolean, mine: String = ""): List<CruMsg> =
        if (older) got + current else caught(current, got, mine).list

    /** What [caught] came to: the [list], the messages it [added], and the keys of those whose missing answer it [filled] in. */
    class Caught(val list: List<CruMsg>, val added: List<CruMsg>, val filled: Set<String>)

    private fun norm(t: String) = t.trim().replace(SPACES, " ")
    private val SPACES = Regex("\\s+")
    /** Matched on the words alone: a file's line here is shorter than the server's copy of it. */
    private fun saidOf(m: CruMsg) = norm(CruAttach.plain(m.said))
    private fun outOf(m: CruMsg) = norm(m.speak + " " + m.show)
    /** Two messages with the same key are the same one: the words, or with none, what was shown. */
    internal fun sameKey(m: CruMsg): String {
        val said = norm(m.said); val out = outOf(m)
        val media = if (said.isNotEmpty() || out.isNotEmpty()) "" else m.media.joinToString(",") { e ->
            val o = e as? kotlinx.serialization.json.JsonObject
            fun f(k: String) = (o?.get(k) as? kotlinx.serialization.json.JsonPrimitive)?.content.orEmpty()
            f("kind") + ":" + f("id").ifEmpty { f("url") }.ifEmpty { f("title") }.ifEmpty { f("name") }
        }
        return saidOf(m) + "\u0001" + out + "\u0001" + media
    }

    /**
     * The server's last messages [got] put into the ones on screen [have], each once (the web's mergeTurns). One the
     * screen has stays as it is, key and all (its pictures and workings are not made anew); one it never got comes in
     * its place. The message [mine], still being answered, is left to its own answer.
     */
    fun caught(have: List<CruMsg>, got: List<CruMsg>, mine: String = ""): Caught {
        val asked = have.firstOrNull { mine.isNotEmpty() && it.key == mine }?.let(::saidOf).orEmpty()
        val theirs = if (asked.isEmpty()) null else got.lastOrNull { m -> saidOf(m).let { it.isNotEmpty() && (it == asked || asked in it || Speech.isEcho(it, asked)) } }?.key
        val new = if (theirs == null) got else got.filterNot { it.key == theirs || it.key.startsWith("$theirs-") }
        val res = new.toMutableList()
        val used = BooleanArray(have.size)
        val had = BooleanArray(new.size)
        val filled = HashSet<String>()
        // Newest first, each once: the same words said twice are two messages.
        fun pass(same: (CruMsg, CruMsg) -> Boolean, keep: (CruMsg, CruMsg) -> CruMsg) {
            for (g in new.indices.reversed()) {
                if (had[g]) continue
                val h = have.indices.reversed().firstOrNull { !used[it] && (mine.isEmpty() || have[it].key != mine) && same(have[it], new[g]) } ?: continue
                used[h] = true; had[g] = true
                res[g] = keep(have[h], new[g])
            }
        }
        val asIs = { h: CruMsg, g: CruMsg -> if (h.srv == g.at || !h.live) h else h.copy(srv = g.at) }
        // Loaded before: the same turn, as the server has it now.
        pass({ h, g -> !h.live && h.key == g.key }) { h, g -> if (h == g) h else g }
        val keys = HashMap<CruMsg, String>()
        fun key(m: CruMsg) = keys.getOrPut(m) { sameKey(m) }
        pass({ h, g -> key(h) == key(g) }, asIs)
        // His words put right by the server (misheard names), the answer the same.
        pass({ h, g -> h.live && h.said.isNotEmpty() && g.said.isNotEmpty() && outOf(h).let { it.isNotEmpty() && it == outOf(g) } }, asIs)
        // His words without the answer (it was lost on the way): the answer comes in under them.
        pass({ h, g -> h.live && !h.answered && g.said.isNotEmpty() && (saidOf(h) == saidOf(g) || (h.lost && Speech.isEcho(g.said, h.said))) }) { h, g ->
            filled += h.key
            h.copy(speak = g.speak, show = g.show, media = g.media, workings = h.workings.ifEmpty { g.workings }, lost = false, srv = g.at)
        }
        val added = new.filterIndexed { i, _ -> !had[i] }
        val isNew = added.mapTo(HashSet()) { it.key }
        // What only this screen has (older ones paged in, the turn being answered) stays after what it came after.
        var pos = -1
        have.forEachIndexed { i, m ->
            if (used[i]) { pos = res.indexOfFirst { it.key == m.key }; return@forEachIndexed }
            pos++
            while (pos < res.size && res[pos].key in isNew && res[pos].at <= m.at) pos++
            res.add(pos, m)
        }
        return Caught(res, added, filled)
    }

    /**
     * What the owner just said or typed, shown at once (10 Nov: a typed "Yes"
     * never appeared while its turn ran): his bubble at the end, keyed by
     * [key] so the answer fills it in ([answered]) or a cancel takes it out ([drop]).
     */
    fun asked(current: List<CruMsg>, said: String, at: Long, key: String): List<CruMsg> {
        val t = said.trim()
        if (t.isEmpty() || current.any { it.key == key }) return current
        return current + CruMsg(at, t, "", "", live = true, key = key)
    }

    /** The message sent as [key] never reached the server ([on]), or is sent again. */
    fun lost(current: List<CruMsg>, key: String, on: Boolean): List<CruMsg> =
        if (current.none { it.key == key && it.lost != on }) current else current.map { if (it.key == key) it.copy(lost = on) else it }

    /** The answer to the message sent as [key]; added at the end when that message is not there. No [workings]: the live ones stay. */
    fun answered(current: List<CruMsg>, key: String, said: String, speak: String, show: String, at: Long, media: JsonArray? = null, workings: List<VoiceStep>? = null): List<CruMsg> {
        val i = current.indexOfFirst { it.key == key }
        if (i < 0) return add(current, said, speak, show, at, media).let { l -> if (workings.isNullOrEmpty() || l.isEmpty() || l.size == current.size) l else l.dropLast(1) + l.last().copy(workings = CruWorkings.of(workings)) }
        return current.toMutableList().also { it[i] = it[i].copy(speak = speak.trim(), show = show.trim(), media = media ?: NoMedia, workings = if (workings.isNullOrEmpty()) it[i].workings else CruWorkings.of(workings)) }
    }

    /**
     * The finished workings of the turn sent as [key] (its answer's), in place of the live ones; nothing when the
     * message is gone, or the answer has none (an older server, a failure): then the live ones stay, to be settled.
     */
    fun worked(current: List<CruMsg>, key: String, workings: List<VoiceStep>): List<CruMsg> {
        val i = current.indexOfFirst { it.key == key }
        if (i < 0 || workings.isEmpty()) return current
        return current.toMutableList().also { it[i] = it[i].copy(workings = CruWorkings.of(workings)) }
    }

    /** A live step ('voice-step') of the turn sent as [key]: its row shows it at once. */
    fun stepped(current: List<CruMsg>, key: String, e: VoiceStepEvent): List<CruMsg> {
        val i = current.indexOfFirst { it.key == key }
        if (i < 0) return current
        return current.toMutableList().also { it[i] = it[i].copy(workings = CruWorkings.step(it[i].workings, e)) }
    }

    /**
     * The turn sent as [key] is over (answered, failed, taken back or lost): its Workings row is the finished
     * one, from the answer's [workings], else the steps seen here with none left running (a step whose end never
     * came counts as done, as on the web's settleWorkings). Nothing when the message is gone.
     */
    fun ended(current: List<CruMsg>, key: String, workings: List<VoiceStep>): List<CruMsg> {
        val i = current.indexOfFirst { it.key == key }
        if (i < 0) return current
        val was = current[i].workings
        val now = if (workings.isNotEmpty()) CruWorkings.of(workings) else CruWorkings.settled(was)
        return if (now == was) current else current.toMutableList().also { it[i] = it[i].copy(workings = now) }
    }

    /** A message taken back (cancelled): out of the list. */
    fun drop(current: List<CruMsg>, key: String): List<CruMsg> = current.filterNot { it.key == key && !it.answered }

    /**
     * What waits to be asked next while Cru answers (said or typed meanwhile):
     * shown on the screen as queued, then asked as soon as the answer comes.
     */
    // Also while Cru speaks: words held then stay in sight as queued, never vanish (12 Nov).
    fun queued(s: VoiceState): String = if (s.phase == Phase.Thinking || s.phase == Phase.Speaking) s.pending.trim() else ""

    /** An exchange that just happened, at the end; nothing when it is empty. */
    fun add(current: List<CruMsg>, said: String, speak: String, show: String, at: Long, media: JsonArray? = null): List<CruMsg> {
        val m = CruMsg(at, said.trim(), speak.trim(), show.trim(), live = true, key = "l$at-${current.size}", media = media ?: NoMedia)
        return if (m.said.isEmpty() && !m.answered) current else current + m
    }

    /**
     * The words being heard now, shown as a faded bubble of the owner's: while
     * listening, and while Cru thinks only words still coming in (what was
     * asked is in the list already, what is queued shows as [queued]).
     */
    fun hearing(s: VoiceState): String {
        val h = s.heard.trim()
        if (h.isEmpty()) return ""
        return when (s.phase) {
            Phase.Listening -> h
            Phase.Thinking -> {
                // While Cru thinks, heard is the queue and then the words coming in: only those new words here.
                val p = s.pending.trim()
                val rest = if (p.isNotEmpty() && h.startsWith(p)) h.removePrefix(p).trim() else h
                if (rest == s.asked.trim() || rest == p) "" else rest
            }
            else -> ""
        }
    }

    /** Cru is working on an answer: a typing bubble at the end of the list, where the reply will appear. */
    fun thinking(s: VoiceState): Boolean = s.phase == Phase.Thinking

    /** The message whose reply is being said now (the last with those words), or -1: the sound sign goes beside it. */
    fun speakingIndex(list: List<CruMsg>, s: VoiceState): Int {
        if (s.phase != Phase.Speaking) return -1
        val said = s.lastSaid.trim()
        if (said.isEmpty()) return -1
        return list.indexOfLast { it.speak == said }
    }

    /** Where to page back from: the oldest message's time, or 0 for the newest. */
    fun before(current: List<CruMsg>): Long = current.firstOrNull()?.let { if (it.srv > 0) it.srv else it.at } ?: 0L
}

/** One step of a turn's workings as the chat view shows it: [ok] null while it runs. */
data class CruStep(val tool: String, val what: String, val ok: Boolean?, val result: String = "", val ms: Double = 0.0) {
    val running: Boolean get() = ok == null
}

/**
 * Each turn's workings (capability "cru-workings", docs/build/redesign-5.md O7): one row per turn, folded
 * by default, "Workings" and "4 steps"; opened, a row per step with its icon, Cru's words for it and how it
 * ended. The pure rules, with no Compose in them (CruChatTest); CruWorkingsRow draws them.
 */
object CruWorkings {
    private val MORE = Regex("^and (\\d+) more$")

    fun of(steps: List<VoiceStep>): List<CruStep> = steps.map { CruStep(it.tool, it.what.trim(), it.ok, it.result, it.ms) }

    /** A live step began (its words) or ended (how): placed by its number, the list grown to it if a start was missed. */
    fun step(list: List<CruStep>, e: VoiceStepEvent): List<CruStep> {
        val out = list.toMutableList()
        while (out.size <= e.i) out += CruStep("", "", null)
        val was = out[e.i]
        out[e.i] = if (e.done) was.copy(ok = e.ok, ms = e.ms.toDouble()) else was.copy(tool = e.tool.ifEmpty { was.tool }, what = e.what.trim().ifEmpty { was.what }, ok = if (was.ok != null && was.what.isNotEmpty()) was.ok else null)
        return out
    }

    /** How many steps: the server's last "and 12 more" counts for the 12 it stands for. */
    fun count(steps: List<CruStep>): Int {
        val more = steps.lastOrNull()?.takeIf { it.tool.isEmpty() }?.let { MORE.find(it.what)?.groupValues?.get(1)?.toIntOrNull() }
        return if (more != null) steps.size - 1 + more else steps.size
    }

    /** "1 step", "4 steps". */
    fun countWords(steps: List<CruStep>): String = count(steps).let { if (it == 1) "1 step" else "$it steps" }

    /** The steps with none left running: one whose end never came counts as done (a turn over, or one from history). */
    fun settled(steps: List<CruStep>): List<CruStep> = if (!running(steps)) steps else steps.map { if (it.running) it.copy(ok = true) else it }

    /** A step still runs: the row's chevron is a spinner, and the step under way is said. */
    fun running(steps: List<CruStep>): Boolean = steps.any { it.running }

    /** The step under way ("Reading the board"), else the last one's words. */
    fun current(steps: List<CruStep>): String = (steps.lastOrNull { it.running } ?: steps.lastOrNull())?.what.orEmpty()

    /** How a step ended, at its row's end: "failed", a short figure it returned, or "done"; "" while it runs and for the "more" line. */
    fun outcome(s: CruStep): String = when {
        s.running -> ""
        s.tool.isEmpty() && MORE.matches(s.what) -> ""
        s.ok == false -> "failed"
        s.result.trim().let { it.isNotEmpty() && it.length <= 12 && '\n' !in it } -> s.result.trim()
        else -> "done"
    }

    /** The icon for a step, by its tool's kind (the one icon set). */
    fun icon(tool: String): String {
        val t = tool.lowercase()
        return when {
            t.isEmpty() -> "more"
            "kanban" in t || "board" in t || "card" in t || "task" in t -> "kanban"
            "terminal" in t || "command" in t || "shell" in t || "bash" in t || "run" in t -> "terminal"
            "search" in t || "find" in t || "grep" in t -> "search"
            "web" in t || "fetch" in t || "browse" in t || "url" in t -> "globe"
            "memory" in t || "notebook" in t || "note" in t -> "book"
            "schedule" in t || "remind" in t || "wake" in t -> "clock"
            "say" in t || "speak" in t || "message" in t || "send" in t -> "message-square"
            "show" in t || "screen" in t || "image" in t || "picture" in t -> "image"
            "service" in t || "server" in t -> "server"
            "file" in t || "read" in t || "write" in t -> "file-text"
            else -> "tool"
        }
    }

    /** A step's result as its opened row shows it: at most 12 lines. */
    fun resultLines(s: CruStep): String = s.result.lines().take(12).joinToString("\n").trimEnd()
}

/**
 * The chat view's side of the turn this screen waits on, in whatever order its events come (18 Dec: on the web a
 * reply left Thinking, its dots and the Workings spinner running): asked, its live steps, then its end. The
 * controller calls these; CruTurnEndTest replays the orders (steps before the reply, a step's end after it, no
 * steps, two turns back to back, a reconnect mid-turn).
 */
object CruTurn {
    /** Asked as [requestId]: his words in the list at once, and this is the turn waited on. */
    fun asked(ui: VoiceUi, said: String, at: Long, requestId: String): VoiceUi {
        val key = "q$requestId"
        return ui.copy(history = CruChat.lost(CruChat.asked(ui.history, said, at, key), key, false), askingKey = key, lost = "")
    }

    /** A live step ('voice-step'): only for the turn still waited on; one that comes after its answer changes nothing. */
    fun step(ui: VoiceUi, e: VoiceStepEvent): VoiceUi {
        val key = "q" + e.requestId
        if (e.requestId.isEmpty() || ui.askingKey != key) return ui
        return ui.copy(history = CruChat.stepped(ui.history, key, e))
    }

    /** The turn sent as [key] is over: no longer waited on, and its Workings row finished ([CruChat.ended]). */
    fun ended(ui: VoiceUi, key: String, workings: List<VoiceStep>): VoiceUi =
        ui.copy(askingKey = if (ui.askingKey == key) "" else ui.askingKey, history = CruChat.ended(ui.history, key, workings))

    /** A turn's Workings row runs (the spinner, the step under way) only while Cru still thinks about that very turn. */
    fun live(m: CruMsg, ui: VoiceUi): Boolean = m.key.isNotEmpty() && m.key == ui.askingKey && CruChat.thinking(ui.state)

    /** The steps its row draws: as they come while it runs, else with none left running. */
    fun steps(m: CruMsg, live: Boolean): List<CruStep> = if (live) m.workings else CruWorkings.settled(m.workings)
}

/**
 * The written detail under Cru's spoken reply (the server's splitReply: the text after a line of "---" is shown,
 * not said), folded by default under a "Details" row with its size (18 Dec, the owner: it can be very long).
 * The same rules as the web's crundi-voice.js (detailCount): CruDetailTest.
 */
object CruDetail {
    private val ITEM = Regex("^\\s*(?:[-*\u2022]|\\d+[.)])\\s+")

    /** "12 items" when it is a list (two or more list lines), else its non-blank lines ("1 line", "7 lines"). */
    fun count(text: String): String {
        val lines = text.split('\n').filter { it.isNotBlank() }
        val items = lines.count { ITEM.containsMatchIn(it) }
        return if (items >= 2) plural(items, "item") else plural(maxOf(1, lines.size), "line")
    }

    /** Folded first: opened in place; always open when there is no spoken part to fold it under. */
    fun open(speak: String, opened: Boolean): Boolean = speak.isBlank() || opened

    private fun plural(n: Int, word: String) = if (n == 1) "1 $word" else "$n ${word}s"
}

/** The chat view's Speaking sign, as numbers from an animation's [t] (0 to 1, looping). The thinking dots are still, as the web's. */
object VoiceIndicators {
    /** How lit wave [k] (0 inner, 1 outer) of the speaking speaker is, 0.25 to 1: the inner first, then the outer. */
    fun wave(t: Float, k: Int): Float {
        val x = ((t - k * 0.3f) % 1f + 1f) % 1f
        return if (x < 0.6f) (0.25f + 0.75f * kotlin.math.sin(x / 0.6f * Math.PI.toFloat())).coerceIn(0.25f, 1f) else 0.25f
    }
}

/** Voice or keyboard: which the voice screen opens in (CruModeTest). */
object CruMode {
    /**
     * Voice can't work here: no microphone permission, no Deepgram key on the
     * server, or Deepgram's limit reached and no recogniser on the phone to
     * take over. [deepgramKeySet] null: not known yet (never fetched).
     */
    fun voiceUnavailable(micGranted: Boolean, deepgramKeySet: Boolean?, deepgramLimitReached: Boolean, deviceRecogniser: Boolean): Boolean =
        !micGranted || noVoice(deepgramKeySet, deepgramLimitReached, deviceRecogniser)

    /** The server can't hear him: no Deepgram key, or past the month's limit with no recogniser here (UAT F73). */
    fun noVoice(deepgramKeySet: Boolean?, deepgramLimitReached: Boolean, deviceRecogniser: Boolean): Boolean =
        deepgramKeySet == false || (deepgramLimitReached && !deviceRecogniser)

    /** Keyboard when voice can't work; otherwise the owner's last choice on this device ([saved] null: never chosen, voice). */
    fun startInKeyboard(saved: Boolean?, voiceUnavailable: Boolean): Boolean = voiceUnavailable || saved == true
}
