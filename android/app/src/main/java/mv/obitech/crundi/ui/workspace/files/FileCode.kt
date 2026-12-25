package mv.obitech.crundi.ui.workspace.files

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import mv.obitech.crundi.ui.theme.DsColors

/**
 * Code in the design system's colours (build spec 7b, 0.3: the categorical palette), the twin of the web's
 * HighlightStyle in crundi-files.js: keywords violet, strings green, numbers and constants orange, functions blue,
 * tags rose, attributes yellow, comments --t3, the rest --t1. A reader, not a parser: right often enough to read by.
 */
object FileCode {
    private val Keyword = SpanStyle(DsColors.Series5)
    private val Str = SpanStyle(DsColors.Series7)
    private val Num = SpanStyle(DsColors.Series2)
    private val Func = SpanStyle(DsColors.Series1)
    private val Tag = SpanStyle(DsColors.Series8)
    private val Attr = SpanStyle(DsColors.Series6)
    private val Comment = SpanStyle(DsColors.T3)

    private val keywords = (
        "abstract as async await break case catch class companion const constructor continue data def default defer del delete do elif else enum " +
            "export extends extern false final finally fn for from fun func function get go if impl implements import in inline init instanceof interface internal is lambda " +
            "let loop match mod module mut namespace new nil None not null object of open operator or and override package pass private protected pub public raise readonly return sealed self " +
            "set static struct super suspend switch this throw throws trait True False true try type typeof undefined union unsafe use val var void when where while with " +
            "yield then fi done esac local"
        ).split(' ').toHashSet()
    private val sqlWords = (
        "select from where insert into values update set delete create table index view drop alter add primary key foreign references not null default unique and or in is like join left right inner outer " +
            "on group by order having limit offset as distinct union all case when then else end begin commit rollback pragma if exists"
        ).split(' ').toHashSet()

    private val hash = setOf("py", "pyw", "sh", "bash", "zsh", "fish", "yaml", "yml", "toml", "rb", "dockerfile", "makefile", "conf", "ini", "cfg", "env", "properties", "r", "pl", "gitignore", "ps1", "ex", "exs", "graphql")
    private val markup = setOf("html", "htm", "xml", "svg", "vue", "svelte", "plist")
    private val prose = setOf("md", "mdx", "markdown", "txt", "rst", "log", "csv", "tsv", "tex", "")

    /** The language of a file by its name: its ending, or the whole name of the few files that have none. */
    fun language(name: String): String {
        val b = baseName(name).lowercase()
        return when {
            b.startsWith("dockerfile") -> "dockerfile"
            b == "makefile" -> "makefile"
            b.startsWith(".env") -> "env"
            b.startsWith(".git") -> "gitignore"
            else -> extOf(b)
        }
    }

    fun highlight(code: String, lang: String): AnnotatedString {
        val spans = ArrayList<AnnotatedString.Range<SpanStyle>>()
        fun put(style: SpanStyle, from: Int, to: Int) { if (to > from) spans.add(AnnotatedString.Range(style, from, to)) }
        when (lang) {
            in markup -> markup(code, ::put)
            in setOf("md", "mdx", "markdown") -> markdown(code, ::put)
            in prose -> {}
            else -> program(code, lang, ::put)
        }
        return AnnotatedString(code, spans)
    }

    private fun lineEnd(s: String, at: Int): Int = s.indexOf('\n', at).let { if (it < 0) s.length else it }
    private fun after(s: String, what: String, at: Int): Int = s.indexOf(what, at).let { if (it < 0) s.length else it + what.length }

