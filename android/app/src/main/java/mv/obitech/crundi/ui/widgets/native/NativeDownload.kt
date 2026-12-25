package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsWidgetDimens
import mv.obitech.crundi.ui.ds.DsWidgetType
import android.app.Activity
import android.app.DownloadManager
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFontFamilyResolver
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.panels.WidgetFormat
import kotlinx.coroutines.sync.withLock
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/** A table's rows as shown (filtered and sorted) and its visible columns: what a table download makes. */
data class TableExport(val headers: List<String>, val rows: List<List<String?>>) {
    /** CSV with a header row, RFC 4180 quoting, \r\n line ends, UTF-8 with no BOM. */
    fun csv(): String = buildString {
        for (line in listOf(headers) + rows) { append(line.joinToString(",") { quote(safe(it.orEmpty())) }); append("\r\n") }
    }

    /** An array of objects, keyed by the column labels. */
    fun json(): String = PRETTY.encodeToString(JsonElement.serializer(), JsonArray(rows.map { r -> JsonObject(headers.indices.associate { i -> headers[i] to (r.getOrNull(i)?.let { JsonPrimitive(it) } ?: JsonNull) }) }))

    companion object {
        private val FORMULA = Regex("^[=+\\-@\t\r]")
        private val FIGURE = Regex("^[+-]?[\$€£]?\\d[\\d,]*(\\.\\d+)?\\s?(%|[kMBT]|[KMGTP]?B)?\$")
        /** A cell a spreadsheet would run as a formula (=, +, -, @, a tab or a return first) starts with ' instead; a
         *  figure ("-4", "+12%", "-$1,250.00") stays as it is (F172, the web's tableExport). */
        fun safe(v: String) = if (FORMULA.containsMatchIn(v) && !FIGURE.matches(v)) "'$v" else v
        fun quote(v: String) = if (v.any { it == ',' || it == '"' || it == '\r' || it == '\n' }) "\"" + v.replace("\"", "\"\"") + "\"" else v
    }
}

private val PRETTY = Json { prettyPrint = true; prettyPrintIndent = "  " }

/** A file made or fetched for a download. */
/** A made file: its bytes, a web address, or a widget file ([path]) streamed to its place when saved or shared. */
internal class Made(val name: String, val mime: String, val bytes: ByteArray? = null, val url: String? = null, val path: String? = null)

internal object NativeDownload {
    const val MAX = 200L * 1024 * 1024
    const val MAX_MADE = 20L * 1024 * 1024
    const val TOO_LARGE = NativeWords.TOO_LARGE_TO_MAKE

    fun mimeOf(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "csv" -> "text/csv"; "json" -> "application/json"; "png" -> "image/png"; "svg" -> "image/svg+xml"; "jpg", "jpeg" -> "image/jpeg"
        "txt", "log", "md" -> "text/plain"; "pdf" -> "application/pdf"; "m4a" -> "audio/mp4"; "mp3" -> "audio/mpeg"; "webm" -> "video/webm"; "mp4" -> "video/mp4"
        "zip" -> "application/zip"; "html" -> "text/html"
        else -> "application/octet-stream"
    }

    /** The file's name: the widget's, else one from where it comes from. */
    fun nameOf(a: JsonObject, ctx: BindCtx): String {
        NativeBind.evalText(a["name"], ctx).takeIf { it.isNotBlank() }?.let { return it }
        val from = a.o("from") ?: return "download"
        return (when {
            from["path"] != null -> NativeBind.evalText(from["path"], ctx).substringAfterLast('/').ifEmpty { "download" }
            from["url"] != null -> NativeBind.evalText(from["url"], ctx).substringBefore('?').substringAfterLast('/').ifEmpty { "download" }
            from["table"] != null -> "${from.s("table")}.${from.s("as") ?: "csv"}"
            from["chart"] != null -> "${from.s("chart")}.${from.s("as") ?: "png"}"
            from["draw"] != null || from["file"] != null -> captureOf(from, ctx)?.s("name") ?: "capture"
            from["data"] != null -> "${from.s("data")?.substringBefore('.') ?: "data"}.json"
            else -> "download"
        })
    }

