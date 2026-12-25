package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsWidgetDimens
import mv.obitech.crundi.ui.ds.DsWidgetType
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.TextStyle as JTextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.panels.WidgetFormat
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsPill
import mv.obitech.crundi.ui.ds.DsRow
import mv.obitech.crundi.ui.ds.DsDotKind

// ─── Shared pieces ───

@Composable
internal fun NHairline() = Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))

/** A 6 dot in a tone's colour (--t3 for default): the shared status dot; a calendar's 4 mark is its own size. */
@Composable
internal fun NDot(tone: String, modifier: Modifier = Modifier, size: Dp = DsDimens.Dot) {
    if (size == DsDimens.Dot) { DsStatusDot(dotKind(tone), modifier); return }
    Box(modifier.size(size).background(if (tone == "default" || tone == "muted" || tone == "meta") DsColors.T3 else toneColor(tone), CircleShape))
}

/** A tone as the shared dot's kind: ok, warn, bad; info --t2; the rest --t3. */
internal fun dotKind(tone: String): DsDotKind = when (tone) {
    "ok" -> DsDotKind.Ok
    "warn" -> DsDotKind.Warn
    "bad" -> DsDotKind.Bad
    "info" -> DsDotKind.Info
    else -> DsDotKind.Idle
}

private fun textStyleFor(size: String?, tone: String, mono: Boolean, chip: Boolean): TextStyle {
    var s = when {
        chip -> DsWidgetType.Chip.copy(color = DsColors.T1)
        tone == "meta" -> DsWidgetType.Meta
        size == "sm" -> DsWidgetType.TextSm
        size == "lg" -> DsWidgetType.TextLg
        else -> DsWidgetType.Text
    }
    s = s.copy(color = toneColor(tone, if (chip) DsColors.T1 else s.color))
    if (mono) s = s.merge(DsType.Figures).copy(fontFamily = DsType.Mono)
    return s
}

private fun textAlign(a: String?) = when (a) { "center" -> TextAlign.Center; "end" -> TextAlign.End; else -> TextAlign.Start }

// ─── text, heading ───

@Composable
internal fun NText(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val text = boundText(c["text"], ctx)
    val tone = boundTone(c["tone"], ctx)
    val box = LocalNativeBox.current
    val align = NativeLayout.resolveString(c["align"], box.cls)
    val lines = c.n("lines")?.toInt()?.coerceIn(1, 12)
    val chip = LocalNativeChip.current
    Text(
        text,
        style = textStyleFor(NativeLayout.resolveString(c["size"], box.cls), tone, c.b("mono") == true, chip),
        maxLines = if (chip) 1 else lines ?: Int.MAX_VALUE,
        overflow = if (chip || lines != null) TextOverflow.Ellipsis else TextOverflow.Clip,
        textAlign = textAlign(align),
        modifier = if (align == "center" || align == "end") modifier.fillMaxWidth() else modifier,
    )
}

@Composable
internal fun NHeading(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val text = boundText(c["text"], ctx)
    val meta = boundText(c["meta"], ctx)
    val style = when (c.s("level")) { "lg" -> DsWidgetType.HeadingLg; "label" -> DsWidgetType.Label; else -> DsWidgetType.HeadingMd }
    Row(modifier.fillMaxWidth().semantics { heading() }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Text(text, style = style, modifier = Modifier.weight(1f))
        if (meta.isNotEmpty()) Text(meta, style = DsWidgetType.Mono12, maxLines = 1)
    }
}

// ─── metric ───

@Composable
internal fun NMetric(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val box = LocalNativeBox.current
    val size = NativeLayout.metricSize(c["size"], box.width, LocalInGrid.current)
    val value = bound(c, ctx) { NativeBind.format(NativeBind.evalValue(c["value"], ctx), c.s("format").orEmpty(), ctx) }
    val label = boundText(c["label"], ctx)
    val sub = boundText(c["sub"], ctx)
    val tone = boundTone(c["tone"], ctx)
    val delta = c.o("delta")
    val deltaParts = if (delta != null) bound(delta, ctx) {
        val v = NativeBind.evalValue(delta["value"], ctx)
        val n = NativeBind.toNumber(v)
        val v0 = NativeBind.evalValue(c["value"], ctx)
        // No delta beside a missing value (the web's rule).
        if (n == null || v0 == null || v0 is kotlinx.serialization.json.JsonNull || v0.str().let { it == "" || it == "–" }) return@bound null
        val words = NativeBind.format(v, delta.s("format").orEmpty(), ctx)
        val shown = if (n != null && n > 0) "+$words" else words
        val good = delta.s("good")
        val col = when {
            n == 0.0 || (good != "up" && good != "down") -> DsColors.T2
            (n > 0) == (good == "up") -> DsColors.Ok
            else -> DsColors.Bad
        }
        shown to col
    } else null
    val spark = c.o("spark")
    val align = NativeLayout.resolveString(c["align"], box.cls)
    val h = when (align) { "center" -> Alignment.CenterHorizontally; "end" -> Alignment.End; else -> Alignment.Start }
    val valueStyle = when (size) { "sm" -> DsWidgetType.MetricValueSm; "lg" -> DsWidgetType.MetricValueLg; else -> DsWidgetType.MetricValue }.copy(color = toneColor(tone))
    val icon = c.s("icon")
    val iconTop = c.s("iconAt") == "top"
    val labelBottom = c.s("labelAt") == "bottom"
    Column(modifier.semantics(mergeDescendants = true) {}, horizontalAlignment = h) {
        if (icon != null && iconTop) { DsIcon(icon, size = DsDimens.IconBtn, tint = DsColors.T3); Spacer(Modifier.height(DsDimens.S1)) }
        // The icon sits on the label's line, so the value, its sub and its spark start on the metric's edge with or
        // without an icon, and a column of metrics lines up.
        @Composable fun labelLine() = Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (icon != null && !iconTop) DsIcon(icon, size = DsDimens.IconBtn, tint = DsColors.T3)
            Text(label, style = DsWidgetType.MetricLabel, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (!labelBottom && label.isNotEmpty()) labelLine()
        // The delta sits on the value's baseline.
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(value, style = valueStyle, maxLines = 1, modifier = Modifier.alignByBaseline())
            if (deltaParts != null) Text(deltaParts.first, style = DsWidgetType.Mono12.copy(color = deltaParts.second), maxLines = 1, modifier = Modifier.alignByBaseline())
        }
        if (labelBottom && label.isNotEmpty()) labelLine()
        if (sub.isNotEmpty()) Text(sub, style = DsWidgetType.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (spark != null) {
            val values = bound(spark, ctx) { NChartData.numbers(NativeBind.evalValue(spark["values"], ctx) ?: NativeBind.readPath(spark["values"].str(), ctx)) }
            if (values.isNotEmpty()) { Spacer(Modifier.height(DsDimens.S1)); NSpark(values, Modifier.fillMaxWidth().height(DsWidgetDimens.SparkMetricH)) }
        }
    }
}

// ─── kv ───

@Composable
internal fun NKv(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val box = LocalNativeBox.current
    val rows: List<Triple<String, String, Boolean>> = bound(c, ctx) {
        val pairs = c.a("pairs")
        val src = if (pairs != null) pairs.toList() else when (val v = NativeBind.readPath(c.s("items"), ctx)) {
            is JsonObject -> v.entries.map { (k, x) -> JsonObject(mapOf("key" to JsonPrimitive(k), "raw" to x)) }
            is JsonArray -> v.toList()
            else -> emptyList()
        }
        src.mapNotNull { e ->
            val o = e as? JsonObject ?: return@mapNotNull null
            val key = NativeBind.evalText(o["key"], ctx)
            val raw = if (o.containsKey("raw")) o["raw"] else NativeBind.evalValue(o["value"], ctx)
            val fmt = o.s("format") ?: c.s("format").orEmpty()
            val mono = o.b("mono") ?: (raw is JsonPrimitive && !raw.isString && raw != JsonNull && NativeBind.toNumber(raw) != null)
            Triple(key, NativeBind.format(raw, fmt, ctx), mono)
        }
    }
    val cols = (NativeLayout.resolveNumber(c["columns"], box.cls)?.toInt() ?: 1).let { if (box.cls == WidthClass.Wide) it.coerceIn(1, 2) else 1 }
    val keyW = (c["keyWidth"] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toDoubleOrNull()?.coerceIn(80.0, 240.0)?.dp
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S6)) {
        val per = (rows.size + cols - 1) / cols.coerceAtLeast(1)
        for (col in 0 until cols) {
            Column(Modifier.weight(1f)) {
                rows.drop(col * per).take(per).forEachIndexed { i, (k, v, mono) ->
                    if (i > 0) NHairline()
                    Row(Modifier.fillMaxWidth().heightIn(min = DsWidgetDimens.KvRow), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                        // The key takes what the value leaves (or its keyWidth); the value ends the row.
                        Text(k, style = DsWidgetType.Key, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = if (keyW != null) Modifier.width(keyW) else Modifier.weight(1f))
                        if (keyW != null) Spacer(Modifier.weight(1f))
                        Text(v, style = if (mono) DsWidgetType.Mono13 else DsWidgetType.Value, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.End)
                    }
                }
            }
        }
    }
}

