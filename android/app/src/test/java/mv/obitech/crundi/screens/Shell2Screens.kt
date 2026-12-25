package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.time.Instant
import mv.obitech.crundi.api.AccountUsage
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.VoiceSpend
import mv.obitech.crundi.api.model.Usage
import mv.obitech.crundi.api.model.UsagePoint
import mv.obitech.crundi.api.model.UsageWindow
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.UsageChart
import mv.obitech.crundi.ui.operations.UsageEvents
import mv.obitech.crundi.ui.operations.usageChartModel
import mv.obitech.crundi.ui.operations.UsageSheet
import mv.obitech.crundi.ui.operations.UsageState
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.Connection
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.ProjectMenuRows
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.shell.ShellSheet
import mv.obitech.crundi.ui.shell.SwitcherItems
import mv.obitech.crundi.ui.shell.TelegramState
import mv.obitech.crundi.ui.shell.connWords
import mv.obitech.crundi.ui.shell.projectMarksLine
import mv.obitech.crundi.ui.shell.telegramLine
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The phase 2 shell (docs/build/redesign-2.md 8.2): the top bar, the meters and their sheet, the projects, More,
 * the jump list and the connection, on a phone (Pixel 7, 412 wide) and on a tablet (1000 wide, the desktop
 * shell, Q22). The workbench's own pictures are in Shell2Workbench*, the terminal's in Shell2TerminalScreens,
 * Icon… and the bubble in Shell2IconScreens and Shell2BubbleScreens.
 */
class Shell2Screens : ScreenshotTest() {
    private val data = FakeServices.shellData
    private val stale = data.copy(
        usage = data.usage!!.copy(stale = true, error = "429"),
        connection = Connection.Reconnecting,
        telegram = TelegramState(configured = true, connected = false),
    )

    private fun shell(name: String, d: ShellData = data, sheet: ShellSheet? = null, menuFor: String? = null) = shoot(name, services = FakeServices.default(d)) {
        ShellScaffold(d, Area.Workbench, showChrome = true, callbacks = ShellCallbacks(onVoice = {}), startSheet = sheet, startMenuFor = menuFor) {
            DsEmpty("The workbench", icon = "terminal", body = "Its panels are drawn in the workbench's own pictures.")
        }
    }

    // ─── Phone ───

    @Test fun top() = shell("shell2-top")
    @Test fun topStale() = shell("shell2-top-stale", stale)
    @Test fun projects() = shell("shell2-projects", sheet = ShellSheet.Projects)
    @Test fun projectMenu() = shell("shell2-project-menu", sheet = ShellSheet.ProjectMenu, menuFor = "crundi")
    @Test fun more() = shell("shell2-more", sheet = ShellSheet.More)
    /** More in full on a tall phone: Jump to…, the project's tools, This server, Widgets with each chip, then Things waiting on you, Telegram offline (with why) and What's new. */
    @Test @Config(qualifiers = "+w390dp-h1500dp") fun moreFull() = shell("shell2-more-full", stale.copy(connection = Connection.Connected), sheet = ShellSheet.More)
    @Test fun connection() = shell("shell2-connection", stale.copy(connection = Connection.Connected), sheet = ShellSheet.Connection)
    @Test fun noProject() = shell("shell2-no-project", data.copy(currentProject = null, projects = emptyList()))

    @Test fun metersSheet() = shoot("shell2-meters-sheet") { UsageSheet(usageState(), UsageEvents(), onDismiss = {}) }
    /** The whole sheet on a tall phone: the meters, the history with both lines on, Opus and Sonnet, the voice spend. */
    @Test @Config(qualifiers = "+w412dp-h1700dp") fun metersSheetFull() = shoot("shell2-meters-sheet-full") {
        UsageSheet(usageState().copy(showFive = true), UsageEvents(), onDismiss = {})
    }

    /** The read-out under a finger (spec 7c, 3.12, Usage): both lines, a finger three-quarters across; drawn in already (none in a picture). */
    @Test fun metersReadout() = shoot("shell2-meters-readout") {
        DsTheme {
            val st = usageState()
            val h = (st.history as Load.Ready).value
            val model = usageChartModel(h, "week", showWeek = true, showFive = true, now = st.now)
            Box(Modifier.padding(12.dp)) { UsageChart(model, drawIn = true, touchAt = 260f * androidx.compose.ui.platform.LocalDensity.current.density) }
        }
    }

    @Test fun jump() = shoot("shell2-jump") {
        CrundiApp(services = FakeServices.default(), host = Host.None, jumpOpenAtStart = true)
    }

