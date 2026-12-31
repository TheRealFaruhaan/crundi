package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.ForwardsApi
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.api.model.ForwardOptions
import mv.obitech.crundi.api.model.NewForward
import mv.obitech.crundi.api.model.NewService
import mv.obitech.crundi.api.model.Service
import mv.obitech.crundi.api.model.ServiceStats
import mv.obitech.crundi.ui.ds.DsFormLeave
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCopyButton
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListPage
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsOutLine
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTwoPane
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.dsTagInline
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.nameOf
import mv.obitech.crundi.ui.shell.names
import mv.obitech.crundi.ui.shell.projectName
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

enum class Exposure(val label: String) { Off("Off"), Tunnel("Tunnel"), Subdomain("Subdomain"), Path("Path") }

/** The words for a collaborator's change that went to the owner (202, pendingApproval): a notice, not an error. */
const val SENT_TO_OWNER = "Sent to the owner to approve"
const val SENT_SERVICE = "$SENT_TO_OWNER. The service is registered once they do."
const val SENT_ADDRESS = "$SENT_TO_OWNER: a public address needs their OK."
const val SENT_TUNNEL = "$SENT_TO_OWNER: a tunnel is public, so it needs their OK."

/** Everything the Services screen draws. */
data class ServicesState(
    val services: Load<List<Service>> = Load.Loading,
    /** Live cpu/memory with history, by service key (GET /api/stats every 2 s, only while on screen). */
    val stats: Map<String, ServiceStats> = emptyMap(),
    val forwards: List<Forward> = emptyList(),
    /** The subdomain domain, or "" when subdomains are not available. */
    val domain: String = "",
    val project: String? = null,
    val allProjects: Boolean = false,
    val collaborator: Boolean = false,
    /** Each opened service's log (its last lines), by key. */
    val logs: Map<String, Load<List<String>>> = emptyMap(),
    val busy: String? = null,
    val note: Actions.Note? = null,
    /** The service whose page is open (its key). */
    val open: String? = null,
    /** The projects a forward can serve. */
    val projects: List<String> = emptyList(),
    /** Why Subdomain cannot be chosen, when it cannot (the server's setup words). */
    val subdomainWhy: String? = null,
) {
    val shown: List<Service> get() = services.valueOrNull.orEmpty().filter { allProjects || project == null || it.folder.equals(project, true) }
    fun forwardOf(s: Service): Forward? = if (s.tunnelPort > 0) forwards.firstOrNull { it.port == s.tunnelPort } else null
    fun canEdit(s: Service) = !collaborator || s.mine
    /** Forwards on ports no shown service has, for this project or none. */
    val otherForwards: List<Forward>
        get() {
            val ports = services.valueOrNull.orEmpty().mapNotNull { it.tunnelPort.takeIf { p -> p > 0 } }.toSet()
            return forwards.filter { it.port !in ports && (allProjects || project == null || it.project.isEmpty() || it.project.equals(project, true)) }
        }
    /** "3 of 7 running". */
    val runningWords: String get() = "${shown.count { it.running }} of ${shown.size} running"
}

/** What the person can do on the Services screen. */
class ServicesEvents(
    val onAllProjects: (Boolean) -> Unit = {},
    /** The forms wait for these three: each throws when it was refused. */
    val onRegister: suspend (NewService) -> Unit = {},
    val onStart: (Service) -> Unit = {},
    val onStop: (Service) -> Unit = {},
    val onRestart: (Service) -> Unit = {},
    val onDelete: (Service) -> Unit = {},
    /** Read the service's log again. */
    val onToggleLogs: (Service) -> Unit = {},
    val onSetPort: suspend (Service, Int) -> Unit = { _, _ -> },
    /** A subdomain or a path, with its name and Public. */
    val onAddress: suspend (Service, Exposure, String, Boolean) -> Unit = { _, _, _, _ -> },
    /** Off or a tunnel, at once. */
    val onExpose: (Service, Exposure) -> Unit = { _, _ -> },
    val onRemoveForward: (Forward) -> Unit = {},
    val onForwardProject: (Forward, String) -> Unit = { _, _ -> },
    /** "Warn me if it goes down" on a forward no service has, or off. */
    val onWatchForward: (Forward, Boolean) -> Unit = { _, _ -> },
    val onOpen: (String) -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val onRetry: () -> Unit = {},
    /** Open a service's page, or close it (null). */
    val onSelect: (String?) -> Unit = {},
)

/** The desktop's default name for a forward: the last ":" part of the service name, made safe. */
fun forwardSlug(name: String): String =
    name.substringAfterLast(':').lowercase().replace(Regex("[^a-z0-9-]+"), "-").trim('-').take(32).ifEmpty { "app" }

/** Whether Subdomain can be chosen, and the domain; else why not (from GET /api/forwards/options). */
fun subdomainWhy(o: ForwardOptions?): String? {
    val c = o?.choices?.firstOrNull { it.id == "subdomain" } ?: return NEEDS_DOMAIN
    return if (c.available) null else c.setup.ifBlank { NEEDS_DOMAIN }
}

private const val NEEDS_DOMAIN = "Needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN."

/** What the owner was asked for; its note stays until it is [there]. */
sealed interface Awaited {
    fun there(services: List<Service>, forwards: List<Forward>): Boolean

    /** A public address, as it was asked for: an older one of the same name is not it. */
    data class Address(val name: String, val mode: String, val port: Int) : Awaited {
        override fun there(services: List<Service>, forwards: List<Forward>) = forwards.any { it.host == name && it.public && it.mode == mode && it.port == port }
    }
    data class Tunnel(val key: String) : Awaited {
        override fun there(services: List<Service>, forwards: List<Forward>) = services.any { it.key == key && it.tunnelEnabled }
    }
    data class Registered(val name: String, val alias: String?) : Awaited {
        override fun there(services: List<Service>, forwards: List<Forward>) = services.any { it.name == name && (alias.isNullOrEmpty() || it.alias == alias) }
    }
}

