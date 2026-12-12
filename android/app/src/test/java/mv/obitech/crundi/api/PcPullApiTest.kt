package mv.obitech.crundi.api

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.PcPullRun
import mv.obitech.crundi.ui.chats.PcPulls
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * "Bring changes back" looked at first and in the background (capability
 * "pc-pull"; specs/workers-protocol.md, "Bringing work back: look, choose,
 * cancel"): what the app sends, and how it reads the server's answers and
 * its `pc-pull` event, with fields missing and fields it does not know.
 */
class PcPullApiTest {
    private fun obj(s: String) = CrundiJson.parseToJsonElement(s).jsonObject

    private val previewJson = """{"ok":true,"preview":{"supported":true,"pc":"Studio PC","source":"git","nothing":false,
        "commits":{"count":1,"bytes":329},
        "rows":[
          {"path":"RELEASE.md","size":16,"status":"added","ticked":true},
          {"path":"installers/setup-1.4.0.deb","size":104857600,"status":"added","large":true,"ticked":true},
          {"path":"src/app.js","size":72,"status":"changed","ticked":true},
          {"path":"old.txt","size":0,"status":"removed","ticked":false},
          {"path":"web/node_modules/","dir":true,"cache":true,"files":7,"size":140,"status":"added","ticked":false},
          {"path":"docs/","dir":true,"files":34,"size":340,"status":"added","ticked":true,"someNewField":{"x":1}}
        ],
        "more":{"files":1200,"bytes":5000},
        "total":{"files":1244,"bytes":104863168},"largeBytes":10485760,
        "destination":{"kind":"branch","branch":"pc/studio-pc/d11dcb57","path":"/srv/data/workers/worktrees/demo/d11dcb5751055e30","project":"demo"},
        "choice":{"leave":["old.txt"],"take":[]},"addedLater":true}}"""

    @Test fun thePreviewIsRead() = runBlocking {
        val t = FakeTransport().on("POST /api/workers", previewJson)
        val pv = CrundiClient(t).workers.pullPreview("d11dcb5751055e30")
        val sent = t.requests.last()
        assertEquals("chat-pull-preview", sent.json!!.jsonObject["action"]!!.jsonPrimitive.content)
        assertEquals("d11dcb5751055e30", sent.json!!.jsonObject["chat"]!!.jsonPrimitive.content)
        assertTrue("asking the PC may take a while: the long timeout", sent.slow)
        assertTrue(pv.supported)
        assertEquals("Studio PC", pv.pc)
        assertEquals(1, pv.commits!!.count)
        assertEquals(329L, pv.commits!!.bytes)
        assertEquals(6, pv.rows.size)
        val big = pv.rows[1]
        assertTrue(big.large && big.ticked && !big.cache && !big.dir)
        assertEquals(104857600L, big.size)
        val gone = pv.rows[3]
        assertTrue(gone.removed && !gone.ticked)
        assertEquals(0L, gone.weight)
        val cache = pv.rows[4]
        assertTrue(cache.cache && cache.dir && !cache.ticked)
        assertEquals(7, cache.count)
        assertEquals(34, pv.rows[5].count)
        assertEquals(1200, pv.more!!.files)
        val d = pv.destination!!
        assertTrue(d.isBranch)
        assertEquals("pc/studio-pc/d11dcb57", d.branch)
        assertEquals("demo", d.project)
    }

    @Test fun aPreviewWithLittleInItIsReadToo() = runBlocking {
        // An older worker: no rows, a reason. And an answer with nothing but ok.
        val old = CrundiClient(FakeTransport().on("POST /api/workers", """{"ok":true,"preview":{"supported":false,"pc":"Old Laptop","reason":"The PC app on Old Laptop needs an update to show what would come back and let you choose. You can still bring everything back.","destination":{"kind":"folder","rel":".crundi/pc-changes/u1/","path":"/p/plain/.crundi/pc-changes/u1","project":"plain"}}}""")).workers.pullPreview("u1")
        assertFalse(old.supported)
        assertTrue(old.rows.isEmpty())
        assertNull(old.commits)
        assertFalse(old.destination!!.isBranch)
        assertEquals(".crundi/pc-changes/u1/", old.destination!!.rel)
        val bare = CrundiClient(FakeTransport().on("POST /api/workers", """{"ok":true}""")).workers.pullPreview("u1")
        assertTrue(bare.supported && bare.rows.isEmpty() && bare.destination == null)
        // A row with nothing but its path.
        val thin = CrundiClient(FakeTransport().on("POST /api/workers", """{"ok":true,"preview":{"rows":[{"path":"a.txt"}],"commits":{"count":2}}}""")).workers.pullPreview("u1")
        assertEquals("changed", thin.rows[0].status)
        assertTrue(thin.rows[0].ticked)
        assertNull(thin.commits!!.bytes)
        // Refused in words: the PC is away.
        try {
            CrundiClient(FakeTransport().on("POST /api/workers", """{"ok":false,"offline":true,"error":"Studio PC is offline."}""")).workers.pullPreview("u1")
            fail("an offline PC")
        } catch (e: ApiException) { assertEquals("Studio PC is offline.", e.message) }
    }

    @Test fun startSaysWhatStaysAndAnswersWithTheRun() = runBlocking {
        val t = FakeTransport().on("POST /api/workers", """{"ok":true,"pull":{"id":"u9b2a","chat":"u1","pc":"Studio PC","state":"running","startedAt":"2026-12-10T03:29:31.373Z","endedAt":null,"receivedBytes":0,"totalBytes":0,"files":-1,"canCancel":true,"result":null}}""")
        val api = CrundiClient(t).workers
        val p = api.pullStart("u1", leave = listOf("installers/setup-1.4.0.deb", "docs/"), take = listOf("web/node_modules/"))!!
        val sent = t.requests.last().json!!.jsonObject
        assertEquals("chat-pull-start", sent["action"]!!.jsonPrimitive.content)
        assertEquals(listOf("installers/setup-1.4.0.deb", "docs/"), sent["leave"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertEquals(listOf("web/node_modules/"), sent["take"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertNull(sent["all"])
        assertTrue(p.going && !p.applying && p.canCancel)
        assertEquals("u9b2a", p.id)
        assertEquals(-1, p.files)
        assertNull(p.result)

        // Nothing unticked: empty lists are still sent (the choice is "leave nothing").
        api.pullStart("u1")
        assertEquals(0, t.requests.last().json!!.jsonObject["leave"]!!.jsonArray.size)
        // An older worker: everything, and no lists.
        api.pullStart("u1", all = true)
        val all = t.requests.last().json!!.jsonObject
        assertEquals("true", all["all"]!!.jsonPrimitive.content)
        assertNull(all["leave"])
        assertNull(all["take"])
    }

    @Test fun statusAndCancelAreRead() = runBlocking {
        val done = """{"ok":true,"pull":{"id":"u9","chat":"u1","pc":"Studio PC","state":"done","receivedBytes":4054726,"totalBytes":4054726,"files":3,"canCancel":false,
            "result":{"ok":true,"nothing":false,"text":"Brought back 1 commit, 3 files, 3.9 MB, to branch pc/studio-pc/d11dcb57.","files":3,"bytes":4054726,"commits":1,
            "left":{"files":8,"bytes":104857740},"leftText":"Left on Studio PC: 8 files, 100 MB.","destination":{"kind":"branch","branch":"pc/studio-pc/d11dcb57","path":"/srv/wt","project":"demo"}}}}"""
        val t = FakeTransport().on("POST /api/workers", done)
        val st = CrundiClient(t).workers.pullStatus("u1")
        assertEquals("chat-pull-status", t.requests.last().json!!.jsonObject["action"]!!.jsonPrimitive.content)
        assertFalse(st.going)
        assertEquals("done", st.state)
        assertEquals("Left on Studio PC: 8 files, 100 MB.", st.result!!.leftText)
        assertEquals("/srv/wt", st.result!!.destination!!.path)

        // The server knows of no pull (it restarted): idle, with fields this app does not use.
        val idle = CrundiClient(FakeTransport().on("POST /api/workers", """{"ok":true,"pull":{"id":"","chat":"u1","pc":"Studio PC","state":"idle","startedAt":null,"files":-1,"canCancel":false,"result":null,"last":{"at":"2026-12-10T03:40:56.525Z","ok":true}}}""")).workers.pullStatus("u1")
        assertTrue(idle.idle && !idle.going)
        // No pull in the answer at all is idle as well.
        assertTrue(CrundiClient(FakeTransport().on("POST /api/workers", """{"ok":true}""")).workers.pullStatus("u1").idle)
        // The chat is no longer on a PC: an error in the server's words, not "cannot be reached".
        try {
            CrundiClient(FakeTransport().on("POST /api/workers", """{"ok":false,"status":404,"error":"That chat does not run on a PC."}""", 404)).workers.pullStatus("u1")
            fail("a chat that is gone")
        } catch (e: ApiException) { assertEquals("That chat does not run on a PC.", e.message); assertFalse(e.offline) }

        val c = FakeTransport().on("POST /api/workers", """{"ok":true,"pull":{"id":"u9","chat":"u1","state":"cancelled","canCancel":false,"result":{"ok":false,"cancelled":true,"text":"Cancelled. Nothing was changed on the server; the work is still on Studio PC."}}}""")
        val cancelled = CrundiClient(c).workers.pullCancel("u1")!!
        assertEquals("chat-pull-cancel", c.requests.last().json!!.jsonObject["action"]!!.jsonPrimitive.content)
        assertEquals("cancelled", cancelled.state)
        assertTrue(cancelled.result!!.cancelled)
        // Nothing is arriving any more: refused in words (the app then asks the status).
        try {
            CrundiClient(FakeTransport().on("POST /api/workers", """{"ok":false,"error":"Nothing is being brought back for this chat.","pull":null}""", 400)).workers.pullCancel("u1")
            fail("nothing to cancel")
        } catch (e: ApiException) { assertEquals("Nothing is being brought back for this chat.", e.message) }
    }

    @Test fun theEventIsReadForItsChatOnly() {
        val ev = obj("""{"chat":"u1","pull":{"id":"u9","chat":"u1","pc":"Studio PC","state":"running","receivedBytes":524288,"totalBytes":4054726,"files":3,"canCancel":true,"result":null,"speed":123}}""")
        val p = PcPulls.fromEvent(ev, "u1")!!
        assertEquals(524288L, p.receivedBytes)
        assertEquals(4054726L, p.totalBytes)
        assertTrue(p.going && p.canCancel)
        assertNull("another chat's pull is not this one's", PcPulls.fromEvent(ev, "u2"))
        // The chat named only inside the pull; a frame with no pull; a pull that is not an object.
        assertEquals("u9", PcPulls.fromEvent(obj("""{"pull":{"id":"u9","chat":"u1","state":"applying"}}"""), "u1")!!.id)
        assertNull(PcPulls.fromEvent(obj("""{"chat":"u1"}"""), "u1"))
        assertNull(PcPulls.fromEvent(obj("""{"chat":"u1","pull":"soon"}"""), "u1"))
        // An older worker says neither the total nor the files.
        val old = PcPulls.fromEvent(obj("""{"chat":"u1","pull":{"id":"u9","state":"running","receivedBytes":2048}}"""), "u1")!!
        assertEquals(0L, old.totalBytes)
        assertEquals(-1, old.files)
        assertEquals(PcPullRun(id = "u9", state = "running", receivedBytes = 2048), old)
    }

    @Test fun theChatSaysAPullIsUnderWay() {
        val p = CrundiJson.decodeFromString<Pane>("""{"id":"u1","project":"demo","kind":"ui","where":"worker:w1","pc":{"where":"worker:w1","name":"Studio PC","online":true,"pulling":true}}""")
        assertTrue(p.runsOn!!.pulling)
        // An older server says nothing of it.
        assertFalse(CrundiJson.decodeFromString<Pane>("""{"id":"u1","kind":"ui","where":"worker:w1","pc":{"name":"Studio PC","online":true}}""").runsOn!!.pulling)
    }

    @Test fun anOlderServerKeepsTheOneRequestWay() = runBlocking {
        assertFalse(WorkersApi.pullSupported(setOf("workers", "chat-recap")))
        assertTrue(WorkersApi.pullSupported(setOf("workers", "pc-pull")))
        // The action the app then uses is the old one, and its answer is read as before.
        val t = FakeTransport().on("POST /api/workers", """{"ok":true,"branch":"pc/studio-pc/u1","worktree":"/srv/wt/u1","head":"abc","received":10,"count":2}""")
        val r = CrundiClient(t).workers.pullChat("u1")
        assertEquals("chat-pull", t.requests.last().json!!.jsonObject["action"]!!.jsonPrimitive.content)
        assertEquals("Changes brought back on branch pc/studio-pc/u1 (/srv/wt/u1)", r.words)
    }
}
