package mv.obitech.crundi.voice

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.BlurMaskFilter
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.movableContentOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import mv.obitech.crundi.Servers
import mv.obitech.crundi.Notifier
import mv.obitech.crundi.MainActivity
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion

/**
 * Cru inside the app on a tablet (O2; build spec 3.2, 3.3): floating from the mark, or docked as a column at
 * the shell's right edge. A phone opens the full-screen VoiceActivity instead, as today.
 *
 * The shell asks [CruForms] for the form on every change (Cru opened, the dock button, a rotation or a
 * resize; no polling) and draws the frame; the screen inside is one [CruScreen] that moves between the two
 * frames (movableContentOf) so a form switch keeps the session, the mic, the turn and the draft (D1).
 *
 * Kept per device in the app's prefs ("crundi"): `cru.dock` (docked or not) and `cru.w` (the docked width).
 */
@Stable
class CruHostState(private val prefs: SharedPreferences?, open: Boolean = false, dock: Boolean? = null, width: Int? = null) {
    /** Cru is open in the app (a tablet's floating or docked form). */
    var open by mutableStateOf(open)
        private set
    /** Docked chosen on this device; it floats anyway when there is no room (CruFormChoice.why). */
    var dock by mutableStateOf(dock ?: prefs?.getBoolean(PREF_DOCK, false) ?: false)
        private set
    /** The docked column's width (320 to 560). */
    var width by mutableIntStateOf(width ?: prefs?.getInt(PREF_W, CruForms.DOCK_W) ?: CruForms.DOCK_W)
        private set
    /**
     * Cru's screen (show_in_crundi) is showing (O9): the floating form grows to 580 × 760. Set by the screen
     * through CruScreen's onScreen ([rememberCruBody]).
     */
    var screen by mutableStateOf(false)

    fun show() { open = true }
    fun close() { open = false; screen = false }
    /** The mark: opens Cru, or closes it when it is open (docked too). */
    fun toggle() { if (open) close() else show() }

    /** The header's dock button: docked or floating, kept for this device. */
    fun toggleDock() {
        dock = !dock
        prefs?.edit()?.putBoolean(PREF_DOCK, dock)?.apply()
    }

    /** The splitter moved the column to [w] (already in range); kept when the drag ends ([save]). */
    fun resize(w: Int, save: Boolean) {
        width = w
        if (save) prefs?.edit()?.putInt(PREF_W, w)?.apply()
    }

    companion object {
        const val PREFS = "crundi"
        const val PREF_DOCK = "cru.dock"
        const val PREF_W = "cru.w"
    }
}

@Composable
fun rememberCruHost(open: Boolean = false, dock: Boolean? = null): CruHostState {
    val ctx = LocalContext.current
    return remember { CruHostState(ctx.getSharedPreferences(CruHostState.PREFS, Context.MODE_PRIVATE), open, dock) }
}

/**
 * Asks from outside the composition to open Cru in the app's own form (O2): Hey Cru, a notification of Cru's
 * reports, Share and the side key, while the app's window is in front on a tablet. The shell takes each ask
 * once ([take]); something shared waits for the in-app screen ([takeShares]). With the app not in front, or a
 * phone, those open the full-screen VoiceActivity as before.
 */
object CruAsks {
    private val pending = MutableStateFlow(false)
    val asked: StateFlow<Boolean> = pending
    /** Counts the asks, so a Cru already open in the app wakes on one (Hey Cru while it sleeps). */
    private val asks = MutableStateFlow(0)
    val wakes: StateFlow<Int> = asks
    fun open() { pending.value = true; asks.value++ }
    /** True once per ask. */
    fun take(): Boolean = pending.value.also { pending.value = false }