// ─── list ───

/** A list row (4.6): a dot or an icon, the name, an optional second line, the value mono at the end: the shared row. */
@Composable
internal fun NListRow(
    title: String, modifier: Modifier = Modifier, sub: String = "", value: String = "", dot: String? = null, icon: String? = null,
    selected: Boolean = false, dense: Boolean = false, onClick: (() -> Unit)? = null, trailing: (@Composable () -> Unit)? = null,
) {
    DsRow(
        title, modifier,
        lead = if (dot != null) ({ NDot(dot) }) else if (icon != null) ({ DsIcon(icon, size = DsDimens.IconRow, tint = DsColors.T3) }) else null,
        sub = sub, value = value, onClick = onClick, selected = selected, trailing = trailing,
        subBelow = true, minHeight = nListRowHeight(onClick != null, sub.isNotEmpty(), dense), shape = DsDimens.ShapeRow2,
    )
}

/** A native list row's least height: 48 to touch on a phone, 44 with a second line, 28 compact, else 32. */
@Composable
internal fun nListRowHeight(touch: Boolean, twoLines: Boolean, dense: Boolean): Dp = when {
    touch && LocalNativePhone.current -> DsDimens.HRow
    twoLines -> DsWidgetDimens.RowTwoLines
    dense || LocalNativeCompact.current -> DsWidgetDimens.RowCompact
    else -> DsWidgetDimens.RowRegular
}

@Composable
internal fun NMore(n: Int) {
    if (n > 0) Text(NativeWords.andMore(n), style = DsWidgetType.Meta, modifier = Modifier.padding(horizontal = DsDimens.RowPadH, vertical = DsDimens.S1))
}

@Composable
internal fun NList(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val all = boundItems(c["items"], ctx)
    if (all.isEmpty()) {
        Text(boundText(c["empty"], ctx).ifEmpty { NativeWords.NOTHING }, style = DsWidgetType.Text.copy(color = DsColors.T2), modifier = modifier.padding(horizontal = DsDimens.RowPadH, vertical = DsDimens.S2))
        return
    }
    val items = all.take(DRAWN)
    val tpl = c["item"].comp()
    val action = c["action"]
    val dense = c.b("dense") == true
    val fail = rememberActionFailure()
    Column(modifier.fillMaxWidth()) {
        items.forEachIndexed { i, r ->
            val rc = RowCtx(ctx, r, i)
            if (i > 0) NHairline()
            val selected = c.containsKey("selected") && boundCond(c["selected"], rc)
            val click: (() -> Unit)? = if (action != null) ({ fail.press(rt, action, rc, i) }) else null
            if (tpl != null) {
                val src = remember { MutableInteractionSource() }
                Box(
                    Modifier.fillMaxWidth().heightIn(min = if (dense) DsWidgetDimens.RowCompact else DsWidgetDimens.RowRegular)
                        .background(if (selected) DsColors.Selected else Color.Transparent, DsDimens.ShapeRow2)
                        .then(if (click != null) Modifier.clickable(src, null, role = Role.Button, onClick = click) else Modifier)
                        .padding(horizontal = DsDimens.RowPadH),
                    contentAlignment = Alignment.CenterStart,
                ) { NComp(tpl, rc, Modifier.fillMaxWidth()) }
            } else {
                NListRow(
                    title = boundText(c["title"], rc), sub = boundText(c["sub"], rc), value = boundText(c["value"], rc),
                    dot = if (c.containsKey("dot")) boundTone(c["dot"], rc) else null, icon = c.s("icon"),
                    selected = selected, dense = dense, onClick = click,
                )
            }
            fail.LineAt(i)
        }
        NMore(all.size - items.size)
    }
}

// ─── table ───

internal data class NColumnSpec(val key: String, val label: String, val align: String?, val format: String, val width: Double?, val narrow: Boolean, val cell: JsonObject?)

