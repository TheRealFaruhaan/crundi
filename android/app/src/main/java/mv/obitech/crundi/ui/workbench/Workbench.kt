package mv.obitech.crundi.ui.workbench

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.movableContentOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.chats.ChatIcons
import mv.obitech.crundi.ui.chats.TitleBy
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsChipData
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsStrip
import mv.obitech.crundi.ui.ds.dsFocusRing
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.FullScreen
import mv.obitech.crundi.ui.theme.DsChatLog
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/** Everything the workbench draws, for one project. */
data class WorkbenchUi(
    val project: String?,
    val tree: Mosaic,
    /** Every pane by its key (t:, w:, p:). A leaf whose key is missing here shows as empty. */
    val panes: Map<String, PaneView>,
    val layout: WbLayout = WbLayout.Columns,
    val focused: String? = null,
    /** The pane over the whole screen, if any. */
    val full: String? = null,
    val fontScales: Map<String, Float> = emptyMap(),
    /** Signed in as a collaborator: the add menus leave out what is the owner's ([PaneKind.collabHidden]). */
    val collaborator: Boolean = false,
)

/** What the workbench itself does, besides each pane's header ([PaneActions]). */
interface WorkbenchActions : PaneActions {
    fun launch(slotLeafId: String, kind: PaneKind) {}
    /** An empty pane's chip was picked: it is the one shown (its strip key, SLOT_DROP + leaf id). */
    fun showSlot(key: String) {}
    fun splitSlot(leafId: String, dir: Mosaic.Dir) {}
    fun removeSlot(leafId: String) {}
    fun resize(splitId: String, sizes: List<Float>) {}
    /** Add a panel: the Workbench sheet's Add a panel, the tablet's + menu. */
    fun addPanel(kind: PaneKind) {}
    /** Share the width out again (pinned panes keep their size). */
    fun fit() {}
    /** A layout preset. */
    fun preset(p: WbPreset) {}
    /** The phone's One at a time (Columns) or All stacked (Stack). */
    fun setLayout(l: WbLayout) {}
    /**
     * The phone strip's drag (Issue 5d): the chip [key] let go on chip [onto] (strip keys: a pane's key, or an empty
     * pane's SLOT_DROP + leaf id) takes its place, the others shifting; kept with the layout.
     */
    fun reorder(key: String, onto: String) {}
    object None : WorkbenchActions
}

/** The gap between two panes on a tablet, and round them all (dp). */
private const val GUTTER = 8f
/** The narrow tablet fit (F256, the web's SHL_PANEL_MIN, SHL_NARROW_MAX and its sums): a column's least, the widest window it applies to, and the workbench's padding and gap. */
private const val PANEL_MIN = 360f
private const val NARROW_MAX = 1024
private const val NARROW_PAD = 12f
private const val NARROW_GAP = 7f
/** An empty pane's chip (F251, as the web's): it matches the slot's "Remove pane". */
const val EMPTY_PANE = "Empty pane"
/** An empty pane's Remove pane, in its body and on its chip. */
const val REMOVE_PANE = "Remove pane"

/**
 * The Workbench tab: the project's panes.
 *
 * On the phone (dsPhone) the open-panels strip is on top (PhoneStrip): a
 * chip per pane in layout order, the one shown active, and at its end "…"
 * for the Workbench sheet (add a panel, One at a time or All stacked, share
 * the width out again, the layout presets). A pane shown alone has no header
 * row there (Issue 5): the active chip carries the state word, the "You
 * named this" pencil, "…" (the pane's sheet) and Close. With two or more on
 * screen at once (All stacked, a split column) the panes keep their headers
 * and the chips are plain (phoneAlone). A long press drags a chip to reorder. One at a time
 * (Columns) shows a column at a time, full width and frameless; a chip
 * brings its column (there is no sideways swipe); a column split top and
 * bottom shows both its panes, and touching one makes its chip the active
 * one. All stacked (Stack) puts every pane one above another, and a chip
 * scrolls to its pane.
 *
 * On a tablet the whole layout is side by side, each pane in its frame, 8
 * apart; a pinned pane keeps its size and the dividers beside it stay, and a
 * pane's icon drags it onto another to trade places.
 *
 * With no project it is the empty workbench, with Add project
 * ([onAddProject]). [reveal] is a pane to bring into view (one just added),
 * cleared with [onRevealed]. [body] draws a pane's content (PaneBodies.kt in
 * the app; fakes in tests).
 */
