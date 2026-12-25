package mv.obitech.crundi.ui.workspace.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.widget.MediaController
import android.widget.VideoView
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import java.io.File
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mv.obitech.crundi.Downloads
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsWindowLayer
import mv.obitech.crundi.ui.ds.dsEdge
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workspace.formatSize
import mv.obitech.crundi.ui.workspace.rememberToast

/*
 * THE MEDIA VIEWER (CrundiMedia.view; docs/design-system.md, Patterns, Media): the whole window on --bg0, a bar with
 * the name, its size and where it is linked, Previous, "2 of 6" and Next, Download and Close, then the stage. A picture
 * is fitted, zoomed and moved; a video, a song and a PDF play in it; anything else says it cannot be shown. The Media
 * tab, an idea's media, a card's, and the Widgets tab's Checks open in it.
 */

/** Saves [m] to the phone's Downloads, saying where (or why not). */
suspend fun saveMedia(ctx: Context, m: MediaItem, api: CrundiClient, toast: (String) -> Unit) {
    runCatching { Downloads.save(ctx, m.originalName, m.mime, m.size) { sink -> api.media.download(m, sink) } }
        .onSuccess { toast("Saved ${it.name} to ${it.where}") }
        .onFailure { toast("Download failed: " + errorText(it)) }
}

/**
 * The viewer over everything, on the items it was opened from, at [start]. Left and Right (and a finger thrown
 * sideways while not zoomed) go through them; Back and Esc close it. [onGo]: the link line goes to the card or idea.
 */
@Composable
fun MediaViewer(items: List<MediaItem>, start: Int, onClose: () -> Unit, onGo: ((MediaItem) -> Unit)? = null) {
    if (items.isEmpty()) return
    var at by remember { mutableIntStateOf(start.coerceIn(0, items.size - 1)) }
    DsWindowLayer(onClose) { DsTheme { MediaViewerScreen(items, at, { at = it }, onClose, onGo) } }
}

/** The viewer's inside where it stands (also what pictures draw). */
@Composable
fun MediaViewerScreen(
    items: List<MediaItem>, at: Int, onAt: (Int) -> Unit, onClose: () -> Unit, onGo: ((MediaItem) -> Unit)? = null, phone: Boolean = dsPhone(),
) {
    val i = at.coerceIn(0, (items.size - 1).coerceAtLeast(0))
    val m = items.getOrNull(i) ?: return
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    val toast = rememberToast()
    val scope = rememberCoroutineScope()
    val where = mediaWhere(m)
    ViewerFrame(
        count = items.size, at = i, onAt = onAt, onClose = onClose, phone = phone, name = m.originalName.ifBlank { "Untitled" },
        size = formatSize(m.size),
        link = where?.let { w -> ViewerLink(w.text, w.icon, enabled = !w.gone && onGo != null) { onGo?.invoke(m) } },
        onDownload = { scope.launch { saveMedia(ctx, m, api, toast) } },
    ) { swipe ->
        key(m.id) {
            when (m.kind) {
                "image" -> ZoomPicture(rememberServerImage(m.rawPath, maxPx = 2048), m.originalName, swipe, phone)
                "video", "audio", "pdf" -> LocalPlay(m, phone) { scope.launch { saveMedia(ctx, m, api, toast) } }
                else -> Cannot(m) { scope.launch { saveMedia(ctx, m, api, toast) } }
            }
        }
    }
}

/** The words under the name that go to the card or idea ("Card: Ship 1.23"), off when it was deleted. */
internal class ViewerLink(val text: String, val icon: String, val enabled: Boolean, val onClick: () -> Unit)

/**
 * The bar and the stage, for any list of things to look at. [content] draws the one at [at]; it is given what a
 * sideways throw does (null with only one).
 */
