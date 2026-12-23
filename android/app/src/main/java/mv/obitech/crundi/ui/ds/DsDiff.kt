package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.GitFileDiff
import mv.obitech.crundi.api.model.GitHunk
import mv.obitech.crundi.api.model.GitLine
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The diff view of the Git screens (build spec 7b, 3.4 and G5; D5: it belongs to Git, the chat keeps its own).
 *
 * It draws a file's diff as the server answers it in parts (GitFileDiff): unified, or side by side on a wide
 * box (the nth removed line beside the nth added one in a run, both halves scrolling sideways together); the
 * changed parts, or the whole file when the screen asked context=all (a hunk is still one change); changed words
 * marked; old and new numbers. Lines are chosen by a tap on their numbers and by a hold and drag over them; the
 * bar then says "3 lines" with the same actions a change has (Stage, Unstage, Discard). Every state of G5: binary,
 * too large with "Show all of it", no differences, line endings only, no newline at the end, a submodule, changed
 * underneath. A lazy list: only rows in view are drawn, and nothing moves on its own.
 *
 * The pure part (rows, pairing, changes, choosing) is DsDiffModel, held by GitDiffTest.
 */

/** One line of a diff by where it is: its hunk's id and its index in the hunk's lines. */
@Immutable
data class DiffLineRef(val hunk: Int, val idx: Int)

/** The lines chosen in a diff (only + and − lines can be). */
@Immutable
data class DiffSelection(val lines: Set<DiffLineRef> = emptySet()) {
    val isEmpty get() = lines.isEmpty()
    val count get() = lines.size
    operator fun contains(r: DiffLineRef) = r in lines
    fun toggle(r: DiffLineRef) = DiffSelection(if (r in lines) lines - r else lines + r)

    /** As the act `lines` takes them: per hunk, in order, the indexes of its chosen lines. */
    fun picks(): List<DiffPick> = lines.groupBy { it.hunk }.toSortedMap().map { (id, rs) -> DiffPick(id, rs.map { it.idx }.sorted()) }

    /** "3 lines", "1 line". */
    val words get() = if (count == 1) "1 line" else "$count lines"
}

/** One hunk for the act `lines`: [lines] its chosen lines, or null for the whole hunk. */
@Immutable
data class DiffPick(val id: Int, val lines: List<Int>? = null) {
    fun toArg(): Map<String, Any?> = if (lines == null) mapOf("id" to id) else mapOf("id" to id, "lines" to lines)
}

/** What a change or a choice of lines can do. Which ones a diff offers is the screen's (work: Stage, Discard; index: Unstage). */
enum class DiffAction(val label: String, val icon: String, val to: String) {
    Stage("Stage", "plus", "stage"),
    Unstage("Unstage", "minus", "unstage"),
    Discard("Discard", "undo", "discard"),
}

/** A run of changed lines inside one hunk: what "Change 2 of 5" and the arrows step between. */
@Immutable
data class DiffChange(val hunk: Int, val first: Int, val last: Int)

/** What one row of the diff draws. */
@Immutable
sealed interface DiffRow {
    val key: String
    val hunk: Int
}

/** A change's head: its place in the file, git's heading, and its actions. */
data class DiffHeadRow(val h: GitHunk) : DiffRow {
    override val key get() = "h${h.id}"
    override val hunk get() = h.id
}

/** A line, unified. */
data class DiffLineRow(override val hunk: Int, val idx: Int, val line: GitLine) : DiffRow {
    override val key get() = "l$hunk:$idx"
    val ref get() = DiffLineRef(hunk, idx)
}

/** A line pair, side by side: the old side's line (removed or context) and the new side's (added or context). */
data class DiffSplitRow(override val hunk: Int, val left: Int?, val right: Int?, val leftLine: GitLine?, val rightLine: GitLine?) : DiffRow {
    override val key get() = "s$hunk:${left ?: "-"}:${right ?: "-"}"
}

/** git's "No newline at end of file", across the whole width. */
data class DiffNoteRow(override val hunk: Int, val idx: Int, val line: GitLine) : DiffRow {
    override val key get() = "n$hunk:$idx"
}