@Composable
internal fun NTable(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) = NativeMeasured(modifier.fillMaxWidth()) { box ->
    val rt = rt()
    val id = c.s("id")
    val cols = remember(c) {
        c.a("columns").orEmpty().mapNotNull { e ->
            val o = e as? JsonObject ?: return@mapNotNull null
            val key = o.s("key") ?: return@mapNotNull null
            NColumnSpec(key, o.s("label") ?: key, o.s("align"), o.s("format").orEmpty(), o.n("width")?.coerceIn(24.0, 960.0), o.b("narrow") != false, o.o("cell"))
        }
    }
    val shownCols = if (box.cls == WidthClass.Narrow) cols.filter { it.narrow } else cols
    var ownSort by remember(c) { mutableStateOf(c.o("sort")?.let { (it.s("by") ?: "") to (it.s("order") ?: "asc") }) }
    val sort: Pair<String, String>? = if (id != null) bound(id, ctx) {
        (rt.state(NativeActions.sortKey(id)) as? JsonObject)?.let { (it.s("by") ?: "") to (it.s("order") ?: "asc") }
    } ?: ownSort else ownSort
    val setSort: (Pair<String, String>) -> Unit = { p ->
        if (id != null) rt.setState(NativeActions.sortKey(id), JsonObject(mapOf("by" to JsonPrimitive(p.first), "order" to JsonPrimitive(p.second)))) else ownSort = p
    }
    val filterPath = c.s("filter")
    val filter = bound(filterPath, ctx) {
        val f = if (filterPath != null) NativeBind.evalText(JsonObject(mapOf("bind" to JsonPrimitive(filterPath), "empty" to JsonPrimitive(""))), ctx) else ""
        val own = id?.let { (rt.state(NativeActions.filterKey(it)) as? JsonPrimitive)?.content }.orEmpty()
        (f.ifEmpty { own }).trim()
    }
    val all = boundItems(c["items"], ctx)
    val rows = remember(all, sort, filter, shownCols) {
        var r = all.mapIndexed { i, e -> i to e }
        if (filter.isNotEmpty()) r = r.filter { (i, e) -> shownCols.any { col -> cellText(col, e, i, ctx).contains(filter, ignoreCase = true) } }
        if (sort != null && sort.first.isNotEmpty()) {
            val cmp = Comparator<Pair<Int, JsonElement>> { a, b -> compareCells((a.second as? JsonObject)?.get(sort.first), (b.second as? JsonObject)?.get(sort.first)) }
            r = r.sortedWith(if (sort.second == "desc") cmp.reversed() else cmp)
        }
        r
    }
    if (id != null) {
        DisposableEffect(id) { onDispose { rt.tables.remove(id) } }
        rt.tables[id] = { TableExport(shownCols.map { it.label }, rows.map { (i, e) -> shownCols.map { col -> if ((e as? JsonObject)?.get(col.key).let { it == null || it == kotlinx.serialization.json.JsonNull }) null else cellText(col, e, i, ctx) } }) }
    }
    if (all.isEmpty()) {
        Text(boundText(c["empty"], ctx).ifEmpty { NativeWords.NOTHING }, style = DsWidgetType.Text.copy(color = DsColors.T2))
        return@NativeMeasured
    }
    val limit = c.n("limit")?.toInt()?.coerceIn(1, DRAWN)
    var showAll by remember(c) { mutableStateOf(false) }
    val drawn = rows.take(if (limit != null && !showAll) limit else DRAWN)
    val action = c["action"]
    val narrowAs = c.s("narrowAs") ?: "list"
    val fail = rememberActionFailure()
    Column(Modifier.fillMaxWidth()) {
        if (NativeLayout.tableAsList(box.width, shownCols.size, narrowAs)) {
            drawn.forEachIndexed { n, (i, e) ->
                val rc = RowCtx(ctx, e, i)
                if (n > 0) NHairline()
                // The first column is the title, the middle ones the second line, the last one the value; each keeps
                // its own cell component (badges in sans) and a figure is mono, as on the web.
                NTableListRow(shownCols, e, i, rc, selected = c.containsKey("selected") && boundCond(c["selected"], rc),
                    onClick = if (action != null) ({ fail.press(rt, action, rc) }) else null)
            }
        } else {
            val scroll = narrowAs == "scroll" && box.cls == WidthClass.Narrow
            Column(if (scroll) Modifier.horizontalScroll(rememberScrollState()).widthIn(min = (shownCols.size * 96).dp) else Modifier.fillMaxWidth()) {
                // The header: 12 --t3, a --line-2 under it; a sortable one shows its order.
                Row(Modifier.fillMaxWidth().heightIn(min = DsWidgetDimens.TableRow), verticalAlignment = Alignment.CenterVertically) {
                    shownCols.forEachIndexed { ci, col ->
                        val end = col.align == "end"
                        val on = sort?.first == col.key
                        val sortable = c.b("sortable") == true
                        Row(
                            cellMod(col, ci).then(if (sortable) Modifier.clickable(remember { MutableInteractionSource() }, null, role = Role.Button, onClickLabel = "Sort by ${col.label}") {
                                setSort(col.key to if (on && sort?.second == "asc") "desc" else if (on) "asc" else if (NativeBind.toNumber((all.firstOrNull() as? JsonObject)?.get(col.key)) != null) "desc" else "asc")
                            } else Modifier),
                            horizontalArrangement = if (end) Arrangement.spacedBy(DsDimens.S1, Alignment.End) else Arrangement.spacedBy(DsDimens.S1),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(col.label, style = DsWidgetType.TableHead, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (sortable && on) DsIcon("chevron-down", androidx.compose.ui.Modifier.then(if (sort?.second == "asc") Modifier.rotate(180f) else Modifier), size = DsWidgetDimens.TableChevron, tint = DsColors.T3)
                        }
                    }
                }
                Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line2))
                drawn.forEachIndexed { n, (i, e) ->
                    val rc = RowCtx(ctx, e, i)
                    if (n > 0) NHairline()
                    val src = remember { MutableInteractionSource() }
                    val pressed by src.collectIsPressedAsState()
                    val selected = c.containsKey("selected") && boundCond(c["selected"], rc)
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = DsWidgetDimens.TableRow)
                            .background(if (selected || (pressed && action != null)) DsColors.Selected else Color.Transparent)
                            .then(if (action != null) Modifier.clickable(src, null, role = Role.Button) { fail.press(rt, action, rc) } else Modifier),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        shownCols.forEachIndexed { ci, col ->
                            Box(cellMod(col, ci), contentAlignment = if (col.align == "end" || (col.align == null && isNumberCell(col, e))) Alignment.CenterEnd else if (col.align == "center") Alignment.Center else Alignment.CenterStart) {
                                if (col.cell != null) NComp(col.cell, rc)
                                else {
                                    val num = isNumberCell(col, e)
                                    val style = if (num) DsWidgetType.Mono13.copy(color = DsColors.T2) else if (ci == 0) DsWidgetType.Text else DsWidgetType.TableCell
                                    Text(cellText(col, e, i, ctx), style = style, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }
            }
        }
        // Past the 500 drawn, the "and n more" row (as the grid and the list).
        if (limit == null || showAll) NMore(rows.size - drawn.size)
        // As on the web: "Show all n" while a limit hides rows; once pressed every row shows and the button goes.
        if (limit != null && !showAll && rows.size > limit) {
            Spacer(Modifier.height(DsDimens.S1))
            DsButton(NativeWords.showAll(rows.size), { showAll = true }, variant = DsButtonVariant.Ghost, small = true)
        }
        fail.Line()
    }
}

/** One cell of a table: its own component, else its words, mono when a figure. */
@Composable
private fun NTableCell(col: NColumnSpec, e: JsonElement, i: Int, rc: BindCtx, style: TextStyle) {
    if (col.cell != null) { NComp(col.cell, rc); return }
    val t = cellText(col, e, i, rc)
    if (t.isEmpty()) return
    Text(t, style = if (isNumberCell(col, e)) DsWidgetType.Mono12.copy(color = style.color) else style, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

/** A table row shown as a list row (4.6): the shared row, with the cells' own components. */
@Composable
private fun NTableListRow(cols: List<NColumnSpec>, e: JsonElement, i: Int, rc: BindCtx, selected: Boolean, onClick: (() -> Unit)?) {
    val first = cols.first()
    val last = cols.last()
    val mid = cols.drop(1).dropLast(1)
    DsRow(
        "", onClick = onClick, selected = selected, minHeight = nListRowHeight(onClick != null, true, false), shape = DsDimens.ShapeRow2,
        trailing = if (cols.size > 1) ({ NTableCell(last, e, i, rc, DsType.Meta) }) else null,
        words = {
            NTableCell(first, e, i, rc, DsWidgetType.Text)
            if (mid.isNotEmpty()) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                mid.forEachIndexed { k, col ->
                    if (k > 0) Text("·", style = DsWidgetType.MetricLabel, maxLines = 1)
                    NTableCell(col, e, i, rc, DsWidgetType.MetricLabel)
                }
            }
        },
    )
}

private fun androidx.compose.foundation.layout.RowScope.cellMod(col: NColumnSpec, i: Int): Modifier {
    val base = if (col.width != null) Modifier.width(col.width.dp) else Modifier.weight(if (i == 0) 1.6f else 1f)
    return base.padding(horizontal = DsDimens.S2)
}

private fun isNumberCell(col: NColumnSpec, e: JsonElement): Boolean {
    val v = (e as? JsonObject)?.get(col.key) as? JsonPrimitive ?: return false
    return !v.isString && NativeBind.toNumber(v) != null
}

internal fun cellText(col: NColumnSpec, e: JsonElement, i: Int, ctx: BindCtx): String {
    val v = (e as? JsonObject)?.get(col.key)
    return if (col.cell != null && v == null) "" else NativeBind.format(v, col.format, ctx)
}

private fun compareCells(a: JsonElement?, b: JsonElement?): Int {
    val na = NativeBind.toNumber(a)
    val nb = NativeBind.toNumber(b)
    if (na != null && nb != null) return na.compareTo(nb)
    if (a == null || a == JsonNull) return if (b == null || b == JsonNull) 0 else 1
    if (b == null || b == JsonNull) return -1
    return WidgetFormat.toText(a).compareTo(WidgetFormat.toText(b), ignoreCase = true)
}

// ─── badge ───

@Composable
internal fun NBadge(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val text = boundText(c["text"], ctx)
    val tone = boundTone(c["tone"], ctx)
    NBadgeView(text, tone, c.b("dot") == true, modifier)
}

@Composable
internal fun NBadgeView(text: String, tone: String, dot: Boolean, modifier: Modifier = Modifier) {
    val toned = tone in setOf("ok", "warn", "bad")
    // The shared pill, toned: its -dim fill, 20 high.
    DsPill(text, modifier, fill = toneDim(tone), color = if (toned) toneColor(tone) else DsColors.T2, height = DsWidgetDimens.Badge, lead = if (dot) ({ NDot(tone) }) else null)
}

// ─── progress ───

@Composable
internal fun NProgress(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val kind = c.s("kind") ?: "bar"
    if (kind == "steps") { NSteps(c, ctx, modifier); return }
    val (frac, words) = bound(c, ctx) {
        val v = NativeBind.toNumber(NativeBind.evalValue(c["value"], ctx)) ?: 0.0
        val max = NativeBind.toNumber(NativeBind.evalValue(c["max"], ctx)) ?: 100.0
        val f = if (max > 0) (v / max).coerceIn(0.0, 1.0) else 0.0
        val fmt = c.s("format")
        val w = if (fmt != null) NativeBind.format(JsonPrimitive(v), fmt, ctx) else WidgetFormat.format(JsonPrimitive(f * 100), "pct")
        f.toFloat() to w
    }
    val tone = boundTone(c["tone"], ctx)
    val fill = if (tone == "default") DsColors.T2 else toneColor(tone)
    val label = boundText(c["label"], ctx)
    val size = c.s("size") ?: "md"
    val showValue = c.b("showValue") ?: (label.isNotEmpty() || kind != "bar")
    val said = Modifier.semantics(mergeDescendants = true) { contentDescription = listOf(label, words).filter { it.isNotEmpty() }.joinToString(" ") }
    if (LocalNativeChip.current) { NBar(frac, fill, modifier.width(DsWidgetDimens.ChipBarW).height(DsWidgetDimens.ChipBarH).then(said)); return }
    when (kind) {
        "ring" -> NRing(frac, fill, words, size, label, modifier.then(said))
        "gauge" -> NGauge(frac, fill, words, label, c, ctx, modifier.then(said))
        else -> {
            val start = c.s("labelAt") == "start"
            val h = if (size == "lg") DsWidgetDimens.BarHLg else DsWidgetDimens.BarH
            @Composable fun track(m: Modifier) = if (kind == "segmented") NSegments(frac, (c.n("segments")?.toInt() ?: 10).coerceIn(2, 40), fill, m) else NBar(frac, fill, m.height(h))
            if (start) {
                Row(modifier.fillMaxWidth().then(said), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                    if (label.isNotEmpty()) Text(label, style = DsWidgetType.MetricLabel, maxLines = 1)
                    track(Modifier.weight(1f))
                    if (showValue) Text(words, style = DsWidgetType.Mono12.copy(color = DsColors.T2), maxLines = 1)
                }
            } else {
                Column(modifier.fillMaxWidth().then(said), verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
                    if (label.isNotEmpty() || showValue) Row(Modifier.fillMaxWidth()) {
                        Text(label, style = DsWidgetType.MetricLabel, maxLines = 1, modifier = Modifier.weight(1f))
                        if (showValue) Text(words, style = DsWidgetType.Mono12.copy(color = DsColors.T2), maxLines = 1)
                    }
                    track(Modifier.fillMaxWidth())
                }
            }
        }
    }
}

@Composable
internal fun NBar(frac: Float, fill: Color, modifier: Modifier) {
    Canvas(modifier) {
        val r = androidx.compose.ui.geometry.CornerRadius(DsWidgetDimens.BarR.toPx())
        drawRoundRect(DsColors.Bg3, cornerRadius = r)
        if (frac > 0f) drawRoundRect(fill, size = Size(size.width * frac, size.height), cornerRadius = r)
    }
}

@Composable
private fun NSegments(frac: Float, n: Int, fill: Color, modifier: Modifier) {
    val on = kotlin.math.round(frac * n).toInt()
    Canvas(modifier.height(DsWidgetDimens.SegH)) {
        val g = DsWidgetDimens.SegGap.toPx()
        val w = (size.width - g * (n - 1)) / n
        val r = androidx.compose.ui.geometry.CornerRadius(DsWidgetDimens.BarR.toPx())
        for (i in 0 until n) drawRoundRect(if (i < on) fill else DsColors.Bg3, Offset(i * (w + g), 0f), Size(w, size.height), r)
    }
}

@Composable
private fun NRing(frac: Float, fill: Color, words: String, size: String, label: String, modifier: Modifier) {
    val d = when (size) { "sm" -> DsWidgetDimens.RingSm; "lg" -> DsWidgetDimens.RingLg; else -> DsWidgetDimens.Ring }
    val inside = size != "sm"
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Box(Modifier.size(d), contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(d)) {
                val w = DsWidgetDimens.RingStroke.toPx()
                val s = Size(this.size.width - w, this.size.height - w)
                drawArc(DsColors.Bg3, 0f, 360f, false, Offset(w / 2, w / 2), s, style = Stroke(w))
                if (frac > 0f) drawArc(fill, -90f, 360f * frac, false, Offset(w / 2, w / 2), s, style = Stroke(w, cap = StrokeCap.Butt))
            }
            if (inside) Text(words, style = (if (size == "lg") DsWidgetType.Mono13 else DsWidgetType.Mono11).copy(color = DsColors.T1), maxLines = 1)
        }
        if (!inside || label.isNotEmpty()) Column {
            if (label.isNotEmpty()) Text(label, style = DsWidgetType.MetricLabel, maxLines = 1)
            if (!inside) Text(words, style = DsWidgetType.Mono12.copy(color = DsColors.T1), maxLines = 1)
        }
    }
}

@Composable
private fun NGauge(frac: Float, fill: Color, words: String, label: String, c: JsonObject, ctx: BindCtx, modifier: Modifier) {
    val target = bound(c, ctx) {
        val t = NativeBind.toNumber(NativeBind.evalValue(c["target"], ctx))
        val max = NativeBind.toNumber(NativeBind.evalValue(c["max"], ctx)) ?: 100.0
        t?.let { (it / max).coerceIn(0.0, 1.0).toFloat() }
    }
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Canvas(Modifier.width(DsWidgetDimens.GaugeW).height(DsWidgetDimens.GaugeW / 2 + DsWidgetDimens.GaugeStroke)) {
            val w = DsWidgetDimens.GaugeStroke.toPx()
            val d = size.width - w
            val tl = Offset(w / 2, w / 2)
            drawArc(DsColors.Bg3, 180f, 180f, false, tl, Size(d, d), style = Stroke(w))
            if (frac > 0f) drawArc(fill, 180f, 180f * frac, false, tl, Size(d, d), style = Stroke(w))
            if (target != null) {
                val a = Math.toRadians(180.0 + 180.0 * target)
                val cx = size.width / 2
                val cy = w / 2 + d / 2
                val r0 = d / 2 - DsWidgetDimens.GaugeTickH.toPx() / 2
                val r1 = d / 2 + DsWidgetDimens.GaugeTickH.toPx() / 2
                drawLine(DsColors.T1, Offset(cx + (r0 * kotlin.math.cos(a)).toFloat(), cy + (r0 * kotlin.math.sin(a)).toFloat()), Offset(cx + (r1 * kotlin.math.cos(a)).toFloat(), cy + (r1 * kotlin.math.sin(a)).toFloat()), DsWidgetDimens.GaugeTickW.toPx())
            }
        }
        Text(words, style = DsWidgetType.Mono13.copy(color = DsColors.T1), maxLines = 1)
        if (label.isNotEmpty()) Text(label, style = DsWidgetType.MetricLabel, maxLines = 1)
    }
}

