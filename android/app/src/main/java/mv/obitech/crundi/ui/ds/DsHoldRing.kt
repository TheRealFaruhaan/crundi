package mv.obitech.crundi.ui.ds

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.sp
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsType

/**
 * One slot of the hold ring: where it sits (degrees, 0 = right, 90 = down),
 * what it shows (words, or the set's arrow turned to point outwards) and the
 * key name it sends (as DsKey).
 */
@Immutable
data class DsRingSlot(val angle: Float, val label: String, val send: String, val arrow: Boolean = false)

/**
 * The eight slots (the web's RADIAL_SLOTS): the arrows on the four sides,
 * Esc, Tab, Ctrl C and Enter on the diagonals.
 */
val DsRingSlots: List<DsRingSlot> = listOf(
    DsRingSlot(-90f, "Up", "ArrowUp", arrow = true),
    DsRingSlot(90f, "Down", "ArrowDown", arrow = true),
    DsRingSlot(180f, "Left", "ArrowLeft", arrow = true),
    DsRingSlot(0f, "Right", "ArrowRight", arrow = true),
    DsRingSlot(-135f, "Esc", "Escape"),
    DsRingSlot(-45f, "Tab", "Tab"),
    DsRingSlot(135f, "Ctrl C", "ctrl+c"),
    DsRingSlot(45f, "Enter", "Enter"),
)

/**
 * Which slot a finger at `p` points to, from the ring's `center`: the nearest
 * by angle; none (null) within 30 of the 80 from the middle, where letting go
 * cancels. `radiusPx` is DsDimens.RingOut in px.
 */
fun dsRingPick(center: Offset, p: Offset, radiusPx: Float, slots: List<DsRingSlot> = DsRingSlots): Int? {
    val d = p - center
    if (d.getDistance() < radiusPx * DsDimens.RingDeadShare) return null
    val ang = atan2(d.y, d.x)
    var best = Float.MAX_VALUE
    var at = 0
    slots.forEachIndexed { i, s ->
        val sa = Math.toRadians(s.angle.toDouble()).toFloat()
        var diff = abs(ang - sa)
        if (diff > PI.toFloat()) diff = 2 * PI.toFloat() - diff
        if (diff < best) { best = diff; at = i }
    }
    return at
}

/**
 * The hold ring (the web's ds-ring) over a terminal: eight 48 slots, radius
 * 12, --bg2 with --line-2, mono 11 / 500, 80 out from the finger at `center`
 * (px, in this box); the slot under the finger (`active`) takes the primary
 * look (--t1 fill, --bg0 text, its --line-2 edge kept) and grows to 1.2, all in
 * 120 ms; the middle is a 36 dashed --t3 circle. The ring fades in over 120 ms
 * when it opens. Under reduced motion it opens at once and the slots change at
 * once. It fills its box, which the caller lays over the terminal, and is
 * composed only while held.
 */
@Composable
fun DsHoldRing(center: Offset, active: Int?, modifier: Modifier = Modifier, slots: List<DsRingSlot> = DsRingSlots) {
    val density = LocalDensity.current
    val still = motionStill()
    val shown = remember { Animatable(if (still) 1f else 0f) }
    LaunchedEffect(Unit) { if (!still) shown.animateTo(1f, tween(DsMotion.Fast, easing = DsMotion.Ease)) }
    Box(modifier.fillMaxSize().graphicsLayer { alpha = shown.value }.clearAndSetSemantics { }) {
        val cx = with(density) { center.x.toDp() }
        val cy = with(density) { center.y.toDp() }
        Box(
            Modifier
                .offset(cx - DsDimens.RingMid / 2, cy - DsDimens.RingMid / 2)
                .size(DsDimens.RingMid)
                .drawBehind {
                    val w = DsDimens.Hairline.toPx() * 1.5f
                    drawCircle(DsColors.T3, radius = size.minDimension / 2 - w / 2, style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(DsDimens.RailDash.toPx() + DsDimens.S05.toPx() / 2, DsDimens.RailDash.toPx()))))
                },
        )
        slots.forEachIndexed { i, s ->
            val a = Math.toRadians(s.angle.toDouble())
            val x = cx + DsDimens.RingOut * cos(a).toFloat()
            val y = cy + DsDimens.RingOut * sin(a).toFloat()
            RingSlot(s, active == i, Modifier.offset(x - DsDimens.RingSlot / 2, y - DsDimens.RingSlot / 2))
        }
    }
}

@Composable
private fun RingSlot(s: DsRingSlot, on: Boolean, modifier: Modifier) {
    val still = motionStill()
    val scale by animateFloatAsState(if (on) DsDimens.RingOnScale else 1f, if (still) snap() else tween(DsMotion.Fast, easing = DsMotion.Ease), label = "ds-ring")
    val fill by animateColorAsState(if (on) DsColors.T1 else DsColors.Bg2, if (still) snap() else tween(DsMotion.Fast, easing = DsMotion.Ease), label = "ds-ring-fill")
    val fg by animateColorAsState(if (on) DsColors.Bg0 else DsColors.T1, if (still) snap() else tween(DsMotion.Fast, easing = DsMotion.Ease), label = "ds-ring-fg")
    Box(
        modifier
            .size(DsDimens.RingSlot)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .background(fill, DsDimens.ShapeRingSlot)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeRingSlot),
        contentAlignment = Alignment.Center,
    ) {
        // The arrow points away from the middle: arrow-up turned by the slot's angle plus a quarter.
        if (s.arrow) DsIcon("arrow-up", Modifier.rotate(s.angle + 90f), size = DsDimens.RingArrow, tint = fg)
        else Text(s.label, style = DsType.MonoSmall.copy(color = fg, fontSize = 11.sp), maxLines = 1, softWrap = false)
    }
}

