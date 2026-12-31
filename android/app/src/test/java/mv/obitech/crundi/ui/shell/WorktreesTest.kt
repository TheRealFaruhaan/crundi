package mv.obitech.crundi.ui.shell

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.api.WorktreesApi
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.api.model.WorktreeKind
import mv.obitech.crundi.api.model.WorktreeList
import mv.obitech.crundi.api.model.WorktreeRemovePlan
import mv.obitech.crundi.api.model.WorktreeRow
import mv.obitech.crundi.api.model.Worktrees
import mv.obitech.crundi.api.model.folder
import mv.obitech.crundi.api.model.listedIn
import mv.obitech.crundi.api.model.worktreeFolderFor
import mv.obitech.crundi.api.model.worktreeFolderLine
import mv.obitech.crundi.api.model.worktreeFolderName
import mv.obitech.crundi.api.model.worktreeRows
import mv.obitech.crundi.api.model.worktreeSize
import mv.obitech.crundi.api.model.worktreesTaken
import mv.obitech.crundi.ui.workspace.git.MemoryGitPrefs
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Worktrees under each project (docs/build/next-4.md B, C, E), on the fixtures the PC's core tests read too
 * (native-v2/crates/core/fixtures/worktrees, copied byte for byte to test resources worktrees/): the same order, words
 * and rules (native-v2/crates/core/src/worktrees.rs).
 */
@OptIn(ExperimentalCoroutinesApi::class)
class WorktreesTest {
    private fun fx(name: String) = javaClass.classLoader!!.getResource("worktrees/$name.json")!!.readText().replace("\r\n", "\n")
    private fun list(name: String) = CrundiJson.decodeFromString(WorktreeList.serializer(), fx(name))
    private fun plan(name: String) = CrundiJson.decodeFromString(WorktreeRemovePlan.serializer(), fx(name))

    @Test fun whereAnEntryBelongs() {
        val st = CrundiJson.decodeFromString(ServerState.serializer(), fx("state"))
        val t = st.terminals
        assertEquals("crundi@login-page-3fa91c", t[0].worktree!!.alias)
        assertNull(t[1].worktree)
        assertEquals("fix/upload-size", t[2].worktree!!.tag)
        assertEquals(listOf("crundi@login-page-3fa91c", "crundi"), listOf(t[0].folder, t[1].folder))
        // The project's workbench: its own, and its worktrees' chats; a worktree's: its own only.
        assertTrue(listedIn(t[0], "crundi", "crundi", true) && listedIn(t[1], "crundi", "crundi", true))
        assertFalse("a worktree's terminal: only in the worktree", listedIn(t[2], "crundi", "crundi", false))
        assertTrue(listedIn(t[2], "crundi@upload-77e0a1", "crundi", false))
        assertTrue(listedIn(t[0], "crundi@login-page-3fa91c", "crundi", true) && !listedIn(t[1], "crundi@login-page-3fa91c", "crundi", true))
        assertFalse(listedIn(t[0], "dhivo", "dhivo", true) || listedIn(t[0], "", "", true))
        assertEquals("an older server's project: none", listOf(8, 0, 0), st.projects.map { it.worktrees })
        // The project's dot counts its worktrees' chats.
        assertEquals(mv.obitech.crundi.api.model.AgentState.NeedsInput, st.projectState("crundi"))
        assertEquals(mv.obitech.crundi.api.model.AgentState.NeedsInput, st.projectState("crundi@login-page-3fa91c"))
        assertNull(st.projectState("dhivo"))
    }

