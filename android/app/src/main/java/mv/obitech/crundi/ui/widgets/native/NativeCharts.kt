package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsWidgetDimens
import mv.obitech.crundi.ui.ds.DsWidgetType
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.ui.panels.WidgetFormat
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/*
 * Charts (build spec 6, 4.6; design system "Charts"): bar (grouped, stacked, horizontal), line, area (several
 * series, stacked), pie (donut), scatter and spark, one look on every client. The series colours in their fixed
 * order (never cycled; a ninth folds into "Other" in --t3), a status chart's --ok, --warn and --bad, grid lines
 * at nice steps, axis labels 11 mono --t3. Drawn on a Canvas cached on the model (drawWithCache), so a chart
 * draws again only when its data does; the tooltip and crosshair exist only while a pointer or a finger is on it.
 */

/** A nice axis: from [min] to [max], a grid line at each of [ticks]. */
data class NiceScale(val min: Double, val max: Double, val ticks: List<Double>)

data class ChartSeries(val name: String, val color: Color, val values: List<Double?>, val cue: Int)

data class ChartModel(
    val kind: String,
    val labels: List<String>,
    val xs: List<Double>,
    val numericX: Boolean,
    val series: List<ChartSeries>,
    val slices: List<Triple<String, Double, Color>>,
    val horizontal: Boolean,
    val stacked: Boolean,
    val yMin: Double,
    val yMax: Double,
    val ticks: List<Double>,
    val format: String,
    val refs: List<Pair<Double, String>>,
    val lastPoint: Boolean,
    val total: Boolean,
    /** A scatter's x axis: its nice scale (One chart look), else null (points spread by index or raw x). */
    val xScale: NiceScale? = null,
) {
    val empty: Boolean get() = if (kind == "pie") slices.isEmpty() else series.all { s -> s.values.all { it == null } } || labels.isEmpty()
    val count: Int get() = labels.size
}

/** Turning data into a chart's model, its times and a heatmap's cells: pure. */
internal object NChartData {
    /** A list of numbers from a value (a list of numbers or numeric strings). */
    fun numbers(v: JsonElement?): List<Double> = (v as? JsonArray)?.mapNotNull { NativeBind.toNumber(it) }.orEmpty()

    private val ISO = Regex("""^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$""")

    /** A time value as epoch ms: a number, or ISO 8601 (with Z or an offset; without one, in the shown zone). */
    fun time(v: JsonElement?, zone: ZoneId): Long? {
        val p = v as? JsonPrimitive ?: return null
        if (p == JsonNull) return null
        if (!p.isString) return NativeBind.toNumber(p)?.toLong()
        val g = ISO.matchEntire(p.content.trim())?.groupValues ?: return null
        val local = runCatching {
            java.time.LocalDateTime.of(g[1].toInt(), g[2].toInt(), g[3].toInt(), g[4].ifEmpty { "0" }.toInt(), g[5].ifEmpty { "0" }.toInt(), minOf(59, g[6].ifEmpty { "0" }.toInt()), (if (g[7].isEmpty()) 0 else (g[7] + "00").take(3).toInt()) * 1_000_000)
        }.getOrNull() ?: return null
        val off = g[8]
        if (off.isEmpty()) return local.atZone(zone).toInstant().toEpochMilli()
        var t = local.atZone(ZoneId.of("UTC")).toInstant().toEpochMilli()
        if (off != "Z") {
            val sign = if (off[0] == '-') -1 else 1
            val o = off.drop(1).replace(":", "")
            t -= sign * (o.take(2).toLong() * 60 + o.drop(2).take(2).toLong()) * 60_000
        }
        return t
    }

    /** The series colour of the i-th series, or a status tone's. */
    fun colour(i: Int, tone: String?): Color = when (tone) {
        "ok" -> DsColors.Ok; "warn" -> DsColors.Warn; "bad" -> DsColors.Bad
        else -> if (i < 8) DsColors.series[i] else DsColors.T3
    }

    /**
     * One chart look's scale (design system, Decided in phase 6, F108): the smallest step of 1, 2, 2.5 or 5 × 10ⁿ
     * whose multiples cover [lo]..[hi] in at most 5 steps (3 to 5 in practice), the axis from the multiple at or
     * below [lo] to the one at or above [hi]. [zero]: bars and areas start at 0.
     */
    fun niceScale(lo0: Double, hi0: Double, zero: Boolean): NiceScale {
        // zero (bars and areas) takes in 0 first; an empty range is lo ± 10% (0 gives 0 to 1). The shared fixture
        // chart-ticks.json holds both clients to it.
        var lo = if (zero) min(0.0, lo0) else lo0
        var hi = if (zero) max(0.0, hi0) else hi0
        // Two numbers the same but for the last digits (0.1 + 0.2 and 0.3) are one number.
        if (hi - lo <= max(abs(lo), abs(hi)) * 1e-12) hi = lo
        if (hi <= lo) {
            if (lo == 0.0) { lo = 0.0; hi = 1.0 } else { val d = abs(lo) * 0.1; lo -= d; hi = lo + 2 * d }
        }
        val e0 = floor(log10((hi - lo) / 5)).toInt()
        for (e in e0 - 1..e0 + 2) for (m in NICE) {
            val step = m * 10.0.pow(e)
            val a = floor(lo / step + 1e-9) * step
            val b = ceil(hi / step - 1e-9) * step
            val n = kotlin.math.round((b - a) / step).toInt()
            if (n in 1..5) return NiceScale(clean(a, step), clean(b, step), (0..n).map { clean(a + it * step, step) })
        }
        return NiceScale(lo, hi, listOf(lo, hi))
    }

