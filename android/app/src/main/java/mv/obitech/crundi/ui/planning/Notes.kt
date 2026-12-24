package mv.obitech.crundi.ui.planning

import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.NoteSummary
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.chats.ChatDrafts
import mv.obitech.crundi.ui.components.Highlighter
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsSearch
import mv.obitech.crundi.ui.ds.DsSearchField
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.DsTwoPane
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.rememberDsSearch
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.DropKind
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.PaneDrop
import mv.obitech.crundi.ui.workbench.paneDragSource
import mv.obitech.crundi.ui.workbench.paneDropTarget
import mv.obitech.crundi.ui.workspace.rememberToast

object NotesRoutes {
    const val PAGE = "notes/page/{id}"
    fun page(id: String) = "notes/page/" + java.net.URLEncoder.encode(id, "UTF-8")
}

/** Work that must finish even when its screen has gone (the last save of a page). */
internal val PlanningScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

/** The Notes tab's sizes (spec 7c, 3.1). */
internal object NtDimens {
    /** The pages' column beside the page, and the page's column. */
    val ListW = 300.dp
    val PageMax = 720.dp
    /** One nesting level's step in, and the fold's width left of a block. */
    val Indent = 28.dp
    val FoldW = 18.dp
    /** The page's inset at the start, where a top-level block's fold sits; the end's. */
    val Pad = 18.dp
    val PadEnd = 16.dp
    val PadEndPhone = 12.dp
    /** A list item's marker column. */
    val Marker = 22.dp
    val Bullet = 6.dp
    val Check = 17.dp
    /** A quote's bar (2, --line-2) and the gap after it. */
    val QuoteBar = 2.dp
    val QuoteGap = 12.dp
    /** The kind's square in the slash menu and the block-kind sheet. */
    val KindBox = 28.dp
    /** The slash menu over the format keys: at most this high, then it scrolls. */
    val SlashMaxH = 240.dp
    /** A cell's padding above and below (the web's 6) and the table's margin (6). */
    val CellPadV = 6.dp
    val TableMarginV = 6.dp
    /** A cell's least width (the web's .nt-table td min-width 40); under it the table scrolls sideways. */
    val CellMinW = 40.dp
    /** Above and below a line's words (the web's .nt-text padding 2 0). */
    val TextPadV = 2.dp
    val CellMin = 20.dp
    /** Room under a page's last block, so it can be written in the middle of the screen. */
    val PageFoot = 120.dp
    /** Over and under a divider's line. */
    val RulePad = 14.dp
    /** A code block that does not wrap: at least this wide to type in. */
    val CodeMin = 200.dp
    val TitleText = 22f
    /** Text 14 / 1.6; headings 20, 16, 14 at 600; scaled by the text size. */
    const val Body = 14f
    const val BodyLine = 1.6f
    const val H1 = 20f
    const val H2 = 16f
    const val H3 = 14f
    const val CodeText = 12f
    const val CodeLine = 1.5f
}

/** The notes' text size as a scale of 14 (NotesFont), for everything a page draws. */
internal val LocalNoteScale = staticCompositionLocalOf { 1f }

// ═══ Page list ═══

@Stable
class NotesListCallbacks(
    val onOpen: (NoteSummary) -> Unit = {},
    val onNew: () -> Unit = {},
    val onTrash: (NoteSummary) -> Unit = {},
    val onRestore: (NoteSummary) -> Unit = {},
    val onPurge: (NoteSummary) -> Unit = {},
    val onRetry: () -> Unit = {},
    /** A page open in another pane (a pane's picker): it says so and does not open here. */
    val busy: (String) -> Boolean = { false },
)

/** What a page's saves have to tell once the page is closed. */
private fun sayLater(ctx: android.content.Context, words: String) {
    android.os.Handler(android.os.Looper.getMainLooper()).post { android.widget.Toast.makeText(ctx, words, android.widget.Toast.LENGTH_LONG).show() }
}

@Composable
fun NotesRoute(pane: NotePickerHooks? = null) = WithProject(Area.Notes) { project ->
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    val prefs = remember(ctx) { NotesPrefs.of(ctx) }
    val loader = rememberLoader(project, events = arrayOf("notes"), accept = { it.project == null || it.project.equals(project, true) }) {
        api.notes.pages(project, includeDeleted = true)
    }
    val actions = rememberActions { loader.refresh() }
    var trash by rememberSaveable(project) { mutableStateOf(false) }
    val search = rememberDsSearch()
    // The tab reopens the project's last page (the web's crundi_notes_last_<project>); a pane starts at its picker.
    var open by rememberSaveable(project) { mutableStateOf(if (pane == null) prefs.last(project) else null) }
    var font by remember { mutableIntStateOf(prefs.font) }
    var checked by remember(project) { mutableStateOf(false) }
    val appCtx = ctx.applicationContext
    LaunchedEffect(loader.load) {
        val l = loader.load as? Load.Ready ?: return@LaunchedEffect
        NoteLines.rescue(project, l.value.mapTo(HashSet()) { it.id }, PlanningScope) { sayLater(appCtx, it) }
        if (checked) return@LaunchedEffect
        checked = true
        // A last page that has gone since, or went to the trash, is not reopened.
        val o = open ?: return@LaunchedEffect
        if (l.value.none { it.id == o && !it.deleted }) { open = null; prefs.setLast(project, null) }
    }
    fun show(id: String?) { open = id; if (id != null) prefs.setLast(project, id) }
    val cb = remember(project) {
        NotesListCallbacks(
            onOpen = { s ->
                when {
                    pane == null -> show(s.id)
                    pane.busy(s.id) -> actions.message = "That page is open in another pane"
                    else -> pane.onPick(s.id, s.title)
                }
            },
            onNew = { actions.run { val p = api.notes.create(project); if (pane != null) pane.onPick(p.id, p.title) else show(p.id) } },
            onTrash = { s ->
                loader.update { l -> l.map { if (it.id == s.id) it.copy(deleted = true) else it } }
                if (open == s.id) open = null
                actions.run { api.notes.delete(project, s.id) }
            },
            onRestore = { s -> actions.run { api.notes.restore(project, s.id) } },
            onPurge = { s -> actions.run { api.notes.purge(project, s.id); NoteLines.of(project, s.id).forget() } },
            onRetry = { loader.refresh() },
            busy = { id -> pane?.busy(id) == true },
        )
    }
    DsTheme {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
            if (pane != null) NotesListScreen(loader.load, trash, { trash = it }, search, cb)
            else DsTwoPane(
                open = open, onBack = { open = null }, listWidth = NtDimens.ListW,
                none = { NoPageOpen(loader.load, cb.onNew) },
                list = { both -> NotesListScreen(loader.load, trash, { trash = it }, search, cb, selected = if (both) open else null, both = both) },
                detail = { id, both ->
                    NotePageRoute(
                        id, onClose = { open = null }, both = both, font = font,
                        onFont = { font = it; prefs.font = it },
                        onGone = { open = null; prefs.setLast(project, null); loader.refresh() },
                        onMoved = { to -> show(to); loader.refresh() },
                    )
                },
            )
            ActionError(actions)
        }
    }
}