/** Runs [block]; when it is refused, [words] and why. */
private suspend fun orWords(words: String, block: suspend () -> Unit): String? = try { block(); null } catch (e: ApiException) { "$words: ${errorText(e)}" }

/** Takes a forward away; one that is gone already is as asked. */
private suspend fun dropForward(api: CrundiClient, host: String) { try { api.forwards.remove(host) } catch (e: ApiException) { if (e.status != 404) throw e } }

/** "Warn me if it goes down", on an address made in place of one that had it. */
private suspend fun watchAgain(api: CrundiClient, host: String) = orWords("Crundi does not warn when $host goes down any more") { api.forwards.setWatch(host, true) }

/** The forward that was, made again after a change that did not go through: null when it is as it was, else what is wrong. */
private suspend fun putBack(api: CrundiClient, f: Forward): String? =
    orWords("Could not put ${f.host} back") { api.forwards.add(NewForward(port = f.port, name = f.host, mode = f.mode, public = f.public, description = f.description, project = f.project)) }
        ?: if (f.watch) watchAgain(api, f.host) else null

/**
 * Changes how [s] is reached, one way at a time, and says how it is now. The new way is there before [now], the forward
 * it had, goes: refused, or while the owner is asked, the service keeps the address it has. One of the same [name] is
 * changed by the server in one step ([replaces], the capability forward-replace). An older server holds one of a name:
 * there the old one goes first, and is put back when the new one is refused or has to wait. A refusal is thrown; what
 * else went wrong then is told to [say].
 */
internal suspend fun changeReach(
    api: CrundiClient, s: Service, now: Forward?, mode: Exposure, name: String = "", public: Boolean = false,
    replaces: Boolean = true, collaborator: Boolean = false, say: (Actions.Note) -> Unit = {},
): Actions.Note = when (mode) {
    Exposure.Off -> {
        if (now != null) api.forwards.remove(now.host)
        if (now == null || s.tunnelEnabled) api.services.setTunnel(s.key, false, s.tunnelPort)
        Actions.Note("No longer reachable from outside", false)
    }
    Exposure.Tunnel -> {
        api.services.setTunnel(s.key, true, s.tunnelPort)
        if (now != null) api.forwards.remove(now.host)
        Actions.Note("Starting a tunnel", false)
    }
    else -> {
        val same = now?.host == name
        val new = NewForward(port = s.tunnelPort, name = name, mode = mode.name.lowercase(), public = public, description = now?.description, project = s.key.substringBefore(':'), replace = same && replaces)
        val first = now?.takeIf { same && !replaces }
        // A public one can be put back only by the owner, so a collaborator's is not taken down for a question.
        if (first != null && collaborator && public && first.public) throw ApiException(409, "This server would take $name down until the owner answers. Give the new address another name.")
        if (first != null) dropForward(api, first.host)
        val f = try { api.forwards.add(new) } catch (e: Exception) {
            val wrong = first?.let { withContext(NonCancellable) { putBack(api, it) } }
            if ((e as? ApiException)?.pendingApproval != true) { if (wrong != null) say(Actions.Note(wrong, true)); throw e }
            return if (wrong != null) Actions.Note("$SENT_TO_OWNER. $wrong", true)
            else Actions.Note(if (first == null) SENT_ADDRESS else "$SENT_TO_OWNER. $name stays as it is; if this server then says the name is in use, ask again with another name.", false, waits = Awaited.Address(name, new.mode!!, new.port))
        }
        // It is there: what does not go through now takes nothing away from that.
        val wrong = listOfNotNull(
            if (now != null && !same) orWords("${now.host} could not be removed") { dropForward(api, now.host) } else null,
            if (s.tunnelEnabled) orWords("The tunnel could not be stopped") { api.services.setTunnel(s.key, false, s.tunnelPort) } else null,
            if (now?.watch == true && !f.watch && !collaborator) watchAgain(api, f.host) else null,
        )
        Actions.Note((listOf("Reachable at ${f.url}") + wrong).joinToString(". "), wrong.isNotEmpty())
    }
}

/** CPU past 85% of one core is the one figure in colour. */
fun cpuTone(pct: Double?): Color? = DsColors.Bad.takeIf { (pct ?: 0.0) >= 85.0 }

/** A service's state as a dot: running, starting, failed, stopped. */
fun serviceDot(s: Service): DsDotKind = when (s.status) {
    "running" -> DsDotKind.Ok
    "starting" -> DsDotKind.Warn
    "crashed", "error", "failed" -> DsDotKind.Bad
    else -> DsDotKind.Idle
}

/** Who added it, in words: "Added by Ana" to the owner; to a collaborator, theirs or the owner's and what that allows. */
fun addedBy(s: Service, collaborator: Boolean = false): String? = when {
    collaborator -> if (s.mine) "Added by you" else "Added by the owner: you can start and stop it and read its log"
    s.byCollaborator -> "Added by " + s.createdByName.ifBlank { "an outside collaborator" }
    else -> null
}

/** Its page's state line: "Running, up 2h 3m", a failure with where to look, and who added it. */
fun serviceLine(s: Service, collaborator: Boolean = false): String {
    val word = when (serviceDot(s)) { DsDotKind.Ok -> "Running"; DsDotKind.Warn -> "Starting"; DsDotKind.Bad -> "Failed"; else -> "Stopped" }
    return word + (if (s.running && !s.uptime.isNullOrEmpty()) ", up ${s.uptime}" else "") +
        (if (s.status == "crashed") ": it ended with an error. Its log says why." else "") + (addedBy(s, collaborator)?.let { " · $it" } ?: "")
}

/** What is said once [s] was started ([done]: "Started" or "Restarted"): it runs, or it ended again at once. The web's words. */
fun startedNote(s: Service, done: String): Actions.Note {
    val name = s.name.ifEmpty { s.key }
    return when {
        s.running -> Actions.Note("$done $name", false)
        serviceDot(s) == DsDotKind.Bad -> Actions.Note("$name ended with an error. Its log says why.", true)
        else -> Actions.Note("$name has ended. Its log says more.", false, info = true)
    }
}

/** A service that ends right after its start has done so by then, and the list says it. */
private const val STARTED_LOOK_MS = 600L

