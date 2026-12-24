package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.ui.ds.dsFormCancel
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.model.Container
import mv.obitech.crundi.api.model.DiskUse
import mv.obitech.crundi.api.model.DockerDisk
import mv.obitech.crundi.api.model.DockerEngine
import mv.obitech.crundi.api.model.DockerForward
import mv.obitech.crundi.api.model.DockerImage
import mv.obitech.crundi.api.model.DockerJob
import mv.obitech.crundi.api.model.DockerNetwork
import mv.obitech.crundi.api.model.DockerPort
import mv.obitech.crundi.api.model.DockerStack
import mv.obitech.crundi.api.model.DockerStatus
import mv.obitech.crundi.api.model.DockerVolume
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.api.model.NewForward
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsBarMeta
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListPage
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsNoMatch
import mv.obitech.crundi.ui.ds.DsOutLine
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.DsSearch
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelectField
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsSubTone
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.DsTreeItem
import mv.obitech.crundi.ui.ds.DsTreeRow
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.nameOf
import mv.obitech.crundi.ui.shell.names
import mv.obitech.crundi.ui.shell.LocalProjectNames
import mv.obitech.crundi.ui.shell.projectName
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * The Docker tab (spec 7c 3.7) on the design system: the bar with the views (a segment from 700 of the tab's
 * width, a select under it), the filter, Refresh and "…" (Prune); each view a list of DsListRow (a stack a tree
 * that folds its containers), System a page of keys and values. A container opens its own page
 * (DockerContainer.kt). A job (a pull, a compose action) is a drawer at the foot with its output; on the phone a
 * sheet that can be put away while it runs.
 *
 * Nothing moves at rest: the lists are asked again every 3 s (stacks 5 s) only while the tab is on screen and the
 * app in front (PollWhileShown), and an answer that is the same as the last writes nothing.
 */

/** The Docker tab's views, in the desktop's order. */
enum class DockerView(val label: String, val icon: String) {
    Containers("Containers", "docker"), Stacks("Stacks", "layers"), Images("Images", "archive"),
    Volumes("Volumes", "hard-drive"), Networks("Networks", "network"), Forwards("Forwards", "globe"), System("System", "server"),
}

/** The tab's own sizes. */
object DkDimens {
    /** Under this the views are a select. */
    val SelectUnder = 700.dp
    /** From this the segment has its words and counts; between [SelectUnder] and this only its icons. */
    val WordsFrom = 1040.dp
    /** The engine's version in the bar from this width. */
    val EngineFrom = 1200.dp
    /** The select's most width in the bar. */
    val SelectW = 148.dp
}

object DockerFmt {
    /** The state a container is in, as the desktop colours it. */
    fun stateKey(c: Container) = if (c.running && c.health == "unhealthy") "unhealthy" else c.state.ifEmpty { "exited" }

    /** The dot for a state key. */
    fun dot(key: String): DsDotKind = when (key) {
        "running" -> DsDotKind.Ok
        "paused", "unhealthy", "restarting" -> DsDotKind.Warn
        "dead" -> DsDotKind.Bad
        else -> DsDotKind.Idle
    }

    fun dot(c: Container): DsDotKind = dot(stateKey(c))

    /** "5432→5432", "127.0.0.1:8080→80", "80/tcp" (not published). */
    fun port(p: DockerPort): String {
        if (p.public == 0) return "${p.private}/${p.type}"
        val ip = if (p.ip.isEmpty() || p.ip == "0.0.0.0" || p.ip == "::") "" else "${p.ip}:"
        return "$ip${p.public}→${p.private}" + if (p.type == "udp") "/udp" else ""
    }

    /** The desktop's "ago" for docker times: minutes, hours, days, months, years. */
    fun ago(ms: Long, now: Long = System.currentTimeMillis()): String {
        if (ms <= 0) return "—"
        return mv.obitech.crundi.ui.ds.DsAgo.DOCKER.words(ms, now)
    }

    /** Every word of the filter appears in one of the fields. */
    fun matches(filter: String, vararg fields: String?): Boolean {
        val words = filter.lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return true
        val hay = fields.filterNotNull().joinToString(" ").lowercase()
        return words.all { it in hay }
    }

    /**
     * The containers in one line: "7 containers · 3 running · 1 paused · 3 stopped · 64.4% CPU, of one core · 516 MB
     * memory". A state none is in is left out; CPU and memory only while some run.
     */
    fun summary(all: List<Container>): String {
        val running = all.count { it.state == "running" }
        val paused = all.count { it.state == "paused" }
        val stopped = all.size - running - paused
        return listOfNotNull(
            "${all.size} ${if (all.size == 1) "container" else "containers"}",
            "$running running",
            if (paused > 0) "$paused paused" else null,
            if (stopped > 0) "$stopped stopped" else null,
            if (running > 0) Fmt.pct(all.mapNotNull { it.stats?.cpuPct }.sum()) + " CPU, of one core" else null,
            if (running > 0) Fmt.bytes(all.sumOf { it.stats?.memory ?: 0 }) + " memory" else null,
        ).joinToString(" · ")
    }

    /** The published ports, once each. */
    fun published(c: Container): List<DockerPort> = c.ports.filter { it.public > 0 }.distinctBy { it.public to it.type }
}

// ─── What is behind a forward, and what points at a container ───

/** What is behind a forward's port: the server's word ("container", "stopped", "other", "orphaned"), worked out for an older one; null when Docker did not say. */
fun fwdState(d: DockerForward?): String? = when {
    d == null -> null
    d.state.isNotEmpty() -> d.state
    d.container?.running == true -> "container"
    d.listening -> "other"
    d.container != null -> "stopped"
    else -> "orphaned"
}

/** The forwards with nothing behind them: no container publishes the port and nothing answers on it. */
fun orphans(forwards: List<Forward>, behind: Map<String, DockerForward>): List<Forward> = forwards.filter { fwdState(behind[it.host]) == "orphaned" }

/** The forwards by the port they reach. */
fun forwardsByPort(behind: Collection<DockerForward>): Map<Int, List<DockerForward>> = behind.filter { it.port > 0 }.groupBy { it.port }

/** One address that reaches a container: a forward's name, where it opens, and whether anyone may open it. */
data class AddrChip(val host: String, val url: String, val public: Boolean, val port: Int)

/** The addresses that reach [c]: each forward on one of its published ports. */
fun addressChips(c: Container, byPort: Map<Int, List<DockerForward>>): List<AddrChip> =
    DockerFmt.published(c).map { it.public }.distinct().flatMap { p -> byPort[p].orEmpty().map { AddrChip(it.host, it.url, it.public, p) } }

/** The images a stack runs, once each, in its services' order. */
fun stackImages(s: DockerStack): List<String> = s.containers.map { it.image }.filter { it.isNotEmpty() }.distinct()

/** The host ports a stack publishes, in order. */
fun stackPorts(s: DockerStack): List<Int> = s.containers.flatMap { c -> c.ports.filter { it.public > 0 }.map { it.public } }.distinct().sorted()

/** A stack's line: its compose files, its images and its ports. */
fun stackSub(s: DockerStack): String {
    val files = s.files.joinToString(", ").ifEmpty { "compose file unknown" } + if (s.files.isNotEmpty() && !s.filesPresent) " (not found on this machine)" else ""
    val images = stackImages(s)
    val ports = stackPorts(s)
    return listOfNotNull(
        files,
        when (images.size) { 0 -> null; 1 -> images[0]; else -> "${images.size} images" },
        if (ports.isEmpty()) null else "ports " + ports.joinToString(", "),
    ).joinToString(" · ")
}

/** A forward matches the filter on its name, address, port, project (its alias or [project], its name), what is behind it, or its words. */
fun forwardMatches(filter: String, f: Forward, d: DockerForward?, project: String = f.project): Boolean =
    DockerFmt.matches(filter, f.host, f.url, f.port.toString(), f.project, project, f.description, d?.container?.name, fwdState(d))

/** The forwards' groups, in the desktop's order, with their help words. */
enum class FwdGroup(val state: String?, val title: String, val help: String?) {
    Orphaned("orphaned", "Nothing behind it", "No container publishes this port and nothing answers on it. Left over from something that is gone, most likely."),
    Stopped("stopped", "Container stopped", "The container that publishes this port is not running."),
    Running("container", "Running container", null),
    Other("other", "Another program", "Something on this machine answers on the port, but not a container."),
    Unknown(null, "Forwards", null),
}

