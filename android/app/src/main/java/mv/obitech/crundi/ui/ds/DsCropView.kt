package mv.obitech.crundi.ui.ds

import android.graphics.Bitmap
import android.graphics.Paint
import android.graphics.Rect
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import kotlin.math.exp
import kotlin.math.roundToInt
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** A square inside the picture, in the picture's own pixels. */
data class DsCropRect(val left: Float, val top: Float, val side: Float)

/**
 * Where the crop stands, in the picture's own pixels, so it does not depend on
 * how large the stage is drawn: the square's middle (`cx`, `cy`) and the zoom
 * (1 to 8; at 1 the square is the picture's shorter side). The picture always
 * covers the square: every move and zoom is held inside it.
 *
 * `untouched()` is a square picture nobody moved or zoomed: then the original
 * file goes up as it is (Q17), so an SVG or an ICO stays itself.
 */
@Stable
class DsCropState(val imageW: Int, val imageH: Int) {
    var zoom by mutableFloatStateOf(1f)
        private set
    var cx by mutableFloatStateOf(imageW / 2f)
        private set
    var cy by mutableFloatStateOf(imageH / 2f)
        private set
    private var touched by mutableStateOf(false)

    /** The square's side in picture pixels. */
    val side: Float get() = minOf(imageW, imageH) / zoom

    fun untouched(): Boolean = !touched && imageW == imageH

    /** Move the square by `dx`, `dy` picture pixels (a finger moving right moves the picture right: the square left). */
    fun moveBy(dx: Float, dy: Float) {
        if (dx == 0f && dy == 0f) return
        touched = true
        cx += dx; cy += dy
        hold()
    }

    /** Zoom to `z` (held to 1..8), keeping the square's middle. */
    fun zoomTo(z: Float) {
        val nz = z.coerceIn(1f, DsDimens.CropZoomMax)
        if (nz == zoom) return
        touched = true
        zoom = nz
        hold()
    }

    fun zoomBy(factor: Float) = zoomTo(zoom * factor)

    /**
     * Zoom by `factor` round a point that stays where it is: the point between the fingers, the one under the
     * pointer (the web's zoomAt). `u` and `v` are where it is across and down the frame, as shares of the frame's
     * side (0 to 1 inside it; outside it they run on).
     */
    fun zoomAt(factor: Float, u: Float, v: Float) {
        val nz = (zoom * factor).coerceIn(1f, DsDimens.CropZoomMax)
        if (nz == zoom) return
        val r = rect()
        val px = r.left + u * r.side
        val py = r.top + v * r.side
        touched = true
        zoom = nz
        val s = side
        cx = px - u * s + s / 2
        cy = py - v * s + s / 2
        hold()
    }

    private fun hold() {
        val h = side / 2
        cx = cx.coerceIn(h, imageW - h)
        cy = cy.coerceIn(h, imageH - h)
    }

    fun rect(): DsCropRect = DsCropRect(cx - side / 2, cy - side / 2, side)

    /** The side of the PNG made from the crop: 512, or the crop's own size if smaller, never under 32 (Q17). */
    fun outputSide(max: Int = 512, min: Int = 32): Int = side.roundToInt().coerceAtMost(max).coerceAtLeast(min)
}

