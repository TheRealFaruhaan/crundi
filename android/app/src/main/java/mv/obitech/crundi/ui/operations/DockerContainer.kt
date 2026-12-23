package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.ui.ds.DsCrumb
import mv.obitech.crundi.ui.ds.DsBreadcrumb
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.DockerLogEvent
import mv.obitech.crundi.api.DockerShellEvent
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.model.Container
import mv.obitech.crundi.api.model.ContainerDetail
import mv.obitech.crundi.api.model.DockerForward
import mv.obitech.crundi.api.model.DockerLogFrame
import mv.obitech.crundi.api.model.DockerPort
import mv.obitech.crundi.api.model.DockerStats
import mv.obitech.crundi.api.model.NewForward
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKey
import mv.obitech.crundi.ui.ds.DsKeyTray
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsOutLine
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsSearchField
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * A container's page (spec 7c 3.7): Back and its name in the bar with its actions (on the phone the first one and
 * "…"), then Overview, Logs, Stats, Shell, Inspect as a segment. The log comes live over the socket while Logs is
 * open; without a socket it is read once. Follow off only stops it keeping to its end. Stats are asked every 2 s
 * only while the tab shows them and the app is in front; a sample that is the same as the last writes nothing.
 */

object DockerRoutes {
    const val CONTAINER = "docker/container/{id}"
    fun container(id: String) = "docker/container/" + java.net.URLEncoder.encode(id, "UTF-8")
}

fun NavGraphBuilder.dockerRoutes() {
    composable(DockerRoutes.CONTAINER) { e -> ContainerRoute(e.arguments?.getString("id").orEmpty()) }
}

enum class ContainerTab { Overview, Logs, Stats, Shell, Inspect }

/** One log line: which stream, the time docker gave it, and its text (ANSI kept). */
data class LogLine(val stderr: Boolean, val time: String, val text: String)

/** One stats sample with the rates worked out from the one before. */
data class StatSample(val at: Long, val cpu: Double?, val mem: Long, val rx: Double, val tx: Double, val read: Double, val write: Double)

data class ShellView(val open: Boolean = false, val lines: List<String> = emptyList(), val ended: String? = null)

data class ContainerState(
    val detail: Load<ContainerDetail> = Load.Loading,
    val tab: ContainerTab = ContainerTab.Overview,
    val logs: List<LogLine> = emptyList(),
    val logStatus: String? = null,
    val follow: Boolean = true,
    val times: Boolean = false,
    val wrap: Boolean = true,
    val logFilter: String = "",
    val stats: List<StatSample> = emptyList(),
    val latest: DockerStats? = null,
    val shell: ShellView = ShellView(),
    val busy: Boolean = false,
    val note: Actions.Note? = null,
    /** Crundi's forwards with what is behind them: those on this container's ports show as its addresses. */
    val forwards: List<DockerForward> = emptyList(),
    val domain: String = "",
    val subdomains: Boolean = false,
)

class ContainerEvents(
    val onBack: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onTab: (ContainerTab) -> Unit = {},
    val onAct: (String) -> Unit = {},
    /** Rename; [done] gets null once renamed (the dialog closes then) or why it was refused (it stays, with the name: F74). */
    val onRename: (String, done: (String?) -> Unit) -> Unit = { _, _ -> },
    val onRemove: (volumes: Boolean, force: Boolean) -> Unit = { _, _ -> },
    val onFollow: (Boolean) -> Unit = {},
    val onTimes: (Boolean) -> Unit = {},
    val onWrap: (Boolean) -> Unit = {},
    val onLogFilter: (String) -> Unit = {},
    val onClearLogs: () -> Unit = {},
    val onShellInput: (String) -> Unit = {},
    val onShellRestart: () -> Unit = {},
    val onCopyJson: () -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val onOpenUrl: (String) -> Unit = {},
    /** Add a forward; [done] gets null when it was made or why it was refused (the form stays then: F28). */
    val onAddForward: (NewForward, watch: Boolean, done: (String?) -> Unit) -> Unit = { _, _, _ -> },
)

private val tsRx = Regex("^(\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(\\.\\d+)?Z?)\\s(.*)$")

/** Split docker's frames into lines, a leading ISO time taken off and kept apart. */
fun logLines(frames: List<DockerLogFrame>): List<LogLine> = frames.flatMap { f ->
    f.text.split('\n').filter { it.isNotEmpty() }.map { raw ->
        val l = raw.trimEnd('\r')
        val m = tsRx.find(l)
        if (m != null) LogLine(f.stream == "stderr", m.groupValues[1].replace('T', ' ').take(23), m.groupValues[3]) else LogLine(f.stream == "stderr", "", l)
    }
}

/** The log read once over HTTP (no socket): its text as lines. */
fun onceLines(text: String): List<LogLine> = logLines(listOf(DockerLogFrame("stdout", text)))

/** Where [query] is in [text], ignoring case, each match once and none overlapping; nothing for an empty query. */
fun logMarks(text: String, query: String): List<IntRange> {
    val q = query.trim()
    if (q.isEmpty()) return emptyList()
    val out = ArrayList<IntRange>()
    var at = text.indexOf(q, 0, ignoreCase = true)
    while (at >= 0) {
        out += at until at + q.length
        at = text.indexOf(q, at + q.length, ignoreCase = true)
    }
    return out
}

