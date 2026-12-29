package mv.obitech.crundi.ui.chats

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.ds.DS_SHEET_GRAB
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F27, F29 (card bc0daefd4fe05691): in a bubble the chat's sheets other than its menu (Secrets, Plan, Agents, Rename,
 * Close chat, Bring changes back: the design system's sheet through DsDialog and DsPopover on a phone) had no strip of
 * scrim and no x; the menu's own drag moved it at half the finger's speed. In a bubble-sized window: every shared
 * sheet leaves 56 of scrim above it that closes it, one with no Cancel of its own has an x in its head, and the
 * chat's menu follows the finger as the shared sheet does.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w320dp-h420dp")
class SheetWaysOutTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var dismissed = 0
    private var open by mutableStateOf(true)

    private fun show(sheet: @androidx.compose.runtime.Composable (close: () -> Unit) -> Unit) {
        compose.setContent { CrundiTheme { Box(Modifier.fillMaxSize()) { Text("The chat"); if (open) sheet { dismissed++; open = false } } } }
        compose.waitForIdle()
    }

    private val tall: @androidx.compose.runtime.Composable () -> Unit = { Box(Modifier.height(2000.dp)) { Text("A tall body") } }
    private fun grabTop() = compose.onNodeWithTag(DS_SHEET_GRAB, useUnmergedTree = true).getBoundsInRoot().top
    /** The nodes a screen reader calls Close: the scrim (the whole window) and an x, if the sheet has one. */
    private fun closes(): List<SemanticsNodeInteraction> {
        val all = compose.onAllNodesWithContentDescription("Close")
        return (0 until all.fetchSemanticsNodes().size).map { all[it] }
    }
    private fun xButton(): SemanticsNodeInteraction? = closes().filter { it.getBoundsInRoot().let { b -> b.right - b.left } < 100.dp }.firstOrNull()
    private fun scrim(): SemanticsNodeInteraction = closes().maxBy { it.getBoundsInRoot().let { b -> b.right - b.left } }

    private fun stripClosesIt() {
        scrim().performTouchInput { click(Offset(centerX, 20f)) }
        compose.waitForIdle()
        assertEquals("a tap on the strip above closes it", 1, dismissed)
    }

    @Test fun aTallFormSheetLeavesAStripAndHasAnX() {
        show { close -> DsDialog(close, "Secrets for this chat", phone = true) { tall() } }
        assertTrue("56 of scrim above the sheet, was ${grabTop()}", grabTop() >= 55.5.dp)
        val x = xButton()
        assertTrue("an x in its head", x != null)
        x!!.performClick()
        compose.waitForIdle()
        assertEquals(1, dismissed)
    }

    @Test fun aSheetWithCancelOfItsOwnHasNoSecondClose() {
        show { close -> DsDialog(close, "Close chat", phone = true, closeButton = false) { tall() } }
        assertTrue("56 of scrim above it, was ${grabTop()}", grabTop() >= 55.5.dp)
        assertTrue("no x: its Cancel closes it", xButton() == null)
        stripClosesIt()
    }

    @Test fun aPopoverOnAPhoneLeavesAStripAndHasAnX() {
        show { close -> DsPopover(true, close, "Agents") { tall() } }
        assertTrue("56 of scrim above it, was ${grabTop()}", grabTop() >= 55.5.dp)
        assertTrue("an x in its head", xButton() != null)
        stripClosesIt()
    }

    @Test fun anAgentsOwnViewLeavesAStripAndHasAnX() {
        val agent = mv.obitech.crundi.api.model.ChatAgent("t1", description = "Look through the logs", prompt = (1..80).joinToString("\n") { "Line $it of the prompt" })
        show { close -> ChatAgentView(agent, "c1", emptySet(), object : EntryActions {}, onBack = {}, onClose = close) }
        assertTrue("56 of scrim above it, was ${grabTop()}", grabTop() >= 55.5.dp)
        val x = xButton()
        assertTrue("an x in its head: it has no Cancel or Close of its own", x != null)
        x!!.performClick()
        compose.waitForIdle()
        assertEquals(1, dismissed)
    }

    /** A menu: its rows close it as they are chosen, so no x; the strip, a drag down and back. */
    @Test fun aMenuSheetLeavesAStripToo() {
        show { close -> DsBottomSheet(close, title = "More") { tall() } }
        assertTrue("56 of scrim above it, was ${grabTop()}", grabTop() >= 55.5.dp)
        stripClosesIt()
    }

    /** F52: in a short window (a phone on its side) the strip is 24, so a title and 5 rows fit; 56 from 360 dp high. */
    @Test @Config(qualifiers = "w640dp-h320dp") fun aShortWindowLeavesA24StripAndFiveRowsFit() {
        show { close -> DsBottomSheet(close, title = "Move to") { (1..5).forEach { mv.obitech.crundi.ui.ds.DsSheetRow("folder", "Column $it", {}) } } }
        val top = grabTop()
        assertTrue("about 24 of scrim above it, was $top", top >= 23.5.dp && top < 40.dp)
        val last = compose.onNodeWithText("Column 5").getBoundsInRoot()
        val window = 320.dp   // the window's height (the sheet's own window has a root of its own)
        assertTrue("its last row whole on screen at first: ${last.bottom} of $window", last.bottom <= window)
        stripClosesIt()
    }

    /** A drag of 120 px in 12 even steps, held: how far the sheet's grab moved. */
    private fun dragged(): Float {
        val before = grabTop().value
        var moved = 0f
        compose.onNodeWithTag(DS_SHEET_GRAB, useUnmergedTree = true).performTouchInput {
            down(center)
            repeat(12) { moveBy(Offset(0f, 10f)) }
        }
        compose.waitForIdle()
        moved = (grabTop().value - before) * compose.density.density
        compose.onNodeWithTag(DS_SHEET_GRAB, useUnmergedTree = true).performTouchInput { up() }
        compose.waitForIdle()
        return moved
    }

    @Test fun theChatsMenuFollowsTheFingerAsTheSharedSheetDoes() {
        val rows = listOf(ChatMenuRow("Agents", "network") {}, ChatMenuRow("Rename", "pencil") {})
        show { close -> ChatMenuOverlay("A chat", rows, close) }
        val menu = dragged()
        assertTrue("the menu moves with the finger: 120 px less the touch slop, was $menu", menu >= 90f)
    }

    @Test fun theSharedSheetFollowsTheFinger() {
        show { close -> DsBottomSheet(close, title = "More") { Text("A row") } }
        val sheet = dragged()
        assertTrue("the shared sheet moves with the finger, was $sheet", sheet >= 90f)
    }
}
