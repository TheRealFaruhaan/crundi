package mv.obitech.crundi.ui.planning

import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.runtime.structuralEqualityPolicy
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.isMetaPressed
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.isCtrlPressed as pointerCtrl
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.api.model.MindMap
import mv.obitech.crundi.api.model.MindNode
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.PaneDrop
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/*
 * The map itself (docs/design-system.md, Patterns, Mindmap): ideas on --bg0, no dot pattern; in columns by depth
 * (235 apart, 180 wide; the phone 200 and 168), each parent in the middle of its own ideas. An idea --bg2 with a
 * --line edge, radius 8, 8 by 12, 13/1.45, three lines; the selected one --line-2 with a 2 --accent outline; found by
 * the search an --accent edge and the rest at 40%; about to be deleted a --bad edge, still. Under it its tags with 12
 * icons; the fold button on its right edge says how many are folded. A dashed "add idea" box under every open idea.
 *
 * Only the ideas on screen are made (in tiles of 256, so a pan makes new ones only as it crosses one); pan and zoom
 * are the layer's, so they draw nothing new. The ideas glide to a new place once when their places change, and
 * nothing runs at rest.
 */

/** The map's own sizes, on the design system's steps. */
object MmDimens {
    val NodeW = 180.dp
    val NodeWPhone = MindLayout.WIDTH.dp
    val ColW = 235.dp
    val ColWPhone = MindLayout.COL.dp
    val Gap = 14.dp
    val GapPhone = MindLayout.GAP.dp
    val NodePadH = DsDimens.S3
    val NodePadV = DsDimens.S2
    /** An idea's words: 13 at 1.45, three lines at rest, seven while typed in. */
    val Text = 13.sp
    val TextLine = 18.85.sp
    const val RestLines = 3
    const val EditLines = 7
    const val DraftLines = 6
    val MetaIcon = 12.dp
    val MetaGap = DsDimens.S1
    /** The tag's height: 1 + 2 + 12 + 2 + 1. */
    val TagH = 18.dp
    /** A tag's room besides its words: its edges, padding, icon and the gap after it. */
    val TagChrome = 25.dp
    /** The dashed "add idea" box: 24 high, 12. */
    val AddH = DsDimens.HPill
    val AddText = 12.sp
    val AddHitW = 96.dp
    /** The fold button at an idea's right edge: 18 round, a touch of 32 round it. */
    val Fold = 18.dp
    val FoldHit = 32.dp
    val FoldIcon = 10.dp
    val FoldText = 10.5.sp
    val FoldShape = RoundedCornerShape(9.dp)
    /** The selected idea's outline: 2 --accent, 1 outside its edge. */
    val Outline = 2.dp
    val OutlineGap = 1.dp
    /** The links between ideas. */
    val LinkW = 1.dp
    val Dash = 4.dp
    val DropMinH = 30.dp
    /** The held idea under the finger, from its corner. */
    val HoldAtX = 60.dp
    val HoldAtY = 24.dp
    /** The details column, wide; under [SheetUnder] of the tab's width a sheet. */
    val DetailsW = 320.dp
    val SheetUnder = 600.dp
    /** Under this width of the tab the bar folds Show finished, Media and the help into "…", the zoom to the map's corner. */
    val BarFoldUnder = 760.dp
    /** Under this width (and on the phone) the search and the projects are their icons. */
    val BarIconsUnder = 560.dp
    /** The selected idea's bar of actions, at the foot. */
    val ActionBarH = DsDimens.Touch
    /** The line of hidden ideas under the bar. */
    val NoteH = 36.dp
    /** The ideas are made a tile at a time. */
    val Tile = 256.dp
    /** The room kept under the map when it is first fitted to the height. */
    val FirstRoom = DsDimens.S4
    /** Kept round an idea brought into view (a keyboard's walk). */
    val RevealMargin = DsDimens.S4
    const val Dimmed = .4f
    const val Pending = .6f
    const val AddAlpha = .7f
    const val MinZoom = .15f
    const val MaxZoom = 3f
    const val ZoomStep = 1.2f
    /** At first the map fits its height, but not under this. */
    const val FirstZoomMin = .7f
    /** The top and bottom 30% of an idea put a held one before or after it. */
    const val EdgeBand = .3f
    /** A new place is held this long before the map makes room for it. */
    const val HoldMs = 70L
    /** Delete pressed once: the second press within this deletes. */
    const val DeleteMs = 3000L
}

/** The idea's words on the map. */
internal fun mindText(root: Boolean, done: Boolean): TextStyle =
    DsType.Control.copy(fontSize = MmDimens.Text, lineHeight = MmDimens.TextLine, fontWeight = if (root) FontWeight.Medium else FontWeight.Normal, color = if (done) DsColors.T2 else DsColors.T1)

/** How the map is seen: its zoom and where it is moved to; the bar's zoom buttons and Fit work it. */
@Stable
class MindView {
    var scale by mutableFloatStateOf(1f)
    var offset by mutableStateOf(Offset.Zero)
    var view by mutableStateOf(IntSize.Zero)
    /** The map's size in dp, as last laid out. */
    var content by mutableStateOf(Size.Zero)
    var density = 1f
    var fitted = false
    /** An idea to bring into view, in one glide (a keyboard's walk); a new request each time. */
    var reveal by mutableStateOf<MindReveal?>(null)
        private set

    fun show(id: String) { reveal = MindReveal(id, (reveal?.seq ?: 0) + 1) }

    /** Zoom [by] about the middle of the map (the buttons, Ctrl and + or −). */
    fun zoom(by: Float) = zoomAround(Offset(view.width / 2f, view.height / 2f), by)

    /** Zoom [by] about [c] (fingers, the pointer), 0.15 to 3. */
    fun zoomAround(c: Offset, by: Float) {
        val ns = (scale * by).coerceIn(MmDimens.MinZoom, MmDimens.MaxZoom)
        offset = (offset - c) * (ns / scale) + c
        scale = ns
    }

