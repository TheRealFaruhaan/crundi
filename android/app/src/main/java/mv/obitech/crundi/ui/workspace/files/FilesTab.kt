package mv.obitech.crundi.ui.workspace.files

import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import mv.obitech.crundi.ui.ds.DsFailed
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.isMetaPressed
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import mv.obitech.crundi.api.model.Crumb
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * The Files tab (build spec 7b, F1 to F14): on a phone the folder or the open file, one at a time; from 900 dp of
 * its own width the tree or the list on the left and the open files in tabs on the right. It draws the [store] and
 * asks it to act; nothing here loads, and nothing here moves by itself.
 */
@Composable
fun FilesTab(store: FilesStore, phone: Boolean, modifier: Modifier = Modifier, inPane: Boolean = false) {
    val drag = remember(store, inPane) { FileDragState(store, inPane) }
    var corner by remember { mutableStateOf(Offset.Zero) }
    BoxWithConstraints(modifier.fillMaxSize().background(DsColors.Bg0).onGloballyPositioned { corner = it.positionInWindow() }) {
        val wide = maxWidth >= FilesDimens.Wide
        if (store.wide != wide) store.wide = wide
        val room = maxWidth
        val doc = store.doc
        BackHandler(enabled = store.picking || store.query.isNotEmpty() || (!wide && store.showing && doc != null)) {
            when {
                store.picking -> store.stopPicking()
                !wide && store.showing && doc != null -> store.close(doc) { store.showing = false }
                else -> store.clearSearch()
            }
        }
        if (!wide && store.showing && doc != null) FileScreen(store, doc, phone, onBack = { store.close(doc) { store.showing = false } })
        else Column(Modifier.fillMaxSize()) {
            if (store.picking && phone) PickBar(store) else FilesBar(store, drag, wide, phone, room)
            if (wide) Row(Modifier.weight(1f)) {
                Column(Modifier.width(FilesDimens.LeftW).fillMaxHeight()) { FilesList(store, drag, phone, Modifier.weight(1f)); FilesFoot(store, phone) }
                Box(Modifier.width(DsDimens.Hairline).fillMaxHeight().background(DsColors.Line))
                FilesRight(store, Modifier.weight(1f))
            } else {
                if (store.project != null && !store.picking && store.folder?.inside != false) SearchField(store, Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2))
                FilesList(store, drag, phone, Modifier.weight(1f))
                FilesFoot(store, phone)
            }
        }
        if (drag.ghost) FileGhost(drag, Modifier.offset { IntOffset((drag.finger.x - corner.x - DsDimens.S8.toPx()).toInt(), (drag.finger.y - corner.y - DsDimens.S8.toPx() * 2).toInt()) })
        FilesLayers(store, phone) { corner }
    }
}

// ─── The bar ───

private fun Modifier.barLine(): Modifier = drawBehind { val h = DsDimens.Hairline.toPx(); drawRect(DsColors.Line, Offset(0f, size.height - h), Size(size.width, h)) }

@Composable
private fun FilesBar(store: FilesStore, drag: FileDragState, wide: Boolean, phone: Boolean, room: androidx.compose.ui.unit.Dp) {
    val f = store.folder
    val outside = f != null && !f.inside
    Row(
        Modifier.fillMaxWidth().heightIn(min = DsPlanningDimens.BarH).barLine().padding(start = if (phone) DsDimens.S3 else DsDimens.S4, end = if (wide) DsDimens.S3 else DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(if (phone) DsDimens.S05 else DsDimens.S1),
    ) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
            Crumbs(store, drag, wide, phone, Modifier.weight(1f, fill = false))
            val up = f?.parent
            if (store.asTree && up != null && store.lost == null) Box(Modifier.padding(start = DsDimens.S1).dropPlace(drag, up)) { DsIconButton("arrow-up", "The folder above", { store.go(up) }, row = true) }
        }
        if (wide) {
            if (!outside && store.project != null) SearchField(store, Modifier.width(minOf(FilesDimens.SearchW, room * .3f)), small = true)
            DsSegmented(listOf("Tree", "List"), if (store.tree) 0 else 1, { store.showTree(it == 0) }, icons = listOf("tree", "list"), iconOnly = true)
        }
        if (f != null && !outside && store.lost == null) {
            Box {
                DsIconButton("plus", if (store.canRename) "New file or folder" else "New file", { newMenu(store) }, open = store.menu?.anchor == "new", phone = phone)
                FileMenuAt(store, "new", phone)
            }
            DsIconButton("upload", "Upload to " + store.said(store.target()), { store.pickFiles(store.target()) }, phone = phone)
        }
        DsIconButton("refresh", "Refresh", store::refresh, phone = phone, enabled = store.project != null)
    }
}

