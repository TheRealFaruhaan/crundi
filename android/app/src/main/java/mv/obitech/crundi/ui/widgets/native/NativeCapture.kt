package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsFieldError
import mv.obitech.crundi.ui.ds.DsWidgetDimens
import mv.obitech.crundi.ui.ds.DsWidgetType
import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaRecorder
import android.net.Uri
import android.provider.OpenableColumns
import android.provider.Settings
import android.webkit.MimeTypeMap
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FallbackStrategy
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.PreviewView
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import java.io.ByteArrayOutputStream
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.model.NativeFile
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsRecorder
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.dsRecTime
import mv.obitech.crundi.ui.panels.WidgetFormat
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/*
 * Captures (build spec 6, 4.7): file, draw, camera and mic, the same path on every client. Asked for only when
 * the person starts one; uploaded once (POST /api/widgets/upload) and kept with the widget; the store keeps
 * { ref, name, size, mime, at } (a list when multiple). While uploading the row shows its size and a 4 bar; a
 * failure the alert line with Retry, the capture kept until it succeeds or is removed. The camera and the
 * microphone are released whenever the control leaves the screen.
 */

internal object Capture {
    const val MAX = 20L * 1024 * 1024
    const val MAX_VIDEO = 60L * 1024 * 1024
    const val PHOTO_SIDE = 2048
    const val PHOTO_QUALITY = 85

    fun bytesText(n: Long) = WidgetFormat.format(JsonPrimitive(n), "bytes", 0L, java.time.ZoneOffset.UTC, "–")

    /** A kept recording's words after its name: its length before its size, "0:12 · 48 KB" (the web's rowOf). */
    fun recordingText(seconds: Double?, size: Long?): String =
        listOfNotNull(seconds?.takeIf { it.isFinite() }?.let { dsRecTime(kotlin.math.floor(it).toInt()) }, size?.let(::bytesText)).joinToString(" · ")

    /** A capture's file name: the one safe-name rule (safe-names.json, spec 4.7 item 6), the same as a download's (F253). */
    fun safeName(n: String) = NativeDownload.fileName(n)

    /** An accept list ("image/png" kinds, ".pdf" endings, a whole "image" family) against a file's name and type. */
    fun accepts(accept: String?, name: String, mime: String): Boolean {
        val list = accept?.split(',')?.map { it.trim().lowercase() }?.filter { it.isNotEmpty() }.orEmpty()
        if (list.isEmpty()) return true
        val n = name.lowercase(); val m = mime.lowercase()
        return list.any { a -> when { a.startsWith(".") -> n.endsWith(a); a.endsWith("/*") -> m.startsWith(a.dropLast(1)); else -> m == a } }
    }

    /** The picker's type: one kind when the accept list names one, else anything (checked after). */
    fun pickerType(accept: String?): String {
        val list = accept?.split(',')?.map { it.trim().lowercase() }?.filter { it.isNotEmpty() }.orEmpty()
        val mimes = list.map { a -> if (a.startsWith(".")) MimeTypeMap.getSingleton().getMimeTypeFromExtension(a.drop(1)) ?: "*/*" else a }.distinct()
        return mimes.singleOrNull() ?: mimes.map { it.substringBefore('/') }.distinct().singleOrNull()?.let { "$it/*" } ?: "*/*"
    }

    fun granted(context: Context, permission: String) = ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    /** A photo for keeping: upright, at most 2048 on its long side, JPEG .85. */
    fun jpeg(b: Bitmap, rotation: Int): ByteArray {
        val m = android.graphics.Matrix().apply { postRotate(rotation.toFloat()) }
        val scale = minOf(1f, PHOTO_SIDE.toFloat() / maxOf(b.width, b.height))
        if (scale < 1f) m.postScale(scale, scale)
        val out = Bitmap.createBitmap(b, 0, 0, b.width, b.height, m, true)
        return ByteArrayOutputStream().also { out.compress(Bitmap.CompressFormat.JPEG, PHOTO_QUALITY, it) }.toByteArray()
    }

    /** A picture decoded off the main thread, sampled down to about [maxPx] on its long side (never full size for a thumbnail). */
    suspend fun decode(bytes: ByteArray, maxPx: Int): ImageBitmap? = withContext(Dispatchers.Default) {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
        val long = maxOf(o.outWidth, o.outHeight)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sampleSize(long, maxPx) })?.asImageBitmap()
    }

    /** The largest power of two that keeps [long] at or above [want] (BitmapFactory's inSampleSize). */
    fun sampleSize(long: Int, want: Int): Int {
        var s = 1
        while (want > 0 && long / (s * 2) >= want) s *= 2
        return s
    }

    fun stamp(): String = java.text.SimpleDateFormat("yyyy-MM-dd-HHmmss", java.util.Locale.ROOT).format(java.util.Date())
}

