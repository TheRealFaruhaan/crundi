package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsWidgetDimens
import mv.obitech.crundi.ui.ds.DsWidgetType
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.Stable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.ParentDataModifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsCard
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsTab
import mv.obitech.crundi.ui.panels.WidgetFormat
import mv.obitech.crundi.ui.ds.DsTabs
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsType

/** Every component this renderer draws: the schema's 47 (NativeLogicTest holds the two lists equal). */
val NATIVE_COMPONENTS: Set<String> = setOf(
    "stack", "row", "grid", "split", "section", "tabs", "accordion", "card", "divider", "form",
    "text", "heading", "metric", "kv", "list", "table", "badge", "progress", "checklist", "timeline", "calendar", "heatmap",
    "countdown", "log", "code", "image", "icon", "alert", "empty", "audio",
    "chart", "svg", "graph",
    "button", "choice", "input", "date", "slider", "switch", "stepper", "rating", "color", "file", "draw", "camera", "mic", "download",
)

/** One component: drawn while its show holds and its hide does not; an unknown type is the failed line. */
@Composable
internal fun NComp(e: JsonElement?, ctx: BindCtx, modifier: Modifier = Modifier) {
    val c = e.comp() ?: return
    // A log's own show is how many lines it shows, not a condition.
    if (c.containsKey("show") && c.s("type") != "log" && !boundCond(c["show"], ctx)) return
    if (c.containsKey("hide") && boundCond(c["hide"], ctx)) return
    val label = c.s("label")
    val m = if (label != null && c.s("type") in setOf("svg", "image")) modifier.semantics { contentDescription = label } else modifier
    when (val t = c.s("type")) {
        "stack" -> NStack(c, ctx, m)
        "row" -> NRow(c, ctx, m)
        "grid" -> NGrid(c, ctx, m)
        "split" -> NSplit(c, ctx, m)
        "section" -> NSection(c, ctx, m)
        "tabs" -> NTabs(c, ctx, m)
        "accordion" -> NAccordion(c, ctx, m)
        "card" -> NCard(c, ctx, m)
        "divider" -> NDivider(m)
        "form" -> NFormView(c, ctx, m)
        "text" -> NText(c, ctx, m)
        "heading" -> NHeading(c, ctx, m)
        "metric" -> NMetric(c, ctx, m)
        "kv" -> NKv(c, ctx, m)
        "list" -> NList(c, ctx, m)
        "table" -> NTable(c, ctx, m)
        "badge" -> NBadge(c, ctx, m)
        "progress" -> NProgress(c, ctx, m)
        "checklist" -> NChecklist(c, ctx, m)
        "timeline" -> NTimeline(c, ctx, m)
        "calendar" -> NCalendarView(c, ctx, m)
        "heatmap" -> NHeatmap(c, ctx, m)
        "countdown" -> NCountdown(c, ctx, m)
        "log" -> NLog(c, ctx, m)
        "code" -> NCode(c, ctx, m)
        "image" -> NImage(c, ctx, m)
        "icon" -> NIcon(c, ctx, m)
        "alert" -> NAlert(c, ctx, m)
        "empty" -> NEmpty(c, ctx, m)
        "audio" -> NAudio(c, ctx, m)
        "chart" -> NChart(c, ctx, m)
        "svg" -> NSvg(c, ctx, m)
        "graph" -> NGraph(c, ctx, m)
        "button" -> NButton(c, ctx, m)
        "choice" -> NChoice(c, ctx, m)
        "input" -> NInput(c, ctx, m)
        "date" -> NDate(c, ctx, m)
        "slider" -> NSlider(c, ctx, m)
        "switch" -> NSwitchField(c, ctx, m)
        "stepper" -> NStepper(c, ctx, m)
        "rating" -> NRating(c, ctx, m)
        "color" -> NColor(c, ctx, m)
        "file" -> NFileField(c, ctx, m)
        "draw" -> NDraw(c, ctx, m)
        "camera" -> NCamera(c, ctx, m)
        "mic" -> NMic(c, ctx, m)
        "download" -> NDownload(c, ctx, m)
        else -> DsAlertLine(DsAlertTone.Bad, NativeWords.notAComponent(t ?: "undefined"), m)
    }
}

/** A slot's components: a list, or one component written alone. */
internal fun slot(v: JsonElement?): List<JsonElement> = when (v) {
    is JsonArray -> v
    is JsonObject -> listOf(v)
    else -> emptyList()
}

