package mv.obitech.crundi.ui.workspace.files

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerType
import androidx.compose.ui.input.pointer.isCtrlPressed
import androidx.compose.ui.input.pointer.isMetaPressed
import androidx.compose.ui.input.pointer.isSecondaryPressed
import androidx.compose.ui.input.pointer.isShiftPressed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.LocalPinnableContainer
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsFieldError
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.dsFocusRing
import mv.obitech.crundi.ui.ds.dsFieldBox
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.PaneDrop

// ─── Holding and dragging rows ───

/** Rows being dragged: onto a folder of the list, or (in a workbench) onto a chat, a terminal or a note, which gets the path. */
@Stable
class FileDragState(private val store: FilesStore, private val inPane: Boolean) {
    /** The dragged rows' paths, null when nothing is dragged. */
    var held by mutableStateOf<List<String>?>(null)
        private set
    /** The row held down, before it is let go (its menu) or moved (a drag). */
    var gripped by mutableStateOf<String?>(null)
    var label by mutableStateOf("")
        private set
    var icon by mutableStateOf("file")
        private set
    /** In window coordinates. */
    var finger by mutableStateOf(Offset.Zero)
        private set
    /** The folder under the finger that would take them. */
    var over by mutableStateOf<String?>(null)
        private set
    /** Where the folders on show are, by path. Read at a drag's moves only, so it is not state. */
    val places = HashMap<String, Rect>()

    fun start(item: FileItem, at: Offset) {
        val what = store.acting(item.path)
        held = what
        label = if (what.size == 1) item.name else "${what.size} items"
        icon = if (what.size == 1) FileKinds.icon(item.name, item.isDir) else "copy"
        val refs = if (what.size == 1) null else store.chosenItems().joinToString(" ") { PaneDrop.formatRef(if (it.isDir) "folder" else "file", it.path) }
        PaneDrop.start(if (refs != null) "files" else if (item.isDir) "folder" else "file", refs ?: item.path, label, at)
        move(at)
    }
    fun move(at: Offset) {
        val what = held ?: return
        finger = at
        PaneDrop.finger = at
        over = if (PaneDrop.target() != null) null else places.entries.firstOrNull { it.value.contains(at) && store.canDrop(what, it.key) }?.key
    }
    fun end() {
        val what = held ?: return
        // The folder that is under the finger now: the list may have moved since the last move of it.
        move(finger)
        val onto = over
        held = null; over = null
        if (PaneDrop.drop() || onto == null) return
        val name = if (folderIsRow(onto)) baseName(onto) else store.said(onto)
        store.menu = FileMenu(
            "at", if (what.size == 1) baseName(what[0]) else "${what.size} items",
            listOf(
                FileMenuItem("Move to \u201c$name\u201d", "scissors") { store.stopPicking(); store.transfer(what, onto, false) },
                FileMenuItem("Copy to \u201c$name\u201d", "copy") { store.stopPicking(); store.transfer(what, onto, true) },
            ),
            at = finger,
        )
    }
    fun cancel() { if (held != null) { held = null; over = null; PaneDrop.cancel() } }
    /** Its own picture under the finger; in a workbench the workbench draws one, over every pane. */
    val ghost get() = held != null && !inPane
    private fun folderIsRow(path: String) = store.rows.any { it is FileRow.Entry && it.item.path == path }
}

/** A place that takes a dragged row: a folder's row, "..", a crumb. */
internal fun Modifier.dropPlace(drag: FileDragState, path: String): Modifier = this.onGloballyPositioned { drag.places[path] = it.boundsInWindow() }

@Composable
private fun DropPlaceKeeper(drag: FileDragState, path: String) = DisposableEffect(drag, path) { onDispose { drag.places.remove(path) } }

