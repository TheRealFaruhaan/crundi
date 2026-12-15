package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.ChatPlace
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneFrame
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneMenuBody
import mv.obitech.crundi.ui.workbench.PaneSheetRows
import mv.obitech.crundi.ui.workbench.PaneTextSizeMenuBody
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.PendingCell
import mv.obitech.crundi.ui.workbench.Pin
import mv.obitech.crundi.ui.workbench.TerminalLauncher
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WbLayout
import mv.obitech.crundi.ui.workbench.WbPreset
import mv.obitech.crundi.ui.workbench.WorkbenchActions
import mv.obitech.crundi.ui.workbench.WorkbenchScreen
import mv.obitech.crundi.ui.workbench.WorkbenchSheetRows
import mv.obitech.crundi.ui.workbench.WorkbenchUi
import mv.obitech.crundi.ui.workbench.leafOf
import mv.obitech.crundi.ui.workbench.presetTree
import mv.obitech.crundi.ui.workbench.setPin
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Phase 2's workbench (the build spec's 3.6, 3.8 and 3.12): the phone's
 * strip and Workbench sheet, the panel header in the system's look at the
 * panel widths where it folds, a pane's sheet, the tablet's side-by-side
 * workbench with a pinned pane and an empty slot, full screen, the empty
 * workbench and the launcher. Made-up panes with still bodies, drawn at once
 * (shoot); the server is a fake that offers Secrets, Ask on the side and
 * Bring changes back, so the rows that depend on them show.
 */
class Shell2WorkbenchScreens : ScreenshotTest() {
    private val services = FakeServices.default(
        FakeServices.shellData.copy(capabilities = setOf("chat-secret-preauth", "chat-aside", WorkersApi.PULL_CAPABILITY)),
    )

