package mv.obitech.crundi.ui.chats

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Recomposer
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import mv.obitech.crundi.api.model.ChatAgent
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsChatLog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The chat at rest, at runtime (build spec 3, 3.11, 6.2): once nothing changes, nothing waits for a frame. Compose's
 * own word for it is the recomposer's state: an animation or a ticking clock keeps a frame awaited (PendingWork);
 * a still screen is Idle. Also a row's own Dismiss in the Agents list (3.7.2).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class ChatRestTest {
    @get:Rule val compose = createComposeRule()

    /** Nothing waits for a frame or to be composed again. */
    private fun still(): Boolean = runBlocking {
        Recomposer.runningRecomposers.value.all { it.state.first() == Recomposer.State.Idle }
    }

    /** The clock moves on by [ms] in frames, as the screen would see it. */
    private fun advance(ms: Long) {
        compose.mainClock.advanceTimeBy(ms)
        compose.waitForIdle()
    }

    private fun entry(id: String, kind: String, text: String, seq: Int) = ChatEntry.from(buildJsonObject {
        put("id", JsonPrimitive(id)); put("kind", JsonPrimitive(kind)); put("text", JsonPrimitive(text)); put("seq", JsonPrimitive(seq))
    })

    private fun agent(id: String, status: String, ended: Long = 0, kind: String = ChatAgentsList.AGENT) =
        ChatAgent(id, kind = kind, description = "Agent $id", status = status, endedAt = ended, raw = buildJsonObject { put("startedAt", JsonPrimitive(1_000L)) })

    private fun idleChat(agents: Map<String, ChatAgent> = emptyMap()) = ChatState(
        "c1", loaded = true, title = "Kotlin client", project = "crundi",
        messages = listOf(
            entry("m1", "user", "Write the parsing tests.", 1),
            entry("m2", "assistant-text", "Done: 14 tests, all passing.", 2),
        ),
        agents = agents,
    )

    private fun show(state: ChatState) {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { ChatScreen(ChatUi(state), object : ChatActions {}) } }
        }
        compose.waitForIdle()
    }

    @Test fun anIdleChatDrawsNothing() {
        show(idleChat())
        advance(5_000)
        assertTrue("an idle chat still waits for a frame", still())
        advance(30_000)
        assertTrue("an idle chat woke up on its own", still())
    }

    @Test fun aChatWhoseAgentsHaveAllFinishedDrawsNothing() {
        show(idleChat(mapOf(
            "a1" to agent("a1", "completed", ended = 9_000),
            "a2" to agent("a2", "failed", ended = 12_000),
            "t1" to agent("t1", "completed", ended = 15_000, kind = ChatAgentsList.TASK),
        )))
        advance(5_000)
        assertTrue("finished agents keep a frame awaited (a live dot, a running time)", still())
        advance(30_000)
        assertTrue("finished agents woke the chat up", still())
    }

    /** D18: something new below nudges the jump button three times, then it is still; the dot stays. */
    @Test fun theJumpButtonNudgesThreeTimesThenIsStill() {
        assertEquals(3, DsChatLog.JUMP_NUDGES)
        compose.mainClock.autoAdvance = false
        compose.setContent { CrundiTheme { JumpToNewest(visible = true, newBelow = true, onJump = {}) } }
        compose.waitForIdle()
        val one = DsChatLog.JUMP_NUDGE_MS.toLong()
        advance(one / 2)
        assertFalse("the first nudge runs", still())
        advance(one)
        assertFalse("the second nudge runs", still())
        advance(one)
        assertFalse("the third nudge runs", still())
        // Past the third: nothing moves any more.
        advance(one)
        assertTrue("it is still after three nudges", still())
        advance(10_000)
        assertTrue("it stays still", still())
        assertTrue("the button is still there", compose.onAllNodes(hasContentDescription("Go to the newest message")).fetchSemanticsNodes().isNotEmpty())
    }

    /** 3.7.2: each row has its own Dismiss, which puts away that one alone. */
    @Test fun aRowsOwnDismissPutsAwayThatOneAlone() {
        val list = mapOf(
            "a1" to agent("a1", "completed", ended = 9_000),
            "a2" to agent("a2", "running"),
        )
        val dismissed = mutableListOf<String>()
        var all = 0
        compose.setContent {
            CrundiTheme {
                ChatAgentsPopover(ChatAgentsList.AGENT, list, onOpenAgent = {}, onDismiss = { dismissed += it }, onDismissAll = { all++ }, onClose = {}, floating = false)
            }
        }
        compose.onNodeWithContentDescription("Dismiss " + ChatAgentsList.label(list.getValue("a1"))).performClick()
        assertEquals(listOf("a1"), dismissed)
        compose.onNodeWithContentDescription("Dismiss " + ChatAgentsList.label(list.getValue("a2"))).performClick()
        assertEquals(listOf("a1", "a2"), dismissed)
        assertEquals("a row's Dismiss is not Dismiss all", 0, all)
    }
}
