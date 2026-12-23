package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.DockerShellEvent
import mv.obitech.crundi.api.StorageRefused
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.model.StorageCopy
import mv.obitech.crundi.api.model.StorageReport
import mv.obitech.crundi.api.model.Worker
import mv.obitech.crundi.api.model.WorkerCode
import mv.obitech.crundi.api.model.WorkerEvent
import mv.obitech.crundi.api.model.WorkerJob
import mv.obitech.crundi.api.model.WorkerStorage
import mv.obitech.crundi.api.model.WorkersOverview
import mv.obitech.crundi.api.model.parseWorkerLabels
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActSep
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsAskFile
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsBarMeta
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsCopyButton
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListPage
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsOutLine
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSelectField
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.DsTwoPane
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import java.time.Instant
import java.time.ZoneId

/*
 * Settings > Workers (capability "workers"; specs/workers-protocol.md), the web's Workers tab
 * (app/vendor/crundi-workers.js) on the design system: docs/design-system.md, Patterns, Workers; spec 7c 3.9.
 *
 *   From 900 of its own width the list of PCs (340) beside the chosen PC; narrower one at a time, the PC with Back.
 *   The list   each PC as a two-line row: its dot, its name, its state then what it is; at the right its free disk
 *              and what Crundi keeps there. Add a PC: a one-time join code and how to use it, the codes still waiting.
 *   A PC       its figures (keys and values), labels, what it may do, storage (what Crundi keeps there and cleaning it
 *              up, capability "worker-storage"), jobs, a terminal on it, the tools it found, its log, history, its key.
 *
 * Owner only. The list is asked again on the server's `workers` push (at most once a second) and when the screen
 * comes back; a PC's storage comes with `worker-storage`. Nothing ticks: the words that say "how long ago" are
 * worked out against when the data last changed, and the one timer fires once, when the nearest join code ends.
 */

object WorkerRoutes {
    const val WORKER = "settings/workers/{id}"
    const val TERMINAL = "settings/workers/{id}/terminal"
    fun worker(id: String) = "settings/workers/" + java.net.URLEncoder.encode(id, "UTF-8")
    fun terminal(id: String) = worker(id) + "/terminal"
}

fun NavGraphBuilder.workerRoutes() {
    composable(WorkerRoutes.WORKER) { e -> WorkersRoute(start = e.arguments?.getString("id")) }
    // An older link to a PC's terminal opens its page; the terminal is a section of it.
    composable(WorkerRoutes.TERMINAL) { e -> WorkersRoute(start = e.arguments?.getString("id")) }
}

/** The tab's own sizes (docs/design-system.md, Patterns, Workers). */
object WkDimens {
    /** Both columns from 900 of the tab's own width; the list 340, as Services'. */
    val TwoFrom = 900.dp
    val ListW = SvDimens.ListW
    /** A join code: 22 / 500 mono with .12em between its letters, 20 on the phone. */
    val CodeText = 22.sp
    val CodeTextPhone = 20.sp
    val CodeSpacing = 0.12.em
    /** The code's and a head's line. */
    val BigLine = 1.4.em
    /** The removal's errors, one under the other. */
    val ErrorLine = 15.sp
    /** An expired code is shown at 45%. */
    const val CodeOff = 0.45f
    /** A PC's name in its head: 15 / 500, 17 on the phone. */
    val HeadText = 15.sp
    val HeadTextPhone = 17.sp
    /** A copy's row: 44, 56 on the phone. */
    val CopyRow = 44.dp
    val CopyRowPhone = 56.dp
    /** The legend's squares. */
    val Swatch = 8.dp
    /** The legend's swatch: an 8 square, radius 2 (the web's wk-sw). */
    val SwatchShape = androidx.compose.foundation.shape.RoundedCornerShape(2.dp)
    /** The terminal: 360 high, 300 on the phone. */
    val TermH = 360.dp
    val TermHPhone = 300.dp
    /** From the PC: its last 50 lines, at most 240 high; a job's log at most 360. */
    val LogMax = 240.dp
    val JobLogMax = 360.dp
    /** Tools found, a grid of 160. */
    val ToolW = 160.dp
}

// ─── Holding it ───

/**
 * The workers as the screen holds them: the list, each PC's storage, and the open PC's jobs. [now] is when the data
 * last changed: "how long ago" is said against it, so a same answer draws nothing.
 */
class WorkersHolder(private val api: CrundiClient, private val scope: CoroutineScope) {
    var list by mutableStateOf<Load<WorkersOverview>>(Load.Loading)
    var now by mutableStateOf(System.currentTimeMillis())
    val storage = mutableStateMapOf<String, WorkerStorage>()
    private val asking = mutableSetOf<String>()
    /** The open PC, whose jobs are kept. */
    var open: String? = null
    /** Null: not loaded yet, or the server has no jobs (a phase-1 server); the page then says Loading or nothing. */
    var jobs by mutableStateOf<List<WorkerJob>?>(null)
    var openJob by mutableStateOf<String?>(null)
    var jobView by mutableStateOf<WorkerJob?>(null)
    /** When the last fetch began, for the once-a-second limit on pushes. */
    var lastFetch = 0L
    var storageSupported = true

    suspend fun fetch() {
        lastFetch = System.currentTimeMillis()
        val next = try { Load.Ready(api.workers.list()) } catch (e: ApiException) {
            if (list is Load.Ready) list else Load.Failed(errorOrUnsupported(e))
        }
        if (next != list) { list = next; now = System.currentTimeMillis() }
        // What Crundi keeps on each PC: asked once a PC is first seen; after that the server tells (worker-storage).
        if (storageSupported) (next as? Load.Ready)?.value?.workers?.forEach { w ->
            if (!w.revoked && w.id !in storage && w.id !in asking) scope.launch { storageStatus(w.id) }
        }
        val id = open ?: return
        // A failed ask keeps what was there (none yet: no section, never an error banner).
        try { takeJobs(id, api.workers.jobs(id)) } catch (_: ApiException) { }
        val job = openJob ?: return
        try { api.workers.jobLog(job)?.let { if (openJob == job && it != jobView) jobView = it } } catch (_: ApiException) { /* gone */ }
    }

    /** The jobs [got] of PC [id], kept only while it is still the open one (F26: a late answer for A never shows under B). */
    fun takeJobs(id: String, got: List<WorkerJob>?) {
        if (open == id && got != jobs) jobs = got
    }

    fun setStorage(id: String, s: WorkerStorage) {
        if (storage[id] == s) return
        storage[id] = s
        now = System.currentTimeMillis()
    }

    /** The last report (and how a scan and a cleanup go); with [scan] a new measure starts first. */
    suspend fun storageStatus(id: String, scan: Boolean = false): String? {
        asking += id
        try {
            setStorage(id, api.workers.storage(id, scan))
            return null
        } catch (e: StorageRefused) {
            val was = storage[id]
            setStorage(id, e.storage.copy(report = e.storage.report ?: was?.report, reportAt = e.storage.reportAt ?: was?.reportAt))
            return e.message
        } catch (e: ApiException) {
            val was = storage[id] ?: WorkerStorage()
            setStorage(id, was.copy(error = errorOrUnsupported(e), scan = if (scan) was.scan?.copy(state = "failed") else was.scan))
            return e.message
        } finally {
            asking -= id
        }
    }

    fun select(id: String?) {
        if (id == open) return
        open = id
        jobs = null; openJob = null; jobView = null
        refresh()
    }

    /** Fold or unfold a job; unfolding loads its log. */
    fun toggleJob(job: String) {
        openJob = if (openJob == job) null else job
        jobView = null
        refresh()
    }

    fun refresh() { scope.launch { fetch() } }
}

@Composable
fun rememberWorkers(supported: Boolean, storageSupported: Boolean = true): WorkersHolder {
    val api = LocalAppServices.current.api
    val scope = rememberCoroutineScope()
    val h = remember(api) { WorkersHolder(api, scope) }
    h.storageSupported = storageSupported
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(supported, lifecycle) {
        if (!supported) return@LaunchedEffect
        // Each time the screen is in front: once now, then on every push.
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            coroutineScope {
                launch { api.workerStorage().collect { (id, s) -> h.setStorage(id, s) } }
                h.fetch()
                // A running job's output pushes "workers" many times a second:
                // at most one refresh a second, the pushes in between folded in.
                api.workerChanges().conflate().collect {
                    val wait = 1_000 - (System.currentTimeMillis() - h.lastFetch)
                    if (wait > 0) delay(wait)
                    h.fetch()
                }
            }
        }
    }
    return h
}