    /** The main window while it is resumed (MainActivity), else null. */
    @Volatile private var front: java.lang.ref.WeakReference<android.app.Activity>? = null
    /**
     * The main window paused and not yet stopped: an activity started over it (VoiceActivity from a notification
     * or a shortcut) is created after its onPause and before its onStop (UAT F21), so for that moment it counts
     * as in front for the hand-over. Gone at onStop (Home, another app), so nothing else sees it.
     */
    @Volatile private var leaving: java.lang.ref.WeakReference<android.app.Activity>? = null
    fun front(a: android.app.Activity, resumed: Boolean) {
        if (resumed) { front = java.lang.ref.WeakReference(a); leaving = null }
        else if (front?.get() === a) { front = null; leaving = java.lang.ref.WeakReference(a) }
    }
    /** The main window has stopped: it no longer counts for a hand-over. */
    fun stopped(a: android.app.Activity) { if (leaving?.get() === a) leaving = null }

    /** The app's main window is in front and wide enough for Cru's own forms (641 dp and up). */
    fun inAppForm(): Boolean = wide(front?.get())

    /** For VoiceActivity's onCreate: the main window is in front, or was until this activity started over it. */
    fun handOver(): Boolean = inAppForm() || wide(leaving?.get())

    private fun wide(a: android.app.Activity?): Boolean = a != null && !a.isFinishing && a.resources.configuration.screenWidthDp >= CruForms.PHONE_BELOW

    /**
     * Asked to open in the chat view (a notification of Cru's unheard reports, UAT F21): counted, so a Cru
     * already composed (whose controller read the choice when it began) switches to it too.
     */
    private val chatAsks = MutableStateFlow(0)
    val chats: StateFlow<Int> = chatAsks
    fun openChat() { chatAsks.value++; open() }

    /** Open Cru in the app when it is in front on a tablet: true when taken, false to open the Activity instead. */
    fun openInApp(): Boolean { if (!inAppForm()) return false; open(); return true }

    /** Kid Cru's question for the parent, where it is answered: Approvals in the app, as its notification opens it. */
    fun openApprovals(ctx: Context) {
        val server = Servers.current(ctx)?.id ?: return
        val i = Intent(ctx, MainActivity::class.java).setAction("open:$server:/approvals")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(Notifier.EXTRA_SERVER, server).putExtra(Notifier.EXTRA_PATH, "/approvals")
        runCatching { ctx.startActivity(i) }
    }

    /** Files or text shared into Cru, for the in-app screen to attach. */
    class Shared(val uris: List<android.net.Uri>, val text: String)
    private val shares = MutableStateFlow<List<Shared>>(emptyList())
    val shared: StateFlow<List<Shared>> = shares
    fun share(s: Shared) { shares.value = shares.value + s }
    fun takeShares(): List<Shared> = shares.value.also { shares.value = emptyList() }

    /** What a Share intent carries, or null when it is not one (VoiceActivity.shared reads it the same way). */
    fun sharedOf(i: android.content.Intent?): Shared? {
        if (i == null || (i.action != android.content.Intent.ACTION_SEND && i.action != android.content.Intent.ACTION_SEND_MULTIPLE)) return null
        val uris = ArrayList<android.net.Uri>()
        @Suppress("DEPRECATION")
        if (i.action == android.content.Intent.ACTION_SEND_MULTIPLE) i.getParcelableArrayListExtra<android.net.Uri>(android.content.Intent.EXTRA_STREAM)?.let { uris += it }
        else (i.getParcelableExtra<android.os.Parcelable>(android.content.Intent.EXTRA_STREAM) as? android.net.Uri)?.let { uris += it }
        // Some apps put what they share only in the clip.
        if (uris.isEmpty()) i.clipData?.let { c -> for (n in 0 until c.itemCount) c.getItemAt(n).uri?.let { uris += it } }
        val text = if (uris.isEmpty()) i.getCharSequenceExtra(android.content.Intent.EXTRA_TEXT)?.toString().orEmpty() else ""
        val subject = i.getStringExtra(android.content.Intent.EXTRA_SUBJECT).orEmpty()
        val t = if (subject.isNotBlank() && text.isNotBlank() && !text.contains(subject)) "$subject: $text" else text
        return Shared(uris, t).takeIf { uris.isNotEmpty() || t.isNotBlank() }
    }
}

/**
 * What the shell needs to draw Cru on a tablet: the state, the usage sample for the rings, and the screen
 * itself ([rememberCruBody]), which moves between the frames.
 */
