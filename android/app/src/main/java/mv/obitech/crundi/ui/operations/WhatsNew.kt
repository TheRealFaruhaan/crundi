package mv.obitech.crundi.ui.operations

import android.annotation.SuppressLint
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.WhatsNew
import mv.obitech.crundi.api.model.WhatsNewStep
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.CrundiMark
import mv.obitech.crundi.ui.shell.CrundiWord
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.heightIn
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsKeycap
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.dsGhostLead
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * What's new: the tour of what the latest update added, as the web's
 * app/vendor/crundi-whatsnew.js draws it on a phone. The animation on top in
 * a little window, the words under it, the buttons at the bottom within reach
 * of a thumb; swiping moves between steps; a recap at the end.
 *
 * The server decides what there is to show (GET /api/whatsnew, src/whatsnew.js)
 * and keeps what has been seen, shared with the web: seen here is seen there.
 */

/** How the tour was closed. Both mark everything seen, unless it was opened from Settings. */
enum class WhatsNewClose { Skip, Done }

/**
 * The tour for one server: whether it is open, on which page, and what
 * closing it does. Kept for as long as the process lives (one per
 * [AppServices]), so it is offered once per launch per server and survives
 * the window being made again.
 */
class WhatsNewTour(
    private val fetch: suspend (all: Boolean) -> WhatsNew,
    private val markSeen: suspend () -> Unit,
) {
    /** What is on screen; [all] is "Show it again" from Settings, which marks nothing seen. */
    data class Open(val data: WhatsNew, val all: Boolean)

    var open by mutableStateOf<Open?>(null)
        private set
    /** The page: 0 until the number of steps; the last page is the recap. */
    var at by mutableIntStateOf(0)
        private set
    /** It has been offered on this launch (a reply came, with steps or without). */
    var offered = false
        private set

    val pages: Int get() = (open?.data?.steps?.size ?: 0) + 1

    /**
     * Once per launch, after the handshake: show the tour if the server has
     * steps for this person. An error, an older server without the route, or
     * nothing new: nothing is shown and nothing is said. A failed ask is
     * tried again the next time the window opens.
     */
    suspend fun autoShow(): Boolean {
        if (offered || open != null) return false
        val d = try { fetch(false) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { return false }
        offered = true
        if (d.steps.isEmpty() || open != null) return false
        show(Open(d, all = false))
        return true
    }

    /** Settings: the latest edition again. False when there is nothing to show (or the server could not say). */
    suspend fun showAgain(): Boolean {
        val d = try { fetch(true) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { return false }
        if (d.steps.isEmpty()) return false
        show(Open(d, all = true))
        return true
    }

    private fun show(o: Open) { at = 0; open = o }

    fun go(i: Int) { if (open != null) at = i.coerceIn(0, pages - 1) }
    fun next() = go(at + 1)
    fun back() = go(at - 1)

    /** Close it. Skip and Done mark everything seen on the server, except after "Show it again". */
    suspend fun close(@Suppress("UNUSED_PARAMETER") how: WhatsNewClose) {
        val o = open ?: return
        open = null
        if (!o.all) runCatching { markSeen() }
    }

    companion object {
        private val tours = java.util.WeakHashMap<AppServices, WhatsNewTour>()

        /** The tour of this server's services, made once per process. */
        fun of(services: AppServices): WhatsNewTour = synchronized(tours) {
            tours.getOrPut(services) { WhatsNewTour({ services.api.system.whatsNew(it) }, { services.api.system.whatsNewSeen() }) }
        }
    }
}

/** The tour of the server on screen, for Settings' "Show it again". Null outside the app (tests, the bubble). */
val LocalWhatsNew = staticCompositionLocalOf<WhatsNewTour?> { null }

// ─── The animation's page ───

/**
 * The page a step's animation is shown in. The fragment is the server's own
 * file, drawn for a 640 x 400 stage with the app's CSS variables; it is
 * wrapped here with those variables set ([PALETTE]) and scaled to
 * the width it is given. Markup and styles only: any script is taken out,
 * scripts are off in the WebView and the page's policy allows none.
 */
object WhatsNewArt {
    const val STAGE_W = 640
    const val STAGE_H = 400

    /**
     * The CSS variables the animations use (README: "Use the app's colours"). A step is drawn once, in the colours the
     * app had then, and a released step stays as it was: these are those colours, not the theme's (src/whatsnew.js, PALETTE).
     */
    val PALETTE: Map<String, String> = linkedMapOf(
        "--bg-primary" to "#0a0a0f",
        "--bg-secondary" to "#12121a",
        "--bg-tertiary" to "#1a1a28",
        "--bg-hover" to "#22223a",
        "--bg-card" to "#14141f",
        "--border" to "#2a2a3d",
        "--border-subtle" to "#1e1e30",
        "--text-primary" to "#e8e8f0",
        "--text-secondary" to "#8888a8",
        "--text-muted" to "#5a5a78",
        "--accent" to "#6366f1",
        "--accent-hover" to "#818cf8",
        "--accent-deep" to "#4f46e5",
        "--accent-dim" to "rgba(99, 102, 241, 0.15)",
        "--amber" to "#fbbf24",
        "--green" to "#10b981",
        "--green-dim" to "rgba(16, 185, 129, 0.15)",
        "--red" to "#ef4444",
        "--red-dim" to "rgba(239, 68, 68, 0.15)",
        "--yellow" to "#f59e0b",
        "--yellow-dim" to "rgba(245, 158, 11, 0.15)",
        "--sky" to "#38bdf8",
        "--mono" to "\"Cascadia Code\", \"Fira Code\", \"JetBrains Mono\", \"Roboto Mono\", monospace",
    )

    private val SCRIPT = Regex("<script\\b[\\s\\S]*?(</script\\s*>|$)", RegexOption.IGNORE_CASE)
    private val ON_ATTR = Regex("\\s on[a-z]+\\s*=\\s*(\"[^\"]*\"|'[^']*'|[^\\s>]+)".replace(" ", ""), RegexOption.IGNORE_CASE)

    /** The fragment as shown: scripts and event attributes taken out (the tests refuse them on the server too). */
    fun clean(art: String): String = art.replace(SCRIPT, "").replace(ON_ATTR, "")

    /** The whole page for [art], its stage scaled by [scale] (the box's width in CSS pixels over 640). */
    fun page(art: String, scale: Float, vars: Map<String, String> = PALETTE): String {
        val s = "%.4f".format(java.util.Locale.ROOT, scale.coerceIn(0.05f, 8f))
        val root = vars.entries.joinToString(";") { "${it.key}:${it.value}" }
        return "<!doctype html><html><head><meta charset=\"utf-8\">" +
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no\">" +
            "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:\">" +
            "<style>:root{$root}" +
            "html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:var(--bg-secondary);color:var(--text-primary);" +
            "font-family:system-ui,-apple-system,Roboto,sans-serif;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}" +
            ".wn-stage{position:absolute;left:0;top:0;width:${STAGE_W}px;height:${STAGE_H}px;transform-origin:0 0;transform:scale($s);overflow:hidden}" +
            ".wn-stage .wna{position:absolute;inset:0;overflow:hidden}" +
            "@media (prefers-reduced-motion:reduce){*{animation-play-state:paused!important}}" +
            "</style></head><body><div class=\"wn-stage\">" + clean(art) + "</div></body></html>"
    }
}

// ─── On screen ───

/**
 * The tour over the whole app while [tour] is open. Back is Skip, as Escape
 * is on the web.
 */
@Composable
fun WhatsNewOverlay(tour: WhatsNewTour) {
    val o = tour.open ?: return
    // The tour is gone from the screen at once: what was seen is still sent.
    val close: (WhatsNewClose) -> Unit = { how -> SettingsScope.launch { tour.close(how) } }
    BackHandler { close(WhatsNewClose.Skip) }
    WhatsNewScreen(o.data, tour.at, onGo = tour::go, onClose = close)
}

/** The frame's sizes (the web's whatsnew.css, wn-…). */
private object TourDimens {
    /** From this wide the words stand at the left and the animation at the right, as the web's. */
    val WideFrom = 821.dp
    val Bar = DsDimens.HField
    val Mark = 24.dp
    val Word = 14.dp
    val FrameMax = 760.dp
    const val COPY_SHARE = 0.42f
    const val ART_SHARE = 0.43f
    val Dot = 6.dp
    val DotOn = 20.dp
    val Keys = 128.dp
    val KeysWide = 144.dp
    val PadStartWide = 64.dp
    val PadEndWide = 56.dp
    val TextMaxW = 510.dp
    val KeyText = DsType.Hint.copy(fontSize = 14.sp)
    val Title = DsType.Body.copy(fontSize = 22.sp, lineHeight = 26.4.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.01).em)
    val TitleWide = Title.copy(fontSize = 28.sp, lineHeight = 33.6.sp)
    val Text = DsType.Body.copy(fontSize = 15.sp, lineHeight = 23.25.sp, color = DsColors.T2)
}

private const val STAGE = WhatsNewArt.STAGE_W.toFloat() / WhatsNewArt.STAGE_H

/**
 * The tour as drawn: [data] from the server, on page [at] (the last page is
 * the recap). Stateless, for screenshot tests.
 */
@Composable
fun WhatsNewScreen(data: WhatsNew, at: Int, onGo: (Int) -> Unit = {}, onClose: (WhatsNewClose) -> Unit = {}) = DsTheme {
    val steps = data.steps
    val n = steps.size + 1
    val page = at.coerceIn(0, n - 1)
    val last = page == n - 1
    val step = steps.getOrNull(page)
    val swipe = with(LocalDensity.current) { 55.dp.toPx() }
    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .background(DsColors.Bg0)
            // Nothing under the tour gets a touch while it is up.
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = {})
            .pointerInput(page, n) {
                var dx = 0f
                detectHorizontalDragGestures(
                    onDragStart = { dx = 0f },
                    onDragEnd = { swipeTarget(page, n, dx, swipe).let { if (it != page) onGo(it) } },
                    onHorizontalDrag = { change, amount -> dx += amount; change.consume() },
                )
            },
    ) {
        val high = maxHeight
        // A phone held sideways too: side by side, tight.
        val sideways = maxHeight <= 520.dp && maxWidth >= 600.dp
        val wide = maxWidth >= TourDimens.WideFrom || sideways
        val frame = @Composable { m: Modifier ->
            TourFrame(if (last) "In this update" else step?.artTitle?.ifEmpty { step.tag }.orEmpty(), m) {
                val stage = Modifier.fillMaxWidth().aspectRatio(STAGE)
                if (last) Recap(steps, onGo, if (wide) Modifier.fillMaxWidth() else stage) else ArtStage(step?.art.orEmpty(), stage)
            }
        }
        Column(Modifier.fillMaxSize()) {
            TourTop(data.version, showSkip = !last, wide = wide, onSkip = { onClose(WhatsNewClose.Skip) })
            if (wide) Row(Modifier.weight(1f).fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                TourCopy(steps, page, wide = !sideways, Modifier.weight(TourDimens.COPY_SHARE).fillMaxHeight())
                BoxWithConstraints(Modifier.weight(1f - TourDimens.COPY_SHARE).fillMaxHeight().padding(start = DsDimens.S2, end = if (sideways) DsDimens.S4 else TourDimens.PadEndWide), contentAlignment = Alignment.Center) {
                    frame(Modifier.width(minOf(maxWidth, TourDimens.FrameMax, (maxHeight - TourDimens.Bar) * STAGE)))
                }
            } else {
                // As wide as the screen, and no higher than its share of it.
                BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S4), contentAlignment = Alignment.TopCenter) {
                    frame(Modifier.width(minOf(maxWidth, (high * TourDimens.ART_SHARE - TourDimens.Bar) * STAGE)))
                }
                TourCopy(steps, page, wide = false, Modifier.weight(1f).fillMaxWidth())
            }
            TourFoot(page, n, wide, sideways, onGo = onGo, onDone = { onClose(WhatsNewClose.Done) })
        }
    }
}

