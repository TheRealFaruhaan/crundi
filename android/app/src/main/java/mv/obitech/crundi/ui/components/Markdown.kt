package mv.obitech.crundi.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTextLook

/**
 * Markdown as Claude writes it, drawn natively: headings, paragraphs, bullet
 * and numbered lists, quotes, fenced code (highlighted), rules, simple tables
 * (as monospace), and inline bold, italic, `code`, ~~strike~~ and [links](url).
 * Links open through the platform's URI handler.
 */
object Markdown {
    sealed interface Block
    data class Heading(val level: Int, val text: String) : Block
    data class Paragraph(val text: String) : Block
    /** One line of a list: how deep it stands, its words, and its number where its list is a numbered one. */
    data class Item(val depth: Int, val text: String, val number: Int? = null)
    data class ListBlock(val items: List<Item>) : Block
    data class Quote(val text: String) : Block
    data class Fence(val language: String?, val code: String) : Block
    data class Table(val rows: List<List<String>>) : Block
    data object Rule : Block

    fun parse(src: String): List<Block> {
        val lines = src.replace("\r\n", "\n").split('\n')
        val out = mutableListOf<Block>()
        var i = 0
        val para = StringBuilder()
        fun flush() { if (para.isNotBlank()) out += Paragraph(para.toString().trim()); para.clear() }
        while (i < lines.size) {
            val line = lines[i]
            val t = line.trim()
            when {
                t.startsWith("```") || t.startsWith("~~~") -> {
                    flush()
                    val fence = t.take(3)
                    val lang = t.drop(3).trim().ifEmpty { null }
                    val body = StringBuilder()
                    i++
                    while (i < lines.size && !lines[i].trim().startsWith(fence)) { body.append(lines[i]).append('\n'); i++ }
                    out += Fence(lang, body.toString().trimEnd('\n'))
                }
                t.isEmpty() -> flush()
                Regex("^#{1,6}\\s").containsMatchIn(t) -> { flush(); val lvl = t.takeWhile { it == '#' }.length; out += Heading(lvl, t.drop(lvl).trim()) }
                Regex("^(-{3,}|\\*{3,}|_{3,})$").matches(t) -> { flush(); out += Rule }
                t.startsWith(">") -> {
                    flush()
                    val q = StringBuilder()
                    while (i < lines.size && lines[i].trim().startsWith(">")) { q.append(lines[i].trim().removePrefix(">").trim()).append('\n'); i++ }
                    out += Quote(q.toString().trim()); continue
                }
                '|' in line && i + 1 < lines.size && '|' in lines[i + 1] && TABLE_RULE.matches(lines[i + 1]) -> {
                    flush()
                    val rows = mutableListOf(cells(line))
                    i += 2
                    while (i < lines.size && '|' in lines[i]) rows += cells(lines[i++])
                    out += Table(rows); continue
                }
                LIST_LINE.containsMatchIn(line) -> {
                    flush()
                    val items = mutableListOf<Item>()
                    // The open lists, the innermost last. Two spaces or more in is a list inside the item above; each counts by itself.
                    val open = ArrayDeque<OpenList>()
                    while (i < lines.size) {
                        val m = LIST_LINE.find(lines[i])
                        if (m == null) {
                            if (lines[i].isBlank() || !lines[i].startsWith("  ")) break
                            items += items.removeAt(items.size - 1).let { it.copy(text = it.text + " " + lines[i].trim()) }
                            i++; continue
                        }
                        val at = m.groupValues[1].replace("\t", "    ").length
                        val number = m.groupValues[2].toIntOrNull()
                        while (open.size > 1 && at < open.last().at) open.removeLast()
                        val here = open.lastOrNull()
                        if (here != null && at < here.at + 2 && here.ordered == (number != null)) here.count++
                        else {
                            if (here != null && at < here.at + 2) open.removeLast()
                            open.addLast(OpenList(at, number != null, number ?: 0))
                        }
                        items += Item(open.size - 1, m.groupValues[3], open.last().run { count.takeIf { ordered } })
                        i++
                    }
                    out += ListBlock(items); continue
                }
                else -> para.append(if (para.isEmpty()) t else "\n$t")
            }
            i++
        }
        flush()
        return out
    }