@Composable
fun WorkbenchScreen(
    ui: WorkbenchUi,
    actions: WorkbenchActions,
    modifier: Modifier = Modifier,
    pager: PagerState = rememberPagerState { ui.tree.columns().size },
    onAddProject: () -> Unit = {},
    reveal: String? = null,
    onRevealed: () -> Unit = {},
    body: @Composable (PaneView) -> Unit,
) {
    if (ui.project == null) {
        EmptyWorkbench(onAddProject.takeIf { !ui.collaborator }, modifier)
        return
    }
    val phone = dsPhone()
    val still = motionStill()
    val open = ui.panes.values.map { it.kind }.toSet()
    val leafRects = remember { mutableStateMapOf<String, Rect>() }
    val move = remember(leafRects) { PaneMove(leafRects) }
    // Each pane's frame and content, movable: when the layout changes (a
    // split, a removed slot, a column added) the pane moves to its new place
    // with everything in it, instead of being built again; a chat was
    // "Opening the chat" all over after every split.
    val movables = remember { HashMap<String, @Composable (PaneView, WorkbenchUi, Int, @Composable (PaneView) -> Unit) -> Unit>() }
    // The pane last asked for on the phone (a chip, a touch in it, one just added): its chip is the active one. The
    // workbench opens on the pane in use, the one kept from last time.
    var shown by remember { mutableStateOf(ui.focused?.takeIf { ui.tree.stripColumn(it) >= 0 }) }
    movables.keys.retainAll(ui.panes.keys)
    // flags: 1 = in use, 2 = full screen, 4 = pinned. The same content goes
    // full screen and back, so nothing in it is built again.
    val slot: @Composable (PaneView, Int) -> Unit = { v, flags ->
        val m = movables.getOrPut(v.key) {
            movableContentOf { pv: PaneView, u: WorkbenchUi, fl: Int, b: @Composable (PaneView) -> Unit ->
                val isFull = fl and 2 != 0
                // On the phone a panel shown alone has no header row (Issue 5a): the strip's active chip carries "…"
                // and Close. Two or more on screen at once (All stacked, a split column) keep theirs (the owner's
                // ruling). Full screen keeps it.
                val phoneNow = dsPhone()
                val alone = u.tree.leafOf(pv.key)?.let { u.tree.phoneAlone(u.layout, it.id) } ?: true
                PaneFrame(
                    pv, actions, Modifier.fillMaxSize().focusOnTouch { shown = pv.key; actions.focus(pv) },
                    focused = fl and 1 != 0, full = isFull, pinned = fl and 4 != 0, fontScale = u.fontScales[pv.key] ?: 1f,
                    iconModifier = if (isFull) Modifier else Modifier.moveHandle(pv, actions),
                    header = !phoneNow || isFull || !alone,
                ) { PaneContent(pv, u, full = isFull, b) }
            }
        }
        m(v, ui, flags, body)
    }
    // Splits there when the workbench opened stand as they are; one made
    // from now on opens with a short slide (see SplitNode).
    val seen = remember { HashSet<String>().apply { addAll(ui.tree.splitIds()) } }
    // Full screen grows the pane from where it sits to the whole workbench,
    // and shrinks it back (no fade, no backdrop: that flashed black). Its
    // place in the layout stays empty while it is out. Once, each way, and
    // at once when motion is still.
    var shownFull by remember { mutableStateOf<String?>(null) }
    val fullProg = remember { Animatable(0f) }
    var rootRect by remember { mutableStateOf(Rect.Zero) }
    LaunchedEffect(ui.full) {
        val want = ui.full?.takeIf { ui.panes[it] != null }
        if (want != null) {
            if (shownFull != want) { shownFull = want; fullProg.snapTo(0f) }
            if (still) fullProg.snapTo(1f) else fullProg.animateTo(1f, spring(dampingRatio = 0.9f, stiffness = 520f))
        } else if (shownFull != null) {
            if (!still) fullProg.animateTo(0f, tween(220))
            shownFull = null
        }
    }

    // The phone's strip: which pane is shown, the stack's scroll, the Workbench sheet.
    val scope = rememberCoroutineScope()
    val cols = ui.tree.columns()
    val leaves = ui.tree.leaves()
    // Every panel in layout order, an empty pane too (its slot's key, F250): the strip lists them all.
    fun stripKey(l: Mosaic.Leaf): String? = if (l.key == null) SLOT_DROP + l.id else l.key.takeIf { it in ui.panes }
    val order = leaves.mapNotNull(::stripKey)
    // The narrow tablet fit's first column kept, and the strip's keys last time (plain holders: read, never drawn).
    val narrowFrom = remember { IntArray(1) }
    val lastOrder = remember { arrayOfNulls<Set<String>>(1) }
    val stackScroll = rememberScrollState()
    val geom = remember { StackGeom() }
    var sheet by remember { mutableStateOf(false) }
    // The shown panel's sheet, opened from its chip's "…" on the phone (by its key).
    var paneSheet by remember { mutableStateOf<String?>(null) }
    val stackAt by remember(geom, stackScroll) { derivedStateOf { if (geom.each > 0) (stackScroll.value + geom.each / 2) / geom.each else 0 } }
    // The chip selected: the pane last asked for while it is in view, else the first pane in view.
    val asked = shown
    val selectedKey: String? = when {
        !phone -> null
        ui.layout == WbLayout.Stack -> {
            val seenNow = if (geom.each > 0) (geom.view / geom.each).coerceAtLeast(1) else 1
            val i = if (asked == null) -1 else leaves.indexOfFirst { stripKey(it) == asked }
            if (asked != null && asked in order && i >= stackAt && i < stackAt + seenNow) asked
            else leaves.getOrNull(stackAt)?.let(::stripKey) ?: asked
        }
        else -> {
            val colKeys = cols.getOrNull(pager.currentPage)?.leaves()?.mapNotNull(::stripKey).orEmpty()
            if (asked != null && asked in colKeys) asked else colKeys.firstOrNull()
        }
    }
    // Bring a pane (or an empty pane) into view: on the phone its column, or its place in the stack, and its chip;
    // on a narrow tablet, its column among those kept (narrow, below).
    fun show(key: String) {
        shown = key
        if (!phone) return
        scope.launch {
            if (ui.layout == WbLayout.Stack) {
                val i = leaves.indexOfFirst { stripKey(it) == key }
                if (i >= 0 && geom.each > 0) { if (still) stackScroll.scrollTo(i * geom.each) else stackScroll.animateScrollTo(i * geom.each) }
            } else {
                val c = cols.indexOfFirst { col -> col.leaves().any { stripKey(it) == key } }
                if (c >= 0 && c < pager.pageCount) { if (still) pager.scrollToPage(c) else pager.animateScrollToPage(c) }
            }
        }
    }
    // All stacked opens at the pane in use too, at once: when the stack is measured (it was not, before the first frame).
    LaunchedEffect(Unit) {
        val i = shown?.let { k -> leaves.indexOfFirst { stripKey(it) == k } } ?: -1
        if (!phone || ui.layout != WbLayout.Stack || i <= 0) return@LaunchedEffect
        stackScroll.scrollTo(i * snapshotFlow { geom.each }.first { it > 0 })
    }
    LaunchedEffect(reveal, cols.size) {
        val k = reveal ?: return@LaunchedEffect
        if (k in ui.panes) show(k)
        onRevealed()
    }

    CompositionLocalProvider(
        LocalPaneSlot provides slot,
        LocalSeenSplits provides seen,
        LocalShownFull provides shownFull,
        LocalLeafRects provides leafRects,
        LocalPaneMove provides (if (phone) null else move),
    ) {
        // paneDropKeeper: a file or card held from a pane stays held when its pane leaves the screen (Issue 13).
        BoxWithConstraints(modifier.fillMaxSize().background(DsColors.Bg0).onGloballyPositioned { rootRect = it.boundsInWindow() }.paneDropKeeper()) {
            // The narrow tablet fit (F256, the web's shlNarrowFit): up to 1024 wide, when the root row's columns
            // cannot each have 360, only floor((w - 12 + 7) / 367) of them (at least one) are in view, the shown
            // panel's always among them, and the strip lists every panel to bring the others in. Not in full screen.
            val rootRow = (ui.tree as? Mosaic.Split)?.takeIf { it.dir == Mosaic.Dir.Row }
            val fits = maxOf(1, ((maxWidth.value - NARROW_PAD + NARROW_GAP) / (PANEL_MIN + NARROW_GAP)).toInt())
            val narrow = !phone && LocalConfiguration.current.screenWidthDp <= NARROW_MAX && rootRow != null && rootRow.kids.size > fits && ui.full == null
            val keep: IntRange? = if (!narrow || rootRow == null) null else {
                // The shown panel's column, else the focused pane's, else the first (the web's shlNarrowFit).
                fun colOf(k: String?): Int? = k?.let { kk -> rootRow.kids.indexOfFirst { col -> col.leaves().any { stripKey(it) == kk } } }?.takeIf { it >= 0 }
                val want = colOf(shown) ?: colOf(ui.focused) ?: 0
                var a = narrowFrom[0].coerceIn(0, rootRow.kids.size - fits)
                if (want < a) a = want else if (want > a + fits - 1) a = want - fits + 1
                a until a + fits
            }
            // Remembered once this composition is applied (not while it is worked out), so the window stays put.
            SideEffect { if (keep != null) narrowFrom[0] = keep.first }
            // A panel just added (a split's empty pane too) becomes the one shown, as on the phone (the web's); a
            // shown panel that has gone is forgotten, so the focused pane's column is the one kept (F262).
            LaunchedEffect(order) {
                if (shown != null && shown !in order) shown = null
                val before = lastOrder[0]
                if (narrow && before != null) {
                    val fresh = order.filter { it !in before }
                    if (fresh.isNotEmpty() && fresh.size < order.size) shown = fresh.last()
                }
                lastOrder[0] = order.toSet()
            }
            val narrowSelected = if (keep == null || rootRow == null) null else
                shown?.takeIf { k -> rootRow.kids.withIndex().any { (i, col) -> i in keep && col.leaves().any { stripKey(it) == k } } }
                    ?: rootRow.kids.getOrNull(keep.first)?.leaves()?.firstNotNullOfOrNull(::stripKey)
            // A chip per panel in layout order (an empty pane's says so): the phone's strip and the narrow tablet's.
            val chips = if (phone || narrow) order.map { k -> ui.panes[k]?.let { v -> DsChipData(k, paneHead(v).title + (v.branch?.let { " \u00b7 $it" } ?: ""), chipDot(v), v.pane?.icon?.takeIf { ChatIcons.known(it.name) }) } ?: DsChipData(k, EMPTY_PANE, null) } else emptyList()
            Column(Modifier.fillMaxSize()) {
                if (phone) DsTheme {
                    // The active chip carries the panel's tools only while it is shown alone; with two or more on
                    // screen they keep their headers and every chip is plain (the owner's ruling, Issue 5).
                    val activeView = selectedKey?.let { ui.panes[it] }
                        ?.takeIf { av -> ui.tree.leafOf(av.key)?.let { ui.tree.phoneAlone(ui.layout, it.id) } ?: true }
                    // An empty pane shown alone: its chip carries Remove pane, as its body does (the web's leaf-remove).
                    val emptyAlone = selectedKey?.takeIf { it.startsWith(SLOT_DROP) }?.removePrefix(SLOT_DROP)
                        ?.takeIf { id -> ui.tree.leaves().size > 1 && ui.tree.phoneAlone(ui.layout, id) }
                    val active = when {
                        activeView != null -> {
                            val av = activeView
                            val (armed, close) = rememberPaneClose(av, actions)
                            StripActive(paneState(av), { paneSheet = av.key }, paneSheet == av.key, close, armed, named = TitleBy.marked(av.pane), closeLabel = paneHead(av).closeLabel)
                        }
                        emptyAlone != null -> StripActive(null, null, false, { actions.removeSlot(emptyAlone) }, false, closeLabel = REMOVE_PANE)
                        else -> null
                    }
                    PhoneStrip(
                        chips = chips,
                        selected = selectedKey?.let { order.indexOf(it) } ?: -1,
                        onSelect = { i -> order.getOrNull(i)?.let { k -> show(k); ui.panes[k]?.let { v -> actions.focus(v) } ?: actions.showSlot(k) } },
                        onReorder = { k, onto -> actions.reorder(k, onto); shown = k },
                        active = active,
                        end = { DsIconButton("more", "Workbench", { sheet = true }, open = sheet) },
                    )
                    // Its sheet (and what its rows open) stays composed with the active chip, as the header's did.
                    if (activeView != null) PaneSheetHost(
                        activeView, actions, open = paneSheet == activeView.key, onDismiss = { paneSheet = null },
                        pinned = ui.tree.leafOf(activeView.key)?.pin != null, fontScale = ui.fontScales[activeView.key] ?: 1f,
                    )
                } else if (narrow) DsTheme {
                    val chosen = narrowSelected
                    DsStrip(
                        chips = chips,
                        selected = chosen?.let { order.indexOf(it) } ?: -1,
                        onSelect = { i -> order.getOrNull(i)?.let { k -> show(k); ui.panes[k]?.let { v -> actions.focus(v) } ?: actions.showSlot(k) } },
                        // The narrow tablet strip is the chips alone (the web's): its panels keep their headers (Issue 5e).
                    )
                }
                Box(Modifier.fillMaxWidth().weight(1f)) {
                    when {
                        !phone -> Box(Modifier.fillMaxSize().padding(GUTTER.dp)) {
                            CompositionLocalProvider(LocalNarrow provides keep?.let { k -> rootRow!!.id to k }) { MosaicNode(ui.tree, ui, actions, open, body) }
                        }
                        ui.layout == WbLayout.Stack -> StackLayout(ui, actions, open, body, stackScroll, geom)
                        // Always the pager, even for one column: going from one column
                        // to two then keeps the pane where it is (in the same page)
                        // instead of moving it into a new container, which rebuilt it.
                        // A page is known by the first pane in its column, not the
                        // column's own id: splitting a pane makes the column a new
                        // split with a new id, and the pager then threw the page
                        // away and built the chat in it again.
                        // No sideways swipe between panels (Issue 5c): a chip shows its panel. So nothing in a panel has
                        // its touches taken by the row of columns.
                        else -> HorizontalPager(pager, Modifier.fillMaxSize(), userScrollEnabled = false, beyondViewportPageCount = 1, key = { i -> cols.getOrNull(i)?.let { c -> c.leaves().firstNotNullOfOrNull { it.key } ?: c.id } ?: i }) { i ->
                            Box(Modifier.fillMaxSize()) { cols.getOrNull(i)?.let { MosaicNode(it, ui, actions, open, body) } }
                        }
                    }
                }
            }
            HeldItem(pager, cols.size, phone)
            // Full screen: the pane moves (alive) into this layer, growing from
            // its own place; the shell slides its bars away meanwhile (FullScreen).
            val fullView = ui.full?.let { ui.panes[it] }
            DisposableEffect(fullView?.key) {
                FullScreen.pane = fullView?.key
                onDispose { FullScreen.pane = null }
            }
            if (fullView != null) BackHandler { actions.full(fullView, false) }
            val shownView = shownFull?.let { ui.panes[it] }
            if (shownView != null) {
                val from = leafRects[shownView.key]?.translate(-rootRect.left, -rootRect.top)
                // Laid out once at full size; only scale and position move, so a
                // chat is not laid out again on every frame (which stuttered).
                Box(
                    Modifier.fillMaxSize().graphicsLayer {
                        val t = fullProg.value
                        val fw = size.width.coerceAtLeast(1f); val fh = size.height.coerceAtLeast(1f)
                        val r = from ?: Rect(0f, 0f, fw, fh)
                        transformOrigin = TransformOrigin(0f, 0f)
                        scaleX = (r.width / fw) + (1f - r.width / fw) * t
                        scaleY = (r.height / fh) + (1f - r.height / fh) * t
                        translationX = r.left * (1f - t)
                        translationY = r.top * (1f - t)
                        clip = true
                    },
                ) { LocalPaneSlot.current(shownView, (if (fullView != null) 3 else 1) or (if (ui.tree.leafOf(shownView.key)?.pin != null) 4 else 0)) }
            }
        }
        if (sheet) DsTheme {
            DsBottomSheet(onDismiss = { sheet = false }, title = "Workbench") { WorkbenchSheetRows(ui.layout, actions, ui.collaborator) { sheet = false } }
        }
    }
}

