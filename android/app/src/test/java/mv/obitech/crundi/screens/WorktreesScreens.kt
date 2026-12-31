package mv.obitech.crundi.screens

import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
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
import mv.obitech.crundi.ui.workspace.git.MemoryGitPrefs
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The worktrees under each project (docs/build/next-4.md E), on the shared fixtures (the worktrees folder of the test resources): the phone's
 * project sheet with the rows and a group open, the tablet's names list with a worktree open (its row lit, its branch in
 * the top bar), a worktree's menu, New worktree… with a branch typed, and Remove… on a worktree with changes.
 * The whole screen is drawn (dialogs, sheets and menus are windows of their own); the review copies them to
 * docs/build/next-4/shots/android-*.png.
 */
@OptIn(ExperimentalRoborazziApi::class)
class WorktreesScreens : ScreenshotTest() {
    @get:Rule val compose = createComposeRule()

    private fun fx(n: String) = javaClass.classLoader!!.getResource("worktrees/$n.json")!!.readText()
    private val transport = FakeApi.transport()
        .on("GET /api/worktrees") { ApiResponse(200, fx("list")) }
        // The plan of the row asked about (the shared fixture's branch is another's), as the PC's picture scene does.
        .on("GET /api/worktrees/remove") { ApiResponse(200, fx("remove-dirty").replace(Regex("\"branch\"\\s*:\\s*\"login-page\""), "\"branch\": \"fix/upload-size\"")) }
        // F101: the branches New worktree offers: main (here) and login-page (in a folder) are not free.
        .on("GET /api/git/refs") { ApiResponse(200, REFS) }
    private val client = CrundiClient(transport)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)

    @After fun stop() = scope.cancel()

    /** The store with crundi's list read, its rows open and the PCs' group open. */
    private fun store() = WorktreesStore(client.worktrees, scope, MemoryGitPrefs()).apply {
        toggle("crundi"); toggleGroup("crundi", WorktreeKind.Worker)
        show("crundi", true)
        assertEquals("the list is read before the picture", 8, view.value.lists["crundi"]?.worktrees?.size)
    }

    private fun data(open: String? = null) = FakeServices.shellData.copy(
        capabilities = FakeServices.shellData.capabilities + Worktrees.CAP,
        projects = FakeServices.projects.map { if (it.alias == "crundi") it.copy(worktrees = 8) else it },
        currentWorktree = open,
    )

    private fun draw(s: WorktreesStore, d: ShellData, sheet: ShellSheet? = null, over: @Composable () -> Unit = {}) = compose.setContent {
        Frame(FakeServices.default(d, transport), Host.None) {
            CompositionLocalProvider(LocalWorktrees provides s) {
                ShellScaffold(d, Area.Workbench, true, ShellCallbacks(), startSheet = sheet) { DsEmpty("Workbench", icon = "terminal") }
                over()
            }
        }
    }

    private fun save(name: String) { compose.waitForIdle(); captureScreenRoboImage("build/outputs/screens/$name.png") }

    @Test
    fun sheetRows() {
        draw(store(), data(), ShellSheet.Projects)
        save("android-wt-sheet-rows")
    }

    @Test
    @Config(qualifiers = "+w1280dp-h800dp-land-mdpi")
    fun namesRowsWithOneOpen() {
        ApplicationProvider.getApplicationContext<Context>().getSharedPreferences("shell", Context.MODE_PRIVATE).edit().putBoolean("names", true).commit()
        draw(store(), data(open = "crundi@upload-77e0a1"))
        // Its row lit and its branch in the top bar: twice on screen.
        compose.waitForIdle()
        assertEquals(2, compose.onAllNodes(hasText("fix/upload-size")).fetchSemanticsNodes().size)
        save("android-wt-names-open")
    }

    @Test
    @Config(qualifiers = "+w1280dp-h800dp-land-mdpi")
    fun aWorktreesMenu() {
        ApplicationProvider.getApplicationContext<Context>().getSharedPreferences("shell", Context.MODE_PRIVATE).edit().putBoolean("names", true).commit()
        val s = store()
        val t = s.view.value.find("crundi@upload-77e0a1")!!
        draw(s, data()) {
            Box(Modifier.padding(start = 40.dp, top = 150.dp)) { WorktreeMenu("crundi", s.view.value.lists["crundi"], t, open = true, onClose = {}, onAct = {}) }
        }
        save("android-wt-menu")
    }

    @Test
    fun newWorktree() {
        val s = store()
        draw(s, data()) { NewWorktreeDialog("crundi", s.view.value.lists["crundi"], client.worktrees, onMade = {}, onDismiss = {}) }
        compose.onAllNodes(hasSetTextAction()).onFirst().performTextInput("login-page")
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("next free name", substring = true)).fetchSemanticsNodes().isNotEmpty() }
        save("android-wt-new")
        // F90: both notes stand off their field by the gap under a field (8, clear of the focus ring), and the last
        // one off the foot's buttons. Bounds in the sheet, the same window as the fields.
        val field = compose.onAllNodes(hasSetTextAction()).onFirst().getUnclippedBoundsInRoot()
        val at = compose.onNode(hasText("next free name", substring = true)).getUnclippedBoundsInRoot()
        assertTrue("the folder line (${at.top}) is 8 under its field (${field.bottom})", at.top - field.bottom >= DsDimens.S2 - 0.5.dp)
        val fromField = compose.onAllNodes(hasSetTextAction())[1].getUnclippedBoundsInRoot()
        val note = compose.onNode(hasText("A branch, tag or commit", substring = true)).getUnclippedBoundsInRoot()
        assertTrue("From's note (${note.top}) is 8 under its field (${fromField.bottom})", note.top - fromField.bottom >= DsDimens.S2 - 0.5.dp)
        val cancel = compose.onNode(hasText("Cancel")).getUnclippedBoundsInRoot()
        assertTrue("From's note (${note.bottom}) does not sit on the buttons (${cancel.top})", cancel.top - note.bottom > DsDimens.S1 + 1.dp)
    }

    /** A refusal is said under the Branch field, in the folder line's place (as the web's .ds-dlg__err). */
    /**
     * F101: the free branches as picks under Branch, as the web's: git refs read once as it opens, nothing more while
     * typing, and a press puts the branch in. An older server (no refs): no picks, nothing said.
     */
    @Test
    fun newWorktreePicks() {
        val s = store()
        draw(s, data()) { NewWorktreeDialog("crundi", s.view.value.lists["crundi"], client.worktrees, onMade = {}, onDismiss = {}, git = client.git) }
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("feature/search")).fetchSemanticsNodes().isNotEmpty() }
        for (b in listOf("feature/search", "fix/typo-in-readme", "release/next")) assertEquals(b, 1, compose.onAllNodes(hasText(b)).fetchSemanticsNodes().size)
        save("android-wt-new-picks")
        val refs = { transport.requests.count { it.path == "/api/git/refs" } }
        assertEquals("read once as it opens", 1, refs())
        compose.onAllNodes(hasSetTextAction()).onFirst().performTextInput("zz")
        compose.waitForIdle()
        assertEquals("nothing asked while typing", 1, refs())
        compose.onNode(hasText("fix/typo-in-readme")).performClick()
        compose.waitForIdle()
        assertEquals(1, compose.onAllNodes(hasSetTextAction() and hasText("fix/typo-in-readme")).fetchSemanticsNodes().size)
        // main (here) and login-page (in a folder) are not free.
        assertEquals(listOf("feature/search", "fix/typo-in-readme", "release/next"), mv.obitech.crundi.ui.shell.worktreeFreeBranches(mv.obitech.crundi.api.CrundiJson.decodeFromString(mv.obitech.crundi.api.model.GitRefs.serializer(), REFS)))
    }

    @Test
    fun newWorktreeRefused() {
        val s = store()
        draw(s, data()) { NewWorktreeDialog("crundi", s.view.value.lists["crundi"], client.worktrees, onMade = {}, onDismiss = {}) }
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("In ", substring = true)).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(hasText("Create")).performClick()
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("A branch name is needed")).fetchSemanticsNodes().isNotEmpty() }
        assertEquals("the folder line gives way", 0, compose.onAllNodes(hasText("In ", substring = true)).fetchSemanticsNodes().size)
        val field = compose.onAllNodes(hasSetTextAction()).onFirst().getUnclippedBoundsInRoot()
        val err = compose.onNode(hasText("A branch name is needed")).getUnclippedBoundsInRoot()
        assertTrue("under its field", err.top - field.bottom >= DsDimens.S2 - 0.5.dp)
    }

    @Test
    fun removeOneWithChanges() {
        val s = store()
        draw(s, data()) { RemoveWorktreeDialog("crundi", "crundi@upload-77e0a1", s.view.value.find("crundi@upload-77e0a1")?.name, client.worktrees, s, onDone = { _, _ -> }, onDismiss = {}) }
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("Remove fix/upload-size?")).fetchSemanticsNodes().isNotEmpty() }
        save("android-wt-remove")
    }

    private fun plan(n: String, edit: (String) -> String = { it }) = mv.obitech.crundi.api.CrundiJson.decodeFromString(mv.obitech.crundi.api.model.WorktreeRemovePlan.serializer(), edit(fx(n)))

    /** F69, F72: a refused Remove as the web's (web-1440/g14-refused-busy.png): "Remove login-page", why, what is in the way, Close. */
    @Test
    fun removeRefusedBusy() {
        val p = plan("remove-refused").copy(
            reason = "The chat \"Chat (new)\", the terminal \"Shell\" run in it. Close them first.",
            busy = listOf(mv.obitech.crundi.api.model.WorktreeBusy("chat", "c", "Chat (new)"), mv.obitech.crundi.api.model.WorktreeBusy("terminal", "t", "Shell")),
        )
        draw(store(), data()) { mv.obitech.crundi.ui.ds.DsAsk(mv.obitech.crundi.ui.shell.worktreeRefusedSpec(p, "login-page"), {}, {}) }
        compose.waitForIdle()
        assertEquals(1, compose.onAllNodes(hasText("Remove login-page")).fetchSemanticsNodes().size)
        assertEquals("the kind word once", 1, compose.onAllNodes(hasText("Chat (new)")).fetchSemanticsNodes().size)
        assertEquals("Close alone", 0, compose.onAllNodes(hasText("OK")).fetchSemanticsNodes().size)
        save("android-wt-remove-refused")
    }

    /** F76: its worktree removed elsewhere while the dialog is open: said, Close alone. */
    @Test
    fun removeGoneMeanwhile() {
        draw(store(), data()) { mv.obitech.crundi.ui.ds.DsAsk(mv.obitech.crundi.ui.ds.DsAskSpec(title = "Remove spike", body = mv.obitech.crundi.ui.shell.worktreeGoneWords("spike"), confirm = "", cancel = "Close", closeOnly = true), {}, {}) }
        compose.waitForIdle()
        save("android-wt-remove-gone")
    }

    /** F75: changes and commits no branch holds, both lost: said in one sentence, as the web's. */
    @Test
    fun removeLosesBoth() {
        val p = plan("remove-detached").let { it.copy(changes = plan("remove-dirty").changes.take(2)) }
        draw(store(), data()) { mv.obitech.crundi.ui.ds.DsAsk(mv.obitech.crundi.ui.shell.worktreeRemoveSpec(p, "try-parser"), {}, {}) }
        compose.waitForIdle()
        assertEquals(1, compose.onAllNodes(hasText("and so ", substring = true)).fetchSemanticsNodes().size)
        save("android-wt-remove-both")
    }

    /** F85: Clean up with two that alone hold commits: one question listing both with what each holds, Keep those, the action. */
    @Test
    fun cleanUpTwoHolding() {
        fun r(j: String) = mv.obitech.crundi.api.CrundiJson.decodeFromString(mv.obitech.crundi.api.model.Worktree.serializer(), j)
        val c = mv.obitech.crundi.api.model.WorktreeCleanUp.of(listOf(
            r("""{"alias":"crundi@try-a","name":"try-parser","state":"gone","detached":true,"loose":2}"""),
            r("""{"alias":"crundi@try-b","name":"spike/cache","state":"gone","detached":true,"loose":1}"""),
            r("""{"alias":"crundi@old","name":"old-docs","state":"gone","branch":"old-docs","loose":0}"""),
        ))
        draw(store(), data()) {
            mv.obitech.crundi.ui.ds.DsAsk(mv.obitech.crundi.ui.shell.worktreeCleanUpSpec(c), {}, {}, alt = mv.obitech.crundi.ui.shell.worktreeCleanUpAlt(c))
        }
        compose.waitForIdle()
        for (t in listOf("Clean up 3 worktrees?", "try-parser", "2 commits", "spike/cache", "1 commit", "Keep those", "Clean up and lose them", "Cancel"))
            assertEquals(t, 1, compose.onAllNodes(hasText(t)).fetchSemanticsNodes().size)
        save("android-wt-cleanup-two")
    }

    private val wtPane = mv.obitech.crundi.api.model.Pane(
        "c2", "crundi", title = "Login form", status = "running", agentState = "working",
        worktree = mv.obitech.crundi.api.model.PaneWorktree("crundi@login-page-3fa91c", "login-page-3fa91c", "login-page"),
    )

    /** The project's workbench with a worktree's chat beside its own: the branch beside the title (next-4.md E). */
    @Test
    @Config(qualifiers = "+w1280dp-h800dp-land-mdpi")
    fun theWorkbenchWithAWorktreesChat() {
        val own = mv.obitech.crundi.api.model.Pane("c1", "crundi", title = "Android API client", status = "running", agentState = "idle")
        val term = mv.obitech.crundi.api.model.Pane("t1", "crundi", title = "Shell", kind = "terminal", status = "running")
        val panes = listOf(own, wtPane, term).map { mv.obitech.crundi.ui.workbench.PaneView.ofPane(it, open = "crundi") }.associateBy { it.key }
        val tree = mv.obitech.crundi.ui.workbench.Mosaic.split(mv.obitech.crundi.ui.workbench.Mosaic.Dir.Row, panes.keys.map { mv.obitech.crundi.ui.workbench.Mosaic.leaf(it) })
        compose.setContent {
            Frame(FakeServices.default(data(), transport), Host.None) {
                CompositionLocalProvider(mv.obitech.crundi.ui.workbench.LocalWorkbenchStore provides mv.obitech.crundi.ui.workbench.WorkbenchStore.memory()) {
                    mv.obitech.crundi.ui.workbench.WorkbenchScreen(mv.obitech.crundi.ui.workbench.WorkbenchUi("crundi", tree, panes, focused = "t:c2"), mv.obitech.crundi.ui.workbench.WorkbenchActions.None) { v ->
                        DsEmpty(v.title, icon = if (v.kind == mv.obitech.crundi.ui.workbench.PaneKind.Terminal) "terminal" else "message-square")
                    }
                }
            }
        }
        compose.waitForIdle()
        assertEquals("the branch beside the worktree's chat only", 1, compose.onAllNodes(hasText("login-page")).fetchSemanticsNodes().size)
        save("android-wt-workbench-chat")
    }

    /** A worktree's chat on its own page (F36): "Project · branch" under its title. */
    @Test
    fun aWorktreesChatOnItsOwnPage() {
        compose.setContent { Frame(FakeServices.default(data(), transport), Host.None) { mv.obitech.crundi.ui.chats.ChatScreen(wtChat, object : mv.obitech.crundi.ui.chats.ChatActions {}) } }
        compose.waitForIdle()
        assertEquals(1, compose.onAllNodes(hasText("Crundi · login-page", substring = true)).fetchSemanticsNodes().size)
        save("android-wt-chat-page")
    }

    /** …and its branch in its menu (F36). */
    @Test
    fun aWorktreesChatsMenu() {
        compose.setContent { Frame(FakeServices.default(data(), transport), Host.None) { mv.obitech.crundi.ui.chats.ChatScreen(wtChat.copy(sheet = mv.obitech.crundi.ui.chats.ChatSheet.Menu), object : mv.obitech.crundi.ui.chats.ChatActions {}) } }
        compose.waitForIdle()
        assertEquals(1, compose.onAllNodes(hasText("Worktree login-page")).fetchSemanticsNodes().size)
        save("android-wt-chat-menu")
    }

    private val wtChat get() = mv.obitech.crundi.ui.chats.ChatUi(FakeApi.chat(0), pane = wtPane.copy(projectName = "Crundi"))

    /** Merge back on a worktree with uncommitted changes asks first (F37), in the PC's words. */
    @Test
    fun mergeBackAsksFirst() {
        val s = store()
        val t = s.view.value.lists["crundi"]!!.worktrees.first { it.name == "login-page" }
        draw(s, data()) {
            mv.obitech.crundi.ui.ds.DsAsk(mv.obitech.crundi.ui.ds.DsAskSpec(title = "Merge ${t.name} back?", body = t.mergeNote.orEmpty(), confirm = "Merge its commits"), onOk = {}, onCancel = {})
        }
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("Merge its commits")).fetchSemanticsNodes().isNotEmpty() }
        save("android-wt-merge-ask")
    }
}

/** GET /api/git/refs for New worktree's picks (F101). */
private const val REFS = """{"ok":true,"rev":"r1","head":{"branch":"main"},"branches":[
  {"name":"main","current":true},
  {"name":"feature/search"},
  {"name":"login-page","worktree":{"dir":"../trees/login-page","name":"login-page"}},
  {"name":"fix/typo-in-readme"},
  {"name":"release/next","worktree":null}
]}"""