/** progress kind steps (4.6): each a 16 mark and its words; the current one --t1 500, its spinner while live. */
@Composable
private fun NSteps(c: JsonObject, ctx: BindCtx, modifier: Modifier) {
    val list = boundItems(c["items"], ctx)
    val steps: List<Pair<String, String>> = bound(list, ctx) {
        list.mapIndexed { i, r ->
            val rc = RowCtx(ctx, r, i)
            val text = if (c.containsKey("text")) NativeBind.evalText(c["text"], rc) else NativeBind.evalText((r as? JsonObject)?.get("text"), rc)
            val status = if (c.containsKey("status")) NativeBind.resolveTone(c["status"], rc, "todo") else ((r as? JsonObject)?.s("status") ?: "todo")
            text to status
        }
    }
    val live = c.b("live") == true
    val row = c.s("direction") == "row"
    @Composable fun step(text: String, status: String) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsWidgetDimens.StepGap), modifier = Modifier.heightIn(min = DsDimens.IbRow)) {
            Box(Modifier.size(DsWidgetDimens.StepMark), contentAlignment = Alignment.Center) {
                when (status) {
                    "done" -> DsIcon("check", size = DsWidgetDimens.StepMark - DsDimens.S05, tint = DsColors.Ok)
                    "failed" -> DsIcon("x", size = DsWidgetDimens.StepMark - DsDimens.S05, tint = DsColors.Bad)
                    "current" -> if (live) DsSpinner() else Box(Modifier.size(DsWidgetDimens.StepMark - DsDimens.S1).border(DsDimens.DotParkedBorder, DsColors.T1, CircleShape))
                    else -> Box(Modifier.size(DsWidgetDimens.StepMark - DsDimens.S1).border(DsDimens.DotParkedBorder, DsColors.Line2, CircleShape))
                }
            }
            Text(text, style = if (status == "current") DsWidgetType.Step.copy(color = DsColors.T1, fontWeight = FontWeight.Medium) else DsWidgetType.Step, maxLines = if (row) 1 else 2, overflow = TextOverflow.Ellipsis)
        }
    }
    if (row) androidx.compose.foundation.layout.FlowRow(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S4), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) { for ((t, s) in steps) step(t, s) }
    else Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) { for ((t, s) in steps) step(t, s) }
}

