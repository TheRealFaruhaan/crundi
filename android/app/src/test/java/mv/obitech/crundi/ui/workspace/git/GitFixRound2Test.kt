package mv.obitech.crundi.ui.workspace.git

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.ServerEvent
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.api.model.GitConflict
import mv.obitech.crundi.api.model.GitConflictSide
import mv.obitech.crundi.api.model.GitConflictSides
import mv.obitech.crundi.api.model.GitFile
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * UAT round 2 of phase 7b, Android's part: F190, F193, F203 to F207, F220 and F221, each named in its test. F189's
 * scroll place is GitGraphPlaceTest (Compose); F208 and F211 are in the Files tests.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class GitFixRound2Test {
    private val scopes = mutableListOf<CoroutineScope>()
    private fun TestScope.work(): CoroutineScope = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
    @After fun stop() = scopes.forEach { it.cancel() }

    private fun TestScope.store(t: Transport, events: MutableSharedFlow<ServerEvent> = MutableSharedFlow(), prefs: GitPrefs = MemoryGitPrefs()) =
        GitTabStore(CrundiClient(t).git, "crundi", work(), setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH), prefs, events = events)

    private val one = GitFx.git("repos-one")
    private fun merging(message: String = "Merge branch 'feature/x'", rev: String = "rev-2", conflicted: Int = 1) = one
        .replace("\"doing\": null", """"doing":{"kind":"merge","step":0,"of":0,"label":"Merging feature/x into main","canSkip":false,"message":"$message"}""")
        .replace("\"conflicted\": 0", "\"conflicted\": $conflicted").replace("\"rev\": \"rev-2\"", "\"rev\": \"$rev\"")
    private fun page(vararg hashes: String, cursor: String? = null) =
        """{"ok":true,"rev":"r","cursor":${cursor?.let { "\"$it\"" } ?: "null"},"rows":[${hashes.joinToString(",") { """{"hash":"$it","subject":"$it"}""" }}]}"""
    private fun opEvent(id: String, state: String, error: String = "null", act: String = "pull") = ServerEvent(
        "git-op",
        CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":{"id":"$id","act":"$act","repo":"","title":"Working","state":"$state","error":$error}}"""),
    )

    /** A transport that holds back the answers [held] picks until the gate opens. */
    private class Gate(val t: FakeTransport, val held: (ApiRequest) -> Boolean) : Transport by t {
        var gate = CompletableDeferred<Unit>()
        override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse {
            if (held(request)) gate.await()
            return t.exchange(request, progress)
        }
    }

    // ─── F190: Mark resolved in Edit, with a line of ======= ───

    @Test fun markResolvedStaysOnInEditAndTheServerAsksAboutMarkers() = runTest {
        // A Markdown heading's underline is no reason to keep the button off.
        val data = GitConflict(file = "README.md", text = "Title\n=======\n")
        assertTrue(gitCanResolve(GitConflictView("", "README.md", data, loading = false, editing = true, text = "Title\n=======\n")))
        assertFalse("off while it is sent", gitCanResolve(GitConflictView("", "README.md", data, loading = false, editing = true, text = "x", busy = true)))
        // The server's `markers` answer asks; Yes sends it again with anyway.
        val t = FakeTransport().on("GET /api/git/conflict", GitFx.git("conflict-text"))
            .on("POST /api/git/do") { r -> if ((r.json as kotlinx.serialization.json.JsonObject)["anyway"] != null) ApiResponse(200, GitFx.git("do-done")) else ApiResponse(409, """{"ok":false,"code":"markers","error":"Markers are left in it"}""") }
        val s = store(t)
        s.openConflict("", "a.js"); advanceUntilIdle()
        s.editConflict(true); s.setConflictText("<<<<<<< dev\nx\n=======\ny\n>>>>>>> feature\n")
        assertTrue(gitCanResolve(s.state.value.conflict!!))
        s.resolve(); advanceUntilIdle()
        assertEquals(GitTabStore.MARKERS_QUESTION, s.state.value.ask?.preview)
        s.confirm(); advanceUntilIdle()
        assertEquals(2, t.requests.count { it.path == "/api/git/do" })
    }

    // ─── F201: a commit is an act where the server has it (so it can be cancelled), its own route elsewhere ───

    @Test fun aCommitIsAnActWhenTheServerHasIt() = runTest {
        val t = FakeTransport().on("GET /api/git/repos", one).on("POST /api/git/do", GitFx.git("do-done")).on("POST /api/git/commit", """{"ok":true}""")
        val with = GitTabStore(CrundiClient(t).git, "crundi", work(), setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH, GitApi.Caps.COMMIT_ACT))
        with.setDraft("", "Fix the login"); with.commit(""); advanceUntilIdle()
        assertEquals(1, t.requests.count { it.path == "/api/git/do" })
        assertEquals("what was committed leaves the box", "", with.state.value.draft(""))
        val without = store(t)
        without.setDraft("", "Fix the login"); without.commit(""); advanceUntilIdle()
        assertEquals(1, t.requests.count { it.path == "/api/git/do" })
        assertEquals(1, t.requests.count { it.path == "/api/git/commit" })
    }

    // ─── F193: git's merge message leaves the box when the merge ends ───

    @Test fun theMergeMessageGoesWhenTheMergeEnds() = runTest {
        var list = merging()
        val t = FakeTransport().on("GET /api/git/repos") { ApiResponse(200, list) }.on("GET /api/git/info", GitFx.git("info-mixed")).on("GET /api/git/conflicts", GitFx.git("conflicts"))
        val prefs = MemoryGitPrefs()
        val s = store(t, prefs = prefs)
        s.refresh(); advanceUntilIdle()
        assertEquals("Merge branch 'feature/x'", s.state.value.draft(""))
        // Aborted (or ended elsewhere): the box it filled is emptied.
        list = one; s.refresh(); advanceUntilIdle()
        assertEquals("", s.state.value.draft(""))
        // The same merge again: filled again.
        list = merging(rev = "rev-3"); s.refresh(); advanceUntilIdle()
        assertEquals("Merge branch 'feature/x'", s.state.value.draft(""))
        // Typed over, it stays the person's when the merge ends.
        s.setDraft("", "My own words"); list = one.replace("\"rev\": \"rev-2\"", "\"rev\": \"rev-4\""); s.refresh(); advanceUntilIdle()
        assertEquals("My own words", s.state.value.draft(""))
        // Kept on the device: a store made again (the app restarted) still knows what it filled.
        list = merging(rev = "rev-5"); s.setDraft("", ""); s.refresh(); advanceUntilIdle()
        assertEquals("Merge branch 'feature/x'", s.state.value.draft(""))
        val again = store(t, prefs = prefs)
        list = one; again.refresh(); advanceUntilIdle()
        assertEquals("", again.state.value.draft(""))
    }

    // ─── F203: another client's operation does not move this one ───

    @Test fun anotherClientsOperationOnlyReadsAgain() = runTest {
        val events = MutableSharedFlow<ServerEvent>()
        val t = FakeTransport().on("GET /api/git/repos", one).on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/conflicts", GitFx.git("conflicts")).on("GET /api/git/conflict", GitFx.git("conflict-text"))
            .on("GET /api/git/op") { ApiResponse(404, """{"ok":false,"code":"not-found","error":"No such operation"}""") }
        val s = store(t, events)
        val job = launch { s.watch() }
        runCurrent()
        s.openCommit("", "abc"); runCurrent()
        val before = s.state.value.pages
        // A pull on the PC: seen running, then stopped on conflicts, then another that failed.
        events.emit(opEvent("pc_1", "running")); runCurrent()
        events.emit(opEvent("pc_1", "failed", """{"error":"The pull stopped: 2 files conflict","code":"conflict"}""")); runCurrent()
        events.emit(opEvent("pc_2", "running", act = "push")); runCurrent()
        events.emit(opEvent("pc_2", "failed", """{"error":"The remote has newer commits","code":"non-fast-forward"}""", act = "push")); runCurrent()
        assertEquals("nothing open here closes", before, s.state.value.pages)
        assertNull(s.state.value.conflict)
        assertTrue("no failure, no Pull or Force push…", s.state.value.failures.isEmpty())
        assertTrue(s.state.value.ops.isEmpty())
        job.cancel()
    }

    // ─── F204: a stale amend lets go of the old commit ───

    @Test fun aStaleAmendUnticksAndDropsTheFilledMessage() = runTest {
        val t = FakeTransport().on("GET /api/git/repos", one).on("GET /api/git/info", GitFx.git("info-mixed")).on("GET /api/git/show", GitFx.git("show-merge"))
            .on("POST /api/git/do") { ApiResponse(409, """{"ok":false,"code":"stale","error":"Another commit was made since","head":"b0b0b0b"}""") }
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        s.setAmend("", true); advanceUntilIdle()
        assertTrue(s.state.value.draft("").isNotEmpty())
        s.amend(""); advanceUntilIdle()
        assertFalse("" in s.state.value.amending)
        assertEquals("the old commit's words go", "", s.state.value.draft(""))
        assertEquals("stale", s.state.value.failures[""]?.code)
        assertNull("no Try again with the old hash", s.state.value.retry[""])
        // Words the person wrote stay.
        s.setAmend("", true); advanceUntilIdle(); s.setDraft("", "Better words"); s.amend(""); advanceUntilIdle()
        assertEquals("Better words", s.state.value.draft(""))
    }

    // ─── F205: text typed in a conflict goes when the merge ends ───

    @Test fun conflictWorkGoesWhenTheMergeEnds() = runTest {
        var list = merging()
        val t = FakeTransport().on("GET /api/git/repos") { ApiResponse(200, list) }.on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/conflicts", GitFx.git("conflicts")).on("GET /api/git/conflict", GitFx.git("conflict-text"))
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        s.openConflict("", "a.js"); advanceUntilIdle()
        s.editConflict(true); s.setConflictText("typed by hand"); s.closePages()
        // Kept while the merge is under way (A17).
        s.openConflict("", "a.js"); advanceUntilIdle()
        assertEquals("typed by hand", s.state.value.conflict?.text)
        s.closePages()
        // The merge ends, and a later one of the same file opens clean.
        list = one.replace("\"rev\": \"rev-2\"", "\"rev\": \"rev-9\""); s.refresh(); advanceUntilIdle()
        list = merging(rev = "rev-10"); s.refresh(); advanceUntilIdle()
        s.openConflict("", "a.js"); advanceUntilIdle()
        assertNotEquals("typed by hand", s.state.value.conflict?.text)
    }

    // ─── F206: the rests of the read guards ───

    @Test fun aQuietReloadThatOvertakesAPageAsksForItAgain() = runTest {
        var list = one
        val t = FakeTransport().on("GET /api/git/repos") { ApiResponse(200, list) }.on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/graph") { r -> ApiResponse(200, if (r.query["cursor"] != null) page("b1", "b2") else page("a1", "a2", cursor = "c1")) }
        val g = Gate(t) { it.path == "/api/git/graph" && it.query["cursor"] != null }
        val s = store(g)
        s.refresh(); advanceUntilIdle()
        s.setView("graph"); advanceUntilIdle()
        s.moreGraph(""); runCurrent()
        // The repository moves while the next page is on its way: the quiet reload answers first and drops it.
        list = one.replace("\"rev\": \"rev-2\"", "\"rev\": \"rev-3\""); s.refresh(); advanceUntilIdle()
        g.gate.complete(Unit); advanceUntilIdle()
        assertEquals(listOf("a1", "a2", "b1", "b2"), s.state.value.graph[""]?.rows?.map { it.hash })
        assertEquals(true, s.state.value.graph[""]?.end)
    }

    @Test fun aConflictsListThatFailedIsReadAgain() = runTest {
        var fail = true
        val t = FakeTransport().on("GET /api/git/repos", merging()).on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/conflicts") { if (fail) ApiResponse(500, """{"ok":false,"error":"busy"}""") else ApiResponse(200, GitFx.git("conflicts")) }
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        assertNull(s.state.value.conflicts[""])
        // The list has not moved (the same rev): the failed read is asked again all the same.
        fail = false; s.refresh(); advanceUntilIdle()
        assertTrue(s.state.value.conflicts[""] != null)
        val n = t.requests.count { it.path == "/api/git/conflicts" }
        s.refresh(); advanceUntilIdle()
        assertEquals("read once at this rev", n, t.requests.count { it.path == "/api/git/conflicts" })
    }

    @Test fun anOpenDiffThatFailedIsReadAgain() = runTest {
        var fail = true
        val t = FakeTransport().on("GET /api/git/repos", one).on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/diff") { if (fail) ApiResponse(500, """{"ok":false,"error":"busy"}""") else ApiResponse(200, GitFx.git("diff-words")) }
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        s.openDiff("", "src/webapp.js", "work"); advanceUntilIdle()
        assertTrue(s.state.value.diff?.error != null)
        fail = false; s.refresh(); advanceUntilIdle()
        assertTrue(s.state.value.diff?.data != null)
        assertNull(s.state.value.diff?.error)
    }

    // ─── F207: a File history request not taken does not pull later project changes back ───

    @Test fun aRequestNotTakenIsDroppedOnceItsProjectIsLeft() {
        val known = { p: String -> p in setOf("harbour", "notes") }
        GitOpen.open("harbour", "src/a.js")
        assertEquals("go to its project", "harbour", GitOpen.projectFor("notes", known))
        assertNull(GitOpen.projectFor("harbour", known))
        // The person leaves before the tab takes it: not followed back.
        assertNull(GitOpen.projectFor("notes", known))
        assertNull(GitOpen.wanted.value)
        // Asked in the project shown, then left: dropped too.
        GitOpen.open("notes", "b.js")
        assertNull(GitOpen.projectFor("notes", known))
        assertNull(GitOpen.projectFor("harbour", known))
        assertNull(GitOpen.wanted.value)
        // A project not known yet (the list still coming): kept for when it is.
        GitOpen.open("later", "c.js")
        assertNull(GitOpen.projectFor("notes", known))
        assertEquals("later", GitOpen.projectFor("notes") { true })
        GitOpen.take("later")
    }

    // ─── F220, F221: the conflicted row's folder, and the failure's second line ───

    @Test fun aConflictedRowSaysItsFolderFirst() {
        assertEquals("src, both changed it", gitConflictSub(GitFile("src/a.js", status = "conflicted", conflict = "both-modified"), null))
        assertEquals("both changed it", gitConflictSub(GitFile("a.js", status = "conflicted", conflict = "both-modified"), null))
        val sides = GitConflictSides(GitConflictSide(label = "main"), GitConflictSide(label = "feature/x"))
        assertEquals("src/seats, deleted in main", gitConflictSub(GitFile("src/seats/map.js", status = "conflicted", conflict = "deleted-by-us"), sides))
    }

    @Test fun aFailureSaysItsActAndWhere() = runTest {
        assertEquals("Merge, in gitproj", GitWords.failedIn("merge", "gitproj"))
        assertEquals("Merge", GitWords.failedIn("merge", null))
        assertEquals("In gitproj", GitWords.failedIn(null, "gitproj"))
        val t = FakeTransport().on("GET /api/git/repos", one)
            .on("POST /api/git/do") { ApiResponse(409, """{"ok":false,"code":"dirty","error":"Your changes to 2 files are in the way","files":["a.js","b.js"]}""") }
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        s.merge("", "feature/x"); advanceUntilIdle()
        assertEquals("merge", s.state.value.failures[""]?.act)
    }
}