/** The count a view shows in the bar, once the engine answers (before that the lists are stand-ins). */
fun dockerCount(state: DockerState, v: DockerView): Int? = when (v) {
    DockerView.Containers -> state.containers.valueOrNull?.size
    DockerView.Stacks -> state.stacks.valueOrNull?.size
    DockerView.Images -> state.images.valueOrNull?.size
    DockerView.Volumes -> state.volumes.valueOrNull?.size
    DockerView.Networks -> state.networks.valueOrNull?.size
    DockerView.Forwards -> state.forwards.valueOrNull?.size
    DockerView.System -> null
}

/** A docker job in flight (stack action, image pull): its title, the output so far, and whether its drawer is open. */
data class JobView(val id: String, val title: String, val job: DockerJob = DockerJob(), val shown: Boolean = true)

/** A job's output as lines; what said it failed in --bad. */
fun jobLines(j: DockerJob): List<DsOutLine> = if (j.text.isEmpty()) emptyList() else j.text.trimEnd('\n', '\r').lines().map { DsOutLine(it.trimEnd('\r')) }

/** A job's state in words: running, done, exit 2. */
fun jobWord(j: DockerJob): Pair<String, DsDotKind> = when {
    !j.done -> "running" to DsDotKind.Warn
    (j.code ?: 0) == 0 -> "done" to DsDotKind.Ok
    else -> "exit ${j.code}" to DsDotKind.Bad
}

private val PRUNE_WORDS = mapOf(
    "images" to "Remove untagged images?",
    "images-all" to "Remove every unused image?",
    "containers" to "Remove every stopped container?",
    "volumes" to "Delete every unused volume and its data?",
    "networks" to "Remove unused networks?",
    "build" to "Clear the whole build cache?",
)

private val PRUNE_ITEMS = listOf(
    "containers" to "Remove stopped containers", "images" to "Remove untagged images", "images-all" to "Remove unused images",
    "volumes" to "Delete unused volumes", "networks" to "Remove unused networks", "build" to "Clear the build cache",
)

/** A call to the server where an older server, without the route, says so in words (never a crash, never "Not found"). */
internal suspend fun <T> dk(block: suspend () -> T): T = try { block() } catch (e: ApiException) {
    val words = errorOrUnsupported(e)
    throw if (words == ErrorWords.NOT_SUPPORTED) ApiException(400, words, e.body) else e
}

data class DockerState(
    val status: Load<DockerStatus> = Load.Loading,
    val view: DockerView = DockerView.Containers,
    val filter: String = "",
    val containers: Load<List<Container>> = Load.Loading,
    val stacks: Load<List<DockerStack>> = Load.Loading,
    val images: Load<List<DockerImage>> = Load.Loading,
    val volumes: Load<List<DockerVolume>> = Load.Loading,
    val networks: Load<List<DockerNetwork>> = Load.Loading,
    val engine: Load<DockerEngine> = Load.Loading,
    val disk: Load<DockerDisk> = Load.Loading,
    val job: JobView? = null,
    val busy: String? = null,
    val note: Actions.Note? = null,
    /** Crundi's forwards, and what is behind each (from Docker), by host. */
    val forwards: Load<List<Forward>> = Load.Loading,
    val behind: Map<String, DockerForward> = emptyMap(),
    val domain: String = "",
    /** Subdomains can be made (a domain with its certificate). */
    val subdomains: Boolean = false,
    val projects: List<String> = emptyList(),
    /** The stacks folded when the tab opens (each folds by a touch after that). */
    val folded: Set<String> = emptySet(),
)

class DockerEvents(
    val onView: (DockerView) -> Unit = {},
    val onFilter: (String) -> Unit = {},
    val onRefresh: () -> Unit = {},
    val onRetryStatus: () -> Unit = {},
    val onOpen: (Container) -> Unit = {},
    /** A container by its name (an image's, a volume's, a network's, a forward's). */
    val onOpenName: (String) -> Unit = {},
    val onOpenUrl: (String) -> Unit = {},
    val onAct: (Container, String) -> Unit = { _, _ -> },
    val onStack: (DockerStack, String) -> Unit = { _, _ -> },
    /** Pull an image; [done] says whether it started (the field keeps its words until then: F28). */
    /** Pull an image; [done] says null once it has started, or why it was refused. */
    val onPull: (String, done: (String?) -> Unit) -> Unit = { _, _ -> },
    val onRemoveImage: (DockerImage) -> Unit = {},
    val onRemoveVolume: (DockerVolume) -> Unit = {},
    val onRemoveNetwork: (DockerNetwork) -> Unit = {},
    /** images, images-all, containers, volumes, networks, build */
    val onPrune: (String) -> Unit = {},
    val onMeasure: () -> Unit = {},
    /** Add a forward; [done] gets null when it was made (the form closes then) or why it was refused (the form stays: F28). */
    val onAddForward: (NewForward, watch: Boolean, done: (String?) -> Unit) -> Unit = { _, _, _ -> },
    val onRemoveForward: (Forward) -> Unit = {},
    val onRemoveOrphans: () -> Unit = {},
    val onWatch: (Forward, Boolean) -> Unit = { _, _ -> },
    val onProject: (Forward, String) -> Unit = { _, _ -> },
    val onShowJob: (Boolean) -> Unit = {},
    val onCloseJob: () -> Unit = {},
    val onCloseNote: () -> Unit = {},
)

