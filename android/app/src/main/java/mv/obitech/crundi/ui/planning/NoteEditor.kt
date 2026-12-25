package mv.obitech.crundi.ui.planning

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import mv.obitech.crundi.api.model.NoteBlock
import mv.obitech.crundi.api.model.NotePage
import java.util.UUID

private val TEXT_TYPES = setOf("p", "h1", "h2", "h3", "todo", "bullet", "number", "quote")
/** The kinds that nest (the web's NESTY): paragraphs and list items. */
internal val NESTY_TYPES = setOf("p", "todo", "bullet", "number")
/** How deep a block can nest (the web's LEVEL_MAX). */
internal const val NOTE_LEVEL_MAX = 5

/** One block while editing. Text kinds keep their text as editing source ([NoteText]). */
data class EditBlock(
    val id: String,
    val type: String,
    val source: String = "",
    val checked: Boolean = false,
    val lang: String = "",
    val wrap: Boolean = false,
    val rows: List<List<String>> = emptyList(),
    val header: Boolean = false,
    /** How deep it nests, 0 to [NOTE_LEVEL_MAX]; only a kind of [NESTY_TYPES] keeps it. */
    val level: Int = 0,
    /** Its children (the blocks after it that sit deeper) folded away. */
    val folded: Boolean = false,
) {
    val isText get() = type in TEXT_TYPES
    val nests get() = type in NESTY_TYPES
    /** Its depth: 0 for what does not nest (the web's depth()). */
    val depth get() = if (nests) level.coerceIn(0, NOTE_LEVEL_MAX) else 0

    fun toBlock() = NoteBlock(
        id, type,
        text = when { isText -> NoteText.sourceToHtml(source); type == "code" -> source; else -> "" },
        checked = checked && type == "todo", lang = lang, wrap = wrap,
        rows = if (type == "table") rows.map { r -> r.map { NoteText.sourceToHtml(it) } } else emptyList(), header = header,
        level = depth, folded = folded && nests,
    )

    companion object {
        fun from(b: NoteBlock) = EditBlock(
            b.id, b.type,
            source = when { b.type in TEXT_TYPES -> NoteText.htmlToSource(b.text); else -> b.text },
            checked = b.checked, lang = b.lang, wrap = b.wrap,
            rows = b.rows.map { r -> r.map { NoteText.htmlToSource(it) } }, header = b.header,
            level = b.level.coerceIn(0, NOTE_LEVEL_MAX), folded = b.folded,
        )
        fun newId() = "b" + UUID.randomUUID().toString().replace("-", "").take(10)
    }
}

enum class SaveStatus(val label: String) { Loading("Loading…"), Editing("Editing…"), Saving("Saving…"), Saved("Saved"), Offline("Offline, kept here"), Failed("Not saved"), Trash("In the trash") }

/**
 * A page being edited: its title and blocks, which block has the caret,
 * and how saving is going. Plain Compose state, so a screenshot test can
 * build one from a page and the route can save it.
 */
@Stable
class NoteEditor(page: NotePage) {
    var id by mutableStateOf(page.id)
        private set
    var title by mutableStateOf(page.title)
    val blocks = mutableStateListOf<EditBlock>()
    var version by mutableIntStateOf(page.version)
    var updatedAt by mutableStateOf(page.updatedAt)
    var deleted by mutableStateOf(page.deleted)
    var status by mutableStateOf(if (page.deleted) SaveStatus.Trash else SaveStatus.Saved)
    var error by mutableStateOf<String?>(null)
    /** Bumped on every edit; [saved] is the value the server has. */
    var changes by mutableIntStateOf(0)
        private set
    var saved by mutableIntStateOf(0)
    var focused by mutableStateOf<String?>(null)
    var value by mutableStateOf(TextFieldValue())
    /** A sheet to open: "turn" (turn the focused block into) or "add" (add a block below it). */
    var menu by mutableStateOf<String?>(null)
    var linkAsk by mutableStateOf(false)
    /** Where the "/" of an open slash menu is in the caret's block; what follows it to the caret filters the menu. */
    var slashAt by mutableStateOf<Int?>(null)
    /** The blocks picked by a hold (their children go with them), in the order they were picked. */
    val selected = mutableStateListOf<String>()

