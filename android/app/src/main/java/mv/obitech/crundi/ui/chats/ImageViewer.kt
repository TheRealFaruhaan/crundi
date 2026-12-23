package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import mv.obitech.crundi.api.model.ChatMedia
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/**
 * A picture Claude showed, on the whole screen: pinch to zoom, drag to look
 * around, double-tap to zoom in or back out. It was a small card inside the
 * chat pane, no bigger than the picture in the log, and could not zoom.
 *
 * With [gallery] (the chat's pictures, in order; the owner, 11 Nov) it is a
 * gallery: swipe left or right when not zoomed in, or the side buttons.
 */
@Composable
fun ImageViewer(first: ChatMedia, onSave: (ChatMedia) -> Unit, onClose: () -> Unit, gallery: List<ChatMedia> = emptyList()) {
    val list = gallery.takeIf { g -> g.size > 1 && g.any { it.path == first.path } } ?: emptyList()
    fun media(i: Int) = if (list.isEmpty()) first else list[i]
    ZoomViewer(
        count = list.size.coerceAtLeast(1), start = list.indexOfFirst { it.path == first.path }.coerceAtLeast(0),
        picture = { i ->
            // The preview's copy (already in memory from the chat) at once, then
            // the full one in its place when it arrives; it had shown a bare icon
            // until the 4096px copy came, or for good if that one failed.
            val preview = rememberMediaImage(media(i).path, 1280)
            val full = rememberMediaImage(media(i).path, 4096)
            MediaImage(full.image ?: preview.image, full.failed && preview.failed) { preview.retry(); full.retry() }
        },
        caption = { media(it).caption }, onClose = onClose, onSave = { onSave(media(it)) },
    )
}

/**
 * Pictures on the whole screen, one at a time ([picture] draws the one at an
 * index): pinch to zoom, drag to look around, double-tap to zoom in or out;
 * with more than one, swipe or the side buttons go through them. Under it a
 * slim bar: the caption on one line (tap for all of it), Save when there is
 * [onSave], and Close. The chat's pictures and a widget's check renders (the
 * Widgets tab's Checks, spec 7c 3.4) open in it.
 */