@Composable
fun DockerRoute() {
    val app = LocalAppServices.current
    val api = app.api
    val nav = LocalNavigator.current
    val host = LocalHost.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val actions = rememberActions()
    val scope = rememberCoroutineScope()
    var view by rememberSaveable { mutableStateOf(DockerView.Containers) }
    var filters by remember { mutableStateOf(mapOf<DockerView, String>()) }
    var force by remember { mutableStateOf(false) }
    var job by remember { mutableStateOf<JobView?>(null) }
    // A job's state is asked only while the app is in front; in the background it waits and goes on when back (F74).
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    val status = rememberLoad(force) { dk { api.docker.status(force) } }
    val ok = status.value.valueOrNull?.reachable == true
    val containers = rememberLoad(ok) { if (ok) dk { api.docker.containers(stats = true) } else emptyList() }
    val stacks = rememberLoad(ok) { if (ok) dk { api.docker.stacks() } else emptyList() }
    val images = rememberLoad(ok) { if (ok) dk { api.docker.images() } else emptyList() }
    val volumes = rememberLoad(ok) { if (ok) dk { api.docker.volumes() } else emptyList() }
    val networks = rememberLoad(ok) { if (ok) dk { api.docker.networks() } else emptyList() }
    val engine = rememberLoad(ok, view == DockerView.System) { if (ok) dk { api.docker.engine() } else DockerEngine() }
    val disk = rememberLoad(ok, view == DockerView.System) { if (ok && view == DockerView.System) dk { api.docker.disk() } else DockerDisk() }
    val forwards = rememberLoad(ok) { if (ok) dk { api.forwards.list() } else mv.obitech.crundi.api.model.Forwards() }
    // What is behind each forward; an older server without it: nothing said, nothing marked orphaned.
    val behind = rememberLoad(ok) { if (ok) runCatching { api.docker.forwards() }.getOrDefault(emptyList()) else emptyList() }
    val opts = rememberLoad(ok) { runCatching { api.forwards.options() }.getOrNull() }
    // The desktop's polling: containers every 3 s, stacks every 5 s, only while on screen and in front.
    if (ok) PollWhileShown(if (view == DockerView.Stacks) 5000 else 3000, view) {
        if (view == DockerView.Stacks) stacks.reload() else if (view == DockerView.Containers) containers.reload()
    }
    val reloadForwards = { forwards.reload(); behind.reload() }
    val reloadAll = { containers.reload(); stacks.reload(); images.reload(); volumes.reload(); networks.reload(); engine.reload(); disk.reload(); reloadForwards() }
    fun follow(title: String, started: (String?) -> Unit = {}, start: suspend () -> String) = actions.run("job") {
        val id = try { dk { start() } } catch (e: ApiException) { started(if (e.message == ErrorWords.NOT_SUPPORTED) "This server does not support pulling." else errorText(e)); throw e }
        started(null)
        job = JobView(id, title)
        scope.launch {
            var from = 0
            var text = ""
            while (true) {
                lifecycle.currentStateFlow.first { it.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED) }
                val j = try { api.docker.job(id, from) } catch (e: ApiException) { job = job?.copy(job = DockerJob(title, text + "\n(lost track of this job)", done = true, code = -1)); break }
                text = (text + j.text).takeLast(300_000)
                from = j.next
                val next = j.copy(text = text)
                if (job?.id == id && job?.job != next) job = job?.copy(job = next)
                if (j.done) {
                    actions.note = Actions.Note(if ((j.code ?: 0) == 0) "$title finished" else "$title failed (exit ${j.code})", (j.code ?: 0) != 0)
                    reloadAll(); break
                }
                delay(700)
            }
        }
    }
    val verbs = mapOf("start" to "Started", "stop" to "Stopped", "restart" to "Restarted", "pause" to "Paused", "unpause" to "Resumed", "kill" to "Killed")
    val o = opts.value.valueOrNull
    DockerScreen(
        DockerState(
            status.value, view, filters[view].orEmpty(), containers.value, stacks.value, images.value, volumes.value, networks.value, engine.value, disk.value,
            job, actions.busy, actions.note,
            forwards = when (val l = forwards.value) { is Load.Ready -> Load.Ready(l.value.forwards); is Load.Failed -> l; Load.Loading -> Load.Loading },
            behind = behind.value.valueOrNull.orEmpty().associateBy { it.host },
            domain = forwards.value.valueOrNull?.domain?.ifEmpty { null } ?: o?.domain.orEmpty(),
            subdomains = o?.choices?.any { it.id == "subdomain" && it.available } == true,
            projects = shell.projects.map { it.alias },
        ),
        DockerEvents(
            onView = { view = it },
            onFilter = { filters = filters + (view to it) },
            onRefresh = reloadAll,
            onRetryStatus = { if (force) status.reload() else force = true },
            onOpen = { c -> nav.to(DockerRoutes.container(c.id)) },
            onOpenName = { n -> nav.to(DockerRoutes.container(n)) },
            onOpenUrl = host::openExternal,
            onAct = { c, verb -> actions.run(c.id, "${verbs[verb] ?: verb} ${c.name}", containers::reload) { dk { api.docker.act(c.id, verb) } } },
            onStack = { s, a -> follow("${s.name}: compose $a") { api.docker.stackAction(s.name, a) } },
            onPull = { ref, done -> follow("Pull $ref", done) { api.docker.pull(ref) } },
            onRemoveImage = { i -> actions.run(i.id, "Removed ${i.name}", images::reload) { dk { api.docker.removeImage(i.id) } } },
            onRemoveVolume = { v -> actions.run(v.name, "Removed ${v.name}", volumes::reload) { dk { api.docker.removeVolume(v.name) } } },
            onRemoveNetwork = { n -> actions.run(n.id, "Removed ${n.name}", networks::reload) { dk { api.docker.removeNetwork(n.id) } } },
            onPrune = { kind ->
                actions.run("prune-$kind", after = reloadAll) {
                    val r = dk { api.docker.prune(kind) }
                    actions.note = Actions.Note("Removed ${r.removed}" + (if (r.reclaimed > 0) ", freed ${Fmt.bytes(r.reclaimed)}" else ""), false)
                }
            },
            // Measured while the old figures stay; the button waits meanwhile, so a second press measures nothing twice (F37, nit 15).
            onMeasure = {
                engine.reload()
                if (actions.busy != "measure") actions.run("measure") { disk.state.value = Load.Ready(dk { api.docker.disk() }) }
            },
            onAddForward = { f, watch, done ->
                actions.run("fwd", after = reloadForwards) {
                    try {
                        actions.orSentToOwner {
                            val made = dk { api.forwards.add(f) }
                            actions.note = Actions.Note("Forward ready: ${made.url}", false)
                            // It is there: refusing the form would add it twice (F74, as Info's). The watch's failure is said apart.
                            if (watch) try { api.forwards.setWatch(made.host, true) } catch (e: ApiException) {
                                actions.note = Actions.Note("Forward ready: ${made.url}. It is not watched: ${errorText(e)}", true)
                            }
                        }
                        done(null)
                    } catch (e: ApiException) { done(errorText(e)) }
                }
            },
            onRemoveForward = { f -> actions.run(f.host, "Removed ${f.host}", reloadForwards) { dk { api.forwards.remove(f.host) } } },
            onRemoveOrphans = {
                val gone = orphans(forwards.value.valueOrNull?.forwards.orEmpty(), behind.value.valueOrNull.orEmpty().associateBy { it.host })
                actions.run("orphans", after = reloadForwards) {
                    var n = 0
                    // Each that could not be removed is said, with why (F37, nit 15).
                    val failed = mutableListOf<String>()
                    for (f in gone) try { api.forwards.remove(f.host); n++ } catch (e: ApiException) { failed += "${f.host}: ${errorText(e)}" }
                    actions.note = Actions.Note(
                        "Removed $n orphaned forward${if (n == 1) "" else "s"}" + if (failed.isEmpty()) "" else ". Not removed: " + failed.joinToString("; "),
                        failed.isNotEmpty(),
                    )
                }
            },
            onWatch = { f, on -> actions.run(f.host, if (on) "You will be warned when ${f.host} goes down" else "No longer watching ${f.host}", reloadForwards) { dk { api.forwards.setWatch(f.host, on) } } },
            onProject = { f, p -> actions.run(f.host, if (p.isEmpty()) "${f.host} is not linked to a project" else "${f.host} now serves ${shell.projects.names().nameOf(p)}", reloadForwards) { dk { api.forwards.setProject(f.host, p) } } },
            onShowJob = { s -> job = job?.copy(shown = s) },
            onCloseJob = { job = null },
            onCloseNote = actions::clear,
        ),
    )
}

// ─── The tab ───