/** The lines the filter lets through (on their words, colours left out). */
/** How many drawn lines beyond twice the shown ones are kept before the old ones are let go. */
private const val LOG_MADE_SLACK = 256

fun shownLogs(logs: List<LogLine>, filter: String): List<LogLine> {
    val q = filter.trim()
    return if (q.isEmpty()) logs else logs.filter { Ansi.strip(it.text).contains(q, ignoreCase = true) }
}

/** A match of the filter in a log line. */
val LogMark = SpanStyle(background = DsColors.Warn.copy(alpha = .32f), color = DsColors.T1)

/** One log line as it is drawn: its time (with Times) in --t3, its colours, stderr in --bad, and the filter's matches marked. */
fun logText(l: LogLine, times: Boolean, filter: String): AnnotatedString {
    val body = Ansi.render(l.text, if (l.stderr) DsColors.Bad else DsColors.T1)
    val marks = logMarks(body.text, filter)
    return buildAnnotatedString {
        val start = if (times && l.time.isNotEmpty()) { withStyle(SpanStyle(color = DsColors.T3)) { append(l.time) }; append("  "); length } else 0
        append(body)
        for (r in marks) addStyle(LogMark, start + r.first, start + r.last + 1)
    }
}

/**
 * The samples with [s] after them (the last [keep]), its rates worked out from [prev]; null when [s] is the sample
 * already had (the same moment): then nothing is written.
 */
fun statStep(samples: List<StatSample>, prev: DockerStats?, s: DockerStats, keep: Int = 120): List<StatSample>? {
    if (prev != null && prev.at == s.at) return null
    val dt = if (prev != null) (s.at - prev.at).coerceAtLeast(1) / 1000.0 else 0.0
    fun rate(a: Long, b: Long?) = if (b == null || dt == 0.0) 0.0 else ((a - b).coerceAtLeast(0)) / dt
    return (samples + StatSample(s.at, s.cpuPct, s.memory, rate(s.netRx, prev?.netRx), rate(s.netTx, prev?.netTx), rate(s.blkRead, prev?.blkRead), rate(s.blkWrite, prev?.blkWrite))).takeLast(keep)
}

private val pretty = Json { prettyPrint = true; prettyPrintIndent = "  " }

/** How long the socket has to answer before the log is read once without it. */
private const val LOG_SOCKET_WAIT_MS = 2500L