/** One upload in flight or failed: the bytes are kept for Retry until it succeeds or is removed. */
internal class PendingUpload(val name: String, val mime: String, val bytes: ByteArray, val extra: Map<String, JsonElement> = emptyMap()) {
    val progress = mutableFloatStateOf(0f)
    val failed = mutableStateOf<String?>(null)
}

/** A capture field: its uploads and how a finished one lands in the store (or the form's draft). */
@Stable
internal class CaptureField(val f: NField, val multiple: Boolean) {
    val pending = mutableStateListOf<PendingUpload>()

    fun files(ctx: BindCtx): List<JsonObject> = when (val v = f.value(ctx)) {
        is JsonArray -> v.mapNotNull { it as? JsonObject }
        is JsonObject -> listOf(v)
        else -> emptyList()
    }

    fun upload(p: PendingUpload, ctx: BindCtx) {
        p.failed.value = null
        if (p !in pending) pending += p
        f.rt.launch {
            val file = try {
                f.rt.host.upload(p.name, p.mime, p.bytes) { x -> p.progress.floatValue = x }
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) {
                p.failed.value = mv.obitech.crundi.ui.chats.UploadWords.line(p.name, e)
                return@launch
            }
            pending -= p
            val kept = JsonObject(file.toJson() + p.extra)
            f.set(if (multiple) JsonArray(files(ctx) + kept) else kept)
        }
    }

    fun remove(ref: String, ctx: BindCtx) {
        val left = files(ctx).filter { it.s("ref") != ref }
        f.set(if (multiple) JsonArray(left) else JsonNull)
    }
}

@Composable
private fun rememberCapture(c: JsonObject, kind: String): CaptureField {
    val f = rememberField(c) { v -> checkValue(c, kind, if (NativeFile.list(v).isEmpty()) null else v) }
    return remember(f) { CaptureField(f, c.b("multiple") == true) }
}

/**
 * A kept or uploading file as a row: icon (a 28 picture for a kept image, [thumb]; [lead] in its place, a kept
 * recording's play button), name, size mono (a recording's length and size, [Capture.recordingText]), remove; uploading, a 4 bar under it.
 */
@Composable
internal fun NCaptureRow(icon: String, name: String, size: String, progress: Float?, onRemove: (() -> Unit)?, modifier: Modifier = Modifier, thumb: String? = null, lead: (@Composable () -> Unit)? = null) {
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = if (LocalNativePhone.current) DsDimens.Touch else DsWidgetDimens.RowRegular),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            if (lead != null) lead() else if (thumb != null) NThumb(thumb) else DsIcon(icon, size = DsDimens.FieldIcon, tint = DsColors.T3)
            Text(name, style = DsWidgetType.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (size.isNotEmpty()) Text(size, style = DsWidgetType.Mono12, maxLines = 1)
            if (onRemove != null) DsIconButton("x", NativeWords.remove(name), onRemove, row = true)
        }
        if (progress != null) Box(Modifier.fillMaxWidth().height(DsWidgetDimens.UploadBar).background(DsColors.Bg3, DsWidgetDimens.ShapeBar)) {
            Box(Modifier.fillMaxWidth(progress.coerceIn(0f, 1f)).height(DsWidgetDimens.UploadBar).background(DsColors.T2, DsWidgetDimens.ShapeBar))
        }
    }
}