@Composable
fun DockerScreen(state: DockerState, events: DockerEvents = DockerEvents()) = DsTheme {
    BoxWithConstraints(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        val width = maxWidth
        val phone = dsPhone()
        val st = state.status
        val ready = st.valueOrNull
        val live = ready != null && ready.installed && ready.reachable
        // One search for the tab; each view keeps its own words (the route holds them by view).
        val search = remember(state.view) { DsSearch(state.filter, open = state.filter.isNotEmpty()) }
        val said by androidx.compose.runtime.rememberUpdatedState(state.filter)
        val onFilter by androidx.compose.runtime.rememberUpdatedState(events.onFilter)
        LaunchedEffect(search) { snapshotFlow { search.query }.collect { if (it != said) onFilter(it) } }
        var prune by remember { mutableStateOf<String?>(null) }
        var orphanAsk by remember { mutableStateOf(false) }
        var adding by remember { mutableStateOf(false) }
        var pulling by remember { mutableStateOf(false) }
        if (pulling) PullForm(events.onPull) { pulling = false }
        Column(Modifier.fillMaxSize()) {
            DsPageBar(
                "Docker", phone = phone,
                search = if (live && state.view != DockerView.System) search else null, searchHint = "Filter",
                left = if (!live) null else { { ViewPicker(state, width, events) } },
                actions = if (!live) null else {
                    {
                        if (width >= DkDimens.EngineFrom && ready!!.version.isNotBlank()) DsBarMeta { Text(dsFigures("Engine ", ready.version, figure = DsColors.T1)) }
                        // Only System has Refresh, as the web's: the lists keep themselves up to date.
                        if (state.view == DockerView.System) DsIconButton("refresh", "Refresh", events.onRefresh, phone = phone)
                        if (state.view == DockerView.Forwards && !phone) {
                            DsButton("Add forward", { adding = true }, variant = DsButtonVariant.Primary, small = true, icon = "plus", busy = state.busy == "fwd")
                        }
                        // Images: Pull in the bar, as the web's; on the phone in "…" as "Pull an image…".
                        if (state.view == DockerView.Images && !phone) {
                            DsButton("Pull", { pulling = true }, variant = DsButtonVariant.Primary, small = true, icon = "download", busy = state.busy == "job")
                        }
                        BarMenu(state, phone, onPrune = { prune = it }, onOrphans = { orphanAsk = true }, onAdd = { adding = true }, onPull = { pulling = true })
                    }
                },
            )
            state.note?.let { n ->
                DsAlertLine(if (n.error) DsAlertTone.Bad else DsAlertTone.Done, n.text, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Close", onAction = events.onCloseNote)
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                when {
                    st is Load.Loading -> DsLoading()
                    st is Load.Failed -> if (st.message == ErrorWords.NOT_SUPPORTED) DkUnsupported("the Docker tab") else DsFailed(dsCouldNotLoad("Docker", st.message), events.onRetryStatus)
                    ready != null && !ready.installed -> DsEmpty(
                        "Docker is not installed", icon = "docker",
                        body = "Install Docker Engine on this machine and this tab will manage it.", action = "Check again", onAction = events.onRetryStatus,
                    )
                    ready != null && !ready.reachable -> DsEmpty(
                        "Docker is installed, but Crundi cannot reach it", icon = "docker",
                        body = ready.error.ifEmpty { null }, action = "Try again", onAction = events.onRetryStatus,
                    )
                    else -> when (state.view) {
                        DockerView.Containers -> ContainersView(state, events)
                        DockerView.Stacks -> StacksView(state, events)
                        DockerView.Images -> ImagesView(state, events)
                        DockerView.Volumes -> VolumesView(state, events)
                        DockerView.Networks -> NetworksView(state, events)
                        DockerView.Forwards -> ForwardsView(state, events, onAdd = { adding = true }, onOrphans = { orphanAsk = true })
                        DockerView.System -> SystemView(state, events) { prune = it }
                    }
                }
            }
            state.job?.let { JobDrawer(it, phone, events) }
        }
        state.job?.let { if (it.shown && phone) JobSheet(it, events) }
        prune?.let { k ->
            DsAsk(
                DsAskSpec(PRUNE_WORDS[k] ?: "Clean up?", "Docker is shared by every project on this machine. A stopped container may be one someone means to start again.", confirm = "Clean", danger = true),
                onOk = { prune = null; events.onPrune(k) }, onCancel = { prune = null }, icon = "trash",
            )
        }
        if (orphanAsk) {
            val gone = orphans(state.forwards.valueOrNull.orEmpty(), state.behind)
            DsAsk(
                DsAskSpec(
                    "Remove ${gone.size} orphaned forward${if (gone.size == 1) "" else "s"}?",
                    "Nothing is behind them: no container publishes their ports and nothing answers on them. " + gone.joinToString(", ") { it.host } + " stop answering.",
                    confirm = "Remove", danger = true,
                ),
                onOk = { orphanAsk = false; events.onRemoveOrphans() }, onCancel = { orphanAsk = false }, icon = "trash",
            )
        }
        if (adding) AddForward(state.domain, state.subdomains, null, null, projects = state.projects, onDismiss = { adding = false }) { f, w, done -> events.onAddForward(f, w) { err -> done(err); if (err == null) adding = false } }
    }
}

/** The views: a segment from 700 (only its icons under 1040), a select under that. */
@Composable
private fun ViewPicker(state: DockerState, width: androidx.compose.ui.unit.Dp, events: DockerEvents) {
    val views = DockerView.entries
    if (width >= DkDimens.SelectUnder) {
        val words = width >= DkDimens.WordsFrom
        DsSegmented(
            views.map { it.label }, views.indexOf(state.view), { events.onView(views[it]) },
            counts = if (words) views.map { v -> dockerCount(state, v)?.toString() } else emptyList(),
            icons = if (words) emptyList() else views.map { it.icon }, iconOnly = !words,
        )
    } else {
        var open by remember { mutableStateOf(false) }
        Box {
            DsSelectField(
                // Its count beside it, no icon, as the web's select (UAT 7c, Docker and part 1 line 1).
                state.view.label, { open = true }, Modifier.widthIn(max = DkDimens.SelectW), small = true, open = open, label = "View",
                note = dockerCount(state, state.view)?.toString(),
            )
            DsActionMenu(open, { open = false }, title = "Docker", items = views.map { v ->
                DsActItem(v.label, icon = v.icon, ticked = v == state.view, value = dockerCount(state, v)?.toString()) { events.onView(v) }
            })
        }
    }
}

/** The bar's "…": what this view cleans, then every prune; destructive, each asks first. */
@Composable
private fun BarMenu(state: DockerState, phone: Boolean, onPrune: (String) -> Unit, onOrphans: () -> Unit, onAdd: () -> Unit, onPull: () -> Unit = {}) {
    var open by remember { mutableStateOf(false) }
    Box {
        DsIconButton("more", "More", { open = true }, open = open, phone = phone)
        val busy = state.busy?.startsWith("prune-") == true
        val own = when (state.view) {
            DockerView.Forwards -> {
                val n = orphans(state.forwards.valueOrNull.orEmpty(), state.behind).size
                // On the phone the bar has no room for Add forward: it is here, first.
                listOfNotNull(if (phone) DsActItem("Add forward", icon = "plus", why = if (state.busy == "fwd") "Adding…" else null, onClick = onAdd) else null) +
                listOf(DsActItem("Remove orphaned forwards", icon = "trash", danger = true, value = if (n > 0) "$n" else null, why = if (n == 0) "None has nothing behind it" else null, onClick = onOrphans))
            }
            DockerView.Images -> if (phone) listOf(DsActItem("Pull an image…", icon = "download", why = if (state.busy == "job") "A job is running" else null, onClick = onPull)) else emptyList()
            else -> emptyList()
        }
        DsActionMenu(
            open, { open = false }, title = if (state.view == DockerView.Forwards) "Forwards" else "Prune", alignEnd = true,
            items = dsActs(own, PRUNE_ITEMS.map { (k, label) -> DsActItem(label, icon = "trash", danger = true, why = if (busy) "Cleaning…" else null) { onPrune(k) } }),
        )
    }
}

/**
 * Pull an image (the web's pullForm): Image, mono, "nginx:alpine". It stays open until the pull has started;
 * refused, the words stay and it says why (F28).
 */
@Composable
internal fun PullForm(onPull: (String, done: (String?) -> Unit) -> Unit, onClose: () -> Unit) {
    var ref by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val go = { val r = ref.trim(); if (r.isEmpty()) error = "Type the image to pull" else { busy = true; error = null; onPull(r) { why -> busy = false; if (why == null) onClose() else error = why } } }
    DsDialog({ if (!busy) onClose() }, "Pull an image", closeButton = false) {
        Column(Modifier.padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Column {
                DsFieldLabel("Image")
                mv.obitech.crundi.ui.ds.DsSmallField(ref, { ref = it; error = null }, Modifier.fillMaxWidth(), placeholder = "nginx:alpine", mono = true, error = error, height = mv.obitech.crundi.ui.ds.dsFieldHeight())
                // Why, under the field (the web's form error).
                error?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad), modifier = Modifier.padding(top = DsDimens.S1)) }
            }
            DsAskButtons("Pull", go, { if (!busy) onClose() }, busy = busy, icon = "download")
        }
    }
}

// ─── Small parts ───

/** A mono tag; with [onClick] a link (a container's name opens its page, a forward opens its address). */
@Composable
fun DkTag(text: String, onClick: (() -> Unit)? = null, label: String? = null, color: Color = DsColors.T2) {
    val m = if (onClick == null) Modifier else Modifier
        .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, role = Role.Button, onClickLabel = label, onClick = onClick)
        .then(if (label != null) Modifier.semantics { contentDescription = label } else Modifier)
    DsTag(text, m.background(Color.Transparent, DsPlanningDimens.TagShape), color = color)
}

/** An address that reaches a container: the forward's name in the accent, opening it. */
@Composable
fun AddrTag(a: AddrChip, onOpenUrl: (String) -> Unit) =
    DkTag(a.host + if (a.public) " (public)" else "", onClick = if (a.url.isNotEmpty()) ({ onOpenUrl(a.url) }) else null, label = "Open ${a.url.ifEmpty { a.host }}", color = DsColors.Accent)

