package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.PcPullRun
import mv.obitech.crundi.api.model.PullCommits
import mv.obitech.crundi.api.model.PullDestination
import mv.obitech.crundi.api.model.PullPreview
import mv.obitech.crundi.api.model.PullResult
import mv.obitech.crundi.api.model.PullRow
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.chats.PcPullActions
import mv.obitech.crundi.ui.chats.PcPullBody
import mv.obitech.crundi.ui.chats.PcPullUi
import mv.obitech.crundi.ui.chats.PcPulls
import mv.obitech.crundi.ui.chats.PullScreen
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * "Bring changes back" from a chat on a PC (capability "pc-pull"): the look
 * first, the bar, and how it ended, as a sheet over the chat, a dialog on a wide screen; on a narrow
 * phone (360 dp), in a bubble's short window, and for an older worker.
 */
class PcPullScreens : ScreenshotTest() {
    private val noChat = object : ChatActions {}
    private val pane = FakeApi.state.chats("crundi").first()
    private val pc = ChatPc(where = "worker:w1", name = "Studio PC", online = true, branch = "pc/studio-pc/d11dcb57")
    private val branch = PullDestination(kind = "branch", branch = "pc/studio-pc/d11dcb57", path = "/home/crundi/.config/crundi/data/workers/worktrees/demo/d11dcb5751055e30", project = "demo")
    private val folder = PullDestination(kind = "folder", rel = ".crundi/pc-changes/66f283511a8dff49/", path = "/home/crundi/projects/plain/.crundi/pc-changes/66f283511a8dff49", project = "plain")
    private val rows = listOf(
        PullRow("RELEASE.md", 16, "added"),
        PullRow("build/installer.nsh", 36, "changed"),
        PullRow("installers/setup-1.4.0.deb", 104857600, "added", large = true),
        PullRow("old-notes.txt", 0, "removed"),
        PullRow("renders/preview.bin", 3145728, "added"),
        PullRow("src/app.js", 72, "changed"),
        PullRow("web/node_modules/", 900, "added", dir = true, files = 300, cache = true, ticked = false),
    )
    private val preview = PullPreview(pc = "Studio PC", source = "git", commits = PullCommits(1, 329), rows = rows, destination = branch)
    private val open = PcPullActions(onOpen = {})
    private fun ui(screen: PullScreen, pcName: String = "Studio PC") = PcPullUi(pc = pcName, screen = screen)
    private fun going(state: String, received: Long, total: Long, files: Int = 3, canCancel: Boolean = true) =
        PullScreen.Going(PcPullRun(id = "u1", pc = "Studio PC", state = state, receivedBytes = received, totalBytes = total, files = files, canCancel = canCancel))

    /** As it opens over the page: a sheet at the foot of the phone, a dialog on a wide screen. */
    @Composable
    private fun Panel(ui: PcPullUi, a: PcPullActions) = InfoPanel(PcPulls.title(ui.pc)) { PcPullBody(ui, a) }

    @Composable
    private fun Over(content: @Composable () -> Unit) {
        Box(Modifier.fillMaxSize()) {
            ChatScreen(ChatUi(FakeApi.chat(0), pane = pane.copy(where = "worker:w1", pc = pc), pullOk = true), noChat)
            content()
        }
    }

    // The chat's bar in a workbench pane: the button, and what it says while a pull is under way on the server.
    // Full screen and in the bubble the PC is in the header's line and "Bring changes back" in its "…" sheet (3.13).
    @Test fun barOnTheChat() = shoot("chats-pc-pull-bar") {
        ChatScreen(ChatUi(FakeApi.chat(0), pane = pane.copy(where = "worker:w1", pc = pc), pullOk = true, inPane = true), noChat)
    }
    @Test fun barWhileBringing() = shoot("chats-pc-pull-bar-going") {
        ChatScreen(ChatUi(FakeApi.chat(0), pane = pane.copy(where = "worker:w1", pc = pc.copy(pulling = true)), pullOk = true, inPane = true), noChat)
    }
    /** Full screen: "on Studio PC" and "bringing back from Studio PC" in the header's line. */
    @Test fun headerWhileBringing() = shoot("chats-pc-pull-header-going") {
        ChatScreen(ChatUi(FakeApi.chat(0), pane = pane.copy(where = "worker:w1", pc = pc.copy(pulling = true)), pullOk = true), noChat)
    }

    @Test fun asking() = shoot("chats-pc-pull-asking") { Over { Panel(ui(PullScreen.Asking), open) } }

    @Test fun preview() = shoot("chats-pc-pull-preview") {
        Over { Panel(PcPulls.tick(ui(PullScreen.Preview(preview)), "installers/setup-1.4.0.deb", false), open) }
    }

