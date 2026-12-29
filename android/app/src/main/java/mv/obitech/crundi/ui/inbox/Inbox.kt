package mv.obitech.crundi.ui.inbox

import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import android.content.Intent
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.InboxApi
import mv.obitech.crundi.api.InboxEvent
import mv.obitech.crundi.api.InboxItem
import mv.obitech.crundi.api.InboxList
import mv.obitech.crundi.api.InboxMedia
import mv.obitech.crundi.api.InboxThread
import mv.obitech.crundi.api.InboxThreadList
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.ui.chats.bytes
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCopyButton
import mv.obitech.crundi.ui.ds.DsCountBadge
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMarkdown
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPicSize
import mv.obitech.crundi.ui.ds.DsProjectPicture
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTwoPane
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.dsProjectLetters
import mv.obitech.crundi.ui.nav.DeepLinks
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.nav.Routes
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.projectName
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * Crundi's inbox (docs/design-system.md, Patterns, Inbox; the web's app/vendor/crundi-inbox.js): its conversations, and
 * the open one beside them, or over them where there is no room for both. Copy is one rule on every client (InboxText).
 */

/** Its conversations ("inbox"), and one of them ("inbox/thread?key=&open="). */
fun NavGraphBuilder.inboxGraph() {
    composable(Routes.INBOX) { InboxRoute() }
    composable(
        Routes.INBOX_THREAD,
        arguments = listOf(
            navArgument("key") { type = NavType.StringType; nullable = true; defaultValue = null },
            navArgument("open") { type = NavType.StringType; nullable = true; defaultValue = null },
        ),
    ) { e -> InboxRoute(key = e.arguments?.getString("key").orEmpty(), focus = e.arguments?.getString("open")) }
}

private val InboxListW = 400.dp
private val MessageMaxW = 760.dp

/**
 * The inbox. [key] null: the tab, with the conversation chosen in it beside the list where both fit (else it is a
 * route of its own over the shell); not null: that conversation ("" when only its message, [focus], is known).
 */
@Composable
fun InboxRoute(key: String? = null, focus: String? = null) = DsTheme {
    val nav = LocalNavigator.current
    var open by rememberSaveable { mutableStateOf(key) }
    var at by rememberSaveable { mutableStateOf(focus) }
    // The conversation the detail turned out to be in, for the list's mark.
    var named by rememberSaveable { mutableStateOf(key?.takeIf { it.isNotEmpty() }) }
    val back = { if (key == null) { open = null; named = null } else nav.back() }
    InboxColumns(
        open, { back() }, listWidth = InboxListW,
        none = { DsEmpty("Choose a conversation to read it", icon = "mail") },
        list = { both ->
            InboxThreadsRoute(if (both) named else null, onGone = { if (it == named) back() }) { t ->
                if (both) { at = null; open = t.key; named = t.key } else nav.to(Routes.inboxThread(t.key))
            }
        },
        detail = { k, both -> InboxThreadRoute(k, at, beside = both, onNamed = { named = it }, onGone = { back() }) },
    )
}

/** The list beside its conversation (DsTwoPane); where both show, the list's bar stands over the two, as the web's (UAT 7c). */
@Composable
internal fun <T : Any> InboxColumns(
    open: T?, onBack: () -> Unit, listWidth: androidx.compose.ui.unit.Dp = InboxListW, none: @Composable () -> Unit = {},
    list: @Composable (both: Boolean) -> Unit, detail: @Composable (open: T, both: Boolean) -> Unit,
) {
    val barHost = remember { InboxBarHost() }
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        val both = maxWidth >= mv.obitech.crundi.ui.ds.DsPageDimens.TwoFrom
        Column(Modifier.fillMaxSize()) {
            if (both) barHost.bar?.invoke()
            CompositionLocalProvider(LocalInboxBar provides if (both) barHost else null) {
                DsTwoPane(open, onBack, Modifier.weight(1f).background(DsColors.Bg0), listWidth = listWidth, none = none, list = list, detail = detail)
            }
        }
    }
}

