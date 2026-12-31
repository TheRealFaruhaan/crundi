package mv.obitech.crundi.ui.workspace.git

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.Transport
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

/**
 * Card 312160ec33f87685, Android's part: leaving the graph and coming back while its read is out does not read it a
 * second time; a change while it is out still leads to one more read, also when that read ends in an error.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class GitGraphOnceTest {
    private val scopes = mutableListOf<CoroutineScope>()
    private fun TestScope.work(): CoroutineScope = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
    @After fun stop() = scopes.forEach { it.cancel() }

    private val one = GitFx.git("repos-one")
    private fun at(rev: String) = one.replace("\"rev\": \"rev-2\"", "\"rev\": \"$rev\"")
    private fun page(vararg hashes: String) = """{"ok":true,"rev":"r","cursor":null,"rows":[${hashes.joinToString(",") { """{"hash":"$it","subject":"$it"}""" }}]}"""

    /** Holds the graph's answers while [shut]. */
    private class Gate(val t: FakeTransport) : Transport by t {
        var shut = false
        var gate = CompletableDeferred<Unit>()
        /** The graph's reads as they are asked, held or not. */
        var asked = 0
        override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse {
            if (request.path == "/api/git/graph") asked++
            if (shut && request.path == "/api/git/graph") gate.await()
            return t.exchange(request, progress)
        }
        fun open() { shut = false; gate.complete(Unit); gate = CompletableDeferred() }
    }

    @Test fun comingBackWhileTheReadIsOutDoesNotReadItTwice() = runTest {
        var list = one
        var answer = page("a")
        val t = FakeTransport().on("GET /api/git/repos") { ApiResponse(200, list) }.on("GET /api/git/info", GitFx.git("info-mixed"))
            .on("GET /api/git/graph") { ApiResponse(200, answer) }
        val g = Gate(t)
        val w = work()
        val s = GitTabStore(CrundiClient(g).git, "crundi", w, setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH))
        // A refresh reads the graph in view in its own turn, so it may wait on the gate: launched, never awaited here.
        fun refresh() { w.launch { s.refresh() } }
        fun reads() = g.asked
        refresh(); advanceUntilIdle()
        s.setView("graph"); advanceUntilIdle()
        assertEquals(1, reads())

        // It moves while the graph is not shown; coming back reads it, and its answer is held.
        s.setView("changes"); advanceUntilIdle()
        list = at("rev-3"); refresh(); advanceUntilIdle()
        g.shut = true; answer = page("n", "a")
        s.setView("graph"); runCurrent()
        assertEquals(2, reads())
        // Away and back, twice, while that read is out: no second read.
        s.setView("changes"); runCurrent(); s.setView("graph"); runCurrent()
        s.setView("changes"); runCurrent(); s.setView("graph"); runCurrent()
        refresh(); runCurrent()
        assertEquals("one read for one change", 2, reads())
        g.open(); advanceUntilIdle()
        assertEquals(listOf("n", "a"), s.state.value.graph[""]?.rows?.map { it.hash })
        s.setView("changes"); advanceUntilIdle(); s.setView("graph"); advanceUntilIdle()
        assertEquals("read at this rev: not again", 2, reads())

        // A change while the read is out: one more read, not lost.
        g.shut = true; list = at("rev-4"); refresh(); advanceUntilIdle()
        s.setView("changes"); runCurrent(); s.setView("graph"); runCurrent()
        assertEquals(3, reads())
        answer = page("m", "n", "a")
        list = at("rev-5"); refresh(); runCurrent()
        g.open(); advanceUntilIdle()
        assertEquals("moved under the read: once more", 4, reads())
        assertEquals(listOf("m", "n", "a"), s.state.value.graph[""]?.rows?.map { it.hash })
        refresh(); advanceUntilIdle()
        assertEquals(4, reads())

        // A read that ends in an error: coming back during it does not ask twice; after it, coming back asks again.
        t.on("GET /api/git/graph") { ApiResponse(500, """{"ok":false,"error":"busy"}""") }
        g.shut = true; list = at("rev-6"); refresh(); advanceUntilIdle()
        assertEquals(5, reads())
        s.setView("changes"); runCurrent(); s.setView("graph"); runCurrent()
        assertEquals(5, reads())
        g.open(); advanceUntilIdle()
        assertNotNull(s.state.value.graph[""]?.error)
        t.on("GET /api/git/graph") { ApiResponse(200, page("e")) }
        s.setView("changes"); advanceUntilIdle(); s.setView("graph"); advanceUntilIdle()
        assertEquals("a failed read is asked again", 6, reads())
        assertEquals(listOf("e"), s.state.value.graph[""]?.rows?.map { it.hash })
    }
}