    @Config(qualifiers = "w1280dp-h800dp-mdpi")
    @Test fun previewWide() = shoot("chats-pc-pull-preview-1280") { Over { Panel(ui(PullScreen.Preview(preview)), open) } }

    /** 360 dp wide: long names wrap, the marks and sizes stay on the row, nothing runs off. */
    @Config(qualifiers = "w360dp-h640dp-xhdpi")
    @Test fun previewNarrow() = shoot("chats-pc-pull-preview-360") {
        val long = rows + listOf(
            PullRow("docs/guides/getting-started-with-a-rather-long-folder-name/chapter-01-notes-about-everything.md", 10, "added"),
            PullRow("packages/desktop-client/src/components/settings/AdvancedNetworkProxyConfigurationPanel.generated.tsx", 20971520, "changed", large = true),
            PullRow("apps/mobile/android/app/build/intermediates/merged_native_libs/", 734003200, "added", dir = true, files = 1204, cache = true, ticked = false),
        )
        Over { Panel(ui(PullScreen.Preview(preview.copy(rows = long.sortedBy { it.path }))), open) }
    }

    /** A bubble's short window and a long list: the list scrolls, the totals and the buttons stay on screen. */
    @Config(qualifiers = "w390dp-h520dp-xhdpi")
    @Test fun previewShortWindowLongList() = shoot("chats-pc-pull-preview-short") {
        val many = (1..40).map { PullRow("docs/guides/chapter-%02d-notes.md".format(it), 10L * it, "added") } + rows
        Panel(ui(PullScreen.Preview(preview.copy(rows = many.sortedBy { it.path }))), PcPullActions())
    }

    @Test fun nothing() = shoot("chats-pc-pull-nothing") { Over { Panel(ui(PullScreen.Nothing), open) } }

    @Test fun olderWorker() = shoot("chats-pc-pull-older-worker") {
        Over { Panel(ui(PullScreen.OldWorker("The PC app on Old Laptop needs an update to show what would come back and let you choose. You can still bring everything back.", branch.copy(branch = "pc/old-laptop/67ef19ca")), "Old Laptop"), open) }
    }

    @Test fun progress() = shoot("chats-pc-pull-progress") { Over { Panel(ui(going("running", 1572864, 4054726)), open) } }

    @Config(qualifiers = "w360dp-h640dp-xhdpi")
    @Test fun progressNarrow() = shoot("chats-pc-pull-progress-360") { Over { Panel(ui(going("running", 1572864, 4054726)), open) } }

    /** An older worker does not say how much is coming: what has arrived, no total. */
    @Test fun progressTotalUnknown() = shoot("chats-pc-pull-progress-unknown") {
        Over { Panel(ui(going("running", 524288, 0, files = -1), "Old Laptop"), open) }
    }

    /** All here, being put in place: Cancel is no longer offered. */
    @Test fun applying() = shoot("chats-pc-pull-applying") { Over { Panel(ui(going("applying", 4054726, 4054726, canCancel = false)), open) } }

    /** The server is not answering just now: the bar stays, and says it waits. */
    @Test fun waitingForTheServer() = shoot("chats-pc-pull-waiting") {
        Over { Panel(ui(going("running", 1572864, 4054726)).copy(waiting = true), open) }
    }

    @Test fun cancelled() = shoot("chats-pc-pull-cancelled") {
        Over { Panel(ui(PullScreen.Cancelled("Nothing was changed on the server; the work is still on Studio PC.")), open) }
    }

    @Test fun doneToABranch() = shoot("chats-pc-pull-done") {
        Over { Panel(ui(PullScreen.Done(PullResult(ok = true, text = "Brought back 1 commit, 4 files, 3.9 MB, to branch pc/studio-pc/d11dcb57.", leftText = "Left on Studio PC: 302 files, 100 MB.", destination = branch))), open) }
    }

    /** A project without git, in a bubble: no Files there, so the path is shown to copy. */
    @Config(qualifiers = "w360dp-h640dp-xhdpi")
    @Test fun doneToAFolderInABubble() = shoot("chats-pc-pull-done-folder-bubble") {
        Over { Panel(ui(PullScreen.Done(PullResult(ok = true, text = "Brought back 2 files, 34 B, to .crundi/pc-changes/66f283511a8dff49/.", leftText = "Left on Studio PC: 1 file.", destination = folder))), PcPullActions()) }
    }

    @Test fun serverRestarted() = shoot("chats-pc-pull-server-restarted") {
        Over { Panel(ui(PullScreen.Failed(PcPulls.lost("Studio PC", false))), open) }
    }
}