/** The names of containers, each opening its page; past [max] a "+n". */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NameTags(names: List<String>, max: Int, onOpen: (String) -> Unit, extra: @Composable () -> Unit = {}) {
    FlowRow(Modifier.padding(top = DsDimens.S1), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        extra()
        for (n in names.take(max)) DkTag(n, { onOpen(n) }, "Open $n", color = DsColors.T1)
        if (names.size > max) DkTag("+${names.size - max}")
    }
}

/** A row's "…" with its menu. */
@Composable
private fun RowMenu(title: String, open: Boolean, onOpen: () -> Unit, onDismiss: () -> Unit, items: List<mv.obitech.crundi.ui.ds.DsAct>) {
    Box {
        DsIconButton("more", "What to do with $title", onOpen, row = true, open = open)
        DsActionMenu(open, onDismiss, items, title = title, alignEnd = true)
    }
}

/** Loading, failure, and the rows of one list. */
@Composable
private fun <T> DkList(load: Load<List<T>>, onRetry: () -> Unit, what: String, unsupported: String, body: LazyListScope.(List<T>) -> Unit) {
    when (load) {
        Load.Loading -> DsLoading()
        // A route the server does not have is an empty state, not a failure (ruling 33); it names the thing, as the web's (F59).
        is Load.Failed -> if (load.message == ErrorWords.NOT_SUPPORTED) DkUnsupported(unsupported)
            else DsFailed(dsCouldNotLoad(what, load.message), onRetry)
        is Load.Ready -> DsListPage { body(load.value) }
    }
}

/** "This server does not support images": what an older server lacks, named (F59, the web's words). */
@Composable
internal fun DkUnsupported(what: String, fill: Boolean = true, icon: String = "docker") =
    DsEmpty("This server does not support $what", icon = icon, body = "Update the server to use it.", fill = fill)

/** A line's figures in mono --t1 and its words in the line's grey, as the web's summary (UAT 7c, Docker). */
internal fun dkStrongFigures(s: String): AnnotatedString = androidx.compose.ui.text.buildAnnotatedString {
    var at = 0
    for (m in DK_FIGURE.findAll(s)) {
        append(s.substring(at, m.range.first))
        withStyle(androidx.compose.ui.text.SpanStyle(fontFamily = DsType.Mono, fontFeatureSettings = DsType.Tabular, color = DsColors.T1)) { append(m.value) }
        at = m.range.last + 1
    }
    append(s.substring(at))
}

private val DK_FIGURE = Regex("""\d[\d.,]*%?(?: [KMGT]?B\b)?""")

/** A line of words over a list: 12 round it on the phone, where the list has none. */
@Composable
private fun ListNote(text: AnnotatedString, phone: Boolean) =
    Text(text, style = DsType.Meta, modifier = Modifier.padding(horizontal = if (phone) DsDimens.S3 else DsDimens.S2, vertical = DsDimens.S2))

