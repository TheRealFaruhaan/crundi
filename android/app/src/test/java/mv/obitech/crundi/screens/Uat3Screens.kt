package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatSheet
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.components.EmptyState
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.UsageEvents
import mv.obitech.crundi.ui.operations.UsageSheet
import mv.obitech.crundi.ui.operations.UsageState
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workbench.LaunchMode
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneFrame
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneSheetRows
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.PendingCell
import mv.obitech.crundi.ui.workbench.TerminalLauncher
import mv.obitech.crundi.ui.workbench.WorkbenchActions
import mv.obitech.crundi.ui.workbench.WorkbenchScreen
import mv.obitech.crundi.ui.workbench.WorkbenchUi
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * UAT round 3's Android fixes, pictured (uat3-*): the launcher's last-used dot (F325); "last known" in words after
 * the tablet's stacked meters (F330); "Planning" as the first line of the phone's pane sheet and the bubble's
 * sheet, and the plan pill in the bubble's header wider than a phone (F334); Retry where usage failed (F344).
 */
class Uat3Screens : ScreenshotTest() {
    private val services = FakeServices.default(
        FakeServices.shellData.copy(capabilities = setOf("chat-secret-preauth", "chat-aside", WorkersApi.PULL_CAPABILITY)),
    )

    // ─── F325: the launcher marks the last-used mode ───

    private val pending = PaneView.ofPending(PendingCell("n1"))

    @Test fun launcherLastUsed() = shoot("uat3-launcher-last-chat", services) {
        PaneFrame(pending, PaneActions.None, Modifier.fillMaxSize(), focused = true) { TerminalLauncher({}, last = LaunchMode.Chat) }
    }
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun launcherLastUsedTablet() = shoot("uat3-launcher-last-skip-tablet", services) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(8.dp)) {
            PaneFrame(pending, PaneActions.None, Modifier.fillMaxSize()) { TerminalLauncher({}, last = LaunchMode.TerminalSkip) }
        }
    }

    // ─── F330: "last known" in words at every tablet width ───

    private val data = FakeServices.shellData
    private val stale = data.copy(usage = data.usage!!.copy(stale = true, error = "429"))
    private fun shell(name: String, d: ShellData) = shoot(name, services = FakeServices.default(d)) {
        ShellScaffold(d, Area.Workbench, showChrome = true, callbacks = ShellCallbacks(onVoice = {})) {
            EmptyState("terminal", "The workbench", body = "Its panels are drawn in the workbench's own pictures.")
        }
    }
    @Test @Config(qualifiers = "+w641dp-h1000dp") fun top641Stale() = shell("uat3-top-641-stale-tablet", stale)
    @Test @Config(qualifiers = "+w700dp-h1000dp") fun top700Stale() = shell("uat3-top-700-stale-tablet", stale)
    @Test @Config(qualifiers = "+w760dp-h1000dp") fun top760Stale() = shell("uat3-top-760-stale-tablet", stale)

    // ─── F334: "Planning" where no pill is drawn ───

    private val planning = PaneView(
        "t:c1", PaneKind.Chat, "Phase 2: Android shell", AgentState.Working,
        pane = Pane("c1", "crundi", "Phase 2: Android shell", agentState = "working", status = "running", permissionMode = "plan"),
    )

    /** The phone's pane sheet starts with what the pill would say, then a line. */
    @Test fun paneSheetPlanning() = shoot("uat3-pane-sheet-planning", services) {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(WorkbenchUi("crundi", Mosaic.leaf(planning.key), mapOf(planning.key to planning), focused = planning.key), WorkbenchActions.None) {
                Text("Claude is working a plan out.", style = CrundiType.Body.copy(color = CrundiColors.TextSecondary), modifier = Modifier.padding(14.dp))
            }
            Box(Modifier.fillMaxSize().background(DsColors.Scrim))
            DsTheme {
                DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = planning.title) { PaneSheetRows(planning, PaneActions.None) }
            }
        }
    }

    private val noChat = object : ChatActions {}
    private val bubbleHost = object : Host { override val isBubble = true }
    private fun planningChat(): ChatUi {
        val row = FakeApi.state.chats("crundi").first().copy(permissionMode = "plan")
        return ChatUi(FakeApi.chat(0).copy(state = AgentState.Working, permissionMode = "plan"), pane = row, isBubble = true, asideOk = true)
    }

    /** The bubble on a phone: no pill; its sheet starts with "Plan mode: Claude is working one out". */
    @Test fun bubbleMenuPlanning() = shoot("uat3-bubble-menu-planning", host = bubbleHost) { ChatScreen(planningChat().copy(sheet = ChatSheet.Menu), noChat) }
    /** Wider than a phone the bubble's header has the plan pill before "…", as the compact page's from 641. */
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun bubblePillTablet() = shoot("uat3-bubble-pill-tablet", host = bubbleHost) { ChatScreen(planningChat(), noChat) }

    // ─── F344: Retry where usage failed to load ───

    @Test @Config(qualifiers = "+w390dp-h1000dp") fun usageFailed() = shoot("uat3-usage-failed") {
        UsageSheet(UsageState(Load.Failed("Usage API returned 429"), Load.Ready(emptyList())), UsageEvents(), onDismiss = {})
    }
}
