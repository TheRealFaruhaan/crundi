package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import kotlin.math.max
import kotlin.math.min

/** One thing on a minimap: its rectangle in the canvas's own units and its fill. */
data class DsMiniItem(val rect: Rect, val color: Color)

/**
 * The canvas's minimap (the web editor's React Flow MiniMap, top right on a wide canvas): 200 by 150 on --bg1 with
 * a --line edge, radius 8. Every step is a filled rectangle in its state's colour (a department's frame at 6% of
 * the accent), all of it and the view fitted in; outside the view is --bg0 at 70%. Dragging on it moves the view
 * with the finger ([onPan], in canvas units); a tap centres the view there ([onJump]). It draws only when what it
 * shows changes: nothing runs while the canvas is still.
 */
@Composable
fun DsMinimap(items: List<DsMiniItem>, view: Rect, onPan: (Offset) -> Unit, onJump: (Offset) -> Unit, modifier: Modifier = Modifier) {
    val d = LocalDensity.current
    val w = with(d) { DsPlanningDimens.MiniW.toPx() }
    val h = with(d) { DsPlanningDimens.MiniH.toPx() }
    val bounds = items.fold(view) { a, i -> Rect(min(a.left, i.rect.left), min(a.top, i.rect.top), max(a.right, i.rect.right), max(a.bottom, i.rect.bottom)) }
    val k = if (bounds.width <= 0f || bounds.height <= 0f) 1f else min(w / bounds.width, h / bounds.height)
    val origin = Offset((w - bounds.width * k) / 2f - bounds.left * k, (h - bounds.height * k) / 2f - bounds.top * k)
    val scale by rememberUpdatedState(k)
    val at by rememberUpdatedState(origin)
    val pan by rememberUpdatedState(onPan)
    val jump by rememberUpdatedState(onJump)
    Canvas(
        modifier.size(DsPlanningDimens.MiniW, DsPlanningDimens.MiniH)
            .clip(DsDimens.ShapeCtl)
            .background(DsColors.Bg1)
            .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)
            .pointerInput(Unit) { detectTapGestures { p -> jump((p - at) / scale) } }
            .pointerInput(Unit) { detectDragGestures { change, delta -> change.consume(); pan(delta / scale) } }
            .semantics { contentDescription = "Mini map: drag to move the view" },
    ) {
        fun map(r: Rect) = Rect(origin.x + r.left * k, origin.y + r.top * k, origin.x + r.right * k, origin.y + r.bottom * k)
        for (i in items) { val r = map(i.rect); drawRect(i.color, r.topLeft, r.size) }
        val v = map(view)
        val mask = Path().apply {
            fillType = PathFillType.EvenOdd
            addRect(Rect(Offset.Zero, Size(size.width, size.height)))
            addRect(v)
        }
        drawPath(mask, DsColors.Bg0.copy(alpha = DsPlanningDimens.MiniMask))
    }
}