    fun captureOf(from: JsonObject, ctx: BindCtx): JsonObject? {
        val v = NativeBind.readPath(from.s("draw") ?: from.s("file"), ctx)
        return (v as? JsonObject) ?: ((v as? JsonArray)?.firstOrNull() as? JsonObject)
    }

    /** What a row shows as its second line's size: known for a capture, asked for a file route, none for a made file. */
    fun knownSize(from: JsonObject?, ctx: BindCtx): Long? = from?.let { f -> if (f["draw"] != null || f["file"] != null) captureOf(f, ctx)?.n("size")?.toLong() else null }

    fun routePath(from: JsonObject?, ctx: BindCtx): String? = from?.let { f ->
        when {
            f["path"] != null -> NativeBind.evalText(f["path"], ctx).takeIf { it.isNotEmpty() }
            f["draw"] != null || f["file"] != null -> captureOf(f, ctx)?.let { NativeMedia.refOf(it) }
            else -> null
        }
    }

    /**
     * A file's safe name, a download's and a capture's alike (spec 4.7 item 6, held by safe-names.json): letters
     * (with their combining marks) and digits of any script, _ . and - kept, anything else _; cut to 80 keeping its extension (the last ".xxx", up to
     * 16 long, when the name has more before it); empty or all dots is "file".
     */
    fun fileName(n: String): String {
        val s = n.replace(Regex("[^\\p{L}\\p{M}\\p{N}_.\\-]"), "_")
        if (s.isEmpty() || s.all { it == '.' }) return "file"
        if (s.length <= 80) return s
        val dot = s.lastIndexOf('.')
        val ext = if (dot > 0 && s.length - dot <= 16) s.substring(dot) else ""
        return s.take(80 - ext.length) + ext
    }

    /** Makes (or fetches) the file; throws with the reason. */
    suspend fun make(rt: NativeRuntime, a: JsonObject, ctx: BindCtx, measurer: (Density) -> TextMeasurer): Made {
        val from = a.o("from") ?: throw IllegalStateException(NativeWords.NOTHING_TO_DOWNLOAD)
        // The name shown is the widget's (as the web's); the file written takes the spec's safe name.
        val name = fileName(nameOf(a, ctx))
        fun made(text: String, mime: String): Made {
            val b = text.toByteArray(Charsets.UTF_8)
            if (b.size > MAX_MADE) throw IllegalStateException(TOO_LARGE)
            return Made(name, mime, b)
        }
        return when {
            from["url"] != null -> {
                val url = NativeBind.evalText(from["url"], ctx)
                if (!NativeActions.isWebLink(url)) throw IllegalStateException(NativeWords.ONLY_WEB_LINKS)
                Made(name, mimeOf(name), url = url)
            }
            from["table"] != null -> {
                val t = rt.tables[from.s("table")]?.invoke() ?: throw IllegalStateException(NativeWords.noTable(from.s("table").orEmpty()))
                if (from.s("as") == "json") made(t.json(), "application/json") else made(t.csv(), "text/csv")
            }
            from["chart"] != null -> {
                val id = from.s("chart")
                val m = rt.charts[id]?.invoke() ?: throw IllegalStateException(NativeWords.noChart(id.orEmpty()))
                val (w, h) = rt.chartSizes[id] ?: (480f to 200f)
                if (from.s("as") == "svg") made(ChartSvg.svg(m, ctx, w, h), "image/svg+xml")
                else Made(name, "image/png", withContext(Dispatchers.Default) { chartPng(m, ctx, w, h, measurer) })
            }
            from["data"] != null -> {
                // As the web's: data not there yet is written as null.
                val v = NativeBind.readPath(from.s("data"), ctx) ?: kotlinx.serialization.json.JsonNull
                made(PRETTY.encodeToString(JsonElement.serializer(), v), "application/json")
            }
            else -> {
                // A widget file is not fetched here: it streams to its place when saved or shared (at most 200 MB).
                val path = routePath(from, ctx) ?: throw IllegalStateException(NativeWords.NOTHING_SAVED_YET)
                Made(name, mimeOf(name), path = path)
            }
        }
    }

