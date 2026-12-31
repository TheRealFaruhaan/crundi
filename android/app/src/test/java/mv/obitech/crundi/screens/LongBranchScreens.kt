package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.serialization.Serializable
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.GitBranch
import mv.obitech.crundi.api.model.GitGraphRow
import mv.obitech.crundi.api.model.GitRefMark
import mv.obitech.crundi.api.model.GitRefs
import mv.obitech.crundi.api.model.GitRepos
import mv.obitech.crundi.api.model.GitStash
import mv.obitech.crundi.api.model.GitStatus
import mv.obitech.crundi.api.model.GitWorktree
import mv.obitech.crundi.api.model.GitWorktreeRef
import mv.obitech.crundi.api.model.WorktreeKind
import mv.obitech.crundi.api.model.Worktrees
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.LocalWorktrees
import mv.obitech.crundi.ui.shell.NewWorktreeDialog
import mv.obitech.crundi.ui.shell.RemoveWorktreeDialog
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.shell.ShellSheet
import mv.obitech.crundi.ui.shell.WorktreeMenu
import mv.obitech.crundi.ui.shell.WorktreesStore
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workspace.git.GitBranchSheet
import mv.obitech.crundi.ui.workspace.git.GitForm
import mv.obitech.crundi.ui.workspace.git.GitGraphGeometry
import mv.obitech.crundi.ui.workspace.git.GitGraphView
import mv.obitech.crundi.ui.workspace.git.GitRepoView
import mv.obitech.crundi.ui.workspace.git.GitStashSheet
import mv.obitech.crundi.ui.workspace.git.GitTab
import mv.obitech.crundi.ui.workspace.git.GitTabState
import mv.obitech.crundi.ui.workspace.git.GitUi
import mv.obitech.crundi.ui.workspace.git.GitWhere
import mv.obitech.crundi.ui.workspace.git.MemoryGitPrefs
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.robolectric.annotation.Config
import java.time.Instant
import java.time.ZoneId

/**
 * The owner's try (31 Dec): the seed's worktree with a branch of 201 letters (scripts/seed-worktrees.mjs), on a phone
 * 360 and 390 wide, everywhere a branch or a worktree's name is shown: the project sheet's rows, the top bar of the
 * worktree open, its menu, New worktree… with it typed, Remove…, Merge back's question, Clean up's list, the Git tab's
 * head and its "is open in" row, the graph's labels, the branch list and the stash list. Nothing reaches past the
 * screen's edge or scrolls sideways (each dialog, sheet and menu is a root of its own). The pictures go to
 * build/outputs/screens/android-long-<what>-<width>.png.
 */
@OptIn(ExperimentalRoborazziApi::class)
@Config(qualifiers = "w390dp-h844dp-xhdpi")
open class LongBranchScreens : ScreenshotTest() {
    protected open val width = "390"
    @get:Rule val compose = createComposeRule()

