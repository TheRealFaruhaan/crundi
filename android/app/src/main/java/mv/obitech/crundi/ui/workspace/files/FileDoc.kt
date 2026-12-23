package mv.obitech.crundi.ui.workspace.files

import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue

/** What a file's place shows. */
sealed interface DocBody {
    data object Loading : DocBody
    /** It did not come: [title] and [why], with Try again. */
    data class Failed(val title: String, val why: String) : DocBody
    /** It came, but it cannot be drawn here (F11): [why], with Download. */
    data class NotShown(val why: String) : DocBody
    data object Text : DocBody
    class Picture(val picture: FilePicture) : DocBody
    class Pdf(val pages: PdfPages) : DocBody
}

/** An open file: its text as it is being changed, and what is known of the one on disk. */
@Stable
class FileDoc(path: String, var size: Long = -1) {
    var path by mutableStateOf(path)
    /** The path it was asked for by: a chat's may be a short one that the server made whole. */
    val asked = path
    val name get() = baseName(path)
    var body by mutableStateOf<DocBody>(DocBody.Loading)
    /** A picture of text (an SVG) opened as its source. */
    var asSource by mutableStateOf(false)
    /** The text can be typed in: a finger opens a file to read it, Edit makes it a field. */
    var editing by mutableStateOf(false)
    /** Typing starts at once: the field takes the focus when it is there. */
    var wantsFocus by mutableStateOf(false)
    private var shown by mutableStateOf(TextFieldValue())
    /** The text as it is typed, its lines ending in \n. */
    var text: TextFieldValue
        get() = shown
        set(v) {
            ends.each?.let { if (v.text != shown.text) ends = if (v.text == saved) savedEnds else ends.over(shown.text, v.text) }
            shown = v
        }
    /** The text as it was read or last saved, lines ending in \n; [disk] is the same as the server sent it, and [rev] its name for it. */
    var saved by mutableStateOf("")
        private set
    var disk = ""
        private set
    var rev = ""
    /** How the lines end in the file, and how they did in [saved]. */
    private var ends = LineEnds()
    private var savedEnds = ends
    var notUtf8 by mutableStateOf(false)
    /** Outside the project: read and download only. */
    var outside by mutableStateOf(false)
    val dirty by derivedStateOf { body == DocBody.Text && text.text != saved }
    val editable get() = !outside && !notUtf8

    var saving by mutableStateOf(false)
    /** The save on its way, for who waits for it. */
    internal var work: kotlinx.coroutines.Deferred<String?>? = null
    var failed by mutableStateOf<String?>(null)
    var gone by mutableStateOf(false)
    /** The file on disk is another than the one read, and this text has changes of its own. */
    var changed by mutableStateOf(false)
    /** Git has it as changed: "Open in Git" is worth offering. */
    var inGit by mutableStateOf(false)
    /** The line to show once it is there (a chat's "a.js:12"); 0 for none. */
    var line by mutableIntStateOf(0)
    var find by mutableStateOf<FindState?>(null)
    internal var seq = 0

    val scroll = ScrollState(0)
    val across = ScrollState(0)
    val zoom = ZoomState()

    /** The text that came, put in place. */
    fun take(content: String, rev: String = "") {
        notUtf8 = '\ufffd' in content
        disk = content; this.rev = rev
        ends = LineEnds.of(content); savedEnds = ends
        val t = if ('\r' in content) content.replace("\r\n", "\n").replace('\r', '\n') else content
        saved = t
        shown = TextFieldValue(t, TextRange(0))
        find = find?.over(t)
        body = DocBody.Text
    }

    /** The text as it goes to the disk: the file's own line ends put back. */
    fun written() = Written(text.text, ends.put(text.text), ends)

    /** [w] is on the disk now, as [rev]. */
    fun wrote(w: Written, rev: String) { saved = w.text; disk = w.content; savedEnds = w.ends; this.rev = rev; size = w.content.toByteArray().size.toLong(); gone = false; changed = false }

    class Written(val text: String, val content: String, internal val ends: LineEnds)
}

/** How a text's lines end: the way most of them do, and, only where they differ, each line's own. */
class LineEnds(val most: String = "\n", val each: List<String>? = null) {
    /** [text], its lines ending in \n, with these ends. */
    fun put(text: String): String {
        if (each == null) return if (most == "\n") text else text.replace("\n", most)
        val out = StringBuilder(text.length + each.size)
        var i = 0; var line = 0
        while (true) {
            val n = text.indexOf('\n', i)
            if (n < 0) return out.append(text, i, text.length).toString()
            out.append(text, i, n).append(each.getOrElse(line++) { most })
            i = n + 1
        }
    }