/** Starts it with [start], looks how it is a moment later, and says so; a list that cannot be read leaves it at started. */
internal suspend fun Actions.startService(api: CrundiClient, s: Service, done: String, start: suspend (String) -> Unit) {
    start(s.key)
    delay(STARTED_LOOK_MS)
    val now = try { api.services.list().firstOrNull { it.key == s.key } } catch (e: ApiException) { null }
    note = startedNote(now ?: s.copy(status = "running"), done)
}

/** What the figures were measured on: its process, or its containers; null when it does not run. */
fun measuredOn(s: Service, st: ServiceStats?): String? = when {
    !s.running -> null
    s.containers != null -> when (val n = s.containers.size) { 0 -> "No container is up"; 1 -> "1 container"; else -> "$n containers" }
    else -> (st?.pid ?: s.pid)?.let { "pid $it" }
}

/** Runs [block]; a change that went to the owner says so as a notice instead of failing. */
internal suspend fun Actions.orSentToOwner(words: String = SENT_TO_OWNER, waits: Awaited? = null, block: suspend () -> Unit) {
    try { block() } catch (e: ApiException) {
        if (e.pendingApproval) note = Actions.Note(words, false, waits = waits) else throw e
    }
}

@Composable
fun ServicesRoute() {
    val app = LocalAppServices.current
    val api = app.api
    val host = LocalHost.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val live by api.events.state.collectAsStateWithLifecycle(initialValue = null)
    var all by rememberSaveable { mutableStateOf(false) }
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    val actions = rememberActions()
    val list = rememberLoad(what = "the services") { api.services.list() }
    val fwd = rememberLoad { api.forwards.list() }
    val options = rememberLoad { runCatching { api.forwards.options() }.getOrNull() }
    var stats by remember { mutableStateOf<Map<String, ServiceStats>>(emptyMap()) }
    val logs = remember { mutableStateMapOf<String, Load<List<String>>>() }

    // The state push keeps status live; the list call adds cpu and containers. Merge, live wins on status.
    val services: Load<List<Service>> = when (val l = list.value) {
        is Load.Ready -> {
            val pushed = live?.services
            if (pushed == null) l else Load.Ready(pushed.map { p -> l.value.firstOrNull { it.key == p.key }?.let { p.copy(cpuPct = it.cpuPct, containers = it.containers) } ?: p })
        }
        else -> live?.services?.let { Load.Ready(it) } ?: l
    }
    // The figures every 2 s, only while on screen with the app in front (the first at once); written only when they differ.
    suspend fun readStats() { runCatching { api.system.stats().services }.getOrNull()?.let { if (it != stats) stats = it } }
    LaunchedEffect(Unit) { readStats() }
    PollWhileShown(2000) { readStats() }
    val reload = { list.reload(); fwd.reload() }
    fun forwardOf(s: Service) = ServicesState(forwards = fwd.value.valueOrNull?.forwards.orEmpty()).forwardOf(s)
    val opts = options.value.valueOrNull
    val domain = opts?.let { o -> if (o.choices.any { it.id == "subdomain" && it.available }) o.domain.ifEmpty { o.choices.first { it.id == "subdomain" }.suggestedDomain } else "" }
        ?: fwd.value.valueOrNull?.domain.orEmpty()
    // A note that waits for the owner goes once what he was asked for is there; the forwards are not in the push, so they are read again on one.
    val awaited = actions.note?.waits
    val forwards = fwd.value.valueOrNull?.forwards.orEmpty()
    if (awaited is Awaited.Address) LaunchedEffect(live) { fwd.reload() }
    if (awaited != null) LaunchedEffect(awaited, services, forwards) { if (awaited.there(services.valueOrNull.orEmpty(), forwards)) actions.clear() }
    fun readLog(key: String) {
        if (logs[key] !is Load.Ready) logs[key] = Load.Loading
        actions.run(key) { logs[key] = try { Load.Ready(api.services.logs(key)) } catch (e: ApiException) { Load.Failed(errorText(e)) } }
    }
    // An opened service's log is read once as it opens (and again by Refresh), never on a timer.
    LaunchedEffect(open) { open?.let { if (logs[it] == null) readLog(it) } }

    ServicesScreen(
        state = ServicesState(
            services = services,
            stats = stats,
            forwards = fwd.value.valueOrNull?.forwards.orEmpty(),
            domain = domain,
            // A worktree's own services (next-4.md E): the folder on show.
            project = shell.currentFolder,
            allProjects = all,
            collaborator = live?.role == "collaborator",
            logs = logs.toMap(),
            busy = actions.busy,
            note = actions.note,
            open = open,
            projects = shell.projects.map { it.alias },
            subdomainWhy = if (options.value is Load.Ready) subdomainWhy(opts) else null,
        ),
        events = ServicesEvents(
            onAllProjects = { all = it },
            onRegister = { s ->
                val r = api.services.register(s.copy(alias = shell.currentFolder))
                actions.note = Actions.Note(if (r.pendingApproval) SENT_SERVICE else "Registered ${s.name}", false, waits = if (r.pendingApproval) Awaited.Registered(s.name, shell.currentFolder) else null)
                reload()
            },
            onStart = { s -> actions.run(s.key, after = reload) { actions.startService(api, s, "Started", api.services::start) } },
            onStop = { s -> actions.run(s.key, "Stopped ${s.name}", reload) { api.services.stop(s.key) } },
            onRestart = { s -> actions.run(s.key, after = reload) { actions.startService(api, s, "Restarted", api.services::restart) } },
            onDelete = { s -> if (open == s.key) open = null; actions.run(s.key, "Deleted ${s.key}", reload) { api.services.delete(s.key) } },
            onToggleLogs = { s -> readLog(s.key) },
            onSetPort = { s, port ->
                actions.orSentToOwner(SENT_TUNNEL) {
                    api.services.setTunnel(s.key, s.tunnelEnabled && port > 0, port)
                    actions.note = Actions.Note(if (port > 0) "Port set to $port" else "Port cleared", false)
                }
                reload()
            },
            onAddress = { s, mode, name, public ->
                try { actions.note = changeReach(api, s, forwardOf(s), mode, name, public, ForwardsApi.replaces(shell.capabilities), live?.role == "collaborator") { actions.note = it } }
                finally { reload() }
            },
            onExpose = { s, mode -> actions.run(s.key, after = reload) { actions.orSentToOwner(SENT_TUNNEL, Awaited.Tunnel(s.key)) { actions.note = changeReach(api, s, forwardOf(s), mode) } } },
            onRemoveForward = { f -> actions.run(f.host, "Removed ${f.host}", reload) { api.forwards.remove(f.host) } },
            onForwardProject = { f, p ->
                actions.run(f.host, if (p.isEmpty()) "${f.host} is not linked to a project" else "${f.host} now serves ${shell.projects.names().nameOf(p)}", reload) { api.forwards.setProject(f.host, p) }
            },
            onWatchForward = { f, on ->
                actions.run(f.host, if (on) "You will be warned when ${f.host} goes down" else "No longer watching ${f.host}", reload) { api.forwards.setWatch(f.host, on) }
            },
            onOpen = host::openExternal,
            onCloseNote = actions::clear,
            onRetry = reload,
            onSelect = { open = it },
        ),
    )
}

