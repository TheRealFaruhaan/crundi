package mv.obitech.crundi.screens

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.voice.CruSheetRows
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.coroutines.flow.MutableStateFlow
import mv.obitech.crundi.api.KidApi
import mv.obitech.crundi.api.KidStatus
import mv.obitech.crundi.api.LiveScreen
import mv.obitech.crundi.api.ScreenBlock
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.VoiceSpend
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.voice.CruForm
import mv.obitech.crundi.voice.CruHostState
import mv.obitech.crundi.voice.CruMsg
import mv.obitech.crundi.voice.CruShell
import mv.obitech.crundi.voice.CruStep
import mv.obitech.crundi.voice.CruTurns
import mv.obitech.crundi.voice.Phase
import mv.obitech.crundi.voice.VoiceMore
import mv.obitech.crundi.voice.VoiceScreen
import mv.obitech.crundi.voice.VoiceState
import mv.obitech.crundi.voice.VoiceUi
import mv.obitech.crundi.voice.spendingRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Phase 5's Cru on Android (docs/build/redesign-5.md 6.2's set, p5-cru-*), the same states as the web's pictures:
 * the phone's voice view listening, thinking, speaking and asleep, and held; the chat view with times and a
 * turn's Workings open; the typing bar (Send inside the field); the "…" sheet and the compact confirm; kid mode;
 * Cru's screen; and a tablet's floating and docked forms in Android 1's real frames. The bar has Attach
 * everywhere: the fixture's host opens pickers and the server takes files (voice-attach).
 */
class P5CruScreens : ScreenshotTest() {
    @get:Rule val compose = createComposeRule()

    private val now = FixedClock.NOW
    private val shell = FakeServices.shellData.let { it.copy(capabilities = it.capabilities + VoiceApi.CAPABILITY) }
    private val caps = setOf(VoiceApi.HISTORY, VoiceApi.WORKINGS, VoiceApi.ATTACH, VoiceApi.COMPACT)
    private val still = MutableStateFlow(0f)
    private val spend = VoiceSettings(monthlyLimitUsd = 20.0, deepgramLimitUsd = 0.0, brain = "", spend = VoiceSpend(claudeUsd = 1.2, deepgramUsd = 12.5))

    private val workings = listOf(
        CruStep("kanban_list", "Read the board", true, "3 in progress, 2 to do", 240.0),
        CruStep("get_service_logs", "Read crundi-dev's logs", true, "12 lines\nlistening on 127.0.0.1:4502\nready", 410.0),
        CruStep("worker_run", "Ran the Android tests", false, "BUILD FAILED: 1 test failed\nCruAtRestTest > aVoiceMovesTheRings", 61_200.0),
        CruStep("", "and 2 more", true),
    )
    private val history = listOf(
        CruMsg(now - 40 * 60_000L, "Good morning. What is on today?", "Two factories are running and one needs you: dhivo-socials is waiting on a permission.", "", key = "t1"),
        CruMsg(now - 6 * 60_000L, "How did the Android tests go?", "One test failed, Sir: the rings settled a hair short of rest. The rest passed.", "", key = "t2", workings = workings),
    )

    private fun ui(phase: Phase, heard: String = "", reply: String = "", chat: Boolean = false) = VoiceUi(
        state = VoiceState(phase = phase, heard = heard, asked = heard, reply = reply),
        caps = caps, chat = chat, history = if (chat) history else emptyList(), historyLoaded = chat, server = shell.serverHost, spend = spend,
    )

    private val more = VoiceMore(onAttach = {}, onVoiceOff = {}, onBubble = {})

    private fun shot(name: String, open: List<String> = emptyList(), content: @Composable () -> Unit) {
        compose.setContent { Frame(FakeServices.default(shell), Host.None, content) }
        compose.waitForIdle()
        for (t in open) { compose.onAllNodes(hasText(t, substring = true) and hasClickAction()).onFirst().performClick(); compose.waitForIdle() }
        compose.onRoot().captureRoboImage("build/outputs/screens/$name.png")
    }

    @Composable
    private fun Cru(ui: VoiceUi, form: CruForm = CruForm.Phone, m: VoiceMore = more) = VoiceScreen(
        ui, mic = still, voice = still, onMic = {}, onClose = {}, shell = shell, usage = shell.usage, form = form,
        onDock = if (form == CruForm.Phone) null else ({}), more = m,
    )

    @Test fun phone() {
        shot("p5-cru-phone") { Cru(ui(Phase.Listening, heard = "Is the build on the PC done")) }
        // The bar (O3): Attach and Type to Cru left, the mic, Chat view and Stop listening right; heard words in quotes.
        for (d in listOf("Attach", "Type to Cru", "Talk", "Chat view", "Stop listening")) compose.onAllNodesWithContentDescription(d).onFirst().assertExists()
        compose.onAllNodesWithText("“Is the build on the PC done”").onFirst().assertExists()
    }

