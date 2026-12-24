package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Column
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonArray
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryDetail
import mv.obitech.crundi.api.model.FactoryIssue
import mv.obitech.crundi.api.model.FactoryValidation
import mv.obitech.crundi.api.model.SkillBrief
import mv.obitech.crundi.ui.planning.EditSel
import mv.obitech.crundi.ui.planning.EditorTab
import mv.obitech.crundi.ui.planning.FactoriesData
import mv.obitech.crundi.ui.planning.FactoriesScreen
import mv.obitech.crundi.ui.planning.FactoriesTab
import mv.obitech.crundi.ui.planning.FactoryEdit
import mv.obitech.crundi.ui.planning.FactoryEditorScreen
import mv.obitech.crundi.ui.planning.FactoryEditorState
import mv.obitech.crundi.ui.planning.Load
import mv.obitech.crundi.ui.planning.NewFactoryFields
import mv.obitech.crundi.ui.planning.NewFactoryForm
import mv.obitech.crundi.ui.planning.SaveState
import mv.obitech.crundi.screens.FactoryCanvasScreens.Companion.PHONE
import mv.obitech.crundi.screens.FactoryCanvasScreens.Companion.TABLET
import mv.obitech.crundi.screens.FactoryCanvasScreens.Companion.PHONE360
import mv.obitech.crundi.ui.planning.EditorActions
import mv.obitech.crundi.ui.planning.FactoryDryRun
import mv.obitech.crundi.ui.planning.SideView
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The factory editor at phone size, as the web's phone layout of
 * tools/factory-flow: the flow, and each panel of the bottom sheet (Add,
 * a step, a connection, the factory's settings and limits, the team, a
 * person, issues), connecting, a save conflict; New factory and the
 * factory page's tappable issues.
 */
class FactoryEditorScreens : ScreenshotTest() {
    private fun detail(name: String, validation: FactoryValidation? = null): FactoryDetail {
        val o = FakeApi.json("factory-template-$name")
        val raw = o["factory"]!!.jsonObject
        return FactoryDetail(CrundiJson.decodeFromJsonElement<Factory>(raw), validation ?: CrundiJson.decodeFromJsonElement(o["validation"]!!), raw)
    }
    private val skills = listOf("crundi", "frontend-design", "run", "logo-design").map { SkillBrief(it, scope = "global") }
    /** The phone's canvas editor (Edit the flow), as these pictures were before the read view came. */
    private fun editor(name: String = "squad", validation: FactoryValidation? = null, setup: FactoryEditorState.() -> Unit = {}) =
        FactoryEditorState(detail(name, validation), skills).apply { phoneEdit = true }.apply(setup)

    private fun shot(name: String, st: FactoryEditorState) = shoot(name) { FactoryEditorScreen(Load.Ready(st)) }

    /** The design's example: the Director with a Mobile branch run by a manager (its own frame) and a Web branch. */
    private fun branched(branches: Boolean = true, setup: FactoryEditorState.() -> Unit = {}): FactoryEditorState {
        val o = FakeApi.json("factory-branched")
        val raw = o["factory"]!!.jsonObject
        return FactoryEditorState(FactoryDetail(CrundiJson.decodeFromJsonElement<Factory>(raw), CrundiJson.decodeFromJsonElement(o["validation"]!!), raw), skills, branches = branches).apply { phoneEdit = true }.apply(setup)
    }
    @Test fun branches() = shot("factories-editor-branches", branched())
    @Test fun managerNode() = shot("factories-editor-manager-node", branched { select(EditSel.Node("lead")) })
    @Test fun directorNode() = shot("factories-editor-director-node", branched { select(EditSel.Node("dir")) })
    @Test fun managerPerson() = shot("factories-editor-manager-person", branched { tab = EditorTab.Team; rosterSel = "lead" })
    @Test fun branchedTeam() = shot("factories-editor-branches-team", branched { tab = EditorTab.Team })
    @Test fun makeManager() = shot("factories-editor-make-manager", branched { select(EditSel.Node("wa")) })
    @Test fun noBranchesServer() = shot("factories-editor-branches-unsupported", branched(branches = false) { select(EditSel.Node("lead")) })

