package mv.obitech.crundi.ui.inbox

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import mv.obitech.crundi.api.InboxItem
import mv.obitech.crundi.ui.chats.ChatDays

/**
 * What Copy puts on the clipboard for a message: Markdown as plain text, line for line in reading order. Gone: heading
 * marks, emphasis, quote marks, code marks and fences, rules, a table's line of dashes. Kept: the words, each line where
 * it was, a list's indent and numbers ("•" for every bullet), code as it stands, a table's row as "a | b". A link is its
 * text, then its address in brackets (once when they are the same).
 *
 * The web's CrundiInbox.plain and whole (app/vendor/crundi-inbox.js), step for step: both are held to
 * scripts/fixtures/plain-text.json (a copy in the test resources).
 */
object InboxText {
    private fun word(c: Char?) = c != null && c.isLetterOrDigit()
    private fun space(c: Char?) = c == null || c.isWhitespace()
    private fun String.at(i: Int): Char? = getOrNull(i)
    private fun String.has(i: Int, tok: String) = regionMatches(i, tok, 0, tok.length)

    /** The end of the code span that starts at [i] (its closing marks included), or -1. */
    private fun codeEnd(s: String, i: Int): Int {
        var n = 0
        while (s.at(i + n) == '`') n++
        var j = i + n
        while (j < s.length) {
            if (s[j] != '`') { j++; continue }
            var k = 0
            while (s.at(j + k) == '`') k++
            if (k == n) return j + k
            j += k
        }
        return -1
    }

    /** Where the emphasis [tok] opened before [from] closes, or -1. Marks inside a code span do not count. */
    private fun closeAt(s: String, tok: String, from: Int): Int {
        var j = from
        while (j < s.length) {
            if (s[j] == '\\') { j += 2; continue }
            if (s[j] == '`') { val e = codeEnd(s, j); if (e > 0) { j = e; continue } }
            if (!s.has(j, tok)) { j++; continue }
            if (tok.length == 1 && s.at(j + 1) == tok[0]) { j += 2; continue }      // a pair: a bold inside
            if (j == from || space(s.at(j - 1))) { j++; continue }
            if (tok.length == 1) { if (word(s.at(j + 1))) { j++; continue } }
            else if (tok == "**" && s.at(j + 2) == '*' && s.at(from) == '*') j++     // ***both***
            return j
        }
        return -1
    }

    private class Link(val text: String, val url: String, val end: Int)
    private val LINK_END = Regex("^\\s*(?:\"[^\"]*\"|'[^']*')?\\s*\\)")

    /** [text](address "title") at [i], or null. */
    private fun linkAt(s: String, i: Int): Link? {
        var depth = 0
        var j = i
        while (j < s.length) {
            if (s[j] == '\\') { j += 2; continue }
            if (s[j] == '`') { val e = codeEnd(s, j); if (e > 0) { j = e; continue } }
            if (s[j] == '[') depth++ else if (s[j] == ']' && --depth == 0) break
            j++
        }
        if (j >= s.length || s.at(j + 1) != '(') return null
        val text = s.substring(i + 1, j)
        var k = j + 2
        val url: String
        while (s.at(k) == ' ') k++
        if (s.at(k) == '<') {
            val g = s.indexOf('>', k)
            if (g < 0) return null
            url = s.substring(k + 1, g); k = g + 1
        } else {
            val from = k
            var open = 0
            while (k < s.length && !s[k].isWhitespace()) {
                if (s[k] == '(') open++ else if (s[k] == ')' && open-- == 0) break
                k++
            }
            url = s.substring(from, k)
        }
        val m = LINK_END.find(s.substring(k)) ?: return null
        return if (url.isEmpty()) null else Link(text, url, k + m.value.length)
    }

    private val SPACED_CODE = Regex("^ .*[^ ].* $")
    private val ANGLE = Regex("^<((?:https?://|mailto:)[^\\s<>]+|[^\\s<>@]+@[^\\s<>@]+)>")
    private val ADDRESS = Regex("^https?://[^\\s<`]+")
    private val NAME = Regex("^\\w+$")