    init { load(page) }

    val dirty get() = changes != saved

    fun load(page: NotePage) {
        id = page.id; title = page.title; version = page.version; updatedAt = page.updatedAt; deleted = page.deleted
        blocks.clear(); blocks.addAll(page.blocks.map(EditBlock::from))
        if (blocks.isEmpty()) blocks.add(EditBlock(EditBlock.newId(), "p"))
        status = if (page.deleted) SaveStatus.Trash else SaveStatus.Saved
        focused = null
        slashAt = null
        selected.retainAll(blocks.map { it.id }.toSet())
        saved = changes
    }

    /** These words are [page]'s now, as they were at [mark] (theirs was deleted for good): what was typed since stays unsaved. */
    fun moveTo(page: NotePage, mark: Int) {
        id = page.id; version = page.version; updatedAt = page.updatedAt; saved = mark; error = null
        status = if (dirty) SaveStatus.Editing else SaveStatus.Saved
    }

    fun touched() { if (!deleted) { changes++; if (status != SaveStatus.Saving) status = SaveStatus.Editing } }

    fun index(id: String) = blocks.indexOfFirst { it.id == id }
    fun block(id: String) = blocks.firstOrNull { it.id == id }

    // ─── nesting, as the web's (crundi-notes.js): a block's children are the blocks right after it that sit deeper ───

    /** The end (exclusive) of block i's children. */
    fun subEnd(i: Int): Int { val l = blocks[i].depth; var j = i + 1; while (j < blocks.size && blocks[j].depth > l) j++; return j }
    fun hasKids(i: Int) = i in blocks.indices && subEnd(i) > i + 1
    /** Which blocks are hidden, being under a folded block. */
    fun hidden(): BooleanArray {
        val out = BooleanArray(blocks.size)
        blocks.forEachIndexed { i, b -> if (b.folded && b.nests) for (j in i + 1 until subEnd(i)) out[j] = true }
        return out
    }
    private fun shownBefore(i: Int): Int { val h = hidden(); for (j in minOf(i, blocks.size) - 1 downTo 0) if (!h[j]) return j; return -1 }

    /** Can block [id] go one level in (at most one below the block shown above it, when that nests) or out. */
    fun canNest(id: String, out: Boolean): Boolean {
        val i = index(id); if (i < 0 || !blocks[i].nests) return false
        if (out) return blocks[i].depth > 0
        val p = shownBefore(i)
        val most = if (p >= 0 && blocks[p].nests) minOf(NOTE_LEVEL_MAX, blocks[p].depth + 1) else 0
        return blocks[i].depth < most
    }

    /** Indent or Outdent: the block and its children one level in (a folded block above opens to take it) or out. */
    fun nest(id: String, out: Boolean): Boolean {
        if (!canNest(id, out)) return false
        val i = index(id); val end = subEnd(i)
        if (!out) { val p = shownBefore(i); if (p >= 0 && blocks[p].folded) blocks[p] = blocks[p].copy(folded = false) }
        for (k in i until end) if (blocks[k].nests) blocks[k] = blocks[k].copy(level = (blocks[k].depth + if (out) -1 else 1).coerceIn(0, NOTE_LEVEL_MAX))
        touched()
        return true
    }

    /** Fold or open a block's children; the caret in what folds away comes back to it. */
    fun toggleFold(id: String) {
        val i = index(id); if (i < 0 || !blocks[i].nests) return
        val on = !blocks[i].folded
        if (on) { val f = focused?.let(::index) ?: -1; if (f in i + 1 until subEnd(i)) focus(id) }
        blocks[i] = blocks[i].copy(folded = on); touched()
    }

    /** Where a new block below block i goes (Enter, Add): the first child of a parent showing its children, after a folded one's children, else right after it, level with it. */
    fun belowSpot(i: Int): Pair<Int, Int> {
        val l = blocks[i].depth
        if (hasKids(i)) return if (blocks[i].folded) subEnd(i) to l else (i + 1) to minOf(NOTE_LEVEL_MAX, l + 1)
        return (i + 1) to l
    }