    @Test fun theListInTheOrderEveryClientShows() {
        val l = list("list")
        assertEquals(listOf("w-7", "dev", "1", "8"), listOf(l.rev, l.branch, l.gone.toString(), l.worktrees.size.toString()))
        val r = worktreeRows(l)
        assertEquals("the drawing's order", listOf("fix/upload-size", "login-page", "Factory runs 1", "Collaborators 1", "PCs 3", "old-idea"),
            r.map { when (it) { is WorktreeRow.One -> it.w.name; is WorktreeRow.Group -> "${it.kind.group} ${it.members.size}" } })
        val pcs = r[4] as WorktreeRow.Group
        assertEquals("a chat that is gone: its branch", listOf("farhan-RP-15 · Android tablet", "farhan-RP-15 · Fix the rail", "worker/gone"), pcs.members.map { it.title(true) })
        fun w(name: String) = l.worktrees.first { it.name == name }
        assertEquals("3 changed", w("login-page").marks)
        assertEquals("↑2", w("fix/upload-size").marks)
        assertEquals("folder gone", w("old-idea").marks)
        assertEquals("↓3", w("collab/sam").marks)
        assertEquals("login-page · 3 changed files · Made in Crundi · ~/crundi-project-worktrees/crundi/login-page", w("login-page").words)
        assertEquals("factory/run_mya2 · 5 changed files · 1 commit ahead of dev · Factory run Phase 4: worktrees, running · ~/crundi-factory-worktrees/crundi/run_mya2", w("factory/run_mya2").words)
        assertEquals("old-idea · Its folder is gone · Made in Crundi · ~/crundi-project-worktrees/crundi/old-idea", w("old-idea").words)
        assertNull(w("fix/upload-size").mergeBackRefused(l.branch))
        // F32: nothing to merge only when counted against the project's branch; against its own upstream, the compare.
        assertEquals(Worktrees.MERGE_NOTHING, w("collab/sam").mergeBackRefused(l.branch))
        assertNull("against origin/login-page: the compare says", w("login-page").mergeBackRefused(l.branch))
        assertNull("the project's branch not known: the compare says", w("collab/sam").mergeBackRefused(null))
        assertEquals(Worktrees.GONE, w("old-idea").mergeBackRefused(l.branch))
        // F42: sorted once per list; a list read again is a new list, sorted again.
        assertSame(l.rows, worktreeRows(l))
        assertEquals(r, list("list").rows)
        assertEquals("login-page has 3 changes that are not committed: the merge brings only its commits. Commit them in the worktree first to bring them too.", w("login-page").mergeNote)
        assertEquals(WorktreeKind.Worker, w("worker/gone").kind)
    }

    @Test fun theOddOnes() {
        val l = list("odd")
        assertNull("the project detached", l.branch)
        fun w(id: String) = l.worktrees.first { it.id == id }
        val d = w("try-3f9a2c")
        assertEquals("locked and merging: the merge is said, as the web's", listOf(true, null, true, "merge"), listOf(d.detached, d.changes, d.locked, d.marks))
        assertEquals("No branch, at 3f9a2c1 · A merge is in progress · Locked: on a USB disk · Made by hand · /tmp/try", d.words)
        assertEquals(Worktrees.MERGE_DETACHED, d.mergeBackRefused(l.branch))
        // F40: a lock without a reason says no "Locked: ".
        assertTrue(d.copy(lockReason = "").words.contains(" · Locked · ") && !d.copy(lockReason = " ").words.contains("Locked:"))
        assertTrue(d.copy(lockReason = null).words.contains(" · Locked · "))
        assertEquals("api", w("api").project)
        assertEquals("broken · Git could not read it: fatal: bad object HEAD · Made by hand · ~/w/broken", w("broken").words)
        assertEquals("12 changed · ↑4 ↓1", w("Ünïcode-1a2b3c").marks)
        val same = list("same")
        assertTrue(same.same && same.rev == "w-7")
    }

    /** F85: Clean up asks once for a project, as the web's cleanUp: none holding, no question; the listed ones forced. */
    @Test fun cleanUpAsksOnceForAllThatHoldCommits() {
        fun r(j: String) = CrundiJson.decodeFromString(mv.obitech.crundi.api.model.Worktree.serializer(), j)
        val rows = listOf(
            r("""{"alias":"p@a","name":"a","state":"gone","detached":true,"loose":2}"""),
            r("""{"alias":"p@b","name":"b","state":"gone","detached":true,"loose":1}"""),
            r("""{"alias":"p@c","name":"c","state":"gone","branch":"c","loose":0}"""),
            // On a branch, not counted: its commits are on the branch (the web's `unknown` is detached only).
            r("""{"alias":"p@d","name":"d","state":"gone","branch":"d","loose":null}"""),
            r("""{"alias":"p@e","name":"e","state":"gone","detached":true,"loose":4,"locked":true}"""),
            r("""{"alias":"p@f","name":"f","branch":"f"}"""),
        )
        val c = mv.obitech.crundi.api.model.WorktreeCleanUp.of(rows)
        assertEquals("a locked one stays", listOf("a", "b", "c", "d"), c.gone.map { it.name })
        assertEquals(listOf("p@a", "p@b"), c.force)
        val spec = worktreeCleanUpSpec(c)
        assertEquals("Clean up 4 worktrees?", spec.title)
        assertEquals("Their folders are gone. 2 of them were detached and alone hold 3 commits, which would be lost.", spec.body)
        assertEquals(listOf("a", "b") to listOf("2 commits", "1 commit"), spec.things to spec.thingEnds)
        assertEquals("Clean up and lose them" to true, spec.confirm to spec.danger)
        assertEquals("Keep those", worktreeCleanUpAlt(c)?.label)
        // One: its own question, as before, no other answer.
        val one = mv.obitech.crundi.api.model.WorktreeCleanUp.of(rows.drop(1))
        assertEquals("Clean up b?" to "Clean up", worktreeCleanUpSpec(one).let { it.title to it.confirm })
        assertNull(worktreeCleanUpAlt(one))
        // Not counted: "or more", "may alone hold".
        val x = r("""{"alias":"p@x","name":"x","state":"gone","detached":true,"loose":null}""")
        assertEquals("Their folders are gone. 2 of them were detached and alone hold 2 commits or more, which would be lost.", mv.obitech.crundi.api.model.WorktreeCleanUp.of(listOf(rows[0], x)).words)
        assertEquals("Their folders are gone. x was detached and may alone hold commits git could not count, which would be lost.", mv.obitech.crundi.api.model.WorktreeCleanUp.of(listOf(x)).words)
        assertTrue("none holding: no question", mv.obitech.crundi.api.model.WorktreeCleanUp.of(rows.subList(2, 4)).holding.isEmpty())
    }