/** What a row does with a touch, a hold, a drag and a mouse. */
@Composable
private fun Modifier.rowTouch(store: FilesStore, item: FileItem, drag: FileDragState, phone: Boolean, focusList: () -> Unit): Modifier {
    val now by rememberUpdatedState(item)
    val haptic = LocalHapticFeedback.current
    val pin = LocalPinnableContainer.current
    val press = remember { RowPress() }
    return this
        .onGloballyPositioned { press.where = it }
        // Seen before the row's own click: what kind of press it is; a mouse's other button is the menu.
        .pointerInput(store) {
            awaitEachGesture {
                val d = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                press.mouse = d.type == PointerType.Mouse
                press.ctrl = currentEvent.keyboardModifiers.isCtrlPressed || currentEvent.keyboardModifiers.isMetaPressed
                press.shift = currentEvent.keyboardModifiers.isShiftPressed
                if (press.mouse && currentEvent.buttons.isSecondaryPressed) {
                    d.consume()
                    focusList()
                    val p = press.where?.takeIf { it.isAttached }?.localToWindow(d.position) ?: d.position
                    rowMenu(store, now, phone, p)
                }
            }
        }
        .clickable(
            interactionSource = null, indication = null, role = Role.Button,
            onClickLabel = if (store.picking) "Choose" else "Open",
        ) {
            focusList()
            val i = now
            val t = System.nanoTime() / 1_000_000
            when {
                press.mouse && press.ctrl -> store.toggle(i.path, phone = false)
                press.mouse && press.shift -> store.range(i.path)
                store.picking -> store.toggle(i.path, phone = !press.mouse)
                press.mouse && t - press.last > DOUBLE_MS -> { press.last = t; store.one(i.path) }
                else -> { press.last = 0; if (store.wide) store.one(i.path); store.open(i) }
            }
        }
        // Inside the click, so that a hold let go is not one as well. Held and let go where it was, the row opens its
        // menu, as "…" does (while several are being chosen, that of all of them); held and moved, it goes with the finger.
        .pointerInput(store, drag) {
            var grip: androidx.compose.ui.layout.PinnableContainer.PinnedHandle? = null
            fun letGo() { grip?.release(); grip = null; drag.gripped = null }
            detectDragGesturesAfterLongPress(
                onDragStart = {
                    press.start = press.where?.takeIf { w -> w.isAttached }?.localToWindow(it) ?: it
                    if (press.mouse) return@detectDragGesturesAfterLongPress
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    drag.gripped = now.path
                },
                onDrag = { c, _ ->
                    c.consume()
                    val w = press.where?.takeIf { it.isAttached }?.localToWindow(c.position) ?: return@detectDragGesturesAfterLongPress
                    if (drag.held == null) {
                        if ((w - press.start).getDistance() < viewConfiguration.touchSlop) return@detectDragGesturesAfterLongPress
                        if (store.picking && now.path !in store.chosen) store.toggle(now.path)
                        grip = pin?.pin()
                        drag.start(now, w)
                    } else drag.move(w)
                },
                onDragEnd = {
                    val still = drag.held == null && drag.gripped != null
                    letGo()
                    if (still) { focusList(); rowMenu(store, now, phone, press.start) } else drag.end()
                },
                onDragCancel = { letGo(); drag.cancel() },
            )
        }
}

private const val DOUBLE_MS = 400L

/** The last press of a row: plain fields, set by a touch and never drawn. */
private class RowPress {
    var mouse = false; var ctrl = false; var shift = false; var last = 0L
    var where: LayoutCoordinates? = null
    var start = Offset.Zero
}

// ─── A row ───