object DsDiffModel {
    /** The rows of a diff, unified or side by side. */
    fun rows(d: GitFileDiff, split: Boolean): List<DiffRow> = if (split) split(d) else unified(d)

    fun unified(d: GitFileDiff): List<DiffRow> {
        val out = ArrayList<DiffRow>()
        for (h in d.hunks) {
            out += DiffHeadRow(h)
            h.lines.forEachIndexed { i, l -> out += if (l.note) DiffNoteRow(h.id, i, l) else DiffLineRow(h.id, i, l) }
        }
        return out
    }

    /** Side by side: context on both sides; in a run of changes the nth removed line beside the nth added one. */
    fun split(d: GitFileDiff): List<DiffRow> {
        val out = ArrayList<DiffRow>()
        for (h in d.hunks) {
            out += DiffHeadRow(h)
            val ls = h.lines
            var i = 0
            while (i < ls.size) {
                val l = ls[i]
                when {
                    l.note -> { out += DiffNoteRow(h.id, i, l); i++ }
                    !l.changed -> { out += DiffSplitRow(h.id, i, i, l, l); i++ }
                    else -> {
                        val removed = ArrayList<Int>()
                        val added = ArrayList<Int>()
                        val notes = ArrayList<Int>()
                        while (i < ls.size && (ls[i].changed || ls[i].note)) {
                            when {
                                ls[i].removed -> removed += i
                                ls[i].added -> added += i
                                else -> notes += i
                            }
                            i++
                        }
                        for (k in 0 until maxOf(removed.size, added.size)) {
                            val a = removed.getOrNull(k)
                            val b = added.getOrNull(k)
                            out += DiffSplitRow(h.id, a, b, a?.let { ls[it] }, b?.let { ls[it] })
                        }
                        for (n in notes) out += DiffNoteRow(h.id, n, ls[n])
                    }
                }
            }
        }
        return out
    }

    /** Every run of changed lines, in order. */
    fun changes(d: GitFileDiff): List<DiffChange> {
        val out = ArrayList<DiffChange>()
        for (h in d.hunks) {
            var start = -1
            h.lines.forEachIndexed { i, l ->
                if (l.changed) { if (start < 0) start = i }
                else if (!l.note && start >= 0) { out += DiffChange(h.id, start, lastChanged(h, i - 1)); start = -1 }
            }
            if (start >= 0) out += DiffChange(h.id, start, lastChanged(h, h.lines.lastIndex))
        }
        return out
    }

    private fun lastChanged(h: GitHunk, from: Int): Int {
        var j = from
        while (j > 0 && !h.lines[j].changed) j--
        return j
    }

    /** The row a change starts on (its first line), or its hunk's head when it is the hunk's first change; -1 when not there. */
    fun rowOf(rows: List<DiffRow>, c: DiffChange): Int {
        val at = rows.indexOfFirst { r -> r.hunk == c.hunk && rowCovers(r, c.first) }
        if (at < 0) return -1
        // Show the head with the first change of a hunk, so its actions are in view.
        val head = rows.indexOfFirst { it is DiffHeadRow && it.hunk == c.hunk }
        val earlier = head >= 0 && (head + 1 until at).any { i -> changedRow(rows[i]) }
        return if (head >= 0 && !earlier) head else at
    }

    private fun changedRow(r: DiffRow) = when (r) {
        is DiffLineRow -> r.line.changed
        is DiffSplitRow -> r.leftLine?.changed == true || r.rightLine?.changed == true
        else -> false
    }

    private fun rowCovers(r: DiffRow, idx: Int) = when (r) {
        is DiffLineRow -> r.idx == idx
        is DiffSplitRow -> r.left == idx || r.right == idx
        is DiffNoteRow -> r.idx == idx
        is DiffHeadRow -> false
    }

    /** Which change is current for a list whose top row is [top]: the first that ends at or below it (0-based; -1 with none). */
    fun changeAt(rows: List<DiffRow>, changes: List<DiffChange>, top: Int): Int = changeAt(changeEnds(rows, changes), top)

    /** The last row of each change, worked out once for the rows (A21: not again for every row scrolled). */
    fun changeEnds(rows: List<DiffRow>, changes: List<DiffChange>): IntArray =
        IntArray(changes.size) { n -> val c = changes[n]; rows.indexOfLast { r -> r.hunk == c.hunk && rowCovers(r, c.last) } }

