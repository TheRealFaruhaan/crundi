package mv.obitech.crundi.ui.workspace.git

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.GitConflict
import mv.obitech.crundi.api.model.GitConflictPart
import mv.obitech.crundi.api.model.GitConflictSide
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * G11, a conflicted file, whole: the text both sides share, and each conflict with both sides under their labels
 * ("main what you have", "feat/x coming in"), Use main, Use feat/x, Both (either first), and the common base on
 * request; a chosen conflict shows what is kept and can be chosen again. The whole file can take either side; a
 * deletion is kept or deleted; a binary file takes a side, with no text. Edit gives the plain editor with the file's
 * text and its markers; left-over markers are warned of, and it can be marked resolved anyway. Mark resolved then
 * opens the next conflicted file. The numbers are the result's, as it will be.
 */

@Composable
internal fun GitConflictScreen(state: GitTabState, ui: GitUi, w: GitWhere, width: Dp) {
    val c = state.conflict ?: return
    val data = c.data
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val whole = data != null && (data.binary || data.kind.startsWith("deleted") || data.kind == "both-deleted" || data.tooBig || data.kind.startsWith("added-by"))
    // One list row a shared line and one a conflict (F62): the arrows go to the cards' rows.
    val rows = remember(data, c.choices) { data?.let { conflictRows(it.parts, c.choices) }.orEmpty() }
    val conflictRows = remember(rows) { rows.indices.filter { rows[it] is ConflictRow.Card } }
    val canEdit = data != null && !whole
    val busy = c.busy
    val canResolve = gitCanResolve(c)
    val resolveBar: @Composable () -> Unit = {
        DsButton("Mark resolved", { ui.resolve() }, icon = "check", small = w.wide, enabled = canResolve, busy = busy, variant = DsButtonVariant.Primary)
    }
    val sub = when {
        data == null || whole -> c.file.substringBeforeLast('/', "").ifEmpty { null }
        c.editing -> gitConflictsLeft(markerBlocks(c.text.orEmpty()).coerceAtMost(c.conflictCount), c.conflictCount)
        else -> gitConflictsLeft(c.left, c.conflictCount)
    }
    Column(Modifier.fillMaxSize().background(DsGitDimens.DiffBg)) {
        val choose: @Composable () -> Unit = {
            if (canEdit) DsSegmented(listOf("Choose", "Edit"), if (c.editing) 1 else 0, { ui.editConflict(it == 1) })
        }
        val arrows: @Composable () -> Unit = {
            if (!c.editing && conflictRows.size > 1) GitConflictArrows(list, conflictRows, scope)
        }
        if (w.wide) Column {
            Row(
                Modifier.fillMaxWidth().heightIn(min = DsDimens.HField).padding(start = DsDimens.S4, end = DsDimens.S2, top = DsDimens.S1, bottom = DsDimens.S1),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                val name = c.file.substringAfterLast('/')
                val dir = c.file.substringBeforeLast('/', "")
                Text(name, style = DsType.Control.copy(fontWeight = FontWeight.Medium), maxLines = 1)
                Text(dir, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                arrows()
                choose()
                if (!whole) resolveBar()
                DsIconButton("x", "Close", { ui.back() }, row = true)
            }
            Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        } else GitPageBar(c.file.substringAfterLast('/'), { ui.back() }, sub = sub) { choose() }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                data == null && c.error != null -> DsEmpty("Could not read the file", icon = "alert-triangle", body = c.error, action = "Try again", onAction = { ui.openConflict(c.repo, c.file) })
                data == null -> DsLoading()
                data.binary -> GitConflictWhole(data, ui, w, binary = true, busy = busy)
                data.tooBig -> GitConflictWhole(data, ui, w, binary = false, busy = busy)
                data.kind.startsWith("deleted") || data.kind == "both-deleted" || data.kind.startsWith("added-by") -> GitConflictDeleted(data, ui, w, busy)
                c.editing -> GitConflictEditor(c.text.orEmpty(), ui::setConflictText)
                else -> GitConflictParts(c, data, rows, list, ui, w)
            }
        }
        if (!w.wide && !whole && data != null) Box(Modifier.fillMaxWidth().padding(DsDimens.S3)) {
            DsButton("Mark resolved", { ui.resolve() }, Modifier.fillMaxWidth(), icon = "check", enabled = canResolve, busy = busy, variant = DsButtonVariant.Primary)
        }
    }
}