/** The step's words, fading in as the page turns. */
@Composable
private fun TourCopy(steps: List<WhatsNewStep>, page: Int, wide: Boolean, modifier: Modifier) = AnimatedContent(
    targetState = page,
    transitionSpec = { fadeIn(tween(DsMotion.Enter)) togetherWith fadeOut(tween(DsMotion.Fast)) },
    label = "whatsnew-copy",
    modifier = modifier,
) { p ->
    val pad = if (wide) Modifier.padding(start = TourDimens.PadStartWide, end = DsDimens.HField, top = DsDimens.S4, bottom = DsDimens.S4) else Modifier.padding(horizontal = DsDimens.S5, vertical = DsDimens.S4)
    Box(Modifier.fillMaxSize(), contentAlignment = if (wide) Alignment.CenterStart else Alignment.TopStart) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).then(pad)) {
            val s = steps.getOrNull(p)
            if (s == null) {
                Eyebrow("That is everything", null)
                Title("You are up to date", wide)
                Body("This shows once after each update. You can open it again any time from Settings, under What's new.")
            } else {
                Eyebrow(s.tag.ifEmpty { "New" }, s.version.takeIf { it.isNotEmpty() }?.let { "new in $it" })
                Title(s.title, wide)
                Body(s.body)
                if (s.keys.isNotEmpty()) Keys(s, wide)
            }
        }
    }
}