@Composable
private fun gapOf(c: JsonObject, default: Int): Dp {
    val box = LocalNativeBox.current
    val compact = LocalNativeCompact.current
    val d = if (compact) (default / 2).coerceAtLeast(4) else default
    return NativeLayout.gap(c["gap"], box.cls, d)
}

private fun hAlign(a: String?): Alignment.Horizontal = when (a) { "center" -> Alignment.CenterHorizontally; "end" -> Alignment.End; else -> Alignment.Start }
private fun vAlign(a: String?): Alignment.Vertical = when (a) { "center" -> Alignment.CenterVertically; "end" -> Alignment.Bottom; else -> Alignment.Top }

// ─── stack ───

@Composable
internal fun NStack(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) = NativeMeasured(modifier.fillMaxWidth()) { box ->
    val align = NativeLayout.resolveString(c["align"], box.cls)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gapOf(c, DsWidgetDimens.StackGap)), horizontalAlignment = hAlign(align)) {
        for (ch in slot(c["children"])) NComp(ch, ctx, if (align == "stretch" || align == null) Modifier.fillMaxWidth() else Modifier)
    }
}

// ─── row ───

private val ROW_SHARES = setOf("stack", "row", "grid", "split", "section", "tabs", "accordion", "card", "form")

/** A child's width option in a row (4.2): auto, fill, a share, or a width; and its narrowest. */
@Composable
private fun androidx.compose.foundation.layout.RowScope.rowChild(ch: JsonElement, cls: WidthClass): Modifier {
    val o = ch.comp() ?: return Modifier
    var m: Modifier = Modifier
    val w = NativeLayout.resolve(o["width"], cls)
    val share = w.str()?.let { s -> if (s == "fill") 1f else s.removeSuffix("fr").takeIf { s.endsWith("fr") }?.toFloatOrNull() }
    val fixed = (w as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
    if (share != null) m = m.weight(share, fill = true)
    if (fixed != null) m = m.width(fixed.coerceIn(24.0, 960.0).dp)
    // A layout child with no width takes an equal share (as the web's flex: 1 1 0).
    if (w == null && o.s("type") in ROW_SHARES) m = m.weight(1f, fill = true)
    NativeLayout.resolveNumber(o["minWidth"], cls)?.let { m = m.widthIn(min = it.coerceIn(0.0, 960.0).dp) }
    return m
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun NRow(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) = NativeMeasured(modifier.fillMaxWidth()) { box ->
    val gap = gapOf(c, DsWidgetDimens.RowGap)
    val below = NativeLayout.resolveNumber(c["stackBelow"], box.cls)
    val kids = slot(c["children"])
    if (below != null && NativeLayout.splitStacked(box.width, below)) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gap)) { for (ch in kids) NComp(ch, ctx, Modifier.fillMaxWidth()) }
        return@NativeMeasured
    }
    val align = NativeLayout.resolveString(c["align"], box.cls)
    val justify = NativeLayout.resolveString(c["justify"], box.cls)
    val wrap = NativeLayout.resolveBool(c["wrap"], box.cls) ?: true
    val h = when (justify) {
        "center" -> Arrangement.spacedBy(gap, Alignment.CenterHorizontally)
        "end" -> Arrangement.spacedBy(gap, Alignment.End)
        "between" -> Arrangement.SpaceBetween
        else -> Arrangement.spacedBy(gap)
    }
    val baseline = align == "baseline"
    val va = if (align == "center" || align == null) Alignment.CenterVertically else vAlign(align)
    if (baseline) {
        // On the baseline (F106): every child at its own width, lines wrapping, each line on its first baseline.
        NBaselineFlow(gap, justify, wrap) { for (ch in kids) NComp(ch, ctx) }
    } else if (wrap) {
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = h, verticalArrangement = Arrangement.spacedBy(gap), itemVerticalAlignment = va) {
            for (ch in kids) NComp(ch, ctx, rowChild(ch, box.cls))
        }
    } else {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = h, verticalAlignment = va) {
            for (ch in kids) NComp(ch, ctx, rowChild(ch, box.cls))
        }
    }
}

/**
 * A row on the baseline: children measured at their own width (at most the row's), placed in lines that wrap when
 * the next one does not fit, each line's children on its first baseline (a child with none sits on its bottom);
 * [justify] end, center or between per line.
 */
