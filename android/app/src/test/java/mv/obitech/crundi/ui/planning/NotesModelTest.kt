package mv.obitech.crundi.ui.planning

import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import mv.obitech.crundi.api.model.NoteBlock
import mv.obitech.crundi.api.model.NotePage
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Spec 7c, 3.1: Copy as Markdown, the slash menu's filter, the language list, the text size and the selection, as the web's. */
class NotesModelTest {
    @Test fun markdownAsTheWebsCopy() {
        val blocks = listOf(
            NoteBlock("a", "h1", "Plan"),
            NoteBlock("b", "p", "Ship <strong>main</strong>, <em>then</em> <s>dev</s> <code>v1</code> <a href=\"https://x.y\">here</a>"),
            NoteBlock("c", "bullet", "one"),
            NoteBlock("d", "bullet", "two", level = 1),
            NoteBlock("e", "todo", "done", checked = true),
            NoteBlock("f", "number", "first"),
            NoteBlock("g", "number", "second"),
            NoteBlock("h", "quote", "a<br>b"),
            NoteBlock("i", "code", "git tag v1", lang = "bash"),
            NoteBlock("j", "table", rows = listOf(listOf("A", "B|C"), listOf("1", "<strong>2</strong>")), header = true),
            NoteBlock("k", "divider"),
            NoteBlock("l", "p", "under", level = 1),
        )
        val want = listOf(
            "# Plan",
            "",
            "Ship **main**, *then* ~~dev~~ `v1` [here](https://x.y)",
            "",
            "- one",
            "  - two",
            "- [x] done",
            "1. first",
            "2. second",
            "",
            "> a",
            "> b",
            "",
            "```bash",
            "git tag v1",
            "```",
            "",
            "| A | B\\|C |",
            "| --- | --- |",
            "| 1 | **2** |",
            "",
            "---",
            "",
            "  under",
        ).joinToString("\n")
        assertEquals(want, noteMarkdown(blocks))
    }

    @Test fun pageAndBlockMarkdownTakeTheTitleAndTheChildren() {
        val ed = NoteEditor(NotePage("p", "Notes", listOf(NoteBlock("a", "bullet", "top"), NoteBlock("b", "bullet", "kid", level = 1), NoteBlock("c", "p", "after"))))
        assertEquals("- top\n  - kid", ed.markdownOf("a"))
        assertEquals("# Notes\n\n- top\n  - kid\n\nafter", ed.pageMarkdown())
    }

    @Test fun slashMenuFiltersByNameOrType() {
        assertEquals(NOTE_KINDS, slashMatches(""))
        assertEquals(listOf("h1", "h2", "h3"), slashMatches("head").map { it.type })
        assertEquals(listOf("h1", "h2", "h3"), slashMatches("h").map { it.type }.filter { it.startsWith("h") })
        assertEquals(listOf("todo"), slashMatches("to-").map { it.type })
        assertTrue(slashMatches("zzz").isEmpty())
        assertEquals("Blocks matching “list”", slashHead("list"))
        assertEquals("Turn this into, or add", slashHead(""))
    }

    @Test fun slashOpensOnTypingAndTheChoiceReplacesWhatWasTyped() {
        val ed = NoteEditor(NotePage("p", "", listOf(NoteBlock("a", "p", "Hello"))))
        ed.focus("a")
        // "/" right after a word does not open it; after a space it does.
        ed.edit("a", TextFieldValue("Hello/", TextRange(6)))
        assertNull(ed.slashAt)
        ed.edit("a", TextFieldValue("Hello", TextRange(5)))
        ed.edit("a", TextFieldValue("Hello ", TextRange(6)))
        ed.edit("a", TextFieldValue("Hello /", TextRange(7)))
        assertEquals(6, ed.slashAt)
        ed.edit("a", TextFieldValue("Hello /co", TextRange(9)))
        assertEquals("co", ed.slashQuery)
        // With words left in it, the kind is added below.
        ed.chooseSlash("code")
        assertEquals("Hello ", ed.blocks[0].source)
        assertEquals("code", ed.blocks[1].type)
        assertNull(ed.slashAt)
        // An empty block turns into it; Enter takes the first match.
        val e2 = NoteEditor(NotePage("q", "", listOf(NoteBlock("a", "p", ""))))
        e2.focus("a")
        e2.edit("a", TextFieldValue("/", TextRange(1)))
        e2.edit("a", TextFieldValue("/quo", TextRange(4)))
        e2.edit("a", TextFieldValue("/quo\n", TextRange(5)))
        assertEquals("quote", e2.blocks[0].type)
        assertEquals("", e2.blocks[0].source)
        assertEquals(1, e2.blocks.size)
        // Taking the "/" away closes it.
        e2.edit("a", TextFieldValue("x ", TextRange(2)))
        e2.edit("a", TextFieldValue("x /", TextRange(3)))
        assertEquals(2, e2.slashAt)
        e2.edit("a", TextFieldValue("x ", TextRange(2)))
        assertNull(e2.slashAt)
    }