/** The list's bar, drawn by [InboxRoute] over both columns where they show side by side. */
private class InboxBarHost { var bar by mutableStateOf<(@Composable () -> Unit)?>(null) }
private val LocalInboxBar = androidx.compose.runtime.staticCompositionLocalOf<InboxBarHost?> { null }

/**
 * Tells the window an inbox thread is in front of the person while this is
 * composed and resumed, again every three seconds (as ChatOnScreenEffect).
 */
@Composable
fun InboxOnScreenEffect(thread: String, host: mv.obitech.crundi.ui.shell.Host) {
    if (thread.isEmpty()) return
    val owner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    LaunchedEffect(thread, owner, host) {
        owner.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.RESUMED) {
            try { while (true) { host.inboxOnScreen(thread, true); kotlinx.coroutines.delay(3_000) } }
            finally { host.inboxOnScreen(thread, false) }
        }
    }
}

private fun toast(ctx: android.content.Context, text: String) = Toast.makeText(ctx.applicationContext, text, Toast.LENGTH_LONG).show()

// ─── The conversations ───

data class InboxThreadsUi(
    val list: InboxThreadList = InboxThreadList(),
    val refreshing: Boolean = false,
    val error: String? = null,
)

class InboxThreadsEvents(
    val onRefresh: () -> Unit = {},
    val onOpen: (InboxThread) -> Unit = {},
    val onOpenChat: (InboxThread) -> Unit = {},
    val onMarkRead: (InboxThread) -> Unit = {},
    val onDelete: (InboxThread) -> Unit = {},
    val onMarkAllRead: () -> Unit = {},
    /** The Inbox's own close in its head (card bb9d07a541a4907e): back to the tab it was opened over. Null: no close. */
    val onClose: (() -> Unit)? = null,
)

/** [current] is the open one's key, beside the list. [onGone]: that key was deleted here. */
@Composable
private fun InboxThreadsRoute(current: String?, onGone: (String) -> Unit, onOpen: (InboxThread) -> Unit) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val host = LocalHost.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var ui by remember { mutableStateOf(InboxThreadsUi()) }

    fun refresh(quiet: Boolean = false) {
        if (!quiet) ui = ui.copy(refreshing = true)
        scope.launch {
            ui = try { ui.copy(list = ui.list.loaded(api.inbox.threads()), refreshing = false, error = null) }
            catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e
                // What is shown stays; asked for by hand, a failure is said.
                if (ui.list.loaded && !quiet) toast(ctx, "Could not refresh the inbox: " + errorText(e))
                ui.copy(refreshing = false, error = if (ui.list.loaded) ui.error else errorOrUnsupported(e))
            }
        }
    }
    fun change(next: InboxThreadList, call: suspend () -> Unit) {
        ui = ui.copy(list = next)
        scope.launch { try { call() } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; toast(ctx, errorText(e)); refresh(quiet = true) } }
    }

    LaunchedEffect(Unit) { refresh() }
    // Back to this screen or to the app: fetch again (a thread read or deleted, changes missed while away).
    LifecycleResumeEffect(Unit) { if (ui.list.loaded) refresh(quiet = true); onPauseOrDispose {} }
    // Live: any change may move a thread to the top or change its count.
    LaunchedEffect(Unit) {
        api.events.changes(InboxEvent.NAME).collect { e ->
            val ev = InboxEvent.parse(e.data) ?: return@collect
            ui = ui.copy(list = ui.list.copy(unread = ev.unread))
            refresh(quiet = true)
        }
    }

    InboxThreadsScreen(ui, InboxThreadsEvents(
        onRefresh = { refresh() },
        onOpen = onOpen,
        onOpenChat = { t -> if (!host.openChat(t.chatId, t.name, t.project)) nav.chat(t.chatId) },
        onMarkRead = { t -> change(ui.list.markRead(t.key)) { api.inbox.markThreadRead(t.key) } },
        onDelete = { t -> change(ui.list.delete(t.key)) { api.inbox.deleteThread(t.key) }; onGone(t.key) },
        onMarkAllRead = { change(ui.list.markAllRead()) { api.inbox.markAllRead() } },
        // In a bubble the inbox is the window's own: its close is the bubble's.
        onClose = if (host.isBubble) null else { { nav.closeInbox() } },
    ), current = current)
}

