package mv.obitech.crundi.voice

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performTouchInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Hold the mic (docs/build/redesign-5.md O4): held past 350 ms it listens while held, letting go sends,
 * sliding 80 off it cancels; a tap is still today's tap. The chat composer's numbers (ChatVoice).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class CruHoldTest {
    @get:Rule val compose = createComposeRule()
    private val log = ArrayList<String>()

    private fun mic() {
        compose.setContent {
            CrundiTheme {
                CruMic(
                    CruTone.Listening, null, still = true, label = "Talk", onTap = { log += "tap" },
                    onHoldStart = { log += "start" }, onHoldSlide = { log += "slide $it" }, onHoldEnd = { log += "end $it" },
                )
            }
        }
        compose.waitForIdle()
    }

    @Test fun theRulesAreTheComposers() {
        assertEquals(mv.obitech.crundi.ui.chats.ChatVoice.HOLD_MS, CruHold.HOLD_MS)
        assertEquals(CruHold.Release.Tap, CruHold.release(200, 0f))
        assertEquals(CruHold.Release.Send, CruHold.release(400, 30f))
        assertEquals(CruHold.Release.Cancel, CruHold.release(400, 80f))
    }

    @Test fun aTapIsATap() {
        mic()
        compose.onNodeWithContentDescription("Talk").performTouchInput { down(center); up() }
        compose.waitForIdle()
        assertEquals(listOf("tap"), log)
    }

    @Test fun heldItListensAndLettingGoSends() {
        mic()
        compose.mainClock.autoAdvance = false
        compose.onNodeWithContentDescription("Talk").performTouchInput { down(center) }
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithContentDescription("Talk").performTouchInput { up() }
        compose.mainClock.advanceTimeBy(50)
        assertEquals(listOf("start", "end false"), log)
    }

    @Test fun slidOffItCancels() {
        mic()
        compose.mainClock.autoAdvance = false
        compose.onNodeWithContentDescription("Talk").performTouchInput { down(center) }
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithContentDescription("Talk").performTouchInput { moveBy(Offset(0f, -120f * density)); up() }
        compose.mainClock.advanceTimeBy(50)
        assertEquals(listOf("start", "slide true", "end true"), log)
    }

    @Test fun lettingGoAsksWhatWasHeardOnce() {
        val m = VoiceMachine()
        val s = VoiceState(phase = Phase.Listening, heard = "what is on the board")
        val (n, fx) = m.on(s, VoiceEvent.HoldSend(1000))
        assertEquals(Phase.Thinking, n.phase)
        // The stream drops what it heard, so the server's own end of it is not asked again.
        assertTrue(fx.first() == VoiceEffect.DiscardStream)
        assertTrue(fx.any { it is VoiceEffect.Ask && it.text == "what is on the board" })
        // Nothing heard, or not listening: nothing.
        assertEquals(VoiceState(phase = Phase.Listening) to emptyList<VoiceEffect>(), m.on(VoiceState(phase = Phase.Listening), VoiceEvent.HoldSend(1000)))
        assertEquals(Phase.Speaking, m.on(VoiceState(phase = Phase.Speaking, heard = "x"), VoiceEvent.HoldSend(1000)).first.phase)
    }
}