/** The tab's own sizes. */
object SvDimens {
    /** The list's column beside a service's page (Workers' too). */
    val ListW = 340.dp
    /** From this width of the list its figures have their lines; under it the figures alone. */
    val LinesFrom = 560.dp
    /** A figure's line in a row. */
    val LineW = 48.dp
    val LineH = 14.dp
    /** A usage line at the end of its row on the page, and on the phone. */
    val UsageLineW = 160.dp
    val UsageLineWPhone = 72.dp
    val UsageLineH = 20.dp
}

/** How a service is reached now: by its forward's mode, its tunnel, or not at all. */
fun exposureOf(s: Service, fwd: Forward?): Exposure = when {
    fwd != null -> if (fwd.mode == "subdomain") Exposure.Subdomain else Exposure.Path
    s.tunnelEnabled -> Exposure.Tunnel
    else -> Exposure.Off
}

/** The line under How: what the way it is reached now means; [why], when Subdomain is greyed, says so. The web's words. */
fun reachWords(mode: Exposure, domain: String, why: String? = null): String = when (mode) {
    Exposure.Off -> "Not reachable from outside."
    Exposure.Tunnel -> "A cloudflared process with a random trycloudflare.com address."
    Exposure.Subdomain -> "name.${domain.ifEmpty { "your domain" }}, served by this server on its own certificate."
    Exposure.Path -> "A path on this server: /tunnel/name/."
} + (why?.let { " $it" } ?: "")

/** The address it answers on now, or null. */
fun reachAddress(s: Service, fwd: Forward?): String? =
    fwd?.url?.ifEmpty { null } ?: s.tunnelUrl?.takeIf { s.tunnelEnabled && s.tunnelStatus == "active" && it.isNotEmpty() }

/** What the Address row says when there is none. */
fun reachStatus(s: Service): String = when {
    !s.tunnelEnabled -> "Not reachable from outside"
    s.tunnelStatus == "connecting" -> "The tunnel is starting"
    s.tunnelStatus == "error" -> "The tunnel failed. Choose Tunnel again to retry."
    else -> "The tunnel starts with the service"
}

/**
 * The Services tab (spec 7c, 3.6): "3 of 7 running", the project or All projects, Add; each service a row (dot,
 * name, command, CPU and memory, with their lines from 560 of the list's width, Start or Stop, "…"); its page beside
 * the list (340) from 760 (alone on the phone), with Stop or Start and "…" in its bar; under the list the
 * forwards that belong to no service.
 */
@Composable
fun ServicesScreen(state: ServicesState, events: ServicesEvents = ServicesEvents(), registering: Boolean = false, phone: Boolean = dsPhone()) = DsTheme {
    var showRegister by remember { mutableStateOf(registering) }
    val open = state.open?.let { k -> state.services.valueOrNull?.firstOrNull { it.key == k } }
    // "Log" in a service's menu opens its page at its log, read again.
    var toLog by remember { mutableStateOf<String?>(null) }
    val onLog: (Service) -> Unit = { events.onSelect(it.key); events.onToggleLogs(it); toLog = it.key }
    BoxWithConstraints(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        val narrow = maxWidth < DsPageDimens.TwoFrom
        Column(Modifier.fillMaxSize()) {
            if (narrow && open != null) DsPageBar(open.name.ifEmpty { open.key }, onBack = { events.onSelect(null) }, phone = phone, actions = { ServiceBarActions(open, state, events, phone) { onLog(open) } })
            else DsPageBar(
                "Services", phone = phone,
                left = {
                    state.services.valueOrNull?.let { Text(dsFigures("", state.runningWords.substringBefore(" of"), " of ", state.shown.size.toString(), " running"), style = DsType.Meta, maxLines = 1) }
                    if (state.project != null && !phone) DsSegmented(listOf(projectName(state.project), "All projects"), if (state.allProjects) 1 else 0, { events.onAllProjects(it == 1) })
                },
                actions = { if (!state.collaborator || state.project != null) DsButton("Add", { showRegister = true }, variant = DsButtonVariant.Primary, small = true, icon = "plus", hint = "Register a service") },
            )
            // On the phone the project or All projects goes under the bar, so the bar keeps the tab's name.
            if (phone && state.project != null && !(narrow && open != null)) DsSegmented(
                listOf(projectName(state.project), "All projects"), if (state.allProjects) 1 else 0, { events.onAllProjects(it == 1) },
                Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
            )
            state.note?.let { n ->
                DsAlertLine(if (n.error) DsAlertTone.Bad else if (n.info) DsAlertTone.Info else DsAlertTone.Done, n.text, Modifier.fillMaxWidth().padding(DsDimens.S2), actionLabel = "Dismiss", onAction = events.onCloseNote)
            }
            when (val s = state.services) {
                Load.Loading -> DsLoading()
                is Load.Failed -> NotLoaded("the services", s.message, "server", events.onRetry)
                is Load.Ready -> DsTwoPane(
                    open = open?.key, onBack = { events.onSelect(null) }, listWidth = SvDimens.ListW,
                    none = { DsEmpty("No service open", icon = "server", body = "Open a service to see its figures, address, exposure and log.") },
                    list = { both -> ServicesList(state, events, both, phone, onLog) { showRegister = true } },
                    detail = { _, both ->
                        open?.let {
                            // Beside the list the page has a bar of its own: its name, Stop or Start, "…".
                            if (both) Column(Modifier.fillMaxSize()) {
                                DsPageBar(it.name.ifEmpty { it.key }, phone = phone, titleAlways = true, actions = { ServiceBarActions(it, state, events, phone) { onLog(it) } })
                                Box(Modifier.weight(1f)) { ServicePage(it, state, events, toLog == it.key) { toLog = null } }
                            } else ServicePage(it, state, events, toLog == it.key) { toLog = null }
                        }
                    },
                )
            }
        }
    }
    if (showRegister) {
        val send = rememberFormSend()
        FormDialog("Register a service", { showRegister = false }, send.busy) { leave ->
            RegisterServiceForm(state.project, leave, events.onRegister, send = send, onDone = { showRegister = false })
        }
    }
}