    /** The numbers ("1.", "2." …) of numbered items, 0 for the rest: each nesting level counts on its own (the web's listNumbers). */
    fun numbers(): IntArray {
        val n = IntArray(NOTE_LEVEL_MAX + 1)
        return IntArray(blocks.size) { i ->
            val b = blocks[i]; val l = b.depth
            if (b.type !in setOf("bullet", "number", "todo")) { for (e in l..NOTE_LEVEL_MAX) n[e] = 0; 0 }
            else {
                for (d in l + 1..NOTE_LEVEL_MAX) n[d] = 0
                if (b.type == "number") { n[l]++; n[l] } else { n[l] = 0; 0 }
            }
        }
    }

    fun set(b: EditBlock) { val i = index(b.id); if (i >= 0 && blocks[i] != b) { blocks[i] = b; touched() } }

    fun focus(id: String?, cursor: Int? = null) {
        focused = id
        slashAt = null
        val b = id?.let { block(it) } ?: return
        value = TextFieldValue(b.source, TextRange(cursor ?: b.source.length))
    }

    fun rename(t: String) { if (t != title) { title = t; touched() } }

    /** The caret's block took new text: Enter splits it, markdown at the start turns its kind, "/" opens the block menu. */
    fun edit(id: String, v: TextFieldValue) {
        val b = block(id) ?: return
        val old = b.source
        val t = v.text
        // Enter: a newline typed at the caret.
        if (t.length == old.length + 1 && v.selection.collapsed && v.selection.start > 0 && t[v.selection.start - 1] == '\n') {
            val at = v.selection.start
            // Enter in an open slash menu takes its first kind (the web's Enter on the menu).
            val q = slashQuery
            if (q != null) {
                val first = slashMatches(q).firstOrNull()
                if (first != null) { value = TextFieldValue(old, TextRange(at - 1)); chooseSlash(first.type); return }
                slashAt = null
            }
            val before = t.substring(0, at - 1)
            val after = t.substring(at)
            // An empty nested block steps out one level (its children with it).
            if (before.isBlank() && after.isEmpty() && b.depth > 0) { value = TextFieldValue(old, TextRange(old.length)); nest(id, true); return }
            if (before.isEmpty() && after.isEmpty() && b.type in setOf("bullet", "number", "todo", "quote")) {
                set(b.copy(type = "p", source = "")); value = TextFieldValue(""); return
            }
            set(b.copy(source = before))
            val kind = if (b.type in setOf("bullet", "number", "todo")) b.type else "p"
            // A list goes on at the same level; under a parent, first among its children; after a folded block, past its children.
            val (spot, level) = belowSpot(index(id))
            val nb = EditBlock(EditBlock.newId(), kind, after, level = level)
            blocks.add(spot, nb); touched()
            focus(nb.id, 0)
            return
        }
        if (b.type == "p" && t.length > old.length) {
            val shortcut = listOf("### " to "h3", "## " to "h2", "# " to "h1", "- " to "bullet", "* " to "bullet", "1. " to "number", "1) " to "number", "[] " to "todo", "[ ] " to "todo", "[x] " to "todo", "> " to "quote")
                .firstOrNull { t.startsWith(it.first) && !old.startsWith(it.first) }
            if (shortcut != null) {
                val rest = t.removePrefix(shortcut.first)
                set(b.copy(type = shortcut.second, source = rest, checked = shortcut.first == "[x] ")); value = TextFieldValue(rest, TextRange(0)); return
            }
            if (t == "---") { set(b.copy(type = "divider", source = "")); val nb = EditBlock(EditBlock.newId(), "p"); blocks.add(index(id) + 1, nb); touched(); focus(nb.id); return }
            if (t.startsWith("```") && t.endsWith(" ") && !t.trim().contains(' ')) { set(b.copy(type = "code", source = "", lang = t.trim().removePrefix("```"))); focused = null; return }
        }
        value = v
        set(b.copy(source = t))
        followSlash(v, old)
    }