/** The page's place with no page open, beside the list. In a project with no pages it says so, once: the list then does not. */
@Composable
internal fun NoPageOpen(pages: Load<List<NoteSummary>>, onNew: () -> Unit) =
    if ((pages as? Load.Ready)?.value?.none { !it.deleted } == true) NoPages(onNew)
    else DsEmpty("No page open", icon = "note", body = "Open a page from the list, or start one with New page.")

@Composable
private fun NoPages(onNew: () -> Unit) = DsEmpty("No pages yet", icon = "note", body = "Start this project’s first page.", action = "New page", onAction = onNew)

/**
 * The pages (and the trash): the tab's list on the phone, its left column from 760, and a pane's picker. Search
 * over the titles and words, New page, the pages by last edit, and the trash at the foot.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun NotesListScreen(
    pages: Load<List<NoteSummary>>,
    trash: Boolean,
    onTrashView: (Boolean) -> Unit,
    search: DsSearch = rememberDsSearch(),
    cb: NotesListCallbacks = NotesListCallbacks(),
    now: Long = System.currentTimeMillis(),
    selected: String? = null,
    both: Boolean = false,
    phone: Boolean = dsPhone(),
) = DsTheme {
    var menuFor by remember { mutableStateOf<NoteSummary?>(null) }
    var purgeFor by remember { mutableStateOf<NoteSummary?>(null) }
    val pane = inPane()
    val all = (pages as? Load.Ready)?.value.orEmpty()
    val inTrash = all.count { it.deleted }
    Column(Modifier.fillMaxSize().background(if (both) DsColors.Bg1 else DsColors.Bg0)) {
        when {
            trash -> DsPageBar(
                "Trash", onBack = { onTrashView(false) }, phone = phone,
                left = { if (inTrash > 0) Text("$inTrash", style = DsType.Meta.merge(DsType.Figures)) },
            )
            phone && !pane && !both -> DsPageBar(
                "Notes", search = search, searchHint = "Search pages", phone = true,
                actions = { DsButton("New page", cb.onNew, variant = DsButtonVariant.Primary, small = true, icon = "plus") },
            )
            else -> Row(
                Modifier.fillMaxWidth().padding(DsDimens.S2), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                DsSearchField(search.query, { search.query = it }, Modifier.weight(1f), placeholder = "Search pages")
                DsButton("New page", cb.onNew, variant = DsButtonVariant.Primary, small = true, icon = "plus")
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when (pages) {
                is Load.Loading -> DsLoading()
                is Load.Failed -> DsFailed(dsCouldNotLoad("the pages", pages.message), cb.onRetry)
                is Load.Ready -> {
                    val q = search.text.lowercase()
                    val list = pages.value.filter { it.deleted == trash }
                        .filter { q.isEmpty() || it.title.lowercase().contains(q) || it.preview.lowercase().contains(q) }
                        .sortedByDescending { if (trash) it.deletedAt ?: it.updatedAt else it.updatedAt }
                    when {
                        list.isEmpty() && q.isNotEmpty() -> DsEmpty("Nothing matches “${search.text}”", icon = "search", body = "Try other words, or clear the search.")
                        list.isEmpty() && trash -> DsEmpty("The trash is empty", icon = "trash", body = "Pages you move to the trash wait here until you delete them for good.")
                        list.isEmpty() -> if (!both) NoPages(cb.onNew)
                        else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(if (phone && !both) 0.dp else DsDimens.S2)) {
                            items(list, key = { it.id }) { p ->
                                if (trash) TrashRow(p, cb, now, divider = phone && !both, onPurge = { purgeFor = p }, phone = phone)
                                else PageRow(p, cb, now, selected == p.id, divider = phone && !both, menuOpen = menuFor?.id == p.id, onMenu = { menuFor = if (it) p else null })
                            }
                        }
                    }
                }
            }
        }
        // The trash at the foot of the pages.
        if (!trash) Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        if (!trash) DsListRow(
            "Trash", lead = { DsIcon("trash", size = DsDimens.IconRow, tint = DsColors.T3) },
            rt = if (inTrash > 0) listOf(AnnotatedString("$inTrash")) else emptyList(),
            onClick = { onTrashView(true) }, onClickLabel = "Open the trash",
            modifier = Modifier.padding(horizontal = if (phone && !both) 0.dp else DsDimens.S2, vertical = DsDimens.S1),
        )
    }
    purgeFor?.let { p ->
        DsAsk(
            DsAskSpec("Delete for good", body = "Delete “${p.title.ifBlank { "Untitled" }}” for good? This cannot be undone.", confirm = "Delete for good", danger = true),
            onOk = { purgeFor = null; cb.onPurge(p) }, onCancel = { purgeFor = null }, icon = "trash",
        )
    }
}

@Composable
private fun PageRow(p: NoteSummary, cb: NotesListCallbacks, now: Long, selected: Boolean, divider: Boolean, menuOpen: Boolean, onMenu: (Boolean) -> Unit) {
    val busy = cb.busy(p.id)
    DsListRow(
        p.title.ifBlank { "Untitled" }, quiet = p.preview.isBlank() && !busy,
        lead = { DsIcon("file-text", size = DsDimens.IconRow, tint = DsColors.T3) },
        sub = if (busy) "Open in a workbench pane" else p.preview.ifBlank { "Empty" },
        rt = noteWhen(p.updatedAt, now).let { if (it.isEmpty()) emptyList() else listOf(AnnotatedString(it)) },
        selected = selected, divider = divider, off = busy,
        onClick = { cb.onOpen(p) }, onLongClick = { onMenu(true) }, onClickLabel = "Open",
        trailing = {
            Box {
                DsIconButton("more", "Page actions", { onMenu(true) }, row = true, open = menuOpen)
                DsActionMenu(
                    menuOpen, { onMenu(false) }, title = p.title.ifBlank { "Untitled" }, alignEnd = true,
                    items = dsActs(
                        listOf(DsActItem("Open", "file-text") { cb.onOpen(p) }),
                        listOf(DsActItem("Move to trash", "trash", danger = true) { cb.onTrash(p) }),
                    ),
                )
            }
        },
    )
}

@Composable
private fun TrashRow(p: NoteSummary, cb: NotesListCallbacks, now: Long, divider: Boolean, onPurge: () -> Unit, phone: Boolean = dsPhone()) {
    val buttons = @Composable {
        // The web's: Restore with undo, Delete for good bordered in --bad with trash (F56).
        DsButton("Restore", { cb.onRestore(p) }, small = true, icon = "undo")
        DsButton("Delete for good", onPurge, small = true, variant = DsButtonVariant.Danger, icon = "trash")
    }
    DsListRow(
        p.title.ifBlank { "Untitled" },
        lead = { DsIcon("trash", size = DsDimens.IconRow, tint = DsColors.T3) },
        sub = p.preview.ifBlank { "Empty" },
        rt = noteWhen(p.deletedAt, now).let { if (it.isEmpty()) emptyList() else listOf(AnnotatedString(it)) },
        divider = divider,
        // On the phone the two buttons stand under the words, so the title keeps the width (the web's, UAT 7c).
        more = if (!phone) null else { { Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) { buttons() } } },
        trailing = if (phone) null else { { buttons() } },
    )
}

// ═══ Page ═══

/** What a page does beyond editing itself: copy Markdown and send it to a chat. */
@Stable
class NotePageHooks(
    val onCopy: (String) -> Unit = {},
    val onSend: (String) -> Unit = {},
)