@Composable
private fun NBaselineFlow(gap: Dp, justify: String?, wrap: Boolean = true, content: @Composable () -> Unit) {
    Layout(content, Modifier.fillMaxWidth()) { ms, cs ->
        val g = gap.roundToPx()
        val width = cs.maxWidth
        val ps = ms.map { it.measure(Constraints(maxWidth = width)) }
        fun base(i: Int): Int = ps[i][androidx.compose.ui.layout.FirstBaseline].let { if (it == androidx.compose.ui.layout.AlignmentLine.Unspecified) ps[i].height else it }
        val lines = ArrayList<ArrayList<Int>>()
        var x = 0
        ps.forEachIndexed { i, p ->
            // One line while the children fit; wrap:false never wraps (owner, 20 Dec).
            if (lines.isEmpty() || (wrap && x > 0 && x + p.width > width)) { lines += ArrayList<Int>(); x = 0 }
            lines.last() += i
            x += p.width + g
        }
        val pos = arrayOfNulls<androidx.compose.ui.unit.IntOffset>(ps.size)
        var y = 0
        for (line in lines) {
            val top = line.maxOf { base(it) }
            val used = line.sumOf { ps[it].width } + g * (line.size - 1)
            val free = (width - used).coerceAtLeast(0)
            val between = if (justify == "between" && line.size > 1) free / (line.size - 1) else 0
            var xx = when (justify) { "end" -> free; "center" -> free / 2; else -> 0 }
            var tall = 0
            for (i in line) {
                pos[i] = androidx.compose.ui.unit.IntOffset(xx, y + top - base(i))
                tall = maxOf(tall, top - base(i) + ps[i].height)
                xx += ps[i].width + g + between
            }
            y += tall + g
        }
        layout(width, (y - g).coerceAtLeast(0)) { ps.forEachIndexed { i, p -> p.placeRelative(pos[i]!!) } }
    }
}

// ─── grid ───

private data class GridCell(val span: Int, val full: Boolean, val rowSpan: Int) : ParentDataModifier {
    override fun Density.modifyParentData(parentData: Any?) = this@GridCell
}

/**
 * Columns of equal width (4.2): `columns` for the class, else auto-fit at least `min` (140) wide; children take
 * `span` columns (or the full row) and `rowSpan` rows, placed in order as CSS grid places them. Items in a row
 * stretch to its height unless `align` says otherwise.
 */