    /** The change at the top row [top], from [changeEnds]: the first that ends at or after it. */
    fun changeAt(ends: IntArray, top: Int): Int {
        if (ends.isEmpty()) return -1
        for (n in ends.indices) if (ends[n] >= top) return n
        return ends.lastIndex
    }

    /** Every line that can be chosen (+ and −), in the order they are drawn. */
    fun choosable(d: GitFileDiff): List<DiffLineRef> =
        d.hunks.flatMap { h -> h.lines.mapIndexedNotNull { i, l -> if (l.changed) DiffLineRef(h.id, i) else null } }

    /** [base] with every choosable line from [a] to [b] (either way round) added: a hold and drag. */
    fun range(d: GitFileDiff, a: DiffLineRef, b: DiffLineRef, base: DiffSelection = DiffSelection()): DiffSelection {
        val all = choosable(d)
        val order = order(d)
        val ia = order[a] ?: return base
        val ib = order[b] ?: return base
        val lo = minOf(ia, ib)
        val hi = maxOf(ia, ib)
        return DiffSelection(base.lines + all.filter { (order[it] ?: -1) in lo..hi })
    }

    /** Each line's place in the file's order (every line, so a drag may start or end on context). */
    private fun order(d: GitFileDiff): Map<DiffLineRef, Int> {
        val m = HashMap<DiffLineRef, Int>()
        var n = 0
        for (h in d.hunks) for (i in h.lines.indices) m[DiffLineRef(h.id, i)] = n++
        return m
    }

    /** A line's text with each tab as [DsGitDimens.DiffTab] spaces, and its changed parts moved to match (clamped to the text). */
    fun expandTabs(t: String, w: List<List<Int>>): Pair<String, List<IntRange>> {
        val tab = DsGitDimens.DiffTab
        if (!t.contains('\t')) return t to w.mapNotNull { clamp(it, t.length) }
        val shift = IntArray(t.length + 1)
        val sb = StringBuilder()
        for (i in t.indices) {
            shift[i] = sb.length
            if (t[i] == '\t') repeat(tab) { sb.append(' ') } else sb.append(t[i])
        }
        shift[t.length] = sb.length
        val ranges = w.mapNotNull { clamp(it, t.length) }.map { shift[it.first] until shift[it.last + 1] }
        return sb.toString() to ranges
    }

    private fun clamp(p: List<Int>, len: Int): IntRange? {
        if (p.size < 2) return null
        val s = p[0].coerceIn(0, len)
        val e = p[1].coerceIn(0, len)
        return if (e > s) s until e else null
    }

    /** The longest line, in characters as drawn (tabs expanded). */
    fun widest(d: GitFileDiff): Int = d.hunks.maxOfOrNull { h -> h.lines.maxOfOrNull { l -> l.t.length + l.t.count { it == '\t' } * (DsGitDimens.DiffTab - 1) } ?: 0 } ?: 0

    /** The largest line number, for the number columns' width. */
    fun largest(d: GitFileDiff): Int = d.hunks.maxOfOrNull { h -> maxOf(h.oldStart + h.oldLines - 1, h.newStart + h.newLines - 1, 0) } ?: 0

    /** A hunk's place as git writes it: "@@ -10,6 +10,7 @@". */
    fun place(h: GitHunk) = "@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@"

    /**
     * Side by side or not, for a diff whose own box is [widthDp] wide: the switch shows from 641; the person's choice
     * ([chosen], remembered on the device) wins; until they choose, side by side from 900 (the Director's answer 5).
     */
    fun split(widthDp: Float, chosen: Boolean?): Boolean =
        widthDp >= DsGitDimens.DiffSwitchMin.value && (chosen ?: (widthDp >= DsGitDimens.DiffSplitMin.value))

    /** Whether the Unified / Side by side switch shows. */
    fun canSplit(widthDp: Float) = widthDp >= DsGitDimens.DiffSwitchMin.value

    /** One column of numbers and wrapped lines: under the switch's width. */
    fun compact(widthDp: Float) = widthDp < DsGitDimens.DiffSwitchMin.value
}

