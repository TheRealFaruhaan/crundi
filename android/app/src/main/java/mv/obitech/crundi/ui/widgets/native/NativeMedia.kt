package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsWidgetDimens
import mv.obitech.crundi.ui.ds.DsWidgetType
import android.media.MediaPlayer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Stable
import androidx.lifecycle.LifecycleEventObserver
import androidx.compose.ui.viewinterop.AndroidView
import android.widget.VideoView
import android.widget.FrameLayout
import android.view.Gravity
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.widthIn
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/** Where a widget's file is (4.6 `src`): a path as written, a template, or a path to a value naming one (a capture's ref). */
internal object NativeMedia {
    private val ROOTED = Regex("^(store|state|row)(\\.|\\[|$)")

    /** The file route's path for [src], or null when it names nothing. An https address is not a file. */
    fun filePath(src: String, ctx: BindCtx): String? {
        val s = if (src.contains("{{")) NativeBind.renderTemplate(src, ctx) else src
        if (s.isEmpty() || s == "–") return null
        if (s.startsWith("https://") || s.startsWith("http://")) return null
        if (ROOTED.containsMatchIn(s)) return refOf(NativeBind.readPath(s, ctx))
        return s
    }

    /** A value naming a file: a string, or a capture { ref, … } (the first of a list). */
    fun refOf(v: JsonElement?): String? = when (v) {
        is JsonPrimitive -> v.content.takeIf { v.isString && it.isNotEmpty() }
        is JsonObject -> v.s("ref") ?: v.s("path")
        is kotlinx.serialization.json.JsonArray -> v.firstOrNull()?.let { refOf(it) }
        else -> null
    }

    /** A web address [src] names (audio only), else null. */
    fun webAddress(src: String, ctx: BindCtx): String? {
        val s = if (src.contains("{{")) NativeBind.renderTemplate(src, ctx) else src
        return s.takeIf { it.startsWith("https://") }
    }

    fun ratio(r: String?): Float? {
        val (a, b) = r?.split(':')?.mapNotNull { it.toFloatOrNull() }?.takeIf { it.size == 2 && it[0] > 0 && it[1] > 0 } ?: return null
        return a / b
    }
}

// ─── image ───

