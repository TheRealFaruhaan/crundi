package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import mv.obitech.crundi.ui.browser.BrowserPane
import mv.obitech.crundi.ui.chats.ChatRoute
import mv.obitech.crundi.ui.chats.ParkedChatPreview
import mv.obitech.crundi.ui.panels.PanelPane
import mv.obitech.crundi.ui.planning.PlanningPane
import mv.obitech.crundi.ui.workspace.files.FilesRoute
import mv.obitech.crundi.ui.workspace.git.GitRoute
import mv.obitech.crundi.ui.workspace.media.MediaRoute
import mv.obitech.crundi.ui.workspace.terminal.TerminalPreview
import mv.obitech.crundi.ui.workspace.terminal.TerminalRoute

/**
 * What each kind of pane shows: the area screens, reused inside the pane.
 * One line per kind, and each line belongs to the kind's owner (see
 * android-architecture.md): change your own line to point at your pane
 * screen; leave the others. Inside, LocalPane says the screen is in a pane
 * (leave out a header the frame already draws; honour fontScale).
 */
@Composable
fun PaneBody(v: PaneView, wb: WorkbenchController) {
    key(wb.refreshes[v.key] ?: 0) {
      PaneBodyBox {
        // A chat, and a parked chat with a conversation, are the chat screen at one place in the composition: the
        // parked one draws its card there (SleepingChat), Peek shows its composer, and a send from Peek that wakes
        // it carries on as the pane turns back into a live chat. Its resume goes through the workbench (resumeNow),
        // which keeps the slot if it comes back under another id.
        val chatId = v.paneId?.takeIf { v.kind == PaneKind.Chat || (v.kind == PaneKind.Parked && v.parkedAs == PaneKind.Chat && v.pane?.hasSession == true) }
        if (chatId != null) {
            val resumeIn = remember(wb, v) { PaneResume({ _, mode, carry -> wb.resumeNow(v, mode, carry) }, wb::takeCarry) }
            CompositionLocalProvider(LocalPaneResume provides resumeIn) { ChatRoute(chatId) }                // ui.chats
        } else when (v.kind) {
            PaneKind.Chat -> {}
            PaneKind.Terminal -> TerminalRoute(v.paneId!!)                                  // ui.workspace
            // A parked pane runs nothing: a drop there is refused with "Resume this pane first" (DropKind.Parked).
            PaneKind.Parked -> Box(Modifier.fillMaxSize().paneDropTarget("parked:" + v.key, DropKind.Parked)) {
              ParkedBody(
                v.pane, { mode -> wb.resume(v, mode) }, busy = wb.resumingMode[v.key], error = wb.resumeErrors[v.key],
                onDismissError = { wb.resumeErrors.remove(v.key) },
                preview = {
                  val id = v.paneId
                  when {
                      id == null -> GhostLines()
                      v.parkedAs == PaneKind.Chat -> ParkedChatPreview(id)   // ui.chats
                      else -> TerminalPreview(id)                          // ui.workspace
                  }
                },
              )
            } // Lead
            PaneKind.Pending -> {
                LaunchedEffect(v.key) { wb.watchChatPlaces() }
                TerminalLauncher(
                    { wb.pick(v.key, it) }, busy = wb.launching[v.key] == true, error = wb.launchErrors[v.key],
                    places = wb.chatPlaces, where = wb.chatWhere[v.key].orEmpty(), onWhere = { wb.chooseWhere(v.key, it) },
                    last = wb.lastMode, collaborator = wb.collaborator,
                )
            } // Lead
            PaneKind.Files -> FilesRoute()                                                  // ui.workspace
            PaneKind.Git -> GitRoute()                                                      // ui.workspace
            PaneKind.Media -> MediaRoute()                                                  // ui.workspace
            PaneKind.Browser -> BrowserPane(v.cell)            // ui.workspace (WebView exception)
            PaneKind.Kanban -> PlanningPane(v)                                              // ui.planning
            PaneKind.Notes -> PlanningPane(v)                                               // ui.planning (picker, then one page: data pageId)
            PaneKind.MindMap -> PlanningPane(v)                                             // ui.planning
            PaneKind.Factory -> PlanningPane(v)                                             // ui.planning (the project's factory: its live graph during a run)
            PaneKind.Panel -> PanelPane(v.cell)                  // ui.operations (WebView exception)
        }
      }
    }
}

/**
 * What every pane's body sits in (PaneBody's, and the tests' through it). Nothing here takes a touch from the
 * pane's content (Issue 10): a wrapper that marked every move used, even a finger's tremble, cancelled the taps
 * inside a terminal (its input, Select, the key tray, Send), for a tap is dropped when anything marks its pointer
 * used. Sideways swiping between panels is gone (Issue 5c), so nothing above needs keeping out.
 */
@Composable
fun PaneBodyBox(content: @Composable () -> Unit) {
    Box { content() }
}
