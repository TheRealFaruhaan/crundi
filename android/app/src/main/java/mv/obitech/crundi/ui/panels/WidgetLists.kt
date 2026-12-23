package mv.obitech.crundi.ui.panels

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.staticCompositionLocalOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.Loader

/**
 * The widget lists of the projects on screen, one per project: one GET and one event subscription however many
 * frames read it (the tab, the dock, every inline card, every widget pane's "…"), and every reader sees the same
 * list at once. A project's list follows its events while something on screen reads it, and stops when nothing
 * does (its last list is kept, so it shows at once when asked for again).
 */
class WidgetListStore(private val api: CrundiClient?, private val scope: CoroutineScope) {
    inner class Entry(val project: String) {
        val state: MutableState<Load<List<Widget>>> = mutableStateOf(Load.Loading)
        internal var users = 0
        // A list given whole ([seed]): it is not fetched or followed.
        internal var fixed = false
        private var job: Job? = null
        // Asks to fetch, folded together: a burst of events is one GET, and two never run at once.
        private val asks = Channel<Unit>(Channel.CONFLATED)

        fun reload() { asks.trySend(Unit) }

        internal fun start() {
            if (fixed) return
            job = scope.launch {
                // The events on their own: a stream that fails never takes the list's fetching with it.
                launch {
                    try {
                        api?.events?.changes("widget")?.collect { ev ->
                            val p = ev.project
                            if (p != null && p != "_global" && p != panelKey(project)) return@collect
                            if (ev.data.str("kind") !in QUIET_KINDS) reload()
                        }
                    } catch (e: kotlinx.coroutines.CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        // No live updates; the list still loads and reloads when asked.
                    }
                }
                reload()
                for (x in asks) fetch()
            }
        }

        internal fun stop() { job?.cancel(); job = null }

        private suspend fun fetch() {
            state.value = try { Load.Ready(api?.widgets?.list(project) ?: emptyList()) } catch (e: ApiException) {
                if (state.value is Load.Ready) state.value else Load.Failed(errorOrUnsupported(e))
            }
        }
    }

    private val entries = HashMap<String, Entry>()

    fun entry(project: String): Entry = entries.getOrPut(project) { Entry(project) }

    /** The [project]'s list known already (a preview, a screenshot): shown as it is, never fetched. */
    fun seed(project: String, list: List<Widget>): WidgetListStore = apply {
        entry(project).apply { fixed = true; state.value = Load.Ready(list) }
    }

    internal fun acquire(e: Entry) { if (e.users++ == 0) e.start() }
    internal fun release(e: Entry) { if (--e.users == 0) e.stop() }

    companion object {
        /** Events that change a widget's values, not the list: they fetch nothing here. */
        val QUIET_KINDS = setOf("data", "store", "render")
    }
}

/** The app's one WidgetListStore (CrundiApp provides it); a screen drawn alone makes its own. */
val LocalWidgetLists = staticCompositionLocalOf<WidgetListStore?> { null }

/** The project's widgets, shared by every reader on screen (see WidgetListStore). */
@Composable
fun rememberPanelList(project: String): Loader<List<Widget>> {
    val api = LocalAppServices.current.api
    val scope = rememberCoroutineScope()
    val store = LocalWidgetLists.current ?: remember(api) { WidgetListStore(api, scope) }
    val entry = remember(store, project) { store.entry(project) }
    DisposableEffect(store, entry) {
        store.acquire(entry)
        onDispose { store.release(entry) }
    }
    return remember(entry) { Loader(entry.state) { entry.reload() } }
}
