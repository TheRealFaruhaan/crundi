package mv.obitech.crundi.voice

import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.api.VoiceReply
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The controller's turns (CruTurns, UAT F3, F26): the first answer wins and a copy is never applied twice; a lost
 * answer is asked for again only on an event, at least 3 s after the request, only on a server that takes it;
 * and a turn whose request and resend both fail still ends, with the request's own error.
 */
class CruTurnsTest {
    private val offline = ApiException(0, "Could not reach the server")

    private fun thinking(rig: TurnRig): String {
        rig.open(); rig.type("hello")
        assertEquals(Phase.Thinking, rig.ui.value.state.phase)
        return rig.reqs.single().id
    }

    @Test fun theFirstAnswerWinsAndACopyIsNotAppliedTwice() {
        val rig = TurnRig()
        val id = thinking(rig)
        rig.now += 4_000
        rig.reconnect()
        assertEquals(2, rig.req(id).sends)
        rig.answer(id, VoiceReply(ok = true, speak = "Hello from the resend."), which = 1)
        assertEquals(Phase.Listening, rig.ui.value.state.phase)
        assertEquals("Hello from the resend.", rig.msg(id).speak)
        val after = rig.ui.value
        // The request's own copy, late: nothing changes.
        rig.answer(id, VoiceReply(ok = true, speak = "Hello from the request."), which = 0)
        assertEquals(after, rig.ui.value)
        assertNull(rig.turns.asking)
    }

    @Test fun aResendWaitsThreeSecondsAndIsSentOnce() {
        val rig = TurnRig()
        val id = thinking(rig)
        rig.now += 1_000
        rig.reconnect()
        assertEquals("too soon", 1, rig.req(id).sends)
        rig.now += 3_000
        rig.reconnect(); rig.reconnect()
        assertEquals("one at a time", 2, rig.req(id).sends)
    }

    @Test fun anOlderServerIsNeverAskedAgain() {
        val rig = TurnRig(caps = setOf(VoiceApi.HISTORY))
        val id = thinking(rig)
        rig.now += 10_000
        rig.reconnect()
        assertEquals(1, rig.req(id).sends)
    }

    @Test fun theRequestAndItsResendBothFailAndTheTurnStillEnds() {
        val rig = TurnRig()
        val id = thinking(rig)
        rig.now += 4_000
        rig.reconnect()
        // The request fails while it is asked for again: held, the resend answers ...
        rig.fail(id, offline, which = 0)
        assertEquals(Phase.Thinking, rig.ui.value.state.phase)
        // ... and fails too: the request's own error ends the turn (UAT F3).
        rig.fail(id, offline, which = 1)
        assertNotEquals(Phase.Thinking, rig.ui.value.state.phase)
        assertEquals(CruTurns.UNREACHABLE, rig.ui.value.state.notice)
        assertEquals("", rig.ui.value.askingKey)
        assertNull(rig.turns.asking)
    }

    @Test fun theResendFailsFirstAndTheRequestsAnswerStillEndsIt() {
        val rig = TurnRig()
        val id = thinking(rig)
        rig.now += 4_000
        rig.reconnect()
        rig.fail(id, RuntimeException("connection reset"), which = 1)
        // The request is still on its way: it ends the turn.
        assertEquals(Phase.Thinking, rig.ui.value.state.phase)
        rig.answer(id, VoiceReply(ok = true, speak = "Here it is."), which = 0)
        assertEquals(Phase.Listening, rig.ui.value.state.phase)
        assertEquals("Here it is.", rig.msg(id).speak)
    }

    @Test fun theResendFailsAndThenTheRequestFails() {
        val rig = TurnRig()
        val id = thinking(rig)
        rig.now += 4_000
        rig.reconnect()
        rig.fail(id, RuntimeException("connection reset"), which = 1)
        rig.fail(id, offline, which = 0)
        assertNotEquals(Phase.Thinking, rig.ui.value.state.phase)
        assertEquals(CruTurns.UNREACHABLE, rig.ui.value.state.notice)
    }

    @Test fun aFailureIsReadAsAnAnswer() {
        val rig = TurnRig()
        val id = thinking(rig)
        rig.fail(id, ApiException(404, "Not found"))
        assertEquals(VoiceApi.UNSUPPORTED, rig.ui.value.state.notice)
        rig.type("again")
        rig.fail(rig.reqs[1].id, IllegalStateException("boom"))
        assertEquals("boom", rig.ui.value.state.notice)
        assertTrue(rig.ui.value.state.phase != Phase.Thinking)
    }

    /** A turn that never reached the server keeps a Resend by its words: the same request again, its answer in their place. */
    @Test fun aLostTurnIsSentAgainAsItWas() {
        val rig = TurnRig()
        val id = thinking(rig)
        rig.fail(id, offline)
        assertEquals("Could not reach the server", rig.ui.value.state.notice)
        assertTrue(rig.msg(id).lost); assertEquals("q$id", rig.ui.value.lost)
        rig.turns.again("q$id"); rig.settle()
        assertEquals("the same request", 2, rig.req(id).sends)
        assertEquals("nothing asked anew", 1, rig.reqs.size)
        assertEquals(Phase.Thinking, rig.ui.value.state.phase)
        assertEquals(false, rig.msg(id).lost); assertEquals("", rig.ui.value.lost)
        // While it is answered a second tap sends nothing.
        rig.turns.again("q$id"); rig.settle()
        assertEquals(2, rig.req(id).sends)
        rig.answer(id, VoiceReply(ok = true, speak = "Here."), which = 1)
        assertEquals("Here.", rig.msg(id).speak)
        assertEquals(1, rig.ui.value.history.size)
    }

    /** Lost, another asked and answered, then the lost one sent again: its answer still comes under its own words. */
    @Test fun aLostTurnCanBeSentAfterAnother() {
        val rig = TurnRig()
        val id = thinking(rig)
        rig.fail(id, ApiException(502, "Bad gateway"))
        rig.type("and this?")
        val next = rig.reqs[1].id
        assertEquals("", rig.ui.value.lost)
        assertTrue("its words keep the Resend", rig.msg(id).lost)
        rig.answer(next, VoiceReply(ok = true, speak = "Second."))
        rig.turns.again("q$id"); rig.settle()
        rig.answer(id, VoiceReply(ok = true, speak = "First."), which = 1)
        assertEquals(listOf("First.", "Second."), rig.ui.value.history.map { it.speak })
    }

    /** Refused by the server: it arrived, so there is nothing to send again. */
    @Test fun aRefusedTurnHasNoResend() {
        val rig = TurnRig()
        val id = thinking(rig)
        rig.fail(id, ApiException(500, "No credit left"))
        assertEquals(false, rig.msg(id).lost)
        assertEquals("", rig.ui.value.lost)
    }
}