    /** A chart as drawn, at twice its size on --bg1. */
    fun chartPng(m: ChartModel, ctx: BindCtx, wDp: Float, hDp: Float, measurer: (Density) -> TextMeasurer): ByteArray {
        val d = Density(2f, 1f)
        val w = (wDp * 2).toInt().coerceIn(2, 4096); val h = (hDp * 2).toInt().coerceIn(2, 4096)
        val bmp = ImageBitmap(w, h)
        val tm = measurer(d)
        val plan = ChartDraw.plan(m, ctx, tm, DsColors.Bg1)
        CanvasDrawScope().draw(d, LayoutDirection.Ltr, androidx.compose.ui.graphics.Canvas(bmp), Size(w.toFloat(), h.toFloat())) {
            drawRect(DsColors.Bg1)
            if (m.horizontal && m.kind == "bar") {
                // Horizontal bars as on screen: the label, the bar on --bg3, the value.
                val row = DsWidgetDimens.HBarRow.toPx()
                val top = m.series.flatMap { it.values.filterNotNull() }.maxOrNull()?.takeIf { it > 0 } ?: 1.0
                for (i in 0 until m.count) {
                    val y = i * row
                    val l = tm.measure(m.labels[i], DsWidgetType.MetricLabel)
                    drawText(l, topLeft = Offset(0f, y + (row - l.size.height) / 2))
                    val left = 108f * 2; val right = size.width - 64f * 2
                    val bh = DsWidgetDimens.HBarH.toPx()
                    drawRoundRect(DsColors.Bg3, Offset(left, y + (row - bh) / 2), Size(right - left, bh), CornerRadius(DsWidgetDimens.BarR.toPx()))
                    var x = left
                    for (s in m.series) {
                        val bw = ((s.values.getOrNull(i) ?: 0.0) / top * (right - left)).toFloat()
                        if (bw > 0) drawRoundRect(s.color, Offset(x, y + (row - bh) / 2), Size(bw, bh), CornerRadius(DsWidgetDimens.BarR.toPx()))
                        if (m.stacked) x += bw
                    }
                    val v = tm.measure(NativeBind.format(m.series.firstOrNull()?.values?.getOrNull(i)?.let { JsonPrimitive(it) }, m.format, ctx), DsWidgetType.Mono12.copy(color = DsColors.T1))
                    drawText(v, topLeft = Offset(size.width - v.size.width, y + (row - v.size.height) / 2))
                }
            } else plan.draw(this)
        }
        val out = ByteArrayOutputStream()
        bmp.asAndroidBitmap().compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
        if (out.size() > MAX_MADE) throw IllegalStateException(TOO_LARGE)
        return out.toByteArray()
    }

    /** A copy in the app's cache (cru/, the FileProvider's folder) for Share, a folder each so two never clash. */
    suspend fun cacheCopy(context: Context, rt: NativeRuntime, f: Made): Uri {
        // Earlier shares' folders go once they are an hour old (an app that reads a shared file late, a mail draft,
        // still has it; F238).
        val root = File(context.cacheDir, "cru")
        dropOldShares(root, System.currentTimeMillis())
        val dir = File(root, "w" + System.nanoTime()).apply { mkdirs() }
        val file = File(dir, f.name)
        try { file.outputStream().use { writeTo(rt, f, it) } } catch (e: Throwable) { dir.deleteRecursively(); throw e }
        return FileProvider.getUriForFile(context, context.packageName + ".crufiles", file)
    }

    const val SHARE_KEEP_MS = 60L * 60 * 1000

    /** Deletes the share folders (w…) in [root] last changed over an hour before [now]; newer ones stay. */
    fun dropOldShares(root: File, now: Long) {
        root.listFiles()?.filter { it.isDirectory && it.name.startsWith("w") && now - it.lastModified() > SHARE_KEEP_MS }?.forEach { it.deleteRecursively() }
    }

    /** Writes the made file into [out]: its bytes, or a widget file streamed (refused past 200 MB). */
    suspend fun writeTo(rt: NativeRuntime, f: Made, out: java.io.OutputStream) {
        val path = f.path
        if (path == null) { out.write(f.bytes ?: ByteArray(0)); return }
        rt.host.fetchTo(path, Capped(out, MAX))
    }

