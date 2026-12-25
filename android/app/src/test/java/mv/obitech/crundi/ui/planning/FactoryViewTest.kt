package mv.obitech.crundi.ui.planning

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.long
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.KanbanTask
import mv.obitech.crundi.api.model.RunView
import mv.obitech.crundi.api.model.ViewRow
import mv.obitech.crundi.api.model.WaitItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File

/**
 * The server's run view (spec 1.5, capability 'factory-run-view') as the app reads it: every fixture of
 * scripts/fixtures/factory-view/ parses, and the words and rows the screens draw from it are the web's.
 */
class FactoryViewTest {
    private val dir = File("../../scripts/fixtures/factory-view")
    private fun fx(name: String): JsonObject {
        assumeTrue("scripts/fixtures/factory-view is in the checkout", dir.isDirectory)
        return CrundiJson.parseToJsonElement(File(dir, name).readText().replace("\r\n", "\n")).jsonObject
    }
    private fun view(name: String): RunView = CrundiJson.decodeFromJsonElement(fx(name)["view"]!!)
    private fun now(name: String) = fx(name)["now"]!!.jsonPrimitive.long

    @Test fun everyRunFixtureParses() {
        assumeTrue(dir.isDirectory)
        val runs = listOf("r7-running.json", "r7-paused.json", "finish-onward-after.json", "finish-onward-round2.json", "branched-finished.json", "waiting-kinds.json", "department-escalated.json")
        for (n in runs) {
            val v = view(n)
            assertTrue("$n has a tree", v.tree.isNotEmpty() || n == "waiting-kinds.json")
            // Each row's parent is a row before it (the tree is in order).
            val seen = mutableSetOf<String>()
            for (r in v.tree) { assertTrue("$n: ${r.id}'s parent comes first", r.parent.isEmpty() || r.parent in seen); seen += r.id }
        }
        // The fixtures the test reads must all be known to it.
        val known = runs + listOf("list-rows.json", "definition-tree.json", "kanban-tasks.json", "waiting-on.json")
        dir.listFiles { f -> f.name.endsWith(".json") }!!.forEach { assertTrue("${it.name} is read by this test", it.name in known) }
    }

    @Test fun runningFiguresTickOnlyWithSince() {
        val v = view("r7-running.json")
        val t = now("r7-running.json")
        assertNotNull(v.figures.since)
        val a = FactoryWords.figures(v.figures, t)
        val b = FactoryWords.figures(v.figures, t + 61_000)
        assertTrue(a.time != b.time)
        val paused = view("r7-paused.json")
        assertNull("a paused run's clock stands still", paused.figures.since)
        assertEquals(FactoryWords.figures(paused.figures, t).time, FactoryWords.figures(paused.figures, t + 61_000).time)
        assertEquals("of 8:00:00", a.timeOf)
        assertEquals("$18.40", FactoryWords.money(18.4))
    }

    @Test fun listRowsCarryTheLineAndFigures() {
        val runs: List<FactoryRun> = CrundiJson.decodeFromJsonElement(fx("list-rows.json")["runs"]!!)
        assertEquals(3, runs.size)
        assertEquals("r7", FactoryWords.short(runs[0]))
        assertEquals("r7", runs[0].view?.short)
        // Never one made here: an older server's run has none.
        assertEquals("", FactoryWords.short(runs[0].copy(short = "", view = null)))
        assertEquals("Web shell finished, Web tester working", runs[0].view?.line)
        assertEquals("", runs[0].view?.lineTone)
        assertTrue(runs[0].view!!.tree.isEmpty())
        assertEquals(listOf(true, false, false), runs.map { it.view?.working })
        assertEquals("warn", runs[1].view?.lineTone)
        assertEquals("bad", runs[2].view?.lineTone)
    }

    @Test fun waitingKindsAndTheirWords() {
        val w = view("waiting-kinds.json").waiting
        // The server's order, what blocks most first: permissions, Ask me, secret, cap, PC away, crash, the finished run's decision.
        assertEquals(listOf("permission", "permission", "permission", "permission", "ask", "secret", "cap", "pc-away", "crash", "finish"), w.map { it.kind })
        val p7 = w[0]
        assertEquals("Panel dev, in Web shell, wants to run a command", FactoryWords.permHead(p7))
        // The server's sentence as it comes (WC r3: no folder for p7, so no "In …").
        assertEquals("Passed up by Web lead: I cannot allow commands in this run", FactoryWords.permWhy(p7))
        assertEquals("In apps/web. Passed up by Web lead, who cannot allow commands in this run.", FactoryWords.permWhy(p7.copy(why = "Web lead cannot allow commands in this run", cwd = "apps/web")))
        // The server's whole sentence wins (DIRECTOR-DECISIONS 2).
        assertEquals("Boss", FactoryWords.permHead(p7.copy(head = "Boss")))
        assertEquals("In x. Passed up by y.", FactoryWords.permWhy(p7.copy(why = "In x. Passed up by y.")))
        val p8 = w[1]
        assertEquals(false, p8.canRule)
        assertEquals("A secret is answered each time.", FactoryWords.permWhy(p8))
        // A permission in a folder: the command without its cd, and where it runs.
        val p10 = w[2]
        assertEquals("apps/web", p10.cwd)
        assertEquals("pnpm test", p10.mono)
        assertTrue(FactoryWords.permWhy(p10).startsWith("In apps/web."))
        // The Director's own request (UAT WC-9): answered once, no rule; its docked chat leaves it out of the band.
        val own = w[3]
        assertTrue(own.own)
        assertEquals(false, own.canRule)
        assertEquals("p:own:req_41", own.key)
        assertEquals(w.filterNot { it.own }, bandItems(w))
        assertEquals("p:p7", p7.key)
        val ask = w[4]
        assertEquals("a:t4", ask.key)
        assertEquals("Design", ask.branch?.name)
        assertEquals("Ask me, in the Design branch", FactoryWords.askHead(ask))
        assertEquals("Ask me, Design branch", FactoryWords.askHead(ask.copy(branch = null)))
        assertFalse("no Something else unless the item says", ask.other || ask.skip)
        assertEquals(listOf("Unlock", "Let it carry on", "Move to this server", "Recover", "Open the result"), w.drop(5).map { FactoryWords.lineAct(it).label })
        assertEquals("Waiting for you: allow pnpm build and 9 more", FactoryWords.waitLine(w)!!.text)
        assertEquals("Waiting for your answer: Which goes first in phase 2?", FactoryWords.waitLine(listOf(ask))!!.text)
        assertNull(FactoryWords.waitLine(emptyList()))
        assertEquals("Allow pnpm build", FactoryWords.rowTitle(p7).text)
        assertTrue("the command is mono in the Waiting row", FactoryWords.rowTitle(p7).spanStyles.any { it.item.fontFamily == mv.obitech.crundi.ui.theme.DsType.Mono })
        assertEquals("Ask me, Design branch. Answer in the Director’s chat", FactoryWords.rowSub(ask))
        assertEquals("Allowing…", FactoryWords.busy("allow-run"))
        assertEquals("Sending…", FactoryWords.busy("ask"))
        assertEquals("flag", FactoryWords.rowIcon("finish"))
    }

