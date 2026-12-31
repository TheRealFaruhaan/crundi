package mv.obitech.crundi.ui.workspace.git

import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import mv.obitech.crundi.ui.ds.DsFailed
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.Dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskAlt
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.ask
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.workspace.WorkspaceRoutes
import mv.obitech.crundi.ui.workspace.files.FilesOpen
import mv.obitech.crundi.ui.workspace.rememberToast

/*
 * The Git tab (build spec 7b, 7.1; drawn as mockups/git-redesign.html, the visual spec). One tab for every
 * repository of the project, in three forms chosen by its own box: wide (900 and over: the list beside the diff,
 * the graph beside a commit's details), a workbench panel and the phone (one screen at a time; a diff, a commit or a
 * conflicted file opens over the tab, inside the panel, and Back closes the innermost first).
 *
 * The state is GitTabStore's: one quiet question every 8 s only while the tab is on screen (repeatOnLifecycle),
 * and nothing is written when nothing changed, so a still tab draws nothing.
 */

/**
 * A worktree's Merge back (next-4.md E): the project's Git tab opens on the compare of its branch ([from]) with the
 * worktree's ([to]), where Merge is. Asked from the project sheet, taken by the Git tab of that project.
 */
object GitCompareOpen {
    private val want = kotlinx.coroutines.flow.MutableStateFlow<Triple<String, String, String>?>(null)
    val wanted: kotlinx.coroutines.flow.StateFlow<Triple<String, String, String>?> get() = want
    fun open(project: String, from: String, to: String) { if (project.isNotEmpty() && from.isNotEmpty() && to.isNotEmpty()) want.value = Triple(project, from, to) }
    /** The compare asked for in [project], taken (the next call gives null). */
    fun take(project: String?): Pair<String, String>? {
        val w = want.value ?: return null
        if (w.first != project) return null
        return if (want.compareAndSet(w, null)) w.second to w.third else null
    }
}