    private class OpenList(val at: Int, val ordered: Boolean, var count: Int)
    private val LIST_LINE = Regex("^(\\s*)(?:[-*+]|(\\d{1,9})[.)])\\s+(.*)$")
    private val TABLE_RULE = Regex("^\\s*\\|?\\s*:?-+:?\\s*(\\|\\s*:?-+:?\\s*)*\\|?\\s*$")
    private val BAR = Regex("(?<!\\\\)\\|")

    /** A table's row; a "\\|" in it is a bar of the text's own. */
    private fun cells(line: String): List<String> {
        val t = line.trim().removePrefix("|")
        return (if (t.endsWith("|") && !t.endsWith("\\|")) t.dropLast(1) else t).split(BAR).map { it.trim().replace("\\|", "|") }
    }

    private val FILE_EXT = Regex("\\.(js|mjs|cjs|ts|tsx|jsx|json|md|txt|log|py|sh|bash|yml|yaml|toml|ini|conf|cfg|env|html|htm|css|scss|xml|svg|png|jpe?g|gif|webp|ico|pdf|csv|sql|go|rs|rb|php|java|kt|kts|gradle|swift|c|h|cc|cpp|hpp|vue|lock|dockerfile|service)$", RegexOption.IGNORE_CASE)
    private val BARE_PATH = Regex("^(\\.{0,2}/)?[\\w.@+~-]+(/[\\w.@+~-]+)+$")

    /** A code span that is only a file path (src/a.js, ./x/y.md, /etc/z): the web's looksLikePath. */
    fun looksLikePath(c: String): Boolean {
        if (c.isEmpty() || c.length > 260 || c.any { it.isWhitespace() } || c.startsWith("http:") || c.startsWith("https:") || c.any { it in "<>&*|$`" }) return false
        val bare = c.replace(Regex(":\\d+(:\\d+)?$"), "")
        if (BARE_PATH.matches(bare)) return true
        return Regex("^[\\w-][\\w.@+~-]*$").matches(bare) && FILE_EXT.containsMatchIn(bare)
    }

    private val PATH_STYLE = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
    private val TEXT_PATH = Regex("^/(?:[\\w.@+~%,=-]+/)+[\\w.@+~%,=-]+(?::\\d+(?::\\d+)?)?")

    /** Inline marks to styled text. [onPath]: file paths become tappable (code spans that are paths, and absolute paths in the text). */
    fun inline(src: String, base: SpanStyle = SpanStyle(), onPath: ((String) -> Unit)? = null, onLink: ((String) -> Unit)? = null): AnnotatedString = buildAnnotatedString {
        // A link opens directly, or (in a chat) asks first: open or copy.
        fun link(url: String, text: String) {
            val style = TextLinkStyles(SpanStyle(color = DsColors.Accent, textDecoration = TextDecoration.Underline))
            if (onLink != null) withLink(LinkAnnotation.Clickable("link:$url", style) { onLink(url) }) { append(text) }
            else withLink(LinkAnnotation.Url(url, style)) { append(text) }
        }
        fun code(span: String) { pushStringAnnotation(INLINE_CODE, ""); withStyle(InlineCodeStyle) { append(span) }; pop() }
        var i = 0
        val n = src.length
        while (i < n) {
            val c = src[i]
            fun closing(token: String, from: Int) = src.indexOf(token, from).takeIf { it > from }
            when {
                c == '`' -> {
                    val e = src.indexOf('`', i + 1)
                    if (e > i) {
                        val span = src.substring(i + 1, e)
                        if (onPath != null && looksLikePath(span)) withLink(LinkAnnotation.Clickable("path:$span", PATH_STYLE) { onPath(span) }) { code(span) }
                        // Other code: copyable on a tap where a chat offers it (the web's copy button on a code span).
                        else if (onLink != null) withLink(LinkAnnotation.Clickable("code:$span") { onLink("code:" + span) }) { code(span) }
                        else code(span)
                        i = e + 1
                    } else { append(c); i++ }
                }
                src.startsWith("**", i) || src.startsWith("__", i) -> {
                    val tok = src.substring(i, i + 2); val e = closing(tok, i + 2)
                    if (e != null) { withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(inline(src.substring(i + 2, e), onPath = onPath, onLink = onLink)) }; i = e + 2 } else { append(tok); i += 2 }
                }
                src.startsWith("~~", i) -> {
                    val e = closing("~~", i + 2)
                    if (e != null) { withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough)) { append(inline(src.substring(i + 2, e))) }; i = e + 2 } else { append("~~"); i += 2 }
                }
                (c == '*' || c == '_') && i + 1 < n && !src[i + 1].isWhitespace() && (i == 0 || !src[i - 1].isLetterOrDigit()) -> {
                    val e = closing(c.toString(), i + 1)
                    if (e != null && !src[e - 1].isWhitespace()) { withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(inline(src.substring(i + 1, e))) }; i = e + 1 } else { append(c); i++ }
                }
                c == '[' -> {
                    val m = Regex("^\\[([^\\]]+)]\\(([^)\\s]+)\\)").find(src.substring(i))
                    if (m != null) {
                        link(m.groupValues[2], m.groupValues[1])
                        i += m.value.length
                    } else { append(c); i++ }
                }
                // A bare web address in the text is a link, as the web's linkify.
                (src.startsWith("https://", i) || src.startsWith("http://", i)) && (i == 0 || !src[i - 1].isLetterOrDigit()) -> {
                    var e = i
                    while (e < n && !src[e].isWhitespace() && src[e] != '<' && src[e] != '`') e++
                    var u = src.substring(i, e)
                    u = u.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '\'', '"', '*', '_')
                    link(u, u)
                    i += u.length
                }
                // An absolute path written in the text ("in /a/b.js:12,"), as the web's linkify.
                onPath != null && c == '/' && (i == 0 || src[i - 1].isWhitespace() || src[i - 1] in "([\"'") && TEXT_PATH.find(src.substring(i)) != null -> {
                    var p = TEXT_PATH.find(src.substring(i))!!.value
                    p = p.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '\'', '"')
                    withLink(LinkAnnotation.Clickable("path:$p", PATH_STYLE) { onPath(p) }) { append(p) }
                    i += p.length
                }
                else -> { append(c); i++ }
            }
        }
    }
}