/**
 * On the phone, whether leaf [leafId]'s panel is the only one on screen (the owner's ruling on Issue 5): One at a
 * time with its column a single panel. All stacked with two or more panels, or a column split top and bottom, shows
 * two or more at once, and those keep their header rows. A leaf not in the tree counts as alone.
 */
fun Mosaic.phoneAlone(layout: WbLayout, leafId: String): Boolean = when (layout) {
    WbLayout.Stack -> leaves().size <= 1
    WbLayout.Columns -> columns().firstOrNull { col -> col.leaves().any { it.id == leafId } }?.leaves()?.size?.let { it <= 1 } ?: true
}

/**
 * A chip's dot (Q4): a chat's or terminal's state, a parked pane's hollow dot; panels have none. The dot's word is
 * what a screen reader hears: the state's own word, why a parked pane was closed, or for an idle live pane what
 * its header says aloud (DsPanelState.say, "Running").
 */
fun chipDot(v: PaneView): DsPanelState? = paneState(v)?.let { s ->
    when {
        s.word != null -> s
        v.kind == PaneKind.Parked -> s.copy(word = parkedWhy(v.pane?.reason))
        else -> s.copy(word = s.say ?: "Running")
    }
}

/**
 * Something held from a pane (a file from Files, a Kanban card): drawn over
 * every pane, and on the phone, resting at the screen's edge slides to the
 * next column. A source that draws its own held item in its pane (ownGhost)
 * keeps this label away until the finger leaves that pane.
 */
