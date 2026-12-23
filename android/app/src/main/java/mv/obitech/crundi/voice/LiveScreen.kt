package mv.obitech.crundi.voice

import android.annotation.SuppressLint
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mv.obitech.crundi.api.FrameMessage
import mv.obitech.crundi.api.LiveScreen
import mv.obitech.crundi.api.ScreenBlock
import mv.obitech.crundi.api.ScreenFilter
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * Cru's live screen on the voice screen (capability "voice-screen"), as
 * crundi-voice.js draws it: the title with an X, and under it Cru's blocks
 * drawn here in Crundi's style, or its page, game or video in a sandboxed
 * frame. In the voice view it takes the field's place; in the chat view it
 * sits above the messages and folds away ([chat]).
 */
@Composable
fun LivePanel(
    screen: LiveScreen,
    volume: Float,
    command: GameCommand?,
    actions: LiveActions,
    chat: Boolean,
    modifier: Modifier = Modifier,
    /** The X: not while kid mode is on (it would take the child's screen away). */
    closable: Boolean = true,
    /** The server's address, as the video player's referrer (YouTube refuses to play without one). */
    referer: String = "",
    /** Cru's UI over the whole content area: no header (the top bar has the way back), a page edge to edge. */
    full: Boolean = false,
) {
    var folded by rememberSaveable { mutableStateOf(false) }
    val showBody = !(chat && folded)
    Column(modifier.padding(top = DsDimens.S2)) {
        if (!full) Row(Modifier.fillMaxWidth().padding(start = DsDimens.S05, bottom = DsDimens.S15), verticalAlignment = Alignment.CenterVertically) {
            DsIcon("panel", size = DsDimens.IconRow, tint = DsColors.T3)
            Text(
                screen.title.ifEmpty { "Cru's screen" },
                style = DsType.Label,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = DsDimens.S15),
            )
            if (chat) DsIconButton(if (folded) "chevron-down" else "chevron-up", if (folded) "Show the live screen" else "Fold the live screen", { folded = !folded })
            // Back to the full view (once the owner left it with Normal view); not for a video, not in kid mode.
            if (closable && screen.video == null && !screen.kid) DsIconButton("maximize", "Full view", actions.onFull)
            if (closable) DsIconButton("x", "Close the live screen", actions.onClose)
        }
        if (!showBody) return@Column
        val shape = DsDimens.ShapeCard
        val box = Modifier.fillMaxWidth().clip(shape).background(DsColors.Bg2).border(1.dp, DsColors.Line, shape)
        if (screen.framed) {
            Column((if (full) Modifier.fillMaxWidth() else box).then(if (chat) Modifier.height(BlockDimens.ScreenH) else Modifier.weight(1f, fill = true).heightIn(min = BlockDimens.GameMinH))) {
                // A page with blocks too: the blocks above the frame.
                if (screen.blocks.isNotEmpty() && screen.videoUrl == null) Column(
                    Modifier.fillMaxWidth().heightIn(max = BlockDimens.OverMaxH).verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S3, vertical = DsDimens.S25),
                    verticalArrangement = Arrangement.spacedBy(DsDimens.S25),
                ) { Blocks(screen.blocks) }
                ScreenFrame(screen, volume, command, actions.onFrame, referer, Modifier.fillMaxWidth().weight(1f))
            }
        } else {
            Column(
                box.then(if (chat) Modifier.heightIn(max = BlockDimens.ScreenH) else Modifier.weight(1f, fill = full))
                    .verticalScroll(rememberScrollState()).padding(DsDimens.S3),
                verticalArrangement = Arrangement.spacedBy(DsDimens.S25),
            ) { Blocks(screen.blocks) }
        }
    }
}

/** The blocks' sizes (the web's cru.css, crv-b-…). */
private object BlockDimens {
    val Text = DsType.Control
    val Head = DsType.Label.copy(fontSize = 15.sp, lineHeight = 22.5.sp)
    val Small = DsType.Meta.copy(color = DsColors.T2)
    val Tick = 13.dp
    val ListMark = 20.dp
    val ColMin = 88.dp
    /** Cru's screen in the chat view; a game there and its words over it; a picture. */
    val ScreenH = 300.dp
    val GameMinH = 220.dp
    val OverMaxH = 160.dp
    val PictureMaxH = 360.dp
    val Bar = 6.dp
    val ShapeBar = RoundedCornerShape(3.dp)
}