    @Test fun liveApp() = shoot("shell2-app") { CrundiApp(services = FakeServices.default(), host = Host.None) }

    // ─── Tablet: the desktop shell (641 and wider) ───

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun topTablet() = shell("shell2-top-tablet")
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun topStaleTablet() = shell("shell2-top-stale-tablet", stale)
    @Test @Config(qualifiers = "+w1280dp-h800dp") fun topWideTablet() = shell("shell2-top-wide-tablet")
    @Test @Config(qualifiers = "+w700dp-h900dp") fun topNarrowTablet() = shell("shell2-top-narrow-tablet")
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun projectMenuTablet() = shoot("shell2-project-menu-tablet") {
        DsTheme {
            Box(Modifier.padding(24.dp)) {
                val p = data.projects[1]
                DsMenuPanel(title = p.name, description = projectMarksLine(p)) {
                    ProjectMenuRows(p, data, sheetRows = false, fromRail = true, callbacks = ShellCallbacks(), onClose = {}, onRemove = {})
                }
            }
        }
    }
    /** The switcher's and the connection's menus as panels (a floating menu is a window of its own, which a picture of the screen does not take). */
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun switcherTablet() = shoot("shell2-switcher-tablet") {
        DsTheme {
            Box(Modifier.padding(24.dp)) {
                DsMenuPanel(title = data.project?.name, description = projectMarksLine(data.project!!)) {
                    SwitcherItems(data, ShellCallbacks(), onClose = {}, onRemove = {})
                }
            }
        }
    }
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun connectionTablet() = shoot("shell2-connection-tablet") {
        DsTheme {
            Box(Modifier.padding(24.dp)) {
                DsMenuPanel(title = "Connection", description = listOfNotNull(connWords(data), telegramLine(stale)).joinToString("\n")) {}
            }
        }
    }
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun metersSheetTablet() = shoot("shell2-meters-sheet-tablet") { UsageSheet(usageState(), UsageEvents(), onDismiss = {}, phone = false) }
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun jumpTablet() = shoot("shell2-jump-tablet") {
        CrundiApp(services = FakeServices.default(), host = Host.None, jumpOpenAtStart = true)
    }
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun appTablet() = shoot("shell2-app-tablet") { CrundiApp(services = FakeServices.default(), host = Host.None) }

    /**
     * The sample the web's picture has (desktop-1440-usage-history.png): the five hours under pace, the week under it
     * now after running ahead early in the week (so the chart has both the over and the under band), Opus and
     * Sonnet, and the voice spend with no Admin key. The history is every 3 hours through the current week, with
     * the server's targets (weekOpt, fiveOpt) and resets, as GET /api/usage/history sends it.
     */
    private fun usageState(): UsageState {
        val now = FixedClock.NOW
        val hour = 3_600_000L
        fun iso(ms: Long) = Instant.ofEpochMilli(ms).toString()
        val weekReset = now + 2 * 86_400_000L + 2 * hour + 30 * 60_000L
        val fiveReset = now + hour + 59 * 60_000L + 30_000L
        val usage = Usage(
            fiveHour = UsageWindow(39, iso(fiveReset)),
            week = UsageWindow(61, iso(weekReset)),
            weekOpus = UsageWindow(48, iso(weekReset)),
            weekSonnet = UsageWindow(12, iso(weekReset)),
            fetchedAt = iso(now - 3 * 60_000L - 30_000L),
        )
        val weekStart = weekReset - 7 * 24 * hour
        val history = generateSequence(weekStart + hour) { it + 3 * hour }.takeWhile { it <= now }.map { at ->
            val gone = (at - weekStart).toDouble() / (now - weekStart)
            val weekOpt = ((at - weekStart).toDouble() / (7 * 24 * hour) * 100).toInt()
            var reset = fiveReset
            while (reset - 5 * hour > at) reset -= 5 * hour
            val fiveOpt = ((at - (reset - 5 * hour)).toDouble() / (5 * hour) * 100).toInt()
            UsagePoint(
                at = at, week = (61 * kotlin.math.sqrt(gone)).toInt(), weekOpt = weekOpt, weekReset = iso(weekReset),
                five = (fiveOpt * 0.7 + 8).toInt(), fiveOpt = fiveOpt, fiveReset = iso(reset),
            )
        }.toList()
        val voice = VoiceSettings(
            nextReset = "2027-01-01", deepgramNextReset = "2027-01-01",
            spend = VoiceSpend(claudeUsd = 0.0, deepgramUsd = 0.0, turns = 0),
        )
        return UsageState(Load.Ready(usage), Load.Ready(history), now = now, api = voice, account = AccountUsage(needsKey = true))
    }
}
