package mv.obitech.crundi.ui.workspace.git

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.text.TextLayoutResult
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.GitWorktree
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The owner's try (31 Dec): "<branch> is open in <place>" under the changes, with a branch of 198 letters. One text cut at
 * its start lost the branch's beginning; as on the web (`.gt-wt__b`) the branch is its own text, at most 55 % of the row,
 * cut at its end; "is open in" stays whole; the place keeps the rest, cut at its start; nothing goes past the row; and
 * TalkBack reads the row as one, with the full names.
 */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h800dp-xhdpi")
class GitWorktreeLineTest {
    @get:Rule val rule = createComposeRule()

    private val long = "very-long-branch-name-".repeat(9)
    private val place = "../a-folder-with-a-long-name-for-the-worktree"

    private fun layoutOf(text: String): TextLayoutResult {
        val got = mutableListOf<TextLayoutResult>()
        rule.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action?.invoke(got)
        return got.single()
    }

    private fun check(form: GitForm) {
        rule.setContent { DsTheme { Box(Modifier.fillMaxWidth()) { GitWorktreeLine(GitWorktree(dir = "/home/me/x", short = place, branch = long), GitWhere(form)) } } }
        rule.waitForIdle()
        val row = rule.onNode(isRoot()).fetchSemanticsNode().boundsInRoot
        val b = rule.onNodeWithText(long, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val words = rule.onNodeWithText("is open in", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val p = rule.onNodeWithText(place, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        assertTrue("the branch takes at most 55 %: $b of $row", b.width <= row.width * 0.55f + 1f)
        assertTrue("the branch ends in …", layoutOf(long).isLineEllipsized(0))
        assertFalse("\"is open in\" stays whole", layoutOf("is open in").isLineEllipsized(0))
        assertTrue("branch, words, place in that order: $b $words $p", words.left >= b.right && p.left >= words.right)
        assertTrue("the place is inside the row and keeps some room: $p of $row", p.right <= row.right + 1f && p.width >= 24f)
        // One row for TalkBack, with the names whole.
        val one = rule.onNodeWithText(long).fetchSemanticsNode()
        assertEquals(listOf(long, "is open in", place), one.config[SemanticsProperties.Text].map { it.text })
    }

    @Test fun onThePhone() = check(GitForm.Phone)
    @Test fun wide() = check(GitForm.Wide)
}