    private val NICE = listOf(1.0, 2.0, 2.5, 5.0)
    /** A tick written with the step's decimals and one more (0.6, not 0.6000000000000001). */
    private fun clean(v: Double, step: Double): Double {
        if (abs(v) < step * 1e-9) return 0.0
        val digits = (-floor(log10(step)).toInt() + 1).coerceAtLeast(0)
        return java.math.BigDecimal(v).setScale(digits, java.math.RoundingMode.HALF_UP).toDouble()
    }

    /** The donut's hole (F223): the sum, only when the total is asked for and is not a sum of percentages; else nothing. */
    fun holeShowsTotal(m: ChartModel) = m.total && m.format != "pct" && m.format != "pct1"

    /**
     * Which of [n] points carry an x label when [fit] labels fit (One chart look, the shared chart-ticks.json):
     * every one when they all fit on a category axis; else at most 5 on a time or number axis (at most [fit], at
     * least 2; a category axis as many as fit): the largest count down to 3 whose step through the points is whole;
     * if none is, a whole step from the first, the one before the last dropped when within half a step of it, the
     * last always.
     */
    fun xLabelIndices(n: Int, fit: Int = 5, category: Boolean = false): List<Int> {
        if (n <= 0) return emptyList()
        if (n == 1) return listOf(0)
        if (category && n <= fit) return (0 until n).toList()
        val most = if (category) max(2, fit) else fit.coerceIn(2, 5)
        if (n <= most) return (0 until n).toList()
        // An exact even step that ends on the last point: as many labels as it allows, most first.
        for (k in most downTo 3) if ((n - 1) % (k - 1) == 0) return (0 until k).map { it * (n - 1) / (k - 1) }
        // Else the step that gives at most [most] labels, and the last point in place of one that would crowd it.
        val step = ceil((n - 1) / (most - 1).toDouble()).toInt()
        val out = (0 until n - 1 step step).toMutableList()
        if (out.size > 1 && (n - 1) - out.last() <= step / 2.0) out.removeAt(out.size - 1)
        out += n - 1
        return out
    }

    /** How many x labels fit in a plot [widthDp] wide whose longest label has [chars] characters (the shared rule). */
    fun labelsFit(widthDp: Float, chars: Int): Int = floor(widthDp / (chars * 6.6 + 12)).toInt().coerceAtLeast(1)