/** A line of the list: a folder or a file, with its choosing box, its fold and its "…". */
@Composable
internal fun FileRowView(store: FilesStore, row: FileRow.Entry, drag: FileDragState, phone: Boolean, focused: Boolean, focusList: () -> Unit) {
    val e = row.item
    val sel = e.path in store.chosen
    val here = !phone && !sel && store.chosen.isEmpty() && store.wide && store.doc?.path?.let { samePath(it, e.path) } == true
    val lit = drag.over == e.path && e.isDir
    val icon = if (phone) FilesDimens.RowIconPhone else FilesDimens.RowIcon
    val level = if (row.tree) row.level else 0
    if (e.isDir) DropPlaceKeeper(drag, e.path)
    Row(
        Modifier
            .fillMaxWidth()
            .height(if (phone) FilesDimens.RowPhone else FilesDimens.Row)
            .then(if (e.isDir) Modifier.dropPlace(drag, e.path) else Modifier)
            .alpha(if (store.isCut(e.path) || drag.held?.contains(e.path) == true) FilesDimens.CutAlpha else 1f)
            .dsFocusRing(focused, DsDimens.ShapeCtl, inside = true)
            .rowBack(sel || here || drag.gripped == e.path, bar = (sel && !store.picking) || here, lit, phone)
            .then(if (level > 0) Modifier.guides(level) else Modifier)
            .focusProperties { canFocus = false }
            .rowTouch(store, e, drag, phone, focusList)
            .semantics {
                selected = sel || here
                if (row.tree && e.isDir) stateDescription = if (row.open) "Unfolded" else "Folded"
                onLongClick("More") { rowMenu(store, e, phone, null); true }
            }
            .padding(start = (if (phone) DsDimens.S3 else DsDimens.S2) + FilesDimens.Indent * level, end = if (phone) DsDimens.S1 else DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(if (phone) DsDimens.S3 else DsDimens.S2),
    ) {
        if (store.picking) DsCheckbox(sel, { store.toggle(e.path) }, compact = true)
        if (row.tree) Box(Modifier.width(FilesDimens.Toggle - DsDimens.S1), contentAlignment = Alignment.Center) {
            if (e.isDir) DsIcon(if (row.open) "chevron-down" else "chevron-right", size = FilesDimens.ToggleIcon, tint = DsColors.T3)
        }
        DsIcon(FileKinds.icon(e.name, e.isDir), size = icon, tint = DsColors.T3)
        val style = if (phone) FilesDimens.NamePhone else FilesDimens.Name
        val name = store.found?.takeIf { row.folder != null }?.let { marked(e.name, it.q) } ?: AnnotatedString(e.name)
        if (phone && !row.folder.isNullOrEmpty()) Column(Modifier.weight(1f)) {
            Text(name, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(row.folder, style = FilesDimens.HeadSub, maxLines = 1, overflow = TextOverflow.Ellipsis)
        } else Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalAlignment = Alignment.CenterVertically) {
            Text(name, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (!row.folder.isNullOrEmpty()) Text(row.folder, style = FilesDimens.Sub, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        }
        if (!e.isDir && e.size >= 0) Text(fileSize(e.size), style = FilesDimens.Size, maxLines = 1, softWrap = false)
        if (!store.picking) Box(Modifier.width(if (phone) FilesDimens.MoreW else DsDimens.IbRow), contentAlignment = Alignment.Center) {
            val a = "row:" + e.path
            DsIconButton("more", "More for ${e.name}", { rowMenu(store, e, phone, null) }, row = true, open = store.menu?.anchor == a, modifier = Modifier.focusProperties { canFocus = false })
            FileMenuAt(store, a, phone)
        } else Box(Modifier.width(DsDimens.S1))
    }
}

/** "..": the folder above. */
@Composable
internal fun FileUpRow(store: FilesStore, path: String, drag: FileDragState, phone: Boolean, focused: Boolean) {
    DropPlaceKeeper(drag, path)
    Row(
        Modifier.fillMaxWidth().height(if (phone) FilesDimens.RowPhone else FilesDimens.Row).dropPlace(drag, path)
            .dsFocusRing(focused, DsDimens.ShapeCtl, inside = true)
            .rowBack(false, false, drag.over == path, phone)
            .focusProperties { canFocus = false }
            .clickable(interactionSource = null, indication = null, role = Role.Button) { store.go(path) }
            .semantics { contentDescription = "The folder above" }
            .padding(horizontal = if (phone) DsDimens.S3 else DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(if (phone) DsDimens.S3 else DsDimens.S2),
    ) {
        DsIcon("arrow-up", size = if (phone) FilesDimens.RowIconPhone else FilesDimens.RowIcon, tint = DsColors.T3)
        Text("..", style = if (phone) FilesDimens.NamePhone else FilesDimens.Name)
    }
}

/** What an unfolded folder says in place of rows: Empty, or why it could not be read. */
@Composable
internal fun FileNoteRow(row: FileRow.Note, phone: Boolean) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = if (phone) FilesDimens.RowPhone else FilesDimens.Row).guides(row.level)
            .padding(start = DsDimens.S2 + FilesDimens.Indent * (row.level + 1), end = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically,
    ) { Text(row.text, style = FilesDimens.Sub) }
}

private fun Modifier.rowBack(on: Boolean, bar: Boolean, lit: Boolean, phone: Boolean): Modifier = drawBehind {
    val r = androidx.compose.ui.geometry.CornerRadius(if (phone) 0f else DsDimens.RCtl.toPx())
    val fill = if (lit) DsColors.Bg3 else if (on) DsColors.Bg2 else Color.Transparent
    if (fill != Color.Transparent) drawRoundRect(fill, cornerRadius = r)
    val h = DsDimens.Hairline.toPx()
    if (lit) drawRoundRect(DsColors.Accent, Offset(h / 2, h / 2), Size(size.width - h, size.height - h), r, androidx.compose.ui.graphics.drawscope.Stroke(h))
    else if (phone) DsDimens.S3.toPx().let { drawRect(DsColors.Line, Offset(it, size.height - h), Size(size.width - it * 2, h)) }
    if (bar && !phone) drawRoundRect(DsColors.Accent, Offset(0f, FilesDimens.BarInset.toPx()), Size(FilesDimens.BarW.toPx(), size.height - FilesDimens.BarInset.toPx() * 2), androidx.compose.ui.geometry.CornerRadius(h))
}

/** The lines of the folders a row stands in. */
private fun Modifier.guides(level: Int): Modifier = drawBehind {
    for (i in 0 until level) drawRect(DsColors.Line, Offset((FilesDimens.GuideX + FilesDimens.Indent * i).toPx(), 0f), Size(DsDimens.Hairline.toPx(), size.height))
}

/** A name with the words that were looked for marked in it. */
internal fun marked(name: String, q: String): AnnotatedString {
    val i = if (q.isEmpty()) -1 else name.indexOf(q, ignoreCase = true)
    if (i < 0) return AnnotatedString(name)
    return buildAnnotatedString {
        append(name.substring(0, i))
        withStyle(SpanStyle(background = DsColors.Accent.copy(alpha = FilesDimens.HitAlpha))) { append(name.substring(i, i + q.length)) }
        append(name.substring(i + q.length))
    }
}

/** What goes with the finger while rows are dragged. */
@Composable
internal fun FileGhost(drag: FileDragState, modifier: Modifier = Modifier) {
    Row(
        modifier.widthIn(max = FilesDimens.GhostMax).height(DsDimens.HSm).background(DsColors.Bg2, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl)
            .padding(start = DsDimens.S2, end = DsDimens.S3),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon(drag.icon, size = FilesDimens.RowIcon, tint = DsColors.T3)
        Text(drag.label, style = FilesDimens.Name, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// ─── The bands under the list ───

@Composable
private fun FootBand(phone: Boolean, content: @Composable RowScope.() -> Unit) = Row(
    Modifier.fillMaxWidth().heightIn(min = FilesDimens.Foot).background(DsColors.Bg1)
        .drawBehind { drawRect(DsColors.Line, size = Size(size.width, DsDimens.Hairline.toPx())) }
        .padding(start = if (phone) DsDimens.S3 else DsDimens.S4, end = DsDimens.S2, top = DsDimens.S2, bottom = DsDimens.S2),
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), content = content,
)

/** What is on its way, then what is chosen, or what waits to be put somewhere. */
@Composable
internal fun FilesFoot(store: FilesStore, phone: Boolean) {
    Column {
        store.uploads.filter { it.error != null }.forEach { u ->
            FootBand(phone) {
                TwoLines(u.file.name, u.error.orEmpty(), Modifier.weight(1f), bad = true)
                DsButton("Retry", { store.retry(u) }, small = !phone, icon = "refresh")
                DsIconButton("x", "Forget ${u.file.name}", { store.forget(u) })
            }
        }
        val going = store.uploads.filter { it.error == null }
        (going.firstOrNull { it.running } ?: going.firstOrNull())?.let { u ->
            val after = going.size - 1
            FootBand(phone) {
                TwoLines(u.file.name, u.words + if (after > 0) ", $after more after it" else "", Modifier.weight(1f))
                DsMeterLine(Modifier.width(FilesDimens.FootMeter), value = if (u.file.size > 0) (u.sent.toFloat() / u.file.size).coerceIn(0f, 1f) else 0f, label = "Uploading ${u.file.name}")
                DsButton(if (after > 0) "Cancel all" else "Cancel", store::cancelUploads, small = !phone, variant = DsButtonVariant.Ghost)
            }
        }
        store.downloads.firstOrNull()?.let { d ->
            val after = store.downloads.size - 1
            FootBand(phone) {
                TwoLines(d.name, "Downloading. " + d.words + if (after > 0) ", $after more after it" else "", Modifier.weight(1f))
                if (d.size > 0) DsMeterLine(Modifier.width(FilesDimens.FootMeter), value = (d.done.toFloat() / d.size).coerceIn(0f, 1f), label = "Downloading ${d.name}")
                DsButton(if (after > 0) "Cancel all" else "Cancel", store::cancelDownloads, small = !phone, variant = DsButtonVariant.Ghost)
            }
        }
        if (store.picking || store.chosen.size > 1) ChosenBand(store, phone) else store.clip?.let { ClipBand(store, it, phone) }
    }
}

@Composable
private fun TwoLines(name: String, sub: String, modifier: Modifier, bad: Boolean = false) = Column(modifier) {
    Text(name, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
    Text(sub, style = FilesDimens.Sub.copy(color = if (bad) DsColors.Bad else DsColors.T2), maxLines = if (bad) 3 else 1, overflow = TextOverflow.Ellipsis)
}

@Composable
private fun ChosenBand(store: FilesStore, phone: Boolean) {
    val rows = store.chosenItems()
    val files = rows.filter { !it.isDir }
    val inside = store.inside
    val some = rows.isNotEmpty()
    if (phone) Row(
        Modifier.fillMaxWidth().background(DsColors.Bg1).drawBehind { drawRect(DsColors.Line, size = Size(size.width, DsDimens.Hairline.toPx())) }.padding(DsDimens.S1),
    ) {
        FootAct("scissors", "Cut", some && inside) { store.clip(store.chosen, false) }
        FootAct("copy", "Copy", some && inside) { store.clip(store.chosen, true) }
        FootAct("download", "Download", files.isNotEmpty()) { store.download(files) }
        if (rows.size == 1 && store.canRename && inside) FootAct("pencil", "Rename…", true) { store.rename(rows[0]) }
        FootAct("trash", "Delete…", some && inside, bad = true) { store.delete(rows) }
    } else FootBand(false) {
        Text("${store.chosen.size} selected", style = DsType.Label, modifier = Modifier.weight(1f), maxLines = 1)
        if (inside) {
            DsButton("Cut", { store.clip(store.chosen, false) }, small = true, icon = "scissors", variant = DsButtonVariant.Ghost)
            DsButton("Copy", { store.clip(store.chosen, true) }, small = true, icon = "copy", variant = DsButtonVariant.Ghost)
        }
        if (files.isNotEmpty()) DsIconButton("download", "Download", { store.download(files) })
        if (rows.size == 1 && store.canRename && inside) DsIconButton("pencil", "Rename…", { store.rename(rows[0]) })
        if (inside) DsIconButton("trash", "Delete…", { store.delete(rows) }, tint = DsColors.Bad)
        DsIconButton("x", "Select none", store::stopPicking)
    }
}

@Composable
private fun RowScope.FootAct(icon: String, label: String, on: Boolean, bad: Boolean = false, run: () -> Unit) {
    val c = if (bad) DsColors.Bad else DsColors.T1
    Column(
        Modifier.weight(1f).heightIn(min = FilesDimens.Foot).alpha(if (on) 1f else DsDimens.DisabledAlpha)
            .clickable(interactionSource = null, indication = null, enabled = on, role = Role.Button, onClick = run).padding(vertical = DsDimens.S1),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S1, Alignment.CenterVertically),
    ) {
        DsIcon(icon, size = FilesDimens.ActIcon, tint = c)
        Text(label, style = DsType.LabelSm.copy(color = c), maxLines = 1)
    }
}

@Composable
private fun ClipBand(store: FilesStore, clip: FileClip, phone: Boolean) {
    val one = clip.paths.size == 1
    val what = if (one) baseName(clip.paths[0]) else "${clip.paths.size} items"
    val to = store.target()
    val here = !clip.copy && clip.paths.all { samePath(parentOf(it), to) }
    FootBand(phone) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(what + if (clip.copy) " to copy" else " to move", style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            Text(if (here) "Open the folder ${if (one) "it goes" else "they go"} in" else "from " + store.said(parentOf(clip.paths[0])), style = FilesDimens.Sub.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        }
        if (!here && store.inside) DsButton(if (clip.copy) "Copy here" else "Move here", { store.paste(to) }, small = !phone, icon = "clipboard")
        DsIconButton("x", if (one) "Forget it" else "Forget them", { store.clip = null })
    }
}

// ─── Menus ───

/** The row menu, or the menu of all the chosen when the row is one of several. */
internal fun rowMenu(store: FilesStore, e: FileItem, phone: Boolean, at: Offset?) {
    val many = store.chosen.size > 1 && e.path in store.chosen
    if (!many && !store.picking && !phone) store.one(e.path)
    val items = if (many) manyItems(store) else rowItems(store, e)
    store.menu = FileMenu(if (at != null) "at" else "row:" + e.path, if (many) "${store.chosen.size} selected" else e.name, items.tidy(), at ?: Offset.Zero)
}

private val Rule = FileMenuItem(null)

/** No rule first, last, or next to another. */
internal fun List<FileMenuItem>.tidy(): List<FileMenuItem> =
    filterIndexed { i, x -> x.title != null || (i > 0 && this[i - 1].title != null && drop(i).any { it.title != null }) }

internal fun rowItems(store: FilesStore, e: FileItem): List<FileMenuItem> = buildList {
    val p = e.path
    val ins = store.inside
    val beside = if (e.isDir) p else parentOf(p)
    add(FileMenuItem("Open", if (e.isDir) "folder" else "file") { store.open(e, into = true) })
    if (!e.isDir && FileKinds.isSource(p)) add(FileMenuItem("Edit the source", "pencil") { store.open(e, source = true) })
    // While several are being chosen it is one more of them.
    if (!store.picking || p !in store.chosen) add(FileMenuItem("Select", "check-square") { if (store.picking) store.toggle(p) else store.pick(p) })
    add(Rule)
    if (ins) {
        add(FileMenuItem("Cut", "scissors", key = "Ctrl X") { store.clip(listOf(p), false) })
        add(FileMenuItem("Copy", "copy", key = "Ctrl C") { store.clip(listOf(p), true) })
        store.clip?.let { c ->
            val w = if (c.paths.size == 1) "" else " ${c.paths.size} items"
            if (e.isDir) add(FileMenuItem("Paste$w inside \u201c${e.name}\u201d", "clipboard") { store.paste(p) })
            add(FileMenuItem("Paste$w here", "clipboard") { store.paste(if (store.found != null) store.folder?.path ?: parentOf(p) else parentOf(p)) })
        }
    }
    add(FileMenuItem("Copy the path", "copy") { store.copyPaths(listOf(p)) })
    if (ins && store.canRename) add(FileMenuItem("Rename…", "pencil", key = "F2") { store.rename(e) })
    add(Rule)
    if (!e.isDir && store.canGit(p)) {
        add(FileMenuItem("File history", "history") { store.toGit(p, "history") })
        add(FileMenuItem("Blame", "user") { store.toGit(p, "blame") })
        add(Rule)
    }
    if (ins) {
        add(FileMenuItem("New file", "plus") { store.create(false, beside) })
        if (store.canRename) add(FileMenuItem("New folder", "folder") { store.create(true, beside) })
    }
    if (!e.isDir) add(FileMenuItem("Download", "download") { store.download(listOf(e)) })
    if (ins) { add(Rule); add(FileMenuItem("Delete…", "trash", danger = true) { store.delete(listOf(e)) }) }
}

private fun manyItems(store: FilesStore): List<FileMenuItem> = buildList {
    val rows = store.chosenItems()
    val files = rows.filter { !it.isDir }
    if (store.inside) {
        add(FileMenuItem("Cut", "scissors", key = "Ctrl X") { store.clip(store.chosen, false) })
        add(FileMenuItem("Copy", "copy", key = "Ctrl C") { store.clip(store.chosen, true) })
    }
    add(FileMenuItem("Copy the paths", "copy") { store.copyPaths(store.chosen) })
    if (files.isNotEmpty()) { add(Rule); add(FileMenuItem(if (files.size == 1) "Download" else "Download ${files.size} files", "download") { store.download(files) }) }
    if (store.inside) { add(Rule); add(FileMenuItem("Delete…", "trash", danger = true) { store.delete(rows) }) }
}

/** The menu of the space under the rows: the folder on view. */
internal fun spaceMenu(store: FilesStore, at: Offset) {
    val f = store.folder ?: return
    if (!f.inside || store.found != null) return
    store.menu = FileMenu("at", store.said(f.path), buildList {
        add(FileMenuItem("New file", "plus") { store.create(false, f.path) })
        if (store.canRename) add(FileMenuItem("New folder", "folder") { store.create(true, f.path) })
        store.clip?.let { c -> add(Rule); add(FileMenuItem("Paste" + (if (c.paths.size == 1) "" else " ${c.paths.size} items") + " here", "clipboard") { store.paste(f.path) }) }
    }, at)
}

/** The bar's plus: a menu where folders can be made, else a new file at once. */
internal fun newMenu(store: FilesStore) {
    val dir = store.target()
    if (!store.canRename) { store.create(false, dir); return }
    store.menu = FileMenu("new", "In " + store.said(dir), listOf(FileMenuItem("New file", "file") { store.create(false, dir) }, FileMenuItem("New folder", "folder") { store.create(true, dir) }))
}

/** A file's own menu. */
internal fun docMenu(store: FilesStore, d: FileDoc) {
    val git = store.canGit(d.path)
    store.menu = FileMenu("doc", d.name, buildList {
        if (d.body == DocBody.Text) add(FileMenuItem("Find", "search", key = "Ctrl F") { d.find = d.find ?: FindState() })
        if (FileKinds.isSource(d.path)) add(if (d.asSource) FileMenuItem("Show the picture", "image") { store.asPicture(d) } else FileMenuItem("Edit the source", "pencil") { store.asSource(d) })
        add(Rule)
        if (git && d.inGit) add(FileMenuItem("Open in Git", "git-compare") { store.toGit(d.path, "diff") })
        if (git) { add(FileMenuItem("File history", "history") { store.toGit(d.path, "history") }); add(FileMenuItem("Blame", "user") { store.toGit(d.path, "blame") }) }
        add(Rule)
        add(FileMenuItem("Copy the path", "copy") { store.copyPaths(listOf(d.path)) })
        add(FileMenuItem("Download", "download") { store.download(listOf(FileItem(d.name, d.path, false, d.size))) })
        add(FileMenuItem("Read it again", "refresh") { store.readAgain(d) })
    }.tidy())
}

/** The menu by the control that opened it, where there is room for one (a phone has [FilesLayers]' sheet). */
@Composable
internal fun FileMenuAt(store: FilesStore, anchor: String, phone: Boolean, alignEnd: Boolean = true) {
    val m = store.menu?.takeIf { it.anchor == anchor && !phone } ?: return
    DsMenu(true, { store.menu = null }, title = m.title, alignEnd = alignEnd) {
        m.items.forEach { x -> if (x.title == null) DsMenuSeparator() else DsMenuItem(x.title, { store.menu = null; x.run() }, tick = false, icon = x.icon, keycap = x.key, danger = x.danger) }
    }
}

/** What stands over the tab: the phone's menu sheet, a name being asked for, a question. [origin]: the tab's own place, for a menu at a point. */
@Composable
internal fun FilesLayers(store: FilesStore, phone: Boolean, origin: () -> Offset = { Offset.Zero }) {
    val me = remember { Any() }
    DisposableEffect(store) { store.hosts += me; onDispose { store.hosts -= me } }
    if (store.hosts.lastOrNull() !== me) return
    store.menu?.let { m ->
        if (phone) DsBottomSheet({ store.menu = null }, title = m.title) {
            m.items.forEach { x -> if (x.title == null) DsMenuSeparator() else DsSheetRow(x.icon, x.title, { store.menu = null; x.run() }, danger = x.danger) }
        } else if (m.anchor == "at") Box(Modifier.offset { (m.at - origin()).let { androidx.compose.ui.unit.IntOffset(it.x.toInt(), it.y.toInt()) } }) { FileMenuAt(store, "at", false, alignEnd = false) }
    }
    store.naming?.let { n ->
        val close = { if (!n.busy) store.naming = null }
        DsDialog(close, n.title, closeButton = false, phone = phone) { NameForm(store, n, phone, close) }
    }
    store.question?.let { q -> key(q) { DsAsk(q.spec, { store.answer(true) }, { store.answer(false) }, busy = q.busy, error = q.error, phone = phone, icon = q.icon, alt = q.alt, onAlt = store::answerOther) } }
}

/** The one field of New file, New folder and Rename. */
@Composable
internal fun NameForm(store: FilesStore, n: FileNaming, phone: Boolean, close: () -> Unit) {
    // The name without its ending is what changes most often: it is chosen from the start.
    var v by remember(n) { mutableStateOf(TextFieldValue(n.value, TextRange(0, n.chosen))) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(n) { runCatching { focus.requestFocus() } }
    val wrong = n.wrong(v.text) ?: n.refused
    val ok = v.text.isNotBlank() && wrong == null
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Column {
            DsFieldLabel("Name")
            NameField(v, { if (it.text != v.text) n.refused = null; v = it }, n.hint, wrong != null, focus) { store.answerName(v.text) }
        }
        if (wrong != null) DsFieldError(wrong)
        DsAskButtons(n.ok, { store.answerName(v.text) }, close, busy = n.busy, enabled = ok, phone = phone)
    }
}

/** The design system's text field (DsFields' box and colours) with the chosen part of its text in the caller's hands. */
@Composable
private fun NameField(v: TextFieldValue, onChange: (TextFieldValue) -> Unit, hint: String, error: Boolean, focus: FocusRequester, done: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    androidx.compose.foundation.text.BasicTextField(
        v, onChange, singleLine = true, textStyle = DsType.Control, cursorBrush = SolidColor(DsColors.T1),
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(capitalization = androidx.compose.ui.text.input.KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = androidx.compose.ui.text.input.ImeAction.Done),
        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { done() }),
        modifier = Modifier.fillMaxWidth().focusRequester(focus).onFocusChanged { focused = it.isFocused }.dsFocusRing(focused && !error, DsDimens.ShapeField),
        decorationBox = { inner ->
            Box(Modifier.fillMaxWidth().dsFieldBox(false, error, DsDimens.HField).padding(horizontal = DsDimens.FieldPadH), contentAlignment = Alignment.CenterStart) {
                if (v.text.isEmpty()) Text(hint, style = DsType.Control.copy(color = DsColors.T3))
                inner()
            }
        },
    )
}


