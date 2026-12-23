package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.BrowserPlaces
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.model.MediaLink
import mv.obitech.crundi.api.model.ServerBrowser
import mv.obitech.crundi.ui.browser.BrowserScreen
import mv.obitech.crundi.ui.browser.BrowserUi
import mv.obitech.crundi.ui.browser.BrzDevice
import mv.obitech.crundi.ui.browser.NewBrowser
import mv.obitech.crundi.ui.browser.ServerBrowsersScreen
import mv.obitech.crundi.ui.browser.ServerBrowsersState
import mv.obitech.crundi.ui.browser.Shot
import mv.obitech.crundi.ui.browser.brzFit
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneFrame
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workspace.media.MediaScreen
import mv.obitech.crundi.ui.workspace.media.MediaState
import mv.obitech.crundi.ui.workspace.media.MediaViewerScreen
import mv.obitech.crundi.ui.workspace.terminal.TermEmulator
import mv.obitech.crundi.ui.workspace.terminal.TermUpload
import mv.obitech.crundi.ui.workspace.terminal.TerminalScreen
import mv.obitech.crundi.ui.workspace.terminal.TerminalUi
import org.junit.Test

/** Terminals, Files, Git and Media at phone size, in the states that matter. */
class WorkspaceScreens : ScreenshotTest() {
    private val now = Instant.parse("2026-10-21T15:00:00Z")

    // ─── Terminals ───

    private fun shellSession(): TermEmulator {
        val e = TermEmulator(50, 36)
        val esc = "\u001b"
        e.write(
            "$esc[1;32mcrundi@dev$esc[0m:$esc[1;34m~/projects/crundi$esc[0m$ ls -la\r\n" +
                "total 248\r\n" +
                "drwxr-xr-x 12 crundi crundi  4096 Oct 21 14:02 $esc[1;34m.$esc[0m\r\n" +
                "-rw-r--r--  1 crundi crundi   412 Oct 20 09:11 .gitignore\r\n" +
                "drwxr-xr-x  6 crundi crundi  4096 Oct 21 13:40 $esc[1;34mandroid$esc[0m\r\n" +
                "-rwxr-xr-x  1 crundi crundi  1180 Oct 18 17:22 $esc[1;32mdeploy.sh$esc[0m\r\n" +
                "-rw-r--r--  1 crundi crundi  2210 Oct 21 11:05 package.json\r\n" +
                "drwxr-xr-x  4 crundi crundi  4096 Oct 21 14:00 $esc[1;34msrc$esc[0m\r\n" +
                "$esc[1;32mcrundi@dev$esc[0m:$esc[1;34m~/projects/crundi$esc[0m$ git status -sb\r\n" +
                "## $esc[32mdev$esc[0m...$esc[31morigin/dev$esc[0m [ahead 2]\r\n" +
                " $esc[31mM$esc[0m src/webapp.js\r\n" +
                "$esc[32mA$esc[0m  src/git-log.js\r\n" +
                "$esc[31m??$esc[0m scripts/test-git-log.mjs\r\n" +
                "$esc[1;32mcrundi@dev$esc[0m:$esc[1;34m~/projects/crundi$esc[0m$ node scripts/test-git-log.mjs\r\n" +
                "$esc[32mPASS$esc[0m  a repository with no commits has an empty history\r\n" +
                "$esc[32mPASS$esc[0m  all five commits, nothing more\r\n" +
                "$esc[32mPASS$esc[0m  newest first\r\n" +
                "$esc[33mWARN$esc[0m  $esc[2mgit is 2.43.0$esc[0m\r\n" +
                "$esc[38;5;141m256-colour$esc[0m and $esc[38;2;251;191;36mtruecolour$esc[0m $esc[7m inverse $esc[0m $esc[4munderline$esc[0m\r\n" +
                "\r\nall passed\r\n" +
                "$esc[1;32mcrundi@dev$esc[0m:$esc[1;34m~/projects/crundi$esc[0m$ ",
        )
        return e
    }

    @Test fun terminalShell() {
        val e = shellSession()
        shoot("terminals-terminal") {
            TerminalScreen(TerminalUi("Shell", "crundi · idle", DsDotKind.Ok, input = "git log --oneline -5"), e, e.version)
        }
    }

    @Test fun terminalCtrlAndExited() {
        val e = shellSession()
        e.write("exit\r\n[Process exited with code 0]\r\n")
        shoot("terminals-terminal-exited") {
            TerminalScreen(TerminalUi("Shell", "crundi · exited", DsDotKind.Idle, exited = 0, fontSize = 11), e, e.version)
        }
    }

