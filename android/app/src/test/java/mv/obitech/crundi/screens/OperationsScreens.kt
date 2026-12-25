package mv.obitech.crundi.screens

import mv.obitech.crundi.api.model.Container
import mv.obitech.crundi.api.model.ContainerDetail
import mv.obitech.crundi.api.model.DockerDisk
import mv.obitech.crundi.api.model.DockerEngine
import mv.obitech.crundi.api.model.DockerForward
import mv.obitech.crundi.api.model.DockerImage
import mv.obitech.crundi.api.model.DockerJob
import mv.obitech.crundi.api.model.DockerNetwork
import mv.obitech.crundi.api.model.DockerStack
import mv.obitech.crundi.api.model.DockerStats
import mv.obitech.crundi.api.model.DockerStatus
import mv.obitech.crundi.api.model.DockerVolume
import mv.obitech.crundi.api.model.Forwards
import mv.obitech.crundi.api.model.Service
import mv.obitech.crundi.api.model.ServiceStats
import mv.obitech.crundi.api.model.Stats
import mv.obitech.crundi.api.model.Usage
import mv.obitech.crundi.ui.operations.ADD_FORWARD_WORDS
import mv.obitech.crundi.ui.operations.AddForwardForm
import mv.obitech.crundi.ui.operations.ContainerScreen
import mv.obitech.crundi.ui.operations.ContainerState
import mv.obitech.crundi.ui.operations.ContainerTab
import mv.obitech.crundi.ui.operations.DockerScreen
import mv.obitech.crundi.ui.operations.DockerState
import mv.obitech.crundi.ui.operations.DockerView
import mv.obitech.crundi.ui.operations.ForwardForm
import mv.obitech.crundi.ui.operations.InfoJump
import mv.obitech.crundi.ui.operations.InfoScreen
import mv.obitech.crundi.ui.operations.JobView
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.LogLine
import mv.obitech.crundi.ui.operations.RegisterServiceForm
import mv.obitech.crundi.ui.operations.ServicesScreen
import mv.obitech.crundi.ui.operations.ServicesState
import mv.obitech.crundi.ui.operations.ShellView
import mv.obitech.crundi.ui.operations.StatSample
import org.junit.Test

/**
 * Operations: Services, Forwards, Docker, Usage, Settings. Every
 * screen at phone size with the fixtures' data (src/test/resources/api).
 * The clock is fixed so "ago" and "resets in" read the same every run.
 */
class OperationsScreens : ScreenshotTest() {
    /** 2026-10-21 11:20 UTC: just after the fixtures' last samples. */
    private val now = 1792581000000L

    private val services: List<Service> = FakeApi.model("services", "services")
    private val stats: Stats = FakeApi.model("stats")
    private val forwards: Forwards = FakeApi.model("forwards")
    private val serviceStats = mapOf(
        "crundi:docs" to ServiceStats("running", 48121, 0.4, 61235200, listOf(0.2, 0.5, 0.3, 0.9, 0.4, 0.6, 0.4, 0.3, 0.5, 0.4), listOf(58000000L, 59000000L, 60500000L, 61000000L, 61235200L)),
        "ledger:stack" to ServiceStats("running", 51200, 3.1, 402653184, listOf(2.0, 2.4, 5.1, 3.0, 2.8, 3.3, 3.1), listOf(380000000L, 395000000L, 402653184L)),
    )
    private val moreServices = services + Service(
        key = "crundi:worker", name = "worker", alias = "crundi", command = "node scripts/queue-worker.js --concurrency 2",
        status = "stopped", tunnelPort = 0,
    )

    // ─── Services ───

    @Test fun servicesList() = shoot("services-list") {
        ServicesScreen(ServicesState(Load.Ready(moreServices), serviceStats, forwards.forwards, forwards.domain, project = "crundi", allProjects = true,
            logs = mapOf("crundi:docs" to Load.Ready(FakeApi.model<List<String>>("service-logs", "logs")))))
    }

    @Test fun servicesProject() = shoot("services-project") {
        ServicesScreen(ServicesState(Load.Ready(moreServices), serviceStats, forwards.forwards, forwards.domain, project = "crundi"))
    }

    @Test fun servicesEmpty() = shoot("services-empty") {
        ServicesScreen(ServicesState(Load.Ready(emptyList()), project = "dhivo-socials"))
    }

    @Test fun servicesRegister() = shoot("services-register") {
        InfoPanel("Register a service") { RegisterServiceForm("crundi", {}, {}) }
    }

    @Test fun servicesError() = shoot("services-error") {
        ServicesScreen(ServicesState(Load.Failed("The server could not be reached. Check the connection and try again.")))
    }

    // ─── Forwards: a section of Info now (spec 7c 3.12), opened there from the old links ───

    private fun info(list: List<mv.obitech.crundi.api.model.Forward>, behind: Map<String, DockerForward>) =
        InfoFixture.info().copy(forwards = Load.Ready(list), behind = behind)

    @Test fun forwardsList() = shoot("forwards-list") {
        InfoScreen(info(InfoFixture.forwards, InfoFixture.behind), jump = InfoJump.Forwards)
    }

    /** Without Docker's word on what is behind them: one plain list. */
    @Test fun forwardsPlain() = shoot("forwards-plain") { InfoScreen(info(forwards.forwards, emptyMap()), jump = InfoJump.Forwards) }

