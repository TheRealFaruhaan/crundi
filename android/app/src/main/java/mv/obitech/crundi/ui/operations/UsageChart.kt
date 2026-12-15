package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.ceil
import kotlin.math.roundToInt
import mv.obitech.crundi.api.model.UsagePoint
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSegmentedToggles
import mv.obitech.crundi.ui.ds.Pacing
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

// ─── The usage history chart of the meters sheet (3.2.3), one for one with the web's renderUsageChart. ───
//
// Pure model first (unit-tested in UsageChartTest), then the drawing. Nothing reads the clock: `now` is when the
// sample or the history arrived (UsageState.now), and the chart is drawn again only when its data changes.

/**
 * The two lines the chart can show, with the web's colours (UC_PAL) and the meters' names ("Week", "5 hours", as
 * the Window control writes them, F162). Under the target each has its own cool colour; over it both take the
 * over-pace ramp (DsColors.UsageOverFrom to UsageOverTo, by how far over).
 */
enum class UsageMetric(
    val title: String,
    val tag: String,
    val windowMs: Long,
    val line: Color,
    val target: Color,
    val under: Color,
    val underFill: Pair<Color, Color>,
) {
    Week("Week", "Wk", WEEK, DsColors.UsageWeekLine, DsColors.UsageWeekTarget, DsColors.UsageWeekUnder, DsColors.UsageWeekUnderTop to DsColors.UsageWeekUnderBottom),
    Five("5 hours", "5h", FIVE_HOURS, DsColors.UsageFiveLine, DsColors.UsageFiveTarget, DsColors.UsageFiveUnder, DsColors.UsageFiveUnderTop to DsColors.UsageFiveUnderBottom);

    /** The point's actual use of this window, in %. */
    fun actual(p: UsagePoint): Int? = if (this == Week) p.week else p.five

    /**
     * The point's target (the even pace through the window), in %: the server's weekOpt / fiveOpt, or, from a
     * server that sends none, worked out from the window's reset at the point's time.
     */
    fun target(p: UsagePoint): Int? {
        (if (this == Week) p.weekOpt else p.fiveOpt)?.let { return it }
        val reset = Fmt.iso(if (this == Week) p.weekReset else p.fiveReset)
        if (reset <= 0) return null
        return ((p.at - (reset - windowMs)).toDouble() / windowMs * 100.0).coerceIn(0.0, 100.0).roundToInt()
    }
}

/** The range the chart covers, from `t0` to `t1`. */
@Immutable
data class UsageFrame(val t0: Long, val t1: Long) {
    val span: Long get() = t1 - t0
}

/** The two segmented controls' names (F162): what each one sets, written before it. */
const val USAGE_WINDOW = "Window"
const val USAGE_RANGE = "Range"

/** The ranges as the web's seg names them: key and label. */
val UsageRanges = listOf("5h" to "5h", "day" to "Day", "week" to "Week", "month" to "Month")

/** How long a range is: 5 hours, a day, a week, 30 days (anything else is a week). */
fun usageRangeSpan(range: String): Long = when (range) {
    "5h" -> FIVE_HOURS
    "day" -> 24 * 3_600_000L
    "month" -> 30 * 24 * 3_600_000L
    else -> WEEK
}

/**
 * The frame for `range`: it ends at `now`, except that the 5h and week ranges show the whole current window, so
 * they end at the latest point's reset of that window (the remaining time to the reset is then on the chart).
 */
fun usageFrame(range: String, points: List<UsagePoint>, now: Long): UsageFrame {
    val span = usageRangeSpan(range)
    val last = points.lastOrNull()
    val t1 = when {
        range == "5h" && Fmt.iso(last?.fiveReset) > 0 -> Fmt.iso(last?.fiveReset)
        range == "week" && Fmt.iso(last?.weekReset) > 0 -> Fmt.iso(last?.weekReset)
        else -> now
    }
    return UsageFrame(t1 - span, t1)
}

