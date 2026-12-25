package mv.obitech.crundi.voice

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.theme.DsColors
import kotlin.math.hypot
import mv.obitech.crundi.ui.theme.DsDimens

/**
 * Cru's state in its colours (design system, "Cru is the one place with full colour"): listening sky to
 * indigo, thinking violet to #4f46e5, speaking green to sky, waking indigo, asleep --t3, offline --warn, a
 * problem --bad. [from] and [to] are the mic's fill and the contour rings' two colours; [dot] the header's.
 */
enum class CruTone(val from: Color, val to: Color, val word: String) {
    Listening(DsColors.CruListen, DsColors.CruListenDeep, "Listening"),
    /** Keyboard mode waiting for typing: the mic is stopped, so never "Listening" (owner, 18 Dec); the listen tone. */
    Ready(DsColors.CruListen, DsColors.CruListenDeep, "Ready"),
    Thinking(DsColors.CruThink, DsColors.Brand2, "Thinking"),
    Speaking(DsColors.CruSpeak, DsColors.CruListen, "Speaking"),
    Waking(DsColors.Brand1, DsColors.Brand2, "Waking"),
    Asleep(DsColors.T3, DsColors.T3, "Asleep"),
    Offline(DsColors.Warn, DsColors.Warn, "Offline"),
    Problem(DsColors.Bad, DsColors.Bad, "Unavailable");

    val dot: Color get() = from

    companion object {
        fun of(ui: VoiceUi, phase: Phase): CruTone = when {
            ui.needsMic || ui.blocked.isNotEmpty() -> Problem
            // No voice here (no Deepgram key, or its limit reached): Unavailable, but a typed turn still shows, and
            // not on the kid screen (F73; the web's noVoice).
            ui.noVoice && ui.kid?.on != true && phase != Phase.Thinking && phase != Phase.Speaking -> Problem
            ui.state.offline && ui.kid?.on != true && phase != Phase.Ended -> Offline
            ui.keyboard && (phase == Phase.Listening || phase == Phase.Starting) -> Ready
            else -> when (phase) {
                Phase.Starting -> Waking
                Phase.Listening -> Listening
                Phase.Thinking -> Thinking
                Phase.Speaking -> Speaking
                Phase.Ended -> Asleep
            }
        }
    }
}

/** Holding the mic (docs/build/redesign-5.md O4), the chat composer's gesture and numbers (ChatVoice). */
object CruHold {
    /** Held this long, the press is push to talk; shorter, a tap. */
    const val HOLD_MS = mv.obitech.crundi.ui.chats.ChatVoice.HOLD_MS
    /** Slid this far (dp) off the mic, letting go cancels. */
    const val CANCEL_DP = 80f
    /** Let go: a moment for the last words before what was heard is asked (crundi-voice.js pttRelease). */
    const val SEND_AFTER_MS = 700L

    enum class Release { Tap, Send, Cancel }

    /** What letting go does: a short press is a tap; a hold sends, unless slid [CANCEL_DP] off the mic. */
    fun release(heldMs: Long, slidDp: Float): Release = when {
        heldMs < HOLD_MS -> Release.Tap
        slidDp >= CANCEL_DP -> Release.Cancel
        else -> Release.Send
    }

    fun overCancel(slidDp: Float): Boolean = slidDp >= CANCEL_DP
}

/**
 * The mic (docs/build/redesign-5.md 3.6): 56 round, a radial fill in the state's colours with two soft rings
 * (6 and 12 out, at 12% and 7%), the only round filled button in Crundi. The rings follow the shown level
 * through the gate ([motion]), still otherwise and under reduced motion. Unavailable: 40%.
 *
 * A tap is today's tapMic ([onTap]); held past [CruHold.HOLD_MS] it listens while held ([onHoldStart]),
 * letting go sends ([onHoldEnd] false) and sliding [CruHold.CANCEL_DP] off it cancels ([onHoldEnd] true).
 */
