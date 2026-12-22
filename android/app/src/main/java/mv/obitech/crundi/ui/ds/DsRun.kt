package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import kotlin.math.roundToInt

/*
 * The run screen's shared pieces (spec 7a 3.5): an option tile (the run's permission modes), a stepped slider (the
 * replay), the department lanes, and the design system's markdown. Each is still once drawn: nothing here animates.
 */

/** The run detail's sizes (3.5). */
object DsRunDimens {
    val TileMinH = 56.dp
    val TilePadH = DsDimens.S3
    val TilePadV = DsDimens.S2
    val SliderH = DsDimens.Touch
    val SliderTrack = 4.dp
    val SliderKnob = 14.dp
    val LanesPad = DsDimens.S3
    val LaneGap = 32.dp
    val LaneName = 96.dp
    val LaneBar = 8.dp
    val LaneBarR = 4.dp
    val LaneTurnW = 12.dp
    val LaneTurnH = 10.dp
    val LaneTick = 2.dp
    val LaneDot = 6.dp
    val LaneAxisH = 16.dp
    val LaneText = 11.sp
    val LaneNameText = 12.sp
    const val LaneDoneAlpha = .4f
    const val LaneFillAlpha = .14f
    val CostBig = 32.sp
    /** One time on the lanes' axis per this much width (2 to 5 of them). */
    val LaneTickEvery = 96.dp
    val LaneUnreadGap = 6.dp
    /** A handoff row (the web's ff-hrow): the mono time 44 wide, a 13 icon, the words. */
    val HrowTimeW = 44.dp
    val HrowIcon = 13.dp
    /** A run limit's row (ff-lim): the name, the line, the mono figure. */
    val LimitNameW = 112.dp
    val LimitFigMin = 72.dp
    val LimitFigMax = 120.dp
    /** The run limits editor's number fields, and a fact's key in the run's pane. */
    val LimitFieldW = 120.dp
    val KvKeyW = 96.dp
    /** The department select in Detail's head. */
    val DeptSelectMax = 180.dp
}

/**
 * An option tile (the run's permission modes, two side by side): the [title] 13 / 500 over [description] 12 --t2,
 * radius 8, 1 px --line-2; [selected] gives it the accent edge and --bg3.
 */
@Composable
fun DsOptionTile(title: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, description: String? = null, enabled: Boolean = true) {
    Column(
        modifier
            .heightIn(min = DsRunDimens.TileMinH)
            .background(if (selected) DsColors.Selected else DsColors.Bg2, DsDimens.ShapeCtl)
            .border(DsDimens.Hairline, if (selected) DsColors.Accent else DsColors.Line2, DsDimens.ShapeCtl)
            .selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = DsRunDimens.TilePadH, vertical = DsRunDimens.TilePadV),
        verticalArrangement = Arrangement.Center,
    ) {
        Text(title, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (description != null) Text(description, style = DsType.Meta.copy(color = DsColors.T2))
    }
}

/**
 * A stepped slider from 1 to [steps] (the replay): a 4 high --line-2 track, the part up to [value] in --t2, a 14
 * --t1 knob; drag or tap to move, a screen reader sets it as a range. Still unless moved.
 */
@Composable
fun DsSlider(value: Int, steps: Int, onChange: (Int) -> Unit, modifier: Modifier = Modifier, label: String = "Replay") {
    val change by rememberUpdatedState(onChange)
    val n = steps.coerceAtLeast(1)
    BoxWithConstraints(
        modifier.fillMaxWidth().height(DsRunDimens.SliderH)
            .semantics {
                contentDescription = label
                progressBarRangeInfo = ProgressBarRangeInfo(value.toFloat(), 1f..n.toFloat(), (n - 2).coerceAtLeast(0))
                setProgress { v -> change(v.roundToInt().coerceIn(1, n)); true }
            },
        contentAlignment = Alignment.CenterStart,
    ) {
        val w = constraints.maxWidth.toFloat()
        val knob = DsRunDimens.SliderKnob
        fun at(x: Float, px: Float): Int = if (n <= 1) 1 else (1 + ((x - px / 2) / (w - px)).coerceIn(0f, 1f) * (n - 1)).roundToInt()
        Canvas(
            Modifier.fillMaxWidth().height(DsRunDimens.SliderH)
                .pointerInput(n, w) {
                    val px = knob.toPx()
                    detectTapGestures { change(at(it.x, px)) }
                }
                .pointerInput(n, w) {
                    val px = knob.toPx()
                    detectDragGestures { c, _ -> change(at(c.position.x, px)) }
                },
        ) {
            val px = knob.toPx()
            val y = size.height / 2
            val t = DsRunDimens.SliderTrack.toPx()
            val frac = if (n <= 1) 1f else (value - 1).toFloat() / (n - 1)
            val x = px / 2 + frac * (size.width - px)
            drawRoundRect(DsColors.Line2, Offset(px / 2, y - t / 2), Size(size.width - px, t), CornerRadius(t / 2))
            drawRoundRect(DsColors.T2, Offset(px / 2, y - t / 2), Size(x - px / 2, t), CornerRadius(t / 2))
            drawCircle(DsColors.T1, px / 2, Offset(x, y))
        }
    }
}