// ─── Words kept from before (the chat's job card uses them) ───

/** "42 s", "3 min 5 s", "1 h 12 min": a job's duration, as the web. */
fun jobDuration(ms: Long): String {
    val s = Math.round(ms / 1000.0)
    return when {
        s < 60 -> "$s s"
        s < 3600 -> "${s / 60} min ${s % 60} s"
        else -> "${s / 3600} h ${(s % 3600) / 60} min"
    }
}

/** A job's state as its dot and word: done ok; failed, lost, error, refused bad; running warn ("PC away" when the PC went offline). */
fun jobChip(j: WorkerJob): Pair<String, DsDotKind> {
    val kind = when {
        j.state == "done" -> DsDotKind.Ok
        j.state in setOf("failed", "lost", "error", "refused") -> DsDotKind.Bad
        j.running -> DsDotKind.Warn
        else -> DsDotKind.Idle
    }
    val word = when {
        j.running -> if (j.offline) "PC away" else j.phase?.ifEmpty { null } ?: j.state
        j.state == "failed" -> "failed (exit ${j.exitCode ?: "?"})"
        else -> j.state
    }
    return word to kind
}

/** "crundi · main 1a2b3c4 · 42 s · 5m ago · 2 files back (8.1 MB)", a job's line in the chat's card. */
fun jobMeta(j: WorkerJob, now: Long): String = listOfNotNull(
    j.project?.ifEmpty { null },
    if (!j.branch.isNullOrEmpty()) j.branch + (j.commit?.takeIf { it.isNotEmpty() }?.let { " " + it.take(7) } ?: "") else j.source?.ifEmpty { null },
    j.durationMs?.let { jobDuration(it) },
    Fmt.ago(j.createdMs, now),
    j.artifacts?.takeIf { it.count > 0 }?.let { a -> "${a.count} file${if (a.count == 1) "" else "s"} back (${Fmt.bytes(a.bytes)})" },
).joinToString(" · ")

/** A job's line in its row: "failed (exit 2) · crundi · main 1a2b3c4 · 3 files back (12 MB)", as the web's. */
fun jobSub(j: WorkerJob): String = listOf(
    jobChip(j).first,
    j.project.orEmpty(),
    if (!j.branch.isNullOrEmpty()) j.branch + (j.commit?.takeIf { it.isNotEmpty() }?.let { " " + it.take(7) } ?: "") else j.source.orEmpty(),
    j.artifacts?.takeIf { it.count > 0 }?.let { a -> wkPlural(a.count, "file") + " back (" + wkSize(a.bytes) + ")" } ?: "",
).filter { it.isNotEmpty() }.joinToString(" · ")

/** A history event in words: "terminal-opened" -> "Terminal opened", with what it carries. */
fun workerEventWords(e: WorkerEvent): String {
    val what = e.what.replace('-', ' ').replace('_', ' ').replaceFirstChar { it.uppercase() }.ifEmpty { "Event" }
    val extra = e.fields.filterKeys { it != "id" && it != "worker" && it != "ok" }.filterValues { it.isNotEmpty() }
    return what + if (extra.isNotEmpty()) " (" + extra.entries.joinToString(", ") { "${it.key} ${it.value}" } + ")" else ""
}

private fun serverUrl(api: CrundiClient) = api.transport.baseUrl.trimEnd('/')

/** "2026-12-23 11:56:00", a history line's time, as the web's. */
private fun historyTime(ms: Long): String {
    if (ms <= 0) return ""
    val d = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault())
    return "%04d-%02d-%02d %02d:%02d:%02d".format(d.year, d.monthValue, d.dayOfMonth, d.hour, d.minute, d.second)
}

// ─── The screen's state and what it does ───

/** Everything the tab shows, so pictures can draw any state of it. */
data class WorkersUi(
    val list: Load<WorkersOverview> = Load.Loading,
    val supported: Boolean = true,
    /** The server's capabilities; null while not known (storage is then asked as if supported). */
    val caps: Set<String>? = null,
    /** When the data last changed: "how long ago" is said against it. */
    val now: Long = 0,
    /** The clock when it was drawn, for whether a join code is still good (redrawn when the nearest one ends). */
    val clock: Long = now,
    val storage: Map<String, WorkerStorage> = emptyMap(),
    /** The code made with Add a PC, shown in its card. */
    val adding: WorkerCode? = null,
    val addBusy: Boolean = false,
    val server: String = "",
    val note: Actions.Note? = null,
    val jobs: List<WorkerJob>? = null,
    val openJob: String? = null,
    val jobView: WorkerJob? = null,
    val history: Map<String, List<WorkerEvent>> = emptyMap(),
    val historyBusy: Boolean = false,
    /** A revoked PC's new join code (Let it join again). */
    val rejoin: Map<String, String> = emptyMap(),
    /** The copies ticked, by PC. */
    val chosen: Map<String, Set<String>> = emptyMap(),
    /** The cleanups put away (by their req). */
    val seenClean: Set<String> = emptySet(),
    /** A switch's new place while the server is asked. */
    /** Switches on their way to the server, by "pc/switch": shown in their new place meanwhile. */
    val pending: Map<String, Boolean> = emptyMap(),
    val busy: Boolean = false,
    /** The open terminal: its PC and what it shows. */
    val termFor: String? = null,
    val term: ShellView = ShellView(),
)

class WorkersEvents(
    val onBack: () -> Unit = {},
    val onOpen: (String) -> Unit = {},
    /** The PC the page shows (the open one, or wide the first when none was chosen), or none. */
    val onShown: (String?) -> Unit = {},
    val onCloseDetail: () -> Unit = {},
    val onAdd: () -> Unit = {},
    val onAddClose: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onCloseNote: () -> Unit = {},
    /** Rename a PC; [done] says null once saved, or why it was refused (the dialog stays open till then, F28). */
    val onRename: (Worker, String, done: (String?) -> Unit) -> Unit = { _, _, _ -> },
    /** Save a PC's labels; [done] gets null when saved (the dialog closes) or why not (it stays, with the words: F28). */
    val onLabels: (Worker, List<String>, done: (String?) -> Unit) -> Unit = { _, _, _ -> },
    val onSwitch: (Worker, String, Boolean) -> Unit = { _, _, _ -> },
    val onAway: (Worker, Int) -> Unit = { _, _ -> },
    val onHistory: (Worker) -> Unit = {},
    val onRevoke: (Worker) -> Unit = {},
    val onReissue: (Worker) -> Unit = {},
    val onRemove: (Worker) -> Unit = {},
    val onJob: (String) -> Unit = {},
    val onCancelJob: (String) -> Unit = {},
    val onTerm: (Worker) -> Unit = {},
    val onTermClose: () -> Unit = {},
    val onTermInput: (String) -> Unit = {},
    val onMeasure: (Worker) -> Unit = {},
    val onStorageRetry: (Worker) -> Unit = {},
    val onChoose: (Worker, String, Boolean) -> Unit = { _, _, _ -> },
    val onChooseNone: (Worker) -> Unit = {},
    val onCleanSeen: (String) -> Unit = {},
    /** A cleanup: answers null when it started, else why not (the dialog then stays open and says so). */
    val onClean: suspend (Worker, CleanAsk) -> String? = { _, _ -> null },
)

/** What a cleanup is asked to do. */
data class CleanAsk(
    val copies: List<String> = emptyList(),
    val confirm: List<String> = emptyList(),
    val staleDays: Int? = null,
    val cacheCopies: List<String>? = null,
    val allCaches: Boolean = false,
    val own: Boolean = false,
)

// ─── The route ───