    @Test fun whatRemoveWouldDo() {
        val p = plan("remove-dirty")
        assertTrue(p.can && p.loses)
        assertEquals(listOf("A rebase in progress", "src/login.js", "notes.txt", "assets/ (42 files)", "vendor/lib/ (a repository of its own)"), p.changes.map { it.words })
        assertEquals("a status the letter does not say keeps its word", "x (conflicted)", mv.obitech.crundi.api.model.WorktreeChange(file = "x", status = "conflicted").words)
        assertEquals(listOf("node_modules/ 120 MB"), p.skipped.map { "${it.file} ${worktreeSize(it.bytes)}" })
        assertEquals(listOf(".env"), p.ignored)
        assertEquals("Also delete the branch login-page: 3 commits not merged into dev" to false, p.branchTick)
        assertEquals(mapOf("act" to "remove", "alias" to "crundi@login-page", "force" to true, "token" to "t-1"), p.body("crundi@login-page", false))
        assertEquals("unmerged", p.body("crundi@login-page", true)["deleteBranch"])
        val c = plan("remove-clean")
        assertFalse("build output alone needs no force", c.loses)
        assertEquals("Also delete the branch fix/upload-size (merged into dev)" to true, c.branchTick)
        assertEquals("nothing to lose: no force, its token all the same (F70)", mapOf("act" to "remove", "alias" to "crundi@upload", "token" to "t-2", "deleteBranch" to true), c.body("crundi@upload", true))
        // F70: only an unmerged branch at stake: the token goes, so a commit made since the dialog opened is refused (409 stale).
        val u = mv.obitech.crundi.api.model.WorktreeRemovePlan(can = true, branch = "spike", merged = false, unmerged = 1, token = "t-3")
        assertEquals(mapOf("act" to "remove", "alias" to "crundi@spike", "token" to "t-3", "deleteBranch" to "unmerged"), u.body("crundi@spike", true))
        val r = plan("remove-refused")
        assertEquals(listOf(false, "busy", "Fix the login page runs in it. Close it first"), listOf(r.can, r.code, r.reason))
        assertEquals(listOf("Fix the login page"), r.busy.map { it.title })
        val d = plan("remove-detached")
        assertTrue(d.loses && d.branchTick == null)
        assertEquals("3f9a2c1 Try a faster parser", d.loose.single().let { "${it.short} ${it.subject}" })
        // A refused Remove carries what it would do now (its `preview`, 409).
        val body = CrundiJson.parseToJsonElement(fx("stale")).jsonObject
        val s = WorktreesApi.staleList(ApiException(409, "What would be lost changed since it was listed", body))!!
        assertEquals("t-5" to 2, s.token to s.changes.size)
    }