@Composable
internal fun NGrid(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) = NativeMeasured(modifier.fillMaxWidth()) { box ->
    val itemTpl = c["item"].comp()
    val all = if (itemTpl != null) boundItems(c["items"], ctx) else emptyList()
    val rows = all.take(DRAWN)
    val kids: List<Pair<JsonElement, BindCtx>> = if (itemTpl != null) rows.mapIndexed { i, r -> itemTpl to RowCtx(ctx, r, i) } else slot(c["children"]).map { it to ctx }
    if (itemTpl != null && rows.isEmpty()) {
        c["empty"]?.let { NText(JsonObject(mapOf("text" to it, "tone" to JsonPrimitive("muted"))), ctx) }
        return@NativeMeasured
    }
    val gap = gapOf(c, DsWidgetDimens.GridGap)
    val n = NativeLayout.gridColumns(box.width, c["columns"], c.n("min")?.coerceIn(80.0, 480.0) ?: DsWidgetDimens.GridMin, c["gap"], if (c["columns"] == null) kids.size else null).coerceIn(1, 6)  // 1 to 6, as the web and the schema (F231)
    val align = NativeLayout.resolveString(c["align"], box.cls) ?: "stretch"
    val inGrid = n
    Column(Modifier.fillMaxWidth()) {
    CompositionLocalProvider(LocalInGrid provides true) {
        Layout(
            content = {
                for ((ch, cx) in kids) {
                    val o = ch.comp()
                    val span = o?.let { NativeLayout.resolve(it["span"], box.cls) }
                    val full = span.str() == "full"
                    val s = (span as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.toInt() ?: 1
                    val rs = o?.let { NativeLayout.resolveNumber(it["rowSpan"], box.cls) }?.toInt() ?: 1
                    Box(GridCell(s, full, rs.coerceIn(1, 6))) { NComp(ch, cx, Modifier.fillMaxWidth()) }
                }
            },
            modifier = Modifier.fillMaxWidth(),
        ) { ms, cs ->
            val g = gap.roundToPx()
            val total = cs.maxWidth
            val colW = ((total - g * (inGrid - 1)).coerceAtLeast(0)) / inGrid
            // Placement: first free run of columns, scanning rows in order.
            val taken = ArrayList<BooleanArray>()
            fun free(r: Int, col: Int, span: Int, rs: Int): Boolean {
                for (rr in r until r + rs) { while (taken.size <= rr) taken += BooleanArray(inGrid); for (cc in col until col + span) if (taken[rr][cc]) return false }
                return true
            }
            data class Slot(val m: Measurable, val r: Int, val col: Int, val span: Int, val rs: Int)
            val slots = ArrayList<Slot>()
            var cr = 0; var cc = 0
            for (m in ms) {
                val d = m.parentData as? GridCell ?: GridCell(1, false, 1)
                val span = if (d.full) inGrid else d.span.coerceIn(1, inGrid)
                var r = cr; var col = cc
                while (true) {
                    if (col + span > inGrid) { r++; col = 0; continue }
                    if (free(r, col, span, d.rowSpan)) break
                    col++
                }
                for (rr in r until r + d.rowSpan) for (x in col until col + span) taken[rr][x] = true
                slots += Slot(m, r, col, span, d.rowSpan)
                cr = r; cc = col + span
            }
            val rowsN = taken.size
            fun wOf(s: Slot) = s.span * colW + (s.span - 1) * g
            // Heights: each item's own (its intrinsic when items stretch), then rows tall enough for what spans them.
            val own = slots.map { s ->
                if (align == "stretch") runCatching { s.m.maxIntrinsicHeight(wOf(s)) }.getOrDefault(-1) else -1
            }
            val rowH = IntArray(rowsN)
            slots.forEachIndexed { i, s -> if (s.rs == 1 && own[i] >= 0) rowH[s.r] = maxOf(rowH[s.r], own[i]) }
            slots.forEachIndexed { i, s ->
                if (s.rs > 1 && own[i] >= 0) {
                    val have = (s.r until s.r + s.rs).sumOf { rowH[it] } + g * (s.rs - 1)
                    if (own[i] > have) rowH[s.r + s.rs - 1] += own[i] - have
                }
            }
            val placed = slots.mapIndexed { i, s ->
                val hh = (s.r until s.r + s.rs).sumOf { rowH[it] } + g * (s.rs - 1)
                val p = if (own[i] >= 0) s.m.measure(Constraints.fixed(wOf(s), hh.coerceAtLeast(0)))
                else s.m.measure(Constraints(minWidth = wOf(s), maxWidth = wOf(s)))
                p
            }
            // Rows measured without intrinsics take their tallest item.
            slots.forEachIndexed { i, s -> if (own[i] < 0 && s.rs == 1) rowH[s.r] = maxOf(rowH[s.r], placed[i].height) }
            val top = IntArray(rowsN)
            for (r in 1 until rowsN) top[r] = top[r - 1] + rowH[r - 1] + g
            val height = if (rowsN == 0) 0 else top[rowsN - 1] + rowH[rowsN - 1]
            layout(total, height) {
                slots.forEachIndexed { i, s ->
                    val p = placed[i]
                    val cellH = (s.r until s.r + s.rs).sumOf { rowH[it] } + g * (s.rs - 1)
                    val dy = when (align) { "center" -> (cellH - p.height) / 2; "end" -> cellH - p.height; else -> 0 }
                    p.placeRelative(s.col * (colW + g), top[s.r] + dy)
                }
            }
        }
    }
    // Past 500 items, "and n more" (as the web's, F188).
    NMore(all.size - rows.size)
    }
}

/** Inside a grid (a metric there takes sm when the grid is narrow). */
internal val LocalInGrid = androidx.compose.runtime.compositionLocalOf { false }

/** At most this many items of a list drawn, then "and n more". */
internal const val DRAWN = 500

// ─── split ───

@Composable
internal fun NSplit(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) = NativeMeasured(modifier.fillMaxWidth()) { box ->
    val below = NativeLayout.resolveNumber(c["stackBelow"], box.cls) ?: DsWidgetDimens.SplitStackBelow
    val sideW = (NativeLayout.resolveNumber(c["sidebarWidth"], box.cls) ?: NativeLayout.resolveString(c["sidebarWidth"], box.cls)?.toDoubleOrNull() ?: DsWidgetDimens.SidebarWidth.toDouble()).dp
    val end = NativeLayout.resolveString(c["side"], box.cls) == "end"
    val sidebar = slot(c["sidebar"])
    val main = slot(c["main"])
    val gap = DsDimens.S3
    if (NativeLayout.splitStacked(box.width, below)) {
        val last = NativeLayout.resolveString(c["sidebarAt"], box.cls) == "last"
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gap)) {
            val first = if (last) main else sidebar
            val second = if (last) sidebar else main
            NColumn(first, ctx)
            Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
            NColumn(second, ctx)
        }
    } else {
        // The 1 px rule between them runs the row's full height: drawn behind it, at the gap's middle.
        Row(Modifier.fillMaxWidth().drawBehind {
            val x = if (end) size.width - (sideW + gap).toPx() - DsDimens.Hairline.toPx() / 2 else (sideW + gap).toPx() + DsDimens.Hairline.toPx() / 2
            drawLine(DsColors.Line, androidx.compose.ui.geometry.Offset(x, 0f), androidx.compose.ui.geometry.Offset(x, size.height), DsDimens.Hairline.toPx())
        }) {
            val rule = gap * 2 + DsDimens.Hairline
            if (!end) { Box(Modifier.width(sideW)) { NativeMeasured { NColumn(sidebar, ctx) } }; Spacer(Modifier.width(rule)) }
            Box(Modifier.weight(1f)) { NativeMeasured { NColumn(main, ctx) } }
            if (end) { Spacer(Modifier.width(rule)); Box(Modifier.width(sideW)) { NativeMeasured { NColumn(sidebar, ctx) } } }
        }
    }
}

