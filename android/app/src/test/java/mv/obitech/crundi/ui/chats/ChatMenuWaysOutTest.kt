package mv.obitech.crundi.ui.chats

import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.ds.DS_SHEET_GRAB
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Card bc0daefd4fe05691: in a bubble the chat's menu (12 rows) filled the whole window, with no scrim to tap, a grab
 * handle that did nothing and no back handler: there was no way back but to close the bubble. In a bubble-sized
 * window, each way out: system back (from Text size, back to the menu first; never the bubble's own back), a strip
 * of scrim above to tap, the grab handle dragged down, the x in its head; and the rows scroll to the last. The chat's
 * other sheets (SheetOverlay) the same.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w320dp-h420dp")
class ChatMenuWaysOutTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var dismissed = 0
    private var bubbleBack = 0

    private fun rows(): List<ChatMenuRow> = buildList {
        add(ChatMenuRow("Runs on Studio PC", "", info = true) {})
        add(ChatMenuRow("Agents", "network", value = "2") {})
        add(ChatMenuRow("Show the plan", "list") {})
        add(ChatMenuRow("Secrets for this chat", "key") {})
        add(ChatMenuRow("Text size", "type", value = "13 px", sub = {
            "Text size · 13 px" to listOf(
                ChatMenuRow("A− Smaller", "minus", stay = true) {},
                ChatMenuRow("A+ Larger", "plus", stay = true) {},
                ChatMenuRow("Reset to 13 px", "rotate-ccw", stay = true) {},
            )
        }) {})
        add(ChatMenuRow("Scheduled messages", "clock") {})
        add(ChatMenuRow("Enter sends", "corner-down-left", switch = true, stay = true) {})
        add(ChatMenuRow("Copy session id", "copy", value = "1a2b3c4d") {})
        add(ChatMenuRow("Rename", "pencil") {})
        add(ChatMenuRow("Ask on the side", "message-square") {})
        add(ChatMenuRow("Open in Crundi", "external-link") {})
        add(ChatMenuRow("Put the bubble away", "minimize") {})
        add(ChatMenuRow("Put away", "archive") {})
        add(ChatMenuRow("Close chat", "x", danger = true, armed = "Tap again to close the chat") {})
    }

    /** The bubble's chat with its menu open: the bubble has a back of its own under it, as ChatActivity's. */
    private fun menu() {
        var open by mutableStateOf(true)
        compose.setContent {
            CrundiTheme {
                Box(Modifier.fillMaxSize()) {
                    BackHandler { bubbleBack++ }
                    Text("The chat")
                    if (open) ChatMenuOverlay("A chat with a long name", rows()) { dismissed++; open = false }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun back() { compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }; compose.waitForIdle() }

    @Test fun systemBackClosesTheMenuNotTheBubble() {
        menu()
        back()
        assertEquals("back closes the menu", 1, dismissed)
        assertEquals("and never the bubble under it", 0, bubbleBack)
    }

    @Test fun backFromTextSizeGoesToTheMenuFirst() {
        menu()
        compose.onNodeWithText("Text size").performScrollTo().performClick()
        compose.onNodeWithText("Text size · 13 px").assertExists()
        compose.onNodeWithContentDescription("Back to the menu").assertExists()
        back()
        assertEquals(0, dismissed)
        compose.onNodeWithText("Agents").assertExists()
        back()
        assertEquals(1, dismissed)
        assertEquals(0, bubbleBack)
    }

    @Test fun aStripOfScrimIsLeftAboveToTap() {
        menu()
        val sheetTop = compose.onNodeWithTag(DS_SHEET_GRAB, useUnmergedTree = true).getBoundsInRoot().top
        assertTrue("at least 56 of scrim above the sheet, was $sheetTop", sheetTop >= 55.5.dp)
        compose.onRoot().performTouchInput { click(androidx.compose.ui.geometry.Offset(centerX, 20f)) }
        compose.waitForIdle()
        assertEquals("a tap on it closes the menu", 1, dismissed)
    }

    @Test fun theRowsScrollToTheLast() {
        menu()
        compose.onNodeWithText("Close chat").performScrollTo().assertExists()
        assertEquals(0, dismissed)
    }

    @Test fun theGrabHandleDraggedDownClosesIt() {
        menu()
        compose.onNodeWithTag(DS_SHEET_GRAB, useUnmergedTree = true).performTouchInput { swipeDown(startY = centerY, endY = centerY + 300f, durationMillis = 300) }
        compose.waitForIdle()
        assertEquals(1, dismissed)
    }

    @Test fun itsCloseInTheHeadClosesIt() {
        menu()
        compose.onNodeWithContentDescription("Close the menu").performClick()
        compose.waitForIdle()
        assertEquals(1, dismissed)
    }

    @Test fun theChatsOtherSheetsHaveTheSameWaysOut() {
        var open by mutableStateOf(true)
        compose.setContent {
            CrundiTheme {
                Box(Modifier.fillMaxSize()) {
                    BackHandler { bubbleBack++ }
                    if (open) SheetOverlay({ dismissed++; open = false }) { Box(Modifier.height(2000.dp)) { Text("A tall sheet") } }
                }
            }
        }
        compose.waitForIdle()
        val top = compose.onNodeWithText("A tall sheet").getBoundsInRoot().top
        assertTrue("a strip of scrim above it, was $top", top >= 55.5.dp)
        back()
        assertEquals(1, dismissed)
        assertEquals(0, bubbleBack)
        open = true
        compose.waitForIdle()
        compose.onRoot().performTouchInput { click(androidx.compose.ui.geometry.Offset(centerX, 20f)) }
        compose.waitForIdle()
        assertEquals("the strip closes it", 2, dismissed)
        assertTrue(compose.onAllNodes(hasText("A tall sheet")).fetchSemanticsNodes().isEmpty())
    }
}
