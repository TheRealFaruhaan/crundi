package mv.obitech.crundi.ui.workspace.git

import kotlinx.serialization.json.JsonNull
import mv.obitech.crundi.api.model.GitBranch
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import org.junit.After
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.GIT_UNSUPPORTED
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.api.GitDo
import mv.obitech.crundi.api.ServerEvent
import mv.obitech.crundi.api.model.GitBlame
import mv.obitech.crundi.api.model.GitChangedFile
import mv.obitech.crundi.api.model.GitCompare
import mv.obitech.crundi.api.model.GitConflict
import mv.obitech.crundi.api.model.GitConflicts
import mv.obitech.crundi.api.model.GitFileHistory
import mv.obitech.crundi.api.model.GitRefs
import mv.obitech.crundi.api.model.GitRepos
import mv.obitech.crundi.api.model.GitStashes
import mv.obitech.crundi.api.model.GitStatus
import mv.obitech.crundi.ui.ds.DiffPick
import mv.obitech.crundi.ui.ds.DiffSelection
import mv.obitech.crundi.ui.ds.DiffLineRef
import mv.obitech.crundi.ui.ds.ask
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** Fixtures in the shapes of build spec 7b, section 3 (hand-written until PB1's generated ones replace them). */
internal object GitFx {
    fun text(name: String): String = javaClass.classLoader!!.getResource(name)!!.readText().replace("\r\n", "\n")
    fun git(name: String) = text("git/$name.json")
    fun graph(name: String) = text("git-graph/$name.json")
}

/**
 * The Git models from the fixtures, GitApi's routes and outcomes, and the tab's state holder: the quiet
 * question that writes nothing when `same`, only changed repositories asked again, ask and stale, running
 * operations, the commit text and folds kept, and an older server's fallbacks.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class GitModelTest {
    private inline fun <reified T> read(name: String): T = CrundiJson.decodeFromString(GitFx.git(name))

    // ─── The shapes ───

    @Test fun reposReadEveryKindAndState() {
        val r: GitRepos = read("repos-several")
        assertEquals("rev-1", r.rev)
        assertFalse(r.truncated)
        assertEquals(listOf("", "libs/shared", "tools/helper"), r.repos.map { it.repo })
        val root = r.repos[0]
        assertEquals("dev", root.head?.branch)
        assertEquals("origin/dev", root.upstream?.name)
        assertEquals(9, root.counts.files)
        assertEquals("fix/login", root.worktrees.single().branch)
        assertTrue(r.repos[1].isSubmodule)
        assertEquals("nested", r.repos[2].kind)
        assertNull(r.repos[2].upstream)
        // A rebase stopped on a detached head: branch is null.
        val busy = read<GitRepos>("repos-doing").repos.single()
        assertTrue(busy.head!!.detached); assertNull(busy.head!!.branch)
        assertEquals("rebase", busy.doing?.kind)
        assertEquals(1, busy.doing?.step); assertEquals(2, busy.doing?.of)
        // One that could not be read keeps its place with why; its null head and counts read as defaults.
        val bad = read<GitRepos>("repos-error").repos[1]
        assertEquals("Git could not do it", bad.error)
        assertNull(bad.head)
        assertEquals(0, bad.counts.files)
        assertTrue(read<GitRepos>("repos-same").same)
        // The samples have no cut list, running operation or unborn head: those in a sample of the test's own.
        val own: GitRepos = CrundiJson.decodeFromString(
            """{"ok":true,"rev":"r","truncated":true,"repos":[{"repo":"","dir":"/x","kind":"root","head":{"branch":"main","detached":false,"hash":null,"short":null,"unborn":true},
              "op":{"id":"op-1","act":"push","state":"running","line":"Writing objects","pct":42,"canCancel":true,"result":null,"error":null}}]}""",
        )
        assertTrue(own.truncated)
        assertTrue(own.repos[0].head!!.unborn)
        assertEquals(42, own.repos[0].op?.pct); assertTrue(own.repos[0].op!!.running)
    }

    @Test fun infoKeepsTodaysFieldsAndAddsTheNewOnes() {
        val s: GitStatus = read("info-mixed")
        assertEquals("dev", s.branch)
        assertEquals(4, s.ahead)
        assertEquals("docs/old name.md", s.files.first { it.status == "renamed" }.from)
        assertTrue(s.files.first { it.file == "libs/shared" }.submodule)
        assertTrue(s.files.first { it.file == "assets/logo.png" }.binary)
        assertEquals("notes/café.txt", s.files.last().file)
        // A file with staged and unstaged changes is a row in each.
        assertEquals(3, s.staged.size)
        assertEquals(1, s.staged.count { it.file == "src/a.js" }); assertEquals(1, s.changes.count { it.file == "src/a.js" })
        assertEquals("rev-1", s.rev)
        val c: GitStatus = read("info-conflicts")
        assertEquals(listOf("img.bin", "src/a.js", "src/gone.js"), c.conflicted.map { it.file })
        assertEquals("deleted-by-them", c.conflicted[2].conflict)
        // A conflicted file is one row, never counted as a change too.
        assertTrue(c.changes.none { it.status == "conflicted" })
        assertTrue(c.changes.isEmpty())
    }

    @Test fun refsStashCompareHistoryBlameConflictsRead() {
        val refs: GitRefs = read("refs")
        assertTrue(refs.branches[0].current)
        assertEquals("origin/dev", refs.branches[0].upstream)
        val fix = refs.branches.single { it.name == "fix/login" }
        assertEquals("demo-fix", fix.worktree?.name)
        assertTrue(refs.branches.single { it.name == "feature/old" }.merged)
        assertEquals("dev", refs.remotes[0].branches[0].local)
        assertTrue(refs.tags[0].annotated); assertFalse(refs.tags[1].annotated)
        assertEquals("Before the rewrite", read<GitStashes>("stash").stashes.single().message)
        val cmp: GitCompare = read("compare")
        assertEquals(8, cmp.aheadCount)
        assertEquals(cmp.aheadCount, cmp.ahead.size)
        assertEquals("Ignore the helper", cmp.ahead.first().subject)
        assertEquals(0, cmp.behindCount); assertTrue(cmp.behind.isEmpty())
        assertEquals(6, cmp.files.size)
        val fh: GitFileHistory = read("file-history")
        // Across a rename: the commit that renamed it names the name before.
        assertEquals("src/login.js", fh.commits.single { it.subject == "Rename the login form" }.from)
        assertEquals("src/login.js", fh.commits.last().file)
        assertNull(fh.cursor)
        val b: GitBlame = read("blame")
        assertEquals(14, b.text.size)
        assertEquals(42, b.lines)
        assertTrue(b.blocks[1].uncommitted)
        assertEquals("", b.blocks[1].author)
        assertEquals("src/a.js", b.blocks[1].previous?.file)
        assertEquals(b.text.size, b.blocks.sumOf { it.count })
        val cs: GitConflicts = read("conflicts")
        assertEquals(listOf("img.bin", "src/a.js", "src/gone.js"), cs.files.map { it.file })
        assertTrue(cs.resolved.isEmpty())
        assertFalse(cs.canContinue)
        val c: GitConflict = read("conflict-text")
        assertTrue(c.sides.a.yours)
        assertEquals("feature/clash", c.sides.b.label)
        assertEquals(3, c.parts.size)
        assertTrue(c.parts[1].isConflict)
        // Without diff3 there is no base.
        assertEquals("\tlet a = 1;\n", c.parts[1].base)
        assertEquals("function load() {\n", c.parts[0].t)
        val diff3: GitConflict = CrundiJson.decodeFromString("""{"ok":true,"file":"a","parts":[{"n":0,"a":"x\n","b":"y\n","base":"w\n"}]}""")
        assertEquals("w\n", diff3.parts.single().base)
    }

    @Test fun refsReadAsObjectsOrAsTodaysNames() {
        val api = client(FakeTransport().on("GET /api/git/show", GitFx.git("show-merge")))
        val c = kotlinx.coroutines.runBlocking { api.commitInfo("crundi", "", "6b0d31c") }
        assertEquals(2, c.parents.size)
        assertEquals("Ada Lovelace", c.committer)
        assertEquals("Brings the login form.", c.body)
        // current and remote come only on branch refs.
        assertEquals(listOf("remote", "tag"), c.refs.map { it.kind })
        assertTrue(c.refs.none { it.current })
        assertEquals(0, c.more)
        val own = CrundiJson.decodeFromString<mv.obitech.crundi.api.model.GitCommitRow>(
            """{"hash":"abc1234","refs":[{"name":"dev","kind":"branch","current":true,"remote":"origin/dev","worktree":null},{"name":"v1","kind":"tag"}]}""",
        )
        assertTrue(own.refs[0].current); assertEquals("origin/dev", own.refs[0].remote); assertFalse(own.refs[1].current)
        // An answer with today's names reads too.
        val old = CrundiJson.decodeFromString<mv.obitech.crundi.api.model.GitCommitRow>("""{"hash":"abc1234","refs":["HEAD -> dev","tag: v1","origin/dev","HEAD"]}""")
        assertEquals(listOf("branch", "tag", "remote", "head"), old.refs.map { it.kind })
        assertEquals(listOf("dev", "v1", "origin/dev", "HEAD"), old.refs.map { it.name })
        assertTrue(old.refs[0].current)
        // A worktree as a bare folder (an early answer) still names it.
        val wt = CrundiJson.decodeFromString<mv.obitech.crundi.api.model.GitBranch>("""{"name":"fix","worktree":"/home/me/wt/fix"}""")
        assertEquals("fix", wt.worktree?.name)
    }

    // ─── GitApi ───

    private fun client(t: FakeTransport) = CrundiClient(t).git

    @Test fun repoIsSentOnlyWhenGiven() = runTest {
        val t = FakeTransport().on("GET /api/git/info", GitFx.git("info-mixed")).on("POST /api/git/stage", """{"ok":true}""")
        val api = client(t)
        api.status("crundi")
        api.status("crundi", "tools/helper", since = "r1")
        api.stage("crundi", listOf("a.js"))
        api.stage("crundi", listOf("a.js"), repo = "tools/helper")
        assertNull(t.requests[0].query["repo"])
        assertEquals("tools/helper", t.requests[1].query["repo"])
        assertEquals("r1", t.requests[1].query["since"])
        assertNull((t.requests[2].json as JsonObject)["repo"])
        assertEquals("tools/helper", (t.requests[3].json as JsonObject)["repo"]?.jsonPrimitive?.contentOrNull)
    }

    @Test fun diffInPartsAsksForWhatItNeeds() = runTest {
        val t = FakeTransport().on("GET /api/git/diff", GitFx.git("diff-words"))
        val d = client(t).diffParts("crundi", "", "src/a.js", "work", whole = true, full = true)
        val q = t.requests.single().query
        assertEquals("1", q["parts"]); assertEquals("work", q["of"]); assertEquals("all", q["context"]); assertEquals("1", q["full"])
        assertEquals("tok-1", d.token)
        assertEquals(2, d.hunks.size)
        assertEquals(listOf(listOf(9, 10)), d.hunks[0].lines[3].w)
        assertTrue(d.hunks[1].lines.last().note)
    }

    @Test fun everyOutcomeOfDo() = runTest {
        fun with(json: String) = client(FakeTransport().on("POST /api/git/do", json))
        assertTrue(with(GitFx.git("do-done")).act("crundi", "", "branch-create", mapOf("name" to "fix/login")).let { it is GitDo.Done && it.op?.said == "Made the branch fix/login" })
        val running = with(GitFx.git("op-running")).act("crundi", "", "fetch")
        assertTrue(running is GitDo.Running && running.op.canCancel)
        // A fetch's pct is null until git says one.
        assertNull((running as GitDo.Running).op.pct)
        val confirm = with(GitFx.git("do-confirm")).act("crundi", "", "discard", mapOf("files" to listOf("src/a.js")))
        assertEquals("tok-1", (confirm as GitDo.Confirm).preview.token)
        val stale = with(GitFx.git("do-stale")).act("crundi", "", "discard", token = "tok-1")
        assertEquals("Discard your changes to 2 files?", (stale as GitDo.Stale).preview.title)
        val dirty = with(GitFx.git("do-dirty")).act("crundi", "", "checkout")
        assertEquals("dirty", (dirty as GitDo.Failed).error.code)
        assertEquals("src/git/run.js", dirty.error.files.single().file)
        assertTrue(dirty.error.detail.orEmpty().contains("would be overwritten"))
        val failedLater = with(GitFx.git("op-failed")).act("crundi", "", "fetch")
        assertEquals("network", (failedLater as GitDo.Failed).error.code)
        assertEquals("The remote cannot be reached", failedLater.error.error)
        val conflict = with("""{"ok":false,"error":"2 files have changes on both sides","code":"conflict","files":[{"file":"a.js"}]}""").act("crundi", "", "merge")
        assertTrue(conflict is GitDo.Conflict)
        // An older server has no /api/git/do: it is not supported, not an error of git.
        assertEquals(GitDo.Unsupported, client(FakeTransport()).act("crundi", null, "fetch"))
    }

    @Test fun doSendsTheActItsArgumentsAndTheToken() = runTest {
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("do-done"))
        client(t).act("crundi", "tools/helper", "lines", mapOf("file" to "a.js", "hunks" to listOf(DiffPick(0, listOf(1, 3)).toArg())), token = "tk")
        val b = t.requests.single().json as JsonObject
        assertEquals("lines", b["act"]!!.jsonPrimitive.content)
        assertEquals("tk", b["token"]!!.jsonPrimitive.content)
        assertEquals("tools/helper", b["repo"]!!.jsonPrimitive.content)
        val h = b["hunks"]!!.jsonArray.single().jsonObject
        assertEquals(listOf(1, 3), h["lines"]!!.jsonArray.map { it.jsonPrimitive.content.toInt() })
    }

    @Test fun theQuestionIsShownAsSent() {
        val p = CrundiJson.decodeFromString<JsonObject>(GitFx.git("preview-reset"))["preview"]!!
        val preview = CrundiJson.decodeFromJsonElement(mv.obitech.crundi.api.model.GitPreview.serializer(), p)
        val a = preview.ask()
        // Every word as the server sends it.
        assertEquals(preview.title, a.title); assertTrue(a.title.startsWith("Reset dev to "))
        assertEquals("Reset and discard", a.confirm)
        assertTrue(a.danger)
        assertEquals(preview.note, a.note); assertTrue(a.note.isNotEmpty())
        assertEquals(7, a.shownFiles.size)
        assertEquals(0, a.restFiles)
        assertEquals(2, a.shownCommits.size)
        assertEquals(0, a.restCommits)
        assertFalse(a.changed)
        assertTrue(preview.ask(changed = true).changed)
        // More than eight: eight shown, the other two and the 12 the server counted "and 14 more".
        val many = preview.copy(files = List(10) { preview.files[it % preview.files.size] }, moreFiles = 12).ask()
        assertEquals(8, many.shownFiles.size)
        assertEquals(14, many.restFiles)
    }

    // ─── The state holder ───

    /** The holder's own scope, on the test's clock (advanceUntilIdle does not wait for backgroundScope's work); cancelled after each test. */
    private val scopes = mutableListOf<CoroutineScope>()
    private fun TestScope.work(): CoroutineScope = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
    @After fun stop() = scopes.forEach { it.cancel() }

    private fun TestScope.store(t: FakeTransport, caps: Set<String> = setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH), prefs: GitPrefs = MemoryGitPrefs(), events: MutableSharedFlow<ServerEvent> = MutableSharedFlow()) =
        GitTabStore(client(t), "crundi", work(), caps, prefs, events = events)

    @Test fun aSameAnswerWritesNothing() = runTest {
        var same = false
        val t = FakeTransport()
            .on("GET /api/git/repos") { ApiResponse(200, if (same) GitFx.git("repos-same") else GitFx.git("repos-several")) }
            .on("GET /api/git/info") { ApiResponse(200, GitFx.git("info-mixed")) }
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        val first = s.state.value
        assertTrue(first.loaded)
        assertEquals(3, first.repos.size)
        assertEquals("rev-1", first.rev)
        assertNotNull(first.views[""]?.info)
        same = true
        val asked = t.requests.size
        s.refresh(); advanceUntilIdle()
        // The very same object: no field of the state was written.
        assertSame(first, s.state.value)
        assertEquals(asked + 1, t.requests.size)
        assertEquals("rev-1", t.requests.last().query["since"])
    }

    @Test fun onlyTheRepositoriesThatChangedAreAskedAgain() = runTest {
        var list = GitFx.git("repos-several")
        val t = FakeTransport()
            .on("GET /api/git/repos") { ApiResponse(200, list) }
            .on("GET /api/git/info") { ApiResponse(200, GitFx.git("info-mixed")) }
        val s = store(t)
        s.fold("tools/helper", true)
        s.refresh(); advanceUntilIdle()
        val infos = { t.requests.filter { it.path == "/api/git/info" }.map { it.query["repo"] } }
        assertEquals(setOf("", "tools/helper"), infos().toSet())
        t.requests.clear()
        // Only tools/helper's own rev moves (rev-4), and the list's (rev-1).
        list = list.replace("\"rev-4\"", "\"rev-9\"").replace("\"rev-1\"", "\"rev-8\"")
        assertTrue(list.contains("rev-9") && list.contains("rev-8"))
        s.refresh(); advanceUntilIdle()
        assertEquals(listOf("tools/helper"), infos())
    }

    @Test fun theListIsAskedEveryEightSecondsOnlyWhileWatched() = runTest {
        val t = FakeTransport().on("GET /api/git/repos", GitFx.git("repos-same")).on("GET /api/git/info", GitFx.git("info-mixed"))
        val events = MutableSharedFlow<ServerEvent>()
        val s = store(t, events = events)
        val job = launch { s.watch() }
        runCurrent()
        val count = { t.requests.count { it.path == "/api/git/repos" } }
        assertEquals(1, count())
        advanceTimeBy(7_900); runCurrent()
        assertEquals(1, count())
        advanceTimeBy(200); runCurrent()
        assertEquals(2, count())
        // A git event of this project asks at once; another project's does not.
        events.emit(ServerEvent("git", CrundiJson.decodeFromString("""{"project":"other","repo":"","rev":"x"}""")))
        runCurrent()
        assertEquals(2, count())
        events.emit(ServerEvent("git", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","rev":"x"}""")))
        runCurrent()
        assertEquals(3, count())
        job.cancel()
        advanceTimeBy(60_000); runCurrent()
        assertEquals(3, count())
    }

    @Test fun askThenConfirmWithTheTokenAndStaleChangesTheQuestionInPlace() = runTest {
        var answer = GitFx.git("do-confirm")
        val t = FakeTransport().on("POST /api/git/do") { ApiResponse(200, answer) }
            .on("GET /api/git/repos", GitFx.git("repos-one"))
        val s = store(t)
        s.discard("", listOf(GitChangedFile("src/a.js")))
        advanceUntilIdle()
        val ask = s.state.value.ask!!
        assertEquals("Discard your changes to a.js?", ask.preview.title)
        assertFalse(ask.stale)
        assertNull((t.requests.last().json as JsonObject)["token"])
        // The file changed meanwhile: the question changes in place and says so.
        // The file changed meanwhile: the stale answer carries a new question with a new token (the sample's
        // token is tok-1 like every sample's; this one is given its own so the swap shows).
        answer = GitFx.git("do-stale").replace("\"tok-1\"", "\"tok-2\"")
        s.confirm(); advanceUntilIdle()
        val again = s.state.value.ask!!
        assertTrue(again.stale)
        assertEquals("Discard your changes to 2 files?", again.preview.title)
        assertEquals("tok-2", again.preview.token)
        assertEquals("tok-1", ((t.requests.last().json as JsonObject)["token"] as JsonPrimitive).content)
        answer = GitFx.git("do-done")
        s.confirm(); advanceUntilIdle()
        assertNull(s.state.value.ask)
        assertEquals("tok-2", ((t.requests.last { it.path == "/api/git/do" }.json as JsonObject)["token"] as JsonPrimitive).content)
    }

    @Test fun theQuestionStaysOpenAndBusyWhileItsAnswerRuns() = runTest {
        val gate = kotlinx.coroutines.CompletableDeferred<Unit>()
        var first = true
        val t = FakeTransport().on("POST /api/git/do") {
            if (first) { first = false; ApiResponse(200, GitFx.git("do-confirm")) } else ApiResponse(200, GitFx.git("do-done"))
        }
        val slow = object : mv.obitech.crundi.api.Transport by t {
            override suspend fun exchange(request: mv.obitech.crundi.api.ApiRequest, progress: mv.obitech.crundi.api.Progress?): ApiResponse {
                if ((request.json as? JsonObject)?.get("token") != null) gate.await()
                return t.exchange(request, progress)
            }
        }
        val s = GitTabStore(CrundiClient(slow).git, "crundi", work(), setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH))
        s.discard("", listOf(GitChangedFile("src/a.js"))); advanceUntilIdle()
        s.confirm(); runCurrent()
        assertTrue(s.state.value.ask!!.busy)
        // Cancel does nothing while it runs.
        s.dismissAsk()
        assertNotNull(s.state.value.ask)
        gate.complete(Unit); advanceUntilIdle()
        assertNull(s.state.value.ask)
    }

    @Test fun aRunningOperationIsFollowedByItsEventsAndCanBeCancelled() = runTest {
        val events = MutableSharedFlow<ServerEvent>()
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("op-running")).on("POST /api/git/cancel", """{"ok":true}""")
            .on("GET /api/git/repos", GitFx.git("repos-one")).on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/op", GitFx.git("op-running"))
        val s = store(t, events = events)
        val said = mutableListOf<String>()
        work().launch { s.said.collect { said += it } }
        val job = launch { s.watch() }
        s.push(""); runCurrent()
        assertEquals("Fetching origin", s.state.value.opIn("")?.title)
        assertNull(s.state.value.opIn("")?.pct)
        events.emit(ServerEvent("git-op", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":${opJson("running", 80)}}""")))
        runCurrent()
        assertEquals(80, s.state.value.opIn("")?.pct)
        s.cancelOp("g_1"); runCurrent()
        assertEquals("/api/git/cancel", t.requests.last { it.method == "POST" }.path)
        events.emit(ServerEvent("git-op", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":${opJson("done", 100, said = "Pushed 2 commits to origin/dev")}}""")))
        runCurrent()
        assertNull(s.state.value.opIn(""))
        assertEquals(listOf("Pushed 2 commits to origin/dev"), said)
        job.cancel()
    }

    /**
     * The act's answer and its `git-op` events race on a real server (seen live): an end is taken once, whichever way it
     * comes first, and a "running" event after the end does not hold the repository busy.
     */
    @Test fun anOperationsEndIsTakenOnceWhicheverComesFirst() = runTest {
        val events = MutableSharedFlow<ServerEvent>()
        var opAnswer = GitFx.git("op-running")
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("do-done"))
            .on("GET /api/git/repos", GitFx.git("repos-one")).on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/op") { ApiResponse(200, opAnswer) }
        // An act's answer held back until [hold] completes.
        var hold: kotlinx.coroutines.CompletableDeferred<Unit>? = null
        val slow = object : mv.obitech.crundi.api.Transport by t {
            override suspend fun exchange(request: mv.obitech.crundi.api.ApiRequest, progress: mv.obitech.crundi.api.Progress?): ApiResponse {
                if (request.path == "/api/git/do") hold?.await()
                return t.exchange(request, progress)
            }
        }
        val s = GitTabStore(CrundiClient(slow).git, "crundi", work(), setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH), events = events)
        val said = mutableListOf<String>()
        work().launch { s.said.collect { said += it } }
        val job = launch { s.watch() }
        runCurrent()
        val event = { state: String, words: String -> ServerEvent("git-op", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":${opJson(state, 100, words)}}""")) }
        // The answer said done; its "running" and "done" events come after.
        s.createBranch("", "fix/login"); runCurrent()
        events.emit(event("running", "")); runCurrent()
        events.emit(event("done", "Made the branch fix/login")); runCurrent()
        assertNull(s.state.value.opIn(""))
        assertTrue(s.state.value.ops.isEmpty())
        assertEquals(listOf("Made the branch fix/login"), said)
        // Another act whose "running" event comes before its answer: said once, not running after.
        said.clear()
        t.on("POST /api/git/do", GitFx.git("do-done").replace("\"g_1\"", "\"g_2\""))
        val two = { state: String -> ServerEvent("git-op", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":${opJson(state, 100, "Made the branch fix/login").replace("\"g_1\"", "\"g_2\"")}}""")) }
        events.emit(two("running")); runCurrent()
        s.createBranch("", "fix/login"); runCurrent()
        events.emit(two("done")); runCurrent()
        assertTrue(s.state.value.ops.isEmpty())
        assertEquals(listOf("Made the branch fix/login"), said)
        // A running act whose end event comes before its own "running" answer: the act stays in progress until the
        // answer, then ends at once, said once; and one whose events ran and ended before its answer is not held running.
        said.clear()
        val gate = kotlinx.coroutines.CompletableDeferred<Unit>().also { hold = it }
        val four = { state: String -> ServerEvent("git-op", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":${opJson(state, 100, "Pushed 2 commits to origin/dev").replace("\"g_1\"", "\"g_4\"")}}""")) }
        t.on("POST /api/git/do", GitFx.git("op-running").replace("\"g_1\"", "\"g_4\""))
        s.push(""); runCurrent()
        events.emit(four("done")); runCurrent()
        assertEquals("push", s.state.value.doing[""])
        gate.complete(Unit); runCurrent(); advanceTimeBy(100); runCurrent()
        assertNull(s.state.value.doing[""])
        assertTrue(s.state.value.ops.isEmpty())
        assertEquals(listOf("Pushed 2 commits to origin/dev"), said)
        said.clear()
        val five = { state: String -> ServerEvent("git-op", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":${opJson(state, 100, "Pushed 2 commits to origin/dev").replace("\"g_1\"", "\"g_5\"")}}""")) }
        val gate5 = kotlinx.coroutines.CompletableDeferred<Unit>().also { hold = it }
        t.on("POST /api/git/do", GitFx.git("op-running").replace("\"g_1\"", "\"g_5\""))
        s.push(""); runCurrent()
        events.emit(five("running")); runCurrent()
        events.emit(five("done")); runCurrent()
        gate5.complete(Unit); runCurrent(); advanceTimeBy(100); runCurrent()
        assertNull(s.state.value.doing[""])
        assertTrue(s.state.value.ops.isEmpty())
        assertEquals(listOf("Pushed 2 commits to origin/dev"), said)
        // Its events end an act before its answer comes; the next act starts meanwhile: the late answer of the first
        // does not end the second's "doing".
        said.clear()
        val gate6 = kotlinx.coroutines.CompletableDeferred<Unit>().also { hold = it }
        val six = { state: String -> ServerEvent("git-op", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":${opJson(state, 100, "Pushed 2 commits to origin/dev").replace("\"g_1\"", "\"g_6\"")}}""")) }
        t.on("POST /api/git/do", GitFx.git("do-done").replace("\"g_1\"", "\"g_6\""))
        s.push(""); runCurrent()
        events.emit(six("running")); runCurrent()
        events.emit(six("done")); runCurrent()
        // Ended, said once, and its act still in progress until its answer.
        assertEquals("push", s.state.value.doing[""])
        assertEquals(listOf("Pushed 2 commits to origin/dev"), said)
        val gate7 = kotlinx.coroutines.CompletableDeferred<Unit>()
        hold = gate7
        s.fetch(""); runCurrent()
        assertEquals("fetch", s.state.value.doing[""])
        gate6.complete(Unit); runCurrent()
        assertEquals("the first act's late answer leaves the second's doing", "fetch", s.state.value.doing[""])
        t.on("POST /api/git/do", GitFx.git("do-done").replace("\"g_1\"", "\"g_7\""))
        gate7.complete(Unit); runCurrent(); advanceTimeBy(100); runCurrent()
        assertNull(s.state.value.doing[""])
        assertEquals(listOf("Pushed 2 commits to origin/dev", "Made the branch fix/login"), said)
        // A running act whose end event never comes (the stream dropped): the list no longer shows it running, so the
        // store asks how it ended and says so once.
        hold = null
        said.clear()
        t.on("POST /api/git/do", GitFx.git("op-running").replace("\"g_1\"", "\"g_3\""))
        s.push(""); runCurrent()
        assertNotNull(s.state.value.opIn(""))
        opAnswer = GitFx.git("op-done").replace("\"g_1\"", "\"g_3\"")
        s.refresh(); runCurrent()
        assertNull(s.state.value.opIn(""))
        assertEquals(listOf("Made the branch fix/login"), said)
        job.cancel()
    }

    /** A merge that stopped, as the real server sends its operation: the error's files as bare paths, and its doing. */
    @Test fun aStoppedMergesOperationIsRead() {
        val op = CrundiJson.decodeFromString<mv.obitech.crundi.api.model.GitOp>(
            """{"id":"g_9","act":"merge","repo":"","title":"Merging feature/clash into dev","state":"failed","line":"","pct":null,"canCancel":false,"startedAt":1,"endedAt":2,"said":"","result":null,""" +
                """"error":{"error":"2 files have changes on both sides. Choose what to keep, then continue","code":"conflict","detail":"CONFLICT (content)","files":["README.md","src/config.js"],"doing":{"kind":"merge","step":0,"of":0,"label":"Merging feature/clash into dev","canSkip":false}}}""",
        )
        assertEquals("conflict", op.error!!.code)
        assertEquals(listOf("README.md", "src/config.js"), op.error!!.files.map { it.file })
        // And the refusal's files as objects, as before.
        val dirty = CrundiJson.decodeFromString<mv.obitech.crundi.api.model.GitError>("""{"error":"x","code":"dirty","files":[{"file":"a.js","status":"modified","add":1,"del":0}]}""")
        assertEquals("a.js", dirty.files.single().file)
    }

    private fun opJson(state: String, pct: Int, said: String = "") =
        """{"id":"g_1","act":"push","repo":"","title":"Pushing dev to origin","state":"$state","line":"Writing objects","pct":$pct,"canCancel":true,"said":"$said"}"""

    @Test fun theCommitTextAndFoldsAreKeptPerRepository() = runTest {
        val prefs = MemoryGitPrefs()
        val t = FakeTransport().on("GET /api/git/repos", GitFx.git("repos-several")).on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("POST /api/git/commit", """{"ok":true}""")
        val s = store(t, prefs = prefs)
        s.setDraft("", "Half a message")
        s.setDraft("tools/helper", "Another")
        s.fold("", true); s.fold("libs/shared", true)
        // A list that did not change keeps the text and the folds; a new holder reads them back.
        s.refresh(); advanceUntilIdle()
        assertEquals("Half a message", s.state.value.draft(""))
        val again = store(t, prefs = prefs)
        again.restoreDraft(""); again.restoreDraft("tools/helper")
        assertEquals("Half a message", again.state.value.draft(""))
        assertEquals("Another", again.state.value.draft("tools/helper"))
        assertEquals(setOf("", "libs/shared"), again.state.value.open)
        // Committed: the text goes, the other repository's stays.
        s.commit(""); advanceUntilIdle()
        assertEquals("", s.state.value.draft(""))
        assertNull(prefs.get("draft:crundi:"))
        assertEquals("Another", prefs.get("draft:crundi:tools/helper"))
        assertEquals("Half a message", (t.requests.first { it.path == "/api/git/commit" }.json as JsonObject)["message"]!!.jsonPrimitive.content)
    }

    @Test fun anOlderServerHasTheRootOnlyAndTodaysRoutes() = runTest {
        var info = GitFx.git("info-mixed")
        val t = FakeTransport().on("GET /api/git/info") { ApiResponse(200, info) }
            .on("GET /api/git/log", """{"commits":[{"hash":"abcdef1234","subject":"First","refs":["HEAD -> dev","tag: v1"]}],"more":true}""")
            .on("POST /api/git/push", """{"ok":true}""").on("POST /api/git/discard", """{"ok":true}""")
        val s = store(t, caps = setOf("kanban-card-run"))
        val said = mutableListOf<String>()
        work().launch { s.said.collect { said += it } }
        s.refresh(); advanceUntilIdle()
        val st = s.state.value
        assertFalse(st.lists); assertFalse(st.graphs)
        assertEquals(listOf(""), st.repos.map { it.repo })
        assertEquals("dev", st.repo?.head?.branch)
        assertEquals(4, st.repo?.ahead)
        // repo is never sent to it: it would act on the root.
        assertTrue(t.requests.none { it.query["repo"] != null })
        // Compared whole: the same answer writes nothing.
        s.refresh(); advanceUntilIdle()
        assertSame(st, s.state.value)
        info = info.replace("\"ahead\": 4", "\"ahead\": 5")
        s.refresh(); advanceUntilIdle()
        assertEquals(5, s.state.value.repo?.ahead)
        // History is today's plain list; push is today's route; what it lacks says so.
        s.openGraph(""); advanceUntilIdle()
        val g = s.state.value.graph[""]!!
        assertTrue(g.flat)
        assertEquals(listOf("dev", "v1"), g.rows.single().refs.map { it.name })
        assertFalse(g.end)
        s.push(""); advanceUntilIdle()
        assertTrue(t.requests.any { it.path == "/api/git/push" })
        s.fetch(""); advanceUntilIdle()
        assertTrue(GIT_UNSUPPORTED in said)
        assertTrue(t.requests.none { it.path == "/api/git/do" })
        // Discard asks here, in 4.2's words, then uses today's route.
        s.discard("", listOf(GitChangedFile("notes/café.txt", status = "untracked")))
        assertEquals("Discard your changes to café.txt?", s.state.value.ask?.preview?.title)
        assertEquals("This cannot be undone. The file is new, so it is deleted", s.state.value.ask?.preview?.body)
        s.confirm(); advanceUntilIdle()
        assertNull(s.state.value.ask)
        assertEquals("notes/café.txt", (t.requests.last { it.path == "/api/git/discard" }.json as JsonObject)["file"]!!.jsonPrimitive.content)
    }

    @Test fun unknownCapabilitiesFallBackOnTheFirst404() = runTest {
        val t = FakeTransport().on("GET /api/git/info", GitFx.git("info-mixed"))
        val s = store(t, caps = emptySet())
        s.refresh(); advanceUntilIdle()
        assertFalse(s.state.value.lists)
        assertEquals(1, s.state.value.repos.size)
    }

    @Test fun anOpenDiffReloadsUnlessLinesAreChosen() = runTest {
        var list = GitFx.git("repos-one")
        val t = FakeTransport().on("GET /api/git/repos") { ApiResponse(200, list) }
            .on("GET /api/git/info", GitFx.git("info-mixed")).on("GET /api/git/diff", GitFx.git("diff-words"))
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        s.openDiff("", "src/a.js", "work"); advanceUntilIdle()
        assertEquals(2, s.state.value.diff?.data?.hunks?.size)
        val diffs = { t.requests.count { it.path == "/api/git/diff" } }
        val before = diffs()
        // The root's own rev (rev-2) and the list's (rev-1) move.
        list = list.replace("\"rev-2\"", "\"rev-12\"").replace("\"rev-1\"", "\"rev-11\"")
        s.refresh(); advanceUntilIdle()
        assertEquals(before + 1, diffs())
        assertFalse(s.state.value.diff!!.changed)
        s.chooseLines(DiffSelection(setOf(DiffLineRef(0, 3))))
        list = list.replace("\"rev-12\"", "\"rev-22\"").replace("\"rev-11\"", "\"rev-21\"")
        s.refresh(); advanceUntilIdle()
        assertEquals(before + 1, diffs())
        assertTrue(s.state.value.diff!!.changed)
        assertEquals(1, s.state.value.diff!!.selection.count)
    }

    @Test fun wholeFileIsRememberedOnTheDevice() = runTest {
        val prefs = MemoryGitPrefs()
        val t = FakeTransport().on("GET /api/git/diff", GitFx.git("diff-words"))
        val s = store(t, prefs = prefs)
        s.openDiff("", "src/a.js", "work"); advanceUntilIdle()
        assertEquals("3", t.requests.last().query["context"])
        s.setWholeFile(true); advanceUntilIdle()
        assertEquals("all", t.requests.last().query["context"])
        assertTrue(store(t, prefs = prefs).state.value.wholeFile)
    }

    @Test fun linesGoWithTheDiffsToken() = runTest {
        val t = FakeTransport().on("GET /api/git/diff", GitFx.git("diff-words")).on("POST /api/git/do", GitFx.git("do-done"))
        val s = store(t)
        s.openDiff("tools/helper", "src/a.js", "work"); advanceUntilIdle()
        s.lines("stage", listOf(DiffPick(0, listOf(3, 5))))
        advanceUntilIdle()
        val b = t.requests.first { it.path == "/api/git/do" }.json as JsonObject
        assertEquals("tok-1", b["diff"]!!.jsonPrimitive.content)
        assertEquals("stage", b["to"]!!.jsonPrimitive.content)
        assertEquals("work", b["of"]!!.jsonPrimitive.content)
        assertEquals("tools/helper", b["repo"]!!.jsonPrimitive.content)
    }

    @Test fun aStoppedMergeOpensTheConflicts() = runTest {
        val t = FakeTransport().on("POST /api/git/do", """{"ok":false,"error":"2 files have changes on both sides. Choose what to keep, then continue","code":"conflict"}""")
        val s = store(t)
        s.act("", "merge", mapOf("ref" to "feature/clash")); advanceUntilIdle()
        assertEquals("changes", s.state.value.view)
        assertTrue(s.state.value.failures.isEmpty())
    }

    // ─── Round 2: the screens' own state ───

    @Test fun backClosesTheInnermostScreenFirst() = runTest {
        val t = FakeTransport().on("GET /api/git/show", GitFx.git("show-merge")).on("GET /api/git/diff", GitFx.git("diff-words"))
        val s = store(t)
        assertFalse(s.back())
        s.openCommit("", "6b0d31c0ffee"); advanceUntilIdle()
        assertEquals("Merge feature/x into dev", s.state.value.commit("", "6b0d31c0ffee")?.info?.subject)
        // A parent opens over its child; a file's diff over the commit.
        s.openCommit("", "e9d71f5aaaa", over = true)
        s.openDiff("", "src/login.js", "commit:e9d71f5aaaa")
        assertEquals(listOf(GitCommitPage("", "6b0d31c0ffee"), GitCommitPage("", "e9d71f5aaaa"), GitDiffPage("")), s.state.value.pages)
        assertTrue(s.back())
        assertNull(s.state.value.diff)
        assertEquals(GitCommitPage("", "e9d71f5aaaa"), s.state.value.page)
        assertTrue(s.back()); assertTrue(s.back())
        assertFalse(s.back())
        // A commit opened from the graph takes the place of what was open.
        s.openCommit("", "6b0d31c0ffee"); s.openCommit("", "e9d71f5aaaa")
        assertEquals(1, s.state.value.pages.size)
        // Changing the view closes what was open over the other.
        s.setView("graph")
        assertTrue(s.state.value.pages.isEmpty())
    }

    @Test fun sideBySideIsRememberedOnceChosen() = runTest {
        val prefs = MemoryGitPrefs()
        val s = store(FakeTransport(), prefs = prefs)
        assertNull(s.state.value.splitChosen)
        s.setSplit(false)
        assertEquals(false, store(FakeTransport(), prefs = prefs).state.value.splitChosen)
        s.setSplit(true)
        assertEquals(true, store(FakeTransport(), prefs = prefs).state.value.splitChosen)
    }

    @Test fun aConflictIsChosenPartByPartThenResolvedAndTheNextOpens() = runTest {
        val t = FakeTransport().on("GET /api/git/conflicts", GitFx.git("conflicts"))
            .on("GET /api/git/conflict", GitFx.git("conflict-text"))
            .on("POST /api/git/do", GitFx.git("do-done"))
        val s = store(t)
        s.loadConflicts(""); advanceUntilIdle()
        s.openConflict("", "src/a.js"); advanceUntilIdle()
        val c = s.state.value.conflict!!
        assertEquals(1, c.conflictCount)
        assertFalse(c.ready)
        assertEquals(GitConflictPage("", "src/a.js"), s.state.value.page)
        s.choose(0, "ba")
        assertTrue(s.state.value.conflict!!.ready)
        s.resolve(); advanceUntilIdle()
        val b = t.requests.last { it.path == "/api/git/do" }.json as JsonObject
        assertEquals("resolve", b["act"]!!.jsonPrimitive.content)
        assertEquals("tok-1", b["conflict"]!!.jsonPrimitive.content)
        assertEquals("parts", b["how"]!!.jsonPrimitive.content)
        assertEquals(listOf("ba"), b["choices"]!!.jsonArray.map { it.jsonPrimitive.content })
        // The next conflicted file opens: the list is read again, and the first other file in it.
        assertEquals("img.bin", s.state.value.conflict?.file)
        assertEquals(2, t.requests.count { it.path == "/api/git/conflicts" })
        // The plain editor sends its text; left-over markers are said, and it can go anyway.
        val markers = """{"ok":false,"error":"The text still has conflict markers","code":"markers"}"""
        val t2 = FakeTransport().on("GET /api/git/conflict", GitFx.git("conflict-text")).on("POST /api/git/do", markers)
        val s2 = store(t2)
        s2.openConflict("", "src/a.js"); advanceUntilIdle()
        s2.editConflict(true)
        // The text as the server sent it, markers and all.
        assertTrue(s2.state.value.conflict!!.text!!.contains("<<<<<<< HEAD"))
        s2.resolve(); advanceUntilIdle()
        assertTrue(s2.state.value.conflict!!.markers)
        s2.resolve(anyway = true); advanceUntilIdle()
        val b2 = t2.requests.last { it.path == "/api/git/do" }.json as JsonObject
        assertEquals("text", b2["how"]!!.jsonPrimitive.content)
        assertEquals("true", b2["anyway"]!!.jsonPrimitive.content)
    }

    @Test fun amendFillsInTheLastMessage() = runTest {
        val t = FakeTransport().on("GET /api/git/repos", GitFx.git("repos-one")).on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/show", GitFx.git("show-merge"))
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        val head = s.state.value.repos.first().head!!.hash
        t.on("GET /api/git/show", GitFx.git("show-merge").replace("6b0d31c0ffee", head))
        s.setAmend("", true); advanceUntilIdle()
        assertTrue("" in s.state.value.amending)
        assertEquals("Merge feature/x into dev\n\nBrings the login form.", s.state.value.draft(""))
        s.setAmend("", false)
        assertFalse("" in s.state.value.amending)
    }

    private fun labels(on: GitMenuOn, c: GitMenuCtx) = GitMenus.items(on, c, object : GitUi {}) {}.filterIsInstance<mv.obitech.crundi.ui.ds.DsActItem>()

    @Test fun theMenusFollowTheMockupsOrderAndSayWhy() {
        val repo = CrundiJson.decodeFromString<GitRepos>(GitFx.git("repos-one")).repos.first()
        // The head's branch as the server's sample names it.
        val h = repo.head!!.branch!!
        val c = GitMenuCtx(repo, "abc1234", "Subject", parents = listOf("p1"))
        assertEquals(
            listOf(
                "Cherry-pick onto $h", "Choose several…", "New branch here…", "Revert",
                "Merge into $h…", "Rebase $h onto this…", "Reset $h to here…",
                "New tag here…", "Compare with $h", "Check out this commit",
                "Copy the hash", "Copy the message",
            ),
            labels(GitMenuOn.Commit, c).map { it.label },
        )
        // Separators between the mockup's groups, none first or last.
        val acts = GitMenus.items(GitMenuOn.Commit, c, object : GitUi {}) {}
        assertEquals(3, acts.count { it == mv.obitech.crundi.ui.ds.DsActSep })
        assertEquals("abc1234", labels(GitMenuOn.Commit, c).first { it.label == "Copy the hash" }.value)
        assertNull(labels(GitMenuOn.Commit, c.copy(phone = true)).first { it.label == "Copy the hash" }.value)
        // The head's own commit (4.3, F111): every row keeps its place; pick, merge, rebase, reset, compare and check out greyed with the reason.
        val own = labels(GitMenuOn.Commit, c.copy(hash = repo.head!!.hash))
        assertEquals(labels(GitMenuOn.Commit, c).map { it.label }, own.map { it.label })
        assertEquals(
            listOf("Cherry-pick onto $h", "Choose several…", "Merge into $h…", "Rebase $h onto this…", "Reset $h to here…", "Compare with $h", "Check out this commit"),
            own.filter { it.why == "This is the commit you are on" }.map { it.label },
        )

        val b = c.copy(ref = "feature/x", branch = GitBranch("feature/x", ahead = 1, upstream = "origin/feature/x"), remote = "origin")
        assertEquals(
            listOf("Check out", "Merge into $h…", "Rebase it onto $h…", "Rebase $h onto it…", "Push", "Compare with $h", "New branch from it…", "Rename…", "Upstream…", "Copy the name", "Delete…"),
            labels(GitMenuOn.Branch, b).map { it.label },
        )
        assertEquals("Enter", labels(GitMenuOn.Branch, b).first().keycap)
        assertEquals("1", labels(GitMenuOn.Branch, b).first { it.label == "Push" }.value)
        assertEquals("origin/feature/x", labels(GitMenuOn.Branch, b).first { it.label == "Upstream…" }.value)
        assertTrue(labels(GitMenuOn.Branch, b).last().danger)
        // The branch the head is on: check out, merge, rebase, compare and delete greyed with the reason; Pull is there.
        val here = labels(GitMenuOn.Branch, b.copy(ref = h, current = true))
        assertEquals(
            listOf("Check out", "Rebase $h onto it…", "Compare with $h", "Delete…"),
            here.filter { it.why == "This is the branch you are on" }.map { it.label },
        )
        assertTrue(here.any { it.label == "Pull" })
        // It can be merged into another branch, when there is one.
        assertEquals("There is no other branch to merge it into", here.first { it.label == "Merge into another branch…" }.why)
        assertNull(labels(GitMenuOn.Branch, b.copy(ref = h, current = true, targets = listOf("feature/x"))).first { it.label == "Merge into another branch…" }.why)
        // In another worktree (the mockup's wtMenu): no rebase, rename or upstream; a push with no upstream says what it makes.
        val wt = labels(GitMenuOn.Branch, b.copy(elsewhere = "../harbour-hotfix", branch = GitBranch("feature/x")))
        assertEquals(listOf("Check out", "Merge into $h…", "Rebase it onto $h…", "Rebase $h onto it…", "Push", "Compare with $h", "New branch from it…", "Rename…", "Upstream…", "Copy the name", "Delete…"), wt.map { it.label })
        assertEquals(listOf("Check out", "Rebase it onto $h…", "Rename…", "Upstream…", "Delete…"), wt.filter { it.why == "Checked out in ../harbour-hotfix" }.map { it.label })
        assertEquals("Checked out in ../harbour-hotfix", wt.first().why)
        assertEquals("Checked out in ../harbour-hotfix", wt.last().why)
        assertEquals("It has no upstream yet: this makes origin/feature/x", wt.first { it.label == "Push" }.description)

        assertEquals(listOf("Check out", "Merge into $h…", "Rebase $h onto it…", "Compare with $h", "New branch from it…", "Copy the name", "Delete on the remote…"), labels(GitMenuOn.Remote, c.copy(ref = "origin/x")).map { it.label })
        assertEquals(listOf("Check out this tag", "New branch here…", "Push the tag", "Compare with $h", "Copy the name", "Delete…"), labels(GitMenuOn.Tag, c.copy(ref = "v1.2", remote = "origin")).map { it.label })
        assertEquals("No remote", labels(GitMenuOn.Tag, c.copy(ref = "v1.2")).first { it.label == "Push the tag" }.why)

        // Reasons: an older server, something under way, several chosen with a merge among them.
        assertEquals(GIT_NOT_SUPPORTED, labels(GitMenuOn.Commit, c.copy(graphs = false)).first { it.label.startsWith("Merge") }.why)
        val doing = c.copy(repo = repo.copy(doing = mv.obitech.crundi.api.model.GitDoing(kind = "rebase")))
        assertEquals("Finish the rebase first", labels(GitMenuOn.Commit, doing).first { it.label.startsWith("Reset") }.why)
        val many = c.copy(picked = listOf("abc1234", "def5678", "0123abc"))
        assertEquals("Cherry-pick 3 commits onto $h", labels(GitMenuOn.Commit, many).first().label)
        assertEquals("A merge commit needs a side", labels(GitMenuOn.Commit, many.copy(pickedMerges = 1)).first().why)
    }

    @Test fun eachMenuRowDoesItsAct() {
        val repo = CrundiJson.decodeFromString<GitRepos>(GitFx.git("repos-one")).repos.first()
        // The head's branch as the server's sample names it.
        val h = repo.head!!.branch!!
        val did = mutableListOf<String>()
        val forms = mutableListOf<GitMenuForm>()
        val ui = object : GitUi {
            override fun merge(repo: String, ref: String, into: String?) { did += "merge $ref" + (into?.let { " into $it" } ?: "") }
            override fun rebase(repo: String, onto: String, branch: String?) { did += "rebase " + (branch?.let { "$it on " } ?: "") + onto }
            override fun cherryPick(repo: String, hashes: List<String>, parent: Int?) { did += "cherry-pick $hashes" }
            override fun revert(repo: String, hash: String, parent: Int?) { did += "revert $hash" }
            override fun reset(repo: String, hash: String) { did += "reset $hash" }
            override fun branchDelete(repo: String, name: String, hasRemote: Boolean) { did += "delete $name $hasRemote" }
            override fun tagPush(repo: String, name: String) { did += "tag-push $name" }
            override fun openCompare(repo: String, from: String, to: String) { did += "compare $from $to" }
        }
        fun run(on: GitMenuOn, c: GitMenuCtx, label: String) = GitMenus.items(on, c, ui) { forms += it }.filterIsInstance<mv.obitech.crundi.ui.ds.DsActItem>().first { it.label == label }.onClick()
        val c = GitMenuCtx(repo, "abc1234", "Subject", parents = listOf("p1"))
        run(GitMenuOn.Commit, c, "Merge into $h…"); run(GitMenuOn.Commit, c, "Rebase $h onto this…"); run(GitMenuOn.Commit, c, "Reset $h to here…")
        run(GitMenuOn.Commit, c, "Cherry-pick onto $h"); run(GitMenuOn.Commit, c, "Revert"); run(GitMenuOn.Commit, c, "Compare with $h")
        run(GitMenuOn.Branch, c.copy(ref = "feature/x", branch = GitBranch("feature/x", upstream = "origin/feature/x")), "Delete…")
        run(GitMenuOn.Tag, c.copy(ref = "v1.2", remote = "origin"), "Push the tag")
        assertEquals(listOf("merge abc1234", "rebase abc1234", "reset abc1234", "cherry-pick [abc1234]", "revert abc1234", "compare $h abc1234", "delete feature/x true", "tag-push v1.2"), did)
        // Another branch than the head's (owner, 23 Dec): it onto the head's, and the head's into another, the main one first.
        did.clear()
        run(GitMenuOn.Branch, c.copy(ref = "feature/x"), "Rebase it onto $h…"); run(GitMenuOn.Branch, c.copy(ref = "feature/x"), "Rebase $h onto it…")
        run(GitMenuOn.Branch, c.copy(ref = h, current = true, targets = listOf("feature/x", "main")), "Merge into another branch…")
        assertEquals(listOf("rebase feature/x on $h", "rebase feature/x", "merge $h into main"), did)
        // A merge commit asks for its side first; the forms open with what they need.
        val merge = c.copy(parents = listOf("p1", "p2"))
        run(GitMenuOn.Commit, merge, "Revert"); run(GitMenuOn.Commit, merge, "Cherry-pick onto $h")
        run(GitMenuOn.Commit, c.copy(remote = "origin"), "New tag here…")
        run(GitMenuOn.Branch, c.copy(ref = "feature/x", remote = "origin"), "Upstream…")
        assertEquals(
            listOf(
                GitMenuForm.Parent("revert", "abc1234", "abc1234", listOf("p1", "p2")), GitMenuForm.Parent("cherry-pick", "abc1234", "abc1234", listOf("p1", "p2")),
                GitMenuForm.NewTag("abc1234", "abc1234", "origin"), GitMenuForm.Upstream("feature/x", null, "origin/feature/x"),
            ),
            forms,
        )
        // An unavailable row does nothing.
        did.clear()
        run(GitMenuOn.Branch, c.copy(ref = h, current = true), "Delete…")
        assertTrue(did.isEmpty())
    }

    // ─── Round 3: step B in the store ───

    private fun doBody(t: FakeTransport) = t.requests.last { it.path == "/api/git/do" }.json as JsonObject
    private fun JsonObject.str(k: String) = this[k]?.jsonPrimitive?.content

    @Test fun stepBActsSendTheSpecsArguments() = runTest {
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("do-done")).on("GET /api/git/graph", GitFx.graph("one-merge"))
        val s = store(t)
        s.rebase("", "dev"); advanceUntilIdle()
        assertEquals("rebase", doBody(t).str("act")); assertEquals("dev", doBody(t).str("onto")); assertNull(doBody(t)["branch"])
        s.revert("", "abc", 2); advanceUntilIdle()
        assertEquals("2", doBody(t).str("parent"))
        s.tagCreate("", " v1.3 ", "abc", " ", push = true); advanceUntilIdle()
        assertEquals("v1.3", doBody(t).str("name")); assertNull(doBody(t)["message"]); assertEquals("true", doBody(t).str("push"))
        s.branchRename("", "feature/x", "feature/y"); advanceUntilIdle()
        assertEquals("branch-rename", doBody(t).str("act")); assertEquals("feature/y", doBody(t).str("to"))
        // Follow nothing: upstream is sent as null, not left out.
        s.upstream("", "feature/x", null); advanceUntilIdle()
        assertEquals(JsonNull, doBody(t)["upstream"])
        s.upstream("", "feature/x", "origin/feature/x"); advanceUntilIdle()
        assertEquals("origin/feature/x", doBody(t).str("upstream"))
        s.pushBranch("", "feature/x", setUpstream = true, remote = "nadia"); advanceUntilIdle()
        assertEquals("push", doBody(t).str("act")); assertEquals("nadia", doBody(t).str("remote")); assertEquals("true", doBody(t).str("setUpstream"))
        s.remoteBranchDelete("", "origin/x"); advanceUntilIdle()
        assertEquals("remote-branch-delete", doBody(t).str("act"))
        s.fetchRemote("", "origin"); advanceUntilIdle()
        assertEquals("origin", doBody(t).str("remote")); assertNull(doBody(t)["prune"])
        // Several commits chosen in any order go oldest first, as the graph has them.
        s.openGraph(""); advanceUntilIdle()
        val rows = s.state.value.graph[""]!!.rows.map { it.hash }
        s.pick(rows[0]); s.pick(rows[2]); s.pick(rows[1])
        assertEquals(3, s.state.value.picked.size)
        s.pick(rows[1]); s.pick(rows[1])
        s.cherryPick("", s.state.value.picked); advanceUntilIdle()
        assertEquals(listOf(rows[2], rows[1], rows[0]), doBody(t)["hashes"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertTrue(s.state.value.picked.isEmpty())
    }

    @Test fun deleteAsksWithOnOriginTooAndTickingItAsksAgain() = runTest {
        val confirm = """{"ok":false,"code":"confirm","error":"","preview":{"act":"tag-delete","title":"Delete the tag v1.2?","confirm":"Delete","danger":true,"token":"tk-a"}}"""
        val t = FakeTransport().on("POST /api/git/do", confirm)
            .on("POST /api/git/preview", """{"ok":true,"preview":{"act":"tag-delete","title":"Delete the tag v1.2?","body":"It goes from origin too","confirm":"Delete","danger":true,"token":"tk-b"}}""")
        val s = store(t)
        s.tagDelete("", "v1.2"); advanceUntilIdle()
        val a = s.state.value.ask!!
        assertEquals(GitAskOption("On origin too", "remote"), a.option)
        s.askOption(true); advanceUntilIdle()
        val p = t.requests.last { it.path == "/api/git/preview" }.json as JsonObject
        assertEquals("true", p.str("remote")); assertEquals("tag-delete", p.str("act"))
        val b = s.state.value.ask!!
        assertEquals("It goes from origin too", b.preview.body)
        assertTrue(b.option!!.on)
        assertFalse(b.stale)
        t.on("POST /api/git/do", GitFx.git("do-done"))
        s.confirm(); advanceUntilIdle()
        assertEquals("tk-b", doBody(t).str("token")); assertEquals("true", doBody(t).str("remote"))
        // A branch with no upstream has no box.
        t.on("POST /api/git/do", confirm)
        s.branchDelete("", "feature/x", hasRemote = false); advanceUntilIdle()
        assertNull(s.state.value.ask!!.option)
    }

    @Test fun resetAndMergeShowThePreviewFirstAndSendItsToken() = runTest {
        val t = FakeTransport().on("POST /api/git/preview", GitFx.git("preview-reset")).on("POST /api/git/do", GitFx.git("do-done"))
        val s = store(t)
        StoreGitUi(s, object : GitOutside {
            override fun launch(block: suspend () -> Unit) {}
            override fun copy(text: String, what: String) {}
            override fun openFile(path: String) {}
            override fun showInFiles(dir: String) {}
        }).reset("", "02d568f")
        advanceUntilIdle()
        val f = s.state.value.form!!
        // The server's words, as sent.
        assertEquals("Reset dev to 02d568f?", f.preview!!.title)
        assertEquals("mixed", (t.requests.last().json as JsonObject).str("mode"))
        s.formArgs(f.args + ("mode" to "hard")); advanceUntilIdle()
        assertEquals("hard", (t.requests.last { it.path == "/api/git/preview" }.json as JsonObject).str("mode"))
        s.submitForm(); advanceUntilIdle()
        assertEquals("reset", doBody(t).str("act")); assertEquals("hard", doBody(t).str("mode")); assertEquals("tok-1", doBody(t).str("token"))
        assertNull(s.state.value.form)
        // Stale: the form stays with the new preview and says so.
        t.on("POST /api/git/do", GitFx.git("do-stale").replace("\"tok-1\"", "\"tok-2\""))
        s.openForm("", "merge", mapOf("ref" to "feature/x")); advanceUntilIdle()
        s.submitForm(mapOf("message" to null, "noFf" to true)); advanceUntilIdle()
        assertEquals("true", doBody(t).str("noFf")); assertEquals("feature/x", doBody(t).str("ref"))
        assertTrue(s.state.value.form!!.stale)
        assertEquals("tok-2", s.state.value.form!!.preview!!.token)
        // An older server has none of it.
        val old = store(FakeTransport(), caps = setOf(GitApi.Caps.REPOS))
        old.openForm("", "merge", mapOf("ref" to "x"))
        assertNull(old.state.value.form)
    }

    @Test fun compareHistoryAndBlameOpenAsPagesAndBackReturns() = runTest {
        val t = FakeTransport().on("GET /api/git/compare", GitFx.git("compare")).on("GET /api/git/file-history", GitFx.git("file-history"))
            .on("GET /api/git/blame", GitFx.git("blame")).on("GET /api/git/repos", GitFx.git("repos-several"))
        val s = store(t)
        s.openCompare("", "dev", "feature/x"); advanceUntilIdle()
        assertEquals(listOf<GitPage>(GitComparePage("")), s.state.value.pages)
        assertEquals(8, s.state.value.compare!!.data!!.aheadCount)
        s.swapCompare(); advanceUntilIdle()
        assertEquals("feature/x", t.requests.last().query["from"]); assertEquals("dev", t.requests.last().query["to"])
        s.compareSide(true)
        assertTrue(s.state.value.compare!!.behind)
        assertEquals(GitComparePage(""), s.state.value.widePage)
        assertTrue(s.back())
        assertNull(s.state.value.compare)

        s.openFileHistory("", "src/signin.js"); advanceUntilIdle()
        // The commit that renamed it names the name before.
        assertEquals("src/login.js", s.state.value.history!!.commits[1].from)
        assertTrue(s.state.value.history!!.end)
        s.setFileView(true); advanceUntilIdle()
        assertEquals(GitFilePage("", "src/signin.js", blame = true), s.state.value.page)
        val bl = s.state.value.blame!!
        assertEquals(14, bl.data!!.text.size)
        // 14 of its 42 lines came: there is more to ask for.
        assertTrue(bl.more)
        val first = bl.data!!.blocks[0].hash
        val none = bl.data!!.blocks[1].hash
        assertEquals(listOf(first, none, first), blameIndex(bl.data!!.blocks, 1, 3).map { it?.hash })
        // Before this: the earlier version under the name it had, over the blame; Back reads the blame of now again.
        s.blameAt("", "src/old.js", "1111111"); advanceUntilIdle()
        assertEquals("1111111", t.requests.last().query["rev"]); assertEquals("src/old.js", t.requests.last().query["file"])
        assertEquals(2, s.state.value.pages.size)
        assertTrue(s.back()); advanceUntilIdle()
        assertNull(s.state.value.blame!!.rev)
        assertNull(t.requests.last().query["rev"])
        assertTrue(s.back())
        assertNull(s.state.value.blame); assertNull(s.state.value.history)

        // From Files: an absolute path or one relative to the project, in the repository that holds it most closely.
        s.refresh(); advanceUntilIdle()
        assertTrue(s.openPath("/home/me/demo/tools/helper/src/a.js", "blame")); advanceUntilIdle()
        assertEquals(GitFilePage("tools/helper", "src/a.js", blame = true), s.state.value.page)
        assertEquals("tools/helper", s.state.value.selected)
        assertTrue(s.openPath("README.md", "history"))
        assertEquals(GitFilePage("", "README.md"), s.state.value.page)
        assertFalse(s.openPath("/elsewhere/x.js", "history"))
    }

    // ─── As the web's step B (the Director's four, round 6) ───

    @Test fun pushToSaysAndSendsWhatTheWebsDoes() = runTest {
        assertEquals("Push to…", gitPushToTitle(listOf("origin", "backup")))
        assertEquals("Push to origin", gitPushToTitle(listOf("origin")))
        assertEquals("Follows origin/dev", gitPushFollows("origin/dev"))
        assertEquals("Not pushed yet", gitPushFollows(null))
        // The remote only when there are several to choose from.
        assertNull(gitPushToArgs(listOf("origin"), "origin", "dev", track = false, tags = true, force = false).remote)
        val a = gitPushToArgs(listOf("origin", "backup"), "backup", "feature/x", track = true, tags = true, force = true)
        assertEquals(GitPushTo("backup", "feature/x", setUpstream = true, tags = true, force = true), a)
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("do-done"))
        val s = store(t)
        s.pushBranch("", a.branch, a.setUpstream, a.remote, a.tags, a.force); advanceUntilIdle()
        val b = doBody(t)
        assertEquals("push", b.str("act")); assertEquals("backup", b.str("remote")); assertEquals("feature/x", b.str("branch"))
        assertEquals("true", b.str("setUpstream")); assertEquals("true", b.str("tags")); assertEquals("true", b.str("force"))
        // None ticked: nothing sent for them.
        s.pushBranch("", "dev"); advanceUntilIdle()
        assertNull(doBody(t)["tags"]); assertNull(doBody(t)["force"]); assertNull(doBody(t)["remote"]); assertNull(doBody(t)["setUpstream"])
    }

    @Test fun changesInACheckoutsWayAreAsked() = runTest {
        var answer = GitFx.git("do-dirty")
        val t = FakeTransport().on("POST /api/git/do") { ApiResponse(200, answer) }.on("GET /api/git/repos", GitFx.git("repos-one"))
        val s = store(t)
        s.checkout("", ref = "feature/x"); advanceUntilIdle()
        // One question with the files in the way, and no alert under the head (the web's).
        val a = s.state.value.ask!!
        assertTrue(s.state.value.failures.isEmpty())
        assertTrue(a.inWay); assertEquals("Check out feature/x?", a.preview.title); assertEquals("Stash and check out", a.preview.confirm)
        assertTrue(a.preview.files.isNotEmpty())
        answer = GitFx.git("do-done")
        s.confirm(); advanceUntilIdle()
        assertEquals("stash", doBody(t).str("changes")); assertEquals("feature/x", doBody(t).str("ref")); assertNull(s.state.value.ask)
        // The third button discards them.
        answer = GitFx.git("do-dirty")
        s.checkout("", ref = "feature/x"); advanceUntilIdle()
        answer = GitFx.git("do-done")
        s.askAlt(); advanceUntilIdle()
        assertEquals("discard", doBody(t).str("changes")); assertNull(s.state.value.ask)
    }

    @Test fun changesInTheWayAreStashedThenTheActTriedAgain() = runTest {
        var answer = GitFx.git("do-dirty")
        val t = FakeTransport().on("POST /api/git/do") { ApiResponse(200, answer) }.on("GET /api/git/repos", GitFx.git("repos-one"))
        val s = store(t)
        s.merge("", "feature/x"); advanceUntilIdle()
        assertEquals("dirty", s.state.value.failures[""]?.code)
        val repo = CrundiJson.decodeFromString<mv.obitech.crundi.api.model.GitRepos>(GitFx.git("repos-one")).repos.first()
        val asked = mutableListOf<String>()
        val ui = object : GitUi {
            override fun stashThenRetry(repo: String) { asked += "stash:$repo" }
            override fun retry(repo: String, more: Map<String, Any?>) { asked += "retry:$more" }
            override fun skipOp(repo: String) { asked += "skip" }
            override fun abortOp(repo: String) { asked += "abort" }
        }
        // Not a checkout: one way, stash them then try again.
        val ways = gitFailureWays(s.state.value.failures[""]!!, s.state.value.retry[""], repo, ui)
        assertEquals(listOf("Stash them, then try again"), ways.map { it.first })
        ways.single().second(); assertEquals(listOf("stash:"), asked)
        // The store: stash-save with its words and the new files, then the same merge again.
        answer = GitFx.git("do-done")
        s.stashThenRetry(""); advanceUntilIdle()
        val dos = t.requests.filter { it.path == "/api/git/do" }.map { it.json as JsonObject }
        val stash = dos[dos.size - 2]
        assertEquals("stash-save", stash.str("act")); assertEquals("Before trying again", stash.str("message")); assertEquals("true", stash.str("untracked"))
        assertEquals("merge", dos.last().str("act")); assertEquals("feature/x", dos.last().str("ref"))
        assertTrue(s.state.value.failures.isEmpty())
        // Nothing left of this commit: Skip this commit… when it can be skipped, and Abort….
        val empty = mv.obitech.crundi.api.model.GitError("Nothing is left of this commit", "empty")
        val doing = mv.obitech.crundi.api.model.GitDoing("cherry-pick", 1, 2, "Cherry-picking", canSkip = true)
        assertEquals(listOf("Skip this commit…", "Abort…"), gitFailureWays(empty, null, repo.copy(doing = doing), ui).map { it.first })
        assertEquals(listOf("Abort…"), gitFailureWays(empty, null, repo.copy(doing = doing.copy(canSkip = false)), ui).map { it.first })
    }

    /** A running act's "when it worked" (stash, then try again) waits for its operation's end. */
    @Test fun aRunningActsNextStepWaitsForItsEnd() = runTest {
        val events = MutableSharedFlow<ServerEvent>()
        val t = FakeTransport().on("POST /api/git/do", GitFx.git("op-running")).on("GET /api/git/repos", GitFx.git("repos-one")).on("GET /api/git/op", GitFx.git("op-running"))
        val s = store(t, events = events)
        val job = launch { s.watch() }
        runCurrent()
        var then = 0
        s.act("", "fetch", onDone = { then++ }); runCurrent()
        assertEquals(0, then)
        events.emit(ServerEvent("git-op", CrundiJson.decodeFromString("""{"project":"crundi","repo":"","op":${opJson("done", 100, "Fetched")}}""")))
        runCurrent()
        assertEquals(1, then)
        job.cancel()
    }

    @Test fun skipIsSkipThisCommitEverywhere() {
        val rel = "src/main/java/mv/obitech/crundi/ui/workspace/git"
        val dir = generateSequence(java.io.File("").absoluteFile) { it.parentFile }
            .flatMap { sequenceOf(java.io.File(it, rel), java.io.File(it, "app/$rel"), java.io.File(it, "android/app/$rel")) }
            .first { it.isDirectory }
        val all = dir.listFiles { f -> f.extension == "kt" }!!.joinToString("\n") { it.readText() }
        assertFalse("\"Skip…\" is \"Skip this commit…\" now", all.contains("\"Skip…\""))
        assertTrue(all.contains("\"Skip this commit…\""))
    }

    @Test fun compareMergeIsOffWhenTheOtherEndBringsNothing() {
        val c = GitCompareView("", "dev", "feature/x", GitCompare("dev", "feature/x", aheadCount = 0), loading = false)
        assertEquals("dev already has everything in feature/x", gitCompareMergeWhy(c, "dev"))
        assertNull(gitCompareMergeWhy(c.copy(data = c.data!!.copy(aheadCount = 3)), "dev"))
        // Not read yet, or the first end is not the head: not known, so on.
        assertNull(gitCompareMergeWhy(c.copy(data = null), "dev"))
        assertNull(gitCompareMergeWhy(c, "main"))
        // The merge message goes only when changed.
        val start = gitMergeMessage("feature/x")
        assertNull(gitMergeArgs(start, start, noFf = false, squash = false)["message"])
        assertNull(gitMergeArgs("  $start ", start, noFf = false, squash = false)["message"])
        assertEquals("Bring in the seat map", gitMergeArgs("Bring in the seat map", start, noFf = true, squash = false)["message"])
        assertEquals(true, gitMergeArgs(start, start, noFf = true, squash = false)["noFf"])
        assertNull(gitMergeArgs("Changed", start, noFf = true, squash = true)["message"])
    }

    /** F116: a file deleted or added on one side says which, by the name the server gives; without it, "on one side". */
    @Test fun aConflictSaysWhichSideDeletedTheFile() {
        val sides = mv.obitech.crundi.api.model.GitConflictSides(mv.obitech.crundi.api.model.GitConflictSide("main"), mv.obitech.crundi.api.model.GitConflictSide("feature/x"))
        assertEquals("deleted in main", GitWords.conflict("deleted-by-us", sides))
        assertEquals("deleted in feature/x", GitWords.conflict("deleted-by-them", sides))
        assertEquals("added in main", GitWords.conflict("added-by-us", sides))
        assertEquals("deleted on one side", GitWords.conflict("deleted-by-us"))
        assertEquals("both changed it", GitWords.conflict("both-modified", sides))
    }

    /** The branch a merge goes into, and the one a cherry-pick or revert was asked for, are always said (another one may be checked out meanwhile). */
    @Test fun mergeCherryPickAndRevertSayTheirBranch() = runTest {
        val t = FakeTransport().on("GET /api/git/repos", GitFx.git("repos-several")).on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("POST /api/git/preview", GitFx.git("preview-reset")).on("POST /api/git/do", GitFx.git("do-done"))
        val s = store(t)
        s.refresh(); advanceUntilIdle()
        val head = s.headBranch("")!!
        s.mergeForm("", "feature/x"); advanceUntilIdle()
        assertEquals(head, s.state.value.form!!.args["into"])
        assertEquals(head, (t.requests.last { it.path == "/api/git/preview" }.json as JsonObject).str("into"))
        s.mergeForm("", "feature/x", into = "other"); advanceUntilIdle()
        assertEquals("other", s.state.value.form!!.args["into"])
        s.closeForm()
        s.revert("", "02d568f"); advanceUntilIdle()
        assertEquals(head, doBody(t).str("on"))
        s.cherryPick("", listOf("02d568f")); advanceUntilIdle()
        assertEquals(head, doBody(t).str("on"))
    }

    /** "On origin too" names the branch when it is called otherwise there, and the remote it is on. */
    @Test fun deleteNamesTheRemoteBranchWhenItIsCalledOtherwise() = runTest {
        val refs = """{"ok":true,"rev":"r","branches":[{"name":"dev-old","upstream":"origin/dev"},{"name":"same","upstream":"origin/same"},{"name":"mine","upstream":"team/fork/mine"}],"remotes":[{"name":"origin"},{"name":"team"},{"name":"team/fork"}],"tags":[]}"""
        val confirm = """{"ok":false,"code":"confirm","error":"","preview":{"act":"branch-delete","title":"Delete?","confirm":"Delete","danger":true,"token":"tk"}}"""
        val t = FakeTransport().on("GET /api/git/refs", refs).on("POST /api/git/do", confirm)
        val s = store(t)
        s.loadRefs(""); advanceUntilIdle()
        for ((name, words) in listOf("dev-old" to "dev on origin too", "same" to "On origin too", "mine" to "On team/fork too")) {
            s.branchDelete("", name, hasRemote = true); advanceUntilIdle()
            assertEquals(words, s.state.value.ask!!.option!!.label)
            s.dismissAsk()
        }
    }

    /** A merge commit against its second parent: that side's own files, from a server that knows `against` and from one that does not. */
    @Test fun aMergesOtherParentShowsItsOwnFiles() = runTest {
        fun commit(file: String, against: String) = """{"ok":true,"commit":{"hash":"m1","short":"m1","subject":"Merge","parents":["p1","p2"],"files":[{"file":"$file","status":"M","add":1,"del":0}]$against}}"""
        val t = FakeTransport().on("GET /api/git/show", commit("first.js", ""))
        val s = store(t)
        s.openCommit("", "m1"); advanceUntilIdle()
        s.openDiff("", "first.js", "commit:m1"); advanceUntilIdle()
        t.on("GET /api/git/show", commit("second.js", ""","against":"p2""""))
        s.commitAgainst("", "m1", 1); advanceUntilIdle()
        val v = s.state.value.commit("", "m1")!!
        assertEquals(1, v.parent)
        assertEquals(listOf("second.js"), v.shown!!.files.map { it.file })
        // The open diff is of a file this side has.
        assertEquals("second.js", s.state.value.diff!!.file); assertEquals("commit:m1:p2", s.state.value.diff!!.of)
        s.commitAgainst("", "m1", 0); advanceUntilIdle()
        assertEquals(listOf("first.js"), s.state.value.commit("", "m1")!!.shown!!.files.map { it.file })
        // An older server answers with the first parent's: the compare of the two has the others.
        val old = FakeTransport().on("GET /api/git/show", commit("first.js", ""))
            .on("GET /api/git/compare", """{"ok":true,"files":[{"file":"side.js","status":"A","add":2,"del":0}],"filesCount":3}""")
        val o = store(old)
        o.openCommit("", "m1"); advanceUntilIdle()
        o.commitAgainst("", "m1", 1); advanceUntilIdle()
        val side = o.state.value.commit("", "m1")!!.shown!!
        assertEquals(listOf("side.js"), side.files.map { it.file }); assertEquals(2, side.more)
        assertEquals("p2", old.requests.last { it.path == "/api/git/compare" }.query["from"])
    }
}