@Composable
private fun NColumn(items: List<JsonElement>, ctx: BindCtx) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsWidgetDimens.StackGap.dp)) { for (ch in items) NComp(ch, ctx, Modifier.fillMaxWidth()) }
}

// ─── section ───

/**
 * A tab, a fold or a calendar's day kept under a key, saved as a field is: one that was not says so in [Line] under
 * itself, with Retry. The save is the widget's own: what draws it may go meanwhile.
 */
@Stable
internal class Kept(private val rt: NativeRuntime, private val save: FieldSave) {
    fun set(path: String, value: JsonElement?) = save.save { rt.setBind(path, value) }

    @Composable
    fun Line(modifier: Modifier = Modifier) {
        (save.status.value as? SaveStatus.Failed)?.let { DsAlertLine(DsAlertTone.Bad, saveFailedWords(it.reason), modifier, actionLabel = NativeWords.RETRY, onAction = save::retry) }
    }
}

@Composable
internal fun rememberKept(): Kept {
    val rt = rt()
    val own = rememberCoroutineScope()
    return remember(rt) { Kept(rt, FieldSave(rt.scope ?: own, rt.clock)) }
}

/** A collapsible's state: a state path (`collapsed: "state.closed"`) or its own, starting from `collapsed`. */
@Composable
private fun rememberOpen(c: JsonObject, ctx: BindCtx, kept: Kept): Pair<Boolean, () -> Unit> {
    val path = c["collapsed"].str()?.takeIf { splitBind(it) != null }
    if (path != null) {
        val closed = boundCond(JsonPrimitive(path), ctx)
        return !closed to { kept.set(path, JsonPrimitive(!closed)) }
    }
    var open by remember(c) { mutableStateOf(c.b("collapsed") != true) }
    return open to { open = !open }
}

@Composable
internal fun NChevron(open: Boolean) {
    val still = LocalInspectionMode.current
    val turn by animateFloatAsState(if (open) 180f else 0f, if (still) snap() else tween(DsMotion.Fast, easing = DsMotion.Ease), label = "n-chev")
    DsIcon("chevron-down", Modifier.rotate(turn), size = DsDimens.IconRow, tint = DsColors.T3)
}

/**
 * A header's title and its meta, in the room [modifier] gives (a weight): the title whole while it fits, cut off
 * only when the room runs out, the meta (mono 12) right after it.
 */
@Composable
internal fun NTitleMeta(title: String, meta: String, style: androidx.compose.ui.text.TextStyle, modifier: Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Text(title, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        if (meta.isNotEmpty()) Text(meta, style = DsWidgetType.Mono12, maxLines = 1, softWrap = false)
    }
}

