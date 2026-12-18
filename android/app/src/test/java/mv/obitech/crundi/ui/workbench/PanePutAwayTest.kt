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
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Collaborator
import mv.obitech.crundi.api.model.FactoryRole
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * OWNER-1: a chat pane's "…" (the tablet's menu and the phone's sheet, also
 * from the strip's chip) ends as the web's panel "…" does: Stop Claude while
 * it works (two presses), then Put away (the owner's; not a collaborator's
 * chat, not a factory's manager), then Close. Their words and toasts are the
 * web's (chatStop, chatPark).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class PanePutAwayTest {
    @get:Rule val compose = createComposeRule()

    private fun chat(state: String = "idle", status: String = "running", collaborator: Collaborator? = null, factory: FactoryRole? = null) = PaneView(
        "t:c1", PaneKind.Chat, "Phase 4", AgentState.of(state), exited = status == "exited",
        pane = Pane("c1", "crundi", "Phase 4", agentState = state, status = status, collaborator = collaborator, factory = factory),
    )

    /** Icon… on the web's conditions (liveMoreRows, shlPanelMore's capOff). */
    @Test fun iconFollowsTheWebsConditions() {
        val caps = setOf(mv.obitech.crundi.api.ChatsApi.Caps.ICONS)
        assertEquals("", iconRow(chat(), owner = true, caps))
        // A collaborator sees it on their own chat only.
        assertEquals(null, iconRow(chat(), owner = false, caps))
        assertEquals("", iconRow(chat(collaborator = Collaborator("u1", "Ana")), owner = false, caps))
        // A Claude terminal has it, a plain shell does not.
        val term = PaneView("t:s1", PaneKind.Terminal, "Shell", AgentState.Idle, pane = Pane("s1", "crundi", "Shell", shellOnly = true))
        assertEquals(null, iconRow(term, owner = true, caps))
        assertEquals("", iconRow(PaneView("t:s2", PaneKind.Terminal, "Claude", AgentState.Idle, pane = Pane("s2", "crundi", "Claude")), owner = true, caps))
        // Left out until the server's list is known; then greyed, saying why, where it lacks chat-icons.
        assertEquals(null, iconRow(chat(), owner = true, emptySet()))
        assertEquals("This server does not support it", iconRow(chat(), owner = true, setOf("chat-aside")))
    }

    @Test fun theWebsConditions() {
        assertEquals(listOf(ChatEndRow.PutAway), chatEndRows(chat(), owner = true))
        assertEquals(listOf(ChatEndRow.Stop, ChatEndRow.PutAway), chatEndRows(chat("working"), owner = true))
        assertEquals(listOf(ChatEndRow.Stop), chatEndRows(chat("working"), owner = false))
        assertEquals(emptyList<ChatEndRow>(), chatEndRows(chat(collaborator = Collaborator("u1", "Ana")), owner = true))
        assertEquals(emptyList<ChatEndRow>(), chatEndRows(chat(factory = FactoryRole("r1", "manager")), owner = true))
        assertEquals(listOf(ChatEndRow.PutAway), chatEndRows(chat(factory = FactoryRole("r1", "employee")), owner = true))
        assertEquals(emptyList<ChatEndRow>(), chatEndRows(chat(status = "exited"), owner = true))
        val terminal = PaneView("t:t1", PaneKind.Terminal, "Shell", AgentState.Working, pane = Pane("t1", "crundi", "Shell", kind = "terminal", agentState = "working", status = "running"))
        assertEquals(emptyList<ChatEndRow>(), chatEndRows(terminal, owner = true))
    }

    @Test fun theWebsWords() {
        assertEquals("Put away. Resume it from the workbench.", PaneChatWords.PUT_AWAY_DONE)
        assertEquals("This server does not support putting a chat away. Update the server to use it.", PaneChatWords.putAwayError(ApiException(404, "Not found")))
        assertEquals("Only the owner can put it away", PaneChatWords.putAwayError(ApiException(403, "Only the owner can put it away")))
        assertEquals("Could not put it away", PaneChatWords.putAwayError(RuntimeException("boom")))
        // F70: a refused Stop says the server's words, as the web's d.error; offline or anything else, the web's fallback.
        assertEquals("Only the owner can stop it", PaneChatWords.stopError(ApiException(403, "Only the owner can stop it")))
        assertEquals("Could not stop Claude", PaneChatWords.stopError(ApiException(0, "Unable to resolve host")))
        assertEquals("Could not stop Claude", PaneChatWords.stopError(ApiException(500, "  ")))
        assertEquals("Could not stop Claude", PaneChatWords.stopError(RuntimeException("boom")))
    }

    private fun sheet(v: PaneView) = compose.setContent {
        CrundiTheme {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(), LocalInspectionMode provides true) {
                DsTheme { Column(Modifier.verticalScroll(rememberScrollState())) { PaneSheetRows(v, PaneActions.None) } }
            }
        }
    }

    private fun texts(): List<String> {
        val out = mutableListOf<String>()
        fun walk(n: SemanticsNode) { n.config.getOrNull(SemanticsProperties.Text)?.forEach { out += it.text }; n.children.forEach(::walk) }
        walk(compose.onNode(isRoot(), useUnmergedTree = true).fetchSemanticsNode())
        return out
    }

    @Test fun theSheetEndsWithStopThenPutAwayThenClose() {
        sheet(chat("working"))
        val all = texts()
        val at = listOf("Ask on the side", "Stop Claude", "Put away", "Close chat").map { all.indexOf(it) }.filter { it >= 0 }
        assertTrue("Stop Claude, Put away and Close in that order: $all", at.size >= 3 && at == at.sorted())
        assertTrue(all.indexOf("Rename") < all.indexOf("Stop Claude"))
    }

    @Test fun anIdleChatHasPutAwayAndNoStop() {
        sheet(chat())
        compose.onAllNodesWithText("Stop Claude").assertCountEquals(0)
        compose.onNodeWithText("Put away").performScrollTo()
    }

    @Test fun stopTakesTwoPresses() {
        sheet(chat("working"))
        val stop = compose.onNodeWithText("Stop Claude").performScrollTo()
        compose.mainClock.autoAdvance = false
        stop.performClick()
        compose.mainClock.advanceTimeBy(200)
        assertTrue("Tap again to stop Claude" in texts())
    }
}