    @Test fun aRowShortOfRoomAndTheMenuLine() {
        val l = list("list")
        fun w(n: String) = l.worktrees.first { it.name == n }
        // Short of room (F80): ahead/behind goes first, then the name is cut down to 64, only then "3 changed" is "3".
        // Widths here: 1 a letter.
        val t = w("login-page").copy(ahead = 1)
        fun fit(x: mv.obitech.crundi.api.model.Worktree, name: Float, room: Float) = x.fitMarks(name, room, 64f, 8f) { it.length.toFloat() }
        assertEquals("3 changed · ↑1", t.marks)
        assertEquals("room for all", "3 changed · ↑1", fit(t, 100f, 200f))
        assertEquals("ahead/behind first; the name whole", "3 changed", fit(t, 100f, 120f))
        assertEquals("the name cut, to 73", "3 changed", fit(t, 100f, 90f))
        assertEquals("the name would be under 64: the word goes", "3", fit(t, 100f, 72f))
        assertEquals("a short name keeps its own width before the word goes", "3", fit(t, 40f, 56f))
        assertEquals("3 changed", fit(t, 40f, 57f))
        assertEquals("ahead/behind alone stays (the web's lineParts)", "↑2", fit(w("fix/upload-size"), 100f, 50f))
        assertEquals("folder gone", fit(w("old-idea"), 100f, 10f))
        // F80: locked, and an operation in progress after the changes, as the web's ("1 changed · merge").
        val m = w("login-page").copy(changes = 1, doing = "merge", ahead = 2)
        assertEquals("1 changed · ↑2 · merge", m.marks)
        assertEquals("1 changed · merge", fit(m, 100f, 120f))
        assertEquals("1 · merge", fit(m, 100f, 80f))
        assertEquals("locked", w("login-page").copy(changes = null, locked = true).marks)
        assertEquals("locked is said when nothing else is", "2 changed", w("login-page").copy(changes = 2, locked = true).marks)
        assertEquals("unreadable · 2 changed", w("login-page").copy(changes = 2, error = "bad").marks)
        // The menu's line does not say the title again.
        val u = w("fix/upload-size")
        assertEquals(u.words.removePrefix("fix/upload-size · "), u.line)
        // New worktree's folder line, as it is typed; "or the next free name" only for a folder known to be there.
        assertEquals("~/crundi-project-worktrees/harbour/feat-Login-page", worktreeFolderLine("~/crundi-project-worktrees/harbour", "feat/Login page", emptyList()))
        assertEquals("~/w/harbour/login-page, or the next free name", worktreeFolderLine("~/w/harbour/", "login-page", listOf("login-page")))
        // Remove's sentence: closed panes and stopped services go with it.
        // F75: what is lost, as the web's loseWords with the Director's "so is 1".
        assertEquals("Its changes are lost: they are in no commit.", mv.obitech.crundi.api.model.worktreeLoseWords(2, 0))
        assertEquals("Its changes are lost, they are in no commit, and so is 1 commit no branch holds.", mv.obitech.crundi.api.model.worktreeLoseWords(1, 1))
        assertEquals("Its changes are lost, they are in no commit, and so are 2 commits no branch holds.", mv.obitech.crundi.api.model.worktreeLoseWords(1, 2))
        assertEquals("A commit no branch holds is lost with it.", mv.obitech.crundi.api.model.worktreeLoseWords(0, 1))
        assertEquals("3 commits no branch holds are lost with it.", mv.obitech.crundi.api.model.worktreeLoseWords(0, 3))
        assertNull(mv.obitech.crundi.api.model.worktreeLoseWords(0, 0))
        assertTrue(worktreeRemoveWords(plan("remove-detached"), "try").startsWith("A commit no branch holds is lost with it.") || worktreeRemoveWords(plan("remove-detached"), "try").contains("no branch holds are lost with it."))
        // F69, F72: refused: "Remove name", the reason as a sentence, what is in the way, Close alone.
        val refused = worktreeRefusedSpec(plan("remove-refused"), "login-page")
        assertEquals(listOf("Remove login-page", "Fix the login page runs in it. Close it first.", "Close"), listOf(refused.title, refused.body, refused.cancel))
        assertTrue(refused.closeOnly)
        assertEquals(listOf("Chat Fix the login page"), refused.things)
        assertEquals("a finished sentence keeps its one full stop", "It runs. Close it first.", mv.obitech.crundi.api.model.worktreeSentence("It runs. Close it first."))
        assertEquals("spike is no longer there: it was removed meanwhile.", worktreeGoneWords("spike"))
        val words = worktreeRemoveWords(plan("remove-dirty"), "upload")
        assertTrue(words, words.contains("2 closed chats go with it.") && words.contains("Its service login-dev is deleted."))
        assertEquals(listOf("!", "M", "U", "U", "U"), plan("remove-dirty").changes.map { worktreeLetter(it.status) })
    }

    @Test fun theFolderANewOneGets() {
        assertEquals("login-page", worktreeFolderName("login-page"))
        assertEquals("a-b", worktreeFolderName("a/b"))
        assertEquals("feat-x-y", worktreeFolderName("feat//x  y"))
        assertEquals("weird", worktreeFolderName("..-weird-.."))
        assertEquals("fix-n-code", worktreeFolderName("fix/ünï code"))
        assertEquals("CON-1", worktreeFolderName("CON"))
        assertEquals("lpt1.txt-1", worktreeFolderName("lpt1.txt"))
        assertEquals("worktree", worktreeFolderName("///"))
        assertEquals(60, worktreeFolderName("x".repeat(80)).length)
        val root = "~/crundi-project-worktrees/crundi"
        assertEquals("letter case aside", "$root/a-b-2", worktreeFolderFor(root, "a/b", listOf("A-B")))
        assertEquals("$root/a-b-3", worktreeFolderFor(root, "a-b", listOf("a-b", "a-b-2")))
        assertEquals(listOf("old-idea", "login-page"), worktreesTaken(list("list")))
    }