@Composable
internal fun ViewerFrame(
    count: Int, at: Int, onAt: (Int) -> Unit, onClose: () -> Unit, phone: Boolean, name: String, size: String, link: ViewerLink?,
    onDownload: (() -> Unit)?, content: @Composable BoxScope.(swipe: ((Int) -> Unit)?) -> Unit,
) {
    val many = count > 1
    val step: (Int) -> Unit = { d -> if (many) onAt((at + d + count) % count) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    Column(
        Modifier.fillMaxSize().background(DsColors.Bg0).systemBarsPadding().focusRequester(focus).focusable()
            .onPreviewKeyEvent { e ->
                if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                when (e.key) {
                    Key.Escape -> { onClose(); true }
                    Key.DirectionLeft -> { if (many) { step(-1); true } else false }
                    Key.DirectionRight -> { if (many) { step(1); true } else false }
                    else -> false
                }
            },
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsPlanningDimens.BarH).dsEdge(top = false)
                .padding(start = if (phone) DsDimens.S3 else DsPlanningDimens.BarPadStart, end = if (phone) DsDimens.S1 else DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Column(Modifier.weight(1f)) {
                Text(name, style = if (phone) DsType.PhTitlePhone else DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                if (size.isNotEmpty() || link != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    if (size.isNotEmpty()) Text(size, style = DsType.Meta.merge(DsType.Figures), maxLines = 1)
                    if (size.isNotEmpty() && link != null) Text("·", style = DsType.Meta)
                    if (link != null) Row(
                        Modifier.weight(1f, fill = false).clickable(enabled = link.enabled, role = Role.Button, onClick = link.onClick),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
                    ) {
                        val c = if (link.enabled) DsColors.T2 else DsColors.T3
                        DsIcon(link.icon, size = DsDimens.IconRow, tint = c)
                        Text(link.text, style = DsType.Meta.copy(color = c), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            if (many) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                DsIconButton("chevron-left", "Previous", { step(-1) }, phone = phone)
                if (!phone) Text("${at + 1} of $count", style = DsType.Meta.merge(DsType.Figures), maxLines = 1, modifier = Modifier.widthIn(min = MdDimens.CountW), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                DsIconButton("chevron-right", "Next", { step(1) }, phone = phone)
            }
            if (onDownload != null) {
                if (phone) DsIconButton("download", "Download", onDownload, phone = true)
                else DsButton("Download", onDownload, small = true, icon = "download")
            }
            DsIconButton("x", "Close", onClose, phone = phone)
        }
        Box(Modifier.weight(1f).fillMaxWidth().clipToBounds(), contentAlignment = Alignment.Center) { content(if (many) step else null) }
    }
}

/**
 * A picture fitted (never larger than it is), zoomed and moved as CrundiDS.zoom: two fingers, a double tap, and the
 * buttons at the bottom right (zoom out, the percentage, which fits it or shows it at its own size, zoom in); + and -
 * zoom, 0 fits. [swipe]: a sideways throw while it is not zoomed goes to the next or the one before.
 */
@Composable
internal fun BoxScope.ZoomPicture(img: ImageBitmap?, label: String, swipe: ((Int) -> Unit)?, phone: Boolean) {
    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }
    var box by remember { mutableStateOf(IntSize.Zero) }
    val swipeNow by rememberUpdatedState(swipe)
    // How much the fitted picture is of its own size (a picture's pixel to a dp, as the web's to a CSS pixel): the percentage at 1.
    val dens = androidx.compose.ui.platform.LocalDensity.current.density
    val fit = if (img == null || box.width == 0) 1f else minOf(1f, box.width / (img.width * dens), box.height / (img.height * dens))
    fun clamp(o: Offset, s: Float): Offset {
        val mx = box.width * (s - 1f) / 2f
        val my = box.height * (s - 1f) / 2f
        return Offset(o.x.coerceIn(-mx, mx), o.y.coerceIn(-my, my))
    }
    // At most 8 times the fitted size, or 8 times its own when that is more (the web's CrundiDS.zoom).
    val max = maxOf(MdDimens.ZoomMax, MdDimens.ZoomMax / fit)
    // The gestures outlive a composition: they read the fit and the most as they are now, not as they first were (F37, nit 8).
    val fitNow by rememberUpdatedState(fit)
    val maxNow by rememberUpdatedState(max)
    fun set(s: Float) { val n = s.coerceIn(1f, max); offset = if (n <= 1f) Offset.Zero else clamp(offset * (n / scale), n); scale = n }
    var drag by remember { mutableFloatStateOf(0f) }
    val pad = if (phone) MdDimens.StagePadPhone else MdDimens.StagePad
    Box(
        Modifier.fillMaxSize().padding(pad).onSizeChanged { box = it }
            .onPreviewKeyEvent { e ->
                if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                when (e.key) {
                    Key.Plus, Key.Equals, Key.NumPadAdd -> { set(scale * MdDimens.ZoomStep); true }
                    Key.Minus, Key.NumPadSubtract -> { set(scale / MdDimens.ZoomStep); true }
                    Key.Zero, Key.NumPad0 -> { set(1f); true }
                    else -> false
                }
            }
            .pointerInput(Unit) {
                detectTapGestures(onDoubleTap = { p ->
                    if (scale > 1.05f) { scale = 1f; offset = Offset.Zero }
                    else { val s = maxOf(MdDimens.ZoomDouble, 1f / fitNow).coerceAtMost(maxNow); val c = Offset(box.width / 2f, box.height / 2f); scale = s; offset = clamp((p - c) * (1f - s), s) }
                })
            }
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false)
                    drag = 0f
                    do { val e = awaitPointerEvent(PointerEventPass.Final) } while (e.changes.any { it.pressed })
                    val go = swipeNow
                    if (go != null && scale <= 1.01f && abs(drag) > MdDimens.SwipeMin.toPx()) go(if (drag < 0) 1 else -1)
                    drag = 0f
                }
            }
            .pointerInput(Unit) {
                detectTransformGestures { centroid, pan, zoom, _ ->
                    if (zoom == 1f && scale <= 1.01f) drag += pan.x
                    val ns = (scale * zoom).coerceIn(1f, maxNow)
                    val c = Offset(box.width / 2f, box.height / 2f)
                    val o = offset * (ns / scale) + (centroid - c) * (1 - ns / scale) + pan
                    scale = ns
                    offset = if (ns <= 1f) Offset.Zero else clamp(o, ns)
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        if (img == null) DsLoading()
        else Image(
            img, contentDescription = label, contentScale = remember(dens) { DpInside(dens) },
            modifier = Modifier.fillMaxSize().graphicsLayer { scaleX = scale; scaleY = scale; translationX = offset.x; translationY = offset.y },
        )
    }
    if (img != null) Row(
        Modifier.align(Alignment.BottomEnd).padding(DsDimens.S3).background(DsColors.Bg2, DsDimens.ShapeCtl)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl).padding(DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        DsIconButton("minus", "Zoom out", { set(scale / MdDimens.ZoomStep) })
        val pct = (fit * scale * 100).roundToInt()
        Text(
            "$pct%", style = DsType.Control.merge(DsType.Figures), textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            modifier = Modifier.widthIn(min = MdDimens.PctW).clickable(role = Role.Button, onClickLabel = "Fit it, or its own size") {
                if (scale > 1.01f) set(1f) else if (abs(1f / fit - 1f) > 0.01f) set(1f / fit) else set(MdDimens.ZoomDouble)
            }.padding(vertical = DsDimens.S1),
        )
        DsIconButton("plus", "Zoom in", { set(scale * MdDimens.ZoomStep) })
    }
}

/** A video, a song or a PDF: fetched to the phone first (kept in the cache by its id), then played or shown. */
@Composable
private fun LocalPlay(m: MediaItem, phone: Boolean, onDownload: () -> Unit) {
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    val still = LocalInspectionMode.current
    var file by remember(m.id) { mutableStateOf<File?>(null) }
    var error by remember(m.id) { mutableStateOf<String?>(null) }
    var tries by remember(m.id) { mutableIntStateOf(0) }
    LaunchedEffect(m.id, tries) {
        if (still) return@LaunchedEffect
        val dir = File(ctx.cacheDir, "media").apply { mkdirs() }
        val f = File(dir, m.id + m.ext)
        runCatching {
            if (!f.exists() || f.length() != m.size) withContext(Dispatchers.IO) { f.outputStream().use { out -> api.media.download(m, out) } }
        }.onSuccess { file = f; error = null }.onFailure { f.delete(); error = "Could not fetch it: " + errorText(it) }
    }
    val f = file
    when {
        error != null -> DsFailed(error!!, { error = null; tries++ })
        f == null -> DsLoading()
        m.kind == "pdf" -> PdfPages(f, onDownload)
        else -> Player(f, audio = m.kind == "audio", name = m.originalName, phone = phone)
    }
}

@Composable
private fun Player(file: File, audio: Boolean, name: String, phone: Boolean) {
    Column(Modifier.fillMaxSize().padding(if (phone) 0.dp else DsDimens.S6), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S4, Alignment.CenterVertically)) {
        if (audio) {
            DsIcon("music", size = MdDimens.FaceIcon, tint = DsColors.T3)
            Text(name, style = DsType.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        AndroidView(
            factory = { c ->
                VideoView(c).apply {
                    val mc = MediaController(c); mc.setAnchorView(this); setMediaController(mc)
                    setVideoPath(file.absolutePath)
                    setOnPreparedListener { start(); mc.show(0) }
                }
            },
            onRelease = { it.stopPlayback() },
            modifier = if (audio) Modifier.widthIn(max = MdDimens.AudioMaxW).fillMaxWidth().height(DsDimens.Touch * 3) else Modifier.fillMaxWidth().aspectRatio(16f / 9f),
        )
    }
}

/** The pages of a PDF drawn here; the others are said, with Download. */
private const val PDF_PAGES = 50

@Composable
private fun PdfPages(file: File, onDownload: () -> Unit) {
    var pages by remember(file) { mutableStateOf<List<Bitmap>?>(null) }
    var failed by remember(file) { mutableStateOf(false) }
    // All of its pages, of which the first PDF_PAGES are shown: the rest is said, with Download (F37, nit 8).
    var total by remember(file) { mutableIntStateOf(0) }
    LaunchedEffect(file) {
        withContext(Dispatchers.IO) {
            runCatching {
                ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
                    PdfRenderer(fd).use { r ->
                        total = r.pageCount
                        (0 until minOf(r.pageCount, PDF_PAGES)).map { i ->
                            r.openPage(i).use { p ->
                                val w = 1080; val h = (w.toFloat() * p.height / p.width).toInt()
                                Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { b -> b.eraseColor(DsColors.Paper.toArgb()); p.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY) }
                            }
                        }
                    }
                }
            }
        }.onSuccess { pages = it }.onFailure { failed = true }
    }
    val p = pages
    when {
        failed -> DsEmpty("This PDF could not be opened here", icon = "file-text", body = "Download it to read it in another app.", action = "Download", onAction = onDownload)
        p == null -> DsLoading()
        else -> LazyColumn(Modifier.fillMaxSize().background(DsColors.Bg1), contentPadding = PaddingValues(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            items(p.size) { i -> Image(p[i].asImageBitmap(), contentDescription = "Page ${i + 1}", modifier = Modifier.fillMaxWidth(), contentScale = ContentScale.FillWidth) }
            if (total > p.size) item {
                DsEmpty(
                    "The first ${p.size} of $total pages", icon = "file-text", body = "Download it to read the rest in another app.",
                    action = "Download", onAction = onDownload, fill = false,
                )
            }
        }
    }
}

/** Anything else: "This file cannot be shown here", its kind and size, and Download. */
@Composable
private fun Cannot(m: MediaItem, onDownload: () -> Unit) {
    val bits = listOfNotNull(m.ext.removePrefix(".").uppercase().ifEmpty { null }, formatSize(m.size).ifEmpty { null }).joinToString(", ")
    DsEmpty("This file cannot be shown here", icon = mediaIcon(m.kind), body = bits.ifEmpty { null }, action = "Download", onAction = onDownload)
}

/**
 * Pictures given by their paths on the server (a widget's check renders, Widgets tab 3.4), in the same viewer:
 * the name is [caption], under it [sub]; [onDownload] saves the one shown (none: no Download).
 */
@Composable
fun PictureViewer(count: Int, start: Int, path: (Int) -> String?, caption: (Int) -> String, onClose: () -> Unit, sub: (Int) -> String = { "" }, onDownload: ((Int) -> Unit)? = null) {
    if (count <= 0) return
    var at by remember { mutableIntStateOf(start.coerceIn(0, count - 1)) }
    DsWindowLayer(onClose) { DsTheme { PictureViewerScreen(count, at, { at = it }, path, caption, onClose, sub, onDownload = onDownload) } }
}

/** [PictureViewer]'s inside where it stands (also what pictures draw). */
@Composable
fun PictureViewerScreen(
    count: Int, at: Int, onAt: (Int) -> Unit, path: (Int) -> String?, caption: (Int) -> String, onClose: () -> Unit, sub: (Int) -> String = { "" },
    phone: Boolean = dsPhone(), onDownload: ((Int) -> Unit)? = null,
) {
    val i = at.coerceIn(0, count - 1)
    ViewerFrame(count, i, onAt, onClose, phone, caption(i), sub(i), null, onDownload?.let { d -> { d(i) } }) { swipe ->
        key(i) { ZoomPicture(rememberServerImage(path(i), maxPx = 4096), caption(i), swipe, phone) }
    }
}

/** Fitted inside, never larger than its own size, a picture's pixel to a dp (the web's: to a CSS pixel). */
private class DpInside(private val density: Float) : ContentScale {
    override fun computeScaleFactor(srcSize: androidx.compose.ui.geometry.Size, dstSize: androidx.compose.ui.geometry.Size): androidx.compose.ui.layout.ScaleFactor {
        val k = minOf(density, dstSize.width / srcSize.width, dstSize.height / srcSize.height)
        return androidx.compose.ui.layout.ScaleFactor(k, k)
    }
}