// ─── checklist ───

@Composable
internal fun NChecklist(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val every = boundItems(c["items"], ctx)
    val items = every.take(DRAWN)
    val keyField = c.s("key") ?: "id"
    val bind = c.s("bind")
    val ticked: List<JsonElement> = if (bind != null) bound(bind, ctx) { (NativeBind.readPath(bind, ctx) as? JsonArray)?.toList().orEmpty() } else emptyList()
    val fail = rememberActionFailure()
    Column(modifier.fillMaxWidth()) {
        items.forEachIndexed { i, r ->
            val rc = RowCtx(ctx, r, i)
            val o = r as? JsonObject
            val key = o?.get(keyField) ?: JsonPrimitive(i)
            val text = if (c.containsKey("text")) boundText(c["text"], rc) else boundText(o?.get("text"), rc)
            val done = when {
                bind != null -> ticked.any { NativeBind.same(it, key) }
                c.containsKey("done") -> boundCond(c["done"], rc)
                else -> NativeBind.truthy(o?.get("done"))
            }
            val act: (() -> Unit)? = when {
                bind != null -> ({ fail.settle(rt, i) { rt.setBind(bind, JsonArray(if (done) ticked.filterNot { NativeBind.same(it, key) } else ticked + key)) } })
                c["action"] != null -> ({ fail.press(rt, c["action"], rc, i) })
                else -> null
            }
            NCheckRow(text, done, act)
            fail.LineAt(i)
        }
        NMore(every.size - items.size)
    }
}