/** The crop of `source` as a square bitmap `out` on a side (smoothly scaled), to upload as a PNG. */
fun dsCropBitmap(source: Bitmap, rect: DsCropRect, out: Int): Bitmap {
    val dst = Bitmap.createBitmap(out, out, Bitmap.Config.ARGB_8888)
    val c = android.graphics.Canvas(dst)
    val src = Rect(rect.left.roundToInt(), rect.top.roundToInt(), (rect.left + rect.side).roundToInt(), (rect.top + rect.side).roundToInt())
    c.drawBitmap(source, src, Rect(0, 0, out, out), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    return dst
}

/**
 * The crop view (the web's ds-crop): a square stage on --bg0, radius 12 (240;
 * on the phone the width given to it, at most 320), the picture under a square
 * frame 16 inside it with a --line-2 edge, --scrim outside the frame. Drag to
 * move, pinch or a mouse wheel to zoom (1x to 8x); under it, 12 apart, the
 * zoom bar (the `zoom-out` and `zoom-in` icons, 14 --t3, either side of the
 * range, 8 apart) and the hint "Drag to place, pinch or scroll to zoom" in 12
 * --t3.
 *
 * Nothing runs on its own: the picture is drawn again only as a finger moves
 * it (the gesture handlers write the state; no animation frame loop).
 */
@Composable
fun DsCropView(image: ImageBitmap, state: DsCropState, modifier: Modifier = Modifier, phone: Boolean = dsPhone()) {
    BoxWithConstraints(modifier) {
        val stage: Dp = if (phone) min(maxWidth, DsDimens.CropStageMax) else DsDimens.CropStage
        val density = LocalDensity.current
        val stagePx = with(density) { stage.toPx() }
        val focusSrc = remember { MutableInteractionSource() }
        val focused by focusSrc.collectIsFocusedAsState()
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.CropGap), modifier = Modifier.fillMaxWidth()) {
            Canvas(
                Modifier
                    .dsFocusRing(focused, DsDimens.ShapeCard)
                    .size(stage)
                    .clip(DsDimens.ShapeCard)
                    .background(DsColors.Bg0)
                    .semantics { contentDescription = "Picture to crop: arrow keys move it, plus and minus zoom" }
                    .pointerInput(state) {
                        detectTransformGestures { centroid, pan, zoom, _ ->
                            val inset = DsDimens.CropFrameInset.toPx()
                            val frame = size.width - 2 * inset
                            val perPx = state.side / frame
                            state.moveBy(-pan.x * perPx, -pan.y * perPx)
                            // Two fingers: the zoom follows their distance, round the point between them.
                            if (zoom != 1f) state.zoomAt(zoom, (centroid.x - inset) / frame, (centroid.y - inset) / frame)
                        }
                    }
                    .pointerInput(state) {
                        awaitPointerEventScope {
                            while (true) {
                                val ev = awaitPointerEvent()
                                if (ev.type == PointerEventType.Scroll) {
                                    val c = ev.changes.firstOrNull()
                                    val dy = c?.scrollDelta?.y ?: 0f
                                    if (c != null && dy != 0f) {
                                        // A wheel's notch is 1 here and about 100 on the web, which zooms by exp(-deltaY * 0.002).
                                        val inset = DsDimens.CropFrameInset.toPx()
                                        val frame = size.width - 2 * inset
                                        state.zoomAt(exp(-dy * WheelPerNotch), (c.position.x - inset) / frame, (c.position.y - inset) / frame)
                                    }
                                    ev.changes.forEach { it.consume() }
                                }
                            }
                        }
                    }
                    // A keyboard: the arrows move the picture 4 (16 with Shift), + and - zoom by 1.1 round the middle.
                    .onKeyEvent { e ->
                        if (e.type != KeyEventType.KeyDown) return@onKeyEvent false
                        val perPx = state.side / with(density) { (stagePx - 2 * DsDimens.CropFrameInset.toPx()) }
                        val step = (if (e.isShiftPressed) 16.dp else 4.dp).let { with(density) { it.toPx() } } * perPx
                        when (e.key) {
                            Key.DirectionLeft -> { state.moveBy(step, 0f); true }
                            Key.DirectionRight -> { state.moveBy(-step, 0f); true }
                            Key.DirectionUp -> { state.moveBy(0f, step); true }
                            Key.DirectionDown -> { state.moveBy(0f, -step); true }
                            Key.Plus, Key.Equals, Key.NumPadAdd -> { state.zoomAt(1.1f, .5f, .5f); true }
                            Key.Minus, Key.NumPadSubtract -> { state.zoomAt(1 / 1.1f, .5f, .5f); true }
                            else -> false
                        }
                    }
                    .focusable(interactionSource = focusSrc),
            ) {
                val inset = DsDimens.CropFrameInset.toPx()
                val frame = size.width - 2 * inset
                val scale = frame / state.side
                val r = state.rect()
                val left = inset - r.left * scale
                val top = inset - r.top * scale
                drawImage(
                    image,
                    srcOffset = IntOffset.Zero,
                    srcSize = IntSize(image.width, image.height),
                    dstOffset = IntOffset(left.roundToInt(), top.roundToInt()),
                    dstSize = IntSize((state.imageW * scale).roundToInt(), (state.imageH * scale).roundToInt()),
                )
                // The scrim round the frame: above, below, left, right.
                drawRect(DsColors.Scrim, Offset.Zero, Size(size.width, inset))
                drawRect(DsColors.Scrim, Offset(0f, size.height - inset), Size(size.width, inset))
                drawRect(DsColors.Scrim, Offset(0f, inset), Size(inset, frame))
                drawRect(DsColors.Scrim, Offset(size.width - inset, inset), Size(inset, frame))
                val w = DsDimens.Hairline.toPx()
                drawRect(DsColors.Line2, Offset(inset - w / 2, inset - w / 2), Size(frame + w, frame + w), style = Stroke(w))
            }
            Row(Modifier.width(stage), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.CropBarGap)) {
                DsIcon("zoom-out", size = DsDimens.CropBarIcon, tint = DsColors.T3)
                ZoomRange(state, Modifier.weight(1f))
                DsIcon("zoom-in", size = DsDimens.CropBarIcon, tint = DsColors.T3)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                DsIcon("move", size = DsDimens.IconRow, tint = DsColors.T3)
                Text("Drag to place, pinch or scroll to zoom", style = DsType.Meta)
            }
        }
    }
}

/**
 * The zoom range (the web's native range): a 4 high --bg3 track, radius 2, a 16 --t1 knob; 44 high, for a
 * finger. Drag or tap to set; a screen reader sets it as a value from 1 to 8.
 */
@Composable
private fun ZoomRange(state: DsCropState, modifier: Modifier) {
    val max = DsDimens.CropZoomMax
    val share = (state.zoom - 1f) / (max - 1f)
    val knobPx = with(LocalDensity.current) { DsDimens.CropZoomKnob.toPx() }
    // The knob's centre runs from half a knob in to half a knob from the end: a tap puts the centre there.
    fun set(x: Float, width: Float) { state.zoomTo(1f + ((x - knobPx / 2) / (width - knobPx)).coerceIn(0f, 1f) * (max - 1f)) }
    BoxWithConstraints(
        modifier
            .height(DsDimens.CropZoomH)
            .semantics {
                contentDescription = "Zoom"
                progressBarRangeInfo = ProgressBarRangeInfo(state.zoom, 1f..max)
                setProgress { v -> state.zoomTo(v); true }
            }
            .pointerInput(state) { detectTapGestures { set(it.x, size.width.toFloat()) } }
            .pointerInput(state) { detectHorizontalDragGestures { change, _ -> set(change.position.x, size.width.toFloat()) } },
        contentAlignment = Alignment.CenterStart,
    ) {
        val knob = DsDimens.CropZoomKnob
        val run = maxWidth - knob
        Box(Modifier.fillMaxWidth().height(DsDimens.CropZoomTrackH).background(DsColors.RangeTrack, CircleShape))
        Box(Modifier.offset(x = run * share).size(knob).background(DsColors.T1, CircleShape))
    }
}

/** How much one notch of a wheel zooms: exp(-0.2), as the web's exp(-deltaY * 0.002) with a notch of 100. */
private const val WheelPerNotch = 0.2f
