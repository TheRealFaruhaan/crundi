package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import mv.obitech.crundi.api.model.RunOutcome
import mv.obitech.crundi.ui.planning.FactoryRunScreen
import mv.obitech.crundi.ui.planning.Load
import mv.obitech.crundi.ui.planning.RunMode
import mv.obitech.crundi.ui.planning.RunMoreSheetPreview
import mv.obitech.crundi.ui.planning.StillDirectorChat
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Test
import org.robolectric.annotation.Config
import java.io.File

/**
 * The run screen (spec 7a 3.4, 3.5; the web's run-*.png): Live with the Waiting card, the tree and the Director
 * docked (its band of cards); a paused run; a finished run with the finish decision; Detail with the handoffs, the
 * department lanes and the rounds; the replay; the phone's "…" sheet; the Director's band alone. At 390 (the
 * phone) and 1280 wide. The runs carry the factory-view fixtures, their clocks moved to the pictures' instant.
 */
class FactoryRunScreens : ScreenshotTest() {
    private val now = FixedClock.NOW

    private fun view(name: String): mv.obitech.crundi.api.model.RunView {
        val o = CrundiJson.parseToJsonElement(File("../../scripts/fixtures/factory-view/$name").readText().replace("\r\n", "\n")).jsonObject
        val shift = o["now"]!!.jsonPrimitive.long - FixedClock.NOW
        fun move(e: JsonElement): JsonElement = when (e) {
            is JsonObject -> JsonObject(e.mapValues { (k, v) -> if (k == "since" && v is JsonPrimitive && v.longOrNull != null) JsonPrimitive(v.long - shift) else move(v) })
            is JsonArray -> JsonArray(e.map { move(it) })
            else -> e
        }
        return CrundiJson.decodeFromJsonElement(move(o["view"]!!))
    }

    /** The Finish onward example (Director, Designer, Web lead's department), laid out by Tidy: r7's graph. */
    private val onward: mv.obitech.crundi.api.model.Factory by lazy {
        mv.obitech.crundi.ui.planning.FactoryEdit.layout(CrundiJson.decodeFromJsonElement<mv.obitech.crundi.api.model.Factory>(FakeApi.json("factory-finish-onward"))).copy(id = "f_finishonward", name = "Crundi redesign")
    }

    private fun r7(name: String = "r7-running.json", status: String = "running", paused: JsonObject? = null): FactoryRun =
        PlanningFakes.runLive.copy(
            id = "run_r7", short = "r7", factoryId = "f_finishonward", factoryName = "Crundi redesign", status = status, waitingOn = "", view = view(name), paused = paused,
            cr = mv.obitech.crundi.api.model.RunCr("Redesign phase 7a"), snapshot = onward, tokens = emptyList(),
        )

    private val pausedRun get() = r7("r7-paused.json", "paused", JsonObject(mapOf("by" to JsonPrimitive("person"))))

    /** Finished, its result waiting on the person's decision (merge, keep the branch, onward). */
    private val finishedRun get() = PlanningFakes.runBranched.copy(
        id = "run_b1", short = "b1", status = "finished", tokens = emptyList(),
        outcome = RunOutcome("Mobile and web are done. **Backend** took two rounds; the UI passed review.", "", ""),
        view = view("branched-finished.json"),
    )

    /** Mid-run with departments, for Detail's lanes and rounds: its journal dates each line (RunJournalFakes). */
    private val branchedRun get() = RunJournalFakes.run.copy(short = "b1", view = view("branched-finished.json").copy(waiting = emptyList(), out = listOf(
        mv.obitech.crundi.api.model.ViewOut("lead", "backend", "Backend", round = 2, tone = "warn"),
    )), findings = PlanningFakes.runLive.findings)

    private fun run(name: String, r: FactoryRun, mode: RunMode = RunMode.Live, replay: Int? = null, canvas: Boolean = false, events: List<JsonObject> = emptyList()) = shoot(name) {
        FactoryRunScreen(
            Load.Ready(r), now = now, initialMode = mode, initialReplay = replay, initialCanvas = canvas, events = events,
            chat = { StillDirectorChat(r.view?.waiting.orEmpty()) },
        )
    }

    // ─── Live ───

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun live() = run("factory-run-live-1280", r7())

    /** A tablet of 1024 beside the rail: the state, the factory's and the run's names all stay in the bar. */
    @Config(qualifiers = "w960dp-h700dp")
    @Test fun live960() = run("factory-run-live-960", r7())

    @Config(qualifiers = "w960dp-h700dp")
    @Test fun detail960() = run("factory-run-detail-960", branchedRun, RunMode.Detail, events = RunJournalFakes.events)

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun livePhone() = run("factory-run-live-390", r7())

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun paused() = run("factory-run-paused-1280", pausedRun)

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun pausedPhone() = run("factory-run-paused-390", pausedRun)

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun finished() = run("factory-run-finished-1280", finishedRun)

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun finishedPhone() = run("factory-run-finished-390", finishedRun, RunMode.Detail)

    // ─── Detail ───

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun detail() = run("factory-run-detail-1280", branchedRun, RunMode.Detail, events = RunJournalFakes.events)

    /** The whole of Detail's side column: limits with the mode tiles, the cost rows, findings, the merge result. */
    @Config(qualifiers = "w1280dp-h1600dp")
    @Test fun detailTall() = run("factory-run-detail-1280-tall", branchedRun, RunMode.Detail, events = RunJournalFakes.events)

    /** Below 1280: the handoffs, and the rest in one column beside them. */
    @Config(qualifiers = "w1000dp-h1600dp")
    @Test fun detailTwo() = run("factory-run-detail-1000-tall", branchedRun, RunMode.Detail, events = RunJournalFakes.events)

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun detailPhone() = run("factory-run-detail-390", branchedRun, RunMode.Detail, events = RunJournalFakes.events)