@Composable
internal fun NImage(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val src = c.s("src").orEmpty()
    val path = bound(src, ctx) { NativeMedia.filePath(src, ctx) }
    val alt = boundText(c["alt"], ctx)
    val still = LocalInspectionMode.current
    // Decoded no larger than it can be drawn: 960 wide at this screen's density, at most 2048 px (F240).
    val maxPx = (960 * androidx.compose.ui.platform.LocalDensity.current.density).toInt().coerceAtMost(2048)
    val pic by produceState<ImageBitmap?>(null, path, rt.host) {
        value = null
        if (path == null || still) return@produceState
        value = runCatching { Capture.decode(rt.host.fetch(path), maxPx) }.getOrNull()
    }
    val ratio = NativeMedia.ratio(c.s("ratio"))
    val h = c.n("height")?.coerceIn(24.0, 960.0)
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(DsWidgetDimens.ImageR)
    val box = modifier.fillMaxWidth()
        .then(when { h != null -> Modifier.height(h.dp); ratio != null -> Modifier.aspectRatio(ratio); pic != null -> Modifier.aspectRatio(pic!!.width.toFloat() / pic!!.height.coerceAtLeast(1)); else -> Modifier.aspectRatio(4f / 3f) })
        .clip(shape)
        .semantics { contentDescription = alt }
    val p = pic
    if (p != null) Image(p, alt, box, contentScale = if (c.s("fit") == "cover") ContentScale.Crop else ContentScale.Fit)
    else Box(box.background(DsColors.Bg2, shape), contentAlignment = Alignment.Center) {
        // Not there (yet): its alt text in the picture's place, never a broken-image mark.
        Row(Modifier.padding(DsDimens.S3), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsIcon("image", size = DsWidgetDimens.EmptyIcon, tint = DsColors.T3)
            Text(alt, style = DsWidgetType.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

// ─── audio ───

/** "0:42" for [ms]. */
internal fun clockOf(ms: Long): String { val s = (ms / 1000).coerceAtLeast(0); return "%d:%02d".format(s / 60, s % 60) }

@Composable
internal fun NAudio(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val src = c.s("src").orEmpty()
    val path = bound(src, ctx) { NativeMedia.filePath(src, ctx) }
    val web = bound(src, ctx) { NativeMedia.webAddress(src, ctx) }
    val title = boundText(c["title"], ctx)
    NAudioPlayer(path, web, title, c.b("loop") == true, modifier)
}

/** The player itself (also a mic capture's clip row): [path] through the file route, or [web] an https address. */
@Composable
internal fun NAudioPlayer(path: String?, web: String?, title: String, loop: Boolean, modifier: Modifier = Modifier) {
    val rt = rt()
    val context = LocalContext.current
    var player by remember { mutableStateOf<MediaPlayer?>(null) }
    var playing by remember { mutableStateOf(false) }
    var pos by remember { mutableIntStateOf(0) }
    var length by remember { mutableIntStateOf(0) }
    var failed by remember { mutableStateOf<String?>(null) }
    var drag by remember { mutableFloatStateOf(-1f) }
    var tmp by remember { mutableStateOf<File?>(null) }
    // Stopping releases the player and deletes its copy of the file (deleteOnExit does nothing on Android).
    fun stop() { player?.let { runCatching { it.stop(); it.release() } }; player = null; playing = false; tmp?.delete(); tmp = null }
    // One sound a widget at a time: a sound action or another player stops this one.
    val stopper = remember { { stop() } }
    DisposableEffect(path, web) { onDispose { stop(); rt.sound.drop(stopper) } }
    fun claim() = rt.sound.claim(stopper)
    suspend fun start() {
        failed = null
        claim()
        val mp = MediaPlayer()
        runCatching {
            if (web != null) mp.setDataSource(web)
            else {
                val bytes = rt.host.fetch(path ?: error(NativeWords.NOTHING_SAVED_YET))
                tmp?.delete()
                val f = withContext(Dispatchers.IO) { File.createTempFile("waudio", null, context.cacheDir).apply { writeBytes(bytes) } }
                tmp = f
                mp.setDataSource(f.path)
            }
            mp.isLooping = loop
            mp.setOnPreparedListener { length = it.duration.coerceAtLeast(0); if (pos > 0) it.seekTo(pos); it.start(); playing = true }
            mp.setOnCompletionListener { playing = false; pos = 0 }
            mp.setOnErrorListener { _, _, _ -> failed = NativeWords.couldNotPlay(title, NativeWords.NOT_FETCHED); playing = false; true }
            mp.prepareAsync()
            player = mp
        }.onFailure { e -> runCatching { mp.release() }; failed = NativeWords.couldNotPlay(title, NativeWords.why(e, NativeWords.NOT_FETCHED)) }
    }
    // The bar and the time move only while it plays (4.13): this loop runs only then, and only while resumed.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    if (playing) LaunchedEffect(player) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) { player?.let { p -> runCatching { pos = p.currentPosition } }; delay(250) }
        }
    }
    val has = path != null || web != null
    androidx.compose.foundation.layout.Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        Row(Modifier.fillMaxWidth().heightIn(min = if (LocalNativePhone.current) DsDimens.Touch else DsWidgetDimens.AudioBtn), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsIconButton(if (playing) "pause" else "play", if (playing) NativeWords.PAUSE else NativeWords.PLAY, {
                if (playing) { player?.let { runCatching { pos = it.currentPosition; it.pause() } }; playing = false }
                else if (player != null && length > 0) { claim(); player?.start(); playing = true }
                else rt.launch { start() }
            }, row = true, enabled = has)
            // The title keeps its own width and gives way first; the bar takes the rest (at least 24); the time keeps its
            // own width at the row's end (the web's flex 0 1 auto / 1 1 0 / none, F227).
            val frac = if (drag >= 0) drag else if (length > 0) (pos.toFloat() / length).coerceIn(0f, 1f) else 0f
            androidx.compose.foundation.layout.BoxWithConstraints(Modifier.weight(1f)) {
            val titleMax = (maxWidth - DsWidgetDimens.AudioBarMin - DsDimens.S2).coerceAtLeast(0.dp)
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (title.isNotEmpty()) Text(title, style = DsWidgetType.Text, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(max = titleMax))
            Box(
                Modifier.weight(1f).height(if (LocalNativePhone.current) DsDimens.Touch else DsWidgetDimens.AudioBtn)
                    .focusable()
                    .semantics {
                        contentDescription = NativeWords.POSITION
                        progressBarRangeInfo = ProgressBarRangeInfo(frac, 0f..1f)
                        setProgress { t -> val p = player; if (p != null && length > 0) { pos = (t * length).toInt(); p.seekTo(pos) }; true }
                    }
                    .pointerInput(length) {
                        detectTapGestures { o -> val p = player; if (p != null && length > 0) { pos = ((o.x / size.width).coerceIn(0f, 1f) * length).toInt(); p.seekTo(pos) } }
                    }
                    .pointerInput("seek", length) {
                        detectHorizontalDragGestures(
                            onDragStart = { if (length > 0) drag = (it.x / size.width).coerceIn(0f, 1f) },
                            onDragEnd = { val p = player; if (p != null && drag >= 0) { pos = (drag * length).toInt(); p.seekTo(pos) }; drag = -1f },
                            onDragCancel = { drag = -1f },
                        ) { ch, _ -> if (length > 0) drag = (ch.position.x / size.width).coerceIn(0f, 1f) }
                    },
                contentAlignment = Alignment.CenterStart,
            ) {
                Canvas(Modifier.fillMaxWidth().height(DsWidgetDimens.Knob)) { nTrack(frac) }
            }
            }
            }
            Text(if (length > 0) "${clockOf(pos.toLong())} / ${clockOf(length.toLong())}" else "0:00", style = DsWidgetType.Mono12, maxLines = 1, softWrap = false)
        }
        failed?.let { DsAlertLine(DsAlertTone.Bad, it, actionLabel = NativeWords.RETRY, onAction = { stop(); rt.launch { start() } }) }
    }
}

