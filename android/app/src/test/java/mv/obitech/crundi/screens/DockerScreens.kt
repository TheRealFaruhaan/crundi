package mv.obitech.crundi.screens

import mv.obitech.crundi.api.model.Container
import mv.obitech.crundi.api.model.ContainerDetail
import mv.obitech.crundi.api.model.DockerDisk
import mv.obitech.crundi.api.model.DockerEngine
import mv.obitech.crundi.api.model.DockerForward
import mv.obitech.crundi.api.model.DockerForwardContainer
import mv.obitech.crundi.api.model.DockerImage
import mv.obitech.crundi.api.model.DockerJob
import mv.obitech.crundi.api.model.DockerNetwork
import mv.obitech.crundi.api.model.DockerPort
import mv.obitech.crundi.api.model.DockerStack
import mv.obitech.crundi.api.model.DockerStats
import mv.obitech.crundi.api.model.DockerStatus
import mv.obitech.crundi.api.model.DockerVolume
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.api.model.Forwards
import mv.obitech.crundi.ui.operations.ContainerScreen
import mv.obitech.crundi.ui.operations.ContainerState
import mv.obitech.crundi.ui.operations.ContainerTab
import mv.obitech.crundi.ui.operations.DockerScreen
import mv.obitech.crundi.ui.operations.DockerState
import mv.obitech.crundi.ui.operations.DockerView
import mv.obitech.crundi.ui.operations.JobView
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.LogLine
import mv.obitech.crundi.ui.operations.ShellView
import mv.obitech.crundi.ui.operations.StatSample
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The Docker tab and a container's page on the design system (spec 7c 3.7): the phone and 1280, each view, a stack
 * folded beside one unfolded, the forwards with a filter, not installed, failed, a job's drawer, and a container's
 * Overview (its ports with their addresses) and Logs with the filter's matches marked.
 */
class DockerScreens : ScreenshotTest() {
    private val now = 1792581000000L
    private val forwards: Forwards = FakeApi.model("forwards")

    private val containers: List<Container> = FakeApi.model<List<Container>>("docker-containers", "containers") + listOf(
        Container("3c4d5e6f7a8b", name = "ledger-api-1", image = "ghcr.io/faruhaan/ledger-api:2.4", state = "running", status = "Up 6 days (unhealthy)", health = "unhealthy",
            running = true, project = "ledger", service = "api", ports = listOf(DockerPort("0.0.0.0", 4815, 8080)),
            stats = DockerStats(1, 1.9, 4, 100663296, 8589934592)),
        Container("9a8b7c6d5e4f", name = "uptime-kuma", image = "louislam/uptime-kuma:1", state = "paused", status = "Up 2 hours (Paused)", running = false, project = "monitoring", service = "kuma",
            ports = listOf(DockerPort("0.0.0.0", 3001, 3001))),
        Container("5e6f7a8b9c0d", name = "grafana", image = "grafana/grafana:11.2", state = "running", status = "Up 3 hours", running = true, project = "monitoring", service = "grafana",
            ports = listOf(DockerPort("127.0.0.1", 3000, 3000)), stats = DockerStats(1, 0.3, 4, 52428800, 8589934592)),
    )

    private val behind = mapOf(
        "docs" to DockerForward("docs", 4811, "subdomain", false, "https://docs.dev.faruhaan.com", "crundi", null, listening = true, state = "other"),
        "ledger-api" to DockerForward("ledger-api", 4815, "path", true, "https://dev.faruhaan.com/tunnel/ledger-api/", "ledger", DockerForwardContainer("3c4d", "ledger-api-1", "running", true, "unhealthy", "ledger"), true, "container"),
        "pg" to DockerForward("pg", 5432, "path", false, "https://dev.faruhaan.com/tunnel/pg/", "ledger", DockerForwardContainer("8f7e", "ledger-db-1", "running", true, "healthy", "ledger"), true, "container"),
        "old-demo" to DockerForward("old-demo", 4900, "path", false, "https://dev.faruhaan.com/tunnel/old-demo/", "", null, false, "orphaned"),
        "kuma" to DockerForward("kuma", 3001, "subdomain", false, "https://kuma.dev.faruhaan.com", "", DockerForwardContainer("9a8b", "uptime-kuma", "paused", false, "", "monitoring"), false, "stopped"),
    )
    private val allForwards = forwards.forwards + listOf(
        Forward("pg", 5432, "path", description = "Postgres admin", project = "ledger", url = "https://dev.faruhaan.com/tunnel/pg/"),
        Forward("old-demo", 4900, "path", description = "Demo for the client", url = "https://dev.faruhaan.com/tunnel/old-demo/"),
        Forward("kuma", 3001, "subdomain", watch = true, url = "https://kuma.dev.faruhaan.com"),
    )