    /** An output that refuses more than [cap] bytes, with the download's reason. */
    private class Capped(private val out: java.io.OutputStream, private val cap: Long) : java.io.OutputStream() {
        private var n = 0L
        private fun add(k: Int) { n += k; if (n > cap) throw IllegalStateException(NativeWords.tooLarge(cap / (1024 * 1024))) }
        override fun write(b: Int) { add(1); out.write(b) }
        override fun write(b: ByteArray, off: Int, len: Int) { add(len); out.write(b, off, len) }
        override fun flush() = out.flush()
        override fun close() = out.close()
    }
}

/** The same chart as an SVG, built from the same model: grid, bars, lines, points or slices, in the tokens' colours. */
internal object ChartSvg {
    private fun hex(c: Color) = "#%06x".format(c.toArgb() and 0xffffff)
    private fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
    private fun r(v: Float) = "%.1f".format(java.util.Locale.ROOT, v)

    fun svg(m: ChartModel, ctx: BindCtx, w: Float, h: Float): String = buildString {
        append("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 ${r(w)} ${r(h)}\" width=\"${r(w)}\" height=\"${r(h)}\" font-family=\"Geist, sans-serif\">")
        append("<rect width=\"100%\" height=\"100%\" fill=\"${hex(DsColors.Bg1)}\"/>")
        if (m.kind == "pie") {
            val cx = w / 2; val cy = h / 2; val ro = minOf(w, h) / 2 - 2; val ri = ro * DsWidgetDimens.PieHole
            val sum = m.slices.sumOf { it.second }.takeIf { it > 0 } ?: 1.0
            var a0 = -Math.PI / 2
            for ((_, v, c) in m.slices) {
                val a1 = a0 + v / sum * Math.PI * 2
                val large = if (a1 - a0 > Math.PI) 1 else 0
                fun p(rad: Float, a: Double) = "${r(cx + rad * kotlin.math.cos(a).toFloat())} ${r(cy + rad * kotlin.math.sin(a).toFloat())}"
                append("<path d=\"M${p(ro, a0)} A${r(ro)} ${r(ro)} 0 $large 1 ${p(ro, a1)} L${p(ri, a1)} A${r(ri)} ${r(ri)} 0 $large 0 ${p(ri, a0)} Z\" fill=\"${hex(c)}\" stroke=\"${hex(DsColors.Bg1)}\" stroke-width=\"2\"/>")
                a0 = a1
            }
        } else {
            val left = DsWidgetDimens.AxisW.value; val bottom = DsWidgetDimens.AxisH.value
            val top = 8f; val right = w - 4f; val base = h - bottom
            val span = (m.yMax - m.yMin).takeIf { it > 0 } ?: 1.0
            fun y(v: Double) = (base - (v - m.yMin) / span * (base - top)).toFloat()
            for (t in m.ticks) {
                append("<line x1=\"${r(left)}\" x2=\"${r(right)}\" y1=\"${r(y(t))}\" y2=\"${r(y(t))}\" stroke=\"${hex(if (t == m.yMin) DsColors.Line2 else DsColors.Line)}\"/>")
                append("<text x=\"${r(left - 6)}\" y=\"${r(y(t) + 4)}\" font-size=\"11\" text-anchor=\"end\" fill=\"${hex(DsColors.T3)}\">${esc(NativeBind.format(JsonPrimitive(t), m.format.ifEmpty { "compact" }, ctx))}</text>")
            }
            val n = maxOf(1, m.count)
            val band = (right - left) / n
            fun x(i: Int) = if (m.kind == "bar") left + band * (i + .5f) else if (n <= 1) left + (right - left) / 2 else left + i / (n - 1f) * (right - left)
            for (i in 0 until m.count) append("<text x=\"${r(x(i))}\" y=\"${r(h - 4)}\" font-size=\"11\" text-anchor=\"middle\" fill=\"${hex(DsColors.T3)}\">${esc(m.labels[i])}</text>")
            when (m.kind) {
                "bar" -> {
                    val groups = if (m.stacked) 1 else m.series.size
                    val thick = minOf(DsWidgetDimens.BarMax.value, band * .7f / maxOf(1, groups))
                    for (i in 0 until m.count) {
                        var acc = 0.0
                        m.series.forEachIndexed { si, s ->
                            val v = s.values.getOrNull(i) ?: return@forEachIndexed
                            val x0 = if (m.stacked) x(i) - thick / 2 else x(i) - thick * groups / 2 + thick * si
                            val y0 = y(if (m.stacked) acc + v else v); val y1 = y(if (m.stacked) acc else maxOf(m.yMin, 0.0))
                            append("<rect x=\"${r(x0)}\" y=\"${r(minOf(y0, y1))}\" width=\"${r(thick - 1)}\" height=\"${r(kotlin.math.abs(y1 - y0))}\" fill=\"${hex(s.color)}\"/>")
                            if (m.stacked) acc += v
                        }
                    }
                }
                "scatter" -> for (s in m.series) s.values.forEachIndexed { i, v -> if (v != null) append("<circle cx=\"${r(x(i))}\" cy=\"${r(y(v))}\" r=\"3\" fill=\"${hex(s.color)}\"/>") }
                else -> for (s in m.series) {
                    val pts = s.values.mapIndexedNotNull { i, v -> v?.let { "${r(x(i))},${r(y(it))}" } }
                    if (pts.size >= 2) append("<polyline points=\"${pts.joinToString(" ")}\" fill=\"none\" stroke=\"${hex(s.color)}\" stroke-width=\"2\" stroke-linejoin=\"round\"/>")
                }
            }
        }
        append("</svg>")
    }
}