@Composable
fun NotePageRoute(
    id: String, pane: NotePaneHooks? = null, onClose: (() -> Unit)? = null, both: Boolean = false,
    font: Int? = null, onFont: ((Int) -> Unit)? = null, onGone: (() -> Unit)? = null, onMoved: ((String) -> Unit)? = null,
) {
    val project = currentProject()
    if (project == null) { WithProject(Area.Notes) {}; return }
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val ctx = LocalContext.current
    val prefs = remember(ctx) { NotesPrefs.of(ctx) }
    var ownFont by remember { mutableIntStateOf(prefs.font) }
    val size = font ?: ownFont
    val setFont: (Int) -> Unit = onFont ?: { ownFont = it; prefs.font = it }
    var load by remember(id) { mutableStateOf<Load<NoteEditor>>(Load.Loading) }
    var notice by remember { mutableStateOf<String?>(null) }
    var sendText by remember { mutableStateOf<String?>(null) }
    val toast = rememberToast()
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    // The page's line of saves, outliving this visit: words an earlier one left unsaved are the page (F70).
    val line = remember(project, id) { NoteLines.of(project, id) }
    line.bind({ t, b, v -> api.notes.save(project, line.saver.moved ?: id, t, b, v) }, { t, b -> api.notes.create(project, t, b) }, { t, b -> api.notes.create(project, t, b) })
    fun fetch() = scope.launch {
        line.opened()?.let { load = Load.Ready(it); line.takenWords()?.let { w -> notice = w }; return@launch }
        load = try { Load.Ready(NoteEditor(api.notes.page(project, id))) } catch (e: ApiException) { Load.Failed(if (e.notFound) "This page could not be opened. It may have been deleted." else errorText(e)) }
    }
    LaunchedEffect(id) { fetch() }
    val editor = (load as? Load.Ready)?.value
    val back: () -> Unit = { pane?.onPages?.invoke() ?: onClose?.invoke() ?: nav.back() }

    // One save at a time (F29); a newer version from elsewhere only over nothing unsaved (F30).
    val saver = line.saver
    suspend fun saveNow(ed: NoteEditor) { saver.save(ed)?.let { notice = it } }
    // Deleted for good elsewhere, its words now a page of their own: that page is the one open, with what was typed since.
    if (editor != null && onMoved != null) LaunchedEffect(editor) {
        snapshotFlow { editor.id }.first { it != id }.let { to -> NoteLines.of(project, to).take(editor, saver.movedWords); onMoved(to) }
    }

    if (editor != null) {
        // Autosave: 700 ms after the last change; offline, try again every 4 s.
        LaunchedEffect(editor) {
            snapshotFlow { editor.changes }.collectLatest {
                if (!editor.dirty || editor.deleted) return@collectLatest
                delay(700)
                while (editor.dirty) {
                    try { saveNow(editor) } catch (_: ApiException) { break }
                    if (editor.status == SaveStatus.Offline) delay(4000)
                }
            }
        }
        // Someone else saved this page: take theirs when nothing here is unsaved.
        LaunchedEffect(editor) {
            api.events.changes("notes").collect { ev ->
                if (ev.id != editor.id || ev.data.str("by") == api.notes.clientId) return@collect
                val v = ev.data["version"]?.str()?.toDoubleOrNull()?.toInt() ?: Int.MAX_VALUE
                try { saver.takeNewer(editor, v) { api.notes.page(project, editor.id) } }
                catch (e: ApiException) { notice = "This page was changed elsewhere and could not be loaded: ${errorText(e)}" }
            }
        }
        // In a pane, the page's title is the pane's title.
        if (pane != null) LaunchedEffect(editor) {
            snapshotFlow { editor.title }.collectLatest { delay(400); pane.onTitle(it) }
        }
        // Leaving with unsaved edits: they are kept in the page's line and sent, after a save under way (F29); offline
        // every 4 s; refused, it is said, and the page has them when it opens again (F70).
        val appCtx = ctx.applicationContext
        DisposableEffect(editor) {
            line.join(editor)
            onDispose {
                // Moved to a page of its own: that page's line has them.
                if (editor.id != id && onMoved != null) return@onDispose
                line.leave(editor, PlanningScope, say = { words -> sayLater(appCtx, words) })
            }
        }
    }

    val hooks = remember {
        NotePageHooks(
            onCopy = { md -> if (md.isNotEmpty()) { clipboard.setText(AnnotatedString(md)); toast("Copied as Markdown") } },
            onSend = { md -> if (md.isNotEmpty()) sendText = md },
        )
    }
    NotePageScreen(
        load, onBack = back, onRetry = { fetch() },
        onTrash = {
            scope.launch {
                try { api.notes.delete(project, editor?.id ?: id); if (onGone != null) onGone() else back() } catch (e: ApiException) { notice = errorText(e) }
            }
        },
        onRestore = {
            scope.launch { try { api.notes.restore(project, editor?.id ?: id); fetch() } catch (e: ApiException) { notice = errorText(e) } }
        },
        both = both, font = size, onFont = setFont, hooks = hooks, notice = notice, onNotice = { notice = null },
        // A refused save keeps the words; Retry sends them again (F45).
        onRetrySave = { editor?.let { e -> scope.launch { try { saveNow(e) } catch (_: ApiException) {} } } },
    )
    sendText?.let { md -> SendToChatSheet(project, md) { sendText = null } }
}

