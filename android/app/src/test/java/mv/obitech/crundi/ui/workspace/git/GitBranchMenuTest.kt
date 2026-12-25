package mv.obitech.crundi.ui.workspace.git

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.GitBranch
import mv.obitech.crundi.api.model.GitHead
import mv.obitech.crundi.api.model.GitRefs
import mv.obitech.crundi.api.model.GitRemote
import mv.obitech.crundi.api.model.GitRemoteBranch
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** F223: a branch's row in the branch list has a "…" with the branch's own menu, as the web's, for a branch here and one on the remote. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class GitBranchMenuTest {
    @get:Rule val rule = createComposeRule()

    @Test fun aBranchRowOpensItsMenu() {
        val repo = GitRepo(repo = "", head = GitHead(branch = "main", hash = "aaa"))
        val state = GitTabState(
            repos = listOf(repo), graphs = true, loaded = true,
            refs = mapOf("" to GitRefs(branches = listOf(GitBranch("main", "aaa", current = true), GitBranch("feature/x", "bbb")), remotes = listOf(GitRemote("origin", branches = listOf(GitRemoteBranch("origin/theirs", "ccc")))))),
        )
        val deleted = ArrayList<String>()
        val ui = object : GitUi { override fun branchDelete(repo: String, name: String, hasRemote: Boolean) { deleted += name } }
        var open by mutableStateOf(true)
        rule.setContent { DsTheme { GitBranchSheet(open, { open = false }, state, repo, ui, GitWhere(GitForm.Phone)) } }
        rule.waitForIdle()
        assertEquals("one for each branch", 3, rule.onAllNodesWithContentDescription("More").fetchSemanticsNodes().size)
        rule.onAllNodesWithContentDescription("More")[1].performClick()
        rule.waitForIdle()
        assertFalse("the list is gone, the menu is there", open)
        rule.onNodeWithText("Merge into main…").assertExists()
        rule.onNodeWithText("Delete…").performClick()
        rule.waitForIdle()
        assertEquals(listOf("feature/x"), deleted)
        rule.runOnIdle { open = true }
        rule.waitForIdle()
        rule.onAllNodesWithContentDescription("More")[2].performClick()
        rule.waitForIdle()
        assertEquals(1, rule.onAllNodesWithText("origin/theirs").fetchSemanticsNodes().size)
    }

    private fun upstream(form: GitMenuForm.Upstream): List<String?> {
        val got = ArrayList<String?>()
        rule.setContent { DsTheme { androidx.compose.foundation.layout.Column { GitUpstreamBody(form, {}) { got += it } } } }
        rule.onNodeWithText("Save").performClick()
        rule.waitForIdle()
        return got
    }

    /** A branch that is not on the remote starts on None: Save never makes it follow another's branch, the first of the list. */
    @Test fun aBranchNotOnTheRemoteFollowsNone() = assertEquals(emptyList<String?>(), upstream(GitMenuForm.Upstream("feature/x", null, "origin/feature/x", listOf("origin/dev", "origin/main"))))

    @Test fun aBranchOnTheRemoteIsOfferedItsOwn() = assertEquals(listOf<String?>("origin/x"), upstream(GitMenuForm.Upstream("x", null, "origin/x", listOf("origin/dev", "origin/x"))))

    /** One it follows that is gone there stays chosen, and says so. */
    @Test fun aGoneUpstreamStays() {
        assertEquals(emptyList<String?>(), upstream(GitMenuForm.Upstream("x", "origin/x", "origin/x", listOf("origin/dev"))))
        rule.onNodeWithText("origin/x, no longer there").assertExists()
    }
}
