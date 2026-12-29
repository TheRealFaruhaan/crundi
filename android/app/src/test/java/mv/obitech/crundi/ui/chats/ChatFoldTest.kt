package mv.obitech.crundi.ui.chats

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Card 14802f66d1d1d1d2 on Android: a message sent to Claude of more than 10 drawn lines shows its first 6 and
 * "Show more" (ChatFold.kt), the same numbers and words as the web. 10 lines stays whole, 11 folds; drawn lines,
 * not characters (a paragraph that wraps, and the same one wide enough); the open state is the chat's and survives an
 * update; the whole text is there to copy; Claude's answers never fold; the control is a 44 high button with
 * expand and collapse for a screen reader.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp")
class ChatFoldTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun lines(n: Int, w: String = "") = (1..n).joinToString("\n") { "Line $it$w" }
    private val paragraph = "A paragraph of one line that wraps. ".repeat(16).trim()

    private var open by mutableStateOf(emptySet<String>())
    private var width by mutableStateOf(360.dp)
    private var entries by mutableStateOf(emptyList<ChatEntry>())

    private val actions = object : EntryActions {
        override fun toggle(id: String) { open = if (id in open) open - id else open + id }
    }

    private fun show(vararg e: ChatEntry) {
        entries = e.toList()
        compose.setContent {
            CrundiTheme {
                Column(Modifier.requiredWidth(width)) { for (x in entries) ChatEntryView(x, "c1", open, actions) }
            }
        }
        compose.waitForIdle()
    }

    private fun user(id: String, text: String) = ChatEntry(id, "user", text = text)
    private fun has(text: String) = compose.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()
    private fun heightOf(text: String): Dp = compose.onNodeWithText(text, substring = true).getBoundsInRoot().let { it.bottom - it.top }

    @Test fun tenLinesStayWholeElevenFoldToSix() {
        // One composition per test: both side by side, told apart by their words.
        show(user("ten", lines(10)), user("eleven", lines(11, " more")))
        assertEquals("10 drawn lines: no control; 11: Show more, once", 1, compose.onAllNodes(hasText(ChatFold.MORE)).fetchSemanticsNodes().size)
        val ten = heightOf("Line 1\n")
        val six = heightOf("Line 1 more\n")
        // Six of ten lines' height, give or take a pixel.
        assertEquals((ten.value * 6 / 10), six.value, 1.5f)
    }

    @Test fun drawnLinesNotCharacters() {
        width = 360.dp
        show(user("p", paragraph))
        assertTrue("a paragraph of one line that wraps past 10 lines folds", has(ChatFold.MORE))
        width = 2400.dp
        compose.waitForIdle()
        assertFalse("the same, wide enough to be 10 lines or fewer, stays whole", has(ChatFold.MORE))
    }

    @Test fun openedItStaysOpenThroughAnUpdate() {
        show(user("long", lines(30)), user("short", "Hi"))
        compose.onNodeWithText(ChatFold.MORE).performClick()
        compose.waitForIdle()
        assertTrue(has(ChatFold.LESS))
        assertTrue(ChatFold.key("long") in open)
        entries = entries + ChatEntry("a1", "assistant-text", text = "An answer")
        compose.waitForIdle()
        assertTrue("still open after a new message", has(ChatFold.LESS))
        compose.onNodeWithText(ChatFold.LESS).performClick()
        compose.waitForIdle()
        assertTrue(has(ChatFold.MORE))
    }

    @Test fun theWholeTextIsThereToCopy() {
        show(user("long", lines(30)))
        // The text laid out under the fold is the whole message: what select-all copies.
        val node = compose.onNodeWithText("Line 1\n", substring = true).fetchSemanticsNode()
        val all = node.config.getOrNull(SemanticsProperties.Text)?.joinToString("") { it.text }
        assertEquals(lines(30), all)
    }

    @Test fun claudesAnswersNeverFold() {
        show(ChatEntry("a", "assistant-text", text = lines(40)))
        assertFalse(has(ChatFold.MORE))
    }

    @Test fun theControlIsAButtonToAFinger() {
        show(user("long", lines(30)))
        compose.onNodeWithText(ChatFold.MORE).assertHeightIsAtLeast(0.dp)
        val btn = compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.Expand))
        btn.assertHeightIsAtLeast(44.dp)
        btn.performClick()
        compose.waitForIdle()
        compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.Collapse)).assertExists()
    }

    /**
     * F28: whether it folds is whether it is drawn on more than 10 lines, at any width. The text as drawn (its own
     * layout, read from the Text) against Show more, over widths and lengths round 10 lines.
     */
    @Test fun itFoldsExactlyWhenDrawnOnMoreThanTenLines() {
        // Words of mixed length, so line ends fall in many places.
        val pool = "fold a measure width sample line of test the bubble word is long enough to wrap".split(' ')
        fun text(k: Int) = (0 until k).joinToString(" ") { pool[(it * 7) % pool.size] }
        show(user("w", text(5)))
        val wrong = mutableListOf<String>()
        var cases = 0
        var k = 40
        fun drawnAt(words: Int): Pair<Int, Boolean>? {
            entries = listOf(user("w", text(words)))
            compose.waitForIdle()
            val node = compose.onNodeWithText(pool[0], substring = true).fetchSemanticsNode()
            val got = mutableListOf<androidx.compose.ui.text.TextLayoutResult>()
            node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(got)
            val drawn = got.firstOrNull()?.lineCount ?: return null
            return drawn to has(ChatFold.MORE)
        }
        for (w in 300..372 step 2) {
            width = w.dp
            // Back to below 9 lines, then word by word up past 12: every count round the edge, at this width.
            while (k > 5 && (drawnAt(k)?.first ?: 0) >= 9) k -= 4
            while (true) {
                val (drawn, folded) = drawnAt(k) ?: break
                if (drawn in 9..12) {
                    cases++
                    if (folded != (drawn > ChatFold.OVER)) wrong += "w=${w}dp words=$k drawn=$drawn folded=$folded"
                }
                if (drawn > 12) break
                k++
            }
        }
        assertTrue("cases round 10 lines were measured ($cases)", cases > 200)
        assertTrue("folded exactly when drawn on more than ${ChatFold.OVER} lines; wrong in ${wrong.size} of $cases: ${wrong.take(8)}", wrong.isEmpty())
    }
}