    fun model(c: JsonObject, ctx: BindCtx): ChartModel {
        val kind = c.s("kind") ?: "line"
        val fmt = c.s("format").orEmpty()
        if (kind == "pie") {
            val raw = c["slices"]
            val list = if (raw is JsonArray) raw.toList() else NativeBind.items(raw, ctx)
            val parts = list.mapIndexedNotNull { i, e ->
                val o = e as? JsonObject ?: return@mapIndexedNotNull null
                val rc = RowCtx(ctx, o, i)
                val v = NativeBind.toNumber(NativeBind.evalValue(o["value"], rc)) ?: return@mapIndexedNotNull null
                NativeBind.evalText(o["label"], rc) to v
            }.filter { it.second > 0 }
            val folded = if (parts.size > 8) parts.take(7) + (NativeWords.OTHER to parts.drop(7).sumOf { it.second }) else parts
            val slices = folded.mapIndexed { i, (l, v) -> Triple(l, v, if (l == NativeWords.OTHER && parts.size > 8) DsColors.T3 else colour(i, null)) }
            return ChartModel(kind, slices.map { it.first }, emptyList(), false, emptyList(), slices, false, false, 0.0, 0.0, emptyList(), fmt, emptyList(), false, c.b("total") == true)
        }
        val items = NativeBind.items(c["items"], ctx).take(2000)
        val xField = c.s("x")
        val xType = c.s("xType") ?: "category"
        val xFmt = c.s("xFormat") ?: if (xType == "time") "date" else ""
        val specs = c.a("series").orEmpty().mapNotNull { it as? JsonObject }
        var rows: List<Pair<String, List<Double?>>> = specs.map { s ->
            val name = NativeBind.evalText(s["name"], ctx)
            val vals = if (s.containsKey("values")) (NativeBind.evalValue(s["values"], ctx) as? JsonArray)?.map { NativeBind.toNumber(it) }.orEmpty()
            else items.map { r -> NativeBind.toNumber((r as? JsonObject)?.get(s.s("y") ?: "y")) }
            name to vals.take(2000)
        }
        val tones = specs.map { it.s("tone") }
        val n = rows.maxOfOrNull { it.second.size } ?: 0
        val numericX = xType != "category" && xField != null
        val xs = (0 until n).map { i ->
            val raw = (items.getOrNull(i) as? JsonObject)?.get(xField ?: "")
            when {
                !numericX -> i.toDouble()
                xType == "time" -> time(raw, ctx.zone)?.toDouble() ?: i.toDouble()
                else -> NativeBind.toNumber(raw) ?: i.toDouble()
            }
        }
        val labels = (0 until n).map { i ->
            val raw = (items.getOrNull(i) as? JsonObject)?.get(xField ?: "")
            // A value with no x gets no x label.
            if (raw == null || raw == JsonNull) "" else NativeBind.format(raw, xFmt, ctx)
        }
        // At most eight series: the ninth and later fold into "Other", in --t3.
        var series = rows.mapIndexed { i, (name, v) -> ChartSeries(name, colour(i, tones[i]), v, i) }
        if (series.size > 8) {
            val rest = series.drop(7)
            val other = (0 until n).map { i -> rest.mapNotNull { it.values.getOrNull(i) }.takeIf { it.isNotEmpty() }?.sum() }
            series = series.take(7) + ChartSeries(NativeWords.OTHER, DsColors.T3, other, 7)
        }
        val stacked = c.b("stacked") == true && (kind == "bar" || kind == "area")
        val all = if (stacked) (0 until n).map { i -> series.sumOf { it.values.getOrNull(i) ?: 0.0 } } else series.flatMap { it.values.filterNotNull() }
        val refs = c.a("ref").orEmpty().mapNotNull { e -> (e as? JsonObject)?.let { o -> NativeBind.toNumber(NativeBind.evalValue(o["value"], ctx))?.let { it to NativeBind.evalText(o["label"], ctx) } } }
        val dataMin = (all + refs.map { it.first }).minOrNull() ?: 0.0
        val dataMax = (all + refs.map { it.first }).maxOrNull() ?: 1.0
        // One chart look: nice steps over the data (bars and areas from 0); a yMin or yMax the widget names is kept.
        val sc = niceScale(c.n("yMin") ?: dataMin, c.n("yMax") ?: dataMax, (kind == "bar" || kind == "area") && c.n("yMin") == null)
        val lo = c.n("yMin") ?: sc.min
        val hi = (c.n("yMax") ?: sc.max).let { if (it <= lo) lo + 1 else it }
        val xScale = if (kind == "scatter" && numericX && xs.isNotEmpty()) niceScale(xs.min(), xs.max(), false) else null
        return ChartModel(kind, labels, xs, numericX, series, emptyList(), c.b("horizontal") == true, stacked, lo, hi, sc.ticks.filter { it in lo - 1e-9..hi + 1e-9 }, fmt, refs, c.b("lastPoint") == true, false, xScale)
    }

    // ─── heatmap ───

    class Heat(val rowLabels: List<String>, val colLabels: List<String>, val cells: List<List<Double?>>) {
        private val top = cells.flatten().filterNotNull().maxOrNull() ?: 0.0
        /** 0 for nothing (or 0), then 1 to 4 by the value's share of the largest. */
        fun level(v: Double?): Int = if (v == null || v <= 0 || top <= 0) 0 else ceil(v / top * 4).toInt().coerceIn(1, 4)
    }

    /** A week heatmap's column label: the month's short name over the first week of each month, else nothing. */
    fun heatMonthLabel(weekStarts: List<String>, i: Int): String {
        val m = dayOf(weekStarts.getOrNull(i))?.monthValue ?: return ""
        val before = if (i > 0) dayOf(weekStarts[i - 1])?.monthValue else null
        return if (m != before) NativeWords.MONTHS[m - 1] else ""
    }

    fun heat(items: List<JsonElement>, x: String, y: String?, value: String, week: Boolean): Heat {
        if (week) {
            val days = items.mapNotNull { e -> val o = e as? JsonObject ?: return@mapNotNull null; dayOf(o.s(x))?.let { it to (NativeBind.toNumber(o[value]) ?: 0.0) } }.toMap()
            if (days.isEmpty()) return Heat(NativeWords.WEEKDAYS, emptyList(), List(7) { emptyList() })
            val begin = days.keys.min()
            val start = begin.minusDays((begin.dayOfWeek.value - 1).toLong())
            val end = days.keys.max()
            // At most 60 weeks, as on the web; a day before the first or after the last has no cell.
            val weeks = ((java.time.temporal.ChronoUnit.DAYS.between(start, end)) / 7 + 1).toInt().coerceAtMost(60)
            val cells = (0 until 7).map { d -> (0 until weeks).map { w -> start.plusDays((w * 7 + d).toLong()).let { day -> if (day.isAfter(end) || day.isBefore(begin)) null else days[day] ?: 0.0 } } }
            return Heat(NativeWords.WEEKDAYS, (0 until weeks).map { start.plusWeeks(it.toLong()).toString() }, cells)
        }
        val cols = LinkedHashSet<String>()
        val rows = LinkedHashSet<String>()
        val map = HashMap<Pair<String, String>, Double>()
        for (e in items) {
            val o = e as? JsonObject ?: continue
            val cx = WidgetFormat.toText(o[x], "")
            val ry = if (y != null) WidgetFormat.toText(o[y], "") else ""
            cols += cx; rows += ry
            map[ry to cx] = NativeBind.toNumber(o[value]) ?: 0.0
        }
        return Heat(rows.toList(), cols.toList(), rows.map { r -> cols.map { cc -> map[r to cc] } })
    }
}

