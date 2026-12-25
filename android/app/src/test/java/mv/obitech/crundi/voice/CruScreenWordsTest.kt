package mv.obitech.crundi.voice

import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * UAT round 2's words on Cru's screen: the hold words in the hint line (F68), and the header's Unavailable when
 * voice can't be used here (F73), as the web's.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class CruScreenWordsTest {
    @get:Rule val compose = createComposeRule()
    private val still = MutableStateFlow(0f)

    private fun draw(ui: VoiceUi) = compose.setContent { VoiceScreen(ui, mic = still, voice = still, onMic = {}, onClose = {}) }

    private fun listening() = VoiceUi(state = VoiceState(phase = Phase.Listening))

    @Test
    fun theHintLineSaysTheHoldWordsWhileHeld() {
        draw(listening().copy(holding = true))
        compose.onNodeWithText(HOLD_HELD).assertExists()
        // In place of the hint, not a line of its own besides it.
        assertEquals(0, compose.onAllNodesWithText("hold the mic to talk", substring = true).fetchSemanticsNodes().size)
    }

    @Test
    fun slidOffItSaysLetGoToCancel() {
        draw(listening().copy(holding = true, holdCancel = true))
        compose.onNodeWithText(HOLD_CANCEL).assertExists()
        assertEquals(0, compose.onAllNodesWithText(HOLD_HELD).fetchSemanticsNodes().size)
    }

    /** UAT F76: the phone's chat view says the hold words too, above the bar, and no hint while not held. */
    @Test
    fun theChatViewSaysTheHoldWordsWhileHeld() {
        val chat = VoiceUi(state = VoiceState(phase = Phase.Listening), caps = setOf(mv.obitech.crundi.api.VoiceApi.HISTORY), chat = true, historyLoaded = true)
        var ui by androidx.compose.runtime.mutableStateOf(chat.copy(holding = true))
        compose.setContent { VoiceScreen(ui, mic = still, voice = still, onMic = {}, onClose = {}) }
        compose.onNodeWithText(HOLD_HELD).assertExists()
        ui = chat.copy(holding = true, holdCancel = true)
        compose.onNodeWithText(HOLD_CANCEL).assertExists()
        ui = chat
        compose.waitForIdle()
        assertEquals(0, compose.onAllNodesWithText(HOLD_CANCEL).fetchSemanticsNodes().size)
        assertEquals(0, compose.onAllNodesWithText("hold the mic to talk", substring = true).fetchSemanticsNodes().size)
    }

    @Test
    fun notHeldTheHintIsBack() {
        draw(listening())
        compose.onNodeWithText("hold the mic to talk", substring = true).assertExists()
        assertEquals(0, compose.onAllNodesWithText(HOLD_HELD).fetchSemanticsNodes().size)
    }

    @Test
    fun noVoiceIsUnavailableButATypedTurnShows() {
        val none = VoiceUi(noVoice = true, keyboard = true)
        for (p in listOf(Phase.Starting, Phase.Listening, Phase.Ended)) assertEquals(p.name, CruTone.Problem, CruTone.of(none, p))
        assertEquals(CruTone.Thinking, CruTone.of(none, Phase.Thinking))
        assertEquals(CruTone.Speaking, CruTone.of(none, Phase.Speaking))
        assertEquals("Unavailable", CruTone.Problem.word)
        // The kid screen keeps its own words, as the web's.
        assertEquals(CruTone.Listening, CruTone.of(none.copy(keyboard = false, kid = mv.obitech.crundi.api.KidStatus(on = true)), Phase.Listening))
        // With voice, the phase's own word.
        assertEquals(CruTone.Listening, CruTone.of(VoiceUi(), Phase.Listening))
    }

    /** The owner, 18 Dec: keyboard mode stops the mic, so waiting for typing is Ready, never Listening (the web's S.kb). */
    @Test
    fun keyboardModeWaitingIsReady() {
        val kb = VoiceUi(keyboard = true)
        assertEquals(CruTone.Ready, CruTone.of(kb, Phase.Listening))
        assertEquals(CruTone.Ready, CruTone.of(kb, Phase.Starting))
        assertEquals("Ready", CruTone.Ready.word)
        // The listen tone.
        assertEquals(CruTone.Listening.from, CruTone.Ready.from)
        assertEquals(CruTone.Listening.to, CruTone.Ready.to)
        // A typed turn still shows; asleep is asleep; no voice is still Unavailable.
        assertEquals(CruTone.Thinking, CruTone.of(kb, Phase.Thinking))
        assertEquals(CruTone.Speaking, CruTone.of(kb, Phase.Speaking))
        assertEquals(CruTone.Asleep, CruTone.of(kb, Phase.Ended))
        assertEquals(CruTone.Problem, CruTone.of(kb.copy(noVoice = true), Phase.Listening))
        // In voice mode, Listening as before.
        assertEquals(CruTone.Listening, CruTone.of(VoiceUi(), Phase.Listening))
    }

    @Test
    fun theHeaderSaysReadyInKeyboardMode() {
        draw(VoiceUi(state = VoiceState(phase = Phase.Listening, typing = true), keyboard = true))
        compose.onNodeWithContentDescription("Cru: Ready").assertExists()
    }

    @Test
    fun theHeaderSaysUnavailable() {
        draw(VoiceUi(state = VoiceState(phase = Phase.Listening, typing = true), keyboard = true, noVoice = true))
        compose.onNodeWithContentDescription("Cru: Unavailable").assertExists()
    }

    @Test
    fun noVoiceIsNoKeyOrTheLimitWithNoRecogniser() {
        assertTrue(CruMode.noVoice(deepgramKeySet = false, deepgramLimitReached = false, deviceRecogniser = true))
        assertTrue(CruMode.noVoice(deepgramKeySet = true, deepgramLimitReached = true, deviceRecogniser = false))
        // Past the limit, the phone's own recogniser still hears him.
        assertFalse(CruMode.noVoice(deepgramKeySet = true, deepgramLimitReached = true, deviceRecogniser = true))
        // Not known yet (null): not said.
        assertFalse(CruMode.noVoice(deepgramKeySet = null, deepgramLimitReached = false, deviceRecogniser = false))
    }
}