@Composable
internal fun NSection(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val collapsible = c.b("collapsible") == true
    val kept = rememberKept()
    val (open, toggle) = if (collapsible) rememberOpen(c, ctx, kept) else (true to {})
    val title = boundText(c["title"], ctx)
    val meta = boundText(c["meta"], ctx)
    Column(modifier.fillMaxWidth()) {
        val head = Modifier.fillMaxWidth().heightIn(min = if (collapsible && LocalNativePhone.current) DsDimens.Touch else DsWidgetDimens.SectionHead)
        Row(
            if (collapsible) head.clickable(remember { MutableInteractionSource() }, null, role = Role.Button, onClickLabel = if (open) "Collapse" else "Expand", onClick = toggle) else head,
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            c.s("icon")?.let { DsIcon(it, size = DsDimens.IconRow, tint = DsColors.T3) }
            // The title and meta take the free room, so the actions and the chevron sit at the row's end (F118).
            NTitleMeta(title, meta, DsWidgetType.HeadingMd, Modifier.weight(1f))
            val actions = slot(c["actions"])
            if (actions.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalAlignment = Alignment.CenterVertically) { for (a in actions) NComp(a, ctx) }
            if (collapsible) NChevron(open)
        }
        kept.Line(Modifier.padding(top = DsDimens.S2))
        if (open) {
            Spacer(Modifier.height(DsWidgetDimens.SectionBodyGap))
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gapOf(c, DsWidgetDimens.StackGap))) { for (ch in slot(c["children"])) NComp(ch, ctx, Modifier.fillMaxWidth()) }
        }
    }
}

// ─── tabs ───

@Composable
internal fun NTabs(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) = NativeMeasured(modifier.fillMaxWidth()) { box ->
    val kept = rememberKept()
    val items = c.a("items").orEmpty().mapNotNull { it.comp() }
    if (items.isEmpty()) return@NativeMeasured
    val path = c.s("selected")?.takeIf { splitBind(it) != null }
    var own by remember(c) { mutableIntStateOf(0) }
    val shown = if (path != null) bound(path, ctx) { NativeBind.toNumber(NativeBind.readPath(path, ctx))?.toInt() ?: 0 } else own
    val sel = shown.coerceIn(0, items.size - 1)
    val pick: (Int) -> Unit = { i -> if (path != null) kept.set(path, JsonPrimitive(i)) else own = i }
    val labels = items.map { o -> NativeBind.evalText(o["label"], ctx) }
    // Each tab's count after its word, mono --t3, in both forms.
    val counts = items.map { o -> o["count"]?.let { WidgetFormat.toText(NativeBind.evalValue(it, ctx), "").ifEmpty { null } } }
    Column(Modifier.fillMaxWidth()) {
        val fits = labels.size in 2..4 && labels.indices.sumOf { labels[it].length * 7 + 24 + (counts[it]?.let { n -> n.length * 7 + 4 } ?: 0) } + 8 <= box.width
        if (box.cls == WidthClass.Narrow && fits) {
            DsSegmented(labels, sel, pick, counts = counts)
        } else {
            DsTabs(Modifier.horizontalScroll(rememberScrollState())) {
                items.forEachIndexed { i, o -> DsTab(labels[i], i == sel, { pick(i) }, icon = o.s("icon"), count = counts[i]) }
            }
        }
        kept.Line(Modifier.padding(top = DsDimens.S2))
        Spacer(Modifier.height(DsWidgetDimens.TabsBodyGap))
        NColumn(slot(items[sel]["view"]), ctx)
    }
}

// ─── accordion ───

