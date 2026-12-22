package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.longOrNull
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.RunCr
import mv.obitech.crundi.api.model.RunView
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.components.DialogCard
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.planning.BenchAsk
import mv.obitech.crundi.ui.planning.BenchView
import mv.obitech.crundi.ui.planning.FactoryBench
import mv.obitech.crundi.ui.planning.FactoryBenches
import mv.obitech.crundi.ui.planning.FactoryLiveScreen
import mv.obitech.crundi.ui.planning.FactoryPaneSheetRows
import mv.obitech.crundi.ui.planning.FactoryPanelScreen
import mv.obitech.crundi.ui.planning.LivePaneState
import mv.obitech.crundi.ui.planning.Load
import mv.obitech.crundi.ui.planning.OpenChat
import mv.obitech.crundi.ui.planning.PaneScaled
import mv.obitech.crundi.ui.planning.PauseChoiceBody
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneHeader
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WorkbenchActions
import mv.obitech.crundi.ui.workbench.WorkbenchScreen
import mv.obitech.crundi.ui.workbench.WorkbenchUi
import org.junit.Test
import org.robolectric.annotation.Config
import java.io.File

/**
 * The workbench's Factory panel (spec 7a 3.6, 3.7; the web's bench-*.png): Tree with the Waiting card, the tiles and
 * the departments and branches; Canvas with the wait line; a paused run; the phone with its dock and its "…" sheet
 * (O5); a transcript over the panel; a server without the run's view; and the panel with nothing running.
 * At 390 (the phone) and 1280 (a tablet) wide. The runs are the factory-view fixtures, their clocks moved to the
 * pictures' fixed instant.
 */
class FactoryPaneScreens : ScreenshotTest() {
    private val now = PlanningFakes.now.toEpochMilli()
    private val key = "w:cfactory"

    /** A fixture's view, its times moved so the fixture's "now" is the pictures' clock. */
    private fun view(name: String): RunView {
        val o = CrundiJson.parseToJsonElement(File("../../scripts/fixtures/factory-view/$name").readText().replace("\r\n", "\n")).jsonObject
        val shift = o["now"]!!.jsonPrimitive.long - FixedClock.NOW
        fun move(e: JsonElement): JsonElement = when (e) {
            is JsonObject -> JsonObject(e.mapValues { (k, v) -> if (k == "since" && v is JsonPrimitive && v.longOrNull != null) JsonPrimitive(v.long - shift) else move(v) })
            is JsonArray -> JsonArray(e.map { move(it) })
            else -> e
        }
        return CrundiJson.decodeFromJsonElement(move(o["view"]!!))
    }

    private fun r7(name: String = "r7-running.json", status: String = "running", paused: JsonObject? = null): FactoryRun =
        PlanningFakes.runLive.copy(id = "run_r7", short = "r7", factoryName = "Crundi redesign", status = status, waitingOn = "", view = view(name), paused = paused)

    private val pausedRun get() = r7("r7-paused.json", "paused", JsonObject(mapOf("by" to JsonPrimitive("person"))))

    /** The shell, the workbench and the pane frame around the panel, its header reading the bench as the app's does. */
    private fun pane(name: String, bench: FactoryBench = FactoryBench(BenchView.Tree), run: FactoryRun? = null, body: @Composable (FactoryBench) -> Unit) = shoot(name) {
        val b = remember { bench.also { it.run = run; FactoryBenches.put(key, it) } }
        val v = PaneView(key, PaneKind.Factory, PaneKind.Factory.label, cell = WbCell("cfactory", PaneKind.Factory))
        val ui = WorkbenchUi("crundi", Mosaic.leaf(v.key), mapOf(v.key to v), focused = v.key)
        ShellScaffold(FakeServices.shellData, Area.Workbench, true, ShellCallbacks()) {
            WorkbenchScreen(ui, WorkbenchActions.None) { PaneScaled { body(b) } }
        }
    }

    private fun live(name: String, run: FactoryRun, view: BenchView = BenchView.Tree, runView: Boolean = true, state: LivePaneState? = null) =
        pane(name, FactoryBench(view), run) { b -> FactoryLiveScreen(Load.Ready(run), state = state ?: remember { LivePaneState() }, bench = b, runView = runView, now = now, transcript = stillChat) }

    private val noChat = object : ChatActions {}

    /** A still chat where the app shows the person's live one. */
    private val stillChat: @Composable (OpenChat) -> Unit = { ChatScreen(ChatUi(FakeApi.chat(13), inPane = true), noChat) }

    // ─── Tree ───

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun tree() = live("factory-bench-tree-1280", r7())

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun treePhone() = live("factory-bench-tree-390", r7())

