package mv.obitech.crundi.ui.browser

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import java.net.URLEncoder
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.dsEdge
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.WbCell

/*
 * Owned by ui.workspace. The Browser pane and the Browsers tab's "On this
 * phone" browser: one of the two places a WebView is allowed (approved
 * exception, android-architecture.md). An ordinary interactive browser:
 * URL bar, back / forward / reload, and the desktop's device emulation
 * (BRZ_DEVICES in src/webapp-html.js): Responsive fills the pane; a device
 * gets its own viewport size and user agent, scaled to fit and centred.
 *
 * Locked down: no file or content access, no JavaScript bridge, no new
 * windows, only http(s) and about: pages; nothing of the app's sign-in goes
 * into it (it is a browser for the open web and the person's own sites).
 */

/** One entry of the desktop's BRZ_DEVICES. [w]/[h] in CSS pixels. */
data class BrzDevice(val name: String, val w: Int = 0, val h: Int = 0, val dpr: Float = 1f, val mobile: Boolean = false, val ua: String = "", val responsive: Boolean = false) 

private const val UA_IOS16 = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1"
private const val UA_IOS17 = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
private const val UA_IOS18 = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
private const val UA_IPAD = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

/** The desktop's list, in its order. */
val BRZ_DEVICES = listOf(
    BrzDevice("Responsive", responsive = true),
    BrzDevice("iPhone SE", 375, 667, 2f, true, UA_IOS16),
    BrzDevice("iPhone 12 Pro", 390, 844, 3f, true, UA_IOS16),
    BrzDevice("iPhone 15 Pro", 393, 852, 3f, true, UA_IOS17),
    BrzDevice("iPhone 16 Pro", 393, 852, 3f, true, UA_IOS18),
    BrzDevice("iPhone 16 Pro Max", 430, 932, 3f, true, UA_IOS18),
    BrzDevice("iPad Mini", 768, 1024, 2f, true, UA_IPAD),
    BrzDevice("iPad Air", 820, 1180, 2f, true, UA_IPAD),
    BrzDevice("iPad Pro", 1024, 1366, 2f, true, UA_IPAD),
    BrzDevice("Pixel 5", 393, 851, 2.75f, true, "Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.91 Mobile Safari/537.36"),
    BrzDevice("Pixel 7", 412, 915, 2.625f, true, "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"),
    BrzDevice("Pixel 8 Pro", 430, 932, 2.625f, true, "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"),
    BrzDevice("Galaxy S22", 360, 800, 3f, true, "Mozilla/5.0 (Linux; Android 13; SM-S901B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"),
    BrzDevice("Galaxy S24 Ultra", 412, 915, 2.625f, true, "Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"),
    BrzDevice("Galaxy Z Fold 5", 344, 882, 2.8f, true, "Mozilla/5.0 (Linux; Android 13; SM-F946B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36"),
    BrzDevice("Galaxy Z Flip 5", 264, 844, 2.8f, true, "Mozilla/5.0 (Linux; Android 13; SM-F731B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36"),
    BrzDevice("Surface Pro 9", 1200, 1800, 2f, true, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"),
    BrzDevice("Desktop 1280", 1280, 800, 1f, false, ""),
    BrzDevice("Full HD 1920", 1920, 1080, 1f, false, ""),
)

const val BRZ_START = "https://www.google.com"

/**
 * What the URL bar's text means, as the web's brzGo: a URL with a scheme as
 * it is, something that looks like a domain gets https://, anything else is
 * a Google search. Null for nothing typed.
 */
fun brzTarget(typed: String): String? {
    val v = typed.trim()
    if (v.isEmpty()) return null
    val hasScheme = Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(v) || v.startsWith("about:")
    val looksDomain = !v.contains(' ') && v.indexOf('.') > 0
    return when {
        hasScheme -> v
        looksDomain -> "https://$v"
        Regex("^localhost(:|/|$)", RegexOption.IGNORE_CASE).containsMatchIn(v) -> "http://$v"
        else -> "https://www.google.com/search?q=" + URLEncoder.encode(v, "UTF-8")
    }
}

/**
 * Where a device's viewport goes in a stage of [stageW] x [stageH] (dp):
 * scaled to fit both sides inside a 10 dp margin (it may grow for small
 * devices), centred. Answers scale, left, top. As the web's brzComputeRect.
 */
fun brzFit(d: BrzDevice, stageW: Float, stageH: Float): Triple<Float, Float, Float> {
    if (d.responsive || d.w <= 0 || d.h <= 0) return Triple(1f, 0f, 0f)
    val pad = 10f
    val availW = maxOf(40f, stageW - pad * 2)
    val availH = maxOf(40f, stageH - pad * 2)
    val scale = minOf(availW / d.w, availH / d.h)
    return Triple(scale, (stageW - d.w * scale) / 2f, (stageH - d.h * scale) / 2f)
}

/** What the bar shows. [field] is the URL box's text while it is being edited. */
data class BrowserUi(
    val url: String = BRZ_START,
    val field: String = url,
    val device: Int = 0,
    val canBack: Boolean = false,
    val canForward: Boolean = false,
    val loading: Boolean = false,
    val title: String = "",
    /** "Loading..." before the first page, or why a page could not load. */
    val hint: String? = "Loading…",
)

/**
 * The browser: its bar (back, forward, reload, the address, the device) over
 * the stage. [stage] draws the page into it; tests give it a stand-in.
 */
@Composable
fun BrowserScreen(
    ui: BrowserUi,
    onField: (String) -> Unit,
    onGo: () -> Unit,
    onBack: () -> Unit,
    onForward: () -> Unit,
    onReload: () -> Unit,
    onDevice: (Int) -> Unit,
    modifier: Modifier = Modifier,
    stage: @Composable BoxScope.(BrzDevice) -> Unit,
) = DsTheme {
    val dev = BRZ_DEVICES.getOrElse(ui.device) { BRZ_DEVICES[0] }
    val phone = dsPhone()
    val focus = LocalFocusManager.current
    Column(modifier.fillMaxSize().background(DsColors.Bg0)) {
        Row(
            Modifier.fillMaxWidth().dsEdge(top = false).padding(horizontal = DsDimens.S2, vertical = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(if (phone) 0.dp else DsDimens.S1),
        ) {
            DsIconButton("chevron-left", "Back", onBack, enabled = ui.canBack, phone = phone)
            DsIconButton("chevron-right", "Forward", onForward, enabled = ui.canForward, phone = phone)
            // The spinner stands in the button's place while a page loads; a press still loads it again.
            if (ui.loading) Box(Modifier.size(if (phone) DsDimens.IbPhone else DsDimens.HSm).clickable(onClickLabel = "Reload", role = Role.Button, onClick = onReload), contentAlignment = Alignment.Center) { DsSpinner() }
            else DsIconButton("refresh", "Reload", onReload, phone = phone)
            val h = if (phone) DsDimens.HField else DsDimens.HSm
            AddressField(ui.field, onField, { onGo(); focus.clearFocus() }, Modifier.weight(1f).padding(horizontal = DsDimens.S1), h, placeholder = "Address or search")
            DsSelect(
                ui.device.toString(),
                BRZ_DEVICES.mapIndexed { i, d ->
                    if (d.responsive) DsOption("$i", "Fill", "Fills the pane, this phone’s own browser", icon = deviceIcon(d))
                    else DsOption("$i", d.name, "${d.w}×${d.h}" + if (d.mobile) " · touch" else "", icon = deviceIcon(d))
                },
                { onDevice(it.toInt()) }, if (phone) Modifier else Modifier.width(DeviceW), label = "Device", small = !phone, icon = deviceIcon(dev), height = h, iconOnly = phone,
            )
        }
        Box(Modifier.weight(1f).fillMaxWidth().clipToBounds()) {
            stage(dev)
            if (ui.hint != null) Text(ui.hint, style = DsType.Meta, textAlign = TextAlign.Center, modifier = Modifier.align(Alignment.Center).padding(DsDimens.S6))
        }
    }
}

private val DeviceW = 120.dp
private fun deviceIcon(d: BrzDevice) = if (d.responsive) "maximize" else if (d.mobile) "smartphone" else "monitor"

// ─── Live: the WebView ───

/** Where a browser keeps its page and device on this phone, by [id] (the pane's cell id). */
private class BrowserMemory(ctx: Context, private val id: String) {
    private val prefs = ctx.getSharedPreferences("crundi.browser", Context.MODE_PRIVATE)
    var url: String
        get() = prefs.getString("url.$id", null) ?: BRZ_START
        set(v) { prefs.edit().putString("url.$id", v).apply() }
    var device: Int
        get() = prefs.getInt("device.$id", 0).coerceIn(0, BRZ_DEVICES.size - 1)
        set(v) { prefs.edit().putInt("device.$id", v).apply() }
}

/**
 * The CSS width an emulated device gives its page (0 = the view's own, for
 * Responsive / Fill), and the script that sets it, kept per WebView.
 */
private val emulatedWidth = java.util.WeakHashMap<WebView, Int>()
private val viewportScript = java.util.WeakHashMap<WebView, androidx.webkit.ScriptHandler>()

/**
 * Give the page the device's width. The WebView is laid out at the size it
 * is shown at (scaled to the stage), and the page is told the device's width
 * through its viewport tag, so the browser zooms it to fit: the page lays out
 * at e.g. 393 wide and its screen is exactly the device frame. (Shrinking a
 * device-sized WebView with a view scale instead left part of it outside the
 * window, and Android then took only the visible part as the screen.)
 *
 * The tag is set before the page's own scripts run (a document-start script
 * that also rewrites the page's tag as it arrives), so the page loads at that
 * width from the start. Changing it on a page already shown kept the old
 * zoom (switching device left Google huge, and pinching could not undo it),
 * so a change of device loads the page again.
 */
private fun setViewport(web: WebView, width: Int) {
    viewportScript.remove(web)?.remove()
    if (width <= 0) return
    if (!androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) return
    val js = "(function(){var c='width=$width';" +
        "function fix(m){if(m.getAttribute('content')!==c)m.setAttribute('content',c);}" +
        "function ensure(){var ms=document.querySelectorAll('meta[name=viewport]');" +
        "if(!ms.length){var m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m);ms=[m];}" +
        "for(var i=0;i<ms.length;i++)fix(ms[i]);}" +
        "ensure();new MutationObserver(ensure).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['content']});})();"
    viewportScript[web] = androidx.webkit.WebViewCompat.addDocumentStartJavaScript(web, js, setOf("*"))
}

@SuppressLint("SetJavaScriptEnabled")
private fun newWebView(ctx: Context, onState: (WebView, String?, Boolean, String?) -> Unit): WebView = WebView(ctx).apply {
    settings.apply {
        javaScriptEnabled = true
        domStorageEnabled = true
        allowFileAccess = false
        allowContentAccess = false
        setSupportMultipleWindows(false)
        javaScriptCanOpenWindowsAutomatically = false
        useWideViewPort = true
        loadWithOverviewMode = true
        builtInZoomControls = true
        displayZoomControls = false
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
    }
    setBackgroundColor(DsColors.Paper.toArgb())
    webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val s = request.url.scheme?.lowercase()
            return s != "http" && s != "https" && s != "about"   // intent:, file:, mailto: ... stay out
        }
        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) = onState(view, url, true, null)
        override fun onPageFinished(view: WebView, url: String?) = onState(view, url, false, null)
        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) = onState(view, url, view.progress < 100, null)
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
            if (request.isForMainFrame) onState(view, request.url.toString(), false, "Could not open this page: " + error.description)
        }
    }
    webChromeClient = object : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) = onState(view, view.url, newProgress < 100, null)
    }
}

