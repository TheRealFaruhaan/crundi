package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.components.MarkdownText
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneFrame
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneMenuBody
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WbLayout
import mv.obitech.crundi.ui.workbench.WorkbenchActions
import mv.obitech.crundi.ui.workbench.WorkbenchScreen
import mv.obitech.crundi.ui.workbench.WorkbenchSheetRows
import mv.obitech.crundi.ui.workbench.WorkbenchUi
import org.junit.Test

/**
 * The Workbench's stateless pieces, drawn on their own with made-up panes:
 * mid-swipe, a pane full screen, the phone's Workbench sheet (where Add a
 * panel lives now) and a pane's "…" menu. They ask the server nothing and
 * wait for nothing, so they are drawn with shoot(), at once. Phase 2's own
 * pictures of the same pieces are in Shell2WorkbenchScreens.
 */
class WorkbenchPieceScreens : ScreenshotTest() {
    private val chat1 = "t:a1b2c3d4e5f60718"

    private val fakeChat = PaneView(chat1, PaneKind.Chat, "Factory: Android team", AgentState.Working, pane = Pane("a1", "crundi", "Factory: Android team", agentState = "working", status = "running"))
    private val fakeFactory = PaneView("w:f", PaneKind.Factory, "Factory", cell = WbCell("f", PaneKind.Factory))

    @Composable
    private fun FakeBody(v: PaneView) {
        Column(Modifier.fillMaxSize().padding(14.dp)) {
            MarkdownText(
                if (v.kind == PaneKind.Chat) "My recommendation is to add the Workbench as the place a project opens:\n\n- swipeable panes\n- a + to add a chat, terminal, files or git pane\n- widgets shown as panes\n- the top bar kept on screen.\n\nShall I send that to the team?"
                else "**Android team** is running.\n\nManager: delegating to the chats developer.",
            )
        }
    }

    private fun one() = WorkbenchUi("crundi", Mosaic.leaf(fakeChat.key), mapOf(fakeChat.key to fakeChat), focused = fakeChat.key)

    @Test fun midSwipe() = shoot("workbench-mid-swipe") {
        val tree = Mosaic.split(Mosaic.Dir.Row, listOf(Mosaic.leaf(fakeChat.key), Mosaic.leaf(fakeFactory.key)))
        val ui = WorkbenchUi("crundi", tree, mapOf(fakeChat.key to fakeChat, fakeFactory.key to fakeFactory), focused = fakeChat.key)
        WorkbenchScreen(ui, WorkbenchActions.None, pager = rememberPagerState(0, 0.45f) { 2 }) { FakeBody(it) }
    }

    @Test fun fullScreen() = shoot("workbench-full-screen") {
        PaneFrame(fakeChat, PaneActions.None, Modifier.fillMaxSize(), focused = true, full = true) { FakeBody(fakeChat) }
    }

    /** The phone's + is the Workbench sheet now (the strip's "…"): Add a panel is its first group. */
    @Test fun addMenu() = shoot("workbench-add-menu") {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(one(), WorkbenchActions.None) { FakeBody(it) }
            Box(Modifier.fillMaxSize().background(DsColors.Scrim))
            DsTheme {
                DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = "Workbench") { WorkbenchSheetRows(WbLayout.Columns, WorkbenchActions.None) }
            }
        }
    }

    @Test fun paneMenu() = shoot("workbench-pane-menu") {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(one(), WorkbenchActions.None) { FakeBody(it) }
            Box(Modifier.align(Alignment.TopEnd).offset(x = (-8).dp, y = 92.dp)) { PaneMenuBody(fakeChat, PaneActions.None, width = 412.dp) }
        }
    }
}
