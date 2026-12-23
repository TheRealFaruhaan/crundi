package mv.obitech.crundi.ui.components

import mv.obitech.crundi.ui.theme.DsType
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.em
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsChatLog
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.ds.DsIconButton
import kotlinx.coroutines.delay
import androidx.compose.ui.platform.testTag
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import mv.obitech.crundi.ui.theme.DsColors

/** The colours code is drawn in, the Files tab's own (FileCode). */
object SyntaxColors {
    val Plain = DsColors.T1
    val Keyword = DsColors.Series5
    val Str = DsColors.Series7
    val Comment = DsColors.T3
    val Number = DsColors.Series2
    val Type = DsColors.Series3
    val Punct = DsColors.T2
}

/**
 * A small highlighter that is right often enough for reading code on a
 * phone: comments, strings, numbers, keywords, capitalised names as types.
 * Language-agnostic on purpose (one set of rules for the C family, scripts,
 * shells, JSON, YAML). `language` only switches comment syntax.
 */
object Highlighter {
    private val keywords = setOf(
        "abstract", "as", "async", "await", "break", "case", "catch", "class", "const", "continue", "data", "def", "default", "defer",
        "del", "delete", "do", "elif", "else", "enum", "export", "extends", "false", "final", "finally", "fn", "for", "from", "fun",
        "func", "function", "go", "if", "impl", "import", "in", "interface", "is", "lambda", "let", "match", "mod", "module", "mut",
        "new", "nil", "None", "not", "null", "object", "of", "or", "and", "override", "package", "pass", "private", "protected", "pub",
        "public", "raise", "return", "self", "static", "struct", "super", "switch", "this", "throw", "throws", "trait", "True", "False",
        "true", "try", "type", "typeof", "undefined", "use", "val", "var", "void", "when", "where", "while", "with", "yield",
        "then", "fi", "done", "esac", "echo", "local",
    )

    fun highlight(code: String, language: String? = null): AnnotatedString {
        val lang = language?.lowercase().orEmpty()
        val hashComments = lang in setOf("py", "python", "sh", "bash", "shell", "zsh", "yaml", "yml", "toml", "rb", "ruby", "dockerfile", "make", "makefile", "conf", "ini", "r")
        val slashComments = !hashComments || lang.isEmpty()
        return buildAnnotatedString {
            var i = 0
            val n = code.length
            fun put(s: String, c: Color) = withStyle(SpanStyle(color = c)) { append(s) }
            while (i < n) {
                val ch = code[i]
                when {
                    slashComments && ch == '/' && i + 1 < n && code[i + 1] == '/' -> {
                        val e = code.indexOf('\n', i).let { if (it < 0) n else it }; put(code.substring(i, e), SyntaxColors.Comment); i = e
                    }
                    slashComments && ch == '/' && i + 1 < n && code[i + 1] == '*' -> {
                        val e = code.indexOf("*/", i + 2).let { if (it < 0) n else it + 2 }; put(code.substring(i, e), SyntaxColors.Comment); i = e
                    }
                    hashComments && ch == '#' -> {
                        val e = code.indexOf('\n', i).let { if (it < 0) n else it }; put(code.substring(i, e), SyntaxColors.Comment); i = e
                    }
                    ch == '"' || ch == '\'' || ch == '`' -> {
                        var e = i + 1
                        while (e < n && code[e] != ch && !(code[e] == '\n' && ch != '`')) { if (code[e] == '\\') e++; e++ }
                        e = (e + 1).coerceAtMost(n); put(code.substring(i, e), SyntaxColors.Str); i = e
                    }
                    ch.isDigit() -> {
                        var e = i; while (e < n && (code[e].isLetterOrDigit() || code[e] == '.' || code[e] == '_')) e++
                        put(code.substring(i, e), SyntaxColors.Number); i = e
                    }
                    ch.isLetter() || ch == '_' || ch == '$' -> {
                        var e = i; while (e < n && (code[e].isLetterOrDigit() || code[e] == '_' || code[e] == '$')) e++
                        val w = code.substring(i, e)
                        when {
                            w in keywords -> put(w, SyntaxColors.Keyword)
                            w[0].isUpperCase() && w.length > 1 -> put(w, SyntaxColors.Type)
                            else -> put(w, SyntaxColors.Plain)
                        }
                        i = e
                    }
                    ch in "{}[]()<>=;:,.+-*/%!&|^~?" -> { put(ch.toString(), SyntaxColors.Punct); i++ }
                    else -> { append(ch); i++ }
                }
            }
        }
    }
}