/** One bar of a lane: a round from [start] to [end] (epoch ms), its [tone] (done, live, wait, bad), its [label] ("r1"), and whether its return waits unread (a dot after it). */
@Immutable data class DsLaneBar(val start: Long, val end: Long, val tone: String, val label: String = "", val unread: Boolean = false)
/** One lane: the manager or a branch, its bars, the manager's turns (times), whether a return waits unread. */
@Immutable data class DsLane(val name: String, val bars: List<DsLaneBar> = emptyList(), val turns: List<Long> = emptyList(), val unread: Boolean = false)

/**
 * The department history's lanes (3.5): a --bg0 box, radius 12, padding 12, one lane a row 32 apart, the name 12 in
 * 96 at the left; bars 8 high (--t3 at 40% done, --ok and --warn edges with 14% fills live and waiting, a 2 px --bad
 * tick ending a failed round), the round above each bar (mono 11 --t3), the manager's turns as 12 by 10 accent
 * blocks, an unread return as an accent dot after its bar, a --line rule per lane, and a time axis with "now" at the
 * right while the run is live. Drawn once per data change.
 */
@Composable
fun DsLanes(
    lanes: List<DsLane>,
    from: Long,
    now: Long,
    modifier: Modifier = Modifier,
    axis: List<Pair<Long, String>> = emptyList(),
    /** The axis's times in words ("21:04"): as many as there is room for, one per 96, 2 to 5, never the same twice. */
    tick: ((Long) -> String)? = null,
    /** The last time's word: "now" while the run is live; null says the time itself. */
    nowWord: String? = "now",
) {
    val measurer = rememberTextMeasurer()
    val h = DsRunDimens.LanesPad * 2 + DsRunDimens.LaneGap * lanes.size + DsRunDimens.LaneAxisH
    Canvas(
        modifier.fillMaxWidth().height(h).background(DsColors.Bg0, DsDimens.ShapeCard)
            .semantics { contentDescription = lanes.joinToString("; ") { l -> l.name + ": " + l.bars.joinToString(", ") { "${it.label} ${it.tone}" } } },
    ) {
        val pad = DsRunDimens.LanesPad.toPx()
        val nameW = DsRunDimens.LaneName.toPx()
        val x0 = pad + nameW
        val x1 = size.width - pad
        val span = (now - from).coerceAtLeast(1L).toFloat()
        fun xOf(t: Long) = x0 + ((t - from).coerceIn(0L, now - from) / span) * (x1 - x0)
        val gap = DsRunDimens.LaneGap.toPx()
        val bar = DsRunDimens.LaneBar.toPx()
        val r = DsRunDimens.LaneBarR.toPx()
        val small = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, fontSize = DsRunDimens.LaneText, color = DsColors.T3)
        val nameStyle = DsType.Meta.copy(fontSize = DsRunDimens.LaneNameText, color = DsColors.T2)
        lanes.forEachIndexed { i, lane ->
            val cy = pad + gap * i + gap / 2 + 4.dp.toPx()
            val nm = measurer.measure(lane.name, nameStyle, maxLines = 1, overflow = TextOverflow.Ellipsis, constraints = androidx.compose.ui.unit.Constraints(maxWidth = (nameW - 8.dp.toPx()).toInt().coerceAtLeast(1)))
            drawText(nm, topLeft = Offset(pad, cy - nm.size.height / 2f))
            drawLine(DsColors.Line, Offset(x0, cy), Offset(x1, cy), DsDimens.Hairline.toPx())
            for (b in lane.bars) {
                val bx = xOf(b.start)
                val bw = (xOf(b.end) - bx).coerceAtLeast(bar)
                val (fill, edge) = when (b.tone) {
                    "live" -> DsColors.Ok.copy(alpha = DsRunDimens.LaneFillAlpha) to DsColors.Ok
                    "wait" -> DsColors.Warn.copy(alpha = DsRunDimens.LaneFillAlpha) to DsColors.Warn
                    else -> DsColors.T3.copy(alpha = DsRunDimens.LaneDoneAlpha) to null
                }
                drawRoundRect(fill, Offset(bx, cy - bar / 2), Size(bw, bar), CornerRadius(r))
                if (edge != null) drawRoundRect(edge, Offset(bx, cy - bar / 2), Size(bw, bar), CornerRadius(r), style = Stroke(DsDimens.Hairline.toPx()))
                if (b.tone == "bad") drawRect(DsColors.Bad, Offset(bx + bw - DsRunDimens.LaneTick.toPx(), cy - bar), Size(DsRunDimens.LaneTick.toPx(), bar * 2))
                if (b.unread && b.tone != "bad") drawCircle(DsColors.Accent, DsRunDimens.LaneDot.toPx() / 2, Offset((bx + bw + DsRunDimens.LaneUnreadGap.toPx()).coerceAtMost(x1), cy))
                if (b.label.isNotEmpty()) {
                    val t = measurer.measure(b.label, small)
                    drawText(t, topLeft = Offset(bx, cy - bar / 2 - t.size.height - 1.dp.toPx()))
                }
            }
            for (t in lane.turns) {
                val tw = DsRunDimens.LaneTurnW.toPx(); val th = DsRunDimens.LaneTurnH.toPx()
                drawRoundRect(DsColors.Accent, Offset(xOf(t) - tw / 2, cy - th / 2), Size(tw, th), CornerRadius(2.dp.toPx()))
            }
            if (lane.unread) drawCircle(DsColors.Accent, DsRunDimens.LaneDot.toPx() / 2, Offset(x1 - DsRunDimens.LaneDot.toPx(), cy))
        }
        // The time axis under the lanes, "now" at the right.
        val ay = pad + gap * lanes.size + 2.dp.toPx()
        drawLine(DsColors.Line, Offset(x0, ay), Offset(x1, ay), DsDimens.Hairline.toPx())
        if (tick != null) {
            val n = (((x1 - x0) / DsRunDimens.LaneTickEvery.toPx()).toInt() + 1).coerceIn(2, 5)
            var prev = ""
            for (i in 0 until n) {
                val t = from + ((now - from) * (i.toDouble() / (n - 1))).toLong()
                val word = if (i == n - 1) nowWord ?: tick(t) else tick(t)
                if (word == prev) continue
                prev = word
                val m = measurer.measure(word, small)
                val x = when (i) { 0 -> x0; n - 1 -> x1 - m.size.width; else -> xOf(t) - m.size.width / 2f }.coerceIn(x0, (x1 - m.size.width).coerceAtLeast(x0))
                drawText(m, topLeft = Offset(x, ay + 2.dp.toPx()))
            }
        } else {
            for ((t, word) in axis) {
                val m = measurer.measure(word, small)
                val x = (xOf(t) - m.size.width / 2f).coerceIn(x0, x1 - m.size.width)
                drawText(m, topLeft = Offset(x, ay + 2.dp.toPx()))
            }
            if (nowWord != null) {
                val m = measurer.measure(nowWord, small)
                drawText(m, topLeft = Offset(x1 - m.size.width, ay + 2.dp.toPx()))
            }
        }
    }
}

/** Markdown in the design system's screens (a run's summary, a change request): the app's one markdown renderer. */
@Composable
fun DsMarkdown(text: String, modifier: Modifier = Modifier) = mv.obitech.crundi.ui.components.MarkdownText(text, modifier, compact = true)