@Composable
internal fun NCheckRow(text: String, done: Boolean, onToggle: (() -> Unit)?, modifier: Modifier = Modifier) {
    val src = remember { MutableInteractionSource() }
    val phone = LocalNativePhone.current
    Row(
        modifier.fillMaxWidth().heightIn(min = if (onToggle != null && phone) DsDimens.Touch else DsWidgetDimens.CheckRow)
            .then(if (onToggle != null) Modifier.androidx_toggleable(done, src, onToggle) else Modifier.semantics(mergeDescendants = true) {}),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        NCheckBox(done)
        Text(text, style = DsWidgetType.Text.copy(color = if (done) DsColors.T2 else DsColors.T1), maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

private fun Modifier.androidx_toggleable(on: Boolean, src: MutableInteractionSource, onToggle: () -> Unit): Modifier =
    this.toggleable(value = on, interactionSource = src, indication = null, role = Role.Checkbox, onValueChange = { onToggle() })

/** The 16 box: radius 4, --line-2; ticked, the --t1 fill with a --bg0 check. */
@Composable
internal fun NCheckBox(on: Boolean) {
    Box(
        Modifier.size(DsWidgetDimens.CheckBox).background(if (on) DsColors.T1 else Color.Transparent, DsWidgetDimens.ShapeCheck)
            .then(if (on) Modifier else Modifier.border(DsDimens.Hairline, DsColors.Line2, DsWidgetDimens.ShapeCheck)),
        contentAlignment = Alignment.Center,
    ) { if (on) DsIcon("check", size = DsDimens.IbRowIcon - DsDimens.S05, tint = DsColors.Bg0) }
}

// ─── timeline ───

@Composable
internal fun NTimeline(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val list = boundItems(c["items"], ctx)
    val entries = bound(list, ctx) {
        val e = list.mapIndexed { i, r ->
            val rc = RowCtx(ctx, r, i)
            val tv = NativeBind.evalValue(c["time"] ?: JsonPrimitive("row.at"), rc)
            val t = NChartData.time(tv, ctx.zone)?.toDouble()
            listOf(
                NativeBind.format(tv, c.s("timeFormat") ?: "ago", rc),
                NativeBind.evalText(c["title"] ?: JsonPrimitive("{{row.title}}"), rc),
                NativeBind.evalText(c["sub"], rc),
                NativeBind.resolveTone(c["tone"], rc),
            ) to (t ?: i.toDouble())
        }
        if (c.s("order") == "oldest-first") e.sortedBy { it.second } else e.sortedByDescending { it.second }
    }
    Column(modifier.fillMaxWidth()) {
        entries.take(DRAWN).forEachIndexed { i, (p, _) ->
            val (time, title, sub, tone) = p
            Row(Modifier.fillMaxWidth().drawLeftRule(first = i == 0, last = i == minOf(entries.size, DRAWN) - 1), horizontalArrangement = Arrangement.spacedBy(DsWidgetDimens.TimelineGap)) {
                Box(Modifier.width(DsWidgetDimens.TimelineDot).padding(top = DsDimens.S6)) { NDot(tone) }
                Column(Modifier.weight(1f).padding(bottom = DsDimens.S3)) {
                    Text(time, style = DsWidgetType.Mono12, maxLines = 1)
                    Text(title, style = DsWidgetType.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (sub.isNotEmpty()) Text(sub, style = DsWidgetType.MetricLabel, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        NMore(entries.size - DRAWN)
    }
}

/** The timeline's 1 px --line rule down the left, through each dot. */
private fun Modifier.drawLeftRule(first: Boolean, last: Boolean): Modifier = this.drawBehind {
    val x = DsWidgetDimens.TimelineDot.toPx() / 2
    val top = if (first) (DsDimens.S6).toPx() else 0f
    val bottom = if (last) (DsDimens.S6).toPx() else size.height
    if (bottom > top) drawLine(DsColors.Line, Offset(x, top), Offset(x, bottom), DsDimens.Hairline.toPx())
}

// ─── calendar ───

private fun monthOf(s: String?): YearMonth? = s?.let { runCatching { YearMonth.parse(it.take(7)) }.getOrNull() }
internal fun dayOf(s: String?): LocalDate? = s?.let { runCatching { LocalDate.parse(it.take(10)) }.getOrNull() }

@Composable
internal fun NCalendarView(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val selBind = c.o("select")?.s("bind")
    val selected = if (selBind != null) bound(selBind, ctx) { dayOf(NativeBind.readPath(selBind, ctx).str()) } else null
    val today = remember(rt.now) { Instant.ofEpochMilli(rt.now).atZone(rt.zone).toLocalDate() }
    val month0 = bound(c, ctx) { monthOf(NativeBind.evalValue(c["month"], ctx).str()) } ?: selected?.let { YearMonth.from(it) } ?: YearMonth.from(today)
    val marks = c.o("marks")
    val marked: Map<LocalDate, String> = if (marks != null) bound(marks, ctx) {
        NativeBind.items(marks["path"] ?: marks["items"], ctx).mapIndexedNotNull { i, r ->
            val rc = RowCtx(ctx, r, i)
            dayOf(NativeBind.evalValue(marks["date"] ?: JsonPrimitive("row.date"), rc).str())?.let { it to NativeBind.resolveTone(marks["tone"], rc) }
        }.toMap()
    } else emptyMap()
    val min = bound(c["min"], ctx) { dayOf(NativeBind.evalValue(c["min"], ctx).str()) }
    val max = bound(c["max"], ctx) { dayOf(NativeBind.evalValue(c["max"], ctx).str()) }
    val kept = rememberKept()
    Column(modifier) {
        NCalendarGrid(month0, selected, today, marked, min, max, onPick = if (selBind != null) ({ d -> kept.set(selBind, JsonPrimitive(d.toString())) }) else null)
        kept.Line(Modifier.padding(top = DsDimens.S2))
    }
}

/** The month grid (4.6, D8): our own, so no Material picker shows; also the date field's popover and sheet. */
@Composable
internal fun NCalendarGrid(month0: YearMonth, selected: LocalDate?, today: LocalDate, marks: Map<LocalDate, String>, min: LocalDate?, max: LocalDate?, modifier: Modifier = Modifier, picker: Boolean = false, onPick: ((LocalDate) -> Unit)?) {
    // Months from the bound one, begun again when that changes: a day chosen in another month is that month now.
    var offset by remember(month0) { mutableIntStateOf(0) }
    val month = month0.plusMonths(offset.toLong())
    // In a widget the 7 columns share the width, square cells min(48, fit), at least 32 (owner, 20 Dec: use the
    // space). In the date sheet ([picker]) the compact picker, square cells at its own width, centred in the sheet
    // (owner, 20 Dec: "keep the good UI and center it"). The month line and its arrows are as wide as the grid.
    androidx.compose.foundation.layout.BoxWithConstraints(modifier.fillMaxWidth(), contentAlignment = if (picker) Alignment.TopCenter else Alignment.TopStart) {
    val cell = if (picker) (if (LocalNativeCompact.current) DsWidgetDimens.CalCellCompact else DsWidgetDimens.CalCell) else (maxWidth / 7).coerceIn(DsWidgetDimens.CalCell, 48.dp)
    Column(Modifier.width(cell * 7), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        Row(Modifier.fillMaxWidth().heightIn(min = DsDimens.HSm), verticalAlignment = Alignment.CenterVertically) {
            Text(month.month.getDisplayName(JTextStyle.FULL, Locale.UK) + " " + month.year, style = DsWidgetType.HeadingMd, modifier = Modifier.weight(1f))
            DsIconButton("chevron-left", NativeWords.PREVIOUS_MONTH, { offset-- }, row = true)
            DsIconButton("chevron-right", NativeWords.NEXT_MONTH, { offset++ }, row = true)
        }
        Row {
            for (d in DayOfWeek.entries) Box(Modifier.width(cell).height(DsDimens.IbRow), contentAlignment = Alignment.Center) {
                Text(d.getDisplayName(JTextStyle.SHORT, Locale.UK).take(2), style = DsWidgetType.Mono11)
            }
        }
        // 7 × 6 days from the Monday on or before the 1st: the other months' days in --t3, today ringed 1 px --line-2,
        // the chosen day --bg3 (the web's grid, day for day).
        val first = month.atDay(1)
        val start = first.minusDays((first.dayOfWeek.value - 1).toLong())
        for (w in 0 until 6) Row {
            for (dw in 0 until 7) {
                val day = start.plusDays((w * 7 + dw).toLong())
                val out = YearMonth.from(day) != month
                Box(Modifier.size(cell), contentAlignment = Alignment.Center) {
                    val able = (min == null || !day.isBefore(min)) && (max == null || !day.isAfter(max))
                    val sel = day == selected
                    val src = remember(day) { MutableInteractionSource() }
                    Box(
                        Modifier.size(cell - DsDimens.S05 * 2)
                            .background(if (sel) DsColors.Bg3 else Color.Transparent, DsDimens.ShapeCtl)
                            .then(if (day == today) Modifier.border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl) else Modifier)
                            .then(if (onPick != null && able) Modifier.clickable(src, null, role = Role.Button, onClickLabel = day.toString()) { offset = ChronoUnit.MONTHS.between(month0, YearMonth.from(day)).toInt(); onPick(day) } else Modifier),
                        contentAlignment = Alignment.Center,
                    ) {
                        val col = when { onPick != null && !able -> DsColors.T3.copy(alpha = DsDimens.DisabledAlpha); out -> DsColors.T3; else -> DsColors.T1 }
                        Text(day.dayOfMonth.toString(), style = DsWidgetType.Mono12.copy(color = col), maxLines = 1)
                        marks[day]?.let { t -> NDot(t, Modifier.align(Alignment.BottomCenter).padding(bottom = DsDimens.S05 + DsDimens.S05), DsWidgetDimens.CalMark) }
                    }
                }
            }
        }
    }
}
}

// ─── heatmap ───

@Composable
internal fun NHeatmap(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val items = boundItems(c["items"], ctx)
    val xf = c.s("x") ?: "x"
    val yf = c.s("y")
    val vf = c.s("value") ?: "value"
    val week = (c.s("columns") ?: if (yf == null) "week" else "category") == "week"
    val compact = LocalNativeCompact.current
    val model = remember(items, week) { NChartData.heat(items, xf, yf, vf, week) }
    val fmt = c.s("format").orEmpty()
    // Use the space (owner, 20 Dec): the cells grow to fill the width, up to 28, at least 10 (the row labels' width
    // set by their characters, 6 a character of the 10 px mono).
    androidx.compose.foundation.layout.BoxWithConstraints(modifier.fillMaxWidth()) {
    val labelW = 6.dp * (model.rowLabels.maxOfOrNull { it.length } ?: 0)
    val cols = model.colLabels.size.coerceAtLeast(1)
    val cellSize = ((maxWidth - labelW - DsDimens.S2 + DsWidgetDimens.HeatGap) / cols - DsWidgetDimens.HeatGap).coerceIn(if (compact) DsWidgetDimens.HeatCellCompact else 10.dp, 28.dp)
    Column(Modifier, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Column(verticalArrangement = Arrangement.spacedBy(DsWidgetDimens.HeatGap), modifier = Modifier.padding(top = cellSize + DsWidgetDimens.HeatGap)) {
                model.rowLabels.forEach { l -> Box(Modifier.height(cellSize), contentAlignment = Alignment.CenterStart) { Text(l, style = HeatLabel, maxLines = 1) } }
            }
            Column(verticalArrangement = Arrangement.spacedBy(DsWidgetDimens.HeatGap), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                // The column labels at the cell pitch; by week, the month's name over the week it changes in.
                Row(horizontalArrangement = Arrangement.spacedBy(DsWidgetDimens.HeatGap)) {
                    model.colLabels.forEachIndexed { i, l ->
                        val words = if (week) NChartData.heatMonthLabel(model.colLabels, i) else l.take(2)
                        Box(Modifier.width(cellSize).height(cellSize), contentAlignment = if (week) Alignment.BottomStart else Alignment.BottomCenter) {
                            if (words.isNotEmpty()) Text(words, style = if (week) HeatLabel else HeatLabelSm, maxLines = 1, softWrap = false,
                                modifier = if (week) Modifier.wrapContentWidth(Alignment.Start, unbounded = true) else Modifier)
                        }
                    }
                }
                for (r in model.rowLabels.indices) Row(horizontalArrangement = Arrangement.spacedBy(DsWidgetDimens.HeatGap)) {
                    for (col in model.colLabels.indices) {
                        val v = model.cells[r][col]
                        val lvl = model.level(v)
                        Box(Modifier.size(cellSize).background(heatColor(lvl), RoundedHeat).semantics { if (v != null) contentDescription = "${model.colLabels[col]} ${model.rowLabels[r]}: ${NativeBind.format(JsonPrimitive(v), fmt, ctx)}" })
                    }
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsWidgetDimens.HeatGap)) {
            Text(NativeWords.LESS, style = DsWidgetType.Mono11, modifier = Modifier.padding(end = DsDimens.S1))
            // The key is a sign: its cells keep their own size, whatever the grid grows to.
            for (l in 0..4) Box(Modifier.size(if (compact) DsWidgetDimens.HeatCellCompact else DsWidgetDimens.HeatCell).background(heatColor(l), RoundedHeat))
            Text(NativeWords.MORE, style = DsWidgetType.Mono11, modifier = Modifier.padding(start = DsDimens.S1))
        }
    }
}
}

private val RoundedHeat = androidx.compose.foundation.shape.RoundedCornerShape(DsWidgetDimens.HeatR)

/** Five steps of the first series colour over --bg3 (0 is --bg3). */
internal fun heatColor(level: Int): Color = if (level <= 0) DsColors.Bg3 else androidx.compose.ui.graphics.lerp(DsColors.Bg3, DsColors.Series1, level / 4f)

// ─── countdown ───

/** The time left as the countdown shows it: "4:12" under an hour, "1h 04m" from an hour. */
fun countdownWords(leftMs: Long): String =
    if (leftMs < 3_600_000) WidgetFormat.format(JsonPrimitive(leftMs), "clock") else WidgetFormat.format(JsonPrimitive(leftMs), "duration")

@Composable
internal fun NCountdown(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val target = bound(c["to"], ctx) { NChartData.time(NativeBind.evalValue(c["to"], ctx), rt.zone) }
    val still = LocalInspectionMode.current
    var now by remember { mutableLongStateOf(rt.clock()) }
    // It changes once a second only while it runs, is composed and the window is resumed; then it stops.
    if (!still && target != null && target > now) {
        val life = LocalLifecycleOwner.current
        LaunchedEffect(target) {
            life.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                while (true) {
                    now = rt.clock()
                    if (now >= target) break
                    delay(1000 - (target - now) % 1000)
                }
            }
        }
    }
    val label = boundText(c["label"], ctx)
    val size = c.s("size") ?: "md"
    val style = when (size) { "sm" -> DsWidgetType.MetricValueSm; "lg" -> DsWidgetType.MetricValueLg; else -> DsWidgetType.MetricValue }
    Column(modifier) {
        if (label.isNotEmpty()) Text(label, style = DsWidgetType.MetricLabel, maxLines = 1)
        when {
            target == null -> Text("–", style = style)
            target > now -> Text(countdownWords(target - now), style = style, maxLines = 1)
            else -> {
                val end = if (c.containsKey("endText")) boundText(c["endText"], ctx) else NativeWords.ENDED + NativeBind.format(JsonPrimitive(target), "ago", JsonCtx(now = now, zone = rt.zone))
                Text(end, style = DsWidgetType.Text.copy(color = DsColors.T2), maxLines = 1)
            }
        }
    }
}

// ─── log, code ───

@Composable
private fun logFill(): Color = if (LocalNativeSurface.current == DsColors.Bg0) DsColors.Bg1 else DsColors.Bg0

@Composable
internal fun NLog(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val lines = boundItems(c["lines"], ctx)
    val max = (c.n("max")?.toInt() ?: 500).coerceIn(1, 500)
    val show = (c.n("show")?.toInt() ?: 12).coerceIn(1, 40)
    var all by remember(c) { mutableStateOf(false) }
    val level = c.o("level")
    val levelled: List<Pair<String, String>> = bound(lines, level) {
        lines.takeLast(max).map { e ->
            val text = (e as? JsonObject)?.let { o -> o.s("text") ?: o.s("line") ?: o.toString() } ?: WidgetFormat.toText(e)
            val lvl = when {
                level == null -> "default"
                level.s("field") != null -> (e as? JsonObject)?.s(level.s("field")!!) ?: "default"
                else -> level.o("patterns")?.entries?.firstOrNull { (_, p) -> p.str()?.let { runCatching { Regex(it).containsMatchIn(text) }.getOrDefault(false) } == true }?.key ?: "default"
            }
            text to lvl
        }
    }
    val shown = if (all) levelled else levelled.takeLast(show)
    val wrap = c.b("wrap") == true
    if (levelled.isEmpty()) { Text(NativeWords.NO_LINES, style = DsWidgetType.Meta, modifier = modifier); return }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        NCodeBox(Modifier.fillMaxWidth(), wrap) {
            for ((t, l) in shown) Text(t, style = DsWidgetType.Log.copy(color = when (l) { "bad", "error" -> DsColors.Bad; "warn", "warning" -> DsColors.Warn; "ok" -> DsColors.Ok; else -> DsColors.T2 }), softWrap = wrap)
        }
        if (!all && levelled.size > show) DsButton(NativeWords.showAll(levelled.size), { all = true }, variant = DsButtonVariant.Ghost, small = true)
    }
}

@Composable
private fun NCodeBox(modifier: Modifier, wrap: Boolean, top: (@Composable () -> Unit)? = null, content: @Composable () -> Unit) {
    Box(modifier.background(logFill(), DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = DsWidgetDimens.LogPadH, vertical = DsWidgetDimens.LogPadV)
                .then(if (wrap) Modifier else Modifier.horizontalScroll(rememberScrollState())),
        ) { content() }
        if (top != null) Box(Modifier.align(Alignment.TopEnd).padding(DsDimens.S1)) { top() }
    }
}

@Composable
internal fun NCode(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val text = boundText(c["text"], ctx)
    val lang = c.s("language")
    NCodeBox(modifier.fillMaxWidth(), c.b("wrap") == true, top = {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            if (lang != null) Text(lang, style = DsWidgetType.Mono11)
            DsIconButton("copy", NativeWords.COPY, { rt.copy(text); rt.host.toast(NativeWords.COPIED) }, row = true)
        }
    }) {
        Text(text, style = DsWidgetType.Log.copy(color = DsColors.T1), softWrap = c.b("wrap") == true, modifier = Modifier.padding(end = if (lang != null) CodeLangRoom else DsWidgetDimens.CopyBtn))
    }
}

// ─── icon, alert, empty ───

private val ICON_SIZES = setOf(13.0, 14.0, 15.0, 18.0, 20.0)

@Composable
internal fun NIcon(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val tone = boundTone(c["tone"], ctx)
    // The spec's sizes; none, or another, is 14 (the web's). At the start of the room a stack gives it, never in its middle.
    val size = (c.n("size")?.takeIf { it in ICON_SIZES } ?: 14.0).dp
    DsIcon(c.s("name") ?: return, modifier.wrapContentWidth(Alignment.Start), size = if (LocalNativeChip.current) DsDimens.IconRow else size, tint = toneColor(tone, DsColors.T1), contentDescription = c.s("label"))
}

/** An alert's or empty state's button label: its own, else "Open" (the web's). */
@Composable
private fun actionLabelOf(c: JsonObject, ctx: BindCtx): String = if (c.containsKey("actionLabel")) boundText(c["actionLabel"], ctx) else NativeWords.OPEN

@Composable
internal fun NAlert(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val text = boundText(c["text"], ctx)
    val action = c["action"]
    val fail = rememberActionFailure()
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        // The web's actButton: no icon (a widget's own "Retry" too), and while its action runs the spinner and the -ing word.
        DsAlertLine(DsAlertTone.of(c.s("tone")), text, actionLabel = if (action != null) actionLabelOf(c, ctx).let { if (fail.busy) busyLabel(it) else it } else null,
            onAction = if (action != null) ({ fail.press(rt, action, ctx) }) else null, actionBusy = fail.busy, actionIcon = null)
        fail.Line()
    }
}

@Composable
internal fun NEmpty(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val action = c["action"]
    Column(modifier.fillMaxWidth().padding(vertical = DsDimens.S4), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        c.s("icon")?.let { DsIcon(it, size = DsWidgetDimens.EmptyIcon, tint = DsColors.T3) }  // only its own icon, as the web's
        Text(boundText(c["text"], ctx), style = DsWidgetType.Text.copy(color = DsColors.T2), textAlign = TextAlign.Center)
        if (action != null) {
            val fail = rememberActionFailure()
            val label = actionLabelOf(c, ctx)
            DsButton(if (fail.busy) busyLabel(label) else label, { fail.press(rt, action, ctx) }, small = true, busy = fail.busy)
            fail.Line()
        }
    }
}

// ─── Its own sizes ───

/** A heatmap's row, column and cell words. */
private val HeatLabel = DsWidgetType.Mono11.copy(fontSize = 10.sp, lineHeight = 10.sp)
private val HeatLabelSm = DsWidgetType.Mono11.copy(fontSize = 9.sp, lineHeight = 10.sp)
/** The language and Copy over a code box. */
private val CodeLangRoom = 64.dp
