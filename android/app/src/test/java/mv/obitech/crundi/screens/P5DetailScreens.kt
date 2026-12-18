package mv.obitech.crundi.screens

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.coroutines.flow.MutableStateFlow
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.voice.CruForm
import mv.obitech.crundi.voice.CruMsg
import mv.obitech.crundi.voice.CruStep
import mv.obitech.crundi.voice.Phase
import mv.obitech.crundi.voice.VoiceMore
import mv.obitech.crundi.voice.VoiceScreen
import mv.obitech.crundi.voice.VoiceState
import mv.obitech.crundi.voice.VoiceUi
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/**
 * The owner's early look at phase 5 (18 Dec): Cru's written detail folded under its spoken reply ("Details" and
 * its size, opened in place) in the voice view and the chat view, with no rule under the field; and a turn that
 * has ended drawn with its chevron and final count even when a step's end never came.
 */
class P5DetailScreens : ScreenshotTest() {
    @get:Rule val compose = createComposeRule()

    private val now = FixedClock.NOW
    private val shell = FakeServices.shellData
    private val caps = setOf(VoiceApi.HISTORY, VoiceApi.WORKINGS, "voice-compact", "voice-attach")
    private val still = MutableStateFlow(0f)

    private val speak = "On Hacker News right now, Sir, the biggest stories are a Canadian bill called C-22 that many there oppose, " +
        "Mistral's new Nano and Flash models, and a move away from Electron to native desktop apps."
    private val detail = "Hacker News top 10 (points | title):\n" +
        "- 1513 | Bill C-22's passage is a generational mistake\n- 1408 | Mistral 5 Nano and Flash\n- 945 | Goodbye Electron: Native desktop and web on Rune\n" +
        "- 436 | The Hacker News community in your city\n- 329 | Gmail \"Send as\" for third-party accounts is staying\n- 268 | NoModem: LTE on a \$5 ESP32-S3\n" +
        "- 241 | A visual guide to SSH tunnels\n- 199 | SQLite as an application file format\n- 187 | The quiet death of the RSS reader\n- 150 | Show HN: a tiny Forth in 500 lines"

    private val history = listOf(
        CruMsg(now - 30 * 60_000L, "What are the top three on the demo board?", "The top three are the greeting card, the settings-tabs card and the dark print stylesheet.",
            "- Greeting takes a language: In progress\n- Move the settings page to tabs: To do\n- Add a dark print stylesheet: Backlog", key = "t1",
            workings = listOf(CruStep("kanban_list", "Read the board", true, "6 cards", 240.0))),
        // A step whose end never came (the events line dropped): the turn is over, so its row is still.
        CruMsg(now - 4 * 60_000L, "What's on Hacker News?", speak, detail, key = "t2",
            workings = listOf(CruStep("fetch_url", "Read Hacker News", true, "", 900.0), CruStep("fetch_url", "Read the comments", null))),
    )

    private fun voice(phase: Phase) = VoiceUi(
        state = VoiceState(phase = phase, heard = "What's on Hacker News?", asked = "What's on Hacker News?", reply = speak, detail = detail),
        caps = caps, server = shell.serverHost,
    )
    private fun chat() = VoiceUi(state = VoiceState(phase = Phase.Listening), caps = caps, chat = true, history = history, historyLoaded = true, server = shell.serverHost)

    private fun shot(name: String, open: Boolean, content: @Composable () -> Unit) {
        compose.setContent { Frame(FakeServices.default(), Host.None, content) }
        compose.waitForIdle()
        if (open) { compose.onAllNodes(hasText("Details") and hasClickAction()).let { n -> for (i in 0 until n.fetchSemanticsNodes().size) n[i].performClick() }; compose.waitForIdle() }
        compose.onRoot().captureRoboImage("build/outputs/screens/$name.png")
    }

    @Composable
    private fun Cru(ui: VoiceUi) = VoiceScreen(ui, mic = still, voice = still, onMic = {}, onClose = {}, shell = shell, usage = shell.usage, form = CruForm.Phone, onDock = null, more = VoiceMore(onAttach = {}))

    @Test fun voiceFolded() {
        shot("p5-a1c-phone-voice-details", open = false) { Cru(voice(Phase.Listening)) }
        // Folded: the row and its size, none of the list.
        compose.onAllNodesWithText("10 items").onFirst().assertExists()
        assertEquals(0, compose.onAllNodesWithText("1513", substring = true).fetchSemanticsNodes().size)
    }

    @Test fun voiceOpen() {
        shot("p5-a1c-phone-voice-details-open", open = true) { Cru(voice(Phase.Listening)) }
        compose.onAllNodesWithText("1513", substring = true).onFirst().assertExists()
    }

    @Test fun chatFolded() {
        shot("p5-a1c-phone-chat-details", open = false) { Cru(chat()) }
        compose.onAllNodesWithText("3 items").onFirst().assertExists()
        // The ended turn: its chevron and final count, no step left running.
        compose.onAllNodesWithText("2 steps").onFirst().assertExists()
    }

    @Test fun chatOpen() = shot("p5-a1c-phone-chat-details-open", open = true) { Cru(chat()) }
}