    private val stacks = FakeApi.model<List<DockerStack>>("docker-stacks", "stacks").map { s ->
        if (s.name == "ledger") s.copy(containers = s.containers + containers.first { it.name == "ledger-api-1" }, total = 2) else s
    } + DockerStack("monitoring", "/home/crundi/projects/home-automation", listOf("docker-compose.yml"), true, 1, 2, containers.filter { it.project == "monitoring" })

    private fun docker(view: DockerView) = DockerState(
        status = Load.Ready(FakeApi.model<DockerStatus>("docker-status")),
        view = view,
        containers = Load.Ready(containers),
        stacks = Load.Ready(stacks),
        images = Load.Ready(FakeApi.model<List<DockerImage>>("docker-images", "images")),
        volumes = Load.Ready(FakeApi.model<List<DockerVolume>>("docker-volumes", "volumes") + DockerVolume("b1f0c2d3e4a5968778695a4b3c2d1e0f", "local", "/var/lib/docker/volumes/b1f0c2d3e4a5968778695a4b3c2d1e0f/_data", anonymous = true, created = "2026-07-01T10:00:00Z")),
        networks = Load.Ready(FakeApi.model<List<DockerNetwork>>("docker-networks", "networks") + DockerNetwork("bb22cc33dd44", name = "ledger_default", driver = "bridge", scope = "local", subnet = "172.18.0.0/16", gateway = "172.18.0.1", project = "ledger", usedBy = listOf("ledger-db-1", "ledger-api-1"))),
        engine = Load.Ready(FakeApi.model<DockerEngine>("docker-system", "engine")),
        disk = Load.Ready(FakeApi.model<DockerDisk>("docker-df", "disk")),
        forwards = Load.Ready(allForwards),
        behind = behind,
        domain = forwards.domain,
        subdomains = true,
        projects = FakeServices.projects.map { it.alias },
    )

    // ─── The tab ───

