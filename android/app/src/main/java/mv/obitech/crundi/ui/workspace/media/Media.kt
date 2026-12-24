package mv.obitech.crundi.ui.workspace.media

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.Text
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsSearch
import mv.obitech.crundi.ui.ds.DsSearchField
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.rememberDsSearch
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.paneDragSource
import mv.obitech.crundi.ui.workspace.PickedFile
import mv.obitech.crundi.ui.workspace.formatSize
import mv.obitech.crundi.ui.workspace.rememberFilePicker
import mv.obitech.crundi.ui.workspace.rememberToast

/*
 * The Media tab (docs/design-system.md, Patterns, Media; spec 7c 3.3), as the web's crundi-media.js: the kinds,
 * the search, This project or All, "…" with what it shows, Upload; then the tiles. The same, without the kinds, the
 * scope and "…", is one card's or idea's media in a dialog (MediaDialog).
 */

/** What is being sent: the [i]th of [n], where to in words (" to Harbour, the open project"), and [project] (null: none). */
@Immutable
data class MediaUpload(val i: Int, val n: Int, val where: String = "", val project: String? = null)

/** Where the screen stands: the tab, the map's or the board's own media (kinds, no scope), or one card's or idea's. */
enum class MediaMode { Tab, Some, One }

@Immutable
data class MediaState(
    val project: String? = null,
    val items: List<MediaItem>? = null,
    val error: String? = null,
    val type: MediaType = MediaType.All,
    val show: MediaShow = MediaShow.Everything,
    /** True: this project (and the unscoped ones); false: every project. */
    val thisProject: Boolean = true,
    /** The open project's name, for the words of an upload while All is shown. */
    val projectName: String? = null,
    val uploading: MediaUpload? = null,
    /** What the last upload could not send, said with Retry. */
    val uploadFailed: String? = null,
    /** What did not go up, one for each project it was meant for, said with Retry here (the web's failsHere). */
    val uploadFails: List<MediaUpFail> = emptyList(),
) {
    /** All of every project is shown (no project open, or All chosen): the tiles say each one's project. */
    val allShown: Boolean get() = project == null || !thisProject
    fun shown(query: String): List<MediaItem> = items.orEmpty().filter { type.has(it) && mediaMatches(it, query) }
}

/** What the screen asks of whoever holds it. */
@Immutable
data class MediaCallbacks(
    val onType: (MediaType) -> Unit = {},
    val onShow: (MediaShow) -> Unit = {},
    val onScope: (Boolean) -> Unit = {},
    val onUpload: () -> Unit = {},
    val onRetryUpload: () -> Unit = {},
    /** Retry for one of [MediaState.uploadFails]: to the project it was meant for. */
    val onRetryUploadOf: (MediaUpFail) -> Unit = {},
    val onDismissUpload: () -> Unit = {},
    val onOpen: (List<MediaItem>, Int) -> Unit = { _, _ -> },
    val onDownload: (MediaItem) -> Unit = {},
    val onCopyPath: (MediaItem) -> Unit = {},
    val onGo: ((MediaItem) -> Unit)? = null,
    val onDelete: (MediaItem) -> Unit = {},
    val onRetry: () -> Unit = {},
)

/**
 * The tab's screen. [mode]: the tab, or the same in a dialog. [menuFor]: an item's menu open at the start (pictures).
 */