    /** Inside a workbench pane: no top bar (the pane frame has it); the Select and scroll-to-bottom buttons; the input bar. */
    @Composable
    private fun InPane(content: @Composable () -> Unit) {
        Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(8.dp)) {
            PaneFrame(PaneView("t:t1", PaneKind.Terminal, "Shell", AgentState.Idle), PaneActions.None, Modifier.fillMaxSize(), focused = true) { content() }
        }
    }

    @Test fun terminalPane() {
        val e = shellSession()
        shoot("terminals-pane") { InPane { TerminalScreen(TerminalUi("Shell", input = "git log --oneline -5"), e, e.version, inPane = true, onSelect = {}, onAttach = {}) } }
    }

    @Test fun terminalPaneTools() {
        val e = shellSession()
        shoot("terminals-pane-keys") { InPane { TerminalScreen(TerminalUi("Shell", tools = true), e, e.version, inPane = true, onAttach = {}) } }
    }

    @Test fun terminalPaneRadial() {
        val e = shellSession()
        shoot("terminals-pane-radial") { InPane { TerminalScreen(TerminalUi("Shell"), e, e.version, inPane = true, onAttach = {}, ringAt = Offset(560f, 900f), ringOn = 5) } }
    }

    @Test fun terminalPaneSelect() {
        val e = shellSession()
        shoot("terminals-pane-select") { InPane { TerminalScreen(TerminalUi("Shell", selecting = true, upload = TermUpload("screenshot-login.png", 182_000, 410_000)), e, e.version, inPane = true, onAttach = {}) } }
    }

    @Test fun terminalPaneScrolledUp() {
        val e = shellSession()
        repeat(60) { e.write("\u001b[2m[build] :app:compilePlayDebugKotlin step $it\u001b[0m\r\n") }
        shoot("terminals-pane-scrolled") {
            InPane {
                // Scrolled into the scrollback: the round arrow back to the bottom shows.
                TerminalScreen(TerminalUi("Shell"), e, e.version, inPane = true, onAttach = {}, startAtTop = true)
            }
        }
    }

    // ─── Browsers ───

    /** A stand-in for the WebView: a page at the device's size, scaled and centred as the real one is. */
    @Composable
    private fun FakePage(dev: BrzDevice) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val (scale, left, top) = brzFit(dev, maxWidth.value, maxHeight.value)
            val w = if (dev.responsive) maxWidth else (dev.w * scale).dp
            val h = if (dev.responsive) maxHeight else (dev.h * scale).dp
            Column(Modifier.offset(left.dp, top.dp).size(w, h).background(Color.White)) {
                Box(Modifier.fillMaxWidth().height(56.dp * (if (dev.responsive) 1f else scale * 1.6f)).background(Color(0xFF111827)))
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Dhivo", style = DsType.PhTitlePhone.copy(color = Color(0xFF111827), fontSize = 22.sp))
                    Text("Groceries and household goods, delivered across Male' the same day.", style = DsType.Body.copy(color = Color(0xFF374151)))
                    repeat(4) { Box(Modifier.fillMaxWidth().height(70.dp).background(Color(0xFFF3F4F6), RoundedCornerShape(8.dp))) }
                }
            }
        }
    }

    private val page = BrowserUi(url = "https://dhivo.mv/", hint = null, canBack = true)

    // The phone's own browser now lives only in the workbench Browser pane (the Browsers tab lists Claude's).
    @Test fun browserFill() { onPhone(); shoot("browser-live") {
        BrowserScreen(page, {}, {}, {}, {}, {}, {}) { FakePage(it) }
    } }

    @Test fun browserDevice() { onPhone(); shoot("browser-live-device") {
        BrowserScreen(page.copy(device = 18, loading = true), {}, {}, {}, {}, {}, {}) { FakePage(it) }
    } }

    @Test fun browserPane() { onWide(); shoot("browsers-pane") {
        Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(8.dp)) {
            PaneFrame(PaneView("w:b", PaneKind.Browser, "Browser", cell = WbCell("b", PaneKind.Browser)), PaneActions.None, Modifier.fillMaxSize(), focused = true) {
                BrowserScreen(page.copy(device = 4, field = "dhivo.mv"), {}, {}, {}, {}, {}, {}) { FakePage(it) }
            }
        }
    } }

    /** A page as a browser's picture of it. */
    private fun picture(w: Int, h: Int, ground: Int, bar: Int): androidx.compose.ui.graphics.ImageBitmap {
        val b = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888)
        val c = android.graphics.Canvas(b)
        val p = android.graphics.Paint()
        c.drawColor(ground)
        p.color = bar
        c.drawRect(0f, 0f, w.toFloat(), h * 0.12f, p)
        for (i in 0 until 5) c.drawRect(w * 0.08f, h * (0.2f + i * 0.14f), w * (0.92f - (i % 3) * 0.18f), h * (0.28f + i * 0.14f), p)
        return b.asImageBitmap()
    }

    private data class Open(val s: ServerBrowsersState, val new: NewBrowser)

    private val open = Open(
        ServerBrowsersState(
            browsers = listOf(
                ServerBrowser("dhivo-web:checkout", "dhivo-web", "checkout", "https://dhivo.mv/checkout?step=2", 390, 844, "ready", on = "server", consoleLogCount = 3),
                ServerBrowser("crundi:default", "crundi", "default", "http://127.0.0.1:4711/app", 1280, 800, "ready", on = "server", consoleLogCount = 1),
                ServerBrowser("crundi:login-check", "crundi", "login-check", "https://dev.faruhaan.com/login", 1280, 800, "ready", on = "desktop"),
                ServerBrowser("crundi:docs", "crundi", "docs", "https://docs.example.com/", 820, 1180, "ready", on = "server"),
            ),
            places = BrowserPlaces(server = true, desktop = true), projects = mapOf("crundi" to "Crundi", "dhivo-web" to "Dhivo web"),
            shots = mapOf(
                "dhivo-web:checkout" to Shot(picture(390, 844, 0xFFF9FAFB.toInt(), 0xFF111827.toInt()), at = "14:32"),
                "crundi:default" to Shot(picture(1280, 800, 0xFF0E0F11.toInt(), 0xFF212226.toInt()), at = "14:31", busy = true),
                "crundi:docs" to Shot(error = "The page did not answer in time"),
            ),
        ),
        NewBrowser(url = "localhost:5173"),
    )

    @Test fun browsersPhone() { onPhone(1700); shoot("browsers-390") { ServerBrowsersScreen(open.s, open.new) } }
    @Test fun browsersWide() { onWide(); shoot("browsers-1280") { ServerBrowsersScreen(open.s, open.new) } }
    @Test fun browsersEmptyPhone() { onPhone(); shoot("browsers-empty-390") { ServerBrowsersScreen(ServerBrowsersState(emptyList(), BrowserPlaces(server = true))) } }
    @Test fun browsersEmptyWide() { onWide(); shoot("browsers-empty-1280") { ServerBrowsersScreen(ServerBrowsersState(emptyList(), BrowserPlaces(server = true))) } }
    @Test fun browsersLoading() { onPhone(); shoot("browsers-loading-390") { ServerBrowsersScreen(ServerBrowsersState()) } }
    @Test fun browsersFailed() { onPhone(); shoot("browsers-failed-390") { ServerBrowsersScreen(ServerBrowsersState(error = "The server cannot be reached. Check the connection and try again.")) } }

    // ─── Media ───

    private val media: List<MediaItem>
        get() = FakeApi.model<List<MediaItem>>("media-list", "items") + listOf(
            MediaItem("6b5c4d3e2f1a0b9c", "standup-2026-10-20.m4a", "audio/mp4", ".m4a", 1_920_331, "audio", "crundi", "crundi", null, "none", null, "2026-10-20T08:00:00.000Z", "/m/6b.m4a"),
            MediaItem("7c6d5e4f3a2b1c0d", "pairing-flow.mp4", "video/mp4", ".mp4", 8_302_114, "video", "crundi", "crundi", MediaLink("node", nodeId = "n1"), "alive", "Pairing by QR", "2026-10-19T11:00:00.000Z", "/m/7c.mp4"),
            MediaItem("8d7e6f5a4b3c2d1e", "backup-2026-09.tar.gz", "application/gzip", ".gz", 48_022_114, "other", null, null, MediaLink("task", taskId = "t9"), "deleted", "Old backup task", "2026-09-30T23:00:00.000Z", "/m/8d.gz"),
        )

    // The Media tab's own pictures are MediaScreens' (spec 7c, 3.3); these are the fake server's list.
    @Test fun mediaGrid() = shoot("media-grid-fake") { MediaScreen(MediaState("crundi", media)) }
    @Test fun mediaSearchEmpty() = shoot("media-no-match-fake") { MediaScreen(MediaState("crundi", media), search = androidx.compose.runtime.remember { mv.obitech.crundi.ui.ds.DsSearch("invoice-2025", open = true) }) }
    @Test fun mediaOther() = shoot("media-view-other-fake") { MediaViewerScreen(media, media.size - 1, {}, {}) }

    // The real routes through the NavHost, over the fake server.
    @Test fun throughTheApp() {
        for (a in listOf(Area.Git, Area.Files, Area.Media)) shoot("${a.key}-app") {
            CrundiApp(services = FakeServices.default(), host = Host.None, openRoute = a.key)
        }
    }
}