/** The page: its bar (title, saved state, text size, "…"), then the editor in a 720 column. */
@Composable
fun NotePageScreen(
    load: Load<NoteEditor>, onBack: () -> Unit = {}, onRetry: () -> Unit = {}, onTrash: () -> Unit = {}, onRestore: () -> Unit = {},
    both: Boolean = false, font: Int = NotesFont.BASE, onFont: (Int) -> Unit = {}, hooks: NotePageHooks = NotePageHooks(),
    notice: String? = null, onNotice: () -> Unit = {}, phone: Boolean = dsPhone(), onRetrySave: () -> Unit = {},
) = DsTheme {
    var more by remember { mutableStateOf(false) }
    val ed = load.valueOrNull
    Column(Modifier.fillMaxSize().background(DsColors.Bg0).imePadding()) {
        val tools: @Composable RowScope.() -> Unit = {
            if (ed != null) SaveWords(ed.status)
            // The web's text size: zoom out and in in the bar, in More where it is narrow; Reset in More (UAT 7c).
            if (!phone) {
                DsIconButton("zoom-out", "Smaller text (all notes)", { onFont(NotesFont.step(font, -1)) }, enabled = font > NotesFont.MIN)
                DsIconButton("zoom-in", "Larger text (all notes)", { onFont(NotesFont.step(font, 1)) }, enabled = font < NotesFont.MAX)
            }
            if (ed != null) Box {
                DsIconButton("more", "Page actions", { more = true }, open = more, phone = phone)
                val size = textSizeActs(phone, font, onFont)
                DsActionMenu(
                    more, { more = false }, title = ed.title.ifBlank { "Untitled" }, alignEnd = true,
                    items = if (ed.deleted) dsActs(listOf(DsActItem("Restore", "undo", onClick = onRestore), DsActItem("Copy as Markdown", "copy") { hooks.onCopy(ed.pageMarkdown()) }), size)
                    else dsActs(
                        listOf(DsActItem("Copy as Markdown", "copy") { hooks.onCopy(ed.pageMarkdown()) }),
                        size,
                        listOf(DsActItem("Move to trash", "trash", danger = true, onClick = onTrash)),
                    ),
                )
            }
        }
        val title = ed?.title?.ifBlank { "Untitled" } ?: "Notes"
        if (inPane()) PaneSubBar("Pages", onBack, tools)
        else DsPageBar(
            title, onBack = if (both) null else onBack, phone = phone,
            left = if (both) { { Text(title, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false)) } } else null,
            actions = tools,
        )
        // A refused save: the words stay on the page, the reason and Retry over them (F45, as the web's).
        if (ed?.status == SaveStatus.Failed) DsAlertLine(
            DsAlertTone.Bad, "Could not save this page" + (ed.error?.let { ": $it" } ?: ""), Modifier.fillMaxWidth().padding(DsDimens.S2),
            actionLabel = "Retry", onAction = onRetrySave, icon = "alert-circle",
        )
        if (notice != null) DsAlertLine(DsAlertTone.Info, notice, Modifier.fillMaxWidth().padding(DsDimens.S2), actionLabel = "Dismiss", onAction = onNotice)
        CompositionLocalProvider(LocalNoteScale provides NotesFont.scale(font)) {
            when (load) {
                is Load.Loading -> DsLoading()
                is Load.Failed -> DsFailed(dsCouldNotLoad("this page", load.message), onRetry)
                is Load.Ready -> NoteEditorBody(load.value, Modifier.weight(1f), hooks, onRestore, phone)
            }
        }
    }
}

/** The saved state in words: "Saved", "Saving…", "Offline, kept here". */
@Composable
private fun SaveWords(s: SaveStatus) {
    val ink = when (s) {
        SaveStatus.Offline, SaveStatus.Failed -> DsColors.Bad
        else -> DsColors.T3
    }
    Text(s.label, style = DsType.Meta.copy(color = ink), maxLines = 1, modifier = Modifier.padding(horizontal = DsDimens.S1))
}

/** The text size in a page's More, as the web's: Smaller and Larger where the bar has no room for them, Reset always. */
private fun textSizeActs(phone: Boolean, font: Int, onFont: (Int) -> Unit): List<DsActItem> =
    (if (phone) listOf(
        DsActItem("Smaller text", "zoom-out", why = if (font <= NotesFont.MIN) "The smallest size" else null, keepOpen = true) { onFont(NotesFont.step(font, -1)) },
        DsActItem("Larger text", "zoom-in", why = if (font >= NotesFont.MAX) "The largest size" else null, keepOpen = true) { onFont(NotesFont.step(font, 1)) },
    ) else emptyList()) + DsActItem("Reset text size", "rotate-ccw", value = "$font", keepOpen = true) { onFont(NotesFont.step(font, 0)) }

