package mv.obitech.crundi.ui.chats

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.screens.FixedClock
import mv.obitech.crundi.ui.ds.DS_WORK_TIMER
import mv.obitech.crundi.ui.ds.DsWorkTimer
import mv.obitech.crundi.ui.ds.dsWorkTime
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.robolectric.annotation.Config
import org.junit.runner.RunWith

/** The header's timer (build spec 3, D15, 3.7.5): its figures, and that it ticks only while the chat works and the header shows. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class HeaderTimerTest {
    @get:Rule val compose = createComposeRule()

    @Test fun theFigures() {
        assertEquals("0:00", dsWorkTime(0))
        assertEquals("0:00", dsWorkTime(-5_000))
        assertEquals("0:42", dsWorkTime(42_999))
        assertEquals("12:05", dsWorkTime(725_000))
        assertEquals("1:02:09", dsWorkTime(3_729_000))
    }

    @Test fun onlyWorkingHasATimer() {
        assertTrue(chatHead(AgentState.Working, exited = false, asleep = false, waking = false).timer)
        val onYou = mv.obitech.crundi.api.model.ChatWaitingOn("question", "Waiting for your answer: which build?")
        val onTask = mv.obitech.crundi.api.model.ChatWaitingOn("task", "Waiting for a background task: npm test")
        assertEquals("Needs input", chatHead(AgentState.Working, exited = false, asleep = false, waking = false, waiting = onYou).word)
        assertEquals("Waiting", chatHead(AgentState.Working, exited = false, asleep = false, waking = false, waiting = onTask).word)
        assertFalse(chatHead(AgentState.Working, exited = false, asleep = false, waking = false, waiting = onYou).timer)
        assertFalse(chatHead(AgentState.Working, exited = false, asleep = false, waking = false, waiting = onTask).timer)
        for (s in listOf(AgentState.Idle, AgentState.NeedsInput, AgentState.Waiting)) assertFalse(chatHead(s, exited = false, asleep = false, waking = false).timer)
        assertFalse(chatHead(AgentState.Working, exited = true, asleep = false, waking = false).timer)
        assertFalse(chatHead(AgentState.Working, exited = false, asleep = true, waking = false).timer)
    }

    @Test fun itTicksOnTheSecond() {
        var now = FixedClock.NOW
        val since = now - 42_000
        compose.mainClock.autoAdvance = false
        compose.setContent { DsWorkTimer(since, now = { now }) }
        compose.mainClock.advanceTimeByFrame()
        compose.onNodeWithTag(DS_WORK_TIMER).assertTextEquals("0:42")
        now += 1_000
        compose.mainClock.advanceTimeBy(1_100)
        compose.onNodeWithTag(DS_WORK_TIMER).assertTextEquals("0:43")
    }

    /** In a picture it stands still. */
    @Test fun inAPictureItStandsStill() {
        var now = FixedClock.NOW
        compose.mainClock.autoAdvance = false
        compose.setContent { CompositionLocalProvider(LocalInspectionMode provides true) { DsWorkTimer(FixedClock.NOW - 7_000, now = { now }) } }
        compose.mainClock.advanceTimeByFrame()
        now += 5_000
        compose.mainClock.advanceTimeBy(5_000)
        compose.onNodeWithTag(DS_WORK_TIMER).assertTextEquals("0:07")
    }

    private fun chat(state: AgentState, since: Long) {
        compose.setContent {
            CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { ChatScreen(ChatUi(ChatState("c1", loaded = true, state = state, workingSince = since)), object : ChatActions {}) } }
        }
    }

    @Test fun aWorkingChatsHeaderHasIt() {
        chat(AgentState.Working, FixedClock.NOW - 42_000)
        compose.onAllNodesWithTag(DS_WORK_TIMER, useUnmergedTree = true).assertCountEquals(1)
    }

    /** An idle chat runs no timer at all: nothing ticks on a still screen. */
    @Test fun anIdleChatHasNone() {
        chat(AgentState.Idle, 0)
        compose.onAllNodesWithTag(DS_WORK_TIMER, useUnmergedTree = true).assertCountEquals(0)
    }
}
