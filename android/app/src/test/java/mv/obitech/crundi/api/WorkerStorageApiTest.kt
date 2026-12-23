package mv.obitech.crundi.api

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** What Crundi keeps on a PC (capability "worker-storage"): what each ask sends and how an answer or a refusal reads. */
class WorkerStorageApiTest {
    private val report = """{"ok":true,"worker":"w1","name":"Studio PC","online":true,"supported":true,"reportAt":"2026-12-23T11:56:00.000Z",
        "report":{"at":1798026960000,"tookMs":2140,"partial":false,"disk":{"free":128849018880,"total":511101108224},"total":13888183501,
        "copies":[{"id":"chat:a1","kind":"chat","chat":"a1","project":"crundi","source":"git","folder":"crundi@a1","bytes":1503238554,"usedAt":1796990400000,"work":"no","state":"over","future":1}],
        "temp":[{"id":"temp:jobs","what":"logs","bytes":230686720,"files":96}]},
        "scan":{"req":"s1","state":"done"},"clean":null}"""

    private fun sent(t: FakeTransport): JsonObject = t.requests.last().json!!.jsonObject

    @Test fun statusAndMeasure() = runBlocking {
        val t = FakeTransport().on("POST /api/workers", report)
        val api = CrundiClient(t).workers
        val s = api.storage("w1")
        assertEquals("worker-storage-status", sent(t)["action"]!!.jsonPrimitive.content)
        assertEquals("w1", sent(t)["id"]!!.jsonPrimitive.content)
        assertEquals(1, s.report!!.copies.size)
        assertEquals(13888183501L, s.report!!.total)
        assertEquals(1798026960000L, s.report!!.atMs)
        assertTrue(s.reportAtMs > 0)
        assertFalse(s.scanning)
        api.storage("w1", scan = true)
        assertEquals("a new measure", "worker-storage", sent(t)["action"]!!.jsonPrimitive.content)
    }

    @Test fun aCleanSendsOnlyWhatItNames() = runBlocking {
        val t = FakeTransport().on("POST /api/workers", """{"ok":true,"started":true,"clean":{"req":"c1","state":"running","results":[],"asked":{"copies":["chat:a1"],"confirm":[]}}}""")
        val api = CrundiClient(t).workers
        val s = api.storageClean("w1", copies = listOf("chat:a1", "chat:a2"), confirm = listOf("chat:a2"))
        assertEquals("worker-storage-clean", sent(t)["action"]!!.jsonPrimitive.content)
        assertEquals(listOf("chat:a1", "chat:a2"), sent(t)["copies"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertEquals(listOf("chat:a2"), sent(t)["confirm"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertNull("no stale, no caches", sent(t)["stale"]?.takeIf { it !is kotlinx.serialization.json.JsonNull })
        assertTrue(s.cleaning)

        api.storageClean("w1", staleDays = 0)
        assertEquals("""{"finished":true}""", sent(t)["stale"].toString())
        api.storageClean("w1", staleDays = 14)
        assertEquals("""{"finished":true,"days":14}""", sent(t)["stale"].toString())
        api.storageClean("w1", allCaches = true)
        assertEquals("""{"all":true}""", sent(t)["caches"].toString())
        api.storageClean("w1", cacheCopies = emptyList(), own = true)
        assertEquals("[]", sent(t)["caches"]!!.jsonObject["copies"].toString())
        assertEquals("true", sent(t)["caches"]!!.jsonObject["own"]!!.jsonPrimitive.content)
    }

    @Test fun aRefusalKeepsWhatTheServerKnows() = runBlocking {
        val t = FakeTransport().on("POST /api/workers", """{"ok":false,"offline":true,"error":"Laptop is offline.","report":{"total":429916160,"copies":[]}}""")
        try {
            CrundiClient(t).workers.storage("w2", scan = true)
            fail("refused")
        } catch (e: StorageRefused) {
            assertTrue(e.storage.offline)
            assertEquals("Laptop is offline.", e.storage.error)
            assertEquals(429916160L, e.storage.report!!.total)
        }
        val busy = FakeTransport().on("POST /api/workers", """{"ok":false,"busy":true,"error":"A cleanup is already under way on this PC."}""")
        try {
            CrundiClient(busy).workers.storageClean("w1", copies = listOf("x"))
            fail("refused")
        } catch (e: StorageRefused) {
            assertTrue(e.storage.busy)
        }
    }

    @Test fun theLiveMessageReads() {
        val m = CrundiJson.parseToJsonElement("""{"type":"worker-storage","id":"w1","storage":$report}""").jsonObject
        val (id, s) = workerStorageOf(m)!!
        assertEquals("w1", id)
        assertEquals("Studio PC", s.name)
        assertNull("no id: not taken", workerStorageOf(CrundiJson.parseToJsonElement("""{"type":"worker-storage","storage":{}}""").jsonObject))
    }
}