/** The conversations, newest first. [current] is open beside them. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InboxThreadsScreen(ui: InboxThreadsUi, events: InboxThreadsEvents = InboxThreadsEvents(), now: Long = System.currentTimeMillis(), current: String? = null) = DsTheme {
    val list = ui.list
    val phone = dsPhone()
    var deleting by remember { mutableStateOf<InboxThread?>(null) }
    val barHost = LocalInboxBar.current
    // Beside a conversation the list is on --bg1, as every two-column list (UAT 7c, part 1 line 8).
    val ground = if (barHost != null) DsColors.Bg1 else DsColors.Bg0
    // The bar says "Inbox" at every width, then how many are unread, as the web's (F56).
    val bar = @Composable {
        DsPageBar("Inbox", titleAlways = true, left = {
            if (list.unread > 0) Text("${list.unread} unread", style = DsType.Meta, maxLines = 1)
        }) {
            if (list.unread > 0) DsButton("Mark all read", events.onMarkAllRead, small = true, icon = "check", variant = DsButtonVariant.Ghost)
            DsIconButton("refresh", "Refresh", events.onRefresh, enabled = !ui.refreshing)
            events.onClose?.let { DsIconButton("x", "Close the inbox", it) }
        }
    }
    if (barHost != null) {
        val latest by androidx.compose.runtime.rememberUpdatedState(bar)
        DisposableEffect(barHost) { barHost.bar = { latest() }; onDispose { barHost.bar = null } }
    }
    Column(Modifier.fillMaxSize().background(ground)) {
        if (barHost == null) bar()
        when {
            !list.loaded && ui.error == ErrorWords.NOT_SUPPORTED -> DsEmpty("Not supported by this server", icon = "mail", body = "Update Crundi on the server to have its inbox here.")
            !list.loaded && ui.error != null -> DsFailed(dsCouldNotLoad("the inbox", ui.error), events.onRefresh)
            !list.loaded -> DsLoading()
            list.threads.isEmpty() -> DsEmpty("Nothing here yet", icon = "mail", body = "Messages, pictures and files from your chats land here, with questions, alerts and reports.")
            else -> PullToRefreshBox(ui.refreshing, events.onRefresh, Modifier.fillMaxWidth().weight(1f)) {
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(if (phone) 0.dp else DsDimens.S2)) {
                    items(list.threads, key = { it.key }) { t ->
                        // A swipe asks first: it deletes the whole conversation.
                        val state = rememberSwipeToDismissBoxState(confirmValueChange = { v -> if (v == SwipeToDismissBoxValue.EndToStart) deleting = t; false })
                        SwipeToDismissBox(
                            state,
                            backgroundContent = {
                                Box(Modifier.fillMaxSize().background(DsColors.Bg2).padding(horizontal = DsDimens.S5), contentAlignment = Alignment.CenterEnd) {
                                    DsIcon("trash", size = DsDimens.IconSheet, tint = DsColors.Bad)
                                }
                            },
                            enableDismissFromStartToEnd = false,
                        ) { Box(Modifier.background(ground)) { ThreadRow(t, t.key == current, now, events) { deleting = t } } }
                    }
                }
            }
        }
    }
    deleting?.let { t -> AskThread(t.count, { deleting = null }) { events.onDelete(t) } }
}

@Composable
private fun AskThread(count: Int, onGone: () -> Unit, onYes: () -> Unit) = DsAsk(
    DsAskSpec(
        "Delete this conversation?",
        if (count == 1) "Its one message leaves the inbox, with any pictures and files." else (if (count > 0) "All $count messages in it leave" else "Every message in it leaves") + " the inbox, with their pictures and files.",
        confirm = "Delete", danger = true,
    ),
    { onGone(); onYes() }, onGone, icon = "trash",
)

/** A chat's and a project's conversation carry the project's own picture; Cru's and Crundi's an icon. */
@Composable
private fun ThreadPicture(kind: String, project: String) {
    if (project.isBlank() || (kind != "chat" && kind != "project")) { DsIcon(InboxThread.iconOf(kind), size = DsDimens.IconBtn, tint = DsColors.T3); return }
    val shell by LocalAppServices.current.shell.state.collectAsStateWithLifecycle()
    val p = shell.projects.firstOrNull { it.alias.equals(project, ignoreCase = true) } ?: shell.projects.firstOrNull { it.name.equals(project, ignoreCase = true) }
    DsProjectPicture(p?.icon, dsProjectLetters(p?.name ?: project), DsPicSize.S16)
}