/** A service page's bar: Stop (Start when it is stopped), Restart beside it on a wide screen, and "…" with the rest. */
@Composable
private fun ServiceBarActions(s: Service, state: ServicesState, events: ServicesEvents, phone: Boolean, onLog: () -> Unit) {
    val busy = state.busy == s.key
    var menu by remember(s.key) { mutableStateOf(false) }
    if (s.running) DsButton("Stop", { events.onStop(s) }, small = true, icon = "stop", enabled = !busy)
    else DsButton("Start", { events.onStart(s) }, variant = DsButtonVariant.Primary, small = true, icon = "play", enabled = !busy)
    if (!phone) DsButton("Restart", { events.onRestart(s) }, small = true, icon = "refresh", enabled = s.running && !busy)
    Box {
        DsIconButton("more", "What to do with ${s.name.ifEmpty { s.key }}", { menu = true }, open = menu, phone = phone)
        ServiceMenu(menu, { menu = false }, s, state, events, onLog)
    }
}

/** What to do with a service, the same in its row and on its page: Stop or Start, Restart; Port…, Log; Delete…. */
@Composable
private fun ServiceMenu(open: Boolean, onDismiss: () -> Unit, s: Service, state: ServicesState, events: ServicesEvents, onLog: () -> Unit) {
    var asking by remember(s.key) { mutableStateOf(false) }
    var port by remember(s.key) { mutableStateOf(false) }
    val busy = if (state.busy == s.key) "Busy" else null
    val theirs = if (state.canEdit(s)) null else "Only for services you added"
    DsActionMenu(
        open, onDismiss, title = s.name.ifEmpty { s.key }, alignEnd = true,
        items = dsActs(
            listOf(
                if (s.running) DsActItem("Stop", "stop", why = busy) { events.onStop(s) } else DsActItem("Start", "play", why = busy) { events.onStart(s) },
                DsActItem("Restart", "refresh", why = if (!s.running) "It is not running" else busy) { events.onRestart(s) },
            ),
            listOf(
                DsActItem("Port…", "globe", value = if (s.tunnelPort > 0) "${s.tunnelPort}" else null, why = theirs) { port = true },
                DsActItem("Log", "file-text", onClick = onLog),
            ),
            listOf(DsActItem("Delete…", "trash", danger = true, why = theirs ?: busy) { asking = true }),
        ),
    )
    if (asking) DeleteAsk(s, { asking = false }) { asking = false; events.onDelete(s) }
    if (port) PortDialog(s, onDismiss = { port = false }, onSave = { events.onSetPort(s, it) })
}

@Composable
private fun ServicesList(state: ServicesState, events: ServicesEvents, both: Boolean, phone: Boolean, onLog: (Service) -> Unit, onRegister: () -> Unit) = BoxWithConstraints {
    val shown = state.shown
    val lines = maxWidth >= SvDimens.LinesFrom
    DsListPage(Modifier.background(if (both) DsColors.Bg1 else DsColors.Bg0), inColumns = both) {
        if (shown.isEmpty()) item(key = "none") {
            DsEmpty(
                if (state.project != null && !state.allProjects) "No services in ${projectName(state.project)}" else "No services yet", icon = "server", fill = false,
                body = "Register a dev server, a worker or a compose stack to start, stop and reach it from here.",
                action = "Register a service", onAction = onRegister,
            )
        }
        items(shown, key = { it.key }) { s -> ServiceRow(s, state, events, selected = both && state.open == s.key, divider = phone && !both, lines = lines) { onLog(s) } }
        val others = state.otherForwards
        if (others.isNotEmpty() && !state.collaborator) {
            item(key = "fwd-head") { DsSectionHead("Forwards", Modifier.padding(top = DsDimens.S4, start = if (phone && !both) DsDimens.S3 else 0.dp), count = "${others.size}") }
            item(key = "fwd-words") {
                Text("Not tied to a service. Outside collaborators on a forward’s project can open it.", style = DsType.Meta, modifier = Modifier.padding(bottom = DsDimens.S2).padding(horizontal = if (phone && !both) DsDimens.S3 else 0.dp))
            }
            items(others, key = { "fwd:" + it.host }) { f -> ForwardRow(f, state, events, divider = phone && !both) }
        }
    }
}

/** A figure over its 48 line, at a row's end. */
@Composable
private fun RowFigure(value: String, values: List<Float?>, max: Float?, tone: Color? = null) =
    // At least the line's width; a longer figure ("384 MB") widens it rather than wrapping.
    Column(Modifier.widthIn(min = SvDimens.LineW), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
        Text(dsFigures("", value, figure = tone ?: DsColors.T2), style = DsType.Meta, maxLines = 1, softWrap = false)
        Sparkline(values, tone ?: DsColors.T2, max, Modifier.width(SvDimens.LineW).height(SvDimens.LineH))
    }

