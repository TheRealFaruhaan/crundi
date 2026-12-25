package mv.obitech.crundi.ui.workspace.files

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.nav.DeepLinks
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.FullScreen
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workspace.WorkspaceRoutes
import mv.obitech.crundi.ui.workspace.git.GitOpen
import mv.obitech.crundi.ui.workspace.rememberFilePicker

/**
 * "Open the folder" from somewhere else (after a pull from a PC, PcPull.kt): the Files screen of [open]'s project
 * starts at that folder, once. The folder may lie outside the project (a review branch's worktree): the server lists
 * any folder for the owner.
 */
object FilesOpen {
    private val want = MutableStateFlow<Pair<String, String>?>(null)
    val wanted: StateFlow<Pair<String, String>?> get() = want
    fun open(project: String, dir: String) { if (project.isNotEmpty() && dir.isNotEmpty()) want.value = project to dir }
    /** The folder asked for in [project], taken (the next call gives null). */
    fun take(project: String?): String? {
        val w = want.value ?: return null
        if (w.first != project) return null
        return if (want.compareAndSet(w, null)) w.second else null
    }
}

/**
 * The Files tab of each project of each server, kept while the app runs: unsaved text and uploads outlive the screen, and
 * a look at another server.
 */
internal object FilesStores {
    private class Made(val store: FilesStore, val scope: CoroutineScope)
    private val made = HashMap<Pair<String, String?>, Made>()
    /** Who is signed in to each server, as the stores of that server were made for. */
    private val who = HashMap<String, String>()
    fun of(ctx: android.content.Context, client: CrundiClient, project: String?, person: String = ""): FilesStore {
        val server = client.transport.baseUrl
        // Someone else signed in to this server (F211): the last person's open files and unsaved text go with them.
        if (person.isNotEmpty()) who.put(server, person)?.let { was -> if (was != person) forget(server) }
        val s = made.getOrPut(server to project) {
            val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
            Made(FilesStore(ServerFiles(ctx, client, project.orEmpty()), scope, project), scope)
        }.store
        // The same server, paired again: it is asked with the new sign-in.
        (s.port as? ServerFiles)?.let { if (it.api !== client) it.api = client }
        return s
    }

    private fun forget(server: String) {
        for (k in made.keys.filter { it.first == server }) made.remove(k)?.scope?.cancel()
    }
}

/**
 * The store of [of] (the project the app is in, unless a chat of another one names the file), told what its server and
 * its person can do. [onGit]: a file is leaving for the Git tab.
 */
@Composable
private fun rememberFiles(of: String? = null, onGit: () -> Unit = {}): FilesStore {
    val services = LocalAppServices.current
    val shell by services.shell.state.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    val project = of?.ifEmpty { null } ?: shell.currentProject
    val store = remember(services.api, project, shell.username) { FilesStores.of(ctx, services.api, project, shell.username) }
    val nav = LocalNavigator.current
    val host = LocalHost.current
    val leaving by rememberUpdatedState(onGit)
    DisposableEffect(project, nav, host) {
        val off = FilesGit.into { path, view ->
            // A bubble has no Git tab: the app's own is opened, by the link the compact chat page has for it.
            if (host.isBubble) host.openInMain(DeepLinks.git(project.orEmpty(), path, view))
            else { GitOpen.open(project.orEmpty(), path, view); leaving(); nav.area(Area.Git) }
        }
        onDispose { off() }
    }
    val rename = "files-rename" in shell.capabilities
    val guarded = "files-guard" in shell.capabilities
    val events = services.api.events
    val confined by remember(events) { events.state.map { it?.role == "collaborator" }.distinctUntilChanged() }.collectAsStateWithLifecycle(events.lastState?.role == "collaborator")
    // Someone who works in their own copy has no history and no blame, here as in the Git tab.
    val git = "git-graph" in shell.capabilities && !confined
    LaunchedEffect(store, rename, guarded, git, confined) {
        store.canRename = rename; store.guarded = guarded; store.gitOn = git; store.confined = confined
        store.loadRepos()
    }
    return store
}