/** "Change 2 of 5" and its arrows, from where the list is. */
@Stable
class DiffNav internal constructor(private val list: LazyListState, private val rows: () -> List<DiffRow>, val changes: List<DiffChange>) {
    /** The current change, 0-based; -1 when there are none. Read in a draw or a derived state, it changes only when the change does. */
    private val ends: IntArray by derivedStateOf { DsDiffModel.changeEnds(rows(), changes) }
    val current: Int by derivedStateOf { DsDiffModel.changeAt(ends, list.firstVisibleItemIndex) }
    val count get() = changes.size
    /** "Change 2 of 5", or "" with none. */
    val words: String get() = if (changes.isEmpty()) "" else "Change ${current.coerceAtLeast(0) + 1} of ${changes.size}"
    /** "2/5", as drawn between the arrows. */
    val short: String get() = if (changes.isEmpty()) "" else "${current.coerceAtLeast(0) + 1}/${changes.size}"

    fun go(scope: CoroutineScope, delta: Int) {
        if (changes.isEmpty()) return
        val top = list.firstVisibleItemIndex
        val rs = rows()
        val starts = changes.map { DsDiffModel.rowOf(rs, it) }
        val target = if (delta > 0) starts.firstOrNull { it > top } else starts.lastOrNull { it in 0 until top }
        if (target != null && target >= 0) scope.launch { list.scrollToItem(target) }
    }
}

@Composable
fun rememberDiffNav(diff: GitFileDiff, rows: List<DiffRow>, list: LazyListState): DiffNav {
    val current by rememberUpdatedState(rows)
    return remember(diff, list) { DiffNav(list, { current }, DsDiffModel.changes(diff)) }
}

/**
 * The diff. [rows] come from [DsDiffModel.rows] (remembered by the caller when it also shows [DsDiffBar]).
 * [onSelection] null: lines cannot be chosen (a commit's diff). [actions]: what each change and a choice of lines
 * offer. [changed]: the file changed underneath while lines were chosen ("The file changed", Reload). [compact]:
 * the diff's own box is under 641 (a phone, a narrow panel): one column of numbers and long lines wrapped, as the
 * mockup's phone and panel; otherwise both numbers and one sideways scroll for every line.
 */
@Composable
fun DsDiff(
    diff: GitFileDiff,
    modifier: Modifier = Modifier,
    split: Boolean = false,
    rows: List<DiffRow> = remember(diff, split) { DsDiffModel.rows(diff, split) },
    state: LazyListState = rememberLazyListState(),
    selection: DiffSelection = DiffSelection(),
    onSelection: ((DiffSelection) -> Unit)? = null,
    actions: List<DiffAction> = emptyList(),
    onHunk: (DiffAction, GitHunk) -> Unit = { _, _ -> },
    onLines: (DiffAction, DiffSelection) -> Unit = { _, _ -> },
    busy: Boolean = false,
    onShowAll: (() -> Unit)? = null,
    changed: Boolean = false,
    onReload: (() -> Unit)? = null,
    compact: Boolean = dsPhone(),
) {
    Column(modifier.fillMaxSize().background(DsGitDimens.DiffBg)) {
        if (changed) DsAlertLine(DsAlertTone.Warn, DIFF_CHANGED, Modifier.padding(DsDimens.S2), actionLabel = if (onReload != null) "Reload" else null, onAction = onReload, actionIcon = "refresh")
        // A long diff has one note, the one with Show all of it (F106, ruling 5).
        if (diff.note.isNotEmpty() && !diff.binary && diff.hunks.isNotEmpty() && !diff.truncated) DsNote(diff.note, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2))
        if (diff.truncated) DsAlertLine(DsAlertTone.Info, DIFF_LONG, Modifier.padding(DsDimens.S2), actionLabel = if (onShowAll != null) "Show all of it" else null, onAction = onShowAll, actionIcon = null)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                diff.binary -> DsEmpty("Binary file", icon = "file", body = "It is not shown as text.")
                diff.hunks.isEmpty() && diff.submodule -> DsEmpty("Submodule", icon = "git-commit", body = diff.note.ifEmpty { null })
                // A rename (or a mode change) with nothing else: its note alone says what changed.
                diff.hunks.isEmpty() -> DsEmpty(diff.note.ifEmpty { "No differences" }, icon = "check")
                else -> DiffList(diff, rows, split && !compact, state, selection, onSelection, if (selection.isEmpty) actions else emptyList(), onHunk, busy, compact)
            }
        }
        if (!selection.isEmpty && actions.isNotEmpty()) DiffPickBar(selection, actions, busy, onLines, onClear = { onSelection?.invoke(DiffSelection()) }, compact)
    }
}