@Composable
private fun ServiceRow(s: Service, state: ServicesState, events: ServicesEvents, selected: Boolean, divider: Boolean, lines: Boolean, onLog: () -> Unit) {
    val st = state.stats[s.key]
    val busy = state.busy == s.key
    val name = s.name.ifEmpty { s.key }
    var menu by remember { mutableStateOf(false) }
    val cpu = st?.cpuPct ?: s.cpuPct
    val mem = st?.memory ?: s.memory
    val figures = s.running && (cpu != null || mem != null)
    DsListRow(
        name,
        id = if (state.allProjects || state.project == null) projectName(s.alias) else null,
        subRich = monoWords(s.command),
        lead = { DsStatusDot(serviceDot(s)) },
        // Under 560 of the list's width the figures alone; from it each with its line (in [trailing]).
        rt = if (figures && !lines) listOf(dsFigures("", Fmt.pct(cpu), figure = cpuTone(cpu) ?: DsColors.T2), dsFigures("", Fmt.bytes(mem))) else emptyList(),
        selected = selected, divider = divider,
        onClick = { events.onSelect(s.key) }, onLongClick = { menu = true }, onClickLabel = "Open",
        trailing = {
            if (figures && lines) {
                RowFigure(Fmt.pct(cpu), st?.cpuHistory.orEmpty().map { it?.toFloat() }, 100f, cpuTone(cpu))
                RowFigure(Fmt.bytes(mem), st?.memHistory.orEmpty().map { it?.toFloat() }, null)
            }
            // Start or Stop is the row's own button at every width.
            if (s.running) DsIconButton("stop", "Stop $name", { events.onStop(s) }, row = true, enabled = !busy)
            else DsIconButton("play", "Start $name", { events.onStart(s) }, row = true, enabled = !busy)
            Box {
                DsIconButton("more", "What to do with $name", { menu = true }, row = true, open = menu)
                ServiceMenu(menu, { menu = false }, s, state, events, onLog)
            }
        },
    )
}

@Composable
private fun DeleteAsk(s: Service, onCancel: () -> Unit, onOk: () -> Unit) = DsAsk(
    DsAskSpec("Delete ${s.key}?", body = "It is stopped and taken off this list. Its project and files stay.", confirm = "Delete service", danger = true),
    onOk = onOk, onCancel = onCancel, icon = "trash",
)

/**
 * A forward no service has: its name, the address under it; "port 3000" and its project at the right; Copy, and "…"
 * with Open, Project…, Warn me if it goes down, Remove (asked first).
 */
@Composable
private fun ForwardRow(f: Forward, state: ServicesState, events: ServicesEvents, divider: Boolean) {
    var menu by remember { mutableStateOf(false) }
    var pick by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    val wait = if (state.busy == f.host) "Working on it…" else null
    val none = if (f.url.isEmpty()) "It has no address yet" else null
    DsListRow(
        f.host,
        note = if (f.public) "public" else null,
        sub = if (f.url.isEmpty()) "No address yet" else null, subRich = monoWords(f.url),
        lead = { DsIcon("globe") },
        rt = listOf(dsFigures("port ", "${f.port}"), AnnotatedString(if (f.project.isEmpty()) "No project" else projectName(f.project))),
        divider = divider,
        onClick = if (f.url.isNotEmpty()) { { events.onOpen(f.url) } } else null, onLongClick = { menu = true }, onClickLabel = "Open the address",
        trailing = {
            if (f.url.isNotEmpty()) DsCopyButton({ f.url }, label = "Copy the address")
            Box {
                DsIconButton("more", "What to do with ${f.host}", { menu = true }, row = true, open = menu)
                DsActionMenu(
                    menu, { menu = false }, title = f.host, alignEnd = true,
                    items = dsActs(
                        listOf(
                            DsActItem("Open", icon = "external-link", why = none) { events.onOpen(f.url) },
                            DsActItem("Project…", icon = "folder", value = if (f.project.isEmpty()) "None" else projectName(f.project), why = wait ?: if (state.projects.isEmpty()) "No projects on this server" else null) { pick = true },
                            DsActItem("Warn me if it goes down", icon = "bell", ticked = f.watch, why = wait) { events.onWatchForward(f, !f.watch) },
                        ),
                        listOf(DsActItem("Remove", icon = "trash", danger = true, why = wait) { asking = true }),
                    ),
                )
                DsActionMenu(
                    pick, { pick = false }, title = "Which project does ${f.host} serve?", alignEnd = true,
                    items = dsActs(
                        listOf(DsActItem("None", icon = "minus", ticked = f.project.isEmpty()) { events.onForwardProject(f, "") }),
                        state.projects.map { p -> DsActItem(projectName(p), icon = "folder", ticked = p.equals(f.project, true), description = "Its outside collaborators can open it") { events.onForwardProject(f, p) } },
                    ),
                )
            }
        },
    )
    if (asking) DsAsk(
        DsAskSpec("Remove ${f.host}?", body = "${f.url.ifEmpty { f.host }} stops answering. Port ${f.port} itself is left alone.", confirm = "Remove forward", danger = true),
        onOk = { asking = false; events.onRemoveForward(f) }, onCancel = { asking = false }, icon = "trash",
    )
}

