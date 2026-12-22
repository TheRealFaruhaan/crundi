package mv.obitech.crundi.voice

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/**
 * Cru's chat view (owner, 18 Dec; docs/design-system.md, "Cru's chat view"): no field, so the usage goes in the
 * header as two thin bars, and the state shows as a glow behind the header. Both are still between changes.
 */
object CruHeadUsage {
    /** A bar's length: phone width's 56, the one form that has the bars. */
    val BarW: Dp = 56.dp
    val BarH: Dp = 3.dp
    val BarR: Dp = 1.5.dp
    /** Between the two bars. */
    val BarGap: Dp = 3.dp
    /** The pace tick: 1 wide, 7 high, centred on its bar. */
    val TickW: Dp = 1.dp
    val TickH: Dp = 7.dp
    /** The bars' drawing: both bars and the ticks' overhang (7 − 3) / 2 above the first and below the second. */
    val DrawH: Dp = (TickH - BarH) / 2 * 2 + BarH * 2 + BarGap
    /**
     * The glow: an ellipse centred at the header's top middle, its half-width half the panel's and its half-height
     * this, so it fades this deep from the header's top, past its bottom (the web's ellipse 50% 96px at 50% 0).
     */
    val GlowH: Dp = 96.dp
    const val GLOW_ALPHA = 0.22f
    const val GLOW_FADE_MS = 240

    /** One straightened piece of a ring: from [x0] to [x1] as fractions of the bar's length, in [color]. */
    data class Piece(val x0: Float, val x1: Float, val color: Color)

    /** A ring straightened: each arc from its angle (0 to 360 clockwise from 12) to the same fraction along the bar. */
    fun pieces(r: CruRings.Ring): List<Piece> =
        r.arcs.filter { it.a1 > it.a0 }.map { Piece((it.a0 / 360.0).toFloat(), (it.a1 / 360.0).toFloat(), CruRings.color(it)) }

    /** The pace tick's place along the bar (0 to 1), or null with no tick. */
    fun tick(r: CruRings.Ring): Float? = r.tick?.let { (it / 360.0).toFloat() }

    /** The glow's colour for a state: the tone's own (its dot), at 22%. */
    fun glow(tone: CruTone): Color = tone.dot.copy(alpha = GLOW_ALPHA)
}

/**
 * The usage in the header: the week's bar on top, the five hours' under it, the rings' segments, colours and pace
 * tick straightened (CruRings). A tap opens the usage sheet as the rings' does; its touch target is 48 high.
 * Only where the top bar's meters are not on screen (owner, 22 Dec): the phone's full screen, the bubble and the
 * side-key overlay; docked and floating Cru leave them out.
 */
@Composable
fun CruUsageBars(rings: CruRings.Model, onClick: (() -> Unit)?, modifier: Modifier = Modifier) {
    Box(
        modifier.fillMaxHeight()
            .semantics { contentDescription = "Usage. " + rings.label }
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClickLabel = "Usage", onClick = onClick) else Modifier)
            .padding(horizontal = DsDimens.S1),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(CruHeadUsage.BarW, CruHeadUsage.DrawH).testTag("cru-usage-bars")) {
            val over = ((CruHeadUsage.TickH - CruHeadUsage.BarH) / 2).toPx()
            bar(rings.week, over)
            bar(rings.five, over + (CruHeadUsage.BarH + CruHeadUsage.BarGap).toPx())
        }
    }
}

/** One bar at [top]: clipped to radius 1.5, its pieces, then the tick (--t1) centred on it. */
private fun DrawScope.bar(r: CruRings.Ring, top: Float) {
    val h = CruHeadUsage.BarH.toPx()
    val clip = Path().apply { addRoundRect(RoundRect(0f, top, size.width, top + h, CornerRadius(CruHeadUsage.BarR.toPx()))) }
    clipPath(clip) {
        for (p in CruHeadUsage.pieces(r)) drawRect(p.color, Offset(p.x0 * size.width, top), Size((p.x1 - p.x0) * size.width, h))
    }
    CruHeadUsage.tick(r)?.let { t ->
        val tw = CruHeadUsage.TickW.toPx()
        val th = CruHeadUsage.TickH.toPx()
        val x = (t * size.width - tw / 2).coerceIn(0f, size.width - tw)
        drawRect(DsColors.T1, Offset(x, top + h / 2 - th / 2), Size(tw, th))
    }
}

/**
 * The state's glow behind the header: a radial gradient, an ellipse centred at its top middle, half the panel wide
 * either way and 96 deep (the web's radial-gradient(ellipse 50% 96px at 50% 0)), the tone's colour at 22% fading to
 * nothing. Not clipped to the header: it reaches over the top of the conversation, which draws over it. A change of state
 * cross-fades over 240 ms (at once under reduced motion); otherwise nothing is redrawn.
 */
fun Modifier.cruGlow(tone: CruTone, still: Boolean): Modifier = composed {
    val c by animateColorAsState(CruHeadUsage.glow(tone), if (still) snap() else tween(CruHeadUsage.GLOW_FADE_MS), label = "cru-glow")
    drawBehind {
        val rx = size.width / 2f
        val ry = CruHeadUsage.GlowH.toPx()
        if (rx <= 0f || ry <= 0f) return@drawBehind
        val mid = Offset(rx, 0f)
        // A circle of radius ry, stretched across to rx: the ellipse; its lower half, 96 deep from the header's top.
        scale(scaleX = rx / ry, scaleY = 1f, pivot = mid) {
            drawRect(
                Brush.radialGradient(listOf(c, c.copy(alpha = 0f)), center = mid, radius = ry),
                topLeft = Offset(rx - ry, 0f), size = Size(ry * 2f, ry),
            )
        }
    }
}