// ─── Containers ───

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ContainersView(state: DockerState, events: DockerEvents) {
    val phone = dsPhone()
    val byPort = remember(state.behind) { forwardsByPort(state.behind.values) }
    DkList(state.containers, events.onRefresh, "the containers", "the list of containers") { all ->
        if (all.isEmpty()) { item { DsEmpty("No containers", icon = "docker", body = "Nothing has been created on this machine yet.", fill = false) }; return@DkList }
        // One line for them all, in place of tiles: how many, in which state, and what they use.
        item(key = "head") { ListNote(dkStrongFigures(DockerFmt.summary(all)), phone) }
        val shown = all.filter { c -> DockerFmt.matches(state.filter, c.name, c.image, c.status, c.project, c.service, c.ports.joinToString(" ") { DockerFmt.port(it) }, addressChips(c, byPort).joinToString(" ") { it.host }) }
        if (shown.isEmpty()) item { DsNoMatch(state.filter, fill = false) }
        items(shown, key = { it.id }) { c -> ContainerRow(c, state.busy == c.id, addressChips(c, byPort), events) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ContainerRow(c: Container, busy: Boolean, addrs: List<AddrChip>, events: DockerEvents) {
    var menu by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<String?>(null) }
    val ports = DockerFmt.published(c)
    DsListRow(
        // As the web's row: the short id after the name, the state first, then the image and the project (UAT 7c, Docker).
        c.name, id = c.id.take(12).ifEmpty { null }, sub = listOf(c.status, c.image, c.project).filter { it.isNotEmpty() }.joinToString(" · "), divider = true,
        // An unhealthy container's state line in --warn.
        subTone = if (DockerFmt.stateKey(c) == "unhealthy") DsSubTone.Warn else DsSubTone.Plain,
        lead = { DsStatusDot(DockerFmt.dot(c), label = DockerFmt.stateKey(c)) },
        rt = if (c.running) listOf(dsFigures("", Fmt.pct(c.stats?.cpuPct), " CPU"), dsFigures("", Fmt.bytes(c.stats?.memory))) else emptyList(),
        onClick = { events.onOpen(c) }, onLongClick = { menu = true }, onClickLabel = "Open ${c.name}",
        more = if (ports.isEmpty() && addrs.isEmpty()) null else {
            {
                FlowRow(Modifier.padding(top = DsDimens.S1), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                    for (p in ports.take(3)) DkTag(DockerFmt.port(p))
                    for (a in addrs) AddrTag(a, events.onOpenUrl)
                }
            }
        },
        trailing = {
            RowMenu(c.name, menu, { menu = true }, { menu = false }, containerActs(c, busy, onOpen = { events.onOpen(c) }, onAct = { v -> if (v == "stop" || v == "kill") ask = v else events.onAct(c, v) }))
        },
    )
    ask?.let { v -> StopAsk(c, v, onOk = { ask = null; events.onAct(c, v) }, onCancel = { ask = null }) }
}

/** What can be done to a container in its state: start or resume, stop, restart, pause, kill (last, in --bad). */
fun containerActs(c: Container, busy: Boolean, onOpen: (() -> Unit)?, onAct: (String) -> Unit): List<mv.obitech.crundi.ui.ds.DsAct> {
    val why = if (busy) "Working on it…" else null
    val open = listOfNotNull(onOpen?.let { DsActItem("Open", icon = "chevron-right", onClick = it) })
    val run = when (c.state) {
        "running" -> listOf(
            DsActItem("Stop", icon = "stop", why = why) { onAct("stop") },
            DsActItem("Restart", icon = "rotate-ccw", why = why) { onAct("restart") },
            DsActItem("Pause", icon = "pause", why = why) { onAct("pause") },
        )
        "paused" -> listOf(DsActItem("Resume", icon = "play", why = why) { onAct("unpause") }, DsActItem("Stop", icon = "stop", why = why) { onAct("stop") })
        else -> listOf(DsActItem("Start", icon = "play", why = why) { onAct("start") })
    }
    val kill = if (c.state == "running") listOf(DsActItem("Kill", icon = "zap", danger = true, why = why) { onAct("kill") }) else emptyList()
    return dsActs(open, run, kill)
}

/** Stop and kill ask first. */
@Composable
fun StopAsk(c: Container, verb: String, onOk: () -> Unit, onCancel: () -> Unit) = DsAsk(
    if (verb == "kill") DsAskSpec("Kill ${c.name} now?", "Docker sends SIGKILL: the processes inside get no chance to finish what they are doing.", confirm = "Kill", danger = true)
    else DsAskSpec("Stop ${c.name}?", "Docker asks its processes to end, then stops them after 10 seconds.", confirm = "Stop", danger = true),
    onOk = onOk, onCancel = onCancel, icon = if (verb == "kill") "zap" else "stop",
)

// ─── Stacks ───

@Composable
private fun StacksView(state: DockerState, events: DockerEvents) {
    var folded by rememberSaveable { mutableStateOf(state.folded.toList()) }
    // On the phone the tree sits inside the page's 12, its hairlines too, as the web's ds-page (F74, 18).
    val inset = if (dsPhone()) Modifier.padding(horizontal = DsDimens.S3) else Modifier
    DkList(state.stacks, events.onRefresh, "the stacks", "Compose stacks") { all ->
        if (all.isEmpty()) { item { DsEmpty("No Compose projects", icon = "layers", body = "Projects started with docker compose show here, with their services.", fill = false) }; return@DkList }
        val shown = all.filter { s -> DockerFmt.matches(state.filter, s.name, s.directory, s.containers.joinToString(" ") { it.name + " " + it.service + " " + it.image }) }
        if (shown.isEmpty()) item { DsNoMatch(state.filter, fill = false) }
        for (s in shown) {
            val open = s.name !in folded
            item(key = "s-${s.name}") { StackRow(s, open, state.busy == "job", onToggle = { folded = if (open) folded + s.name else folded - s.name }, events, inset) }
            if (open) items(s.containers, key = { "c-${s.name}-${it.id}" }) { c ->
                DsTreeRow(
                    // The state is the dot before the name and the first words under it, so nothing runs to the edge.
                    DsTreeItem(c.id, c.service.ifEmpty { c.name }, level = 1, sub = listOf(c.status, c.name, c.image, DockerFmt.published(c).take(2).joinToString("  ") { DockerFmt.port(it) }).filter { it.isNotEmpty() }.joinToString(" · ")),
                    inset,
                    onOpen = { events.onOpen(c) },
                    dot = DockerFmt.dot(c),
                )
            }
        }
    }
}

@Composable
private fun StackRow(s: DockerStack, open: Boolean, busy: Boolean, onToggle: () -> Unit, events: DockerEvents, modifier: Modifier = Modifier) {
    var menu by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<String?>(null) }
    val kind = when { s.total > 0 && s.live == s.total -> DsDotKind.Ok; s.live == 0 -> DsDotKind.Idle; else -> DsDotKind.Warn }
    DsTreeRow(
        DsTreeItem(s.name, s.name, icon = "layers", sub = stackSub(s), children = s.containers.isNotEmpty(), open = open),
        modifier,
        onToggle = onToggle,
        end = {
            DsStatusDot(kind)
            Text(dsFigures("", "${s.live}/${s.total}", " running"), maxLines = 1, softWrap = false)
            val why = when { busy -> "A job is running"; else -> null }
            val noFile = if (!s.filesPresent) "Needs the compose file, which was not found" else why
            RowMenu(s.name, menu, { menu = true }, { menu = false }, dsActs(
                listOf(
                    DsActItem("Up", icon = "arrow-up", why = noFile, description = "docker compose up -d") { events.onStack(s, "up") },
                    DsActItem("Pull", icon = "download", why = noFile) { events.onStack(s, "pull") },
                ),
                if (s.live > 0) listOf(DsActItem("Restart", icon = "rotate-ccw", why = why) { events.onStack(s, "restart") })
                else listOf(DsActItem("Start", icon = "play", why = why) { events.onStack(s, "start") }),
                listOfNotNull(
                    if (s.live > 0) DsActItem("Stop", icon = "stop", danger = true, why = why) { ask = "stop" } else null,
                    DsActItem("Down", icon = "trash", danger = true, why = why, description = "Removes its containers and networks") { ask = "down" },
                ),
            ))
        },
    )
    ask?.let { a ->
        DsAsk(
            if (a == "down") DsAskSpec("Down: remove the containers of ${s.name}?", "docker compose down stops and removes the stack's containers and networks. Volumes stay.", confirm = "Down", danger = true)
            else DsAskSpec("Stop ${s.name}?", "Every container of the stack stops.", confirm = "Stop", danger = true),
            onOk = { ask = null; events.onStack(s, a) }, onCancel = { ask = null }, icon = if (a == "down") "trash" else "stop",
        )
    }
}

// ─── Images, volumes, networks ───

@Composable
private fun ImagesView(state: DockerState, events: DockerEvents) {
    val phone = dsPhone()
    var ask by remember { mutableStateOf<DockerImage?>(null) }
    DkList(state.images, events.onRefresh, "the images", "images") { all ->
        // Pull is the bar's (its form, as the web's); here the list's count and size.
        item(key = "count") {
            Text(dsFigures("", "${all.size}", " images, ", "${all.count { it.usedBy.isNotEmpty() }}", " in use · ", Fmt.bytes(all.sumOf { it.size })), style = DsType.Meta, modifier = Modifier.padding(horizontal = if (phone) DsDimens.S3 else 0.dp).padding(bottom = DsDimens.S2))
        }
        if (all.isEmpty()) { item { DsEmpty("No images", icon = "archive", fill = false) }; return@DkList }
        val shown = all.filter { i -> DockerFmt.matches(state.filter, i.name, i.id, i.tags.joinToString(" "), i.usedBy.joinToString(" ")) }
        if (shown.isEmpty()) item { DsNoMatch(state.filter, fill = false) }
        items(shown, key = { it.id }) { i ->
            var menu by remember { mutableStateOf(false) }
            DsListRow(
                i.name, id = i.id, divider = true,
                sub = listOfNotNull(DockerFmt.ago(i.created * 1000), i.tags.drop(1).takeIf { it.isNotEmpty() }?.let { "also " + it.joinToString(", ") }).joinToString(" · "),
                lead = { mv.obitech.crundi.ui.ds.DsIcon("archive", size = DsDimens.IconRow, tint = DsColors.T3) },
                rt = listOf(dsFigures("", Fmt.bytes(i.size))),
                onLongClick = { menu = true },
                more = { NameTags(i.usedBy, 4, events.onOpenName) { if (i.usedBy.isEmpty()) DkTag(if (i.dangling) "untagged" else "unused", color = if (i.dangling) DsColors.Warn else DsColors.T3) } },
                trailing = {
                    RowMenu(i.name, menu, { menu = true }, { menu = false }, listOf(
                        DsActItem("Remove", icon = "trash", danger = true, why = if (i.usedBy.isNotEmpty()) "In use: remove its containers first" else if (state.busy == i.id) "Removing…" else null) { ask = i },
                    ))
                },
            )
        }
    }
    ask?.let { i -> DsAsk(DsAskSpec("Remove ${i.name}?", "The image is deleted from this machine. It can be pulled again.", confirm = "Remove", danger = true), onOk = { ask = null; events.onRemoveImage(i) }, onCancel = { ask = null }, icon = "trash") }
}

@Composable
private fun VolumesView(state: DockerState, events: DockerEvents) {
    val phone = dsPhone()
    val clip = androidx.compose.ui.platform.LocalClipboardManager.current
    var ask by remember { mutableStateOf<DockerVolume?>(null) }
    DkList(state.volumes, events.onRefresh, "the volumes", "volumes") { all ->
        if (all.isEmpty()) { item { DsEmpty("No volumes", icon = "hard-drive", fill = false) }; return@DkList }
        item(key = "head") { ListNote(dsFigures("", "${all.size}", " volumes, ", "${all.count { it.usedBy.isEmpty() }}", " not used by any container. Sizes are under System."), phone) }
        val shown = all.filter { v -> DockerFmt.matches(state.filter, v.name, v.project, v.driver, v.mountpoint, v.usedBy.joinToString(" ")) }
        if (shown.isEmpty()) item { DsNoMatch(state.filter, fill = false) }
        items(shown, key = { it.name }) { v ->
            var menu by remember { mutableStateOf(false) }
            val name = if (v.anonymous) "anonymous ${v.name.take(12)}" else v.name
            DsListRow(
                name, divider = true,
                sub = listOfNotNull(v.driver, v.project.ifEmpty { null }, DockerFmt.ago(Fmt.iso(v.created))).joinToString(" · "),
                lead = { mv.obitech.crundi.ui.ds.DsIcon("hard-drive", size = DsDimens.IconRow, tint = DsColors.T3) },
                onLongClick = { menu = true },
                more = {
                    // Its folder on this machine.
                    if (v.mountpoint.isNotEmpty()) SelectionContainer {
                        Text(v.mountpoint, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = DsDimens.S05))
                    }
                    NameTags(v.usedBy, 6, events.onOpenName) { if (v.usedBy.isEmpty()) DkTag("unused", color = DsColors.T3) }
                },
                trailing = {
                    RowMenu(name, menu, { menu = true }, { menu = false }, dsActs(
                        listOfNotNull(if (v.mountpoint.isNotEmpty()) DsActItem("Copy its folder", icon = "copy", description = v.mountpoint) { clip.setText(AnnotatedString(v.mountpoint)) } else null),
                        listOf(DsActItem("Delete", icon = "trash", danger = true, why = if (v.usedBy.isNotEmpty()) "In use" else if (state.busy == v.name) "Deleting…" else null) { ask = v }),
                    ))
                },
            )
        }
    }
    ask?.let { v -> DsAsk(DsAskSpec("Delete its data?", "The volume ${v.name} and everything in it are deleted for good.", confirm = "Delete", danger = true), onOk = { ask = null; events.onRemoveVolume(v) }, onCancel = { ask = null }, icon = "trash") }
}

