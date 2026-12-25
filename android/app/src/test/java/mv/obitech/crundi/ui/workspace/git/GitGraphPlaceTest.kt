package mv.obitech.crundi.ui.workspace.git

import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollToIndex
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F189: after the graph was scrolled, a search, Clear the search or another branch filter opens its rows at the top,
 * never at the old list's place (that list, leaving the screen, used to keep its place again after openGraph forgot it).
 * The tab coming back keeps the place of the same opening (A18).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class GitGraphPlaceTest {
    @get:Rule val rule = createComposeRule()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    @After fun stop() = scope.cancel()

    private fun page(name: String, n: Int) =
        """{"ok":true,"rev":"r","cursor":null,"rows":[${(0 until n).joinToString(",") { """{"hash":"$name$it","subject":"$name subject $it"}""" }}]}"""

    private fun shown(text: String) = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    @Test fun aSearchOrAFilterOpensAtTheTop() {
        val t = FakeTransport().on("GET /api/git/repos", GitFx.git("repos-one")).on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/graph") { r -> ApiResponse(200, when { r.query["q"] != null -> page("found", 80); r.query["refs"] != null -> page("dev", 80); else -> page("all", 80) }) }
        val s = GitTabStore(CrundiClient(t).git, "crundi", scope, setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH))
        val outside = object : GitOutside {
            override fun launch(block: suspend () -> Unit) { scope.launch { block() } }
            override fun copy(text: String, what: String) {}
            override fun openFile(path: String) {}
            override fun showInFiles(dir: String) {}
        }
        val ui = StoreGitUi(s, outside)
        val geometry = GitGraphGeometry.parse(GitFx.text("git/geometry.json"))
        var shownTab by androidx.compose.runtime.mutableStateOf(true)
        rule.setContent {
            val st by s.state.collectAsState()
            val repo = st.repos.firstOrNull()
            DsTheme { if (repo != null && shownTab) GitGraphScreen(st, repo, ui, GitWhere(GitForm.Phone), geometry) }
        }
        rule.runOnIdle { scope.launch { s.refresh() } }
        rule.waitUntil(10_000) { shown("all subject 0") }

        fun scrollTo(i: Int, then: String) {
            rule.onNode(hasScrollToIndexAction()).performScrollToIndex(i)
            rule.waitUntil(5_000) { shown(then) }
        }
        fun open(refs: List<String> = emptyList(), search: String = "", first: String) {
            rule.runOnIdle { s.openGraph("", refs, search) }
            rule.waitUntil(10_000) { shown(first) }
            rule.onNodeWithText(first).assertIsDisplayed()
        }

        scrollTo(60, "all subject 60")
        open(search = "login", first = "found subject 0")
        scrollTo(70, "found subject 69")
        open(first = "all subject 0")
        scrollTo(50, "all subject 50")
        open(refs = listOf("dev"), first = "dev subject 0")

        // The same opening, away and back (A18): its place is kept.
        scrollTo(40, "dev subject 40")
        rule.runOnIdle { shownTab = false }
        rule.waitUntil(5_000) { !shown("dev subject 40") }
        rule.runOnIdle { shownTab = true }
        rule.waitUntil(5_000) { shown("dev subject 40") }
        rule.onNodeWithText("dev subject 40").assertIsDisplayed()
        assert(!shown("dev subject 0")) { "back at the top, not where it was" }
    }
}