/** Previous and next conflict, "1/2" between. */
@Composable
private fun GitConflictArrows(list: LazyListState, rows: List<Int>, scope: kotlinx.coroutines.CoroutineScope) {
    val at by remember(rows) { derivedStateOf { rows.indexOfLast { it <= list.firstVisibleItemIndex }.coerceAtLeast(0) } }
    Row(verticalAlignment = Alignment.CenterVertically) {
        DsIconButton("chevron-up", "Previous conflict", { scope.launch { list.animateScrollToItem(rows[(at - 1).coerceAtLeast(0)]) } }, row = true)
        Text(
            "${at + 1}/${rows.size}", style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2),
            modifier = Modifier.padding(horizontal = DsDimens.S05).semantics { contentDescription = "Conflict ${at + 1} of ${rows.size}" },
        )
        DsIconButton("chevron-down", "Next conflict", { scope.launch { list.animateScrollToItem(rows[(at + 1).coerceAtMost(rows.size - 1)]) } }, row = true)
    }
}

/** The file in parts: each shared line a row of its own (F62: a long file composes only what is in view), each conflict a card. The whole-file choice last. */
@Composable
private fun GitConflictParts(c: GitConflictView, data: GitConflict, rows: List<ConflictRow>, list: LazyListState, ui: GitUi, w: GitWhere) {
    LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = DsDimens.S3)) {
        items(rows.size, key = { rows[it].key }, contentType = { if (rows[it] is ConflictRow.Line) 0 else 1 }) { i ->
            when (val row = rows[i]) {
                is ConflictRow.Line -> GitCodeLine(row.text, row.n)
                is ConflictRow.Card -> GitConflictCard(data.parts[row.part], row.start, c, data, ui, w)
            }
        }
        item(key = "whole") {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2, vertical = DsDimens.S3),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
            ) {
                Text("Whole file", style = DsType.Meta, modifier = Modifier.padding(end = DsDimens.S1))
                DsButton("Use ${data.sides.a.label}’s", { ui.resolve("a") }, small = true, variant = DsButtonVariant.Ghost, enabled = !c.busy)
                DsButton("Use ${data.sides.b.label}’s", { ui.resolve("b") }, small = true, variant = DsButtonVariant.Ghost, enabled = !c.busy)
            }
        }
    }
}

private fun lines(t: String?): List<String> = if (t.isNullOrEmpty()) emptyList() else t.removeSuffix("\n").split('\n')

private val MARKERS = listOf("<<<<<<<", "=======", ">>>>>>>", "|||||||")
private fun isMarker(line: String) = MARKERS.any { line.startsWith(it) }
/*
 * Mark resolved, the default button: in Choose, off until every conflict has its choice (F115). In Edit it stays on
 * (F190): a line of ======= is an ordinary heading underline in Markdown and RST, so the text is not judged here; the
 * server's `markers` answer asks "Mark it resolved anyway?", as on the web.
 */
internal fun gitCanResolve(c: GitConflictView) = c.ready && !c.busy
/** The conflicts still marked in the edited text (its <<<<<<< lines). */
internal fun markerBlocks(text: String) = text.lineSequence().count { it.startsWith("<<<<<<<") }

/** What a choice keeps: a, b, both with a first (ab) or b first (ba). */
private fun kept(p: GitConflictPart, choice: String): List<String> = when (choice) {
    "a" -> lines(p.a); "b" -> lines(p.b); "ab" -> lines(p.a) + lines(p.b); "ba" -> lines(p.b) + lines(p.a); else -> emptyList()
}

