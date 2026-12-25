package mv.obitech.crundi.ui.panels

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color as AColor
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.WidgetData
import mv.obitech.crundi.api.model.WidgetDoc
import mv.obitech.crundi.api.str
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import java.io.ByteArrayInputStream

/*
 * One widget's frame: the native host of a widget's HTML, as the web's
 * createView in app/vendor/crundi-widgets.js.
 *
 * The WebView exception (android-architecture.md): a WebView is used here and
 * only here, and only to draw the widget's own document. It is shut tight:
 *  - the widget runs in <iframe sandbox="allow-scripts" srcdoc> inside a tiny
 *    host page with an opaque origin, exactly as on the web;
 *  - the page talks to the app over one WebMessagePort, never a JavaScript
 *    interface (addJavascriptInterface would reach the widget's frame too);
 *  - no file or content access, no storage, no pop-ups, every navigation
 *    refused, and every network request answered 403 (the widget's CSP has
 *    connect-src 'none' anyway: it gets its data from the app, not the net).
 *
 * The frame's host (WidgetCardFrame, the tab's stage, a pane) draws everything
 * round it; this draws the widget's body: its alert lines and its document.
 */

/** Rate limit for a frame's calls, as the web: 40 in 10 s. */
internal class CallLimiter(private val max: Int = 40, private val windowMs: Long = 10_000) {
    private val times = ArrayDeque<Long>()
    fun allow(now: Long): Boolean {
        while (times.isNotEmpty() && now - times.first() >= windowMs) times.removeFirst()
        if (times.size >= max) return false
        times.addLast(now)
        return true
    }
}

/** http(s) only: a widget must not open javascript:, data: or intent: links. */
internal fun safeLink(url: String): Boolean = Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(url.trim())

/** Where the host page says it is from: a name that can never resolve (RFC 2606 .invalid). */
internal const val HOST_ORIGIN = "https://panel.crundi.invalid"

