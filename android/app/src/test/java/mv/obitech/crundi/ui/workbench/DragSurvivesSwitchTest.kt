package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The owner's second try, Issue 13: a file held from one panel and rested on another panel's chip for the
 * strip's dwell shows that panel, and the file stays held through the switch: letting go over the panel now
 * shown drops it there. The source panel may leave the screen (a column two pages away is no longer composed),
 * so the drag must not live only in the source's own touch handler.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w412dp-h915dp")
class DragSurvivesSwitchTest {
    @get:Rule val compose = createComposeRule()

    private val chat = PaneView("t:c1", PaneKind.Chat, "Release notes", AgentState.Idle, pane = Pane("c1", "crundi", "Release notes", agentState = "idle", status = "running"))
    private val terminal = PaneView("t:t1", PaneKind.Terminal, "Shell", AgentState.Idle, pane = Pane("t1", "crundi", "Shell", kind = "terminal", agentState = "idle", status = "running"))
    private val files = PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))
    private val got = mutableListOf<PaneDrop.Insert>()

    @After fun reset() { PaneDrop.cancel(); PaneDrop.targets.clear() }

    private fun ui(vararg v: PaneView) = WorkbenchUi("crundi", Mosaic.split(Mosaic.Dir.Row, v.map { Mosaic.leaf(it.key) }), v.associateBy { it.key }, focused = v.first().key)

    /** Files holds one draggable file; the chat takes drops and keeps what it gets; the rest are plain. */
    @Composable
    private fun Body(v: PaneView) = when (v.kind) {
        PaneKind.Files -> Box(Modifier.fillMaxSize()) {
            Box(Modifier.size(96.dp).align(Alignment.Center).testTag("held").paneDragSource("file", "/a/b.js", "b.js"))
        }
        PaneKind.Chat -> {
            LaunchedEffect(Unit) { PaneDrop.inserts.collect { got += it } }
            Box(Modifier.fillMaxSize().testTag("chat-body").paneDropTarget("chat:c1", DropKind.Chat))
        }
        else -> Box(Modifier.fillMaxSize())
    }

    private fun dragFilesOntoTheChat(vararg order: PaneView): PagerState {
        lateinit var pager: PagerState
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides FakeServices.default()) {
                    pager = rememberPagerState { order.size }
                    WorkbenchScreen(ui(*order), WorkbenchActions.None, pager = pager) { Body(it) }
                }
            }
        }
        val held = compose.onNodeWithTag("held").fetchSemanticsNode().boundsInRoot.center
        val chip = compose.onNode(hasText("Release notes")).fetchSemanticsNode().boundsInRoot.center
        compose.mainClock.autoAdvance = false
        compose.onRoot().performTouchInput {
            down(held)
            advanceEventTime(800)
            moveTo(held + (chip - held) / 2f)
            moveTo(chip)
        }
        // Resting on the chat's chip shows the chat; the file stays held through the switch.
        // (PaneDrop's state is global: each step is let settle so the strip sees the finger.)
        repeat(9) { compose.waitForIdle(); compose.mainClock.advanceTimeBy(200) }
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertEquals(order.indexOf(chat), pager.currentPage)
        assertEquals("[File Path: /a/b.js]", PaneDrop.text)
        compose.onNode(hasText("b.js")).assertExists()
        // Carried down into the chat and let go there: it lands in the chat.
        val into = compose.onNodeWithTag("chat-body").fetchSemanticsNode().boundsInRoot.center
        compose.onRoot().performTouchInput { moveTo(chip + (into - chip) / 2f); moveTo(into) }
        compose.waitForIdle()
        assertEquals("chat:c1", PaneDrop.target())
        compose.onRoot().performTouchInput { up() }
        compose.waitForIdle()
        return pager
    }

    @Test fun aFileHeldThroughTheSwitchToAPanelTwoAwayDropsThere() {
        dragFilesOntoTheChat(files, terminal, chat)
        assertEquals(listOf("chat:c1" to "[File Path: /a/b.js]"), got.map { it.key to it.text })
        assertNull(PaneDrop.text)
    }

    @Test fun aFileHeldThroughTheSwitchToTheNextPanelDropsThere() {
        dragFilesOntoTheChat(files, chat)
        assertEquals(listOf("chat:c1" to "[File Path: /a/b.js]"), got.map { it.key to it.text })
        assertNull(PaneDrop.text)
    }

    @Test fun aChipHeldThroughItsDwellSwitchStillLandsInTheStrip() {
        var moved: Pair<String, String>? = null
        val actions = object : WorkbenchActions { override fun reorder(key: String, onto: String) { moved = key to onto } }
        lateinit var pager: PagerState
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides FakeServices.default()) {
                    pager = rememberPagerState { 3 }
                    WorkbenchScreen(ui(chat, terminal, files), actions, pager = pager) { Body(it) }
                }
            }
        }
        val from = compose.onNode(hasText("Files")).fetchSemanticsNode().boundsInRoot.center
        val to = compose.onNode(hasText("Shell")).fetchSemanticsNode().boundsInRoot.center
        compose.mainClock.autoAdvance = false
        compose.onRoot().performTouchInput { down(from); advanceEventTime(800); moveTo(from + (to - from) / 2f); moveTo(to) }
        repeat(9) { compose.waitForIdle(); compose.mainClock.advanceTimeBy(200) }
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertEquals(1, pager.currentPage)
        // Still held: carried on to the strip's start and let go, it takes the first place.
        val first = compose.onNode(hasText("Release notes")).fetchSemanticsNode().boundsInRoot
        compose.onRoot().performTouchInput { moveTo(Offset(first.left + 4f, first.center.y)); up() }
        compose.waitForIdle()
        assertEquals(files.key to chat.key, moved)
    }

    @Test fun aHoldLetGoOutsideAnyTargetDropsNothing() {
        lateinit var pager: PagerState
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides FakeServices.default()) {
                    pager = rememberPagerState { 3 }
                    WorkbenchScreen(ui(files, terminal, chat), WorkbenchActions.None, pager = pager) { Body(it) }
                }
            }
        }
        val held = compose.onNodeWithTag("held").fetchSemanticsNode().boundsInRoot.center
        compose.onRoot().performTouchInput { down(held); advanceEventTime(800); moveBy(Offset(30f, 30f)); up() }
        compose.waitForIdle()
        assertEquals(emptyList<PaneDrop.Insert>(), got)
        assertNull(PaneDrop.text)
    }
}