/**
 * A kept recording's play button, in a mic capture's row in the icon's place (the web's captureCtl): the first press
 * fetches and plays, a press while playing pauses where it is, the end shows play again. Only the icon changes, on the
 * player's events: nothing moves or redraws while it plays or rests. [failed] is the failure line's words.
 */
@Stable
internal class RowSound(private val rt: NativeRuntime, private val cacheDir: File, private val ref: String?, private val name: String) {
    var playing by mutableStateOf(false); private set
    var failed by mutableStateOf<String?>(null); private set
    private var player: MediaPlayer? = null
    private var ready = false
    private var loading = false
    private var tmp: File? = null
    // Another sound of the widget pauses this one, as the web's playing(M, { stop: pause }).
    private val stopper: () -> Unit = { player?.let { p -> runCatching { if (p.isPlaying) p.pause() } }; playing = false }

    fun press() {
        if (playing) { stopper(); return }
        rt.sound.claim(stopper)
        playing = true
        val p = player
        if (p != null && ready) { runCatching { p.start() }.onFailure { fail(it.message) }; return }
        if (loading) return
        loading = true; failed = null
        rt.launch {
            val mp = MediaPlayer()
            runCatching {
                val bytes = rt.host.fetch(ref ?: error(NativeWords.NOTHING_SAVED_YET))
                val f = withContext(Dispatchers.IO) { File.createTempFile("wmic", null, cacheDir).apply { writeBytes(bytes) } }
                tmp = f
                mp.setDataSource(f.path)
                mp.setOnPreparedListener { ready = true; loading = false; if (playing) it.start() }
                mp.setOnCompletionListener { playing = false }
                mp.setOnErrorListener { _, _, _ -> fail(null); true }
                player = mp
                mp.prepareAsync()
            }.onFailure { e -> runCatching { mp.release() }; if (player === mp) player = null; loading = false; fail(NativeWords.why(e, NativeWords.NOT_FETCHED)) }
        }
    }

    private fun fail(reason: String?) {
        release()
        failed = NativeWords.couldNotPlay(name, reason ?: NativeWords.NOT_FETCHED)
    }

    fun release() {
        player?.let { runCatching { it.stop() }; runCatching { it.release() } }
        player = null; ready = false; loading = false; playing = false
        tmp?.delete(); tmp = null
        rt.sound.drop(stopper)
    }
}

@Composable
internal fun rememberRowSound(ref: String?, name: String): RowSound {
    val rt = rt()
    val dir = LocalContext.current.cacheDir
    val s = remember(ref, rt) { RowSound(rt, dir, ref, name) }
    DisposableEffect(s) { onDispose { s.release() } }
    return s
}