    @Test fun anAsksBranchIsAnObjectOrAPlainName() {
        fun item(branch: String): mv.obitech.crundi.api.model.WaitItem = CrundiJson.decodeFromString(mv.obitech.crundi.api.model.WaitItem.serializer(), """{"kind":"ask","sub":"Ask me","branch":$branch}""")
        assertEquals(mv.obitech.crundi.api.model.WaitBranch("dir", "b1", "Design"), item("""{"home":"dir","id":"b1","name":"Design"}""").branch)
        assertEquals("Design", item("\"Design\"").branch?.name)
        assertEquals("Ask me, in the Design branch", FactoryWords.askHead(item("\"Design\"")))
        assertNull(item("null").branch)
        // The whole run still loads.
        val r = CrundiJson.decodeFromString(FactoryRun.serializer(), """{"id":"r","canDiff":true,"view":{"working":true,"waiting":[{"kind":"ask","branch":"Design"}]}}""")
        assertEquals("Design", r.view?.waiting?.single()?.branch?.name)
        assertEquals(true, r.canDiff)
        assertEquals(true, r.view?.working)
    }

    @Test fun anEscalatedDepartmentCountsItsRound() {
        val v = view("department-escalated.json")
        val d = v.departments.first { it.state == "escalated" }
        assertTrue(d.round >= 1)
    }

    @Test fun treeFoldsHideTheirChildren() {
        val rows = view("r7-running.json").tree
        val all = shownRows(rows, emptyMap())
        assertEquals(rows.count { r -> isShownByDefault(rows, r) }, all.size)
        val top = rows.first { it.parent.isEmpty() }
        val folded = shownRows(rows, mapOf(top.id to false))
        assertTrue("the folded root still shows", folded.any { it.first.id == top.id })
        assertTrue(folded.none { it.first.parent == top.id })
        val items = all.map { (r, d) -> treeItem(r, rows, emptyMap(), d) }
        assertEquals(foldable(rows).toSet(), items.filter { it.children }.map { it.key }.toSet())
        assertTrue(deptCount(rows) > 0)
    }

    private fun isShownByDefault(rows: List<ViewRow>, r: ViewRow): Boolean {
        var p = rows.firstOrNull { it.id == r.parent }
        while (p != null) { if (!p.open) return false; p = rows.firstOrNull { it.id == p!!.parent } }
        return true
    }

    @Test fun definitionTreeAndSizes() {
        val o = fx("definition-tree.json")
        val tree: List<ViewRow> = CrundiJson.decodeFromJsonElement(o["tree"]!!)
        assertEquals("dir", tree[0].id)
        assertEquals("crown", tree[0].icon)
        val sizes: List<Long> = CrundiJson.decodeFromJsonElement(o["autocompactSizes"]!!)
        assertEquals(200_000L, sizes.first())
        val windows: Map<String, Long> = CrundiJson.decodeFromJsonElement(o["modelWindows"]!!)
        assertEquals(200_000L, windows["claude-haiku-4-5-20251001"])
    }

    @Test fun kanbanCardsCarryTheirRun() {
        val tasks: List<KanbanTask> = CrundiJson.decodeFromJsonElement(fx("kanban-tasks.json")["tasks"]!!)
        assertEquals("r7", tasks[0].run?.short)
        assertEquals("", tasks[0].run?.tone)
        assertEquals("warn", tasks[1].run?.tone)
        assertEquals("bad", tasks[2].run?.tone)
        assertNull(tasks[3].run)
    }

    @Test fun directorChatWaitsOnTheRun() {
        val cases = fx("waiting-on.json")["cases"]!!.jsonArray
        val w: mv.obitech.crundi.api.model.ChatWaitingOn = CrundiJson.decodeFromJsonElement(cases[0])
        assertEquals("factory", w.kind)
        assertEquals("Waiting for you: allow pnpm build and 1 more", w.line)
        assertEquals("p7", (w.target["id"] as kotlinx.serialization.json.JsonPrimitive).content)
    }
}