    /** The phone's Detail from top to bottom. */
    @Config(qualifiers = "w390dp-h3200dp")
    @Test fun detailPhoneFull() = run("factory-run-detail-390-full", branchedRun, RunMode.Detail, events = RunJournalFakes.events)

    /** A merged run: the merge rows, the run branch into its parent, Undo and Open the diff. */
    @Config(qualifiers = "w390dp-h3200dp")
    @Test fun detailMergedPhone() = run("factory-run-detail-merged-390-full", branchedRun.copy(status = "finished", tokens = emptyList(),
        outcome = RunOutcome("Mobile and web are done.", "merged", "4f2a9c1e"),
        history = branchedRun.history + mv.obitech.crundi.api.model.RunHistoryItem(19, "branch-merged", "lead", branch = "ui", name = "UI", round = 1)), RunMode.Detail, events = RunJournalFakes.events)

    /** Stopped with a branch out, a Wait and an Ask me going: nothing is out now and nothing is asked (F62). */
    @Config(qualifiers = "w390dp-h2400dp")
    @Test fun detailStoppedPhone() = run("factory-run-detail-stopped-390-full", branchedRun.copy(
        status = "stopped", canDiff = true, view = branchedRun.view!!.copy(line = "Stopped", lineTone = "", waiting = emptyList(), out = emptyList(), working = false),
        tokens = listOf(mv.obitech.crundi.api.model.RunToken("w1", "n_ci", "CI", "wait", wait = mv.obitech.crundi.api.model.RunWait("time"))),
        asks = listOf(mv.obitech.crundi.api.model.RunAsk("t9", "q", "Keep blue?")),
    ), RunMode.Detail, events = RunJournalFakes.events)

    /** A finding with a long path and a loop between two long names: read whole, no sideways scroll (F216). */
    @Config(qualifiers = "w360dp-h3400dp")
    @Test fun detailLongFinding() = run("factory-run-detail-finding-360", branchedRun.copy(
        findings = listOf(
            mv.obitech.crundi.api.model.RunFinding("F1", "The bench stays on an old state after the run was merged on another device, until the panel is closed and opened again", "app/vendor/crundi-factory-bench.js:754-760, tools/factory-flow/src/Viewer.jsx:323-331", true, "open", "Tester"),
            mv.obitech.crundi.api.model.RunFinding("F2", "Mind map nodes clip their second line", "MindMap.kt", false, "closed", "UI reviewer"),
        ),
        loops = listOf(mv.obitech.crundi.api.model.RunLoop("e1", "Mobile implementation manager", "Accessibility reviewer", 3, 1)),
    ), RunMode.Detail, events = RunJournalFakes.events)

    /** Crashed after it was paused: Recover alone, on the needs line and in the "…" sheet (F207). */
    private val crashedRun get() = r7("r7-paused.json", "crashed", JsonObject(mapOf("by" to JsonPrimitive("person")))).copy(
        crash = JsonObject(mapOf("reason" to JsonPrimitive("the server restarted mid-turn"))),
    ).let { r -> r.copy(view = r.view!!.copy(line = "Stopped unexpectedly", lineTone = "bad", working = false, waiting = listOf(mv.obitech.crundi.api.model.WaitItem(kind = "crash", title = "The run stopped unexpectedly", sub = "the server restarted mid-turn")))) }

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun crashed() = run("factory-run-crashed-1280", crashedRun)

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun crashedSheet() = shoot("factory-run-crashed-sheet-390") {
        FactoryRunScreen(Load.Ready(crashedRun), now = now)
        Box(Modifier.fillMaxSize().background(DsColors.Scrim)) { Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth()) { RunMoreSheetPreview(crashedRun, now) } }
    }

    /** An older server (no view) on the phone: one Live | Detail, the canvas and today's pane (F214). */
    @Config(qualifiers = "w390dp-h844dp")
    @Test fun oldServerPhone() = run("factory-run-oldserver-390", r7().copy(view = null, short = ""))

    /** Before the journal is read (or on an older server): the same Detail over the history's lines. */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun detailNoJournal() = run("factory-run-detail-nojournal-1280", branchedRun, RunMode.Detail)

    /** A discarded run: the bar says so. */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun discarded() = run("factory-run-discarded-1280", branchedRun.copy(status = "finished", tokens = emptyList(), outcome = RunOutcome("", "discarded", "")), RunMode.Detail, events = RunJournalFakes.events)

    // ─── Replay ───

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun replay() = run("factory-run-replay-1280", branchedRun, replay = 7)

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun replayPhone() = run("factory-run-replay-390", branchedRun, replay = 7)

    // ─── The phone's "…" sheet and the Director's band ───

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun moreSheet() = shoot("factory-run-sheet-390") {
        val r = r7()
        FactoryRunScreen(Load.Ready(r), now = now)
        Box(Modifier.fillMaxSize().background(DsColors.Scrim)) {
            Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth()) { RunMoreSheetPreview(r, now) }
        }
    }

    /** Live on a tablet: the bar (Open all, Close all), the canvas, the docked chat with its header. */
    @Config(qualifiers = "w1000dp-h800dp")
    @Test fun liveTablet() = run("factory-run-live-1000", r7())

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun band() = shoot("factory-run-band-390") { Band(view("waiting-kinds.json").waiting.filter { it.kind == "permission" || it.kind == "ask" }) }

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun bandWide() = shoot("factory-run-band-1280") { Band(view("r7-running.json").waiting) }

    @Composable
    private fun Band(waiting: List<mv.obitech.crundi.api.model.WaitItem>) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0)) { StillDirectorChat(waiting) }
    }
}
