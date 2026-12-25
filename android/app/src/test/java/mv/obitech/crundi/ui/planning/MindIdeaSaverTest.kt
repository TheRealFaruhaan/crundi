package mv.obitech.crundi.ui.planning

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import mv.obitech.crundi.api.ApiException
import org.junit.Assert.assertEquals
import org.junit.Test
import kotlin.coroutines.EmptyCoroutineContext

/** F31 (UAT 7c, A10): ideas typed quickly and still waiting are added after the person leaves the tab. */
class MindIdeaSaverTest {
    @Test fun waitingIdeasAreAddedAfterLeaving() {
        val test = TestScope(StandardTestDispatcher())
        val lasting = CoroutineScope(test.coroutineContext + SupervisorJob())
        val page = CoroutineScope(test.coroutineContext + SupervisorJob())
        val added = mutableListOf<String>()
        val slow = CompletableDeferred<Unit>()
        val errors = mutableListOf<ApiException>()
        val saver = MindIdeaSaver({ t, _ -> slow.await(); added += t; "id-$t" }, { _, _, _ -> }, lasting, EmptyCoroutineContext) { errors += it }
        val done = mutableListOf<String?>()
        // Three typed quickly, from the page.
        page.launch { listOf("one", "two", "three").forEach { t -> saver.add(t, { null }, null) { done += it } } }
        test.runCurrent()
        // The person leaves the tab: the page's scope ends while the first is still on its way.
        page.cancel()
        slow.complete(Unit)
        test.advanceUntilIdle()
        assertEquals(listOf("one", "two", "three"), added)
        assertEquals(listOf("id-one", "id-two", "id-three"), done)
        assertEquals(0, errors.size)
    }

    /** F31, F75: unless told otherwise, as the route makes it, the ideas go on PlanningScope, which outlives the tab. */
    @Test fun byDefaultTheIdeasGoOnTheScopeThatOutlivesTheTab() {
        val saver = MindIdeaSaver({ t, _ -> t }, { _, _, _ -> }, on = EmptyCoroutineContext) {}
        val scope = MindIdeaSaver::class.java.getDeclaredField("scope").apply { isAccessible = true }.get(saver)
        org.junit.Assert.assertSame(PlanningScope, scope)
    }

    @Test fun aRefusedIdeaIsSaidAndTheNextStillGoes() {
        val test = TestScope(StandardTestDispatcher())
        val lasting = CoroutineScope(test.coroutineContext + SupervisorJob())
        val errors = mutableListOf<String>()
        val added = mutableListOf<String>()
        val saver = MindIdeaSaver({ t, _ -> if (t == "bad") throw ApiException(400, "No"); added += t; t }, { _, _, _ -> }, lasting, EmptyCoroutineContext) { errors += it.message }
        val done = mutableListOf<String?>()
        saver.add("bad", { null }, null) { done += it }
        saver.add("good", { null }, null) { done += it }
        test.advanceUntilIdle()
        assertEquals(listOf("No"), errors)
        assertEquals(listOf(null, "good"), done)
        assertEquals(listOf("good"), added)
    }

    /** F84: an edit on its way when the tab is left still goes; refused, its words and notes are kept for the map. */
    @Test fun anEditGoesAfterLeavingAndARefusedOneIsKept() {
        val test = TestScope(StandardTestDispatcher())
        val lasting = CoroutineScope(test.coroutineContext + SupervisorJob())
        val page = CoroutineScope(test.coroutineContext + SupervisorJob())
        val kept = MindKept()
        val slow = CompletableDeferred<Unit>()
        val sent = mutableListOf<String>()
        val a = mv.obitech.crundi.api.model.MindNode("a", "Old")
        val b = mv.obitech.crundi.api.model.MindNode("b", "Old")
        page.launch {
            saveIdea(kept, a, "New", emptyList(), { slow.await(); sent += "New" }, { false }, lasting, EmptyCoroutineContext) {}
            saveIdea(kept, b, "Other", listOf("A note"), { slow.await(); throw ApiException(400, "No") }, { false }, lasting, EmptyCoroutineContext) {}
        }
        test.runCurrent()
        page.cancel()
        slow.complete(Unit)
        test.advanceUntilIdle()
        assertEquals(listOf("New"), sent)
        assertEquals(setOf("b"), kept.unsaved.keys.toSet())
        assertEquals("Other", kept.unsaved["b"]?.text)
        assertEquals(listOf("A note"), kept.unsaved["b"]?.notes)
    }

    /** Two quick edits of one idea: the second waits for the first, so the newer words are the last to arrive. */
    @Test fun twoQuickEditsOfAnIdeaArriveInOrder() {
        val test = TestScope(StandardTestDispatcher())
        val lasting = CoroutineScope(test.coroutineContext + SupervisorJob())
        val kept = MindKept()
        val slow = CompletableDeferred<Unit>()
        val n = mv.obitech.crundi.api.model.MindNode("a", "Old")
        var server = "Old"
        lasting.launch { saveIdea(kept, n, "First", emptyList(), { slow.await(); server = "First" }, { true }, lasting, EmptyCoroutineContext) {} }
        lasting.launch { saveIdea(kept, n, "Second", emptyList(), { server = "Second" }, { true }, lasting, EmptyCoroutineContext) {} }
        test.runCurrent()
        assertEquals("the second waits", "Old", server)
        slow.complete(Unit)
        test.advanceUntilIdle()
        assertEquals("Second", server)
    }
}