/** What the press does with the made file: save it (the system's save dialog, or Downloads for a web address) or share it. */
@Composable
internal fun NativeDownloads(rt: NativeRuntime) {
    val context = LocalContext.current
    val fonts = LocalFontFamilyResolver.current
    val measurer: (Density) -> TextMeasurer = remember(fonts) { { d -> TextMeasurer(fonts, d, LayoutDirection.Ltr) } }
    // One save dialog at a time, each request with its own answer: a second download waits for the first's place.
    val pending = remember { java.util.concurrent.atomic.AtomicReference<CompletableDeferred<Uri?>?>(null) }
    val dialog = remember { kotlinx.coroutines.sync.Mutex() }
    // A launcher needs an activity's result registry: a picture or a preview has none, and its downloads say so.
    val saver = if (LocalActivityResultRegistryOwner.current != null && !LocalInspectionMode.current)
        rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
            pending.getAndSet(null)?.complete(if (res.resultCode == Activity.RESULT_OK) res.data?.data else null)
        } else null
    rt.download = { a, ctx, share ->
        val name = NativeDownload.nameOf(a, ctx)
        try {
            val f = NativeDownload.make(rt, a, ctx, measurer)
            when {
                f.url != null -> {
                    if (share) {
                        context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, f.url), "Share").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } else {
                        val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                        dm.enqueue(DownloadManager.Request(Uri.parse(f.url)).setTitle(f.name).setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED).setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, f.name))
                        rt.host.toast("Saved to Downloads")
                    }
                    null
                }
                share -> {
                    val uri = withContext(Dispatchers.IO) { NativeDownload.cacheCopy(context, rt, f) }
                    val send = Intent(Intent.ACTION_SEND).setType(f.mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    send.clipData = ClipData.newRawUri(f.name, uri)
                    context.startActivity(Intent.createChooser(send, "Share ${f.name}").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    null
                }
                else -> {
                    val launcher = saver ?: throw IllegalStateException("saving is not available here")
                    val uri = dialog.withLock {
                        val wait = CompletableDeferred<Uri?>()
                        pending.set(wait)
                        try {
                            launcher.launch(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(f.mime).putExtra(Intent.EXTRA_TITLE, f.name))
                            wait.await()
                        } finally { pending.compareAndSet(wait, null) }
                    }
                    // The person picked the place: the file streams there, nothing more to say. Cancelled: nothing happened.
                    // A fetch that fails there takes away the empty or part file the dialog made (F237).
                    if (uri != null) withContext(Dispatchers.IO) {
                        try {
                            context.contentResolver.openOutputStream(uri)?.use { NativeDownload.writeTo(rt, f, it) } ?: throw IllegalStateException("the place chosen cannot be written")
                        } catch (e: Throwable) {
                            runCatching { android.provider.DocumentsContract.deleteDocument(context.contentResolver, uri) }
                            throw e
                        }
                    }
                    null
                }
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Throwable) {
            NativeWords.downloadFailed(name, NativeWords.why(e, NativeWords.UNREACHABLE))
        }
    }
}