/** The Git tab with live data. */
@Composable
fun GitRoute() {
    val services = LocalAppServices.current
    val api = services.api
    val nav = LocalNavigator.current
    val toast = rememberToast()
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val shell by services.shell.state.collectAsStateWithLifecycle()
    val live by api.events.state.collectAsStateWithLifecycle(initialValue = null)
    // The folder on show: an open worktree's own Git (next-4.md E).
    val project = shell.currentFolder
    val collaborator = live?.role == "collaborator"
    if (project == null) { GitNoProject(); return }
    val ctx = LocalContext.current
    val wb = mv.obitech.crundi.ui.workbench.LocalWorkbench.current
    val inPane = mv.obitech.crundi.ui.workbench.LocalPane.current != null
    val caps = shell.capabilities
    val store = remember(api, project, collaborator, caps) {
        GitStoreKeep.get(listOf(api, project, collaborator, caps)) { kept ->
            GitTabStore(api.git, project, kept, caps, SharedGitPrefs(ctx.applicationContext), collaborator, events = api.events.changes("git", "git-op"))
        }
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(store, lifecycle) { lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { store.watch() } }
    LaunchedEffect(store) { store.said.collect { toast(it) } }
    LaunchedEffect(store) { GitCompareOpen.wanted.collect { GitCompareOpen.take(project)?.let { (from, to) -> store.openCompare(store.state.value.selected, from, to) } } }
    val state by store.state.collectAsStateWithLifecycle()
    val ui = remember(store) {
        StoreGitUi(store, object : GitOutside {
            override fun launch(block: suspend () -> Unit) { scope.launch { block() } }
            override fun copy(text: String, what: String) { clipboard.setText(AnnotatedString(text)); toast("Copied the ${what.lowercase()}") }
            override fun openFile(path: String) = nav.to(WorkspaceRoutes.file(path))
            override fun showInFiles(dir: String) { FilesOpen.open(project, dir); nav.area(Area.Files) }
            override fun openTerminal() {
                // A Terminal panel in the workbench: added there, and the workbench shown when the tab is not one of its panels.
                if (wb == null) { nav.area(Area.Workbench); return }
                wb.addPanel(mv.obitech.crundi.ui.workbench.PaneKind.Terminal)
                if (!inPane) nav.area(Area.Workbench)
            }
        })
    }
    // A file's history or blame asked for from outside the tab (Files' row menu): taken once the repositories are read.
    val wanted by GitOpen.wanted.collectAsStateWithLifecycle()
    LaunchedEffect(wanted, state.loaded) {
        if (!state.loaded) return@LaunchedEffect
        GitOpen.take(project)?.let { (path, view) -> if (!store.openPath(path, view)) toast("That file is not in a repository of this project") }
    }
    // System Back closes the innermost screen of the tab first.
    BackHandler(enabled = state.pages.isNotEmpty()) { ui.back() }
    GitTab(state, ui)
}

/** The tab, drawn from its state alone (the pictures draw it with a no-op [ui]). */
@Composable
fun GitTab(
    state: GitTabState, ui: GitUi, modifier: Modifier = Modifier, where: ((GitForm) -> GitWhere) = { GitWhere(it) }, geometry: GitGraphGeometry = GitGraphGeometry.Default,
    /** Pictures: as with a mouse (row actions quiet until hovered). Live, the tab follows the last pointer it saw. */
    mouse: Boolean? = null,
) {
    val phoneScreen = LocalConfiguration.current.screenWidthDp <= DsDimens.PhoneMaxWidth.value
    val seen = remember { androidx.compose.runtime.mutableStateOf(false) }
    androidx.compose.runtime.CompositionLocalProvider(LocalGitMouse provides (mouse ?: seen.value)) {
    BoxWithConstraints(modifier.fillMaxSize().background(DsColors.Bg0).imePadding().gitPointerKind(seen)) {
        val form = when { phoneScreen -> GitForm.Phone; maxWidth >= DsGitDimens.WideMin -> GitForm.Wide; else -> GitForm.Panel }
        val w = where(form)
        val repo = state.repo
        when {
            state.project == null -> GitNoProject()
            !state.loaded -> DsLoading()
            state.notARepo || (repo == null && state.error?.contains("not a git repository", true) == true) -> GitNotARepo(ui)
            // A failed load: the red alert with why and Retry, as every tab's (F59).
            repo == null -> DsFailed(dsCouldNotLoad("the repository", state.error ?: "the server did not say why"), ui::refresh)
            else -> GitBody(state, repo, ui, w, maxWidth, geometry)
        }
        state.ask?.let { a ->
            DsAsk(
                a.preview.ask(a.stale), onOk = ui::confirm, onCancel = ui::dismissAsk, busy = a.busy, phone = w.phone,
                icon = if (a.preview.danger) askIcon(a.act) else null,
                alt = if (a.inWay) DsAskAlt("Discard them…", danger = true) else null, onAlt = ui::askAlt,
                extra = a.option?.let { o -> { mv.obitech.crundi.ui.ds.DsCheckbox(o.on, ui::askOption, label = o.label, enabled = !a.busy) } },
            )
        }
        GitFormHost(state, ui, w)
    }
    }
}

/** The verb's icon on a button that loses something (the mockup's questions, the web's askIcon). */
private fun askIcon(act: String): String? = when {
    act.endsWith("delete") || act == "stash-drop" -> "trash"
    act == "reset" || act == "discard" -> "rotate-ccw"
    act == "push" -> "arrow-up"
    else -> null
}

/** Whether the tab is used with a mouse: the last pointer it saw. Written only when that changes, so hovering redraws nothing. */
val LocalGitMouse = androidx.compose.runtime.compositionLocalOf { false }

private fun Modifier.gitPointerKind(seen: androidx.compose.runtime.MutableState<Boolean>) = pointerInput(Unit) {
    awaitPointerEventScope {
        while (true) {
            val e = awaitPointerEvent(androidx.compose.ui.input.pointer.PointerEventPass.Initial)
            val t = e.changes.firstOrNull()?.type ?: continue
            val mouse = t == androidx.compose.ui.input.pointer.PointerType.Mouse
            if (seen.value != mouse) seen.value = mouse
        }
    }
}

@Composable
private fun GitBody(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere, width: Dp, geometry: GitGraphGeometry) {
    LaunchedEffect(repo.repo) { ui.restoreDraft(repo.repo) }
    val page = state.page
    // One screen at a time: a page fills the tab, with its own bar and Back.
    // What runs and what failed show over it too (F57): a stale line stage or a stash's Pop says so, and Cancel is there.
    if (!w.wide && page != null) {
        Column(Modifier.fillMaxSize()) {
            GitPageBands(state, state.repos.firstOrNull { it.repo == page.repo } ?: repo, ui, w)
            Box(Modifier.weight(1f).fillMaxWidth()) { GitPageView(state, page, ui, w, width, geometry) }
        }
        return
    }
    val across = state.widePage
    val many = state.repos.size > 1
    // Wide, the first staged file (else the first change) opens by itself, once for each repository shown (F96, the web's).
    val opened = remember { mutableSetOf<String>() }
    val info = state.views[repo.repo]?.info
    LaunchedEffect(w.wide, repo.repo, info != null, state.view) {
        if (!w.wide || info == null || state.view != "changes" || state.pages.isNotEmpty() || repo.repo in opened) return@LaunchedEffect
        val f = info.staged.firstOrNull() ?: info.changes.firstOrNull() ?: return@LaunchedEffect
        opened += repo.repo
        ui.openDiff(repo.repo, f.file, if (f.staged) "index" else "work", f.from)
    }
    Column(Modifier.fillMaxSize()) {
        if (state.collaborator) GitCollabHead(state, repo, ui, w) else GitHead(state, repo, ui, w)
        // The phone's and a panel's switch sits over the bands, as the mockup; wide it is in the head.
        if (!w.wide) GitViewSwitch(state, repo, ui, Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2))
        GitBands(state, repo, ui, w)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                // Compare, a file's history or blame: across the tab under the head, with what opens over it beside its list.
                w.wide && across != null -> GitPageView(state, across, ui, w, width, geometry)
                state.view == "graph" && w.wide && page != null -> GitSplit(width, DsGitDimens.GraphShare, DsGitDimens.GraphMin, DsGitDimens.GraphMax,
                    left = { GitGraphScreen(state, repo, ui, w, geometry) }, right = { GitPageView(state, page, ui, w, it, geometry) })
                state.view == "graph" -> GitGraphScreen(state, repo, ui, w, geometry)
                w.wide -> GitSplit(width, DsGitDimens.ListShare, DsGitDimens.ListMin, DsGitDimens.ListMax,
                    left = { if (many) GitRepoList(state, ui, w) else GitChanges(state, repo, ui, w) },
                    right = { r -> if (page != null) GitPageView(state, page, ui, w, r, geometry) else GitPickAFile(state, repo) })
                else -> GitChanges(state, repo, ui, w)
            }
        }
    }
}