/** One metric's samples in the frame: time, actual and target, at strictly rising times. */
@Immutable
data class UsageSeries(val metric: UsageMetric, val at: List<Long>, val actual: List<Double>, val target: List<Double>)

/** The metric's series from `t0` on, or null with fewer than two points (no curve can be drawn from one). */
fun usageSeries(points: List<UsagePoint>, metric: UsageMetric, t0: Long): UsageSeries? {
    val at = ArrayList<Long>(); val a = ArrayList<Double>(); val o = ArrayList<Double>()
    for (p in points) {
        if (p.at < t0) continue
        val v = metric.actual(p) ?: continue
        val t = metric.target(p) ?: continue
        if (at.isNotEmpty() && p.at <= at.last()) continue
        at += p.at; a += v.toDouble(); o += t.toDouble()
    }
    return if (at.size < 2) null else UsageSeries(metric, at, a, o)
}

/**
 * Fritsch-Carlson monotone cubic interpolation through (xs, ys), xs strictly rising: a smooth curve that never
 * overshoots its points. Before the first x it is the first y, after the last the last.
 */
fun monotone(xs: DoubleArray, ys: DoubleArray): (Double) -> Double {
    val n = xs.size
    if (n < 2) return { ys.firstOrNull() ?: 0.0 }
    val dx = DoubleArray(n - 1) { xs[it + 1] - xs[it] }
    val slope = DoubleArray(n - 1) { (ys[it + 1] - ys[it]) / dx[it] }
    val m = DoubleArray(n)
    m[0] = slope[0]; m[n - 1] = slope[n - 2]
    for (i in 1 until n - 1) {
        m[i] = if (slope[i - 1] * slope[i] <= 0) 0.0 else {
            val w1 = 2 * dx[i] + dx[i - 1]; val w2 = dx[i] + 2 * dx[i - 1]
            (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i])
        }
    }
    return { x ->
        when {
            x <= xs[0] -> ys[0]
            x >= xs[n - 1] -> ys[n - 1]
            else -> {
                var i = 0
                while (x > xs[i + 1]) i++
                val h = dx[i]; val t = (x - xs[i]) / h; val t2 = t * t; val t3 = t2 * t
                (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
            }
        }
    }
}

/** A point of a drawn series: x, the actual's y and the target's y, and actual less target in % (d > 0 is over). */
@Immutable
data class UsageSample(val x: Float, val ay: Float, val oy: Float, val d: Double)

/** Which side of the target a stretch of the band is on. */
enum class UsageBand { Over, Under }

/**
 * A piece of the band between the actual line and the target: a polygon, over or under. [gap] is how far over
 * the target it reaches, in points (0 for an under piece): its colour on the over-pace ramp.
 */
@Immutable
data class UsageBandPiece(val band: UsageBand, val points: List<Offset>, val gap: Double = 0.0)

/** The over band's colour for a piece [gap] points over: the meters' over-pace ramp (#f59e0b to --bad at 25). */
fun usageOverColor(gap: Double): Color = Pacing.overColor(gap)

/**
 * The band between the two lines, as the web's buildMetricLayers cuts it: each stretch between two samples on one
 * side is a four-sided piece, over when its d's add up past 0; a stretch where the lines cross is cut at the
 * crossing into two triangles, one each side. Stretches where both lines meet are left out.
 */