class CruShell(
    val state: CruHostState,
    val usage: UsageSample?,
    val body: @Composable (CruFormChoice, UsageSample?, Modifier) -> Unit,
)

/** The one CruScreen of the app's window: moved, never rebuilt, when the form changes (D1). */
@Composable
fun rememberCruBody(state: CruHostState, api: mv.obitech.crundi.api.CrundiClient? = null): @Composable (CruFormChoice, UsageSample?, Modifier) -> Unit {
    // The draft of the server [api] talks to (C1): read when Cru opens, written on every change.
    val ctx = LocalContext.current
    val draft = remember(api) { api?.let { CruDraft.of(ctx, it) } }
    val draftNow by rememberUpdatedState(draft)
    return remember(state) {
        movableContentOf { choice: CruFormChoice, usage: UsageSample?, modifier: Modifier ->
            val d = draftNow
            CruScreen(
                form = choice.form,
                onDock = if (choice.form == CruForm.Phone) null else state::toggleDock,
                dockWhy = choice.dockWhy,
                onClose = state::close,
                usage = usage,
                modifier = modifier,
                draft = remember(d) { d?.load() },
                onDraft = { t -> d?.let { if (t.isEmpty()) it.clear() else it.save(t) } },
                // Cru's screen showing: the floating form grows to 580 x 760 (O9).
                onScreen = { state.screen = it },
            )
        }
    }
}

/** The frames' sizes (build spec 3.2, 3.3), the web's shl-cru-float and shl-cru-dock. */
object CruFrame {
    val FloatW = 400.dp
    val FloatMaxH = 600.dp
    /** With Cru's screen showing (O9). */
    val ScreenW = 580.dp
    val ScreenMaxH = 760.dp
    /** What the floating form leaves of the window's height. */
    val FloatSpare = 60.dp
    /** From the window's left edge and its top (under the 44 top bar, from the mark). */
    val FloatLeft = 10.dp
    val FloatTop = 52.dp
    val RFloat = 16.dp
    /** --shadow-cru: 0 18px 60px rgba(0,0,0,.6), the one large shadow. */
    val ShadowY = 18.dp
    val ShadowBlur = 60.dp
    val ShadowColor = DsColors.ShadowDeep
    val Split = CruForms.SPLIT.dp
    /** The splitter's handle while it is dragged (the workbench gutter's). */
    val HandleH = 36.dp
    val HandleW = 2.dp
}

/**
 * The floating form: 400 × min(600, window − 60) at (10, 52) over the workbench (580 × 760 with a screen),
 * --bg0, a --line-2 edge, radius 16, --shadow-cru. It fades in over 180 ms with a 4 drop (at once under reduced
 * motion), then stands still. Not modal: the app round it still takes touches. Esc and Back close it.
 */
@Composable
fun BoxScope.CruFloatFrame(shell: CruShell, choice: CruFormChoice) {
    val state = shell.state
    BackHandler { state.close() }
    val still = motionStill()
    val inspect = LocalInspectionMode.current
    val shown = remember { Animatable(if (inspect || still) 1f else 0f) }
    LaunchedEffect(Unit) { if (shown.value < 1f) shown.animateTo(1f, tween(DsMotion.Enter, easing = DsMotion.Ease)) }
    val shape = RoundedCornerShape(CruFrame.RFloat)
    BoxWithConstraints(Modifier.matchParentSize()) {
        val w = if (state.screen) CruFrame.ScreenW else CruFrame.FloatW
        val most = if (state.screen) CruFrame.ScreenMaxH else CruFrame.FloatMaxH
        val h = minOf(most, maxHeight - CruFrame.FloatSpare).coerceAtLeast(0.dp)
        val drop = with(LocalDensity.current) { DsDimens.MenuRise.toPx() }
        Box(
            Modifier
                .offset(CruFrame.FloatLeft, CruFrame.FloatTop)
                .size(minOf(w, maxWidth - CruFrame.FloatLeft * 2), h)
                .graphicsLayer { alpha = shown.value; translationY = (shown.value - 1f) * drop }
                .cruShadow(CruFrame.RFloat)
                .clip(shape)
                .background(DsColors.Bg0, shape)
                .border(DsDimens.Hairline, DsColors.Line2, shape)
                // Touches inside stay inside; Esc closes (D16).
                .pointerInput(Unit) { detectTapGestures { } }
                .onPreviewKeyEvent { e -> if (e.type == KeyEventType.KeyDown && e.key == Key.Escape) { state.close(); true } else false },
        ) { shell.body(choice, shell.usage, Modifier.fillMaxSize()) }
    }
}

