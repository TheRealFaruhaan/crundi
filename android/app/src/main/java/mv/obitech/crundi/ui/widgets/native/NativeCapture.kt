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
import androidx.compose.foundation.focusable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.drag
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
import androidx.compose.runtime.snapshotFlow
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
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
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

    /** What a name's ending says a file is, as every client reads it (scripts/fixtures/native-widgets/file-rules.json). */
    private val KINDS: Map<String, String> = mapOf(
        "image" to "png jpg:jpeg jpeg gif webp svg:svg+xml bmp ico:x-icon avif heic heif tif:tiff tiff",
        "audio" to "mp3:mpeg m4a:mp4 aac ogg oga:ogg opus:ogg wav flac aiff wma:x-ms-wma",
        "video" to "mp4 m4v:mp4 mov:quicktime webm mkv:x-matroska avi:x-msvideo wmv:x-ms-wmv",
        "text" to "csv tsv:tab-separated-values txt:plain log:plain md:markdown html htm:html",
        "application" to "pdf json jsonl:x-ndjson xml zip gz:gzip tar:x-tar db:vnd.sqlite3 sqlite:vnd.sqlite3",
    ).flatMap { (family, ends) -> ends.split(' ').map { e -> e.substringBefore(':') to family + "/" + e.substringAfter(':') } }.toMap()

    /** A file's kind: what its name's ending says, else the type the system gave; "" when neither tells. */
    fun kindOf(name: String, type: String): String = KINDS[name.substringAfterLast('.', "").lowercase()] ?: type.lowercase().substringBefore(';').trim()

    /** An accept list (kinds, endings, a whole "image" family) against a file's name and type; an unknown kind is taken at the person's word. */
    fun accepts(accept: String?, name: String, type: String): Boolean {
        val list = accept?.split(',')?.map { it.trim().lowercase() }?.filter { it.isNotEmpty() }.orEmpty()
        val low = name.lowercase()
        val kind = kindOf(name, type)
        fun says(word: String, k: String) = word == "*/*" || word == "*" || word == k || (word.endsWith("/*") && k.startsWith(word.dropLast(1)))
        return list.isEmpty() || list.any { a -> if (a.startsWith(".")) low.endsWith(a) else if (kind.isNotEmpty()) says(a, kind) else says(a, "") || KINDS.values.none { says(a, it) } }
    }

    /** The most a file of this kind may be: a video 60 MB, any other [maxSize], 20 MB at most. */
    fun most(kind: String, maxSize: Long?): Long = if (kind.startsWith("video/")) MAX_VIDEO else minOf(MAX, maxSize?.takeIf { it > 0 } ?: MAX)

    /** Why one of this kind and [size] is not taken, or null. */
    fun tooLarge(kind: String, maxSize: Long?, size: Long): String? {
        val m = most(kind, maxSize)
        return if (size <= m) null else if (m % (1024 * 1024) == 0L) NativeWords.tooLarge(m / (1024 * 1024)) else NativeWords.largerThan(bytesText(m))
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
    var job: Job? = null
}

/** A capture field: its uploads and how a finished one lands in the store (or the form's draft). */
@Stable
internal class CaptureField(val f: NField, val multiple: Boolean) {
    val pending = mutableStateListOf<PendingUpload>()
    /** What `draw` draws on. */
    var pad: DrawPad? = null
    /** What was not taken at the last choice, a line each, until the next one. */
    val refused = mutableStateListOf<String>()
    /** A field of the store keeps a file though the field, or the widget, is gone by then; a form's has no key of its own. */
    private val keeps get() = f.form == null && f.path.startsWith("store.")
    private var gone = false
    /** Files being read or made, not uploading yet. */
    private var making by mutableIntStateOf(0)

    /** Something of it is still to get there. */
    val onItsWay: Boolean get() = making > 0 || pending.any { it.failed.value == null } || pad?.unsaved == true