/** The host page: a sandboxed frame and a relay between it and the app's port. */
internal const val HOST_PAGE = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;padding:0;height:100%;background:transparent;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block;background:transparent}</style></head>
<body><iframe id="f" sandbox="allow-scripts" allow="autoplay" referrerpolicy="no-referrer" title="Widget"></iframe><script>
(function(){var f=document.getElementById('f'),port=null,q=[];
function up(s){if(port)port.postMessage(s);else q.push(s);}
window.addEventListener('message',function(e){
 if(e.source===f.contentWindow){var m=e.data;if(!m||m.crundi!==1)return;var s;try{s=JSON.stringify(m);}catch(x){return;}up(s);return;}
 if(!port&&e.data==='crundi-port'&&e.ports&&e.ports.length===1){port=e.ports[0];
  port.onmessage=function(ev){var d;try{d=JSON.parse(ev.data);}catch(x){return;}
   if(d&&d.t==='doc'){f.title=String(d.title||'Widget');f.srcdoc=String(d.html||'');return;}
   if(f.contentWindow){d.crundi=1;try{f.contentWindow.postMessage(d,'*');}catch(x){}}};
  for(var i=0;i<q.length;i++)port.postMessage(q[i]);q=[];}
});})();
</script></body></html>"""

/** The WebView and its port. Main thread only. */
@SuppressLint("SetJavaScriptEnabled")
internal class FrameHost(context: Context, private val onMessage: (JsonObject) -> Unit) {
    val web = WebView(context)
    private var port: WebMessagePort? = null
    private val pending = ArrayList<String>()
    private var destroyed = false

    init {
        web.setBackgroundColor(AColor.TRANSPARENT)
        web.isVerticalScrollBarEnabled = false
        web.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            domStorageEnabled = false
            databaseEnabled = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            setGeolocationEnabled(false)
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_NO_CACHE
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            builtInZoomControls = false
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val scheme = request.url.scheme?.lowercase()
                // data: and about: stay inside the page; anything that would reach out is refused.
                if (scheme == "data" || scheme == "about" || scheme == "blob") return null
                return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
            override fun onPageFinished(view: WebView, url: String?) { connect() }
        }
        // A real https origin (never fetched: the page is given here, and every
        // request is refused above). With a null base the page's origin is
        // opaque, and Android's message port did not reach it: the widget's
        // document never arrived and the pane stayed blank.
        web.loadDataWithBaseURL(HOST_ORIGIN, HOST_PAGE, "text/html", "utf-8", null)
    }

    private fun connect() {
        if (port != null || destroyed) return
        val (mine, theirs) = web.createWebMessageChannel()
        mine.setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
            override fun onMessage(p: WebMessagePort, message: WebMessage) {
                val obj = runCatching { CrundiJson.parseToJsonElement(message.data ?: "") as? JsonObject }.getOrNull() ?: return
                onMessage(obj)
            }
        }, Handler(Looper.getMainLooper()))
        web.postWebMessage(WebMessage("crundi-port", arrayOf(theirs)), Uri.parse(HOST_ORIGIN))
        port = mine
        pending.forEach { mine.postMessage(WebMessage(it)) }
        pending.clear()
    }

    fun send(msg: JsonObject) {
        if (destroyed) return
        val s = msg.toString()
        port?.postMessage(WebMessage(s)) ?: pending.add(s)
    }

    fun destroy() {
        if (destroyed) return
        destroyed = true
        runCatching { port?.close() }
        web.stopLoading()
        web.destroy()
    }
}

/** What a frame says about itself to its host's screen. */
data class FrameMeta(val title: String, val needsGrant: Boolean)

/**
 * A widget's frame. [frame] is what the widget is told it is in: cell, dock,
 * tab, chip, inline. [autoHeight] frames take the height the widget asks for,
 * between 36dp and [maxHeight]; the others fill what they are given.
 * [reloadKey] reloads the document when it changes (a Refresh button).
 * [onSaid] hears a complex widget's own meta (crundi.meta(text), 80 characters
 * at most), "" again when its document reloads.
 */
@Composable
fun PanelFrame(
    project: String,
    id: String,
    frame: String,
    modifier: Modifier = Modifier,
    chip: Boolean = false,
    autoHeight: Boolean = false,
    maxHeight: Dp = FrameMaxH,
    reloadKey: Int = 0,
    onMeta: (FrameMeta) -> Unit = {},
    onSaid: (String) -> Unit = {},
    /** A chip face's width in dp as the widget measures it (0: nothing marked data-chip came up). */
    onWidth: (Int) -> Unit = {},
    /** It could not be loaded or did not start (true), or it came up after all (false): said on a change only. */
    onFail: (Boolean) -> Unit = {},
    /** Brings its approval line into view (the card header's "approve" button). */
    grantInView: androidx.compose.foundation.relocation.BringIntoViewRequester? = null,
) {
    if (LocalInspectionMode.current) {
        // Screenshots run without a server: a native widget seeded in NativeDocCache is drawn as it is; anything
        // else (a browser engine's HTML) is a still stand-in where the widget goes.
        val seeded = NativeDocCache.get(project, id, chip)
        if (seeded != null) NativeFrame(null, project, id, frame, seeded.doc, modifier, chip, autoHeight, maxHeight, onWidth, seeded.data)
        else FrameStandIn(id, frame, modifier.then(if (autoHeight) Modifier.height(minOf(maxHeight, StandInH)) else Modifier.fillMaxSize()))
        return
    }
    val services = LocalAppServices.current
    val api = services.api ?: return
    val shell by services.shell.state.collectAsStateWithLifecycle()
    // An older server (no widgets-native) never sends a native widget: its frames are exactly as before.
    if (NATIVE_CAPABILITY !in shell.capabilities) {
        WebFrame(api, project, id, frame, modifier, chip, autoHeight, maxHeight, reloadKey, onMeta, onSaid, onWidth, onFail, grantInView, given = null)
        return
    }
    DocFrame(api, shell.capabilities, project, id, frame, modifier, chip, autoHeight, maxHeight, reloadKey, onMeta, onSaid, onWidth, onFail, grantInView)
}

/** A doc the frame was given (DocFrame loaded it): its error, and how to load it again. */
internal class GivenDoc(val doc: WidgetDoc, val error: String?, val reload: () -> Unit)

/**
 * The frame on a server with widgets-native: the doc first, then the frame its kind asks for (D3): a native widget
 * drawn here (NativeFrame, no WebView), anything else the WebView with that doc. A change Claude saves (the `doc`
 * event) is loaded again here, so a widget that turns native, or back, changes frame.
 */
@Composable
private fun DocFrame(
    api: CrundiClient, capabilities: Set<String>, project: String, id: String, frame: String, modifier: Modifier, chip: Boolean, autoHeight: Boolean, maxHeight: Dp,
    reloadKey: Int, onMeta: (FrameMeta) -> Unit, onSaid: (String) -> Unit, onWidth: (Int) -> Unit, onFail: (Boolean) -> Unit,
    grantInView: androidx.compose.foundation.relocation.BringIntoViewRequester?,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val meta by rememberUpdatedState(onMeta)
    val said by rememberUpdatedState(onSaid)
    val failSaid by rememberUpdatedState(onFail)
    val cached = remember(project, id, chip) { NativeDocCache.get(project, id, chip) }
    var doc by remember(project, id, chip) { mutableStateOf(cached?.doc) }
    var error by remember(project, id, chip) { mutableStateOf<String?>(null) }
    var reloads by remember(project, id, chip) { mutableIntStateOf(0) }
    var grantHidden by remember(project, id) { mutableStateOf(false) }
    var approved by remember(project, id) { mutableStateOf(false) }
    LaunchedEffect(project, id, chip, reloadKey, reloads) {
        try {
            val d = api.widgets.doc(project, id, chip)
            doc = d; error = null
            if (drawsNative(capabilities, d)) {
                grantHidden = false; approved = false
                NativeDocCache.put(project, id, d, NativeDocCache.get(project, id, chip)?.data ?: WidgetData(), chip)
                said("")
                d.widget?.let { meta(FrameMeta(it.title.ifEmpty { WIDGET_FALLBACK }, d.grant.needed && !d.grant.granted)) }
            }
        } catch (e: ApiException) {
            error = errorText(e)
        }
    }
    LaunchedEffect(project, id) {
        api.events.changes("widget").collect { ev ->
            val p = ev.project ?: return@collect
            if (p != "_global" && p != panelKey(project)) return@collect
            if (ev.id == id && ev.data.str("kind") == "doc") reloads++
        }
    }
    val d = doc
    val alertTop = if (frame == "dock" || frame == "inline" || frame == "chip") Modifier else Modifier.padding(top = DsDimens.S2)
    val alerts = frame != "chipbar"
    when {
        d == null -> {
            LaunchedEffect(error != null) { failSaid(error != null) }
            // Loading draws nothing; a failed load says so, with Retry.
            Column(modifier) {
                if (alerts) error?.let { e -> WidgetAlert("This widget could not be loaded: " + e.removeSuffix("."), alertTop) { DsButton("Retry", { error = null; reloads++ }, small = true, icon = "refresh") } }
                if (error == null) Box(if (autoHeight) Modifier.fillMaxWidth().height(WaitH.coerceAtMost(maxHeight)) else Modifier.fillMaxSize())
            }
        }
        drawsNative(capabilities, d) -> {
            val failing = error != null || d.native.failure != null
            LaunchedEffect(failing) { failSaid(failing) }
            NativeFrame(api, project, id, frame, d, modifier, chip, autoHeight, maxHeight, onWidth, cached?.data) {
                if (alerts) error?.let { e -> WidgetAlert("This widget could not be loaded: " + e.removeSuffix("."), alertTop) { DsButton("Retry", { error = null; reloads++ }, small = true, icon = "refresh") } }
                val g = d.grant
                if (alerts && g.needed && !g.granted && !grantHidden) {
                    WidgetGrantAlert(g, modifier = (if (error == null) alertTop else Modifier).then(
                        if (grantInView != null) Modifier.bringIntoViewRequester(grantInView) else Modifier,
                    ), onApprove = {
                        scope.launch {
                            try { api.widgets.grant(project, id, g.hash); approved = true; reloads++ }
                            catch (e: ApiException) { toast(ctx, "Could not approve: " + errorText(e)); reloads++ }
                        }
                    }, onLater = { grantHidden = true }, approved = approved)
                }
            }
        }
        else -> WebFrame(api, project, id, frame, modifier, chip, autoHeight, maxHeight, reloadKey, onMeta, onSaid, onWidth, onFail, grantInView, GivenDoc(d, error) { error = null; reloads++ })
    }
}

/**
 * A complex widget's frame: its document in the WebView. [given] null loads the doc itself (an older server, as
 * before 6b); otherwise DocFrame loaded it, and its reloads go back there.
 */
@Composable
private fun WebFrame(
    api: CrundiClient, project: String, id: String, frame: String, modifier: Modifier, chip: Boolean, autoHeight: Boolean, maxHeight: Dp,
    reloadKey: Int, onMeta: (FrameMeta) -> Unit, onSaid: (String) -> Unit, onWidth: (Int) -> Unit, onFail: (Boolean) -> Unit,
    grantInView: androidx.compose.foundation.relocation.BringIntoViewRequester?, given: GivenDoc?,
) {
    val host = LocalHost.current
    val ctx = LocalContext.current
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()
    val meta by rememberUpdatedState(onMeta)
    val said by rememberUpdatedState(onSaid)
    val widthSaid by rememberUpdatedState(onWidth)
    val failSaid by rememberUpdatedState(onFail)

    var doc by remember(project, id) { mutableStateOf<WidgetDoc?>(null) }
    var ownError by remember(project, id) { mutableStateOf<String?>(null) }
    var grantHidden by remember(project, id) { mutableStateOf(false) }
    var approved by remember(project, id) { mutableStateOf(false) }
    var reloads by remember(project, id) { mutableIntStateOf(0) }
    // A given doc's failure is DocFrame's; Retry and a new approval load it there.
    val error = given?.error ?: ownError
    val reload: () -> Unit = given?.reload ?: { ownError = null; reloads++ }
    var heightPx by remember(project, id) { mutableIntStateOf(0) }
    var size by remember { mutableStateOf(0 to 0) }

    // Retry builds the frame again from nothing (a new page and port).
    var retries by remember(project, id) { mutableIntStateOf(0) }
    val state = remember(project, id, retries) { FrameState() }
    val fh = remember(project, id, retries) {
        lateinit var h: FrameHost
        h = FrameHost(ctx) { m -> state.onMessage(m, h, api, project, id, frame, chip, autoHeight, scope, host::openExternal, ctx, { size }, { said(it) }, { widthSaid(it) }) { heightPx = it } }
        h
    }
    DisposableEffect(fh) { onDispose { state.destroyed = true; fh.destroy() } }

    // The document: on open, on Reload, and when Claude saves a change (a doc event).
    LaunchedEffect(fh, if (given == null) reloadKey else 0, reloads, given?.doc) {
        try {
            val d = given?.doc ?: api.widgets.doc(project, id, chip)
            state.started = false; state.missed = false; state.faults = 0
            doc = d; ownError = null; grantHidden = false; approved = false
            said("")
            d.widget?.let { meta(FrameMeta(it.title.ifEmpty { WIDGET_FALLBACK }, d.grant.needed && !d.grant.granted)) }
            fh.send(buildJsonObject { put("t", "doc"); put("title", d.widget?.title?.ifEmpty { null } ?: "Widget"); put("html", d.html) })
        } catch (e: ApiException) {
            ownError = errorText(e)
        }
    }
    // Live: new values, the store, a new document (DocFrame's, when it gave the doc).
    LaunchedEffect(fh) {
        api.events.changes("widget").collect { ev ->
            val p = ev.project ?: return@collect
            if (p != "_global" && p != panelKey(project)) return@collect
            if (ev.id != id) return@collect
            when (ev.data.str("kind")) {
                "data" -> state.sendData(fh, api, project, id, ev.data.str("source"), scope)
                "store" -> if (state.started) runCatching { api.widgets.store(project, id) }.getOrNull()?.let { s -> fh.send(buildJsonObject { put("t", "store"); put("store", s) }) }
                "doc" -> if (given == null) reloads++
            }
        }
    }
    // Keep its sources running while it is on screen, as the web's keep-alive.
    LaunchedEffect(fh) {
        while (true) { runCatching { api.widgets.watch(project, listOf(id)) }; delay(25_000) }
    }
    // Tell the widget its new size after a resize settles.
    LaunchedEffect(size) {
        if (!state.started) return@LaunchedEffect
        delay(150)
        fh.send(buildJsonObject { put("t", "context"); put("context", frameContext(frame, size.first, size.second)) })
    }

    // A widget that has not said it is ready after a while: say so, with Retry,
    // rather than leave an empty pane.
    var stalled by remember(project, id) { mutableStateOf(false) }
    LaunchedEffect(fh, reloads, doc) {
        stalled = false
        if (doc == null) return@LaunchedEffect
        delay(8000)
        if (!state.started && !state.destroyed) stalled = true
    }
    val failing = error != null || stalled
    LaunchedEffect(failing) { failSaid(failing) }
    // In a card frame the line sits right under the header (wf-alert:first-child); elsewhere 8 round it.
    val alertTop = if (frame == "dock" || frame == "inline" || frame == "chip") Modifier else Modifier.padding(top = DsDimens.S2)
    // A chip face in the top bar has no room for alert lines (the web's .wf-chip__face .wf-view__alerts).
    val alerts = frame != "chipbar"
    Column(modifier) {
        if (alerts) error?.let { e ->
            WidgetAlert("This widget could not be loaded: " + e.removeSuffix("."), alertTop) { DsButton("Retry", reload, small = true, icon = "refresh") }
        }
        if (alerts && stalled && error == null) WidgetAlert("This widget did not start", alertTop) { DsButton("Retry", { stalled = false; retries++ }, small = true, icon = "refresh") }
        val g = doc?.grant
        if (alerts && g != null && g.needed && !g.granted && !grantHidden) {
            // The result in the line itself, not a toast: the widget loads again with the approval and the line goes.
            WidgetGrantAlert(g, modifier = (if (error == null && !stalled) alertTop else Modifier).then(
                if (grantInView != null) Modifier.bringIntoViewRequester(grantInView) else Modifier,
            ), onApprove = {
                scope.launch {
                    try { api.widgets.grant(project, id, g.hash); approved = true; reload() }
                    catch (e: ApiException) { toast(ctx, "Could not approve: " + errorText(e)); reload() }
                }
            }, onLater = { grantHidden = true }, approved = approved)
        }
        val hDp = with(density) { heightPx.toDp() }
        val frameMod = if (autoHeight) Modifier.fillMaxWidth().height(if (heightPx > 0) hDp.coerceIn(36.dp, maxHeight) else WaitH.coerceAtMost(maxHeight))
        else Modifier.fillMaxSize()
        if (error == null) androidx.compose.runtime.key(fh) { AndroidView(
            // Its touches are its own (see ClaimTouchesFrame). Only a widget
            // that grows to its content (docked, in a list) hands swipes back.
            factory = { c -> (fh.web.parent as? android.view.ViewGroup)?.removeView(fh.web); mv.obitech.crundi.ui.components.ClaimTouchesFrame(c, handBack = autoHeight).apply { addView(fh.web) } },
            modifier = frameMod.onSizeChanged { with(density) { size = it.width.toDp().value.toInt() to it.height.toDp().value.toInt() } },
        ) }
    }
}

/** Per-frame bookkeeping the message handler needs. */
internal class FrameState {
    var started = false
    var missed = false
    var faults = 0
    var destroyed = false
    val limiter = CallLimiter()

    fun sendData(fh: FrameHost, api: CrundiClient, project: String, id: String, source: String?, scope: kotlinx.coroutines.CoroutineScope) {
        if (destroyed) return
        // A change while the frame is still starting is remembered and caught up after init.
        if (!started) { missed = true; return }
        scope.launch {
            val d = runCatching { api.widgets.data(project, id, source) }.getOrNull() ?: return@launch
            for ((name, v) in d.data) fh.send(dataMessage(name, v.value, v.error))
        }
    }

    fun onMessage(
        m: JsonObject, fh: FrameHost, api: CrundiClient, project: String, id: String, frame: String, chip: Boolean, autoHeight: Boolean,
        scope: kotlinx.coroutines.CoroutineScope, openLink: (String) -> Unit, ctx: Context, size: () -> Pair<Int, Int>, onSaid: (String) -> Unit, onWidth: (Int) -> Unit, onHeight: (Int) -> Unit,
    ) {
        if (destroyed) return
        when (m.str("t")) {
            "ready" -> scope.launch {
                val d = runCatching { api.widgets.data(project, id) }.getOrNull() ?: WidgetData()
                if (destroyed) return@launch
                started = true
                val (w, h) = size()
                fh.send(initMessage(d, frameContext(frame, w, h)))
                if (missed) { missed = false; sendData(fh, api, project, id, null, scope) }
                if (chip || autoHeight) { delay(200); fh.send(buildJsonObject { put("t", "measure") }) }
            }
            "height" -> {
                val h = (m["h"] as? JsonPrimitive)?.content?.toDoubleOrNull() ?: 0.0
                // The widget measures in CSS pixels, which are dp in this WebView.
                onHeight((h * ctx.resources.displayMetrics.density).toInt())
                if (chip) onWidth((m["w"] as? JsonPrimitive)?.content?.toDoubleOrNull()?.toInt() ?: 0)
            }
            // crundi.meta(text) from a complex widget's script (build spec 6, 1.3): the header shows the latest.
            "meta" -> onSaid(metaSaid(m))
            "fault" -> if (faults++ < 5) scope.launch { runCatching { api.widgets.fault(project, id, m.str("message").orEmpty(), m.str("where").orEmpty()) } }
            "call" -> {
                val seq = m["seq"] ?: JsonNull
                if (!limiter.allow(System.currentTimeMillis())) { fh.send(result(seq, false, error = "Too many requests; slow down.")); return }
                val op = m.str("op").orEmpty()
                val args = m["args"] as? JsonObject ?: JsonObject(emptyMap())
                when (op) {
                    "toast" -> { toast(ctx, args.str("text").orEmpty().take(200)); fh.send(result(seq, true, JsonPrimitive(true))) }
                    "openLink" -> {
                        val url = args.str("url").orEmpty()
                        if (!safeLink(url)) fh.send(result(seq, false, error = "Only http and https links can be opened"))
                        else { openLink(url); fh.send(result(seq, true, JsonPrimitive(true))) }
                    }
                    else -> scope.launch {
                        try { fh.send(result(seq, true, api.widgets.call(project, id, op, args))) }
                        catch (e: ApiException) { fh.send(result(seq, false, error = e.message ?: "Failed")) }
                    }
                }
            }
        }
    }
}

/** The widget's key for a project, as the server writes it in events ("_global" for none). */
internal fun panelKey(alias: String): String = alias.lowercase().replace(Regex("[^a-z0-9._-]"), "_").ifEmpty { "_global" }

internal fun frameContext(frame: String, w: Int, h: Int) = buildJsonObject {
    put("frame", frame); put("platform", "mobile"); put("touch", true); put("width", w); put("height", h)
}

internal fun initMessage(d: WidgetData, context: JsonObject) = buildJsonObject {
    put("t", "init")
    put("data", JsonObject(d.data.mapValues { (_, v) -> CrundiJson.encodeToJsonElement(mv.obitech.crundi.api.model.WidgetValue.serializer(), v) }))
    put("store", d.store ?: JsonObject(emptyMap()))
    put("context", context)
}

internal fun dataMessage(source: String, value: JsonElement?, error: String) = buildJsonObject {
    put("t", "data"); put("source", source); put("value", value ?: JsonNull); put("error", error)
}

internal fun result(seq: JsonElement, ok: Boolean, value: JsonElement? = null, error: String? = null) = buildJsonObject {
    put("t", "result"); put("seq", seq); put("ok", ok)
    if (ok) put("value", value ?: JsonNull) else put("error", error ?: "Failed")
}

private fun toast(ctx: Context, text: String) {
    if (text.isNotBlank()) android.widget.Toast.makeText(ctx.applicationContext, text, android.widget.Toast.LENGTH_SHORT).show()
}

/** What crundi.meta posted: its text, 80 characters at most. */
internal fun metaSaid(m: JsonObject): String = m.str("text").orEmpty().trim().take(META_MAX)

/**
 * What a screenshot shows where the widget's HTML would be: still, and transparent like the WebView it stands for,
 * so the frame's own surface shows through (one --bg2 card, --bg0 in the tab).
 */
@Composable
private fun FrameStandIn(id: String, frame: String, modifier: Modifier) {
    // A chip's face is one line, 24 high: its stand-in says only what goes there.
    if (frame == "chipbar") {
        Box(modifier, contentAlignment = Alignment.CenterStart) { Text("$id face", style = DsType.Meta, maxLines = 1, softWrap = false, overflow = androidx.compose.ui.text.style.TextOverflow.Clip) }
        return
    }
    Box(modifier, contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
            DsIcon("grid", size = DsDimens.IconSheet, tint = DsColors.T3)
            Text(id, style = DsType.Meta.copy(color = DsColors.T2))
            Text("widget HTML ($frame frame)", style = DsType.Meta)
        }
    }
}

// ─── Its own sizes ───

/** A widget as high as what it shows, at most this. */
private val FrameMaxH = 520.dp
private val StandInH = 140.dp
/** Until it says how high it is. */
private val WaitH = 80.dp
