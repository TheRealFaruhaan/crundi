package mv.obitech.crundi.ui.workbench

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The launcher's Claude card (build spec 3, 3.11, P19): one Chat and one
 * Terminal, each starting in the default mode for new chats, which the line
 * under them names. No "skip permissions" buttons.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class LauncherChatTest {
    @get:Rule val compose = createComposeRule()

    @Test fun oneChatAndOneTerminalStartingInTheDefaultMode() {
        val picked = mutableListOf<LaunchMode>()
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default()) {
                TerminalLauncher(onPick = { picked += it }, startsIn = "acceptEdits")
            }
        }
        compose.onNodeWithText("Starts in Accept edits").assertIsDisplayed()
        compose.onAllNodesWithText("skip permissions", substring = true).assertCountEquals(0)
        compose.onNodeWithText("Chat").performClick()
        compose.onNodeWithText("Terminal").performClick()
        assertEquals(listOf(LaunchMode.Chat, LaunchMode.Terminal), picked)
    }

    @Test fun theLineSaysClaudeCodesOwnSettingOrNothingWhileNotKnown() {
        assertEquals("Starts with Claude Code's own setting", launchStartsIn(""))
        assertEquals("Starts in Manual", launchStartsIn("default"))
        assertEquals("Starts in Bypass checks", launchStartsIn("bypassPermissions"))
        assertEquals(null, launchStartsIn(null))
    }
}
