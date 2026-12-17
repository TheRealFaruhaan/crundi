package mv.obitech.crundi.ui.chats

import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.assertCountEquals
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.ChatIcon
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.io.File

/**
 * The chat icon picker (build spec 3, 3.13 and 6; I3, I5): the names and the
 * search the web has, Recent per device, the groups, the current icon, "No
 * icon", and what a pick says.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class ChatIconSheetTest {
    @get:Rule val compose = createComposeRule()

    @Test fun everyIconHasTheWebsName() {
        assertEquals(ChatIcons.ALL, ChatIconWords.LABELS.keys.toList())
        assertEquals("no two share a name", 40, ChatIconWords.LABELS.values.toSet().size)
        // The web's names (app/vendor/crundi-chat-icons.js LABELS), when the repo is there to read.
        val js = File("../../app/vendor/crundi-chat-icons.js").takeIf { it.exists() }?.readText()?.replace("\r\n", "\n") ?: return
        val block = js.substring(js.indexOf("var LABELS"), js.indexOf("};", js.indexOf("var LABELS")))
        val web = Regex("'([a-z0-9-]+)': '([^']+)'").findAll(block).associate { it.groupValues[1] to it.groupValues[2] }
        assertEquals(ChatIconWords.LABELS, web)
    }

    @Test fun theSearchFindsWhatTheWebsFinds() {
        assertEquals(listOf("flask"), ChatIconWords.matches("test"))
        assertEquals(listOf("smile"), ChatIconWords.matches("kid"))
        assertEquals(listOf("pen-tool"), ChatIconWords.matches("pen"))
        assertEquals(16, ChatIconWords.matches("work").size)
        assertEquals(8, ChatIconWords.matches("status").size)
        assertEquals(listOf("git-branch"), ChatIconWords.matches("git br"))
        assertEquals(0, ChatIconWords.matches("zzz").size)
        assertEquals(40, ChatIconWords.matches("  ").size)
    }

    @Test fun recentKeepsSixNewestFirst() {
        assertEquals(listOf("bug", "star", "zap", "mail", "home", "book"), ChatIconRecent.clean(listOf("bug", "robot", "bug", "star", "zap", "mail", "home", "book", "cpu")))
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        for (id in listOf("bug", "star", "robot", "bug")) ChatIconRecent.add(ctx, id)
        assertEquals(listOf("bug", "star"), ChatIconRecent.list(ctx))
    }

    @Test fun groupsRecentAndTheCurrentIcon() {
        val picked = mutableListOf<String>()
        compose.setContent {
            ChatIconSheet(expanded = true, current = ChatIcon("rocket"), onPick = { picked += it }, onDismiss = {}, recent = listOf("bug", "robot"))
        }
        for (t in listOf("Chat icon", "Recent", "Work", "Topics", "Status", "No icon")) compose.onNodeWithText(t).assertExists()
        compose.onNodeWithContentDescription("Launch").assertIsSelected()
        compose.onNodeWithContentDescription("Docs").assertIsNotSelected()
        // Bug is in Recent and in Work.
        compose.onAllNodesWithContentDescriptionCount("Bug", 2)
        compose.onNodeWithContentDescription("Docs").performClick()
        compose.onNodeWithText("No icon").performScrollTo().performClick()
        assertEquals(listOf("book", ""), picked)
    }

    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithContentDescriptionCount(label: String, n: Int) =
        onAllNodes(androidx.compose.ui.test.hasContentDescription(label)).assertCountEquals(n)

    @Test fun searchingNarrowsAndSaysWhenNothingMatches() {
        compose.setContent { ChatIconSheet(expanded = true, current = null, onPick = {}, onDismiss = {}) }
        compose.onNodeWithText("Search icons").performTextInput("money")
        compose.onNodeWithContentDescription("Money").assertExists()
        compose.onNodeWithContentDescription("Code").assertDoesNotExist()
        compose.onAllNodesWithText("Work").assertCountEquals(0)
    }

    @Test fun nothingMatches() {
        compose.setContent { ChatIconSheet(expanded = true, current = null, onPick = {}, onDismiss = {}, initialQuery = "zzz") }
        compose.onNodeWithText("Nothing matches “zzz”").assertExists()
    }

    @Test fun aRefusalShowsInThePicker() {
        compose.setContent { ChatIconSheet(expanded = true, current = null, onPick = {}, onDismiss = {}, error = "This server does not support it") }
        assertTrue(compose.onAllNodesWithText("This server does not support it").fetchSemanticsNodes().isNotEmpty())
    }
}
