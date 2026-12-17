package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import mv.obitech.crundi.ui.ds.DS_NAMED_MARK
import mv.obitech.crundi.ui.ds.DsArmedClose
import mv.obitech.crundi.ui.ds.DsChip
import mv.obitech.crundi.ui.ds.DsChipData
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.ds.DsToolsChip
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/** How long a held chip (or a held file) rests over another chip before that panel is shown (Issue 5d). */
const val STRIP_HOVER_MS = 600L
/** What a screen reader hears for the pencil after a title the person named (the header's). */
const val NAMED_MARK = DS_NAMED_MARK
/** How far the strip scrolls each frame while something is held at an edge. */
private val STRIP_SCROLL_STEP = 6.dp

/**
 * What the shown panel's chip carries on the phone when it is shown alone (Issue 5a, 5b): the header's state (the
 * waiting word takes the title's place while it shows, a working panel's timer goes after the title), the "You named
 * this" pencil after the title, "…" ([onMore], the panel's sheet; none for an empty pane) and Close ([closeLabel],
 * the header's own: two presses for a chat, a terminal or a parked pane, "Sure?" after the first; an empty pane's
 * is Remove pane).
 */
@Immutable
data class StripActive(
    val state: DsPanelState?,
    val onMore: (() -> Unit)?,
    val moreOpen: Boolean,
    val onClose: (() -> Unit)?,
    val closeArmed: Boolean,
    /** The person named the panel: the header's pencil ("You named this") after the title. */
    val named: Boolean = false,
    /** What Close is called, the header's ("Close chat", "Close terminal", "Remove pane"). */
    val closeLabel: String = "Close",
)

/**
 * The word that takes the title's place on the shown chip: only while the panel waits ("Needs input", "Waiting",
 * the amber states, as the web's shlCellTitle). A working panel keeps its title (its timer goes after it), and so
 * does an exited one.
 */
fun stripWord(state: DsPanelState?): String? = state?.takeIf { it.dot == DsDotKind.Warn }?.word

/**
 * Where a chip lifted to reorder goes as the finger moves (the web's shlWireStripDrag place()): before the first
 * other chip whose middle is right of the finger, else last. [keys] is the strip's order, [mids] each chip's middle
 * on screen as laid out now; the others keep their own order.
 */
fun stripPlace(keys: List<String>, held: String, x: Float, mids: Map<String, Float>): List<String> {
    val others = keys.filter { it != held }
    val at = others.indexOfFirst { k -> mids[k]?.let { x < it } == true }.let { if (it < 0) others.size else it }
    return others.toMutableList().apply { add(at, held) }
}

/**
 * The phone's open-panels strip (Issue 5, the owner's): the web's ds-strip, 44 high, padding 0 12, chips 6 apart
 * scrolling sideways, a hairline under it, and `end` (the Workbench "…") outside the scroll. Every panel is a chip
 * (DsChip: icon, dot, title); the shown one ([selected]) carries [active] when it is alone on screen (DsToolsChip:
 * "Needs input" or "Waiting" in its title's place while it waits, the pencil, a working timer, "…" and Close), for
 * the phone then has no panel header row. Tapping a chip shows its panel; there is no sideways swipe between panels.
 *
 * Drag and drop, as the web's: a long press lifts a chip; its place stays at .4 while a copy follows the finger, and
 * the other chips make room as it passes them; letting go keeps the order where its place is ([onReorder] with the
 * chip's key and the key whose place it takes). An empty pane's chip is not lifted. Something held (a chip, or a
 * file from another pane, PaneDrop) over another chip gives that chip the pressed look, and resting there for
 * [STRIP_HOVER_MS] shows its panel ([onSelect]); near either end (40) the strip scrolls while something is held.
 * Nothing runs while nothing is held: the selected chip is brought into view once when it changes, at once.
 */