    fun files(ctx: BindCtx): List<JsonObject> = when (val v = f.value(ctx)) {
        is JsonArray -> v.mapNotNull { it as? JsonObject }
        is JsonObject -> listOf(v)
        else -> emptyList()
    }

    /** Uploads a new one. A field of one file goes by the last one given. */
    fun give(p: PendingUpload, ctx: BindCtx) {
        if (gone && !keeps) return
        if (!multiple) stopAll()
        upload(p, ctx)
    }

    /** Uploads [p], the first time or again. */
    fun upload(p: PendingUpload, ctx: BindCtx) {
        p.failed.value = null
        if (p !in pending) pending += p
        p.job = launch {
            val file = try {
                f.rt.host.upload(p.name, p.mime, p.bytes) { x -> p.progress.floatValue = x }
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) {
                if (p in pending) p.failed.value = mv.obitech.crundi.ui.chats.UploadWords.line(p.name, e)
                return@launch
            }
            // Taken away meanwhile (removed, cleared, another in its place): it does not come back.
            if (p !in pending) return@launch
            val kept = JsonObject(file.toJson() + p.extra)
            pad?.landed(kept.s("ref"))
            if (gone) keepLate { was -> if (multiple) JsonArray(NativeFile.list(was).map { it.toJson() } + kept) else kept }
            else f.set(if (multiple) JsonArray(files(ctx) + kept) else kept)
            pending -= p
        }
    }

    private fun launch(block: suspend CoroutineScope.() -> Unit): Job? = if (keeps) Late.launch(block = block) else f.rt.launch(block)
    /** Its key takes the file itself; a widget off the screen no longer hears its store, so that is asked for first. */
    private suspend fun keepLate(value: (JsonElement?) -> JsonElement) {
        if (f.rt.closed) f.rt.host.storeNow()?.let { f.rt.storeAll(it) }
        f.rt.setBind(f.path, value(NativeBind.readPath(f.path, f.rt)))
    }
    fun emptyLate() { Late.launch { keepLate { JsonNull } } }
    /** The field left the screen. */
    fun close() {
        gone = true
        if (keeps) pad?.leave() else { stopAll(); pad?.show(null) }
    }
    val isGone get() = gone

    /** Reads or makes a file ([block]), which counts as on its way. */
    fun prepare(block: suspend CoroutineScope.() -> Unit): Job? {
        making++
        val job = launch(block)
        if (job == null) making-- else job.invokeOnCompletion { making-- }
        return job
    }

    /** Not wanted any more, on its way or failed. */
    fun stop(p: PendingUpload) { pending -= p; p.job?.cancel() }
    fun stopAll() { for (p in pending.toList()) stop(p) }

    /** What waits for its moment (a drawing after its last stroke) goes now. */
    fun sendNow() { pad?.keep() }
    /** Once nothing is on its way; false when one did not get there. */
    suspend fun arrive(): Boolean { snapshotFlow { onItsWay }.first { !it }; return pending.isEmpty() }

    /** Its form was sent: nothing of before is left in it. */
    fun empty() { stopAll(); refused.clear(); pad?.empty() }

    fun remove(ref: String, ctx: BindCtx) {
        val left = files(ctx).filter { it.s("ref") != ref }
        f.set(if (multiple) JsonArray(left) else JsonNull)
    }
}

/** Where a file on its way is carried to its key: it outlives the widget's screen. */
private val Late = CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.Main.immediate)

@Composable
private fun rememberCapture(c: JsonObject, kind: String): CaptureField {
    val f = rememberField(c) { v -> checkValue(c, kind, if (NativeFile.list(v).isEmpty()) null else v) }
    val cf = remember(f) { CaptureField(f, c.b("multiple") == true).also { f.files = it } }
    DisposableEffect(cf) { onDispose { cf.close() } }
    return cf
}