/** A side's colour square and its background. */
private fun sideColor(a: Boolean) = if (a) DsColors.series[0] else DsColors.series[1]
private fun sideBg(a: Boolean) = if (a) DsGitDimens.SideA else DsGitDimens.SideB

/**
 * One conflict. Not chosen: both sides under their labels (beside each other when wide, one over the other
 * otherwise), each with Use; under them Both either way and As it was before. Chosen: what is kept, and Choose again.
 */
@Composable
private fun GitConflictCard(p: GitConflictPart, start: Int, c: GitConflictView, data: GitConflict, ui: GitUi, w: GitWhere) {
    val n = p.n ?: return
    val a = data.sides.a
    val b = data.sides.b
    val choice = c.choices[n]
    Column(
        Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2, vertical = DsDimens.S1)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
            .background(DsColors.Bg1, DsDimens.ShapeCard)
            .padding(DsDimens.Hairline),
    ) {
        if (choice != null) {
            val label = when (choice) { "a" -> a.label; "b" -> b.label; "ab" -> "Both, ${a.label} first"; else -> "Both, ${b.label} first" }
            Row(Modifier.fillMaxWidth().heightIn(min = DsDimens.HRow).padding(horizontal = DsDimens.S3), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsIcon("check", size = DsDimens.IconRow, tint = DsColors.Ok)
                if (choice == "a" || choice == "b") Box(Modifier.size(DsGitDimens.SideMark).background(sideColor(choice == "a"), DsGitDimens.SideMarkShape))
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Text(label, style = DsType.Control.copy(fontWeight = FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    Text("kept", style = DsType.Meta)
                }
                DsButton("Choose again", { ui.choose(n, null) }, small = true, icon = "undo", variant = DsButtonVariant.Ghost)
            }
            GitCodeLines(kept(p, choice), start, if (choice == "a" || choice == "ab") sideBg(true) else sideBg(false))
            return@Column
        }
        if (w.wide) Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
            GitSideBlock(a, true, lines(p.a), start, Modifier.weight(1f)) { ui.choose(n, "a") }
            Box(Modifier.width(DsDimens.Hairline).fillMaxHeight().background(DsColors.Line))
            GitSideBlock(b, false, lines(p.b), start, Modifier.weight(1f)) { ui.choose(n, "b") }
        } else {
            GitSideBlock(a, true, lines(p.a), start, Modifier.fillMaxWidth()) { ui.choose(n, "a") }
            Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
            GitSideBlock(b, false, lines(p.b), start, Modifier.fillMaxWidth()) { ui.choose(n, "b") }
        }
        // As it was before only when git has a common version (F142); an empty one says the two sides both added lines here.
        val base = conflictBase(p)
        val showBase = base != null && n in c.base
        if (showBase) {
            Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
            Text("As it was before", style = DsType.Meta, modifier = Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S1))
            when (base) {
                is ConflictBase.Lines -> GitCodeLines(base.lines, null, DsColors.Bg2)
                else -> Text(ConflictBase.EMPTY_WORDS, style = DsType.Meta, modifier = Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S1))
            }
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        val foot: @Composable () -> Unit = {
            DsButton("Both, ${a.label} first", { ui.choose(n, "ab") }, small = true, variant = DsButtonVariant.Ghost)
            DsButton("Both, ${b.label} first", { ui.choose(n, "ba") }, small = true, variant = DsButtonVariant.Ghost)
        }
        val baseButton: @Composable () -> Unit = {
            if (base != null) DsButton(if (showBase) "Hide how it was" else "As it was before", { ui.showBase(n, !showBase) }, small = true, icon = if (showBase) "eye-off" else "eye", variant = DsButtonVariant.Ghost)
        }
        if (w.wide) Row(Modifier.fillMaxWidth().padding(DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
            foot(); Spacer(Modifier.weight(1f)); baseButton()
        } else Column(Modifier.fillMaxWidth().padding(DsDimens.S1)) {
            Row(Modifier.horizontalScroll(rememberScrollState())) { foot() }
            baseButton()
        }
    }
}