@Composable
fun ContainerRoute(id: String) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val host = LocalHost.current
    val clip = LocalClipboardManager.current
    val actions = rememberActions()
    val scope = rememberCoroutineScope()
    var tab by rememberSaveable { mutableStateOf(ContainerTab.Overview) }
    val detail = rememberLoad(id) { dk { api.docker.container(id) } }
    PollWhileShown(4000, id) { detail.reload() }
    val behind = rememberLoad(id) { runCatching { api.docker.forwards() }.getOrDefault(emptyList()) }
    val opts = rememberLoad(id) { runCatching { api.forwards.options() }.getOrNull() }
    val c = detail.value.valueOrNull?.container
    // Logs: live over the socket while the Logs tab is open, whatever Follow says (Follow only keeps to the end).
    var logs by remember { mutableStateOf(listOf<LogLine>()) }
    var logStatus by remember { mutableStateOf<String?>(null) }
    var follow by remember { mutableStateOf(true) }
    var times by remember { mutableStateOf(false) }
    var wrap by remember { mutableStateOf(true) }
    var filter by remember { mutableStateOf("") }
    var restartTick by remember { mutableIntStateOf(0) }
    LaunchedEffect(tab == ContainerTab.Logs, restartTick, c?.running) {
        if (tab != ContainerTab.Logs) return@LaunchedEffect
        logs = emptyList(); logStatus = null
        var heard = false
        var once = false
        // No answer from the socket in time (it is down): the log is read once, so the tab is not blank.
        val fallback = launch {
            delay(LOG_SOCKET_WAIT_MS)
            if (heard) return@launch
            try {
                logs = onceLines(dk { api.docker.logs(id, 500) }).takeLast(5000)
                once = true
                logStatus = "Not live: the connection to the server is down. This is the log as it was read."
            } catch (e: ApiException) {
                logStatus = errorOrUnsupported(e)
            }
        }
        api.dockerLogs(id, 500).collect { e ->
            heard = true; fallback.cancel()
            when (e) {
                // The socket sends its own last lines first: they take the place of a log read once.
                is DockerLogEvent.Lines -> { logs = ((if (once) emptyList() else logs) + logLines(e.frames)).takeLast(5000); if (once) { once = false; logStatus = null } }
                DockerLogEvent.Ended -> logStatus = if (c?.running == false) "The container stopped. Start it to follow the log again." else "The log stream ended."
                is DockerLogEvent.Failed -> logStatus = e.error.ifEmpty { "Could not follow the log" }
            }
        }
    }
    // Stats: a sample every 2 s, the last 120; only while Stats shows and the app is started (spec 7c, 1.3).
    var samples by remember { mutableStateOf(listOf<StatSample>()) }
    var latest by remember { mutableStateOf<DockerStats?>(null) }
    val lifecycle = LocalLifecycleOwner.current
    LaunchedEffect(tab == ContainerTab.Stats, c?.running, lifecycle) {
        if (tab != ContainerTab.Stats || c?.running != true) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                val s = try { api.docker.stats(id) } catch (_: ApiException) { null }
                if (s != null) statStep(samples, latest, s)?.let { samples = it; latest = s }
                delay(2000)
            }
        }
    }
    // Shell: opens when the tab is first shown, stays open when the tab changes.
    var shell by remember { mutableStateOf(ShellView()) }
    var shellTick by remember { mutableIntStateOf(0) }
    var shellObj by remember { mutableStateOf<mv.obitech.crundi.api.DockerShell?>(null) }
    var wantShell by remember { mutableStateOf(false) }
    LaunchedEffect(tab, c?.running) { if (tab == ContainerTab.Shell && c?.running == true) wantShell = true }
    LaunchedEffect(wantShell, shellTick) {
        if (!wantShell) return@LaunchedEffect
        val sh = api.dockerShell(id, 80, 24)
        shellObj = sh
        shell = ShellView(open = true)
        sh.events.collect { e ->
            shell = when (e) {
                is DockerShellEvent.Data -> shell.copy(lines = Ansi.fold(shell.lines, e.text))
                is DockerShellEvent.Exited -> shell.copy(open = false, ended = if (e.code == 126 || e.code == 127) "This image may not include a shell (exit ${e.code})." else "The shell ended (exit ${e.code}).")
                is DockerShellEvent.Failed -> shell.copy(open = false, ended = e.error.ifEmpty { "Could not open a shell" })
            }
        }
    }
    val verbs = mapOf("start" to "Started", "stop" to "Stopped", "restart" to "Restarted", "pause" to "Paused", "unpause" to "Resumed", "kill" to "Killed")
    val o = opts.value.valueOrNull
    ContainerScreen(
        ContainerState(
            detail.value, tab, logs, logStatus, follow, times, wrap, filter, samples, latest, shell, actions.busy == id, actions.note,
            forwards = behind.value.valueOrNull.orEmpty(), domain = o?.domain.orEmpty(), subdomains = o?.choices?.any { it.id == "subdomain" && it.available } == true,
        ),
        ContainerEvents(
            onBack = { nav.back() },
            onRetry = { detail.reload() },
            onTab = { tab = it },
            onAct = { verb -> actions.run(id, "${verbs[verb] ?: verb} ${c?.name.orEmpty()}", after = { detail.reload(); if (verb != "stop" && verb != "kill" && verb != "pause") restartTick++ }) { dk { api.docker.act(id, verb) } } },
            onRename = { n, done ->
                actions.run(id, after = detail::reload) {
                    try { dk { api.docker.rename(id, n) } } catch (e: ApiException) { done(errorText(e)); return@run }
                    actions.note = Actions.Note("Renamed to $n", false)
                    done(null)
                }
            },
            onRemove = { v, f -> actions.run(id, "Removed ${c?.name.orEmpty()}", after = { nav.back() }) { dk { api.docker.remove(id, force = f, volumes = v) } } },
            onFollow = { follow = it },
            onTimes = { times = it },
            onWrap = { wrap = it },
            onLogFilter = { filter = it },
            onClearLogs = { logs = emptyList() },
            onShellInput = { s -> scope.launch { shellObj?.input(s) } },
            onShellRestart = { shell = ShellView(); wantShell = true; shellTick++ },
            onCopyJson = {
                detail.value.valueOrNull?.inspect?.let { clip.setText(AnnotatedString(pretty.encodeToString(JsonElement.serializer(), it))); actions.note = Actions.Note("Copied", false) }
            },
            onCloseNote = actions::clear,
            onOpenUrl = host::openExternal,
            onAddForward = { f, watch, done ->
                actions.run("fwd", after = { behind.reload() }) {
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
        ),
    )
}

@Composable
fun ContainerScreen(state: ContainerState, events: ContainerEvents = ContainerEvents()) = DsTheme {
    val c = state.detail.valueOrNull?.container
    val phone = dsPhone()
    var rename by remember { mutableStateOf(false) }
    var remove by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        // The phone: the arrow and its name; wide, crumbs "Containers / name" (ruling 31), the first one going back.
        val name = c?.name ?: "Container"
        DsPageBar(
            name, onBack = if (phone) events.onBack else null, phone = phone,
            left = if (phone) null else { { DsBreadcrumb(listOf(DsCrumb("Containers", onClick = events.onBack), DsCrumb(name)), Modifier.weight(1f, fill = false)) } },
            actions = if (c == null) null else {
                { BarActions(c, state.busy, phone, onAct = { v -> if (v == "stop" || v == "kill") ask = v else events.onAct(v) }, onRename = { rename = true }, onRemove = { remove = true }) }
            },
        )
        state.note?.let { n ->
            DsAlertLine(if (n.error) DsAlertTone.Bad else DsAlertTone.Done, n.text, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Close", onAction = events.onCloseNote)
        }
        when (val d = state.detail) {
            Load.Loading -> DsLoading()
            is Load.Failed -> if (d.message == mv.obitech.crundi.api.ErrorWords.NOT_SUPPORTED) DkUnsupported("a container’s page") else DsFailed(dsCouldNotLoad("this container", d.message), events.onRetry)
            is Load.Ready -> {
                val ct = d.value.container
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = if (phone) DsDimens.S3 else DsDimens.S4, vertical = DsDimens.S2),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
                ) {
                    val tabs = ContainerTab.entries
                    // Over the full width on the phone, as the web's dk-dseg (UAT 7c, part 1 line 6); no item narrower than
                    // its word, so "Overview" is whole at 390 (F56).
                    DsSegmented(tabs.map { it.name }, tabs.indexOf(state.tab), { events.onTab(tabs[it]) }, if (phone) Modifier.weight(1f) else Modifier, fill = phone)
                    if (!phone) {
                        Box(Modifier.weight(1f))
                        DsStatusDot(DockerFmt.dot(ct))
                        // An unhealthy container's state line in --warn, as its row in the list.
                        Text(
                            listOf(ct.status, ct.image).filter { it.isNotEmpty() }.joinToString(" · "), maxLines = 1, overflow = TextOverflow.Ellipsis,
                            style = if (DockerFmt.stateKey(ct) == "unhealthy") DsType.Meta.copy(color = DsColors.Warn) else DsType.Meta,
                        )
                    }
                }
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    when (state.tab) {
                        ContainerTab.Overview -> OverviewTab(d.value, state, events)
                        ContainerTab.Logs -> LogsTab(state, events)
                        ContainerTab.Stats -> StatsTab(ct, state)
                        ContainerTab.Shell -> ShellTab(ct, state.shell, events)
                        ContainerTab.Inspect -> InspectTab(d.value, events)
                    }
                }
            }
        }
    }
    if (c != null) {
        ask?.let { v -> StopAsk(c, v, onOk = { ask = null; events.onAct(v) }, onCancel = { ask = null }) }
        if (rename) RenameContainerDialog(c.name, onSave = { n, done -> events.onRename(n) { err -> done(err); if (err == null) rename = false } }, onDismiss = { rename = false })
        if (remove) {
            var volumes by remember { mutableStateOf(false) }
            var force by remember { mutableStateOf(true) }
            val up = c.running || c.state == "paused"
            DsAsk(
                DsAskSpec("Remove ${c.name}?", "The container and what it wrote outside its volumes are deleted. This cannot be undone.", confirm = "Remove", danger = true),
                onOk = { remove = false; events.onRemove(volumes, up && force) }, onCancel = { remove = false }, icon = "trash",
                extra = {
                    Column {
                        DsCheckbox(volumes, { volumes = it }, label = "Also its anonymous volumes")
                        if (up) DsCheckbox(force, { force = it }, label = "Stop it first")
                    }
                },
            )
        }
    }
}

