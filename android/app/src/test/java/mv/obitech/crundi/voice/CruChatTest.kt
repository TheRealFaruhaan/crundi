package mv.obitech.crundi.voice

import mv.obitech.crundi.api.VoiceStep
import mv.obitech.crundi.api.VoiceStepEvent
import mv.obitech.crundi.api.VoiceTurn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The voice screen's chat view (CruChat) and each turn's workings (CruWorkings), keyboard or voice (CruMode), following the reply (SpeechFollow). */
class CruChatTest {
    private val turns = listOf(
        VoiceTurn(1, 1000, "usage?", "Plenty.", "5h 2%"),
        VoiceTurn(2, 2000, "[Report] build", "The build finished.", "", report = true),
        VoiceTurn(3, 3000, "", "", ""),
    )

    @Test fun turnsBecomeMessagesReportsAreCrusAlone() {
        val m = CruChat.fromTurns(turns)
        assertEquals(2, m.size)
        assertEquals("usage?", m[0].said)
        assertEquals("5h 2%", m[0].show)
        assertEquals("", m[1].said)
        assertEquals("The build finished.", m[1].speak)
        assertFalse(m[0].live)
        assertTrue(m[0].key != m[1].key)
    }

    @Test fun linesSaidDuringATurnAreMessagesOfTheirOwn() {
        val m = CruChat.fromTurns(listOf(VoiceTurn(7, 7000, "show me how", "That's all.", "", updates = listOf("Open the Kanban tab.", "Now click Add card."))))
        assertEquals(listOf("show me how", "", "", ""), m.map { it.said })
        assertEquals(listOf("", "Open the Kanban tab.", "Now click Add card.", "That's all."), m.map { it.speak })
        // Shown live here, then loaded: not twice.
        val live = listOf(CruMsg(7000, "show me how", "", "", live = true, key = "q1"), CruMsg(7001, "", "Open the Kanban tab.", "", live = true), CruMsg(7002, "", "That's all.", "", live = true))
        assertEquals(4, CruChat.merge(live, m, older = false).size)
    }

    @Test fun olderPagesGoFirstAFreshLoadKeepsWhatHappenedHere() {
        val loaded = CruChat.fromTurns(turns.take(1))
        val older = CruChat.fromTurns(listOf(VoiceTurn(0, 500, "hello", "Sir.", "")))
        assertEquals(listOf("hello", "usage?"), CruChat.merge(loaded, older, older = true).map { it.said })
        // Asked here before the history came: kept unless the server already has it.
        val here = CruChat.add(emptyList(), "usage?", "Plenty.", "5h 2%", 1001)
        val here2 = CruChat.add(here, "open kanban", "Done.", "", 4000)
        val fresh = CruChat.merge(here2, loaded, older = false)
        assertEquals(listOf("usage?", "open kanban"), fresh.map { it.said })
    }

    private fun said(l: List<CruMsg>) = l.joinToString("|") { it.said + ">" + it.speak }
    private fun live(at: Long, said: String, speak: String = "", key: String = "l$at") = CruMsg(at, said, speak, "", live = true, key = key)
    private fun got(vararg t: VoiceTurn) = CruChat.fromTurns(t.toList())

    /** What came while the socket was away, put into the conversation (as the web's mergeTurns). */
    @Test fun whatCameMeanwhileIsPutInOnceAndInItsPlace() {
        var r = CruChat.caught(listOf(live(10, "a", "A", key = "q1")), got(VoiceTurn(1, 1, "x", "X"), VoiceTurn(2, 9, "a", "A")))
        assertEquals("x>X|a>A", said(r.list)); assertEquals(1, r.added.size)
        assertEquals("the one on screen stays, key and all", "q1", r.list[1].key); assertEquals(9L, r.list[1].srv)
        r = CruChat.caught(listOf(live(10, "", "Done.")), got(VoiceTurn(1, 5, "", "Done.", report = true), VoiceTurn(2, 9, "", "Done.", report = true)))
        assertEquals("the same words said twice are two messages, one of them new", 2, r.list.size); assertEquals(1, r.added.size)
        r = CruChat.caught(got(VoiceTurn(1, 1, "old", "O"), VoiceTurn(2, 5, "c", "C")), got(VoiceTurn(2, 5, "c", "C"), VoiceTurn(3, 6, "d", "D")))
        assertEquals("older ones paged in stay above", "old>O|c>C|d>D", said(r.list))
        r = CruChat.caught(listOf(live(10, "open sent by", "Opened.")), got(VoiceTurn(1, 9, "open sentiq", "Opened.")))
        assertEquals("a misheard name the server put right is still his message", 1, r.list.size); assertTrue(r.added.isEmpty())
        // Loaded before, and the server has more of the turn now: the same message, never the same key twice.
        r = CruChat.caught(got(VoiceTurn(1, 5, "c", "")), got(VoiceTurn(1, 5, "c", "C")))
        assertEquals("c>C", said(r.list)); assertTrue(r.added.isEmpty())
    }