    @Test fun theFullLanguageListWithItsSearch() {
        assertEquals(32, NOTE_LANGS.size)
        assertEquals("Shell", langName("sh"))
        assertEquals("TypeScript", langName("ts"))
        assertEquals("Plain text", langName(""))
        assertEquals("brainfuck", langName("brainfuck"))
        assertEquals(listOf("javascript", "typescript"), langMatches("script").map { it.id })
        assertEquals(listOf("c", "cpp", "csharp", "css").sorted(), langMatches("c").map { it.id }.filter { it.startsWith("c") }.sorted())
        assertTrue(langMatches("nothing like it").isEmpty())
        assertEquals("No such language", LANG_NONE)
    }

    @Test fun textSizeStepsAndIsKept() {
        assertEquals(15, NotesFont.step(14, 1))
        assertEquals(13, NotesFont.step(14, -1))
        assertEquals(26, NotesFont.step(26, 1))
        assertEquals(11, NotesFont.step(11, -1))
        assertEquals(14, NotesFont.step(22, 0))
        val kv = HashMap<String, String>()
        val prefs = NotesPrefs({ kv[it] }) { k, v -> if (v == null) kv.remove(k) else kv[k] = v }
        assertEquals(14, prefs.font)
        prefs.font = 18
        assertEquals("18", kv["crundi_notes_font"])
        prefs.font = 14
        assertFalse("the base size is not stored, as the web's", "crundi_notes_font" in kv)
        prefs.setLast("crundi", "n1")
        assertEquals("n1", prefs.last("crundi"))
        assertEquals("n1", kv["crundi_notes_last_crundi"])
        assertNull(prefs.last("other"))
    }

    @Test fun aSelectionTakesChildrenCopiesMovesAndDeletes() {
        val ed = NoteEditor(NotePage("p", "", listOf(
            NoteBlock("a", "p", "one"), NoteBlock("b", "bullet", "two"), NoteBlock("c", "bullet", "kid", level = 1), NoteBlock("d", "p", "four"),
        )))
        ed.toggleSelect("b")
        assertTrue(ed.selecting)
        assertEquals(2, ed.selectedCount())
        assertEquals("2 blocks selected", selectedWords(ed.selectedCount()))
        assertEquals("- two\n  - kid", ed.selectedMarkdown())
        assertTrue(ed.canMoveSelected(-1))
        ed.moveSelected(-1)
        assertEquals(listOf("b", "c", "a", "d"), ed.blocks.map { it.id })
        ed.toggleSelect("d")
        assertNull("not one run: it cannot move", ed.selectedRun())
        ed.deleteSelected()
        assertEquals(listOf("a"), ed.blocks.map { it.id })
        assertFalse(ed.selecting)
        ed.selectAll(); ed.deleteSelected()
        assertEquals("an emptied page keeps one block", 1, ed.blocks.size)
    }

    @Test fun marksAreShownWhileEditing() {
        val src = "a **b** [c](u)"
        val t = NoteText.marked(src)
        assertEquals(src, t.text)
        fun at(i: Int): List<SpanStyle> = t.spanStyles.filter { i >= it.start && i < it.end }.map { it.item }
        assertTrue("the ** in --t3", at(2).any { it.color == DsColors.T3 })
        assertTrue("b bold", at(4).any { it.fontWeight == FontWeight.Bold })
        // A link is --t1 and underlined, as the web's .nt-root a and the chat's (UAT 7c).
        assertTrue("the link's words in --t1, underlined", at(9).any { it.color == DsColors.T1 && it.textDecoration == androidx.compose.ui.text.style.TextDecoration.Underline })
        assertTrue("its address a mark", at(12).any { it.color == DsColors.T3 })
        assertTrue(at(0).isEmpty())
    }

    @Test fun inlineMarkdownLeavesEmptyMarksOut() {
        assertEquals("a   b", inlineMd("a <strong> </strong> b"))
        assertEquals("under", inlineMd("<u>under</u>"))
    }

    @Test fun editedTimeIsTheClockAsTheWebs() {
        val zone = java.time.ZoneId.of("Asia/Karachi")
        val now = java.time.ZonedDateTime.of(2026, 12, 23, 15, 0, 0, 0, zone).toInstant().toEpochMilli()
        fun at(d: Int, h: Int, m: Int) = java.time.ZonedDateTime.of(2026, 12, d, h, m, 0, 0, zone).toInstant().toString()
        assertEquals("14:02", noteWhen(at(23, 14, 2), now, zone))
        assertEquals("Yesterday", noteWhen(at(22, 9, 0), now, zone))
        assertEquals("Monday", noteWhen(at(21, 9, 0), now, zone))
        assertEquals("Mon 14 Dec", noteWhen(at(14, 9, 0), now, zone))
        assertEquals("", noteWhen(null, now, zone))
        assertEquals("", noteWhen("not a time", now, zone))
    }
}