/** The Files tab with live data: a screen of its own, or a pane of the workbench. */
@Composable
fun FilesRoute() {
    val store = rememberFiles()
    val nav = LocalNavigator.current
    val inPane = LocalPane.current != null
    val phone = dsPhone()
    var into by remember { mutableStateOf("") }
    val pick = rememberFilePicker { files -> store.upload(files, into) }
    // On the phone's own Files tab a file is a screen of its own, without the shell's bars; in a pane it opens in the
    // pane, and the workbench stays as it is.
    DisposableEffect(store, inPane, phone) {
        store.pickFiles = { dir -> into = dir; pick() }
        val open: ((String) -> Unit)? = if (inPane || !phone) null else { path -> store.showing = false; nav.to(WorkspaceRoutes.file(path)) }
        store.openRoute = open
        onDispose { if (store.openRoute === open) store.openRoute = null }
    }
    // Asked to open at a folder; else the folder as it is on disk now, each time the tab is come back to.
    val wanted by FilesOpen.wanted.collectAsState()
    LaunchedEffect(store, wanted) { FilesOpen.take(store.project)?.let(store::go) }
    LifecycleResumeEffect(store) { store.refresh(); onPauseOrDispose { } }
    // Choosing files takes the phone's whole screen, as a file does.
    if (phone && !inPane && store.picking) DisposableEffect(Unit) {
        FullScreen.pane = PICKING
        onDispose { if (FullScreen.pane == PICKING) FullScreen.pane = null }
    }
    DsTheme { FilesTab(store, phone, inPane = inPane) }
}
private const val PICKING = "files:picking"

/** "src/a.js:12", as a chat writes it: the path and the line. */
internal fun pathAndLine(path: String): Pair<String, Int> {
    val m = Regex("^(.+?):(\\d{1,7})(?::\\d+)?$").find(path) ?: return path to 0
    return m.groupValues[1] to (m.groupValues[2].toIntOrNull() ?: 0)
}

/** One file over the whole screen: a phone's file from its list, or a file a chat named. */
@Composable
fun FileViewRoute(path: String, project: String? = null, onClose: (() -> Unit)? = null) {
    // Over a chat the file's own window goes, or it would stay in front of the Git tab.
    val store = rememberFiles(project, onGit = { onClose?.invoke() })
    val nav = LocalNavigator.current
    val phone = dsPhone()
    val (file, line) = remember(path) { pathAndLine(path) }
    // Once: closing the file and seeing that it is closed both lead here.
    val left = remember { booleanArrayOf(false) }
    val gone = { if (!left[0]) { left[0] = true; (onClose ?: { nav.back() })() } }
    // The one that is open already, with its unsaved text, or it is opened now.
    val had = remember(store, file) { store.find(file) }
    var doc by remember(store, file) { mutableStateOf(had) }
    LaunchedEffect(store, file) { if (doc == null) doc = store.openFile(file, line = line).also { store.showing = false } else if (line > 0) doc?.line = line }
    val d = doc
    // Over a chat, a file that was open in the Files tab before stays open there, its text with it.
    val leave = { if (d == null || (onClose != null && had != null)) gone() else store.close(d, gone) }
    BackHandler { leave() }
    LifecycleResumeEffect(d) { d?.let(store::recheck); onPauseOrDispose { } }
    // Closed from its own band (it is gone from the disk): the screen goes with it.
    val shut = d != null && d !in store.docs
    LaunchedEffect(shut) { if (shut) gone() }
    DsTheme {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
            if (d != null) FileScreen(store, d, phone, onBack = leave)
            FilesLayers(store, phone)
        }
    }
}

/**
 * A file over the current screen, full screen, rather than a route of its own: opening a file from a chat or a
 * workbench pane left the workbench behind (the chat closed and loaded again on the way back). [project]: the chat's own,
 * which in a bubble need not be the one the app is in.
 */
@Composable
fun FileViewDialog(path: String, project: String? = null, onClose: () -> Unit) {
    Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).safeDrawingPadding()) { FileViewRoute(path, project, onClose) }
    }
}