fun usageBand(s: List<UsageSample>): List<UsageBandPiece> {
    val out = ArrayList<UsageBandPiece>()
    for (i in 0 until s.size - 1) {
        val p = s[i]; val q = s[i + 1]
        if (p.d == 0.0 && q.d == 0.0) continue
        if ((p.d >= 0 && q.d >= 0) || (p.d <= 0 && q.d <= 0)) {
            val quad = listOf(Offset(p.x, p.oy), Offset(p.x, p.ay), Offset(q.x, q.ay), Offset(q.x, q.oy))
            val over = p.d + q.d > 0
            out += UsageBandPiece(if (over) UsageBand.Over else UsageBand.Under, quad, if (over) maxOf(p.d, q.d) else 0.0)
        } else {
            val fr = (p.d / (p.d - q.d)).toFloat()
            val c = Offset(p.x + (q.x - p.x) * fr, p.ay + (q.ay - p.ay) * fr)
            val left = listOf(Offset(p.x, p.oy), Offset(p.x, p.ay), c)
            val right = listOf(c, Offset(q.x, q.ay), Offset(q.x, q.oy))
            if (p.d > 0) { out += UsageBandPiece(UsageBand.Over, left, p.d); out += UsageBandPiece(UsageBand.Under, right) }
            else { out += UsageBandPiece(UsageBand.Under, left); out += UsageBandPiece(UsageBand.Over, right, q.d) }
        }
    }
    return out
}

/** One group of the legend: the metric's name, then its swatches and their words. */
@Immutable
data class UsageLegendGroup(val metric: UsageMetric, val items: List<Pair<UsageLegendMark, String>>)

/** A legend swatch: the actual line's colour, the target's dash, the under colour, the over colour. */
enum class UsageLegendMark { Actual, Target, Under, Over }

/** The legend for the metrics drawn: "Week: actual, target, under pace, over pace" for each, no colour named (F162). */
fun usageLegend(drawn: List<UsageMetric>): List<UsageLegendGroup> = drawn.map { m ->
    UsageLegendGroup(m, listOf(UsageLegendMark.Actual to "actual", UsageLegendMark.Target to "target", UsageLegendMark.Under to "under pace", UsageLegendMark.Over to "over pace"))
}

/** What the chart is: its frame, the series drawn (in the web's order, week then five), or why there is none. */
@Immutable
data class UsageChartModel(val frame: UsageFrame, val series: List<UsageSeries>, val message: String?, val now: Long)

/** The chart for these points and toggles: the web's two empty states when it has nothing to draw. */
fun usageChartModel(points: List<UsagePoint>, range: String, showWeek: Boolean, showFive: Boolean, now: Long): UsageChartModel {
    val frame = usageFrame(range, points, now)
    val on = listOfNotNull(UsageMetric.Week.takeIf { showWeek }, UsageMetric.Five.takeIf { showFive })
    if (on.isEmpty()) return UsageChartModel(frame, emptyList(), USAGE_CHART_NO_SERIES, now)
    val series = on.mapNotNull { usageSeries(points, it, frame.t0) }
    if (series.isEmpty()) return UsageChartModel(frame, emptyList(), USAGE_CHART_EMPTY, now)
    return UsageChartModel(frame, series, null, now)
}

/** The chart's words while no line has two points in the range (F284). */
/** No window chosen under Window (the web's words, webapp-html.js renderUsageChart). */
const val USAGE_CHART_NO_SERIES = "Choose Week or 5 hours under Window to see the chart."
const val USAGE_CHART_EMPTY = "No usage recorded in this range yet. The chart fills in as samples come in."

private const val DAY = 24 * 3_600_000L

/**
 * Where the time labels fall. A range of a day or less: five, at its quarters. Longer (F283): on local midnights,
 * every day, or every other day when a day is narrower than [minGapDp] on a plot [plotWidthDp] wide (still
 * narrower, the fewest days apart that gives each label that room, as the Month range on a phone needs). The
 * midnights kept are those whose day number is a multiple of the step, so the ticks stay put as the range moves.
 */
fun usageTicks(frame: UsageFrame, plotWidthDp: Float, minGapDp: Float, zone: ZoneId = ZoneId.systemDefault()): List<Long> {
    if (frame.span <= DAY) return (0..4).map { frame.t0 + frame.span * it / 4 }
    val perDay = plotWidthDp * DAY / frame.span
    val step = if (perDay <= 0f) 1L else ceil(minGapDp / perDay).toLong().coerceAtLeast(1L)
    val out = ArrayList<Long>()
    var day = Instant.ofEpochMilli(frame.t0).atZone(zone).toLocalDate()
    while (true) {
        val t = day.atStartOfDay(zone).toInstant().toEpochMilli()
        if (t > frame.t1) break
        if (t >= frame.t0 && Math.floorMod(day.toEpochDay(), step) == 0L) out += t
        day = day.plusDays(1)
    }
    return out
}

