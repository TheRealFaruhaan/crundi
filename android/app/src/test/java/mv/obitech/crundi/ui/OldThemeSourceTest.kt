package mv.obitech.crundi.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Spec 7c, 5.2: the whole app is drawn from the design system. Its theme is ui/theme (DsColors, DsType, DsDimens) and
 * its shared pieces are ui/ds; the old theme and the old components are gone and stay gone.
 *
 * A colour is written only in those two folders. A size is too, but for a screen's own sizes, which are named once
 * (`val RowH = 48.dp`, in the screen's dimens object or at the file's end), as each web tab names its own in
 * src/design-system/<tab>.css: never a number inside a layout.
 */
class OldThemeSourceTest {
    private val root = File("src/main/java/mv/obitech/crundi")

    private data class Line(val file: String, val at: Int, val text: String)

    /** Every line of the app's code, without its comments. */
    private val lines: List<Line> by lazy {
        assertTrue("run from android/app", root.isDirectory)
        root.walkTopDown().filter { it.isFile && it.extension == "kt" }.sortedBy { it.path }.flatMap { f ->
            code(f.readText().replace("\r\n", "\n")).mapIndexed { i, l -> Line(f.relativeTo(root).invariantSeparatorsPath, i + 1, l) }
        }.toList()
    }

    private fun code(text: String): List<String> {
        var inside = false
        return text.split('\n').map { l ->
            val t = l.trim()
            when {
                inside -> { if ("*/" in t) inside = false; "" }
                t.startsWith("/*") -> { inside = "*/" !in t; if (inside) "" else t.substringAfter("*/") }
                else -> l.replace(COMMENT, "")
            }
        }
    }

    private fun themed(file: String) = file.startsWith("ui/theme/") || file.startsWith("ui/ds/")

    private fun none(what: String, hits: List<Line>) =
        assertTrue("$what:\n" + hits.joinToString("\n") { "${it.file}:${it.at}: ${it.text.trim()}" }, hits.isEmpty())

    @Test fun nothingUsesTheOldThemeOrComponents() {
        none("the old theme or an old component", lines.filter { l -> OLD.containsMatchIn(l.text) || COMPONENT.findAll(l.text).any { it.groupValues[1] !in STAYS } })
    }

    @Test fun onlyWhatStaysIsInComponents() {
        assertEquals(listOf("ClaimTouches.kt", "Code.kt", "Markdown.kt", "Motion.kt", "OwnScroll.kt"), File(root, "ui/components").list()!!.sorted())
        val theme = File(root, "ui/theme").list()!!.filter { it != "Theme.kt" && !it.startsWith("Ds") }
        assertTrue("ui/theme is the Ds files and Theme.kt: $theme", theme.isEmpty())
    }

    @Test fun noColourIsWrittenOutsideTheTheme() {
        none("a colour outside ui/theme and ui/ds", lines.filter { l -> !themed(l.file) && COLOUR.containsMatchIn(l.text.replace(OPAQUE, "")) })
    }

    @Test fun noSizeIsWrittenInsideALayout() {
        none("a size with no name outside ui/theme and ui/ds", lines.filter { l ->
            !themed(l.file) && !NAMED.containsMatchIn(l.text) && SIZE.findAll(l.text).any { it.groupValues[1].toFloat() != 0f }
        })
    }

    /** The rules see what they are for. */
    @Test fun theRulesHoldWhatTheyShould() {
        assertTrue(COLOUR.containsMatchIn("tint = Color(0xFF6366F1)") && COLOUR.containsMatchIn("p.color = Color.WHITE") && COLOUR.containsMatchIn("Color.parseColor(\"#fff\")"))
        assertTrue(!COLOUR.containsMatchIn("Color.Transparent") && !COLOUR.containsMatchIn("Color(v.toInt())".replace(OPAQUE, "")))
        assertTrue(!COLOUR.containsMatchIn("Color(0xFF000000.toInt() or rgb)".replace(OPAQUE, "")))
        assertTrue(SIZE.containsMatchIn("Modifier.padding(12.dp)") && !NAMED.containsMatchIn("Modifier.padding(12.dp)"))
        assertTrue(NAMED.containsMatchIn("    private val RowH = 48.dp"))
        assertTrue(OLD.containsMatchIn("import mv.obitech.crundi.ui.theme.CrundiColors") && OLD.containsMatchIn("import mv.obitech.crundi.ui.theme.Dimens") && !OLD.containsMatchIn("mv.obitech.crundi.ui.theme.DsDimens"))
        assertEquals(listOf("a", "", "", "", "b"), code("a // 12.dp\n/* 12.dp\n12.dp */\n/** 12.dp */\nb"))
    }

    private companion object {
        val COMMENT = Regex("""(^|\s)//.*$""")
        val OLD = Regex("""\b(CrundiColors|CrundiType|PlanningLegacy|NotBuiltYet)\b|ui\.theme\.(Dimens|Colors|Type)\b""")
        val COMPONENT = Regex("""\bui\.components\.(\w+)""")
        /** ui/components as it stays: the message text, the code highlighter, reduced motion, a box's own scroll, a web view's touches. */
        val STAYS = setOf(
            "Markdown", "MarkdownText", "LocalPathTap", "LocalLinkTap", "linkifyPlain", "LocalCodeFill", "INLINE_CODE", "InlineText",
            "CodeBlock", "Highlighter", "SyntaxColors", "motionStill", "ownScrollBox", "OwnScrollGuard", "LocalOwnScrollGuard", "ClaimTouchesFrame",
        )
        /** A colour as a number or by a name; Transparent is none, and a colour read from the server is data. */
        val COLOUR = Regex("""\b0x[fF]{2}[0-9A-Fa-f]{6}\b|\bColor\((0x|red|\d)|\bColor\.(?!Transparent\b|TRANSPARENT\b|Unspecified\b|Companion\b)(White|Black|Red|Green|Blue|Gray|LightGray|DarkGray|Yellow|Cyan|Magenta|WHITE|BLACK|RED|GREEN|BLUE|GRAY|LTGRAY|DKGRAY|YELLOW|CYAN|MAGENTA)\b|parseColor\("""")
        /** The opaque byte put on a colour that was worked out (a project's, a widget's, a terminal's) is not a colour. */
        val OPAQUE = Regex("""\b0x[fF]{2}0{6}\b""")
        val SIZE = Regex("""(?<![\w.])(\d+(?:\.\d+)?)\.(?:dp|sp|em)\b""")
        val NAMED = Regex("""^\s*(?:(?:private|internal|const)\s+)*val \w+(?:: [\w.]+)? = """)
    }
}