/** A download as a button: small default, the download icon; pressed, a small menu: Save…, Share. Busy NativeWords.PREPARING. */
@Composable
internal fun NDownloadButton(a: JsonObject, ctx: BindCtx, label: String, icon: String, variant: DsButtonVariant, small: Boolean, disabled: Boolean, block: Boolean, modifier: Modifier = Modifier) {
    val rt = rt()
    var open by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<String?>(null) }
    var share by remember { mutableStateOf(false) }
    val go: (Boolean) -> Unit = { s -> open = false; share = s; failed = null; rt.launch { busy = true; try { failed = rt.download(a, ctx, s) } finally { busy = false } } }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        Box {
            DsButton(if (busy) NativeWords.PREPARING else label, { open = true }, if (block) Modifier.fillMaxWidth() else Modifier, variant = variant, small = small, icon = icon, busy = busy, enabled = !disabled)
            DsMenu(open, { open = false }) {
                DsMenuItem("Save…", { go(false) }, icon = "download")
                DsMenuItem("Share", { go(true) }, icon = "share")
            }
        }
        failed?.let { DsAlertLine(DsAlertTone.Bad, it, actionLabel = NativeWords.RETRY, onAction = { go(share) }) }
    }
}

@Composable
internal fun NDownload(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val label = boundText(c["label"], ctx)
    val a = JsonObject(mapOf("kind" to JsonPrimitive("download")) + listOfNotNull(c["from"]?.let { "from" to it }, c["name"]?.let { "name" to it }))
    if (c.s("style") != "row") { NDownloadButton(a, ctx, label, "download", DsButtonVariant.Default, true, false, false, modifier); return }
    val rt = rt()
    val from = c.o("from")
    val name = bound(c, ctx) { NativeDownload.nameOf(a, ctx) }
    val known = bound(c, ctx) { NativeDownload.knownSize(from, ctx) }
    val route = bound(c, ctx) { if (from?.get("path") != null) NativeDownload.routePath(from, ctx) else null }
    val still = LocalInspectionMode.current
    // A file route's size comes from a HEAD request when shown; none when it cannot be told, as for a made file.
    val asked by produceState<String?>(null, route, rt.host) {
        value = if (route == null || still) null else runCatching { rt.host.size(route) }.getOrNull()?.let { WidgetFormat.format(JsonPrimitive(it), "bytes", 0L, ctx.zone, "–") }
    }
    val size = known?.let { WidgetFormat.format(JsonPrimitive(it), "bytes", 0L, ctx.zone, "–") } ?: asked
    var open by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<String?>(null) }
    var share by remember { mutableStateOf(false) }
    val go: (Boolean) -> Unit = { s -> open = false; share = s; failed = null; rt.launch { busy = true; try { failed = rt.download(a, ctx, s) } finally { busy = false } } }
    val src = remember { MutableInteractionSource() }
    Column(modifier.fillMaxWidth()) {
        Box {
            Row(
                Modifier.fillMaxWidth().heightIn(min = if (LocalNativePhone.current) DsDimens.Touch else DsWidgetDimens.RowTwoLines)
                    .clickable(src, null, enabled = !busy, role = Role.Button, onClickLabel = "Download $name") { open = true },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
            ) {
                DsIcon(if (from?.get("url") != null) "globe" else "file", size = DsDimens.FieldIcon, tint = DsColors.T3)
                // The label (else the file's name), then "orders.csv · 48 KB": the name left out when it is the label, the
                // line when nothing is left; never "download" or "size unknown".
                val title = label.ifEmpty { name }
                val second = listOfNotNull(name.takeIf { it != title && it != "download" }, size).joinToString(" · ")
                Column(Modifier.weight(1f)) {
                    Text(title, style = DsWidgetType.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (second.isNotEmpty()) Text(second, style = DsWidgetType.Mono12, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (busy) DsSpinner(Modifier.size(DsDimens.FieldIcon)) else DsIcon("download", size = DsDimens.FieldIcon, tint = DsColors.T2)
            }
            DsMenu(open, { open = false }, alignEnd = true) {
                DsMenuItem("Save…", { go(false) }, icon = "download")
                DsMenuItem("Share", { go(true) }, icon = "share")
            }
        }
        failed?.let { DsAlertLine(DsAlertTone.Bad, it, actionLabel = NativeWords.RETRY, onAction = { go(share) }) }
    }
}
