package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneDrop
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WorkbenchActions
import mv.obitech.crundi.ui.workbench.WorkbenchScreen
import mv.obitech.crundi.ui.workbench.WorkbenchUi
import org.junit.Test

/**
 * The owner's second try, Issue 13: a file held from Files and rested on the chat's chip; the chat is shown and
 * the file is still under the finger, over the chat, which lights up to take it (DragSurvivesSwitchTest drives
 * the drag itself).
 */
class OwnerFix2DragScreens : ScreenshotTest() {
    private val now = FixedClock.NOW
    private val files = PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))
    private val shell = PaneView("t:t1", PaneKind.Terminal, "Shell", AgentState.Idle, pane = Pane("t1", "crundi", "Shell", kind = "terminal", agentState = "idle", status = "running"))
    private val chatPane = PaneView("t:c1", PaneKind.Chat, "Release notes", AgentState.Idle, pane = Pane("c1", "crundi", "Release notes", agentState = "idle", status = "running"))
    private val chat = ChatState(
        "c1", loaded = true, project = "crundi", title = "Release notes", status = "running", model = "opus",
        messages = listOf(
            ChatEntry("u1", "user", text = "Draft the release notes for the chat panel.", at = now - 900_000),
            ChatEntry("a1", "assistant-text", text = "Here is a first draft. Drop in any file you want me to cover.", at = now - 880_000),
        ),
        state = AgentState.Idle,
    )

    @Test fun heldThroughTheSwitch() {
        // The finger, in window pixels (Pixel 7: 1080 by 2400), in the chat's transcript.
        PaneDrop.start("file", "/home/me/projects/atlas/src/app.js", "app.js", Offset(560f, 1300f))
        try {
            shoot("owner-fix2-drag-held-over-chat") {
                WorkbenchScreen(
                    WorkbenchUi("crundi", Mosaic.split(Mosaic.Dir.Row, listOf(files, shell, chatPane).map { Mosaic.leaf(it.key) }), listOf(files, shell, chatPane).associateBy { it.key }, focused = chatPane.key),
                    WorkbenchActions.None, pager = rememberPagerState(2) { 3 },
                ) { v ->
                    if (v.kind == PaneKind.Chat) ChatScreen(ChatUi(chat, inPane = true), object : ChatActions {}) else Box(Modifier.fillMaxSize())
                }
            }
        } finally { PaneDrop.cancel(); PaneDrop.targets.clear() }
    }
}