    /** All of it in view, never larger than its size. */
    fun fit() {
        if (view.height == 0 || content.height <= 0f) return
        scale = min(1f, min(view.height / (content.height * density), view.width / (content.width * density))).coerceAtLeast(MmDimens.MinZoom)
        offset = Offset.Zero
    }

    /** The first look: the whole height when it fits at a size that still reads; a big map starts at its top, at 0.7. */
    fun first(room: Float) {
        if (view.height == 0 || content.height <= 0f) return
        val avail = view.height - room
        val h = content.height * density
        scale = if (h > avail) max(MmDimens.FirstZoomMin, avail / h) else 1f
        offset = Offset.Zero
        fitted = true
    }
}

/** A request to bring [id] into view; [seq] tells two requests for the same idea apart. */
data class MindReveal(val id: String, val seq: Int)

/**
 * The offset that brings a box (in the map's own pixels, before the zoom) into a [view] of the screen with [margin]
 * round it, moving as little as it can; null when it is in view already. Wider or taller than the view, its start shows.
 */
internal fun mindRevealOffset(left: Float, top: Float, right: Float, bottom: Float, scale: Float, offset: Offset, view: IntSize, margin: Float): Offset? {
    if (view.width <= 0 || view.height <= 0) return null
    fun shift(a: Float, b: Float, size: Int): Float = when {
        b - a > size - 2 * margin -> margin - a
        a < margin -> margin - a
        b > size - margin -> size - margin - b
        else -> 0f
    }
    val dx = shift(left * scale + offset.x, right * scale + offset.x, view.width)
    val dy = shift(top * scale + offset.y, bottom * scale + offset.y, view.height)
    return if (dx == 0f && dy == 0f) null else offset + Offset(dx, dy)
}

/** An idea's finished card or subtask: hidden when Show finished is off. */
fun MindNode.finished(): Boolean {
    val li = linkedTaskInfo ?: return false
    if (linkedTask == null || li.missing) return false
    return if (li.kind == "todo") li.done else li.status == "done"
}

/** Does the search find it: its words, its notes, its card's or subtask's words, that card's project ([name]: its name by its alias). */
fun MindNode.matches(q: String, name: (String) -> String = { it }): Boolean = q.isNotEmpty() && (text.contains(q, true) || notes.any { it.contains(q, true) } ||
    linkedTaskInfo?.let { listOf(it.title, it.text, it.taskTitle, it.project, name(it.project)).any { s -> s.contains(q, true) } } == true)

/** Where a dragged idea would land: under [parent] (null = top level), at [index] among its ideas without it (null = last). */
internal data class MindDrop(val parent: String?, val index: Int?)

/** Where a new idea is typed: under [parentId] (null = the top level), just after [afterId] (null = last). */
data class MindDraft(val parentId: String?, val afterId: String? = null)

/**
 * How the typing ended: saved and stopped, or saved and carrying on at its level, under it, or a level out; or (an
 * edit, Ctrl+Shift and an arrow) saved and taking the editing to the idea above, below, its parent or its middle child.
 */
enum class MindNext { Stop, Next, Nested, Up, WalkUp, WalkDown, WalkLeft, WalkRight }

internal fun descendants(m: MindMap, id: String): List<MindNode> = m.children(id).flatMap { listOf(it) + descendants(m, it.id) }

private fun String.cut(n: Int) = if (length > n) take(n - 1) + "…" else this

/** A tag under an idea: its 12 icon (in [tint]) and words. */
internal data class MindTag(val icon: String, val text: String, val tint: Color, val color: Color, val said: String)

/**
 * The tags under an idea, as the web's: the linked card (kanban, its title, an --ok icon) or subtask (check-square or
 * square), a link to something deleted (unlink, "removed", --bad), the project it is scoped to (folder), the project
 * from the idea above (indent, --t3), and its notes (file-text, how many).
 */
internal fun mindTags(n: MindNode, projectName: (String) -> String): List<MindTag> {
    val out = ArrayList<MindTag>(3)
    val li = n.linkedTaskInfo
    if (n.linkedTask != null) out += when {
        li == null || li.missing -> MindTag("unlink", "removed", DsColors.Bad, DsColors.Bad, "Linked item no longer exists")
        // In the trash: never drawn as a live card's.
        li.deleted -> MindTag("unlink", "removed", DsColors.Bad, DsColors.Bad, mindLinkWords(li, projectName))
        li.kind == "todo" -> MindTag(if (li.done) "check-square" else "square", li.text.ifEmpty { li.taskTitle.ifEmpty { "subtask" } }.cut(20), DsColors.Ok, DsColors.T2, "Subtask: ${li.text} · in ${li.taskTitle}")
        else -> MindTag("kanban", li.title.ifEmpty { li.project.ifEmpty { null }?.let(projectName) ?: "task" }.cut(20), DsColors.Ok, DsColors.T2, mindLinkWords(li, projectName))
    } else if (n.project != null) projectName(n.project).let { p -> out += MindTag("folder", p.cut(18), DsColors.T2, DsColors.T2, "Scoped to project “$p” (no task linked)") }
    else if (n.effectiveProject != null) projectName(n.effectiveProject).let { p -> out += MindTag("indent", p.cut(16), DsColors.T3, DsColors.T3, "In project “$p” (from the idea above)") }
    if (n.notes.isNotEmpty()) out += MindTag("file-text", n.notes.size.toString(), DsColors.T2, DsColors.T2, "${n.notes.size} note${if (n.notes.size == 1) "" else "s"}")
    return out
}

/** The shown ideas laid out: each one's place, and the map's size, all in dp. */
internal class MindPlan(val places: Map<String, MindLayout.Place>, val width: Float, val height: Float)

/**
 * Lays out what the map shows (pure, so a test can hold it): the ideas [shown] lets through, under shown parents;
 * folds open while [searching]; the box being typed into ([draft]) and the gap a held idea would take ([drop]) as ideas
 * of their own; and the "add idea" box ("add:<id>") under every open idea: after its ideas, or beside a leaf.
 */