/** Rename a container: open until the server has answered; refused, the name stays with why (F74, as a PC's rename). */
@Composable
internal fun RenameContainerDialog(current: String, onSave: (String, done: (String?) -> Unit) -> Unit, onDismiss: () -> Unit) {
    var name by remember { mutableStateOf(current) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    DsDialog({ if (!busy) onDismiss() }, "Rename $current", closeButton = false) {
        Column(Modifier.padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsTextField(name, { name = it.take(80); error = null }, Modifier.fillMaxWidth(), placeholder = "Name")
            error?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad)) }
            DsAskButtons("Rename", {
                val n = name.trim()
                when {
                    n.isEmpty() -> error = "A name is needed"
                    n == current -> onDismiss()
                    else -> { busy = true; onSave(n) { refused -> busy = false; error = refused } }
                }
            }, { if (!busy) onDismiss() }, busy = busy)
        }
    }
}

/** The container's actions in the bar: on a wide screen its state's buttons and "…"; on the phone the first one and "…". */
@Composable
private fun BarActions(c: Container, busy: Boolean, phone: Boolean, onAct: (String) -> Unit, onRename: () -> Unit, onRemove: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    if (phone) {
        when (c.state) {
            // A text button, as the web's: Stop, or Resume or Start as the main one.
            "running" -> DsButton("Stop", { onAct("stop") }, small = true, icon = "stop", busy = busy)
            "paused" -> DsButton("Resume", { onAct("unpause") }, variant = DsButtonVariant.Primary, small = true, icon = "play", busy = busy)
            else -> DsButton("Start", { onAct("start") }, variant = DsButtonVariant.Primary, small = true, icon = "play", busy = busy)
        }
    } else when (c.state) {
        "running" -> {
            DsButton("Stop", { onAct("stop") }, small = true, icon = "stop", busy = busy)
            DsButton("Restart", { onAct("restart") }, small = true, icon = "rotate-ccw", enabled = !busy)
            DsButton("Pause", { onAct("pause") }, small = true, icon = "pause", enabled = !busy)
        }
        "paused" -> {
            DsButton("Resume", { onAct("unpause") }, variant = DsButtonVariant.Primary, small = true, icon = "play", busy = busy)
            DsButton("Stop", { onAct("stop") }, small = true, icon = "stop", enabled = !busy)
        }
        else -> DsButton("Start", { onAct("start") }, variant = DsButtonVariant.Primary, small = true, icon = "play", busy = busy)
    }
    Box {
        DsIconButton("more", "More", { menu = true }, open = menu, phone = phone)
        val why = if (busy) "Working on it…" else null
        val run = if (phone) containerActs(c, busy, onOpen = null, onAct = onAct).filterIsInstance<DsActItem>().filter { !it.danger } else emptyList()
        DsActionMenu(
            menu, { menu = false }, title = c.name, alignEnd = true,
            items = dsActs(
                run,
                listOf(DsActItem("Rename", icon = "pencil", why = why, onClick = onRename)),
                listOfNotNull(
                    if (c.state == "running") DsActItem("Kill", icon = "zap", danger = true, why = why) { onAct("kill") } else null,
                    DsActItem("Remove", icon = "trash", danger = true, why = why, onClick = onRemove),
                ),
            ),
        )
    }
}

