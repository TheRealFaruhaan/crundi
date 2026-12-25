package mv.obitech.crundi.voice

import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.flow.MutableStateFlow
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.io.File

/**
 * Nothing drawn while Cru is still (docs/build/redesign-5.md 1.3, C3, D10): the one gate (rememberCruMotion)
 * runs frames only while something moves, and the rest of voice/ has no loop of its own.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class CruAtRestTest {
    @get:Rule val compose = createComposeRule()

    private var phase by mutableStateOf(Phase.Listening)
    private val level = MutableStateFlow(0f)
    private var state: CruMotionState? = null

    private fun field(still: Boolean = false) {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CrundiTheme {
                val st = rememberCruMotion(phase, level, still)
                state = st
                CruField(CruTone.Listening, st, still, listOf(Cell("crundi", CellKind.Working)), CruRings.of(null, null, 0L), Modifier.size(320.dp))
            }
        }
        frames(4)
    }

    /** The chat view: the mic alone on screen, no field. */
    private fun micAlone() {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CrundiTheme {
                val st = rememberCruMotion(phase, level, false)
                state = st
                CruMic(if (phase == Phase.Thinking) CruTone.Thinking else CruTone.Listening, st, false, "Talk", {}, {}, {}, {})
            }
        }
        frames(4)
    }

    private fun frames(n: Int) = repeat(n) { compose.mainClock.advanceTimeByFrame(); compose.waitForIdle() }
    private fun second() = frames(60)
    private val frame: Long get() = state!!.frame

    @Test fun asleepDrawsNothingForASecond() {
        phase = Phase.Ended
        field()
        val was = frame
        second()
        assertEquals("asleep: no frame", was, frame)
    }

    @Test fun listeningInAStillRoomDrawsNothing() {
        phase = Phase.Listening
        field()
        level.value = 0.01f   // under the quiet line
        frames(2)
        val was = frame
        second()
        assertEquals("a still level draws no frame", was, frame)
    }

    @Test fun aVoiceMovesTheRingsAndTheyStopWhenItStops() {
        phase = Phase.Listening
        field()
        level.value = 0.6f
        frames(10)
        val a = frame
        frames(5)
        assertTrue("talking: the rings move", frame > a)
        level.value = 0f
        second(); second()
        val settled = frame
        second()
        assertEquals("quiet again: the rings settle, then nothing", settled, frame)
        assertEquals(0f, state!!.motion.amp)
    }

    @Test fun thinkingSpinsUntilTheNextState() {
        phase = Phase.Thinking
        field()
        val a = frame
        frames(5)
        assertTrue("thinking: a live state, it turns", frame > a)
        phase = Phase.Speaking
        second(); second()
        val settled = frame
        second()
        assertEquals("speaking with no voice: still", settled, frame)
    }

    // ─── the chat view: the mic alone (F84) ───

    @Test fun theChatViewDrawsNoFrameWhileThinking() {
        phase = Phase.Thinking
        micAlone()
        assertTrue("the mic is on screen", state!!.micOnScreen)
        assertFalse("no field", state!!.onScreen)
        val was = frame
        second(); second()
        assertEquals("thinking with the mic alone: no frame for the whole turn", was, frame)
        assertEquals("the ring rests", 0f, state!!.motion.shown)
    }

    @Test fun theChatViewMicFollowsTheVoiceThenRests() {
        phase = Phase.Listening
        micAlone()
        level.value = 0.6f
        frames(10)
        val a = frame
        frames(5)
        assertTrue("talking: the mic's rings move", frame > a)
        assertTrue(state!!.motion.shown > 0f)
        // The turn goes to Thinking (the level is none then): the rings settle at rest, then nothing.
        level.value = 0f
        phase = Phase.Thinking
        second(); second()
        val settled = frame
        assertEquals(0f, state!!.motion.shown)
        second(); second()
        assertEquals("thinking: the mic rests, no frames", settled, frame)
    }

    @Test fun theVoiceViewFieldStillSpinsWhileThinking() {
        phase = Phase.Thinking
        field()
        val a = frame
        second()
        assertTrue("the field on screen: thinking turns it", frame > a)
        assertTrue(state!!.motion.spin > 0f)
        assertEquals("its floor", CruMotion.THINK_AMP, state!!.motion.shown)
    }

    @Test fun reducedMotionDrawsNoFrameAtAll() {
        phase = Phase.Listening
        field(still = true)
        level.value = 0.8f
        val was = frame
        second()
        assertEquals(was, frame)
    }

    @Test fun theGatesRules() {
        val m = CruMotion()
        assertFalse(m.moving(0f, thinking = false, still = false))
        assertFalse("under the quiet line", m.moving(0.015f, thinking = false, still = false))
        assertTrue(m.moving(0.3f, thinking = false, still = false))
        assertTrue(m.moving(0f, thinking = true, still = false))
        assertFalse("reduced motion", m.moving(0.9f, thinking = true, still = true))
        var t = 1L
        repeat(10) { m.step(t, 0.5f, false, false); t += 16_000_000 }
        assertTrue(m.shown > 0f)
        repeat(400) { m.step(t, 0f, false, false); t += 16_000_000 }
        assertEquals(0f, m.shown)
        assertFalse("settled", m.moving(0f, thinking = false, still = false))
    }

    // ─── the source: one loop, under the gate ───

    private val voice = File("src/main/java/mv/obitech/crundi/voice")
    private fun sources() = voice.listFiles { f -> f.name.endsWith(".kt") }!!.associate { it.name to it.readText().replace("\r\n", "\n") }

    @Test fun oneFrameLoopInVoiceAndItIsTheGate() {
        val src = sources()
        assertTrue("voice/ found", src.size > 20)
        val loops = src.flatMap { (name, text) -> Regex("withFrame(Nanos|Millis)\\s*\\{").findAll(text).map { name }.toList() }
        assertEquals("the only frame loop is the gate's, in VoiceField.kt", listOf("VoiceField.kt"), loops)
        val field = src["VoiceField.kt"]!!
        val gate = field.substring(field.indexOf("fun rememberCruMotion"))
        assertTrue("the loop asks moving() each frame and stops when it is false", gate.contains("moving(raw, spin, still)") && gate.contains("val spin = thinking && st.onScreen") && gate.contains("if (!more) break"))
        assertTrue("reduced motion is read", src["VoiceScreen.kt"]!!.contains("motionStill()"))
    }

    @Test fun noEndlessAnimationButALiveStatesOwn() {
        val src = sources()
        for ((name, text) in src) {
            val n = Regex("rememberInfiniteTransition\\(").findAll(text).count()
            if (n == 0) continue
            // Only a reply's speaker while it is said (a live state, still under reduced motion and below RESUMED);
            // the typing dots are still, as the web's.
            assertEquals("$name: an endless animation", "CruConversation.kt", name)
            assertEquals(1, n)
            assertTrue("$name: the waves stop when Cru's window is not in front", text.contains("Lifecycle.State.RESUMED"))
            assertTrue("$name reads reduced motion", text.contains("motionStill()"))
        }
    }

    @Test fun theOldWordmarkIsGone() {
        assertFalse(File(voice, "CruIcon.kt").exists())
        assertTrue(sources().values.none { it.contains("CruMark.") || it.contains("CruIcon(") })
    }
}