@Composable
internal fun NAccordion(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val items = c.a("items").orEmpty().mapNotNull { it.comp() }
    val multiple = c.b("multiple") == true
    var open by remember(c) { mutableStateOf(items.indices.filter { items[it].b("open") == true }.let { if (multiple) it.toSet() else it.take(1).toSet() }) }
    val phone = LocalNativePhone.current
    Column(modifier.fillMaxWidth()) {
        items.forEachIndexed { i, o ->
            if (i > 0) Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
            val isOpen = i in open
            val src = remember { MutableInteractionSource() }
            val pressed by src.collectIsPressedAsState()
            Row(
                Modifier.fillMaxWidth().heightIn(min = if (phone) DsWidgetDimens.AccordionRowPhone else DsWidgetDimens.AccordionRow)
                    .background(if (pressed) DsColors.Pressed else androidx.compose.ui.graphics.Color.Transparent)
                    .clickable(src, null, role = Role.Button) { open = if (isOpen) open - i else if (multiple) open + i else setOf(i) },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                Column(Modifier.weight(1f)) {
                    Text(boundText(o["title"], ctx), style = DsWidgetType.HeadingMd, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val sub = boundText(o["sub"], ctx)
                    if (sub.isNotEmpty()) Text(sub, style = DsWidgetType.MetricLabel, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                NChevron(isOpen)
            }
            if (isOpen) Box(Modifier.fillMaxWidth().padding(bottom = DsDimens.S3)) { NativeMeasured { NColumn(slot(o["view"]), ctx) } }
        }
    }
}

// ─── card ───

/** The card's surface (4.6): --bg2 on --bg0 or --bg1; on --bg2 no fill, only its hairline. */
@Composable
internal fun NCardBox(modifier: Modifier = Modifier, compact: Boolean = false, onClick: (() -> Unit)? = null, content: @Composable () -> Unit) {
    // The shared card; on a --bg2 floor (a card in a card) it is clear, and compact it pads 8.
    val floor = LocalNativeSurface.current
    DsCard(modifier, onClick = onClick, fill = if (floor == DsColors.Bg2) androidx.compose.ui.graphics.Color.Transparent else DsColors.Bg2, padding = if (compact) DsDimens.S2 else DsWidgetDimens.CardPad) {
        CompositionLocalProvider(LocalNativeSurface provides DsColors.Bg2) { content() }
    }
}

@Composable
internal fun NCard(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val compact = c.s("density") == "compact" || LocalNativeCompact.current
    val clickable = c.b("clickable") == true && c["action"] != null
    val fail = rememberActionFailure()
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
    NCardBox(Modifier.fillMaxWidth(), compact, if (clickable) ({ fail.press(rt, c["action"], ctx) }) else null) {
        NativeMeasured {
            Column(Modifier.fillMaxWidth()) {
                val header = c["header"]
                val gap = gapOf(c, DsWidgetDimens.RowGap)
                if (header is JsonObject && header["type"] == null) {
                    Row(Modifier.fillMaxWidth().heightIn(min = DsDimens.IbRow), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                        header.s("icon")?.let { DsIcon(it, size = DsDimens.IconBtn, tint = DsColors.T3) }
                        // The title takes the free room before the tools (F208).
                        NTitleMeta(boundText(header["title"], ctx), boundText(header["meta"], ctx), DsWidgetType.HeadingMd, Modifier.weight(1f))
                        for (a in slot(header["actions"])) NComp(a, ctx)
                    }
                    Spacer(Modifier.height(gap))
                } else if (header != null) {
                    NColumn(slot(header), ctx)
                    Spacer(Modifier.height(gap))
                }
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gap)) {
                    for (ch in slot(c["body"]) + slot(c["children"])) NComp(ch, ctx, Modifier.fillMaxWidth())
                }
                val footer = slot(c["footer"])
                if (footer.isNotEmpty()) {
                    Spacer(Modifier.height(DsWidgetDimens.CardFooterGap))
                    NColumn(footer, ctx)
                }
            }
        }
    }
    fail.Line()
    }
}

// ─── divider ───

@Composable
internal fun NDivider(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
}

// ─── a failed action ───

/** What was pressed last failed: the alert line under it (the web's showFailure), gone on the next press. */
@androidx.compose.runtime.Stable
internal class ActionFailure {
    var words by mutableStateOf<String?>(null)
    /** Which row of a list was pressed, for the line under that row (-1: the whole component). */
    var at by mutableIntStateOf(-1)
    /** A press is running: its button shows the spinner and its -ing word (the web's setBusy). */
    var busy by mutableStateOf(false)

    /** Runs [action] for a press: the last failure goes at once, a new one shows when its run ends. */
    fun press(rt: NativeRuntime, action: kotlinx.serialization.json.JsonElement?, ctx: BindCtx, row: Int = -1) =
        show(rt, row) { rt.runSteps(action, ctx)?.let { it.line ?: NativeWords.failed(it.error) } }

    /** Runs [work] for a press of [row], showing its failure's words. */
    fun settle(rt: NativeRuntime, row: Int = -1, work: suspend () -> String?) = show(rt, row) { work()?.let(NativeWords::failed) }

    /** Runs [work] for a press of [row]; it gives the whole failure line, or null. */
    private fun show(rt: NativeRuntime, row: Int, work: suspend () -> String?) {
        words = null
        at = row
        rt.launch { busy = true; try { words = work() } finally { busy = false } }
    }

    /** The line, under [row] only when that row was the one pressed. */
    @Composable
    fun LineAt(row: Int) { if (at == row) Line() }

    @Composable
    fun Line(modifier: Modifier = Modifier) { words?.let { DsAlertLine(DsAlertTone.Bad, it, modifier) } }
}