    @Test fun forwardsEmpty() = shoot("forwards-empty") { InfoScreen(info(emptyList(), emptyMap()), jump = InfoJump.Forwards) }

    @Test fun forwardsAdd() = shoot("forwards-add") {
        InfoPanel("Add a forward to port 5173", ADD_FORWARD_WORDS) { AddForwardForm(ForwardForm("dev.faruhaan.com", true, port = 5173, name = "vite"), {}, { _, _ -> }) }
    }

    // ─── Docker ───

    private val containers: List<Container> = FakeApi.model<List<Container>>("docker-containers", "containers") + listOf(
        Container("3c4d5e6f7a8b", name = "ledger-api-1", image = "ghcr.io/faruhaan/ledger-api:2.4", state = "running", status = "Up 6 days (unhealthy)", health = "unhealthy",
            running = true, project = "ledger", service = "api", ports = listOf(mv.obitech.crundi.api.model.DockerPort("0.0.0.0", 4815, 8080)),
            stats = DockerStats(1, 1.9, 4, 100663296, 8589934592)),
        Container("9a8b7c6d5e4f", name = "uptime-kuma", image = "louislam/uptime-kuma:1", state = "paused", status = "Up 2 hours (Paused)", running = false),
    )
    private fun docker(view: DockerView) = DockerState(
        status = Load.Ready(FakeApi.model<DockerStatus>("docker-status")),
        view = view,
        containers = Load.Ready(containers),
        stacks = Load.Ready(FakeApi.model<List<DockerStack>>("docker-stacks", "stacks") + DockerStack("monitoring", "/home/crundi/projects/home-automation", listOf("docker-compose.yml"), true, 0, 2)),
        images = Load.Ready(FakeApi.model<List<DockerImage>>("docker-images", "images")),
        volumes = Load.Ready(FakeApi.model<List<DockerVolume>>("docker-volumes", "volumes") + DockerVolume("b1f0c2d3e4a5968778695a4b3c2d1e0f", "local", anonymous = true, created = "2026-07-01T10:00:00Z")),
        networks = Load.Ready(FakeApi.model<List<DockerNetwork>>("docker-networks", "networks") + DockerNetwork("bb22cc33dd44", name = "ledger_default", driver = "bridge", scope = "local", subnet = "172.18.0.0/16", gateway = "172.18.0.1", project = "ledger", usedBy = listOf("ledger-db-1", "ledger-api-1"))),
        engine = Load.Ready(FakeApi.model<DockerEngine>("docker-system", "engine")),
        disk = Load.Ready(FakeApi.model<DockerDisk>("docker-df", "disk")),
    )

    @Test fun dockerContainers() = shoot("docker-containers") { DockerScreen(docker(DockerView.Containers)) }
    @Test fun dockerStacks() = shoot("docker-stacks") { DockerScreen(docker(DockerView.Stacks)) }
    @Test fun dockerImages() = shoot("docker-images") { DockerScreen(docker(DockerView.Images)) }
    @Test fun dockerVolumes() = shoot("docker-volumes") { DockerScreen(docker(DockerView.Volumes)) }
    @Test fun dockerNetworks() = shoot("docker-networks") { DockerScreen(docker(DockerView.Networks)) }
    @Test fun dockerSystem() = shoot("docker-system") { DockerScreen(docker(DockerView.System)) }
    @Test fun dockerFiltered() = shoot("docker-filtered") { DockerScreen(docker(DockerView.Containers).copy(filter = "ledger")) }

    @Test fun dockerNotInstalled() = shoot("docker-not-installed") { DockerScreen(DockerState(status = Load.Ready(DockerStatus(installed = false)))) }
    @Test fun dockerUnreachable() = shoot("docker-unreachable") {
        DockerScreen(DockerState(status = Load.Ready(DockerStatus(installed = true, reachable = false, error = "connect EACCES /var/run/docker.sock"))))
    }

    @Test fun dockerJob() = shoot("docker-job") {
        DockerScreen(docker(DockerView.Stacks).copy(job = JobView("j1", "ledger: compose pull", DockerJob("ledger: compose pull", " db Pulling \n api Pulling \n db Pulled \n api Pulled \n", 4, done = false))))
    }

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
        shell = ShellView(open = true, lines = listOf(
            "root@8f7e6d5c4b3a:/# ls /var/lib/postgresql/data",
            "PG_VERSION  base  global  pg_hba.conf  pg_wal  postgresql.conf",
            "root@8f7e6d5c4b3a:/# psql -U ledger -c 'select count(*) from entries'",
            " count ",
            "-------",
            " 18234",
            "(1 row)",
            "",
            "root@8f7e6d5c4b3a:/# ",
        )),
    )

    @Test fun dockerContainerOverview() = shoot("docker-container-overview") { ContainerScreen(container(ContainerTab.Overview)) }
    @Test fun dockerContainerLogs() = shoot("docker-container-logs") { ContainerScreen(container(ContainerTab.Logs)) }
    @Test fun dockerContainerStats() = shoot("docker-container-stats") { ContainerScreen(container(ContainerTab.Stats)) }
    @Test fun dockerContainerShell() = shoot("docker-container-shell") { ContainerScreen(container(ContainerTab.Shell)) }
    @Test fun dockerContainerInspect() = shoot("docker-container-inspect") { ContainerScreen(container(ContainerTab.Inspect)) }
}
