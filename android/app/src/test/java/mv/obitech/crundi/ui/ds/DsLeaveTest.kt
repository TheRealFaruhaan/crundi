package mv.obitech.crundi.ui.ds

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.planning.KanbanTaskForm
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * A form asks before it closes (ruling 34, the web's CrundiDS.form): three fields changed, or any in a form of five
 * or more, ask "Leave this page?"; a form of two just closes; while the server is answering nothing changes.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w1280dp-h800dp")
class DsLeaveTest {
    @get:Rule val compose = createComposeRule()

    @Test fun theRule() {
        assertTrue("3 of 4 changed", DsLeave(4, 3).asks)
        assertTrue("1 of 5 changed", DsLeave(5, 1).asks)
        assertFalse("2 of 2 changed", DsLeave(2, 2).asks)
        assertFalse("2 of 4 changed", DsLeave(4, 2).asks)
        assertFalse("nothing changed", DsLeave(6, 0).asks)
        assertFalse("the server is answering", DsLeave(5, 5, busy = true).asks)
        assertEquals(DsLeave(3, 2), DsLeave.of(false, "a" to "a", "b" to "B", false to true))
        assertEquals("the one question", "Leave this page?", DsLeaveAsk.title)
    }

    /** A form whose fields are its own: Cancel with three of four changed asks; Stay keeps it, Leave closes it. */
    private fun form(fields: Int, changed: Int, busy: Boolean = false, phone: Boolean = false, closed: () -> Unit) = compose.setContent {
        DsTheme {
            DsDialog({ if (!busy) closed() }, "A form", phone = phone, closeButton = false) {
                DsFormLeave(DsLeave(fields, changed, busy))
                val cancel = dsFormCancel { if (!busy) closed() }
                DsButton("Cancel", cancel)
            }
        }
    }

    @Test fun threeOfFourChangedAsks() {
        var closed = 0
        form(4, 3) { closed++ }
        compose.onNodeWithText("Cancel").performClick()
        compose.onNodeWithText("Leave this page?").assertIsDisplayed()
        compose.onNodeWithText("What you changed here is not saved.").assertIsDisplayed()
        compose.onNodeWithText("Stay").performClick()
        compose.runOnIdle { assertEquals("Stay keeps it", 0, closed) }
        compose.onNodeWithText("Cancel").performClick()
        compose.onNodeWithText("Leave").performClick()
        compose.runOnIdle { assertEquals("Leave closes it", 1, closed) }
    }

    @Test fun oneOfFiveChangedAsksInTheSheetToo() {
        var closed = 0
        form(5, 1, phone = true) { closed++ }
        compose.onNodeWithText("Cancel").performClick()
        compose.onNodeWithText("Leave this page?").assertIsDisplayed()
        compose.runOnIdle { assertEquals(0, closed) }
    }

    @Test fun twoOfTwoJustCloses() {
        var closed = 0
        form(2, 2) { closed++ }
        compose.onNodeWithText("Cancel").performClick()
        compose.runOnIdle { assertEquals(1, closed) }
        compose.onNodeWithText("Leave this page?").assertDoesNotExist()
    }

    @Test fun whileTheServerAnswersNothingCloses() {
        var closed = 0
        form(5, 5, busy = true) { closed++ }
        compose.onNodeWithText("Cancel").performClick()
        compose.runOnIdle { assertEquals(0, closed) }
        compose.onNodeWithText("Leave this page?").assertDoesNotExist()
    }

    /** The dialog's own parameter, for a form whose state is its caller's. */
    @Test fun theDialogsOwnLeave() {
        var closed = 0
        compose.setContent {
            DsTheme {
                var t by remember { mutableStateOf("") }
                DsDialog({ closed++ }, "A form", closeButton = false, leave = DsLeave.of(false, "" to t, "" to "", "" to "", "" to "", "" to "")) {
                    DsTextField(t, { t = it })
                    DsButton("Cancel", dsFormCancel { closed++ })
                }
            }
        }
        compose.onNodeWithText("Cancel").performClick()
        compose.runOnIdle { assertEquals("nothing changed: it closes", 1, closed) }
        compose.onNode(hasSetTextAction()).performTextReplacement("x")
        compose.onNodeWithText("Cancel").performClick()
        compose.onNodeWithText("Leave this page?").assertIsDisplayed()
        compose.runOnIdle { assertEquals(1, closed) }
    }

    /** Kanban's task form (Title, Column, Description): all three changed asks, two do not. */
    @Test fun kanbansTaskForm() {
        var closed = 0
        compose.setContent {
            DsTheme {
                DsDialog({ closed++ }, "Edit task", closeButton = false) {
                    KanbanTaskForm(listOf("todo", "done"), "todo", "Old", "Words", confirm = "Save", onCancel = { closed++ }) { _, _, _ -> }
                }
            }
        }
        val boxes = compose.onAllNodes(hasSetTextAction())
        boxes[0].performTextReplacement("New")
        boxes[1].performTextReplacement("Other words")
        compose.onNodeWithText("Cancel").performClick()
        compose.runOnIdle { assertEquals("two of three: it closes", 1, closed) }
    }

    @Test fun kanbansTaskFormAllThreeChangedAsks() {
        var closed = 0
        compose.setContent {
            DsTheme {
                DsDialog({ closed++ }, "Edit task", closeButton = false) {
                    KanbanTaskForm(listOf("todo", "done"), "todo", "Old", "Words", confirm = "Save", onCancel = { closed++ }) { _, _, _ -> }
                }
            }
        }
        val boxes = compose.onAllNodes(hasSetTextAction())
        boxes[0].performTextReplacement("New")
        boxes[1].performTextReplacement("Other words")
        compose.onNodeWithText("To do").performClick()
        compose.onNodeWithText("Done").performClick()
        compose.onNodeWithText("Cancel").performClick()
        compose.onNodeWithText("Leave this page?").assertIsDisplayed()
        compose.runOnIdle { assertEquals(0, closed) }
    }
}