    @Test fun flow() = shot("factories-editor", editor())
    @Test fun add() = shot("factories-editor-add", editor { tab = EditorTab.Add })
    @Test fun step() = shot("factories-editor-step", editor { select(EditSel.Node("ok")) })
    @Test fun fork() = shot("factories-editor-fork", editor { select(EditSel.Node("parts")) })
    @Test fun connection() = shot("factories-editor-connection", editor { select(EditSel.Edge("e23")) })
    @Test fun settings() = shot("factories-editor-settings", editor { tab = EditorTab.Edit })
    @Test fun team() = shot("factories-editor-team", editor { tab = EditorTab.Team })
    @Test fun person() = shot("factories-editor-person", editor { tab = EditorTab.Team; rosterSel = "rev" })
    @Test fun connect() = shot("factories-editor-connect", editor { startConnect("ok", "no") })

    /** A draft: the review's No leads nowhere and the Builder has no persona. */
    private val draft = FactoryValidation(
        ok = false,
        errors = listOf(
            FactoryIssue("output-unwired", "\"Approved?\" has nowhere to go for the answer \"no\".", "Connect it to the next step.", nodeId = "ok", handle = "no"),
            FactoryIssue("decision-no-question", "A decision has no question.", "Write the question this decision asks.", nodeId = "ok"),
        ),
        warnings = listOf(FactoryIssue("roster-no-persona", "\"Developer\" has no persona.", "Describe who this employee is and how they work.", employeeId = "dev")),
    )
    @Test fun issues() = shot("factories-editor-issues", editor("pair", draft) {
        mutate { f -> f.copy(edges = f.edges.filterNot { it.source == "ok" && it.sourceHandle == "no" }) }
        savedRev = rev; save = SaveState.Saved
        tab = EditorTab.Issues
    })
    @Test fun conflict() = shot("factories-editor-conflict", editor("pair") {
        mutate { f -> FactoryEdit.updateMember(f, "dev") { it.copy(model = "sonnet") } }
        save = SaveState.Conflict
    })

    // ─── Phase 7a: the wider editor (3.3) at 1280 and the phone's read view (O1, 3.3.8) at 390 ───

    private val caps = setOf(FactoryEdit.AUTOCOMPACT, FactoryEdit.FINISH_ONWARD, FactoryEdit.BRANCHES, FactoryDryRun.CAP)
    private val runs = listOf(
        mv.obitech.crundi.api.model.FactoryRun("r7aa01", project = "crundi", factoryId = "f_finishonward", factoryName = "Web redesign", status = "running", cr = mv.obitech.crundi.api.model.RunCr("Redesign phase 7a")),
        mv.obitech.crundi.api.model.FactoryRun("r6bb02", project = "crundi", factoryId = "f_finishonward", factoryName = "Web redesign", status = "finished", cr = mv.obitech.crundi.api.model.RunCr("Redesign phase 6")),
    )
    /** The Finish onward example, laid out by Tidy, on a server with every capability of phase 7a. */
    private fun onward(capabilities: Set<String> = caps, validation: FactoryValidation = FactoryValidation(), setup: FactoryEditorState.() -> Unit = {}): FactoryEditorState {
        val o = FakeApi.json("factory-finish-onward")
        val f = mv.obitech.crundi.ui.planning.FactoryEdit.layout(CrundiJson.decodeFromJsonElement<Factory>(o)).copy(id = "f_finishonward", name = "Web redesign", version = 4)
        val answer = FakeApi.json("factory-view-definition-tree")
        return FactoryEditorState(FactoryDetail(f, validation, o, answer = answer), skills, caps = capabilities).apply { savedAt = 1797806040000L }.apply(setup)
    }
    private fun wide(name: String, st: FactoryEditorState) = shoot(name) { FactoryEditorScreen(Load.Ready(st), actions = EditorActions(runs = runs)) }

    private val panelIssue = FactoryValidation(
        ok = false,
        errors = listOf(FactoryIssue("branch-no-return", "Panels never comes back to Web lead.", "Connect its last step back to Web lead.", edgeId = "ePanels", nodeId = "paneldev")),
        warnings = listOf(FactoryIssue("roster-no-persona", "\"Web tester\" has no persona.", "Describe who this employee is and how they work.", employeeId = "webtester")),
    )