/** A service's page, in this order: its state, what it is, its usage, how it is reached from outside, containers, log. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ServicePage(s: Service, state: ServicesState, events: ServicesEvents, toLog: Boolean = false, onAtLog: () -> Unit = {}) {
    val st = state.stats[s.key]
    val edit = state.canEdit(s)
    val fwd = state.forwardOf(s)
    var port by remember(s.key) { mutableStateOf(false) }
    val logView = remember(s.key) { BringIntoViewRequester() }
    LaunchedEffect(toLog) { if (toLog) { logView.bringIntoView(); onAtLog() } }
    DsPage {
        // 1. Its state in a word, and who added it.
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            DsStatusDot(serviceDot(s))
            Text(serviceLine(s, state.collaborator), style = DsType.Desc, modifier = Modifier.weight(1f))
        }
        // 2. What it is.
        DsListCard(null) {
            if (s.alias.isNotEmpty()) DsKeyValue("Project", projectName(s.alias), mono = false)
            if (s.command.isNotEmpty()) DsKeyValue("Command", s.command, copy = true)
            if (s.projectPath.isNotEmpty()) DsKeyValue("Folder", s.projectPath, copy = true)
            DsKeyValue("Port", if (s.tunnelPort > 0) "${s.tunnelPort}" else "Not set", mono = s.tunnelPort > 0)
            measuredOn(s, st)?.let { DsKeyValue("Measured", it, mono = s.containers == null) }
        }
        // 3. Usage: CPU and memory, each with its line.
        if (s.running) SettingsPart("Usage") {
            DsListCard(null) {
                val line = Modifier.size(if (dsPhone()) SvDimens.UsageLineWPhone else SvDimens.UsageLineW, SvDimens.UsageLineH)
                DsKeyValue("CPU", Fmt.pct(st?.cpuPct ?: s.cpuPct)) { Sparkline(st?.cpuHistory.orEmpty().map { it?.toFloat() }, cpuTone(st?.cpuPct ?: s.cpuPct) ?: DsColors.T2, 100f, line.align(Alignment.CenterVertically)) }
                DsKeyValue("Memory", Fmt.bytes(st?.memory ?: s.memory)) { Sparkline(st?.memHistory.orEmpty().map { it?.toFloat() }, DsColors.T2, null, line.align(Alignment.CenterVertically)) }
            }
        }
        // 4. How it is reached from outside.
        ReachCard(s, fwd, state, events, edit) { port = true }
        // 5. Its containers, by name.
        s.containers?.takeIf { s.running && it.isNotEmpty() }?.let { cs ->
            SettingsPart("Containers", count = "${cs.size}") {
                DsListCard(null) {
                    for (c in cs) DsKeyValue(c.name.ifEmpty { c.service }, listOfNotNull(c.cpuPct?.let { Fmt.pct(it) }, c.rssBytes?.let { Fmt.bytes(it) }).joinToString(" · ").ifEmpty { "—" })
                }
            }
        }
        // 6. Its log.
        SettingsPart("Log", modifier = Modifier.bringIntoViewRequester(logView), end = { DsButton("Refresh", { events.onToggleLogs(s) }, small = true, variant = DsButtonVariant.Ghost, icon = "refresh") }) {
            when (val l = state.logs[s.key]) {
                null, Load.Loading -> DsLoading(fill = false)
                is Load.Failed -> DsFailed(notLoaded("the log", l.message), { events.onToggleLogs(s) })
                is Load.Ready -> DsOutputBox(serviceLogLines(l.value), empty = "Nothing logged yet")
            }
        }
    }
    if (port) PortDialog(s, onDismiss = { port = false }, onSave = { events.onSetPort(s, it) })
}

/** A log's last 100 lines, stderr ("[err] ") marked bad. */
fun serviceLogLines(lines: List<String>): List<DsOutLine> =
    lines.takeLast(100).map { DsOutLine(AnnotatedString(it.removePrefix("[err] ")), bad = it.startsWith("[err] ")) }

/**
 * "Reach it from outside", as the web's: the Port with Change; How, what it means now under its name, then Off,
 * Tunnel, Subdomain and Path; the Address as a link with its "public" tag, Copy, and Remove for a forward (asked first).
 */
@Composable
private fun ReachCard(s: Service, fwd: Forward?, state: ServicesState, events: ServicesEvents, edit: Boolean, onPort: () -> Unit) {
    var naming by remember(s.key) { mutableStateOf<Exposure?>(null) }
    var removing by remember(s.key) { mutableStateOf(false) }
    val now = exposureOf(s, fwd)
    val active = naming ?: now
    val subOff = state.domain.isEmpty() && fwd?.mode != "subdomain"
    val address = reachAddress(s, fwd)
    val pick: (Exposure) -> Unit = { mode ->
        when {
            mode == Exposure.Subdomain && subOff -> {}
            // A tunnel that failed is started again by choosing it again, as its Address says.
            mode == active && !(mode == Exposure.Tunnel && s.tunnelStatus == "error") -> {}
            // Turning a forward off removes it: asked first.
            mode == Exposure.Off && fwd != null -> removing = true
            mode == Exposure.Off || mode == Exposure.Tunnel -> { naming = null; events.onExpose(s, mode) }
            else -> naming = mode
        }
    }
    SettingsPart("Reach it from outside") {
        DsListCard(null) {
            val port = s.tunnelPort > 0
            DsSettingRow(
                "Port", desc = if (port) null else "The local port it listens on. Set it to reach the service from outside.", value = if (port) "${s.tunnelPort}" else null,
                control = if (edit) { { DsButton(if (port) "Change" else "Set port", onPort, small = true) } } else null,
            )
            if (port && (edit || now != Exposure.Off)) DsSettingRow(
                "How", stack = true, desc = reachWords(active, state.domain, if (edit && subOff) "Subdomain needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN." else null),
                control = { DsSegmented(Exposure.entries.map { it.label }, active.ordinal, { pick(Exposure.entries[it]) }, enabled = edit, disabled = Exposure.entries.map { it == Exposure.Subdomain && subOff }) },
            )
            if (address != null) AddressRow(address, public = fwd == null || fwd.public, onOpen = { events.onOpen(address) }, onRemove = if (fwd != null && edit) { { removing = true } } else null, busy = state.busy == s.key)
            else if (port) DsKeyValue("Address", AnnotatedString(reachStatus(s), SpanStyle(color = DsColors.T3)), mono = false)
        }
    }
    // The address's name and Public, in the shared add-forward form (AddForward.kt): the port is the service's.
    naming?.let { mode ->
        AddForwardDialog(
            ForwardForm(
                domain = state.domain, subdomains = state.domain.isNotEmpty(), subdomainWhy = state.subdomainWhy,
                port = s.tunnelPort, fixedPort = true, name = fwd?.host ?: forwardSlug(s.name.ifEmpty { s.key }),
                mode = mode.name.lowercase(), public = fwd?.public == true, watch = false, nameRequired = true, okLabel = "Save",
            ),
            onDismiss = { naming = null },
            onCreate = { f, _ -> events.onAddress(s, if (f.mode == "subdomain") Exposure.Subdomain else Exposure.Path, f.name.orEmpty(), f.public == true) },
            title = "The address of ${s.name.ifEmpty { s.key }}",
        )
    }
    if (removing && fwd != null) DsAsk(
        DsAskSpec("Remove ${fwd.host}?", body = "Its address stops working. The service itself keeps running.", confirm = "Remove", danger = true),
        onOk = { removing = false; events.onExpose(s, Exposure.Off) }, onCancel = { removing = false }, icon = "trash",
    )
}

