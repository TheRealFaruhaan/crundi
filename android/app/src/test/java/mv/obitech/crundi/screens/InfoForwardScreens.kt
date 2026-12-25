package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import mv.obitech.crundi.api.model.Collaborators
import mv.obitech.crundi.api.model.DockerForward
import mv.obitech.crundi.api.model.DockerForwardContainer
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.api.model.Forwards
import mv.obitech.crundi.api.model.MaintenanceTask
import mv.obitech.crundi.api.model.NetAddress
import mv.obitech.crundi.api.model.NetInterface
import mv.obitech.crundi.api.model.ServerLog
import mv.obitech.crundi.api.model.Stats
import mv.obitech.crundi.api.model.StatsHistory
import mv.obitech.crundi.api.model.Tunnels
import mv.obitech.crundi.api.model.UsagePoint
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.operations.ADD_FORWARD_WORDS
import mv.obitech.crundi.ui.operations.AddForwardForm
import mv.obitech.crundi.ui.operations.ForwardForm
import mv.obitech.crundi.ui.operations.InfoJump
import mv.obitech.crundi.ui.operations.InfoProject
import mv.obitech.crundi.ui.operations.InfoScreen
import mv.obitech.crundi.ui.operations.InfoState
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.NetSample
import mv.obitech.crundi.ui.operations.UsageChart
import mv.obitech.crundi.ui.operations.infoForwardForm
import mv.obitech.crundi.ui.operations.usageChartModel
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Test
import org.robolectric.annotation.Config
import java.time.Instant
import kotlin.math.sin

/** What Info's pictures are drawn from: the fixtures, with the machine busy enough to show its colours. */
internal object InfoFixture {
    /** 2026-10-18 11:20 UTC: Aisha's access has a day left, Ibrahim's has ended. */
    const val NOW = 1792322400000L

    val server = FakeApi.state
    private val raw: Stats = FakeApi.model("stats")
    val stats: Stats = raw.copy(system = raw.system!!.let { s ->
        s.copy(
            cpu = s.cpu.copy(overall = 64.0, cores = listOf(71.0, 58.0, 82.0, 45.0)),
            mem = s.mem.copy(swapTotal = 2_147_483_648, swapUsed = 1_932_735_283),
            history = StatsHistory(
                cpu = (0 until 40).map { 40.0 + 24 * sin(it / 4.0) + it * 0.4 },
                mem = (0 until 40).map { 41.0 + it * 0.05 },
            ),
            interfaces = listOf(
                NetInterface("eth0", listOf(NetAddress("203.0.113.24", "IPv4"), NetAddress("2001:db8:3c4d::24", "IPv6"))),
                NetInterface("docker0", listOf(NetAddress("172.17.0.1", "IPv4"))),
            ),
        )
    })
    val net = (0 until 40).map { NetSample(raw.system!!.at - (40 - it) * 2000L, 18000 + 9000 * sin(it / 3.0), 9000 + 3000 * sin(it / 5.0)) }

    private val people: Collaborators = FakeApi.model("collaborators")
    val collab: Collaborators = people.copy(collaborators = people.collaborators.map {
        if (it.name == "Aisha") it.copy(allowedDomains = listOf("registry.npmjs.org", "api.github.com")) else it
    } + people.collaborators.first().copy(id = "c0ll4b0r4t0r0003", project = "crundi", branch = "collab/aisha-crundi", revoked = true))
    val tunnel: Tunnels = FakeApi.model("tunnel")
    val logs: List<ServerLog> = FakeApi.model<List<ServerLog>>("server-logs", "logs") + listOf(
        ServerLog(NOW - 60_000, "info", "[services] crundi:docs started (pid 48121)"),
        ServerLog(NOW - 40_000, "info", "[chat] a1b2c3d4 turn ended in 41s, 18.2k tokens"),
        ServerLog(NOW - 30_000, "warn", "[forwards] old-demo: nothing answers on 4900"),
        ServerLog(NOW - 20_000, "error", "[forwards] ledger-api: the container is unhealthy"),
        ServerLog(NOW - 5_000, "info", "[push] sent 1 notification to Pixel 7"),
    )
    val tasks = listOf(
        MaintenanceTask("npm-cache", "npm cache", "Downloaded packages npm keeps for reinstalls.", bytes = 1_288_490_188),
        MaintenanceTask("journal", "System journal", "Old logs kept by systemd.", elevated = true, bytes = 402_653_184),
        MaintenanceTask(
            "docker-system-prune", "Stopped containers and networks",
            "A full docker system prune. Removes every stopped container on this machine, other projects' included, plus unused networks.",
            danger = true, bytes = 12_582_912, details = listOf("ledger-migrate-1", "old-demo-web-1"),
        ),
        MaintenanceTask(
            "docker-build-cache", "Docker build cache", "Layers kept to make rebuilds fast. Removing them frees the most space; the next build is slower.",
            available = false, reason = "Docker is installed but does not answer",
        ),
    )