/**
 * `code` in running text, on every screen and both clients (owner's ruling, 7c): mono in --t1, 12 beside 14, on --bg3
 * with corners of 4. The fill is drawn by [InlineText], which marks the words with [INLINE_CODE].
 */
val InlineCodeStyle = SpanStyle(fontFamily = DsType.Mono, color = DsColors.T1, fontSize = (12f / 14f).em)
const val INLINE_CODE = "code"

/** Text from [Markdown.inline], with the fill behind its code: it stands a little past the words, and moves nothing. */
@Composable
fun InlineText(text: AnnotatedString, style: TextStyle, modifier: Modifier = Modifier) {
    val spans = remember(text) { text.getStringAnnotations(INLINE_CODE, 0, text.length) }
    if (spans.isEmpty()) { Text(text, style = style, modifier = modifier); return }
    var laid by remember { mutableStateOf<TextLayoutResult?>(null) }
    Text(text, style = style, onTextLayout = { laid = it }, modifier = modifier.drawBehind {
        val l = laid ?: return@drawBehind
        val size = style.fontSize.toPx()
        val out = DsDimens.InlineCodeOut.toPx()
        val r = CornerRadius(DsDimens.S1.toPx())
        for (s in spans) {
            // A layout from before the text changed: its next one is on its way.
            if (s.end > l.layoutInput.text.length || s.start >= s.end) continue
            for (line in l.getLineForOffset(s.start)..l.getLineForOffset(s.end - 1)) {
                val from = if (s.start > l.getLineStart(line)) l.getHorizontalPosition(s.start, true) else l.getLineLeft(line)
                val to = if (s.end < l.getLineEnd(line)) l.getHorizontalPosition(s.end, true) else l.getLineRight(line)
                val base = l.getLineBaseline(line)
                val top = base - size * CODE_UP
                drawRoundRect(DsColors.Bg3, Offset(minOf(from, to) - out, top), Size(kotlin.math.abs(to - from) + 2 * out, size * (CODE_UP + CODE_DOWN)), r)
            }
        }
    })
}

/** How far the fill goes over and under the line the words stand on, in the text's own size (18 high beside 14, the web's). */
private const val CODE_UP = 0.95f
private const val CODE_DOWN = 0.34f

/**
 * The fill a block of code takes where a screen sets one (the chat: the web's --cc-code, --bg1 on a phone and --bg0
 * in a panel); null is --bg1, a page's (the web's .ds-md). Code in a line has one look everywhere ([InlineCodeStyle]).
 */
val LocalCodeFill = androidx.compose.runtime.staticCompositionLocalOf<Color?> { null }

/**
 * A block of code, the web's (.cc-assistant pre; issue 14): no header and no language line, whether it has a language
 * or not; the code on its fill ([LocalCodeFill]), radius 8, padding 8 12, mono 12, scrolling sideways on its own
 * rather than wrapping, selectable. Copy sits over its top right corner, 6 in. [language] only colours the code.
 */
@Composable
fun CodeBlock(code: String, modifier: Modifier = Modifier, language: String? = null) {
    val text = remember(code, language) { Highlighter.highlight(code, language) }
    val clipboard = LocalClipboardManager.current
    Box(modifier.fillMaxWidth().background(LocalCodeFill.current ?: DsColors.Bg1, DsChatLog.CodeShape).clip(DsChatLog.CodeShape)) {
        Box(Modifier.ownScrollBox().horizontalScroll(rememberScrollState()).padding(horizontal = DsChatLog.CodePadH, vertical = DsChatLog.CodePadV)) {
            SelectionContainer { Text(text, style = DsChatLog.CodeText, softWrap = false) }
        }
        CornerCopy("Copy code", Modifier.align(Alignment.TopEnd).padding(DsChatLog.CodeCopyInset).testTag("code-copy")) { clipboard.setText(AnnotatedString(code)) }
    }
}

/** Copy over a block's corner: a 24 button on --bg2 with a --line-2 hairline, its icon a tick for a moment once copied. */
@Composable
internal fun CornerCopy(label: String, modifier: Modifier, onCopy: () -> Unit) {
    var copied by remember { mutableStateOf(false) }
    // Back to the copy icon after a moment; nothing runs until it is pressed.
    LaunchedEffect(copied) { if (copied) { delay(COPIED_MS); copied = false } }
    Box(
        modifier.dsFloatShadow(DsDimens.RCtl).background(DsColors.Bg2, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl),
    ) { DsIconButton(if (copied) "check" else "copy", if (copied) "Copied" else label, { onCopy(); copied = true }, row = true) }
}

/** How long Copy shows its tick. */
private const val COPIED_MS = 1500L