internal fun mindPlan(
    m: MindMap, shown: (MindNode) -> Boolean, collapsed: Collection<String>, searching: Boolean,
    draft: MindDraft?, drop: MindDrop?, dragId: String?, pending: Set<String>,
    heights: (String) -> Float, col: Float, gap: Float, nodeW: Float,
): MindPlan {
    val byId = m.nodes.associateBy { it.id }
    val childrenOf = HashMap<String, MutableList<MindNode>>()
    val rootsAll = ArrayList<MindNode>()
    for (n in m.nodes) if (n.parentId == null || byId[n.parentId] == null) rootsAll += n else childrenOf.getOrPut(n.parentId) { ArrayList() } += n
    val kept = LinkedHashSet<String>()
    fun keep(n: MindNode, depth: Int) {
        if (depth > 64 || !shown(n) || !kept.add(n.id)) return
        childrenOf[n.id]?.forEach { keep(it, depth + 1) }
    }
    rootsAll.forEach { keep(it, 0) }
    val lists = HashMap<String?, MutableList<String>>()
    lists[null] = rootsAll.filter { it.id in kept }.mapTo(ArrayList()) { it.id }
    for (id in kept) childrenOf[id]?.filter { it.id in kept }?.map { it.id }?.takeIf { it.isNotEmpty() }?.let { lists[id] = it.toMutableList() }
    val forced = HashSet<String>()
    if (draft != null && (draft.parentId == null || draft.parentId in kept)) {
        val l = lists.getOrPut(draft.parentId) { ArrayList() }
        val at = draft.afterId?.let { l.indexOf(it) } ?: -1
        l.add(if (at >= 0) at + 1 else l.size, "draft:")
        draft.parentId?.let { forced += it }
    }
    if (drop != null && dragId != null && (drop.parent == null || drop.parent in kept)) {
        val l = lists.getOrPut(drop.parent) { ArrayList() }
        val ref = drop.index?.let { i -> l.filter { it != dragId && it != "draft:" }.getOrNull(i) }
        l.add(if (ref != null) l.indexOf(ref) else l.size, "drop:")
        drop.parent?.let { forced += it }
    }
    fun open(id: String) = searching || id in forced || id !in collapsed
    val ghosts = kept.filter { open(it) && it !in pending }.toSet()
    fun children(id: String): List<String> {
        if (id.startsWith("add:") || id.startsWith("draft:") || id.startsWith("drop:") || !open(id)) return emptyList()
        val l = lists[id] ?: return emptyList()
        return if (id in ghosts) l + "add:$id" else l
    }
    val (placed, total) = MindLayout.layout(lists[null].orEmpty(), ::children, col, gap, heights)
    val places = LinkedHashMap(placed)
    // Beside a leaf: its "add idea" box one column on, level with it.
    for (id in ghosts) {
        if (children(id).isNotEmpty()) continue
        val p = places[id] ?: continue
        places["add:$id"] = MindLayout.Place("add:$id", p.x + col, p.y, MindLayout.ADD_H, id)
    }
    val width = (places.values.maxOfOrNull { it.x } ?: 0f) + nodeW + MindLayout.PAD
    return MindPlan(places, width, max(total, MindLayout.MIN_H))
}

