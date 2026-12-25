package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.model.NativeDoc
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.api.model.WidgetData
import mv.obitech.crundi.api.model.WidgetDoc
import mv.obitech.crundi.api.model.WidgetValue
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.panels.DockMore
import mv.obitech.crundi.ui.panels.InlineWidgetCard
import mv.obitech.crundi.ui.panels.LocalWidgetLists
import mv.obitech.crundi.ui.panels.NativeDocCache
import mv.obitech.crundi.ui.panels.PanelDock
import mv.obitech.crundi.ui.panels.PanelFrame
import mv.obitech.crundi.ui.panels.PanelsScreen
import mv.obitech.crundi.ui.panels.PanelsState
import mv.obitech.crundi.ui.panels.WidgetListStore
import mv.obitech.crundi.ui.panels.WidgetMoreSheetRows
import mv.obitech.crundi.ui.panels.WidgetOps
import mv.obitech.crundi.ui.panels.WithPanelDock
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellChip
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.shell.ShellSheet
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.widgets.native.NativeFixtures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.width
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.serialization.json.Json
import mv.obitech.crundi.api.model.NativeFile
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsRecorder
import mv.obitech.crundi.ui.ds.dsRecTime
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.widgets.native.CaptureField
import mv.obitech.crundi.ui.widgets.native.FieldSave
import mv.obitech.crundi.ui.widgets.native.LocalNativeRt
import mv.obitech.crundi.ui.widgets.native.NCamFoot
import mv.obitech.crundi.ui.widgets.native.NField
import mv.obitech.crundi.ui.widgets.native.NPending
import mv.obitech.crundi.ui.widgets.native.NRefusal
import mv.obitech.crundi.ui.widgets.native.NShutter
import mv.obitech.crundi.ui.widgets.native.NativeContext
import mv.obitech.crundi.ui.widgets.native.NativeHost
import mv.obitech.crundi.ui.widgets.native.NativeResult
import mv.obitech.crundi.ui.widgets.native.NativeRuntime
import mv.obitech.crundi.ui.widgets.native.NativeWidget
import mv.obitech.crundi.ui.widgets.native.NativeWords
import mv.obitech.crundi.ui.widgets.native.NoHost
import mv.obitech.crundi.ui.widgets.native.PendingUpload
import mv.obitech.crundi.ui.widgets.native.SaveStatus
import mv.obitech.crundi.ui.widgets.native.camStage
import org.junit.Rule
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Native widgets in their frames (build spec 6, 6b's last round): A2's worked examples seeded as a server with
 * "widgets-native" would send them, drawn by the real slots (a chat's dock, the inline card, a pane, the Widgets
 * tab, the top bar's chip face and the phone's More rows), phone and tablet. No WebView anywhere: these are the
 * widgets themselves, not the stand-in the complex ones get in a picture.
 */
class NativeHostScreens : ScreenshotTest() {
    private companion object { const val TABLET = "+w1000dp-h800dp" }

    private class Seeded(val widget: Widget, val doc: WidgetDoc, val data: WidgetData)

    private fun seed(example: String, id: String, slot: String, chat: String = ""): Seeded {
        val fx = NativeFixtures.obj("examples/$example.json")
        val m = fx["manifest"]!!.jsonObject
        val meta = (m["meta"] as? JsonPrimitive)?.content
        val w = Widget(
            id, project = "crundi", title = (m["title"] as JsonPrimitive).content, slot = slot, chat = chat, kind = "native",
            chipLive = m["chip"] != null,
            meta = if (meta != null) JsonPrimitive(shownMeta(example)) else null,
        )
        val doc = WidgetDoc(kind = "native", native = NativeDoc.fromManifest(m), widget = w)
        val data = WidgetData((fx["data"] as? JsonObject).orEmpty().mapValues { (_, v) -> WidgetValue(v) }, fx["store"] as? JsonObject)
        return Seeded(w, doc, data)
    }

    /** Each example's header meta as it reads once its data is in (the server's template). */
    private fun shownMeta(example: String) = when (example) {
        "task-progress" -> "3 of 7"
        "release-builds" -> "1.31.0-dev.33"
        else -> "up 12 d"
    }

    private val task = seed("task-progress", "task-progress", "dock", chat = "a1b2c3d4e5f60718")
    private val builds = seed("release-builds", "release-builds", "inline", chat = "a1b2c3d4e5f60718")
    private val server = seed("dashboard-sidebar", "server", "cell")
    private val ci = seed("one-line-status", "ci", "chip")
    private val all = listOf(task, builds, server, ci)

    @Before fun seedTheFrames() {
        NativeDocCache.clear()
        for (s in all) NativeDocCache.put("crundi", s.widget.id, s.doc, s.data)
        NativeDocCache.put("crundi", ci.widget.id, ci.doc, ci.data, chip = true)
    }

    @After fun clearTheFrames() = NativeDocCache.clear()

    // ─── A chat's dock ───

    @Test fun dock() = shoot("p6b-host-dock") { Dock() }
    /** A tablet chat 900 or wider: the app's WithPanelDock puts the dock in the column beside the messages (F218). */
    @Test @Config(qualifiers = TABLET) fun dockTablet() = shoot("p6b-host-dock-tablet") {
        DsTheme {
            val scope = rememberCoroutineScope()
            val lists = remember { WidgetListStore(null, scope).seed("crundi", all.map { it.widget }) }
            CompositionLocalProvider(LocalWidgetLists provides lists) {
                Box(Modifier.fillMaxSize().background(DsColors.Bg0)) { WithPanelDock(task.widget.chat) { Conversation() } }
            }
        }
    }

    @Composable
    private fun Dock() = DsTheme {
        Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
            PanelDock("crundi", listOf(task.widget), 420.dp)
            Conversation()
        }
    }

    /** The dock's "…" on the phone: Mute sounds is a native widget's own row. */
    @Test fun dockMenu() = shoot("p6b-host-dock-menu") {
        Box(Modifier.fillMaxSize()) {
            Dock()
            DsTheme {
                Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
                    DsSheetSurface(title = task.widget.title) { MoreRows() }
                }
            }
        }
    }

    @Composable
    private fun ColumnScope.MoreRows() = WidgetMoreSheetRows(task.widget, DockMore, WidgetOps(project = "crundi"), false, {}, moving = false, onMove = {}, done = {})

    // ─── Inline in the transcript, and its In a pane stub ───

    @Test fun inline() = shoot("p6b-host-inline") { Transcript { InlineWidgetCard("crundi", "release-builds") } }
    @Test @Config(qualifiers = TABLET) fun inlineTablet() = shoot("p6b-host-inline-tablet") { Transcript { InlineWidgetCard("crundi", "release-builds") } }
    /** The same card once its widget is a pane: the stub, with Go to pane (nothing of the widget drawn twice). */
    @Test fun inlineInPane() = shoot("p6b-host-inline-in-pane") { Transcript { InlineWidgetCard("crundi", "server") } }

    // ─── A pane, and the Widgets tab ───

    @Test fun pane() = shoot("p6b-host-pane") { DsTheme { PanelFrame("crundi", "server", "cell", Modifier.fillMaxSize()) } }
    @Test @Config(qualifiers = TABLET) fun paneTablet() = shoot("p6b-host-pane-tablet") { DsTheme { PanelFrame("crundi", "server", "cell", Modifier.fillMaxSize()) } }

    @Test fun tab() = shoot("p6b-host-tab") { PanelsScreen(PanelsState("crundi", Load.Ready(all.map { it.widget }), "server")) }
    @Test @Config(qualifiers = TABLET) fun tabTablet() = shoot("p6b-host-tab-tablet") { PanelsScreen(PanelsState("crundi", Load.Ready(all.map { it.widget }), "server")) }
    /** The tab's "…" on the phone: Mute sounds among the bar's actions. */
    @Test fun tabMore() = shoot("p6b-host-tab-more") { PanelsScreen(PanelsState("crundi", Load.Ready(all.map { it.widget }), "server", moreOpen = true)) }

    // ─── The chip: its face in the top bar (a tablet), a row of the phone's More sheet ───

    private val shell get() = FakeServices.shellData.copy(
        chips = listOf(
            ShellChip("ci", "CI", "CI", "", live = true, native = true),
            ShellChip("test-count", "Test count", "Tests", "412 / 412", tone = mv.obitech.crundi.ui.panels.WidgetTone.Ok),
        ),
    )

    @Test @Config(qualifiers = "+w1280dp-h800dp") fun chipTablet() = shoot("p6b-host-chip-tablet", services = FakeServices.default(shell)) {
        ShellScaffold(shell, Area.Workbench, showChrome = true, callbacks = ShellCallbacks(onVoice = {})) { Conversation() }
    }
    @Test @Config(qualifiers = "+w412dp-h1400dp") fun moreRows() = shoot("p6b-host-more-rows", services = FakeServices.default(shell)) {
        ShellScaffold(shell, Area.Workbench, showChrome = true, callbacks = ShellCallbacks(onVoice = {}), startSheet = ShellSheet.More) { Conversation() }
    }

    @Composable
    private fun Conversation() {
        Box(Modifier.fillMaxWidth().padding(16.dp)) { Text("The chat's conversation goes on below the dock.", style = DsType.Desc) }
    }

    @Composable
    private fun Transcript(card: @Composable () -> Unit) = DsTheme {
        val scope = rememberCoroutineScope()
        val lists = remember { WidgetListStore(null, scope).seed("crundi", all.map { it.widget }) }
        CompositionLocalProvider(LocalWidgetLists provides lists) {
            Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(DsDimens.S3)) {
                Text("Here are the release builds, with their downloads.", style = DsType.Body)
                card()
                Text("Each artefact downloads from the widget's own files.", style = DsType.Body, modifier = Modifier.padding(top = DsDimens.S3))
            }
        }
    }
}