@Composable
fun MediaScreen(
    state: MediaState,
    modifier: Modifier = Modifier,
    cb: MediaCallbacks = MediaCallbacks(),
    search: DsSearch = rememberDsSearch(),
    mode: MediaMode = MediaMode.Tab,
    menuFor: String? = null,
    phone: Boolean = dsPhone(),
) = DsTheme {
    var menu by remember { mutableStateOf(menuFor) }
    var deleting by remember { mutableStateOf<MediaItem?>(null) }
    BoxWithConstraints(modifier.fillMaxSize().then(if (mode == MediaMode.Tab) Modifier.background(DsColors.Bg0) else Modifier)) {
        val narrow = phone || maxWidth < MdDimens.Narrow
        val scopeFolds = maxWidth < MdDimens.ScopeFold
        val uploadIcon = maxWidth < MdDimens.UploadIcon
        val tab = mode == MediaMode.Tab
        val scopeShown = tab && state.project != null
        Column(Modifier.fillMaxSize()) {
            if (tab) DsPageBar(
                "Media", search = search, searchHint = "Search media", phone = phone,
                left = { Kinds(state.type, narrow, cb.onType) },
                actions = {
                    if (scopeShown && !scopeFolds) DsSegmented(listOf("This project", "All"), if (state.thisProject) 0 else 1, { cb.onScope(it == 0) })
                    MoreMenu(state, scopeShown && scopeFolds, cb, phone)
                    UploadButton(uploadIcon, state, cb.onUpload)
                },
            ) else Row(
                Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2, vertical = DsDimens.S2), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                if (mode == MediaMode.Some) Kinds(state.type, narrow, cb.onType)
                DsSearchField(search.query, { search.query = it }, Modifier.weight(1f), placeholder = "Search media")
                UploadButton(uploadIcon, state, cb.onUpload)
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                Tiles(state, search.text, mode, narrow, phone, cb, menu, { menu = it }, { deleting = it })
            }
        }
    }
    deleting?.let { m ->
        val w = mediaWhere(m)
        DsAsk(
            DsAskSpec(
                "Delete “${m.originalName.ifBlank { "Untitled" }}”?",
                body = "The file goes from Media" + (if (w != null && !w.gone) " and from its ${w.what}" else "") + ". This cannot be undone.",
                confirm = "Delete", danger = true,
            ),
            onOk = { deleting = null; cb.onDelete(m) }, onCancel = { deleting = null }, icon = "trash",
        )
    }
}

/** The kinds: a segment, or under 560 a select. */
@Composable
private fun Kinds(type: MediaType, narrow: Boolean, onType: (MediaType) -> Unit) {
    if (!narrow) {
        DsSegmented(MediaType.entries.map { it.label }, type.ordinal, { onType(MediaType.entries[it]) })
        return
    }
    // The web's md-ksel: a select 132 wide, 32 high, the chevron at its end.
    DsSelect(
        type.key, MediaType.entries.map { DsOption(it.key, it.label) }, { k -> MediaType.entries.firstOrNull { it.key == k }?.let(onType) },
        Modifier.width(MdDimens.KindSelW), label = "Kind", height = DsDimens.HCtl,
    )
}

/** "…": This project and All when they are folded away, then what it shows. */
@Composable
private fun MoreMenu(state: MediaState, scopeIn: Boolean, cb: MediaCallbacks, phone: Boolean) {
    var open by remember { mutableStateOf(false) }
    Box {
        DsIconButton("more", "More", { open = true }, open = open, phone = phone, on = if (state.show != MediaShow.Everything) true else null)
        DsActionMenu(
            open, { open = false }, title = "Show", alignEnd = true,
            items = dsActs(
                if (scopeIn) listOf(
                    DsActItem("This project", ticked = state.thisProject) { cb.onScope(true) },
                    DsActItem("All projects", ticked = !state.thisProject) { cb.onScope(false) },
                ) else emptyList(),
                MediaShow.entries.map { s -> DsActItem(s.label, ticked = s == state.show) { cb.onShow(s) } },
            ),
        )
    }
}

/** Upload, the one primary: its icon alone under 400. While it sends, it waits. */
@Composable
private fun UploadButton(iconOnly: Boolean, state: MediaState, onUpload: () -> Unit) {
    // While it sends it waits: a second press sends nothing twice (F37, nit 15).
    DsButton("Upload", onUpload, variant = DsButtonVariant.Primary, small = true, icon = "upload", iconOnly = iconOnly, hint = "Upload" + mediaDestWords(state.allShown, state.projectName), busy = state.uploading != null)
}