    @Test fun aLostAnswerComesInUnderHisWordsAndTheTurnBeingAnsweredIsLeftToIt() {
        var r = CruChat.caught(listOf(live(10, "b", key = "q1").copy(lost = true)), got(VoiceTurn(1, 9, "b", "B")))
        assertEquals("b>B", said(r.list)); assertFalse(r.list[0].lost); assertEquals(setOf("q1"), r.filled); assertTrue(r.added.isEmpty())
        val have = listOf(live(3, "yes", "Fine."), live(20, "yes", key = "q2"))
        r = CruChat.caught(have, got(VoiceTurn(1, 2, "yes", "Fine."), VoiceTurn(2, 12, "", "News.", report = true)), mine = "q2")
        assertEquals(2, r.list.count { it.said == "yes" }); assertEquals("q2", r.list.last().key); assertEquals("", r.list.last().speak)
        r = CruChat.caught(listOf(live(20, "how far", key = "q3")), got(VoiceTurn(1, 19, "how far", "Two hours.", updates = listOf("Looking."))), mine = "q3")
        assertEquals("the history has the answer first: left to the turn", "how far>", said(r.list))
    }

    @Test fun anEmptyExchangeIsNotAdded() {
        assertTrue(CruChat.add(emptyList(), " ", "", "", 1).isEmpty())
        assertEquals(1, CruChat.add(emptyList(), "", "News, Sir.", "", 1).size)
    }

    @Test fun theWordsBeingHeardShowWhileListeningOrThinking() {
        assertEquals("open the", CruChat.hearing(VoiceState(phase = Phase.Listening, heard = "open the ")))
        assertEquals("open it", CruChat.hearing(VoiceState(phase = Phase.Thinking, heard = "open it")))
        assertEquals("", CruChat.hearing(VoiceState(phase = Phase.Speaking, heard = "open it")))
        assertEquals("", CruChat.hearing(VoiceState(phase = Phase.Listening, heard = "")))
    }

    @Test fun whatIsSentShowsAtOnceAndWhatIsQueuedShowsAsQueued() {
        // 10 Nov: a typed "Yes" never appeared while its turn ran.
        var list = CruChat.asked(emptyList(), "Yes", 1L, "q1")
        assertEquals(listOf("Yes"), list.map { it.said })
        assertEquals(list, CruChat.asked(list, "Yes", 2L, "q1"))                     // the same send once
        list = CruChat.answered(list, "q1", "Yes", "Done, Sir.", "", 3L)
        assertEquals("Done, Sir.", list.single().speak)                             // the answer fills it in
        assertEquals(2, CruChat.answered(list, "gone", "Hi", "Hello", "", 4L).size)  // not there: added
        assertTrue(CruChat.drop(CruChat.asked(emptyList(), "Oops", 1L, "q2"), "q2").isEmpty())  // cancelled: out
        // Said or typed while Cru thinks: queued, shown as such; what was asked is not repeated as heard.
        val thinking = VoiceState(phase = Phase.Thinking, asked = "Yes", heard = "Yes", pending = "")
        assertEquals("", CruChat.hearing(thinking))
        val queued = thinking.copy(pending = "and the logs", heard = "and the logs")
        assertEquals("and the logs", CruChat.queued(queued))
        assertEquals("", CruChat.hearing(queued))
        assertEquals("please", CruChat.hearing(queued.copy(heard = "and the logs please")))   // still coming in
        assertEquals("", CruChat.queued(queued.copy(phase = Phase.Listening)))
        // A fresh load: the sent message goes once the server's newest turns have it, answered.
        val got = CruChat.fromTurns(listOf(VoiceTurn(id = 1, at = 5, said = "Yes", speak = "Done, Sir.")))
        assertEquals(1, CruChat.merge(CruChat.asked(emptyList(), "Yes", 4L, "q3"), got, older = false).size)
    }

    @Test fun pagingBackStartsFromTheOldest() {
        assertEquals(0L, CruChat.before(emptyList()))
        assertEquals(1000L, CruChat.before(CruChat.fromTurns(turns)))
    }