@Composable
fun WorkersRoute(start: String? = null) {
    val app = LocalAppServices.current
    val api = app.api
    val nav = LocalNavigator.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val supported = WorkersApi.supported(shell.capabilities)
    val caps = shell.capabilities.takeIf { it.isNotEmpty() }
    val storageOk = caps == null || WorkersApi.STORAGE_CAPABILITY in caps
    val actions = rememberActions()
    val workers = rememberWorkers(supported, storageOk)
    val scope = rememberCoroutineScope()
    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < WkDimens.TwoFrom.value
    var open by rememberSaveable { mutableStateOf(start) }
    var adding by remember { mutableStateOf<WorkerCode?>(null) }
    var history by remember { mutableStateOf<Map<String, List<WorkerEvent>>>(emptyMap()) }
    var rejoin by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var chosen by remember { mutableStateOf<Map<String, Set<String>>>(emptyMap()) }
    var seen by remember { mutableStateOf<Set<String>>(emptySet()) }
    var pending by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
    // The terminal: a section of a PC's page that stays open while the list is shown, until another PC is opened.
    var termFor by remember { mutableStateOf<String?>(null) }
    var termTick by remember { mutableStateOf(0) }
    var term by remember { mutableStateOf(ShellView()) }
    var termLink by remember { mutableStateOf<mv.obitech.crundi.api.WorkerTerminal?>(null) }
    LaunchedEffect(termFor, termTick) {
        val id = termFor ?: return@LaunchedEffect
        val t = api.workerTerminal(id, 80, 24)
        termLink = t
        term = ShellView(open = true)
        t.events.collect { e ->
            term = when (e) {
                is DockerShellEvent.Data -> term.copy(lines = Ansi.fold(term.lines, e.text))
                is DockerShellEvent.Exited -> term.copy(open = false, ended = "The shell ended (exit ${e.code}).")
                is DockerShellEvent.Failed -> term.copy(open = false, ended = e.error.ifEmpty { "Could not open a terminal." })
            }
        }
    }
    // The PC shown, which is the open one, or on a wide screen the first when none was chosen (F25): its jobs load.
    var shown by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(shown) {
        workers.select(shown)
        if (shown != null && termFor != null && termFor != shown) termFor = null
    }
    // The one timer: when the nearest join code ends, so "expired" is said once. Not a loop.
    var clock by remember { mutableStateOf(System.currentTimeMillis()) }
    val ends = (workers.list.valueOrNull?.codes.orEmpty().map { it.expiresMs } + listOfNotNull(adding?.expiresMs)).filter { it > clock }
    val next = ends.minOrNull() ?: 0L
    LaunchedEffect(next) {
        if (next <= 0) return@LaunchedEffect
        delay(next - System.currentTimeMillis() + 500)
        clock = System.currentTimeMillis()
        workers.refresh()
    }
    fun change(okText: String?, after: () -> Unit = {}, block: suspend () -> Unit) =
        actions.run("w", okText, after = { workers.refresh(); after() }, block = block)
    val ui = WorkersUi(
        list = workers.list, supported = supported, caps = caps, now = workers.now, clock = maxOf(clock, workers.now),
        storage = workers.storage.toMap(), adding = adding, addBusy = actions.busy == "code", server = serverUrl(api), note = actions.note,
        jobs = workers.jobs, openJob = workers.openJob, jobView = workers.jobView, history = history, historyBusy = actions.busy == "history",
        rejoin = rejoin, chosen = chosen, seenClean = seen, pending = pending, busy = actions.busy == "w", termFor = termFor, term = term,
    )
    WorkersScreen(
        ui, open,
        WorkersEvents(
            onBack = { nav.back() },
            onOpen = { open = it; adding = null },
            onShown = { shown = it },
            onCloseDetail = { open = null },
            onAdd = {
                actions.run("code") {
                    adding = api.workers.code(); clock = System.currentTimeMillis()
                    // One screen at a time: the card is on the list.
                    if (narrow) open = null
                    workers.refresh()
                }
            },
            onAddClose = { adding = null },
            onRetry = { workers.list = Load.Loading; workers.refresh() },
            onCloseNote = actions::clear,
            onRename = { w, n, done ->
                actions.run("rename", after = { workers.refresh() }) {
                    try { api.workers.rename(w.id, n); actions.note = Actions.Note("Renamed", false); done(null) }
                    catch (e: ApiException) { done(errorText(e)) }
                }
            },
            onLabels = { w, l, done ->
                actions.run("labels", after = { workers.refresh() }) {
                    try { api.workers.set(w.id, labels = l); actions.note = Actions.Note("Labels saved", false); done(null) }
                    catch (e: ApiException) { done(errorText(e)) }
                }
            },
            onSwitch = { w, key, on ->
                // It shows its new place at once and goes back if the server refuses. Kept by PC and switch, so another
                // PC's same switch never shows this one's (F37, nit 15).
                val k = "${w.id}/$key"
                pending = pending + (k to on)
                scope.launch {
                    try {
                        when (key) {
                            "allowChats" -> api.workers.set(w.id, allowChats = on)
                            "allowCommands" -> api.workers.set(w.id, allowCommands = on)
                            "paused" -> api.workers.set(w.id, paused = on)
                            "notOnBattery" -> api.workers.set(w.id, notOnBattery = on)
                        }
                        workers.fetch()
                    } catch (e: ApiException) {
                        actions.note = Actions.Note(mv.obitech.crundi.api.errorText(e), true)
                    } finally {
                        pending = pending - k
                    }
                }
            },
            onAway = { w, min -> change("Saved") { api.workers.set(w.id, onlyWhenAwayMin = min) } },
            onHistory = { w ->
                actions.run("history") { history = history + (w.id to api.workers.history(w.id)) }
            },
            onRevoke = { w -> if (termFor == w.id) termFor = null; change("Revoked") { api.workers.revoke(w.id) } },
            onReissue = { w -> change(null) { api.workers.reissue(w.id)?.let { c -> rejoin = rejoin + (w.id to c.code) } } },
            onRemove = { w ->
                if (termFor == w.id) termFor = null
                change("Removed", after = { open = null; workers.storage.remove(w.id) }) { api.workers.remove(w.id) }
            },
            onJob = workers::toggleJob,
            onCancelJob = { job -> actions.run("job:$job", "Cancelling", after = { workers.refresh() }) { api.workers.cancelJob(job) } },
            onTerm = { w -> if (termFor == w.id) termTick++ else termFor = w.id },
            onTermClose = { termFor = null; termLink = null; term = ShellView() },
            onTermInput = { s -> scope.launch { termLink?.input(s) } },
            onMeasure = { w ->
                val was = workers.storage[w.id] ?: WorkerStorage()
                workers.setStorage(w.id, was.copy(scan = (was.scan ?: mv.obitech.crundi.api.model.StorageScan()).copy(state = "running"), error = ""))
                scope.launch { workers.storageStatus(w.id, scan = true)?.let { actions.note = Actions.Note(it, true) } }
            },
            onStorageRetry = { w -> workers.storage.remove(w.id); scope.launch { workers.storageStatus(w.id) } },
            onChoose = { w, id, on -> chosen = chosen + (w.id to ((chosen[w.id].orEmpty() - id) + if (on) setOf(id) else emptySet())) },
            onChooseNone = { w -> chosen = chosen - w.id },
            onCleanSeen = { req -> seen = seen + req },
            onClean = { w, a ->
                try {
                    val s = api.workers.storageClean(w.id, a.copies, a.confirm, a.staleDays, a.cacheCopies, a.allCaches, a.own)
                    s.clean?.let { c -> workers.setStorage(w.id, (workers.storage[w.id] ?: s).copy(clean = c)) }
                    chosen = chosen - w.id
                    null
                } catch (e: StorageRefused) {
                    if (e.storage.busy) STORAGE_REFUSED.getValue("busy") else e.message ?: "The PC refused it."
                } catch (e: ApiException) {
                    errorOrUnsupported(e)
                }
            },
        ),
    )
}

// ─── The tab ───