@Composable
private fun TourTop(version: String, showSkip: Boolean, wide: Boolean, onSkip: () -> Unit) {
    val side = if (wide) DsDimens.S6 else DsDimens.S4
    Row(Modifier.fillMaxWidth().padding(start = side, end = side - dsGhostLead(), top = DsDimens.S3, bottom = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        CrundiMark(size = TourDimens.Mark)
        CrundiWord(TourDimens.Word)
        if (version.isNotEmpty()) DsTag(version)
        Spacer(Modifier.weight(1f))
        // Hidden on the recap, keeping its room so the bar does not jump.
        DsButton("Skip", { if (showSkip) onSkip() }, Modifier.alpha(if (showSkip) 1f else 0f), variant = DsButtonVariant.Ghost, small = true)
    }
}

/** The window round the animation: its name, then what it holds. */
@Composable
private fun TourFrame(title: String, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Column(modifier.clip(DsDimens.ShapeCard).background(DsColors.Bg1).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)) {
        Box(Modifier.fillMaxWidth().height(TourDimens.Bar).padding(horizontal = DsDimens.S4), contentAlignment = Alignment.CenterStart) {
            Text(title, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        content()
    }
}

/**
 * The step's animation in a WebView with no scripts, no network and no
 * touches, laid out at the box's width and its 640 x 400 stage scaled to it.
 * In previews and screenshot tests (no WebView there) a still placeholder.
 */
@Composable
private fun ArtStage(art: String, modifier: Modifier) {
    BoxWithConstraints(modifier.background(DsColors.Bg1)) {
        val scale = maxWidth.value / WhatsNewArt.STAGE_W
        if (LocalInspectionMode.current) {
            Box(Modifier.matchParentSize(), contentAlignment = Alignment.Center) { DsIcon("play", size = DsDimens.IconXl, tint = DsColors.T3) }
            return@BoxWithConstraints
        }
        if (art.isEmpty()) return@BoxWithConstraints
        val html = remember(art, scale) { WhatsNewArt.page(art, scale) }
        AndroidView(
            factory = { c -> artView(c) },
            update = { wv -> if (wv.tag != html) { wv.tag = html; wv.loadDataWithBaseURL(null, html, "text/html", "utf-8", null) } },
            onRelease = { wv -> runCatching { wv.stopLoading(); (wv.parent as? ViewGroup)?.removeView(wv); wv.destroy() } },
            modifier = Modifier.matchParentSize(),
        )
        // Over the frame: its touches are the tour's (swipes), never the page's.
        Box(Modifier.matchParentSize().pointerInput(Unit) {})
    }
}

@SuppressLint("ClickableViewAccessibility")
private fun artView(c: android.content.Context): WebView = WebView(c).apply {
    setBackgroundColor(android.graphics.Color.parseColor(WhatsNewArt.PALETTE.getValue("--bg-secondary")))
    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    settings.apply {
        javaScriptEnabled = false
        blockNetworkLoads = true
        allowFileAccess = false
        allowContentAccess = false
        domStorageEnabled = false
        setSupportZoom(false)
        builtInZoomControls = false
        displayZoomControls = false
        // CSS pixels are dp: the stage's scale is worked out from the box's width.
        useWideViewPort = false
        loadWithOverviewMode = false
    }
    isFocusable = false
    isFocusableInTouchMode = false
    isClickable = false
    isLongClickable = false
    isVerticalScrollBarEnabled = false
    isHorizontalScrollBarEnabled = false
    overScrollMode = View.OVER_SCROLL_NEVER
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    setOnTouchListener { _, _ -> true }
    webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
        // Nothing is fetched: the page is self-contained.
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            if (request.url.scheme == "data") null else WebResourceResponse("text/plain", "utf-8", java.io.ByteArrayInputStream(ByteArray(0)))
    }
}

/** The recap's list: every step, ticked; a tap goes back to it. */
@Composable
private fun Recap(steps: List<WhatsNewStep>, onGo: (Int) -> Unit, modifier: Modifier) {
    Column(modifier.verticalScroll(rememberScrollState())) {
        steps.forEachIndexed { i, s ->
            if (i > 0) Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
            Row(
                Modifier.fillMaxWidth().clickable(role = Role.Button) { onGo(i) }.heightIn(min = DsDimens.HRow).padding(horizontal = DsDimens.S4, vertical = DsDimens.S2),
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S3), verticalAlignment = Alignment.CenterVertically,
            ) {
                DsIcon("check", size = DsDimens.BtnIcon, tint = DsColors.Ok)
                Column {
                    Text(s.title, style = DsType.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (s.tag.isNotEmpty()) Text(s.tag, style = DsType.Meta.copy(color = DsColors.T2))
                }
            }
        }
    }
}

@Composable
private fun Eyebrow(tag: String, note: String?) {
    Row(Modifier.padding(bottom = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Text(tag, style = DsType.Hint, modifier = Modifier.alignByBaseline())
        if (note != null) Text(note, style = DsType.Hint.copy(color = DsColors.T3), modifier = Modifier.alignByBaseline())
    }
}

@Composable
private fun Title(text: String, wide: Boolean) = Text(text, style = if (wide) TourDimens.TitleWide else TourDimens.Title, modifier = Modifier.padding(bottom = if (wide) DsDimens.S3 else DsDimens.S2))

@Composable
private fun Body(text: String) = Text(text, style = TourDimens.Text, modifier = Modifier.widthIn(max = TourDimens.TextMaxW).padding(bottom = DsDimens.S4))

/** The keys rows: a key, or a word such as "Ask", then what it does. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Keys(s: WhatsNewStep, wide: Boolean) {
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        for (k in s.keys.take(5)) Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            FlowRow(Modifier.width(if (wide) TourDimens.KeysWide else TourDimens.Keys), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                for (key in k.keys) DsKeycap(key)
            }
            Text(k.text, style = if (wide) DsType.Hint else TourDimens.KeyText, modifier = Modifier.weight(1f))
        }
    }
}

/** The dots, then Back and Next (Done on the recap); wide, all of it in one line with where in the tour this is. */
@Composable
private fun TourFoot(at: Int, n: Int, wide: Boolean, tight: Boolean, onGo: (Int) -> Unit, onDone: () -> Unit) {
    val last = at == n - 1
    val dots = @Composable {
        Row(horizontalArrangement = Arrangement.spacedBy(TourDimens.Dot), verticalAlignment = Alignment.CenterVertically) {
            for (i in 0 until n) {
                val w by animateDpAsState(if (i == at) TourDimens.DotOn else TourDimens.Dot, label = "whatsnew-dot")
                Box(
                    Modifier.width(w).height(TourDimens.Dot).background(if (i == at) DsColors.T1 else if (i < at) DsColors.T3 else DsColors.Bg3, RoundedCornerShape(50))
                        .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClickLabel = "Step ${i + 1}") { onGo(i) },
                )
            }
        }
    }
    val back = @Composable { m: Modifier -> DsButton("Back", { onGo(at - 1) }, m.alpha(if (at == 0) 0f else 1f), icon = "chevron-left", enabled = at > 0, touch = !wide) }
    val next = @Composable { m: Modifier -> DsButton(if (last) "Done" else "Next", { if (last) onDone() else onGo(at + 1) }, m, variant = DsButtonVariant.Primary, icon = if (last) "check" else null, iconEnd = if (last) null else "chevron-right", touch = !wide) }
    if (wide) Row(
        Modifier.fillMaxWidth().padding(start = if (tight) DsDimens.S5 else TourDimens.PadStartWide, end = if (tight) DsDimens.S4 else TourDimens.PadEndWide, top = DsDimens.S2, bottom = if (tight) DsDimens.S2 else DsDimens.S5),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S4),
    ) {
        dots()
        Text("${at + 1} / $n", style = DsType.Meta.merge(DsType.Figures))
        Spacer(Modifier.weight(1f))
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            back(Modifier.heightIn(min = DsDimens.HField))
            next(Modifier.heightIn(min = DsDimens.HField))
        }
    } else Column(
        Modifier.fillMaxWidth().padding(horizontal = DsDimens.S4).padding(top = DsDimens.S3, bottom = DsDimens.S4),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        dots()
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) { if (at > 0) back(Modifier); next(Modifier.weight(1f)) }
    }
}

/** Where a swipe of [dx] pixels goes from page [at] of [n]: left for the next, right for the one before. */
internal fun swipeTarget(at: Int, n: Int, dx: Float, threshold: Float): Int = when {
    dx < -threshold && at < n - 1 -> at + 1
    dx > threshold && at > 0 -> at - 1
    else -> at
}