// ─── Overview ───

private fun jsonText(e: JsonElement?): String = when (e) {
    null -> ""
    is JsonArray -> e.joinToString(" ") { (it as? JsonPrimitive)?.content ?: it.toString() }
    is JsonPrimitive -> e.content
    else -> e.toString()
}

private fun whenText(iso: String, now: Long = System.currentTimeMillis()): String {
    val ms = Fmt.iso(iso)
    return if (ms <= 0 || iso.startsWith("0001")) "" else "${dkDate(ms, now)} (${DockerFmt.ago(ms, now)})"
}

/**
 * A date as both clients write it (ruling 29): today "14:02", else day first "20 Dec, 14:02", the year only when it
 * is not this year ("20 Dec 2025, 14:02"). Never month first, never AM or PM.
 */
internal fun dkDate(ms: Long, now: Long = System.currentTimeMillis(), zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): String {
    val at = java.time.Instant.ofEpochMilli(ms).atZone(zone)
    val today = java.time.Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    val time = "%02d:%02d".format(at.hour, at.minute)
    // The month's three letters by hand: Locale.UK says "Sept" on newer Javas.
    val day = "${at.dayOfMonth} ${DK_MONTHS[at.monthValue - 1]}"
    return when {
        at.toLocalDate() == today -> time
        at.year == today.year -> "$day, $time"
        else -> "$day ${at.year}, $time"
    }
}

private val DK_MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

/** A section of the page: its head and what is in it. */
@Composable
private fun Sect(title: String, count: String? = null, content: @Composable ColumnScope.() -> Unit) = Column {
    DsSectionHead(title, count = count)
    content()
}

@Composable
private fun Quiet(text: String) = Text(text, style = DsType.Desc)

@Composable
private fun OverviewTab(d: ContainerDetail, state: ContainerState, events: ContainerEvents) {
    val o = d.overview
    val c = d.container
    val byPort = remember(state.forwards) { forwardsByPort(state.forwards) }
    var adding by remember { mutableStateOf<Int?>(null) }
    DsPage {
        Sect("State") {
            DsListCard(null) {
                DsKeyValue("Status", o.state.ifEmpty { c.state } + if (o.health.isNotEmpty()) " (${o.health})" else "", mono = false)
                if (o.state == "running" || o.state == "paused") whenText(o.startedAt).takeIf { it.isNotEmpty() }?.let { DsKeyValue("Started", it, mono = false) }
                else whenText(o.finishedAt).takeIf { it.isNotEmpty() }?.let { DsKeyValue("Finished", it, mono = false) }
                if (o.state == "exited") DsKeyValue("Exit code", "${o.exitCode}" + if (o.oomKilled) " (out of memory)" else "")
                if (o.error.isNotEmpty()) DsKeyValue("Error", o.error, mono = false)
                DsKeyValue("Restarts", "${o.restartCount}")
                DsKeyValue("Restart policy", o.restartPolicy.ifEmpty { "no" })
                // Dates are words in Geist, as the web's (words: true), not mono (F74, 20).
                whenText(o.created).takeIf { it.isNotEmpty() }?.let { DsKeyValue("Created", it, mono = false) }
            }
        }
        Sect("Runs") {
            DsListCard(null) {
                DsKeyValue("Image", o.image.ifEmpty { c.image }, copy = true)
                DsKeyValue("Image id", o.imageId.removePrefix("sha256:").take(12))
                jsonText(o.entrypoint).takeIf { it.isNotEmpty() }?.let { DsKeyValue("Entrypoint", it) }
                jsonText(o.cmd).takeIf { it.isNotEmpty() }?.let { DsKeyValue("Command", it) }
                if (o.workingDir.isNotEmpty()) DsKeyValue("Working dir", o.workingDir, copy = true)
                if (o.user.isNotEmpty()) DsKeyValue("User", o.user)
                if (o.hostname.isNotEmpty()) DsKeyValue("Hostname", o.hostname)
                if (o.project.isNotEmpty()) DsKeyValue("Compose", "${o.project} / ${o.service}")
                DsKeyValue("Id", c.fullId.ifEmpty { c.id }.take(24), copy = true)
            }
        }
        Sect("Ports", o.ports.size.takeIf { it > 0 }?.toString()) {
            if (o.ports.isEmpty()) Quiet("No ports.")
            else DsListCard(null) { for (p in o.ports) PortRow(p, byPort[p.public].orEmpty(), events.onOpenUrl, onAdd = { adding = p.public }) }
        }
        Sect("Networks") {
            if (o.networks.isEmpty()) Quiet("Not on any network.")
            else DsListCard(null) { for (n in o.networks) DsKeyValue(n.name, n.ip.ifEmpty { "no address" } + if (n.gateway.isNotEmpty()) "  via ${n.gateway}" else "") }
        }
        Sect("Mounts") {
            if (o.mounts.isEmpty()) Quiet("No mounts.")
            else DsListCard(null) {
                for (m in o.mounts) DsKeyValue(
                    m.destination,
                    (if (m.type == "volume") "volume " + (if (m.name.length > 40) m.name.take(12) + "…" else m.name) else m.source) + if (!m.rw) "  (read-only)" else "",
                    copy = m.type != "volume",
                )
            }
        }
        Sect("Environment", o.env.size.takeIf { it > 0 }?.toString()) {
            if (o.env.isEmpty()) Quiet("None.")
            else {
                DsListCard(null) { for (e in o.env) DsKeyValue(e.key, if (e.hidden) "hidden" else e.value, mono = !e.hidden) }
                if (o.env.any { it.hidden }) Text("Values that look like secrets are hidden here. Inspect shows everything.", style = DsType.Meta, modifier = Modifier.padding(top = DsDimens.S2))
            }
        }
        if (o.labels.isNotEmpty()) {
            var folded by rememberSaveable { mutableStateOf(true) }
            Column {
                DsSectionHead("Labels", count = "${o.labels.size}", folded = folded, onToggle = { folded = !folded })
                if (!folded) DsListCard(null) { for ((k, v) in o.labels.toSortedMap()) DsKeyValue(k, v) }
            }
        }
    }
    adding?.let { port ->
        AddForward(state.domain, state.subdomains, port, c, o.project, onDismiss = { adding = null }) { f, w, done -> events.onAddForward(f, w) { err -> done(err); if (err == null) adding = null } }
    }
}