/** Where a tapped file path goes (the chat sets it); null leaves paths as plain text. */
val LocalPathTap = androidx.compose.runtime.staticCompositionLocalOf<((String) -> Unit)?> { null }
/** Where a tapped link goes (the chat asks: open or copy); null opens it directly. */
val LocalLinkTap = androidx.compose.runtime.staticCompositionLocalOf<((String) -> Unit)?> { null }

/** Claude's words drawn as Markdown, in the [look] of where they stand (a page's by default). */
@Composable
fun MarkdownText(markdown: String, modifier: Modifier = Modifier, look: DsTextLook = DsTextLook.page(dsPhone())) {
    val blocks = remember(markdown) { Markdown.parse(markdown) }
    Column(modifier) {
        blocks.forEachIndexed { i, b ->
            val over = when {
                i == 0 -> 0.dp
                b is Markdown.Heading || b is Markdown.Rule || blocks[i - 1] is Markdown.Rule -> DsTextLook.HeadTop
                blocks[i - 1] is Markdown.Heading -> DsTextLook.HeadBottom
                else -> look.gap
            }
            Box(Modifier.padding(top = over)) { MarkdownBlock(b, look) }
        }
    }
}

@Composable
private fun MarkdownBlock(b: Markdown.Block, look: DsTextLook) {
    val onPath = LocalPathTap.current
    val onLink = LocalLinkTap.current
    when (b) {
        is Markdown.Heading -> InlineText(
            Markdown.inline(b.text, onPath = onPath, onLink = onLink),
            style = look.body.copy(fontSize = look.head, lineHeight = look.head * DsTextLook.HEAD_LINE, fontWeight = FontWeight.SemiBold),
        )
        is Markdown.Paragraph -> InlineText(Markdown.inline(b.text, onPath = onPath, onLink = onLink), style = look.body)
        is Markdown.Quote -> InlineText(
            Markdown.inline(b.text, onPath = onPath, onLink = onLink), style = look.body.copy(color = DsColors.T2),
            modifier = Modifier.drawBehind { drawRect(DsColors.Line2, size = Size(look.quote.toPx(), size.height)) }.padding(start = look.quote + DsDimens.S3),
        )
        is Markdown.Fence -> CodeBlock(b.code, language = b.language)
        is Markdown.Rule -> Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        is Markdown.Table -> MarkdownTable(b.rows, look, onPath, onLink)
        is Markdown.ListBlock -> Column(verticalArrangement = Arrangement.spacedBy(DsTextLook.ListGap)) {
            for (item in b.items) Row(Modifier.padding(start = DsTextLook.ListIn * item.depth)) {
                Text(
                    item.number?.let { "$it." } ?: "•", style = look.body, textAlign = TextAlign.End, softWrap = false,
                    modifier = Modifier.widthIn(min = DsTextLook.ListIn).padding(end = DsTextLook.ListMarkEnd),
                )
                InlineText(Markdown.inline(item.text, onPath = onPath, onLink = onLink), style = look.body)
            }
        }
    }
}

