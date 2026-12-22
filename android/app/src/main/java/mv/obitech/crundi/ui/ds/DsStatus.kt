package mv.obitech.crundi.ui.ds

import androidx.compose.animation.core.KeyframesSpec
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsType

/** What a status dot says. Never colour alone: words beside it, or `label`. */
enum class DsDotKind {
    /** Running, connected, done well. */
    Ok,
    /** Waiting on you, a warning. */
    Warn,
    /** Failed, stopped by an error. */
    Bad,
    /** Nothing happening. */
    Idle,
    /** Closed while idle: hollow. */
    Parked,
    /** Something to know, neither good nor bad (a widget chip's "info" tone): --t2. */
    Info,
    /** Something new to read (the web's ds-dot--unread: a department's result, a return not yet read): the accent. */
    Unread,
}

/**
 * A status dot: 6 round. `rail` is the rail's version, 8 with a 2 wide ring
 * of the page colour round it. `live` pulses it (a working chat only): down
 * to 35% and back in 1.6 s, each half eased forward as the web's is. It
 * stands still under reduced motion and in screenshots.
 *
 * A live dot moves for as long as it is composed, seen or not. Its frames are
 * draws only (the value is read where it is drawn, nothing recomposes), but
 * put it where what is off the screen is not composed (a lazy list), and
 * pass `live` only for what is on the screen and working.
 *
 * `label` is what a screen reader says ("Running"). Leave it null when words
 * beside the dot say the same. `ring` is the rail form's ring: the colour of
 * what the dot sits on (--bg0 by default; the project rail's is --bg1).
 */
@Composable
fun DsStatusDot(
    kind: DsDotKind,
    modifier: Modifier = Modifier,
    rail: Boolean = false,
    live: Boolean = false,
    label: String? = null,
    ring: Color = DsColors.Bg0,
) {
    val colour = when (kind) {
        DsDotKind.Ok -> DsColors.Ok
        DsDotKind.Warn -> DsColors.Warn
        DsDotKind.Bad -> DsColors.Bad
        DsDotKind.Idle, DsDotKind.Parked -> DsColors.T3
        DsDotKind.Info -> DsColors.T2
        DsDotKind.Unread -> DsColors.Accent
    }
    // The State itself, read in the layer block below: a frame of the pulse is then a draw, not a recomposition.
    val pulse: State<Float>? = if (live && !motionStill()) {
        rememberInfiniteTransition(label = "ds-dot").animateFloat(
            initialValue = 1f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(dsLivePulse(), RepeatMode.Restart),
            label = "ds-dot-alpha",
        )
    } else null
    val said = if (label != null) Modifier.semantics { contentDescription = label; role = Role.Image } else Modifier.clearAndSetSemantics { }
    val dot = Modifier
        .size(if (rail) DsDimens.DotRail else DsDimens.Dot)
        .then(if (pulse != null) Modifier.graphicsLayer { alpha = pulse.value } else Modifier)
        .then(
            if (kind == DsDotKind.Parked) Modifier.border(DsDimens.DotParkedBorder, colour, CircleShape)
            else Modifier.background(colour, CircleShape),
        )
    if (rail) {
        Box(modifier.then(said).background(ring, CircleShape).padding(DsDimens.DotRailRing)) { Box(dot) }
    } else {
        Box(modifier.then(said).then(dot))
    }
}

/** One pulse of the live dot, the web's keyframes: 1, .35 at half, 1, with the easing on each half (fast first, both ways). */
internal fun dsLivePulse(): KeyframesSpec<Float> = keyframes {
    durationMillis = DsMotion.LivePulse
    1f at 0 using DsMotion.Ease
    DsMotion.LiveLow at DsMotion.LivePulse / 2 using DsMotion.Ease
    1f at DsMotion.LivePulse
}

/**
 * The count on the inbox: the number on a --t1 fill, at least 16 wide.
 * Draws nothing at 0 or less.
 */
@Composable
fun DsCountBadge(count: Int, modifier: Modifier = Modifier) {
    if (count <= 0) return
    Box(
        modifier
            .heightIn(min = DsDimens.CountH)
            .defaultMinSize(minWidth = DsDimens.CountH)
            .background(DsColors.T1, DsDimens.ShapeCount)
            .padding(horizontal = DsDimens.CountPadH),
        contentAlignment = Alignment.Center,
    ) {
        Text(count.toString(), style = DsType.Count, maxLines = 1, softWrap = false)
    }
}

/**
 * The spinner: 12 round, a 1.5 ring with its top quarter lit, one turn in
 * 0.9 s. `onPrimary` is its colours inside a primary button. It stands still
 * under reduced motion and in screenshots (an endless animation never lets a
 * test go idle). Decoration: the words beside it say what is happening.
 *
 * It turns for as long as it is composed, seen or not. Its frames are draws
 * only (the angle is read where it is drawn, nothing recomposes), but show it
 * only while the thing is running, and in a long list only in a lazy one, so
 * what is off the screen is not composed.
 */
@Composable
fun DsSpinner(modifier: Modifier = Modifier, onPrimary: Boolean = false) {
    val track: Color = if (onPrimary) DsColors.SpinTrackOnPrimary else DsColors.Line2
    val head: Color = if (onPrimary) DsColors.Bg0 else DsColors.T1
    // The State itself, read in the layer block: a frame of the turn is a draw, not a recomposition.
    val turn: State<Float>? = if (!motionStill()) {
        rememberInfiniteTransition(label = "ds-spin").animateFloat(
            initialValue = 0f,
            targetValue = 360f,
            animationSpec = infiniteRepeatable(tween(DsMotion.Spin, easing = LinearEasing), RepeatMode.Restart),
            label = "ds-spin-turn",
        )
    } else null
    Canvas(modifier.size(DsDimens.Spin).graphicsLayer { rotationZ = turn?.value ?: 0f }.clearAndSetSemantics { }) {
        val w = DsDimens.SpinStroke.toPx()
        val inset = w / 2
        val box = Size(size.width - w, size.height - w)
        val at = Offset(inset, inset)
        drawArc(track, 0f, 360f, useCenter = false, topLeft = at, size = box, style = Stroke(w))
        drawArc(head, -135f, 90f, useCenter = false, topLeft = at, size = box, style = Stroke(w, cap = StrokeCap.Butt))
    }
}