/** Cru's blocks, every text as text (nothing is read as markup). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Blocks(blocks: List<ScreenBlock>) {
    for (b in blocks) when (b) {
        is ScreenBlock.Heading -> Text(b.text, style = BlockDimens.Head)
        is ScreenBlock.Text -> Text(b.text, style = BlockDimens.Text)
        is ScreenBlock.Items -> Column {
            b.items.forEachIndexed { i, t ->
                Row {
                    Text(if (b.ordered) "${i + 1}." else "•", style = BlockDimens.Text, modifier = Modifier.width(BlockDimens.ListMark))
                    Text(t, style = BlockDimens.Text, modifier = Modifier.weight(1f))
                }
            }
        }
        is ScreenBlock.Checklist -> Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S15)) {
            for (c in b.items) Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Box(
                    Modifier.padding(top = DsDimens.IconTop).size(BlockDimens.Tick)
                        .background(if (c.done) DsColors.Ok else Color.Transparent, DsDimens.ShapeKbd)
                        .border(DsDimens.Hairline, if (c.done) DsColors.Ok else DsColors.T3, DsDimens.ShapeKbd),
                    contentAlignment = Alignment.Center,
                ) { if (c.done) DsIcon("check", size = DsDimens.TickIcon, tint = DsColors.Bg0) }
                Text(
                    c.text, modifier = Modifier.weight(1f),
                    style = if (c.done) BlockDimens.Text.copy(color = DsColors.T2, textDecoration = TextDecoration.LineThrough) else BlockDimens.Text,
                )
            }
        }
        // As wide as it has, its columns even; one with more columns than that holds goes sideways.
        is ScreenBlock.Table -> BoxWithConstraints(Modifier.fillMaxWidth()) {
            val least = BlockDimens.ColMin * maxOf(b.headers.size, b.rows.maxOfOrNull { it.size } ?: 0)
            Column(if (least > maxWidth) Modifier.horizontalScroll(rememberScrollState()).width(least) else Modifier.fillMaxWidth()) {
                if (b.headers.isNotEmpty()) TableRow(b.headers, head = true)
                for (r in b.rows) TableRow(r, head = false)
            }
        }
        is ScreenBlock.Progress -> Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            Text((if (b.label.isNotEmpty()) b.label + " " else "") + fmtPercent(b.value), style = BlockDimens.Small)
            Box(Modifier.fillMaxWidth().height(BlockDimens.Bar).clip(BlockDimens.ShapeBar).background(DsColors.MeterTrack)) {
                Box(Modifier.fillMaxWidth((b.value / 100.0).toFloat().coerceIn(0f, 1f)).height(BlockDimens.Bar).background(DsColors.T2))
            }
        }
        is ScreenBlock.Image -> ScreenImage(b.url, b.alt)
        is ScreenBlock.Chips -> FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S15), verticalArrangement = Arrangement.spacedBy(DsDimens.S15)) {
            for (c in b.items) Text(
                c.text, style = BlockDimens.Small.copy(color = toneColour(c.tone)),
                modifier = Modifier.border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapePill).padding(horizontal = DsDimens.S2, vertical = DsDimens.S05),
            )
        }
    }
}

@Composable
private fun TableRow(cells: List<String>, head: Boolean) {
    Column {
        Row(Modifier.fillMaxWidth()) {
            cells.forEachIndexed { i, c ->
                Text(
                    c, style = if (head) DsType.Label.copy(color = DsColors.T2) else BlockDimens.Text.copy(color = if (i == 0) DsColors.T2 else DsColors.T1),
                    modifier = Modifier.weight(1f).padding(horizontal = DsDimens.S2, vertical = DsDimens.S1),
                )
            }
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    }
}

/** A chip's tone: ok, warn, bad, info, muted; one it does not know is info (the web's crv-b-ch). */
fun toneColour(tone: String): Color = when (tone) {
    "ok" -> DsColors.Ok
    "warn" -> DsColors.Warn
    "bad" -> DsColors.Bad
    "muted" -> DsColors.T3
    else -> DsColors.CruListen
}

