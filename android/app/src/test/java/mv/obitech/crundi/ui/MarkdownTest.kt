package mv.obitech.crundi.ui

import mv.obitech.crundi.ui.components.Markdown
import org.junit.Assert.assertEquals
import org.junit.Test

/** A message's text, read as the web's md() reads it: lists inside lists, and tables with or without their outer bars. */
class MarkdownTest {
    private fun list(src: String) = (Markdown.parse(src).single() as Markdown.ListBlock).items.map { "${it.depth} ${it.number ?: "-"} ${it.text}" }

    @Test fun aListInsideAListCountsByItself() {
        assertEquals(
            listOf("0 1 Build", "1 - web", "1 - phone", "0 2 Test", "1 1 unit", "1 2 screens", "0 3 Hand over"),
            list("1. Build\n   - web\n   - phone\n2. Test\n   1. unit\n   2. screens\n3. Hand over"),
        )
        // It starts where it says, whatever the numbers after it say.
        assertEquals(listOf("0 4 a", "0 5 b"), list("4. a\n4. b"))
        assertEquals(listOf("0 - one and more", "0 - two"), list("- one\n  and more\n- two"))
        // A numbered list right after a dotted one is another list at the same depth.
        assertEquals(listOf("0 - a", "0 1 b"), list("- a\n1. b"))
    }

    @Test fun tablesAreReadWithOrWithoutTheirOuterBars() {
        val rows = listOf(listOf("Name", "State"), listOf("api", "up"))
        assertEquals(Markdown.Table(rows), Markdown.parse("| Name | State |\n|---|:--:|\n| api | up |").single())
        assertEquals(Markdown.Table(rows), Markdown.parse("Name | State\n--- | ---\napi | up").single())
        // A bar of the text's own.
        assertEquals(Markdown.Table(listOf(listOf("a", "b"), listOf("x | y", ""))), Markdown.parse("| a | b |\n|---|---|\n| x \\| y | |").single())
        // One bar in a sentence is not a table.
        assertEquals(Markdown.Paragraph("a | b\nnext"), Markdown.parse("a | b\nnext").single())
    }
}