    @Test fun containers() = shoot("docker-containers-phone") { DockerScreen(docker(DockerView.Containers)) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun containersWide() = shoot("docker-containers-wide") { DockerScreen(docker(DockerView.Containers)) }
    @Test fun stacks() = shoot("docker-stacks-fold") { DockerScreen(docker(DockerView.Stacks).copy(folded = setOf("monitoring"))) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun stacksWide() = shoot("docker-stacks-wide") { DockerScreen(docker(DockerView.Stacks)) }
    @Test fun images() = shoot("docker-images-phone") { DockerScreen(docker(DockerView.Images)) }
    @Test fun volumes() = shoot("docker-volumes-phone") { DockerScreen(docker(DockerView.Volumes)) }
    @Test fun networks() = shoot("docker-networks-phone") { DockerScreen(docker(DockerView.Networks)) }
    @Test fun forwardsFiltered() = shoot("docker-forwards-filter") { DockerScreen(docker(DockerView.Forwards).copy(filter = "ledger")) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun forwardsWide() = shoot("docker-forwards-wide") { DockerScreen(docker(DockerView.Forwards)) }
    @Test @Config(qualifiers = "+w412dp-h1400dp") fun system() = shoot("docker-system-phone") { DockerScreen(docker(DockerView.System)) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun systemWide() = shoot("docker-system-wide") { DockerScreen(docker(DockerView.System)) }
    @Test fun notInstalled() = shoot("docker-none") { DockerScreen(DockerState(status = Load.Ready(DockerStatus(installed = false)))) }
    @Test fun failed() = shoot("docker-failed") { DockerScreen(DockerState(status = Load.Failed("The server could not be reached. Check the connection and try again."))) }
    @Test fun listFailed() = shoot("docker-list-failed") { DockerScreen(docker(DockerView.Images).copy(images = Load.Failed("This server does not support this yet. Update the server to use it."))) }

    private val job = JobView("j1", "ledger: compose pull", DockerJob("ledger: compose pull", " db Pulling \n api Pulling \n db Pulled \n api Pulling fs layer\n", 4, done = false))
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun jobDrawer() = shoot("docker-job-drawer") { DockerScreen(docker(DockerView.Stacks).copy(job = job)) }
    @Test fun jobSheet() = shoot("docker-job-sheet") { DockerScreen(docker(DockerView.Stacks).copy(job = job)) }
    @Test fun jobPutAway() = shoot("docker-job-away") { DockerScreen(docker(DockerView.Stacks).copy(job = job.copy(shown = false))) }

    // ─── A container ───

    private val detail: ContainerDetail = FakeApi.model("docker-detail")
    private fun container(tab: ContainerTab) = ContainerState(
        detail = Load.Ready(detail), tab = tab,
        logs = listOf(
            LogLine(false, "2026-10-21 11:02:10.120", "\u001b[32mLOG\u001b[0m:  database system is ready to accept connections"),
            LogLine(false, "2026-10-21 11:04:44.008", "LOG:  checkpoint starting: time"),
            LogLine(false, "2026-10-21 11:05:12.551", "LOG:  checkpoint complete: wrote 42 buffers (0.3%); 0 WAL file(s) added"),
            LogLine(true, "2026-10-21 11:09:30.902", "ERROR:  relation \"ledger_entries_old\" does not exist at character 15"),
            LogLine(true, "2026-10-21 11:09:30.902", "STATEMENT:  SELECT * FROM ledger_entries_old LIMIT 10"),
            LogLine(false, "2026-10-21 11:14:44.010", "LOG:  checkpoint starting: time"),
        ),
        times = true,
        stats = (0 until 40).map { i ->
            StatSample(now - (40 - i) * 2000L, 1.0 + (i % 7) * 0.4, 290_000_000L + i * 300_000L, 2000.0 + (i % 5) * 900, 1200.0 + (i % 3) * 400, (i % 9) * 4000.0, (i % 4) * 12000.0)
        },
        latest = detail.container.stats,
        shell = ShellView(open = true, lines = listOf("root@8f7e6d5c4b3a:/# ls /var/lib/postgresql/data", "PG_VERSION  base  global  pg_hba.conf  pg_wal  postgresql.conf", "root@8f7e6d5c4b3a:/# ")),
        forwards = behind.values.toList(), domain = forwards.domain, subdomains = true,
    )

    @Test @Config(qualifiers = "+w412dp-h1800dp") fun overview() = shoot("docker-container-page") { ContainerScreen(container(ContainerTab.Overview)) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun overviewWide() = shoot("docker-container-page-wide") { ContainerScreen(container(ContainerTab.Overview)) }
    @Test fun logsFiltered() = shoot("docker-container-logs-filter") { ContainerScreen(container(ContainerTab.Logs).copy(logFilter = "checkpoint", logStatus = "Not live: the connection to the server is down. This is the log as it was read.")) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun logsWide() = shoot("docker-container-logs-wide") { ContainerScreen(container(ContainerTab.Logs).copy(logFilter = "ledger", follow = false)) }
    @Test fun stats() = shoot("docker-container-stats-phone") { ContainerScreen(container(ContainerTab.Stats)) }
    @Test fun shell() = shoot("docker-container-shell-phone") { ContainerScreen(container(ContainerTab.Shell)) }
    @Test fun inspect() = shoot("docker-container-inspect-phone") { ContainerScreen(container(ContainerTab.Inspect)) }
    /** An unhealthy one: its state line in --warn. */
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun unhealthyWide() = shoot("docker-container-unhealthy-wide") {
        val sick = containers.first { it.name == "ledger-api-1" }
        ContainerScreen(container(ContainerTab.Overview).copy(detail = Load.Ready(detail.copy(container = sick))))
    }
    @Test fun containerFailed() = shoot("docker-container-failed") { ContainerScreen(ContainerState(detail = Load.Failed("No such container: ledger-db-9"))) }
}