/** What was not taken, each with its reason. */
@Composable
private fun NRefused(cf: CaptureField) { for (w in cf.refused) DsFieldError(w) }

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
        NCaptureRow(iconFor(p.mime), p.name, Capture.bytesText(p.bytes.size.toLong()), if (failed == null) p.progress.floatValue else null, { cf.stop(p) })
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
    val maxSize = c.n("maxSize")?.toLong()
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val take: (List<Uri>) -> Unit = { uris ->
        cf.refused.clear(); cf.f.error.value = null
        cf.prepare {
            for (uri in uris) {
                val picked = withContext(Dispatchers.IO) { readPicked(context, uri, maxSize, accept) }
                when {
                    picked.error != null -> cf.refused += picked.error
                    else -> cf.give(PendingUpload(picked.name, picked.mime, picked.bytes!!), ctx)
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
            NRefused(cf)
        }
    }
}

@Composable
private fun key2(k: Any?, content: @Composable () -> Unit) = androidx.compose.runtime.key(k) { content() }

private class Picked(val name: String, val mime: String, val bytes: ByteArray?, val error: String?)

private fun readPicked(context: Context, uri: Uri, maxSize: Long?, accept: String? = null): Picked {
    val r = context.contentResolver
    var name = "file"; var size = -1L
    runCatching {
        r.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cur ->
            if (cur.moveToFirst()) { name = cur.getString(0) ?: name; size = if (cur.isNull(1)) -1 else cur.getLong(1) }
        }
    }
    name = Capture.safeName(name)
    val type = r.getType(uri).orEmpty()
    val kind = Capture.kindOf(name, type)
    val mime = type.ifEmpty { kind }.ifEmpty { "application/octet-stream" }
    fun no(why: String) = Picked(name, mime, null, NativeWords.upload(name, why))
    if (!Capture.accepts(accept, name, type)) return no(NativeWords.NOT_A_KIND)
    Capture.tooLarge(kind, maxSize, size)?.let { return no(it) }
    val bytes = runCatching { r.openInputStream(uri)?.use { s -> s.readNBytesCapped(Capture.most(kind, maxSize) + 1) } }.getOrNull() ?: return no(NativeWords.UNREAD)
    Capture.tooLarge(kind, maxSize, bytes.size.toLong())?.let { return no(it) }
    return Picked(name, mime, bytes, null)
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

/**
 * What the pad holds: its strokes, and under them the drawing kept before. One rule holds it and its key together: the
 * pad shows what the key holds. A drawing of its own is its strokes, which can still be undone; another value (another
 * device's, a form that was reset) takes their place.
 */
@Stable
internal class DrawPad(private val cf: CaptureField, private val ctx: BindCtx) {
    val strokes = mutableStateListOf<PadStroke>()
    /** The stroke under the finger. */
    var live by mutableStateOf<List<Offset>?>(null)
    /** Counts its changes: it is kept a moment after the last one. */
    var edits by mutableIntStateOf(0)
        private set
    /** Something drawn is not with the server yet, nor being made. */
    var unsaved by mutableStateOf(false)
        private set
    /** The drawing under the strokes, by its ref, and as read. */
    var base by mutableStateOf(held())
        private set
    var picture by mutableStateOf<ImageBitmap?>(null)
        private set
    /** What its key holds as the pad knows it, and as it was last looked at. */
    private var holds = base
    private var seen = base
    private var job: Job? = null
    /** The pen in use: its colour and width. */
    var pen = "t1" to 2f
    /** As last drawn. */
    var size = IntSize.Zero
    var ground = DsColors.Bg0
    var density = Density(1f)

    private fun held(): String? = cf.files(ctx).firstOrNull()?.s("ref")

    /** Its strokes are others. */
    private fun changed() { cf.refused.clear(); cf.f.error.value = null; cf.f.save.edited(); unsaved = true; edits++ }
    fun add(s: PadStroke) { strokes += s; changed() }
    fun undo() {
        if (strokes.isEmpty()) return
        strokes.removeAt(strokes.lastIndex)
        changed()
        // With nothing under them either, there is no drawing any more.
        if (strokes.isEmpty() && base == null) keep()
    }
    /** Nothing on it, and nothing in its key. */
    fun clear() { cf.stopAll(); cf.refused.clear(); show(null); cf.f.set(JsonNull) }

    /** Nothing drawn on it, [ref] under it. */
    fun show(ref: String?) {
        job?.cancel()
        strokes.clear(); live = null; unsaved = false
        if (ref != base) picture = null
        base = ref; holds = ref
    }

    /** Nothing of before is on it: only what its key holds. */
    fun empty() = show(held())

    /** Its key holds another file than the pad knows of: that is what it shows. Not over a drawing on its way. */
    fun follow(ref: String?) {
        if (cf.onItsWay || live != null || ref == seen) return
        seen = ref
        if (ref != holds) show(ref)
    }
    /** Its own strokes came to [ref]: they stay. */
    fun landed(ref: String?) { seen = held(); holds = ref }

    /** Reads the drawing under the strokes, once. */
    suspend fun read(): ImageBitmap? {
        val ref = base ?: return null
        picture?.let { return it }
        val got = runCatching { Capture.decode(cf.f.rt.host.fetch(ref), Capture.PHOTO_SIDE) }.getOrNull()
        if (ref == base) picture = got
        return got
    }

    /** The pad goes with something on it that nobody has yet: sent now. */
    fun leave() {
        live?.let { live = null; strokes += PadStroke(it, pen.first, pen.second); unsaved = true }
        keep()
    }

    /** Makes its picture (a PNG at twice its size) and uploads it, now; the one before it, on its way, is not wanted any more. */
    fun keep() {
        if (!unsaved || live != null) return
        job?.cancel()
        cf.stopAll()
        if (strokes.isEmpty() && base == null) { unsaved = false; holds = null; if (cf.isGone) cf.emptyLate() else cf.f.set(JsonNull); return }
        job = cf.prepare {
            unsaved = false
            val under = read()
            val all = strokes.toList()
            val png = withContext(Dispatchers.Default) { padPng(all, size, ground, density, under) }
            cf.give(PendingUpload("drawing-${Capture.stamp()}.png", "image/png", png), ctx)
        }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
internal fun NDraw(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val cf = rememberCapture(c, "draw")
    val rt = rt()
    val pad = remember(cf) { DrawPad(cf, ctx).also { cf.pad = it } }
    var width by remember { mutableFloatStateOf(2f) }
    var colour by remember { mutableStateOf("t1") }
    val ratio = NativeMedia.ratio(c.s("ratio")) ?: (4f / 3f)
    val bg = if (c.s("background") == "bg2") DsColors.Bg2 else DsColors.Bg0
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val kept = bound(cf, ctx) { cf.files(ctx).firstOrNull() }
    val density = LocalDensity.current
    val still = LocalInspectionMode.current
    pad.ground = bg; pad.density = density; pad.pen = colour to width
    val busy = cf.onItsWay || pad.live != null
    LaunchedEffect(pad, kept?.s("ref"), busy) { pad.follow(kept?.s("ref")) }
    if (!still && pad.base != null) LaunchedEffect(pad, pad.base, rt.host) { pad.read() }
    // Saved 800 ms after the last stroke, uploaded once.
    if (pad.unsaved) LaunchedEffect(pad, pad.edits) { delay(SaveTiming.TEXT_IDLE_MS); pad.keep() }
    NFieldFrame(c, ctx, cf.f, modifier) { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            val shape = RoundedCornerShape(DsWidgetDimens.ImageR)
            Box(
                Modifier.widthIn(max = DsWidgetDimens.DrawMaxW).fillMaxWidth().aspectRatio(ratio)
                    .clip(shape).background(bg).border(DsDimens.Hairline, if (cf.f.error.value != null) DsColors.Bad else DsColors.Line2, shape)
                    .onSizeChanged { pad.size = it }
                    .focusRequester(cf.f.focus).focusable()
                    .semantics { contentDescription = NativeWords.DRAWING_PAD }
                    .then(if (disabled) Modifier else Modifier.pointerInput(pad, width, colour) {
                        // From the touch itself, a tap a dot; drawing only while the pointer moves: nothing between.
                        fun at(o: Offset) = Offset((o.x / size.width).coerceIn(0f, 1f), (o.y / size.height).coerceIn(0f, 1f))
                        awaitEachGesture {
                            val down = awaitFirstDown()
                            down.consume()
                            pad.live = listOf(at(down.position))
                            try {
                                drag(down.id) { ch -> ch.consume(); pad.live = pad.live.orEmpty() + at(ch.position) }
                            } finally {
                                pad.live?.let { pad.live = null; pad.add(PadStroke(it, colour, width)) }
                            }
                        }
                    }),
            ) {
                pad.picture?.let { Image(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds) }
                Canvas(Modifier.fillMaxSize()) {
                    drawStrokes(pad.strokes, density.density)
                    pad.live?.let { drawStrokes(listOf(PadStroke(it, colour, width)), density.density) }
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
                    DsButton(NativeWords.UNDO, { pad.undo() }, small = true, icon = "rotate-ccw", enabled = !disabled && pad.strokes.isNotEmpty())
                    DsButton(NativeWords.CLEAR, { pad.clear() }, small = true, icon = "trash", enabled = !disabled && (pad.strokes.isNotEmpty() || kept != null))
                }
            }
            for (o in listOfNotNull(kept)) key2(o.s("ref")) { NKeptRow(o, cf, ctx, disabled) }
            NPending(cf, ctx)
            NRefused(cf)
        }
    }
}

/** The pad's picture: twice its size, on its background, over the drawing kept before ([under]). */
internal fun padPng(strokes: List<PadStroke>, pad: IntSize, bg: Color, density: Density, under: ImageBitmap? = null): ByteArray {
    val dpW = pad.width / density.density; val dpH = pad.height / density.density
    val w = (dpW * 2).toInt().coerceIn(2, 2048); val h = (dpH * 2).toInt().coerceIn(2, 2048)
    val bmp = ImageBitmap(w, h)
    CanvasDrawScope().draw(Density(2f), LayoutDirection.Ltr, androidx.compose.ui.graphics.Canvas(bmp), Size(w.toFloat(), h.toFloat())) {
        drawRect(bg)
        if (under != null) drawImage(under, dstSize = IntSize(w, h))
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
                        DsButton(NativeWords.USE, { cam = Cam.Idle; cf.give(PendingUpload("photo.jpg", "image/jpeg", s.bytes), ctx) }, variant = DsButtonVariant.Primary, small = true)
                    }
                }
                // The clip plays back in the stage (the web's <video controls>), our play and time in the foot with Retake and Use.
                is Cam.Clip -> key2(s.file.path) { NClipPlayback(s.file.path, s.seconds, stage) { play, time -> Box(Modifier.fillMaxSize()) { Foot(this) {
                        DsButton(NativeWords.RETAKE, { s.file.delete(); cam = Cam.Live }, variant = DsButtonVariant.Ghost, small = true)
                        play()
                        time()
                        DsButton(NativeWords.USE, {
                            cam = Cam.Idle
                            cf.prepare {
                                val bytes = withContext(Dispatchers.IO) { s.file.readBytes().also { s.file.delete() } }
                                cf.give(PendingUpload("video.mp4", "video/mp4", bytes), ctx)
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
        cf.prepare {
            val bytes = withContext(Dispatchers.IO) { f.readBytes().also { f.delete() } }
            cf.give(PendingUpload("recording.m4a", "audio/mp4", bytes, mapOf("seconds" to JsonPrimitive(n))), ctx)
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
            NRefused(cf)
            refused?.let { NRefusal(it, camera = false) }
            problem?.let { DsAlertLine(DsAlertTone.Bad, it) }
        }
    }
}
