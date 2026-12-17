package mv.obitech.crundi.ui.chats

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.assertCountEquals
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonObject
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.ChatWaitingOn
import mv.obitech.crundi.ui.ds.DS_WORK_TIMER
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.screens.FakeServices
import androidx.compose.runtime.CompositionLocalProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.robolectric.annotation.Config
import org.junit.runner.RunWith

/** What a chat waits on (build spec 3, 3.2.6): the line above the composer, its words, and where a press goes. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class WaitLineTest {
    @get:Rule val compose = createComposeRule()

    private fun wait(kind: String, words: String, more: Int = 0, vararg target: Pair<String, Any>) = ChatWaitingOn(
        kind, words, JsonObject(target.associate { (k, v) -> k to (if (v is Boolean) JsonPrimitive(v) else JsonPrimitive(v.toString())) }), more,
    )

    private class Seen : ChatActions {
        var sheet: ChatSheet? = null
        var opened: ChatWaitingOn? = null
        override fun sheet(s: ChatSheet?) { sheet = s }
        override fun openWaiting(w: ChatWaitingOn) { opened = w }
    }

    @Test fun theWords() {
        assertEquals("Waiting for you: approve `rm -rf build`", wait("permission", "Waiting for you: approve `rm -rf build`").line)
        assertEquals("Waiting for you: approve `rm -rf build` and 2 more", wait("permission", "Waiting for you: approve `rm -rf build`", more = 2).line)
    }

    @Test fun aCardItWaitsOnIsScrolledTo() = runBlocking {
        val log = ChatLogControl()
        val got = async(start = CoroutineStart.UNDISPATCHED) { withTimeout(2_000) { log.asks.first() } }
        val a = Seen()
        chatGoWaiting(wait("question", "Waiting for you: a question", 0, "entryId" to "e42"), a, log)
        assertEquals("e42", got.await())
        assertNull(a.sheet)
    }

    @Test fun thePlanOpensThePlan() {
        val a = Seen()
        chatGoWaiting(wait("plan", "Waiting for you: approve the plan", 0, "plan" to true), a, ChatLogControl())
        assertEquals(ChatSheet.Plan, a.sheet)
    }

    @Test fun aCommandOpensTheCommands() {
        val a = Seen()
        chatGoWaiting(wait("task", "Waiting on a background command", 0, "taskId" to "t1"), a, ChatLogControl())
        assertEquals(ChatSheet.Agents(ChatAgentsList.TASK), a.sheet)
    }

    @Test fun aPcOrTheLimitGoesWhereItIs() {
        val a = Seen()
        val pc = wait("pc", "Waiting on Studio PC to come back", 0, "pc" to "worker:studio")
        chatGoWaiting(pc, a, ChatLogControl())
        assertEquals(pc, a.opened)
        val limit = wait("limit", "Waiting for the usage limit to reset")
        chatGoWaiting(limit, a, ChatLogControl())
        assertEquals(limit, a.opened)
    }

    @Test fun nothingWaitsOnAChatThatHasEnded() {
        val w = wait("permission", "Waiting for you")
        assertNull(ChatUi(ChatState("c1", loaded = true, status = "exited", waitingOn = w)).waitingOn)
        assertEquals(w, ChatUi(ChatState("c1", loaded = true, waitingOn = w)).waitingOn)
    }

    /** The line is shown above the composer, the header says "Needs input" (the wait is on you), and no timer runs. */
    @Test fun theLineAndTheHeader() {
        val w = wait("permission", "Waiting for you: allow npm test", more = 1)
        compose.setContent { CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { ChatScreen(ChatUi(ChatState("c1", loaded = true, state = AgentState.Working, workingSince = 1, waitingOn = w)), object : ChatActions {}) } } }
        compose.onNodeWithTag("chat-wait").assertIsDisplayed()
        compose.onNodeWithText("Needs input", useUnmergedTree = true).assertExists()
        compose.onAllNodesWithTag(DS_WORK_TIMER, useUnmergedTree = true).assertCountEquals(0)
    }
}