/** A kept picture's thumbnail in its row: 28 square, radius 6, cover, on --bg3 until it has come. */
@Composable
private fun NThumb(ref: String) {
    val rt = rt()
    val density = LocalDensity.current
    val still = LocalInspectionMode.current
    val pic by produceState<ImageBitmap?>(null, ref, rt.host) {
        if (still) return@produceState
        val px = with(density) { DsWidgetDimens.Thumb.roundToPx() }
        value = runCatching { Capture.decode(rt.host.fetch(ref), px) }.getOrNull()
    }
    val shape = RoundedCornerShape(DsWidgetDimens.ThumbR)
    Box(Modifier.size(DsWidgetDimens.Thumb).clip(shape).background(DsColors.Bg3, shape)) {
        pic?.let { Image(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
    }
}

/** A kept file's row, as every capture lists them. */
@Composable
private fun NKeptRow(o: JsonObject, cf: CaptureField, ctx: BindCtx, disabled: Boolean) {
    val mime = o.s("mime").orEmpty()
    NCaptureRow(iconFor(mime), o.s("name") ?: NativeWords.FILE, Capture.bytesText(o.n("size")?.toLong() ?: 0), null,
        if (disabled) null else ({ cf.remove(o.s("ref").orEmpty(), ctx) }), thumb = if (mime.startsWith("image/")) o.s("ref") else null)
}

/** The uploads in flight and failed, under a capture, each with its kind's icon (the web's rowOf). */
@Composable
internal fun NPending(cf: CaptureField, ctx: BindCtx) {
    for (p in cf.pending) {
        val failed = p.failed.value
        NCaptureRow(iconFor(p.mime), p.name, Capture.bytesText(p.bytes.size.toLong()), if (failed == null) p.progress.floatValue else null, { cf.pending -= p })
        if (failed != null) DsAlertLine(DsAlertTone.Bad, failed, actionLabel = NativeWords.RETRY, onAction = { cf.upload(p, ctx) })
    }
}

private fun iconFor(mime: String) = when {
    mime.startsWith("image/") -> "image"
    mime.startsWith("audio/") -> "music"
    mime.startsWith("video/") -> "film"
    else -> "file"
}

/** Asks for a permission when the person starts something; a picture or preview never asks. */
@Composable
private fun rememberAsk(onResult: (Boolean) -> Unit): ((String) -> Unit)? {
    if (LocalActivityResultRegistryOwner.current == null || LocalInspectionMode.current) return null
    val l = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { onResult(it) }
    return { p -> l.launch(p) }
}

// ─── file ───

@Composable
internal fun NFileField(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val cf = rememberCapture(c, "file")
    val context = LocalContext.current
    val accept = c.s("accept")
    val maxSize = (c.n("maxSize")?.toLong() ?: Capture.MAX).coerceIn(1, Capture.MAX)
    var problem by remember { mutableStateOf<String?>(null) }
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val take: (List<Uri>) -> Unit = { uris ->
        problem = null
        cf.f.rt.launch {
            for (uri in uris) {
                val picked = withContext(Dispatchers.IO) { readPicked(context, uri, maxSize) }
                when {
                    picked.error != null -> problem = picked.error
                    !Capture.accepts(accept, picked.name, picked.mime) -> problem = NativeWords.upload(picked.name, "it is not a kind this takes")
                    else -> cf.upload(PendingUpload(picked.name, picked.mime, picked.bytes!!), ctx)
                }
            }
        }
    }
    val inspection = LocalInspectionMode.current
    val hasRegistry = LocalActivityResultRegistryOwner.current != null && !inspection
    val one = if (hasRegistry) rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { it?.let { u -> take(listOf(u)) } } else null
    val many = if (hasRegistry) rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { take(it) } else null
    val files = bound(cf, ctx) { cf.files(ctx) }
    NFieldFrame(c, ctx, cf.f, modifier) { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsButton(
                NativeWords.CHOOSE_A_FILE,
                { val t = Capture.pickerType(accept); if (cf.multiple) many?.launch(t) else one?.launch(t) },
                Modifier.focusRequester(cf.f.focus), small = true, icon = "paperclip", enabled = !disabled,
            )
            for (o in files) key2(o.s("ref")) { NKeptRow(o, cf, ctx, disabled) }
            NPending(cf, ctx)
            problem?.let { DsFieldError(it) }
        }
    }
}

@Composable
private fun key2(k: Any?, content: @Composable () -> Unit) = androidx.compose.runtime.key(k) { content() }

private class Picked(val name: String, val mime: String, val bytes: ByteArray?, val error: String?)

private fun readPicked(context: Context, uri: Uri, max: Long): Picked {
    val r = context.contentResolver
    var name = "file"; var size = -1L
    runCatching {
        r.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cur ->
            if (cur.moveToFirst()) { name = cur.getString(0) ?: name; size = if (cur.isNull(1)) -1 else cur.getLong(1) }
        }
    }
    val mime = r.getType(uri) ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "")) ?: "application/octet-stream"
    if (size > max) return Picked(name, mime, null, NativeWords.upload(Capture.safeName(name), NativeWords.tooLarge(Math.round(max / (1024.0 * 1024.0)))))
    val bytes = runCatching { r.openInputStream(uri)?.use { s -> s.readNBytesCapped(max + 1) } }.getOrNull() ?: return Picked(name, mime, null, NativeWords.upload(name, "it could not be read"))
    if (bytes.size > max) return Picked(name, mime, null, NativeWords.upload(Capture.safeName(name), NativeWords.tooLarge(Math.round(max / (1024.0 * 1024.0)))))
    return Picked(Capture.safeName(name), mime, bytes, null)
}

private fun java.io.InputStream.readNBytesCapped(cap: Long): ByteArray {
    val out = ByteArrayOutputStream()
    val buf = ByteArray(64 * 1024)
    var total = 0L
    while (true) {
        val n = read(buf); if (n < 0) break
        out.write(buf, 0, n); total += n
        if (total >= cap) break
    }
    return out.toByteArray()
}

// ─── draw ───

internal data class PadStroke(val points: List<Offset>, val color: String, val width: Float)