    /** What is typed after the "/" of the open slash menu, or null when it is not open. */
    val slashQuery: String?
        get() {
            val at = slashAt ?: return null
            val t = value.text; val c = value.selection.start
            return if (at < t.length && t[at] == '/' && c > at) t.substring(at + 1, c) else null
        }

    // "/" typed at the start of a block or after a space opens the slash menu (the web's slashFollow); it closes
    // when the "/" goes, the caret leaves what follows it, or a new line is typed into the words after it.
    private fun followSlash(v: TextFieldValue, old: String) {
        val t = v.text; val c = v.selection.start
        if (slashAt == null) {
            if (v.selection.collapsed && t.length == old.length + 1 && c > 0 && t[c - 1] == '/' && (c == 1 || t[c - 2].isWhitespace())) slashAt = c - 1
            return
        }
        val q = slashQuery
        if (q == null || '\n' in q) slashAt = null
    }

    /**
     * A kind chosen in the slash menu: the "/query" typed goes, then the block turns into it, or, with words left in
     * it, a block of that kind is added below (the web's choose).
     */
    fun chooseSlash(type: String) {
        val id = focused ?: return
        val b = block(id) ?: return
        val at = slashAt; val q = slashQuery
        slashAt = null
        var src = value.text
        if (at != null && q != null) src = src.removeRange(at, at + 1 + q.length)
        set(b.copy(source = src)); value = TextFieldValue(src, TextRange((at ?: src.length).coerceAtMost(src.length)))
        if (src.isNotBlank() && b.isText) addBelow(id, type) else turnInto(id, type)
    }

    /** Backspace at the very start: a list item becomes text; text merges into the block above. */
    fun backspaceAtStart(id: String): Boolean {
        val i = index(id); if (i < 0) return false
        val b = blocks[i]
        // At the start of a nested paragraph: one level out first.
        if (b.type == "p" && b.depth > 0) return nest(id, true)
        if (b.type != "p") { set(b.copy(type = "p")); return true }
        if (i == 0) return false
        val prev = blocks[i - 1]
        if (!prev.isText) { blocks.removeAt(i - 1); touched(); return true }
        val at = prev.source.length
        blocks[i - 1] = prev.copy(source = prev.source + b.source)
        blocks.removeAt(index(id)); touched()
        focus(prev.id, at)
        return true
    }

    fun turnInto(id: String, type: String) {
        val b = block(id) ?: return
        val src = if (b.source == "/") "" else b.source
        val nb = when (type) {
            "table" -> b.copy(type = type, source = "", rows = if (b.rows.isEmpty()) List(3) { List(3) { "" } } else b.rows)
            "code" -> b.copy(type = type, source = NoteText.plain(NoteText.sourceToHtml(src)))
            "divider" -> b.copy(type = type, source = "")
            else -> b.copy(type = type, source = if (b.type == "code") src else src)
        }.let { if (it.type in NESTY_TYPES) it else it.copy(level = 0, folded = false) }
        set(nb)
        if (nb.isText) focus(id) else focused = null
    }

    fun addBelow(id: String?, type: String) {
        val i = id?.let { index(it) } ?: -1
        val (at, level) = if (i >= 0) belowSpot(i) else blocks.size to 0
        val nb = EditBlock(EditBlock.newId(), type, rows = if (type == "table") List(3) { List(3) { "" } } else emptyList(), level = if (type in NESTY_TYPES) level else 0)
        blocks.add(at.coerceIn(0, blocks.size), nb); touched()
        if (type == "divider") { val p = EditBlock(EditBlock.newId(), "p"); blocks.add(at + 1, p); focus(p.id) }
        else if (nb.isText) focus(nb.id) else focused = null
    }

    /**
     * One place up or down, with its children (the web's moveSpot): up, past
     * the block before with its children when it is level with it (otherwise
     * just past it); down, past the next block with its children when it is
     * level with it or folded (otherwise in under it, first).
     */
    fun move(id: String, by: Int) {
        val lo = index(id); if (lo < 0) return
        moveRange(lo, subEnd(lo), by)
    }

