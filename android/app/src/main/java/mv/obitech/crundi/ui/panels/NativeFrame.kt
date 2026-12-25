package mv.obitech.crundi.ui.panels

import android.content.Context
import android.media.MediaPlayer
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.model.NativeFile
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.api.model.WidgetData
import mv.obitech.crundi.api.model.WidgetDoc
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.widgets.native.NativeChipFace
import mv.obitech.crundi.ui.widgets.native.NativeContext
import mv.obitech.crundi.ui.widgets.native.NativeHost
import mv.obitech.crundi.ui.widgets.native.NativeResult
import mv.obitech.crundi.ui.widgets.native.NativeWords
import mv.obitech.crundi.ui.widgets.native.NativeRuntime
import mv.obitech.crundi.ui.widgets.native.NativeWidget
import mv.obitech.crundi.ui.widgets.native.rememberNativeRuntime
import java.io.File

/*
 * The host of a native widget (build spec 6, 4.12 and 6b's last round): PanelFrame draws a widget whose doc says
 * kind "native" with ui/widgets/native's renderer, in the same frame and with no WebView, and feeds it as the web's
 * createView feeds CrundiNative: the sources' values and the store from GET /api/widgets/data, then each `data` and
 * `store` event; its calls go to POST /api/widgets/call, its files up by POST /api/widgets/upload and down by
 * GET /api/widgets/file. Only with the server's "widgets-native": an older server never sends a native doc, and its
 * frames stay exactly as they were.
 */

/** The capability of a server that serves native widgets (src/client-version.js NATIVE_CAPABILITY). */
const val NATIVE_CAPABILITY = "widgets-native"

/**
 * Whether a frame draws [doc] itself: a server with widgets-native and a doc of kind "native". Anything else (an
 * older server, "complex", a kind this app does not know) is the doc's HTML in the WebView, which for a native
 * widget is the server's page saying it needs a newer Crundi.
 */
fun drawsNative(capabilities: Set<String>, doc: WidgetDoc): Boolean = NATIVE_CAPABILITY in capabilities && doc.kind == "native" && doc.native.isNative

/** A native widget's root inside its frame (widgets.css .wf-card > .wf-body > .wv-root; the kit's body): 0 12 12 in a card, 12 in a pane or the tab. */
fun nativePadding(frame: String): PaddingValues = when (frame) {
    "dock", "inline", "chip" -> PaddingValues(start = DsDimens.S3, end = DsDimens.S3, bottom = DsDimens.S3)
    else -> PaddingValues(DsDimens.S3)
}

/**
 * The last doc and values of each native widget drawn, by project, id and build: a frame drawn again (a card
 * scrolled back, a tab come back to) shows the widget at once while it asks again. Pictures seed it (they have no
 * server). At most [MAX] widgets.
 */
object NativeDocCache {
    class Entry(val doc: WidgetDoc, val data: WidgetData)
    private const val MAX = 32
    private val entries = object : LinkedHashMap<String, Entry>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Entry>?) = size > MAX
    }
    private fun key(project: String, id: String, chip: Boolean) = panelKey(project) + "/" + id + if (chip) "#chip" else ""
    @Synchronized fun get(project: String, id: String, chip: Boolean = false): Entry? = entries[key(project, id, chip)]
    @Synchronized fun put(project: String, id: String, doc: WidgetDoc, data: WidgetData = WidgetData(), chip: Boolean = false) {
        entries[key(project, id, chip)] = Entry(doc, data)
        if (!chip) entries[key(project, id, true)]?.let { entries[key(project, id, true)] = Entry(it.doc, data) }
    }
    @Synchronized fun data(project: String, id: String, data: WidgetData) {
        for (chip in listOf(false, true)) entries[key(project, id, chip)]?.let { e ->
            entries[key(project, id, chip)] = Entry(e.doc, WidgetData(e.data.data + data.data, data.store ?: e.data.store))
        }
    }
    @Synchronized fun clear() = entries.clear()
}

/**
 * The sounds a person muted, by widget, on this device ("Mute sounds" in a native widget's "…"; build spec 6,
 * 4.5's sound rules): kept in the app's preferences, one key per widget, and read as state so the menus' ticks follow.
 */
object WidgetMutes {
    private const val PREFS = "widget-mutes"
    private val state = mutableStateMapOf<String, Boolean>()
    private fun key(scope: String, id: String) = panelKey(scope) + "/" + id
    /** Read as state (a change since the app started) over the preferences (kept in memory by Android): no write while drawing. */
    fun muted(ctx: Context?, scope: String, id: String): Boolean {
        val k = key(scope, id)
        return state[k] ?: ctx?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.getBoolean(k, false) ?: false
    }
    fun set(ctx: Context?, scope: String, id: String, on: Boolean) {
        val k = key(scope, id)
        state[k] = on
        ctx?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.putBoolean(k, on)?.apply()
    }
}

