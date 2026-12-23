package mv.obitech.crundi.ui.planning

import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.NoteBlock
import mv.obitech.crundi.api.model.NotePage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Spec 7c, 3.1: a nested page (levels and folds, as the web writes them and
 * src/notes-store.js keeps them) goes through a load and a save on the phone
 * unchanged, and the phone nests, folds and moves blocks by the web's rules.
 */
class NotesNestingTest {
    // A page as the server sends it: three deep, the middle one folded, a heading between.
    private val json = """
        {"id":"p","title":"Plan","version":4,"blocks":[
          {"id":"a","type":"bullet","text":"Release"},
          {"id":"b","type":"bullet","text":"Before tagging","level":1,"folded":true},
          {"id":"c","type":"todo","text":"Fast-forward dev","level":2,"checked":true},
          {"id":"d","type":"p","text":"Why: the tag is main's","level":2},
          {"id":"e","type":"number","text":"After","level":1},
          {"id":"f","type":"h2","text":"Notes"},
          {"id":"g","type":"number","text":"One"}
        ]}
    """.trimIndent()

    private fun load() = NoteEditor(CrundiJson.decodeFromString(NotePage.serializer(), json))
    private fun levels(ed: NoteEditor) = ed.blocks.map { it.depth }

    @Test fun levelAndFoldedSurviveALoadAndASave() {
        val ed = load()
        // A save with nothing changed writes what was loaded.
        val out = CrundiJson.encodeToJsonElement(ed.toBlocks()).jsonArray.map { it.jsonObject }
        fun lv(o: JsonObject) = o["level"]?.jsonPrimitive?.int ?: 0
        fun fd(o: JsonObject) = o["folded"]?.jsonPrimitive?.content == "true"
        assertEquals(listOf(0, 1, 2, 2, 1, 0, 0), out.map(::lv))
        assertEquals(listOf(false, true, false, false, false, false, false), out.map(::fd))
        assertEquals(true, out[2]["checked"]?.jsonPrimitive?.content == "true")
        // And an edit elsewhere keeps them too.
        ed.focus("g"); ed.edit("g", TextFieldValue("One more", TextRange(8)))
        assertEquals(listOf(0, 1, 2, 2, 1, 0, 0), ed.toBlocks().map { it.level })
        assertEquals(listOf("b"), ed.toBlocks().filter { it.folded }.map { it.id })
    }

    @Test fun aKindThatDoesNotNestSavesNoLevel() {
        val ed = NoteEditor(NotePage("p", blocks = listOf(NoteBlock("a", "bullet", "x"), NoteBlock("b", "bullet", "y", level = 1, folded = true))))
        ed.turnInto("b", "h3")
        val b = ed.toBlocks()[1]
        assertEquals(0, b.level); assertFalse(b.folded)
    }

    @Test fun foldedChildrenAreHidden() {
        val ed = load()
        assertEquals(listOf(false, false, true, true, false, false, false), ed.hidden().toList())
        ed.toggleFold("b")
        assertTrue(ed.hidden().none { it })
        assertTrue(ed.dirty)
    }

    @Test fun indentAtMostOneBelowTheBlockAbove() {
        val ed = load()
        assertFalse("the first block has nothing to nest under", ed.canNest("a", false))
        assertFalse("a heading does not nest", ed.canNest("f", false))
        // Outdent takes the children with it.
        assertTrue(ed.nest("b", true))
        assertEquals(listOf(0, 0, 1, 1, 1, 0, 0), levels(ed))
    }

    @Test fun outdentAndIndentMoveTheBlockWithItsChildren() {
        val ed = NoteEditor(NotePage("p", blocks = listOf(
            NoteBlock("a", "bullet", "a"), NoteBlock("b", "bullet", "b", level = 1), NoteBlock("c", "bullet", "c", level = 2), NoteBlock("d", "bullet", "d", level = 1),
        )))
        assertTrue(ed.nest("b", true))
        assertEquals(listOf(0, 0, 1, 1), levels(ed))
        // "d" sits under "b" now, so it goes back in with it.
        assertTrue(ed.nest("b", false))
        assertEquals(listOf(0, 1, 2, 2), levels(ed))
        assertFalse("two below the block above is too deep", ed.canNest("c", false))
    }

