package mv.obitech.crundi.ui.shell

import android.content.Intent
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.isMetaPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.api.LiveClientEffects
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.ui.chats.ApprovalsDropdownRoute
import mv.obitech.crundi.ui.chats.chatsGraph
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.inbox.inboxGraph
import mv.obitech.crundi.ui.nav.DeepLinks
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.nav.Navigator
import mv.obitech.crundi.ui.nav.Routes
import mv.obitech.crundi.ui.operations.BackupDueRoute
import mv.obitech.crundi.ui.operations.SettingsOpen
import mv.obitech.crundi.ui.operations.LocalWhatsNew
import mv.obitech.crundi.ui.operations.SecretPromptRoute
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.operations.UsageSheetRoute
import mv.obitech.crundi.ui.operations.WhatsNewOverlay
import mv.obitech.crundi.ui.operations.WhatsNewTour
import mv.obitech.crundi.ui.operations.operationsGraph
import mv.obitech.crundi.ui.panels.PanelChipsPopover
import mv.obitech.crundi.ui.planning.planningGraph
import mv.obitech.crundi.ui.workbench.LocalWorkbench
import mv.obitech.crundi.ui.workbench.LocalWorkbenchStore
import mv.obitech.crundi.ui.workbench.rememberWorkbench
import mv.obitech.crundi.ui.workbench.workbenchGraph
import mv.obitech.crundi.ui.workspace.workspaceGraph
import mv.obitech.crundi.voice.CruAsks
import mv.obitech.crundi.voice.CruForms
import mv.obitech.crundi.voice.CruShell
import mv.obitech.crundi.voice.CruUnread
import mv.obitech.crundi.voice.rememberCruBody
import mv.obitech.crundi.voice.rememberCruHost
import mv.obitech.crundi.voice.KidCardRoute
import mv.obitech.crundi.voice.PhoneActionsRoute
import mv.obitech.crundi.voice.VoiceActivity

/**
 * The main window's whole UI, as the mobile web: the shell round one NavHost
 * that opens on the Workbench. This is the only NavHost in the app (the
 * bubble shows one chat with no navigation). Each area package adds its
 * routes through its own *Graph function; nothing else registers routes.
 *
 * Back: closes a sheet of the shell first; on a tab's front page the first back
 * says "Press back again to exit" and a second within two seconds leaves.
 *
 * `openRoute`: a route to go to once (a tapped notification); `onOpened`
 * says it has been taken so it is not opened again.
 */