    // ─── When to ask ───

    private val scopes = mutableListOf<CoroutineScope>()
    @After fun stop() = scopes.forEach { it.cancel() }

    /** Holds the list's answers until [gate] opens. */
    private class Gate(val t: FakeTransport) : Transport by t {
        var gate = CompletableDeferred<Unit>().apply { complete(Unit) }
        val paths = mutableListOf<String>()
        override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse {
            if (request.path == "/api/worktrees") { paths += request.query.entries.filter { it.value != null }.joinToString("&") { "${it.key}=${it.value}" }; gate.await() }
            return t.exchange(request, progress)
        }
    }

    @Test fun askedOnlyWhileShownFourAtOnceAndOnceMoreAfterAChange() = runTest {
        var answer = fx("list")
        val g = Gate(FakeTransport().on("GET /api/worktrees") { ApiResponse(200, answer) })
        val w = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
        val s = WorktreesStore(CrundiClient(g).worktrees, w, MemoryGitPrefs())
        s.event("crundi", "w-1"); advanceUntilIdle()
        assertTrue("not shown: nothing asked", g.paths.isEmpty())
        g.gate = CompletableDeferred()
        s.show("crundi", true); runCurrent()
        s.show("crundi", true); runCurrent()
        assertEquals("shown in a second place: no second read", listOf("project=crundi"), g.paths)
        s.event("crundi", "w-8"); runCurrent()
        assertEquals("out: joins it", 1, g.paths.size)
        g.gate.complete(Unit); advanceUntilIdle()
        assertEquals("the change while it was out: once more", listOf("project=crundi", "project=crundi&since=w-7"), g.paths)
        assertEquals(8, s.view.value.lists["crundi"]?.worktrees?.size)
        answer = fx("same")
        s.event("crundi", "w-7"); advanceUntilIdle()
        assertEquals("the rev held", 2, g.paths.size)

        // Six projects opened at once: four go, the rest wait for one to end.
        g.paths.clear(); g.gate = CompletableDeferred(); answer = fx("list")
        for (p in listOf("a", "b", "c", "d", "e", "f")) s.show(p, true)
        runCurrent()
        assertEquals(4, g.paths.size)
        s.show("f", false)
        g.gate.complete(Unit); advanceUntilIdle()
        assertEquals("the fifth after one ended; one that left before its turn is not asked", listOf("project=a", "project=b", "project=c", "project=d", "project=e"), g.paths)

        // The app back: every project shown, quietly; nothing else, ever, on a still screen.
        g.paths.clear()
        s.back(); advanceUntilIdle()
        assertEquals(listOf("project=a&since=w-7", "project=b&since=w-7", "project=c&since=w-7", "project=crundi&since=w-7", "project=d&since=w-7", "project=e&since=w-7"), g.paths)
        g.paths.clear()
        testScheduler.advanceTimeBy(600_000); advanceUntilIdle()
        assertTrue("no timer", g.paths.isEmpty())
    }

    /** Step 3: an event that names a worktree, or its menu opening, reads that one; two named, or the project itself,
     *  every row; one asked during a read is read after it, never dropped (F48), even with the rev the read brought. */
    @Test fun oneWorktreeReadAgainAndNothingDropped() = runTest {
        var answer = fx("list")
        val g = Gate(FakeTransport().on("GET /api/worktrees") { ApiResponse(200, answer) })
        val w = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
        val s = WorktreesStore(CrundiClient(g).worktrees, w, MemoryGitPrefs())
        s.show("crundi", true); advanceUntilIdle()
        g.paths.clear(); answer = fx("same")
        g.gate = CompletableDeferred()
        s.event("crundi", "w-8", "crundi@login-page"); runCurrent()
        assertEquals(listOf("project=crundi&since=w-7&worktree=crundi@login-page"), g.paths)
        // Two more during that read: every row after it.
        s.event("crundi", "w-9", "crundi@a"); s.event("crundi", "w-9", "crundi@b"); runCurrent()
        g.gate.complete(Unit); advanceUntilIdle()
        assertEquals(listOf("project=crundi&since=w-7&worktree=crundi@login-page", "project=crundi&since=w-7"), g.paths)
        // One during a read whose answer has its rev: still read after it.
        g.paths.clear(); g.gate = CompletableDeferred()
        s.changed("crundi"); runCurrent()
        s.event("crundi", "w-7", "crundi@c"); runCurrent()
        g.gate.complete(Unit); advanceUntilIdle()
        assertEquals(listOf("project=crundi&since=w-7", "project=crundi&since=w-7&worktree=crundi@c"), g.paths)
        // A menu opens: that one; a project never read: nothing.
        g.paths.clear()
        s.one("crundi", "crundi@d"); s.one("other", "other@x"); advanceUntilIdle()
        assertEquals(listOf("project=crundi&since=w-7&worktree=crundi@d"), g.paths)
    }

