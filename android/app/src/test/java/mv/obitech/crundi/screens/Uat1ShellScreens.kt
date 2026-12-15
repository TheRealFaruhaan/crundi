package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.components.EmptyState
import mv.obitech.crundi.ui.ds.DsJumpList
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.ProjectMenuRows
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.shell.ShellSheet
import mv.obitech.crundi.ui.shell.jumpGroups
import mv.obitech.crundi.ui.shell.projectMarksLine
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * UAT round 1's shell fixes, pictured (uat1-*): the tablet rail's Inbox with its count (F149), the top bar folding
 * by the window's width (F151, F213: the pace word and reset from 900, the full labels and the connection's word
 * from 740, the name truncating), More with its chevron (F153), the jump list's project pictures (F155), the
 * letters tile's edge on --bg2 (F232), and Icon… waiting for the server's word (F182).
 */
class Uat1ShellScreens : ScreenshotTest() {
    private val data = FakeServices.shellData

    private fun shell(name: String, d: ShellData = data, sheet: ShellSheet? = null, menuFor: String? = null) = shoot(name, services = FakeServices.default(d)) {
        ShellScaffold(d, Area.Workbench, showChrome = true, callbacks = ShellCallbacks(onVoice = {}), startSheet = sheet, startMenuFor = menuFor) {
            EmptyState("terminal", "The workbench", body = "Its panels are drawn in the workbench's own pictures.")
        }
    }

    @Test @Config(qualifiers = "+w1280dp-h800dp") fun top1280() = shell("uat1-top-1280-tablet")
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun top1000() = shell("uat1-top-1000-tablet")
    @Test @Config(qualifiers = "+w800dp-h1280dp") fun top800() = shell("uat1-top-800-tablet")
    @Test @Config(qualifiers = "+w700dp-h1000dp") fun top700() = shell("uat1-top-700-tablet")
    // The fold rule (F243): fresh and stale, with approvals and two chips, at the widths the Director named.
    private val stale = data.copy(usage = data.usage!!.copy(stale = true, error = "429"))
    @Test @Config(qualifiers = "+w641dp-h1000dp") fun top641() = shell("uat1-top-641-tablet")
    @Test @Config(qualifiers = "+w641dp-h1000dp") fun top641Stale() = shell("uat1-top-641-stale-tablet", stale)
    @Test @Config(qualifiers = "+w760dp-h1000dp") fun top760() = shell("uat1-top-760-tablet")
    @Test @Config(qualifiers = "+w760dp-h1000dp") fun top760Stale() = shell("uat1-top-760-stale-tablet", stale)
    @Test @Config(qualifiers = "+w800dp-h1280dp") fun top800Stale() = shell("uat1-top-800-stale-tablet", stale)
    @Test @Config(qualifiers = "+w900dp-h1000dp") fun top900() = shell("uat1-top-900-tablet")
    @Test @Config(qualifiers = "+w900dp-h1000dp") fun top900Stale() = shell("uat1-top-900-stale-tablet", stale)
    @Test @Config(qualifiers = "+w1024dp-h800dp") fun top1024() = shell("uat1-top-1024-tablet")
    @Test @Config(qualifiers = "+w1024dp-h800dp") fun top1024Stale() = shell("uat1-top-1024-stale-tablet", stale)
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun app() = shoot("uat1-app-tablet") { CrundiApp(services = FakeServices.default(), host = Host.None) }

    @Test fun projects() = shell("uat1-projects", sheet = ShellSheet.Projects)
    @Test fun jump() = shoot("uat1-jump") { CrundiApp(services = FakeServices.default(), host = Host.None, jumpOpenAtStart = true) }
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun jumpTablet() = shoot("uat1-jump-tablet") { CrundiApp(services = FakeServices.default(), host = Host.None, jumpOpenAtStart = true) }

    /** The jump list's Projects group: each project's own picture at 16 (its letters here), "Open" for the open one (F155). */
    @Test fun jumpProjects() = shoot("uat1-jump-projects") {
        val groups = jumpGroups(emptyList(), emptyList(), emptyList(), data.projects, "crundi", emptyList())
        DsTheme { DsJumpList(groups, onGo = {}, onDismiss = {}) }
    }
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun jumpProjectsTablet() = shoot("uat1-jump-projects-tablet") {
        val groups = jumpGroups(emptyList(), emptyList(), emptyList(), data.projects, "crundi", emptyList())
        DsTheme { DsJumpList(groups, onGo = {}, onDismiss = {}) }
    }

    /** Before the server's handshake: Icon… waits, saying so. */
    @Test fun projectMenuChecking() = shell("uat1-project-menu-checking", data.copy(serverVersion = "", capabilities = emptySet()), sheet = ShellSheet.ProjectMenu, menuFor = "crundi")
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun projectMenuCheckingTablet() = shoot("uat1-project-menu-checking-tablet") {
        val d = data.copy(serverVersion = "", capabilities = emptySet())
        val p = d.projects[0]
        DsTheme {
            Box(Modifier.padding(24.dp)) {
                DsMenuPanel(title = p.name, description = projectMarksLine(p)) {
                    ProjectMenuRows(p, d, sheetRows = false, fromRail = true, callbacks = ShellCallbacks(), onClose = {}, onRemove = {})
                }
            }
        }
    }
}