    private val chat = PaneView(
        "t:c1", PaneKind.Chat, "Phase 2: Android shell", AgentState.Working,
        pane = Pane("c1", "crundi", "Phase 2: Android shell", titleBy = "person", agentState = "working", status = "running", planStatus = "proposed"),
    )
    private val pcChat = PaneView(
        "t:c2", PaneKind.Chat, "Release notes", AgentState.Idle,
        pane = Pane("c2", "crundi", "Release notes", agentState = "idle", status = "running", where = "worker:pc1", pc = ChatPc("worker:pc1", "Studio PC", online = true)),
    )
    private val terminal = PaneView(
        "t:t1", PaneKind.Terminal, "Shell", AgentState.NeedsInput,
        pane = Pane("t1", "crundi", "Shell", kind = "terminal", agentState = "needs-input", status = "running"),
    )
    private val parked = PaneView.ofPane(Pane("p1", "crundi", "Old migration", kind = "parked", paneKind = "ui", reason = "idle", status = "parked", hasSession = true))
    private val files = PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))
    private val pending = PaneView.ofPending(PendingCell("n1"))

    private fun panes(vararg v: PaneView) = v.associateBy { it.key }

    @Composable
    private fun Body(v: PaneView) {
        Column(Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                when (v.kind) {
                    PaneKind.Chat -> "The strip, the sheets and the header are in. Shall I take the tablet pictures next?"
                    PaneKind.Terminal -> "$ ./gradlew testPlayDebugUnitTest\nContinue? [y/N]"
                    else -> "src/  docs/  android/  package.json  README.md"
                },
                style = if (v.kind == PaneKind.Terminal) CrundiType.Code else CrundiType.Body.copy(color = CrundiColors.TextSecondary),
            )
        }
    }

    /** A row of columns: the chat, the terminal over the files, the parked chat. */
    private fun phoneUi(layout: WbLayout = WbLayout.Columns): WorkbenchUi {
        val tree = Mosaic.split(Mosaic.Dir.Row, listOf(
            Mosaic.leaf(chat.key),
            Mosaic.split(Mosaic.Dir.Col, listOf(Mosaic.leaf(terminal.key), Mosaic.leaf(files.key))),
            Mosaic.leaf(parked.key),
        ))
        return WorkbenchUi("crundi", tree, panes(chat, terminal, files, parked), layout = layout, focused = chat.key)
    }

    // ─── The phone ───

    @Test fun strip() = shoot("shell2-strip", services) {
        WorkbenchScreen(phoneUi(), WorkbenchActions.None) { Body(it) }
    }

    /** The second column shown: a top and bottom split, both its panes on screen, the first of them selected. */
    @Test fun stripSplitColumn() = shoot("shell2-strip-split", services) {
        WorkbenchScreen(phoneUi(), WorkbenchActions.None, pager = rememberPagerState(1) { 3 }) { Body(it) }
    }

    @Test fun stripStacked() = shoot("shell2-strip-stack", services) {
        WorkbenchScreen(phoneUi(WbLayout.Stack), WorkbenchActions.None) { Body(it) }
    }

    @Test fun workbenchSheet() = shoot("shell2-workbench-sheet", services) {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(phoneUi(), WorkbenchActions.None) { Body(it) }
            Box(Modifier.fillMaxSize().background(DsColors.Scrim))
            DsTheme {
                DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = "Workbench") { WorkbenchSheetRows(WbLayout.Columns, WorkbenchActions.None) }
            }
        }
    }

    /** A chat's sheet: Secrets, Text size, the plan, its own rows, Split and Move, Pin (on), Full screen, Close panel. */
    @Test fun panelSheet() = shoot("shell2-panel-sheet", services) {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(phoneUi(), WorkbenchActions.None) { Body(it) }
            Box(Modifier.fillMaxSize().background(DsColors.Scrim))
            DsTheme {
                DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = chat.title) { PaneSheetRows(chat, PaneActions.None, pinned = true) }
            }
        }
    }

    /** A panel's sheet (Files): Refresh, Pin, Full screen, then Split and Move, Close panel last, as the web's. */
    @Test fun panelSheetFiles() = shoot("shell2-panel-sheet-files", services) {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(phoneUi(), WorkbenchActions.None, pager = rememberPagerState(1) { 3 }) { Body(it) }
            Box(Modifier.fillMaxSize().background(DsColors.Scrim))
            DsTheme {
                DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = files.title) { PaneSheetRows(files, PaneActions.None) }
            }
        }
    }

    @Test fun fullScreen() = shoot("shell2-full-screen", services) {
        PaneFrame(chat, PaneActions.None, Modifier.fillMaxSize(), focused = true, full = true) { Body(chat) }
    }

    @Test fun emptyWorkbench() = shoot("shell2-empty-workbench", services) {
        WorkbenchScreen(WorkbenchUi(null, Mosaic.leaf(null), emptyMap()), WorkbenchActions.None) { Body(it) }
    }

    @Test fun launcher() = shoot("shell2-launcher", services) {
        PaneFrame(pending, PaneActions.None, Modifier.fillMaxSize(), focused = true) {
            TerminalLauncher({}, places = listOf(ChatPlace("pc1", "Studio PC", "worker:pc1")))
        }
    }

    // ─── Panel headers, at the panel widths where they fold ───

    /** Chat, terminal and files headers at 359, 438, 495, 530 and 590 wide (Q13's and 3.6's folds), framed as on a tablet. */
    @Test
    @Config(qualifiers = "+w900dp-h1600dp")
    fun panelHeaders() = shoot("shell2-panel-header", services) {
        Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (v in listOf(chat, terminal, files)) for (w in listOf(359, 438, 495, 530, 590)) {
                Text("${v.kind.label}, $w wide", style = DsType.Meta)
                PaneFrame(v, PaneActions.None, Modifier.width(w.dp).height(64.dp)) { Body(v) }
            }
        }
    }

    /** At 640 wide: a chat on a PC (its kind names the PC), a parked chat (hollow dot, why it closed; pinned), the launcher's New panel, Mindmap ("?" and Refresh), a Notes page (Pages and Text size). */
    @Test
    @Config(qualifiers = "+w900dp-h1400dp")
    fun panelHeaderKinds() = shoot("shell2-panel-header-kinds", services) {
        Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (v in listOf(pcChat, parked, pending, PaneView("w:m", PaneKind.MindMap, "Mindmap", cell = WbCell("m", PaneKind.MindMap)), PaneView("w:n", PaneKind.Notes, "Release plan", cell = WbCell("n", PaneKind.Notes, mapOf("pageId" to "pg1", "title" to "Release plan"))))) {
                Text(v.kind.label, style = DsType.Meta)
                PaneFrame(v, PaneActions.None, Modifier.width(640.dp).height(64.dp), pinned = v.kind == PaneKind.Parked) { Body(v) }
            }
        }
    }

    // ─── The tablet ───

    /** A 2×2 cross: the chat pinned 460 wide over the files, the terminal over an empty slot. */
    private fun tabletUi(): WorkbenchUi {
        var tree = presetTree(WbPreset.Cross, listOf(chat.key, terminal.key, files.key))
        tree = tree.setPin(tree.leafOf(chat.key)!!.id, Pin(460f, null))
        return WorkbenchUi("crundi", tree, panes(chat, terminal, files), focused = terminal.key)
    }

    @Test
    @Config(qualifiers = "+w1000dp-h800dp")
    fun workbenchTablet() = shoot("shell2-workbench-tablet", services) {
        WorkbenchScreen(tabletUi(), WorkbenchActions.None) { Body(it) }
    }

    /** A chat panel 420 wide: Text size, Pin and Full screen have folded into its "…" menu. */
    @Test
    @Config(qualifiers = "+w1000dp-h800dp")
    fun panelMenuTablet() = shoot("shell2-panel-menu-tablet", services) {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(tabletUi(), WorkbenchActions.None) { Body(it) }
            Box(Modifier.align(Alignment.TopStart).offset(x = 200.dp, y = 52.dp)) { PaneMenuBody(chat, PaneActions.None, width = 420.dp, pinned = true) }
        }
    }

    /**
     * Text size (F131): a chat 640 wide, its header's "Aa" and the menu it opens, drawn in its place (a popup is
     * not in a picture): "Text size", "13 px", A− 12 px, A+ 14 px, a line, Reset to 13 px.
     */
    @Test
    @Config(qualifiers = "+w1000dp-h800dp")
    fun textSizeMenuTablet() = shoot("shell2-text-size-menu-tablet", services) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp)) {
            PaneFrame(chat, PaneActions.None, Modifier.width(640.dp).height(480.dp), focused = true) { Body(chat) }
            Box(Modifier.align(Alignment.TopStart).offset(x = 380.dp, y = 44.dp)) { PaneTextSizeMenuBody() }
        }
    }

    /** The same at the end of its range: 21 px, A+ unavailable. */
    @Test
    @Config(qualifiers = "+w1000dp-h800dp")
    fun textSizeMenuLargestTablet() = shoot("shell2-text-size-menu-largest-tablet", services) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp)) {
            PaneFrame(chat, PaneActions.None, Modifier.width(640.dp).height(480.dp), focused = true, fontScale = 21f / 13f) { Body(chat) }
            Box(Modifier.align(Alignment.TopStart).offset(x = 380.dp, y = 44.dp)) { PaneTextSizeMenuBody(fontScale = 21f / 13f) }
        }
    }

    /**
     * A chat on a PC 440 wide (F131, F137): Text size has folded into "…" as "Text size  13 px", and its own rows
     * end in "Bring changes back from Studio PC" and Ask on the side.
     */
    @Test
    @Config(qualifiers = "+w1000dp-h800dp")
    fun panelMenuPcTablet() = shoot("shell2-panel-menu-pc-tablet", services) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp)) {
            PaneFrame(pcChat, PaneActions.None, Modifier.width(440.dp).height(640.dp), focused = true) { Body(pcChat) }
            Box(Modifier.align(Alignment.TopStart).offset(x = 140.dp, y = 44.dp)) { PaneMenuBody(pcChat, PaneActions.None, width = 440.dp) }
        }
    }

    /** The phone's sheet of a chat on a PC (F137): its row reads "Bring changes back from Studio PC". */
    @Test fun panelSheetPc() = shoot("shell2-panel-sheet-pc", services) {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(phoneUi(), WorkbenchActions.None) { Body(it) }
            Box(Modifier.fillMaxSize().background(DsColors.Scrim))
            DsTheme {
                DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = pcChat.title) { PaneSheetRows(pcChat, PaneActions.None) }
            }
        }
    }

    @Test
    @Config(qualifiers = "+w1000dp-h800dp")
    fun fullScreenTablet() = shoot("shell2-full-screen-tablet", services) {
        PaneFrame(files, PaneActions.None, Modifier.fillMaxSize(), focused = true, full = true) { Body(files) }
    }

    @Test
    @Config(qualifiers = "+w1000dp-h800dp")
    fun emptyWorkbenchTablet() = shoot("shell2-empty-workbench-tablet", services) {
        WorkbenchScreen(WorkbenchUi(null, Mosaic.leaf(null), emptyMap()), WorkbenchActions.None) { Body(it) }
    }

    @Test
    @Config(qualifiers = "+w1000dp-h800dp")
    fun launcherTablet() = shoot("shell2-launcher-tablet", services) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(8.dp)) {
            PaneFrame(pending, PaneActions.None, Modifier.fillMaxSize()) { TerminalLauncher({}) }
        }
    }
}