@Composable
fun CruMic(
    tone: CruTone,
    motion: CruMotionState?,
    still: Boolean,
    label: String,
    onTap: () -> Unit,
    onHoldStart: () -> Unit,
    onHoldSlide: (Boolean) -> Unit,
    onHoldEnd: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    holding: Boolean = false,
) {
    val spec = if (still) snap() else tween<Color>(240)
    val from by animateColorAsState(tone.from, spec, label = "cru-mic-from")
    val to by animateColorAsState(tone.to, spec, label = "cru-mic-to")
    var pressed by remember { mutableStateOf(false) }
    val scale = if (pressed && !still) 0.96f else 1f
    val tap by rememberUpdatedState(onTap)
    val start by rememberUpdatedState(onHoldStart)
    val slide by rememberUpdatedState(onHoldSlide)
    val end by rememberUpdatedState(onHoldEnd)
    val slop = LocalViewConfiguration.current.touchSlop
    Box(
        modifier
            .size(MIC_TOUCH.dp)
            .then(if (motion != null) Modifier.cruMicOnScreen(motion) else Modifier)
            .alpha(if (enabled) 1f else 0.4f)
            .semantics {
                contentDescription = label
                role = Role.Button
                onClick(label) { if (enabled) tap(); enabled }
            }
            .focusable(enabled)
            .then(if (!enabled) Modifier else Modifier.pointerInput(Unit) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    pressed = true
                    // A tap: up before the hold time. Moved well off first: a scroll, nothing. Neither: held (null).
                    val early = withTimeoutOrNull(CruHold.HOLD_MS) { tapOrMove(down.id, down.position, slop * 4) }
                    if (early == true) { pressed = false; tap(); return@awaitEachGesture }
                    if (early == false) { pressed = false; return@awaitEachGesture }
                    // Held: listen while held; slid off it, letting go cancels.
                    start()
                    var over = false
                    var last = down.position
                    var heldUntil = down.uptimeMillis + CruHold.HOLD_MS
                    while (true) {
                        val e = awaitPointerEvent(PointerEventPass.Main)
                        val ch = e.changes.firstOrNull { it.id == down.id } ?: break
                        last = ch.position
                        heldUntil = maxOf(heldUntil, ch.uptimeMillis)
                        val slid = hypot(last.x - down.position.x, last.y - down.position.y) / density
                        val now = CruHold.overCancel(slid)
                        if (now != over) { over = now; slide(now) }
                        if (ch.positionChange() != Offset.Zero) ch.consume()
                        if (!ch.pressed) { ch.consume(); break }
                    }
                    pressed = false
                    val slid = hypot(last.x - down.position.x, last.y - down.position.y) / density
                    // Held this long (past the hold time, so never a tap here): send, or cancel when slid off.
                    end(CruHold.release(heldMs = heldUntil - down.uptimeMillis, slidDp = slid) == CruHold.Release.Cancel)
                }
            }),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.fillMaxSize().graphicsLayer { scaleX = scale; scaleY = scale }) {
            // Read in the draw only: the gate's frames are draws.
            val lvl = if (still || motion == null) 0f else { motion.frame; motion.motion.shown }
            val r = MIC.dp.toPx() / 2f
            val grow = DsDimens.S1.toPx() * lvl
            drawCircle(from.copy(alpha = 0.07f), r + DsDimens.S3.toPx() + grow * 1.6f, center)
            drawCircle(DsColors.Bg0, r + DsDimens.S15.toPx() + grow, center)
            drawCircle(from.copy(alpha = 0.12f), r + DsDimens.S15.toPx() + grow, center)
            drawCircle(
                Brush.radialGradient(listOf(lerpWhite(from), to, to), center = Offset(center.x - r * 0.3f, center.y - r * 0.4f), radius = r * 1.6f),
                r, center,
            )
            if (holding) drawCircle(DsColors.Paper.copy(alpha = 0.18f), r, center)
        }
        DsIcon("mic", Modifier, size = MicIcon, tint = DsColors.Paper)
    }
}

/** Until the press ends (true) or moves more than [far] (false). */
private suspend fun androidx.compose.ui.input.pointer.AwaitPointerEventScope.tapOrMove(id: androidx.compose.ui.input.pointer.PointerId, from: Offset, far: Float): Boolean {
    while (true) {
        val e = awaitPointerEvent(PointerEventPass.Main)
        val ch = e.changes.firstOrNull { it.id == id } ?: return true
        if (!ch.pressed) { ch.consume(); return true }
        if ((ch.position - from).getDistance() > far) return false
    }
}

/** The fill's light side: the colour a third of the way to white (the mockup's #7dd3fc on sky). */
private fun lerpWhite(c: Color): Color = androidx.compose.ui.graphics.lerp(c, DsColors.Paper, 0.35f)

/** The mic, and the room its two rings take (12 out each side). */
const val MIC = 56
private const val MIC_TOUCH = 80

// ─── Its own sizes ───

private val MicIcon = 22.dp
