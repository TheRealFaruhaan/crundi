package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.GitError
import mv.obitech.crundi.api.model.GitFileDiff
import mv.obitech.crundi.api.model.GitRepos
import mv.obitech.crundi.api.model.GitStatus
import mv.obitech.crundi.api.model.GitStash
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.workspace.git.GitDiffScreen
import mv.obitech.crundi.ui.workspace.git.GitDiffView
import mv.obitech.crundi.ui.workspace.git.GitForm
import mv.obitech.crundi.ui.workspace.git.GitRepoView
import mv.obitech.crundi.ui.workspace.git.GitStashSheet
import mv.obitech.crundi.ui.workspace.git.GitTab
import mv.obitech.crundi.ui.workspace.git.GitTabState
import mv.obitech.crundi.ui.workspace.git.GitUi
import mv.obitech.crundi.ui.workspace.git.GitWhere
import mv.obitech.crundi.ui.workspace.git.gitFileMenu
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.robolectric.annotation.Config
import java.time.Instant
import java.time.ZoneId

/**
 * STEP 5 on Android: a part of the changes stashed alone (`git-stash-parts`). Drawn on the phone, the whole screen
 * (menus and sheets are windows of their own): the list with both headings' Stash, a changed file's menu, and
 * Stashes with the choice; with the presses each makes and what shows without the capability. The review copies the
 * pictures to docs/build/next-4/shots/android-stash-{list,menu,sheet}.png.
 */
@OptIn(ExperimentalRoborazziApi::class)
@Config(qualifiers = "+w390dp-h844dp")
class StashPartsScreens : ScreenshotTest() {
    @get:Rule val compose = createComposeRule()

    private inline fun <reified T> model(name: String): T = CrundiJson.decodeFromString(javaClass.classLoader!!.getResource("git/$name.json")!!.readText())
    private val now = Instant.parse("2026-12-22T13:30:00+05:00")
    private val zone = ZoneId.of("Asia/Karachi")
    private val info: GitStatus = model("info-mixed")
    private val repo = model<GitRepos>("repos-one").repos.first().copy(name = "demo", counts = info.counts!!, stashes = 1)
    private val stashes = listOf(GitStash(hash = "5f1e2d3", message = "Before trying again", branch = "dev", date = "2026-12-22T11:10:00+05:00", files = 2))

    private fun state(parts: Boolean = true) = GitTabState(
        project = "crundi", loaded = true, repos = listOf(repo), selected = "", stashParts = parts,
        views = mapOf("" to GitRepoView(info)), stashes = mapOf("" to stashes),
    )

    /** What the screens asked. */
    private class Asked : GitUi {
        val said = mutableListOf<String>()
        override fun stashPart(repo: String, staged: Boolean, files: List<String>?) { said += "part:$repo:$staged:${files.orEmpty().joinToString(",")}" }
        override fun stashSave(repo: String, message: String, untracked: Boolean, what: String?) { said += "save:$repo:$message:$untracked:$what" }
    }

    private val where = { _: GitForm -> GitWhere(GitForm.Phone, now, zone) }

    private fun draw(content: @Composable () -> Unit) = compose.setContent { Frame(FakeServices.default(), Host.None, content) }
    private fun save(name: String) { compose.waitForIdle(); captureScreenRoboImage("build/outputs/screens/$name.png") }
    private fun count(label: String) = compose.onAllNodes(hasContentDescription(label)).fetchSemanticsNodes().size

    @Test fun theListHasAStashOnBothHeadings() {
        val ui = Asked()
        draw { GitTab(state(), ui, where = where) }
        compose.waitForIdle()
        assertEquals(1, count("Stash the staged files"))
        assertEquals(1, count("Stash these changes"))
        save("android-stash-list")
        // One press stashes that part, no question.
        compose.onNode(hasContentDescription("Stash the staged files")).performClick()
        compose.onNode(hasContentDescription("Stash these changes")).performClick()
        assertEquals(listOf("part::true:", "part::false:"), ui.said)
    }

