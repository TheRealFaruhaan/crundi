package mv.obitech.crundi.ui.planning

import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.KanbanRun
import mv.obitech.crundi.api.model.KanbanTask
import mv.obitech.crundi.api.model.KanbanTodo
import mv.obitech.crundi.screens.PlanningFakes
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** UAT round 1 on the Kanban (F9, F45, F144, F145, F104): the card's one meta row, the toned run words, the List's subtask, the kept folds. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class KanbanFixTest {
    @get:Rule val compose = createComposeRule()

    @Test fun foldsAreKeptAsTheWebsJsonArray() {
        assertEquals(setOf("col:todo", "trash:subs"), kanbanFoldsRead("[\"col:todo\",\"trash:subs\"]"))
        assertEquals(emptySet<String>(), kanbanFoldsRead(null))
        assertEquals(emptySet<String>(), kanbanFoldsRead("not json"))
        assertEquals("[\"col:done\",\"col:todo\"]", kanbanFoldsWrite(setOf("col:todo", "col:done")))
        var saved: Set<String>? = null
        val ui = KanbanUi(setOf("col:done")) { saved = it }
        assertTrue(ui.isFolded("col:done"))
        ui.toggle("trash:tasks")
        assertEquals(setOf("col:done", "trash:tasks"), saved)
        ui.toggle("col:done")
        assertEquals(setOf("trash:tasks"), saved)
        // A card shown from elsewhere unfolds its column; an open one writes nothing.
        saved = null
        ui.unfold("col:todo")
        assertEquals(null, saved)
        ui.unfold("trash:tasks")
        assertEquals(emptySet<String>(), saved)
    }

    @Test fun onlyTheRunsWordsTakeItsTone() {
        val t = KanbanTask("x", "X", todos = listOf(KanbanTodo("1", "a", done = true)), run = KanbanRun("run_1", "r7", "waiting", "Review", "warn"))
        val s = kanbanListSubRich(t, 0)
        assertEquals("Subtasks 1/1 · Factory r7 waiting on you", s.text)
        val warn = s.spanStyles.single()
        assertEquals(DsColors.Warn, warn.item.color)
        assertEquals("waiting on you", s.text.substring(warn.start, warn.end))
        // A running run (no tone) is all --t2.
        assertTrue(kanbanListSubRich(t.copy(run = t.run!!.copy(status = "running", tone = "")), 0).spanStyles.isEmpty())
    }

    @Test @Config(qualifiers = "w1280dp-h800dp")
    fun addSubtaskFromTheListShowsTheBoardWithoutSavingIt() {
        val board = PlanningFakes.board
        val t1 = board.tasks.first { it.id == "t1" }
        var saved: KanbanLayout? = null
        var notice: String? = null
        compose.setContent {
            DsTheme {
                KanbanScreen(
                    Load.Ready(board), KanbanView.Board, {}, KanbanCallbacks(onNotice = { notice = it }),
                    initialPopup = KanbanPopup.TaskMenu(t1), layout = KanbanLayout.List, onLayout = { saved = it },
                )
            }
        }
        compose.onNodeWithTag("kanban-list").assertExists()
        compose.onNodeWithText("Add subtask").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("kanban-board").assertExists()
        assertEquals("the List stays the saved layout", null, saved)
        assertEquals("Showing the board to add a subtask", notice)
    }

    @Test @Config(qualifiers = "w390dp-h844dp")
    fun aLongRunLineKeepsTheCardsMoreOnItsRow() {
        val t = KanbanTask(
            "t1", "Fix login redirect", "", "in_progress", listOf(KanbanTodo("d1", "Reproduce", true), KanbanTodo("d2", "Test")),
            run = KanbanRun("run_u2", "r12", "waiting", "Waiting on you: approve the plan for the next round of fixes on every client", "warn"),
        )
        val board = PlanningFakes.board.copy(tasks = listOf(t))
        val c = KanbanCtx(board, KanbanMedia(), KanbanUi(), KanbanCallbacks(), null, {}, true, true) {}
        compose.setContent { DsTheme { androidx.compose.foundation.layout.Box(Modifier.width(358.dp)) { KanbanCard(t, c) } } }
        val run = compose.onNodeWithTag("kanban-run", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val more = compose.onAllNodesWithContentDescription("Task actions")[0].getUnclippedBoundsInRoot()
        val meta = compose.onNodeWithTag("kanban-meta", useUnmergedTree = true).getUnclippedBoundsInRoot()
        assertTrue("the run and \"…\" share one line", more.top < run.bottom && run.top < more.bottom)
        assertTrue("the run gives way before \"…\"", run.right <= more.left)
        assertTrue("\"…\" ends the row", meta.right - more.right < 1.dp)
    }
}
