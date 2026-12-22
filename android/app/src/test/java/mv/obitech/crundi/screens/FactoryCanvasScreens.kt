package mv.obitech.crundi.screens

import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.FactoryValidation
import mv.obitech.crundi.api.model.RunToken
import mv.obitech.crundi.api.model.RunView
import mv.obitech.crundi.api.model.ViewDepartment
import mv.obitech.crundi.ui.planning.FactoryGraph
import mv.obitech.crundi.ui.planning.FactoryGraphFixtures
import mv.obitech.crundi.ui.planning.FrameFolds
import mv.obitech.crundi.ui.planning.GraphEdit
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The factory canvas on the design system (the build spec's 3.3.3, 3.4.2,
 * 3.4.3), at a phone's 390 dp and a tablet's 1280 dp: the editor's drawing
 * (the Director's frame, department frames with returns inside them, a
 * manager's Finish leading on, labels on the lines, the legend and the zoom
 * strip), a closed department, an error beside its step, and the live run
 * (state dots, rounds on the branches, the unread return, Out now).
 */
class FactoryCanvasScreens : ScreenshotTest() {
    private val onward = FactoryGraphFixtures.twoDepartments
    private val run = FactoryGraphFixtures.run

    /** A tablet opens on the overview; a phone at 100% on the chosen step (else the start), as the app does. */
    private fun editor(name: String, selected: String? = "lead", closed: Set<String> = emptySet(), issues: Map<String, String> = emptyMap(), edge: String? = null, overview: Boolean = true) = shoot(name) {
        FactoryGraph(onward, null, selected, {}, edit = GraphEdit(selectedEdge = edge, issues = issues), overview = overview, folds = FrameFolds.of(closed))
    }

    /** [view]: the server's own lines on the run, as a server of this version sends them; without, an older server's run. */
    private fun live(name: String, closed: Set<String> = emptySet(), overview: Boolean = true, view: RunView? = null) = shoot(name) {
        FactoryGraph(run.snapshot!!, run.copy(view = view), null, {}, live = true, overview = overview, folds = FrameFolds.of(closed), since = FactoryGraphFixtures.since(FixedClock.NOW))
    }

    private val issue = mapOf("mt" to "Mobile tester has no persona. Write what they do before the run starts.")

    /**
     * A factory of the web's convert test as the server's Tidy lays it out (factory-canvas.json, the cases the canvas test
     * holds to the web's numbers), with its validation, and the case's departments closed: "every department closed" is
     * the factory closed after Tidy (Tidy lays out the open sizes, whatever is closed).
     */
    private fun case(name: String): Triple<Factory, Set<String>, FactoryValidation> {
        val data = FakeApi.json("factory-canvas")
        val c = data["cases"]!!.jsonArray.map { it.jsonObject }.first { it["name"]!!.jsonPrimitive.content == name }
        val key = c["factory"]!!.jsonPrimitive.content
        return Triple(
            CrundiJson.decodeFromJsonElement<Factory>(data["factories"]!!.jsonObject[key]!!),
            c["closed"]!!.jsonArray.map { it.jsonPrimitive.content }.toSet(),
            CrundiJson.decodeFromJsonElement<FactoryValidation>(data["validations"]!!.jsonObject[key]!!),
        )
    }
    private fun tidy(name: String, case: String) = shoot(name) {
        val (f, closed, v) = case(case)
        FactoryGraph(f, null, null, {}, edit = GraphEdit(validation = v), overview = true, folds = FrameFolds.of(closed))
    }

    // After Tidy, as the web draws the same factories (F23, F38, F217, F220): open, and every department closed after it.
    @Test @Config(qualifiers = TABLET) fun mockupTidy() = tidy("factories-canvas-mockup-tidy-1280", "the mockup's factory")
    @Test @Config(qualifiers = PHONE) fun mockupTidyPhone() = tidy("factories-canvas-mockup-tidy-390", "the mockup's factory")
    @Test @Config(qualifiers = TABLET) fun mockupClosed() = tidy("factories-canvas-mockup-closed-1280", "the mockup's factory, every department closed")
    @Test @Config(qualifiers = PHONE) fun mockupClosedPhone() = tidy("factories-canvas-mockup-closed-390", "the mockup's factory, every department closed")
    @Test @Config(qualifiers = TABLET) fun bigTidy() = tidy("factories-canvas-big-tidy-1280", "the big factory")
    @Test @Config(qualifiers = PHONE) fun bigTidyPhone() = tidy("factories-canvas-big-tidy-390", "the big factory")
    @Test @Config(qualifiers = TABLET) fun bigClosed() = tidy("factories-canvas-big-closed-1280", "the big factory, every department closed")
    @Test @Config(qualifiers = PHONE) fun bigClosedPhone() = tidy("factories-canvas-big-closed-390", "the big factory, every department closed")
    @Test @Config(qualifiers = TABLET) fun onwardTidy() = tidy("factories-canvas-onward-tidy-1280", "Finish onward")
    @Test @Config(qualifiers = PHONE) fun onwardTidyPhone() = tidy("factories-canvas-onward-tidy-390", "Finish onward")
    @Test @Config(qualifiers = TABLET) fun onwardClosed() = tidy("factories-canvas-onward-closed-1280", "Finish onward, every department closed")
    @Test @Config(qualifiers = PHONE) fun onwardClosedPhone() = tidy("factories-canvas-onward-closed-390", "Finish onward, every department closed")