private fun fmtPercent(v: Double): String = (if (v == Math.floor(v)) v.toLong().toString() else "%.1f".format(java.util.Locale.US, v)) + "%"

/** A picture: data:image decoded here; https fetched without the phone's sign-in, cookies or referrer. */
@Composable
private fun ScreenImage(url: String, alt: String) {
    val inspecting = LocalInspectionMode.current
    val img by produceState<ImageBitmap?>(null, url) {
        if (inspecting) return@produceState
        value = withContext(Dispatchers.IO) { runCatching { LiveImages.load(url) }.getOrNull() }
    }
    val bmp = img
    if (bmp != null) Image(bmp, contentDescription = alt.ifEmpty { null }, contentScale = ContentScale.FillWidth, modifier = Modifier.fillMaxWidth().heightIn(max = BlockDimens.PictureMaxH).clip(DsDimens.ShapeCtl))
    else if (alt.isNotEmpty()) Text(alt, style = DsType.Meta)
}

internal object LiveImages {
    private const val MAX = 4 * 1024 * 1024

    fun load(url: String): ImageBitmap? {
        val bytes = if (url.startsWith("data:", true)) {
            val comma = url.indexOf(',')
            if (comma < 0 || !url.substring(0, comma).contains(";base64", true)) return null
            java.util.Base64.getDecoder().decode(url.substring(comma + 1).trim())
        } else {
            if (!url.startsWith("https://", true)) return null
            val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
            try {
                c.connectTimeout = 8000; c.readTimeout = 12000; c.instanceFollowRedirects = true
                c.setRequestProperty("Accept", "image/*")
                if (c.responseCode != 200) return null
                val out = java.io.ByteArrayOutputStream()
                c.inputStream.use { ins ->
                    val buf = ByteArray(16 * 1024)
                    while (true) { val n = ins.read(buf); if (n < 0) break; out.write(buf, 0, n); if (out.size() > MAX) return null }
                }
                out.toByteArray()
            } finally { c.disconnect() }
        }
        return android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
    }
}

/**
 * Cru's page, a game or a video, in its own WebView: JavaScript on and
 * nothing else. No file or content access, no storage for a page, no new
 * windows, never a navigation; every request but data:/blob: (and, for a
 * video, youtube-nocookie's player) is answered 403 here, on top of the
 * page's own no-network CSP. The page reaches the app only through the
 * bridge's one call: what it posts to window.parent (cru.say, cru.tell, a
 * game's events), read by [ScreenFilter.message].
 */
@Composable
private fun ScreenFrame(screen: LiveScreen, volume: Float, command: GameCommand?, onMessage: (FrameMessage) -> Unit, referer: String, modifier: Modifier) {
    if (LocalInspectionMode.current) {
        Box(modifier.background(DsColors.Bg0), contentAlignment = Alignment.Center) { DsIcon(if (screen.videoUrl != null) "film" else "panel", size = DsDimens.IconXl, tint = DsColors.T3) }
        return
    }
    val video = screen.videoUrl
    val doc = screen.doc
    val send by rememberUpdatedState(onMessage)
    val frame = remember { arrayOfNulls<WebView>(1) }
    var loaded by remember { mutableStateOf(false) }
    // The game's sounds follow Cru's volume.
    LaunchedEffect(volume, loaded) { if (loaded && video == null) frame[0]?.evaluateJavascript(ScreenFrames.volumeJs(volume), null) }
    // Kid Cru's command for the game.
    LaunchedEffect(command?.seq) { if (command != null && video == null) frame[0]?.evaluateJavascript(ScreenFrames.commandJs(command.action), null) }
    key(video ?: doc) {
        AndroidView(
            factory = { c ->
                loaded = false
                ScreenFrames.make(c, video != null, onLoaded = { loaded = true }) { m -> send(m) }.also { wv ->
                    frame[0] = wv
                    if (video != null) wv.loadUrl(video, if (referer.isNotEmpty()) mapOf("Referer" to referer.trimEnd('/') + "/") else emptyMap())
                    else wv.loadDataWithBaseURL(null, ScreenFrames.withBridge(doc), "text/html", "utf-8", null)
                }
            },
            onRelease = { wv -> if (frame[0] === wv) frame[0] = null; ScreenFrames.destroy(wv) },
            modifier = modifier.clip(DsDimens.ShapeCard),
        )
    }
}