/** One side of a conflict: its colour, label and what it is ("what you have", "coming in"), Use, and its lines. */
@Composable
private fun GitSideBlock(side: GitConflictSide, isA: Boolean, text: List<String>, start: Int, modifier: Modifier, onUse: () -> Unit) {
    Column(modifier) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsDimens.HRow).padding(start = DsDimens.S3, end = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Box(Modifier.size(DsGitDimens.SideMark).background(sideColor(isA), DsGitDimens.SideMarkShape))
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                // The label keeps its room; what it is gives way first.
                Text(side.label, style = DsType.Control.copy(fontWeight = FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
                val sub = side.sub ?: if (side.yours) "what you have" else "coming in"
                Text(sub, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            }
            DsButton("Use ${side.label}", onUse, small = true)
        }
        if (text.isEmpty()) Text("Nothing: this side removed it", style = DsType.Meta, modifier = Modifier.fillMaxWidth().background(sideBg(isA)).padding(horizontal = DsDimens.S3, vertical = DsDimens.S1))
        else GitCodeLines(text, start, sideBg(isA))
    }
}

/** Numbered mono lines (wrapped, as the phone's diff), on [bg]; no numbers when [start] is null. A conflict's sides only: shared text is a row a line. */
@Composable
private fun GitCodeLines(text: List<String>, start: Int?, bg: Color?) {
    Column(Modifier.fillMaxWidth().then(if (bg != null) Modifier.background(bg) else Modifier)) {
        text.forEachIndexed { i, l -> GitCodeLine(l, start?.let { it + i }) }
    }
}

/** One numbered mono line. */
@Composable
private fun GitCodeLine(l: String, n: Int?) {
    Row(Modifier.fillMaxWidth()) {
        Text(
            n?.toString().orEmpty(), style = DsGitDimens.DiffNum, textAlign = TextAlign.End,
            modifier = Modifier.width(DsGitDimens.DiffNumCompact).padding(end = DsDimens.S1),
        )
        Text(l.replace("\t", " ".repeat(DsGitDimens.DiffTab)), style = DsGitDimens.DiffText, modifier = Modifier.weight(1f).padding(start = DsDimens.S1, end = DsDimens.S2))
    }
}

/** A binary file, or one too big to show in parts: take either side whole. */
@Composable
private fun GitConflictWhole(data: GitConflict, ui: GitUi, w: GitWhere, binary: Boolean, busy: Boolean) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(if (w.phone) DsDimens.S3 else DsDimens.S4), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Text(
            if (binary) "Both sides changed this file. It is not text, so choose one whole." else "This file is too large to show here",
            style = DsType.Control.copy(fontWeight = FontWeight.Medium),
        )
        if (!binary) Text("Keep one side whole, or edit it by hand in Files.", style = DsType.Desc)
        GitChoiceCard("Use ${data.sides.a.label}’s", data.sides.a.sub ?: if (data.sides.a.yours) "What you have" else "Coming in", !busy) { ui.resolve("a") }
        GitChoiceCard("Use ${data.sides.b.label}’s", data.sides.b.sub ?: if (data.sides.b.yours) "What you have" else "Coming in", !busy) { ui.resolve("b") }
    }
}