    /** The marks inside a line (or a paragraph's lines) taken away. */
    private fun inline(s: String): String {
        val out = StringBuilder()
        var i = 0
        while (i < s.length) {
            val c = s[i]
            val prev = s.at(i - 1)
            if (c == '\\' && s.at(i + 1).let { it != null && it in "*_`[]#~|" }) { out.append(s[i + 1]); i += 2; continue }
            if (c == '`') {
                val e = codeEnd(s, i)
                if (e > 0) {
                    var n = 0
                    while (s.at(i + n) == '`') n++
                    val code = s.substring(i + n, e - n)
                    out.append(if (SPACED_CODE.matches(code)) code.substring(1, code.length - 1) else code)
                    i = e; continue
                }
            }
            val at = if (c == '!' && s.at(i + 1) == '[') i + 1 else if (c == '[') i else -1
            val l = if (at >= 0) linkAt(s, at) else null
            if (l != null) {
                val t = inline(l.text).trim()
                out.append(if (t.isEmpty() || t == l.url || "mailto:$t" == l.url) t.ifEmpty { l.url } else "$t (${l.url})")
                i = l.end; continue
            }
            if (c == '<') { val m = ANGLE.find(s.substring(i)); if (m != null) { out.append(m.groupValues[1].removePrefix("mailto:")); i += m.value.length; continue } }
            // An address in the text is not looked into: its _ and * are its own. Marks at its very end are the text's.
            if (c == 'h' && !word(prev)) { val m = ADDRESS.find(s.substring(i)); if (m != null) { val u = m.value.trimEnd('*', '_', '~'); out.append(u); i += u.length; continue } }
            val tok = if (s.has(i, "**")) "**" else if (s.has(i, "__")) "__" else if (s.has(i, "~~")) "~~" else null
            if (tok != null) {
                val e = if (space(s.at(i + 2)) || (tok == "__" && word(prev))) -1 else closeAt(s, tok, i + 2)
                // __init__ is a name, not a bold word.
                if (e > 0 && !(tok == "__" && (word(s.at(e + 2)) || NAME.matches(s.substring(i + 2, e))))) { out.append(inline(s.substring(i + 2, e))); i = e + 2; continue }
                out.append(tok); i += 2; continue
            }
            if ((c == '*' || c == '_') && !word(prev) && !space(s.at(i + 1))) {
                val e = closeAt(s, c.toString(), i + 1)
                if (e > 0) { out.append(inline(s.substring(i + 1, e))); i = e + 1; continue }
            }
            out.append(c); i++
        }
        return out.toString()
    }

    /** A table's row: its cells, "a | b". */
    private fun cells(line: String): String {
        val s = line.trim().removePrefix("|")
        val out = ArrayList<String>()
        var cur = StringBuilder()
        var i = 0
        while (i < s.length) {
            if (s[i] == '\\' && s.at(i + 1) == '|') { cur.append("\\|"); i++ }
            else if (s[i] == '|') { out += cur.toString(); cur = StringBuilder() }
            else cur.append(s[i])
            i++
        }
        if (cur.isNotBlank()) out += cur.toString()
        return out.joinToString(" | ") { inline(it.trim()).replace("\\|", "|") }
    }

    private val DASHES = Regex("^\\s*\\|?\\s*:?-+:?\\s*(\\|\\s*:?-+:?\\s*)*\\|?\\s*$")
    private val QUOTE = Regex("^ {0,3}> ?(.*)$")
    private val FENCE = Regex("^\\s*(`{3,}|~{3,})([^`]*)$")
    private val FENCE_END = Regex("^\\s*(`{3,}|~{3,})\\s*$")
    private val UNDERLINE = Regex("^ {0,3}(=+|-+)$")
    private val RULE = Regex("^ {0,3}([-*_])( *\\1){2,}$")
    private val HEADING = Regex("^ {0,3}#{1,6}\\s+(.*)$")
    private val HEADING_END = Regex("\\s+#+$")
    private val LIST = Regex("^(\\s*)([-*+]|\\d{1,9}[.)])\\s+(.*)$")