    /** Blocks [lo] to [end] (exclusive) one place up or down, as [move] moves one block with its children. */
    fun moveRange(lo: Int, end: Int, by: Int) {
        if (lo !in blocks.indices || end <= lo || end > blocks.size) return
        val l = blocks[lo].depth; val len = end - lo
        val to = if (by < 0) {
            if (lo == 0) return
            var j = lo - 1; while (j >= 0 && blocks[j].depth > l) j--
            if (j >= 0 && blocks[j].depth == l) j else lo - 1
        } else {
            if (end >= blocks.size) return
            (if (blocks[end].depth == l || (blocks[end].folded && hasKids(end))) subEnd(end) else end + 1) - len
        }
        val unit = blocks.subList(lo, end).toList()
        repeat(len) { blocks.removeAt(lo) }
        blocks.addAll(to.coerceIn(0, blocks.size), unit)
        // Its first block no deeper than the block shown above allows (one below it; level with a folded one).
        settle(to, len)
        touched()
    }

    private fun settle(s: Int, len: Int) {
        if (s >= blocks.size || len == 0) return
        val j = shownBefore(s)
        var limit = 0
        if (j >= 0 && blocks[j].nests) {
            if (j + 1 < s) limit = blocks[j].depth
            else { if (blocks[j].folded) blocks[j] = blocks[j].copy(folded = false); limit = minOf(NOTE_LEVEL_MAX, blocks[j].depth + 1) }
        }
        val d = blocks[s].depth - limit
        if (d <= 0) return
        for (k in s until minOf(s + len, blocks.size)) if (blocks[k].nests) blocks[k] = blocks[k].copy(level = maxOf(0, blocks[k].depth - d))
    }

    /** A copy of it and its children, right after them. */
    fun duplicate(id: String) {
        val i = index(id); if (i < 0) return
        val end = subEnd(i)
        blocks.addAll(end, blocks.subList(i, end).map { it.copy(id = EditBlock.newId()) }); touched()
    }

    /** It and its children go. */
    fun delete(id: String) {
        val i = index(id); if (i < 0) return
        repeat(subEnd(i) - i) { blocks.removeAt(i) }
        if (blocks.isEmpty()) blocks.add(EditBlock(EditBlock.newId(), "p"))
        touched()
        focused = null
    }

    /** Wrap the selection of the caret's block in a mark (`**`, `*`, `__`, `~~`, `` ` ``). */
    fun format(open: String, close: String = open) {
        val id = focused ?: return
        val v = value
        val s = v.selection.min; val e = v.selection.max
        val t = v.text.substring(0, s) + open + v.text.substring(s, e) + close + v.text.substring(e)
        val nv = TextFieldValue(t, if (s == e) TextRange(s + open.length) else TextRange(s, e + open.length + close.length))
        value = nv
        block(id)?.let { set(it.copy(source = t)) }
    }

    fun link(url: String) {
        val v = value
        if (v.selection.collapsed) format("[", "]($url)") else format("[", "]($url)")
    }

    fun toBlocks(): List<NoteBlock> = blocks.map { it.toBlock() }

    /** A block and its children as Markdown (the block menu's Copy as Markdown and Send to a chat). */
    fun markdownOf(id: String): String { val i = index(id); return if (i < 0) "" else noteMarkdown(blocks.subList(i, subEnd(i)).map { it.toBlock() }) }
    /** The whole page as Markdown, its title as the first heading. */
    fun pageMarkdown(): String {
        val body = noteMarkdown(toBlocks())
        return if (title.isBlank()) body else "# " + title.trim() + if (body.isEmpty()) "" else "\n\n" + body
    }

    // ─── a selection by hold (the web's block selection): the picked blocks and their children ───

    val selecting get() = selected.isNotEmpty()

    /** Hold or, while selecting, touch: pick a block, or let it go. The caret leaves the page meanwhile. */
    fun toggleSelect(id: String) {
        if (block(id) == null) return
        if (id in selected) selected.remove(id) else selected.add(id)
        focused = null; slashAt = null; menu = null
    }
    fun selectAll() { selected.clear(); selected.addAll(blocks.map { it.id }); focused = null }
    fun clearSelection() = selected.clear()

