package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.chats.ChatPlanBus
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * A panel's "…" sheet in the web's order (C2, as built and approved): the
 * header's own tools (the plan, Secrets with its count, Text size with its
 * size), then Pin and Full screen, then Q11's items (Split, Move; a chat's
 * Rename and the rest), Close last; its second press says what it closes
 * (Q20). And the header's state: an idle chat is the dot alone.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class PaneSheetOrderTest {
    @get:Rule val compose = createComposeRule()

    private val services = FakeServices.default(
        FakeServices.shellData.copy(capabilities = setOf("chat-secret-preauth", "chat-aside", WorkersApi.PULL_CAPABILITY)),
    )

    private val chat = PaneView(
        "t:c1", PaneKind.Chat, "Phase 2", AgentState.Working,
        pane = Pane("c1", "crundi", "Phase 2", agentState = "working", status = "running", planStatus = "proposed"),
    )
    private val terminal = PaneView(
        "t:t1", PaneKind.Terminal, "Shell", AgentState.Idle,
        pane = Pane("t1", "crundi", "Shell", kind = "terminal", agentState = "idle", status = "running"),
    )

    private val pcChat = PaneView(
        "t:c2", PaneKind.Chat, "Release notes", AgentState.Idle,
        pane = Pane("c2", "crundi", "Release notes", agentState = "idle", status = "running", where = "worker:pc1", pc = ChatPc("worker:pc1", "Studio PC", online = true)),
    )

    private fun sheet(v: PaneView, actions: PaneActions = PaneActions.None) = compose.setContent {
        CrundiTheme {
            CompositionLocalProvider(LocalAppServices provides services, LocalInspectionMode provides true) {
                DsTheme { Column(Modifier.verticalScroll(rememberScrollState())) { PaneSheetRows(v, actions) } }
            }
        }
    }

    /** Where each of `words` first stands among the sheet's texts. */
    private fun order(vararg words: String): List<Int> {
        val texts = compose.onRoot().fetchTexts()
        return words.map { w -> texts.indexOfFirst { it == w }.also { assertTrue("\"$w\" is in the sheet: $texts", it >= 0) } }
    }

    private fun SemanticsNodeInteraction.fetchTexts(): List<String> {
        val out = mutableListOf<String>()
        fun walk(n: SemanticsNode) {
            n.config.getOrNull(SemanticsProperties.Text)?.forEach { out += it.text }
            n.children.forEach(::walk)
        }
        walk(fetchSemanticsNode())
        return out
    }

    private fun ComposeContentTestRule.onRoot() = onNode(isRoot(), useUnmergedTree = true)

    @Test fun aChatsSheetIsTheHeadersToolsThenPinThenQ11ThenClose() {
        sheet(chat)
        val at = order("Show the plan", "Secrets for this chat", "Text size", "Pin: keep its place", "Full screen", "Split right", "Split down", "Move left", "Move right", "Rename", "Open as a bubble", "Close chat")
        assertEquals(at.sorted(), at)
    }

    @Test fun aTerminalsSheetHasTheSameOrder() {
        sheet(terminal)
        val at = order("Text size", "Pin: keep its place", "Full screen", "Split right", "Move right", "Rename", "Close terminal")
        assertEquals(at.sorted(), at)
    }

    @Test fun closeAsksAgainInQ20sWords() {
        sheet(chat)
        // Hold the clock: left to run, it would wait out the 3 s and disarm the row before we look.
        val close = compose.onNodeWithText("Close chat").performScrollTo()
        compose.mainClock.autoAdvance = false
        close.performClick()
        // The tap's own gesture runs on the held clock too: let it finish (well inside the 3 s).
        compose.mainClock.advanceTimeBy(200)
        val after = compose.onRoot().fetchTexts()
        assertTrue("The row asks again: $after", "Tap again to close the chat" in after)
        // After 3 s it reads Close chat again.
        compose.mainClock.advanceTimeBy(3_000)
        compose.onNodeWithText("Close chat").assertExists()
        assertEquals("Tap again to close the terminal", closeAgain(terminal))
    }

    @Test fun anIdleChatIsTheDotAlone() {
        val s = paneState(PaneView.ofPane(Pane("c", "p", "x", agentState = "idle", status = "running")))!!
        assertEquals(DsDotKind.Ok, s.dot)
        assertNull(s.word)
        assertEquals("Running", s.say)
        assertEquals("Working", paneState(chat)!!.word)
        assertEquals("Close chat", paneHead(chat).closeLabel)
        assertEquals("Close terminal", paneHead(terminal).closeLabel)
    }

    /** F129: "Show the plan" asks the pane for its plan, and the workbench tells that pane's chat to open its Plan sheet. */
    @Test fun thePlanRowOpensThePlan() {
        val asked = mutableListOf<String>()
        sheet(chat, object : PaneActions { override fun plan(v: PaneView) { asked += v.key } })
        compose.onNodeWithText("Show the plan").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(listOf("t:c1"), asked)

        // The controller's plan: the chat's id on ChatPlanBus, which the ChatScreen in that pane opens ChatSheet.Plan for.
        val heard = mutableListOf<String>()
        val scope = CoroutineScope(Dispatchers.Unconfined)
        val job = scope.launch { ChatPlanBus.opens.collect { heard += it } }
        val wb = WorkbenchController("crundi", WorkbenchStore.memory(), null, scope, Host.None)
        wb.plan(chat)
        job.cancel()
        assertEquals(listOf("c1"), heard)
        assertEquals("t:c1", wb.focused)
    }

    /** F137: the workbench's row names the PC, as the web's liveMoreRows; while a pull runs it says so. */
    @Test fun bringChangesBackNamesThePc() {
        sheet(pcChat)
        compose.onNodeWithText("Bring changes back from Studio PC").assertExists()
        assertEquals("Bring changes back from the PC", bringBackWords(ChatPc("worker:pc1", "", online = true)))
        assertEquals(
            "Bringing changes back from Studio PC: see how far it is",
            bringBackWords(ChatPc("worker:pc1", "Studio PC", online = true, pulling = true)),
        )
    }
}