@Composable
internal fun rememberActionFailure(): ActionFailure = remember { ActionFailure() }

// ─── form ───

@Composable
internal fun NFormView(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) = NativeMeasured(modifier.fillMaxWidth()) { box ->
    val rt = rt()
    val id = c.s("id") ?: "form"
    val form = remember(id) { rt.forms.getOrPut(id) { NativeForm(id) } }
    // A form always has its button; without a submit it saves (the web's { label: 'Save' }).
    val submit = c.o("submit") ?: JsonObject(mapOf("label" to kotlinx.serialization.json.JsonPrimitive(NativeWords.SAVE)))
    CompositionLocalProvider(LocalNativeForm provides form) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gapOf(c, DsWidgetDimens.FormGap))) {
            for (ch in slot(c["children"])) NComp(ch, ctx, Modifier.fillMaxWidth())
            run {
                val narrow = box.cls == WidthClass.Narrow
                Row(Modifier.fillMaxWidth(), horizontalArrangement = if (narrow) Arrangement.Start else Arrangement.End) {
                    DsButton(
                        NativeBind.evalText(submit["label"], ctx).let { if (form.busy.value) busyLabel(it) else it },
                        { rt.launch { submitForm(rt, form, submit, ctx, c.b("reset") == true) } },
                        if (narrow) Modifier.fillMaxWidth() else Modifier,
                        variant = DsButtonVariant.Primary,
                        icon = submit.s("icon"),
                        busy = form.busy.value,
                    )
                }
            }
            form.failure.value?.let { DsAlertLine(DsAlertTone.Bad, it) }
        }
    }
}


/** Submit (4.5): check every field, then run the actions in order, stopping at the first failure; reset after success. */
internal suspend fun submitForm(rt: NativeRuntime, form: NativeForm, submit: JsonObject, ctx: BindCtx, reset: Boolean) {
    if (form.busy.value) return
    form.failure.value = null
    // A file, or a drawing, still on its way is waited for; one that does not get there says so, and nothing is sent.
    val coming = rt.onTheirWay { it.form == form.id }
    if (coming.isNotEmpty()) {
        form.busy.value = true
        val all = try { rt.waitForFiles(coming) } finally { form.busy.value = false }
        if (!all) return
    }
    val ids = rt.fields.values.filter { it.form == form.id }.map { it.id }
    if (!rt.check(ids)) return
    form.busy.value = true
    // What it sends, field by field: what is typed or chosen while it goes stays.
    val sent = rt.fields.values.filter { it.form == form.id }.mapNotNull { r -> r.field?.takeIf { it.formKey != null } }.associateWith { it.value(rt) }
    val drafts = form.drafts.toMap()
    val actions = submit["action"]
    val list = when (actions) { is JsonArray -> actions.toList(); null -> emptyList(); else -> listOf(actions) }
    val saves = list.any { (it as? JsonObject)?.s("kind") == "save" }
    // The spinner ends however the run ends (F177).
    // The form's own save before its actions counts as "saved" when it keeps a field (F215, as the web).
    val keeps = !saves && ids.isNotEmpty()
    val fail = try {
        (if (!saves) NativeActions.saveForm(rt, form.id) else null)?.let { NativeRuntime.StepFailure(it, null) }
            ?: rt.runSteps(JsonArray(list), ctx, form.id, if (keeps) listOf(NativeWords.stepWords("save", null).first) else emptyList())
    } finally { form.busy.value = false }
    if (fail != null) { form.failure.value = fail.line ?: NativeWords.formFailed(NativeBind.evalText(submit["label"], ctx), fail.error); return }
    val as0 = { k: String -> form.drafts[k] == drafts[k] }
    if (!reset) { for (k in drafts.keys) if (as0(k)) form.drafts.remove(k); return }
    // Every field, one the person did not touch this time too, and the strokes and files not in its value.
    for (k in drafts.keys) if (as0(k) && sent.keys.none { it.formKey == k }) form.drafts[k] = kotlinx.serialization.json.JsonNull
    for ((f, v) in sent) {
        if (f.value(rt) != v || f.files?.pad != null && f.files?.onItsWay == true) continue
        form.drafts[f.formKey!!] = kotlinx.serialization.json.JsonNull
        f.files?.takeIf { !it.onItsWay }?.empty()
    }
}

/** The form the fields being drawn belong to. */
internal val LocalNativeForm = androidx.compose.runtime.compositionLocalOf<NativeForm?> { null }