@Composable
private fun HeldItem(pager: PagerState, columns: Int, phone: Boolean) {
    PaneDrop.text ?: return
    var rootAt by remember { mutableStateOf(Offset.Zero) }
    var rootW by remember { mutableIntStateOf(0) }
    Box(Modifier.fillMaxSize().onGloballyPositioned { rootAt = it.positionInWindow(); rootW = it.size.width }) {
        if (PaneDrop.ownGhost?.contains(PaneDrop.finger) != true) Row(
            Modifier.offset { IntOffset((PaneDrop.finger.x - rootAt.x - GhostX.toPx()).toInt(), (PaneDrop.finger.y - rootAt.y - GhostY.toPx()).toInt()) }
                .dsFloatShadow(DsDimens.RCtl).background(DsColors.Bg2, DsDimens.ShapeCtl)
                .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
        ) { Text(PaneDrop.label, style = DsChatLog.CodeText, maxLines = 1) }
    }
    if (!phone) return
    val edge = with(LocalDensity.current) { 36.dp.toPx() }
    val side = when {
        rootW == 0 -> 0
        PaneDrop.finger.x - rootAt.x < edge -> -1
        PaneDrop.finger.x - rootAt.x > rootW - edge -> 1
        else -> 0
    }
    // Only while something is held at an edge: it stops as soon as the finger moves in or lets go.
    LaunchedEffect(side, columns) {
        if (side == 0 || columns <= 1) return@LaunchedEffect
        while (true) {
            delay(450)
            val next = (pager.currentPage + side).coerceIn(0, columns - 1)
            if (next == pager.currentPage) break
            pager.animateScrollToPage(next)
        }
    }
}