    @Test fun keyboardWhenVoiceCannotWorkElseTheLastChoice() {
        // No microphone permission, no Deepgram key, or past its limit with no recogniser on the phone.
        assertTrue(CruMode.voiceUnavailable(micGranted = false, deepgramKeySet = true, deepgramLimitReached = false, deviceRecogniser = true))
        assertTrue(CruMode.voiceUnavailable(true, false, false, true))
        assertTrue(CruMode.voiceUnavailable(true, true, true, false))
        assertFalse(CruMode.voiceUnavailable(true, true, true, true))
        assertFalse(CruMode.voiceUnavailable(true, null, false, false))
        assertFalse(CruMode.voiceUnavailable(true, true, false, false))
        assertTrue(CruMode.startInKeyboard(saved = false, voiceUnavailable = true))
        assertTrue(CruMode.startInKeyboard(saved = true, voiceUnavailable = false))
        assertFalse(CruMode.startInKeyboard(saved = false, voiceUnavailable = false))
        assertFalse(CruMode.startInKeyboard(saved = null, voiceUnavailable = false))
    }

    @Test fun theReplyIsFollowedOnlyWhenTallerThanItsArea() {
        assertEquals(1500L, SpeechFollow.durationMs("Yes.", 1f))
        assertEquals(10_000L, SpeechFollow.durationMs("x".repeat(140), 1f))
        assertEquals(5_000L, SpeechFollow.durationMs("x".repeat(140), 2f))
        assertEquals(null, SpeechFollow.target(500, 1000, 0f, 300f, 600f, 0f))
        // Half way: the middle of the reply a third of the way down the view.
        assertEquals(100f + 500f - 200f, SpeechFollow.target(500, 1000, 100f, 1000f, 600f, 900f)!!, 0.01f)
        assertEquals(0f, SpeechFollow.target(0, 1000, 100f, 1000f, 600f, 900f)!!, 0.01f)
        assertEquals(900f, SpeechFollow.target(5000, 1000, 100f, 1000f, 600f, 900f)!!, 0.01f)
    }

    @Test fun eachTurnsWorkingsFoldUnderTheOwnersWords() {
        val steps = listOf(VoiceStep("kanban_list", "Reading the board", true, "12 cards", 120.0), VoiceStep("run_command", "Running the tests", false, "exit 1\nfailed", 900.0))
        val m = CruChat.fromTurns(listOf(VoiceTurn(4, 4000, "what's on the board?", "Twelve cards.", "", workings = steps)))
        assertEquals(1, m.size)
        assertEquals(2, m[0].workings.size)
        assertEquals("2 steps", CruWorkings.countWords(m[0].workings))
        // With lines said during the turn, the workings stay with his words (the first message), not the answer.
        val l = CruChat.fromTurns(listOf(VoiceTurn(5, 5000, "go", "Done.", "", updates = listOf("On it."), workings = steps)))
        assertEquals(2, l[0].workings.size)
        assertTrue(l.drop(1).all { it.workings.isEmpty() })
        // A report with workings and nothing said still shows.
        assertEquals(1, CruChat.fromTurns(listOf(VoiceTurn(6, 6000, "", "", "", report = true, workings = steps))).size)
        // An older server: no workings, no row.
        assertTrue(CruChat.fromTurns(turns).all { it.workings.isEmpty() })
    }

    @Test fun aStepEndsAsDoneFailedOrAShortFigure() {
        assertEquals("12 cards", CruWorkings.outcome(CruStep("kanban_list", "Reading the board", true, "12 cards")))
        assertEquals("failed", CruWorkings.outcome(CruStep("run_command", "Running the tests", false, "exit 1")))
        assertEquals("done", CruWorkings.outcome(CruStep("read_file", "Reading the notes", true, "a long result that does not fit")))
        assertEquals("", CruWorkings.outcome(CruStep("read_file", "Reading", null)))
        assertEquals("kanban", CruWorkings.icon("kanban_list"))
        assertEquals("terminal", CruWorkings.icon("run_command"))
        assertEquals("tool", CruWorkings.icon("odd"))
        // The server's last "and 12 more" counts for the twelve.
        val many = List(40) { CruStep("t", "Step $it", true) } + CruStep("", "and 12 more", true)
        assertEquals(52, CruWorkings.count(many))
        assertEquals("", CruWorkings.outcome(many.last()))
        // A result shows at most 12 lines.
        assertEquals(12, CruWorkings.resultLines(CruStep("t", "x", true, (1..30).joinToString("\n"))).lines().size)
    }