@Composable
fun ZoomViewer(
    count: Int,
    start: Int,
    picture: @Composable (Int) -> MediaImage,
    caption: (Int) -> String,
    onClose: () -> Unit,
    onSave: ((Int) -> Unit)? = null,
) {
    Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        DsTheme {
        var at by remember { mutableStateOf(start.coerceIn(0, (count - 1).coerceAtLeast(0))) }
        val many = count > 1
        val pic = picture(at)
        val img = pic.image
        var scale by remember { mutableFloatStateOf(1f) }
        var offset by remember { mutableStateOf(Offset.Zero) }
        // A sideways drag at 1x, measured over one gesture: a swipe to the next picture.
        var swipe by remember { mutableFloatStateOf(0f) }
        fun go(step: Int) {
            if (!many) return
            at = (at + step + count) % count
            scale = 1f; offset = Offset.Zero
        }
        var box by remember { mutableStateOf(IntSize.Zero) }
        // Keep the picture on screen: at 1x it is centred; zoomed, it can be
        // dragged only as far as its edges.
        fun clamp(o: Offset, s: Float): Offset {
            val mx = box.width * (s - 1f) / 2f
            val my = box.height * (s - 1f) / 2f
            return Offset(o.x.coerceIn(-mx, mx), o.y.coerceIn(-my, my))
        }
        // The whole screen: the status bar goes while the picture is open.
        val view = androidx.compose.ui.platform.LocalView.current
        androidx.compose.runtime.DisposableEffect(view) {
            val window = (view.parent as? androidx.compose.ui.window.DialogWindowProvider)?.window
            val ctl = window?.let { androidx.core.view.WindowCompat.getInsetsController(it, view) }
            ctl?.systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            ctl?.hide(androidx.core.view.WindowInsetsCompat.Type.statusBars())
            onDispose { ctl?.show(androidx.core.view.WindowInsetsCompat.Type.statusBars()) }
        }
        // The picture fits the space above the bar at 1x (zoomed all the way
        // out), so none of it is ever under the bar.
        Column(Modifier.fillMaxSize().background(DsColors.Ink)) {
            Box(
                Modifier.weight(1f).fillMaxWidth().clipToBounds().onSizeChanged { box = it }
                    .pointerInput(Unit) {
                        detectTapGestures(onDoubleTap = { at ->
                            if (scale > 1.05f) { scale = 1f; offset = Offset.Zero }
                            else {
                                val s = 2.5f
                                // Zoom in on the place tapped.
                                val c = Offset(box.width / 2f, box.height / 2f)
                                // From 1x the tapped point stays under the finger: o' = (at - c) * (1 - s).
                                scale = s; offset = clamp((at - c) * (1f - s), s)
                            }
                        })
                    }
                    // After the pinch handler has seen it: a gesture that ends having moved far sideways, not zoomed in, is a swipe.
                    .pointerInput(many) {
                        if (!many) return@pointerInput
                        awaitEachGesture {
                            awaitFirstDown(requireUnconsumed = false)
                            swipe = 0f
                            do { val e = awaitPointerEvent(PointerEventPass.Final) } while (e.changes.any { it.pressed })
                            val far = 64.dp.toPx()
                            if (scale <= 1.01f && kotlin.math.abs(swipe) > far) go(if (swipe < 0) 1 else -1)
                            swipe = 0f
                        }
                    }
                    .pointerInput(Unit) {
                        detectTransformGestures { centroid, pan, zoom, _ ->
                            if (zoom == 1f && scale <= 1.01f) swipe += pan.x
                            val ns = (scale * zoom).coerceIn(1f, 8f)
                            val c = Offset(box.width / 2f, box.height / 2f)
                            // Zoom about the fingers, then follow the drag.
                            // The point under the fingers stays there: with q the picture's
                            // point, centroid = c + q*s + o, so the old offset scales too.
                            val o = offset * (ns / scale) + (centroid - c) * (1 - ns / scale) + pan
                            scale = ns
                            offset = if (ns <= 1f) Offset.Zero else clamp(o, ns)
                        }
                    },
                contentAlignment = Alignment.Center,
            ) {
                if (img != null) Image(
                    img, contentDescription = caption(at).ifEmpty { "Image" }, contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxSize().graphicsLayer { scaleX = scale; scaleY = scale; translationX = offset.x; translationY = offset.y },
                )
                else if (pic.failed) Box(Modifier.size(FailedW, FailedH)) { LoadFailed(pic.retry) }
                else Box(Modifier.fillMaxSize())
                // The gallery: where it is, and a button on each side (hidden while zoomed in).
                if (many) {
                    Text(
                        "${at + 1} / $count", style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2),
                        modifier = Modifier.align(Alignment.TopStart).padding(DsDimens.S3)
                            .background(DsColors.Bg2, DsDimens.ShapePill).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapePill)
                            .padding(horizontal = DsDimens.S2, vertical = DsDimens.S05),
                    )
                    if (scale <= 1.01f) {
                        DsIconButton("chevron-left", "Previous picture", { go(-1) }, Modifier.align(Alignment.CenterStart).padding(DsDimens.S2), phone = true, tint = DsColors.T1)
                        DsIconButton("chevron-right", "Next picture", { go(1) }, Modifier.align(Alignment.CenterEnd).padding(DsDimens.S2), phone = true, tint = DsColors.T1)
                    }
                }
            }
            // A slim bar: the caption on one line (tap for all of it), then icons.
            var whole by remember { mutableStateOf(false) }
            val words = caption(at)
            Row(
                Modifier.fillMaxWidth().background(DsColors.Ink).navigationBarsPadding().padding(start = DsDimens.S3, end = DsDimens.S1, top = DsDimens.S05, bottom = DsDimens.S05),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05),
            ) {
                Text(
                    words, style = DsType.Desc,
                    maxLines = if (whole) 6 else 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).clickable(enabled = words.isNotEmpty()) { whole = !whole },
                )
                if (onSave != null) DsIconButton("download", "Save to Downloads", { onSave(at) }, phone = true, tint = DsColors.T1)
                DsIconButton("x", "Close", onClose, phone = true, tint = DsColors.T1)
            }
        }
        }
    }
}

// ─── Its own sizes ───

/** A picture that did not load. */
private val FailedW = 220.dp
private val FailedH = 140.dp