    /** The ends after a change of [was] to [now]: a line that was not touched keeps its own, a new one has the usual. */
    fun over(was: String, now: String): LineEnds {
        val e = each ?: return this
        val a = was.commonPrefixWith(now).length
        var b = 0
        while (b < minOf(was.length, now.length) - a && was[was.length - 1 - b] == now[now.length - 1 - b]) b++
        val before = (0 until a).count { was[it] == '\n' }
        val after = (was.length - b until was.length).count { was[it] == '\n' }
        val fresh = (a until now.length - b).count { now[it] == '\n' }
        if (fresh == e.size - before - after) return this
        return LineEnds(most, e.subList(0, before) + List(fresh) { most } + e.subList(e.size - after, e.size))
    }

    companion object {
        fun of(s: String): LineEnds {
            if ('\r' !in s) return LineEnds()
            val all = Regex("\r\n?|\n").findAll(s).map { it.value }.toList()
            val many = all.groupingBy { it }.eachCount()
            val most = many.maxByOrNull { it.value }?.key ?: "\n"
            return LineEnds(most, all.takeIf { many.size > 1 })
        }
    }
}

/** A place where the text has what is looked for. */
data class FindHit(val from: Int, val to: Int)

/**
 * The find bar's state: [at] is the match on show, -1 for none; [put] takes a match's place. The same three ways to look
 * as the web's: [sameCase], [word] (a match is a word of its own) and [regex], whose [put] may name its groups ($1, $&).
 * [bad]: it is no regular expression.
 */
data class FindState(
    val q: String = "", val hits: List<FindHit> = emptyList(), val at: Int = -1, val put: String = "",
    val sameCase: Boolean = false, val word: Boolean = false, val regex: Boolean = false, val bad: Boolean = false,
) {
    val words get() = when { q.isEmpty() -> ""; bad -> "Not valid"; hits.isEmpty() -> "None"; else -> "${at + 1} of ${hits.size}" + if (hits.size >= MOST) "+" else "" }

    /** The same looked for in [text], the match at or after [from]. */
    fun over(text: String, from: Int = hits.getOrNull(at)?.from ?: 0): FindState {
        val found = matches(text)
        return copy(hits = found.orEmpty(), bad = found == null, at = if (found.isNullOrEmpty()) -1 else found.indexOfFirst { it.from >= from }.coerceAtLeast(0))
    }
    fun step(by: Int): FindState = if (hits.isEmpty()) this else copy(at = (at + by).mod(hits.size))

    private fun pattern() = Regex(q, setOfNotNull(RegexOption.MULTILINE, RegexOption.UNIX_LINES, RegexOption.IGNORE_CASE.takeIf { !sameCase }))

    /** Where it is in [text], one after another and at most [most] of them; null when it cannot be looked for. */
    fun matches(text: String, most: Int = MOST): List<FindHit>? {
        if (q.isEmpty()) return emptyList()
        val out = ArrayList<FindHit>()
        if (!regex) {
            var i = text.indexOf(q, 0, ignoreCase = !sameCase)
            while (i >= 0 && out.size < most) {
                val ok = !word || alone(text, i, i + q.length)
                if (ok) out.add(FindHit(i, i + q.length))
                i = text.indexOf(q, if (ok) i + q.length else i + 1, ignoreCase = !sameCase)
            }
            return out
        }
        return try {
            for (m in pattern().findAll(text)) {
                if (out.size >= most) break
                val h = FindHit(m.range.first, m.range.last + 1)
                // One of no length is a place ("^"), but not the one where the match before it ended.
                if (h.from == h.to) { if (out.lastOrNull()?.to == h.from) continue } else if (word && !alone(text, h.from, h.to)) continue
                out.add(h)
            }
            out
        } catch (_: IllegalArgumentException) { null } catch (_: StackOverflowError) { null }
    }

    /** What takes the place of [h]. */
    fun putFor(text: String, h: FindHit): String {
        if (!regex) return put
        val g = pattern().matchAt(text, h.from)?.groupValues ?: return put
        return Regex("\\$([$&]|\\d+)").replace(put) { m ->
            val w = m.groupValues[1]
            when (w) {
                "$" -> "$"; "&" -> g[0]
                // "$12" is the twelfth group, or the first one and a 2 where there are fewer.
                else -> (w.length downTo 1).firstNotNullOfOrNull { n -> w.take(n).toIntOrNull()?.takeIf { it in 1 until g.size }?.let { g[it] + w.drop(n) } } ?: m.value
            }
        }
    }

    companion object {
        const val MOST = 2000
        private fun isWord(c: Char?) = c != null && (c.isLetterOrDigit() || c == '_')
        private fun alone(t: String, from: Int, to: Int) =
            !(isWord(t.getOrNull(from - 1)) && isWord(t.getOrNull(from))) && !(isWord(t.getOrNull(to - 1)) && isWord(t.getOrNull(to)))
    }
}