/**
 * A live browser: the [BrowserScreen] with a real WebView on its stage.
 * [id] keys what it remembers (page, device). Back steps back in the page's
 * history when it can and the browser fills the screen.
 */
@Composable
fun LiveBrowser(id: String, modifier: Modifier = Modifier, startUrl: String? = null) {
    val ctx = LocalContext.current
    val memory = remember(id) { BrowserMemory(ctx, id) }
    var ui by remember(id) { mutableStateOf(BrowserUi(url = startUrl ?: memory.url, device = memory.device)) }
    var editing by remember { mutableStateOf(false) }
    val web = remember(id) {
        newWebView(ctx) { v, url, loading, error ->
            val u = url ?: ui.url
            if (!url.isNullOrEmpty() && url != "about:blank") memory.url = url
            ui = ui.copy(
                url = u, field = if (editing) ui.field else u,
                canBack = v.canGoBack(), canForward = v.canGoForward(), loading = loading, title = v.title.orEmpty(),
                hint = error ?: if (u.isEmpty() || u == "about:blank") ui.hint else null,
            )
        }.also { it.loadUrl(startUrl ?: memory.url) }
    }
    val holder = remember(id) { mv.obitech.crundi.ui.components.ClaimTouchesFrame(ctx).apply { clipChildren = true; addView(web) } }
    DisposableEffect(id) { onDispose { holder.removeAllViews(); web.stopLoading(); web.destroy() } }
    var lastUa by remember { mutableStateOf<String?>(null) }
    val pane = LocalPane.current
    // The pane's text size (its menu's A- / A+), as text zoom.
    LaunchedEffect(pane?.fontScale) { web.settings.textZoom = ((pane?.fontScale ?: 1f) * 100).toInt().coerceIn(50, 300) }
    BackHandler(enabled = ui.canBack && (pane == null || pane.full)) { web.goBack() }
    BrowserScreen(
        ui,
        onField = { editing = true; ui = ui.copy(field = it) },
        onGo = { editing = false; brzTarget(ui.field)?.let { web.loadUrl(it); ui = ui.copy(url = it, field = it) } },
        onBack = { if (web.canGoBack()) web.goBack() },
        onForward = { if (web.canGoForward()) web.goForward() },
        onReload = { web.reload() },
        onDevice = { i -> memory.device = i; ui = ui.copy(device = i) },
        modifier = modifier,
    ) { dev ->
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val density = LocalDensity.current
            // The keyboard does not shrink an emulated device: it covers the
            // bottom of it, as on a real phone. Fitting the device to the
            // smaller stage left the page at its old zoom, cut off.
            @OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
            val imeOpen = androidx.compose.foundation.layout.WindowInsets.isImeVisible
            var stageH by remember { mutableStateOf(maxHeight.value) }
            if (!imeOpen) stageH = maxHeight.value
            val (scale, left, top) = brzFit(dev, maxWidth.value, if (imeOpen && !dev.responsive) maxOf(stageH, maxHeight.value) else maxHeight.value)
            // A device's own user agent; the phone's own for Responsive and the desktops without one.
            val ua = dev.ua.ifEmpty { null }
            if (ua != lastUa) {
                lastUa = ua
                web.settings.userAgentString = ua
                if (web.url != null) web.reload()
            }
            AndroidView(
                factory = { holder },
                modifier = Modifier.fillMaxSize(),
                update = {
                    val px = density.density
                    // Laid out at the size it is shown at; the page gets the
                    // device's width from setViewport, not from a view scale.
                    val lp = if (dev.responsive) FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    else FrameLayout.LayoutParams((dev.w * scale * px).toInt(), (dev.h * scale * px).toInt())
                    web.layoutParams = lp
                    web.scaleX = 1f; web.scaleY = 1f
                    web.translationX = left * px; web.translationY = top * px
                    val want = if (dev.responsive) 0 else dev.w.toInt()
                    if (emulatedWidth[web] != want) {
                        val first = emulatedWidth[web] == null
                        emulatedWidth[web] = want
                        setViewport(web, want)
                        // A fresh load, not reload(): a reload brings back the old zoom and scroll.
                        // The first time, only if a page is already there without it.
                        if (!first || want > 0) web.url?.let { web.loadUrl(it) }
                    }
                },
            )
        }
    }
}

/** A Browser pane in the workbench. [cell].data may give a start url. */
@Composable
fun BrowserPane(cell: WbCell?) = LiveBrowser("pane." + (cell?.id ?: "default"), startUrl = null)