    @Test @Config(qualifiers = TABLET) fun wideManager() = wide("factories-editor-manager-1280", onward { selectPerson("weblead") })
    /** A tablet of 1024 beside the rail: the factory's name stays in the bar. */
    @Test @Config(qualifiers = "w960dp-h700dp-land") fun narrowBar() = wide("factories-editor-960", onward(validation = panelIssue))
    @Test @Config(qualifiers = TABLET) fun wideEmployee() = wide("factories-editor-employee-1280", onward(validation = panelIssue) { selectPerson("paneldev") })
    @Test @Config(qualifiers = TABLET) fun wideSettings() = wide("factories-editor-settings-1280", onward())
    @Test @Config(qualifiers = TABLET) fun wideIssues() = wide("factories-editor-issues-1280", onward(validation = panelIssue) { side = SideView.Issues })
    @Test @Config(qualifiers = TABLET) fun wideRuns() = wide("factories-editor-runs-1280", onward { side = SideView.Runs })
    @Test @Config(qualifiers = TABLET) fun wideDecision() = wide("factories-editor-decision-1280", onward { select(EditSel.Node("dOk")) })
    @Test @Config(qualifiers = TABLET) fun wideConnection() = wide("factories-editor-branch-edge-1280", onward { select(EditSel.Edge("eShell")) })
    @Test @Config(qualifiers = TABLET) fun wideFinishConnect() = wide("factories-editor-finish-connect-1280", onward { startConnect("weblead", "finish") })
    @Test @Config(qualifiers = TABLET) fun wideDryRun() = wide("factories-editor-dryrun-1280", onward { side = SideView.DryRun })
    /** The Dry run after the Director sent both branches out (the route's own answer): Web lead and the Designer hold the work. */
    private fun walking(st: FactoryEditorState) {
        val answer = FakeApi.json("factory-dryrun-replay")["steps"]!!.jsonArray[1].jsonObject
        val state = CrundiJson.parseToJsonElement("""{ "id": "dry", "status": "running", "handoffs": 1, "tokens": [
            { "id": "t0", "nodeId": "dir", "status": "idle", "employeeId": "manager" },
            { "id": "t4", "nodeId": "weblead", "status": "work", "employeeId": "weblead" },
            { "id": "t7", "nodeId": "designer", "status": "work", "employeeId": "designer" } ] }""").jsonObject
        val step = FactoryDryRun.parse(kotlinx.serialization.json.JsonObject(answer["answer"]!!.jsonObject + ("state" to state)))
        st.dry.applied(FactoryDryRun.start(), step)
        st.side = SideView.DryRun
    }
    @Test @Config(qualifiers = TABLET) fun wideDryRunWalk() = wide("factories-editor-dryrun-walk-1280", onward { walking(this) })
    /** Nothing can be added while it walks: the phone's Add and Team sheets. */
    @Test @Config(qualifiers = PHONE) fun phoneDryRunAdd() = wide("factories-editor-phone-dryrun-add-390", onward { walking(this); side = SideView.Inspect; phoneEdit = true; tab = EditorTab.Add })
    @Test @Config(qualifiers = PHONE) fun phoneDryRunTeam() = wide("factories-editor-phone-dryrun-team-390", onward { walking(this); side = SideView.Inspect; phoneEdit = true; tab = EditorTab.Team })
    /** Nor changed: a person's fields and a step's, to read. */
    @Test @Config(qualifiers = TABLET) fun wideDryRunHeld() = wide("factories-editor-dryrun-held-1280", onward { walking(this); selectPerson("weblead") })
    @Test @Config(qualifiers = PHONE) fun phoneDryRunHeld() = wide("factories-editor-phone-dryrun-held-390", onward { walking(this); select(EditSel.Node("dOk")) })
    @Test @Config(qualifiers = PHONE) fun readDryRunHeld() = wide("factories-editor-read-dryrun-held-390", onward { walking(this); side = SideView.Inspect; personSheet = "paneldev" })
    @Test @Config(qualifiers = TABLET) fun wideDryRunUnsupported() = wide("factories-editor-dryrun-unsupported-1280", onward(caps - FactoryDryRun.CAP) { side = SideView.DryRun })
    @Test @Config(qualifiers = TABLET) fun wideOlderServer() = wide("factories-editor-older-server-1280", onward(setOf(FactoryEdit.BRANCHES)) { selectPerson("weblead") })