/** The time labels: "HH:mm" for a range of a day or less, "M/d" for longer (the web's fmtT). */
fun usageAxisTime(t: Long, span: Long): String =
    DateTimeFormatter.ofPattern(if (span <= DAY) "HH:mm" else "M/d").format(Instant.ofEpochMilli(t).atZone(ZoneId.systemDefault()))

// ─── Drawing ───

/**
 * The history part of the meters sheet, as the web's: no card and no title; the two segmented controls, each
 * named before it (F162): "Window" (Week / 5 hours, as checkboxes: the lines shown) and "Range" (5h / Day / Week /
 * Month), wrapping as whole controls; then the chart and its legend.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun UsageHistory(state: UsageState, events: UsageEvents, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth()) {
        FlowRow(
            Modifier.padding(bottom = DsDimens.S3),
            horizontalArrangement = Arrangement.spacedBy(DsDimens.UsageControlGap),
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            UsageNamedControl(USAGE_WINDOW) {
                DsSegmentedToggles(
                    listOf(UsageMetric.Week.title, UsageMetric.Five.title), listOf(state.showWeek, state.showFive),
                    onToggle = { if (it == 0) events.onShowWeek(!state.showWeek) else events.onShowFive(!state.showFive) },
                )
            }
            UsageNamedControl(USAGE_RANGE) {
                DsSegmented(UsageRanges.map { it.second }, UsageRanges.indexOfFirst { it.first == state.range }, onSelect = { events.onRange(UsageRanges[it].first) })
            }
        }
        when (val h = state.history) {
            Load.Loading -> UsageChartMessage("Loading…")
            is Load.Failed -> UsageChartMessage("Usage history unavailable: " + h.message)
            is Load.Ready -> {
                val model = remember(h.value, state.range, state.showWeek, state.showFive, state.now) {
                    usageChartModel(h.value, state.range, state.showWeek, state.showFive, state.now)
                }
                if (model.message != null) UsageChartMessage(model.message)
                else {
                    UsageChart(model)
                    UsageLegend(usageLegend(model.series.map { it.metric }), Modifier.padding(top = DsDimens.S3))
                }
            }
        }
    }
}

/** A segmented control with its name before it, in 12 --t3, 8 apart (a screen reader meets the name first). */
@Composable
private fun UsageNamedControl(name: String, control: @Composable () -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Text(name, style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1, softWrap = false)
        control()
    }
}

@Composable
private fun UsageChartMessage(text: String) {
    Text(
        text, style = DsType.Control.copy(color = DsColors.T3, textAlign = TextAlign.Center),
        modifier = Modifier.fillMaxWidth().padding(horizontal = DsDimens.S4, vertical = DsDimens.UsageChartEmptyPadV),
    )
}

/**
 * The chart: the grid at 0, 25, 50, 75 and 100% with its labels on the left, the time labels under it (usageTicks), for each
 * metric drawn the under and over band (fading downwards), the dashed target and the actual line with its tag at
 * the end, and the dashed "now" line where now falls inside the frame. Drawn once for its size and data.
 */