@Composable
fun WorkersScreen(ui: WorkersUi, open: String?, ev: WorkersEvents = WorkersEvents()) = DsTheme {
    BoxWithConstraints(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        val wide = maxWidth >= WkDimens.TwoFrom
        val ov = ui.list.valueOrNull
        val workers = ov?.workers.orEmpty()
        // Wide, a PC is always open: the first when none was chosen.
        val shown = open?.takeIf { id -> workers.any { it.id == id } } ?: if (wide) workers.firstOrNull()?.id else null
        LaunchedEffect(shown) { ev.onShown(shown) }
        val detail = shown?.let { id -> workers.firstOrNull { it.id == id } }
        Column(Modifier.fillMaxSize()) {
            // A PC's page draws its own bar (its name and Rename, the web's wk-dbar); beside the list, the tab's bar has
            // no name and no Back, as the web's (UAT 7c, part 1 line 5). The tab's root page on the phone: its name alone,
            // no Back, as every other tab's (F74, 15).
            if (wide || detail == null) DsPageBar(
                "Workers",
                left = if (workers.isEmpty()) null else {
                    {
                        DsBarMeta {
                            Text(dsFigures("", "${workers.size}", if (workers.size == 1) " PC" else " PCs"))
                            Text(dsFigures("", "${workers.count { it.online }}", " online"))
                        }
                    }
                },
                actions = if (!ui.supported) null else {
                    { DsButton("Add a PC", ev.onAdd, variant = DsButtonVariant.Primary, small = true, icon = "plus", busy = ui.addBusy) }
                },
            )
            ui.note?.let { n ->
                DsAlertLine(if (n.error) DsAlertTone.Bad else DsAlertTone.Done, n.text, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Close", onAction = ev.onCloseNote)
            }
            when {
                !ui.supported -> DsEmpty("Workers", icon = "workers", body = ErrorWords.NOT_SUPPORTED)
                ui.list is Load.Failed && ov == null -> DsFailed(dsCouldNotLoad("the PCs", ui.list.message), ev.onRetry)
                ov == null -> DsLoading()
                else -> DsTwoPane(
                    open = shown, onBack = ev.onCloseDetail, listWidth = WkDimens.ListW, from = WkDimens.TwoFrom,
                    list = { both -> WorkersList(ui, ov, if (both) shown else null, both, ev) },
                    detail = { id, _ -> workers.firstOrNull { it.id == id }?.let { WorkerPage(it, ui, ev, onBack = if (wide) null else ev.onCloseDetail) } },
                )
            }
        }
    }
}

@Composable
private fun WorkersList(ui: WorkersUi, ov: WorkersOverview, selected: String?, both: Boolean, ev: WorkersEvents) {
    val workers = ov.workers
    DsListPage(Modifier.background(if (both) DsColors.Bg1 else DsColors.Bg0), inColumns = both) {
        // On the phone the card keeps 12 from the screen's edges, as the web's wk-add.
        if (ui.adding != null || ov.codes.isNotEmpty()) item(key = "add") { AddCard(ui, ov, ev, if (both) Modifier.padding(bottom = DsDimens.S3) else Modifier.padding(DsDimens.S3)) }
        if (workers.isEmpty()) item(key = "none") {
            DsEmpty(
                "No PCs yet", icon = "workers", fill = false,
                body = "A worker is a PC (or a Linux server) this server can use for heavy work: builds, renders and whole chats. Add one with Add a PC: the Crundi PC client has a switch for it, and other machines run the small crundi-worker program.",
            )
        }
        items(workers, key = { it.id }) { w ->
            val m = wkRow(w, ui.storage[w.id], ui.now)
            DsListRow(
                m.name, sub = m.sub, off = w.revoked, selected = selected == w.id, divider = !both,
                lead = { DsStatusDot(m.dot) },
                rt = m.rt.map(::rtLine),
                onClick = { ev.onOpen(w.id) }, onClickLabel = "Open ${m.name}",
            )
        }
    }
}

/** "120 GB free" and "Crundi 12.9 GB", their figures in mono. */
private fun rtLine(t: String): AnnotatedString {
    val m = Regex("""^(Crundi )?([\d.]+ [A-Z]+)(.*)$""").find(t) ?: return AnnotatedString(t)
    return dsFigures(m.groupValues[1], m.groupValues[2], m.groupValues[3])
}

// ─── Add a PC ───

@Composable
private fun AddCard(ui: WorkersUi, ov: WorkersOverview, ev: WorkersEvents, modifier: Modifier = Modifier) {
    val a = ui.adding
    val phone = dsPhone()
    DsListCard("Add a PC", modifier, headEnd = if (a != null) ({ DsIconButton("x", "Close", ev.onAddClose, row = true) }) else null) {
        Column(Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S3, bottom = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text("On a PC with the Crundi PC client: Settings, Use this PC as a worker. No code needed.", style = DsType.Desc)
            if (a != null) {
                val live = a.expiresMs > ui.clock
                val cmd = "crundi-worker join ${ui.server} ${a.code}"
                Text("On any other PC or a Linux server, run the crundi-worker program with this code (the tray app asks for it on its first run):", style = DsType.Desc)
                SelectionContainer {
                    Text(
                        a.code, modifier = Modifier.alpha(if (live) 1f else WkDimens.CodeOff),
                        style = DsType.Label.merge(DsType.Figures).copy(fontFamily = DsType.Mono, fontSize = if (phone) WkDimens.CodeTextPhone else WkDimens.CodeText, lineHeight = WkDimens.BigLine, letterSpacing = WkDimens.CodeSpacing),
                    )
                }
                CommandBox(cmd)
                Text(
                    buildAnnotatedString {
                        if (live) { append("Works once, until "); withStyle(SpanStyle(fontFamily = DsType.Mono)) { append(wkClock(a.expiresMs)) }; append(".") } else append("This code has expired.")
                        append(" On a Linux server, add "); withStyle(SpanStyle(fontFamily = DsType.Mono)) { append("crundi-worker install-service") }; append(" to keep it running.")
                    },
                    style = DsType.Meta,
                )
                if (!live) Row { DsButton("New code", ev.onAdd, small = true, icon = "refresh", busy = ui.addBusy) }
            }
            val waiting = ov.codes.filter { a == null || it.code != a.code }
            if (waiting.isNotEmpty()) {
                Text("Join codes waiting", style = DsType.LabelSm.copy(color = DsColors.T2), modifier = Modifier.padding(top = DsDimens.S1))
                for (c in waiting) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Text(c.code, style = DsType.Control.merge(DsType.Figures).copy(fontFamily = DsType.Mono), modifier = Modifier.weight(1f))
                    Text(dsFigures("until ", wkClock(c.expiresMs)), style = DsType.Meta)
                    DsCopyButton({ c.code }, label = "Copy the code ${c.code}")
                }
            }
        }
    }
}

/** A command in a mono box on --bg0, with Copy. */
@Composable
private fun CommandBox(cmd: String) {
    Row(
        Modifier.fillMaxWidth().background(DsColors.Bg0, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl).padding(start = DsDimens.S3, end = DsDimens.S1, top = DsDimens.S1, bottom = DsDimens.S1),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        SelectionContainer(Modifier.weight(1f).padding(vertical = DsDimens.S1)) { Text(cmd, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T1)) }
        DsCopyButton({ cmd }, label = "Copy the command")
    }
}

// ─── One PC ───

@Composable
private fun Sect(title: String, count: String? = null, end: (@Composable androidx.compose.foundation.layout.RowScope.() -> Unit)? = null) =
    DsSectionHead(title, count = count, end = end)