    @Test fun liveStepsFillTheRunningTurnsRowThenTheAnswerReplacesThem() {
        var list = CruChat.asked(emptyList(), "what's on the board?", 1000, "qR1")
        list = CruChat.stepped(list, "qR1", VoiceStepEvent("R1", 0, "kanban_list", "Reading the board", done = false, ok = true, ms = 0))
        assertTrue(CruWorkings.running(list[0].workings))
        assertEquals("Reading the board", CruWorkings.current(list[0].workings))
        list = CruChat.stepped(list, "qR1", VoiceStepEvent("R1", 0, "", "", done = true, ok = true, ms = 120))
        assertFalse(CruWorkings.running(list[0].workings))
        // A step whose start was missed still has its place.
        list = CruChat.stepped(list, "qR1", VoiceStepEvent("R1", 2, "run", "Running", done = false, ok = true, ms = 0))
        assertEquals(3, list[0].workings.size)
        // Another message's key: nothing changes.
        assertEquals(list, CruChat.stepped(list, "qOther", VoiceStepEvent("R2", 0, "x", "y", done = false, ok = true, ms = 0)))
        // The answer: its finished workings in place of the live ones.
        list = CruChat.answered(list, "qR1", "what's on the board?", "Twelve cards.", "", 2000, workings = listOf(VoiceStep("kanban_list", "Reading the board", true, "12 cards", 120.0)))
        assertEquals(1, list[0].workings.size)
        assertEquals("Twelve cards.", list[0].speak)
        // The event as the server sends it.
        val start = kotlinx.serialization.json.Json.parseToJsonElement("""{"requestId":"R1","i":0,"tool":"kanban_list","what":"Reading the board"}""") as kotlinx.serialization.json.JsonObject
        val end = kotlinx.serialization.json.Json.parseToJsonElement("""{"requestId":"R1","i":0,"ok":false,"ms":40}""") as kotlinx.serialization.json.JsonObject
        assertEquals(VoiceStepEvent("R1", 0, "kanban_list", "Reading the board", done = false, ok = true, ms = 0), VoiceStepEvent.parse(start))
        assertEquals(VoiceStepEvent("R1", 0, "", "", done = true, ok = false, ms = 40), VoiceStepEvent.parse(end))
        assertEquals(null, VoiceStepEvent.parse(kotlinx.serialization.json.JsonObject(emptyMap())))
    }

    @Test fun unheardReportsCountAndTheirLink() {
        val ev = kotlinx.serialization.json.Json.parseToJsonElement("""{"count":3,"latestAt":5}""") as kotlinx.serialization.json.JsonObject
        assertEquals(3, CruUnread.countOf(ev))
        assertEquals(null, CruUnread.countOf(kotlinx.serialization.json.JsonObject(emptyMap())))
        assertTrue(CruUnread.isChatPath("/?cru=chat"))
        assertTrue(CruUnread.isChatPath(CruUnread.CHAT_PATH))
        assertTrue(CruUnread.isChatPath("/?x=1&cru=chat"))
        assertFalse(CruUnread.isChatPath("/inbox?cru=chat"))
        assertFalse(CruUnread.isChatPath("/chat/abc"))
        assertFalse(CruUnread.isChatPath(""))
        CruUnread.set(-2)
        assertEquals(0, CruUnread.count.value)
    }

    @Test fun thinkingShowsATypingBubbleOnlyWhileCruThinks() {
        assertTrue(CruChat.thinking(VoiceState(phase = Phase.Thinking)))
        assertFalse(CruChat.thinking(VoiceState(phase = Phase.Listening)))
        assertFalse(CruChat.thinking(VoiceState(phase = Phase.Speaking)))
    }

    @Test fun theSpeakingSignGoesByTheReplyBeingSaid() {
        val list = listOf(CruMsg(1, "hi", "Yes, Sir?", ""), CruMsg(2, "and?", "Done, Sir.", "detail"), CruMsg(3, "", "Yes, Sir?", ""))
        assertEquals(1, CruChat.speakingIndex(list, VoiceState(phase = Phase.Speaking, lastSaid = "Done, Sir.")))
        // The same words twice: the latest.
        assertEquals(2, CruChat.speakingIndex(list, VoiceState(phase = Phase.Speaking, lastSaid = "Yes, Sir? ")))
        // Not speaking, or saying something not in the list (an error, "Yes, Sir?" when called): none.
        assertEquals(-1, CruChat.speakingIndex(list, VoiceState(phase = Phase.Listening, lastSaid = "Done, Sir.")))
        assertEquals(-1, CruChat.speakingIndex(list, VoiceState(phase = Phase.Speaking, lastSaid = "I can't reach the server, Sir.")))
        assertEquals(-1, CruChat.speakingIndex(emptyList(), VoiceState(phase = Phase.Speaking, lastSaid = "Done, Sir.")))
    }

    @Test fun theSpeakingSignStaysInRange() {
        for (k in 0 until 2) for (n in 0..100) assertTrue(VoiceIndicators.wave(n / 100f, k) in 0.25f..1f)
        // The speaking head's waves light in turn: the inner, then the outer.
        assertTrue(VoiceIndicators.wave(0.3f, 0) > 0.95f && VoiceIndicators.wave(0.3f, 1) < 0.3f)
        assertTrue(VoiceIndicators.wave(0.6f, 1) > 0.95f && VoiceIndicators.wave(0.6f, 0) == 0.25f)
    }
}