@Composable
private fun ThreadRow(t: InboxThread, current: Boolean, now: Long, events: InboxThreadsEvents, onDelete: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val name = if (t.kind == "project") projectName(t.project.ifEmpty { t.name }) else t.name
    val read = t.unread == 0
    val last = remember(t.last) { InboxText.plain(t.last?.line.orEmpty()).substringBefore('\n') }
    DsListRow(
        name, note = t.subtitle.takeIf { t.kind == "chat" }?.let { projectName(it) }, sub = last.ifEmpty { " " }, quiet = read, nameTone = if (read && !current) DsColors.T2 else null,
        lead = { ThreadPicture(t.kind, t.project) }, selected = current, divider = true,
        onClick = { events.onOpen(t) }, onLongClick = { menu = true }, onClickLabel = "Open",
        trailing = {
            Column(horizontalAlignment = Alignment.End) {
                Text(stamp(t.at, now, short = true), style = DsType.Meta, maxLines = 1, softWrap = false)
                // There for a read one too: the time keeps its place.
                Box(Modifier.height(CountRowH), contentAlignment = Alignment.Center) { DsCountBadge(t.unread) }
            }
            Box {
                DsIconButton("more", "More for $name", { menu = true }, row = true)
                DsActionMenu(menu, { menu = false }, buildList {
                    if (t.kind == "chat" && t.chatId.isNotEmpty()) add(DsActItem("Open chat", "message-square") { events.onOpenChat(t) })
                    if (!read) add(DsActItem("Mark read", "check") { events.onMarkRead(t) })
                    add(DsActItem("Delete", "trash", danger = true) { onDelete() })
                }, title = name, alignEnd = true)
            }
        },
    )
}

private val CountRowH = 18.dp

// ─── A conversation ───

data class InboxThreadUi(
    val key: String = "",
    /** The thread's own entry (title, chat), when known. */
    val thread: InboxThread? = null,
    /** Its items, newest first (drawn bottom up: the newest at the bottom). */
    val list: InboxList = InboxList(),
    val loadingOlder: Boolean = false,
    val error: String? = null,
    /** The item a notification pointed at: scrolled to and marked. */
    val focus: String? = null,
    /** The ones that were new when they came here: opening the conversation read them. */
    val fresh: Set<String> = emptySet(),
) {
    val title: String get() = thread?.name ?: when {
        key == "cru" -> "Cru"
        key == "system" -> "Crundi"
        key.startsWith("project:") -> key.removePrefix("project:")
        else -> list.items.firstOrNull { it.chatTitle.isNotBlank() }?.chatTitle ?: "Inbox"
    }
    val subtitle: String? get() = (thread?.subtitle ?: list.items.firstOrNull { it.project.isNotBlank() }?.project)?.takeIf { it.isNotBlank() }
    val project: String get() = thread?.project?.takeIf { it.isNotBlank() } ?: list.items.firstOrNull { it.project.isNotBlank() }?.project ?: key.takeIf { it.startsWith("project:") }?.removePrefix("project:").orEmpty()
    val kind: String get() = thread?.kind ?: key.substringBefore(':')
    val chatId: String get() = thread?.chatId?.takeIf { it.isNotEmpty() } ?: key.takeIf { it.startsWith("chat:") }?.removePrefix("chat:").orEmpty()
}