/** A port: inside and where it is published, its addresses (each opens it), and Add forward when it is published. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PortRow(p: DockerPort, fwds: List<DockerForward>, onOpenUrl: (String) -> Unit, onAdd: () -> Unit) {
    // The web's: a row titled by the port, its address under it, the forwards and Add forward at its end.
    DsSettingRow(
        "${p.private}/${p.type}", desc = if (p.public > 0) "${p.ip.ifEmpty { "0.0.0.0" }}:${p.public}" else "Not published",
        control = if (p.public <= 0) null else {
            {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1, Alignment.End), verticalArrangement = Arrangement.spacedBy(DsDimens.S1), itemVerticalAlignment = Alignment.CenterVertically) {
                    for (f in fwds) AddrTag(AddrChip(f.host, f.url, f.public, p.public), onOpenUrl)
                    DsButton(if (fwds.isEmpty()) "Add forward" else "Another", onAdd, variant = DsButtonVariant.Ghost, small = true, icon = "plus", hint = "Reach this port through Crundi, by name")
                }
            }
        },
    )
}

// ─── Logs ───

@Composable
private fun LogsTab(state: ContainerState, events: ContainerEvents) {
    val phone = dsPhone()
    val pad = if (phone) DsDimens.S3 else DsDimens.S4
    Column(Modifier.fillMaxSize()) {
        val search = @Composable { m: Modifier, h: androidx.compose.ui.unit.Dp -> DsSearchField(state.logFilter, events.onLogFilter, m, placeholder = "Filter lines", height = h) }
        val tools: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {
            // Icons that are on or off, as the web's log bar.
            DsIconButton("arrow-down", "Follow the end", { events.onFollow(!state.follow) }, on = state.follow, phone = phone)
            DsIconButton("clock", "Times", { events.onTimes(!state.times) }, on = state.times, phone = phone)
            DsIconButton("corner-down-left", "Wrap long lines", { events.onWrap(!state.wrap) }, on = state.wrap, phone = phone)
            Box(Modifier.weight(1f))
            if (state.logFilter.isNotBlank()) Text(dsFigures("", "${shownLogs(state.logs, state.logFilter).size}", " of ", "${state.logs.size}"), style = DsType.Meta, maxLines = 1)
            DsIconButton("x", "Clear the log", events.onClearLogs, row = true)
        }
        Column(Modifier.fillMaxWidth().padding(horizontal = pad).padding(bottom = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            if (phone) {
                search(Modifier.fillMaxWidth(), DsPageDimens.SearchRowField)
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) { tools() }
            } else Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                search(Modifier.width(DsPageDimens.SearchW), mv.obitech.crundi.ui.ds.DsPlanningDimens.Field28)
                tools()
            }
        }
        // Each kept line is drawn into words once: a new frame makes only its own lines (F37, nit 5).
        val made = remember(state.times, state.logFilter) { HashMap<LogLine, DsOutLine>() }
        val lines = remember(state.logs, state.times, state.logFilter, state.logStatus) {
            val shown = shownLogs(state.logs, state.logFilter)
            if (made.size > shown.size * 2 + LOG_MADE_SLACK) made.keys.retainAll(shown.toHashSet())
            shown.map { l -> made.getOrPut(l) { DsOutLine(logText(l, state.times, state.logFilter), bad = l.stderr) } } +
                listOfNotNull(state.logStatus?.let { DsOutLine(AnnotatedString("\u2014 $it", SpanStyle(color = DsColors.T3))) })
        }
        val empty = if (state.logs.isNotEmpty()) "Nothing matches \u201c${state.logFilter.trim()}\u201d." else "Waiting for log lines…"
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().padding(start = pad, end = pad, bottom = pad)) {
            val w = maxWidth
            if (state.wrap) DsOutputBox(lines, Modifier.fillMaxSize(), maxHeight = null, follow = state.follow, empty = empty)
            else Box(Modifier.fillMaxSize().horizontalScroll(rememberScrollState())) {
                DsOutputBox(lines, Modifier.widthIn(min = w).fillMaxSize(), maxHeight = null, follow = state.follow, empty = empty)
            }
        }
    }
}

// ─── Stats ───

@Composable
private fun StatsTab(c: Container, state: ContainerState) {
    if (!c.running) { DsEmpty("Not running", icon = "bar-chart", body = "The container is not running, so there is nothing to measure."); return }
    val s = state.stats
    val last = s.lastOrNull()
    val st = state.latest
    if (last == null || st == null) { DsLoading(); return }
    DsPage {
        ChartCard("CPU", Fmt.pct(last.cpu), "of one core · ${st.cpus} available", listOf(s.map { (it.cpu ?: 0.0).toFloat() }), max = 100f)
        ChartCard(
            "Memory", Fmt.bytes(last.mem), "of ${Fmt.bytes(st.memoryLimit)} (${Fmt.pct(if (st.memoryLimit > 0) st.memory * 100.0 / st.memoryLimit else null)})",
            listOf(s.map { it.mem.toFloat() }), max = null,
            meter = if (st.memoryLimit > 0) (st.memory.toFloat() / st.memoryLimit).coerceIn(0f, 1f) else null,
        )
        ChartCard(
            "Network", Fmt.rate(last.rx), "in", listOf(s.map { it.rx.toFloat() }, s.map { it.tx.toFloat() }), max = null,
            legend = legend("in", "${Fmt.rate(last.rx)} · ${Fmt.bytes(st.netRx)} total", "out", "${Fmt.rate(last.tx)} · ${Fmt.bytes(st.netTx)} total"),
        )
        ChartCard(
            "Disk", Fmt.rate(last.read), "read", listOf(s.map { it.read.toFloat() }, s.map { it.write.toFloat() }), max = null,
            legend = legend("read", "${Fmt.bytes(st.blkRead)} total", "write", "${Fmt.bytes(st.blkWrite)} total"),
        )
        Text(statsFoot(st.pids, s.size), style = DsType.Meta)
    }
}

/**
 * "3 processes · a sample every 2 seconds, the last minute": the span the samples cover, in seconds under a minute and
 * "the last minute", not "the last 1 minutes" (F74, 19; the web's plural words).
 */