/** Drag to reorder on a tablet: which pane is held, where the finger is, and the pane under it. */
private class PaneMove(private val rects: Map<String, Rect>) {
    var key by mutableStateOf<String?>(null)
    var finger by mutableStateOf(Offset.Zero)
    /** The pane the held one would trade places with (read only where it is drawn, so only it redraws). */
    val target by derivedStateOf { key?.let { k -> rects.entries.firstOrNull { it.key != k && it.value.contains(finger) }?.key } }
}

/**
 * The header's icon as the drag handle (tablet): held and moved, the pane
 * goes where it is let go, trading places with the pane there.
 */
@Composable
private fun Modifier.moveHandle(v: PaneView, actions: PaneActions): Modifier {
    val move = LocalPaneMove.current ?: return this
    var at by remember { mutableStateOf(Offset.Zero) }
    return this
        .onGloballyPositioned { at = it.positionInWindow() }
        .pointerInput(v.key) {
            detectDragGestures(
                onDragStart = { o -> move.key = v.key; move.finger = at + o },
                onDragEnd = { val t = move.target; move.key = null; if (t != null) actions.dropOn(v, t) },
                onDragCancel = { move.key = null },
            ) { c, d -> c.consume(); move.finger += d }
        }
}

@Composable
private fun MosaicNode(n: Mosaic, ui: WorkbenchUi, actions: WorkbenchActions, open: Set<PaneKind>, body: @Composable (PaneView) -> Unit) {
    when (n) {
        is Mosaic.Leaf -> {
            val v = n.key?.let { ui.panes[it] }
            val flags = (if (ui.focused == v?.key) 1 else 0) or (if (n.pin != null) 4 else 0)
            // An empty slot takes a held pane too (the web's empty leaf: "Drop a panel here or launch a new one").
            if (v == null) Box(Modifier.fillMaxSize().leafRect(SLOT_DROP + n.id)) {
                EmptySlot(open, { actions.launch(n.id, it) }, { actions.splitSlot(n.id, it) }, if (ui.tree.leaves().size > 1) ({ actions.removeSlot(n.id) }) else null, collaborator = ui.collaborator)
                val move = LocalPaneMove.current
                if (move != null && move.target == SLOT_DROP + n.id) Box(Modifier.matchParentSize().border(DsDimens.DropLine, DsColors.T2, DsDimens.ShapePanelFrame))
            }
            else if (LocalShownFull.current == v.key) Box(Modifier.fillMaxSize().clip(DsDimens.ShapePanelFrame).background(DsColors.Bg1).leafRect(v.key))
            else Box(Modifier.fillMaxSize().leafRect(v.key)) {
                LocalPaneSlot.current(v, flags)
                // The pane a held one would trade places with.
                val move = LocalPaneMove.current
                if (move != null && move.target == v.key) Box(Modifier.matchParentSize().border(DsDimens.DropLine, DsColors.T2, DsDimens.ShapePanelFrame))
            }
        }
        is Mosaic.Split -> SplitNode(n, ui, actions, open, body)
    }
}