/** Strokes in the pad's 0..1 space drawn into a [size]; [k] is how many px a dp is. */
internal fun DrawScope.drawStrokes(strokes: List<PadStroke>, k: Float) {
    for (s in strokes) {
        val col = tokenColor(s.color) ?: DsColors.T1
        if (s.points.size == 1) { drawCircle(col, s.width * k / 2, Offset(s.points[0].x * size.width, s.points[0].y * size.height)); continue }
        val p = Path()
        s.points.forEachIndexed { i, o -> val x = o.x * size.width; val y = o.y * size.height; if (i == 0) p.moveTo(x, y) else p.lineTo(x, y) }
        drawPath(p, col, style = Stroke(s.width * k, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

private val PEN_COLOURS = listOf("t1") + (1..8).map { "series-$it" }

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
internal fun NDraw(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val cf = rememberCapture(c, "draw")
    val rt = rt()
    val strokes = remember(cf) { mutableStateListOf<PadStroke>() }
    var live by remember { mutableStateOf<List<Offset>?>(null) }
    var width by remember { mutableFloatStateOf(2f) }
    var colour by remember { mutableStateOf("t1") }
    var padSize by remember { mutableStateOf(IntSize.Zero) }
    val ratio = NativeMedia.ratio(c.s("ratio")) ?: (4f / 3f)
    val bg = if (c.s("background") == "bg2") DsColors.Bg2 else DsColors.Bg0
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val kept = bound(cf, ctx) { cf.files(ctx).firstOrNull() }
    val density = LocalDensity.current
    val still = LocalInspectionMode.current
    val saved by produceState<ImageBitmap?>(null, kept?.s("ref"), rt.host) {
        value = null
        val ref = kept?.s("ref") ?: return@produceState
        if (still) return@produceState
        value = runCatching { Capture.decode(rt.host.fetch(ref), Capture.PHOTO_SIDE) }.getOrNull()
    }
    // Saved 800 ms after the last stroke: a PNG at twice the pad's size on its background, uploaded once.
    var edits by remember { mutableIntStateOf(0) }
    if (edits > 0 && strokes.isNotEmpty()) LaunchedEffect(edits) {
        delay(SaveTiming.TEXT_IDLE_MS)
        val png = withContext(Dispatchers.Default) { padPng(strokes.toList(), padSize, bg, density) }
        cf.pending.clear()
        cf.upload(PendingUpload("drawing-${Capture.stamp()}.png", "image/png", png), ctx)
    }
    NFieldFrame(c, ctx, cf.f, modifier) { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            val shape = RoundedCornerShape(DsWidgetDimens.ImageR)
            Box(
                Modifier.widthIn(max = DsWidgetDimens.DrawMaxW).fillMaxWidth().aspectRatio(ratio)
                    .clip(shape).background(bg).border(DsDimens.Hairline, if (cf.f.error.value != null) DsColors.Bad else DsColors.Line2, shape)
                    .onSizeChanged { padSize = it }
                    .focusRequester(cf.f.focus)
                    .semantics { contentDescription = NativeWords.DRAWING_PAD }
                    .then(if (disabled) Modifier else Modifier.pointerInput(width, colour) {
                        // Drawing only while the pointer moves: a stroke is recomposed as it grows, nothing between.
                        detectDragGestures(
                            onDragStart = { o -> live = listOf(Offset(o.x / size.width, o.y / size.height)) },
                            onDragEnd = { live?.let { strokes += PadStroke(it, colour, width); edits++ }; live = null },
                            onDragCancel = { live = null },
                        ) { ch, _ -> live = (live ?: emptyList()) + Offset((ch.position.x / size.width).coerceIn(0f, 1f), (ch.position.y / size.height).coerceIn(0f, 1f)) }
                    }),
            ) {
                val pic = saved
                if (strokes.isEmpty() && live == null && pic != null) Image(pic, null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                Canvas(Modifier.fillMaxSize()) {
                    drawStrokes(strokes, density.density)
                    live?.let { drawStrokes(listOf(PadStroke(it, colour, width)), density.density) }
                }
            }
            // One tools row (design system): the pens, the colour component's 24 square swatches, then Undo and Clear,
            // labelled small buttons, at its end; when they do not fit they wrap together to a second line, at its start.
            FlowRow(Modifier.widthIn(max = DsWidgetDimens.DrawMaxW).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S1), itemVerticalAlignment = Alignment.CenterVertically) {
                DsSegmented(listOf(NativeWords.THIN, NativeWords.THICK), if (width == 4f) 1 else 0, { i -> width = if (i == 1) 4f else 2f }, enabled = !disabled)
                Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                    for (name in PEN_COLOURS) NSwatch(tokenColor(name) ?: DsColors.T1, name == colour, name, !disabled) { colour = name }
                }
                Spacer(Modifier.weight(1f))
                Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
                    DsButton(NativeWords.UNDO, { if (strokes.isNotEmpty()) { strokes.removeAt(strokes.lastIndex); if (strokes.isEmpty()) cf.f.set(JsonNull) else edits++ } }, small = true, icon = "rotate-ccw", enabled = !disabled && strokes.isNotEmpty())
                    DsButton(NativeWords.CLEAR, { strokes.clear(); live = null; cf.pending.clear(); cf.f.set(JsonNull) }, small = true, icon = "trash", enabled = !disabled && (strokes.isNotEmpty() || kept != null))
                }
            }
            NPending(cf, ctx)
        }
    }
}

/** The pad's picture: twice its size, on its background. */
internal fun padPng(strokes: List<PadStroke>, pad: IntSize, bg: Color, density: Density): ByteArray {
    val dpW = pad.width / density.density; val dpH = pad.height / density.density
    val w = (dpW * 2).toInt().coerceIn(2, 2048); val h = (dpH * 2).toInt().coerceIn(2, 2048)
    val bmp = ImageBitmap(w, h)
    CanvasDrawScope().draw(Density(2f), LayoutDirection.Ltr, androidx.compose.ui.graphics.Canvas(bmp), Size(w.toFloat(), h.toFloat())) {
        drawRect(bg)
        drawStrokes(strokes, 2f)
    }
    return ByteArrayOutputStream().also { bmp.asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
}

// ─── camera ───

private sealed interface Cam {
    data object Idle : Cam
    data object Live : Cam
    data class Recording(val started: Long) : Cam
    data class Still(val bytes: ByteArray, val bitmap: ImageBitmap) : Cam
    data class Clip(val file: File, val seconds: Int) : Cam
}

/**
 * Picks one file through the system's picker (the fallback when a camera or microphone cannot be used) and
 * uploads it as the capture; null in a picture or preview.
 */
@Composable
private fun rememberPickOne(cf: CaptureField, ctx: BindCtx, type: String, max: Long, onProblem: (String) -> Unit): (() -> Unit)? {
    val context = LocalContext.current
    if (LocalActivityResultRegistryOwner.current == null || LocalInspectionMode.current) return null
    val l = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) cf.f.rt.launch {
            val picked = withContext(Dispatchers.IO) { readPicked(context, uri, max) }
            if (picked.error != null) onProblem(picked.error) else { if (!cf.multiple) cf.pending.clear(); cf.upload(PendingUpload(picked.name, picked.mime, picked.bytes!!), ctx) }
        }
    }
    return { l.launch(type) }
}