/** Send to a chat: the project's chats; the Markdown goes into the chosen one's message box, and it opens. */
@Composable
private fun SendToChatSheet(project: String, markdown: String, onDone: () -> Unit) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val ctx = LocalContext.current
    var chats by remember { mutableStateOf<Load<List<Pane>>>(Load.Loading) }
    LaunchedEffect(project) {
        chats = try { Load.Ready(api.chats.list().filter { it.project.equals(project, true) }) } catch (e: ApiException) { Load.Failed(errorText(e)) }
    }
    DsBottomSheet(onDone, title = "Send to a chat", description = "It goes into the chat's message box, to send from there.") {
        when (val c = chats) {
            is Load.Loading -> DsLoading(fill = false)
            is Load.Failed -> DsFailed(c.message, null)
            is Load.Ready -> if (c.value.isEmpty()) DsEmpty("No chats in this project", icon = "message-square", fill = false)
            else for (p in c.value) DsListRow(
                p.title.ifBlank { "Chat" }, lead = { DsIcon("message-square", size = DsDimens.IconRow, tint = DsColors.T3) },
                onClick = {
                    val host = runCatching { java.net.URI(api.transport.baseUrl).host }.getOrNull().orEmpty()
                    val box = ChatDrafts.of(ctx, host).Composer(p.id)
                    val had = box.load()
                    box.save(if (had.isBlank()) markdown else had.trimEnd() + "\n\n" + markdown)
                    onDone()
                    nav.chat(p.id)
                },
            )
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun NoteEditorBody(ed: NoteEditor, modifier: Modifier = Modifier, hooks: NotePageHooks = NotePageHooks(), onRestore: () -> Unit = {}, phone: Boolean = dsPhone()) {
    val readOnly = ed.deleted
    val k = LocalNoteScale.current
    // A path or a reference dragged here from another pane goes in where it is let go.
    val dropKey = "notes:" + (LocalPane.current?.key ?: ed.id)
    LaunchedEffect(ed, dropKey) {
        PaneDrop.inserts.collect { ins -> if (ins.key == dropKey) ed.dropText(ins.at, ins.text) }
    }
    val dropHere = !readOnly && PaneDrop.hovered(dropKey)
    val dropOver = if (dropHere) ed.blockAt(PaneDrop.finger)?.id else null
    Column(
        modifier.fillMaxWidth()
            .then(if (readOnly) Modifier else Modifier.paneDropTarget(dropKey, DropKind.Notes))
            .then(if (dropHere) Modifier.border(DsDimens.DropLine, DsColors.Accent) else Modifier),
    ) {
        if (readOnly) DsAlertLine(DsAlertTone.Warn, "This page is in the trash. Restore it to edit it.", Modifier.fillMaxWidth().padding(DsDimens.S2), actionLabel = "Restore", onAction = onRestore, icon = "trash")
        Box(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.widthIn(max = NtDimens.PageMax).fillMaxWidth().padding(end = if (phone) NtDimens.PadEndPhone else NtDimens.PadEnd, top = DsDimens.S4, bottom = NtDimens.PageFoot)) {
                val titleStyle = TextStyle(fontFamily = DsType.Sans, fontSize = (NtDimens.TitleText * k).sp, fontWeight = FontWeight.SemiBold, lineHeight = (NtDimens.TitleText * 1.3f * k).sp, color = DsColors.T1)
                BasicTextField(
                    ed.title, ed::rename, readOnly = readOnly || ed.selecting,
                    textStyle = titleStyle, cursorBrush = SolidColor(DsColors.T1),
                    modifier = Modifier.fillMaxWidth().padding(start = NtDimens.Pad, bottom = DsDimens.S3),
                    decorationBox = { inner -> Box { if (ed.title.isEmpty()) Text("Untitled", style = titleStyle.copy(color = DsColors.T3)); inner() } },
                )
                // A folded block's children are not drawn; numbers count each nesting level on its own.
                val numbers = ed.numbers()
                val hidden = ed.hidden()
                val sel = ed.inSelection()
                ed.blocks.forEachIndexed { i, b ->
                    if (!hidden[i]) NoteBlockView(ed, b, numbers[i], readOnly, dropOver = b.id == dropOver, kids = ed.hasKids(i), picked = sel[i])
                }
                if (!readOnly && !ed.selecting) Row(
                    Modifier.fillMaxWidth().padding(start = NtDimens.Pad, top = DsDimens.S2).clip(DsDimens.ShapeCtl).clickable { ed.addBelow(null, "p") }.padding(vertical = DsDimens.S2),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    DsIcon("plus", size = DsDimens.IconRow, tint = DsColors.T3)
                    Text("Add a block", style = DsType.Meta, modifier = Modifier.padding(start = DsDimens.S1 + DsDimens.S05))
                }
            }
        }
        when {
            readOnly -> Unit
            ed.selecting -> SelectionBar(ed, hooks, phone)
            ed.focused != null -> {
                ed.slashQuery?.let { SlashPanel(ed, it) }
                EditorBar(ed, hooks)
            }
        }
    }
    if (ed.menu != null && ed.focused != null) KindSheet(ed)
    if (ed.linkAsk) LinkAsk(ed)
}

/** The kinds for the caret's block: "turn" into, or "add" one below. */
@Composable
private fun KindSheet(ed: NoteEditor) {
    val id = ed.focused ?: return
    val add = ed.menu == "add"
    DsBottomSheet({ ed.menu = null }, title = if (add) "Add a block below" else "Turn into") {
        for (kind in NOTE_KINDS) KindRow(kind) {
            ed.menu = null
            if (add) ed.addBelow(id, kind.type) else ed.turnInto(id, kind.type)
        }
    }
}

@Composable
private fun KindRow(kind: NoteKind, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(DsDimens.ShapeCtl).clickable(onClick = onClick).padding(horizontal = DsDimens.S2, vertical = DsDimens.S1 + DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        Box(Modifier.size(NtDimens.KindBox).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl).background(DsColors.Bg2, DsDimens.ShapeCtl), contentAlignment = Alignment.Center) {
            DsIcon(kind.icon, size = DsDimens.IconRow, tint = DsColors.T2)
        }
        Text(kind.name, style = DsType.Body, modifier = Modifier.weight(1f))
        if (kind.hint.isNotEmpty()) Text(kind.hint, style = DsType.Meta.merge(DsType.Figures))
    }
}

/** The slash menu, over the format keys while "/" is typed: the kinds that match what follows it. */
@Composable
private fun SlashPanel(ed: NoteEditor, query: String) {
    val kinds = slashMatches(query)
    Column(Modifier.fillMaxWidth().background(DsColors.Bg2)) {
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line2))
        Text(slashHead(query), style = DsType.Meta, modifier = Modifier.padding(start = DsDimens.S3, top = DsDimens.S2, bottom = DsDimens.S1))
        if (kinds.isEmpty()) Text(SLASH_NONE, style = DsType.Desc, modifier = Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2))
        else Column(Modifier.heightIn(max = NtDimens.SlashMaxH).verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S1)) {
            for (kind in kinds) KindRow(kind) { ed.chooseSlash(kind.type) }
        }
    }
}

/** The link's address, for the selection or at the caret. */
@Composable
private fun LinkAsk(ed: NoteEditor) {
    var url by remember { mutableStateOf("https://") }
    val close = { ed.linkAsk = false }
    DsDialog(close, "Link") {
        DsTextField(url, { url = it }, Modifier.fillMaxWidth(), placeholder = "Paste or type a link", leadingIcon = "link")
        DsAskButtons("Apply", { ed.link(url.trim()); close() }, close, enabled = url.isNotBlank() && url.trim() != "https://")
    }
}

/** The row over the keyboard while a block has the caret: add, turn into, marks, nesting, the block's menu, done. */
@Composable
private fun EditorBar(ed: NoteEditor, hooks: NotePageHooks) {
    val id = ed.focused ?: return
    val b = ed.block(id) ?: return
    var menu by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().background(DsColors.Bg1)) {
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line2))
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
            DsIconButton("plus", "Add a block below", { ed.menu = "add" }, phone = true)
            DsIconButton("layers", "Turn into", { ed.menu = "turn" }, phone = true)
            DsIconButton("bold", "Bold", { ed.format("**") }, phone = true)
            DsIconButton("italic", "Italic", { ed.format("*") }, phone = true)
            DsIconButton("underline", "Underline", { ed.format("__") }, phone = true)
            DsIconButton("strikethrough", "Strikethrough", { ed.format("~~") }, phone = true)
            DsIconButton("code", "Inline code", { ed.format("`") }, phone = true)
            DsIconButton("link", "Link", { ed.linkAsk = true }, phone = true)
            if (b.nests) {
                DsIconButton("outdent", "Outdent", { ed.nest(id, true) }, enabled = ed.canNest(id, true), phone = true)
                DsIconButton("indent", "Indent", { ed.nest(id, false) }, enabled = ed.canNest(id, false), phone = true)
            }
            // In a workbench pane, the block (as Markdown) can be dragged onto a chat or a terminal.
            if (inPane()) Box(
                Modifier.size(DsDimens.IbPhone).paneDragSource("note", ed.markdownOf(id), b.source.lineSequence().firstOrNull().orEmpty().ifBlank { "Block" })
                    .semantics { contentDescription = "Hold and drag onto a chat or terminal" },
                contentAlignment = Alignment.Center,
            ) { DsIcon("grip", size = DsDimens.IconSheet, tint = DsColors.T2) }
            Box {
                DsIconButton("more", "Block actions", { menu = true }, open = menu, phone = true)
                BlockMenu(ed, id, menu, { menu = false }, hooks)
            }
            DsIconButton("check", "Done", { ed.focused = null }, phone = true)
        }
    }
}