    @Test fun withoutTheCapabilityNothingIsShown() {
        draw { GitTab(state(parts = false), Asked(), where = where) }
        compose.waitForIdle()
        assertEquals(0, count("Stash the staged files"))
        assertEquals(0, count("Stash these changes"))
        // Today's headings are as they were.
        assertEquals(1, count("Unstage all")); assertEquals(1, count("Stage all"))
    }

    @Test fun aChangedFilesMenu() {
        val f = info.files.first { it.file == "src/webapp.js" && !it.staged }
        val ui = Asked()
        draw {
            GitTab(state(), ui, where = where)
            DsActionMenu(true, {}, gitFileMenu(state(), repo, f, ui, "/home/me/demo/src/webapp.js"), title = "webapp.js", phone = true)
        }
        save("android-stash-menu")
        compose.onNode(hasText("Stash this file")).performClick()
        assertEquals(listOf("part::false:src/webapp.js"), ui.said)
    }

    @Test fun theOpenDiffsMenuStashesTheFileOfItsPart() {
        val ui = Asked()
        val d: GitFileDiff = model("diff-words")
        var of by androidx.compose.runtime.mutableStateOf("work")
        draw { Box { GitDiffScreen(state().copy(diff = GitDiffView("", "src/a.js", of, data = d, loading = false)), ui, GitWhere(GitForm.Phone, now, zone), 390.dp) } }
        compose.onNode(hasContentDescription("More")).performClick()
        compose.onNode(hasText("Stash this file")).performClick()
        compose.waitForIdle()
        of = "index"
        compose.waitForIdle()
        compose.onNode(hasContentDescription("More")).performClick()
        compose.onNode(hasText("Stash this file")).performClick()
        assertEquals(listOf("part::false:src/a.js", "part::true:src/a.js"), ui.said)
    }

    @Test fun stashesWithTheChoice() {
        val ui = Asked()
        draw { Box { GitStashSheet(true, {}, state(), repo, ui, GitWhere(GitForm.Phone, now, zone)) } }
        compose.waitForIdle()
        for (c in listOf("Everything", "Staged", "Not staged")) assertEquals(c, 1, compose.onAllNodes(hasText(c)).fetchSemanticsNodes().size)
        // Everything first, with the new files' tick.
        assertEquals(1, compose.onAllNodes(hasText("git does not track yet", substring = true)).fetchSemanticsNodes().size)
        save("android-stash-sheet")
        // A part: no tick, and the part is what is sent.
        compose.onNode(hasText("Staged")).performClick()
        compose.waitForIdle()
        assertEquals(0, compose.onAllNodes(hasText("git does not track yet", substring = true)).fetchSemanticsNodes().size)
        compose.onAllNodes(hasText("Stash")).onFirst().performClick()
        assertEquals(listOf("save:::false:staged"), ui.said)
    }

    @Test fun withOnePartThereIsNoChoice() {
        val ui = Asked()
        val one = repo.copy(counts = repo.counts.copy(files = 3, unstaged = 0, untracked = 0))
        draw { Box { GitStashSheet(true, {}, state().copy(repos = listOf(one)), one, ui, GitWhere(GitForm.Phone, now, zone)) } }
        compose.waitForIdle()
        assertEquals(0, compose.onAllNodes(hasText("Everything")).fetchSemanticsNodes().size)
        compose.onAllNodes(hasText("Stash")).onFirst().performClick()
        assertEquals(listOf("save:::false:null"), ui.said)
    }

    @Test fun overlapShowsTheServersWordsAndTheFiles() {
        val e: GitError = model<GitError>("stash-overlap").copy(act = "stash-save")
        draw { GitTab(state().copy(failures = mapOf("" to e)), Asked(), where = where) }
        compose.waitForIdle()
        assertTrue(compose.onAllNodes(hasText(e.error)).fetchSemanticsNodes().isNotEmpty())
        // Each file of the refusal is listed under the words (src/a.js is also a row of the list).
        assertTrue(compose.onAllNodes(hasText("run.js", substring = true)).fetchSemanticsNodes().size >= 2)
        save("android-stash-overlap")
    }
}
