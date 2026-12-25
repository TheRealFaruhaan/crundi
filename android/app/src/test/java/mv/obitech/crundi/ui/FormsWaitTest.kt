package mv.obitech.crundi.ui

import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.hasSetTextAction
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.MindMap
import mv.obitech.crundi.api.model.MindNode
import mv.obitech.crundi.api.model.Worker
import mv.obitech.crundi.ui.operations.AddForward
import mv.obitech.crundi.ui.operations.LabelsDialog
import mv.obitech.crundi.ui.operations.RenamePcDialog
import mv.obitech.crundi.ui.operations.PullForm
import mv.obitech.crundi.ui.planning.IdeaDetails
import mv.obitech.crundi.ui.planning.MindDetailsCtx
import mv.obitech.crundi.ui.planning.MindMapCallbacks
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F28 (UAT 7c, A7): a form stays open until the server has answered; refused, it keeps every word and says why
 * (ruling 34). Docker's Add forward, a PC's labels, an idea's editor.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w1280dp-h800dp")
class FormsWaitTest {
    @get:Rule val compose = createComposeRule()

    @Test fun dockersAddForwardKeepsItsWordsWhenRefused() {
        var done: ((String?) -> Unit)? = null
        var closed = false
        compose.setContent { DsTheme { AddForward("crundi.example.com", true, 3000, null, onDismiss = { closed = true }) { _, _, d -> done = d } } }
        compose.onAllNodes(hasSetTextAction())[1].performTextReplacement("shop")
        compose.onNodeWithText("Add").performClick()
        compose.waitForIdle()
        assertTrue("asked the server", done != null)
        compose.runOnIdle { done!!("That name is taken") }
        compose.onNodeWithText("That name is taken").assertIsDisplayed()
        compose.onNodeWithText("shop").assertIsDisplayed()
        assertTrue(!closed)
    }

    @Test fun aPcsLabelsStayWhenRefused() {
        var done: ((String?) -> Unit)? = null
        var closed = false
        compose.setContent { DsTheme { LabelsDialog(Worker(id = "pc", name = "Desk"), { _, d -> done = d }) { closed = true } } }
        compose.onAllNodes(hasSetTextAction())[0].performTextReplacement("gpu, quiet")
        compose.onNodeWithText("Save").performClick()
        compose.waitForIdle()
        compose.runOnIdle { done!!("The server refused it") }
        compose.onNodeWithText("The server refused it").assertIsDisplayed()
        compose.onNodeWithText("gpu, quiet").assertIsDisplayed()
        assertTrue(!closed)
    }

    @Test fun anIdeasEditorStaysOpenWithTheWordsWhenRefused() {
        val n = MindNode("i1", "Old words")
        var done: ((String?) -> Unit)? = null
        val cb = MindMapCallbacks(onSave = { _, _, _, d -> done = d })
        compose.setContent {
            DsTheme {
                val collapsed = remember { mutableStateListOf<String>() }
                IdeaDetails(MindDetailsCtx(MindMap(listOf(n)), cb, emptyList(), emptyList(), collapsed, {}, {}, {}), n, initialEditing = true)
            }
        }
        compose.onAllNodes(hasSetTextAction())[0].performTextReplacement("New words")
        compose.onNodeWithText("Save").performClick()
        compose.runOnIdle { done!!("Not allowed") }
        compose.onNodeWithText("Not allowed").assertIsDisplayed()
        compose.onNodeWithText("New words").assertIsDisplayed()
        assertEquals(1, compose.onAllNodesWithText("Save").fetchSemanticsNodes().size)
    }

    @Test fun dockersPullFormKeepsTheImageWhenRefused() {
        var done: ((String?) -> Unit)? = null
        var closed = false
        compose.setContent { DsTheme { PullForm({ _, d -> done = d }) { closed = true } } }
        compose.onAllNodes(hasSetTextAction())[0].performTextReplacement("nginx:nope")
        compose.onNodeWithText("Pull").performClick()
        compose.waitForIdle()
        assertTrue("asked the server", done != null)
        compose.runOnIdle { done!!("No such image") }
        compose.onNodeWithText("No such image").assertIsDisplayed()
        compose.onNodeWithText("nginx:nope").assertIsDisplayed()
        assertTrue(!closed)
        // Started: it closes.
        compose.onNodeWithText("Pull").performClick()
        compose.runOnIdle { done!!(null) }
        compose.runOnIdle { assertTrue(closed) }
    }

    @Test fun aPcsNewNameStaysWhenRefused() {
        var done: ((String?) -> Unit)? = null
        var closed = false
        compose.setContent { DsTheme { RenamePcDialog(Worker(id = "pc", name = "Desk"), { _, d -> done = d }) { closed = true } } }
        compose.onAllNodes(hasSetTextAction())[0].performTextReplacement("Studio")
        compose.onNodeWithText("Rename").performClick()
        compose.waitForIdle()
        assertTrue("asked the server", done != null)
        compose.runOnIdle { done!!("That name is taken") }
        compose.onNodeWithText("That name is taken").assertIsDisplayed()
        compose.onNodeWithText("Studio").assertIsDisplayed()
        assertTrue(!closed)
    }
}