/** The block's menu (the web's grip menu): nesting, moving, copying and sending, selecting, deleting. */
@Composable
private fun BlockMenu(ed: NoteEditor, id: String, open: Boolean, onDismiss: () -> Unit, hooks: NotePageHooks) {
    val b = ed.block(id) ?: return
    DsActionMenu(
        open, onDismiss, title = NOTE_KINDS.firstOrNull { it.type == b.type }?.name, alignEnd = true,
        items = dsActs(
            listOf(DsActItem("Turn into…", "layers") { ed.menu = "turn" }),
            if (b.nests) listOf(
                DsActItem("Indent", "indent", why = if (ed.canNest(id, false)) null else "It is as deep as the block above allows") { ed.nest(id, false) },
                DsActItem("Outdent", "outdent", why = if (ed.canNest(id, true)) null else "It is not nested") { ed.nest(id, true) },
            ) else emptyList(),
            listOf(
                DsActItem("Move up", "arrow-up") { ed.move(id, -1) },
                DsActItem("Move down", "arrow-down") { ed.move(id, 1) },
                DsActItem("Duplicate", "copy") { ed.duplicate(id) },
            ),
            listOf(
                DsActItem("Copy as Markdown", "clipboard") { hooks.onCopy(ed.markdownOf(id)) },
                DsActItem("Send to a chat", "send") { hooks.onSend(ed.markdownOf(id)) },
                DsActItem("Select", "check-square") { ed.toggleSelect(id) },
            ),
            listOf(DsActItem("Delete", "trash", danger = true) { ed.delete(id) }),
        ),
    )
}

/** The selection's bar (the web's nt-selbar): how many, Copy, Send to a chat, move, Select all, Delete, Clear. Icons on the phone, so it fits. */
@Composable
private fun SelectionBar(ed: NoteEditor, hooks: NotePageHooks, phone: Boolean = dsPhone()) {
    val n = ed.selectedCount()
    Column(Modifier.fillMaxWidth().background(DsColors.Bg1)) {
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line2))
        Row(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2, vertical = DsDimens.S1), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(if (phone) 0.dp else DsDimens.S1)) {
            Text(selectedWords(n), style = DsType.Desc, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = DsDimens.S1))
            if (phone) DsIconButton("copy", "Copy as Markdown", { hooks.onCopy(ed.selectedMarkdown()) }, phone = true)
            else DsButton("Copy", { hooks.onCopy(ed.selectedMarkdown()) }, small = true, icon = "copy", hint = "Copy as Markdown")
            DsIconButton("send", "Send to a chat", { hooks.onSend(ed.selectedMarkdown()) }, phone = phone)
            DsIconButton("arrow-up", "Move up", { ed.moveSelected(-1) }, enabled = ed.canMoveSelected(-1), phone = phone)
            DsIconButton("arrow-down", "Move down", { ed.moveSelected(1) }, enabled = ed.canMoveSelected(1), phone = phone)
            if (phone) DsIconButton("check-square", "Select all", ed::selectAll, phone = true)
            else DsButton("Select all", ed::selectAll, small = true, variant = DsButtonVariant.Ghost)
            if (phone) DsIconButton("trash", "Delete the selected blocks", ed::deleteSelected, phone = true, tint = DsColors.Bad)
            else DsButton("Delete", ed::deleteSelected, small = true, variant = DsButtonVariant.GhostDanger, icon = "trash")
            DsIconButton("x", "Clear the selection", ed::clearSelection, phone = phone)
        }
    }
}

private fun styleFor(type: String, k: Float): TextStyle {
    fun st(size: Float, line: Float, weight: FontWeight = FontWeight.Normal) =
        TextStyle(fontFamily = DsType.Sans, fontSize = (size * k).sp, lineHeight = (size * line * k).sp, fontWeight = weight, color = DsColors.T1)
    return when (type) {
        "h1" -> st(NtDimens.H1, 1.3f, FontWeight.SemiBold)
        "h2" -> st(NtDimens.H2, 1.4f, FontWeight.SemiBold)
        "h3" -> st(NtDimens.H3, NtDimens.BodyLine, FontWeight.SemiBold)
        "quote" -> st(NtDimens.Body, NtDimens.BodyLine).copy(color = DsColors.T2)
        else -> st(NtDimens.Body, NtDimens.BodyLine)
    }
}

private fun placeholderFor(type: String) = when (type) {
    "h1" -> "Heading 1"; "h2" -> "Heading 2"; "h3" -> "Heading 3"; "todo" -> "To-do"; "bullet", "number" -> "List"; "quote" -> "Quote"
    else -> "Type '/' for blocks"
}