/** The play button of a [RowSound]: play, or pause while it plays. */
@Composable
internal fun NRowPlay(s: RowSound, enabled: Boolean = true) {
    DsIconButton(if (s.playing) "pause" else "play", if (s.playing) NativeWords.PAUSE else NativeWords.PLAY, { s.press() }, row = true, enabled = enabled)
}

/** The size a [vw]×[vh] video takes to cover a [w]×[h] stage (the web's object-fit: cover), centred and clipped by it. */
internal fun coverSize(w: Int, h: Int, vw: Int, vh: Int): Pair<Int, Int> {
    if (w <= 0 || h <= 0 || vw <= 0 || vh <= 0) return w to h
    val k = maxOf(w.toFloat() / vw, h.toFloat() / vh)
    return Math.round(vw * k) to Math.round(vh * k)
}

/**
 * A recorded clip played back in the camera's stage (the web's <video controls>): a VideoView covering the stage, with
 * our own play or pause and time in the stage's foot, through [controls]. The time moves only while it plays and the
 * screen is resumed; paused, nothing draws. It pauses when the app goes to the background and is let go when it leaves
 * the screen. In a picture, no player: the stage and the controls only.
 */
@Composable
internal fun NClipPlayback(path: String, seconds: Int, modifier: Modifier = Modifier, controls: @Composable (play: @Composable () -> Unit, time: @Composable () -> Unit) -> Unit) {
    val rt = rt()
    val still = LocalInspectionMode.current
    var playing by remember(path) { mutableStateOf(false) }
    var pos by remember(path) { mutableIntStateOf(0) }
    var length by remember(path) { mutableIntStateOf(0) }
    val view = remember(path) { arrayOfNulls<VideoView>(1) }
    val stopper = remember(path) { { view[0]?.let { v -> runCatching { pos = v.currentPosition; v.pause() } }; playing = false } }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(path, owner) {
        val obs = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_PAUSE && playing) stopper() }
        owner.lifecycle.addObserver(obs)
        onDispose { owner.lifecycle.removeObserver(obs); rt.sound.drop(stopper) }
    }
    if (playing) LaunchedEffect(path) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) { view[0]?.let { v -> runCatching { pos = v.currentPosition } }; delay(250) }
        }
    }
    Box(modifier) {
        if (!still) AndroidView(
            factory = { c ->
                val frame = FrameLayout(c)
                val v = VideoView(c)
                fun fit(vw: Int, vh: Int) {
                    val (w, h) = coverSize(frame.width, frame.height, vw, vh)
                    if (w > 0 && h > 0 && (v.layoutParams.width != w || v.layoutParams.height != h)) v.layoutParams = FrameLayout.LayoutParams(w, h, Gravity.CENTER)
                }
                var size = 0 to 0
                v.setOnPreparedListener { mp ->
                    length = mp.duration.coerceAtLeast(0); size = mp.videoWidth to mp.videoHeight
                    fit(size.first, size.second)
                    // The first frame (or where it was before the app went away) shows, still.
                    v.seekTo(if (pos > 0) pos else 1)
                    if (playing) v.start()
                }
                v.setOnCompletionListener { playing = false; pos = length; rt.sound.drop(stopper) }
                v.setOnErrorListener { _, _, _ -> playing = false; true }
                frame.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> fit(size.first, size.second) }
                frame.addView(v, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER))
                v.setVideoPath(path)
                view[0] = v
                frame
            },
            modifier = Modifier.fillMaxSize(),
            onRelease = { view[0]?.let { runCatching { it.stopPlayback() } }; view[0] = null },
        )
        controls(
            {
                DsIconButton(if (playing) "pause" else "play", if (playing) NativeWords.PAUSE else NativeWords.PLAY, {
                    val v = view[0]
                    if (playing) stopper()
                    else if (v != null) {
                        rt.sound.claim(stopper)
                        if (length > 0 && pos >= length) { pos = 0; v.seekTo(0) }
                        v.start(); playing = true
                    }
                }, row = true)
            },
            {
                val len = if (length > 0) length.toLong() else seconds * 1000L
                Text("${clockOf(pos.toLong())} / ${clockOf(len)}", style = DsWidgetType.Mono12.copy(color = DsColors.T1), maxLines = 1)
            },
        )
    }
}