@Composable
private fun Meta(text: String, modifier: Modifier = Modifier) = Text(text, style = DsType.Desc, modifier = modifier)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun WorkerPage(w: Worker, ui: WorkersUi, ev: WorkersEvents, onBack: (() -> Unit)? = null) = Column(Modifier.fillMaxSize()) {
    var rename by remember { mutableStateOf(false) }
    var labels by remember { mutableStateOf(false) }
    var revoke by remember { mutableStateOf(false) }
    var remove by remember { mutableStateOf(false) }
    val phone = dsPhone()
    val now = ui.now
    // Its bar: Back where it is alone, its name once, and Rename (the web's wk-dbar).
    DsPageBar(
        w.title, onBack = onBack, titleAlways = true,
        actions = { DsButton("Rename", { rename = true }, variant = DsButtonVariant.Ghost, small = true, icon = "pencil", enabled = !ui.busy) },
    )
    DsPage {
        // The head: its state (the name is in the bar).
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                DsStatusDot(wkDot(w))
                Column(Modifier.weight(1f)) {
                    Text(
                        buildAnnotatedString {
                            append(wkStateWord(w, now) + if (w.online && w.connectedMs > 0) ", connected " + wkAgo(w.connectedMs, now) else "")
                            if (w.version.isNotEmpty()) {
                                append(" · "); withStyle(SpanStyle(fontFamily = DsType.Mono)) { append(w.version) }
                                wkUpdates(w).takeIf { it.isNotEmpty() }?.let { append(", $it") }
                            }
                        },
                        style = DsType.Meta.copy(color = DsColors.T2),
                    )
                }
            }
            if (w.revoked) DsAlertLine(DsAlertTone.Warn, "Its key was revoked: it cannot connect until it joins again with a new code.", icon = "lock")
        }

        // Its figures: keys and values.
        val figs = wkFigures(w)
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (w.info == null) Meta("No details yet: they come when the PC first connects.")
            else DsListCard(null) {
                val words = setOf("Runs as", "Power", "Claude", "Joined")
                for ((k, v) in figs) DsKeyValue(k, v, mono = k !in words, copy = k == "Work folder" || k == "Host name")
            }
        }

        // Labels.
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Sect("Labels", w.labels.size.toString()) { DsButton("Edit", { labels = true }, variant = DsButtonVariant.Ghost, small = true, icon = "tag", enabled = !ui.busy) }
            Meta("Jobs ask for labels. The ones in grey come from the PC itself; yours are in white.")
            if (w.labels.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                for (l in w.labels) DsTag(l, color = if (l in w.customLabels) DsColors.T1 else DsColors.T2)
            }
        }

        // What it may do.
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Sect("What it may do")
            // Flat rows on the page with a hairline between them, as the web's wk-set (no card round them).
            Column {
                fun on(key: String, v: Boolean) = ui.pending["${w.id}/$key"] ?: v
                DsSettingSwitch("Allow chats", on("allowChats", w.allowChats), { ev.onSwitch(w, "allowChats", it) }, desc = "Whole chats may run on this PC.", flat = true, edge = false)
                DsSettingSwitch("Allow commands", on("allowCommands", w.allowCommands), { ev.onSwitch(w, "allowCommands", it) }, desc = "Builds, renders and other commands from chats and factories.", flat = true)
                DsSettingSwitch(
                    "Paused", on("paused", w.paused), { ev.onSwitch(w, "paused", it) }, flat = true,
                    desc = if (w.paused && w.pausedBy == "pc") "Paused from the PC itself. Nothing new starts here; the terminal still works." else "Nothing new starts here. The terminal still works.",
                )
                // Absent on older servers: hidden then.
                w.notOnBattery?.let { v -> DsSettingSwitch("Not on battery", on("notOnBattery", v), { ev.onSwitch(w, "notOnBattery", it) }, desc = "Jobs wait while this PC runs on battery.", flat = true) }
                w.onlyWhenAwayMin?.let { v ->
                    var menu by remember { mutableStateOf(false) }
                    val opts = awayOptions(v)
                    DsSettingRow(
                        "Only when I am away", flat = true,
                        desc = "Jobs start only after this PC has been idle that long." + if (w.info != null && w.info.idleSec == null) " This PC cannot tell when it is idle, so this has no effect on it." else "",
                    ) {
                        Box {
                            DsSelectField(opts.firstOrNull { it.first == v }?.second.orEmpty(), { menu = true }, Modifier.fillMaxWidth(), open = menu, label = "Only when I am away", enabled = !ui.busy)
                            DsMenu(menu, { menu = false }, title = "Only when I am away") {
                                for ((m, label) in opts) DsMenuItem(label, { menu = false; if (m != v) ev.onAway(w, m) }, selected = m == v)
                            }
                        }
                    }
                }
            }
        }

        StorageSection(w, ui, ev)
        JobsSection(w, ui, ev)

        // Terminal.
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            val on = ui.termFor == w.id
            Sect("Terminal") {
                if (w.online && !w.revoked) {
                    DsButton(if (on) "New terminal" else "Open a terminal", { ev.onTerm(w) }, variant = DsButtonVariant.Ghost, small = true, icon = "terminal")
                    if (on) DsButton("Close", ev.onTermClose, variant = DsButtonVariant.Ghost, small = true, icon = "x")
                } else Text("When the PC is online", style = DsType.Meta)
            }
            if (on) Box(Modifier.fillMaxWidth().height(if (phone) WkDimens.TermHPhone else WkDimens.TermH)) {
                ShellPane("A shell on the PC", ui.term, onInput = ev.onTermInput, onRestart = { ev.onTerm(w) }, opening = "Connecting…")
            } else Meta("A shell on the PC, in its work folder: sign in to GitHub there (gh auth login), install a tool, look around.")
        }

        // Tools found.
        val tools = w.info?.toolVersions.orEmpty()
        if (tools.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Sect("Tools found", tools.size.toString())
            FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                for ((k, v) in tools) Text(
                    buildAnnotatedString { withStyle(SpanStyle(color = DsColors.T2)) { append(k) }; append(" "); withStyle(SpanStyle(fontFamily = DsType.Mono, color = DsColors.T1)) { append(v) } },
                    style = DsType.Meta, modifier = Modifier.widthIn(min = WkDimens.ToolW), maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }

        // From the PC.
        val logs = w.logLines.takeLast(50)
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Sect("From the PC", logs.size.takeIf { it > 0 }?.toString())
            if (logs.isEmpty()) Meta("Nothing logged yet.")
            else DsOutputBox(
                logs.map { l ->
                    val at = if (l.at > 0) wkClockSec(l.at) + "  " else ""
                    val line = AnnotatedString(at + l.text, if (l.level == "warn") SpanStyle(color = DsColors.Warn) else SpanStyle())
                    DsOutLine(line, bad = l.level == "error")
                },
                maxHeight = WkDimens.LogMax,
            )
        }

        // History.
        val hist = ui.history[w.id]
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Sect("History") { DsButton(if (hist != null) "Refresh" else "Show", { ev.onHistory(w) }, variant = DsButtonVariant.Ghost, small = true, icon = "history", busy = ui.historyBusy) }
            if (hist != null) {
                if (hist.isEmpty()) Meta("Nothing yet.")
                else DsOutputBox(hist.joinToString("\n") { e -> historyTime(e.at) + "  " + workerEventWords(e) }, maxHeight = WkDimens.LogMax, follow = false)
            }
        }

        // Its key.
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Sect("Its key")
            Meta("Revoke cuts it off at once and keeps its record; Remove forgets it, with its history.")
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                if (w.revoked) DsButton("Let it join again", { ev.onReissue(w) }, small = true, icon = "refresh", enabled = !ui.busy)
                else DsButton("Revoke its key", { revoke = true }, variant = DsButtonVariant.Danger, small = true, icon = "lock", enabled = !ui.busy)
                DsButton("Remove", { remove = true }, variant = DsButtonVariant.Danger, small = true, icon = "trash", enabled = !ui.busy)
            }
            ui.rejoin[w.id]?.let { code ->
                CommandBox("crundi-worker join ${ui.server} $code")
                Meta("On the PC. Works once, for 10 minutes.")
            }
        }
    }

    if (rename) {
        RenamePcDialog(w, onSave = { n, done -> ev.onRename(w, n) { err -> done(err); if (err == null) rename = false } }, onDismiss = { rename = false })
    }
    if (labels) LabelsDialog(w, onSave = { l, done -> ev.onLabels(w, l) { err -> done(err); if (err == null) labels = false } }, onDismiss = { labels = false })
    if (revoke) DsAsk(
        DsAskSpec("Revoke the key of ${w.title}?", "Its key stops working at once and it disconnects. It stays listed as revoked, with its history; it can join again with a new code.", confirm = "Revoke", danger = true),
        onOk = { revoke = false; ev.onRevoke(w) }, onCancel = { revoke = false }, icon = "lock",
    )
    if (remove) DsAsk(
        DsAskSpec("Remove ${w.title}?", "Its key stops working and it is forgotten here, with its history. To use the PC again, it joins with a new code. Nothing on the PC is deleted.", confirm = "Remove", danger = true),
        onOk = { remove = false; ev.onRemove(w) }, onCancel = { remove = false }, icon = "trash",
    )
}

/** "11:48:00", a log line's time. */
private fun wkClockSec(ms: Long): String {
    val d = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault())
    return "%02d:%02d:%02d".format(d.hour, d.minute, d.second)
}

@Composable
internal fun RenamePcDialog(w: Worker, onSave: (String, done: (String?) -> Unit) -> Unit, onDismiss: () -> Unit) {
    var name by remember { mutableStateOf(w.title) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // Open until the server has answered; refused, the name stays with why (F28, the web's DS.form).
    DsDialog({ if (!busy) onDismiss() }, "Rename ${w.title}", closeButton = false) {
        Column(Modifier.padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Column {
                DsFieldLabel("Name")
                DsTextField(name, { name = it.take(60); error = null }, Modifier.fillMaxWidth(), placeholder = "Name")
            }
            error?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad)) }
            DsAskButtons("Rename", {
                val n = name.trim()
                if (n.isEmpty()) error = "A name is needed" else { busy = true; onSave(n) { refused -> busy = false; error = refused } }
            }, { if (!busy) onDismiss() }, busy = busy)
        }
    }
}