@Composable
private fun NoteBlockView(ed: NoteEditor, b: EditBlock, number: Int, readOnly: Boolean, dropOver: Boolean = false, kids: Boolean = false, picked: Boolean = false) {
    val k = LocalNoteScale.current
    // The web's .nt-text: 2 above and below every line, and a heading's margin over it (16, 12, 8).
    val top = NtDimens.TextPadV + when (b.type) { "h1" -> DsDimens.S4; "h2" -> DsDimens.S3; "h3" -> DsDimens.S2; else -> 0.dp }
    // A nested block sits one marker and gap (22 + 6) further in a level, as the web's.
    val indent = NtDimens.Pad + NtDimens.Indent * b.depth
    val body = styleFor("p", k)
    val lineH = with(androidx.compose.ui.platform.LocalDensity.current) { body.lineHeight.toDp() }
    Box(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().padding(start = indent, top = top, bottom = NtDimens.TextPadV)
                .onGloballyPositioned { ed.boxes[b.id] = it.boundsInWindow() }
                .then(if (dropOver || picked) Modifier.background(DsColors.Selected, DsDimens.ShapePill) else Modifier)
                .then(if (b.type == "quote") Modifier.height(IntrinsicSize.Min) else Modifier),
            verticalAlignment = Alignment.Top,
        ) {
            when (b.type) {
                "bullet" -> Box(Modifier.width(NtDimens.Marker).height(lineH), contentAlignment = Alignment.Center) { Box(Modifier.size(NtDimens.Bullet).clip(CircleShape).background(DsColors.T2)) }
                "number" -> Text("$number.", style = body.copy(color = DsColors.T2, textAlign = TextAlign.End), modifier = Modifier.width(NtDimens.Marker).padding(end = DsDimens.S1))
                "todo" -> Box(Modifier.width(NtDimens.Marker + DsDimens.S1).height(lineH), contentAlignment = Alignment.CenterStart) {
                    DsCheckbox(b.checked, { if (!readOnly) ed.set(b.copy(checked = it)) }, Modifier.semantics { contentDescription = if (b.checked) "Done" else "To do" })
                }
                "quote" -> Box(Modifier.padding(end = NtDimens.QuoteGap).width(NtDimens.QuoteBar).fillMaxHeight().background(DsColors.Line2))
            }
            Box(Modifier.weight(1f)) {
                when {
                    b.isText -> TextBlock(ed, b, readOnly)
                    b.type == "code" -> CodeNoteBlock(ed, b, readOnly)
                    b.type == "table" -> TableNoteBlock(ed, b, readOnly)
                    b.type == "divider" -> Box(
                        Modifier.fillMaxWidth().holdToSelect(ed, b.id, readOnly) { ed.focused = null }.padding(vertical = NtDimens.RulePad).height(DsDimens.Hairline).background(DsColors.Line2),
                    )
                }
            }
        }
        // While picking blocks, a touch anywhere on one picks it or lets it go.
        if (ed.selecting) Box(Modifier.matchParentSize().clickable(onClickLabel = if (picked) "Leave it out" else "Pick it") { ed.toggleSelect(b.id) })
        // The fold, left of the block, on a block with children: while it has the caret, and always while folded.
        if (kids && (b.folded || ed.focused == b.id)) {
            val label = if (b.folded) "Unfold" else "Fold"
            Box(
                Modifier.offset(x = indent - NtDimens.FoldW, y = top).size(NtDimens.FoldW, lineH).clip(DsDimens.ShapePill)
                    .clickable(onClickLabel = label) { ed.toggleFold(b.id) }.semantics { contentDescription = label },
                contentAlignment = Alignment.Center,
            ) { DsIcon("chevron-down", size = DsDimens.IbRowIcon, tint = DsColors.T3, modifier = Modifier.rotate(if (b.folded) -90f else 0f)) }
        }
    }
}

/** A touch does [onTap]; a hold picks the block (the start of a selection). */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Modifier.holdToSelect(ed: NoteEditor, id: String, readOnly: Boolean, onTap: () -> Unit): Modifier =
    if (readOnly) this else combinedClickable(
        interactionSource = remember { MutableInteractionSource() }, indication = null,
        onLongClickLabel = "Select", onLongClick = { ed.toggleSelect(id) }, onClick = onTap,
    )

@Composable
private fun TextBlock(ed: NoteEditor, b: EditBlock, readOnly: Boolean) {
    var style = styleFor(b.type, LocalNoteScale.current)
    if (b.type == "todo" && b.checked) style = style.copy(color = DsColors.T3, textDecoration = TextDecoration.LineThrough)
    if (ed.focused == b.id && !readOnly) {
        val fr = remember { FocusRequester() }
        BasicTextField(
            ed.value, { ed.edit(b.id, it) },
            textStyle = style, cursorBrush = SolidColor(DsColors.T1),
            // The marks are shown while editing: the source drawn styled, character for character.
            visualTransformation = { t -> TransformedText(NoteText.marked(t.text), OffsetMapping.Identity) },
            onTextLayout = { ed.spot(b.id).apply { layout = it; raw = true } },
            modifier = Modifier.fillMaxWidth().onGloballyPositioned { ed.spot(b.id).coords = it }.focusRequester(fr).onPreviewKeyEvent { e ->
                e.type == KeyEventType.KeyDown && e.key == Key.Backspace && ed.value.selection.collapsed && ed.value.selection.start == 0 && ed.backspaceAtStart(b.id)
            },
            decorationBox = { inner -> Box { if (ed.value.text.isEmpty()) Text(placeholderFor(b.type), style = style.copy(color = DsColors.T3, textDecoration = null)); inner() } },
        )
        LaunchedEffect(b.id) { fr.requestFocus() }
    } else {
        val text = remember(b.source) { NoteText.annotated(NoteText.parseSource(b.source)) }
        var laid by remember { mutableStateOf<androidx.compose.ui.text.TextLayoutResult?>(null) }
        Text(
            if (text.isEmpty()) AnnotatedString(" ") else text,
            style = style,
            onTextLayout = { laid = it; ed.spot(b.id).apply { layout = it; raw = false } },
            modifier = Modifier.fillMaxWidth().noteCodeBoxes(text) { laid }.onGloballyPositioned { ed.spot(b.id).coords = it }.holdToSelect(ed, b.id, readOnly) { ed.focus(b.id) },
        )
    }
}

@Composable
private fun CodeNoteBlock(ed: NoteEditor, b: EditBlock, readOnly: Boolean) {
    val clipboard = LocalClipboardManager.current
    val k = LocalNoteScale.current
    var langMenu by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    // The web's ds-pre: --bg0 under a --line edge, radius 8, mono 12 / 1.5.
    Column(Modifier.fillMaxWidth().padding(vertical = DsDimens.S1).clip(DsDimens.ShapeCtl).background(DsColors.Bg1).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)) {
        Row(Modifier.fillMaxWidth().padding(start = DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
            DsButton(langName(b.lang), { langMenu = true }, small = true, variant = DsButtonVariant.Ghost, icon = "code", enabled = !readOnly, hint = "Code language")
            Spacer(Modifier.weight(1f))
            DsIconButton("menu", if (b.wrap) "Stop wrapping lines" else "Wrap lines", { ed.set(b.copy(wrap = !b.wrap)) }, row = true, on = b.wrap, enabled = !readOnly)
            DsIconButton("copy", "Copy code", { clipboard.setText(AnnotatedString(b.source)) }, row = true)
            if (!readOnly) DsIconButton("trash", "Delete block", { ed.delete(b.id) }, row = true)
            Spacer(Modifier.width(DsDimens.S1))
        }
        val style = DsType.Body.merge(DsType.Figures).copy(fontFamily = DsType.Mono, fontSize = (NtDimens.CodeText * k).sp, lineHeight = (NtDimens.CodeText * NtDimens.CodeLine * k).sp)
        val scroll = if (b.wrap) Modifier else Modifier.horizontalScroll(rememberScrollState())
        Box(Modifier.fillMaxWidth().then(scroll).padding(start = DsDimens.S3, end = DsDimens.S3, bottom = DsDimens.S2)) {
            if (editing && !readOnly) {
                val fr = remember { FocusRequester() }
                BasicTextField(
                    b.source, { ed.set(b.copy(source = it.replace("\t", "  "))) }, textStyle = style, cursorBrush = SolidColor(DsColors.T1),
                    onTextLayout = { ed.spot(b.id).apply { layout = it; raw = true } },
                    modifier = Modifier.onGloballyPositioned { ed.spot(b.id).coords = it }.focusRequester(fr).then(if (b.wrap) Modifier.fillMaxWidth() else Modifier.widthIn(min = NtDimens.CodeMin)),
                    visualTransformation = { t -> TransformedText(Highlighter.highlight(t.text, findLang(b.lang)?.id ?: b.lang), OffsetMapping.Identity) },
                )
                LaunchedEffect(Unit) { fr.requestFocus() }
            } else {
                Text(
                    remember(b.source, b.lang) { Highlighter.highlight(b.source.ifEmpty { " " }, findLang(b.lang)?.id ?: b.lang) }, style = style, softWrap = b.wrap,
                    onTextLayout = { ed.spot(b.id).apply { layout = it; raw = true } },
                    modifier = Modifier.onGloballyPositioned { ed.spot(b.id).coords = it }.holdToSelect(ed, b.id, readOnly) { ed.focused = null; editing = true },
                )
            }
        }
    }
    LaunchedEffect(ed.focused) { if (ed.focused != null) editing = false }
    if (langMenu) LangSheet(b.lang, { langMenu = false }) { ed.set(b.copy(lang = it)); langMenu = false }
}