@SuppressLint("MissingPermission")
@Composable
internal fun NCamera(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val video = c.s("mode") == "video"
    val cf = rememberCapture(c, "camera")
    val rt = rt()
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val front = c.s("facing") == "front"
    val maxSeconds = (c.n("maxSeconds")?.toInt() ?: 60).coerceIn(1, 60)
    var cam by remember { mutableStateOf<Cam>(Cam.Idle) }
    // Why the camera cannot be used (the web's mediaRefusal): a warning, the control kept for another try; a failed shot is bad.
    var refused by remember { mutableStateOf<String?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val files = bound(cf, ctx) { cf.files(ctx) }
    val still = LocalInspectionMode.current
    val ask = rememberAsk { ok -> if (ok) { refused = null; cam = Cam.Live } else refused = NativeWords.blocked(camera = true) }
    val start = {
        refused = null; problem = null
        when {
            !context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY) -> refused = NativeWords.NO_CAMERA
            Capture.granted(context, Manifest.permission.CAMERA) -> cam = Cam.Live
            ask != null -> ask(Manifest.permission.CAMERA)
            else -> refused = NativeWords.blocked(camera = true)
        }
    }
    val imageCapture = remember { ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY).build() }
    val recorder = remember(video) { if (video) Recorder.Builder().setQualitySelector(QualitySelector.from(Quality.SD, FallbackStrategy.higherQualityOrLowerThan(Quality.SD))).build() else null }
    val videoCapture = remember(recorder) { recorder?.let { VideoCapture.withOutput(it) } }
    var recording by remember { mutableStateOf<Recording?>(null) }
    var secs by remember { mutableIntStateOf(0) }
    val shown = cam is Cam.Live || cam is Cam.Recording
    // The camera is held only while its preview is shown; leaving the screen (or Retake, Use, a shot) lets it go,
    // and a clip not used is deleted then (a recording that finishes after it is deleted as it lands).
    val alive = remember { java.util.concurrent.atomic.AtomicBoolean(true) }
    DisposableEffect(Unit) { onDispose { alive.set(false); recording?.stop(); recording = null; (cam as? Cam.Clip)?.file?.delete() } }
    val lifecycle = owner.lifecycle
    if (cam is Cam.Recording) LaunchedEffect(cam) {
        // The timer ticks only while recording, once a second (4.13).
        val t0 = (cam as Cam.Recording).started
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                val ms = System.currentTimeMillis() - t0
                secs = (ms / 1000).toInt()
                if (secs >= maxSeconds) { recording?.stop(); break }
                delay(1000 - ms % 1000 + 10)
            }
        }
    }
    fun shoot() {
        imageCapture.takePicture(ContextCompat.getMainExecutor(context), object : ImageCapture.OnImageCapturedCallback() {
            override fun onCaptureSuccess(image: ImageProxy) {
                val rot = image.imageInfo.rotationDegrees
                // The full-size frame is turned into a bitmap off the main thread; the frame is closed however that ends,
                // a launch that never runs included (F239).
                val closed = java.util.concurrent.atomic.AtomicBoolean(false)
                val close = { if (closed.compareAndSet(false, true)) runCatching { image.close() } }
                rt.launchFinally({ close() }) {
                    val bmp = withContext(Dispatchers.Default) { try { runCatching { image.toBitmap() }.getOrNull() } finally { close() } }
                    if (bmp == null) { problem = NativeWords.cannotStart(camera = true, reason = "the photo could not be made"); return@launchFinally }
                    val jpg = withContext(Dispatchers.Default) { Capture.jpeg(bmp, rot) }
                    val pic = withContext(Dispatchers.Default) { BitmapFactory.decodeByteArray(jpg, 0, jpg.size).asImageBitmap() }
                    cam = Cam.Still(jpg, pic)
                }
            }
            override fun onError(e: ImageCaptureException) { problem = NativeWords.cannotStart(camera = true, reason = e.message ?: "it stopped") }
        })
    }
    fun record() {
        val vc = videoCapture ?: return
        val f = File(File(context.cacheDir, "cru").apply { mkdirs() }, "video-${Capture.stamp()}.mp4")
        var pending = vc.output.prepareRecording(context, FileOutputOptions.Builder(f).setFileSizeLimit(Capture.MAX_VIDEO).setDurationLimitMillis(maxSeconds * 1000L).build())
        if (Capture.granted(context, Manifest.permission.RECORD_AUDIO)) pending = pending.withAudioEnabled()
        secs = 0
        cam = Cam.Recording(System.currentTimeMillis())
        recording = pending.start(ContextCompat.getMainExecutor(context)) { ev ->
            if (ev is VideoRecordEvent.Finalize) {
                recording = null
                if (!alive.get()) { f.delete(); return@start }
                if (ev.hasError() && ev.error != VideoRecordEvent.Finalize.ERROR_DURATION_LIMIT_REACHED && ev.error != VideoRecordEvent.Finalize.ERROR_FILE_SIZE_LIMIT_REACHED) {
                    // A failed clip is not kept (F240).
                    f.delete()
                    problem = NativeWords.cannotStart(camera = true, reason = "the video could not be recorded"); cam = Cam.Live
                } else cam = Cam.Clip(f, secs.coerceAtMost(maxSeconds))
            }
        }
    }
    NFieldFrame(c, ctx, cf.f, modifier) { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            // As the web's: the start button while the camera is closed; open, the 4:3 stage (at most 480 wide) with its foot.
            val stage = camStage()
            @Composable
            fun Foot(box: androidx.compose.foundation.layout.BoxScope, content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit) = NCamFoot(box, content)
            when (val s = cam) {
                Cam.Idle -> DsButton(if (video) NativeWords.RECORD_A_VIDEO else NativeWords.TAKE_A_PHOTO, start, Modifier.focusRequester(cf.f.focus), icon = if (video) "film" else "image", enabled = !disabled)
                Cam.Live, is Cam.Recording -> Box(stage) {
                    if (!still && shown) NCameraPreview(owner, front, if (video) videoCapture else imageCapture) { msg -> refused = msg; cam = Cam.Idle }
                    Foot(this) {
                        if (s !is Cam.Recording) DsButton(NativeWords.CANCEL, { recording?.stop(); cam = Cam.Idle }, variant = DsButtonVariant.Ghost, small = true)
                        NShutter(video, s is Cam.Recording) { if (!video) shoot() else if (s is Cam.Recording) recording?.stop() else record() }
                        if (video) Text(dsRecTime(secs), style = DsWidgetType.Mono12.copy(color = DsColors.T1))
                    }
                }
                is Cam.Still -> Box(stage) {
                    Image(s.bitmap, NativeWords.THE_PHOTO, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                    Foot(this) {
                        DsButton(NativeWords.RETAKE, { cam = Cam.Live }, variant = DsButtonVariant.Ghost, small = true)
                        DsButton(NativeWords.USE, { cam = Cam.Idle; cf.pending.clear(); cf.upload(PendingUpload("photo.jpg", "image/jpeg", s.bytes), ctx) }, variant = DsButtonVariant.Primary, small = true)
                    }
                }
                // The clip plays back in the stage (the web's <video controls>), our play and time in the foot with Retake and Use.
                is Cam.Clip -> key2(s.file.path) { NClipPlayback(s.file.path, s.seconds, stage) { play, time -> Box(Modifier.fillMaxSize()) { Foot(this) {
                        DsButton(NativeWords.RETAKE, { s.file.delete(); cam = Cam.Live }, variant = DsButtonVariant.Ghost, small = true)
                        play()
                        time()
                        DsButton(NativeWords.USE, {
                            cam = Cam.Idle
                            rt.launch {
                                val bytes = withContext(Dispatchers.IO) { s.file.readBytes().also { s.file.delete() } }
                                cf.pending.clear()
                                cf.upload(PendingUpload("video.mp4", "video/mp4", bytes), ctx)
                            }
                        }, variant = DsButtonVariant.Primary, small = true)
                    } } } }
            }
            refused?.let { NRefusal(it, camera = true) }
            problem?.let { DsAlertLine(DsAlertTone.Bad, it) }
            for (o in files) key2(o.s("ref")) { NKeptRow(o, cf, ctx, disabled) }
            NPending(cf, ctx)
        }
    }
}

