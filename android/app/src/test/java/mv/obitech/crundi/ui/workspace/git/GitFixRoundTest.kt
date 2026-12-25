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
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.ServerEvent
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.api.model.GitChangedFile
import mv.obitech.crundi.api.model.GitConflictPart
import mv.obitech.crundi.api.model.GitFile
import mv.obitech.crundi.api.model.GitDoing
import mv.obitech.crundi.api.model.GitError
import mv.obitech.crundi.api.model.GitHead
import mv.obitech.crundi.api.model.GitRefs
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.api.model.GitRepos
import mv.obitech.crundi.api.model.GitUpstream
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * UAT round 1 of phase 7b: the blocking findings F50 to F62, F89 and F142, each
 * written to fail before its fix, and the fix round's contracts between the sides (README): other-name, expect,
 * doing.message, short, a graph's missing branch.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class GitFixRoundTest {
    private val scopes = mutableListOf<CoroutineScope>()
    private fun TestScope.work(): CoroutineScope = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
    @After fun stop() = scopes.forEach { it.cancel() }

    private fun TestScope.store(t: Transport, events: MutableSharedFlow<ServerEvent> = MutableSharedFlow(), collaborator: Boolean = false) =
        GitTabStore(CrundiClient(t).git, "crundi", work(), setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH), MemoryGitPrefs(), collaborator = collaborator, events = events)

    private fun dos(t: FakeTransport) = t.requests.filter { it.path == "/api/git/do" }.map { it.json as JsonObject }
    private fun JsonObject.str(k: String) = this[k]?.jsonPrimitive?.content
    private fun failure(code: String, words: String = "Git could not do it", detail: String = "", status: Int = 409) =
        ApiResponse(status, """{"ok":false,"error":"$words","code":"$code","detail":"$detail"}""")
    private fun opEvent(id: String, state: String, error: String = "null", act: String = "merge") = ServerEvent(
        "git-op",
        CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":{"id":"$id","act":"$act","repo":"","title":"Working","state":"$state","error":$error}}"""),
    )
    private val repo = CrundiJson.decodeFromString<GitRepos>(GitFx.git("repos-one")).repos.first()

    /** A transport that holds back the answers [held] picks until the gate opens. */
    private class Gate(val t: FakeTransport, val held: (ApiRequest) -> Boolean) : Transport by t {
        var gate = CompletableDeferred<Unit>()
        override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse {
            if (held(request)) gate.await()
            return t.exchange(request, progress)
        }
    }

    // ─── F50: the act a failure came from ───

    @Test fun aFailureThatComesAsAnEventKeepsItsAct() = runTest {
        val events = MutableSharedFlow<ServerEvent>()
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("op-running")).on("GET /api/git/repos", GitFx.git("repos-one"))
            .on("GET /api/git/op", GitFx.git("op-running"))
        val s = store(t, events)
        val job = launch { s.watch() }
        runCurrent()
        s.merge("", "feature/x"); runCurrent()
        events.emit(opEvent("g_1", "failed", """{"error":"Your changes are in the way","code":"dirty"}""")); runCurrent()
        assertEquals("dirty", s.state.value.failures[""]?.code)
        val r = s.state.value.retry[""]
        assertEquals("merge", r?.act)
        assertEquals("feature/x", r?.args?.get("ref"))
        job.cancel()
    }

    @Test fun aDismissedOrLaterFailureNeverRunsAnEarlierAct() = runTest {
        val t = FakeTransport().on("POST /api/git/do") { failure("network", "The remote cannot be reached") }.on("GET /api/git/repos", GitFx.git("repos-one"))
            .on("POST /api/git/commit") { failure("hook", "The pre-commit hook refused the commit", "lint: 2 problems", status = 500) }
        val s = store(t)
        s.push(""); advanceUntilIdle()
        assertEquals("push", s.state.value.retry[""]?.act)
        s.dismissFailure(""); advanceUntilIdle()
        assertNull(s.state.value.retry[""])
        // A push fails, then a commit fails: the commit's alert has no way to push.
        s.push(""); advanceUntilIdle()
        s.setDraft("", "Fix the login"); s.commit(""); advanceUntilIdle()
        assertTrue(s.state.value.retry[""]?.act != "push")
        // F59: the commit's own failure, with the server's code and git's words for Details.
        assertEquals("hook", s.state.value.failures[""]?.code)
        assertEquals("lint: 2 problems", s.state.value.failures[""]?.detail)
    }

    // ─── F51: a retried push of another branch pushes that branch ───

    @Test fun aRetriedPushKeepsItsBranchAndRemote() = runTest {
        var answer = failure("network", "The remote cannot be reached")
        val t = FakeTransport().on("POST /api/git/do") { answer }.on("GET /api/git/repos", GitFx.git("repos-one"))
        val s = store(t)
        s.pushBranch("", "feature/x", remote = "upstream"); advanceUntilIdle()
        answer = ApiResponse(200, GitFx.git("do-done"))
        s.retry(""); advanceUntilIdle()
        val last = dos(t).last()
        assertEquals("push", last.str("act")); assertEquals("feature/x", last.str("branch")); assertEquals("upstream", last.str("remote"))
        // A refused push of another branch: no Pull (it would pull the branch checked out); Force push… pushes that branch.
        val ui = object : GitUi {}
        val refused = GitError("The remote has commits you do not have", "non-fast-forward")
        val other = GitRetry("push", mapOf("branch" to "feature/x"))
        assertEquals(listOf("Force push…"), gitFailureWays(refused, other, repo, ui).map { it.first })
        // F172: the branch checked out has Pull and Force push…, as the web.
        assertEquals(listOf("Pull", "Force push…"), gitFailureWays(refused, GitRetry("push", emptyMap()), repo, ui).map { it.first })
    }

    // ─── F52: what an act does afterwards, when the server asked first ───

    @Test fun aConfirmedActStillDoesWhatFollows() = runTest {
        var answer = GitFx.git("do-confirm")
        val t = FakeTransport().on("POST /api/git/do") { ApiResponse(if (answer.contains("\"confirm\"")) 409 else 200, answer) }.on("GET /api/git/repos", GitFx.git("repos-one"))
        val s = store(t)
        s.setDraft("", "Better words")
        s.setAmend("", true)
        s.amend(""); advanceUntilIdle()
        assertNotNull(s.state.value.ask)
        answer = GitFx.git("do-done")
        s.confirm(); advanceUntilIdle()
        assertNull(s.state.value.ask)
        assertEquals("", s.state.value.draft(""))
        assertFalse("" in s.state.value.amending)
    }

    // ─── F54: a failed or cancelled read is read again ───

    @Test fun aFailedReadIsReadAgainAtTheNextQuietQuestion() = runTest {
        var list = GitFx.git("repos-one")
        var infoFails = true
        val t = FakeTransport().on("GET /api/git/repos") { ApiResponse(200, list) }
            .on("GET /api/git/info") { if (infoFails) failure("git", "Could not read the changes", status = 500) else ApiResponse(200, GitFx.git("info-mixed")) }
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        assertNotNull(s.state.value.views[""]?.error)
        infoFails = false
        list = GitFx.git("repos-same")
        s.refresh(); advanceUntilIdle()
        assertNull(s.state.value.views[""]?.error)
        assertNotNull(s.state.value.views[""]?.info)
        // Read once it worked: the next `same` asks nothing more.
        val infos = t.requests.count { it.path == "/api/git/info" }
        s.refresh(); advanceUntilIdle()
        assertEquals(infos, t.requests.count { it.path == "/api/git/info" })
    }

    @Test fun aListThatFailedIsAskedWithoutSince() = runTest {
        var fails = false
        val t = FakeTransport().on("GET /api/git/repos") { if (fails) failure("git", "Could not read", status = 500) else ApiResponse(200, GitFx.git("repos-one")) }
            .on("GET /api/git/info", GitFx.git("info-mixed"))
        val s = store(t)
        fails = true
        s.refresh(); advanceUntilIdle()
        assertNotNull(s.state.value.error)
        fails = false
        s.refresh(); advanceUntilIdle()
        assertNull(s.state.value.error)
        assertNull(t.requests.last { it.path == "/api/git/repos" }.query["since"])
    }

    /** F91: a list on show that cannot be asked for again stays, and why is said over it until the next answer. */
    @Test fun aListOnShowThatFailsStaysAndIsSaid() = runTest {
        var fails = false
        val t = FakeTransport().on("GET /api/git/repos") { if (fails) failure("git", "Could not read git", status = 500) else ApiResponse(200, GitFx.git("repos-one")) }
            .on("GET /api/git/info", GitFx.git("info-mixed"))
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        fails = true
        s.refresh(); advanceUntilIdle()
        assertNull(s.state.value.error)
        assertTrue(s.state.value.repos.isNotEmpty())
        assertTrue(s.state.value.stale.orEmpty().contains("Could not read git"))
        fails = false
        s.refresh(); advanceUntilIdle()
        assertNull(s.state.value.stale)
    }

    @Test fun aCancelledReadIsNotAnError() = runTest {
        val t = FakeTransport().on("GET /api/git/repos", GitFx.git("repos-one"))
        val gone = object : Transport by t {
            override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse {
                if (request.path == "/api/git/info") throw kotlinx.coroutines.CancellationException("The screen went away")
                return t.exchange(request, progress)
            }
        }
        val s = store(gone)
        val job = launch { s.refresh() }
        advanceUntilIdle()
        assertTrue(job.isCancelled)
        assertNull(s.state.value.views[""]?.error)
    }

    // ─── F55: a late graph answer does not win ───

    private fun page(vararg hashes: String, cursor: String? = null) =
        """{"ok":true,"rev":"r","cursor":${cursor?.let { "\"$it\"" } ?: "null"},"rows":[${hashes.joinToString(",") { """{"hash":"$it","subject":"$it"}""" }}]}"""

    @Test fun aSlowSearchsAnswerDoesNotReplaceTheGraph() = runTest {
        val t = FakeTransport().on("GET /api/git/graph") { r -> ApiResponse(200, if (r.query["q"] != null) page("found") else page("a1", "a2")) }
        val g = Gate(t) { it.query["q"] != null }
        val s = store(g)
        s.openGraph("", search = "fix"); runCurrent()
        s.openGraph(""); advanceUntilIdle()
        g.gate.complete(Unit); advanceUntilIdle()
        val v = s.state.value.graph[""]!!
        assertEquals("", v.search)
        assertEquals(listOf("a1", "a2"), v.rows.map { it.hash })
    }

    // ─── F53: the place is kept only after a stale answer, once ───

    @Test fun theGraphKeepsItsPlaceOnlyAfterAStaleAnswer() = runTest {
        var stale = false
        val t = FakeTransport().on("GET /api/git/graph") { r ->
            when {
                stale && r.query["cursor"] != null -> { stale = false; ApiResponse(409, GitFx.git("graph-stale")) }
                r.query["cursor"] != null -> ApiResponse(200, page("b1", "b2"))
                else -> ApiResponse(200, page("a1", "a2", cursor = "c1"))
            }
        }
        val s = store(t)
        s.openGraph(""); advanceUntilIdle()
        s.moreGraph("", firstVisible = "a2"); advanceUntilIdle()
        assertNull(s.state.value.graph[""]?.anchor)
        // The refs moved under the next page: back to the top, the place kept by the commit that was first in view.
        s.openGraph(""); advanceUntilIdle()
        stale = true
        s.moreGraph("", firstVisible = "a2"); advanceUntilIdle()
        assertEquals("a2", s.state.value.graph[""]?.anchor)
        s.anchorUsed("")
        assertNull(s.state.value.graph[""]?.anchor)
    }

    // ─── F56: a sheet's list that cannot be read says so in the sheet ───

    @Test fun aListThatCannotBeReadSaysSoWhereItIsShown() = runTest {
        var fails = true
        val t = FakeTransport()
            .on("GET /api/git/refs") { if (fails) failure("git", "Could not read the branches", status = 500) else ApiResponse(200, GitFx.git("refs")) }
            .on("GET /api/git/stash") { if (fails) failure("git", "Could not read the stashes", status = 500) else ApiResponse(200, GitFx.git("stash")) }
        val s = store(t)
        s.loadRefs(""); s.loadStashes(""); advanceUntilIdle()
        assertNull(s.state.value.failures[""])
        assertTrue(s.state.value.refsError[""].orEmpty().contains("Could not read the branches"))
        assertTrue(s.state.value.stashesError[""].orEmpty().contains("Could not read the stashes"))
        fails = false
        s.loadRefs(""); s.loadStashes(""); advanceUntilIdle()
        assertNull(s.state.value.refsError[""])
        assertNull(s.state.value.stashesError[""])
        assertNotNull(s.state.value.refs[""])
    }

    // ─── F58: a stopped merge opens its conflicts ───

    @Test fun aStoppedMergeOpensItsFirstConflict() = runTest {
        val events = MutableSharedFlow<ServerEvent>()
        var answer = ApiResponse(409, """{"ok":false,"code":"conflict","error":"The merge stopped: 2 files conflict"}""")
        val t = FakeTransport().on("POST /api/git/do") { answer }.on("GET /api/git/repos", GitFx.git("repos-one"))
            .on("GET /api/git/conflicts", GitFx.git("conflicts")).on("GET /api/git/conflict", GitFx.git("conflict-text"))
            .on("GET /api/git/graph", page("a1")).on("GET /api/git/op", GitFx.git("op-running"))
        val s = store(t, events)
        s.setView("graph"); advanceUntilIdle()
        s.merge("", "feature/clash"); advanceUntilIdle()
        assertEquals("changes", s.state.value.view)
        assertEquals("img.bin", (s.state.value.page as? GitConflictPage)?.file)
        // From a stash's page, by the operation's end event: the same.
        s.closePages()
        answer = ApiResponse(200, GitFx.git("op-running"))
        val job = launch { s.watch() }
        runCurrent()
        s.openCommit("", "abc", stash = true)
        s.stash("", "pop", "abc"); runCurrent()
        events.emit(opEvent("g_1", "failed", """{"error":"The stash conflicts","code":"conflict"}""", act = "stash-pop")); runCurrent()
        assertTrue(s.state.value.page is GitConflictPage)
        job.cancel()
    }

    // ─── F60, F61: a collaborator's file menu, an older server's discard ───

    @Test fun aCollaboratorHasNoFileHistoryOrBlame() {
        val f = GitFile("src/a.js", status = "modified", staged = false)
        val owner = gitFileMenu(GitTabState(), repo, f, object : GitUi {}, "/p/src/a.js").labels()
        assertTrue("File history" in owner); assertTrue("Blame" in owner)
        val collab = gitFileMenu(GitTabState(collaborator = true), repo, f, object : GitUi {}, "/p/src/a.js").labels()
        assertFalse("File history" in collab); assertFalse("Blame" in collab)
    }

    @Test fun anOlderServersDiscardSaysWhatIsStagedGoesToo() {
        val p = GitTabStore.legacyDiscardQuestion(listOf(GitChangedFile("src/a.js", status = "modified")), staged = setOf("src/a.js"))
        assertEquals("This server also throws away what is staged.", p.note)
        assertEquals("", GitTabStore.legacyDiscardQuestion(listOf(GitChangedFile("src/a.js", status = "modified"))).note)
    }

    // ─── F62: a long file's shared text is one lazy row a line ───

    @Test fun sharedTextIsOneRowALine() {
        val big = (1..20_000).joinToString("\n") { "line $it" }
        val parts = listOf(GitConflictPart(t = big), GitConflictPart(n = 1, a = "x", b = "y"), GitConflictPart(t = "end"))
        val rows = conflictRows(parts, emptyMap())
        assertEquals(20_000 + 1 + 1, rows.size)
        assertEquals(1, (rows.first() as ConflictRow.Line).n)
        assertEquals(1, (rows[20_000] as ConflictRow.Card).part)
        assertEquals(20_002, (rows.last() as ConflictRow.Line).n)
    }

    // ─── F142: As it was before, only when git knows it ───

    @Test fun asItWasBeforeOnlyWhenThereIsACommonVersion() {
        assertNull(conflictBase(GitConflictPart(n = 1, a = "x", b = "y", base = null)))
        assertEquals(ConflictBase.Empty, conflictBase(GitConflictPart(n = 1, a = "x", b = "y", base = "")))
        assertEquals(ConflictBase.Lines(listOf("old")), conflictBase(GitConflictPart(n = 1, a = "x", b = "y", base = "old")))
        assertEquals("Nothing: both sides added these lines", ConflictBase.EMPTY_WORDS)
    }

    // ─── F89, F91: Fetch, Pull and Push say why they are off ───

    @Test fun pullAndPushSayWhyTheyAreOff() {
        val s = GitTabState()
        val on = repo.copy(upstream = GitUpstream("origin/main"))
        assertEquals(GitSyncWhy(), gitSyncWhy(s, on))
        val detached = on.copy(head = GitHead(detached = true, hash = "340f18a0", short = "340f18a"))
        assertEquals(GitSyncWhy(pull = "No branch is checked out", push = "No branch is checked out"), gitSyncWhy(s, detached))
        val unborn = on.copy(head = GitHead(branch = "main", unborn = true))
        assertEquals("No commits yet", gitSyncWhy(s, unborn).push)
        val merging = on.copy(doing = GitDoing("merge", label = "Merging"))
        assertEquals(GitSyncWhy(pull = "Finish the merge first", push = "Finish the merge first"), gitSyncWhy(s, merging))
        // Fetch stays on, detached and during a merge (ruling 3); off with no remote and while an act runs.
        val none = s.copy(refs = mapOf("" to GitRefs()))
        assertEquals(GitSyncWhy("This repository has no remote", "This repository has no remote", "This repository has no remote"), gitSyncWhy(none, on))
        assertEquals(BUSY_WHY, gitSyncWhy(s.copy(doing = mapOf("" to "commit")), on).fetch)
    }

    // ─── The README's contracts ───

    @Test fun anotherNamedUpstreamOffersPushingToItsOwnName() = runTest {
        var answer = ApiResponse(409, """{"ok":false,"code":"other-name","error":"This branch follows origin/main","upstream":"origin/main","remote":"origin","branch":"feature"}""")
        val t = FakeTransport().on("POST /api/git/do") { answer }.on("GET /api/git/repos", GitFx.git("repos-one"))
        val s = store(t)
        s.push(""); advanceUntilIdle()
        val e = s.state.value.failures[""]!!
        assertEquals("origin", e.remote); assertEquals("feature", e.branch)
        val ui = StoreGitUi(s, object : GitOutside {
            override fun launch(block: suspend () -> Unit) {}
            override fun copy(text: String, what: String) {}
            override fun openFile(path: String) {}
            override fun showInFiles(dir: String) {}
        })
        val ways = gitFailureWays(e, s.state.value.retry[""], repo, ui)
        assertEquals(listOf("Push to origin/feature and track it"), ways.map { it.first })
        answer = ApiResponse(200, GitFx.git("do-done"))
        ways.single().second(); advanceUntilIdle()
        val last = dos(t).last()
        assertEquals("push", last.str("act")); assertEquals("origin", last.str("remote")); assertEquals("feature", last.str("branch")); assertEquals("true", last.str("setUpstream"))
    }

    @Test fun amendSendsTheHeadItsMessageCameFrom() = runTest {
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("do-done")).on("GET /api/git/repos", GitFx.git("repos-one"))
            .on("GET /api/git/info", GitFx.git("info-mixed")).on("GET /api/git/show", GitFx.git("show-merge"))
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        s.setDraft("", "Words")
        s.setAmend("", true)
        s.amend(""); advanceUntilIdle()
        assertEquals(repo.head!!.hash, dos(t).last().str("expect"))
    }

    @Test fun gitsMergeMessageFillsAnEmptyBox() = runTest {
        val doing = """"doing":{"kind":"merge","step":0,"of":0,"label":"Merging feature/x into main","canSkip":false,"message":"Merge branch 'feature/x'"}"""
        val list = GitFx.git("repos-one").replace("\"doing\": null", doing)
        assertTrue(list.contains("\"message\""))
        val t = FakeTransport().on("GET /api/git/repos", list).on("GET /api/git/info", GitFx.git("info-mixed")).on("GET /api/git/conflicts", GitFx.git("conflicts"))
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        assertEquals("Merge branch 'feature/x'", s.state.value.draft(""))
        // Typed over, it stays the person's.
        s.setDraft("", "Mine"); s.refresh(); advanceUntilIdle()
        assertEquals("Mine", s.state.value.draft(""))
    }

    @Test fun aGraphFilteredByAGoneBranchDropsItAndAsksOnce() = runTest {
        val t = FakeTransport().on("GET /api/git/graph") { r ->
            if (r.query["refs"]?.contains("gone") == true) ApiResponse(404, """{"ok":false,"code":"not-found","error":"No branch gone","refs":["gone"]}""")
            else ApiResponse(200, page("a1"))
        }
        val s = store(t)
        s.openGraph("", refs = listOf("main", "gone")); advanceUntilIdle()
        val g = s.state.value.graph[""]!!
        assertEquals(listOf("main"), g.refs)
        assertEquals(listOf("a1"), g.rows.map { it.hash })
        assertNull(g.error)
        assertEquals(2, t.requests.count { it.path == "/api/git/graph" })
    }

    @Test fun aWorktreeIsNamedByItsShortPlace() {
        val w = CrundiJson.decodeFromString<mv.obitech.crundi.api.model.GitWorktree>("""{"dir":"/home/me/gitproj-fix","short":"../gitproj-fix","branch":"fix/login"}""")
        assertEquals("../gitproj-fix", w.place)
        assertEquals("/home/me/x", mv.obitech.crundi.api.model.GitWorktree(dir = "/home/me/x").place)
        // The same short place beside dir in linkedTo and a branch's worktree (the Director's answer 6).
        assertEquals("../gitproj", CrundiJson.decodeFromString<mv.obitech.crundi.api.model.GitLinkedTo>("""{"dir":"/home/me/gitproj","short":"../gitproj"}""").place)
        assertEquals("../harbour-hotfix", CrundiJson.decodeFromString<mv.obitech.crundi.api.model.GitWorktreeRef>("""{"dir":"/home/me/harbour-hotfix","name":"harbour-hotfix","short":"../harbour-hotfix"}""").place)
        assertEquals("/srv/x", mv.obitech.crundi.api.model.GitWorktreeRef(dir = "/srv/x").place)
        assertEquals("../w", CrundiJson.decodeFromString<GitError>("""{"error":"x","code":"checked-out-elsewhere","worktree":{"dir":"/a/w"},"worktreeShort":"../w"}""").worktreeShort)
    }

    // The server's base is a string ('' when empty), as a and b are; an older one may send lines (the Director's answer 5).
    @Test fun aConflictsBaseComesAsAStringOrAsLines() {
        fun part(json: String) = CrundiJson.decodeFromString<GitConflictPart>(json)
        assertEquals(ConflictBase.Lines(listOf("one", "two")), conflictBase(part("""{"n":1,"a":"x","b":"y","base":"one\ntwo"}""")))
        assertEquals(ConflictBase.Empty, conflictBase(part("""{"n":1,"a":"x","b":"y","base":""}""")))
        assertEquals(ConflictBase.Lines(listOf("one", "two")), conflictBase(part("""{"n":1,"a":"x","b":"y","base":["one","two"]}""")))
        assertNull(conflictBase(part("""{"n":1,"a":"x","b":"y","base":null}""")))
        assertNull(conflictBase(part("""{"n":1,"a":"x","b":"y"}""")))
    }

    // F116: one set of words for the count.
    @Test fun theConflictCountSaysWhenEveryOneHasAChoice() {
        assertEquals("1 of 2 conflicts left", gitConflictsLeft(1, 2))
        assertEquals("1 conflict left", gitConflictsLeft(1, 1))
        assertEquals("Every conflict has a choice", gitConflictsLeft(0, 2))
    }

    private fun List<mv.obitech.crundi.ui.ds.DsAct>.labels() = filterIsInstance<mv.obitech.crundi.ui.ds.DsActItem>().map { it.label }
}