@Composable
private fun NetworksView(state: DockerState, events: DockerEvents) {
    val phone = dsPhone()
    var ask by remember { mutableStateOf<DockerNetwork?>(null) }
    DkList(state.networks, events.onRefresh, "the networks", "networks") { all ->
        if (all.isEmpty()) { item { DsEmpty("No networks", icon = "network", fill = false) }; return@DkList }
        item(key = "head") { ListNote(dsFigures("", "${all.size}", " networks, ", "${all.count { !it.builtin && it.usedBy.isEmpty() }}", " unused"), phone) }
        val shown = all.filter { n -> DockerFmt.matches(state.filter, n.name, n.driver, n.subnet, n.project, n.usedBy.joinToString(" ")) }
        if (shown.isEmpty()) item { DsNoMatch(state.filter, fill = false) }
        items(shown, key = { it.id }) { n ->
            var menu by remember { mutableStateOf(false) }
            DsListRow(
                n.name, divider = true,
                sub = listOfNotNull(n.driver, n.scope, n.subnet.ifEmpty { null }, n.gateway.ifEmpty { null }?.let { "via $it" }).joinToString(" · "),
                lead = { mv.obitech.crundi.ui.ds.DsIcon("network", size = DsDimens.IconRow, tint = DsColors.T3) },
                onLongClick = { menu = true },
                more = if (!n.builtin && !n.internal && n.usedBy.isEmpty()) null else {
                    {
                        NameTags(n.usedBy, 6, events.onOpenName) {
                            if (n.builtin) DkTag("built in", color = DsColors.T3)
                            if (n.internal) DkTag("internal", color = DsColors.T3)
                        }
                    }
                },
                trailing = {
                    RowMenu(n.name, menu, { menu = true }, { menu = false }, listOf(
                        DsActItem("Remove", icon = "trash", danger = true, why = when { n.builtin -> "Docker's own"; n.usedBy.isNotEmpty() -> "In use"; state.busy == n.id -> "Removing…"; else -> null }) { ask = n },
                    ))
                },
            )
        }
    }
    ask?.let { n -> DsAsk(DsAskSpec("Remove ${n.name}?", "Containers can no longer join it.", confirm = "Remove", danger = true), onOk = { ask = null; events.onRemoveNetwork(n) }, onCancel = { ask = null }, icon = "trash") }
}

// ─── Forwards ───

@Composable
private fun ForwardsView(state: DockerState, events: DockerEvents, onAdd: () -> Unit, onOrphans: () -> Unit) {
    val phone = dsPhone()
    val names = LocalProjectNames.current
    DkList(state.forwards, events.onRefresh, "the forwards", "forwards in the Docker tab") { all ->
        if (all.isEmpty()) {
            item {
                DsEmpty(
                    "No forwards", icon = "globe", fill = false,
                    body = "A forward reaches a port on this machine through Crundi, by name: for a container, or for anything else listening here.",
                    action = "Add forward", onAction = onAdd,
                )
            }
            return@DkList
        }
        val lost = orphans(all, state.behind)
        item(key = "head") {
            Column(Modifier.padding(horizontal = if (phone) DsDimens.S3 else 0.dp)) {
                ListNote(dsFigures("", "${all.size}", if (all.size == 1) " forward" else " forwards", if (state.domain.isNotEmpty()) " · " else "", state.domain), false)
                if (lost.isNotEmpty()) DsAlertLine(
                    DsAlertTone.Warn, "${lost.size} with nothing behind ${if (lost.size == 1) "it" else "them"}", Modifier.padding(bottom = DsDimens.S2),
                    actionLabel = "Remove orphaned", onAction = onOrphans, actionBusy = state.busy == "orphans",
                )
            }
        }
        val shown = all.filter { f -> forwardMatches(state.filter, f, state.behind[f.host], names.nameOf(f.project)) }
        if (shown.isEmpty()) item { DsNoMatch(state.filter, fill = false) }
        val grouped = shown.groupBy { f -> fwdState(state.behind[f.host]).let { s -> FwdGroup.entries.firstOrNull { it.state == s } ?: FwdGroup.Unknown } }
        for (g in FwdGroup.entries) {
            val rows = grouped[g] ?: continue
            if (g != FwdGroup.Unknown || grouped.size > 1) item(key = "g-${g.name}") {
                Column(Modifier.padding(horizontal = if (phone) DsDimens.S3 else DsDimens.S2).padding(top = DsDimens.S3)) {
                    DsSectionHead(g.title, count = "${rows.size}")
                    if (g.help != null) Text(g.help, style = DsType.Desc, modifier = Modifier.padding(bottom = DsDimens.S2, top = if (phone) DsDimens.S2 else 0.dp))
                }
            }
            items(rows, key = { "f-${it.host}" }) { f -> ForwardRow(f, state.behind[f.host], state, events) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ForwardRow(f: Forward, d: DockerForward?, state: DockerState, events: DockerEvents) {
    var menu by remember { mutableStateOf(false) }
    var pick by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf(false) }
    val busy = state.busy == f.host
    val kind = when (fwdState(d)) { "container" -> DsDotKind.Ok; "stopped" -> DsDotKind.Bad; "orphaned" -> DsDotKind.Warn; "other" -> DsDotKind.Info; else -> DsDotKind.Idle }
    DsListRow(
        f.host, divider = true,
        note = if (f.public) "public" else null,
        sub = listOfNotNull("port ${f.port}", if (f.mode == "path") "path" else "subdomain", f.project.ifEmpty { null }?.let { projectName(it) }, f.description.ifEmpty { null }).joinToString(" · "),
        lead = { DsStatusDot(kind, label = FwdGroup.entries.firstOrNull { it.state == fwdState(d) }?.title) },
        rt = listOfNotNull(if (f.watch) AnnotatedString("watched") else null),
        onClick = if (f.url.isNotEmpty()) ({ events.onOpenUrl(f.url) }) else null, onLongClick = { menu = true }, onClickLabel = "Open ${f.url}",
        more = {
            FlowRow(Modifier.padding(top = DsDimens.S1), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                if (f.url.isNotEmpty()) DkTag(f.url.removePrefix("https://").removePrefix("http://"), { events.onOpenUrl(f.url) }, "Open ${f.url}", color = DsColors.Accent)
                d?.container?.let { c -> DkTag(c.name + if (c.health == "unhealthy") " · unhealthy" else "", { events.onOpenName(c.name) }, "Open ${c.name}", color = if (c.running && c.health != "unhealthy") DsColors.T1 else DsColors.Bad) }
            }
        },
        trailing = {
            Box {
                RowMenu(f.host, menu, { menu = true }, { menu = false }, dsActs(
                    listOf(
                        DsActItem("Open", icon = "external-link", why = if (f.url.isEmpty()) "It has no address yet" else null) { events.onOpenUrl(f.url) },
                        DsActItem(if (f.watch) "Stop warning" else "Warn me if it goes down", icon = "bell", why = if (busy) "Working on it…" else null) { events.onWatch(f, !f.watch) },
                        DsActItem("Project", icon = "folder", value = if (f.project.isEmpty()) "none" else projectName(f.project), why = if (busy) "Working on it…" else null) { pick = true },
                    ),
                    listOf(DsActItem("Remove", icon = "trash", danger = true, why = if (busy) "Working on it…" else null) { ask = true }),
                ))
                DsActionMenu(pick, { pick = false }, title = "Which project does ${f.host} serve?", alignEnd = true, items = dsActs(
                    listOf(DsActItem("No project", icon = "minus", ticked = f.project.isEmpty()) { events.onProject(f, "") }),
                    state.projects.map { p -> DsActItem(projectName(p), icon = "folder", ticked = p == f.project, description = "Its outside collaborators can open it") { events.onProject(f, p) } },
                ))
            }
        },
    )
    if (ask) DsAsk(
        DsAskSpec("Remove ${f.host}?", "${f.url.ifEmpty { f.host }} stops answering. Whatever is on port ${f.port} keeps running.", confirm = "Remove forward", danger = true),
        onOk = { ask = false; events.onRemoveForward(f) }, onCancel = { ask = false }, icon = "trash",
    )
}

/**
 * The shared add-forward form (AddForward.kt) in its dialog; from a container's port it is filled in and serves the
 * container's project. [projects]: those a forward can serve, offered when no container chooses one.
 */
@Composable
fun AddForward(
    domain: String, subdomains: Boolean, port: Int?, c: Container?, project: String = c?.project.orEmpty(), projects: List<String> = emptyList(),
    onDismiss: () -> Unit,
    /** Make it; the form stays open, busy, until [done] says it was made (null) or why not (F28: nothing typed is lost). */
    onCreate: (NewForward, Boolean, done: (String?) -> Unit) -> Unit,
) {
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val form = ForwardForm(
        domain = domain, subdomains = subdomains, port = port, name = c?.let { forwardSlug(it.service.ifEmpty { it.name }) }.orEmpty(),
        projects = if (c != null) emptyList() else projects, project = project,
    )
    DsDialog({ if (!busy) onDismiss() }, if (port != null) "Add a forward to port $port" else "Add a forward", description = "A forward reaches a port on this machine by name, through Crundi.", closeButton = false) {
        error?.let { DsAlertLine(DsAlertTone.Bad, it, Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2, vertical = DsDimens.S1), icon = "alert-circle") }
        // Its Cancel through the dialog: the form says what changed (AddForwardForm's DsFormLeave) and it may ask first (ruling 34).
        AddForwardForm(form, dsFormCancel { if (!busy) onDismiss() }, { f, w ->
            busy = true; error = null
            onCreate(if (c != null) f.copy(project = project.ifEmpty { null }, description = "Container ${c.name}") else f, w) { why -> busy = false; error = why }
        }, busy = busy)
    }
}

// ─── System ───

@Composable
private fun SystemView(state: DockerState, events: DockerEvents, onPrune: (String) -> Unit) {
    DsPage {
        when (val l = state.engine) {
            Load.Loading -> Column { DsSectionHead("Engine"); DsLoading(fill = false) }
            is Load.Failed -> Column { DsSectionHead("Engine"); if (l.message == ErrorWords.NOT_SUPPORTED) DkUnsupported("the engine’s details", fill = false) else DsFailed(dsCouldNotLoad("the engine", l.message), events.onMeasure) }
            is Load.Ready -> with(l.value) {
                // Its warnings first, then Engine and Contents side by side where there is room, as the web's.
                if (warnings.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) { for (w in warnings) DsAlertLine(DsAlertTone.Warn, w) }
                val engine = @Composable { m: Modifier ->
                    Column(m) {
                        DsSectionHead("Engine")
                        DsListCard(null) {
                            DsKeyValue("Engine", "$version (API $apiVersion)")
                            DsKeyValue("Compose", compose.ifEmpty { "not installed" })
                            DsKeyValue("System", os, mono = false)
                            DsKeyValue("Kernel", kernel)
                            DsKeyValue("Machine", "$cpus CPUs · ${Fmt.bytes(memory)} · $arch")
                            DsKeyValue("Storage", storageDriver)
                            DsKeyValue("Cgroups", cgroup)
                            DsKeyValue("Data", rootDir, copy = true)
                        }
                    }
                }
                val contents = @Composable { m: Modifier ->
                    Column(m) {
                        DsSectionHead("Contents")
                        DsListCard(null) {
                            DsKeyValue("Containers", "$containers ($running running, $paused paused, $stopped stopped)")
                            DsKeyValue("Images", "$images")
                        }
                    }
                }
                if (dsPhone()) Column(verticalArrangement = Arrangement.spacedBy(DsPageDimens.SectionGap)) { engine(Modifier.fillMaxWidth()); contents(Modifier.fillMaxWidth()) }
                else Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S4), verticalAlignment = Alignment.Top) { engine(Modifier.weight(1f)); contents(Modifier.weight(1f)) }
            }
        }
        Column {
            DsSectionHead("Disk use") {
                DsButton("Measure again", events.onMeasure, variant = DsButtonVariant.Ghost, small = true, icon = "refresh", busy = state.disk is Load.Loading || state.busy == "measure")
            }
            Text("Docker is shared by every project on this machine. A stopped container may be one someone means to start again.", style = DsType.Desc, modifier = Modifier.padding(bottom = DsDimens.S2))
            when (val l = state.disk) {
                Load.Loading -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    DsSpinner()
                    Text("Measuring… Docker walks every layer for this, which can take a while.", style = DsType.Desc)
                }
                is Load.Failed -> if (l.message == ErrorWords.NOT_SUPPORTED) DkUnsupported("measuring disk use", fill = false, icon = "hard-drive") else DsFailed(dsCouldNotLoad("the disk use", l.message), events.onMeasure)
                is Load.Ready -> {
                    val d = l.value
                    DsListCard(null) {
                        DiskRow("Images", "Cleaning removes every image no container uses", d.images, "images-all", state.busy, onPrune)
                        DiskRow("Stopped containers", "Their writable layers; running ones are kept", d.containers, "containers", state.busy, onPrune)
                        DiskRow("Volumes", "Data in volumes no container uses. Deleted for good.", d.volumes, "volumes", state.busy, onPrune)
                        DiskRow("Build cache", "Rebuilt on the next build", d.build, "build", state.busy, onPrune)
                    }
                }
            }
        }
    }
}