/**
 * A split: its parts by their sizes, a divider between each to drag. On a
 * tablet a part holding pinned panes keeps their size (Mosaic.fixed) and
 * the dividers beside it do not move.
 */
@Composable
private fun SplitNode(s: Mosaic.Split, ui: WorkbenchUi, actions: WorkbenchActions, open: Set<PaneKind>, body: @Composable (PaneView) -> Unit) {
    var sizes by remember(s.id, s.sizes) { mutableStateOf(s.sizes) }
    val tablet = LocalPaneMove.current != null
    // A split just made grows its new part from nothing (the web's slot
    // sliding in), rather than the layout jumping. Once, and not when motion is still.
    val seen = LocalSeenSplits.current
    val still = motionStill()
    val grow = remember(s.id) { Animatable(if (seen.add(s.id) && !still) 0f else 1f) }
    LaunchedEffect(s.id) { if (grow.value < 1f) grow.animateTo(1f, tween(260)) }
    fun weightOf(i: Int): Float {
        val base = sizes.getOrElse(i) { 1f }.coerceAtLeast(1f)
        val last = s.kids.lastIndex
        if (grow.value >= 1f || last < 1) return base
        val newest = sizes.getOrElse(last) { 1f }.coerceAtLeast(1f)
        return when (i) {
            last -> (newest * grow.value).coerceAtLeast(0.01f)
            last - 1 -> base + newest * (1f - grow.value)
            else -> base
        }
    }
    // Each part's length along this split, as laid out (read by a divider's drag, never drawn).
    val lengths = remember(s.id) { HashMap<String, Int>() }
    val vertical = s.dir == Mosaic.Dir.Col
    // The pinned size of each part along this split, on a tablet (null: it flexes).
    val fixed = s.kids.map { k -> if (!tablet) null else k.fixed(GUTTER).let { if (vertical) it.h else it.w } }
    // The narrow tablet fit (F256): of the root row, only the columns kept in view are laid out.
    val keep = if (vertical) null else LocalNarrow.current?.takeIf { it.first == s.id }?.second
    val content: @Composable (Int) -> Unit = { i ->
        if (i > 0) Divider(vertical, tablet, locked = fixed[i - 1] != null || fixed[i] != null, onDrag = { px ->
            // Scaled by the pair on either side, as the web's gutter drag (its pixels and its sizes), so the divider
            // moves with the finger whatever else is laid out or dropped beside them (F261).
            val pairPx = ((lengths[s.kids[i - 1].id] ?: 0) + (lengths[s.kids[i].id] ?: 0)).coerceAtLeast(1)
            val d = px / pairPx * (sizes[i - 1] + sizes[i])
            val a = sizes[i - 1] + d; val b = sizes[i] - d
            if (a >= 12f && b >= 12f) sizes = sizes.toMutableList().also { it[i - 1] = a; it[i] = b }
        }, onEnd = { actions.resize(s.id, sizes) })
    }
    // Each part, with the divider before it, under its own key: a part keeps its divider (and that divider's
    // gesture) when the kept range moves or a part comes or goes.
    if (vertical) Column(Modifier.fillMaxSize()) {
        s.kids.forEachIndexed { i, kid ->
            key(kid.id) {
                content(i)
                val f = fixed[i]
                Box((if (f != null) Modifier.fillMaxWidth().height(f.dp) else Modifier.fillMaxWidth().weight(weightOf(i))).clipToBounds().onSizeChanged { lengths[kid.id] = it.height }) { MosaicNode(kid, ui, actions, open, body) }
            }
        }
    } else Row(Modifier.fillMaxSize()) {
        // A divider only between two kept columns.
        s.kids.forEachIndexed { i, kid ->
            if (keep != null && i !in keep) return@forEachIndexed
            key(kid.id) {
                if (keep == null || i - 1 in keep) content(i)
                val f = fixed[i]
                Box((if (f != null) Modifier.fillMaxHeight().width(f.dp) else Modifier.fillMaxHeight().weight(weightOf(i))).clipToBounds().onSizeChanged { lengths[kid.id] = it.width }) { MosaicNode(kid, ui, actions, open, body) }
            }
        }
    }
}

/**
 * The gutter between two panes: on the phone a 10 strip with a short
 * hairline handle in its middle, on a tablet the 8 gap between frames. Dragged,
 * the line shows in --t2. Beside a pinned pane on a tablet it is [locked].
 */
@Composable
private fun Divider(vertical: Boolean, tablet: Boolean, locked: Boolean, onDrag: (Float) -> Unit, onEnd: () -> Unit) {
    var dragging by remember { mutableStateOf(false) }
    // The gesture runs on across recompositions: it calls what the last one gave it, never a stale pair (F261).
    val drag0 by rememberUpdatedState(onDrag)
    val end0 by rememberUpdatedState(onEnd)
    val line = if (dragging) DsColors.T2 else DsColors.Line2
    val thick = if (tablet) GUTTER.dp else 10.dp
    val drag = if (locked) Modifier else Modifier.pointerInput(vertical) {
        if (vertical) detectVerticalDragGestures(onDragStart = { dragging = true }, onDragEnd = { dragging = false; end0() }, onDragCancel = { dragging = false }) { c, dy -> c.consume(); drag0(dy) }
        else detectHorizontalDragGestures(onDragStart = { dragging = true }, onDragEnd = { dragging = false; end0() }, onDragCancel = { dragging = false }) { c, dx -> c.consume(); drag0(dx) }
    }
    val handle = !tablet || dragging
    if (vertical) Box(Modifier.fillMaxWidth().height(thick).then(drag), contentAlignment = Alignment.Center) {
        if (handle) Box(Modifier.width(HandleL).height(DsDimens.DropLine).clip(CircleShape).background(line))
    } else Box(Modifier.fillMaxHeight().width(thick).then(drag), contentAlignment = Alignment.Center) {
        if (handle) Box(Modifier.height(HandleL).width(DsDimens.DropLine).clip(CircleShape).background(line))
    }
}