    // This run's own factory (F220): UAT's Finish clear of the Director's node and of UAT's toggle, open and closed;
    // three levels with Mobile closed alone, its Finish clear of the Director.
    @Test @Config(qualifiers = TABLET) fun crundiTidy() = tidy("factories-canvas-crundi-tidy-1280", "crundi-redesign")
    @Test @Config(qualifiers = PHONE) fun crundiTidyPhone() = tidy("factories-canvas-crundi-tidy-390", "crundi-redesign")
    @Test @Config(qualifiers = TABLET) fun crundiClosed() = tidy("factories-canvas-crundi-closed-1280", "crundi-redesign, every department closed")
    @Test @Config(qualifiers = TABLET) fun threeMobileClosed() = tidy("factories-canvas-three-mobile-closed-1280", "three levels, lead closed alone")

    /** A dry run's holders (F247): the big factory with a holder on every step, each saying it in its dot and sub line; closed, each closed box too. */
    private fun marks(name: String, closed: Boolean = false) = shoot(name) {
        val (f, _, v) = case("the big factory, a dry run's holder on every step")
        val c = FakeApi.json("factory-canvas")["cases"]!!.jsonArray.map { it.jsonObject }.first { it["tokens"] != null }
        val tokens = c["tokens"]!!.jsonArray.mapIndexed { i, t -> RunToken("t$i", nodeId = t.jsonObject["nodeId"]!!.jsonPrimitive.content, status = t.jsonObject["status"]!!.jsonPrimitive.content) }
        val folds = if (closed) FrameFolds.of(mv.obitech.crundi.ui.planning.FactoryEdit.departments(f).keys) else FrameFolds.of(emptySet())
        FactoryGraph(f, FactoryRun("dry", status = "running", tokens = tokens, snapshot = f), null, {}, edit = GraphEdit(validation = v), overview = true, holders = true, folds = folds)
    }
    @Test @Config(qualifiers = TABLET) fun dryRunMarks() = marks("factories-canvas-dryrun-marks-1280")
    @Test @Config(qualifiers = PHONE) fun dryRunMarksPhone() = marks("factories-canvas-dryrun-marks-390")
    @Test @Config(qualifiers = TABLET) fun dryRunMarksClosed() = marks("factories-canvas-dryrun-marks-closed-1280", closed = true)
    /** The Dry run on the example: the step that holds the work says it (its dot, "Working" in its sub line; F247). */
    @Test @Config(qualifiers = TABLET) fun dryRunHolders() = shoot("factories-canvas-dryrun-holders-1280") {
        FactoryGraph(onward, run, null, {}, edit = GraphEdit(), overview = true, holders = true)
    }

    @Test @Config(qualifiers = PHONE) fun editorPhone() = editor("factories-canvas-editor-390", overview = false)
    @Test @Config(qualifiers = TABLET) fun editorTablet() = editor("factories-canvas-editor-1280")
    @Test @Config(qualifiers = PHONE) fun closedPhone() = editor("factories-canvas-closed-390", selected = "lead", closed = setOf("lead"), overview = false)
    @Test @Config(qualifiers = TABLET) fun closedTablet() = editor("factories-canvas-closed-1280", selected = null, closed = setOf("lead", "wa"))
    @Test @Config(qualifiers = TABLET) fun issueTablet() = editor("factories-canvas-issue-1280", selected = "mt", issues = issue, edge = "eMokNo")
    @Test @Config(qualifiers = PHONE) fun issuePhone() = editor("factories-canvas-issue-390", selected = "mt", issues = issue, edge = "eMokNo", overview = false)
    @Test @Config(qualifiers = PHONE) fun livePhone() = live("factories-canvas-live-390", overview = false)
    @Test @Config(qualifiers = TABLET) fun liveTablet() = live("factories-canvas-live-1280")
    @Test @Config(qualifiers = TABLET) fun liveClosedTablet() = live("factories-canvas-live-closed-1280", closed = setOf("wa"))
    @Test @Config(qualifiers = TABLET) fun liveViewTablet() = live("factories-canvas-live-view-1280", closed = setOf("lead"), view = RunView(
        line = "Mobile and Web out", departments = listOf(ViewDepartment("lead", state = "escalated", round = 2), ViewDepartment("wa", state = "waiting", round = 1)),
    ))

    internal companion object {
        const val PHONE = "w390dp-h844dp-xxhdpi"
        const val TABLET = "w1280dp-h800dp-xhdpi"
        const val PHONE360 = "w360dp-h740dp-xhdpi"
    }
}