@Composable
internal fun LabelsDialog(w: Worker, onSave: (List<String>, done: (String?) -> Unit) -> Unit, onDismiss: () -> Unit) {
    var text by remember { mutableStateOf(w.customLabels.joinToString(", ")) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    DsDialog({ if (!busy) onDismiss() }, "Labels of ${w.title}", closeButton = false) {
        Column(Modifier.padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text("Jobs ask for labels to pick a PC by what it can do. These are yours, beside the ones made from what the PC has.", style = DsType.Desc)
            DsFieldLabel("Your labels, separated by commas")
            DsTextField(text, { text = it.take(800); error = null }, Modifier.fillMaxWidth(), placeholder = "fast, studio")
            error?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad)) }
            DsAskButtons("Save", {
                val (l, why) = parseWorkerLabels(text)
                error = why
                if (l != null) { busy = true; onSave(l) { refused -> busy = false; error = refused } }
            }, { if (!busy) onDismiss() }, busy = busy)
        }
    }
}

// ─── Jobs ───

@Composable
private fun JobsSection(w: Worker, ui: WorkersUi, ev: WorkersEvents) {
    val list = ui.jobs
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Sect("Jobs", list?.size?.takeIf { it > 0 }?.toString())
        Meta(if (!w.canRunJobs && w.online) "This worker is too old to run commands. Update it on the PC." else "Commands chats ran here (worker_run).")
        when {
            list == null -> Meta("Loading…")
            list.isEmpty() -> Meta("None yet. A chat runs one with worker_run, a release build for example.")
            else -> Column {
                for (j in list.take(15)) {
                    val (_, dot) = jobChip(j)
                    val open = ui.openJob == j.job
                    DsListRow(
                        j.command.ifEmpty { j.job }, sub = jobSub(j), divider = true,
                        lead = { DsStatusDot(dot, live = j.running && !j.offline) },
                        rt = listOfNotNull(j.durationMs?.let { AnnotatedString(jobDuration(it)) }, AnnotatedString(wkAgo(j.createdMs, ui.now))),
                        onClick = { ev.onJob(j.job) }, onClickLabel = if (open) "Fold the job" else "Show the job's output",
                    )
                    if (open) Column(Modifier.padding(vertical = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                        val v = ui.jobView
                        if (j.running) Row { DsButton("Cancel", { ev.onCancelJob(j.job) }, variant = DsButtonVariant.Danger, small = true, icon = "stop") }
                        if (v != null && v.error.isNotEmpty()) Text(v.error, style = DsType.Meta.copy(color = DsColors.Bad))
                        if (v != null && v.notes.isNotEmpty()) Meta(v.notes.joinToString("\n"))
                        DsOutputBox(if (v == null) "" else v.tail.orEmpty(), maxHeight = WkDimens.JobLogMax, empty = if (v == null) "Loading…" else "(no output yet)")
                    }
                }
            }
        }
    }
}

// ─── Storage ───

@Composable
private fun StorageSection(w: Worker, ui: WorkersUi, ev: WorkersEvents) {
    val s = ui.storage[w.id]
    val state = storageState(w, s, ui.caps)
    val rep = s?.report
    val scanning = s?.scanning == true
    val cleaning = s?.cleaning == true
    val can = state == StorageState.Report || state == StorageState.Empty
    Column(Modifier.semantics { }, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Sect("Storage") {
            if (can) DsButton(if (scanning) "Measuring…" else "Measure again", { ev.onMeasure(w) }, variant = DsButtonVariant.Ghost, small = true, icon = "refresh", busy = scanning, enabled = !cleaning)
        }
        when (state) {
            StorageState.NoServer -> { Meta("Not supported by this version of the server. Update Crundi on the server to see and clean up what Crundi keeps on this PC."); return@Column }
            StorageState.Loading -> { Meta("Loading…"); return@Column }
            StorageState.Revoked -> { Meta("Its key was revoked, so nothing can be measured or removed on it. What it holds stays on the PC."); return@Column }
            StorageState.NeedsUpdate -> Meta("Not supported by this version of the PC app on ${w.title}. Update it there to see and clean up what Crundi keeps on it.")
            StorageState.Offline -> Meta("${w.title} is offline: nothing can be measured or removed until it is back." + if (rep != null) " This is what it held when it was last measured, ${wkAgo(s.reportAtMs.takeIf { it > 0 } ?: rep.atMs, ui.now)}." else " It was never measured.")
            StorageState.Error -> DsAlertLine(DsAlertTone.Bad, s?.error.orEmpty(), actionLabel = "Retry", onAction = { ev.onStorageRetry(w) }, icon = "alert-circle")
            StorageState.Empty -> {
                Meta(if (scanning) "Measuring what Crundi keeps on ${w.title}…" else "Not measured yet.")
                if (!scanning) Row { DsButton("Measure", { ev.onMeasure(w) }, small = true, icon = "refresh") }
            }
            StorageState.Report -> Unit
        }
        if (s != null && can && s.scan?.state == "failed" && s.scan.error.isNotEmpty()) DsAlertLine(DsAlertTone.Warn, "The last measure did not finish: " + s.scan.error, icon = "alert-circle")
        if (s?.clean != null && s.clean.req !in ui.seenClean) CleanCard(s, rep, ev)
        if (s != null && rep != null) ReportBody(w, s, rep, can && !cleaning, ui, ev)
    }
}

@Composable
private fun ReportBody(w: Worker, s: WorkerStorage, rep: StorageReport, act: Boolean, ui: WorkersUi, ev: WorkersEvents) {
    val now = ui.now
    val t = storageTotals(rep)
    var ask by remember { mutableStateOf<StorageAskKind?>(null) }
    storageDisk(s)?.takeIf { it.total > 0 }?.let { d ->
        val used = (d.total - d.free).coerceAtLeast(0.0)
        val us = (used / d.total).toFloat().coerceIn(0f, 1f)
        val cr = minOf(us, ((rep.total ?: 0L) / d.total).toFloat())
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(dsFigures("", wkSize(d.free), " free of ", wkSize(d.total)), style = DsType.Control, modifier = Modifier.weight(1f))
                Text(dsFigures("Crundi keeps ", wkSize(rep.total ?: 0L), " (${Math.round(cr * 100)}%)", figure = DsColors.T1), style = DsType.Meta)
            }
            DsMeterLine(value = us, share = cr, label = "${wkSize(d.free)} free of ${wkSize(d.total)}, Crundi keeps ${wkSize(rep.total ?: 0L)}")
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                Legend(DsColors.T1, "Crundi"); Legend(DsColors.T2, "Everything else"); Legend(DsColors.MeterTrack, "Free")
            }
        }
    }
    val parts = measuredParts(s, rep, now)
    Text(dsFigures(*parts.toTypedArray()), style = DsType.Desc)
    if (rep.partial) DsAlertLine(DsAlertTone.Warn, "The scan stopped at its limit (400,000 files or 20 seconds), so some sizes are short and the copies it could not finish may hold work. Measure again to try once more.", icon = "alert-triangle")
    val chosen = ui.chosen[w.id].orEmpty().filter { id -> rep.copies.any { it.id == id } }
    if (act) {
        val fe = freeEstimate(rep, 0, now)
        val ce = cacheEstimate(rep, null)
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            AmountButton("Free space", fe.bytes, "trash", fe.n > 0) { ask = StorageAskKind.Free }
            AmountButton("Clear caches", ce.bytes, "layers", ce.n > 0) { ask = StorageAskKind.Caches(null) }
            AmountButton("Remove its own files", t.own, "archive", t.own > 0) { ask = StorageAskKind.Own }
        }
        if (chosen.isNotEmpty()) {
            val cb = cacheEstimate(rep, chosen)
            val sb = rep.copies.filter { it.id in chosen }.sumOf { it.bytes }
            Row(
                Modifier.fillMaxWidth().heightIn(min = DsDimens.HRow - DsDimens.S2).background(DsColors.Bg2, DsDimens.ShapeCtl).padding(start = DsDimens.S3, end = DsDimens.S1),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                Text(dsFigures("", "${chosen.size}", " chosen · ", wkSize(sb)), style = DsType.Control, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                // One line on the phone: Clear caches as its icon there, with what it frees in its name.
                if (dsPhone()) DsIconButton("layers", "Clear caches" + if (cb.bytes > 0) " " + wkSize(cb.bytes) else "", { ask = StorageAskKind.Caches(chosen) }, row = true, enabled = cb.n > 0)
                else AmountButton("Clear caches", cb.bytes, "layers", cb.n > 0, ghost = true) { ask = StorageAskKind.Caches(chosen) }
                DsButton("Remove", { ask = StorageAskKind.Remove(chosen) }, variant = DsButtonVariant.GhostDanger, small = true, icon = "trash")
                DsIconButton("x", "Choose none", { ev.onChooseNone(w) }, row = true)
            }
        }
    }
    for (g in copyGroups(rep)) Column {
        Sect(g.project.ifEmpty { "No project" }, g.copies.size.toString()) { Text(wkSize(g.bytes), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono)) }
        // Flat rows, a hairline between them, as the web's wk-copies.
        Column { g.copies.forEachIndexed { i, c -> CopyRow(w, c, rep, c.id in chosen, act, now, ev, first = i == 0) { k -> ask = k } } }
    }
    if (rep.temp.isNotEmpty()) Column {
        Sect("The worker’s own files", rep.temp.size.toString()) { Text(wkSize(t.own), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono)) }
        Column {
            rep.temp.forEachIndexed { i, x -> CopyFrame(icon = { DsIcon("archive", size = DsDimens.IconRow, tint = DsColors.T3) }, name = ownName(x), folder = null, sub = AnnotatedString(wkPlural(x.files.toInt(), "file")), size = x.bytes, cache = 0, onClick = null, first = i == 0) }
        }
    }
    if (rep.copies.isEmpty() && rep.temp.isEmpty()) Meta("Crundi keeps nothing on this PC.")

    ask?.let { k -> StorageAsk(w, rep, k, now, ev) { ask = null } }
}