    private val long = "very-long-branch-name-".repeat(9) + "end"
    private fun res(n: String) = javaClass.classLoader!!.getResource(n)!!.readText()
    private fun longWt(s: String) = s.replace("fix/upload-size", long)
    private val transport = FakeApi.transport()
        .on("GET /api/worktrees") { ApiResponse(200, longWt(res("worktrees/list.json"))) }
        .on("GET /api/worktrees/remove") { ApiResponse(200, res("worktrees/remove-dirty.json").replace(Regex("\"branch\"\\s*:\\s*\"login-page\""), "\"branch\": \"$long\"")) }
        .on("GET /api/git/refs") { ApiResponse(200, """{"ok":true,"rev":"r1","head":{"branch":"main"},"branches":[{"name":"main","current":true},{"name":"$long"}]}""") }
    private val client = CrundiClient(transport)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)

    @After fun stop() = scope.cancel()

    private val alias = "crundi@upload-77e0a1"
    private fun store() = WorktreesStore(client.worktrees, scope, MemoryGitPrefs()).apply {
        toggle("crundi"); toggleGroup("crundi", WorktreeKind.Worker)
        show("crundi", true)
    }
    private fun data(open: String? = null): ShellData = FakeServices.shellData.copy(
        capabilities = FakeServices.shellData.capabilities + Worktrees.CAP,
        projects = FakeServices.projects.map { if (it.alias == "crundi") it.copy(worktrees = 8) else it },
        currentWorktree = open,
    )

    private fun shell(s: WorktreesStore, d: ShellData, sheet: ShellSheet? = null, over: @Composable () -> Unit = {}) {
        compose.setContent {
            Frame(FakeServices.default(d, transport), Host.None) {
                CompositionLocalProvider(LocalWorktrees provides s) {
                    ShellScaffold(d, Area.Workbench, true, ShellCallbacks(), startSheet = sheet) { DsEmpty("Workbench", icon = "terminal") }
                    over()
                }
            }
        }
    }

    /** Nothing past the right edge, nothing scrolls sideways, in every window on show; and its picture. */
    private fun fits(name: String) {
        compose.waitForIdle()
        captureScreenRoboImage("build/outputs/screens/android-long-$name-$width.png")
        val bad = mutableListOf<String>()
        for (root in compose.onAllNodes(isRoot()).fetchSemanticsNodes()) visit(root, root, bad)
        assertEquals(name, emptyList<String>(), bad)
    }

    private fun visit(root: SemanticsNode, n: SemanticsNode, bad: MutableList<String>) {
        val words = n.config.getOrNull(SemanticsProperties.Text)?.joinToString()?.take(50) ?: n.config.getOrNull(SemanticsProperties.ContentDescription)?.joinToString()?.take(50) ?: "a box"
        n.config.getOrNull(SemanticsProperties.HorizontalScrollAxisRange)?.let { if (it.maxValue() > 0f) bad += "$words scrolls sideways by ${it.maxValue()}" }
        // (Each window's own edge: a dialog, a sheet or a menu is a window of its own.)
        val right = n.positionInRoot.x + n.size.width
        if (right > root.size.width + 1f) bad += "$words reaches ${right - root.size.width} px past the edge"
        n.children.forEach { visit(root, it, bad) }
    }

    @Test fun sheetRows() { shell(store(), data(), ShellSheet.Projects); fits("sheet-rows") }

    @Test fun topBarOpen() { shell(store(), data(open = alias)); fits("top-bar") }

    @Test fun itsMenu() {
        val s = store()
        val t = s.view.value.find(alias)!!
        shell(s, data()) { Box(Modifier.padding(start = 8.dp, top = 150.dp)) { WorktreeMenu("crundi", s.view.value.lists["crundi"], t, open = true, onClose = {}, onAct = {}) } }
        fits("menu")
    }

    @Test fun newWithItTyped() {
        val s = store()
        shell(s, data()) { NewWorktreeDialog("crundi", s.view.value.lists["crundi"], client.worktrees, onMade = {}, onDismiss = {}, git = client.git) }
        compose.onAllNodes(hasSetTextAction()).onFirst().performTextInput(long)
        compose.waitUntil(5_000) { compose.onAllNodes(androidx.compose.ui.test.hasText("next free name", substring = true) or androidx.compose.ui.test.hasText("In ", substring = true)).fetchSemanticsNodes().isNotEmpty() }
        fits("new")
    }

    @Test fun remove() {
        val s = store()
        shell(s, data()) { RemoveWorktreeDialog("crundi", alias, long, client.worktrees, s, onDone = { _, _ -> }, onDismiss = {}) }
        compose.waitUntil(5_000) { compose.onAllNodes(androidx.compose.ui.test.hasText("Remove ", substring = true)).fetchSemanticsNodes().isNotEmpty() }
        fits("remove")
    }

    @Test fun mergeAsk() {
        shell(store(), data()) {
            mv.obitech.crundi.ui.ds.DsAsk(mv.obitech.crundi.ui.ds.DsAskSpec(title = "Merge $long back?", body = "It has uncommitted changes in 2 files.", confirm = "Merge its commits"), onOk = {}, onCancel = {})
        }
        fits("merge")
    }

    @Test fun cleanUp() {
        fun r(j: String) = CrundiJson.decodeFromString(mv.obitech.crundi.api.model.Worktree.serializer(), j)
        val c = mv.obitech.crundi.api.model.WorktreeCleanUp.of(listOf(
            r("""{"alias":"crundi@a","name":"$long","state":"gone","detached":true,"loose":2}"""),
            r("""{"alias":"crundi@b","name":"old-docs","state":"gone","branch":"old-docs","loose":0}"""),
        ))
        shell(store(), data()) { mv.obitech.crundi.ui.ds.DsAsk(mv.obitech.crundi.ui.shell.worktreeCleanUpSpec(c), {}, {}, alt = mv.obitech.crundi.ui.shell.worktreeCleanUpAlt(c)) }
        fits("cleanup")
    }

    // ─── The Git tab of the worktree: its branch is the long one, and so is another worktree's ───
    @Serializable private data class Graph(val rows: List<GitGraphRow> = emptyList())
    private val now = Instant.parse("2026-12-22T13:30:00+05:00")
    private val zone = ZoneId.of("Asia/Karachi")
    private val repo by lazy {
        val r = CrundiJson.decodeFromString<GitRepos>(res("git/repos-one.json")).repos.first()
        r.copy(head = r.head!!.copy(branch = long), worktrees = listOf(GitWorktree(dir = "/home/me/trees/hand/long", short = "../trees/hand/long-but-not-quite-as-long", branch = long)), stashes = 1)
    }
    private fun git(view: String? = null): GitTabState {
        val info = CrundiJson.decodeFromString<GitStatus>(res("git/info-mixed.json"))
        val rows = CrundiJson.decodeFromString<Graph>(res("git-graph/crossing.json")).rows.mapIndexed { i, r ->
            if (i == 0) r.copy(refs = listOf(GitRefMark(long, "branch", current = true, worktree = GitWorktreeRef("/home/me/trees/hand/long", "long")), GitRefMark("origin/$long", "remote"))) else r
        }
        val s = GitTabState(
            project = "trees", loaded = true, repos = listOf(repo), selected = "", views = mapOf("" to GitRepoView(info.copy(head = info.head?.copy(branch = long)))),
            refs = mapOf("" to GitRefs(branches = listOf(GitBranch(long, "aaa", current = true), GitBranch("main", "bbb")))),
            stashes = mapOf("" to listOf(GitStash("s1", "WIP on $long: 4b1d9e0 a commit with a long message too", branch = long, date = "2026-12-22T12:00:00+05:00", files = 3))),
        )
        return if (view == null) s else s.copy(view = view, graph = mapOf("" to GitGraphView(rows, end = true)))
    }
    @Composable private fun Tab(s: GitTabState) = DsTheme {
        GitTab(s, object : GitUi {}, where = { GitWhere(it, now, zone) }, geometry = GitGraphGeometry.parse(res("git/geometry.json")))
    }

    /** The rows under the changes, as the Git tab draws them at the list's foot: the long one among short ones. */
    @Test fun gitWorktreeRows() {
        val wts = listOf(
            GitWorktree(dir = "/x/locked", short = "../../trees/hand/locked", branch = "locked-one"),
            GitWorktree(dir = "/x/long", short = "../../trees/hand/long", branch = long),
            GitWorktree(dir = "/x/w", short = "../data/workers/worktrees/trees/5eed0001-7ee5-4c0d-9a11-000000000001", branch = "pc/trees-pc/5eed0001"),
        )
        compose.setContent { Frame(FakeServices.default(), Host.None) { DsTheme { androidx.compose.foundation.layout.Column(Modifier.padding(horizontal = 12.dp, vertical = 24.dp)) { for (t in wts) mv.obitech.crundi.ui.workspace.git.GitWorktreeLine(t, GitWhere(GitForm.Phone, now, zone)) } } } }
        fits("git-row")
    }
    @Test fun gitChanges() { compose.setContent { Frame(FakeServices.default(), Host.None) { Tab(git()) } }; fits("git-changes") }
    @Test fun gitGraph() { compose.setContent { Frame(FakeServices.default(), Host.None) { Tab(git("graph")) } }; fits("git-graph") }
    @Test fun gitBranches() {
        compose.setContent { Frame(FakeServices.default(), Host.None) { DsTheme { GitBranchSheet(true, {}, git(), repo, object : GitUi {}, GitWhere(GitForm.Phone, now, zone)) } } }
        fits("git-branches")
    }
    @Test fun gitStashes() {
        compose.setContent { Frame(FakeServices.default(), Host.None) { DsTheme { GitStashSheet(true, {}, git(), repo, object : GitUi {}, GitWhere(GitForm.Phone, now, zone)) } } }
        fits("git-stashes")
    }
}

/** The same at 360. */
@Config(qualifiers = "w360dp-h780dp-xhdpi")
class LongBranchScreens360 : LongBranchScreens() { override val width = "360" }