/** A deletion on one side and a change on the other (or an add on one side): keep it deleted, or keep the file. Its text a row a line (F62). */
@Composable
private fun GitConflictDeleted(data: GitConflict, ui: GitUi, w: GitWhere, busy: Boolean) {
    val a = data.sides.a.label
    val b = data.sides.b.label
    val (deleter, keeper) = when (data.kind) { "deleted-by-us" -> a to b; "deleted-by-them" -> b to a; else -> null to null }
    val text = remember(data.text) { lines(data.text) }
    val pad = if (w.phone) DsDimens.S3 else DsDimens.S4
    LazyColumn(Modifier.fillMaxSize()) {
        item(key = "choice") {
            Column(Modifier.padding(pad), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text(
                    when {
                        deleter != null -> "${deleter.replaceFirstChar { it.uppercase() }} deleted this file. $keeper changed it."
                        data.kind == "both-deleted" -> "Both sides deleted this file."
                        else -> "One side added this file."
                    },
                    style = DsType.Control.copy(fontWeight = FontWeight.SemiBold),
                )
                GitChoiceCard("Keep it deleted", if (deleter != null) "As in $deleter." else "As both sides have it.", !busy) { ui.resolve("delete") }
                if (data.kind != "both-deleted") GitChoiceCard("Keep the file", buildString {
                    append(if (keeper != null) "As in $keeper" else "As it was added")
                    if (text.isNotEmpty()) append(", ${text.size} lines")
                    append('.')
                }, !busy) { ui.resolve("keep") }
            }
        }
        if (text.isNotEmpty()) {
            item(key = "head") { Text("The file as ${keeper ?: "it is"} has it", style = DsType.Meta, modifier = Modifier.padding(horizontal = pad, vertical = DsDimens.S2)) }
            items(text.size, key = { "l$it" }) { GitCodeLine(text[it], it + 1) }
        }
    }
}

/** A choice as a card: its words and what it means. */
@Composable
private fun GitChoiceCard(title: String, sub: String, enabled: Boolean, onClick: () -> Unit) {
    // Off while the answer runs, so a second tap sends nothing (A23).
    Column(
        Modifier.fillMaxWidth()
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
            .background(DsColors.Bg1, DsDimens.ShapeCard)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
    ) {
        Text(title, style = DsType.Control.copy(fontWeight = FontWeight.Medium))
        Text(sub, style = DsType.Meta)
    }
}

/**
 * The plain editor: the file's text with its markers, mono, numbered, the sides' lines on their colours (from
 * <<<<<<< to ======= the first side's, to >>>>>>> the second's), wrapped as the phone's diff.
 */
@Composable
private fun GitConflictEditor(text: String, onChange: (String) -> Unit) {
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val gutter = DsGitDimens.DiffNumCompact
    val numStyle = DsGitDimens.DiffNum
    val measurer = androidx.compose.ui.text.rememberTextMeasurer()
    val density = androidx.compose.ui.platform.LocalDensity.current
    // The marker lines in --t3 (F115), the same text and offsets.
    val markers = remember { MarkerLines(DsColors.T3) }
    // What the gutter draws, worked out once for each text and layout, not on every draw (A22).
    val marks = remember(text, layout) {
        val l = layout ?: return@remember emptyList()
        with(density) {
            val g = gutter.toPx() + DsDimens.S1.toPx()
            var off = 0
            var side = 0 // 0 shared, 1 the first side, 2 the second
            text.split('\n').mapIndexed { i, line ->
                val first = l.getLineForOffset(off.coerceAtMost(text.length))
                val last = l.getLineForOffset((off + line.length).coerceAtMost(text.length))
                val top = l.getLineTop(first)
                val bottom = l.getLineBottom(last)
                if (line.startsWith("<<<<<<<")) side = 1
                val bg = when (side) { 1 -> DsGitDimens.SideA; 2 -> DsGitDimens.SideB; else -> null }
                val num = measurer.measure((i + 1).toString(), numStyle.copy(color = if (isMarker(line)) DsColors.T3 else numStyle.color))
                if (line.startsWith("=======")) side = 2
                if (line.startsWith(">>>>>>>")) side = 0
                off += line.length + 1
                GutterMark(top, bottom, bg, num, Offset(-g + gutter.toPx() - DsDimens.S1.toPx() - num.size.width, top))
            }
        }
    }
    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        BasicTextField(
            text, onChange,
            textStyle = DsGitDimens.DiffText,
            cursorBrush = SolidColor(DsColors.T1),
            onTextLayout = { layout = it },
            visualTransformation = markers,
            modifier = Modifier.fillMaxWidth().padding(start = gutter + DsDimens.S1, end = DsDimens.S2, top = DsDimens.S1, bottom = DsDimens.S1)
                .semantics { contentDescription = "The file’s text, with its conflict markers" }
                .drawBehind {
                    val g = gutter.toPx() + DsDimens.S1.toPx()
                    for (m in marks) {
                        if (m.bg != null) drawRect(m.bg, Offset(-g, m.top), Size(size.width + g + DsDimens.S2.toPx(), m.bottom - m.top))
                        drawText(m.num, topLeft = m.at)
                    }
                },
        )
    }
}