/** On the phone while files are chosen: how many, and all of them. */
@Composable
private fun PickBar(store: FilesStore) = Row(
    Modifier.fillMaxWidth().heightIn(min = DsPlanningDimens.BarH).barLine().padding(start = DsDimens.S1, end = DsDimens.S2),
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
) {
    DsIconButton("arrow-left", "Back to the list", store::stopPicking, phone = true)
    Text("${store.chosen.size} selected", style = FilesDimens.HeadName, modifier = Modifier.weight(1f).semantics { heading() })
    DsIconButton("check-square", if (store.allChosen) "Select none" else "Select all", store::all, phone = true)
}

@Composable
private fun SearchField(store: FilesStore, modifier: Modifier, small: Boolean = false) = DsSmallField(
    store.query, store::search, modifier, placeholder = "Search files and folders", leading = "search",
    height = if (small) DsPlanningDimens.Field28 else DsPlanningDimens.Field32,
    keyboard = androidx.compose.foundation.text.KeyboardOptions(autoCorrectEnabled = false, imeAction = androidx.compose.ui.text.input.ImeAction.Search),
    actions = androidx.compose.foundation.text.KeyboardActions(onSearch = { store.runSearch(0) }),
    trailing = if (store.query.isEmpty()) null else { { DsIconButton("x", "Clear the search", { store.clearSearch() }, row = true) } },
)

/** The way down to this folder; its end stays in sight. A step takes a dragged row, as the row of its folder does. */
@Composable
private fun Crumbs(store: FilesStore, drag: FileDragState, wide: Boolean, phone: Boolean, modifier: Modifier) {
    val (above, steps) = crumbsOf(store, wide)
    val scroll = rememberScrollState(Int.MAX_VALUE)
    LaunchedEffect(steps, scroll.maxValue) { scroll.scrollTo(scroll.maxValue) }
    val style = (if (phone) FilesDimens.NamePhone else FilesDimens.Name)
    Row(modifier.horizontalScroll(scroll), verticalAlignment = Alignment.CenterVertically) {
        @Composable fun slash() = Text("/", style = style.copy(color = DsColors.T3), modifier = Modifier.padding(horizontal = DsPlanningDimens.CrumbGap))
        if (above.isNotEmpty()) {
            Box {
                Text("…", style = style.copy(color = DsColors.T2), modifier = Modifier.semantics { contentDescription = "The folders above" }.clickable(interactionSource = null, indication = null, role = Role.Button) {
                    store.menu = FileMenu("above", "The folders above", above.reversed().map { c -> FileMenuItem(c.name.ifEmpty { "/" }, "folder") { store.go(c.path) } })
                })
                FileMenuAt(store, "above", phone, alignEnd = false)
            }
            slash()
        }
        steps.forEachIndexed { i, c ->
            if (i > 0) slash()
            val last = i == steps.lastIndex
            val lit = drag.over == c.path
            Text(
                c.name.ifEmpty { "/" },
                style = style.copy(color = if (last || lit) DsColors.T1 else DsColors.T2, fontWeight = if (last) FontWeight.Medium else FontWeight.Normal),
                maxLines = 1, softWrap = false,
                modifier = Modifier.then(if (last) Modifier.semantics { heading() } else Modifier.dropPlace(drag, c.path))
                    .background(if (lit) DsColors.Bg3 else androidx.compose.ui.graphics.Color.Transparent, DsDimens.ShapeKbd)
                    .clickable(interactionSource = null, indication = null, role = Role.Button) { if (last && store.query.isEmpty()) store.refresh() else store.go(c.path) },
            )
        }
    }
}