/** The dash of a line's second cue: solid, dotted, long dash, dash and dot. */
private fun dashFor(cue: Int, px: Float): PathEffect? = when (cue % 4) {
    1 -> PathEffect.dashPathEffect(floatArrayOf(px * 1, px * 3))
    2 -> PathEffect.dashPathEffect(floatArrayOf(px * 6, px * 3))
    3 -> PathEffect.dashPathEffect(floatArrayOf(px * 6, px * 3, px * 1, px * 3))
    else -> null
}

@Composable
internal fun NChart(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) = NativeMeasured(modifier.fillMaxWidth()) { box ->
    val rt = rt()
    val model = bound(c, ctx) { NChartData.model(c, ctx) }
    val id = c.s("id")
    val measurer = rememberTextMeasurer()
    val surface = LocalNativeSurface.current
    if (id != null) {
        DisposableEffect(id) { onDispose { rt.charts.remove(id); rt.chartSizes.remove(id) } }
        rt.charts[id] = { model }
    }
    val chip = LocalNativeChip.current
    if (model.kind == "spark") {
        val vals = model.series.firstOrNull()?.values?.filterNotNull().orEmpty()
        val col = if (c.a("series")?.firstOrNull()?.comp()?.s("tone") != null || model.series.size > 1) model.series.first().color else DsColors.T2
        NSpark(vals, if (chip) Modifier.width(DsWidgetDimens.SparkChip).height(DsWidgetDimens.SparkChipH) else Modifier.fillMaxWidth().height(DsWidgetDimens.SparkMetricH), col)
        return@NativeMeasured
    }
    val height = NativeLayout.chartHeight(box.width, c["height"]).dp
    if (id != null) rt.chartSizes[id] = box.width.toFloat() to height.value
    if (model.empty) {
        Box(Modifier.fillMaxWidth().height(height), contentAlignment = Alignment.Center) {
            Text(boundText(c["empty"], ctx).ifEmpty { NativeWords.NOTHING }, style = DsWidgetType.Text.copy(color = DsColors.T2))
        }
        return@NativeMeasured
    }
    val legendAt = c.s("legend") ?: "top"
    val showLegend = legendAt != "none" && (if (model.kind == "pie") model.slices.size >= 2 else model.series.size >= 2)
    val said = Modifier.semantics { contentDescription = chartWords(model, ctx) }
    if (model.horizontal && model.kind == "bar") {
        Column(Modifier.fillMaxWidth().then(said)) {
            if (showLegend && legendAt == "top") NLegend(model, ctx)
            NHBars(model, ctx)
            if (showLegend && legendAt == "bottom") NLegend(model, ctx)
        }
        return@NativeMeasured
    }
    val end = legendAt == "end" && model.kind == "pie" && box.cls == WidthClass.Wide
    Column(Modifier.fillMaxWidth().then(said), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        if (showLegend && legendAt == "top" || showLegend && legendAt == "end" && !end) NLegend(model, ctx)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S4)) {
            NPlot(model, ctx, measurer, surface, (if (model.kind == "pie") Modifier.size(height) else Modifier.weight(1f)).height(height))
            if (end) NLegend(model, ctx, column = true)
        }
        if (showLegend && legendAt == "bottom") NLegend(model, ctx)
    }
}

private fun chartWords(m: ChartModel, ctx: BindCtx): String =
    if (m.kind == "pie") m.slices.joinToString(", ") { "${it.first} ${NativeBind.format(JsonPrimitive(it.second), m.format, ctx)}" }
    else m.series.joinToString("; ") { s -> s.name + ": " + s.values.mapIndexed { i, v -> "${m.labels.getOrElse(i) { "" }} ${NativeBind.format(v?.let { JsonPrimitive(it) }, m.format, ctx)}" }.joinToString(", ") }

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NLegend(m: ChartModel, ctx: BindCtx, column: Boolean = false) {
    val entries: List<Triple<String, Color, String>> = if (m.kind == "pie") {
        val sum = m.slices.sumOf { it.second }.takeIf { it > 0 } ?: 1.0
        // With format pct the value is the share already: the share alone.
        m.slices.map { (l, v, col) -> Triple(l, col, if (m.format == "pct") WidgetFormat.format(JsonPrimitive(v / sum * 100), "pct") else NativeBind.format(JsonPrimitive(v), m.format, ctx) + " · " + WidgetFormat.format(JsonPrimitive(v / sum * 100), "pct")) }
    } else m.series.map { Triple(it.name, it.color, "") }
    @Composable fun entry(e: Triple<String, Color, String>) = Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
        Box(Modifier.size(DsWidgetDimens.Swatch8).background(e.second, androidx.compose.foundation.shape.RoundedCornerShape(DsWidgetDimens.SwatchR)))
        Text(e.first, style = DsWidgetType.MetricLabel, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (e.third.isNotEmpty()) Text(e.third, style = DsWidgetType.Mono12.copy(color = DsColors.T2), maxLines = 1)
    }
    if (column) Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) { entries.forEach { entry(it) } }
    else FlowRow(horizontalArrangement = Arrangement.spacedBy(DsWidgetDimens.LegendGap), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) { entries.forEach { entry(it) } }
}