/**
 * The heights of the ideas, worked out from their words and tags as they will be drawn (so the map is laid out
 * without making every idea), each once until its words change.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun rememberIdeaHeights(nodeW: Dp, projectName: (String) -> String): (MindNode, Boolean) -> Float {
    val measurer = rememberTextMeasurer(cacheSize = 0)
    val density = LocalDensity.current
    val names by rememberUpdatedState(projectName)
    return remember(measurer, density, nodeW) {
        val cache = HashMap<String, Pair<String, Float>>()
        val inner = with(density) { (nodeW - MmDimens.NodePadH * 2).roundToPx() }
        val tagStyle = DsType.MonoSmall.copy(fontSize = mv.obitech.crundi.ui.ds.DsPlanningDimens.TagText)
        fun dp(px: Int) = px / density.density
        { n: MindNode, root: Boolean ->
            val tags = mindTags(n, names)
            val sig = n.text + "\u0000" + root + "\u0000" + tags.joinToString("\u0000") { it.icon + it.text }
            cache[n.id]?.takeIf { it.first == sig }?.second ?: run {
                val text = measurer.measure(n.text.ifBlank { "Untitled" }, mindText(root, false), maxLines = MmDimens.RestLines, overflow = TextOverflow.Ellipsis, constraints = Constraints(maxWidth = inner))
                var h = dp(text.size.height) + MmDimens.NodePadV.value * 2
                if (tags.isNotEmpty()) {
                    val room = dp(inner)
                    var rows = 1
                    var x = 0f
                    for (t in tags) {
                        val w = dp(measurer.measure(t.text, tagStyle, maxLines = 1).size.width) + MmDimens.TagChrome.value
                        val need = if (x == 0f) w else x + MmDimens.MetaGap.value + w
                        x = if (need > room && x > 0f) { rows++; w } else need
                    }
                    h += MmDimens.MetaGap.value + rows * MmDimens.TagH.value + (rows - 1) * MmDimens.MetaGap.value
                }
                cache[n.id] = sig to h
                h
            }
        }
    }
}

/** Should motion stay still: the phone's animations off, or a preview or a picture. */
@Composable
internal fun mindStill(): Boolean {
    val ctx = LocalContext.current
    return LocalInspectionMode.current ||
        runCatching { android.provider.Settings.Global.getFloat(ctx.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false)
}

/** What the canvas's gestures read: the map and its plan as they are now, not as when the gesture began. */
private class MindNow {
    var m: MindMap = MindMap()
    var byId: Map<String, MindNode> = emptyMap()
    var shown: (MindNode) -> Boolean = { true }
    var plan: MindPlan? = null
    var onMoveTo: (MindNode, String?, Int?) -> Unit = { _, _, _ -> }
    var onBackground: () -> Unit = {}
}

/** The places the ideas glide from, once, when their places change; at rest nothing runs. */
private class MindGlide {
    var target: MindPlan? = null
    var from: Map<String, Offset> = emptyMap()
    var running: MindPlan? = null
    var t by mutableFloatStateOf(1f)
    fun progress(plan: MindPlan): Float = if (running === plan) t else if (from.isEmpty()) 1f else 0f
    fun at(plan: MindPlan, id: String): Offset {
        val p = plan.places[id] ?: return Offset.Zero
        val to = Offset(p.x, p.y)
        val f = from[id] ?: return to
        val k = progress(plan)
        return if (k >= 1f) to else lerp(f, to, k)
    }
}

/**
 * The canvas. [shown] says which ideas the filters leave (a hidden idea hides those under it); [draft] where a new
 * idea is being typed, [draftKey] counting the ones typed in a row; [deleting] the idea the question is open for and
 * [armed] the one Delete was pressed once on (with [armedWords]); [pending] the ideas still on their way.
 * [corner]: the zoom buttons at the map's bottom right (the bar has no room for them).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MindCanvas(
    m: MindMap,
    view: MindView,
    query: String,
    shown: (MindNode) -> Boolean,
    collapsed: MutableList<String>,
    selected: String?,
    opened: String?,
    editing: String?,
    draft: MindDraft?,
    draftKey: Int,
    deleting: String?,
    armed: String?,
    pending: Set<String>,
    phone: Boolean,
    corner: Boolean,
    projectName: (String) -> String,
    /** Ideas whose words were refused, with why ("" when not said): each carries a "Not saved" mark that [onRetry]s. */
    unsaved: Map<String, String> = emptyMap(),
    onRetry: (String) -> Unit = {},
    onTap: (String) -> Unit,
    onBackground: () -> Unit,
    onAdd: (String) -> Unit,
    onEdited: (MindNode, String?, MindNext) -> Unit,
    onDrafted: (String?, MindNext) -> Unit,
    onMoveTo: (MindNode, String?, Int?) -> Unit,
    modifier: Modifier = Modifier,
    focus: FocusRequester? = null,
    /** A hardware keyboard's keys on the map (the tab's: zoom, Enter, Tab, Delete, walking). */
    onKey: (KeyEvent) -> Boolean = { false },
) {
    val byId = remember(m) { m.nodes.associateBy { it.id } }
    val q = query.trim()
    val density = LocalDensity.current.density
    // What the gestures read, as it is now (they outlive a composition).
    val now = remember { MindNow() }
    now.m = m; now.byId = byId; now.shown = shown; now.onMoveTo = onMoveTo; now.onBackground = onBackground
    val nodeW = if (phone) MmDimens.NodeWPhone else MmDimens.NodeW
    val colW = if (phone) MmDimens.ColWPhone else MmDimens.ColW
    val gapW = if (phone) MmDimens.GapPhone else MmDimens.Gap
    fun isRoot(n: MindNode) = n.parentId == null || now.byId[n.parentId] == null
    fun visibleKids(parent: String?): List<String> =
        (if (parent == null) now.m.nodes.filter { isRoot(it) } else now.m.children(parent)).filter(now.shown).map { it.id }

    // Hold an idea to drag it: onto another to put it under it, onto its top or bottom to put it before or after, onto
    // the empty map for the top level; in a workbench pane a chat, terminal or notes page in another pane takes it too.
    var dragId by remember { mutableStateOf<String?>(null) }
    var dragH by remember { mutableFloatStateOf(0f) }
    var finger by remember { mutableStateOf(Offset.Zero) }
    var canvas by remember { mutableStateOf(Rect.Zero) }
    var dropAt by remember { mutableStateOf<MindDrop?>(null) }
    var dropWant by remember { mutableStateOf<MindDrop?>(null) }
    var target by remember { mutableStateOf<String?>(null) }
    val inPane = LocalPane.current != null
    // Heights as the ideas will be drawn; what is being typed in, as it is.
    val estimate = rememberIdeaHeights(nodeW, projectName)
    val typed = remember { mutableStateMapOf<String, Float>() }
    val sizes = remember { HashMap<String, Int>() }
    val searching = q.isNotEmpty()
    val laid = remember(m, shown, collapsed.toList(), searching, draft, dropAt, dragId, pending, typed.toMap(), phone, estimate) {
        mindPlan(
            m, shown, collapsed, searching, draft, dropAt, dragId, pending,
            heights = { id ->
                typed[id] ?: when {
                    id.startsWith("add:") -> MindLayout.ADD_H
                    id.startsWith("drop:") -> max(MmDimens.DropMinH.value, dragH)
                    id.startsWith("draft:") -> MindLayout.ADD_H * 2
                    else -> byId[id]?.let { estimate(it, isRoot(it)) } ?: MindLayout.MIN_H
                }
            },
            col = colW.value, gap = gapW.value, nodeW = nodeW.value,
        )
    }
    // The same places as before is the same plan: nothing glides, nothing is drawn again.
    val plan = now.plan?.takeIf { it.width == laid.width && it.height == laid.height && it.places == laid.places } ?: laid
    now.plan = plan
    view.density = density
    view.content = Size(plan.width, plan.height)
    LaunchedEffect(view.view, plan.height > 0f) {
        if (!view.fitted && view.view.height > 0) view.first(MmDimens.FirstRoom.value * density)
    }

    // The glide: from where each idea stands now to its new place, once.
    val still = mindStill()
    val glide = remember { MindGlide() }
    if (glide.target !== plan) {
        val was = glide.target
        glide.from = if (was == null || still) emptyMap() else Snapshot.withoutReadObservation { was.places.keys.associateWith { glide.at(was, it) } }
        glide.target = plan
    }
    LaunchedEffect(plan) {
        glide.running = plan
        if (glide.from.isEmpty()) glide.t = 1f
        else { glide.t = 0f; animate(0f, 1f, animationSpec = tween(DsMotion.Enter, easing = DsMotion.Ease)) { v, _ -> glide.t = v } }
    }
    // An idea walked to with the keys comes into view, in one glide that ends.
    LaunchedEffect(view.reveal) {
        val r = view.reveal ?: return@LaunchedEffect
        val p = now.plan?.places?.get(r.id) ?: return@LaunchedEffect
        val target = mindRevealOffset(
            p.x * density, (p.y - p.h / 2) * density, (p.x + nodeW.value) * density, (p.y + p.h / 2) * density,
            view.scale, view.offset, view.view, MmDimens.RevealMargin.value * density,
        ) ?: return@LaunchedEffect
        if (still) view.offset = target
        else { val from = view.offset; animate(0f, 1f, animationSpec = tween(DsMotion.Enter, easing = DsMotion.Ease)) { v, _ -> view.offset = androidx.compose.ui.geometry.lerp(from, target, v) } }
    }
    // A new place is held a moment before the map makes room for it, so the gap does not flicker.
    LaunchedEffect(dropWant) { if (dropWant != dropAt) { kotlinx.coroutines.delay(MmDimens.HoldMs); dropAt = dropWant } }

    fun toMap(w: Offset): Offset = ((w - canvas.topLeft) - view.offset) / view.scale / density
    fun dropFor(at: Offset): Pair<MindDrop?, String?> {
        val d = dragId ?: return null to null
        val plan = now.plan ?: return null to null
        val m = now.m
        val byId = now.byId
        if (PaneDrop.target() != null || !canvas.contains(at)) return null to null
        val c = toMap(at)
        val banned = setOf(d) + descendants(m, d).map { it.id }
        val hit = plan.places.values.lastOrNull { p ->
            val w = if (p.id.startsWith("add:")) MmDimens.AddHitW.value else nodeW.value
            c.x >= p.x && c.x <= p.x + w && c.y >= p.y - p.h / 2 && c.y <= p.y + p.h / 2
        } ?: return MindDrop(null, null) to null     // over the empty map: the top level, last
        return when {
            hit.id == "drop:" -> dropAt to target                       // on the gap it opened: stay as it is
            hit.id.startsWith("draft:") || hit.id in banned -> null to null
            hit.id.startsWith("add:") -> hit.id.removePrefix("add:").takeIf { it !in banned }?.let { MindDrop(it, null) to it } ?: (null to null)
            else -> {
                val node = byId[hit.id] ?: return null to null
                val rel = (c.y - (hit.y - hit.h / 2)) / hit.h.coerceAtLeast(1f)
                val sibs = visibleKids(node.parentId).filter { it != d }
                val i = sibs.indexOf(node.id).coerceAtLeast(0)
                when {
                    rel < MmDimens.EdgeBand -> MindDrop(node.parentId, i) to null
                    rel > 1 - MmDimens.EdgeBand -> MindDrop(node.parentId, i + 1) to null
                    else -> MindDrop(node.id, null) to node.id
                }
            }
        }
    }
    fun endDrag() { dragId = null; dropAt = null; dropWant = null; target = null }

    val visible by remember(plan, density) {
        derivedStateOf(structuralEqualityPolicy()) {
            val vw = view.view
            val s = view.scale
            val o = view.offset
            if (vw.width == 0) emptyList() else {
                val t = MmDimens.Tile.value
                val l = (floor((-o.x / s / density) / t) - 1) * t
                val top = (floor((-o.y / s / density) / t) - 1) * t
                val r = (ceil(((vw.width - o.x) / s / density) / t) + 1) * t
                val b = (ceil(((vw.height - o.y) / s / density) / t) + 1) * t
                plan.places.values.filter { it.x <= r && it.x + nodeW.value >= l && it.y + it.h / 2 >= top && it.y - it.h / 2 <= b }.map { it.id }
            }
        }
    }
    // Always made, wherever they are: what is typed in, the selected idea and the one held (its drag goes on).
    val always = listOfNotNull(editing, selected, dragId, if (plan.places.containsKey("draft:")) "draft:" else null)
    val made = (visible + always.filter { it !in visible && plan.places.containsKey(it) })

    val focusManager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    Box(
        modifier.fillMaxSize().background(DsColors.Bg0).clipToBounds().onSizeChanged { view.view = it }
            .onGloballyPositioned { canvas = it.boundsInWindow() }
            .onKeyEvent(onKey)
            .then(if (focus != null) Modifier.focusRequester(focus).focusable() else Modifier)
            // A tap on the map itself ends any typing there, and lets go of the selection.
            .pointerInput(Unit) { detectTapGestures { focusManager.clearFocus(); keyboard?.hide(); runCatching { focus?.requestFocus() }; now.onBackground() } }
            .pointerInput(Unit) { detectTransformGestures { centroid, pan, zoom, _ -> view.zoomAround(centroid, zoom); view.offset += pan } }
            // A mouse's wheel moves the map; with Ctrl it zooms about the pointer.
            .pointerInput(Unit) {
                awaitPointerEventScope {
                    while (true) {
                        val e = awaitPointerEvent()
                        if (e.type != PointerEventType.Scroll) continue
                        val ch = e.changes.firstOrNull() ?: continue
                        val d = ch.scrollDelta
                        if (e.keyboardModifiers.pointerCtrl) view.zoomAround(ch.position, if (d.y < 0) MmDimens.ZoomStep else 1 / MmDimens.ZoomStep)
                        else view.offset -= Offset(d.x, d.y) * (MmDimens.Tile.toPx() / 4)
                        ch.consume()
                    }
                }
            },
    ) {
        Layout(
            content = {
                for (id in made) key(id) {
                    when {
                        id == "draft:" -> key(draftKey) {
                            DraftBox(
                                Modifier.layoutId(id).width(nodeW).onSizeChanged { typed[id] = it.height / density },
                                onDone = onDrafted,
                            )
                        }
                        id == "drop:" -> DropSlot(Modifier.layoutId(id).width(nodeW).height(max(MmDimens.DropMinH.value, dragH).dp))
                        id.startsWith("add:") -> AddBox(Modifier.layoutId(id).widthIn(max = nodeW)) { onAdd(id.removePrefix("add:")) }
                        else -> byId[id]?.let { n ->
                            val kids = visibleKids(n.id).size
                            Box(
                                Modifier.layoutId(id).width(nodeW)
                                    .onSizeChanged { sizes[n.id] = it.height; if (n.id == editing) typed[n.id] = it.height / density else typed.remove(n.id) }
                                    .then(if (n.id == editing || n.id in pending || n.id.startsWith("tmp")) Modifier else Modifier.pointerInput(n.id) {
                                        detectDragGesturesAfterLongPress(
                                            onDragStart = { p ->
                                                val at = glide.at(now.plan ?: plan, n.id)
                                                val h = sizes[n.id] ?: 0
                                                finger = canvas.topLeft + view.offset + (Offset(at.x * density, at.y * density - h / 2f) + p) * view.scale
                                                dragId = n.id; dragH = h / density
                                                if (inPane) { PaneDrop.start("mindmap", n.id, n.text, finger); PaneDrop.ownGhost = canvas }
                                            },
                                            onDrag = { c, delta ->
                                                c.consume()
                                                finger += delta * view.scale
                                                if (inPane) PaneDrop.finger = finger
                                                val (want, over) = dropFor(finger)
                                                target = over
                                                if (want != dropWant) dropWant = want
                                            },
                                            onDragEnd = {
                                                if (inPane && PaneDrop.target() != null) { endDrag(); PaneDrop.drop(); return@detectDragGesturesAfterLongPress }
                                                if (inPane) PaneDrop.cancel()
                                                val (t, _) = dropFor(finger)
                                                endDrag()
                                                if (t != null) {
                                                    val sibs = visibleKids(n.parentId)
                                                    val from = sibs.indexOf(n.id)
                                                    val same = t.parent == n.parentId && (t.index == from || (t.index == null && from == sibs.lastIndex))
                                                    if (!same) now.onMoveTo(n, t.parent, t.index)
                                                }
                                            },
                                            onDragCancel = { endDrag(); if (inPane) PaneDrop.cancel() },
                                        )
                                    }),
                            ) {
                                IdeaNode(
                                    n, root = isRoot(n), hit = searching && n.matches(q, projectName), dim = searching && !n.matches(q, projectName), selected = n.id == selected,
                                    open = n.id == opened, deleting = n.id == deleting || n.id == armed,
                                    armedWords = if (n.id == armed) armedWords(descendants(m, n.id).size) else null,
                                    dropTarget = dragId != null && target == n.id, pending = n.id in pending, lifted = dragId == n.id,
                                    kids = kids, folded = n.id in collapsed && !searching, tags = mindTags(n, projectName),
                                    unsaved = unsaved[n.id], onRetry = { onRetry(n.id) },
                                    onTap = { runCatching { focus?.requestFocus() }; onTap(n.id) },
                                    onFold = { if (n.id in collapsed) collapsed.remove(n.id) else collapsed.add(n.id) },
                                    editor = if (n.id == editing) { { InlineIdea(n.text, "Idea", mindText(isRoot(n), false), MmDimens.EditLines, draft = false) { t, how -> onEdited(n, t, how) } } } else null,
                                )
                            }
                        }
                    }
                }
            },
            modifier = Modifier
                .wrapContentSize(Alignment.TopStart, unbounded = true)
                .graphicsLayer { translationX = view.offset.x; translationY = view.offset.y; scaleX = view.scale; scaleY = view.scale; transformOrigin = TransformOrigin(0f, 0f) }
                .drawBehind {
                    // The lines: 1 --line-2 from a parent's right edge to each idea's left; dashed to the "add idea" boxes.
                    val w = MmDimens.LinkW.toPx()
                    val dash = PathEffect.dashPathEffect(floatArrayOf(MmDimens.Dash.toPx(), MmDimens.Dash.toPx()))
                    val solid = Path()
                    val dashed = Path()
                    for (pl in plan.places.values) {
                        val pid = pl.parent ?: continue
                        if (plan.places[pid] == null) continue
                        val pp = glide.at(plan, pid)
                        val me = glide.at(plan, pl.id)
                        val sx = (pp.x + nodeW.value) * density; val sy = pp.y * density
                        val ex = me.x * density; val ey = me.y * density
                        val mx = (sx + ex) / 2
                        (if (pl.id.startsWith("add:")) dashed else solid).apply { moveTo(sx, sy); cubicTo(mx, sy, mx, ey, ex, ey) }
                    }
                    drawPath(solid, DsColors.Line2, style = Stroke(w))
                    drawPath(dashed, DsColors.Line2, style = Stroke(w, pathEffect = dash))
                },
        ) { measurables, _ ->
            val placeables = measurables.map { it.layoutId as String to it.measure(Constraints()) }
            layout((plan.width * density).toInt(), (plan.height * density).toInt()) {
                for ((id, p) in placeables) {
                    if (plan.places[id] == null) continue
                    val o = glide.at(plan, id)
                    p.place((o.x * density).toInt(), ((o.y * density) - p.height / 2f).toInt(), zIndex = if (id == editing || id == "draft:" || id == selected) 1f else 0f)
                }
            }
        }
        // The held idea, under the finger, while it is over the map (beyond it the workbench draws the held label).
        if (canvas.contains(finger)) dragId?.let { byId[it] }?.let { d ->
            Box(
                Modifier.offset { IntOffset((finger.x - canvas.left - MmDimens.HoldAtX.toPx() * view.scale).toInt(), (finger.y - canvas.top - MmDimens.HoldAtY.toPx() * view.scale).toInt()) }
                    .graphicsLayer { scaleX = view.scale; scaleY = view.scale; transformOrigin = TransformOrigin(0f, 0f) }
                    .width(nodeW).clip(DsDimens.ShapeCtl).background(DsColors.Bg2).border(DsDimens.Hairline, DsColors.Accent, DsDimens.ShapeCtl)
                    .padding(horizontal = MmDimens.NodePadH, vertical = MmDimens.NodePadV),
            ) { Text(d.text, style = mindText(isRoot(d), false), maxLines = 2, overflow = TextOverflow.Ellipsis) }
        }
        if (corner) Column(
            Modifier.align(Alignment.BottomEnd).padding(DsDimens.S3).clip(DsDimens.ShapeCtl).background(DsColors.Bg1).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl),
        ) {
            DsIconButton("zoom-in", "Zoom in", { view.zoom(MmDimens.ZoomStep) }, phone = phone)
            DsIconButton("zoom-out", "Zoom out", { view.zoom(1 / MmDimens.ZoomStep) }, phone = phone)
            DsIconButton("fit", "Fit the map", { view.fit() }, phone = phone)
        }
    }
}