    /** The phone's "…" sheet (O5): the figures, Tree and Canvas ticked, Run detail, Pause, Stop in red. */
    @Config(qualifiers = "w390dp-h844dp")
    @Test fun phoneSheet() {
        val run = r7()
        pane("factory-bench-sheet-390", FactoryBench(BenchView.Tree), run) { b ->
            FactoryLiveScreen(Load.Ready(run), bench = b, now = now)
            Box(Modifier.fillMaxSize().background(DsColors.Scrim)) {
                DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = "Factory") { FactoryPaneSheetRows(key, {}, {}) }
            }
        }
    }

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun paused() = live("factory-bench-paused-1280", pausedRun)

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun pausedPhone() = live("factory-bench-paused-390", pausedRun)

    /** Crashed after it was paused: the foot has Recover alone, never Resume (F207). */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun crashed() = live("factory-bench-crashed-1280", pausedRun.copy(status = "crashed", crash = JsonObject(mapOf("reason" to JsonPrimitive("the server restarted mid-turn")))).let { r ->
        r.copy(view = r.view!!.copy(line = "Stopped unexpectedly", lineTone = "bad", working = false, waiting = listOf(mv.obitech.crundi.api.model.WaitItem(kind = "crash", title = "The run stopped unexpectedly", sub = "the server restarted mid-turn"))))
    })

    /** The header's own folds (the web's fac-ph): Pin and Full screen into "…" under 564, the timer under 504, Tree | Canvas icons alone under 447, the word "Factory" gone under 458, the name truncating under 370. */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun headerFolds() = shoot("factory-bench-header-folds") {
        val run = r7()
        remember { FactoryBench(BenchView.Tree).also { it.run = run; FactoryBenches.put(key, it) } }
        val v = PaneView(key, PaneKind.Factory, PaneKind.Factory.label, cell = WbCell("cfactory", PaneKind.Factory))
        androidx.compose.foundation.layout.Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp), verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(12.dp)) {
            for (w in listOf(640, 560, 500, 458, 440, 370, 330)) Box(Modifier.width(w.dp).background(DsColors.Bg1)) { PaneHeader(v, PaneActions.None, phone = false) }
        }
    }

    // ─── Canvas ───

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun canvas() = live("factory-bench-canvas-1280", r7(), BenchView.Canvas)

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun canvasPhone() = live("factory-bench-canvas-390", r7(), BenchView.Canvas)

    /** A server without the run's view: the canvas with today's needs line. */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun noView() = live("factory-bench-noview-1280", PlanningFakes.runCrashed, runView = false)

    /** A factory with departments on the wide canvas: Open all and Close all beside Follow (F41), and the server's Out now. */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun canvasDepartments() = live("factory-bench-canvas-depts-1280", r7().copy(snapshot = mv.obitech.crundi.ui.planning.FactoryGraphFixtures.twoDepartments, tokens = emptyList()), BenchView.Canvas)

    /** The Waiting row's Ask me pressed: the Director's chat over the panel, opened at the card. */
    @Config(qualifiers = "w390dp-h844dp")
    @Test fun transcriptAtCard() = live("factory-bench-director-at-card-390", r7(), state = LivePaneState(chat = OpenChat("dchat", "Director", card = "t9")))

    /** A person's transcript over the panel, "‹ Tree" back. */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun transcript() = live("factory-bench-transcript-1280", r7(), state = LivePaneState(chat = OpenChat("c3", "Panel dev")))

    /** Stop asks first. */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun stopAsks() {
        val run = r7()
        pane("factory-bench-stop-1280", FactoryBench(BenchView.Tree).also { it.ask = BenchAsk.Stop }, run) { b ->
            FactoryLiveScreen(Load.Ready(run), bench = b, now = now)
        }
    }

    /** Pause's choices (the server lists them): let the steps finish, or stop them now; carry on after the usage reset. */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun pauseChoice() {
        val run = r7()
        pane("factory-bench-pause-choice-1280", FactoryBench(BenchView.Tree), run) { b ->
            FactoryLiveScreen(Load.Ready(run), bench = b, now = now)
            Box(Modifier.fillMaxSize().background(CrundiColors.Scrim).padding(16.dp), contentAlignment = Alignment.Center) {
                DialogCard("Pause this factory?", message = "Nobody new starts a step. Steps in progress can finish their turn, or stop now and carry on at Resume.") {
                    PauseChoiceBody(true, {}) { _, _ -> }
                }
            }
        }
    }

    // ─── Nothing running (3.7) ───

    private val past get() = listOf(
        PlanningFakes.runs[2],
        PlanningFakes.runs[3].copy(id = "run_e", status = "stopped"),
        PlanningFakes.runFinished.copy(id = "run_f", factoryName = "Android team", cr = RunCr("Bubble page for chats")),
    )

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun idle() = pane("factory-bench-idle-1280") { FactoryPanelScreen(past, Load.Ready(PlanningFakes.triggers), now = now) }

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun idlePhone() = pane("factory-bench-idle-390") { FactoryPanelScreen(past, Load.Ready(PlanningFakes.triggers), now = now) }

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun idleEmpty() = pane("factory-bench-idle-empty-1280") { FactoryPanelScreen(emptyList(), Load.Ready(emptyList()), now = now) }

    /** Nothing running and no triggers on the phone: Triggers with its 0 and Add a trigger in the head (3.7). */
    @Config(qualifiers = "w390dp-h844dp")
    @Test fun idleEmptyPhone() = pane("factory-bench-idle-empty-390") { FactoryPanelScreen(emptyList(), Load.Ready(emptyList()), now = now) }
}