/** Horizontal bars in the rank look: rows 28, the label 12 --t2 left, the bar 8 on --bg3, the value mono right. */
@Composable
private fun NHBars(m: ChartModel, ctx: BindCtx) {
    val top = if (m.stacked) (0 until m.count).maxOfOrNull { i -> m.series.sumOf { it.values.getOrNull(i) ?: 0.0 } } ?: 1.0 else m.series.flatMap { it.values.filterNotNull() }.maxOrNull() ?: 1.0
    Column(Modifier.fillMaxWidth()) {
        for (i in 0 until m.count) {
            Row(Modifier.fillMaxWidth().heightIn(min = DsWidgetDimens.HBarRow), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                Text(m.labels[i], style = DsWidgetType.MetricLabel, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(BarLabelW))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                    val bars = if (m.stacked) listOf(m.series) else m.series.map { listOf(it) }
                    for (group in bars) {
                        Box(Modifier.fillMaxWidth().height(if (m.series.size > 1 && !m.stacked) DsWidgetDimens.BarH else DsWidgetDimens.HBarH).drawWithCache {
                            val r = CornerRadius(DsWidgetDimens.BarR.toPx())
                            onDrawBehind {
                                drawRoundRect(DsColors.Bg3, cornerRadius = r)
                                var x = 0f
                                for (s in group) {
                                    val w = ((s.values.getOrNull(i) ?: 0.0) / top * size.width).toFloat()
                                    if (w > 0) drawRoundRect(s.color, Offset(x, 0f), Size(w, size.height), r)
                                    x += w
                                }
                            }
                        })
                    }
                }
                val v = if (m.stacked) m.series.sumOf { it.values.getOrNull(i) ?: 0.0 } else m.series.firstOrNull()?.values?.getOrNull(i)
                Text(NativeBind.format(v?.let { JsonPrimitive(it) }, m.format, ctx), style = DsWidgetType.Mono12.copy(color = DsColors.T1), maxLines = 1)
            }
        }
    }
}