@Composable
fun PhoneStrip(
    chips: List<DsChipData>,
    selected: Int,
    onSelect: (Int) -> Unit,
    onReorder: (key: String, onto: String) -> Unit,
    active: StripActive?,
    modifier: Modifier = Modifier,
    end: @Composable () -> Unit = {},
) {
    val scroll = rememberScrollState()
    val density = LocalDensity.current
    // Each chip's place: in the row (to bring one into view), its origin on screen (where the finger is in a held
    // chip) and its visible box on screen (what a held thing is over). Never drawn.
    val inRow = remember { HashMap<String, Pair<Int, Int>>() }
    val origin = remember { HashMap<String, Offset>() }
    val onScreen = remember { mutableStateMapOf<String, Rect>() }
    var viewport by remember { mutableStateOf(Rect.Zero) }
    var viewW by remember { mutableStateOf(0) }
    var stripAt by remember { mutableStateOf(Offset.Zero) }
    // The chip held by a long press: its key, the finger on screen, and where in the chip it was taken.
    var held by remember { mutableStateOf<String?>(null) }
    var finger by remember { mutableStateOf(Offset.Zero) }
    var grab by remember { mutableStateOf(Offset.Zero) }
    val select by rememberUpdatedState(onSelect)
    val reorder by rememberUpdatedState(onReorder)
    val keys = chips.map { it.key }
    val keysNow by rememberUpdatedState(keys)
    val selKey = chips.getOrNull(selected)?.key

    // The selected chip into view once when it changes (DsStrip's rule), at once: never animated.
    LaunchedEffect(selKey, chips.size) {
        val k = selKey ?: return@LaunchedEffect
        val (x, w) = snapshotFlow { inRow[k]?.takeIf { viewW > 0 } }.first { it != null }!!
        val pad = with(density) { DsDimens.StripPadH.roundToPx() }
        if (x - pad < scroll.value) scroll.scrollTo((x - pad).coerceAtLeast(0))
        else if (x + w + pad > scroll.value + viewW) scroll.scrollTo(x + w + pad - viewW)
    }

    // While a chip is held the others make room for it: the order shown is where it would land.
    val order = held?.let { h -> stripPlace(keys, h, finger.x, onScreen.mapValues { it.value.center.x }) } ?: keys
    // What a held chip, or a held file, is over: never the held chip or the one shown (the web's shlDwellAt).
    val fileHeld = PaneDrop.text != null
    val point = when {
        held != null -> finger
        fileHeld && viewport.contains(PaneDrop.finger) -> PaneDrop.finger
        else -> null
    }
    val over = point?.let { p -> onScreen.entries.firstOrNull { it.key != held && it.key != selKey && it.value.contains(p) }?.key }
    // Resting there shows that panel; moving off before then does nothing.
    LaunchedEffect(over) {
        val k = over ?: return@LaunchedEffect
        delay(STRIP_HOVER_MS)
        keysNow.indexOf(k).takeIf { it >= 0 }?.let { select(it) }
    }
    // Near an end, the strip scrolls on while it is held there; it stops when the finger moves in or lets go.
    val edge = with(density) { DsDimens.StripEdge.toPx() }
    val side = when {
        point == null || viewport.width <= 0f -> 0
        point.x < viewport.left + edge -> -1
        point.x > viewport.right - edge -> 1
        else -> 0
    }
    LaunchedEffect(side) {
        if (side == 0) return@LaunchedEffect
        val step = with(density) { STRIP_SCROLL_STEP.toPx() }
        while (true) {
            if (scroll.scrollBy(side * step) == 0f) break
            delay(16)
        }
    }

    // Over the panels below while a copy is carried, so it is seen wherever the finger takes it.
    Box(modifier.fillMaxWidth().zIndex(if (held != null) 1f else 0f).onGloballyPositioned { stripAt = it.positionInWindow() }) {
        Row(
            Modifier
                .fillMaxWidth()
                .height(DsDimens.Strip)
                .background(DsColors.Bg0)
                .drawBehind {
                    val y = size.height - DsDimens.Hairline.toPx() / 2
                    drawLine(DsColors.Line, Offset(0f, y), Offset(size.width, y), DsDimens.Hairline.toPx())
                },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.weight(1f).onGloballyPositioned { viewport = it.boundsInWindow(); viewW = it.size.width }) {
                Row(
                    Modifier.horizontalScroll(scroll).padding(horizontal = DsDimens.StripPadH),
                    horizontalArrangement = Arrangement.spacedBy(DsDimens.StripGap),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    for (k in order) {
                        val i = keys.indexOf(k)
                        val c = chips[i]
                        // The hold is the chip's place, not the chip: it lives on when the chip moves along the
                        // strip, and when the chip held becomes or stops being the active one.
                        key(c.key) {
                            val lift = !c.key.startsWith(SLOT_DROP)
                            Box(
                                Modifier
                                    .onPlaced { inRow[c.key] = it.positionInParent().x.toInt() to it.size.width }
                                    .onGloballyPositioned { origin[c.key] = it.positionInWindow(); onScreen[c.key] = it.boundsInWindow() }
                                    .then(if (held == c.key) Modifier.alpha(DsDimens.DraggingAlpha) else Modifier)
                                    .then(if (!lift) Modifier else Modifier.pointerInput(c.key) {
                                        // The finger on screen from the chip's own place now, for the chip moves
                                        // under the finger as the others make room and the strip scrolls.
                                        fun at(p: Offset) = (origin[c.key] ?: Offset.Zero) + p
                                        detectDragGesturesAfterLongPress(
                                            onDragStart = { o -> grab = o; finger = at(o); held = c.key },
                                            onDrag = { ch, _ -> ch.consume(); finger = at(ch.position) },
                                            onDragEnd = {
                                                val k0 = held
                                                val to = k0?.let { h -> stripPlace(keysNow, h, finger.x, onScreen.mapValues { it.value.center.x }).indexOf(h) } ?: -1
                                                held = null
                                                val from = keysNow.indexOf(k0)
                                                if (k0 != null && to >= 0 && to != from) reorder(k0, keysNow[to])
                                            },
                                            onDragCancel = { held = null },
                                        )
                                    }),
                            ) { StripChip(c, i == selected, active, hovered = over == c.key) { select(i) } }
                        }
                    }
                }
            }
            Box(Modifier.padding(end = DsDimens.S1)) { end() }
        }
        // The copy under the finger (makeDraggable's clone): the chip as it looks, selected, turned a little.
        val h = held
        if (h != null) {
            val i = keys.indexOf(h)
            if (i >= 0) Box(
                Modifier
                    .graphicsLayer {
                        translationX = finger.x - grab.x - stripAt.x
                        translationY = finger.y - grab.y - stripAt.y
                        alpha = DsDimens.DragCloneAlpha
                        rotationZ = DsDimens.DragCloneTilt
                    }
                    .dsFloatShadow(DsDimens.RChip)
                    .clearAndSetSemantics { },
            ) { StripChip(chips[i], true, active.takeIf { i == selected }, hovered = false) {} }
        }
    }
}

/** One chip of the strip: the shown one with its panel's tools while it is alone ([active]), else a plain DsChip. */
@Composable
private fun StripChip(c: DsChipData, isSelected: Boolean, active: StripActive?, hovered: Boolean, onClick: () -> Unit) {
    if (!isSelected || active == null) {
        DsChip(c.title, selected = isSelected, onClick = onClick, dot = c.dot, icon = c.icon, hovered = hovered)
        return
    }
    val a = active
    DsToolsChip(
        c.title, onClick, dot = a.state ?: c.dot, icon = c.icon,
        word = stripWord(a.state), named = a.named, since = a.state?.since ?: 0,
    ) {
        if (a.onMore != null) DsIconButton("more", "More", a.onMore, row = true, open = a.moreOpen)
        if (a.onClose != null) {
            if (a.closeArmed) DsArmedClose(a.onClose, "${a.closeLabel}, sure?", height = DsDimens.HPill)
            else DsIconButton("x", a.closeLabel, a.onClose, row = true)
        }
    }
}