    @Test fun thinking() = shot("p5-cru-phone-thinking") { Cru(ui(Phase.Thinking, heard = "How did the Android tests go?")) }

    @Test fun speaking() = shot("p5-cru-phone-speaking") {
        Cru(ui(Phase.Speaking, heard = "How did the Android tests go?", reply = "One test failed, Sir: the rings settled a hair short of rest. The rest passed."))
    }

    @Test fun asleep() {
        shot("p5-cru-phone-asleep") { Cru(ui(Phase.Ended)) }
        // Asleep: the mic wakes Cru; Stop listening stays in its place, unavailable.
        compose.onAllNodesWithContentDescription("Wake Cru").onFirst().assertExists()
        compose.onAllNodesWithContentDescription("The mic is asleep: tap the mic or say Hey Cru").onFirst().assertExists()
    }

    @Test fun held() = shot("p5-cru-phone-hold") { Cru(ui(Phase.Listening, heard = "Remind me at six").copy(holding = true)) }

    /** A turn that never reached the server, with Resend; and her voice off on this device, a sign in the header. */
    @Test fun lost() {
        shot("p8-cru-phone-lost") { Cru(ui(Phase.Listening).let { it.copy(lost = "t3", state = it.state.copy(asked = "Is the build done?", notice = CruTurns.UNREACHABLE, voiceOff = true)) }) }
        compose.onAllNodesWithContentDescription("Cru's voice is off").onFirst().assertExists()
        compose.onAllNodesWithText("Resend").onFirst().assertExists()
    }

    @Test fun chatLost() = shot("p8-cru-phone-chat-lost") {
        Cru(ui(Phase.Listening, chat = true).let { it.copy(history = it.history + CruMsg(now, "Is the build done?", "", "", key = "t3", lost = true), lost = "t3", state = it.state.copy(notice = CruTurns.UNREACHABLE)) })
    }

