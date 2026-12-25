package mv.obitech.crundi.voice

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.api.VoiceReply
import mv.obitech.crundi.api.VoiceStepEvent

/**
 * VoiceController's turns with nothing stood in for but the network: the real CruTurns (ask, answer, resend)
 * and the real VoiceMachine, joined as the controller joins them (dispatch: the state first, then an Ask
 * effect asks). Each request's answers are held until a test gives them, in whatever order it likes.
 */
@OptIn(ExperimentalCoroutinesApi::class)
internal class TurnRig(caps: Set<String> = setOf(VoiceApi.HISTORY, VoiceApi.WORKINGS, VoiceApi.TURN_ID)) {
    val scope = TestScope(StandardTestDispatcher())
    val machine = VoiceMachine(silenceMs = 30_000, startMs = 8_000)
    var now = 100L
    val ui = MutableStateFlow(VoiceUi(caps = caps))
    val turns = CruTurns(ui, scope, { now }, running = { true }, dispatch = ::ev)

    /** A request sent: [sends] how often (1, then each resend), each one's answer to give. */
    class Req(val id: String, val turn: Int) {
        val answers = ArrayList<CompletableDeferred<VoiceReply>>()
        val sends get() = answers.size
    }
    val reqs = ArrayList<Req>()
    private var n = 0

    fun ev(e: VoiceEvent) {
        val (s, fx) = machine.on(ui.value.state, e)
        ui.update { it.copy(state = s) }
        for (f in fx) if (f is VoiceEffect.Ask) ask(f.text)
    }

    private fun ask(text: String) {
        val r = Req("r${++n}", ui.value.state.turn).also { reqs += it }
        turns.ask(r.id, r.turn, typed = true, said = text) { CompletableDeferred<VoiceReply>().also { r.answers += it }.await() }
        settle()
    }

    fun settle() = scope.runCurrent()
    fun req(id: String) = reqs.first { it.id == id }

    fun open() { ev(VoiceEvent.Opened(false, 0)); ev(VoiceEvent.Ready(10)) }
    fun type(text: String) { ev(VoiceEvent.Typed(text, ++now)); settle() }
    fun begin(id: String, i: Int, what: String) = ui.update { CruTurn.step(it, VoiceStepEvent(id, i, "kanban_list", what, done = false, ok = true, ms = 0)) }
    fun done(id: String, i: Int, ok: Boolean = true) = ui.update { CruTurn.step(it, VoiceStepEvent(id, i, "", "", done = true, ok = ok, ms = 120)) }

    /** Send [which] of request [id] (0 the request itself, 1 the first resend) answers [r]. */
    fun answer(id: String, r: VoiceReply, which: Int = 0) { now++; req(id).answers[which].complete(r); settle() }
    /** Send [which] of request [id] fails on the way. */
    fun fail(id: String, e: Throwable, which: Int = 0) { now++; req(id).answers[which].completeExceptionally(e); settle() }
    /** The events line or the voice socket back, or a window resumed: VoiceController calls this. */
    fun reconnect() { turns.resend(); settle() }

    fun msg(id: String) = ui.value.history.first { it.key == "q$id" }
}
