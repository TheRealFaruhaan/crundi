# Android chat: a network change just after a connection opens is lost

Found in redesign phase 1 (14 Dec 2026) through one red full run of the Android suite. Not phase 1's code and not fixed there: the board card "Android chat: a network change just after a connection opens is lost" rides with phase 3 (`docs/redesign-plan.md`). Below: the Android lead's write-up as it was filed, then the scratch test that reproduces the fault every time (it was never committed as a test; put it under `android/app/src/test/java/mv/obitech/crundi/api/` to run it).

## The write-up

```
A network change that lands just after a connection has opened is lost (Android, api/Live.kt)
Android lead, 14 Dec. Found through one red full run of the Android suite; not this phase's code, and not fixed here
(this phase adds files under android/app/src/main and changes none). For a card.

WHAT FAILED
  ChatNetworkSwitchTest.aLateCloseOfTheOldConnectionLeavesTheNewOneAlone (android/app/src/test/.../api/ChatNetworkSwitchTest.kt:117):
  "Timed out waiting for 5000 ms" in `while (t.sockets.size < 2)`: after c.networkChanged() no second connection was made.
  Once, in the one full run made at a load of about 12 (the machine's other work; the run took 12m 29s where 8 to 9 is usual).
  The class alone, straight after: 6 of 6 pass. In this run's earlier full runs it passed every time.
  The test and the code under it are dev's (commit 0284035d); nothing of this phase is involved.

WHAT LOSES THE CHANGE
  LiveSocket.run(), android/app/src/main/java/mv/obitech/crundi/api/Live.kt. Each time round its loop it opens a connection,
  sends the subscriptions again (lines 291 to 297), and only then reads the drop counter and starts watching it:
      val d0 = drop.value                       (line 303)
      ... launch { drop.first { it != d0 } ... closed.complete(KICKED) ... }
  reconnect() (line 346, called by CrundiClient.networkChanged()) is `drop.value++; kick.value++`.
  If reconnect() runs after the connection is open but before line 303 has read the counter, d0 is already the new value:
  the watch waits for a further change that never comes, and kick only matters to a connection that is waiting to retry.
  The connection, dead since the network changed, is kept. Nothing else notices until the chat's resync goes unanswered
  (RESYNC_ANSWER_MS, 20 s) or OkHttp's ping does (up to a minute): the chat stays "working" and stopped mid-word meanwhile,
  which is the fault 0284035d set out to end.
  The gap is from the connection opening to line 303: normally well under a millisecond; under load, as long as the loop's
  thread is kept waiting. The test asks for the change the moment the chat's history shows, which is inside that gap
  whenever the loop's thread has been held up after sending the subscription.

HOW OFTEN, AND REPRODUCED
  By chance: once in this run's full runs, under heavy load.
  On purpose, every time (the scratch test's source is screens/android-final-run/ZzDropRace.kt.txt, its output drop-race.txt):
  a transport that holds the loop's thread 400 ms right after it has sent the subscription.
    networkChanged() as soon as the history shows (in the gap):   no second connection within 3 s (1 connection)
    networkChanged() 800 ms later (after the gap):                a second connection
    no hold-up, networkChanged() 200 ms later:                    a second connection

A FIX, PROPOSED (one line moved, in Live.kt)
  Read the counter before the connection is opened, at the top of the loop's turn, beside `val mine = ...`:
      val d0 = drop.value
  and leave the watch as it is. A change that lands while the connection is opening, or between its opening and the
  watch starting, then differs from d0 at once: the watch drops the connection just made and the loop makes another,
  which is right, since a connection opened across a network change is as suspect as an old one.
  The event stream's loop (LiveEvents, lines 99 to 124) reads its kick counter before it connects (k0 at line 99), so it
  does not have the gap.
  A test for it: the scratch test's "in the gap" case, with the hold-up, expecting a second connection.
  With that fix ChatNetworkSwitchTest's own wait needs no change. Without it the test cannot be made steady from test code:
  nothing a test can see says the loop has read its counter, so it could only wait a while and hope, or ask twice and risk
  a third connection, which its last assertion (2 connections) forbids.
```

## The scratch test (ZzDropRace.kt)

```kotlin
package mv.obitech.crundi.api

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import mv.obitech.crundi.api.model.ChatState
import org.junit.Test

/** Scratch, not committed: a network change that lands just after a connection has opened, before the live socket's loop has read its drop counter. */
class ZzDropRace {
    private val id = "a1b2c3d4e5f60718"
    private val history = """{"type":"ui-history","id":"$id","session":{"id":"$id","project":"crundi","title":"Browser panel","status":"running","state":"working","messages":[{"id":"u1","kind":"user","text":"go","seq":1}],"agents":[]}}"""
    private val out = java.io.File("/home/crundi/.config/crundi/data/factory-runs/run_mxkyuou1d70fe5/shared/screens/android-final-run/drop-race.txt")

    /** The loop's thread is held up for `ms` right after it has sent a connection's subscriptions (the history has been handed over by then). */
    private class HeldUp(private val inner: FakeTransport, private val ms: Long) : Transport by inner {
        override fun socket(listener: SocketListener): SocketConnection {
            val c = inner.socket(listener)
            return object : SocketConnection by c {
                override fun send(text: String): Boolean { val r = c.send(text); if (text.contains("subscribe-ui")) Thread.sleep(ms); return r }
            }
        }
    }

    private fun go(what: String, heldUpMs: Long, waitBeforeTheChangeMs: Long) = runBlocking {
        val t = FakeTransport()
        t.eventsEnabled = false
        t.onSocketSend = { sent -> if (sent.contains("\"subscribe-ui\"")) listOf(history) else null }
        val c = CrundiClient(HeldUp(t, heldUpMs))
        var last = ChatState(id)
        val job = launch(Dispatchers.Default) { c.chat(id).collect { last = it } }
        withTimeout(5_000) { while (!last.loaded) delay(10) }
        delay(waitBeforeTheChangeMs)
        c.networkChanged()
        val made = withTimeoutOrNull(3_000) { while (t.sockets.size < 2) delay(10) } != null
        synchronized(out) { out.appendText("$what: the loop's thread held up $heldUpMs ms after the subscriptions; networkChanged() $waitBeforeTheChangeMs ms after the history showed; a second connection within 3 s: $made (connections: ${t.sockets.size})\n") }
        job.cancel()
    }

    @Test fun inTheGap() = go("in the gap", heldUpMs = 400, waitBeforeTheChangeMs = 0)
    @Test fun afterTheGap() = go("after the gap", heldUpMs = 400, waitBeforeTheChangeMs = 800)
    @Test fun noHoldUp() = go("no hold-up", heldUpMs = 0, waitBeforeTheChangeMs = 200)
}
```