/** Where the stack's panes are, for the strip: each pane's height with its hairline, and the height shown. */
private class StackGeom {
    var each by mutableIntStateOf(0)
    var view by mutableIntStateOf(0)
}

/** All stacked: every pane in order, each at least 320 high, a hairline between (the web's phone stack). */
@Composable
private fun StackLayout(ui: WorkbenchUi, actions: WorkbenchActions, open: Set<PaneKind>, body: @Composable (PaneView) -> Unit, scroll: ScrollState, geom: StackGeom) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val leaves = ui.tree.leaves()
        val each = maxOf(320.dp, maxHeight / leaves.size.coerceAtLeast(1))
        val d = LocalDensity.current
        val eachPx = with(d) { (each + DsDimens.Hairline).roundToPx() }
        val viewPx = with(d) { maxHeight.roundToPx() }
        SideEffect { geom.each = eachPx; geom.view = viewPx }
        Column(Modifier.fillMaxSize().verticalScroll(scroll)) {
            leaves.forEachIndexed { i, l ->
                Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(if (i > 0) DsColors.Line else Color.Transparent))
                Box(Modifier.fillMaxWidth().height(each)) { MosaicNode(l, ui, actions, open, body) }
            }
        }
    }
}

/**
 * The Workbench sheet (the strip's "…" on the phone): Add a panel, then
 * Layout: One at a time or All stacked (Q2), Share the width out again, and
 * the five presets. Every row closes it ([done]).
 */
@Composable
fun ColumnScope.WorkbenchSheetRows(layout: WbLayout, actions: WorkbenchActions, collaborator: Boolean = false, done: () -> Unit = {}) {
    fun go(act: () -> Unit): () -> Unit = { done(); act() }
    SheetGroup("Add a panel")
    for (k in PaneKind.addable(collaborator)) DsSheetRow(k.icon, k.label, go { actions.addPanel(k) })
    SheetGroup("Layout")
    ChoiceRow("square", "One at a time", layout == WbLayout.Columns, go { actions.setLayout(WbLayout.Columns) })
    ChoiceRow("layers", "All stacked", layout == WbLayout.Stack, go { actions.setLayout(WbLayout.Stack) })
    DsSheetRow("move", "Share the width out again", go { actions.fit() })
    Text(
        "Layouts: how the panels are grouped into columns",
        style = DsType.Meta,
        modifier = Modifier.padding(start = DsDimens.SheetRowPadH, end = DsDimens.SheetRowPadH, top = DsDimens.S2, bottom = DsDimens.S1),
    )
    for (p in WbPreset.entries) PresetRow(p, go { actions.preset(p) })
}

/** A group's name in a sheet: 12 in --t3. */
@Composable
private fun SheetGroup(text: String) {
    Text(text, style = DsType.Meta, modifier = Modifier.padding(start = DsDimens.SheetRowPadH, end = DsDimens.SheetRowPadH, top = DsDimens.S3, bottom = DsDimens.S1).semantics { heading() })
}

/** One of a set of choices as a sheet row: the chosen one on --bg3 with a tick at its end. */
@Composable
private fun ChoiceRow(icon: String, label: String, on: Boolean, onClick: () -> Unit) {
    DsSheetRow(
        icon, label, onClick,
        modifier = if (on) Modifier.background(DsColors.Selected, DsDimens.ShapeSheetRow).semantics { this.selected = true } else Modifier,
        trailing = if (on) ({ DsIcon("check", size = DsDimens.Icon, tint = DsColors.T3) }) else null,
    )
}

/** A layout preset as a sheet row, its drawing where the icon goes (the web's lay-ic). */
@Composable
private fun PresetRow(p: WbPreset, onClick: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    Row(
        Modifier
            .dsFocusRing(focused, DsDimens.ShapeSheetRow, inside = true)
            .fillMaxWidth()
            .heightIn(min = DsDimens.HRow)
            .background(if (pressed) DsColors.Pressed else Color.Transparent, DsDimens.ShapeSheetRow)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
            .padding(horizontal = DsDimens.SheetRowPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.SheetRowGap),
    ) {
        WbPresetIcon(p, Modifier.size(DsDimens.IconSheet), DsColors.T2)
        Text(p.label, style = DsType.SheetRow, maxLines = 1, modifier = Modifier.weight(1f))
    }
}

/**
 * A preset's drawing (the web's lay-ic: rounded boxes on a 24 by 18 grid,
 * stroke 1.6), for the Workbench sheet and the tablet's Layout menu.
 */