@Composable
fun CrundiApp(
    services: AppServices,
    host: Host,
    modifier: Modifier = Modifier,
    nav: NavHostController = rememberNavController(),
    openRoute: String? = null,
    onOpened: () -> Unit = {},
    /** A shell sheet open at the start (screenshot tests): the project sheet, More, the connection. */
    sheetAtStart: ShellSheet? = null,
    approvalsOpenAtStart: Boolean = false,
    usageOpenAtStart: Boolean = false,
    jumpOpenAtStart: Boolean = false,
    /** Cru open in the app at the start (screenshot tests, a tablet), and docked or not (null: this device's choice). */
    cruOpenAtStart: Boolean = false,
    cruDockAtStart: Boolean? = null,
) {
    var usageOpen by remember { mutableStateOf(usageOpenAtStart) }
    // A link to Usage opens the meters sheet, the one usage view (F342).
    val navigator = remember(nav) { Navigator(nav) { usageOpen = true } }
    val data by services.shell.state.collectAsStateWithLifecycle()
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    var addingProject by remember { mutableStateOf(false) }
    var approvalsOpen by remember { mutableStateOf(approvalsOpenAtStart) }
    var panelsOpen by remember { mutableStateOf(false) }
    var chipOpen by remember { mutableStateOf<String?>(null) }
    var reorderReset by remember { mutableIntStateOf(0) }
    var jumpOpen by remember { mutableStateOf(jumpOpenAtStart) }
    var iconFor by remember { mutableStateOf<String?>(null) }
    // A worktree's dialogs (next-4.md E): New worktree… of a project, Remove… of a worktree.
    var wtDialog by remember { mutableStateOf<WorktreeAct?>(null) }
    // A new pane asked in a worktree: added once its workbench is the one on show.
    // A worktree's New chat / New terminal: its alias, and whether a chat; started once its folder is on show.
    var paneIn by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    val scope = rememberCoroutineScope()
    // The widget lists, one per project on screen, shared by every frame that reads one (and the workbench).
    val widgetLists = remember(services.api) { mv.obitech.crundi.ui.panels.WidgetListStore(services.api, scope) }
    // The folder on show (an open worktree's own workbench), its project's widgets and its worktrees' chats (next-4.md E).
    val wb = rememberWorkbench(services.api, data.currentFolder, LocalWorkbenchStore.current, host, widgetLists, home = data.currentProject)
    // The app back in front: the worktrees on screen are asked again, quietly (next-4.md B); never on a timer.
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) { services.worktrees?.back() }
    LaunchedEffect(openRoute) {
        // A notification's link: a tab change where it is a tab's, the Inbox's own way, else over what is shown (F26).
        if (openRoute != null) { navigator.open(openRoute); onOpened() }
    }
    // Another project: the project tabs drop what they kept of the old one (its open file, F34).
    // (A worktree opened or left counts: Files and Git are the folder's.)
    var shownProject by remember { mutableStateOf(data.currentFolder) }
    LaunchedEffect(data.currentFolder) {
        if (data.currentFolder != shownProject) { val from = shownProject; shownProject = data.currentFolder; navigator.projectChanged(from) }
    }
    // A page a link opened is kept from the project change that comes with it only while it is on top (F46).
    LaunchedEffect(entry?.id) { navigator.stackChanged() }
    // A file asked for in the Git tab, from a chat of another project: that project is gone to first (the tab takes only its own).
    val gitAsk by mv.obitech.crundi.ui.workspace.git.GitOpen.wanted.collectAsStateWithLifecycle()
    // Only once: a request left untaken, its project shown and then left, is dropped (F207).
    LaunchedEffect(gitAsk, data.currentProject, data.projects) {
        mv.obitech.crundi.ui.workspace.git.GitOpen.projectFor(data.currentProject) { p -> data.projects.any { it.alias == p } }?.let { services.shell.selectProject(it) }
    }
    // Presence, reconnect on resume, pair again when signed out (API engineer).
    LiveClientEffects(services.api, data.currentProject, host)
    // Cru's unread reports (capability "voice-unread"): the count now, then as it changes.
    val cruUnread = VoiceApi.UNREAD in data.capabilities && !data.confined
    LaunchedEffect(services.api, cruUnread) {
        if (!cruUnread) { CruUnread.set(0); return@LaunchedEffect }
        runCatching { services.api.voice.unread() }.getOrNull()?.let { CruUnread.set(it.count) }
        services.api.events.changes("voice-unread").collect { ev -> CruUnread.countOf(ev.data)?.let { CruUnread.set(it) } }
    }

    val atRoot = route == null || Routes.isAreaRoot(route)
    val ctx = LocalContext.current
    // Clean up (F85): git forgets the project's gone worktrees, and [force] too (the ones agreed to); said as the web's.
    val cleanUp = { project: String, force: List<String> ->
        scope.launch {
            runCatching { services.api.worktrees.prune(project, force = force) }
                .onSuccess { r -> services.worktrees?.changed(project); Toast.makeText(ctx.applicationContext, r.words.first, Toast.LENGTH_LONG).show() }
                .onFailure { Toast.makeText(ctx.applicationContext, errorText(it), Toast.LENGTH_LONG).show() }
        }
        Unit
    }
    // Cru in the app on a tablet (O2, CruHost): one screen, moved between the floating and docked frames. A phone
    // opens the full-screen VoiceActivity, as before.
    val cru = rememberCruHost(open = cruOpenAtStart, dock = cruDockAtStart)
    val cruBody = rememberCruBody(cru, services.api)
    val phone = LocalConfiguration.current.screenWidthDp < CruForms.PHONE_BELOW
    // Cru's report tapped (a notification) while this tablet window is in front: Cru's own form here (MainActivity).
    val asked by CruAsks.asked.collectAsStateWithLifecycle()
    LaunchedEffect(asked, phone, data.confined) { if (asked && !phone && !data.confined && CruAsks.take()) cru.show() }
    // On a tab that is not a collaborator's (their role came late, or a link to it): the Workbench (the web's applyRoleToUi).
    LaunchedEffect(data.collaborator, route) { ShellTabs.collabLanding(data.collaborator, route)?.let(navigator::area) }
    var lastBack by remember { mutableLongStateOf(0L) }
    // Back with the keyboard up closes the keyboard (KeyboardBackCloses).
    KeyboardBackCloses()
    // The Inbox is not a tab's front page: back from it goes to the tab it was opened over (the NavHost's own back).
    BackHandler(enabled = atRoot && route != Routes.INBOX && !approvalsOpen && wb.full == null) {
        val now = System.currentTimeMillis()
        if (now - lastBack < 2000) host.close()
        else { lastBack = now; Toast.makeText(ctx.applicationContext, "Press back again to exit", Toast.LENGTH_SHORT).show() }
    }

    // What's new: offered once per launch per server, once the handshake is
    // done (this is only composed after it) and the live connection is up.
    // The server says whether there is anything; nothing new, an error or an
    // older server without it shows nothing.
    val tour = remember(services) { WhatsNewTour.of(services) }
    LaunchedEffect(tour) {
        if (tour.offered) return@LaunchedEffect
        withTimeoutOrNull(20_000) { services.shell.state.first { it.connection == Connection.Connected } }
        delay(1600)
        tour.autoShow()
    }

    // A tab that is a page (Homepool, Workers) is a tab like the others: one entry, its state its own (Navigator.tab).
    val openTab: (ShellTab) -> Unit = { t -> if (t.area != null) navigator.area(t.area) else navigator.tab(t.target) }

    Box(
        // Ctrl K on a hardware keyboard opens the jump list from anywhere (3.9).
        Modifier.fillMaxSize().onPreviewKeyEvent { e ->
            if (e.type == KeyEventType.KeyDown && e.key == Key.K && (e.isCtrlPressed || e.isMetaPressed)) { jumpOpen = true; true } else false
        },
    ) {
    // One lambda for as long as the app is up: a new one would draw everything under it again.
    val openApprovals = remember { { approvalsOpen = true } }
    CompositionLocalProvider(LocalWorktrees provides services.worktrees, LocalAppServices provides services, LocalHost provides host, LocalNavigator provides navigator, LocalWorkbench provides wb, LocalWhatsNew provides tour, LocalOpenApprovals provides openApprovals, LocalProjectNames provides remember(data.projects) { data.projects.names() }, mv.obitech.crundi.ui.panels.LocalWidgetLists provides widgetLists) {
        ShellScaffold(
            data = data,
            current = Routes.areaOf(route),
            route = route,
            showChrome = atRoot,
            startSheet = sheetAtStart,
            callbacks = ShellCallbacks(
                onArea = navigator::area,
                // The bar's and the rail's tabs that are pages (Homepool, Workers): tabs, not routes over the one in sight.
                onRoute = navigator::tab,
                onProject = { services.shell.selectProject(it); navigator.area(Area.Workbench) },
                onApprovals = { approvalsOpen = !approvalsOpen },
                onUsage = { usageOpen = true },
                // The mark opens Cru when the server has the voice assistant (or before its capabilities are known); Cru is
                // the owner's, so for a collaborator (or before it is known who is signed in) it is the logo alone.
                onVoice = if (data.cruOffered) {
                    { if (phone) ctx.startActivity(Intent(ctx, VoiceActivity::class.java)) else cru.toggle() }
                } else null,
                onChip = { chipOpen = it; panelsOpen = true },
                onAddProject = { addingProject = true },
                onAppSettings = { navigator.to(SettingsPage.Device.route) },
                onInbox = { navigator.inbox() },
                onPairAnother = host::pairAnother,
                onJump = { jumpOpen = true },
                onWhatsNew = { scope.launch { tour.showAgain() } },
                onProjectIcon = { iconFor = it },
                onRemoveProject = { alias ->
                    scope.launch {
                        runCatching { services.api.projects.remove(alias) }
                            .onFailure { Toast.makeText(ctx.applicationContext, errorText(it), Toast.LENGTH_LONG).show() }
                        services.shell.refresh()
                    }
                },
                // A new order the server did not take: say why, and show the server's order again (F188).
                onReorder = { order ->
                    scope.launch {
                        runCatching { services.api.projects.reorder(order) }.onFailure {
                            Toast.makeText(ctx.applicationContext, errorText(it), Toast.LENGTH_LONG).show()
                            reorderReset++
                            services.shell.refresh()
                        }
                    }
                },
                reorderReset = reorderReset,
                onAdd = { navigator.area(Area.Workbench); wb.add(it) },
                onFit = wb::fit,
                onPreset = { navigator.area(Area.Workbench); wb.preset(it) },
                onWorktree = { a ->
                    // Checked against its project's list at the pick (F71): one that went meanwhile (a menu or a row
                    // drawn before) is said, nothing opens, and the one open here leaves for its project.
                    val pick = { alias: String, project: String ->
                        val l = services.worktrees?.view?.value?.lists?.get(project)
                        val ok = mv.obitech.crundi.api.model.worktreeUsable(l, alias)
                        if (ok) services.shell.selectWorktree(alias, project) else {
                            val n = l?.worktrees?.firstOrNull { it.alias == alias }?.name
                            if (data.currentWorktree == alias) services.shell.selectProject(project)
                            Toast.makeText(ctx.applicationContext, "${n?.let { "The worktree $it" } ?: "This worktree"} is no longer there", Toast.LENGTH_LONG).show()
                        }
                        ok
                    }
                    when (a) {
                        is WorktreeAct.Open -> if (pick(a.alias, a.project)) navigator.area(Area.Workbench)
                        is WorktreeAct.NewPane -> if (pick(a.alias, a.project)) { paneIn = a.alias to a.chat; navigator.area(Area.Workbench) }
                        is WorktreeAct.Files -> if (pick(a.alias, a.project)) navigator.area(Area.Files)
                        // With uncommitted changes it asks first: the merge brings only its commits.
                        is WorktreeAct.MergeBack -> if (a.note != null) wtDialog = a else { services.shell.selectProject(a.project); mv.obitech.crundi.ui.workspace.git.GitCompareOpen.open(a.project, a.into, a.branch); navigator.area(Area.Git) }
                        is WorktreeAct.OpenRun -> navigator.to(mv.obitech.crundi.ui.planning.FactoryRoutes.run(a.id))
                        is WorktreeAct.New, is WorktreeAct.Remove -> wtDialog = a
                        // The project's Clean up (F85): asked first only when some alone hold commits, all in one question.
                        is WorktreeAct.Prune -> {
                            val c = mv.obitech.crundi.api.model.WorktreeCleanUp.of(services.worktrees?.view?.value?.lists?.get(a.project)?.worktrees.orEmpty())
                            if (c.holding.isNotEmpty()) wtDialog = a.copy(ask = c) else cleanUp(a.project, emptyList())
                        }
                    }
                },
            ),
            notices = {
                // Kid mode on (on the PC): the parent's card, on the front pages (capability "voice-kid").
                KidCardRoute(visible = atRoot && !SettingsOpen.saysKid, onAsk = openApprovals)
                BackupDueRoute(visible = atRoot && !SettingsOpen.saysBackup)
            },
            overlay = {
                // Cru's background-listening order confirmed on another device: done here too.
                PhoneActionsRoute()
                if (approvalsOpen && atRoot) ApprovalsDropdownRoute { approvalsOpen = false }
            },
            modifier = modifier,
            cru = if (data.cruOffered) CruShell(cru, data.usage, cruBody) else null,
        ) {
            Box(Modifier.fillMaxSize()) {
                NavHost(navController = nav, startDestination = Area.Workbench.key) {
                    workbenchGraph(onAddProject = { addingProject = true })
                    chatsGraph()
                    workspaceGraph()
                    planningGraph()
                    operationsGraph()
                    inboxGraph()
                }
                // A link to a tab a collaborator does not have, before it is known who is signed in (the first sign-in on
                // this phone): nothing of it is drawn until then; the owner then sees it, a collaborator the Workbench.
                if (!data.roleKnown && ShellTabs.hiddenFrom(route)) Box(Modifier.fillMaxSize().background(DsColors.Bg0))
            }
        }
        // The widget chips ("Widgets n"): their widgets (ui.panels).
        if (panelsOpen) PanelChipsPopover(onDismiss = { panelsOpen = false; chipOpen = null }, startOpen = chipOpen, onOpenTab = { navigator.area(Area.Panels) })
        // The meters' sheet (phone) or dialog (tablet): both meters in full and the history chart (3.2.3).
        if (usageOpen) UsageSheetRoute(onDismiss = { usageOpen = false })
        // The jump list (3.9).
        if (jumpOpen) ShellJumpRoute(data, openTab, onDismiss = { jumpOpen = false })
        // The worktree open here was removed elsewhere: its project opens, and it says so (next-4.md E). Its list is
        // read while one is open (the top bar shows it); a list not read says nothing.
        val wtLists = services.worktrees?.view?.collectAsStateWithLifecycle()?.value?.lists
        var openName by remember { mutableStateOf<String?>(null) }
        LaunchedEffect(wtLists, data.currentWorktree, data.currentProject) {
            val open = data.currentWorktree ?: return@LaunchedEffect
            val p = data.currentProject ?: return@LaunchedEffect
            val l = wtLists?.get(p) ?: return@LaunchedEffect
            l.worktrees.firstOrNull { it.alias == open }?.let { openName = it.name }
            if (mv.obitech.crundi.api.model.worktreeOpenGone(l, open)) {
                services.shell.selectProject(p)
                val what = openName?.let { "The worktree $it" } ?: "The worktree open here"
                Toast.makeText(ctx.applicationContext, "$what is no longer there: ${data.projects.firstOrNull { it.alias == p }?.name ?: p} is open", Toast.LENGTH_LONG).show()
            }
        }
        // A chat opened from a link (Open in Crundi, a notification) in a worktree: that worktree opens (F36).
        val linked by DeepLinks.linkedChat.collectAsStateWithLifecycle()
        LaunchedEffect(linked) {
            val id = linked ?: return@LaunchedEffect
            if (!data.hasWorktrees) { DeepLinks.linkedChat.value = null; return@LaunchedEffect }
            val t = services.api.events.state.first { st -> st != null && st.terminals.any { it.id == id } }?.terminals?.firstOrNull { it.id == id }
            mv.obitech.crundi.api.model.worktreeOfLinkedChat(t, services.shell.state.value.currentFolder)?.let { (a, p) -> services.shell.selectWorktree(a, p) }
            DeepLinks.linkedChat.value = null
        }
        LaunchedEffect(data.currentFolder, paneIn) {
            val (alias, chat) = paneIn ?: return@LaunchedEffect
            if (alias == data.currentFolder) { paneIn = null; wb.startNew(if (chat) mv.obitech.crundi.ui.workbench.LaunchMode.Chat else mv.obitech.crundi.ui.workbench.LaunchMode.Shell, ask = false) }
        }
        // New worktree…, Remove… and a Clean up that would lose commits (next-4.md E).
        when (val a = wtDialog) {
            is WorktreeAct.New -> NewWorktreeDialog(a.project, worktreesView().lists[a.project], services.api.worktrees, onMade = { t ->
                wtDialog = null
                services.worktrees?.changed(a.project)
                Toast.makeText(ctx.applicationContext, "Worktree made in ${t.place}", Toast.LENGTH_LONG).show()
            }, onDismiss = { wtDialog = null }, git = services.api.git)
            is WorktreeAct.Remove -> RemoveWorktreeDialog(a.project, a.alias, worktreesView().find(a.alias)?.name, services.api.worktrees, services.worktrees, onDone = { n, branch ->
                wtDialog = null
                // The one open here: its project opens, and it says so (F28).
                val wasOpen = data.currentWorktree == a.alias
                if (wasOpen) services.shell.selectProject(a.project)
                Toast.makeText(ctx.applicationContext, mv.obitech.crundi.api.model.worktreeRemovedWords(n, branch, if (wasOpen) data.projects.firstOrNull { it.alias == a.project }?.name ?: a.project else null), Toast.LENGTH_LONG).show()
            }, onDismiss = { wtDialog = null })
            is WorktreeAct.Prune -> a.ask?.let { c ->
                // Forced, only the ones the person was shown and agreed to (step 3, F58); Keep those, none.
                mv.obitech.crundi.ui.ds.DsAsk(worktreeCleanUpSpec(c), onOk = { wtDialog = null; cleanUp(a.project, c.force) }, onCancel = { wtDialog = null },
                    alt = worktreeCleanUpAlt(c), onAlt = { wtDialog = null; cleanUp(a.project, emptyList()) })
            }
            is WorktreeAct.MergeBack -> mv.obitech.crundi.ui.ds.DsAsk(mv.obitech.crundi.ui.ds.DsAskSpec(title = "Merge ${a.name} back?", body = a.note.orEmpty(), confirm = "Merge its commits"), onOk = {
                wtDialog = null
                services.shell.selectProject(a.project)
                mv.obitech.crundi.ui.workspace.git.GitCompareOpen.open(a.project, a.into, a.branch)
                navigator.area(Area.Git)
            }, onCancel = { wtDialog = null })
            else -> {}
        }
        // Icon… from a project's menu (3.10).
        iconFor?.let { alias ->
            data.projects.firstOrNull { it.alias == alias }?.let { p ->
                ProjectIconSheet(p, supported = iconSupport(data) == IconSupport.Yes, onDismiss = { iconFor = null })
            }
        }
        // What's new, over everything but a secret request (ui.operations.WhatsNew).
        WhatsNewOverlay(tour)
        // Claude asking to use a secret: a card over every screen but Secrets, which has it in its page (ui.operations).
        if (route == null || Routes.areaOf(route) != Area.Secrets) SecretPromptRoute(overNav = atRoot)
        if (addingProject) AddProjectDialog(services, onDone = { alias ->
            addingProject = false
            if (alias != null) { services.shell.selectProject(alias); navigator.area(Area.Workbench) }
        })
    }
    }
}

/**
 * Back with the keyboard up closes the keyboard, on every screen, and
 * nothing else: some keyboards hand the back press to the app instead of
 * closing themselves. A callback is put on top of every other back handler
 * the moment the keyboard shows (the last one added wins), and taken off when
 * it goes. Used by the main window and the chat bubble.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun KeyboardBackCloses() {
    val imeUp = WindowInsets.isImeVisible
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    val view = LocalView.current
    val dispatcher = LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher
    val lifecycle = LocalLifecycleOwner.current
    DisposableEffect(imeUp, dispatcher, lifecycle) {
        val cb = object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                keyboard?.hide()
                ViewCompat.getWindowInsetsController(view)?.hide(WindowInsetsCompat.Type.ime())
                focus.clearFocus()
            }
        }
        if (imeUp && dispatcher != null) dispatcher.addCallback(lifecycle, cb)
        onDispose { cb.remove() }
    }
}