@Composable
fun UsageChart(model: UsageChartModel, modifier: Modifier = Modifier) {
    val measurer = rememberTextMeasurer()
    val said = remember(model) {
        "Usage history chart: " + model.series.joinToString("; ") { s ->
            "${s.metric.title} ${s.actual.last().roundToInt()}%, target ${s.target.last().roundToInt()}%"
        }
    }
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val h = maxOf(DsDimens.UsageChartMinH, maxWidth / DsDimens.UsageChartAspect)
        Spacer(
            Modifier.fillMaxWidth().height(h).semantics { contentDescription = said }.drawWithCache {
                val f = model.frame
                val padL = DsDimens.UsageChartPadStart.toPx(); val padR = DsDimens.UsageChartPadEnd.toPx()
                val padT = DsDimens.UsageChartPadTop.toPx(); val padB = DsDimens.UsageChartPadBottom.toPx()
                val gap = DsDimens.UsageChartLabelGap.toPx()
                val w = size.width; val ht = size.height
                fun x(t: Long) = padL + (w - padL - padR) * ((t - f.t0).toFloat() / f.span).coerceIn(0f, 1f)
                fun y(v: Double) = padT + (ht - padT - padB) * (1f - (v.coerceIn(0.0, 100.0) / 100.0).toFloat())
                val gridLabels = (0..100 step 25).map { v -> v to measurer.measure("$v%", DsType.ChartAxis) }
                val ticks = usageTicks(f, (w - padL - padR).toDp().value, DsDimens.UsageChartDayTickMin.value)
                val timeLabels = ticks.map { t -> t to measurer.measure(usageAxisTime(t, f.span), DsType.ChartAxis) }
                class Drawn(val metric: UsageMetric, val under: Path, val over: Map<Int, Path>, val actual: Path, val target: Path, val tagAt: Offset, val tag: TextLayoutResult)
                val drawn = model.series.map { s ->
                    val xs = DoubleArray(s.at.size) { s.at[it].toDouble() }
                    val fa = monotone(xs, s.actual.toDoubleArray()); val fo = monotone(xs, s.target.toDoubleArray())
                    val x0 = x(s.at.first()); val x1 = x(s.at.last())
                    val steps = ((x1 - x0) / 2.dp.toPx()).roundToInt().coerceIn(2, 260)
                    val samples = (0..steps).map { i ->
                        val t = xs.first() + (xs.last() - xs.first()) * i / steps
                        val a = fa(t).coerceIn(0.0, 100.0); val o = fo(t).coerceIn(0.0, 100.0)
                        UsageSample(x(t.toLong()), y(a), y(o), a - o)
                    }
                    // Over pieces are grouped by whole points over (0 to 25, where the ramp ends), one path each.
                    val under = Path(); val over = HashMap<Int, Path>()
                    for (piece in usageBand(samples)) {
                        val path = if (piece.band == UsageBand.Over) over.getOrPut(piece.gap.roundToInt().coerceIn(0, Pacing.OVER_FULL.toInt())) { Path() } else under
                        piece.points.forEachIndexed { i, o -> if (i == 0) path.moveTo(o.x, o.y) else path.lineTo(o.x, o.y) }
                        path.close()
                    }
                    fun line(pick: (UsageSample) -> Float) = Path().apply { samples.forEachIndexed { i, p -> if (i == 0) moveTo(p.x, pick(p)) else lineTo(p.x, pick(p)) } }
                    val tag = measurer.measure(s.metric.tag, DsType.ChartTag.copy(color = s.metric.line))
                    Drawn(s.metric, under, over, line { it.ay }, line { it.oy }, Offset(x(s.at.last()) + gap, y(s.actual.last()) - tag.size.height / 2f), tag)
                }
                val nowIn = model.now > f.t0 && model.now < f.t1
                val nowLabel = measurer.measure("now", DsType.ChartNow)
                val targetStroke = Stroke(DsDimens.UsageChartTargetLine.toPx(), cap = StrokeCap.Round, pathEffect = PathEffect.dashPathEffect(floatArrayOf(DsDimens.UsageChartDash.toPx(), DsDimens.UsageChartDashGap.toPx())))
                val actualStroke = Stroke(DsDimens.UsageChartLine.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
                val nowDash = PathEffect.dashPathEffect(floatArrayOf(DsDimens.UsageChartNowDash.toPx(), DsDimens.UsageChartNowDash.toPx() * 1.5f))
                onDrawBehind {
                    for ((v, l) in gridLabels) {
                        val yy = y(v.toDouble())
                        drawLine(DsColors.UsageChartGrid, Offset(padL, yy), Offset(w - padR, yy), 1.dp.toPx())
                        drawText(l, topLeft = Offset(padL - gap - l.size.width, yy - l.size.height / 2f))
                    }
                    for ((t, l) in timeLabels) {
                        val cx = x(t)
                        drawText(l, topLeft = Offset((cx - l.size.width / 2f).coerceIn(0f, w - l.size.width), ht - gap - l.size.height))
                    }
                    // Bands underneath, lines on top, so the two metrics never bury each other.
                    for (d in drawn) {
                        drawPath(d.under, Brush.verticalGradient(listOf(d.metric.underFill.first, d.metric.underFill.second), startY = padT, endY = ht - padB))
                        for ((gap, path) in d.over) {
                            val c = usageOverColor(gap.toDouble())
                            drawPath(path, Brush.verticalGradient(listOf(c.copy(alpha = DsColors.UsageOverTopAlpha), c.copy(alpha = DsColors.UsageOverBottomAlpha)), startY = padT, endY = ht - padB))
                        }
                    }
                    for (d in drawn) {
                        drawPath(d.target, d.metric.target, style = targetStroke)
                        drawPath(d.actual, d.metric.line, style = actualStroke)
                    }
                    for (d in drawn) drawText(d.tag, topLeft = d.tagAt)
                    if (nowIn) {
                        val nx = x(model.now)
                        drawLine(DsColors.UsageChartNow, Offset(nx, padT), Offset(nx, ht - padB), 1.dp.toPx(), pathEffect = nowDash)
                        drawText(nowLabel, topLeft = Offset(nx - nowLabel.size.width / 2f, padT + DsDimens.S05.toPx()))
                    }
                }
            },
        )
    }
}

