package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The open-panels strip lists empty panes too ("Empty pane", F250, F251), and the narrow tablet fit (F256, the
 * web's shlNarrowFit): up to 1024 wide, when the root row's columns cannot each have 360, only those that fit are
 * in view, the shown one among them, and the strip shows on the tablet to bring the others in. A new panel (a
 * split's empty pane too) becomes the shown one. From 1100 nothing drops and there is no strip.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class NarrowFitTest {
    @get:Rule val compose = createComposeRule()

    private val files = PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))
    private val git = PaneView("w:g", PaneKind.Git, "Git", cell = WbCell("g", PaneKind.Git))
    private val kanban = PaneView("w:k", PaneKind.Kanban, "Kanban", cell = WbCell("k", PaneKind.Kanban))
    private val panes = listOf(files, git, kanban).associateBy { it.key }

    private fun row(vararg keys: String?) = Mosaic.split(Mosaic.Dir.Row, keys.map { Mosaic.leaf(it) })

    private var pager: PagerState? = null

    private fun draw(start: Mosaic, focused: String? = files.key, actions: WorkbenchActions = WorkbenchActions.None): (Mosaic) -> Unit {
        var tree by mutableStateOf(start)
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides FakeServices.default(), LocalWorkbenchStore provides WorkbenchStore.memory()) {
                    val p = rememberPagerState { tree.columns().size }
                    pager = p
                    WorkbenchScreen(WorkbenchUi("crundi", tree, panes, focused = focused), actions, pager = p) { v -> Text("body " + v.title) }
                }
            }
        }
        return { t -> compose.runOnIdle { tree = t } }
    }

    private fun shows(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    @Test
    @Config(qualifiers = "w390dp-h800dp")
    fun aPhonesStripListsTheEmptyPaneAndBringsItIn() {
        draw(row(files.key, null))
        compose.onNodeWithText(EMPTY_PANE).assertExists()
        // The phone's strip ends in the Workbench sheet's "…".
        assertEquals(1, compose.onAllNodesWithContentDescription("Workbench").fetchSemanticsNodes().size)
        compose.onNodeWithText(EMPTY_PANE).performClick()
        compose.waitForIdle()
        compose.runOnIdle { assertEquals(1, pager!!.currentPage) }
    }

    @Test
    @Config(qualifiers = "w700dp-h900dp")
    fun at700TwoColumnsKeepOneAndTheStripBringsTheOtherIn() {
        draw(row(files.key, git.key))
        assertTrue(shows("body Files"))
        assertFalse(shows("body Git"))
        // The narrow tablet strip is the chips alone: no Workbench "…" (F260, the web's).
        assertEquals(0, compose.onAllNodesWithContentDescription("Workbench").fetchSemanticsNodes().size)
        compose.onNodeWithText("Git").performClick()
        compose.waitForIdle()
        assertTrue(shows("body Git"))
        assertFalse(shows("body Files"))
    }

    @Test
    @Config(qualifiers = "w700dp-h900dp")
    fun at700ThreeColumnsTheLastIsReachable() {
        draw(row(files.key, git.key, kanban.key))
        assertTrue(shows("body Files"))
        assertFalse(shows("body Kanban"))
        compose.onNodeWithText("Kanban").performClick()
        compose.waitForIdle()
        assertTrue(shows("body Kanban"))
    }

    @Test
    @Config(qualifiers = "w700dp-h900dp")
    fun at700ANewSplitIsShown() {
        val set = draw(row(files.key, git.key))
        assertTrue(shows("body Files"))
        // Split right: an empty pane at the end, which becomes the one shown.
        set(row(files.key, git.key, null))
        compose.waitForIdle()
        assertTrue(shows("Drop a panel here or launch a new one"))
        assertTrue(shows(EMPTY_PANE))
        assertFalse(shows("body Files"))
    }

    @Test
    @Config(qualifiers = "w1100dp-h900dp")
    fun at1100NothingDropsAndThereIsNoStrip() {
        draw(row(files.key, git.key))
        assertTrue(shows("body Files"))
        assertTrue(shows("body Git"))
        assertFalse(shows(EMPTY_PANE))
        // No strip: the only "Files" and "Git" texts are the panes' own headers and bodies.
        assertEquals(1, compose.onAllNodesWithText("Git").fetchSemanticsNodes().size)
    }

    /**
     * With a column dropped, the divider between the two kept ones moves with the finger, scaled by that pair's own
     * pixels and sizes as the web's gutter drag; and once a chip has moved the kept range, the next drag resizes the
     * new pair, never the old one (F261).
     */
    @Test
    @Config(qualifiers = "w800dp-h900dp")
    fun aDividerBetweenKeptColumnsFollowsTheFinger() {
        var sized: List<Float>? = null
        val actions = object : WorkbenchActions { override fun resize(splitId: String, sizes: List<Float>) { sized = sizes } }
        draw(row(files.key, git.key, kanban.key), actions = actions)
        // 800 wide: two of the three columns fit. Inside the 8 padding, 784: two columns of 388 and one 8 divider.
        assertTrue(shows("body Files") && shows("body Git"))
        assertFalse(shows("body Kanban"))
        val density = compose.density.density
        fun dragAt(x: Float) = compose.onRoot().performTouchInput {
            down(Offset(x * density, 500f * density))
            repeat(10) { moveBy(Offset(10f * density, 0f)) }
            up()
        }
        dragAt(400f)
        compose.waitForIdle()
        val first = sized!!
        // 100 of finger (less the touch slop) over the pair's 776 holding 66.7 of the sizes: about 7 to 8.6, never
        // the 12.7 a whole 100 would give.
        val grew = first[0] - 100f / 3f
        assertTrue("the divider moved by $grew", grew in 6f..9.5f)
        assertEquals(100f / 3f, first[2], 0.01f)

        // A chip moves the kept range to Git and Kanban; the divider between them resizes that pair.
        compose.onNodeWithText("Kanban").performClick()
        compose.waitForIdle()
        assertTrue(shows("body Git") && shows("body Kanban"))
        assertFalse(shows("body Files"))
        val gitW = 776f * first[1] / (first[1] + first[2])
        dragAt(8f + gitW + 4f)
        compose.waitForIdle()
        val second = sized!!
        assertEquals("the dropped column is untouched", first[0], second[0], 0.01f)
        val pairGrew = second[1] - first[1]
        // The pair now holds first[1] + first[2] of the sizes: the drag moves it by that share of 100 over 776.
        val most = 100f / 776f * (first[1] + first[2])
        assertTrue("the second divider moved by $pairGrew (at most $most)", pairGrew > most * 0.75f && pairGrew <= most + 0.01f)
        assertEquals("the pair's total is kept", first[1] + first[2], second[1] + second[2], 0.01f)
    }

    /** A shown panel that is closed is forgotten: the focused pane's column is the one kept, not the first (F262). */
    @Test
    @Config(qualifiers = "w700dp-h900dp")
    fun aClosedShownPanelGivesWayToTheFocusedOne() {
        val set = draw(row(files.key, git.key, kanban.key), focused = git.key)
        assertTrue(shows("body Git"))
        compose.onNodeWithText("Kanban").performClick()
        compose.waitForIdle()
        assertTrue(shows("body Kanban"))
        set(row(files.key, git.key))
        compose.waitForIdle()
        assertTrue(shows("body Git"))
        assertFalse(shows("body Files"))
    }
}