@Composable
private fun Legend(color: androidx.compose.ui.graphics.Color, text: String) = Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
    Box(Modifier.size(WkDimens.Swatch).background(color, WkDimens.SwatchShape))
    Text(text, style = DsType.Meta.copy(color = DsColors.T3))
}

/** A button with what it frees after its words, in mono --t2; off, with why, when it would free nothing. */
@Composable
private fun AmountButton(text: String, bytes: Long, icon: String, enabled: Boolean, ghost: Boolean = false, onClick: () -> Unit) {
    DsButton(
        text, onClick, variant = if (ghost) DsButtonVariant.Ghost else DsButtonVariant.Default, small = true, icon = icon, enabled = enabled,
        amount = if (bytes > 0) wkSize(bytes) else null,
        hint = if (enabled) null else when (icon) { "trash" -> "No finished chat’s copy can go now"; "layers" -> "No cache that is not in use"; else -> "None" },
    )
}

/** A copy's row: its check, its name and folder, its work word then what it is, its size and cache, its menu. */
@Composable
private fun CopyRow(w: Worker, c: StorageCopy, rep: StorageReport, on: Boolean, act: Boolean, now: Long, ev: WorkersEvents, first: Boolean = false, onAsk: (StorageAskKind) -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val sub = buildAnnotatedString {
        withStyle(SpanStyle(color = if (workWarn(c)) DsColors.Warn else DsColors.T2)) { append(workWord(c)) }
        append(" · " + copySub(c, now))
    }
    Box {
        CopyFrame(
            icon = {
                if (act) DsCheckbox(on, { ev.onChoose(w, c.id, it) }, Modifier.semantics { contentDescription = "Choose ${copyName(c)}" })
                else DsIcon(if (c.kind == "chat") "message-square" else "folder", size = DsDimens.IconRow, tint = DsColors.T3)
            },
            name = copyName(c), folder = c.folder.ifEmpty { c.id }, sub = sub, size = c.bytes, cache = c.cacheBytes,
            onClick = if (act) ({ menu = true }) else null,
            more = if (act) ({ DsIconButton("more", "What to do with ${copyName(c)}", { menu = true }, row = true, open = menu) }) else null,
            first = first, chosen = on,
        )
        if (act) {
            val k = removeCheck(c, rep, listOf(c.id))
            DsActionMenu(
                menu, { menu = false }, title = copyName(c), alignEnd = true,
                items = listOf(
                    DsActItem(workWord(c), icon = if (c.work == "no") "check" else "alert-triangle", why = c.why.ifEmpty { if (c.work == "no") "The server has what it holds" else "" }.ifEmpty { workWord(c) }, onClick = {}),
                    DsActSep,
                    DsActItem(
                        "Clear its caches", icon = "layers", value = if (c.cacheBytes > 0) wkSize(c.cacheBytes) else null,
                        why = when { c.cacheBytes <= 0 -> "It has none"; c.inUse -> useWord(c); else -> null },
                        description = c.caches.take(3).joinToString(", ").ifEmpty { null },
                    ) { onAsk(StorageAskKind.Caches(listOf(c.id))) },
                    DsActItem(
                        "Remove…", icon = "trash", value = wkSize(c.bytes), danger = true,
                        why = if (k.how == RemoveHow.Blocked) k.why else null,
                        description = if (k.how == RemoveHow.Confirm) "Asks for its folder’s name" else null,
                    ) { onAsk(StorageAskKind.Remove(listOf(c.id))) },
                    DsActItem(if (on) "Leave it out of the chosen" else "Choose it", icon = "check-square") { ev.onChoose(w, c.id, !on) },
                ),
            )
        }
    }
}