/** The wide form's two sides: the list at [share] of the width (within [min] and [max]), a hairline, the rest. */
@Composable
internal fun GitSplit(width: Dp, share: Float, min: Dp, max: Dp, left: @Composable () -> Unit, right: @Composable (Dp) -> Unit) {
    val lw = (width * share).coerceIn(min, max)
    Row(Modifier.fillMaxSize()) {
        Box(Modifier.width(lw).fillMaxHeight()) { left() }
        Box(Modifier.width(DsDimens.Hairline).fillMaxHeight().background(DsColors.Line))
        Box(Modifier.weight(1f).fillMaxHeight()) { right(width - lw - DsDimens.Hairline) }
    }
}

/** Changes / Graph (a collaborator's: Changes / History), with the changed files' count. */
@Composable
internal fun GitViewSwitch(state: GitTabState, repo: GitRepo, ui: GitUi, modifier: Modifier = Modifier) {
    val n = state.views[repo.repo]?.info?.files?.map { it.file }?.distinct()?.size ?: repo.counts.files
    DsSegmented(
        listOf("Changes", if (state.collaborator || !state.graphs) "History" else "Graph"),
        if (state.view == "graph") 1 else 0, { ui.setView(if (it == 1) "graph" else "changes") }, modifier,
        counts = listOf(n.takeIf { it > 0 }?.toString(), null), fill = true,
    )
}

/** Nothing chosen beside the list yet. */
@Composable
private fun GitPickAFile(state: GitTabState, repo: GitRepo) {
    val clean = (state.views[repo.repo]?.info?.files?.isEmpty() ?: (repo.counts.files == 0)) && state.repos.size == 1
    DsEmpty(if (clean) "No changes" else "Choose a file to see its changes", icon = if (clean) "check" else "git-compare",
        body = if (clean) gitCleanWords(repo) else null)
}

/** G17: no project. */
@Composable
fun GitNoProject() = DsEmpty("No project", icon = "git-branch", body = "Choose a project to see its repositories.")

/** G17: the project's folder is not a repository and holds none (the mockup's norepo): Open a terminal, Look again. */
@Composable
internal fun GitNotARepo(ui: GitUi) = DsEmpty(
    "This folder is not a git repository", icon = "git-branch",
    body = "Run git init in a terminal to start one here. Repositories in its sub-folders show up by themselves.",
    actions = {
        mv.obitech.crundi.ui.ds.DsButton("Open a terminal", ui::openTerminal, icon = "terminal")
        mv.obitech.crundi.ui.ds.DsButton("Look again", ui::refresh, variant = mv.obitech.crundi.ui.ds.DsButtonVariant.Ghost, icon = "refresh")
    },
)

/**
 * The last Git tab's state, kept while another route is shown (A18): after Open the file and Back, the diff, the graph's
 * place and its search are still there. It asks nothing meanwhile: its quiet question runs only while the tab is on
 * screen (watch). Another project, role or server makes a new one, and the old one's work is cancelled.
 */
internal object GitStoreKeep {
    private var key: Any? = null
    private var kept: GitTabStore? = null
    private var scope: kotlinx.coroutines.CoroutineScope? = null

    fun get(key: Any, make: (kotlinx.coroutines.CoroutineScope) -> GitTabStore): GitTabStore {
        if (this.key == key) kept?.let { return it }
        scope?.let { it.coroutineContext[kotlinx.coroutines.Job]?.cancel() }
        val s = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.Main.immediate)
        return make(s).also { this.key = key; kept = it; scope = s }
    }
}
