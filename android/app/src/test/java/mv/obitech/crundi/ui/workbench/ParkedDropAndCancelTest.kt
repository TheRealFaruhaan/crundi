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
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowToast

/**
 * UAT round 6, F127/F131: a parked pane runs nothing, so a drop there is refused as on the web (wbDropTargetAt
 * kind 'parked'): no hovered look, the toast "Resume this pane first, then drop it in", and nothing inserted,
 * for a file, a Kanban card and a mind map idea alike. F128: a hold the workbench kept through a switch ends
 * with nothing inserted when the system cancels the touch or the app pauses; only a real lift drops it.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w412dp-h915dp")
class ParkedDropAndCancelTest {
    @get:Rule val compose = createComposeRule()

    private val chat = PaneView("t:c1", PaneKind.Chat, "Release notes", AgentState.Idle, pane = Pane("c1", "crundi", "Release notes", agentState = "idle", status = "running"))
    private val parked = PaneView("t:p1", PaneKind.Parked, "Greeting in two languages", null, pane = Pane("p1", "crundi", "Greeting in two languages", agentState = "idle", status = "parked"))
    private val terminal = PaneView("t:t1", PaneKind.Terminal, "Shell", AgentState.Idle, pane = Pane("t1", "crundi", "Shell", kind = "terminal", agentState = "idle", status = "running"))
    private val files = PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))
    private val got = mutableListOf<PaneDrop.Insert>()

    @After fun reset() { PaneDrop.down = false; PaneDrop.kept = false; PaneDrop.cancel(); PaneDrop.targets.clear() }

    private fun ui(vararg v: PaneView) = WorkbenchUi("crundi", Mosaic.split(Mosaic.Dir.Row, v.map { Mosaic.leaf(it.key) }), v.associateBy { it.key }, focused = v.first().key)

    @Composable
    private fun Body(v: PaneView) = when (v.kind) {
        PaneKind.Files -> Box(Modifier.fillMaxSize()) {
            Box(Modifier.size(96.dp).align(Alignment.Center).testTag("held").paneDragSource("file", "/a/b.js", "b.js"))
        }
        PaneKind.Chat -> {
            LaunchedEffect(Unit) { PaneDrop.inserts.collect { got += it } }
            Box(Modifier.fillMaxSize().testTag("chat-body").paneDropTarget("chat:c1", DropKind.Chat))
        }
        // As PaneBodies wraps ParkedBody.
        PaneKind.Parked -> Box(Modifier.fillMaxSize().testTag("parked-body").paneDropTarget("parked:" + v.key, DropKind.Parked))
        else -> Box(Modifier.fillMaxSize())
    }

    /** Holds the file in Files, rests on [onto]'s chip until its panel shows, and carries the file into [bodyTag]. */
    private fun holdOnto(onto: PaneView, bodyTag: String, vararg order: PaneView, life: LifecycleOwner? = null): PagerState {
        lateinit var pager: PagerState
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides FakeServices.default()) {
                    pager = rememberPagerState { order.size }
                    val screen: @Composable () -> Unit = { WorkbenchScreen(ui(*order), WorkbenchActions.None, pager = pager) { Body(it) } }
                    if (life != null) CompositionLocalProvider(LocalLifecycleOwner provides life) { screen() } else screen()
                }
            }
        }
        val held = compose.onNodeWithTag("held").fetchSemanticsNode().boundsInRoot.center
        val chip = compose.onNode(hasText(onto.title)).fetchSemanticsNode().boundsInRoot.center
        compose.mainClock.autoAdvance = false
        compose.onRoot().performTouchInput { down(held); advanceEventTime(800); moveTo(held + (chip - held) / 2f); moveTo(chip) }
        repeat(9) { compose.waitForIdle(); compose.mainClock.advanceTimeBy(200) }
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertEquals(order.indexOf(onto), pager.currentPage)
        val into = compose.onNodeWithTag(bodyTag).fetchSemanticsNode().boundsInRoot.center
        compose.onRoot().performTouchInput { moveTo(chip + (into - chip) / 2f); moveTo(into) }
        compose.waitForIdle()
        // Still held, and kept by the workbench: the source pane is off screen.
        assertEquals("[File Path: /a/b.js]", PaneDrop.text)
        assertTrue(PaneDrop.kept)
        return pager
    }

    @Test fun aFileLetGoOnAParkedPaneIsRefusedWithTheWebsWords() {
        holdOnto(parked, "parked-body", files, terminal, parked, chat)
        assertEquals("parked:t:p1", PaneDrop.target())
        // No hovered or armed look over a parked pane.
        assertFalse(PaneDrop.hovered("parked:t:p1"))
        compose.onRoot().performTouchInput { up() }
        compose.waitForIdle()
        assertEquals(emptyList<PaneDrop.Insert>(), got)
        assertNull(PaneDrop.text)
        assertEquals("Resume this pane first, then drop it in", ShadowToast.getTextOfLatestToast())
    }

    @Test fun aSystemCancelDuringAKeptHoldInsertsNothing() {
        holdOnto(chat, "chat-body", files, terminal, chat)
        assertTrue(PaneDrop.hovered("chat:c1"))
        // An incoming call or a gesture-nav takeover: the window's ACTION_CANCEL, not a lift.
        compose.onRoot().performTouchInput { cancel() }
        compose.waitForIdle()
        assertEquals(emptyList<PaneDrop.Insert>(), got)
        assertNull(PaneDrop.text)
        assertFalse(PaneDrop.kept)
        assertNull(ShadowToast.getTextOfLatestToast())
    }

    @Test fun theAppPausingDuringAKeptHoldInsertsNothing() {
        lateinit var owner: LifecycleOwner
        lateinit var reg: LifecycleRegistry
        compose.runOnUiThread {
            owner = object : LifecycleOwner { override val lifecycle get() = reg }
            reg = LifecycleRegistry(owner).apply { currentState = Lifecycle.State.RESUMED }
        }
        holdOnto(chat, "chat-body", files, terminal, chat, life = owner)
        compose.runOnUiThread { reg.handleLifecycleEvent(Lifecycle.Event.ON_PAUSE) }
        compose.waitForIdle()
        assertNull(PaneDrop.text)
        // The finger coming up afterwards (or its cancel) drops nothing.
        compose.onRoot().performTouchInput { up() }
        compose.waitForIdle()
        assertEquals(emptyList<PaneDrop.Insert>(), got)
    }

    /** Files, Kanban and the mind map all end their hold through PaneDrop.drop(): each kind is refused alike. */
    @Test fun everyKindOfHeldThingIsRefusedOnAParkedPane() = runTest {
        PaneDrop.targets["parked:t:p1"] = PaneDrop.Target(DropKind.Parked, Rect(0f, 0f, 100f, 100f))
        PaneDrop.targets["chat:c1"] = PaneDrop.Target(DropKind.Chat, Rect(100f, 0f, 200f, 100f))
        for ((kind, value) in listOf("file" to "/a/b.js", "folder" to "/a", "kanban-task" to "t1", "kanban-subtask" to "d1", "mindmap" to "n1", "media" to "/m/x.png")) {
            PaneDrop.start(kind, value, value, Offset(50f, 50f))
            assertNull(PaneDrop.textFor(DropKind.Parked))
            assertFalse(PaneDrop.hovered("parked:t:p1"))
            val said = async(start = CoroutineStart.UNDISPATCHED) { PaneDrop.refusals.first() }
            val ins = async(start = CoroutineStart.UNDISPATCHED) { PaneDrop.inserts.first() }
            // True: a target had it, so the source leaves its own move alone (the card or idea stays where it was).
            assertTrue(PaneDrop.drop())
            assertEquals(PaneDrop.PARKED_REFUSAL, said.await())
            assertFalse(ins.isCompleted)
            ins.cancel()
            assertNull(PaneDrop.text)
        }
        // The chat beside it still takes the drop.
        PaneDrop.start("file", "/a/b.js", "b.js", Offset(150f, 50f))
        assertTrue(PaneDrop.hovered("chat:c1"))
        val ins = async(start = CoroutineStart.UNDISPATCHED) { PaneDrop.inserts.first() }
        assertTrue(PaneDrop.drop())
        assertEquals("chat:c1" to "[File Path: /a/b.js]", ins.await().let { it.key to it.text })
    }
}