/** What a native widget's runtime is fed: each source's value and error, and the store when the answer has it. */
object NativeFeed {
    fun apply(rt: NativeRuntime, d: WidgetData) {
        for ((name, v) in d.data) rt.data(name, v.value, v.error.ifEmpty { null }, v.rev)
        d.store?.let { rt.storeAll(it) }
    }

    /** First all values and the store, then each change the server says (`data`: that source; `store`: the store). */
    suspend fun run(rt: NativeRuntime, api: CrundiClient, project: String, id: String) {
        runCatching { api.widgets.data(project, id) }.getOrNull()?.let { apply(rt, it); NativeDocCache.data(project, id, it) }
        rt.primed()
        api.events.changes("widget").collect { ev ->
            val p = ev.project ?: return@collect
            if (p != "_global" && p != panelKey(project)) return@collect
            if (ev.id != id) return@collect
            when (ev.data.str("kind")) {
                "data" -> runCatching { api.widgets.data(project, id, ev.data.str("source")) }.getOrNull()?.let { d ->
                    // A source's answer carries the store too; the store has its own event.
                    val values = WidgetData(d.data)
                    apply(rt, values); NativeDocCache.data(project, id, values)
                }
                "store" -> runCatching { api.widgets.store(project, id) }.getOrNull()?.let { s -> rt.storeAll(s); NativeDocCache.data(project, id, WidgetData(store = s)) }
            }
        }
    }
}

/**
 * A native widget's calls (the renderer's NativeHost) over WidgetsApi, as the WebView frame's: the same 40 calls in
 * 10 s, http(s) links only, a toast for a widget's words; speech in Crundi's voice when the server has it set up
 * ([voice], the doc's), else the renderer hands it to the device's.
 */
class PanelNativeHost(
    private val api: CrundiClient?,
    private val project: String,
    private val id: String,
    /** The widget's own scope (a global widget's "_global"), for its mute. */
    private val scope: String,
    private val ctx: Context?,
    private val voice: Boolean,
    private val openExternal: (String) -> Unit,
) : NativeHost {
    private val limiter = CallLimiter()
    private var player: MediaPlayer? = null

    override suspend fun call(op: String, args: JsonObject): NativeResult {
        val a = api ?: return NativeResult(false, "the server cannot be reached")
        if (!limiter.allow(System.currentTimeMillis())) return NativeResult(false, "Too many requests; slow down.")
        return try {
            val r = a.widgets.call(project, id, op, args)
            NativeResult(true, value = r["value"] ?: r)
        } catch (e: ApiException) {
            NativeResult(false, NativeWords.why(e))
        }
    }

    override suspend fun upload(name: String, mime: String, bytes: ByteArray, progress: (Float) -> Unit): NativeFile =
        (api ?: throw IllegalStateException("the server cannot be reached")).widgets.upload(project, id, name, mime, bytes, progress)

    override suspend fun fetch(path: String): ByteArray = (api ?: throw IllegalStateException("the server cannot be reached")).widgets.file(project, id, path)

    override suspend fun fetchTo(path: String, sink: java.io.OutputStream) = (api ?: throw IllegalStateException("the server cannot be reached")).widgets.fileTo(project, id, path, sink)

    override suspend fun size(path: String): Long? = api?.widgets?.fileSize(project, id, path)

    override suspend fun storeNow(): JsonObject? = api?.let { a -> runCatching { a.widgets.store(project, id) }.getOrNull() }

    override fun openLink(url: String) { if (safeLink(url)) openExternal(url) }

    override fun toast(text: String) {
        val c = ctx ?: return
        if (text.isNotBlank()) android.widget.Toast.makeText(c.applicationContext, text.take(200), android.widget.Toast.LENGTH_SHORT).show()
    }

    override suspend fun speak(text: String): Boolean {
        val a = api ?: return false
        val c = ctx ?: return false
        if (!voice || text.isBlank()) return false
        var f: File? = null
        return try {
            val mp3 = a.voice.speak(text)
            val file = withContext(Dispatchers.IO) { File.createTempFile("widget-speak", ".mp3", c.cacheDir).apply { writeBytes(mp3) } }
            f = file
            withContext(Dispatchers.Main) {
                stopSpeech()
                val mp = MediaPlayer()
                player = mp
                speechFile = file
                mp.setDataSource(file.path)
                mp.setOnPreparedListener { it.start() }
                mp.setOnCompletionListener { if (player === it) stopSpeech() else { runCatching { it.release() }; file.delete() } }
                mp.setOnErrorListener { p, _, _ -> if (player === p) stopSpeech() else { runCatching { p.release() }; file.delete() }; true }
                mp.prepareAsync()
            }
            true
        } catch (e: Exception) {
            // Its file goes however it ends: cut off, failed to prepare, or cancelled (F240).
            f?.let { if (speechFile !== it) it.delete() }
            if (e is kotlinx.coroutines.CancellationException) throw e
            false
        }
    }

    /** The file the speech playing now reads, deleted when it stops. */
    private var speechFile: File? = null

    override val muted: Boolean get() = WidgetMutes.muted(ctx, scope, id)

    private fun stopSpeech() {
        player?.let { runCatching { it.stop() }; runCatching { it.release() } }
        player = null
        speechFile?.delete()
        speechFile = null
    }

    /** The frame left: nothing keeps speaking. */
    fun release() = stopSpeech()
}