/** Where it answers: the address, a link; "public" after it when it is reached without signing in; Copy and Remove. */
@Composable
private fun AddressRow(address: String, public: Boolean, onOpen: () -> Unit, onRemove: (() -> Unit)?, busy: Boolean) {
    val open by rememberUpdatedState(onOpen)
    val text = remember(address, public) {
        buildAnnotatedString {
            withLink(LinkAnnotation.Clickable("address", TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))) { open() }) { append(address) }
            if (public) appendInlineContent("public", " public")
        }
    }
    DsKeyValue("Address", text, inline = if (public) mapOf("public" to dsTagInline("public")) else emptyMap()) {
        DsCopyButton({ address }, label = "Copy the address")
        if (onRemove != null) DsIconButton("trash", "Remove this forward", onRemove, row = true, enabled = !busy)
    }
}

/** A line of recent values (needs two points), scaled to [max] or 1.25 times the largest: a 1.5 line, no fill. */
@Composable
fun Sparkline(values: List<Float?>, color: Color, max: Float?, modifier: Modifier = Modifier) {
    val pts = values.filterNotNull()
    if (pts.size < 2) { Box(modifier); return }
    val top = max?.let { maxOf(it, pts.max()) } ?: (pts.max() * 1.25f).coerceAtLeast(1f)
    Canvas(modifier) {
        val step = size.width / (pts.size - 1)
        val path = Path()
        pts.forEachIndexed { i, v ->
            val p = Offset(i * step, size.height - (v / top) * size.height)
            if (i == 0) path.moveTo(p.x, p.y) else path.lineTo(p.x, p.y)
        }
        drawPath(path, color, style = Stroke(width = DsDimens.Drawn.toPx()))
    }
}

@Composable
private fun PortDialog(s: Service, onDismiss: () -> Unit, onSave: suspend (Int) -> Unit) {
    val send = rememberFormSend()
    var text by remember { mutableStateOf(if (s.tunnelPort > 0) s.tunnelPort.toString() else "") }
    SettingsForm(
        "Port of ${s.name.ifEmpty { s.key }}", "Save", { send.go(onDismiss) { onSave(text.toIntOrNull()?.coerceIn(0, 65535) ?: 0) } }, onDismiss, send.busy, send.error,
        intro = "The local port it listens on, to reach it from outside. Leave it empty to clear it, which also takes the tunnel down.",
    ) { SettingsField("Port") { PortField(text, { text = it }, "3000") } }
}

@Composable
private fun PortField(value: String, onChange: (String) -> Unit, placeholder: String = "") =
    FormInput(value, onChange, placeholder = placeholder, digits = 5)

/** What a row's second line runs or answers on, in the figures' face; null for nothing. */
private fun monoWords(text: String): AnnotatedString? = text.ifEmpty { null }?.let { AnnotatedString(it, SpanStyle(fontFamily = DsType.Mono)) }

/** The form that registers one. It stays until [onRegister] has come back; what that throws is said over its fields. */
@Composable
fun RegisterServiceForm(
    project: String?, onCancel: () -> Unit, onRegister: suspend (NewService) -> Unit, send: FormSend = rememberFormSend(), onDone: () -> Unit = onCancel,
) {
    var name by remember { mutableStateOf("") }
    var command by remember { mutableStateOf("") }
    var cwd by remember { mutableStateOf("") }
    var stop by remember { mutableStateOf("") }
    var port by remember { mutableStateOf("") }
    var tried by remember { mutableStateOf(false) }
    DsFormLeave(DsLeave.of(send.busy, "" to name, "" to command, "" to cwd, "" to stop, "" to port))
    SettingsFormBody(
        "Register", {
            tried = true
            if (name.isNotBlank() && command.isNotBlank()) send.go(onDone) {
                onRegister(NewService(name.trim(), command.trim(), project, cwd.trim().ifEmpty { null }, stop.trim().ifEmpty { null }, port.toIntOrNull()?.takeIf { it > 0 }))
            }
        },
        onCancel, send.busy, send.error, okIcon = "check", intro = (if (project != null) "In ${projectName(project)}. It" else "It") + " is not started until you start it.",
    ) {
        SettingsField("Name", error = if (tried && name.isBlank()) "A name is required" else null) { FormInput(name, { name = it }, placeholder = "web", error = if (tried && name.isBlank()) "A name is required" else null) }
        SettingsField("Command", error = if (tried && command.isBlank()) "A command is required" else null) {
            DsSmallField(command, { command = it }, Modifier.fillMaxWidth(), placeholder = "npm run dev", mono = true, height = dsFieldHeight(), keyboard = PlainKeys)
        }
        SettingsField("Working folder", "Optional") { DsSmallField(cwd, { cwd = it }, Modifier.fillMaxWidth(), placeholder = "The project’s folder", mono = cwd.isNotEmpty(), height = dsFieldHeight(), keyboard = PlainKeys) }
        SettingsField("Stop command", "Optional: what stops it, when stopping the process is not enough") {
            DsSmallField(stop, { stop = it }, Modifier.fillMaxWidth(), placeholder = "docker compose down", mono = true, height = dsFieldHeight(), keyboard = PlainKeys)
        }
        SettingsField("Port", "Optional: the port it listens on, to reach it from outside") { PortField(port, { port = it }) }
    }
}