/** The frame's WebView and the scripts it is given (the pure parts are tested in ScreenFilterTest). */
object ScreenFrames {
    /** The bridge's name on window: one call, post(json). */
    const val BRIDGE = "CruBridge"

    /**
     * Read before the page's own scripts: what the page posts to its parent
     * (itself, in a WebView) goes to the bridge; what this side posts into it
     * (volume, commands) does not come back.
     */
    const val BRIDGE_JS = "<script>(function(){var B=window.$BRIDGE;if(!B)return;" +
        "window.addEventListener('message',function(e){if(e.source!==window)return;var d=e.data;if(!d||typeof d!=='object')return;" +
        "if(d.cru==='volume'||d.type==='command')return;try{B.post(JSON.stringify(d))}catch(x){}});})();</script>"

    /** [doc] with the bridge right after its <head> (the server's frame document always has one). */
    fun withBridge(doc: String): String {
        val m = Regex("<head\\b[^>]*>", RegexOption.IGNORE_CASE).find(doc) ?: return BRIDGE_JS + doc
        return doc.substring(0, m.range.last + 1) + BRIDGE_JS + doc.substring(m.range.last + 1)
    }

    /** { cru: 'volume', value, muted } into the page, as the web frame gets it. */
    fun volumeJs(volume: Float): String = "window.postMessage({cru:'volume',value:${"%.2f".format(java.util.Locale.US, volume.coerceIn(0f, 1f))},muted:false},'*')"

    /** { type: 'command', action } into the page. */
    fun commandJs(action: String): String = "window.postMessage({type:'command',action:" + kotlinx.serialization.json.JsonPrimitive(action.take(40)).toString() + "},'*')"

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface", "AddJavascriptInterface")
    fun make(c: android.content.Context, video: Boolean, onLoaded: () -> Unit, onMessage: (FrameMessage) -> Unit): WebView = WebView(c).apply {
        setBackgroundColor(android.graphics.Color.TRANSPARENT)
        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        settings.apply {
            javaScriptEnabled = true
            // The player keeps its state in storage; a page or game has none.
            domStorageEnabled = video
            databaseEnabled = false
            allowFileAccess = false
            allowContentAccess = false
            @Suppress("DEPRECATION") allowFileAccessFromFileURLs = false
            @Suppress("DEPRECATION") allowUniversalAccessFromFileURLs = false
            setGeolocationEnabled(false)
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            // A game's sounds play at once (the web frame has allow="autoplay"); a video waits for a tap.
            mediaPlaybackRequiresUserGesture = video
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = if (video) WebSettings.LOAD_DEFAULT else WebSettings.LOAD_NO_CACHE
            setSupportZoom(false)
            loadWithOverviewMode = false
            useWideViewPort = false
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
        if (!video) {
            val main = Handler(Looper.getMainLooper())
            addJavascriptInterface(object {
                @JavascriptInterface fun post(json: String) {
                    val m = ScreenFilter.message(json.take(4000)) ?: return
                    main.post { onMessage(m) }
                }
            }, BRIDGE)
        }
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (ScreenFilter.allows(request.url.toString(), video)) null else blocked()
            // Never a navigation away: a link, a form, a script setting location.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                !(video && !request.hasGesture() && ScreenFilter.allows(request.url.toString(), true))
            override fun onPageFinished(view: WebView, url: String?) { onLoaded() }
        }
        webChromeClient = WebChromeClient()
    }

    private fun blocked() = WebResourceResponse("text/plain", "utf-8", 403, "Blocked", mapOf("Cache-Control" to "no-store"), java.io.ByteArrayInputStream(ByteArray(0)))

    fun destroy(wv: WebView) {
        runCatching {
            wv.stopLoading()
            wv.removeJavascriptInterface(BRIDGE)
            wv.loadUrl("about:blank")
            (wv.parent as? ViewGroup)?.removeView(wv)
            wv.destroy()
        }
    }
}