    @Test fun chat() {
        shot("p5-cru-phone-chat") { Cru(ui(Phase.Listening, chat = true)) }
        // Each message has its time (HH:mm); Chat view reads as the way back while on.
        val time = java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date(now - 6 * 60_000L))
        // Under his bubble, under Cru's reply, and on the Workings row.
        assertEquals(3, compose.onAllNodesWithText(time).fetchSemanticsNodes().size)
        compose.onAllNodesWithContentDescription("Back to the voice view").onFirst().assertExists()
    }

    @Test fun chatThinking() = shot("p5-cru-phone-chat-thinking") {
        Cru(ui(Phase.Thinking, heard = "And the PC build?", chat = true).let { it.copy(history = it.history + CruMsg(now, "And the PC build?", "", "", key = "t3"), askingKey = "t3") })
    }

    /** The chat view in keyboard mode: "Ready", its glow in the listen tone, the usage bars in the header (owner, 18 Dec). */
    @Test fun chatReady() = shot("p5-cru-phone-chat-ready") { Cru(ui(Phase.Listening, chat = true).copy(keyboard = true)) }

    /** Held in the chat view: the hold words just above the bar (UAT F76). */
    @Test fun chatHeld() = shot("p5-cru-phone-chat-held") { Cru(ui(Phase.Listening, heard = "Remind me at six", chat = true).copy(holding = true)) }

    @Test fun workings() = shot("p5-cru-workings", open = listOf("Workings", "Ran the Android tests")) { Cru(ui(Phase.Listening, chat = true)) }

    @Test fun typing() {
        shot("p5-cru-typing") { Cru(ui(Phase.Listening).copy(keyboard = true), m = VoiceMore(onAttach = {}, draft = "Remind me at six to call the bank")) }
        // The web's empty prompt, and Send inside the field.
        compose.onAllNodesWithText("Ask me anything, Sir.").onFirst().assertExists()
        compose.onAllNodesWithContentDescription("Send").onFirst().assertExists()
    }

    /** The "…" sheet over Cru (its rows as the app draws them, in the sheet's own surface: a Dialog is not drawn here). */
    @Test fun menu() {
        shot("p5-cru-menu") {
            androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.fillMaxSize()) {
                Cru(ui(Phase.Listening))
                androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.fillMaxSize().background(DsColors.Scrim))
                DsSheetSurface(androidx.compose.ui.Modifier.align(androidx.compose.ui.Alignment.BottomCenter).fillMaxWidth()) {
                    CruSheetRows(ui(Phase.Listening), more, full = false, form = CruForm.Phone, unread = 2, close = {}, onAsk = {})
                }
            }
        }
        compose.onAllNodesWithText("Float as a bubble").onFirst().assertExists()
        compose.onAllNodesWithText("Chat view (new)").onFirst().assertExists()
    }

    /** Compact asks first, in the web's words, in a row under the header. */
    @Test fun confirm() {
        compose.setContent { Frame(FakeServices.default(shell), Host.None) { Cru(ui(Phase.Listening)) } }
        compose.waitForIdle()
        compose.onAllNodesWithContentDescription("More").onFirst().performClick()
        compose.waitForIdle()
        compose.onAllNodesWithText("Compact the conversation").onFirst().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
        compose.onAllNodesWithText("Compact Cru's conversation? It carries on from a summary; its notebook and memory search keep everything.").onFirst().assertExists()
        compose.onRoot().captureRoboImage("build/outputs/screens/p5-cru-confirm.png")
    }

    @Test fun spendRow() {
        // The web's rules: Claude's part only with the API brain; Deepgram's limit $200 when none is set; $12.50.
        assertEquals("Claude \$1.20 of \$20 · Deepgram \$12.50 of \$200", spendingRow(spend).text)
        assertEquals("Deepgram \$12.50 of \$200", spendingRow(spend.copy(brain = "claude-code")).text)
        assertEquals("Claude \$1.20 of \$12.50 · Deepgram \$12.50 of \$5", spendingRow(spend.copy(brain = "api", monthlyLimitUsd = 12.5, deepgramLimitUsd = 5.0)).text)
        // The most the server takes is no limit.
        assertEquals("Claude \$1.20, no limit · Deepgram \$12.50, no limit", spendingRow(spend.copy(monthlyLimitUsd = 100_000.0, deepgramLimitUsd = 100_000.0)).text)
    }

    @Test fun kid() {
        shot("p5-cru-kid") {
            Cru(ui(Phase.Listening).copy(caps = caps + KidApi.KID, kid = KidStatus(on = true, since = now - 20 * 60_000L)), m = VoiceMore(onAttach = {}, draft = "the owner's draft"))
        }
        // Kid mode never shows the owner's draft (F16), nor offers Attach.
        assertEquals(0, compose.onAllNodesWithText("the owner's draft", substring = true).fetchSemanticsNodes().size)
        assertEquals(0, compose.onAllNodesWithContentDescription("Attach").fetchSemanticsNodes().size)
    }

    /** The kid mode card, its buttons the design system's (End kid mode the danger button, no red fill; F72), then its confirm. */
    @Test fun kidCard() {
        val since = now - 20 * 60_000L
        shot("p5-cru-kid-card") { mv.obitech.crundi.voice.KidCard(KidStatus(on = true, since = since, playing = "Letters")) }
        compose.onAllNodesWithText("End kid mode").onFirst().performClick()
        compose.waitForIdle()
        compose.onNodeWithText("End kid mode on the kid screen now?").assertExists()
        compose.onRoot().captureRoboImage("build/outputs/screens/p5-cru-kid-card-confirm.png")
    }

    @Test fun screen() = shot("p5-cru-screen") {
        Cru(ui(Phase.Listening).copy(screen = LiveScreen(
            title = "Groceries",
            blocks = listOf(ScreenBlock.Heading("This week"), ScreenBlock.Items(listOf("Milk", "Eggs", "Rice", "Coffee"), ordered = false), ScreenBlock.Text("Tap an item to tick it off, or tell Cru.")),
        )))
    }

    private fun tablet(name: String, dock: Boolean, chat: Boolean = dock, view: VoiceUi = ui(Phase.Listening, heard = "Is the build on the PC done", chat = chat)) = shot(name) {
        val state = remember { CruHostState(null, open = true, dock = dock) }
        val cru = CruShell(state, shell.usage) { choice, _, m ->
            androidx.compose.foundation.layout.Box(m) { Cru(view, choice.form) }
        }
        ShellScaffold(shell, Area.Workbench, true, ShellCallbacks(onVoice = state::toggle), cru = cru) { Text("") }
    }

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun float() = tablet("p5-cru-float", dock = false)
    @Test @Config(qualifiers = "+w1440dp-h900dp") fun dock() = tablet("p5-cru-dock", dock = true)
    /** Floating with the chat view on, beside the web's web-1440-float-chat-listening (UAT F83). */
    @Test @Config(qualifiers = "+w1440dp-h900dp") fun floatChat() = tablet("p5-cru-float-chat", dock = false, chat = true)

    /** Docked beside the top bar's meters: no usage bars, so the longest state word reads in full (owner, 22 Dec). */
    @Test @Config(qualifiers = "+w1440dp-h900dp") fun dockUnavailable() {
        tablet("p5-cru-dock-unavailable", dock = true, view = ui(Phase.Ended, chat = true).copy(noVoice = true, keyboard = true, servers = 2, spend = spend.copy(adminMode = true)))
        val words = compose.onNodeWithText("Unavailable", useUnmergedTree = true).fetchSemanticsNode()
        val lays = ArrayList<androidx.compose.ui.text.TextLayoutResult>()
        words.config[SemanticsActions.GetTextLayoutResult].action!!(lays)
        assertEquals("Unavailable".length, lays.single().getLineEnd(0, visibleEnd = true))
    }
}