/** The words of the diff's states (the Director's answer 4, the same on the web). */
const val DIFF_CHANGED = "The file changed"
const val DIFF_LONG = "This diff is long, so only part of it is shown"

/** What a choice of lines' button says: "Stage 3 lines", "Unstage 1 line", "Discard…". */
fun DiffAction.linesWords(sel: DiffSelection) = if (this == DiffAction.Discard) "Discard…" else "$label ${sel.words}"

/** The chosen lines' bar, at the diff's foot: Choose none, and each action for them ("Stage 3 lines"). */
@Composable
private fun DiffPickBar(sel: DiffSelection, actions: List<DiffAction>, busy: Boolean, onLines: (DiffAction, DiffSelection) -> Unit, onClear: () -> Unit, compact: Boolean) {
    Column(Modifier.fillMaxWidth().background(DsColors.Bg2)) {
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line2))
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsDimens.HRow).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            if (!compact) Text("${sel.words} chosen", style = DsType.Label, modifier = Modifier.weight(1f))
            DsButton("Choose none", onClear, variant = DsButtonVariant.Ghost, small = !compact)
            if (compact) Spacer(Modifier.weight(1f))
            for (a in actions.sortedBy { it != DiffAction.Discard }) DsButton(
                a.linesWords(sel), { onLines(a, sel) }, small = !compact, icon = if (a == DiffAction.Discard) null else a.icon, enabled = !busy,
                variant = if (a == DiffAction.Discard) DsButtonVariant.GhostDanger else DsButtonVariant.Default,
            )
        }
    }
}

@Composable
private fun DiffList(
    diff: GitFileDiff, rows: List<DiffRow>, split: Boolean, state: LazyListState, selection: DiffSelection,
    onSelection: ((DiffSelection) -> Unit)?, actions: List<DiffAction>, onHunk: (DiffAction, GitHunk) -> Unit, busy: Boolean, compact: Boolean,
) {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val charW: Dp = remember(measurer, density) { with(density) { measurer.measure("0", DsGitDimens.DiffText).size.width.toDp() } }
    val digits = maxOf(DsGitDimens.DiffNumMinDigits, DsDiffModel.largest(diff).toString().length)
    val numW = if (compact) maxOf(DsGitDimens.DiffNumCompact, charW * digits + DsGitDimens.DiffNumPad) else charW * digits + DsGitDimens.DiffNumPad
    val textW = charW * DsDiffModel.widest(diff) + DsGitDimens.DiffTextPadEnd
    // One sideways scroll for every line's text (both halves side by side): the numbers stay where they are.
    val hs = rememberScrollState()
    val sel by rememberUpdatedState(selection)
    val pick by rememberUpdatedState(onSelection)
    var anchor by remember { mutableStateOf<DiffLineRef?>(null) }
    var before by remember { mutableStateOf(DiffSelection()) }
    val drag = if (onSelection == null) Modifier else Modifier.pointerInput(diff, rows) {
        // Hold on a line, then drag over the others: every changed line between is chosen.
        fun refAt(y: Float): DiffLineRef? {
            val item = state.layoutInfo.visibleItemsInfo.firstOrNull { y >= it.offset && y < it.offset + it.size } ?: return null
            return when (val r = rows.getOrNull(item.index)) {
                is DiffLineRow -> r.ref
                is DiffSplitRow -> (r.right ?: r.left)?.let { DiffLineRef(r.hunk, it) }
                else -> null
            }
        }
        detectDragGesturesAfterLongPress(
            onDragStart = { o -> refAt(o.y)?.let { a -> anchor = a; before = sel; pick?.invoke(DsDiffModel.range(diff, a, a, sel)) } },
            onDrag = { ch, _ -> ch.consume(); val a = anchor; val b = refAt(ch.position.y); if (a != null && b != null) pick?.invoke(DsDiffModel.range(diff, a, b, before)) },
            onDragEnd = { anchor = null },
            onDragCancel = { anchor = null },
        )
    }
    LazyColumn(Modifier.fillMaxSize().then(drag), state = state) {
        items(rows, key = { it.key }, contentType = { it::class }) { r ->
            when (r) {
                is DiffHeadRow -> DiffHead(r.h, actions, onHunk, busy, compact)
                is DiffLineRow -> if (compact) DiffLineCompact(r, numW, r.ref in selection, onSelection?.let { f -> { f(sel.toggle(r.ref)) } })
                    else DiffLine(r, numW, textW, hs, r.ref in selection, onSelection?.let { f -> { f(sel.toggle(r.ref)) } })
                is DiffSplitRow -> DiffSplit(r, numW, textW, hs, selection, onSelection?.let { f -> { ref: DiffLineRef -> f(sel.toggle(ref)) } })
                is DiffNoteRow -> Text(
                    r.line.t, style = DsGitDimens.DiffNote,
                    modifier = Modifier.fillMaxWidth().padding(start = numW * (if (split || compact) 1 else 2) + DsGitDimens.DiffSignW, top = DsDimens.S05, bottom = DsDimens.S05),
                )
            }
        }
    }
}