    @Test fun withoutTheCapabilityNothingIsAsked() = runTest {
        val t = FakeTransport().on("GET /api/worktrees") { ApiResponse(200, fx("list")) }
        val w = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
        val s = WorktreesStore(CrundiClient(t).worktrees, w, MemoryGitPrefs(), enabled = { false })
        s.show("crundi", true); s.event("crundi", "x"); s.back(); advanceUntilIdle()
        assertTrue(t.requests.isEmpty())
        assertTrue(s.view.value.lists.isEmpty() && s.view.value.errors.isEmpty())
    }

    @Test fun aServerWithoutTheRouteSaysSoOnce() = runTest {
        val t = FakeTransport().on("GET /api/worktrees") { ApiResponse(404, "Not found") }
        val w = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
        val s = WorktreesStore(CrundiClient(t).worktrees, w, MemoryGitPrefs())
        s.show("crundi", true); advanceUntilIdle()
        assertEquals("This server does not list worktrees", s.view.value.errors["crundi"])
    }

    @Test fun theArrowIsKeptOnThisDevice() {
        val prefs = MemoryGitPrefs()
        val s = WorktreesStore(CrundiClient(FakeTransport()).worktrees, CoroutineScope(SupervisorJob()).also { scopes += it }, prefs)
        s.toggle("crundi"); s.toggle("dhivo"); s.toggle("dhivo")
        assertEquals(setOf("crundi"), WorktreesStore(CrundiClient(FakeTransport()).worktrees, CoroutineScope(SupervisorJob()).also { scopes += it }, prefs).view.value.open)
        s.toggleGroup("crundi", WorktreeKind.Factory)
        assertTrue(("crundi" to WorktreeKind.Factory) in s.view.value.groups)
    }

    /** A project's row short of room (the Director's rule, as the PC's): schedule, then services, then a factory that does not need you. */
    @Test fun aProjectRowsMarksGiveWay() {
        val f = 13f to false
        assertEquals(listOf(true, true, true), projectMarksShown(100f, 13f, f, 40f, 6f).toList())
        assertEquals(listOf(false, true, true), projectMarksShown(70f, 13f, f, 40f, 6f).toList())
        assertEquals(listOf(false, true, false), projectMarksShown(50f, 13f, f, 40f, 6f).toList())
        assertEquals(listOf(false, false, false), projectMarksShown(5f, 13f, f, 40f, 6f).toList())
        assertEquals(listOf(false, true, false), projectMarksShown(5f, 13f, 13f to true, 40f, 6f).toList())
    }