@Composable
private fun Tiles(
    state: MediaState, query: String, mode: MediaMode, narrow: Boolean, phone: Boolean, cb: MediaCallbacks,
    menu: String?, onMenu: (String?) -> Unit, onDelete: (MediaItem) -> Unit,
) {
    val items = state.items
    val one = mode == MediaMode.One
    when {
        items == null && state.error != null -> DsFailed("Could not load the media: ${state.error}", cb.onRetry)
        items == null -> DsLoading()
        else -> {
            val shown = state.shown(query)
            val pad = if (phone) DsPageDimens.PadPhone else DsPageDimens.Pad
            val gapH: Dp = if (narrow) MdDimens.GapNarrow else MdDimens.GapCol
            val gapV: Dp = if (narrow) MdDimens.GapNarrow else MdDimens.GapRow
            LazyVerticalGrid(
                if (narrow) GridCells.Fixed(3) else GridCells.Adaptive(MdDimens.TileMin),
                Modifier.fillMaxSize(), contentPadding = PaddingValues(pad),
                horizontalArrangement = Arrangement.spacedBy(gapH), verticalArrangement = Arrangement.spacedBy(gapV),
            ) {
                // What is said over the tiles: an upload on its way, one that failed, a refresh that failed.
                state.uploading?.let { u ->
                    item("up", span = { GridItemSpan(maxLineSpan) }) { DsAlertLine(DsAlertTone.Info, mediaUploadWords(u.i, u.n, u.where), icon = "upload") }
                }
                state.uploadFailed?.let { f ->
                    item("upfail", span = { GridItemSpan(maxLineSpan) }) { DsAlertLine(DsAlertTone.Bad, f, actionLabel = "Retry", onAction = cb.onRetryUpload) }
                }
                for (f in state.uploadFails) item("upfail:" + f.project.orEmpty(), span = { GridItemSpan(maxLineSpan) }) {
                    DsAlertLine(DsAlertTone.Bad, f.text, actionLabel = "Retry", onAction = { cb.onRetryUploadOf(f) })
                }
                if (state.error != null) item("err", span = { GridItemSpan(maxLineSpan) }) {
                    DsAlertLine(DsAlertTone.Bad, "Could not refresh the media: ${state.error}", actionLabel = "Retry", onAction = cb.onRetry)
                }
                if (shown.isEmpty()) item("empty", span = { GridItemSpan(maxLineSpan) }) {
                    val title = mediaEmptyTitle(query, state.type, if (mode == MediaMode.Tab) state.show else MediaShow.Everything, state.allShown, items.isNotEmpty(), one)
                    when {
                        query.isNotBlank() -> DsEmpty(title, icon = "search", fill = false)
                        items.isEmpty() && one -> DsEmpty(title, icon = "paperclip", body = "Upload files to attach them here.", action = "Upload", onAction = cb.onUpload, fill = false)
                        items.isEmpty() -> DsEmpty(title, icon = "images", body = "Upload files. Pictures put on a card or an idea show here too.", action = "Upload", onAction = cb.onUpload, fill = false)
                        else -> DsEmpty(title, icon = state.type.icon, fill = false)
                    }
                }
                items(shown, key = { it.id }) { m ->
                    Tile(m, state.allShown && mode == MediaMode.Tab, narrow, menu == m.id, { onMenu(if (it) m.id else null) }, { cb.onOpen(shown, shown.indexOf(m)) }, cb, onDelete)
                }
            }
        }
    }
}