/** The steps shown, and the folders above the project that a narrow bar keeps behind "…". A collaborator has none above. */
internal fun crumbsOf(store: FilesStore, wide: Boolean): Pair<List<Crumb>, List<Crumb>> {
    val f = store.folder
    val lost = store.lost
    var all = f?.crumbs.orEmpty()
    if (lost != null) all = (if (f != null && underPath(f.path, lost) && !samePath(f.path, lost)) all else emptyList()) + Crumb(baseName(lost), lost)
    if (all.isEmpty()) return emptyList<Crumb>() to listOfNotNull(f?.let { Crumb(it.path.ifEmpty { "/" }, it.path) })
    var above = if (f == null || f.root.isEmpty()) emptyList() else all.filter { underPath(it.path, f.root) && !samePath(it.path, f.root) }
    if (above.size == all.size) above = emptyList()
    val steps = all.drop(above.size)
    return if (store.confined) emptyList<Crumb>() to steps else if (wide) emptyList<Crumb>() to above + steps else above to steps
}

// ─── The list ───

@Composable
private fun FilesList(store: FilesStore, drag: FileDragState, phone: Boolean, modifier: Modifier) {
    // A place of its own for each folder: gone into, it starts at its top; come back to, it is where it was.
    val list = rememberLazyListState()
    val where = store.folder?.path
    var was by remember { mutableStateOf(where) }
    LaunchedEffect(where) { if (was != where) { was = where; list.scrollToItem(0) } }
    val rows = store.rows
    val f = store.folder
    val hits = store.found
    val focus = remember { FocusRequester() }
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    // The outline is the keyboard's: a finger that leaves focus here is not shown one.
    val keys = androidx.compose.ui.platform.LocalInputModeManager.current.inputMode == androidx.compose.ui.input.InputMode.Keyboard
    val note = when {
        hits != null && hits.items.isNotEmpty() -> matchWords(hits)
        hits == null && f != null && !f.inside -> "Outside this project. Search, New file and Upload work inside it."
        else -> null
    }
    var at by remember { mutableStateOf<LayoutCoordinates?>(null, androidx.compose.runtime.neverEqualPolicy()) }
    Column(modifier.fillMaxWidth()) {
        // The folder on show could not be looked at again: its rows stay, why over them, with Retry (F77).
        store.stale?.let { why ->
            DsAlertLine(DsAlertTone.Bad, "Could not refresh the folder: " + why.trim().trimEnd('.'), Modifier.fillMaxWidth().padding(horizontal = if (phone) DsDimens.S3 else DsDimens.S4, vertical = DsDimens.S2), actionLabel = "Retry", onAction = { store.refresh() }, icon = "alert-circle")
        }
        if (note != null) Text(note, style = FilesDimens.Sub, modifier = Modifier.padding(horizontal = if (phone) DsDimens.S3 else DsDimens.S4, vertical = DsDimens.S2))
        Box(
            Modifier.weight(1f).fillMaxWidth().onGloballyPositioned { at = it }
                .onPreviewKeyEvent { e -> focused && listKey(store, e, list, rows) }
                .focusRequester(focus).focusable(interactionSource = src)
                // Held under the last row: the folder's own menu.
                .pointerInput(store) {
                    detectTapGestures(onLongPress = { p ->
                        val last = list.layoutInfo.visibleItemsInfo.lastOrNull()
                        if (last == null || (last.index == list.layoutInfo.totalItemsCount - 1 && p.y > last.offset + last.size)) spaceMenu(store, at?.takeIf { it.isAttached }?.localToWindow(p) ?: p)
                    })
                },
        ) {
            LazyColumn(Modifier.fillMaxSize(), list, contentPadding = if (phone) PaddingValues(bottom = DsDimens.S4) else PaddingValues(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S1, bottom = DsDimens.S3)) {
                items(rows, key = { it.key }, contentType = { it::class }) { r ->
                    when (r) {
                        is FileRow.Up -> FileUpRow(store, r.path, drag, phone, focused && keys && store.at == r.path)
                        is FileRow.Entry -> FileRowView(store, r, drag, phone, focused && keys && store.at == r.item.path) { runCatching { focus.requestFocus() } }
                        is FileRow.Note -> FileNoteRow(r, phone)
                    }
                }
                // A failed load: the red alert with why and Retry, as every tab's (F59), under the way up, which keeps its place (F79).
                if (store.project != null && (store.lost != null || (store.error != null && f == null))) item(key = "failed", contentType = "failed") {
                    DsFailed(dsCouldNotLoad("the folder", store.error ?: "It is not there"), { store.refresh() })
                }
            }
            Said(store)
        }
    }
    DragScroll(drag, list) { at }
}