/** The spark: a 2 px line in --t2 (or one series colour), no axes, no chrome. */
@Composable
internal fun NSpark(values: List<Double>, modifier: Modifier, color: Color = DsColors.T2) {
    Spacer(modifier.drawWithCache {
        val w = DsWidgetDimens.LineW.toPx()
        val path = Path()
        if (values.size >= 2) {
            val lo = values.min(); val hi = values.max().let { if (it == lo) lo + 1 else it }
            // As the web's: 2 clear above and below the line; and the line's round ends stay inside the box, so the
            // spark ends on the same edges as the text above it.
            val m = 2.dp.toPx()
            values.forEachIndexed { i, v ->
                val x = w / 2 + i / (values.size - 1f) * (size.width - w)
                val y = m + (1 - ((v - lo) / (hi - lo)).toFloat()) * (size.height - 2 * m)
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
        }
        onDrawBehind { drawPath(path, color, style = Stroke(w, cap = StrokeCap.Round, join = StrokeJoin.Round)) }
    })
}

/** The plot: axes, grid, marks; the tooltip while a pointer or finger is on it. */
@Composable
private fun NPlot(m: ChartModel, ctx: BindCtx, measurer: TextMeasurer, surface: Color, modifier: Modifier) {
    var tip by remember(m) { mutableStateOf<Int?>(null) }
    Spacer(
        modifier
            .pointerInput(m) {
                awaitPointerEventScope {
                    while (true) {
                        val e = awaitPointerEvent()
                        val p = e.changes.firstOrNull() ?: continue
                        val touch = p.type == androidx.compose.ui.input.pointer.PointerType.Touch
                        when (e.type) {
                            PointerEventType.Exit -> if (!touch) tip = null
                            PointerEventType.Move, PointerEventType.Enter -> if (!touch || p.pressed) tip = ChartDraw.indexAt(m, p.position.x, size.width.toFloat(), density)
                            PointerEventType.Press -> tip = ChartDraw.indexAt(m, p.position.x, size.width.toFloat(), density)
                            // A finger shows the tooltip while it is down only (F186).
                            PointerEventType.Release -> if (touch) tip = null
                            else -> {}
                        }
                    }
                }
            }
            .drawWithCache {
                val plan = ChartDraw.plan(m, ctx, measurer, surface)
                onDrawBehind {
                    plan.draw(this)
                    tip?.let { ChartDraw.tooltip(this, m, plan, it, ctx, measurer) }
                }
            },
    )
}

/** What a chart draws, worked out once per size and model (drawWithCache), then drawn; also used for a PNG export. */
internal object ChartDraw {
    /** A chart's drawing; drawing it also leaves where its plot and its points are, for the tooltip. */
    class Plan {
        var area: Rect = Rect.Zero
        var xAt: (Int) -> Float = { 0f }
        var draw: DrawScope.() -> Unit = {}
    }

    fun indexAt(m: ChartModel, x: Float, width: Float, density: Float): Int? {
        if (m.count == 0 || m.kind == "pie") return null
        val left = DsWidgetDimens.AxisW.value * density
        val w = (width - left).coerceAtLeast(1f)
        val f = ((x - left) / w).coerceIn(0f, 1f)
        return if (m.kind == "bar") (f * m.count).toInt().coerceIn(0, m.count - 1) else kotlin.math.round(f * (m.count - 1)).toInt().coerceIn(0, m.count - 1)
    }

    fun plan(m: ChartModel, ctx: BindCtx, measurer: TextMeasurer, surface: Color): Plan {
        val plan = Plan()
        plan.draw = {
            val left = if (m.kind == "pie") 0f else DsWidgetDimens.AxisW.toPx()
            val bottom = if (m.kind == "pie") 0f else DsWidgetDimens.AxisH.toPx()
            val area = Rect(left, DsWidgetDimens.Marker.toPx() / 2 + 6f, size.width - DsWidgetDimens.Marker.toPx() / 2, size.height - bottom)
            plan.area = area
            if (m.kind == "pie") drawPie(m, ctx, measurer, surface)
            else {
                val y: (Double) -> Float = { v -> (area.bottom - (v - m.yMin) / (m.yMax - m.yMin) * area.height).toFloat() }
                // Grid at the ticks, 1 px --line; the baseline 1 px --line-2; labels 11 mono --t3.
                for (t in m.ticks) {
                    val yy = y(t)
                    drawLine(if (t == m.yMin) DsColors.Line2 else DsColors.Line, Offset(area.left, yy), Offset(area.right, yy), DsDimens.Hairline.toPx())
                    val l = measurer.measure(NativeBind.format(JsonPrimitive(t), m.format.ifEmpty { "compact" }, ctx), DsWidgetType.Mono11)
                    drawText(l, topLeft = Offset((area.left - DsDimens.S15.toPx() - l.size.width).coerceAtLeast(0f), yy - l.size.height / 2f))
                }
                val n = m.count
                val band = area.width / max(1, n)
                val lo = m.xScale?.min ?: m.xs.minOrNull() ?: 0.0
                val hi = (m.xScale?.max ?: m.xs.maxOrNull() ?: 1.0).let { if (it == lo) lo + 1 else it }
                val xAt: (Int) -> Float = { i ->
                    when {
                        m.kind == "bar" -> area.left + band * (i + .5f)
                        m.numericX && m.xs.size > 1 -> area.left + ((m.xs[i] - lo) / (hi - lo)).toFloat() * area.width
                        n <= 1 -> area.left + area.width / 2
                        else -> area.left + i / (n - 1f) * area.width
                    }
                }
                plan.xAt = xAt
                // x labels (One chart look): a scatter's at its nice steps; the rest on data points by the shared
                // rule, as many as fit: the plot's width over the longest label's characters × 6.6 + 12.
                val fit = NChartData.labelsFit(area.width / density, m.labels.maxOfOrNull { it.length } ?: 0)
                fun label(text: String, x: Float) {
                    val l = measurer.measure(text, DsWidgetType.Mono11)
                    drawText(l, topLeft = Offset((x - l.size.width / 2f).coerceIn(0f, (size.width - l.size.width).coerceAtLeast(0f)), area.bottom + DsDimens.S1.toPx()))
                }
                val xs = m.xScale
                when {
                    xs != null -> for (t in xs.ticks) label(NativeBind.format(JsonPrimitive(t), "compact", ctx), area.left + ((t - lo) / (hi - lo)).toFloat() * area.width)
                    else -> for (i in NChartData.xLabelIndices(n, fit, category = m.kind == "bar" || !m.numericX)) if (m.labels[i].isNotEmpty()) label(m.labels[i], xAt(i))
                }
                when (m.kind) {
                    "bar" -> drawBars(m, area, band, y, surface)
                    "scatter" -> drawScatter(m, xAt, y, surface)
                    else -> drawLines(m, xAt, y, surface)
                }
                for ((v, label) in m.refs) {
                    val yy = y(v)
                    drawLine(DsColors.T2, Offset(area.left, yy), Offset(area.right, yy), DsWidgetDimens.RefLine.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(DsWidgetDimens.RefDash.toPx(), DsWidgetDimens.RefGap.toPx())))
                    val l = measurer.measure("$label ${NativeBind.format(JsonPrimitive(v), m.format, ctx)}".trim(), DsWidgetType.Mono11.copy(color = DsColors.T2))
                    drawText(l, topLeft = Offset(area.right - l.size.width, yy - l.size.height - DsDimens.S05.toPx()))
                }
            }
        }
        return plan
    }

    private fun DrawScope.drawBars(m: ChartModel, area: Rect, band: Float, y: (Double) -> Float, surface: Color) {
        val groups = if (m.stacked) 1 else m.series.size
        val gap = DsWidgetDimens.BarGroupGap.toPx()
        val thick = min(DsWidgetDimens.BarMax.toPx(), (band * .7f - gap * (groups - 1)) / groups)
        val r = DsWidgetDimens.BarRound.toPx()
        for (i in 0 until m.count) {
            val cx = area.left + band * (i + .5f)
            if (m.stacked) {
                var acc = 0.0
                m.series.forEachIndexed { si, s ->
                    val v = s.values.getOrNull(i) ?: 0.0
                    if (v <= 0) return@forEachIndexed
                    val y0 = y(acc); val y1 = y(acc + v)
                    val top = si == m.series.indexOfLast { (it.values.getOrNull(i) ?: 0.0) > 0 }
                    roundBar(cx - thick / 2, y1, thick, (y0 - y1 - if (acc > 0) gap else 0f).coerceAtLeast(0f), if (top) r else 0f, s.color)
                    acc += v
                }
            } else {
                val w = thick * groups + gap * (groups - 1)
                m.series.forEachIndexed { si, s ->
                    val v = s.values.getOrNull(i) ?: return@forEachIndexed
                    val x = cx - w / 2 + si * (thick + gap)
                    val y0 = y(max(m.yMin, 0.0)); val y1 = y(v)
                    roundBar(x, min(y0, y1), thick, abs(y0 - y1), r, s.color)
                }
            }
        }
    }

    /** A bar with its value's end round (4) and the baseline end square. */
    private fun DrawScope.roundBar(x: Float, top: Float, w: Float, h: Float, r: Float, color: Color) {
        if (h <= 0f) return
        val rr = min(r, min(w / 2, h))
        val path = Path().apply { addRoundRect(RoundRect(Rect(x, top, x + w, top + h), topLeft = CornerRadius(rr), topRight = CornerRadius(rr))) }
        drawPath(path, color)
    }

    private fun DrawScope.drawLines(m: ChartModel, xAt: (Int) -> Float, y: (Double) -> Float, surface: Color) {
        val w = DsWidgetDimens.LineW.toPx()
        val base = DoubleArray(m.count)
        for (s in m.series) {
            val path = Path()
            val fill = Path()
            var started = false
            var firstX = 0f
            var lastX = 0f
            val tops = ArrayList<Offset>()
            for (i in 0 until m.count) {
                val v = s.values.getOrNull(i) ?: continue
                val vv = if (m.stacked) base[i] + v else v
                val p = Offset(xAt(i), y(vv))
                tops += p
                if (!started) { path.moveTo(p.x, p.y); firstX = p.x; started = true } else path.lineTo(p.x, p.y)
                lastX = p.x
            }
            if (m.kind == "area" && tops.isNotEmpty()) {
                fill.moveTo(tops.first().x, tops.first().y)
                for (p in tops.drop(1)) fill.lineTo(p.x, p.y)
                if (m.stacked) for (i in m.count - 1 downTo 0) fill.lineTo(xAt(i), y(base[i])) else { fill.lineTo(lastX, y(max(m.yMin, 0.0))); fill.lineTo(firstX, y(max(m.yMin, 0.0))) }
                fill.close()
                drawPath(fill, s.color.copy(alpha = DsWidgetDimens.AreaAlpha))
            }
            drawPath(path, s.color, style = Stroke(w, cap = StrokeCap.Round, join = StrokeJoin.Round, pathEffect = dashFor(s.cue, w)))
            if (m.lastPoint && tops.isNotEmpty()) marker(tops.last(), s.color, surface)
            if (m.stacked) for (i in 0 until m.count) base[i] += s.values.getOrNull(i) ?: 0.0
        }
    }

    private fun DrawScope.marker(p: Offset, color: Color, surface: Color, d: Float = DsWidgetDimens.Marker.toPx()) {
        drawCircle(surface, d / 2 + DsWidgetDimens.MarkerRing.toPx(), p)
        drawCircle(color, d / 2, p)
    }

    private fun DrawScope.drawScatter(m: ChartModel, xAt: (Int) -> Float, y: (Double) -> Float, surface: Color) {
        val d = DsWidgetDimens.Point.toPx()
        for (s in m.series) for (i in 0 until m.count) {
            val v = s.values.getOrNull(i) ?: continue
            val p = Offset(xAt(i), y(v))
            val ring = DsWidgetDimens.MarkerRing.toPx()
            when (s.cue % 4) {
                1 -> { drawRect(surface, Offset(p.x - d / 2 - ring, p.y - d / 2 - ring), Size(d + ring * 2, d + ring * 2)); drawRect(s.color, Offset(p.x - d / 2, p.y - d / 2), Size(d, d)) }
                2 -> drawPath(Path().apply { moveTo(p.x, p.y - d / 2 - 1); lineTo(p.x + d / 2 + 1, p.y + d / 2); lineTo(p.x - d / 2 - 1, p.y + d / 2); close() }, s.color)
                3 -> drawPath(Path().apply { moveTo(p.x, p.y - d / 2 - 1); lineTo(p.x + d / 2 + 1, p.y); lineTo(p.x, p.y + d / 2 + 1); lineTo(p.x - d / 2 - 1, p.y); close() }, s.color)
                else -> marker(p, s.color, surface, d)
            }
        }
    }

    private fun DrawScope.drawPie(m: ChartModel, ctx: BindCtx, measurer: TextMeasurer, surface: Color) {
        val sum = m.slices.sumOf { it.second }.takeIf { it > 0 } ?: return
        val d = min(size.width, size.height)
        val tl = Offset((size.width - d) / 2, (size.height - d) / 2)
        val stroke = d / 2 * (1 - DsWidgetDimens.PieHole)
        var a = -90f
        for ((_, v, col) in m.slices) {
            val sweep = (v / sum * 360).toFloat()
            drawArc(col, a, sweep, false, tl + Offset(stroke / 2, stroke / 2), Size(d - stroke, d - stroke), style = Stroke(stroke))
            // 2 px gaps of the surface between slices.
            val rad = Math.toRadians(a.toDouble())
            val c = Offset(tl.x + d / 2, tl.y + d / 2)
            drawLine(surface, c + Offset((kotlin.math.cos(rad) * d / 2 * DsWidgetDimens.PieHole).toFloat(), (kotlin.math.sin(rad) * d / 2 * DsWidgetDimens.PieHole).toFloat()), c + Offset((kotlin.math.cos(rad) * d / 2).toFloat(), (kotlin.math.sin(rad) * d / 2).toFloat()), DsWidgetDimens.PieGap.toPx())
            a += sweep
        }
        if (NChartData.holeShowsTotal(m)) {
            val l = measurer.measure(NativeBind.format(JsonPrimitive(sum), m.format, ctx), DsWidgetType.Total)
            drawText(l, topLeft = Offset((size.width - l.size.width) / 2, (size.height - l.size.height) / 2))
        }
    }

    fun tooltip(s: DrawScope, m: ChartModel, plan: Plan, i: Int, ctx: BindCtx, measurer: TextMeasurer) = with(s) {
        val x = plan.xAt(i)
        val area = plan.area
        if (m.kind == "line" || m.kind == "area") drawLine(DsColors.Line2, Offset(x, area.top), Offset(x, area.bottom), DsDimens.Hairline.toPx())
        val rows = m.series.mapNotNull { se -> se.values.getOrNull(i)?.let { se to it } }
        if (m.kind == "line" || m.kind == "area") {
            var acc = 0.0
            for ((se, v) in rows) {
                acc += v
                val vv = if (m.stacked) acc else v
                val yy = (area.bottom - (vv - m.yMin) / (m.yMax - m.yMin) * area.height).toFloat()
                drawCircle(DsColors.Bg2, (DsWidgetDimens.Marker.toPx() / 2) + DsWidgetDimens.MarkerRing.toPx(), Offset(x, yy))
                drawCircle(se.color, DsWidgetDimens.Marker.toPx() / 2, Offset(x, yy))
            }
        }
        val head = measurer.measure(m.labels.getOrElse(i) { "" }, DsWidgetType.MetricLabel)
        val lines = rows.map { (se, v) -> se to measurer.measure(se.name + "  " + NativeBind.format(JsonPrimitive(v), m.format, ctx), DsWidgetType.Mono12.copy(color = DsColors.T1)) }
        val padH = DsWidgetDimens.TipPadH.toPx(); val padV = DsWidgetDimens.TipPadV.toPx(); val sw = DsWidgetDimens.Swatch8.toPx()
        val w = max(head.size.width.toFloat(), (lines.maxOfOrNull { it.second.size.width } ?: 0) + sw + DsDimens.S15.toPx()) + padH * 2
        val h = head.size.height + lines.sumOf { it.second.size.height } + padV * 2
        val left = (if (x + 8.dp.toPx() + w < size.width) x + 8.dp.toPx() else x - 8.dp.toPx() - w).coerceAtLeast(0f)
        val top = 0f
        drawRoundRect(DsColors.Bg2, Offset(left, top), Size(w, h), CornerRadius(DsDimens.RCtl.toPx()))
        drawRoundRect(DsColors.Line2, Offset(left, top), Size(w, h), CornerRadius(DsDimens.RCtl.toPx()), style = Stroke(DsDimens.Hairline.toPx()))
        drawText(head, topLeft = Offset(left + padH, top + padV))
        var yy = top + padV + head.size.height
        for ((se, l) in lines) {
            drawRoundRect(se.color, Offset(left + padH, yy + (l.size.height - sw) / 2), Size(sw, sw), CornerRadius(DsWidgetDimens.SwatchR.toPx()))
            drawText(l, topLeft = Offset(left + padH + sw + DsDimens.S15.toPx(), yy))
            yy += l.size.height
        }
    }
}

// ─── Its own sizes ───

/** A bar's name, so the bars start together. */
private val BarLabelW = 96.dp
