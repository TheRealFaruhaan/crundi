package mv.obitech.crundi.ui.workspace.git

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.flow.MutableSharedFlow
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.ServerEvent
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.api.GitDo
import mv.obitech.crundi.api.model.GitCounts
import mv.obitech.crundi.api.model.GitDoing
import mv.obitech.crundi.api.model.GitHead as HeadOf
import mv.obitech.crundi.api.model.GitFile
import mv.obitech.crundi.api.model.GitOp
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.ds.DsAct
import mv.obitech.crundi.ui.ds.DsActItem
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * STEP 5 (docs/build/next-4): a part of the changes stashed alone, with `git-stash-parts`. The capability on and off,
 * the bodies `stash-save` sends (what, files, never untracked with a part), the toast, a file's menu rows per
 * section, the Stashes sheet's choice, and `overlap`'s and `empty`'s words.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class GitStashPartsTest {
    private val scopes = mutableListOf<CoroutineScope>()
    private fun TestScope.work(): CoroutineScope = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
    @After fun stop() = scopes.forEach { it.cancel() }

    private val withParts = setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH, GitApi.Caps.STASH_PARTS)
    private fun TestScope.store(t: FakeTransport, caps: Set<String> = withParts, collaborator: Boolean = false) =
        GitTabStore(CrundiClient(t).git, "crundi", work(), caps, MemoryGitPrefs(), collaborator)

    private fun JsonObject.str(k: String) = this[k]?.jsonPrimitive?.content
    private fun doBodies(t: FakeTransport) = t.requests.filter { it.path == "/api/git/do" }.map { it.json as JsonObject }

    private val repo = GitRepo(repo = "", name = "demo", counts = GitCounts(files = 9, staged = 3, unstaged = 5, untracked = 2))
    private val on = GitTabState(stashParts = true, repos = listOf(repo))
    private fun List<DsAct>.items() = filterIsInstance<DsActItem>()
    private fun List<DsAct>.labels() = items().map { it.label }

    /** What the screens asked of the store. */
    private class Asked : GitUi {
        val parts = mutableListOf<Triple<String, Boolean, List<String>?>>()
        override fun stashPart(repo: String, staged: Boolean, files: List<String>?) { parts += Triple(repo, staged, files) }
    }

    // ─── The capability ───

    @Test fun theCapabilityTurnsItOn() = runTest {
        val t = FakeTransport()
        assertTrue(store(t).state.value.stashParts)
        assertFalse(store(t, setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH)).state.value.stashParts)
        // Before the handshake is known (an older server found by its 404): not shown.
        assertFalse(store(t, emptySet()).state.value.stashParts)
    }

    @Test fun withoutItAFilesMenuIsAsToday() {
        val off = GitTabState(repos = listOf(repo))
        val changed = GitFile("src/a.js", status = "modified", staged = false)
        val staged = GitFile("src/a.js", status = "modified", staged = true)
        assertFalse("Stash this file" in gitFileMenu(off, repo, changed, Asked(), "/p/src/a.js").labels())
        assertFalse("Stash this file" in gitFileMenu(off, repo, staged, Asked(), "/p/src/a.js").labels())
        assertNull(gitStashFileItem(off, repo, "src/a.js", staged = false, ui = Asked()))
        // An older server's acts (no graph): none either.
        assertNull(gitStashFileItem(on.copy(graphs = false), repo, "src/a.js", staged = false, ui = Asked()))
        assertFalse(gitStashParts(off, repo))
    }

    // ─── A file's menu, per section ───

    @Test fun aChangedFilesMenuStashesItBeforeDiscard() {
        val ui = Asked()
        val f = GitFile("src/a.js", status = "modified", staged = false)
        val labels = gitFileMenu(on, repo, f, ui, "/p/src/a.js").labels()
        val at = labels.indexOf("Stash this file")
        assertTrue(at >= 0)
        assertEquals("Discard…", labels[at + 1])
        gitFileMenu(on, repo, f, ui, "/p/src/a.js").items().first { it.label == "Stash this file" }.onClick()
        assertEquals(listOf(Triple("", false, listOf("src/a.js"))), ui.parts)
    }

    @Test fun aStagedFilesMenuStashesItFromTheStagedPart() {
        val ui = Asked()
        val sub = repo.copy(repo = "libs/shared")
        val f = GitFile("src/a.js", status = "modified", staged = true)
        val items = gitFileMenu(on.copy(repos = listOf(repo, sub)), sub, f, ui, "/p/src/a.js").items()
        // No Discard… for a staged file: the stash is last.
        assertEquals("Stash this file", items.last().label)
        assertEquals("archive", items.last().icon)
        assertNull(items.last().why)
        items.last().onClick()
        // With several repositories: its own.
        assertEquals(listOf(Triple("libs/shared", true, listOf("src/a.js"))), ui.parts)
    }

    @Test fun aFileIsOffWhereThePlainStashIs() {
        val f = GitFile("src/a.js", status = "modified", staged = false)
        fun why(s: GitTabState, r: GitRepo = repo, file: GitFile = f) = gitFileMenu(s, r, file, Asked(), "/p/a").items().first { it.label == "Stash this file" }.why
        assertEquals(BUSY_WHY, why(on.copy(doing = mapOf("" to "pull"))))
        assertEquals(BUSY_WHY, why(on.copy(ops = mapOf("g_1" to GitOp(id = "g_1", repo = "", state = "running")))))
        assertEquals("Finish the merge first", why(on, repo.copy(doing = GitDoing("merge"))))
        // Hidden, not off, for a collaborator and before the first commit (the web's rule): no row, no heading button, no choice.
        for ((st, r) in listOf(on.copy(collaborator = true) to repo, on to repo.copy(head = HeadOf(unborn = true)))) {
            assertFalse("Stash this file" in gitFileMenu(st, r, f, Asked(), "/p/a").labels())
            assertFalse(gitStashPartsOn(st, r))
            assertFalse(gitStashParts(st, r))
        }
        assertTrue(gitStashPartsOn(on, repo))
        // A submodule's own changes: no row (its staged commit move can be stashed).
        assertFalse("Stash this file" in gitFileMenu(on, repo, GitFile("lib/sub", status = "modified", submodule = true), Asked(), "/p/lib/sub").labels())
        assertTrue("Stash this file" in gitFileMenu(on, repo, GitFile("lib/sub", status = "modified", staged = true, submodule = true), Asked(), "/p/lib/sub").labels())
        // A file git does not track yet goes with the changes not staged, as the Changes section shows it.
        assertNull(why(on, file = GitFile("new.txt", status = "untracked", staged = false)))
        // A conflicted file: no row.
        assertFalse("Stash this file" in gitFileMenu(on, repo, GitFile("c.js", status = "conflicted"), Asked(), "/p/c.js").labels())
    }

    // ─── The bodies sent ───

    @Test fun aPartsBodyNamesThePartAndNeverTheNewFiles() = runTest {
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("stash-part-done"))
        val s = store(t)
        s.stashPart("", staged = true); advanceUntilIdle()
        s.stashPart("libs/shared", staged = false, files = listOf("src/a.js")); advanceUntilIdle()
        s.stashSave("", "Half done", untracked = true, what = "staged"); advanceUntilIdle()
        s.stashSave("", "", untracked = true); advanceUntilIdle()
        val (all, one, named, everything) = doBodies(t)
        assertEquals("stash-save", all.str("act")); assertEquals("staged", all.str("what"))
        assertFalse("files" in all); assertFalse("untracked" in all); assertFalse("message" in all)
        assertEquals("unstaged", one.str("what")); assertEquals("libs/shared", one.str("repo"))
        assertEquals(listOf("src/a.js"), (one["files"] as JsonArray).map { it.jsonPrimitive.content })
        assertFalse("untracked" in one)
        assertEquals("staged", named.str("what")); assertEquals("Half done", named.str("message")); assertFalse("untracked" in named)
        // Everything, as before: no `what`, the new files when ticked.
        assertFalse("what" in everything); assertEquals("true", everything.str("untracked"))
    }

    // ─── The toast ───

    @Test fun aPartsToastSaysWhereItWaits() = runTest {
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("stash-part-done"))
        val s = store(t)
        val said = mutableListOf<String>()
        val job = launch { s.said.collect { said += it } }
        s.stashPart("", staged = true); advanceUntilIdle()
        // Everything's stash: the server's words alone.
        s.stashSave("", "", untracked = false); advanceUntilIdle()
        assertEquals(listOf("Stashed 3 staged files. Stashes… brings them back", "Stashed 3 staged files"), said)
        job.cancel()
    }

    /**
     * A part stashed fast, as the live server does: its operation's "running" and "done" events come before the act's
     * own answer, which is the operation done. The toast still says where the changes wait, once.
     */
    @Test fun aPartsToastWhenItsEndComesBeforeItsAnswer() = runTest {
        val events = MutableSharedFlow<ServerEvent>()
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("op-running").replace("\"fetch\"", "\"stash-save\"").replace("\"running\"", "\"done\"").replace("\"said\": \"\"", "\"said\": \"Stashed src/app.js\""))
            .on("GET /api/git/repos", GitFx.git("repos-one")).on("GET /api/git/info", GitFx.git("info-mixed"))
        var hold: kotlinx.coroutines.CompletableDeferred<Unit>? = null
        val slow = object : mv.obitech.crundi.api.Transport by t {
            override suspend fun exchange(request: mv.obitech.crundi.api.ApiRequest, progress: mv.obitech.crundi.api.Progress?): ApiResponse {
                if (request.path == "/api/git/do") hold?.await()
                return t.exchange(request, progress)
            }
        }
        val s = GitTabStore(CrundiClient(slow).git, "crundi", work(), withParts, MemoryGitPrefs(), events = events)
        val said = mutableListOf<String>()
        work().launch { s.said.collect { said += it } }
        val job = launch { s.watch() }
        runCurrent()
        val op = { state: String -> ServerEvent("git-op", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":{"id":"g_1","act":"stash-save","repo":"","title":"Stashing","state":"$state","said":"${if (state == "done") "Stashed src/app.js" else ""}"}}""")) }
        val gate = kotlinx.coroutines.CompletableDeferred<Unit>().also { hold = it }
        s.stashPart("", staged = true); runCurrent()
        events.emit(op("running")); runCurrent()
        events.emit(op("done")); runCurrent()
        gate.complete(Unit); runCurrent(); advanceTimeBy(100); runCurrent()
        assertNull(s.state.value.doing[""])
        assertEquals(listOf("Stashed src/app.js. Stashes… brings them back"), said)
        job.cancel()
    }

    @Test fun theAnswersOwnSaidIsRead() = runTest {
        val d = CrundiClient(FakeTransport().on("POST /api/git/do", GitFx.git("stash-part-done"))).git.act("crundi", "", "stash-save", mapOf("what" to "staged"))
        assertTrue(d is GitDo.Done)
        assertEquals("Stashed 3 staged files", (d as GitDo.Done).words)
        assertEquals("Stashed src/login.js. Stashes… brings them back", GitTabStore.saidOf("stash-save", mapOf("what" to "unstaged"), "Stashed src/login.js."))
        assertEquals("Stashed 2 files", GitTabStore.saidOf("stash-save", emptyMap(), "Stashed 2 files"))
    }

    // ─── Refusals ───

    @Test fun overlapSaysTheServersWordsAndItsFiles() = runTest {
        val t = FakeTransport().on("POST /api/git/do") { ApiResponse(409, GitFx.git("stash-overlap")) }
        val s = store(t)
        s.stashPart("", staged = true, files = listOf("src/a.js")); advanceUntilIdle()
        val e = s.state.value.failures[""]!!
        assertEquals("overlap", e.code)
        assertEquals("The staged and unstaged changes of these files are on the same lines, nothing was touched", e.error)
        assertEquals(listOf("src/a.js", "src/git/run.js"), e.files.map { it.file })
        assertEquals("stash-save", e.act)
        // Nothing to try again: the files must change first.
        assertTrue(gitFailureWays(e, s.state.value.retry[""], repo, Asked()).isEmpty())
    }

    @Test fun emptySaysTheServersWords() = runTest {
        val t = FakeTransport().on("POST /api/git/do") { ApiResponse(400, GitFx.git("stash-empty")) }
        val s = store(t)
        s.stashPart("", staged = true); advanceUntilIdle()
        assertEquals("Nothing is staged to stash", s.state.value.failures[""]!!.error)
        // Not a cherry-pick's empty: no Skip, no Abort….
        assertTrue(gitFailureWays(s.state.value.failures[""]!!, s.state.value.retry[""], repo, Asked()).isEmpty())
    }

    @Test fun stashKeptSaysTheServersWordsWithNoTryAgain() = runTest {
        val kept = """{"ok":false,"code":"stash-kept","error":"The staged files are in a stash, but the rest could not be put back","hash":"abc1234"}"""
        val t = FakeTransport().on("POST /api/git/do") { ApiResponse(500, kept) }
        val s = store(t)
        s.stashPart("", staged = true); advanceUntilIdle()
        val e = s.state.value.failures[""]!!
        assertEquals("stash-kept", e.code)
        assertEquals("The staged files are in a stash, but the rest could not be put back", e.error)
        // Trying again would stash again.
        assertTrue(gitFailureWays(e, s.state.value.retry[""], repo, Asked()).isEmpty())
    }

    // ─── The Stashes sheet's choice ───

    @Test fun theChoiceShowsWhenBothPartsAreThere() {
        assertTrue(gitStashParts(on, repo))
        assertEquals(listOf("Everything", "Staged", "Not staged"), STASH_CHOICES)
        // Only new files beside the staged ones: both parts still.
        assertTrue(gitStashParts(on, repo.copy(counts = GitCounts(files = 2, staged = 1, untracked = 1))))
        assertFalse(gitStashParts(on, repo.copy(counts = GitCounts(files = 3, staged = 3))))
        assertFalse(gitStashParts(on, repo.copy(counts = GitCounts(files = 3, unstaged = 3))))
        assertFalse(gitStashParts(on.copy(stashParts = false), repo))
        // The counts beside the choices, as the web's: every file, the staged, the rest with the new ones.
        assertEquals(listOf(4, 1, 3), gitStashCounts(repo.copy(counts = GitCounts(files = 4, staged = 1, unstaged = 2, untracked = 1))))
    }
}