    private fun program(s: String, lang: String, put: (SpanStyle, Int, Int) -> Unit) {
        val hashes = lang in hash
        val slashes = !hashes && lang != "sql" && lang != "lua"
        val dashes = lang == "sql" || lang == "lua"
        val css = lang == "css" || lang == "scss" || lang == "less" || lang == "sass"
        val json = lang == "json" || lang == "jsonl"
        val n = s.length
        var i = 0
        while (i < n) {
            val c = s[i]
            when {
                slashes && c == '/' && i + 1 < n && s[i + 1] == '/' && !(css && i > 0 && s[i - 1] == ':') -> { val e = lineEnd(s, i); put(Comment, i, e); i = e }
                (slashes || lang == "sql") && c == '/' && i + 1 < n && s[i + 1] == '*' -> { val e = after(s, "*/", i + 2); put(Comment, i, e); i = e }
                dashes && c == '-' && i + 1 < n && s[i + 1] == '-' -> { val e = lineEnd(s, i); put(Comment, i, e); i = e }
                hashes && c == '#' && (i == 0 || s[i - 1].isWhitespace()) -> { val e = lineEnd(s, i); put(Comment, i, e); i = e }
                c == '"' || c == '\'' || c == '`' -> {
                    val triple = c != '`' && s.startsWith("$c$c$c", i)
                    val e = if (triple) after(s, "$c$c$c", i + 3) else quoted(s, i, c)
                    // An unclosed quote on its line is an apostrophe, not a string.
                    if (!triple && c == '\'' && (e > n || s[e - 1] != '\'' || e == i + 1)) i++
                    else {
                        // A name in JSON: a ":" follows it.
                        var k = e
                        if (json) while (k < n && k < e + 8 && s[k].isWhitespace()) k++
                        if (!json || k >= n || s[k] != ':') put(Str, i, e)
                        i = e
                    }
                }
                c.isDigit() || (css && c == '#' && i + 1 < n && s[i + 1].isLetterOrDigit()) -> { var e = i + 1; while (e < n && (s[e].isLetterOrDigit() || s[e] == '.' || s[e] == '_' || s[e] == '%')) e++; put(Num, i, e); i = e }
                c.isLetter() || c == '_' || c == '$' || (css && c == '-' && i + 1 < n && s[i + 1].isLetter()) -> {
                    var e = i + 1
                    while (e < n && (s[e].isLetterOrDigit() || s[e] == '_' || s[e] == '$' || (css && s[e] == '-'))) e++
                    val w = s.substring(i, e)
                    val member = i > 0 && s[i - 1] == '.'
                    when {
                        lang == "sql" && w.lowercase() in sqlWords -> put(Keyword, i, e)
                        !css && !member && w in keywords -> put(Keyword, i, e)
                        w.length > 1 && w.all { it.isUpperCase() || it.isDigit() || it == '_' } && !hashes -> put(Num, i, e)
                        e < n && s[e] == '(' -> put(Func, i, e)
                    }
                    i = e
                }
                else -> i++
            }
        }
    }

    /** The end of a quoted string that starts at [at]: its closing quote, or its line's end (a ` runs on). */
    private fun quoted(s: String, at: Int, q: Char): Int {
        var e = at + 1
        while (e < s.length && s[e] != q && (q == '`' || s[e] != '\n')) { if (s[e] == '\\') e++; e++ }
        return if (e < s.length && s[e] == q) e + 1 else e.coerceAtMost(s.length)
    }

    private fun markup(s: String, put: (SpanStyle, Int, Int) -> Unit) {
        var i = 0
        while (i < s.length) {
            if (s[i] != '<') { i++; continue }
            if (s.startsWith("<!--", i)) { val e = after(s, "-->", i + 4); put(Comment, i, e); i = e; continue }
            var e = i + 1
            if (e < s.length && (s[e] == '/' || s[e] == '?' || s[e] == '!')) e++
            val name = e
            while (e < s.length && (s[e].isLetterOrDigit() || s[e] in "-_:.")) e++
            if (e == name) { i++; continue }
            put(Tag, name, e)
            // What is in the tag: names of attributes, and their values.
            while (e < s.length && s[e] != '>') {
                val c = s[e]
                if (c == '"' || c == '\'') { val q = after(s, c.toString(), e + 1); put(Str, e, q); e = q }
                else if (c.isLetter() || c == '@' || c == ':') { val a = e; while (e < s.length && (s[e].isLetterOrDigit() || s[e] in "-_:.@")) e++; put(Attr, a, e) }
                else e++
            }
            i = e
        }
    }

    private fun markdown(s: String, put: (SpanStyle, Int, Int) -> Unit) {
        var at = 0
        var fenced = false
        while (at < s.length) {
            val end = lineEnd(s, at)
            val lead = (at until end).firstOrNull { !s[it].isWhitespace() } ?: end
            if (s.startsWith("```", lead)) { fenced = !fenced; put(Comment, lead, end) }
            else if (fenced) put(Str, at, end)
            else if (lead < end && s[lead] == '#') put(Tag, lead, end)
            else if (lead < end && s[lead] == '>') put(Comment, lead, end)
            else {
                var i = lead
                while (i < end) { if (s[i] == '`') { val e = s.indexOf('`', i + 1).let { if (it < 0 || it >= end) end else it + 1 }; put(Str, i, e); i = e } else i++ }
            }
            at = end + 1
        }
    }

    /** For the tests: the colour the text has at [at], or --t1. */
    internal fun colorAt(code: AnnotatedString, at: Int): Color = code.spanStyles.lastOrNull { at >= it.start && at < it.end }?.item?.color ?: DsColors.T1
}
