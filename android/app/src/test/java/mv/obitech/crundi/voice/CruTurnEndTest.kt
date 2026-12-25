package mv.obitech.crundi.voice

import mv.obitech.crundi.api.Acted
import mv.obitech.crundi.api.VoiceReply
import mv.obitech.crundi.api.VoiceStep
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A turn ends whatever order its events come in (18 Dec, the owner: on the web a reply left Thinking, the dots
 * and the Workings spinner running until Cru was reopened). Replayed through what VoiceController runs (TurnRig:
 * the real CruTurns.answer and VoiceMachine, UAT F26): the state moves on, the spinner becomes the chevron with
 * the final count, the dots go (CruChat.thinking false: the typing bubble and its frame loop leave the list).
 */
class CruTurnEndTest {
    private val rig = TurnRig()
    private val ui get() = rig.ui.value

    private fun reply(id: String, speak: String = "Done, Sir.", workings: List<VoiceStep> = emptyList(), ok: Boolean = true) =
        rig.answer(id, if (ok) VoiceReply(ok = true, speak = speak, workings = workings) else VoiceReply(ok = false, error = "Could not reach the server", workings = workings))

    private fun assertEnded() {
        assertNotEquals(Phase.Thinking, ui.state.phase)
        assertFalse("the dots go", CruChat.thinking(ui.state))
        assertEquals("", ui.askingKey)
        for (m in ui.history) {
            assertFalse("${m.key}'s row runs", CruTurn.live(m, ui))
            assertFalse("${m.key} has a running step", CruWorkings.running(m.workings))
            assertFalse(CruWorkings.running(CruTurn.steps(m, CruTurn.live(m, ui))))
        }
    }

    private val final = listOf(VoiceStep("kanban_list", "Read the board", true, "", 240.0), VoiceStep("get_service_logs", "Read the logs", true, "", 410.0))

    private fun asked(text: String): String { rig.open(); rig.type(text); return rig.reqs.last().id }

    @Test fun stepsThenTheReply() {
        val id = asked("what is on the board?")
        rig.begin(id, 0, "Reading the board"); assertTrue(CruTurn.live(rig.msg(id), ui))
        rig.done(id, 0); rig.begin(id, 1, "Reading the logs"); rig.done(id, 1)
        reply(id, workings = final)
        assertEnded()
        assertEquals("2 steps", CruWorkings.countWords(rig.msg(id).workings))
        assertEquals("Read the board", rig.msg(id).workings[0].what)
    }

    @Test fun aStepsEndAfterTheReply() {
        val id = asked("what is on the board?")
        rig.begin(id, 0, "Reading the board"); rig.begin(id, 1, "Reading the logs")
        // The answer overtakes step 1's end, from a server that sends no final workings.
        reply(id)
        assertEnded()
        assertEquals(listOf(true, true), rig.msg(id).workings.map { it.ok })
        // The late end and a late start change nothing: the turn is over.
        val was = ui
        rig.done(id, 1, ok = false); rig.begin(id, 2, "Something late")
        assertEquals(was, ui)
        assertEnded()
        assertEquals("2 steps", CruWorkings.countWords(rig.msg(id).workings))
    }

    @Test fun aReplyWithNoSteps() {
        val id = asked("hello")
        assertTrue("Thinking, before any step", CruChat.thinking(ui.state))
        reply(id, speak = "Hello, Sir.")
        assertEnded()
        assertTrue(rig.msg(id).workings.isEmpty())
        assertEquals("Hello, Sir.", rig.msg(id).speak)
    }

    @Test fun twoTurnsBackToBack() {
        val a = asked("first")
        rig.begin(a, 0, "Reading the board")
        // Typed while Cru thinks: queued, asked the moment the first answer comes.
        rig.type("second")
        reply(a, workings = final.take(1))
        val b = rig.reqs[1].id
        assertEquals(Phase.Thinking, ui.state.phase)
        assertEquals("q$b", ui.askingKey)
        assertFalse("the first turn's row has stopped", CruTurn.live(rig.msg(a), ui))
        assertTrue(CruTurn.live(rig.msg(b), ui))
        // The first turn's late steps never land on the second.
        rig.done(a, 0, ok = false); rig.begin(a, 1, "Late")
        assertEquals("1 step", CruWorkings.countWords(rig.msg(a).workings))
        assertTrue(rig.msg(b).workings.isEmpty())
        rig.begin(b, 0, "Reading the logs"); rig.done(b, 0)
        reply(b, workings = final)
        assertEnded()
        assertEquals("2 steps", CruWorkings.countWords(rig.msg(b).workings))
    }