private class GutterMark(val top: Float, val bottom: Float, val bg: Color?, val num: TextLayoutResult, val at: Offset)

/** Conflict marker lines drawn in [color]; the text and its offsets unchanged. */
private class MarkerLines(private val color: Color) : androidx.compose.ui.text.input.VisualTransformation {
    override fun filter(text: androidx.compose.ui.text.AnnotatedString): androidx.compose.ui.text.input.TransformedText {
        val b = androidx.compose.ui.text.AnnotatedString.Builder(text)
        var off = 0
        for (line in text.text.split('\n')) {
            if (isMarker(line)) b.addStyle(androidx.compose.ui.text.SpanStyle(color = color), off, off + line.length)
            off += line.length + 1
        }
        return androidx.compose.ui.text.input.TransformedText(b.toAnnotatedString(), androidx.compose.ui.text.input.OffsetMapping.Identity)
    }
    override fun equals(other: Any?) = other is MarkerLines && other.color == color
    override fun hashCode() = color.hashCode()
}

/** One row of a conflicted file's list: a shared line, or a conflict's card. */
internal sealed interface ConflictRow {
    val key: String
    /** A shared line, numbered [n] in the result. */
    data class Line(val text: String, val n: Int, override val key: String = "") : ConflictRow
    /** The conflict of [part], its first line numbered [start]. */
    data class Card(val part: Int, val start: Int, override val key: String = "") : ConflictRow
}

/**
 * The rows of a conflicted file: the result's line numbers advance by each shared line and by what a chosen conflict
 * keeps; one not chosen yet by its longer side.
 */
internal fun conflictRows(parts: List<GitConflictPart>, choices: Map<Int, String>): List<ConflictRow> {
    val out = ArrayList<ConflictRow>()
    var n = 1
    parts.forEachIndexed { i, p ->
        if (!p.isConflict) lines(p.t).forEachIndexed { j, l -> out += ConflictRow.Line(l, n++, "t$i.$j") }
        else {
            out += ConflictRow.Card(i, n, "c${p.n}")
            n += choices[p.n]?.let { kept(p, it).size } ?: maxOf(lines(p.a).size, lines(p.b).size)
        }
    }
    return out
}

/** The common version of a conflict (G11): [Empty] when it had none of these lines, null when git has no common version. */
internal sealed interface ConflictBase {
    data object Empty : ConflictBase
    data class Lines(val lines: List<String>) : ConflictBase
    companion object { const val EMPTY_WORDS = "Nothing: both sides added these lines" }
}

internal fun conflictBase(p: GitConflictPart): ConflictBase? = when {
    p.base == null -> null
    p.base.isEmpty() -> ConflictBase.Empty
    else -> ConflictBase.Lines(lines(p.base))
}

/** The conflict count under a file's name, in the web's words: "Every conflict has a choice" when none is left (F116). */
internal fun gitConflictsLeft(left: Int, total: Int) = when {
    left <= 0 -> "Every conflict has a choice"
    total == 1 -> "1 conflict left"
    else -> "$left of $total conflicts left"
}