    /** A worktree open here that was removed elsewhere: gone from its list, so its project opens. */
    /** The server's later fields (next-4.md, Step 2), each tolerated when missing (an older server's answers). */
    @Test fun theServersLaterFields() {
        fun plan(j: String) = CrundiJson.decodeFromString(mv.obitech.crundi.api.model.WorktreeRemovePlan.serializer(), j)
        val p = plan("""{"can":true,"token":"t","changes":[{"file":"lib/x.c","status":"modified","sub":"vendor/lib"},{"file":"out/","status":"untracked","files":3,"sub":"vendor/lib"}],
            "ignored":[".env","dist/","cache/"],"ignoredFolders":[{"file":"dist/","files":42,"bytes":6144},{"file":"cache/","files":5000,"bytes":3145728,"capped":true}],
            "loose":[{"short":"abc1234","subject":"Fix it","sub":"vendor/lib"}],"busy":[{"kind":"process","id":"4242","title":"bash (pid 4242)"},{"kind":"chat","id":"c","title":"Fix it"}]}""")
        assertEquals(listOf("lib/x.c (in vendor/lib)", "out/ (3 files, in vendor/lib)"), p.changes.map { it.words })
        assertEquals(listOf(".env (ignored)", "dist/ (ignored, 42 files, 6 KB)", "cache/ (ignored, more than 5000 files, 3 MB)"), p.ignoredWords)
        assertEquals(listOf("Fix it (in vendor/lib)"), p.loose.map { it.words })
        assertEquals(listOf("Program bash (pid 4242)", "Chat Fix it"), p.busy.map { it.words })
        // The kind word once (Director, step 3): "Chat (new)", "Terminal Shell".
        fun busy(k: String, t: String) = mv.obitech.crundi.api.model.WorktreeBusy(kind = k, title = t).words
        assertEquals(listOf("Chat (new)", "Terminal Shell", "terminal 2"), listOf(busy("chat", "Chat (new)"), busy("terminal", "Shell"), busy("terminal", "terminal 2")))
        assertEquals(listOf(".env (ignored)"), plan("""{"can":true,"ignored":[".env"]}""").ignoredWords)
        // A gone, detached row's loose: a number, null for unknown, none when not said.
        fun wt(j: String) = CrundiJson.decodeFromString(mv.obitech.crundi.api.model.Worktree.serializer(), j)
        assertEquals(listOf(2, null, 0), listOf(wt("""{"alias":"a","loose":2}""").loose, wt("""{"alias":"a","loose":null}""").loose, wt("""{"alias":"a"}""").loose))
        assertEquals("3 commits only in it would go: nothing else holds them.", mv.obitech.crundi.api.model.worktreeCleanUpWords(3))
        assertEquals("Commits that may be in no branch would go with it.", mv.obitech.crundi.api.model.worktreeCleanUpWords(null))
        // Clean up's answer, as the web's cleanedWords (Director, step 3).
        fun pruned(j: String) = CrundiJson.decodeFromString(mv.obitech.crundi.api.model.WorktreePruned.serializer(), j).words
        assertEquals("an older server's bare answer", "Cleaned up" to true, pruned("""{"ok":true}"""))
        assertEquals("Nothing to clean up", pruned("""{"cleared":[],"kept":[]}""").first)
        assertEquals("Forgot 2 gone worktrees, with 1 closed chat and its service web; kept fix-x, which alone holds commits" to false,
            pruned("""{"cleared":["a","b"],"closed":1,"services":["web"],"kept":[{"alias":"p@x","name":"fix-x","loose":2}]}"""))
        assertEquals("Forgot 1 gone worktree, with 2 closed chats and 2 services", pruned("""{"cleared":["a"],"closed":2,"services":["web","api"]}""").first)
        assertEquals("Kept 2 worktrees, which may alone hold commits: Clean up asks about it next time" to false,
            pruned("""{"cleared":[],"kept":[{"alias":"a@x","name":"old-idea","loose":3},{"alias":"a@y","name":"","loose":null}]}"""))
        // The phone's "crundi /" goes while a worktree is open.
        assertTrue(phoneWordmark(412, worktreeOpen = false))
        assertFalse(phoneWordmark(412, worktreeOpen = true))
        assertFalse(phoneWordmark(360, worktreeOpen = false))
    }

    @Test fun anOpenWorktreeRemovedElsewhere() {
        val l = CrundiJson.decodeFromString(WorktreeList.serializer(), fx("list"))
        assertFalse(mv.obitech.crundi.api.model.worktreeOpenGone(l, l.worktrees[0].alias))
        assertTrue(mv.obitech.crundi.api.model.worktreeOpenGone(l, "crundi@removed-000000"))
        // F28: one whose folder is gone closes too.
        val gone = l.worktrees.first { it.gone }
        assertTrue(mv.obitech.crundi.api.model.worktreeOpenGone(l, gone.alias))
        // A Remove of the one open here says its project opened.
        assertEquals("Removed login-page", mv.obitech.crundi.api.model.worktreeRemovedWords("login-page", false, null))
        assertEquals("Removed login-page: Crundi is open", mv.obitech.crundi.api.model.worktreeRemovedWords("login-page", false, "Crundi"))
        assertEquals("branchDeleted: said; false or missing: not", "Removed login-page, and its branch", mv.obitech.crundi.api.model.worktreeRemovedWords("login-page", true, null))
        // F71, F76: usable while listed with its folder; nothing known before the list is read.
        assertTrue(mv.obitech.crundi.api.model.worktreeUsable(l, l.worktrees.first { !it.gone }.alias))
        assertFalse(mv.obitech.crundi.api.model.worktreeUsable(l, gone.alias))
        assertFalse(mv.obitech.crundi.api.model.worktreeUsable(l, "crundi@removed-000000"))
        assertTrue(mv.obitech.crundi.api.model.worktreeUsable(null, "crundi@anything"))
    }