/** A change's head: git's place ("@@ −12,9 +12,12 @@") and its heading on a wide box, the heading alone when compact; then its actions. */
@Composable
private fun DiffHead(h: GitHunk, actions: List<DiffAction>, onHunk: (DiffAction, GitHunk) -> Unit, busy: Boolean, compact: Boolean) {
    Column(Modifier.fillMaxWidth().background(DsGitDimens.DiffHeadBg)) {
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        Row(
            Modifier.fillMaxWidth().heightIn(min = if (compact) DsGitDimens.DiffHeadHPhone else DsGitDimens.DiffHeadH).padding(start = DsDimens.S3, end = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            Text(
                if (compact) h.head.ifEmpty { DsDiffModel.place(h) } else DsDiffModel.place(h) + if (h.head.isNotEmpty()) " " + h.head else "",
                style = DsGitDimens.DiffNum.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            // "+ Stage" (or "− Unstage"), then the discard icon (F103).
            for (a in actions.sortedBy { it == DiffAction.Discard }) {
                if (a == DiffAction.Discard) DsIconButton("rotate-ccw", "Discard this change…", { onHunk(a, h) }, row = !compact, enabled = !busy)
                else DsButton(a.label, { onHunk(a, h) }, small = true, variant = DsButtonVariant.Ghost, icon = a.icon, enabled = !busy)
            }
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    }
}

private fun lineBg(l: GitLine?) = when {
    l == null -> DsGitDimens.DiffNone
    l.added -> DsGitDimens.DiffAdd
    l.removed -> DsGitDimens.DiffDel
    else -> androidx.compose.ui.graphics.Color.Transparent
}

/** A line's text with its changed parts marked. */
internal fun diffText(l: GitLine): AnnotatedString {
    val (text, ranges) = DsDiffModel.expandTabs(l.t, l.w)
    if (ranges.isEmpty() || !l.changed) return AnnotatedString(text)
    val word = SpanStyle(background = if (l.added) DsGitDimens.DiffAddWord else DsGitDimens.DiffDelWord)
    return buildAnnotatedString { append(text); for (r in ranges) addStyle(word, r.first, r.last + 1) }
}

private fun sign(l: GitLine?) = when { l == null -> ""; l.added -> "+"; l.removed -> "−"; else -> "" }

private fun signStyle(l: GitLine?) = DsGitDimens.DiffText.copy(color = if (l?.added == true) DsGitDimens.DiffAddSign else DsGitDimens.DiffDelSign)

/** Context in --t2, a changed line in --t1 (the mockup's). */
private fun textStyle(l: GitLine?) = if (l?.changed == true) DsGitDimens.DiffText else DsGitDimens.DiffText.copy(color = DsColors.T2)

/** The numbers: a tap chooses the line (only a changed one); a chosen one has its bar and --bg3 numbers. */
private fun Modifier.gutter(picked: Boolean, onPick: (() -> Unit)?, words: String): Modifier =
    this.then(if (picked) Modifier.background(DsGitDimens.DiffPickGutter).drawBehind { drawRect(DsGitDimens.DiffPickBar, Offset.Zero, Size(DsGitDimens.DiffPickBarW.toPx(), size.height)) } else Modifier)
        .then(if (onPick != null) Modifier.clickable(interactionSource = null, indication = null, role = Role.Checkbox, onClick = onPick).semantics { selected = picked; contentDescription = words } else Modifier)

@Composable
private fun DiffLine(r: DiffLineRow, numW: Dp, textW: Dp, hs: ScrollState, picked: Boolean, onPick: (() -> Unit)?) {
    val l = r.line
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).background(lineBg(l))) {
        Row(Modifier.fillMaxHeight().gutter(picked, if (l.changed) onPick else null, "Line ${l.n ?: l.o}")) {
            Text(l.o?.takeIf { !l.added }?.toString().orEmpty(), style = DsGitDimens.DiffNum, textAlign = TextAlign.End, modifier = Modifier.width(numW).padding(end = DsGitDimens.DiffNumPad))
            Text(l.n?.takeIf { !l.removed }?.toString().orEmpty(), style = DsGitDimens.DiffNum, textAlign = TextAlign.End, modifier = Modifier.width(numW).padding(end = DsGitDimens.DiffNumPad))
        }
        Text(sign(l), style = signStyle(l), textAlign = TextAlign.Center, modifier = Modifier.width(DsGitDimens.DiffSignW))
        Box(Modifier.weight(1f).horizontalScroll(hs)) { Text(diffText(l), style = textStyle(l), softWrap = false, maxLines = 1, modifier = Modifier.width(textW)) }
    }
}

/** A line in a compact box: one number (the new one; none for a removed line), its sign, the text wrapped. */
@Composable
private fun DiffLineCompact(r: DiffLineRow, numW: Dp, picked: Boolean, onPick: (() -> Unit)?) {
    val l = r.line
    val lh = DsGitDimens.DiffLineHCompact
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).background(lineBg(l))) {
        Text(
            l.n?.takeIf { !l.removed }?.toString().orEmpty(), style = DsGitDimens.DiffNum.copy(lineHeight = lh), textAlign = TextAlign.End,
            modifier = Modifier.fillMaxHeight().gutter(picked, if (l.changed) onPick else null, "Line ${l.n ?: l.o}").width(numW).padding(end = DsGitDimens.DiffNumPad),
        )
        Text(sign(l), style = signStyle(l).copy(lineHeight = lh), textAlign = TextAlign.Center, modifier = Modifier.width(DsGitDimens.DiffSignW))
        Text(diffText(l), style = textStyle(l).copy(lineHeight = lh), modifier = Modifier.weight(1f).padding(end = DsDimens.S3))
    }
}