/**
 * The native components' states side by side with the web's specimens (/dev/style #native-widgets, F134): inputs
 * Saving…, Saved, Not saved with Retry, disabled and checked; busy and disabled buttons; a form submitted with its
 * errors; uploading and failed captures; the camera and microphone refused; a recording with its waveform; the camera's
 * stage with its shutter; a download Preparing…; and a widget with nothing to draw. The real components, put in each
 * state as a person or the server would put them. Pictures: build/outputs/screens/native-state-*.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w420dp-h3000dp-xhdpi", instrumentedPackages = ["mv.obitech.crundi"])
class NativeStateScreens {
    @get:Rule val compose = createComposeRule()
    @Before fun clock() = FixedClock.set()
    @After fun back() = FixedClock.restore()

    /** A host whose calls never answer: a pressed button stays busy, a save stays Saving…. */
    private object WaitingHost : NativeHost {
        override suspend fun call(op: String, args: JsonObject): NativeResult = kotlinx.coroutines.awaitCancellation()
        override suspend fun upload(name: String, mime: String, bytes: ByteArray, progress: (Float) -> Unit): NativeFile = kotlinx.coroutines.awaitCancellation()
        override suspend fun fetch(path: String): ByteArray = kotlinx.coroutines.awaitCancellation()
        override fun openLink(url: String) {}
        override fun toast(text: String) {}
    }

    private fun fx(view: String, store: String = "{}") = Json.parseToJsonElement(
        """{"now":"2026-12-19T12:00:00Z","manifest":{"title":"States","slot":"cell","view":$view},"data":{},"store":$store}""",
    ).jsonObject

    private fun show(rt: NativeRuntime, host: NativeHost = NoHost, extra: @Composable () -> Unit = {}) {
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalInspectionMode provides true) {
                    Column(Modifier.testTag("shot").width(390.dp).background(DsColors.Bg1).padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                        NativeWidget(rt, host)
                        CompositionLocalProvider(LocalNativeRt provides rt) { extra() }
                    }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun capture(name: String) = compose.onNodeWithTag("shot").captureRoboImage("build/outputs/screens/native-state-$name.png")

    @Test fun inputs() {
        val rt = NativeFixtures.runtime(fx(
            """{"type":"stack","gap":12,"children":[
              {"type":"input","id":"a","label":"Saving","placeholder":"Name"},
              {"type":"slider","id":"b","label":"Saved","min":0,"max":100},
              {"type":"switch","id":"c","label":"Not saved"},
              {"type":"input","id":"d","label":"Disabled","disabled":true},
              {"type":"switch","id":"e","label":"Checked"},
              {"type":"choice","id":"f","label":"Chosen","options":[{"value":"Daily","label":"Daily"},{"value":"Weekly","label":"Weekly"},{"value":"Monthly","label":"Monthly"}]}
            ]}""",
            """{"a":"Crundi","b":40,"c":false,"d":"Read only","e":true,"f":"Weekly"}""",
        ), phone = true)
        show(rt)
        compose.runOnIdle {
            rt.fields["a"]!!.status!!.value = SaveStatus.Saving
            rt.fields["b"]!!.status!!.value = SaveStatus.Saved
            rt.fields["c"]!!.status!!.value = SaveStatus.Failed("the server cannot be reached")
        }
        compose.waitForIdle()
        compose.onNodeWithText(NativeWords.RETRY).assertExists()
        capture("inputs")
    }

    @Test fun buttons() {
        val rt = NativeFixtures.runtime(fx(
            """{"type":"stack","gap":8,"children":[
              {"type":"button","label":"Submit","variant":"primary","action":{"kind":"emit","name":"submit"}},
              {"type":"button","label":"Commit","action":{"kind":"emit","name":"commit"}},
              {"type":"button","label":"Disabled","disabled":true,"action":{"kind":"emit","name":"x"}}
            ]}""",
        ), phone = true)
        show(rt, WaitingHost)
        compose.onNodeWithText("Submit").performClick()
        compose.onNodeWithText("Commit").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Submitting…").assertExists()
        compose.onNodeWithText("Committing…").assertExists()
        capture("buttons")
    }

    @Test fun formErrors() {
        val rt = NativeFixtures.runtime(fx(
            """{"type":"form","id":"ask","children":[
              {"type":"input","id":"name","label":"Name","required":true},
              {"type":"input","id":"mail","label":"Email","kind":"email","required":true}
            ],"submit":{"label":"Send","action":{"kind":"emit","name":"ask"}}}""",
        ), phone = true)
        show(rt)
        compose.onNodeWithText("Send").performClick()
        compose.waitForIdle()
        capture("form-errors")
    }

    @Test fun captures() {
        val rt = NativeFixtures.runtime(fx("""{"type":"file","id":"doc","label":"Attachments"}"""), phone = true)
        lateinit var cf: CaptureField
        show(rt) {
            val scope = rememberCoroutineScope()
            cf = remember { CaptureField(NField(rt, "store.photo", null, null, FieldSave(scope) { 0L }), false) }
            NPending(cf, rt)
        }
        compose.runOnIdle {
            cf.pending += PendingUpload("photo.jpg", "image/jpeg", ByteArray(48_000)).apply { progress.floatValue = 0.4f }
            cf.pending += PendingUpload("drawing.png", "image/png", ByteArray(12_000)).apply { failed.value = NativeWords.upload("drawing.png", "the server cannot be reached") }
        }
        compose.waitForIdle()
        capture("captures")
    }

    @Test fun refused() {
        val rt = NativeFixtures.runtime(fx("""{"type":"text","text":"Captures that cannot start"}"""), phone = true)
        show(rt) {
            NRefusal(NativeWords.blocked(camera = true), camera = true)
            NRefusal(NativeWords.NO_CAMERA, camera = true)
            NRefusal(NativeWords.blocked(camera = false), camera = false)
            NRefusal(NativeWords.NO_MICROPHONE, camera = false)
        }
        compose.onNodeWithText(NativeWords.blocked(camera = true)).assertExists()
        capture("refused")
    }

    @Test fun recordingAndCamera() {
        val rt = NativeFixtures.runtime(fx("""{"type":"text","text":"Recording, and the camera open"}"""), phone = true)
        show(rt) {
            DsRecorder(12, listOf(0.2f, 0.5f, 0.9f, 0.6f, 0.3f, 0.7f, 0.4f, 0.8f), "", {}, {})
            Box(camStage()) {
                NCamFoot(this) {
                    DsButton(NativeWords.CANCEL, {}, variant = DsButtonVariant.Ghost, small = true)
                    NShutter(video = false, recording = false) {}
                }
            }
            Box(camStage()) {
                NCamFoot(this) {
                    NShutter(video = true, recording = true) {}
                    Text(dsRecTime(8), style = mv.obitech.crundi.ui.ds.DsWidgetType.Mono12.copy(color = DsColors.T1))
                }
            }
        }
        capture("recording-camera")
    }

    @Test fun download() {
        val rt = NativeFixtures.runtime(fx(
            """{"type":"stack","gap":8,"children":[
              {"type":"download","label":"Orders","name":"orders.csv","from":{"data":"demo.rows"},"style":"row"},
              {"type":"download","label":"Export data","from":{"data":"demo.rows"}}
            ]}""",
        ), phone = true)
        show(rt) { DsButton(NativeWords.PREPARING, {}, small = true, icon = "download", busy = true) }
        capture("download")
    }

    @Test fun nothingToDraw() {
        val m = Json.parseToJsonElement("""{"title":"Empty","slot":"cell"}""").jsonObject
        val rt = NativeRuntime(NativeDoc.fromManifest(m), NativeContext("cell", true), 0L, java.time.ZoneId.of("UTC")) { 0L }
        show(rt)
        compose.onNodeWithText(NativeWords.NOTHING_TO_DRAW).assertExists()
        capture("nothing")
    }
}