    @Test fun indentUnderAFoldedBlockOpensIt() {
        val ed = NoteEditor(NotePage("p", blocks = listOf(
            NoteBlock("a", "bullet", "a", folded = true), NoteBlock("b", "bullet", "b", level = 1), NoteBlock("c", "bullet", "c"),
        )))
        assertTrue(ed.nest("c", false))
        assertFalse(ed.blocks[0].folded)
        assertEquals(listOf(0, 1, 1), levels(ed))
    }

    @Test fun enterUnderAParentMakesItsFirstChildAndAfterAFoldedOneGoesPastIt() {
        val ed = load()
        // "a" shows its children: the new block is its first child.
        ed.focus("a"); ed.edit("a", TextFieldValue("Release\n", TextRange(8)))
        assertEquals(1, ed.blocks[1].depth); assertEquals("bullet", ed.blocks[1].type)
        // "b" is folded: the new block comes after its children, level with it.
        val ed2 = load()
        ed2.focus("b"); ed2.edit("b", TextFieldValue("Before tagging\n", TextRange(15)))
        assertEquals(listOf("a", "b", "c", "d"), ed2.blocks.take(4).map { it.id })
        assertEquals(1, ed2.blocks[4].depth); assertEquals(ed2.blocks[4].id, ed2.focused)
    }

    @Test fun enterOnAnEmptyNestedBlockStepsOut() {
        val ed = NoteEditor(NotePage("p", blocks = listOf(NoteBlock("a", "bullet", "a"), NoteBlock("b", "bullet", "", level = 1))))
        ed.focus("b"); ed.edit("b", TextFieldValue("\n", TextRange(1)))
        assertEquals(2, ed.blocks.size)
        assertEquals(listOf(0, 0), levels(ed))
        assertEquals("bullet", ed.blocks[1].type)
    }

    @Test fun backspaceAtTheStartOfANestedParagraphStepsOut() {
        val ed = NoteEditor(NotePage("p", blocks = listOf(NoteBlock("a", "bullet", "a"), NoteBlock("b", "p", "b", level = 1))))
        assertTrue(ed.backspaceAtStart("b"))
        assertEquals(listOf("a", "b"), ed.blocks.map { it.source })
        assertEquals(listOf(0, 0), levels(ed))
    }

    @Test fun moveDuplicateAndDeleteTakeTheChildren() {
        val ed = load()
        // "b" with "c" and "d" goes below "e", its level.
        ed.move("b", 1)
        assertEquals(listOf("a", "e", "b", "c", "d", "f", "g"), ed.blocks.map { it.id })
        ed.move("b", -1)
        assertEquals(listOf("a", "b", "c", "d", "e", "f", "g"), ed.blocks.map { it.id })
        ed.duplicate("b")
        assertEquals(10, ed.blocks.size)
        assertEquals(listOf(1, 2, 2), ed.blocks.subList(4, 7).map { it.depth })
        ed.delete("b")
        assertEquals(7, ed.blocks.size)
        assertFalse(ed.blocks.any { it.id == "b" || it.id == "c" || it.id == "d" })
    }

    @Test fun numbersCountEachLevelOnItsOwn() {
        val ed = NoteEditor(NotePage("p", blocks = listOf(
            NoteBlock("a", "number", "a"), NoteBlock("b", "number", "b", level = 1), NoteBlock("c", "number", "c", level = 1),
            NoteBlock("d", "p", "under", level = 1), NoteBlock("e", "number", "e"), NoteBlock("f", "h2", "x"), NoteBlock("g", "number", "g"),
        )))
        assertEquals(listOf(1, 1, 2, 0, 2, 0, 1), ed.numbers().toList())
    }
}