/** The frame of a copy's row (and of an own file's): 44 high, 56 on the phone, a hairline over it. */
@Composable
private fun CopyFrame(
    icon: @Composable () -> Unit, name: String, folder: String?, sub: AnnotatedString, size: Long, cache: Long, onClick: (() -> Unit)?,
    more: (@Composable () -> Unit)? = null, first: Boolean = false, chosen: Boolean = false,
) {
    val phone = dsPhone()
    Row(
        Modifier.fillMaxWidth()
            // On the page, not in a card: a hairline between rows on the phone, a chosen one on --bg2 (the web's wk-cp).
            .then(if (phone && !first) Modifier.drawBehind { val h = DsDimens.Hairline.toPx(); drawLine(DsColors.Line, Offset(0f, h / 2), Offset(this.size.width, h / 2), h) } else Modifier)
            .then(if (chosen) Modifier.background(DsColors.Bg2, if (phone) androidx.compose.ui.graphics.RectangleShape else DsDimens.ShapeCtl) else Modifier)
            .then(if (onClick != null) Modifier.clickable(onClickLabel = "What to do with $name", onClick = onClick) else Modifier)
            .heightIn(min = if (phone) WkDimens.CopyRowPhone else WkDimens.CopyRow)
            // A size with nothing after it stands 12 from the edge (an own file's); a "…" closes the row 4 from it.
            .padding(start = if (phone) 0.dp else DsDimens.S2, end = if (more == null) DsDimens.S3 else DsDimens.S1, top = DsDimens.S1 + DsDimens.S05, bottom = DsDimens.S1 + DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        icon()
        Column(Modifier.weight(1f)) {
            val folderStyle = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T3)
            if (phone || folder == null) {
                Text(name, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (folder != null) Text(folder, style = folderStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            } else Text(
                buildAnnotatedString { append(name); append("  "); withStyle(folderStyle.toSpanStyle()) { append(folder) } },
                style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            Text(sub, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(wkSize(size), style = DsType.Control.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T1))
            if (cache > 0) Text(dsFigures("cache ", wkSize(cache)), style = DsType.Meta.copy(color = DsColors.T3))
        }
        more?.invoke()
    }
}

/** The cleanup under way, or how it ended: each asked copy with how it went. */
@Composable
private fun CleanCard(s: WorkerStorage, rep: StorageReport?, ev: WorkersEvents) {
    val c = s.clean ?: return
    val rows = cleanRows(s)
    val bad = rows.any { it.result != null && !resultWords(it.result).ok }
    DsListCard(
        if (c.running) "${cleanHead(s)} ${cleanCount(s)}" else cleanHead(s), warn = bad,
        headEnd = if (c.running) ({ DsSpinner() }) else ({ DsIconButton("x", "Put it away", { ev.onCleanSeen(c.req) }, row = true) }),
    ) {
        for (x in rows) {
            val r = x.result
            val wd = r?.let { resultWords(it) }
            Row(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsIcon(
                    if (wd == null) "clock" else if (wd.ok) "check" else "alert-circle", size = DsDimens.IconRow,
                    tint = when { wd == null || wd.ok -> DsColors.T3; wd.tone == ResultTone.Bad -> DsColors.Bad; else -> DsColors.Warn },
                )
                Column(Modifier.weight(1f)) {
                    Text(cleanRowName(x.id, r, rep), style = DsType.Label)
                    Text(if (wd == null) (if (c.running) "Waiting" else "No answer for it: measure again to see whether it went") else wd.text, style = DsType.Meta.copy(color = DsColors.T2))
                    if (wd != null && wd.errors.isNotEmpty()) Text(wd.errors.take(5).joinToString("\n"), style = DsType.MonoSmall.copy(lineHeight = WkDimens.ErrorLine, color = DsColors.T3))
                }
                if (wd != null && wd.freed > 0) Text(wkSize(wd.freed), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono))
            }
        }
    }
}

// ─── Asking before cleaning ───

sealed interface StorageAskKind {
    data object Free : StorageAskKind
    data object Own : StorageAskKind
    /** Of these copies, or of every one (null). */
    data class Caches(val ids: List<String>?) : StorageAskKind
    data class Remove(val ids: List<String>) : StorageAskKind
}

@Composable
internal fun StorageAsk(w: Worker, rep: StorageReport, kind: StorageAskKind, now: Long, ev: WorkersEvents, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    fun send(a: CleanAsk) {
        busy = true; error = null
        scope.launch {
            val why = ev.onClean(w, a)
            busy = false
            if (why == null) onClose() else error = why
        }
    }
    when (kind) {
        StorageAskKind.Free -> {
            var days by remember { mutableStateOf(0) }
            var menu by remember { mutableStateOf(false) }
            val e = freeEstimate(rep, days, now)
            DsDialog({ if (!busy) onClose() }, "Free space on ${w.title}", closeButton = false) {
                Column(Modifier.padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Text("Removes the folders of chats that are over and whose work the server has. Nothing in use and nothing that holds work is touched; a chat started again later makes its folder anew.", style = DsType.Desc)
                    DsFieldLabel("Which")
                    Box {
                        DsSelectField(FREE_DAYS.first { it.first == days }.second, { menu = true }, Modifier.fillMaxWidth(), open = menu, label = "Which")
                        DsMenu(menu, { menu = false }) { for ((d, l) in FREE_DAYS) DsMenuItem(l, { days = d; menu = false; error = null }, selected = d == days) }
                    }
                    Text(freeWords(e), style = DsType.Desc)
                    error?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad)) }
                    DsAskButtons("Free space", {
                        if (freeEstimate(rep, days, now).n == 0) error = "Nothing to free with this choice." else send(CleanAsk(staleDays = days))
                    }, { if (!busy) onClose() }, busy = busy, icon = "trash")
                }
            }
        }
        StorageAskKind.Own -> {
            val t = storageTotals(rep)
            DsAsk(
                DsAskSpec(
                    "Remove the worker’s own files on ${w.title}?",
                    "Pieces of pulls and uploads, output of chats that have ended, records of chats whose folder is gone and logs of jobs that ended. What was written in the last 10 minutes stays. Frees up to ${wkSize(t.own)}.",
                    confirm = "Remove", files = rep.temp.map { DsAskFile(ownName(it), icon = "archive", size = wkSize(it.bytes)) },
                ),
                onOk = { send(CleanAsk(cacheCopies = emptyList(), own = true)) }, onCancel = onClose, busy = busy, error = error, icon = "trash",
            )
        }
        is StorageAskKind.Caches -> {
            val e = cacheEstimate(rep, kind.ids)
            val copies = rep.copies.filter { it.id in e.ids }
            DsAsk(
                DsAskSpec(
                    if (kind.ids == null) "Clear every cache on ${w.title}?" else "Clear the caches of ${wkPlural(copies.size, "copy", "copies")}?",
                    "Build output and installed packages (node_modules, target, .venv and the like) are deleted; the next build makes them again. Frees ${wkSize(e.bytes)}." +
                        if (e.skipped > 0) " ${wkPlural(e.skipped, "copy", "copies")} in use ${if (e.skipped == 1) "is" else "are"} passed by." else "",
                    confirm = "Clear caches", files = copies.map { DsAskFile(it.folder.ifEmpty { it.id }, icon = "layers", size = wkSize(it.cacheBytes)) },
                ),
                onOk = { send(if (kind.ids == null) CleanAsk(allCaches = true) else CleanAsk(cacheCopies = e.ids)) }, onCancel = onClose, busy = busy, error = error, icon = "layers",
            )
        }
        is StorageAskKind.Remove -> RemoveAsk(w, rep, kind.ids, busy, error, onClose, ::send) { error = it }
    }
}

@Composable
private fun RemoveAsk(w: Worker, rep: StorageReport, ids: List<String>, busy: Boolean, error: String?, onClose: () -> Unit, send: (CleanAsk) -> Unit, setError: (String) -> Unit) {
    val copies = rep.copies.filter { it.id in ids }
    val checks = copies.map { it to removeCheck(it, rep, ids) }
    val safe = checks.filter { it.second.how == RemoveHow.Safe }
    val risky = checks.filter { it.second.how == RemoveHow.Confirm }
    val blocked = checks.filter { it.second.how == RemoveHow.Blocked }
    fun folder(c: StorageCopy) = c.folder.ifEmpty { c.id }
    if (safe.isEmpty() && risky.isEmpty()) {
        DsAsk(
            DsAskSpec(
                if (blocked.size == 1) copyName(blocked[0].first) + " cannot be removed now" else "These cannot be removed now",
                blocked.joinToString(" ") { (c, k) -> (if (blocked.size > 1) folder(c) + ": " else "") + k.why }, confirm = "OK",
            ),
            onOk = onClose, onCancel = onClose,
        )
        return
    }
    val bytes = (safe + risky).sumOf { it.first.bytes }
    val intro = if (risky.size == 1 && copies.size == 1) "Its folder is deleted on the PC, ${wkSize(bytes)}."
    else "Their folders are deleted on the PC, up to ${wkSize(bytes)}." +
        (if (safe.isNotEmpty()) " ${wkPlural(safe.size, "copy", "copies")} hold${if (safe.size == 1) "s" else ""} nothing the server does not have." else "") +
        (if (blocked.isNotEmpty()) " ${wkPlural(blocked.size, "copy", "copies")} stay${if (blocked.size == 1) "s" else ""}: " + blocked.joinToString(" ") { (c, k) -> folder(c) + ", " + k.why.replaceFirstChar { it.lowercase() } } else "")
    var typed by remember { mutableStateOf("") }
    var ticked by remember { mutableStateOf(setOf<String>()) }
    val title = if (copies.size == 1) "Remove ${copyName(copies[0])}?" else "Remove ${wkPlural(safe.size + risky.size, "copy", "copies")} from ${w.title}?"
    DsDialog({ if (!busy) onClose() }, title, closeButton = false) {
        Column(Modifier.padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(intro, style = DsType.Desc)
            if (risky.size == 1) {
                val (c, k) = risky[0]
                DsFieldLabel(k.why + " To remove it with that, type its folder’s name: " + folder(c))
                DsTextField(typed, { typed = it }, Modifier.fillMaxWidth(), placeholder = folder(c), isError = typed.isNotEmpty() && typed.trim() != folder(c), errorText = "Type the folder’s name as it is shown")
            } else for ((c, k) in risky) Column {
                DsCheckbox(c.id in ticked, { on -> ticked = if (on) ticked + c.id else ticked - c.id }, label = "Remove ${folder(c)} with what it holds")
                Text(k.why, style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.padding(start = DsDimens.S6))
            }
            error?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad)) }
            DsAskButtons("Remove", {
                val confirm = if (risky.size == 1) listOfNotNull(risky[0].first.id.takeIf { typed.trim() == folder(risky[0].first) }) else risky.map { it.first.id }.filter { it in ticked }
                val ids2 = safe.map { it.first.id } + confirm
                if (ids2.isEmpty()) setError(if (risky.size == 1) "Type the folder’s name to remove it." else "Tick the folders to remove with what they hold.")
                else send(CleanAsk(copies = ids2, confirm = confirm))
            }, { if (!busy) onClose() }, danger = true, busy = busy, icon = "trash")
        }
    }
}