/** What an idea about to be deleted says over it. */
internal fun armedWords(under: Int) = "Press Delete again to delete " + if (under > 0) "it and the $under idea${if (under == 1) "" else "s"} under it" else "it"

/** The dashed "add idea" box under an open idea: 24 high, 12 --t3, a plus. */
@Composable
private fun AddBox(modifier: Modifier, onClick: () -> Unit) {
    Row(
        modifier.height(MmDimens.AddH).alpha(MmDimens.AddAlpha).clip(DsDimens.ShapeCtl).dsDashedSlot(DsColors.Line2)
            .clickable(onClickLabel = "Add an idea under it", onClick = onClick).padding(horizontal = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        DsIcon("plus", size = MmDimens.MetaIcon, tint = DsColors.T3)
        Text("add idea", style = DsType.Meta.copy(fontSize = MmDimens.AddText), maxLines = 1)
    }
}

/** Where the held idea would land: dashed --accent, "Drop here", its height. */
@Composable
private fun DropSlot(modifier: Modifier) {
    Box(modifier.dsDashedSlot(DsColors.Accent), contentAlignment = Alignment.Center) {
        Text("Drop here", style = DsType.Meta.copy(color = DsColors.Accent))
    }
}

private fun Modifier.dsDashedSlot(c: Color) = this.then(
    Modifier.drawBehind {
        val w = DsDimens.Hairline.toPx()
        val r = DsDimens.RCtl.toPx()
        drawRoundRect(c, topLeft = Offset(w / 2, w / 2), size = Size(size.width - w, size.height - w), cornerRadius = CornerRadius(r, r),
            style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(MmDimens.Dash.toPx(), MmDimens.Dash.toPx()))))
    },
)