    @Test fun aReconnectMidTurn() {
        val id = asked("check the server")
        rig.begin(id, 0, "Reading the board"); rig.begin(id, 1, "Reading the logs")
        // The events line dropped: step 1's end and step 2 never came. The line is back: asked again ...
        rig.now += 4_000
        rig.reconnect()
        assertEquals(2, rig.req(id).sends)
        // ... the request fails on the way and the resend answers, with no workings (an older answer).
        rig.fail(id, mv.obitech.crundi.api.ApiException(0, "offline"), which = 0)
        rig.answer(id, VoiceReply(ok = true, speak = "Done, Sir."), which = 1)
        assertEnded()
        assertEquals("2 steps", CruWorkings.countWords(rig.msg(id).workings))
    }

    @Test fun aReconnectMidTurnThenTheAnswer() {
        val id = asked("check the server")
        rig.begin(id, 0, "Reading the board")
        reply(id, workings = final)
        assertEnded()
        assertEquals("2 steps", CruWorkings.countWords(rig.msg(id).workings))
    }

    @Test fun aRowFromHistoryWithAStepLeftRunningIsStill() {
        val m = CruMsg(1, "hi", "Hello", "", key = "t1", workings = listOf(CruStep("x", "Reading", null)))
        assertFalse(CruTurn.live(m, ui))
        assertFalse(CruWorkings.running(CruTurn.steps(m, false)))
        assertEquals("done", CruWorkings.outcome(CruTurn.steps(m, false)[0]))
    }

    @Test fun anAnswerHeldForHimGoesAfterEightSeconds() {
        val id = asked("hello")
        // Signs of speech with no words (noise, a cue heard back) every second: the answer waits, but not for ever.
        rig.ev(VoiceEvent.SpeechStarted(rig.now))
        val came = rig.now + 1
        reply(id, speak = "Hello, Sir.")
        assertEquals(Phase.Thinking, ui.state.phase)
        assertEquals(came, ui.state.heldAt)
        // One wake at the next due time, not a 1 s clock (UAT F15): first whether he has stopped (2.7 s after his
        // last sign), and once that is past, the cap.
        rig.ev(VoiceEvent.SpeechStarted(came + 500))
        assertEquals(came + 500 + 2_700, rig.machine.nextDue(ui.state))
        assertEquals(came + 8_000, rig.machine.nextDue(ui.state.copy(speechAt = came + 6_000)))
        var now = came
        while (now < came + 8_000) { now += 1_000; rig.ev(VoiceEvent.SpeechStarted(now - 500)); rig.ev(VoiceEvent.Tick(now)) }
        assertNotEquals(Phase.Thinking, ui.state.phase)
        assertEquals("Hello, Sir.", ui.state.reply)
        assertEquals(0L, ui.state.heldAt)
    }

    /** UAT F2: an answer that comes while a line of its turn is said is held from then, and capped the same. */
    @Test fun anAnswerHeldBehindALineIsCappedToo() {
        val id = asked("check the disk")
        rig.ev(VoiceEvent.Line("l1", "Checking the disk now, Sir.", rig.now))
        assertEquals(Phase.Speaking, ui.state.phase)
        assertTrue(ui.state.midTurn)
        val came = rig.now + 1
        reply(id, speak = "The disk is fine.")
        assertEquals(came, ui.state.heldAt)
        // He is heard over the line (the phone's gate): it stops, the turn goes on, the answer still held for him.
        rig.ev(VoiceEvent.VoiceHeard(came + 100))
        rig.ev(VoiceEvent.SpeechStarted(came + 200))
        assertEquals(Phase.Thinking, ui.state.phase)
        assertTrue(ui.state.heldReply != null)
        var now = came + 200
        while (now < came + 8_000) { now += 1_000; rig.ev(VoiceEvent.SpeechStarted(now - 500)); rig.ev(VoiceEvent.Tick(now)) }
        assertNotEquals(Phase.Thinking, ui.state.phase)
        assertEquals("The disk is fine.", ui.state.reply)
        assertEnded()
    }

    /** UAT F5: cancelled elsewhere (the phone's X, "scratch that") while this screen still thinks: the turn ends. */
    @Test fun aCancelledAnswerWhileThinkingEndsTheTurn() {
        val id = asked("clean the logs")
        rig.begin(id, 0, "Reading the logs")
        rig.answer(id, VoiceReply(ok = true, cancelled = true, acted = listOf(Acted("read_logs", "Read the logs"))))
        assertEnded()
        assertEquals(Phase.Listening, ui.state.phase)
        assertEquals("Cancelled. Already done: Read the logs.", ui.state.notice)
    }

    @Test fun aCancelledAnswerAsksWhatWasSaidMeanwhile() {
        val id = asked("clean the logs")
        rig.type("and the cache")
        rig.answer(id, VoiceReply(ok = true, cancelled = true))
        assertEquals(Phase.Thinking, ui.state.phase)
        assertEquals(2, rig.reqs.size)
        assertEquals("q" + rig.reqs[1].id, ui.askingKey)
    }
}