internal fun statsFoot(pids: Int, samples: Int): AnnotatedString {
    val secs = samples * 2
    val mins = secs / 60
    val pw = if (pids == 1) " process" else " processes"
    val lead = " · a sample every 2 seconds, the last "
    return when {
        secs < 60 -> dsFigures("", "$pids", pw + lead, "$secs", if (secs == 1) " second" else " seconds")
        mins == 1 -> dsFigures("", "$pids", pw + lead + "minute")
        else -> dsFigures("", "$pids", pw + lead, "$mins", " minutes")
    }
}

/** The two lines of a chart named, each in its line's colour. */
private fun legend(a: String, av: String, b: String, bv: String): AnnotatedString = buildAnnotatedString {
    withStyle(SpanStyle(color = SERIES[0])) { append(a) }; append(" $av    ")
    withStyle(SpanStyle(color = SERIES[1])) { append(b) }; append(" $bv")
}

/** A chart's lines: the first --t2, the second the accent. */
/** A chart's lines: the first in --t2, the second in the second series colour (UAT 7c, Docker Stats). */
private val SERIES = listOf(DsColors.T2, DsColors.Series2)

@Composable
private fun ChartCard(title: String, value: String, sub: String, series: List<List<Float>>, max: Float?, legend: AnnotatedString? = null, meter: Float? = null) {
    DsListCard(null) {
        Column(Modifier.fillMaxWidth().padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text(title, style = DsType.Label, modifier = Modifier.weight(1f))
                Text(value, style = DsType.Label.merge(DsType.Figures).copy(fontFamily = DsType.Mono))
                Text(sub, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = ChartSubMaxW))
            }
            if (meter != null) DsMeterLine(value = meter, label = "$title $value $sub")
            AreaChart(series.mapIndexed { i, v -> v to SERIES[i % SERIES.size] }, max, Modifier.fillMaxWidth().height(ChartH))
            if (legend != null) Text(legend, style = DsType.Meta)
        }
    }
}