@Composable
private fun DiskRow(label: String, note: String, use: DiskUse?, kind: String, busy: String?, onClean: (String) -> Unit) {
    DsSettingRow(
        label + (use?.count?.let { " ($it)" } ?: ""),
        desc = (use?.error?.ifEmpty { null } ?: note) + "\n" + "${Fmt.bytes(use?.size)} · ${Fmt.bytes(use?.reclaimable)} reclaimable",
    ) {
        DsButton(
            "Clean", { onClean(kind) }, variant = DsButtonVariant.Danger, small = true, busy = busy == "prune-$kind",
            enabled = busy?.startsWith("prune-") != true && (kind == "containers" || (use?.reclaimable ?: 0) > 0 || (use?.error ?: "").isNotEmpty()),
        )
    }
}

// ─── Job output ───

/**
 * A job's drawer at the foot: its title, its state, and its output, which follows its end. Put away, the head
 * stays (the job keeps running) and Show opens it again; on the phone the output is a sheet over the tab.
 */
@Composable
fun JobDrawer(job: JobView, phone: Boolean, events: DockerEvents) {
    val j = job.job
    val (word, kind) = jobWord(j)
    Column(Modifier.fillMaxWidth().background(DsColors.Bg1).drawTopLine()) {
        Row(
            Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S2, top = DsDimens.S1, bottom = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            if (!j.done) DsSpinner() else DsStatusDot(kind)
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text(job.title, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                Text(word, style = DsType.Meta, maxLines = 1)
            }
            val showing = job.shown
            DsButton(if (showing) "Put away" else "Show", { events.onShowJob(!showing) }, variant = DsButtonVariant.Ghost, small = true, icon = if (showing) "chevron-down" else "chevron-up")
            if (j.done) DsIconButton("x", "Close", events.onCloseJob, row = true)
        }
        if (job.shown && !phone) DsOutputBox(jobLines(j), Modifier.padding(start = DsDimens.S3, end = DsDimens.S3, bottom = DsDimens.S3), empty = "Starting…")
    }
}

/** The phone's sheet over the tab with a job's output; put away, it keeps running and its head stays at the foot. */
@Composable
fun JobSheet(job: JobView, events: DockerEvents) {
    val j = job.job
    DsBottomSheet({ events.onShowJob(false) }, title = job.title, description = if (j.done) jobWord(j).first else "Running. Put it away and it keeps running.", form = true, dialog = true) {
        DsOutputBox(jobLines(j), Modifier.padding(bottom = DsDimens.S3), empty = "Starting…")
    }
}

private fun Modifier.drawTopLine(): Modifier = drawBehind {
    val h = DsDimens.Hairline.toPx()
    drawLine(DsColors.Line, androidx.compose.ui.geometry.Offset(0f, h / 2), androidx.compose.ui.geometry.Offset(size.width, h / 2), h)
}