/** The frame name the renderer is told (4.11's context): the popover's body is a chip's. */
internal fun nativeFrameName(frame: String): String = if (frame == "chipbar") "chip" else frame

/**
 * A native widget in its frame: [alerts] first (its approval, a failed load), then the widget, which grows with
 * its content up to [maxHeight] in an auto-height frame (a dock, an inline card) and scrolls in its own body, or
 * fills a pane or the tab and scrolls there. A chip face ([chip] in the top bar's "chipbar") is the widget's
 * chip.view on one line, its width said by [onWidth] in dp. [seed] is what was drawn last (or a picture's data).
 */
@Composable
internal fun NativeFrame(
    api: CrundiClient?,
    project: String,
    id: String,
    frame: String,
    doc: WidgetDoc,
    modifier: Modifier,
    chip: Boolean,
    autoHeight: Boolean,
    maxHeight: Dp,
    onWidth: (Int) -> Unit = {},
    seed: WidgetData? = null,
    alerts: @Composable ColumnScope.() -> Unit = {},
) {
    val ctx = LocalContext.current
    val density = LocalDensity.current
    val phone = dsPhone()
    val face = chip && frame == "chipbar"
    // A face with nothing to show: the labelled chip (width 0), no runtime, no feed.
    if (face && doc.native.chipView.isNullOrEmpty()) { LaunchedEffect(Unit) { onWidth(0) }; Box(modifier); return }
    // One runtime per widget (F139): a slot that turns to another widget with an equal doc starts afresh.
    val rt = rememberNativeRuntime(doc.native, NativeContext(frame = nativeFrameName(frame), phone = phone, face = face), widget = panelKey(project) + "/" + id)
    // What was drawn last, at once, before the server answers (and all a picture has).
    remember(rt) { seed?.let { NativeFeed.apply(rt, it) }; true }
    val opener = LocalHost.current
    val host = remember(api, project, id, doc.voice) {
        PanelNativeHost(api, project, id, doc.widget?.let { muteScope(it, project) } ?: project, ctx, doc.voice) { url -> opener.openExternal(url) }
    }
    DisposableEffect(host) { onDispose { host.release() } }
    if (api != null && !LocalInspectionMode.current) {
        LaunchedEffect(rt) { NativeFeed.run(rt, api, project, id) }
        // Keep its sources running while it is on screen, as the web's keep-alive (no drawing).
        LaunchedEffect(rt) { while (true) { runCatching { api.widgets.watch(project, listOf(id)) }; delay(25_000) } }
    }
    if (face) {
        // As the web's face: it says its own width (at most 238), measured free of the slot's width so far, and
        // the slot shows it clipped to its bounds.
        Box(modifier.clipToBounds()) {
            NativeChipFace(
                rt, host,
                Modifier.wrapContentWidth(Alignment.Start, unbounded = true).onSizeChanged { with(density) { onWidth(it.width.toDp().value.toInt()) } },
                maxWidth = DsDimens.ChipFaceMaxW,
            )
        }
        return
    }
    Column(modifier) {
        alerts()
        val scroll = rememberScrollState()
        val body = if (autoHeight) Modifier.fillMaxWidth().heightIn(max = maxHeight) else Modifier.fillMaxSize()
        Box(body.verticalScroll(scroll).padding(nativePadding(frame))) { NativeWidget(rt, host) }
    }
}

/** "Mute sounds" (4.5): a native widget's sounds and speech off on this device. */
const val MUTE_TITLE = "Mute sounds"

/** The scope a widget's mute is kept under: its own project ("_global" for a global one), else the shown one. */
internal fun muteScope(w: Widget, shown: String): String = w.project.ifEmpty { shown }

/** "Mute sounds" in a native widget's "…" menu (every frame: dock, inline, pane, the chip's popover, the tab), ticked when muted. */
@Composable
fun ColumnScope.WidgetMuteMenuItem(w: Widget, shown: String) {
    if (!w.isNative) return
    val ctx = LocalContext.current
    val scope = muteScope(w, shown)
    val on = WidgetMutes.muted(ctx, scope, w.id)
    DsMenuItem(MUTE_TITLE, { WidgetMutes.set(ctx, scope, w.id, !on) }, checked = on, tick = false, icon = "volume-x")
}

/** The same row in the phone's sheet. */
@Composable
fun ColumnScope.WidgetMuteSheetRow(w: Widget, shown: String) {
    if (!w.isNative) return
    val ctx = LocalContext.current
    val scope = muteScope(w, shown)
    val on = WidgetMutes.muted(ctx, scope, w.id)
    DsSheetRow("volume-x", MUTE_TITLE, { WidgetMutes.set(ctx, scope, w.id, !on) }, checked = on)
}