/** The full language list with its search (the web's openLangMenu). */
@Composable
private fun LangSheet(current: String, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    var q by remember { mutableStateOf("") }
    val now = findLang(current)?.id ?: current.ifEmpty { "plain" }
    DsBottomSheet(onDismiss, title = "Code language") {
        DsSearchField(q, { q = it }, Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2, vertical = DsDimens.S1), placeholder = "Search languages")
        val shown = langMatches(q)
        if (shown.isEmpty()) Text(LANG_NONE, style = DsType.Desc, modifier = Modifier.padding(DsDimens.S3))
        for (l in shown) DsListRow(
            l.name, lead = { if (l.id == now) DsIcon("check", size = DsDimens.IconRow, tint = DsColors.T1) else Spacer(Modifier.size(DsDimens.IconRow)) },
            selected = l.id == now, onClick = { onPick(l.id) },
        )
    }
}

@Composable
private fun TableNoteBlock(ed: NoteEditor, b: EditBlock, readOnly: Boolean) {
    var editingCell by remember { mutableStateOf<Pair<Int, Int>?>(null) }
    val cols = b.rows.maxOfOrNull { it.size } ?: 0
    val k = LocalNoteScale.current
    // The web's .nt-table: the full width in equal columns, one 1 px --line-2 between cells (collapsed), the head row
    // on --bg1; only where its columns would be under 40 does it scroll sideways (UAT 7c).
    Column(Modifier.fillMaxWidth().padding(vertical = NtDimens.TableMarginV)) {
        androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth()) {
        val tableW = maxOf(maxWidth, NtDimens.CellMinW * cols)
        Column(Modifier.horizontalScroll(rememberScrollState()).width(tableW).border(DsDimens.Hairline, DsColors.Line2)) {
            b.rows.forEachIndexed { r, row ->
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                    for (c in 0 until cols) {
                        val head = b.header && r == 0
                        val lastC = c == cols - 1
                        val lastR = r == b.rows.size - 1
                        Box(
                            Modifier.weight(1f).fillMaxHeight().then(if (head) Modifier.background(DsColors.Bg1) else Modifier)
                                .drawBehind {
                                    val h = DsDimens.Hairline.toPx()
                                    if (!lastC) drawLine(DsColors.Line2, Offset(size.width - h / 2, 0f), Offset(size.width - h / 2, size.height), h)
                                    if (!lastR) drawLine(DsColors.Line2, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h)
                                }
                                .padding(horizontal = DsDimens.S2, vertical = NtDimens.CellPadV),
                        ) {
                            val st = styleFor("p", k).copy(fontWeight = if (head) FontWeight.SemiBold else FontWeight.Normal)
                            val src = row.getOrElse(c) { "" }
                            // A cell reads as formatted text (bold, ~~struck~~, links) like a paragraph does, and shows its marks while it is edited.
                            if (readOnly || editingCell != r to c) {
                                val text = remember(src) { NoteText.annotated(NoteText.parseSource(src)) }
                                var laid by remember { mutableStateOf<androidx.compose.ui.text.TextLayoutResult?>(null) }
                                Text(
                                    text, style = st, onTextLayout = { laid = it },
                                    modifier = Modifier.fillMaxWidth().heightIn(min = NtDimens.CellMin).noteCodeBoxes(text) { laid }.holdToSelect(ed, b.id, readOnly) { editingCell = r to c },
                                )
                            }
                            else {
                                val focus = remember { FocusRequester() }
                                var had by remember { mutableStateOf(false) }
                                BasicTextField(
                                    src,
                                    { v -> ed.set(b.copy(rows = b.rows.mapIndexed { ri, rr -> if (ri != r) rr else List(cols) { ci -> if (ci == c) v else rr.getOrElse(ci) { "" } } })) },
                                    textStyle = st, cursorBrush = SolidColor(DsColors.T1),
                                    visualTransformation = { t -> TransformedText(NoteText.marked(t.text), OffsetMapping.Identity) },
                                    modifier = Modifier.fillMaxWidth().focusRequester(focus).onFocusChanged {
                                        if (it.isFocused) had = true else if (had && editingCell == r to c) editingCell = null
                                    },
                                )
                                LaunchedEffect(Unit) { focus.requestFocus() }
                            }
                        }
                    }
                }
            }
        }
        }
        // Its buttons only while a cell is being edited, as the web's (.nt-table-wrap:focus-within .nt-tbar).
        if (!readOnly && editingCell != null) Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = DsDimens.S1 + DsDimens.S05),
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05),
        ) {
            DsButton("Row", { ed.set(b.copy(rows = b.rows + listOf(List(cols) { "" }))) }, small = true, icon = "plus", hint = "Add a row")
            DsButton("Column", { if (cols < 20) ed.set(b.copy(rows = b.rows.map { it + "" })) }, small = true, icon = "plus", enabled = cols < 20, hint = "Add a column")
            DsButton("Row", { ed.set(b.copy(rows = b.rows.dropLast(1))) }, small = true, icon = "minus", enabled = b.rows.size > 1, hint = "Remove the last row")
            DsButton("Column", { ed.set(b.copy(rows = b.rows.map { it.dropLast(1) })) }, small = true, icon = "minus", enabled = cols > 1, hint = "Remove the last column")
            DsButton(if (b.header) "Header row: on" else "Header row", { ed.set(b.copy(header = !b.header)) }, small = true, icon = if (b.header) "check" else null)
            DsButton("Delete table", { ed.delete(b.id) }, small = true, variant = DsButtonVariant.GhostDanger, icon = "trash")
        }
    }
}