    @Test @Config(qualifiers = PHONE) fun readView() = wide("factories-editor-read-390", onward(validation = panelIssue))
    @Test @Config(qualifiers = PHONE) fun readPerson() = wide("factories-editor-read-person-390", onward { personSheet = "weblead" })
    @Test @Config(qualifiers = PHONE) fun readStep() = wide("factories-editor-read-step-390", onward { selection = EditSel.Node("dOk"); stepSheet = "dOk" })
    @Test @Config(qualifiers = PHONE) fun readEmployee() = wide("factories-editor-read-employee-390", onward(validation = panelIssue) { personSheet = "paneldev" })
    @Test @Config(qualifiers = PHONE) fun phoneManager() = wide("factories-editor-phone-manager-390", onward { select(EditSel.Node("weblead")) })
    @Test @Config(qualifiers = PHONE) fun phoneTeam() = wide("factories-editor-phone-team-390", onward { phoneEdit = true; tab = EditorTab.Team })
    // The phone's Dry run is a tab of its bar (Editor.jsx): its sheet under the canvas, the canvas fitted above it (F204).
    @Test @Config(qualifiers = PHONE) fun phoneDryRun() = wide("factories-editor-phone-dryrun-390", onward(caps - FactoryDryRun.CAP) { phoneEdit = true; tab = EditorTab.DryRun })
    @Test @Config(qualifiers = PHONE) fun phoneDryRunWalk() = wide("factories-editor-phone-dryrun-walk-390", onward { walking(this); side = SideView.Inspect; phoneEdit = true; tab = EditorTab.DryRun; fitKey = 1 })
    // Nothing scrolls sideways at 360: the read view and the Dry run's sheet.
    @Test @Config(qualifiers = PHONE360) fun readView360() = wide("factories-editor-read-360", onward(validation = panelIssue))
    @Test @Config(qualifiers = PHONE360) fun phoneDryRunWalk360() = wide("factories-editor-phone-dryrun-walk-360", onward { walking(this); side = SideView.Inspect; phoneEdit = true; tab = EditorTab.DryRun; fitKey = 1 })

    // ─── New factory, and the factory page's issues ───

    @Test fun newFactory() = shoot("factories-new") {
        val fdata = FactoriesData(Load.Ready(PlanningFakes.summaries), PlanningFakes.templates)
        FactoriesScreen(fdata, FactoriesTab.Library, {}, "crundi")
        InfoPanel("New factory") {
            Column { NewFactoryFields(NewFactoryForm("Pair and review", "template", PlanningFakes.templates.first().id), PlanningFakes.templates, PlanningFakes.summaries) {} }
        }
    }

    // A saved factory's page on the phone is the read view: its line with the version, Ready or Draft, the
    // issues pill and, opened by it, the Issues (what FactoryDetailScreen showed, UAT F179).
    @Test @Config(qualifiers = PHONE) fun factoryIssues() = wide("factories-factory-issues-390", FactoryEditorState(detail("pair", draft), skills, caps = caps).apply { savedAt = 1797806040000L; readOpen = readOpen + "issues" })
    @Test @Config(qualifiers = PHONE) fun factoryReady() = wide("factories-factory-390", FactoryEditorState(FactoryDetail(PlanningFakes.factory, FactoryValidation()), skills, caps = caps).apply { savedAt = 1797806040000L })
    // A factory from before the rename: its Director stored as "Manager" (name, persona and node label) reads
    // Director in its read view's tree and team, as on its old page.
    @Test @Config(qualifiers = PHONE) fun factoryOld() = wide("factories-factory-old-390", FactoryEditorState(FactoryDetail(
        CrundiJson.decodeFromJsonElement<Factory>(FakeApi.json("factory-finish-onward")).let { f -> f.copy(
            name = "Old team", version = 7,
            roster = f.roster.map { if (it.id == "manager") it.copy(name = "Manager", persona = "You are the Manager of this factory. You own the task from start to finish.") else it },
            nodes = f.nodes.map { if (it.type == "manager" && it.employeeId.isNullOrEmpty()) it.copy(label = "Manager: next card") else it },
        ) }, FactoryValidation()), skills, caps = caps).apply { savedAt = 1797806040000L })
}