private fun Modifier.mindOutline(c: Color) = this.then(
    Modifier.drawBehind {
        // The 2 outline, 1 outside the edge.
        val g = (MmDimens.OutlineGap + MmDimens.Outline / 2).toPx()
        val r = DsDimens.RCtl.toPx() + g
        drawRoundRect(c, topLeft = Offset(-g, -g), size = Size(size.width + 2 * g, size.height + 2 * g), cornerRadius = CornerRadius(r, r), style = Stroke(MmDimens.Outline.toPx()))
    },
)

/** The mark on an idea whose words the server refused (docs/design-system.md, "Not saved"). */
internal const val MIND_NOT_SAVED = "Not saved"

/** One idea on the map: its words (three lines), then its tags; its fold button on the right edge when ideas are under it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun IdeaNode(
    n: MindNode, root: Boolean, hit: Boolean, dim: Boolean, selected: Boolean, open: Boolean, deleting: Boolean, armedWords: String?,
    dropTarget: Boolean, pending: Boolean, lifted: Boolean, kids: Int, folded: Boolean, tags: List<MindTag>,
    onTap: () -> Unit, onFold: () -> Unit, editor: (@Composable () -> Unit)?,
    /** Its words were refused (why, or ""): a --bad "Not saved" mark, pressed to try again. */
    unsaved: String? = null, onRetry: () -> Unit = {},
) {
    val edge = when {
        deleting -> DsColors.Bad
        hit || dropTarget -> DsColors.Accent
        selected || open -> DsColors.Line2
        else -> DsColors.Line
    }
    Box(Modifier.fillMaxWidth().alpha(if (pending) MmDimens.Pending else if (dim || lifted) MmDimens.Dimmed else 1f)) {
        Column(
            Modifier.fillMaxWidth()
                .then(if (selected || deleting) Modifier.mindOutline(if (deleting) DsColors.Bad else DsColors.Accent) else Modifier)
                .clip(DsDimens.ShapeCtl).background(DsColors.Bg2)
                .border(if (dropTarget) MmDimens.Outline else DsDimens.Hairline, edge, DsDimens.ShapeCtl)
                .then(if (editor != null || pending) Modifier else Modifier.clickable(onClickLabel = if (selected) "Edit" else "Select", onClick = onTap))
                .padding(horizontal = MmDimens.NodePadH, vertical = MmDimens.NodePadV),
            verticalArrangement = Arrangement.spacedBy(MmDimens.MetaGap),
        ) {
            if (editor != null) editor()
            else Text(n.text.ifBlank { "Untitled" }, style = mindText(root, n.finished()), maxLines = MmDimens.RestLines, overflow = TextOverflow.Ellipsis)
            if (tags.isNotEmpty() || unsaved != null) FlowRow(horizontalArrangement = Arrangement.spacedBy(MmDimens.MetaGap), verticalArrangement = Arrangement.spacedBy(MmDimens.MetaGap)) {
                for (t in tags) DsTag(t.text, Modifier.semantics { contentDescription = t.said }, color = t.color, icon = t.icon, iconTint = t.tint)
                if (unsaved != null) DsTag(
                    MIND_NOT_SAVED,
                    Modifier.clip(DsDimens.ShapeCtl).clickable(onClickLabel = "Try again", onClick = onRetry)
                        .semantics { contentDescription = if (unsaved.isEmpty()) "$MIND_NOT_SAVED. Press to try again" else "$MIND_NOT_SAVED: $unsaved. Press to try again" },
                    color = DsColors.Bad, icon = "refresh", iconTint = DsColors.Bad,
                )
            }
        }
        // The fold button sits on the right edge, half outside, where the lines leave; folded it says how many.
        if (kids > 0) Box(
            Modifier.align(Alignment.CenterEnd).offset(x = MmDimens.FoldHit / 2).size(MmDimens.FoldHit)
                .clickable(onClickLabel = if (folded) "Show the $kids idea${if (kids == 1) "" else "s"} under it" else "Fold the ideas under it", onClick = onFold),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier.heightIn(min = MmDimens.Fold).widthIn(min = MmDimens.Fold).clip(MmDimens.FoldShape).background(DsColors.Bg3)
                    .border(DsDimens.Hairline, DsColors.Line2, MmDimens.FoldShape).padding(horizontal = if (folded) DsDimens.S1 else 0.dp),
                contentAlignment = Alignment.Center,
            ) {
                if (folded) Text("$kids", style = DsType.Meta.merge(DsType.Figures).copy(fontSize = MmDimens.FoldText, lineHeight = MmDimens.FoldText, color = DsColors.T2))
                else DsIcon("minus", size = MmDimens.FoldIcon, tint = DsColors.T2)
            }
        }
        // Delete pressed once: what would go, over it in --bad.
        if (armedWords != null) Text(
            armedWords, style = DsType.Meta.copy(color = DsColors.Bad), maxLines = 1, softWrap = false,
            modifier = Modifier.align(Alignment.TopStart)
                .layout { m, _ -> val p = m.measure(Constraints()); layout(0, 0) { p.place(0, -p.height - DsDimens.S2.roundToPx()) } }
                .clip(RoundedCornerShape(DsDimens.S1)).background(DsColors.Bg1).border(DsDimens.Hairline, DsColors.Bad, RoundedCornerShape(DsDimens.S1))
                .padding(horizontal = DsDimens.S2, vertical = DsDimens.S05),
        )
    }
}

