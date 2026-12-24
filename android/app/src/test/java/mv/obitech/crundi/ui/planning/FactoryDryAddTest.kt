package mv.obitech.crundi.ui.planning

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.serialization.json.decodeFromJsonElement
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryDetail
import mv.obitech.crundi.api.model.FactoryValidation
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** While a dry run walks the flow nothing can be added to it, neither a step nor a person; a person still opens (the web's LeftColumn). */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h1600dp")
class FactoryDryAddTest {
    @get:Rule val compose = createComposeRule()

    private val note = "Nothing can be added during a dry run. End it first."
    private val why = SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "End the dry run first")
    private fun editor() = FakeApi.json("factory-finish-onward").let { o ->
        FactoryEditorState(FactoryDetail(CrundiJson.decodeFromJsonElement<Factory>(o), FactoryValidation(), o), caps = setOf(FactoryEdit.BRANCHES, FactoryEdit.FINISH_ONWARD, FactoryDryRun.CAP)).apply { phoneEdit = true }
    }
    private fun dryRun(st: FactoryEditorState) { st.dry.step = FactoryDryRun.Step(null, null, emptyList(), emptyMap()) }

    @Test fun nothingIsAddedUntilItEnds() {
        val st = editor(); val was = st.factory
        dryRun(st)
        for (add in listOf<() -> Unit>({ st.add("join") }, { st.add("employee:") }, { st.addPerson(null) }, { st.addBranch("weblead") }, { st.addAfterFinish("weblead") }, { st.placeManager("weblead") })) {
            st.toast = null; add()
            assertEquals(was, st.factory); assertEquals("End the dry run first", st.toast)
        }
        st.dry.end(); st.toast = null
        st.add("join"); st.addPerson(null)
        assertEquals(was.nodes.size + 1, st.factory.nodes.size); assertEquals(was.roster.size + 1, st.factory.roster.size); assertNull(st.toast)
    }

    @Test fun thePhonesAddSheetIsGreyedAndAPersonStillOpens() {
        val st = editor(); val was = st.factory
        dryRun(st); st.tab = EditorTab.Add
        compose.setContent { CrundiTheme { FactoryEditorScreen(Load.Ready(st)) } }
        compose.onNodeWithText(note).assertIsDisplayed()
        for (row in listOf("Someone new", "Pick one", "Join")) compose.onNode(hasText(row) and why).assertIsNotEnabled()
        compose.runOnIdle { st.tab = EditorTab.Team }
        compose.onNodeWithText(note).assertIsDisplayed()
        compose.onNodeWithText("Add a person").performScrollTo().assertIsNotEnabled()
        compose.onAllNodes(hasText("Web lead")).onLast().performScrollTo().performClick()
        compose.runOnIdle { assertEquals("weblead", st.rosterSel); assertEquals(was, st.factory) }
        // Ended, all of it is there again.
        compose.runOnIdle { st.dry.end(); st.rosterSel = null }
        compose.onNodeWithText(note).assertDoesNotExist()
        compose.onNodeWithText("Add a person").assertIsEnabled()
    }

    @Test @Config(qualifiers = "w1280dp-h1600dp") fun theWidePaletteIsGreyed() {
        val st = editor(); dryRun(st)
        compose.setContent { CrundiTheme { FactoryEditorScreen(Load.Ready(st)) } }
        compose.onNodeWithText(note).assertIsDisplayed()
        for (row in listOf("Step", "Decision", "Branch", "Join", "Wait", "Ask me", "Note")) compose.onNode(hasText(row) and why).assertIsNotEnabled()
        compose.onNodeWithText("Add a person").assertIsNotEnabled()
    }
}
