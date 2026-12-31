package mv.obitech.crundi.ui.planning

import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.theme.DsDimens

import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.launch
import androidx.lifecycle.repeatOnLifecycle
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ServerEvent
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** What a planning screen has to show: still loading, failed (words fit to show), or the data. */
sealed interface Load<out T> {
    data object Loading : Load<Nothing>
    data class Failed(val message: String) : Load<Nothing>
    data class Ready<T>(val value: T) : Load<T>

    val valueOrNull: T? get() = (this as? Ready<T>)?.value
}

/**
 * Data from the server for one screen, fetched once and again on each live
 * "fetch again" signal ([events]) that [accept] lets through, as the desktop
 * does. A refetch keeps showing the old data until the new arrives.
 */
class Loader<T>(
    private val scope: CoroutineScope,
    private val fetch: suspend () -> T,
    /** Whether a fresh answer draws the same as what is shown (a run's clock fields left out): then it is not put in. */
    private val same: ((T, T) -> Boolean)? = null,
) {
    var load: Load<T> by mutableStateOf(Load.Loading)
        private set

    /**
     * Fetch again now. Failures only replace the screen when there is nothing yet to show. An answer equal to
     * what is shown changes nothing: the state compares structurally (Load.Ready and the models are data
     * classes), so an idle screen is not drawn again by a refetch.
     */
    fun refresh() {
        scope.launch {
            try {
                val v = fetch()
                val now = (load as? Load.Ready<T>)?.value
                if (now == null || same == null || !same(now, v)) load = Load.Ready(v)
            } catch (e: ApiException) {
                if (load !is Load.Ready) load = Load.Failed(errorText(e))
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                if (load !is Load.Ready) load = Load.Failed(errorText(e))
            }
        }
    }

    /** Change what is shown at once (an optimistic edit); the next refetch puts the server's word back. */
    fun update(f: (T) -> T) { (load as? Load.Ready<T>)?.let { load = Load.Ready(f(it.value)) } }
}

@Composable
fun <T> rememberLoader(
    vararg keys: Any?,
    events: Array<String> = emptyArray(),
    accept: (ServerEvent) -> Boolean = { true },
    same: ((T, T) -> Boolean)? = null,
    fetch: suspend () -> T,
): Loader<T> {
    val scope = rememberCoroutineScope()
    val api = LocalAppServices.current.api
    val currentFetch by rememberUpdatedState(fetch)
    val currentAccept by rememberUpdatedState(accept)
    val loader = remember(*keys) { Loader(scope, { currentFetch() }, same) }
    LaunchedEffect(loader) { loader.refresh() }
    if (events.isNotEmpty()) {
        LaunchedEffect(loader, events.joinToString()) {
            api.events.changes(*events).collect { if (currentAccept(it)) loader.refresh() }
        }
        ReadAgain(loader, api.events)
    }
    return loader
}

/**
 * Events are not sent again, so what changed while the app was away or the stream was down is lost (F223): a screen
 * that follows events reads its data again once when it comes back on screen, and once when the stream connects
 * again. Each is one read on a change, whatever the data says; nothing runs in between.
 */
@Composable
private fun ReadAgain(loader: Loader<*>, live: mv.obitech.crundi.api.LiveEvents) {
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    androidx.compose.runtime.DisposableEffect(loader, lifecycle) {
        var away = false
        val seen = androidx.lifecycle.LifecycleEventObserver { _, e ->
            if (e == androidx.lifecycle.Lifecycle.Event.ON_STOP) away = true
            else if (e == androidx.lifecycle.Lifecycle.Event.ON_START && away) { away = false; loader.refresh() }
        }
        lifecycle.addObserver(seen)
        onDispose { lifecycle.removeObserver(seen) }
    }
    LaunchedEffect(loader, live) {
        // The connection the screen opened on, or its first, is the one its first read goes with.
        var up = live.status.value == mv.obitech.crundi.api.LiveStatus.Connected
        var seen = live.connects.value
        live.connects.collect { n -> if (n != seen) { seen = n; if (up) loader.refresh() else up = true } }
    }
}

/**
 * The one safety refetch of a live screen (D6): every [everyMs] while the screen is shown (lifecycle STARTED) and
 * [live] holds; events do the rest. Nothing runs while the screen is away or the run is not live (paused, crashed,
 * ended). Its loader should compare without the clock fields ([sameRun]), so a still run draws nothing new.
 */
@Composable
fun SafetyRefetch(loader: Loader<*>, live: Boolean, everyMs: Long = 60_000L) {
    if (!live) return
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(loader, lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) { while (true) { kotlinx.coroutines.delay(everyMs); loader.refresh() } }
    }
}