/**
 * A tile: the square (the picture filling it, or the kind's icon over its extension), the name and the size under
 * it (with the project when All is shown), "…". A touch opens the viewer; "…" or a touch held opens its menu. In a
 * workbench pane it is held and dragged onto a chat or a terminal for its path.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Tile(
    m: MediaItem, withProject: Boolean, narrow: Boolean, menuOpen: Boolean, onMenu: (Boolean) -> Unit, onOpen: () -> Unit,
    cb: MediaCallbacks, onDelete: (MediaItem) -> Unit,
) {
    val name = m.originalName.ifBlank { "Untitled" }
    Column(Modifier.paneDragSource("media", m.path, name), verticalArrangement = Arrangement.spacedBy(if (narrow) DsDimens.S1 else DsDimens.S2)) {
        Box(
            Modifier.fillMaxWidth().aspectRatio(1f).clip(DsDimens.ShapeCtl).background(DsColors.Bg0).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)
                .combinedClickable(role = Role.Button, onClickLabel = "Open $name", onLongClickLabel = "More for $name", onLongClick = { onMenu(true) }, onClick = onOpen),
            contentAlignment = Alignment.Center,
        ) {
            val img = if (m.kind == "image") rememberServerImage(m.rawPath, maxPx = 400) else null
            if (img != null) Image(img, contentDescription = name, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            else MediaFace(m, MdDimens.FaceIcon, DsType.Meta.merge(DsType.Figures))
        }
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            Column(Modifier.weight(1f)) {
                Text(name, style = DsType.Desc.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis)
                val size = formatSize(m.size)
                val proj = if (withProject) m.projectName?.ifBlank { null } ?: m.project ?: "No project" else null
                Text(
                    buildAnnotatedString {
                        if (size.isNotEmpty()) withStyle(SpanStyle(fontFamily = DsType.Mono, fontFeatureSettings = DsType.Tabular)) { append(size) }
                        if (proj != null) append((if (size.isNotEmpty()) " · " else "") + proj)
                    },
                    style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            Box {
                DsIconButton("more", "More for $name", { onMenu(true) }, row = true, open = menuOpen)
                DsActionMenu(menuOpen, { onMenu(false) }, title = name, alignEnd = true, items = tileActs(m, cb, onDelete))
            }
        }
    }
}

/** A tile's menu: Download, Copy path, Go to the card or the idea (off when it was deleted), Delete last. */
fun tileActs(m: MediaItem, cb: MediaCallbacks, onDelete: (MediaItem) -> Unit) = dsActs(
    listOfNotNull(
        DsActItem("Download", "download") { cb.onDownload(m) },
        if (m.path.isNotEmpty()) DsActItem("Copy path", "copy") { cb.onCopyPath(m) } else null,
        mediaWhere(m)?.takeIf { cb.onGo != null }?.let { w -> DsActItem(w.go, w.icon, why = if (w.gone) w.text else null) { cb.onGo?.invoke(m) } },
    ),
    listOf(DsActItem("Delete", "trash", danger = true) { onDelete(m) }),
)