class InboxThreadEvents(
    /** Null: beside its list, nothing to go back to. */
    val onBack: (() -> Unit)? = {},
    val onOlder: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onOpenChat: () -> Unit = {},
    val onMarkRead: () -> Unit = {},
    val onDeleteThread: () -> Unit = {},
    val onDelete: (InboxItem) -> Unit = {},
    val onLink: (InboxItem) -> Unit = {},
    val onPicture: (InboxMedia) -> Unit = {},
    val onDownload: (InboxMedia) -> Unit = {},
    val onShare: (InboxMedia) -> Unit = {},
)

/** [beside]: its list is beside it. [onNamed]: which conversation it is, once a message alone was known. [onGone]: it was deleted, or left. */
@Composable
fun InboxThreadRoute(key: String?, open: String? = null, beside: Boolean = false, onNamed: (String) -> Unit = {}, onGone: (() -> Unit)? = null) = DsTheme {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val host = LocalHost.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val leave = { if (host.isBubble) host.close() else if (onGone != null) onGone() else nav.back() }
    var ui by remember { mutableStateOf(InboxThreadUi(key = key.orEmpty(), focus = open)) }
    var picture by remember { mutableStateOf<InboxMedia?>(null) }

    fun markRead() {
        val k = ui.key.ifEmpty { return }
        if (ui.list.items.none { !it.read } && (ui.thread?.unread ?: 0) == 0) return
        ui = ui.copy(list = ui.list.markAllRead(), thread = ui.thread?.copy(unread = 0))
        scope.launch { runCatching { api.inbox.markThreadRead(k) } }
    }
    suspend fun loadFirst() {
        try {
            // Only the item known (a notification): ask which thread it is in.
            if (ui.key.isEmpty()) {
                val id = ui.focus ?: throw IllegalStateException("No conversation to show")
                val thread = api.inbox.item(id).item?.thread?.takeIf { it.isNotEmpty() } ?: throw IllegalStateException("That message is no longer in the inbox")
                ui = ui.copy(key = thread)
                onNamed(thread)
            }
            val page = api.inbox.list(thread = ui.key)
            ui = ui.copy(list = ui.list.first(page), error = null, fresh = ui.fresh + page.items.filter { !it.read }.map { it.id })
            runCatching { api.inbox.threads().threads.firstOrNull { it.key == ui.key } }.getOrNull()?.let { ui = ui.copy(thread = it) }
            markRead()
        } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e
            if (!ui.list.loaded) ui = ui.copy(error = if (e is IllegalStateException) e.message else errorText(e))
        }
    }
    fun older() {
        val before = ui.list.oldest ?: return
        if (ui.loadingOlder || !ui.list.hasMore || ui.key.isEmpty()) return
        ui = ui.copy(loadingOlder = true)
        scope.launch {
            try { val page = api.inbox.list(thread = ui.key, before = before); ui = ui.copy(list = ui.list.older(page), loadingOlder = false, fresh = ui.fresh + page.items.filter { !it.read }.map { it.id }); markRead() }
            catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; ui = ui.copy(loadingOlder = false); toast(ctx, "Could not load older messages: " + errorText(e)) }
        }
    }

    LaunchedEffect(Unit) { loadFirst() }
    // In front of the owner: the thread's notification goes, and new ones for it are left out (Host.inboxOnScreen).
    InboxOnScreenEffect(ui.key, host)
    LifecycleResumeEffect(Unit) { if (ui.list.loaded) scope.launch { loadFirst() }; onPauseOrDispose {} }
    // Live: this thread's items come in (and are read, since the owner is looking at them).
    LaunchedEffect(Unit) {
        api.events.changes(InboxEvent.NAME).collect { e ->
            val ev = InboxEvent.parse(e.data) ?: return@collect
            if (ui.key.isEmpty() || !ev.touches(ui.key)) return@collect
            if (ev.item != null) { ui = ui.copy(list = ui.list.apply(ev, ui.key), fresh = if (ev.item.read) ui.fresh else ui.fresh + ev.item.id); markRead() }
            else loadFirst()
        }
    }
    // From a notification: page back until its item is loaded (at most a few pages).
    LaunchedEffect(ui.focus, ui.list) {
        val id = ui.focus ?: return@LaunchedEffect
        if (ui.list.loaded && ui.list.byId(id) == null && ui.list.hasMore && ui.list.items.size < 5 * InboxApi.PAGE) older()
    }

    fun download(m: InboxMedia, share: Boolean) {
        scope.launch {
            try {
                val saved = mv.obitech.crundi.Downloads.save(ctx, m.name.ifEmpty { m.url.substringAfterLast('/').substringBefore('?').ifEmpty { "file" } }, m.mime.ifEmpty { null }, m.size) { sink ->
                    api.transport.download(ApiRequest("GET", m.url.substringBefore('?'), mv.obitech.crundi.ui.chats.queryOf(m.url)), sink)
                }
                if (share && saved.uri.scheme == "content") {
                    val send = Intent(Intent.ACTION_SEND).setType(m.mime.ifEmpty { "application/octet-stream" }).putExtra(Intent.EXTRA_STREAM, saved.uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    ctx.startActivity(Intent.createChooser(send, "Share ${saved.name}").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } else Toast.makeText(ctx.applicationContext, "Saved ${saved.name} to ${saved.where}", Toast.LENGTH_SHORT).show()
            } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; toast(ctx, errorText(e)) }
        }
    }

    InboxThreadScreen(ui, InboxThreadEvents(
        onBack = if (beside) null else { { leave() } },
        onOlder = { older() },
        onRetry = { ui = ui.copy(error = null); scope.launch { loadFirst() } },
        onOpenChat = { ui.chatId.takeIf { it.isNotEmpty() }?.let { id -> if (!host.openChat(id, ui.title, ui.thread?.project ?: ui.subtitle.orEmpty())) nav.chat(id) } },
        onMarkRead = { markRead() },
        onDeleteThread = {
            val k = ui.key
            scope.launch {
                try { api.inbox.deleteThread(k); leave() } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; toast(ctx, errorText(e)) }
            }
        },
        onDelete = { item ->
            ui = ui.copy(list = ui.list.delete(listOf(item.id)))
            scope.launch { try { api.inbox.delete(listOf(item.id)) } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; toast(ctx, errorText(e)); loadFirst() } }
        },
        onLink = { item ->
            val route = DeepLinks.open(item.link)
            val chat = CHAT_LINK.find(item.link)?.groupValues?.get(1)
            when {
                chat != null -> if (!host.openChat(chat, item.chatTitle, item.project)) nav.chat(chat)
                route != null && !host.isBubble -> nav.open(route)
                item.link.startsWith("https://") || item.link.startsWith("http://") -> host.openExternal(item.link)
                else -> host.openInMain(item.link)
            }
        },
        onPicture = { picture = it },
        onDownload = { download(it, share = false) },
        onShare = { download(it, share = true) },
    ))
    picture?.let { m ->
        mv.obitech.crundi.ui.chats.ImageViewer(
            mv.obitech.crundi.api.model.ChatMedia(kind = "image", path = m.url, filename = m.name, size = m.size),
            onSave = { picture = null; download(m, share = false) },
            onClose = { picture = null },
        )
    }
}

