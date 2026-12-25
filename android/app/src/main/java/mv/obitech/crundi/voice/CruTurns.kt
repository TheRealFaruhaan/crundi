package mv.obitech.crundi.voice

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.api.VoiceReply

/**
 * The turns VoiceController asks, and how each ends (UAT F3, F26): asked, answered once (the first answer
 * wins, a resend's copy is never applied twice), asked for again when the line comes back, and always settled,
 * even when the request and its resend both fail. The controller's own code, with no Android in it, so
 * CruTurnsTest and CruTurnEndTest drive exactly what the app runs.
 */
internal class CruTurns(
    private val ui: MutableStateFlow<VoiceUi>,
    private val scope: CoroutineScope,
    private val now: () -> Long,
    /** The session is open (a closed one takes no answers from a resend). */
    private val running: () -> Boolean,
    /** The machine hears the answer (VoiceController.dispatch). */
    private val dispatch: (VoiceEvent) -> Unit,
    /** Before the machine hears it: Cru may have just turned itself up or down, so the reply is said at the new volume. */
    private val before: (VoiceReply) -> Unit = {},
    /** After it: the notes and the phone's actions an answer brings, the settings again. [current]: it was this turn's. */
    private val after: (VoiceReply, Boolean) -> Unit = { _, _ -> },
) {
    /**
     * A request this screen waits on: its [id] matches the lines Cru says during it (ListenEvent.Update) and its
     * steps; [had] those lines already shown, [shown] any were, so the answer is its own message.
     */
    class Asking(val id: String, val turn: Int, val typed: Boolean, val key: String, val said: String, val at: Long, val send: suspend () -> VoiceReply) {
        val had = HashSet<String>()
        var shown = false
        /** Its answer is in (the first one: a resend's copy of it is not applied twice). */
        var done = false
        /** Asked for again now ([resend]). */
        var again = false
        /** The request itself failed while it was being asked for again: the turn ends with this if the resend fails too. */
        var failed: VoiceReply? = null
    }

    /** The turns that never reached the server, by their message's key: each can be sent again ([again]). */
    private val lost = HashMap<String, Asking>()

    /** The turn still waited on, or null once answered. */
    var asking: Asking? = null
        private set

    /** Asked as [requestId] (the machine's [turn]): his words in the list at once, then the request on its way. */
    fun ask(requestId: String, turn: Int, typed: Boolean, said: String, send: suspend () -> VoiceReply): Asking {
        ui.update { CruTurn.asked(it, said, now(), requestId) }
        return start(Asking(requestId, turn, typed, "q$requestId", said, now(), send))
    }

    private fun start(me: Asking): Asking {
        asking = me
        scope.launch {
            val r = fetch(me.send)
            // Failed while it is being asked for again: the resend answers, or, failing too, this ends the turn.
            if (!r.ok && me.again) { me.failed = r; return@launch }
            answer(me, r)
        }
        return me
    }

    /**
     * Resend, on the message [key] whose turn was lost: the very same request (had it arrived after all, the server
     * gives its answer and runs nothing twice), its answer in that message's place. Not while another is answered.
     */
    fun again(key: String) {
        val was = lost[key] ?: return
        if (ui.value.kid?.on == true) return
        val turn = ui.value.state.turn
        dispatch(VoiceEvent.Resend(was.said, now()))
        val s = ui.value.state
        // The machine took it only when it numbered a new turn.
        if (s.phase != Phase.Thinking || s.turn == turn) return
        lost.remove(key)
        ui.update { CruTurn.asked(it, was.said, now(), was.id) }
        start(Asking(was.id, s.turn, was.typed, was.key, was.said, now(), was.send))
    }

    /**
     * The answer to the turn being waited on, asked for again (18 Dec): its response can be lost on the way (a
     * phone changing networks, a dropped tunnel) and nothing else would end Thinking before the read timeout.
     * Safe: the server gives a resend of the same request the same turn's result (capability "voice-turn-id").
     * Called on events only (the events line or the voice socket back, the app back in front), never a clock.
     */
    fun resend() {
        val me = asking ?: return
        val u = ui.value
        val s = u.state
        if (!running() || me.done || me.again || VoiceApi.TURN_ID !in u.caps) return
        if (s.phase != Phase.Thinking || s.turn != me.turn || s.heldReply != null || now() - me.at < RESEND_AFTER_MS) return
        me.again = true
        scope.launch {
            val r = runCatching { me.send() }.getOrNull()
            me.again = false
            if (!running()) return@launch
            when {
                r != null -> answer(me, r)
                // Both failed: the turn ends with the request's own error (never left on Thinking, UAT F3). The
                // request still on its way (only the resend failed): its answer, or its error, ends it.
                me.failed != null -> answer(me, me.failed!!)
            }
        }
    }

    /** The answer to the turn [me] (the first that comes: once only): the chat view, then the machine. */
    fun answer(me: Asking, r: VoiceReply) {
        if (me.done) return
        me.done = true
        // No longer waited on: lines and steps that come after it change nothing.
        if (asking === me) asking = null
        val key = me.key
        before(r)
        // Thinking, or saying a line of this turn (the answer waits for it in the machine): the answer is this turn's.
        val current = ui.value.state.let { (it.phase == Phase.Thinking || (it.phase == Phase.Speaking && it.midTurn)) && it.turn == me.turn }
        if (r.cancelled) ui.update { it.copy(history = if (r.workings.isEmpty()) CruChat.drop(it.history, key) else CruChat.worked(it.history, key, r.workings)) }
        else if (current && r.ok) {
            // Lines this screen never got (the socket dropped) go in first; after any lines, the answer is a message of its own.
            for (u in r.updates) if (u.id.isNotEmpty() && me.had.add(u.id) && u.speak.isNotBlank()) { me.shown = true; add("", u.speak.trim(), "") }
            // The answer's workings, finished, replace the live ones under his words.
            if (me.shown) { ui.update { it.copy(history = CruChat.worked(it.history, key, r.workings)) }; add("", r.speak, r.show, r.media) }
            else ui.update { it.copy(history = CruChat.answered(it.history, key, me.said, r.speak, r.show, now(), r.media, r.workings)) }
        }
        // It never got there: his words keep a Resend (not the child's: that screen shows no such thing).
        if (current && !r.ok && r.error == UNREACHABLE && ui.value.kid?.on != true && ui.value.history.any { it.key == key }) {
            lost[key] = me
            ui.update { it.copy(history = CruChat.lost(it.history, key, true), lost = key) }
        }
        // The turn is over, whatever came or did not: no longer waited on, its Workings row finished (the chevron, the final count).
        ui.update { CruTurn.ended(it, key, r.workings) }
        // Typed: read, not said (no speech made for it, so Cru works without Deepgram); the speaker on its bubble says it.
        dispatch(VoiceEvent.Reply(r.ok, r.speak, r.show, r.error, now(), r.pending.firstOrNull()?.question.orEmpty(), r.needsUnlock, r.close, turn = me.turn,
            cancelled = r.cancelled, acted = r.acted.map { it.what }.filter { it.isNotBlank() }, silent = me.typed && VoiceApi.HISTORY in ui.value.caps))
        after(r, current)
    }

    /** The answers of these messages came after all, in the conversation read again (CruMissed): no Resend for them. */
    fun found(keys: Set<String>) {
        for (k in keys) lost.remove(k)
        ui.update { u -> if (u.lost !in keys) u else u.copy(lost = "", state = if (u.state.notice == UNREACHABLE) u.state.copy(notice = "") else u.state) }
    }

    /** The session is over: nothing is waited on. */
    fun clear() { asking = null }

    private fun add(said: String, speak: String, show: String, media: kotlinx.serialization.json.JsonArray? = null) =
        ui.update { it.copy(history = CruChat.add(it.history, said, speak, show, now(), media)) }

    companion object {
        /** A resend waits this long after the request went: a quick answer needs none. */
        const val RESEND_AFTER_MS = 3_000L
        const val UNREACHABLE = "Could not reach the server"

        /** The request sent, its failure read as an answer (the machine says it and the turn ends). */
        suspend fun fetch(send: suspend () -> VoiceReply): VoiceReply = try { send() } catch (e: ApiException) {
            VoiceReply(ok = false, error = when {
                // A gateway's error (the tunnel between, not Cru) is the way there too.
                e.offline || e.status in 502..504 -> UNREACHABLE
                VoiceApi.unsupported(e) -> VoiceApi.UNSUPPORTED
                else -> e.message
            })
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { VoiceReply(ok = false, error = e.message ?: "Something went wrong") }
    }
}