@Composable
private fun DiffSplit(r: DiffSplitRow, numW: Dp, textW: Dp, hs: ScrollState, sel: DiffSelection, onPick: ((DiffLineRef) -> Unit)?) {
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
        SplitHalf(r.leftLine, r.left?.let { DiffLineRef(r.hunk, it) }, old = true, numW, textW, hs, sel, onPick, Modifier.weight(1f))
        Box(Modifier.width(DsDimens.Hairline).fillMaxHeight().background(DsColors.Line))
        SplitHalf(r.rightLine, r.right?.let { DiffLineRef(r.hunk, it) }, old = false, numW, textW, hs, sel, onPick, Modifier.weight(1f))
    }
}

@Composable
private fun SplitHalf(l: GitLine?, ref: DiffLineRef?, old: Boolean, numW: Dp, textW: Dp, hs: ScrollState, sel: DiffSelection, onPick: ((DiffLineRef) -> Unit)?, modifier: Modifier) {
    val picked = ref != null && l?.changed == true && ref in sel
    Row(modifier.fillMaxHeight().background(lineBg(l))) {
        val num = if (old) l?.o else l?.n
        Text(
            num?.toString().orEmpty(), style = DsGitDimens.DiffNum, textAlign = TextAlign.End,
            modifier = Modifier.fillMaxHeight().gutter(picked, if (ref != null && l?.changed == true && onPick != null) ({ onPick(ref) }) else null, "Line ${num ?: ""}").width(numW).padding(end = DsGitDimens.DiffNumPad),
        )
        Box(Modifier.weight(1f).horizontalScroll(hs)) { Text(l?.let(::diffText) ?: AnnotatedString(""), style = textStyle(l), softWrap = false, maxLines = 1, modifier = Modifier.width(textW).padding(start = DsDimens.S1)) }
    }
}