/** The kind's icon over its extension in mono, where there is no picture. */
@Composable
internal fun MediaFace(m: MediaItem, icon: Dp, ext: androidx.compose.ui.text.TextStyle) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        DsIcon(mediaIcon(m.kind), size = icon, tint = DsColors.T3)
        val x = m.ext.removePrefix(".").lowercase().ifEmpty { if (m.kind == "pdf") "pdf" else "" }
        if (x.isNotEmpty()) Text(x, style = ext, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// ─── With live data ───

/**
 * Sends [files] one after another, saying "Uploading 2 of 5 …" as it goes, then a toast; what failed is kept with
 * why, for Retry. [link] attaches them to a card or an idea.
 */
/**
 * An upload goes on when the page is left: it runs outside the page (in the main thread, where its toast is said),
 * so leaving never stops it without a word (F37, nit 7).
 */
internal fun mediaSend(block: suspend () -> Unit) { mv.obitech.crundi.ui.planning.PlanningScope.launch(kotlinx.coroutines.Dispatchers.Main) { block() } }

/** What did not go up to one project ([project], null: unscoped), with why. */
@Immutable
class MediaUpFail internal constructor(val project: String?, internal val files: List<Pair<PickedFile, String>>) {
    val text: String get() = mediaFailWords(files.map { it.first.name to it.second })
}

/**
 * Sends files one after another, saying "Uploading 2 of 5 …" as it goes, then a toast. Each lot goes to the project
 * it was picked for, though another may be open by then; what failed is kept for that project, with why, and Retry
 * sends it there again (the web's). One lot at a time: a Retry while one is going waits for it.
 */
internal class MediaSender(
    private val upload: suspend (PickedFile, String?) -> Unit,
    private val toast: (String) -> Unit, private val after: () -> Unit,
) {
    var uploading by mutableStateOf<MediaUpload?>(null)
        private set
    var fails by mutableStateOf<List<MediaUpFail>>(emptyList())
        private set
    private val one = Mutex()
    /** The page that shows what failed is open; left, a failure is said in a toast instead, with why (F74). */
    @Volatile var onScreen = true

    /** What failed, said where it was meant to go: every project's while All is shown. */
    fun here(project: String?, all: Boolean): List<MediaUpFail> = if (all) fails else fails.filter { it.project == project }

    suspend fun retry(f: MediaUpFail) {
        fails = fails - f
        send(f.files.map { it.first }, f.project)
    }

    suspend fun send(files: List<PickedFile>, project: String?) {
        if (files.isEmpty()) return
        one.withLock {
            val bad = mutableListOf<Pair<PickedFile, String>>()
            var done = 0
            files.forEachIndexed { i, f ->
                uploading = MediaUpload(i + 1, files.size, project = project)
                runCatching { upload(f, project) }.onSuccess { done++ }.onFailure { bad += f to errorText(it) }
            }
            uploading = null
            if (bad.isNotEmpty()) {
                // One for each place: what failed there before and was not tried again is in it.
                val before = fails.filter { it.project == project }
                fails = fails - before.toSet() + MediaUpFail(project, before.flatMap { it.files } + bad)
                if (!onScreen) toast(mediaFailWords(bad.map { it.first.name to it.second }))
            }
            if (done > 0) toast("Uploaded " + mediaPlural(done, "file"))
            after()
        }
    }
}

/** Goes to the card or the idea an item is linked to: its project first, then the board or the map, which opens it. */
@Composable
fun rememberMediaGo(): (MediaItem) -> Unit {
    val services = LocalAppServices.current
    val nav = LocalNavigator.current
    val toast = rememberToast()
    return remember(services, nav) {
        go@{ m: MediaItem ->
            val l = m.link
            when {
                l == null || l.type.isEmpty() -> Unit
                m.linkStatus == "deleted" -> toast("The original was deleted")
                else -> {
                    val shell = services.shell.state.value
                    val p = m.project
                    if (p != null && p != shell.currentProject) {
                        if (shell.projects.any { it.alias == p }) services.shell.selectProject(p) else { toast("Source project not available"); return@go }
                    }
                    if (l.type == "node") { mv.obitech.crundi.ui.planning.MindMapFocus.pending = l.nodeId; nav.area(mv.obitech.crundi.ui.shell.Area.MindMap) }
                    else { mv.obitech.crundi.ui.planning.KanbanOpen.taskId = l.taskId; nav.area(mv.obitech.crundi.ui.shell.Area.Kanban) }
                }
            }
        }
    }
}

/** The project open when Upload was pressed (null: none). */
private class MediaPickFor(val project: String?)

/** The Media tab with live data (loaded again when the server says media changed). */
@Composable
fun MediaRoute() {
    val services = LocalAppServices.current
    val api = services.api
    val ctx = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val toast = rememberToast()
    val scope = rememberCoroutineScope()
    val shell = services.shell.state.collectAsStateWithLifecycle().value
    val project = shell.currentProject
    val projectName = shell.project?.let { it.name.ifBlank { it.alias } }
    var state by remember(project) { mutableStateOf(MediaState(project = project, thisProject = project != null)) }
    val search = rememberDsSearch()
    var reload by remember { mutableIntStateOf(0) }
    var viewing by remember { mutableStateOf<Pair<List<MediaItem>, Int>?>(null) }
    LaunchedEffect(project, state.show, state.thisProject, reload) {
        runCatching { api.media.list(project = if (state.thisProject) project else null, kind = state.show.key) }
            .onSuccess { state = state.copy(items = it, error = null) }
            // Left before it came: nothing failed, so nothing is said (F37, nit 7).
            .onFailure { if (it is kotlinx.coroutines.CancellationException) throw it; state = state.copy(error = errorText(it)) }
    }
    LaunchedEffect(api) { api.events.changes("media").collect { reload++ } }
    // Kept when another project is opened: an upload on its way goes on to its own, and what failed stays for its Retry.
    val sender = remember(api) {
        MediaSender(upload = { f, p -> api.media.upload(f.name, f.size, project = p, open = f.open) }, toast = toast, after = { reload++ })
    }
    DisposableEffect(sender) { sender.onScreen = true; onDispose { sender.onScreen = false } }
    // An upload goes to the project open when Upload was pressed, as the web's, though another is open when the files come.
    var pickFor by remember { mutableStateOf<MediaPickFor?>(null) }
    val pick = rememberFilePicker { files ->
        val to = pickFor ?: MediaPickFor(project)
        pickFor = null
        mediaSend { sender.send(files, to.project) }
    }
    val go = rememberMediaGo()
    // Said as it stands now: another project may have been opened, or All shown, since the files were picked.
    val uploading = sender.uploading?.let { u -> u.copy(where = mediaUploadWhere(u.project, project, state.allShown) { to -> shell.projects.firstOrNull { it.alias == to }?.name?.ifBlank { null } ?: to }) }
    MediaScreen(
        state.copy(projectName = projectName, uploading = uploading, uploadFails = sender.here(project, state.allShown)), search = search,
        cb = MediaCallbacks(
            onType = { state = state.copy(type = it) },
            onShow = { state = state.copy(show = it, items = null) },
            onScope = { state = state.copy(thisProject = it && project != null, items = null) },
            onUpload = { if (sender.uploading == null) { pickFor = MediaPickFor(project); pick() } },
            onRetryUploadOf = { f -> mediaSend { sender.retry(f) } },
            onOpen = { list, i -> viewing = list to i },
            onDownload = { m -> scope.launch { saveMedia(ctx, m, api, toast) } },
            onCopyPath = { clipboard.setText(AnnotatedString(it.path)); toast("Path copied") },
            onGo = go,
            onDelete = { m -> scope.launch { runCatching { api.media.delete(m.id) }.onSuccess { toast("Deleted"); reload++ }.onFailure { toast("Could not delete it: " + errorText(it)) } } },
            onRetry = { reload++ },
        ),
    )
    viewing?.let { (list, i) -> MediaViewer(list, i, onClose = { viewing = null }, onGo = { viewing = null; go(it) }) }
}

/** One media item by its id (the media/item/<id> route, opened from elsewhere): the viewer on it alone. */
@Composable
fun MediaViewRoute(id: String) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val go = rememberMediaGo()
    var item by remember(id) { mutableStateOf<MediaItem?>(null) }
    var error by remember(id) { mutableStateOf<String?>(null) }
    LaunchedEffect(id) {
        runCatching { api.media.list(project = null).firstOrNull { it.id == id } }
            .onSuccess { if (it == null) error = "This media file is gone. It may have been deleted." else item = it }
            .onFailure { error = errorText(it) }
    }
    DsTheme {
        val m = item
        when {
            m != null -> MediaViewerScreen(listOf(m), 0, {}, onClose = { nav.back() }, onGo = { go(it) })
            error != null -> Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                DsPageBar("Media", onBack = { nav.back() })
                DsEmpty(error!!, icon = "images")
            }
            else -> Box(Modifier.fillMaxSize().background(DsColors.Bg0)) { DsLoading() }
        }
    }
}
