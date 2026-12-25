package mv.obitech.crundi.ui.planning

import androidx.compose.runtime.Composable
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.KanbanRun
import mv.obitech.crundi.screens.PlanningFakes
import mv.obitech.crundi.screens.RunJournalFakes
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * On a phone, 360 and 390 wide, no Kanban or Factory list or panel moves sideways (DIRECTOR-DECISIONS 26, O-1): none
 * of them has a sideways scroller, and nothing in them reaches past the screen's right edge. Long titles and lines
 * are the fakes' and longer. Also the run page's one Live | Detail on an older server (F214).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
class PhoneWidthTest {
    @get:Rule val compose = createComposeRule()

    private val long = "A long title that does not fit on one line of a phone, with averyveryverylongunbrokenwordthatcannotwrapanywhere_at_all_2026"
    private val board = PlanningFakes.board.let { b -> b.copy(tasks = b.tasks.mapIndexed { i, t -> t.copy(title = if (i % 2 == 0) long else t.title, run = KanbanRun("run_$i", "r$i", "running", long, "warn")) }) }
    private val runs = PlanningFakes.runs.map { it.copy(short = "r7", cr = mv.obitech.crundi.api.model.RunCr(long)) }
    private val data = FactoriesData(Load.Ready(PlanningFakes.summaries.map { it.copy(name = long, stepCount = 8) }), PlanningFakes.templates, Load.Ready(runs), Load.Ready(PlanningFakes.triggers.map { it.copy(name = long) }), Load.Ready(PlanningFakes.cleanup))

    private val path = "app/vendor/averylongfoldername/anotherverylongfoldername/crundi-factory-bench-with-a-very-long-file-name.js:754-760"
    private val longRun = RunJournalFakes.run.copy(
        findings = listOf(mv.obitech.crundi.api.model.RunFinding("F1", long, path, true, "open", "Tester")),
        loops = listOf(mv.obitech.crundi.api.model.RunLoop("e1", "The mobile implementation manager", "The mobile design and accessibility reviewer", 3, 1)),
    )

    private fun check(screens: Map<String, @Composable () -> Unit>) {
        val at = androidx.compose.runtime.mutableStateOf<(@Composable () -> Unit)?>(null)
        compose.setContent { CrundiTheme { at.value?.let { androidx.compose.runtime.key(it) { it() } } } }
        val bad = mutableListOf<String>()
        for ((name, screen) in screens) {
            at.value = screen
            compose.waitForIdle()
            // A sheet or a dialog is a root of its own.
            for (root in compose.onAllNodes(isRoot()).fetchSemanticsNodes()) visit(name, root, root, bad)
        }
        assertEquals(emptyList<String>(), bad)
    }

    private fun visit(name: String, root: SemanticsNode, n: SemanticsNode, bad: MutableList<String>) {
        // The canvas is a map: it pans, and its cards may lie outside the view.
        if (n.config.getOrNull(SemanticsProperties.TestTag) == "fac-live-canvas") return
        val words = n.config.getOrNull(SemanticsProperties.TestTag) ?: n.config.getOrNull(SemanticsProperties.Text)?.joinToString()?.take(40) ?: "a box"
        n.config.getOrNull(SemanticsProperties.HorizontalScrollAxisRange)?.let { if (it.maxValue() > 0f) bad += "$name: $words scrolls sideways by ${it.maxValue()}" }
        val right = n.positionInRoot.x + n.size.width
        if (right > root.size.width + 1f) bad += "$name: $words reaches ${right - root.size.width} past the edge"
        n.children.forEach { visit(name, root, it, bad) }
    }

    private val lists: Map<String, @Composable () -> Unit> = buildMap {
        for (l in KanbanLayout.entries) for (v in KanbanView.entries) put("Kanban $l $v") { KanbanScreen(Load.Ready(board), v, {}, layout = l) }
        for (t in FactoriesTab.entries) put("Factories $t") { FactoriesScreen(data, t, {}, "crundi") }
        put("Factory panel, nothing running") { FactoryPanelScreen(runs, data.triggers) }
        put("Run, Live") { FactoryRunScreen(Load.Ready(PlanningFakes.runLive.copy(factoryName = long, short = "r7")), chat = {}) }
        put("Run, Live, a long finding") { FactoryRunScreen(Load.Ready(longRun.copy(view = null)), runView = false, chat = {}) }
        put("Run, Detail, a long finding and loop") { FactoryRunScreen(Load.Ready(longRun), initialMode = RunMode.Detail, chat = {}) }
        put("Bench, a long finding") { FactoryLiveScreen(Load.Ready(longRun.copy(view = longRun.view ?: mv.obitech.crundi.api.model.RunView())), bench = FactoryBench(BenchView.Tree)) }
        put("Run, Detail") { FactoryRunScreen(Load.Ready(RunJournalFakes.run.copy(factoryName = long)), initialMode = RunMode.Detail, events = RunJournalFakes.events, chat = {}) }
    }

    @Test fun nothingMovesSidewaysAt390() = check(lists)

    @Config(qualifiers = "w360dp-h740dp")
    @Test fun nothingMovesSidewaysAt360() = check(lists)

    /** F216: a finding, its path and a loop's name are read whole in Detail: they take the lines they need. */
    @Config(qualifiers = "w360dp-h2400dp")
    @Test fun aFindingAndALoopAreReadWhole() {
        compose.setContent { CrundiTheme { FactoryRunScreen(Load.Ready(longRun), initialMode = RunMode.Detail, chat = {}) } }
        readWhole(path)
        readWhole("The mobile implementation manager to The mobile design and accessibility reviewer")
    }

    /** The same finding at the foot of the bench's tree, its section opened. */
    @Config(qualifiers = "w360dp-h2400dp")
    @Test fun theBenchsFindingIsReadWhole() {
        compose.setContent { CrundiTheme { FactoryLiveScreen(Load.Ready(longRun.copy(view = longRun.view ?: mv.obitech.crundi.api.model.RunView())), bench = FactoryBench(BenchView.Tree)) } }
        compose.onNodeWithText("Review findings").performClick()
        compose.waitForIdle()
        readWhole(path)
        val bad = mutableListOf<String>()
        for (root in compose.onAllNodes(isRoot()).fetchSemanticsNodes()) visit("Bench", root, root, bad)
        assertEquals(emptyList<String>(), bad)
    }

    /** The words are all there, on as many lines as they take. */
    private fun readWhole(words: String) {
        val n = compose.onNode(androidx.compose.ui.test.hasText(words, substring = true)).fetchSemanticsNode()
        val out = mutableListOf<androidx.compose.ui.text.TextLayoutResult>()
        n.config[androidx.compose.ui.semantics.SemanticsActions.GetTextLayoutResult].action!!(out)
        assertTrue(words, out.single().lineCount > 1)
        assertFalse(words, out.single().hasVisualOverflow)
    }

    @Test fun anOlderServersRunPageHasOneLiveAndDetail() {
        compose.setContent { CrundiTheme { FactoryRunScreen(Load.Ready(PlanningFakes.runLive.copy(view = null)), runView = false, chat = {}) } }
        assertEquals(1, compose.onAllNodesWithText("Live").fetchSemanticsNodes().size)
        assertEquals(1, compose.onAllNodesWithText("Detail").fetchSemanticsNodes().size)
    }
}
