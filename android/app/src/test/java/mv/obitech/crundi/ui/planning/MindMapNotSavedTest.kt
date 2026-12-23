package mv.obitech.crundi.ui.planning

import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.withKeyDown
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.MindMap
import mv.obitech.crundi.api.model.MindNode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F69: words the server refused stay on the map marked "Not saved" (docs/design-system.md, "Not saved"); pressing the
 * mark tries again; the editor never opens again by itself, so an idea being typed when the refusal comes keeps its
 * box and its words. A refused new idea stays where it was typed.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w1280dp-h800dp")
class MindMapNotSavedTest {
    @get:Rule val compose = createComposeRule()

    private val map = MindMap(listOf(MindNode("r1", "Root"), MindNode("i1", "Old words", parentId = "r1")))

    @Test fun aRefusedEditStaysOnTheMapAndTheIdeaBeingTypedKeepsItsWords() {
        val saves = mutableListOf<Pair<String, (String?) -> Unit>>()
        val cb = MindMapCallbacks(onSave = { _, t, _, d -> saves.add(t to d) }, onAddIdea = { _, _, _, _ -> })
        compose.setContent { MindMapScreen(Load.Ready(map), cb = cb, initialSelected = "i1", phone = false) }
        // The selected idea pressed again: edited where it stands.
        compose.onNodeWithText("Old words").performClick()
        compose.waitForIdle()
        val box = compose.onNode(hasSetTextAction() and isFocused())
        box.performTextReplacement("New words")
        // Ctrl+Enter: saved, and a new idea is typed after it.
        box.performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.Enter) } }
        compose.waitForIdle()
        assertEquals(listOf("New words"), saves.map { it.first })
        compose.onNode(hasSetTextAction() and isFocused()).performTextReplacement("Typing now")
        // The refusal comes while the new idea is being typed.
        compose.runOnIdle { saves[0].second("Not allowed") }
        compose.waitForIdle()
        // One box, the new idea's, with its words: the refused editor did not open again.
        compose.onNode(hasSetTextAction() and isFocused()).assertIsDisplayed()
        compose.onNodeWithText("Typing now").assertIsDisplayed()
        compose.onNodeWithText("New words").assertIsDisplayed()
        compose.onNodeWithContentDescription("Not saved: Not allowed. Press to try again").assertIsDisplayed().performClick()
        compose.waitForIdle()
        assertEquals(listOf("New words", "New words"), saves.map { it.first })
        compose.runOnIdle { saves[1].second(null) }
        compose.waitForIdle()
        assertTrue(compose.onAllNodes(androidx.compose.ui.test.hasContentDescription("Not saved", substring = true)).fetchSemanticsNodes().isEmpty())
    }

    @Test fun aRefusedNewIdeaStaysWhereItWasTypedAndGoesWhenPressed() {
        val adds = mutableListOf<Pair<String, (String?) -> Unit>>()
        val cb = MindMapCallbacks(onAddIdea = { t, _, _, d -> adds.add(t to d) })
        compose.setContent { MindMapScreen(Load.Ready(map), cb = cb, initialSelected = "i1", initialDraft = MindDraft("r1", "i1"), phone = false) }
        val box = compose.onNode(hasSetTextAction() and isFocused())
        box.performTextReplacement("Fresh idea")
        box.performKeyInput { pressKey(Key.Enter) }
        compose.waitForIdle()
        assertEquals(listOf("Fresh idea"), adds.map { it.first })
        compose.runOnIdle { adds[0].second(null) }
        compose.waitForIdle()
        compose.onNodeWithText("Fresh idea").assertIsDisplayed()
        compose.onNodeWithContentDescription("Not saved. Press to try again").assertIsDisplayed().performClick()
        compose.waitForIdle()
        assertEquals(listOf("Fresh idea", "Fresh idea"), adds.map { it.first })
        compose.runOnIdle { adds[1].second("n9") }
        compose.waitForIdle()
        compose.onNodeWithText("Fresh idea").assertIsDisplayed()
        assertTrue(compose.onAllNodes(androidx.compose.ui.test.hasContentDescription("Not saved", substring = true)).fetchSemanticsNodes().isEmpty())
    }

    /** F84: leaving the tab and coming back: refused words and refused new ideas are on the map, marked, and go when pressed. */
    @Test fun whatWasRefusedIsThereAfterLeavingTheTabAndComingBack() {
        val saves = mutableListOf<Pair<String, (String?) -> Unit>>()
        val adds = mutableListOf<Pair<String, (String?) -> Unit>>()
        val cb = MindMapCallbacks(onSave = { _, t, _, d -> saves.add(t to d) }, onAddIdea = { t, _, _, d -> adds.add(t to d) })
        val kept = MindKepts.of(cb)
        var here by androidx.compose.runtime.mutableStateOf(true)
        compose.setContent { if (here) MindMapScreen(Load.Ready(map), cb = cb, initialSelected = "i1", phone = false, kept = MindKepts.of(cb)) }
        compose.onNodeWithText("Old words").performClick()
        compose.waitForIdle()
        val box = compose.onNode(hasSetTextAction() and isFocused())
        box.performTextReplacement("New words")
        box.performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.Enter) } }
        compose.waitForIdle()
        val next = compose.onNode(hasSetTextAction() and isFocused())
        next.performTextReplacement("Fresh idea")
        next.performKeyInput { pressKey(Key.Enter) }
        compose.waitForIdle()
        // One refused before leaving, one after.
        compose.runOnIdle { saves[0].second("Not allowed") }
        compose.runOnIdle { here = false }
        compose.waitForIdle()
        compose.runOnIdle { adds[0].second(null) }
        compose.runOnIdle { here = true }
        compose.waitForIdle()
        compose.onNodeWithText("New words").assertIsDisplayed()
        compose.onNodeWithText("Fresh idea").assertIsDisplayed()
        compose.onNodeWithContentDescription("Not saved: Not allowed. Press to try again").assertIsDisplayed().performClick()
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Not saved. Press to try again").assertIsDisplayed().performClick()
        compose.waitForIdle()
        assertEquals(listOf("New words", "New words"), saves.map { it.first })
        assertEquals(listOf("Fresh idea", "Fresh idea"), adds.map { it.first })
        compose.runOnIdle { saves[1].second(null); adds[1].second("n9") }
        compose.waitForIdle()
        assertTrue(kept.unsaved.isEmpty())
        // Opened again, the map is read anew: an idea the server has is the server's.
        compose.runOnIdle { here = false }
        compose.waitForIdle()
        compose.runOnIdle { here = true }
        compose.waitForIdle()
        assertTrue(kept.pending.isEmpty())
    }

    /** F90: a collaborator's idea always has their project: Link / scope for that alone, Unlink for a card. */
    @Test fun aCollaboratorUnlinksOnlyACard() {
        val n = MindNode("p1", "Mine", project = "crundi")
        val m = MindMap(listOf(n))
        var confined by androidx.compose.runtime.mutableStateOf(true)
        compose.setContent { mv.obitech.crundi.ui.theme.DsTheme { IdeaDetails(MindDetailsCtx(m, MindMapCallbacks(confined = { confined }), emptyList(), emptyList(), mutableListOf(), {}, {}, {}), n, phone = false) } }
        compose.onNodeWithText("Link / scope").assertExists()
        compose.onNodeWithText("Unlink").assertDoesNotExist()
        compose.runOnIdle { confined = false }
        compose.waitForIdle()
        compose.onNodeWithText("Unlink").assertExists()
    }
}