/**
 * The box a new idea is typed into, where it will be: --accent edge; under it, as a phone's keyboard has no Ctrl or
 * Tab, Next (save it and start the next at its level) and Under it (save it and start one under it).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DraftBox(modifier: Modifier, onDone: (String?, MindNext) -> Unit) {
    var how by remember { mutableStateOf<MindNext?>(null) }
    Column(
        modifier.clip(DsDimens.ShapeCtl).background(DsColors.Bg2).border(DsDimens.Hairline, DsColors.Accent, DsDimens.ShapeCtl)
            .padding(horizontal = MmDimens.NodePadH, vertical = MmDimens.NodePadV),
        verticalArrangement = Arrangement.spacedBy(MmDimens.MetaGap),
    ) {
        InlineIdea("", "New idea", mindText(false, false), MmDimens.DraftLines, draft = true, asked = how, onDone = onDone)
        // The two buttons wrap, as the web's mm-draft__f, rather than cut their words.
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsButton("Next", { how = MindNext.Next }, small = true, variant = DsButtonVariant.Ghost, icon = "corner-down-left", hint = "Save it and start the next idea at the same level")
            DsButton("Under it", { how = MindNext.Nested }, small = true, variant = DsButtonVariant.Ghost, icon = "indent", hint = "Save it and start an idea nested under it")
        }
    }
}

/**
 * An idea typed where it stands. Enter (the keyboard's Done) saves and stops; Shift+Enter is a new line; Ctrl+Enter
 * saves and starts the next at its level, Tab one under it, Shift+Tab one a level out; Esc throws it away. An edit is
 * saved when the box is left; a new idea is not (as the web). [asked]: a button said how to go on. [onDone] once.
 */