/** Why there are no rows, in the room they would have. */
@Composable
private fun Said(store: FilesStore) {
    val f = store.folder
    val hits = store.found
    val again: @Composable RowScope.(() -> Unit) -> Unit = { run -> DsButton("Try again", run, small = true, icon = "refresh") }
    when {
        store.project == null -> DsEmpty("No project is open", icon = "folder", body = "Open one to see its files.")
        // A failed load: its red alert stands in the list (FilesList), under the folder above.
        store.lost != null || (store.error != null && f == null) -> {}
        f == null -> Quiet("Loading…")
        hits?.error != null -> DsEmpty("The search did not work", icon = "alert-circle", body = hits.error, actions = { again { store.runSearch(0) } })
        hits != null && hits.items.isEmpty() -> DsEmpty("Nothing here is called “${hits.q}”", icon = "search", body = if (hits.ignored) "Ignored files are not searched." else null)
        hits == null && store.items.isEmpty() -> DsEmpty("This folder is empty", icon = "folder", actions = if (!f.inside) null else { {
            DsButton("New file", { store.create(false, f.path) }, small = true, icon = "plus")
            DsButton("Upload", { store.pickFiles(f.path) }, small = true, icon = "upload")
        } })
    }
}

@Composable
internal fun Quiet(text: String) = Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text(text, style = DsType.Desc.copy(color = DsColors.T3)) }

/** A row held near the list's top or bottom moves the list, for as long as it is held there. */
@Composable
private fun DragScroll(drag: FileDragState, list: LazyListState, box: () -> LayoutCoordinates?) {
    val edge = with(LocalDensity.current) { FilesDimens.DragEdge.toPx() }
    if (drag.held == null) return
    LaunchedEffect(drag, list) {
        fun way(): Float {
            val b = box()?.takeIf { it.isAttached } ?: return 0f
            val p = b.windowToLocal(drag.finger)
            if (p.x < 0 || p.x > b.size.width || p.y < 0 || p.y > b.size.height) return 0f
            return if (p.y < edge) -(edge - p.y) else if (p.y > b.size.height - edge) p.y - (b.size.height - edge) else 0f
        }
        snapshotFlow { drag.finger; way() != 0f }.collect { near ->
            while (near && way() != 0f) { withFrameNanos { }; list.scrollBy(way() / 4); drag.move(drag.finger); if (!list.canScrollForward && !list.canScrollBackward) break }
        }
    }
}

