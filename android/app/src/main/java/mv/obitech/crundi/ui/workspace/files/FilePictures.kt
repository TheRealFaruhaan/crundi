package mv.obitech.crundi.ui.workspace.files

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextAlign
import kotlin.math.abs
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** How a picture stands in its room: [k] times its fitted size, moved by [x] and [y]. A PDF uses [k] alone. */
@Stable
class ZoomState {
    var k by mutableFloatStateOf(1f)
        private set
    var x by mutableFloatStateOf(0f)
        private set
    var y by mutableFloatStateOf(0f)
        private set
    /** The room, and the picture fitted into it, in pixels. */
    internal var room = Size.Zero
    internal var fitted = Size.Zero
    /** The fitted size over the file's own pixels: what 1x is, for the per cent. */
    var fit by mutableFloatStateOf(1f)
    val percent get() = Math.round(k * fit * 100)
    /** The zoom at which the file's own pixels are shown one to one. */
    val full get() = if (fit > 0f) 1f / fit else 1f

    fun to(next: Float, about: Offset = Offset(room.width / 2, room.height / 2)) {
        val n = next.coerceIn(minOf(1f, full), maxOf(MOST, full))
        // The point under the fingers stays under them.
        val cx = about.x - room.width / 2
        val cy = about.y - room.height / 2
        val r = n / k
        k = n
        place(cx - (cx - x) * r, cy - (cy - y) * r)
    }
    fun by(f: Float, about: Offset = Offset(room.width / 2, room.height / 2)) = to(k * f, about)
    fun pan(d: Offset) = place(x + d.x, y + d.y)
    fun reset() { k = 1f; x = 0f; y = 0f }
    /** Fitted, or its own size where that is another, or twice. */
    fun turn(about: Offset = Offset(room.width / 2, room.height / 2)) { if (abs(k - 1f) > .01f) reset() else to(if (abs(full - 1f) > .01f) full else 2f, about) }
    /** Never moved out of sight: an edge of it stays at the room's edge. */
    private fun place(nx: Float, ny: Float) {
        val mx = ((fitted.width * k - room.width) / 2).coerceAtLeast(0f)
        val my = ((fitted.height * k - room.height) / 2).coerceAtLeast(0f)
        x = nx.coerceIn(-mx, mx); y = ny.coerceIn(-my, my)
    }
    companion object { const val MOST = 8f }
}

/** A picture, fitted; two fingers zoom it, one moves it, a double tap goes between fitted and its own size. */
@Composable
internal fun PictureView(p: FilePicture, name: String, zoom: ZoomState, phone: Boolean) {
    Box(Modifier.fillMaxSize()) {
        BoxWithConstraints(
            Modifier.fillMaxSize().clipToBounds()
                .pointerInput(zoom) { detectTapGestures(onDoubleTap = { zoom.turn(it) }) }
                .pointerInput(zoom) {
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false)
                        do {
                            val e = awaitPointerEvent()
                            val two = e.changes.count { it.pressed } > 1
                            if (two) zoom.by(e.calculateZoom(), e.calculateCentroid(false))
                            if (two || zoom.k > 1f) { zoom.pan(e.calculatePan()); e.changes.forEach { if (it.positionChanged()) it.consume() } }
                        } while (e.changes.any { it.pressed })
                    }
                },
            contentAlignment = Alignment.Center,
        ) {
            val density = LocalDensity.current
            val pad = with(density) { (if (phone) DsDimens.S3 else DsDimens.S6).toPx() * 2 }
            val w = (constraints.maxWidth - pad).coerceAtLeast(1f)
            val h = (constraints.maxHeight - pad).coerceAtLeast(1f)
            // Fitted: never larger than the file's own pixels (a picture of 16 is not blown up), as the web's.
            val own = Size(p.width * density.density, p.height * density.density)
            val s = minOf(1f, w / own.width, h / own.height)
            val fitted = Size(own.width * s, own.height * s)
            SideEffect { zoom.room = Size(w + pad, h + pad); zoom.fitted = fitted; zoom.fit = s }
            Image(
                p.image, name, contentScale = ContentScale.FillBounds,
                modifier = Modifier.size(with(density) { fitted.width.toDp() }, with(density) { fitted.height.toDp() }).graphicsLayer { scaleX = zoom.k; scaleY = zoom.k; translationX = zoom.x; translationY = zoom.y },
            )
        }
        ZoomBar(zoom.percent, { zoom.by(1 / 1.5f) }, { zoom.turn() }, { zoom.by(1.5f) }, phone, Modifier.align(Alignment.BottomEnd))
    }
}