/**
 * The docked form: a column at the shell's right edge under the top bar, full height, --bg1 with a hairline on
 * its left, after its own 6 splitter (drag 320 to 560, keeping the workbench 420; a double tap goes back to
 * 380). It never closes itself (O6); Esc gives focus back to the workbench (D16).
 */
@Composable
fun CruDockColumn(shell: CruShell, choice: CruFormChoice, windowDp: Int, railDp: Int) {
    val state = shell.state
    val focus = LocalFocusManager.current
    Row(Modifier.fillMaxHeight()) {
        CruSplitter(state, windowDp, railDp)
        Box(
            Modifier
                .width(CruForms.clampWidth(state.width, windowDp, railDp).dp)
                .fillMaxHeight()
                .background(DsColors.Bg1)
                .drawBehind { drawRect(DsColors.Line, size = size.copy(width = DsDimens.Hairline.toPx())) }
                .onPreviewKeyEvent { e -> if (e.type == KeyEventType.KeyDown && e.key == Key.Escape) { focus.clearFocus(); true } else false },
        ) { shell.body(choice, shell.usage, Modifier.fillMaxSize()) }
    }
}

/** The docked column's splitter: 6 wide, its handle in --t2 while dragged; a double tap resets the width. */
@Composable
private fun CruSplitter(state: CruHostState, windowDp: Int, railDp: Int) {
    var dragging by remember { mutableStateOf(false) }
    val density = LocalDensity.current
    val window by rememberUpdatedState(windowDp)
    val rail by rememberUpdatedState(railDp)
    var acc by remember { mutableStateOf(0f) }
    Box(
        Modifier.width(CruFrame.Split).fillMaxHeight()
            .semantics { contentDescription = "Resize Cru" }
            .pointerInput(Unit) {
                detectHorizontalDragGestures(
                    onDragStart = { dragging = true; acc = state.width.toFloat() },
                    onDragEnd = { dragging = false; state.resize(state.width, save = true) },
                    onDragCancel = { dragging = false },
                ) { c, dx ->
                    c.consume()
                    // Dragged left, the column grows.
                    acc -= with(density) { dx.toDp().value }
                    state.resize(CruForms.clampWidth(acc.toInt(), window, rail), save = false)
                }
            }
            .pointerInput(Unit) { detectTapGestures(onDoubleTap = { state.resize(CruForms.DOCK_W, save = true) }) },
        contentAlignment = Alignment.Center,
    ) {
        if (dragging) Box(Modifier.width(CruFrame.HandleW).height(CruFrame.HandleH).clip(CircleShape).background(DsColors.T2))
    }
}

/**
 * --shadow-cru under the floating form, drawn the way the menus' shadow is (DsCommon's dsFloatShadow): the
 * frame's own shape in black .6, 18 down, blurred by 60; before Android 9 the platform's shadow stands in.
 */
private fun Modifier.cruShadow(radius: Dp): Modifier =
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) shadow(CruFrame.ShadowBlur / 2, RoundedCornerShape(radius), ambientColor = DsColors.Ink, spotColor = DsColors.Ink)
    else drawWithCache {
        val sigma = CruFrame.ShadowBlur.toPx() / 2
        val paint = Paint().apply { color = CruFrame.ShadowColor }
        paint.asFrameworkPaint().maskFilter = BlurMaskFilter((sigma - .5f) / .57735f, BlurMaskFilter.Blur.NORMAL)
        val r = radius.toPx()
        val down = CruFrame.ShadowY.toPx()
        onDrawBehind { drawIntoCanvas { it.drawRoundRect(0f, down, size.width, size.height + down, r, r, paint) } }
    }