/** A sparkline of each series: a 1.5 line in its colour, no fill, over a hairline base. Drawn once for its values. */
@Composable
fun AreaChart(series: List<Pair<List<Float>, Color>>, max: Float?, modifier: Modifier = Modifier) {
    val top = max ?: ((series.flatMap { it.first }.maxOrNull() ?: 0f) * 1.25f).coerceAtLeast(1f)
    Canvas(modifier) {
        drawLine(DsColors.Line, Offset(0f, size.height), Offset(size.width, size.height), DsDimens.Hairline.toPx())
        for ((values, color) in series) {
            if (values.size < 2) continue
            val step = size.width / (values.size - 1)
            val line = Path()
            values.forEachIndexed { i, v -> val y = size.height - (v / top).coerceIn(0f, 1f) * size.height; if (i == 0) line.moveTo(0f, y) else line.lineTo(i * step, y) }
            drawPath(line, color, style = Stroke(DsDimens.Drawn.toPx()))
        }
    }
}

// ─── Shell ───

@Composable
private fun ShellTab(c: Container, shell: ShellView, events: ContainerEvents) {
    if (!c.running) { DsEmpty("Not running", icon = "terminal", body = "Start the container to open a shell in it."); return }
    ShellPane("A shell inside ${c.name} (bash when the image has it, else sh)", shell, events.onShellInput, events.onShellRestart)
}

/** The keys a phone keyboard does not have, as the bytes they send. */
private val SHELL_KEYS = listOf(
    listOf(DsKey("Esc", "\u001b", "Escape"), DsKey("Tab", "\t")),
    listOf(DsKey("Ctrl C", "\u0003"), DsKey("Ctrl D", "\u0004")),
    listOf(DsKey("", "\u001b[D", "Left", arrow = 270f), DsKey("", "\u001b[A", "Up", arrow = 0f), DsKey("", "\u001b[B", "Down", arrow = 180f), DsKey("", "\u001b[C", "Right", arrow = 90f)),
)

/**
 * A line-mode terminal: the output folded through [Ansi], a row of the keys a phone keyboard does not have, and a
 * line to type into. Used by a container's shell and a worker's terminal.
 */
@Composable
fun ShellPane(caption: String, shell: ShellView, onInput: (String) -> Unit, onRestart: () -> Unit, modifier: Modifier = Modifier, opening: String = "Opening a shell…") = DsTheme {
    var line by remember { mutableStateOf("") }
    val send = { onInput(line + "\r"); line = "" }
    Column(modifier.fillMaxSize().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S2, top = DsDimens.S1, bottom = DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
            Text(caption, style = DsType.Desc, modifier = Modifier.weight(1f))
            DsButton("New shell", onRestart, variant = DsButtonVariant.Ghost, small = true, icon = "refresh")
        }
        val list = rememberLazyListState()
        LaunchedEffect(shell.lines.size) { if (shell.lines.isNotEmpty()) list.scrollToItem(shell.lines.size - 1) }
        SelectionContainer(Modifier.weight(1f).fillMaxWidth()) {
            LazyColumn(Modifier.fillMaxSize().background(DsColors.Bg0), state = list, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = DsDimens.S3, vertical = DsDimens.S2)) {
                items(shell.lines) { l -> Text(Ansi.render(l, DsColors.T1), style = DsPageDimens.OutText) }
                shell.ended?.let { e -> item { Text(e, style = DsType.Meta.copy(color = DsColors.Warn), modifier = Modifier.padding(top = DsDimens.S2)) } }
                if (!shell.open && shell.ended == null && shell.lines.isEmpty()) item { Text(opening, style = DsType.Meta) }
            }
        }
        if (shell.ended != null) Row(Modifier.padding(DsDimens.S2)) { DsButton("Open again", onRestart, variant = DsButtonVariant.Primary, small = true, icon = "terminal") }
        DsKeyTray(onInput, groups = SHELL_KEYS)
        Row(
            Modifier.fillMaxWidth().background(DsColors.Bg1).padding(start = DsDimens.S2, end = DsDimens.S1, bottom = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            DsTextField(
                line, { line = it }, Modifier.weight(1f), placeholder = "Type a command", enabled = shell.open,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send), keyboardActions = KeyboardActions(onSend = { send() }),
            )
            DsIconButton("send", "Send", { send() }, enabled = shell.open)
        }
    }
}

// ─── Inspect ───

@Composable
private fun InspectTab(d: ContainerDetail, events: ContainerEvents) {
    val text = remember(d.inspect) { d.inspect?.let { pretty.encodeToString(JsonObject.serializer(), it) } ?: "{}" }
    val phone = dsPhone()
    val pad = if (phone) DsDimens.S3 else DsDimens.S4
    Column(Modifier.fillMaxSize().padding(start = pad, end = pad, bottom = pad), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("docker inspect, as it answered", style = DsType.Desc, modifier = Modifier.weight(1f))
            DsButton("Copy JSON", events.onCopyJson, small = true, icon = "copy")
        }
        DsOutputBox(text, Modifier.weight(1f), maxHeight = null, follow = false, copy = false)
    }
}

// ─── Its own sizes ───

private val ChartSubMaxW = 220.dp
/** A chart of the Stats tab. */
private val ChartH = 56.dp