private val CHAT_LINK = Regex("^/chat/([A-Za-z0-9_-]+)/?$")

/**
 * A conversation, oldest first, opened at its newest (or at the message a link named). [asking]: the question before
 * deleting that message, open at first (pictures).
 */
@Composable
fun InboxThreadScreen(ui: InboxThreadUi, events: InboxThreadEvents = InboxThreadEvents(), now: Long = System.currentTimeMillis(), asking: InboxItem? = null) = DsTheme {
    var deleting by remember { mutableStateOf(false) }
    var gone by remember { mutableStateOf(asking) }
    val items = ui.list.items
    // reverseLayout: index 0 (the newest) sits at the bottom, and the list opens there.
    val state = rememberLazyListState()
    val focusIndex = ui.focus?.let { f -> items.indexOfFirst { it.id == f } } ?: -1
    // The message a link named is gone to once, not again with every message that comes (F37, nit 10).
    var reached by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(focusIndex) { if (focusIndex >= 0 && reached != ui.focus) { state.scrollToItem(focusIndex); reached = ui.focus } }
    val pad = if (dsPhone()) DsDimens.S3 else DsDimens.S4
    Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        ThreadBar(ui, events) { deleting = true }
        when {
            !ui.list.loaded && ui.error == ErrorWords.NOT_SUPPORTED -> DsEmpty("Not supported by this server", icon = "mail", body = "Update Crundi on the server to have its inbox here.")
            !ui.list.loaded && ui.error != null -> DsFailed(dsCouldNotLoad("this conversation", ui.error), events.onRetry)
            !ui.list.loaded -> DsLoading()
            items.isEmpty() -> DsEmpty("Nothing here yet", icon = "mail")
            else -> LazyColumn(
                Modifier.fillMaxWidth().weight(1f).navigationBarsPadding(), state = state, reverseLayout = true,
                contentPadding = PaddingValues(pad), verticalArrangement = Arrangement.spacedBy(DsDimens.S3, Alignment.Top),
            ) {
                items(items, key = { it.id }) { item -> Message(item, item.id == ui.focus, item.id in ui.fresh || !item.read, ui.chatId.isNotEmpty(), events, now) { gone = item } }
                if (ui.list.hasMore) item(key = "older") {
                    LaunchedEffect(ui.list.oldest) { events.onOlder() }
                    Box(Modifier.fillMaxWidth().padding(DsDimens.S2), contentAlignment = Alignment.Center) { if (ui.loadingOlder) Text("Loading older", style = DsType.Meta) }
                }
            }
        }
    }
    if (deleting) AskThread(ui.thread?.count ?: 0, { deleting = false }, events.onDeleteThread)
    gone?.let { item ->
        DsAsk(
            DsAskSpec("Delete this message?", if (item.media.isNotEmpty()) "It leaves the inbox, with what is attached." else "It leaves the inbox.", confirm = "Delete", danger = true),
            { gone = null; events.onDelete(item) }, { gone = null }, icon = "trash",
        )
    }
}

