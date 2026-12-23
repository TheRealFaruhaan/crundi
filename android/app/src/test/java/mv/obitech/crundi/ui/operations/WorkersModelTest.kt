package mv.obitech.crundi.ui.operations

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.CleanResult
import mv.obitech.crundi.api.model.WorkerStorage
import mv.obitech.crundi.api.model.WorkersOverview
import mv.obitech.crundi.ui.ds.DsDotKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Workers tab's words and choices against the one example both clients read: src/test/resources/
 * workers-storage-ui.json, a copy of scripts/fixtures/workers-storage-ui.json (scripts/test-workers-ui.mjs holds
 * the web's CrundiWorkers._ to the same `expect`). Spec 7c 3.9; docs/design-system.md, Patterns, Workers.
 */
class WorkersModelTest {
    private val fx: JsonObject by lazy {
        val text = javaClass.classLoader!!.getResource("workers-storage-ui.json")!!.readText().replace("\r\n", "\n")
        CrundiJson.parseToJsonElement(text).jsonObject
    }
    private val now get() = fx["now"]!!.jsonPrimitive.long
    private val expect get() = fx["expect"]!!.jsonObject
    private val workers get() = CrundiJson.decodeFromJsonElement(WorkersOverview.serializer(), fx["list"]!!).workers
    private fun storage(id: String): WorkerStorage? = fx["storage"]!!.jsonObject[id]?.let { CrundiJson.decodeFromJsonElement(WorkerStorage.serializer(), it) }
    private fun state(name: String) = CrundiJson.decodeFromJsonElement(WorkerStorage.serializer(), fx["states"]!!.jsonObject[name]!!)
    private val studio get() = storage("w-studio")!!
    private fun JsonObject.s(k: String) = this[k]!!.jsonPrimitive.content
    private fun strings(o: JsonObject, k: String) = o[k]!!.jsonArray.map { it.jsonPrimitive.content }

    @Test fun theCopyIsTheSameAsTheShared() {
        // From android/app; on a checkout without the scripts (a lone Android build) there is nothing to compare.
        val shared = File("../../scripts/fixtures/workers-storage-ui.json")
        if (!shared.exists()) return
        val mine = javaClass.classLoader!!.getResource("workers-storage-ui.json")!!.readText().replace("\r\n", "\n")
        assertEquals("src/test/resources/workers-storage-ui.json is a copy of the shared fixture", shared.readText().replace("\r\n", "\n"), mine)
    }

    @Test fun eachPcsRow() {
        val rows = expect["rows"]!!.jsonArray.map { it.jsonObject }
        assertEquals(4, rows.size)
        for (e in rows) {
            val w = workers.first { it.id == e.s("id") }
            val m = wkRow(w, storage(w.id), now)
            val dot = mapOf("ok" to DsDotKind.Ok, "idle" to DsDotKind.Idle, "warn" to DsDotKind.Warn, "bad" to DsDotKind.Bad)[e.s("dot")]
            assertEquals(w.id, dot, m.dot)
            assertEquals(w.id, e.s("name"), m.name)
            assertEquals(w.id, e.s("sub"), m.sub)
            assertEquals(w.id, strings(e, "rt"), m.rt)
        }
    }

    @Test fun theStorageSectionsState() {
        val want = expect["storageState"]!!.jsonObject
        val caps = fx["caps"]!!.jsonArray.map { it.jsonPrimitive.content }.toSet()
        val words = mapOf(
            "report" to StorageState.Report, "offline" to StorageState.Offline, "needs-update" to StorageState.NeedsUpdate,
            "revoked" to StorageState.Revoked, "no-server" to StorageState.NoServer,
        )
        for ((id, v) in want) {
            val w = workers.first { it.id == id }
            assertEquals(id, words[v.jsonPrimitive.content], storageState(w, storage(id), caps))
        }
        val w = workers.first { it.id == "w-studio" }
        assertEquals(words[expect.s("storageStateOldServer")], storageState(w, studio, setOf("workers")))
        assertEquals("caps not known yet: asked as if supported", StorageState.Report, storageState(w, studio, null))
        assertEquals(StorageState.Loading, storageState(w, null, caps))
    }

    @Test fun copiesByProjectBiggestFirst() {
        val got = copyGroups(studio.report)
        val want = expect["groups"]!!.jsonArray.map { it.jsonObject }
        assertEquals(want.map { it.s("project") }, got.map { it.project })
        for ((g, e) in got.zip(want)) {
            assertEquals(e.s("project"), e["bytes"]!!.jsonPrimitive.long, g.bytes)
            assertEquals(e.s("project"), strings(e, "ids"), g.copies.map { it.id })
        }
    }

    @Test fun eachCopysWords() {
        val rep = studio.report!!
        for (e in expect["copies"]!!.jsonArray.map { it.jsonObject }) {
            val c = rep.copies.first { it.id == e.s("id") }
            assertEquals(c.id, e.s("name"), copyName(c))
            assertEquals(c.id, e.s("sub"), copySub(c, now))
            assertEquals(c.id, e.s("work"), workWord(c))
            assertEquals(c.id, e.s("use"), useWord(c))
            val r = e["remove"]!!.jsonObject
            val k = removeCheck(c, rep, listOf(c.id))
            assertEquals(c.id, r.s("how"), k.how.name.lowercase())
            assertEquals(c.id, r.s("why"), k.why)
        }
        // A clone goes with every chat folder made from it.
        val clone = rep.copies.first { it.kind == "clone" && it.project == "crundi" }
        val all = rep.copies.filter { it.project == "crundi" }.map { it.id }
        val e = expect["removeCloneWithItsChats"]!!.jsonObject
        assertEquals(e.s("how"), removeCheck(clone, rep, all).how.name.lowercase())
    }

    @Test fun whatEachActWouldFree() {
        val rep = studio.report!!
        for ((days, e) in expect["freeSpace"]!!.jsonObject) {
            val got = freeEstimate(rep, days.toInt(), now)
            val o = e.jsonObject
            assertEquals("days $days", o["bytes"]!!.jsonPrimitive.long, got.bytes)
            assertEquals("days $days", o["n"]!!.jsonPrimitive.content.toInt(), got.n)
            assertEquals("days $days", o["kept"]!!.jsonPrimitive.content.toInt(), got.kept)
            assertEquals("days $days", strings(o, "ids"), got.ids)
        }
        val c = expect["cachesAll"]!!.jsonObject
        val ce = cacheEstimate(rep, null)
        assertEquals(c["bytes"]!!.jsonPrimitive.long, ce.bytes)
        assertEquals(c["n"]!!.jsonPrimitive.content.toInt(), ce.n)
        assertEquals(c["skipped"]!!.jsonPrimitive.content.toInt(), ce.skipped)
        assertEquals(strings(c, "ids"), ce.ids)
        val t = expect["totals"]!!.jsonObject
        assertEquals(StorageTotals(t["copies"]!!.jsonPrimitive.long, t["caches"]!!.jsonPrimitive.long, t["own"]!!.jsonPrimitive.long, t["n"]!!.jsonPrimitive.content.toInt()), storageTotals(rep))
        assertEquals("Frees 1.5 GB from 2 copies. 2 other finished chats hold work or are in use, and stay.", freeWords(freeEstimate(rep, 0, now)))
        assertEquals("Nothing to free with this choice.", freeWords(freeEstimate(rep, 30, now)))
    }

    @Test fun aCleanupsResultsInWords() {
        val cleaned = state("studio-cleaned")
        for (e in expect["results"]!!.jsonArray.map { it.jsonObject }) {
            val r: CleanResult = cleaned.clean!!.results.first { it.id == e.s("id") }
            val w = e["words"]!!.jsonObject
            val got = resultWords(r)
            assertEquals(r.id, w["ok"]!!.jsonPrimitive.content.toBoolean(), got.ok)
            assertEquals(r.id, w.s("tone"), if (got.tone == ResultTone.None) "" else got.tone.name.lowercase())
            assertEquals(r.id, w.s("text"), got.text)
            assertEquals(r.id, w["freed"]!!.jsonPrimitive.long, got.freed)
            w["errors"]?.let { assertEquals(r.id, it.jsonArray.map { x -> x.jsonPrimitive.content }, got.errors) }
        }
        assertEquals("Cleanup done: freed 1.7 GB, 2 items not removed", cleanHead(cleaned))
        val running = state("studio-cleaning")
        assertEquals("Cleaning up", cleanHead(running))
        assertEquals("1 of 3", cleanCount(running))
        assertEquals(listOf("chat:a1f3c2d4e5b6a7c8", "chat:a3c4d5e6f7a8b9c0", "clone:crundi"), cleanRows(running).map { it.id })
        assertTrue("the ones not done yet wait", cleanRows(running).drop(1).all { it.result == null })
    }

    @Test fun eachRefusalsWords() {
        for ((k, v) in expect["refusals"]!!.jsonObject) assertEquals(k, v.jsonPrimitive.content, storageRefusal(k))
        assertEquals("Something else", storageRefusal("new-reason", "Something else"))
    }

    @Test fun sizes() {
        for (p in expect["sizes"]!!.jsonArray) {
            val (b, words) = p.jsonArray.let { it[0].jsonPrimitive.long to it[1].jsonPrimitive.content }
            assertEquals("$b", words, wkSize(b))
        }
        assertEquals("12.9 GB", wkSize(13888183501L))
        assertEquals("122 GB", wkSize(122L * 1024 * 1024 * 1024))
    }

    @Test fun agesAndTheOtherStates() {
        assertEquals("just now", wkAgo(now - 30_000, now))
        assertEquals("4 min ago", wkAgo(now - 4 * 60_000, now))
        assertEquals("3 h ago", wkAgo(now - 3 * 3_600_000, now))
        assertEquals("2 d ago", wkAgo(now - 2 * 86_400_000L, now))
        assertEquals("", wkAgo(0, now))
        val measuring = state("studio-measuring")
        assertTrue(measuring.scanning)
        assertTrue(state("studio-partial").report!!.partial)
        val m = measuredParts(studio, studio.report!!, now).joinToString("")
        assertEquals("Measured 4 min ago, in 2.1 s. Copies 12 GB, of which caches 5.4 GB; the worker’s own files 932 MB.", m)
    }

    @Test fun theAwayChoicesKeepAnOddValue() {
        assertEquals(8, awayOptions(0).size)
        assertEquals("After 45 min idle", awayOptions(45).first { it.first == 45 }.second)
    }

    @Test fun ownFilesStartWithACapital() {
        assertEquals("Bundles and tars of pulls and uploads", ownName(mv.obitech.crundi.api.model.StorageTemp(id = "temp:pulls", what = "bundles and tars of pulls and uploads")))
        assertEquals("temp:logs", ownName(mv.obitech.crundi.api.model.StorageTemp(id = "temp:logs")))
    }
}
