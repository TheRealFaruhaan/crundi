package mv.obitech.crundi.screens

import mv.obitech.crundi.api.model.Forwards
import mv.obitech.crundi.api.model.Service
import mv.obitech.crundi.api.model.ServiceContainer
import mv.obitech.crundi.api.model.ServiceStats
import mv.obitech.crundi.ui.operations.Actions
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.SENT_TO_OWNER
import mv.obitech.crundi.ui.operations.ServicesScreen
import mv.obitech.crundi.ui.operations.ServicesState
import org.junit.Test
import org.robolectric.annotation.Config

/** Services on the design system (spec 7c, 3.6): rows, the service's page, the other forwards, a collaborator's notice. */
class ServicesScreens : ScreenshotTest() {
    private val services: List<Service> = FakeApi.model("services", "services")
    private val forwards: Forwards = FakeApi.model("forwards")
    private val stats = mapOf(
        "crundi:docs" to ServiceStats("running", 48121, 0.4, 61235200, listOf(0.2, 0.5, 0.3, 0.9, 0.4, 0.6, 0.4, 0.3, 0.5, 0.4), listOf(58000000L, 59000000L, 60500000L, 61000000L, 61235200L)),
        "ledger:stack" to ServiceStats("running", 51200, 3.1, 402653184, listOf(2.0, 2.4, 5.1, 3.0, 2.8, 3.3, 3.1), listOf(380000000L, 395000000L, 402653184L)),
    )
    private val all = services + Service(
        key = "crundi:worker", name = "worker", alias = "crundi", command = "node scripts/queue-worker.js --concurrency 2",
        status = "stopped", createdBy = "pc:ana", createdByName = "Ana", byCollaborator = true,
    ) + Service(
        key = "ledger:compose", name = "compose", alias = "ledger", command = "docker compose up", status = "running",
        containers = listOf(ServiceContainer("ledger-db-1", "db", 182_000_000, 1.2), ServiceContainer("ledger-web-1", "web", 96_000_000, 0.3)),
    )
    private val logs = listOf("> docs@1.0 dev", "listening on :4811", "[err] warn: a deprecated option", "GET / 200 3ms")
    private fun state(open: String? = null) = ServicesState(
        Load.Ready(all), stats, forwards.forwards, forwards.domain, project = "crundi", allProjects = true,
        logs = mapOf("crundi:docs" to Load.Ready(logs)), open = open, projects = listOf("crundi", "ledger"),
    )

    @Test fun list() = shoot("services-ds-list") { ServicesScreen(state()) }
    @Test @Config(qualifiers = "+w412dp-h1800dp") fun page() = shoot("services-ds-page") { ServicesScreen(state("crundi:docs")) }
    @Test @Config(qualifiers = "+w1280dp-h1100dp") fun wide() = shoot("services-ds-wide") { ServicesScreen(state("crundi:docs")) }
    @Test @Config(qualifiers = "+w412dp-h1400dp") fun containers() = shoot("services-ds-containers") { ServicesScreen(state("ledger:compose")) }
    /** From 560 of the list's width each figure has its 48 line. */
    @Test @Config(qualifiers = "+w600dp-h900dp") fun lines() = shoot("services-ds-lines") { ServicesScreen(state()) }
    /** Its tunnel up: the address with Copy, Open and Remove; no domain here, so Subdomain cannot be chosen. */
    @Test @Config(qualifiers = "+w412dp-h1800dp") fun tunnel() = shoot("services-ds-tunnel") {
        val up = all.map { if (it.key == "crundi:docs") it.copy(tunnelEnabled = true, tunnelStatus = "active", tunnelUrl = "https://quiet-river-4811.trycloudflare.com") else it }
        ServicesScreen(state("crundi:docs").copy(services = Load.Ready(up), forwards = emptyList(), domain = "", subdomainWhy = "Subdomains need a domain with a wildcard certificate: set one up in Settings."))
    }
    /** A collaborator on a service that is not theirs: How is greyed and says so; no Change, no Delete. */
    @Test @Config(qualifiers = "+w1280dp-h1100dp") fun collaboratorPage() = shoot("services-ds-collab-wide") {
        ServicesScreen(state("crundi:docs").copy(collaborator = true))
    }
    @Test fun sentToOwner() = shoot("services-ds-sent") {
        ServicesScreen(state().copy(collaborator = true, allProjects = false, note = Actions.Note(SENT_TO_OWNER, false)))
    }
    @Test fun empty() = shoot("services-ds-empty") { ServicesScreen(ServicesState(Load.Ready(emptyList()), project = "dhivo-socials")) }
    @Test fun failed() = shoot("services-ds-failed") { ServicesScreen(ServicesState(Load.Failed("The server could not be reached."))) }
}