/** Picture, name and project; Open chat, Mark read while something in it is unread, Delete: icons alone where it is narrow. */
@Composable
private fun ThreadBar(ui: InboxThreadUi, events: InboxThreadEvents, onDelete: () -> Unit) = BoxWithConstraints(Modifier.fillMaxWidth()) {
    val words = maxWidth >= BarWordsFrom
    DsPageBar(
        if (ui.kind == "project") projectName(ui.project.ifEmpty { ui.title }) else ui.title, onBack = events.onBack, titleLead = { ThreadPicture(ui.kind, ui.project) }, titleAlways = true,
        left = { if (ui.kind == "chat") ui.subtitle?.let { Text(projectName(it), style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis) } },
    ) {
        BarButton("Open chat", "message-square", words, events.onOpenChat.takeIf { ui.chatId.isNotEmpty() })
        BarButton("Mark read", "check", words, events.onMarkRead.takeIf { (ui.thread?.unread ?: 0) > 0 })
        BarButton("Delete", "trash", words, onDelete, danger = true)
    }
}

private val BarWordsFrom = 560.dp

@Composable
private fun BarButton(label: String, icon: String, words: Boolean, onClick: (() -> Unit)?, danger: Boolean = false) {
    if (onClick == null) return
    if (words) DsButton(label, onClick, small = true, icon = icon, variant = if (danger) DsButtonVariant.GhostDanger else DsButtonVariant.Ghost) else DsIconButton(icon, label, onClick, tint = if (danger) DsColors.Bad else null)
}

private val ASKS = setOf("alert", "question", "permission")