    /** Which blocks are in the selection: those picked and their children. */
    fun inSelection(): BooleanArray {
        val out = BooleanArray(blocks.size)
        blocks.forEachIndexed { i, b -> if (b.id in selected) for (j in i until subEnd(i)) out[j] = true }
        return out
    }
    fun selectedCount() = inSelection().count { it }
    fun selectedMarkdown(): String { val s = inSelection(); return noteMarkdown(blocks.filterIndexed { i, _ -> s[i] }.map { it.toBlock() }) }

    /** The selection's place when it is one run of blocks (it can move), else null. */
    fun selectedRun(): IntRange? {
        val s = inSelection(); val lo = s.indexOfFirst { it }; val hi = s.indexOfLast { it }
        if (lo < 0 || (lo..hi).any { !s[it] }) return null
        return lo..hi
    }
    fun moveSelected(by: Int) { val r = selectedRun() ?: return; moveRange(r.first, r.last + 1, by) }
    fun canMoveSelected(by: Int): Boolean {
        val r = selectedRun() ?: return false
        return if (by < 0) r.first > 0 else r.last + 1 < blocks.size
    }

    /** The selection goes, children and all. */
    fun deleteSelected() {
        val s = inSelection()
        if (s.none { it }) return
        for (i in blocks.indices.reversed()) if (s[i]) blocks.removeAt(i)
        if (blocks.isEmpty()) blocks.add(EditBlock(EditBlock.newId(), "p"))
        selected.clear(); focused = null
        touched()
    }

    /** Where a block's text is drawn: its layout and place, and whether it shows the source as is (or rendered, marks hidden). */
    class DropSpot(var layout: TextLayoutResult? = null, var coords: LayoutCoordinates? = null, var raw: Boolean = true)
    /** Each block's area in the window and its text's [DropSpot], for something dropped from another pane. */
    val boxes = HashMap<String, Rect>()
    val spots = HashMap<String, DropSpot>()
    fun spot(id: String) = spots.getOrPut(id) { DropSpot() }
    fun blockAt(at: Offset): EditBlock? = blocks.firstOrNull { boxes[it.id]?.contains(at) == true }

    /**
     * Something dropped from another pane (a path, a task's reference) at
     * [at], as the web's drop on a notes page: into the text under the finger
     * at that point, padded with spaces like typed words (a code block takes
     * it as it is). Over a divider, a table or below the blocks it becomes a
     * paragraph of its own.
     */
    fun dropText(at: Offset, text: String) {
        if (deleted || text.isEmpty()) return
        val b = blockAt(at)
        if (b == null || !(b.isText || b.type == "code")) {
            val i = b?.let { index(it.id) + 1 } ?: blocks.size
            val nb = EditBlock(EditBlock.newId(), "p", source = "$text ")
            blocks.add(i.coerceIn(0, blocks.size), nb); touched(); focus(nb.id)
            return
        }
        val src = if (focused == b.id) value.text else b.source
        var pos = src.length
        val sp = spots[b.id]; val lay = sp?.layout; val c = sp?.coords
        if (lay != null && c != null && c.isAttached) {
            val o = lay.getOffsetForPosition(c.windowToLocal(at))
            pos = if (sp.raw) o.coerceIn(0, src.length) else sourceOffset(src, lay.layoutInput.text.text, o)
        }
        val ins = if (b.type == "code") text else (if (pos > 0 && !src[pos - 1].isWhitespace()) " " else "") + text + " "
        set(b.copy(source = src.substring(0, pos) + ins + src.substring(pos)))
        if (b.isText) focus(b.id, pos + ins.length)
    }

    // A point in rendered text (bold and link marks hidden) back to the same
    // point in its source: walk both, skipping source characters not shown.
    private fun sourceOffset(src: String, shown: String, o: Int): Int {
        if (o >= shown.length) return src.length
        var j = 0
        for (i in 0 until o) {
            while (j < src.length && src[j] != shown[i]) j++
            if (j < src.length) j++
        }
        return j.coerceIn(0, src.length)
    }
}