/** The legend: for each metric drawn its name (in --t1, not the line's colour), then actual, target, under and over pace. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun UsageLegend(groups: List<UsageLegendGroup>, modifier: Modifier = Modifier) {
    val text = DsType.Meta.copy(color = DsColors.T2)
    FlowRow(
        modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.UsageLegendGroupGap),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        for (g in groups) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.UsageLegendGap), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                val mid = Modifier.align(Alignment.CenterVertically)
                Text(g.metric.title, style = text.copy(color = DsColors.T1, fontWeight = FontWeight.SemiBold), modifier = mid.padding(end = DsDimens.UsageLegendGap))
                for ((mark, word) in g.items) {
                    Row(mid, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.UsageLegendGap)) {
                        UsageLegendSwatch(mark, g.metric)
                        Text(word, style = text)
                    }
                }
            }
        }
    }
}

@Composable
private fun UsageLegendSwatch(mark: UsageLegendMark, m: UsageMetric) {
    Canvas(Modifier.size(DsDimens.UsageLegendSwatchW, DsDimens.UsageLegendSwatchH)) {
        if (mark == UsageLegendMark.Target) {
            val sw = DsDimens.S05.toPx()
            drawLine(
                m.target, Offset(0f, size.height / 2), Offset(size.width, size.height / 2), sw,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(DsDimens.S1.toPx(), DsDimens.S05.toPx())),
            )
        } else {
            val r = CornerRadius(DsDimens.UsageLegendSwatchR.toPx())
            when (mark) {
                // The over swatch is the ramp itself, from just over to 25 points over.
                UsageLegendMark.Over -> drawRoundRect(Brush.horizontalGradient(listOf(DsColors.UsageOverFrom, DsColors.UsageOverTo)), cornerRadius = r)
                UsageLegendMark.Actual -> drawRoundRect(m.line, cornerRadius = r)
                else -> drawRoundRect(m.under, cornerRadius = r)
            }
        }
    }
}