@Composable
fun WbPresetIcon(p: WbPreset, modifier: Modifier = Modifier, tint: Color = DsColors.T2) {
    val boxes: List<FloatArray> = when (p) {
        WbPreset.TwoColumns -> listOf(floatArrayOf(1f, 1f, 10f, 16f), floatArrayOf(13f, 1f, 10f, 16f))
        WbPreset.ThreeColumns -> listOf(floatArrayOf(1f, 1f, 6.3f, 16f), floatArrayOf(8.85f, 1f, 6.3f, 16f), floatArrayOf(16.7f, 1f, 6.3f, 16f))
        WbPreset.Cross -> listOf(floatArrayOf(1f, 1f, 10f, 7.5f), floatArrayOf(13f, 1f, 10f, 7.5f), floatArrayOf(1f, 9.5f, 10f, 7.5f), floatArrayOf(13f, 9.5f, 10f, 7.5f))
        WbPreset.LeftRightSplit -> listOf(floatArrayOf(1f, 1f, 10f, 16f), floatArrayOf(13f, 1f, 10f, 7.5f), floatArrayOf(13f, 9.5f, 10f, 7.5f))
        WbPreset.TopBottomSplit -> listOf(floatArrayOf(1f, 1f, 22f, 7.5f), floatArrayOf(1f, 9.5f, 10f, 7.5f), floatArrayOf(13f, 9.5f, 10f, 7.5f))
    }
    Canvas(modifier) {
        val k = minOf(size.width / 24f, size.height / 18f)
        val ox = (size.width - 24f * k) / 2f
        val oy = (size.height - 18f * k) / 2f
        for (b in boxes) drawRoundRect(
            tint,
            topLeft = Offset(ox + b[0] * k, oy + b[1] * k),
            size = Size(b[2] * k, b[3] * k),
            cornerRadius = CornerRadius(1.2f * k),
            style = Stroke(1.6f * k),
        )
    }
}

/**
 * No project: the placeholder in the system's look (3.12): `terminal` 20 in
 * --t3, "Select a project to open the workbench" 13 --t2, "Or add a new
 * project" 12 --t3, and Add project.
 */
@Composable
fun EmptyWorkbench(onAddProject: (() -> Unit)?, modifier: Modifier = Modifier) {
    DsTheme {
        Box(modifier.fillMaxSize().background(DsColors.Bg0).padding(DsDimens.S6), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsIcon("terminal", size = DsDimens.S5, tint = DsColors.T3)
                Text("Select a project to open the workbench", style = DsType.Control.copy(color = DsColors.T2), textAlign = TextAlign.Center)
                // A collaborator has the projects they were given: adding one is the owner's.
                if (onAddProject != null) {
                    Text("Or add a new project", style = DsType.Meta, textAlign = TextAlign.Center, modifier = Modifier.padding(top = DsDimens.S2))
                    DsButton("Add project", onAddProject, icon = "plus")
                }
            }
        }
    }
}

/** The ids of every split in a tree. */
private fun Mosaic.splitIds(): List<String> = when (this) {
    is Mosaic.Leaf -> emptyList()
    is Mosaic.Split -> listOf(id) + kids.flatMap { it.splitIds() }
}

/** Draws a pane where it stands in the layout, keeping it alive as it moves (see WorkbenchScreen). */
private val LocalPaneSlot = staticCompositionLocalOf<@Composable (PaneView, Int) -> Unit> { { _, _ -> } }
/** The splits the workbench has drawn: one not among them is new, and grows in. */
private val LocalSeenSplits = staticCompositionLocalOf<MutableSet<String>> { HashSet() }
/** The pane shown full screen (or animating to or from it), drawn in the layer, not in its slot. */
private val LocalShownFull = compositionLocalOf<String?> { null }
/** The narrow tablet fit (F256): the root row's id and the columns kept in view, or null when every column shows. */
private val LocalNarrow = compositionLocalOf<Pair<String, IntRange>?> { null }
/** Where each pane sits on screen, for full screen to grow from and a held pane to land on. */
private val LocalLeafRects = staticCompositionLocalOf<MutableMap<String, Rect>> { mutableMapOf() }
/** Drag to reorder, on a tablet only (null on the phone, where the strip follows the layout). */
private val LocalPaneMove = staticCompositionLocalOf<PaneMove?> { null }

@Composable
private fun Modifier.leafRect(key: String): Modifier {
    val rects = LocalLeafRects.current
    // A slot or pane that goes takes its place with it, so a held pane never lands where nothing is.
    DisposableEffect(rects, key) { onDispose { rects.remove(key) } }
    return this.then(Modifier.onGloballyPositioned { rects[key] = it.boundsInWindow() })
}

/** A pane's body with [LocalPane] set, so the screen inside knows it is in a pane. */
@Composable
private fun PaneContent(v: PaneView, ui: WorkbenchUi, full: Boolean, body: @Composable (PaneView) -> Unit) {
    CompositionLocalProvider(LocalPane provides PaneInfo(v.key, v.kind, ui.fontScales[v.key] ?: 1f, full)) {
        Box(Modifier.fillMaxSize()) { body(v) }
    }
}

/** Mark a pane as the one in use when it is touched, without taking the touch from what is inside it. */
private fun Modifier.focusOnTouch(onFocus: () -> Unit): Modifier = pointerInput(Unit) {
    awaitPointerEventScope {
        while (true) {
            val e = awaitPointerEvent(PointerEventPass.Initial)
            if (e.changes.any { it.pressed && !it.previousPressed }) onFocus()
        }
    }
}

/** Used by the add menu's "Fit" and the empty workbench: at least one slot to launch into. */
fun Mosaic.withSlot(): Mosaic = if (leaves().isEmpty()) Mosaic.leaf(null) else this

// ─── Its own sizes ───

/** The pane being dragged stands this far left of and over the finger. */
private val GhostX = 40.dp
private val GhostY = 28.dp
/** A divider's handle. */
private val HandleL = 36.dp