/** The list's keys, as a desktop's: the arrows go and Enter opens, Shift chooses as it goes, F2 renames, Delete asks. */
internal fun listKey(store: FilesStore, e: KeyEvent, list: LazyListState?, rows: List<FileRow>): Boolean {
    if (e.type != KeyEventType.KeyDown) return false
    val stops = rows.filter { it !is FileRow.Note }
    if (stops.isEmpty()) return false
    fun path(r: FileRow) = when (r) { is FileRow.Up -> r.path; is FileRow.Entry -> r.item.path; is FileRow.Note -> "" }
    val i = stops.indexOfFirst { path(it) == store.at }
    val here = stops.getOrNull(i) as? FileRow.Entry
    fun go(n: Int): Boolean {
        val r = stops[n.coerceIn(0, stops.lastIndex)]
        store.at = path(r)
        if (r is FileRow.Entry) { if (e.isShiftPressed) store.range(r.item.path) else if (!store.picking) store.one(r.item.path) } else store.choose(emptyList())
        list?.let { l ->
            val at = rows.indexOf(r)
            val seen = l.layoutInfo.visibleItemsInfo
            if (seen.isNotEmpty() && (at <= seen.first().index || at >= seen.last().index)) l.requestScrollToItem((if (at <= seen.first().index) at else at - seen.size + 2).coerceAtLeast(0))
        }
        return true
    }
    if (e.isCtrlPressed || e.isMetaPressed) {
        val on = store.chosen.ifEmpty { listOfNotNull(here?.item?.path) }
        when (e.key) {
            Key.A -> store.choose(stops.filterIsInstance<FileRow.Entry>().map { it.item.path }, stops.size > 1)
            Key.C -> if (store.inside && on.isNotEmpty()) store.clip(on, true)
            Key.X -> if (store.inside && on.isNotEmpty()) store.clip(on, false)
            Key.V -> if (store.inside && store.clip != null) store.paste(store.target())
            else -> return false
        }
        return true
    }
    when (e.key) {
        Key.DirectionDown -> return if (i == stops.lastIndex) false else go(i + 1)
        Key.DirectionUp -> return if (i <= 0) false else go(i - 1)
        Key.MoveHome -> return go(0)
        Key.MoveEnd -> return go(stops.lastIndex)
        Key.DirectionRight -> { if (here == null || !here.tree || !here.item.isDir) return false; if (!here.open) store.fold(here.item.path) else return go(i + 1) }
        Key.DirectionLeft -> {
            if (here == null || !here.tree) return false
            if (here.open) store.fold(here.item.path) else { val p = stops.indexOfFirst { path(it) == parentOf(here.item.path) }; return if (p < 0) false else go(p) }
        }
        Key.Enter, Key.NumPadEnter, Key.DirectionCenter -> { val up = stops.getOrNull(i) as? FileRow.Up; if (up != null) store.go(up.path) else if (here != null) store.open(here.item) else return false }
        Key.Spacebar -> if (here != null) store.toggle(here.item.path, phone = false) else return false
        Key.F2 -> if (here != null && store.canRename && store.inside) store.rename(here.item) else return false
        Key.Delete -> { val on = store.chosenItems().ifEmpty { listOfNotNull(here?.item) }; if (on.isEmpty() || !store.inside) return false; store.delete(on) }
        Key.Escape -> if (store.picking || store.chosen.isNotEmpty()) store.stopPicking() else if (store.query.isNotEmpty()) store.clearSearch() else if (store.clip != null) store.clip = null else return false
        else -> return false
    }
    return true
}

// ─── The open files, side by side with the list ───

@Composable
private fun FilesRight(store: FilesStore, modifier: Modifier) {
    val doc = store.doc
    Column(modifier.fillMaxHeight()) {
        if (store.docs.isNotEmpty()) Row(
            Modifier.fillMaxWidth().height(FilesDimens.Tabs).background(DsColors.Bg1).barLine().padding(start = DsDimens.S2, end = DsDimens.S3),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            val strip = rememberScrollState()
            Row(Modifier.weight(1f).horizontalScroll(strip), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                store.docs.forEach { d -> key(d) { FileTabView(store, d, d === doc) } }
            }
            if (doc != null) DocTools(store, doc, wide = true, phone = false)
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (doc == null) DsEmpty("No file open", icon = "file", body = "Tap one to read or edit it here.")
            else key(doc) { DocView(store, doc, phone = false) }
        }
    }
}