    /** The words of [markdown] as plain text. */
    fun plain(markdown: String): String {
        val lines = markdown.replace("\r\n", "\n").replace('\r', '\n').split('\n')
        val out = ArrayList<String>()
        val para = ArrayList<String>()
        var mark: String? = null
        var markQuoted = false
        fun flush() { if (para.isNotEmpty()) { out += inline(para.joinToString("\n")).split('\n'); para.clear() } }
        fun gap() { flush(); if (out.isNotEmpty() && out.last().isNotEmpty()) out += "" }
        fun bare(line: String, quoted: Boolean) = if (quoted) QUOTE.find(line)?.groupValues?.get(1) ?: line else line
        var i = -1
        while (++i < lines.size) {
            var line = lines[i]
            var quoted = false
            while (mark == null || markQuoted) { line = QUOTE.find(line)?.groupValues?.get(1) ?: break; quoted = true }
            val open = mark
            if (open != null) {
                val end = FENCE_END.find(line)?.groupValues?.get(1)
                if (end != null && end[0] == open[0] && end.length >= open.length) mark = null else out += line
                continue
            }
            val fence = FENCE.find(line)
            if (fence != null) { flush(); mark = fence.groupValues[1]; markQuoted = quoted; continue }
            line = line.trimEnd()
            if (line.isEmpty()) { gap(); continue }
            if (para.isNotEmpty() && UNDERLINE.matches(line)) { flush(); continue }        // the line under a heading
            if (RULE.matches(line)) { gap(); continue }
            val head = HEADING.find(line)
            if (head != null) { flush(); out += inline(head.groupValues[1].replace(HEADING_END, "")); continue }
            if ('|' in line && lines.getOrNull(i + 1)?.let { bare(it, quoted) }.let { it != null && '|' in it && DASHES.matches(it) }) {
                flush(); out += cells(line); i++
                while (i + 1 < lines.size && '|' in lines[i + 1]) { i++; out += cells(bare(lines[i], quoted)) }
                continue
            }
            val item = LIST.find(line)
            if (item != null) {
                val (indent, m, rest) = item.destructured
                flush(); out += indent + (if (m[0].isDigit()) m else "•") + " " + inline(rest)
                continue
            }
            para += line.removeSuffix("\\")
        }
        flush()
        return out.dropWhile { it.isBlank() }.dropLastWhile { it.isBlank() }.joinToString("\n")
    }

    /**
     * A whole message: the server keeps its first line apart, as its title. One too long for a title is cut there,
     * ending in "…", and the text has it whole.
     */
    fun whole(title: String, text: String): String = plain(if (cut(title, text)) text else title + "\n" + text)

    private fun cut(title: String, text: String): Boolean =
        title.endsWith('…') && text.replace(Regex("\\s+"), " ").indexOf(title.dropLast(1).trim()) in 0..11       // a leading symbol is not in the title
}

/** What Copy gives for this message. */
fun InboxItem.asText(): String = InboxText.whole(title, text)

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH)
private val DAY = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)
private val DAY_YEAR = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)

/**
 * When a message came, in words that stay true while the screen stands (never "5 min ago"): the clock's time on
 * [now]'s own day, else the day ("Yesterday", "14 Dec", "14 Dec 2025"; ruling 29, the web's crundi-inbox.js), with the time after it unless [short] (the
 * list of conversations).
 */
internal fun stamp(at: Long, now: Long, short: Boolean = false, zone: ZoneId = ZoneId.systemDefault()): String {
    if (at <= 0) return ""
    val time = CLOCK.format(Instant.ofEpochMilli(at).atZone(zone))
    val on = ChatDays.dayOf(at, zone)
    val today = ChatDays.dayOf(now, zone)
    if (on == today) return time
    val day = if (on == today.minusDays(1)) "Yesterday" else (if (on.year == today.year) DAY else DAY_YEAR).format(on)
    return if (short) day else "$day, $time"
}