@Composable
private fun ZoomBar(percent: Int, less: () -> Unit, turn: () -> Unit, more: () -> Unit, phone: Boolean, modifier: Modifier, page: String? = null) = Row(
    modifier.padding(DsDimens.S3).background(DsColors.Bg2, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl).padding(DsDimens.S05),
    verticalAlignment = Alignment.CenterVertically,
) {
    if (page != null) Text(page, style = DsType.LabelSm.merge(DsType.Figures).copy(color = DsColors.T2, textAlign = TextAlign.Center), modifier = Modifier.padding(horizontal = DsDimens.S2), maxLines = 1)
    DsIconButton("minus", "Zoom out", less, phone = phone)
    DsButton("$percent%", turn, Modifier.widthIn(min = FilesDimens.ZoomPct), small = true, variant = DsButtonVariant.Ghost)
    DsIconButton("plus", "Zoom in", more, phone = phone)
}

/** A PDF, its pages under each other, each drawn when it comes into sight and let go when it leaves; zoomed by the bar or two fingers. */
@Composable
internal fun PdfView(pages: PdfPages, zoom: ZoomState, phone: Boolean) {
    val list = rememberLazyListState()
    // While two fingers are down the pages are only stretched; let go, they are drawn at their new size.
    var pinch by remember { mutableFloatStateOf(1f) }
    val k = zoom.k.coerceIn(1f, 4f)
    val page by remember(list) { derivedStateOf { list.firstVisibleItemIndex + 1 } }
    Box(Modifier.fillMaxSize().background(DsColors.Bg1)) {
        BoxWithConstraints(
            Modifier.fillMaxSize().clipToBounds()
                .pointerInput(zoom) {
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false, pass = androidx.compose.ui.input.pointer.PointerEventPass.Initial)
                        var did = false
                        do {
                            val e = awaitPointerEvent(androidx.compose.ui.input.pointer.PointerEventPass.Initial)
                            if (e.changes.count { it.pressed } > 1) { did = true; pinch = (pinch * e.calculateZoom()).coerceIn(1f / zoom.k, 4f / zoom.k); e.changes.forEach { it.consume() } }
                        } while (e.changes.any { it.pressed })
                        if (did) { val z = pinch; pinch = 1f; zoom.pdf(zoom.k * z) }
                    }
                },
        ) {
            val gap = FilesDimens.PdfGap
            val room = maxWidth
            val w = (room - gap * 2) * k
            val px = with(LocalDensity.current) { w.roundToPx() }
            Box(Modifier.fillMaxSize().graphicsLayer { scaleX = pinch; scaleY = pinch }.horizontalScroll(rememberScrollState())) {
                LazyColumn(Modifier.width(maxOf(room, w + gap * 2)).fillMaxHeight(), list, PaddingValues(gap), verticalArrangement = Arrangement.spacedBy(gap), horizontalAlignment = Alignment.CenterHorizontally) {
                    items((0 until pages.count).toList(), key = { it }) { i ->
                        var last by remember { mutableStateOf<ImageBitmap?>(null) }
                        val img by produceState(last, pages, i, px) { pages.draw(i, px)?.let { value = it; last = it } }
                        Box(Modifier.width(w).height(w * pages.ratio(i)).background(Color.White)) {
                            img?.let { Image(it, "Page ${i + 1} of ${pages.count}", Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds) }
                        }
                    }
                }
            }
        }
        ZoomBar(Math.round(k * 100), { zoom.pdf(k / 1.25f) }, { zoom.pdf(if (k > 1.01f) 1f else 2f) }, { zoom.pdf(k * 1.25f) }, phone, Modifier.align(Alignment.BottomEnd), page = "$page / ${pages.count}")
    }
}

private fun ZoomState.pdf(to: Float) = to(to.coerceIn(1f, 4f))