/** The statuses whose run is at work, the ones a safety refetch is for (not paused, crashed or ended). */
val LIVE_RUN = setOf("starting", "running", "waiting", "finishing")

/** A run with its clock fields left out (the web's CLOCK_FIELDS: timeLeftMs, elapsedMs, usedMinutes, now). */
private fun stillRun(r: mv.obitech.crundi.api.model.FactoryRun) = r.copy(
    timeLeftMs = null, updatedAt = null, caps = r.caps?.copy(usedMinutes = 0),
    view = r.view?.copy(figures = r.view.figures.copy(elapsedMs = 0)),
)

/** Two answers for a run that draw the same: equal but for the clock, which the screen runs itself from `since`. */
fun sameRun(a: mv.obitech.crundi.api.model.FactoryRun, b: mv.obitech.crundi.api.model.FactoryRun): Boolean =
    a.view?.figures?.since != null && a.view.figures.since == b.view?.figures?.since && stillRun(a) == stillRun(b)

/**
 * Runs the screen's actions against the server and keeps the last failure
 * to show ([message]), so no action fails silently.
 */
class Actions(private val scope: CoroutineScope, private val after: () -> Unit) {
    var message: String? by mutableStateOf(null)
    var busy: Boolean by mutableStateOf(false)
        private set

    fun run(refresh: Boolean = true, block: suspend () -> Unit) {
        scope.launch {
            busy = true
            try { block(); message = null } catch (e: ApiException) { message = errorText(e) } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                message = errorText(e)
            } finally {
                busy = false
                if (refresh) after()
            }
        }
    }
}

@Composable
fun rememberActions(after: () -> Unit = {}): Actions {
    val scope = rememberCoroutineScope()
    val a by rememberUpdatedState(after)
    return remember { Actions(scope) { a() } }
}

/** The current project's alias, live (null when none is picked). */
@Composable
fun currentProject(): String? {
    val shell = LocalAppServices.current.shell
    val data by shell.state.collectAsStateWithLifecycle()
    return data.currentProject
}

/**
 * The folder on show, live: the open worktree's alias, else the current project's (next-4.md E). Files, Git,
 * Terminals, Services and the workbench read this; the project's own areas read [currentProject].
 */
@Composable
fun currentFolder(): String? {
    val shell = LocalAppServices.current.shell
    val data by shell.state.collectAsStateWithLifecycle()
    return data.currentFolder
}

/** An area that shows one project's things: asks for a project when none is picked. */
@Composable
fun WithProject(area: Area, content: @Composable (String) -> Unit) {
    val p = currentProject()
    if (p == null) DsEmpty("Pick a project", icon = area.icon, body = "${area.label} belongs to a project. Choose one from the menu at the top left.")
    else content(p)
}

private val ZONE: ZoneId get() = ZoneId.systemDefault()

fun parseInstant(iso: String?): Instant? = iso?.takeIf { it.isNotBlank() }?.let { runCatching { Instant.parse(it) }.getOrNull() }

/**
 * A time the way the desktop words it in lists: "just now", "5m ago",
 * "3h ago", "yesterday", then the date. [now] is for tests.
 */
fun ago(ms: Long, now: Long = System.currentTimeMillis()): String {
    if (ms <= 0) return ""
    return mv.obitech.crundi.ui.ds.DsAgo.PLANNING.words(ms, now) { DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH).withZone(ZONE).format(Instant.ofEpochMilli(it)) }
}

fun ago(iso: String?, now: Long = System.currentTimeMillis()): String = parseInstant(iso)?.let { ago(it.toEpochMilli(), now) } ?: ""

/** "21 Oct, 08:30" in the phone's zone. */
fun shortDateTime(ms: Long): String = if (ms <= 0) "" else DateTimeFormatter.ofPattern("d MMM, HH:mm", Locale.ENGLISH).withZone(ZONE).format(Instant.ofEpochMilli(ms))

/** A failure from the last action, over the bottom of the screen (the design system's alert line); the cross, or a swipe, closes it. */
@Composable
fun BoxScope.ActionError(actions: Actions) {
    val m = actions.message ?: return
    DsAlertLine(m, onDismiss = { actions.message = null }, modifier = Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(DsDimens.S3).fillMaxWidth())
}

/** For a flow that may not exist in tests. */
internal fun <T> Flow<T>?.orEmpty(): Flow<T> = this ?: emptyFlow()

internal fun <T> MutableState<T>.set(v: T) { value = v }