/**
 * Plain text (a message you wrote) with only its links and absolute paths
 * made tappable, nothing else styled: what the web's linkify does to your
 * own messages.
 */
fun linkifyPlain(src: String, onPath: ((String) -> Unit)?, onLink: ((String) -> Unit)?): AnnotatedString = buildAnnotatedString {
    val re = Regex("(https?://[^\\s<`]+)|((?<=^|[\\s(\\[\"'])/(?:[\\w.@+~%,=-]+/)+[\\w.@+~%,=-]+(?::\\d+(?::\\d+)?)?)")
    var i = 0
    for (m in re.findAll(src)) {
        if (m.range.first < i) continue
        append(src.substring(i, m.range.first))
        val raw = m.value.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '\'', '"')
        val style = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
        val isUrl = raw.startsWith("http")
        val handler = if (isUrl) onLink else onPath
        if (handler != null) withLink(LinkAnnotation.Clickable((if (isUrl) "link:" else "path:") + raw, style) { handler(raw) }) { append(raw) }
        else if (isUrl) withLink(LinkAnnotation.Url(raw, style)) { append(raw) } else append(raw)
        i = m.range.first + raw.length
    }
    append(src.substring(i))
}

/**
 * A table as the web draws one (.ds-md__tb): cells with their own formatting (code, links, paths) on a --line grid,
 * the head at 500, scrolling sideways in its own box when it is wide. Copy, for the table's text, stands at the box's
 * top right corner, where a code block has its own.
 */
@Composable
private fun MarkdownTable(rows: List<List<String>>, look: DsTextLook, onPath: ((String) -> Unit)?, onLink: ((String) -> Unit)?) {
    val cols = rows.maxOf { it.size }
    val clipboard = LocalClipboardManager.current
    val style = look.body.copy(fontSize = DsTextLook.Table, lineHeight = DsTextLook.Table * (look.body.lineHeight.value / look.body.fontSize.value))
    Box(Modifier.fillMaxWidth()) {
        Box(Modifier.ownScrollBox().horizontalScroll(rememberScrollState()).padding(end = DsDimens.HSm)) {
            // Columns as wide as their widest cell, up to a limit, then wrapping.
            Layout(
                content = {
                    rows.forEachIndexed { r, row ->
                        for (c in 0 until cols) InlineText(
                            Markdown.inline(row.getOrNull(c).orEmpty(), onPath = onPath, onLink = onLink),
                            style = if (r == 0) style.copy(fontWeight = FontWeight.Medium) else style,
                            modifier = Modifier.border(DsDimens.Hairline, DsColors.Line).padding(horizontal = DsTextLook.CellPadH, vertical = DsTextLook.CellPadV),
                        )
                    }
                },
            ) { measurables, _ ->
                val maxCol = DsTextLook.ColMax.roundToPx()
                // Two cells share the line between them.
                val line = DsDimens.Hairline.roundToPx()
                val widths = IntArray(cols) { c -> rows.indices.maxOf { r -> measurables[r * cols + c].maxIntrinsicWidth(Int.MAX_VALUE) }.coerceAtMost(maxCol) }
                // Every cell in a row as tall as the tallest, so the rules line up
                // (sizes from intrinsics: a cell may be measured only once).
                val heights = IntArray(rows.size) { r -> (0 until cols).maxOf { c -> measurables[r * cols + c].maxIntrinsicHeight(widths[c]) } }
                val placed = measurables.mapIndexed { i, m -> m.measure(Constraints.fixed(widths[i % cols], heights[i / cols])) }
                layout(widths.sum() - line * (cols - 1), heights.sum() - line * (rows.size - 1)) {
                    var y = 0
                    for (r in rows.indices) {
                        var x = 0
                        for (c in 0 until cols) { placed[r * cols + c].place(x, y); x += widths[c] - line }
                        y += heights[r] - line
                    }
                }
            }
        }
        CornerCopy("Copy table", Modifier.align(Alignment.TopEnd).padding(DsDimens.S05)) {
            clipboard.setText(AnnotatedString(rows.joinToString("\n") { r -> r.joinToString("\t") }))
        }
    }
}