/**
 * Why a camera or microphone cannot be used, as the alert line (4.7): access off says so with Settings (the app's
 * details, as the app's own Settings screen opens them); no device or a failed start says so, and the control stays
 * for another try. The web offers its picker only for a page with no secure connection, which the app never is.
 */
@Composable
internal fun NRefusal(words: String, camera: Boolean) {
    val context = LocalContext.current
    if (words == NativeWords.blocked(camera)) {
        DsAlertLine(DsAlertTone.Warn, words, actionLabel = NativeWords.SETTINGS, onAction = {
            runCatching {
                context.startActivity(android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        })
    } else DsAlertLine(DsAlertTone.Warn, words)
}

/** The camera's 4:3 stage, at most 480 wide, on --bg0. */
internal fun camStage(): Modifier {
    val shape = RoundedCornerShape(DsWidgetDimens.ImageR)
    return Modifier.widthIn(max = DsWidgetDimens.DrawMaxW).fillMaxWidth().aspectRatio(4f / 3f).clip(shape).background(DsColors.Bg0)
}

/** The stage's foot: its buttons and the shutter in a row along the bottom, 12 in. */
@Composable
internal fun NCamFoot(box: androidx.compose.foundation.layout.BoxScope, content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit) = with(box) {
    Row(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(DsDimens.S3), horizontalArrangement = Arrangement.spacedBy(DsDimens.S3, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically, content = content)
}

/** The 56 round shutter (the web's wv-shutter): a 2 --t1 ring round a 44 --t1 disc; for video a 22 --bad dot, a square of radius 4 while recording. */
@Composable
internal fun NShutter(video: Boolean, recording: Boolean, onPress: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val words = if (!video) NativeWords.TAKE_THE_PHOTO else if (recording) NativeWords.STOP else NativeWords.RECORD
    Box(
        Modifier.size(DsWidgetDimens.Shutter).border(2.androidDp, DsColors.T1, CircleShape)
            .clickable(src, null, role = Role.Button, onClickLabel = words) { onPress() }
            .semantics { contentDescription = words },
        contentAlignment = Alignment.Center,
    ) {
        when {
            !video -> Box(Modifier.size(44.androidDp).background(DsColors.T1, CircleShape))
            recording -> Box(Modifier.size(22.androidDp).background(DsColors.Bad, RoundedCornerShape(4.androidDp)))
            else -> Box(Modifier.size(22.androidDp).background(DsColors.Bad, CircleShape))
        }
    }
}

private val Int.androidDp get() = androidx.compose.ui.unit.Dp(this.toFloat())

/** CameraX's preview bound to the screen's lifecycle while shown, with the photo or video use case; unbound on leaving. */
@Composable
private fun NCameraPreview(owner: androidx.lifecycle.LifecycleOwner, front: Boolean, useCase: androidx.camera.core.UseCase?, onFail: (String) -> Unit) {
    val context = LocalContext.current
    val view = remember { PreviewView(context).apply { scaleType = PreviewView.ScaleType.FILL_CENTER } }
    DisposableEffect(front, useCase) {
        val future = ProcessCameraProvider.getInstance(context)
        var provider: ProcessCameraProvider? = null
        val preview = Preview.Builder().build().also { it.surfaceProvider = view.surfaceProvider }
        // A Cancel before the provider is ready must not leave the camera bound once it is.
        var disposed = false
        future.addListener({
            if (disposed) return@addListener
            runCatching {
                val p = future.get(); provider = p
                val sel = if (front) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
                p.unbind(preview)
                if (useCase != null) p.unbind(useCase)
                if (useCase != null) p.bindToLifecycle(owner, sel, preview, useCase) else p.bindToLifecycle(owner, sel, preview)
            }.onFailure { onFail(NativeWords.NO_CAMERA) }
        }, ContextCompat.getMainExecutor(context))
        onDispose { disposed = true; runCatching { provider?.unbind(preview); if (useCase != null) provider?.unbind(useCase) } }
    }
    AndroidView({ view }, Modifier.fillMaxSize())
}

// ─── mic ───

@SuppressLint("MissingPermission")
@Composable
internal fun NMic(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val cf = rememberCapture(c, "mic")
    val rt = rt()
    val context = LocalContext.current
    val maxSeconds = (c.n("maxSeconds")?.toInt() ?: 120).coerceIn(1, 120)
    var rec by remember { mutableStateOf<MediaRecorder?>(null) }
    var file by remember { mutableStateOf<File?>(null) }
    var started by remember { mutableStateOf(0L) }
    // The recorder stopped itself at its longest (the backstop for the timer): its file is whole, so it is kept.
    var atLimit by remember { mutableStateOf(false) }
    var secs by remember { mutableIntStateOf(0) }
    val levels = remember { mutableStateListOf<Float>() }
    // Why the microphone cannot be used: a warning with "Choose a file instead" (the web's), or a bad line.
    var refused by remember { mutableStateOf<String?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val files = bound(cf, ctx) { cf.files(ctx) }
    fun release(keep: Boolean): File? {
        val r = rec ?: return null
        rec = null
        val ok = atLimit || runCatching { r.stop() }.isSuccess
        runCatching { r.release() }
        val f = file; file = null
        if (!keep || !ok) { f?.delete(); return null }
        return f
    }
    var onLimit: () -> Unit = {}
    fun begin() {
        problem = null; refused = null
        val f = File(File(context.cacheDir, "cru").apply { mkdirs() }, "voice-${Capture.stamp()}.m4a")
        val r = (if (android.os.Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder())
        val ok = runCatching {
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioEncodingBitRate(64_000)
            r.setAudioSamplingRate(44_100)
            // The timer stops it at the longest; the recorder's own limit, a little later, is only a backstop, and when
            // it stops itself the recording is kept, not lost to a stop() that fails.
            r.setMaxDuration(maxSeconds * 1000 + 1000)
            r.setOnInfoListener { _, what, _ -> if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED && rec === r) { atLimit = true; onLimit() } }
            r.setOutputFile(f.path)
            r.prepare(); r.start()
        }.isSuccess
        if (!ok) { runCatching { r.release() }; f.delete(); refused = NativeWords.NO_MICROPHONE; return }
        levels.clear(); secs = 0; atLimit = false; started = System.currentTimeMillis(); file = f; rec = r
    }
    fun done() {
        val n = if (atLimit) maxSeconds else secs
        val f = release(true) ?: return
        rt.launch {
            val bytes = withContext(Dispatchers.IO) { f.readBytes().also { f.delete() } }
            if (!cf.multiple) cf.pending.clear()
            cf.upload(PendingUpload("recording.m4a", "audio/mp4", bytes, mapOf("seconds" to JsonPrimitive(n))), ctx)
        }
    }
    onLimit = { done() }
    val ask = rememberAsk { ok -> if (ok) begin() else refused = NativeWords.blocked(camera = false) }
    val start = {
        when {
            !context.packageManager.hasSystemFeature(PackageManager.FEATURE_MICROPHONE) -> refused = NativeWords.NO_MICROPHONE
            Capture.granted(context, Manifest.permission.RECORD_AUDIO) -> begin()
            ask != null -> ask(Manifest.permission.RECORD_AUDIO)
            else -> refused = NativeWords.blocked(camera = false)
        }
    }
    // The microphone is let go when the control leaves the screen.
    DisposableEffect(Unit) { onDispose { release(false) } }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    if (rec != null) LaunchedEffect(rec) {
        // The timer and the level move only while recording (4.13).
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (rec != null) {
                secs = ((System.currentTimeMillis() - started) / 1000).toInt()
                val amp = runCatching { rec?.maxAmplitude ?: 0 }.getOrDefault(0)
                levels += (amp / 32767f).coerceIn(0f, 1f).let { kotlin.math.sqrt(it) }
                if (levels.size > 40) levels.removeAt(0)
                if (secs >= maxSeconds) { done(); break }
                delay(120)
            }
        }
    }
    NFieldFrame(c, ctx, cf.f, modifier) { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            if (rec != null) DsRecorder(secs, levels.toList(), "", { release(false) }, { done() })
            else DsButton(NativeWords.RECORD, start, Modifier.focusRequester(cf.f.focus), icon = "mic", enabled = !disabled)
            // A kept recording is a capture row (the web's): its play button in the icon's place, name, "0:12 · 48 KB", remove.
            for (o in files) key2(o.s("ref")) {
                val name = o.s("name") ?: NativeWords.FILE
                val sound = rememberRowSound(o.s("ref"), name)
                NCaptureRow("music", name, Capture.recordingText(o.n("seconds"), o.n("size")?.toLong()), null,
                    if (disabled) null else ({ cf.remove(o.s("ref").orEmpty(), ctx) }),
                    lead = { NRowPlay(sound, enabled = o.s("ref") != null) })
                sound.failed?.let { DsAlertLine(DsAlertTone.Bad, it, actionLabel = NativeWords.RETRY, onAction = { sound.press() }) }
            }
            NPending(cf, ctx)
            refused?.let { NRefusal(it, camera = false) }
            problem?.let { DsAlertLine(DsAlertTone.Bad, it) }
        }
    }
}