/**
 * The diff's head on a wide box (G5, the mockup's gd-head): the file (name, then its folder, the old name of a
 * rename) and its +/−, then "1/3" with previous and next, Side by side or Unified (only when [canSplit]: the diff's
 * own box is 641 or more), Show the whole file, and [tools] (History, Blame, Stage file…). On the phone the Git
 * screen draws its own top bar instead.
 */
@Composable
fun DsDiffBar(
    diff: GitFileDiff,
    nav: DiffNav?,
    modifier: Modifier = Modifier,
    canSplit: Boolean = false,
    split: Boolean = false,
    onSplit: (Boolean) -> Unit = {},
    whole: Boolean = false,
    onWhole: ((Boolean) -> Unit)? = null,
    scope: CoroutineScope? = null,
    tools: @Composable RowScope.() -> Unit = {},
) {
    Column(modifier.fillMaxWidth().background(DsColors.Bg0)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsDimens.HField).padding(start = DsDimens.S4, end = DsDimens.S2, top = DsDimens.S1, bottom = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            // The name and its figures take what the tools leave, so the tools sit at the end.
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DiffFileName(diff, Modifier.weight(1f, fill = false))
                DiffFigures(diff.add, diff.del)
            }
            if (nav != null && nav.count > 0 && scope != null) DiffNavArrows(nav, scope)
            if (canSplit) DsSegmented(listOf("Side by side", "Unified"), if (split) 0 else 1, { onSplit(it == 0) })
            if (onWhole != null) DsIconButton("file-text", if (whole) "Show the changed parts" else "Show the whole file", { onWhole(!whole) }, on = whole)
            tools()
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    }
}

/** The file's name in --t1 500, then its folder in --t3, then "was x" for a rename. */
@Composable
fun DiffFileName(diff: GitFileDiff, modifier: Modifier = Modifier) {
    val name = diff.file.substringAfterLast('/')
    val dir = diff.file.substringBeforeLast('/', "")
    Text(
        buildAnnotatedString {
            pushStyle(SpanStyle(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium)); append(name); pop()
            pushStyle(SpanStyle(color = DsColors.T3, fontSize = DsType.Meta.fontSize))
            if (dir.isNotEmpty()) append("  $dir")
            if (!diff.from.isNullOrEmpty()) append("  was ${diff.from}")
            pop()
        },
        style = DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = modifier,
    )
}

/** "1/3" between previous and next; a screen reader hears "Change 1 of 3". */
@Composable
fun DiffNavArrows(nav: DiffNav, scope: CoroutineScope, row: Boolean = true) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        DsIconButton("chevron-up", "Previous change", { nav.go(scope, -1) }, row = row)
        Text(nav.short, style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2), modifier = Modifier.padding(horizontal = DsDimens.S05).semantics { contentDescription = nav.words })
        DsIconButton("chevron-down", "Next change", { nav.go(scope, 1) }, row = row)
    }
}

/** "+4 −1" in mono: the added in --ok, the removed in --bad; a zero is left out. */
@Composable
fun DiffFigures(add: Int, del: Int, modifier: Modifier = Modifier) {
    if (add == 0 && del == 0) return
    Text(
        buildAnnotatedString {
            if (add > 0) { pushStyle(SpanStyle(color = DsGitDimens.DiffAddSign)); append("+$add"); pop() }
            if (add > 0 && del > 0) append(" ")
            if (del > 0) { pushStyle(SpanStyle(color = DsGitDimens.DiffDelSign)); append("−$del"); pop() }
        },
        style = DsType.Meta.merge(DsType.Figures), maxLines = 1, softWrap = false, modifier = modifier,
    )
}