@Composable
private fun FileTabView(store: FilesStore, d: FileDoc, on: Boolean) {
    val seen = remember { BringIntoViewRequester() }
    LaunchedEffect(on) { if (on) seen.bringIntoView() }
    Row(
        Modifier.bringIntoViewRequester(seen).widthIn(max = FilesDimens.TabMax).height(FilesDimens.Tab)
            .background(if (on) DsColors.Bg3 else androidx.compose.ui.graphics.Color.Transparent, DsDimens.ShapeCtl)
            .selectable(on, interactionSource = null, indication = null, role = Role.Tab) { store.select(d) }
            .padding(start = FilesDimens.TabPadStart, end = DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(FilesDimens.TabGap),
    ) {
        DsIcon(FileKinds.icon(d.name, false), size = DsDimens.IconRow, tint = DsColors.T3)
        Text(d.name, style = FilesDimens.Name.copy(color = if (on) DsColors.T1 else DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        if (d.dirty) DirtyDot()
        DsIconButton("x", "Close ${d.name}", { store.close(d) }, row = true)
    }
}


@Composable
internal fun DirtyDot() = Box(Modifier.size(FilesDimens.Dirty).background(DsColors.T1, FilesDimens.DirtyShape).semantics { contentDescription = "Not saved" })

/**
 * A file's tools: in its tab's strip ([wide]) the ones used most stand on their own, then the "…", and Save last; where
 * it is narrow the rest is in the "…", and Save stands before it, where Edit was.
 */
@Composable
internal fun DocTools(store: FilesStore, d: FileDoc, wide: Boolean, phone: Boolean) {
    val text = d.body == DocBody.Text
    val source = FileKinds.isSource(d.path) && !d.asSource
    val unsaved = text && d.editable && (d.dirty || d.saving || d.gone)
    val save = @Composable { DsButton(if (d.saving) "Saving…" else "Save", { store.save(d) }, small = !phone, variant = mv.obitech.crundi.ui.ds.DsButtonVariant.Primary, busy = d.saving) }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        if (unsaved && !wide) save()
        else if (source) DsIconButton("pencil", "Edit the source", { store.asSource(d) }, phone = phone)
        else if (text && d.editable && !d.editing) DsIconButton("pencil", "Edit", { store.edit(d) }, phone = phone)
        if (wide) {
            if (store.canGit(d.path)) {
                DsIconButton("history", "File history", { store.toGit(d.path, "history") })
                DsIconButton("user", "Blame", { store.toGit(d.path, "blame") })
            }
            DsIconButton("download", "Download", { store.download(listOf(FileItem(d.name, d.path, false, d.size))) })
        } else if (!text) DsIconButton("download", "Download", { store.download(listOf(FileItem(d.name, d.path, false, d.size))) }, phone = phone)
        Box {
            DsIconButton("more", "More", { docMenu(store, d) }, open = store.menu?.anchor == "doc", phone = phone)
            FileMenuAt(store, "doc", phone)
        }
        if (unsaved && wide) save()
    }
}

/** One file over the whole of a phone or a narrow pane: Back, its name and folder, its tools. */
@Composable
internal fun FileScreen(store: FilesStore, d: FileDoc, phone: Boolean, onBack: () -> Unit) {
    Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsPlanningDimens.BarH).barLine().padding(start = DsDimens.S1, end = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            DsIconButton("arrow-left", "Back", onBack, phone = phone)
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    if (d.dirty) DirtyDot()
                    Text(d.name, style = FilesDimens.HeadName, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                }
                val dir = parentOf(store.rel(d.path)).ifEmpty { if (store.root.isNotEmpty()) store.said(store.root) else "" }
                if (dir.isNotEmpty()) Text(dir, style = FilesDimens.HeadSub, maxLines = 1, overflow = TextOverflow.StartEllipsis)
            }
            DocTools(store, d, wide = false, phone = phone)
        }
        Box(Modifier.weight(1f).fillMaxWidth()) { key(d) { DocView(store, d, phone) } }
    }
}