    private val fwd: Forwards = FakeApi.model("forwards")
    val forwards = fwd.forwards + listOf(
        Forward("pg", 5432, "path", description = "Postgres admin", project = "ledger", url = "https://dev.faruhaan.com/tunnel/pg/"),
        Forward("old-demo", 4900, "path", description = "Demo for the client", url = "https://dev.faruhaan.com/tunnel/old-demo/"),
        Forward("kuma", 3001, "subdomain", watch = true, url = "https://kuma.dev.faruhaan.com"),
    )
    val behind = mapOf(
        "docs" to DockerForward("docs", 4811, "subdomain", false, "https://docs.dev.faruhaan.com", "crundi", null, listening = true, state = "other"),
        "ledger-api" to DockerForward("ledger-api", 4815, "path", true, "", "ledger", DockerForwardContainer("3c4d", "ledger-api-1", "running", true, "unhealthy", "ledger"), true, "container"),
        "pg" to DockerForward("pg", 5432, "path", false, "", "ledger", DockerForwardContainer("8f7e", "ledger-db-1", "running", true, "healthy", "ledger"), true, "container"),
        "old-demo" to DockerForward("old-demo", 4900, "path", false, "", "", null, false, "orphaned"),
        "kuma" to DockerForward("kuma", 3001, "subdomain", false, "", "", DockerForwardContainer("9a8b", "uptime-kuma", "paused", false, "", "monitoring"), false, "stopped"),
    )

    val project = server.projects.first().let { p ->
        val svcs = server.servicesOf(p.alias)
        InfoProject(p, true, svcs.size, svcs.count { it.status == "running" }, chats = 2)
    }

    fun info(p: InfoProject? = project) = InfoState(
        project = p,
        stats = Load.Ready(stats),
        net = net,
        tasks = Load.Ready(tasks),
        collab = Load.Ready(collab),
        tunnel = Load.Ready(tunnel),
        logs = Load.Ready(logs),
        forwards = Load.Ready(forwards),
        behind = behind,
        domain = fwd.domain,
        subdomains = true,
        projects = server.projects,
        signInUrl = "https://dev.faruhaan.com",
        now = NOW,
    )
}

/** A form or a question where it stands: a sheet at the foot of a phone, a dialog in the middle of a wide screen. */
@Composable
internal fun InfoPanel(title: String, description: String? = null, content: @Composable () -> Unit) = DsTheme {
    val phone = LocalConfiguration.current.screenWidthDp <= DsDimens.PhoneMaxWidth.value
    Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = if (phone) Alignment.BottomCenter else Alignment.Center) {
        if (phone) DsSheetSurface(Modifier.fillMaxWidth(), title = title, description = description, form = true, dialog = true) { content() }
        else DsDialogPanel(title, {}, description = description, closeButton = false) { content() }
    }
}

/**
 * Info's Forwards (spec 7c 3.12: no screen of their own), the shared add-forward form, and the usage chart's
 * read-out, on the phone and at 1280.
 */
class InfoForwardScreens : ScreenshotTest() {
    private val st = InfoFixture.info()

    /** Opened from an old Forwards link: Info scrolled to its Forwards, grouped by what is behind each. */
    @Test fun forwards() = shoot("info-forwards") { InfoScreen(st, jump = InfoJump.Forwards) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun forwardsWide() = shoot("info-forwards-wide") { InfoScreen(st, jump = InfoJump.Forwards) }

    @Test fun addForward() = shoot("info-add-forward") {
        InfoPanel("Add a forward", ADD_FORWARD_WORDS) { AddForwardForm(infoForwardForm(st), {}, { _, _ -> }) }
    }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun addForwardWide() = shoot("info-add-forward-wide") {
        InfoPanel("Add a forward to port 5173", ADD_FORWARD_WORDS) { AddForwardForm(infoForwardForm(st).copy(port = 5173, name = "vite"), {}, { _, _ -> }) }
    }
    /** A server with no domain for subdomains: the choice is there, greyed, saying why. */
    @Test fun addForwardNoSubdomain() = shoot("info-add-forward-no-subdomain") {
        InfoPanel("Add a forward", ADD_FORWARD_WORDS) {
            AddForwardForm(ForwardForm(subdomainWhy = "Subdomains need a domain with a wildcard certificate: set one up in Settings.", port = 4700), {}, { _, _ -> })
        }
    }

    /** The usage chart with a finger on it: "37%, target 40%", the time as "20 Dec, 20:20". */
    @Test fun usageReadout() = shoot("info-usage-readout") { Readout() }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun usageReadoutWide() = shoot("info-usage-readout-wide") { Readout() }

    @Composable
    private fun Readout() = DsTheme {
        val hour = 3_600_000L
        val now = FixedClock.NOW
        val weekReset = now + 2 * 86_400_000L + 2 * hour
        val weekStart = weekReset - 7 * 24 * hour
        val points = generateSequence(weekStart + hour) { it + 3 * hour }.takeWhile { it <= now }.map { at ->
            val gone = (at - weekStart).toDouble() / (now - weekStart)
            UsagePoint(at = at, week = (61 * kotlin.math.sqrt(gone)).toInt(), weekOpt = ((at - weekStart).toDouble() / (7 * 24 * hour) * 100).toInt(), weekReset = Instant.ofEpochMilli(weekReset).toString())
        }.toList()
        val model = usageChartModel(points, "week", showWeek = true, showFive = false, now = now)
        val w = LocalConfiguration.current.screenWidthDp.coerceAtMost(720)
        Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(DsDimens.S3)) {
            UsageChart(model, Modifier.fillMaxWidth(), drawIn = true, touchAt = w * 0.55f * LocalDensity.current.density)
        }
    }
}
