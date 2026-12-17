package mv.obitech.crundi.api

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import mv.obitech.crundi.api.model.ChatState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * L2 (docs/build/android-live-race.md): a network change that lands just
 * after a connection has opened, before the live socket's loop reached its
 * watch, was lost: the loop read the drop counter after sending the
 * subscriptions, so a change in that gap was already in the value it then
 * waited to change. The counter is now read before the connection opens.
 *
 * The gap is made wide on purpose: a transport that holds the loop's thread
 * right after it has sent the subscription (the history is handed over by
 * then, so the test sees the chat loaded while the loop is still held).
 */
class LiveDropRaceTest {
    private val id = "a1b2c3d4e5f60718"
    private val history = """{"type":"ui-history","id":"$id","session":{"id":"$id","project":"crundi","title":"Browser panel","status":"running","state":"working","messages":[{"id":"u1","kind":"user","text":"go","seq":1}],"agents":[]}}"""

    /** The loop's thread is held up for [ms] right after it has sent a connection's subscriptions (the first connection only). */
    private class HeldUp(private val inner: FakeTransport, private val ms: Long) : Transport by inner {
        @Volatile private var held = false
        override fun socket(listener: SocketListener): SocketConnection {
            val c = inner.socket(listener)
            return object : SocketConnection by c {
                override fun send(text: String): Boolean {
                    val r = c.send(text)
                    if (ms > 0 && !held && text.contains("subscribe-ui")) { held = true; Thread.sleep(ms) }
                    return r
                }
            }
        }
    }

    /** Returns how many connections were made 3 s after the change (and a while longer, to catch a third). */
    private fun go(heldUpMs: Long, waitBeforeTheChangeMs: Long): Int = runBlocking {
        val t = FakeTransport()
        t.eventsEnabled = false
        t.onSocketSend = { sent -> if (sent.contains("\"subscribe-ui\"")) listOf(history) else null }
        val c = CrundiClient(HeldUp(t, heldUpMs))
        var last = ChatState(id)
        val job = launch(Dispatchers.Default) { c.chat(id).collect { last = it } }
        try {
            withTimeout(5_000) { while (!last.loaded) delay(5) }
            delay(waitBeforeTheChangeMs)
            c.networkChanged()
            val made = withTimeoutOrNull(3_000) { while (t.sockets.size < 2) delay(10) } != null
            assertTrue("a second connection within 3 s (connections: ${t.sockets.size})", made)
            // The new one stays: no third connection after the hold-up ends.
            delay(heldUpMs + 300)
            t.sockets.size
        } finally { job.cancel() }
    }

    @Test fun aChangeInTheGapAfterTheSubscriptionMakesASecondConnection() {
        // Every time: the gap is held open 400 ms, and the change lands in it.
        repeat(5) { assertEquals("connections, run ${it + 1}", 2, go(heldUpMs = 400, waitBeforeTheChangeMs = 0)) }
    }

    @Test fun aChangeAfterTheGapStillMakesExactlyTwo() {
        assertEquals(2, go(heldUpMs = 400, waitBeforeTheChangeMs = 800))
    }

    @Test fun aChangeWithNoHoldUpMakesExactlyTwo() {
        assertEquals(2, go(heldUpMs = 0, waitBeforeTheChangeMs = 200))
    }
}