    /** F28: a saved worktree opens again on start only from a server with worktrees, and for its owner. */
    @Test fun aKeptWorktreeOpensOnlyWhereItCan() {
        val kept = "crundi@login-page-3fa91c" to "crundi"
        val caps = setOf(Worktrees.CAP)
        assertEquals("crundi@login-page-3fa91c", mv.obitech.crundi.api.LiveShellSource.worktreeKept(kept, "crundi", caps, collab = false))
        assertNull("an older server is never sent an @ alias", mv.obitech.crundi.api.LiveShellSource.worktreeKept(kept, "crundi", emptySet(), collab = false))
        assertNull("a collaborator", mv.obitech.crundi.api.LiveShellSource.worktreeKept(kept, "crundi", caps, collab = true))
        assertNull("not yet known who is signed in", mv.obitech.crundi.api.LiveShellSource.worktreeKept(kept, "crundi", caps, collab = null))
        assertNull("another project open", mv.obitech.crundi.api.LiveShellSource.worktreeKept(kept, "dhivo", caps, collab = false))
        // F74, the cold start: worked out on each build, never taken: unknown capability first, then known, it opens.
        val seen = listOf(emptySet(), caps).map { mv.obitech.crundi.api.LiveShellSource.worktreeKept(kept, "crundi", it, collab = false) }
        assertEquals(listOf(null, "crundi@login-page-3fa91c"), seen)
    }

    /** F39: a toggle keeps a list that came in meanwhile; the arrow and a group flip in one change each. */
    @Test fun aToggleKeepsWhatCameIn() = runTest {
        val t = FakeTransport().on("GET /api/worktrees") { ApiResponse(200, fx("list")) }
        val w = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
        val s = WorktreesStore(CrundiClient(t).worktrees, w, MemoryGitPrefs())
        s.show("crundi", true)
        advanceUntilIdle()
        s.toggle("crundi"); s.toggleGroup("crundi", WorktreeKind.Worker)
        val v = s.view.value
        assertTrue("crundi" in v.open && ("crundi" to WorktreeKind.Worker) in v.groups && v.lists["crundi"] != null)
    }

    /** F34: a chat's stream may name its worktree's @ alias as its project; its folder is that, its picture its project's. */
    @Test fun aWorktreesChatFromItsStream() {
        val o = { j: String -> CrundiJson.parseToJsonElement(j).jsonObject }
        val a = mv.obitech.crundi.api.ChatReducer.history("c1", o("""{"project":"crundi@login-page-3fa91c","title":"t"}"""))
        assertEquals(listOf("crundi@login-page-3fa91c", "crundi"), listOf(a.folder, a.home))
        val b = mv.obitech.crundi.api.ChatReducer.history("c1", o("""{"project":"crundi","worktree":{"alias":"crundi@login-page-3fa91c","branch":"login-page"}}"""))
        assertEquals(listOf("crundi@login-page-3fa91c", "crundi"), listOf(b.folder, b.home))
        val c = mv.obitech.crundi.api.ChatReducer.history("c1", o("""{"project":"crundi"}"""))
        assertEquals("an older server's", listOf("crundi", "crundi"), listOf(c.folder, c.home))
    }

    /** F36: the compact chat page says "Project · branch", its menu the branch, and a link to it opens the worktree. */
    @Test fun aWorktreesChatOnItsOwnPage() {
        assertEquals("Crundi · login-page · Working", mv.obitech.crundi.ui.chats.chatSubLine("Crundi", null, false, "Working", branch = "login-page"))
        assertEquals("Crundi · Working", mv.obitech.crundi.ui.chats.chatSubLine("Crundi", null, false, "Working"))
        val rows = mv.obitech.crundi.ui.chats.chatMenu(null, false, {}, {}, {}, {}, worktree = "Worktree login-page")
        assertEquals("Worktree login-page", rows.first().label)
        assertTrue(rows.first().info)
        val wt = mv.obitech.crundi.api.model.Pane("c1", "crundi", worktree = mv.obitech.crundi.api.model.PaneWorktree("crundi@login-page-3fa91c", "3fa91c", "login-page"))
        assertEquals("crundi@login-page-3fa91c" to "crundi", mv.obitech.crundi.api.model.worktreeOfLinkedChat(wt, "crundi"))
        assertNull("open already", mv.obitech.crundi.api.model.worktreeOfLinkedChat(wt, "crundi@login-page-3fa91c"))
        assertNull("the project's own chat", mv.obitech.crundi.api.model.worktreeOfLinkedChat(mv.obitech.crundi.api.model.Pane("c2", "crundi"), "dhivo"))
    }
}