@Composable
internal fun InlineIdea(
    initial: String, placeholder: String, style: TextStyle, lines: Int, draft: Boolean, asked: MindNext? = null,
    onDone: (String?, MindNext) -> Unit,
) {
    var text by remember { mutableStateOf(TextFieldValue(initial, TextRange(initial.length))) }
    val focus = remember { FocusRequester() }
    var had by remember { mutableStateOf(false) }
    var finished by remember { mutableStateOf(false) }
    val done by rememberUpdatedState(onDone)
    fun finish(keep: Boolean, how: MindNext) { if (!finished) { finished = true; done(if (keep) text.text else null, how) } }
    LaunchedEffect(asked) { if (asked != null) { finish(true, asked) } }
    Box(Modifier.fillMaxWidth()) {
        if (text.text.isEmpty()) Text(placeholder, style = style.copy(color = DsColors.T3))
        BasicTextField(
            text, { text = it },
            Modifier.fillMaxWidth().focusRequester(focus)
                .onFocusChanged { if (it.isFocused) had = true else if (had) finish(!draft, MindNext.Stop) }
                .onPreviewKeyEvent { e ->
                    if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent e.key == Key.Tab || (e.key == Key.Enter && !e.isShiftPressed) || e.key == Key.Escape
                    val ctrl = e.isCtrlPressed || e.isMetaPressed
                    val walk = if (!draft && ctrl && e.isShiftPressed) when (e.key) {
                        Key.DirectionUp -> MindNext.WalkUp; Key.DirectionDown -> MindNext.WalkDown
                        Key.DirectionLeft -> MindNext.WalkLeft; Key.DirectionRight -> MindNext.WalkRight
                        else -> null
                    } else null
                    when {
                        walk != null -> { finish(true, walk); true }
                        e.key == Key.Enter && ctrl -> { finish(true, MindNext.Next); true }
                        e.key == Key.Enter && !e.isShiftPressed -> { finish(true, MindNext.Stop); true }
                        e.key == Key.Tab -> { finish(true, if (e.isShiftPressed) MindNext.Up else MindNext.Nested); true }
                        e.key == Key.Escape -> { finish(false, MindNext.Stop); true }
                        else -> false
                    }
                },
            textStyle = style,
            cursorBrush = SolidColor(DsColors.T1),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { finish(true, MindNext.Stop) }),
            maxLines = lines,
        )
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    // Gone without Enter or leaving the box (another idea was tapped): an edit is still saved.
    DisposableEffect(Unit) { onDispose { finish(!draft, MindNext.Stop) } }
}
