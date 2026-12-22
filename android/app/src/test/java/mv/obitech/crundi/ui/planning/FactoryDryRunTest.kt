package mv.obitech.crundi.ui.planning

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.FactoryWait
import mv.obitech.crundi.screens.FakeApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Dry run on POST /api/factories/dry-run (the build spec's D5, 2.3.4): the route's own walk over the Finish
 * onward example (android/tools/gen-factory-data.mjs runs src/factory-dryrun.js with the steps of
 * scripts/fixtures/factory-dryrun.json) replayed step for step: the actions the app builds, the log it sends
 * back, the whole walk it keeps, who acts next. Then the builders, the words the web's DryRun.jsx uses, and a
 * server without the route.
 */
class FactoryDryRunTest {
    private fun obj(s: String) = CrundiJson.parseToJsonElement(s).jsonObject
    private fun JsonObject.str(k: String) = (this[k] as? JsonPrimitive)?.content.orEmpty()
    private fun lines(e: kotlinx.serialization.json.JsonElement?) = (e as? JsonArray)?.map { it.jsonPrimitive.content }.orEmpty()
    private val replay = FakeApi.json("factory-dryrun-replay")["steps"]!!.jsonArray.map { it.jsonObject }

    @Test fun `the route's walk over the Finish onward example replays step for step`() {
        val d = DryRunState()
        val walk = mutableListOf<String>()
        var refused = 0
        for ((i, s) in replay.withIndex()) {
            val want = s["action"]!!.jsonObject
            val type = want.str("type")
            val by = s.str("by")
            // Who acts: found among the last answer's actors, as the panel lists them.
            val actor = if (by.isEmpty()) null else FactoryDryRun.actors(d.step!!).first { it.needs?.who == by || it.needs?.name == by }
            val p = want["payload"]?.jsonObject ?: JsonObject(emptyMap())
            val answers = p["answers"]?.jsonObject.orEmpty()
            val notes = p["notes"]?.jsonObject.orEmpty().mapValues { it.value.jsonPrimitive.content }
            val send = lines(p["send"])
            val built = when (type) {
                "start" -> FactoryDryRun.start()
                "escalate" -> FactoryDryRun.escalate(actor!!.tokenId, want.str("reason"))
                else -> FactoryDryRun.handoff(actor!!.tokenId, answers, notes, send, finish = p["finish"]?.jsonPrimitive?.content == "true", summary = p.str("summary"))
            }
            // The action the route was sent: its type, its token, and what its payload says.
            assertEquals("step $i", type, built.str("type"))
            assertEquals("step $i", want.str("tokenId"), built.str("tokenId"))
            if (type == "escalate") assertEquals("step $i", want.str("reason"), built.str("reason"))
            if (type == "handoff") {
                val bp = built["payload"]!!.jsonObject
                assertEquals("step $i", p.str("summary"), bp.str("summary"))
                assertEquals("step $i", answers, bp["answers"]!!.jsonObject)
                assertEquals("step $i", notes, bp["notes"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content })
                assertEquals("step $i", send, (bp["send"] as? JsonArray)?.map { it.jsonObject.str("branch") }.orEmpty())
                assertEquals("step $i", p["finish"] != null, bp["finish"] != null)
            }
            // The log sent with it: the walk's last 80 lines (none with Start).
            val sent = lines(s["log"])
            assertEquals("step $i", sent, if (type == "start") emptyList() else d.sent())
            val answer = s["answer"]!!.jsonObject
            d.answers = answers
            val before = d.log
            d.applied(built, FactoryDryRun.parse(answer))
            if (answer["ok"]?.jsonPrimitive?.content == "false") {
                // Refused (a route that needs a note): the walk stays where it was, the answers too, and it says why.
                refused++
                assertEquals("step $i", answer.str("error"), d.error)
                assertEquals("step $i", before, d.log)
                assertEquals("step $i", answers, d.answers)
                continue
            }
            // The route answers with the log it was sent and the new lines after it: the walk keeps them all.
            val got = lines(answer["log"])
            assertEquals("step $i", sent, got.take(sent.size))
            walk += got.drop(sent.size)
            assertEquals("step $i", walk, d.log)
            assertEquals("step $i", "", d.error)
            // Who acts next, in the route's order, with their names.
            val needs = answer["needs"]!!.jsonArray.map { it.jsonObject }
            val actors = FactoryDryRun.actors(d.step!!)
            assertEquals("step $i", needs.map { it.str("tokenId") }, actors.map { it.tokenId })
            assertEquals("step $i", needs.map { it.str("nodeId") }, actors.map { it.nodeId })
            assertEquals("step $i", needs.map { it.str("name") }, actors.map { it.needs!!.name })
        }
        assertEquals(1, refused)
        assertTrue(walk.first().isNotEmpty() && walk.size > replay.size)
    }

    @Test fun `the requirements are read from the route's needs`() {
        val d = DryRunState()
        fun at(i: Int) = FactoryDryRun.parse(replay[i]["answer"]!!.jsonObject)
        // After Start: the Director sends its branches out.
        val dir = FactoryDryRun.actors(at(0)).single()
        assertEquals("manager", dir.needs!!.who)
        assertEquals(listOf("web", "design"), dir.needs!!.branches!!.list.map { it.id })
        // After Web lead's Finish: Web tester decides Approved?, whose no needs a note.
        val tester = FactoryDryRun.actors(at(7)).first { it.needs?.who == "webtester" }
        val q = tester.needs!!.route!!.decision!!
        assertEquals("dOk", q.id)
        val no = q.branches.first { it.answer == "no" }.next!!
        assertTrue(no.requireNote); assertEquals("What to fix", no.noteLabel); assertEquals("eOkNo", no.edgeId)
        assertEquals("Web lead", no.to!!.name)
        // The words for where it leads.
        assertEquals("Then: Director", FactoryDryRun.thenWords(q.branches.first { it.answer == "yes" }.next!!))
        d.end(); assertNull(d.step)
    }

    @Test fun `needs are read flat, nested or by token, and the walk's new lines whatever the log's length`() {
        // Flat on the entry (decision 20) or under requirements: the same.
        val flat = FactoryDryRun.parse(obj("""{ "ok": true, "state": null, "log": [], "needs": [ { "tokenId": "t1", "nodeId": "dir", "status": "work", "who": "manager", "name": "Director", "canFinish": true, "requirements": { "canFinish": true, "who": "manager" } } ] }"""))
        assertTrue(flat.needs["t1"]!!.canFinish)
        val nested = FactoryDryRun.parse(obj("""{ "ok": true, "log": [], "needs": [ { "tokenId": "t1", "nodeId": "dir", "status": "work", "name": "Director", "requirements": { "canFinish": true, "who": "manager" } } ] }"""))
        assertEquals("manager", nested.needs["t1"]!!.who); assertTrue(nested.needs["t1"]!!.canFinish)
        // Needs keyed by token, with the state's tokens for who acts.
        val keyed = FactoryDryRun.parse(obj("""{ "state": { "tokens": [ { "id": "t2", "nodeId": "dOk", "status": "idle" } ] }, "needs": { "t2": { "mode": "answer", "who": "manager" } } }"""))
        assertEquals("answer", keyed.needs["t2"]!!.mode)
        assertEquals(listOf("t2"), FactoryDryRun.actors(keyed).map { it.tokenId })
        // A walk longer than the route keeps: the answer is the last 80 of what was sent and the new lines.
        val sent = (0 until 80).map { "line $it" }
        assertEquals(listOf("new 1", "new 2"), FactoryDryRun.newLines(sent, (sent + listOf("new 1", "new 2")).takeLast(80)))
        assertEquals(listOf("new"), FactoryDryRun.newLines(sent.take(3), sent.take(3) + "new"))
        // A route that sends back only its new lines: all of them are new.
        assertEquals(listOf("a", "b"), FactoryDryRun.newLines(sent.take(3), listOf("a", "b")))
    }

    @Test fun `the actions are what the engine takes`() {
        assertEquals("start", FactoryDryRun.start()["type"]!!.jsonPrimitive.content)
        val h = FactoryDryRun.handoff("t1", mapOf("dOk" to JsonPrimitive("no")), mapOf("n1" to "Go", "n2" to " "), listOf("design"))
        assertEquals("handoff", h["type"]!!.jsonPrimitive.content)
        assertEquals("t1", h["tokenId"]!!.jsonPrimitive.content)
        val p = h["payload"]!!.jsonObject
        assertEquals("Dry run step", p["summary"]!!.jsonPrimitive.content)
        assertEquals("no", p["answers"]!!.jsonObject["dOk"]!!.jsonPrimitive.content)
        assertEquals(setOf("n1"), p["notes"]!!.jsonObject.keys)
        assertEquals("design", p["send"]!!.jsonArray.single().jsonObject["branch"]!!.jsonPrimitive.content)
        // Finish and Escalate send no branches.
        val fin = FactoryDryRun.handoff("t1", emptyMap(), emptyMap(), listOf("design"), finish = true)["payload"]!!.jsonObject
        assertFalse("send" in fin); assertEquals("true", fin["finish"]!!.jsonPrimitive.content)
        val esc = FactoryDryRun.escalate("t4", "Stuck in the dry run")
        assertEquals("escalate", esc["type"]!!.jsonPrimitive.content); assertEquals("Stuck in the dry run", esc["reason"]!!.jsonPrimitive.content)
        assertEquals("r1", FactoryDryRun.askReply("t9", "r1", "")["replyId"]!!.jsonPrimitive.content)
        assertEquals("timeout", FactoryDryRun.waitDone("t3", "timeout")["outcome"]!!.jsonPrimitive.content)
        // The definition as the editor saves it: over the server's copy, so what the app does not know stays.
        val def = FactoryDryRun.definition(FactoryGraphFixtures.example, obj("""{ "later": 1 }"""))
        assertTrue(def["nodes"] is JsonArray && def["roster"] is JsonArray)
        assertEquals("1", def["later"]!!.jsonPrimitive.content)
    }

    @Test fun `a server without the route does not support it`() {
        assertTrue(FactoryDryRun.unsupported(ApiException(501, "The Dry run is not built on this server yet.")))
        assertTrue(FactoryDryRun.unsupported(ApiException(404, "Not found")))
        assertFalse(FactoryDryRun.unsupported(ApiException(400, "Bad action")))
        assertEquals("This server does not support it", FactoryDryRun.UNSUPPORTED)
    }

    @Test fun `routes, branches and waits read as the web's`() {
        assertEquals("Then: Web reviewer (round 2 of 3)", FactoryDryRun.thenWords(FactoryDryRun.Route(to = FactoryDryRun.To(name = "Web reviewer"), maxRounds = 3, used = 1)))
        assertEquals("Then: Director is asked \"Approved?\"", FactoryDryRun.thenWords(FactoryDryRun.Route(to = FactoryDryRun.To(type = "decision", label = "Approved?", answeredBy = "Director"))))
        assertEquals("Web · out, round 2", FactoryDryRun.branchWords(FactoryDryRun.Branch("web", "Web", out = true, round = 2)))
        assertEquals("Design · back (1)", FactoryDryRun.branchWords(FactoryDryRun.Branch("design", "Design", round = 1)))
        assertEquals("Design", FactoryDryRun.branchWords(FactoryDryRun.Branch("design", "Design")))
        assertEquals("For 2 h", waitText(FactoryWait(kind = "time", minutes = 120.0)))
        assertEquals("For 90 min", waitText(FactoryWait(kind = "time", minutes = 90.0)))
        assertEquals("Until `npm test` succeeds · 60 min max", waitText(FactoryWait(kind = "command", command = "npm test", timeout = 60.0)))
        assertEquals("For a signal: Deploy · 3 h max", waitText(FactoryWait(kind = "signal", what = "Deploy", timeout = 180.0)))
    }
}