/** A message: its kind, title and time with Copy and Delete, then its words, pictures and files. A hold in the words selects them. */
@Composable
private fun Message(item: InboxItem, focused: Boolean, fresh: Boolean, inChat: Boolean, events: InboxThreadEvents, now: Long, onDelete: () -> Unit) {
    val phone = dsPhone()
    val ctx = LocalContext.current
    val title = remember(item.title, item.text) { InboxText.plain(item.title).ifEmpty { InboxItem.kindLabel(item.kind) } }
    Column(
        Modifier.widthIn(max = MessageMaxW).fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard)
            .border(DsDimens.Hairline, if (focused) DsColors.Accent else DsColors.Line, DsDimens.ShapeCard).padding(DsDimens.S3),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Box(Modifier.height(HeadH), contentAlignment = Alignment.Center) {
                DsIcon(InboxItem.iconOf(item.kind), size = DsDimens.IconBtn, tint = if (item.kind in ASKS) DsColors.Warn else DsColors.T3, contentDescription = InboxItem.kindLabel(item.kind))
            }
            SelectionContainer(Modifier.weight(1f)) { Text(title, style = DsType.Label.copy(fontSize = if (phone) TextPhone else DsType.Label.fontSize)) }
            if (fresh) Box(Modifier.height(HeadH), contentAlignment = Alignment.Center) { DsStatusDot(DsDotKind.Unread, label = "New") }
            Box(Modifier.height(HeadH), contentAlignment = Alignment.Center) { Text(stamp(item.at, now), style = DsType.Meta, maxLines = 1, softWrap = false) }
            Row(Modifier.height(HeadH), verticalAlignment = Alignment.CenterVertically) {
                DsCopyButton({ item.asText() }, onCopied = { Toast.makeText(ctx.applicationContext, "Copied", Toast.LENGTH_SHORT).show() })
                DsIconButton("trash", "Delete", onDelete, row = true)
            }
        }
        if (item.text.isNotBlank()) SelectionContainer(Modifier.padding(top = TextTop)) { DsMarkdown(item.text) }
        for (m in item.media) Box(Modifier.padding(top = DsDimens.S3)) { if (m.isImage && m.url.isNotEmpty()) Picture(m, events) else FileBox(m, events) }
        // A chat's conversation has Open chat once, over them all.
        val chat = CHAT_LINK.matches(item.link)
        if (item.link.isNotEmpty() && !(chat && inChat)) DsButton(if (chat) "Open chat" else "Open", { events.onLink(item) }, Modifier.padding(top = DsDimens.S3), small = true, icon = if (chat) "message-square" else "external-link")
    }
}

private val HeadH = 20.dp
private val TextTop = 6.dp
private val TextPhone = 14.sp
private val FileH = 40.dp
private val PictureWait = 180.dp

/** At most half the window high; pressed, it opens in the viewer. */
@Composable
private fun Picture(m: InboxMedia, events: InboxThreadEvents) {
    val img = rememberServerImage(m.url, 1280)
    val touch = Modifier.clip(DsDimens.ShapeCtl).clickable(onClickLabel = "Enlarge", role = Role.Image) { events.onPicture(m) }
    if (img != null) Image(img, m.name, Modifier.heightIn(max = (LocalConfiguration.current.screenHeightDp / 2).dp).then(touch), contentScale = ContentScale.Fit)
    else Box(touch.fillMaxWidth().height(PictureWait).background(DsColors.Bg1), contentAlignment = Alignment.Center) { DsIcon("image", tint = DsColors.T3, contentDescription = m.name) }
}

/** A file and its size: a press downloads it, and it can be shared. One the server no longer has says so. */
@Composable
private fun FileBox(m: InboxMedia, events: InboxThreadEvents) {
    val gone = m.url.isEmpty()
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Row(
            Modifier.weight(1f, fill = false).height(FileH).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl).clip(DsDimens.ShapeCtl)
                .then(if (gone) Modifier else Modifier.clickable(onClickLabel = "Download", role = Role.Button) { events.onDownload(m) }).padding(horizontal = DsDimens.S3),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsIcon("file", size = DsDimens.IconBtn, tint = DsColors.T3)
            Text(m.name.ifEmpty { "File" }, style = DsType.Control.copy(color = if (gone) DsColors.T3 else DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (gone) Text("Not kept", style = DsType.Meta, maxLines = 1)
            else {
                if (m.size > 0) Text(bytes(m.size), style = DsType.Meta.merge(DsType.Figures), maxLines = 1, softWrap = false)
                DsIcon("download", size = DsDimens.IconBtn, tint = DsColors.T3)
            }
        }
        if (!gone) DsIconButton("share", "Share ${m.name}", { events.onShare(m) })
    }
}
