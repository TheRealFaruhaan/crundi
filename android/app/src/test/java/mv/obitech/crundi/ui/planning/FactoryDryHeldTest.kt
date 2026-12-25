package mv.obitech.crundi.ui.planning

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.filter
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryDetail
import mv.obitech.crundi.api.model.FactoryValidation
import mv.obitech.crundi.api.model.Position
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.nav.Navigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** While a dry run walks the flow nothing of it changes, by any way: what is there still opens and reads, and what was typed before stays. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h2400dp")
class FactoryDryHeldTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val note = "Nothing can be changed during a dry run. End it first."
    private val why = "End the dry run first"
    private fun editor(set: FactoryEditorState.() -> Unit = {}) = FakeApi.json("factory-finish-onward").let { o ->
        FactoryEditorState(FactoryDetail(CrundiJson.decodeFromJsonElement<Factory>(o), FactoryValidation(), o), caps = setOf(FactoryEdit.BRANCHES, FactoryEdit.FINISH_ONWARD, FactoryEdit.AUTOCOMPACT, FactoryDryRun.CAP)).apply { phoneEdit = true; set() }
    }
    private fun dryRun(st: FactoryEditorState) { st.dry.step = FactoryDryRun.Step(null, null, emptyList(), emptyMap()) }
    private fun show(st: FactoryEditorState) = compose.setContent { CrundiTheme { FactoryEditorScreen(Load.Ready(st)) } }
    private fun boxes() = compose.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().size

    @Test fun noWayOfChangingItWorks() {
        val st = editor()
        st.mutate { it.copy(name = "One") }; st.mutate { it.copy(name = "Two") }; st.undo()
        val was = st.factory; val rev = st.rev
        assertTrue(st.canUndo && st.canRedo)
        dryRun(st)
        assertFalse(st.canUndo || st.canRedo)
        val ways = mapOf<String, () -> Unit>(
            "a field" to { st.mutate("name") { it.copy(name = "Three") } },
            "a step moved" to { st.mutate { FactoryEdit.moveNode(it, "weblead", Position(5.0, 5.0)) } },
            "undo" to { st.undo() }, "redo" to { st.redo() },
            "connecting" to { st.startConnect("weblead") },
            "a connection begun before" to { st.connect = "weblead" to "finish"; st.tapNode("dir") },
            "a step deleted" to { st.selection = EditSel.Node("dOk"); st.deleteSelected() },
            "a connection deleted" to { st.selection = EditSel.Edge(was.edges.first().id); st.deleteSelected() },
            "a person removed" to { st.askRemove("designer") },
        )
        for ((what, change) in ways) {
            st.toast = null; change()
            assertEquals(what, was, st.factory); assertEquals(what, why, st.toast); assertNull(what, st.connect); assertNull(what, st.removing)
        }
        assertEquals("nothing to save came of it", rev, st.rev)
        // Ended, each works again.
        st.dry.end()
        st.redo(); assertEquals("Two", st.factory.name)
        st.undo(); assertEquals(was, st.factory)
        st.startConnect("weblead"); assertEquals("weblead", st.connect?.first)
    }

    @Test fun aPersonOpensAndReadsButTakesNothing() {
        val st = editor { selectPerson("weblead") }
        dryRun(st); show(st)
        compose.onNodeWithText(note).assertIsDisplayed()
        // The words are whole, to read; no box takes any.
        compose.onAllNodes(hasText("Web lead") and SemanticsMatcher.keyIsDefined(SemanticsProperties.EditableText)).onFirst().assertExists()
        assertEquals(0, boxes())
        for (part in listOf("Employee", "Keep", "Fresh")) compose.onNodeWithText(part).assertIsNotEnabled()
        for (field in listOf("Model and effort", "Auto-compact")) compose.onNode(hasContentDescription(field, substring = true) and SemanticsMatcher.keyIsDefined(SemanticsActions.OnClick)).assertIsNotEnabled()
        for (chip in listOf("Files", "Commands", "Add a branch")) compose.onNodeWithText(chip).assertIsNotEnabled()
        compose.onAllNodesWithText("Add").onLast().assertIsNotEnabled() // the first is the tab
        compose.onNodeWithContentDescription("Remove from the team").assertIsNotEnabled()
        compose.onNodeWithContentDescription("Undo").assertIsNotEnabled()
        // Looking about still works: Copy, the folded More, and the one they report to.
        compose.onNodeWithContentDescription("Copy as JSON").assertIsEnabled()
        compose.onNodeWithText("More").performScrollTo().performClick()
        compose.onNodeWithText("Pinned skills").assertExists()
        assertEquals(0, boxes())
        compose.onNode(hasContentDescription("Reports to", substring = true) and SemanticsMatcher.keyIsDefined(SemanticsActions.OnClick)).performScrollTo().assertIsEnabled().performClick()
        compose.runOnIdle { assertEquals("manager", st.rosterSel); assertFalse(st.dirty) }
        // Ended, the same panel takes changes.
        compose.runOnIdle { st.dry.end(); st.selectPerson("weblead") }
        compose.onNodeWithText(note).assertDoesNotExist()
        compose.onNodeWithContentDescription("Remove from the team").assertIsEnabled()
        compose.onNodeWithText("Fresh").performScrollTo().performClick()
        compose.runOnIdle { assertEquals("fresh", st.factory.roster.first { it.id == "weblead" }.memory) }
    }

    @Test fun aStepAConnectionAndTheSettingsAreHeldToo() {
        val st = editor { select(EditSel.Node("dOk")) }
        dryRun(st); show(st)
        fun held(what: String) {
            compose.onNodeWithText(note).assertExists(); assertEquals(what, 0, boxes())
            compose.onAllNodes(isToggleable() and SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Checkbox)).filter(SemanticsMatcher.keyNotDefined(SemanticsProperties.Disabled)).assertCountEquals(0)
        }
        held("a step"); for (i in listOf("Yes or no", "Pick one", "Pick any")) compose.onNodeWithText(i).assertIsNotEnabled()
        compose.onNodeWithContentDescription("Delete").assertIsNotEnabled()
        compose.runOnIdle { st.select(EditSel.Edge(st.factory.edges.first { it.source == "dOk" }.id)) }
        held("a connection"); compose.onNodeWithText("Lead it somewhere else").assertIsNotEnabled(); compose.onNodeWithContentDescription("Delete").assertIsNotEnabled()
        compose.runOnIdle { st.selection = null }
        held("the settings"); compose.onNodeWithText("Show me first").assertIsNotEnabled()
        // Its sections still fold.
        compose.onNodeWithText("Setup command").assertExists()
        compose.onNodeWithText("General").performScrollTo().performClick()
        compose.onNodeWithText("Setup command").assertDoesNotExist()
        compose.runOnIdle { assertFalse(st.dirty) }
    }

    @Test fun tidyIsGreyedOnThePhone() {
        val st = editor(); dryRun(st); val was = st.factory; show(st)
        compose.onNodeWithContentDescription("More").performClick()
        compose.onNodeWithText(why, useUnmergedTree = true).assertExists()
        compose.onNode(hasText("Tidy the layout")).assertIsNotEnabled()
        compose.runOnIdle { assertEquals(was, st.factory) }
    }

    @Test @Config(qualifiers = "w1280dp-h2400dp") fun theWideEditorIsHeldToo() {
        val st = editor(); dryRun(st); val was = st.factory; show(st)
        compose.onNodeWithText(note).assertIsDisplayed(); assertEquals(0, boxes())
        compose.onNodeWithContentDescription("More").performClick()
        compose.onNode(hasText("Tidy the layout")).assertIsNotEnabled()
        compose.runOnIdle { assertEquals(was, st.factory) }
    }

    /** Typed, then the dry run begun before it was saved: it is saved, still in its box, and there to go on with once ended. */
    @Test @Config(qualifiers = "w1280dp-h1600dp") fun whatWasTypedBeforeItIsKept() {
        val answer = FakeApi.json("factory-dryrun-replay")["steps"]!!.jsonArray[1].jsonObject["answer"]!!
        val factory = FakeApi.json("factory-finish-onward")
        val http = FakeTransport().on("GET /api/factories/get", """{"ok":true,"factory":$factory,"validation":{"ok":true}}""")
            .on("POST /api/factories", """{"ok":true,"factory":$factory,"validation":{"ok":true}}""")
            .on("POST /api/factories/dry-run", answer.toString())
        val shell = FakeServices.shellData.let { it.copy(capabilities = it.capabilities + FactoryDryRun.CAP) }
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(shell, http), LocalNavigator provides Navigator(rememberNavController())) { CrundiTheme { FactoryEditRoute("f1") } }
        }
        val name = CrundiJson.decodeFromJsonElement<Factory>(factory).name
        fun sees(words: String) = compose.onAllNodes(hasText(words)).fetchSemanticsNodes().isNotEmpty()
        compose.waitUntil(10_000) { sees(name) }
        compose.mainClock.autoAdvance = false
        compose.onAllNodes(hasText(name) and hasSetTextAction()).onFirst().performTextReplacement("Renamed")
        compose.mainClock.advanceTimeByFrame()
        fun click(node: () -> Unit) { node(); repeat(20) { compose.mainClock.advanceTimeByFrame() } }
        click { compose.onNodeWithContentDescription("More").performClick() }
        click { compose.onNodeWithText("Dry run").performClick() }
        click { compose.onNodeWithText("Start a dry run").performClick() }
        assertEquals("not saved yet", 0, http.requests.count { it.method == "POST" && it.path == "/api/factories" })
        compose.mainClock.autoAdvance = true
        compose.waitUntil(10_000) { sees("End the dry run") }
        compose.waitUntil(10_000) { http.requests.any { it.method == "POST" && it.path == "/api/factories" } }
        assertTrue(http.requests.last { it.method == "POST" && it.path == "/api/factories" }.json.toString().contains("\"Renamed\""))
        compose.onNodeWithContentDescription("Close").performClick()
        compose.waitUntil(10_000) { sees(note) }
        assertTrue("in its box", compose.onAllNodes(hasText("Renamed") and SemanticsMatcher.keyIsDefined(SemanticsProperties.EditableText)).fetchSemanticsNodes().isNotEmpty())
        assertEquals(0, boxes())
    }
}
