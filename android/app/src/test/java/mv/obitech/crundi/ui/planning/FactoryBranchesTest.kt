package mv.obitech.crundi.ui.planning

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.FactoryJson
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryBranch
import mv.obitech.crundi.api.model.FactoryDetail
import mv.obitech.crundi.api.model.FactoryEdge
import mv.obitech.crundi.api.model.FactoryMember
import mv.obitech.crundi.api.model.FactoryNode
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.FactoryValidation
import mv.obitech.crundi.api.model.Position
import mv.obitech.crundi.api.model.RunBranchState
import mv.obitech.crundi.api.model.RunBranches
import mv.obitech.crundi.api.model.RunEmployee
import mv.obitech.crundi.api.model.RunHistoryItem
import mv.obitech.crundi.api.model.RunToken
import mv.obitech.crundi.api.model.TokenBranch
import mv.obitech.crundi.screens.FakeApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Managers, departments and branches on the phone (docs/factory-branches.md),
 * held to the server's model (src/factory-model.js) and the web editor
 * (tools/factory-flow/src/convert.js). The factory is the design's own
 * example (scripts/factory-fixtures.mjs branched(), as the server lays it
 * out): the Director with a Mobile branch run by the Mobile lead (Backend:
 * Which parts? to API, Data, Sync, joined; UI: UI agent, UI reviewer) and a
 * Web branch of its own (Web agent, Web reviewer, Approved?).
 */
class FactoryBranchesTest {
    private val raw: JsonObject = FakeApi.json("factory-branched")["factory"]!!.jsonObject
    private val example: Factory = CrundiJson.decodeFromJsonElement(raw)
    private fun node(f: Factory, id: String) = f.nodes.first { it.id == id }
    private fun person(f: Factory, id: String) = f.roster.first { it.id == id }
    private val employees = listOf("api", "data", "sync", "uia", "uir", "wa", "wr")

    // ─── What is stored ───

    @Test fun `the fields of managers and branches are read and written back`() {
        assertEquals("manager", person(example, "lead").role)
        assertEquals("Mobile", person(example, "lead").department)
        assertNull(person(example, "api").role)
        assertEquals("lead", node(example, "lead").employeeId)
        assertEquals(listOf("backend" to "Backend", "ui" to "UI"), node(example, "lead").branches!!.map { it.id to it.name })
        assertEquals(listOf("mobile", "web"), node(example, "dir").branches!!.map { it.id })
        assertNull(node(example, "dir").employeeId)
        // Saved as it came: nothing of it is dropped, and nobody else gains a field.
        val saved = FactoryJson.forSave(example, raw)
        val lead = saved["roster"]!!.jsonArray.first { it.jsonObject["id"]!!.jsonPrimitive.content == "lead" }.jsonObject
        assertEquals("manager", lead["role"]!!.jsonPrimitive.content)
        assertEquals("Mobile", lead["department"]!!.jsonPrimitive.content)
        val api = saved["roster"]!!.jsonArray.first { it.jsonObject["id"]!!.jsonPrimitive.content == "api" }.jsonObject
        assertFalse("role" in api); assertFalse("department" in api)
        val leadNode = saved["nodes"]!!.jsonArray.first { it.jsonObject["id"]!!.jsonPrimitive.content == "lead" }.jsonObject
        assertEquals("lead", leadNode["employeeId"]!!.jsonPrimitive.content)
        assertEquals(2, leadNode["branches"]!!.jsonArray.size)
        val step = saved["nodes"]!!.jsonArray.first { it.jsonObject["id"]!!.jsonPrimitive.content == "api" }.jsonObject
        assertFalse("branches" in step)
        assertEquals("backend", saved["edges"]!!.jsonArray.first { it.jsonObject["id"]!!.jsonPrimitive.content == "eBackend" }.jsonObject["sourceHandle"]!!.jsonPrimitive.content)
        // An edit elsewhere keeps them too (the server refuses a save that lost them).
        val edited = FactoryJson.forSave(FactoryEdit.updateMember(example, "api") { it.copy(model = "fable") }, raw)
        assertEquals(2, edited["nodes"]!!.jsonArray.first { it.jsonObject["id"]!!.jsonPrimitive.content == "lead" }.jsonObject["branches"]!!.jsonArray.size)
    }

    @Test fun `a server without the capability hides the controls and still keeps the data`() {
        assertFalse(FactoryEdit.branchesSupported(setOf("factory-run-limits")))
        assertTrue(FactoryEdit.branchesSupported(setOf("factory-branches")))
        val st = FactoryEditorState(FactoryDetail(example, FactoryValidation(), raw), branches = false)
        assertFalse(st.branches)
        st.mutate { FactoryEdit.updateNode(it, "api") { n -> n.copy(label = "API") } }
        val saved = FactoryJson.forSave(st.factory, st.raw)
        assertEquals("manager", saved["roster"]!!.jsonArray.first { it.jsonObject["id"]!!.jsonPrimitive.content == "lead" }.jsonObject["role"]!!.jsonPrimitive.content)
        assertEquals(2, saved["nodes"]!!.jsonArray.first { it.jsonObject["id"]!!.jsonPrimitive.content == "dir" }.jsonObject["branches"]!!.jsonArray.size)
    }

    @Test fun `a save the server refuses comes back with the server's reason`() = runTest {
        val reason = "This factory uses managers and branches (the branches \"Backend\", \"UI\" of \"Mobile lead\"). Saving this would remove them; nothing was changed."
        val t = FakeTransport()
        t.on("POST /api/factories") { ApiResponse(200, JsonObject(mapOf("ok" to kotlinx.serialization.json.JsonPrimitive(false), "needsBranches" to kotlinx.serialization.json.JsonPrimitive(true), "error" to kotlinx.serialization.json.JsonPrimitive(reason), "version" to kotlinx.serialization.json.JsonPrimitive(3))).toString()) }
        val e = runCatching { CrundiClient(t).factories.save(example, raw, 3) }.exceptionOrNull() as ApiException
        // The editor's banner shows this text (FactoryEditorState.saveError), not just "Not saved".
        assertEquals(reason, e.message)
        assertEquals("true", e.body?.get("needsBranches")?.jsonPrimitive?.content)
    }

    // ─── Old words, read as today's (factory-model.js shownName, shownLabel, shownPersona) ───

    @Test fun `old default words are shown as Director and chosen names are kept`() {
        assertEquals("Director", FactoryEdit.shownName(FactoryMember("manager", "Manager")))
        assertEquals("Boss", FactoryEdit.shownName(FactoryMember("manager", "Boss")))
        assertEquals("Manager", FactoryEdit.shownName(FactoryMember("emp1", "Manager")))
        assertEquals("", FactoryEdit.shownName(null))
        assertEquals("Director", FactoryEdit.shownLabel(FactoryNode("m", "manager", "Manager")))
        assertEquals("Director: next card", FactoryEdit.shownLabel(FactoryNode("m", "manager", "Manager: next card")))
        assertEquals("Lead", FactoryEdit.shownLabel(FactoryNode("m", "manager", "Lead")))
        assertEquals("Manager", FactoryEdit.shownLabel(FactoryNode("m", "manager", "Manager", employeeId = "x")))
        assertEquals("Manager", FactoryEdit.shownLabel(FactoryNode("m", "employee", "Manager")))
        assertEquals("You are the Director of this factory. You own it.", FactoryEdit.shownPersona("You are the Manager of this factory. You own it."))
        assertEquals("I manage.", FactoryEdit.shownPersona("I manage."))
        // In the panels: an old factory's top step and person read Director; nothing stored changes.
        val old = example.copy(roster = example.roster.map { if (it.id == "manager") it.copy(name = "Manager") else it }, nodes = example.nodes.map { if (it.id == "dir") it.copy(label = "Manager: next card") else it })
        assertEquals("Director: next card", FactoryEdit.nodeName(old, node(old, "dir")))
        assertEquals("Manager", person(old, "manager").name)
        assertEquals("Manager: next card", node(old, "dir").label)
    }

    // ─── Outputs and connections ───

    @Test fun `each branch is an output of its manager node`() {
        assertEquals(listOf("backend", "ui", "finish"), FactoryEdit.outputsOf(node(example, "lead")))
        assertEquals(listOf("mobile", "web", "finish"), FactoryEdit.outputsOf(node(example, "dir")))
        assertEquals(listOf("out"), FactoryEdit.outputsOf(node(example, "api")))
        assertEquals("Backend", FactoryEdit.handleLabel(node(example, "lead"), "backend"))
        assertEquals("Finish", FactoryEdit.handleLabel(node(example, "lead"), "finish"))
        assertEquals(listOf("out", "finish"), FactoryEdit.outputsOf(FactoryNode("m", "manager")))
        assertTrue(FactoryEdit.isDirectorNode(node(example, "dir")) && FactoryEdit.isFixed(node(example, "dir")))
        assertTrue(FactoryEdit.isManagerNode(node(example, "lead")) && !FactoryEdit.isFixed(node(example, "lead")))
        assertEquals("Manager", FactoryEdit.kindWord(node(example, "lead")))
        assertEquals("Director", FactoryEdit.kindWord(node(example, "dir")))
        assertEquals("lead", FactoryEdit.rosterOfNode(node(example, "lead")))
        assertEquals("manager", FactoryEdit.rosterOfNode(node(example, "dir")))
    }

    @Test fun `a manager finishes to its own manager and only the Director to End`() {
        assertTrue(FactoryEdit.canConnect(example, "lead", "finish", "dir"))
        assertFalse(FactoryEdit.canConnect(example, "lead", "finish", "end"))
        assertFalse(FactoryEdit.canConnect(example, "lead", "finish", "api"))
        assertTrue(FactoryEdit.canConnect(example, "dir", "finish", "end"))
        assertFalse(FactoryEdit.canConnect(example, "dir", "finish", "lead"))
        assertFalse(FactoryEdit.canConnect(example, "lead", "backend", "end"))
        // A branch, and the way back through it, gets no round limit; a loop inside a branch still does.
        val (g, loop) = FactoryEdit.connect(example, "uir", "out", "lead")!!
        assertFalse(loop); assertEquals(0, g.edges.first { it.source == "uir" && it.sourceHandle == "out" }.maxRounds)
        val (h, inner) = FactoryEdit.connect(example, "uir", "out", "uia")!!
        assertTrue(inner); assertEquals(3, h.edges.first { it.source == "uir" && it.sourceHandle == "out" }.maxRounds)
        // A manager's node can be deleted once its department holds nothing; while it still has branches it stays; the Director's always does.
        assertTrue(FactoryEdit.deleteNodes(FactoryEdit.makeManager(example, "uir"), listOf("uir")).nodes.none { it.id == "uir" })
        // The UI agent made a manager keeps the UI reviewer in its department (its plain way out stays in its branch, F171): it stays.
        assertTrue(FactoryEdit.deleteNodes(FactoryEdit.makeManager(example, "uia"), listOf("uia")).nodes.any { it.id == "uia" })
        assertTrue(FactoryEdit.deleteNodes(example, listOf("lead")).nodes.any { it.id == "lead" })
        assertTrue(FactoryEdit.deleteNodes(example, listOf("dir")).nodes.any { it.id == "dir" })
    }

    // ─── Departments ───

    @Test fun `the example has one department, the Mobile lead's`() {
        val deps = FactoryEdit.departments(example)
        assertEquals(setOf("lead"), deps.keys)
        assertEquals(setOf("dParts", "api", "data", "sync", "jParts", "uia", "uir"), deps["lead"]!!.own)
        assertEquals("", deps["lead"]!!.parent); assertEquals(0, deps["lead"]!!.depth)
        assertEquals("lead", FactoryEdit.homeOf(deps, "api")); assertEquals("", FactoryEdit.homeOf(deps, "wa")); assertEquals("", FactoryEdit.homeOf(deps, "dir"))
        assertEquals("Mobile · Mobile lead", FactoryEdit.frameTitle(example, "lead"))
        val same = FactoryEdit.updateMember(example, "lead") { it.copy(department = "Mobile lead") }
        assertEquals("Mobile lead", FactoryEdit.frameTitle(same, "lead"))
    }

    /** No two departments are each other's parent, every parent chain ends, and frames can be drawn. */
    private fun sound(f: Factory): Map<String, FactoryEdit.Department> {
        val deps = FactoryEdit.departments(f)
        for (d in deps.values) {
            var p = d.parent; var steps = 0
            while (p.isNotEmpty()) { assertTrue("a ring of departments at ${d.id}", ++steps <= deps.size); assertTrue(p != d.id); p = deps[p]!!.parent }
            assertEquals(steps, d.depth)
            if (d.parent.isNotEmpty()) assertTrue(deps[d.parent]!!.members.containsAll(d.members))
        }
        assertEquals(deps.keys, GraphModel(f).frames.map { it.id }.toSet())
        return deps
    }

    @Test fun `anyone made a manager, from the Team switch or from their step, gives the same factory and no ring`() {
        for (id in employees) {
            val fromTeam = FactoryEdit.makeManager(example, id)
            val fromStep = FactoryEdit.makeManager(example, id, id)   // their step has their id in the example
            assertEquals("the two routes differ for $id", fromTeam, fromStep)
            assertEquals("manager", person(fromTeam, id).role)
            assertEquals(person(example, id).name, person(fromTeam, id).department)
            assertEquals("keep", person(fromTeam, id).memory)
            assertTrue(FactoryEdit.isManagerNode(node(fromTeam, id)))
            val deps = sound(fromTeam)
            assertTrue(id in deps.keys)
            // Inside the Mobile lead's department they sit in its frame; the Web people get a frame of their own.
            assertEquals(if (id in setOf("wa", "wr")) "" else "lead", deps[id]!!.parent)
            // Twice is once.
            assertEquals(fromTeam, FactoryEdit.makeManager(fromTeam, id))
        }
        // The Director is never a manager, and nobody unknown either.
        assertEquals(example, FactoryEdit.makeManager(example, "manager"))
        assertEquals(example, FactoryEdit.makeManager(example, "nobody"))
    }

    @Test fun `a step that handed straight on to its manager now finishes to it`() {
        // The UI reviewer's step leads straight back to the Mobile lead.
        val g = FactoryEdit.makeManager(example, "uir")
        assertEquals("finish", g.edges.first { it.source == "uir" && it.kind == "flow" }.sourceHandle)
        assertEquals("lead", g.edges.first { it.source == "uir" && it.kind == "flow" }.target)
        // The API agent's leads to a Join: it stays its one way out.
        assertEquals("out", FactoryEdit.makeManager(example, "api").edges.first { it.source == "api" && it.kind == "flow" }.sourceHandle)
        // A fresh memory becomes keep.
        val fresh = FactoryEdit.updateMember(example, "uia") { it.copy(memory = "fresh") }
        assertEquals("keep", person(FactoryEdit.makeManager(fresh, "uia"), "uia").memory)
        // Someone with no step yet gets a manager node at once, so the frame is there.
        val added = FactoryEdit.addEmployee(example, FactoryMember("emp_new", "Docs lead"))
        val made = FactoryEdit.makeManager(added, "emp_new")
        assertEquals(1, made.nodes.count { FactoryEdit.isManagerNode(it) && it.employeeId == "emp_new" })
        assertTrue("emp_new" in made.nodes.filter { FactoryEdit.isManagerNode(it) }.map { it.employeeId })
        assertEquals(setOf("lead", made.nodes.first { it.employeeId == "emp_new" }.id), FactoryEdit.departments(made).keys)
    }

    @Test fun `three levels nest and their frames hold each other`() {
        // The API agent becomes a manager inside the Mobile lead's Backend branch, with a branch of its own run by a new manager.
        var f = FactoryEdit.makeManager(example, "api")
        f = FactoryEdit.addBranch(f, "api")
        val branch = FactoryEdit.branchesOf(node(f, "api")).single()
        // Adding the first branch took over what "out" led to (the Join): give that back and draw the new branch.
        f = f.copy(edges = f.edges.map { if (it.source == "api" && it.sourceHandle == branch.id) it.copy(sourceHandle = "finish") else it })
        f = FactoryEdit.addEmployee(f, FactoryMember("deep", "Schema lead"))
        f = f.copy(nodes = f.nodes + FactoryNode("deep", "employee", "Schema", Position(node(f, "api").position.x, node(f, "api").position.y + 200), "deep"))
        f = f.copy(edges = f.edges + FactoryEdge("x1", "flow", "api", branch.id, "deep") + FactoryEdge("x2", "flow", "deep", "out", "api"))
        f = FactoryEdit.makeManager(f, "deep")
        assertEquals("finish", f.edges.first { it.id == "x2" }.sourceHandle)
        val deps = sound(f)
        assertEquals(setOf("lead", "api", "deep"), deps.keys)
        assertEquals(listOf(0, 1, 2), listOf(deps["lead"]!!.depth, deps["api"]!!.depth, deps["deep"]!!.depth))
        assertEquals("api", deps["deep"]!!.parent); assertEquals("lead", deps["api"]!!.parent)
        assertTrue("deep" in deps["lead"]!!.members)
        // After Tidy: each frame lies inside the one above it, and no step of another department touches a frame.
        val laid = FactoryEdit.layout(f)
        untouched(laid)
        val boxes = GraphModel(laid).frames.associate { it.id to it.rect }
        fun inside(a: GRect, b: GRect) = a.x >= b.x && a.y >= b.y && a.r <= b.r && a.b <= b.b
        assertTrue(inside(boxes["deep"]!!, boxes["api"]!!)); assertTrue(inside(boxes["api"]!!, boxes["lead"]!!))
    }

    /** No step outside a department lies inside (or across) its frame, as the canvas draws them (its lanes' room included). */
    private fun untouched(f: Factory) {
        val g = GraphModel(f)
        for (b in g.frames.filter { !it.director }) {
            for (n in f.nodes) {
                if (n.id in g.deps[b.id]!!.members) continue
                val r = g.rects[n.id] ?: continue
                val hit = r.x < b.rect.r && r.r > b.rect.x && r.y < b.rect.b && r.b > b.rect.y
                assertFalse("\"${FactoryEdit.nodeName(f, n)}\" touches the frame of ${FactoryEdit.frameTitle(f, b.id)}", hit)
            }
        }
    }

    @Test fun `frames hold only their own steps, as the server laid the example out and after Tidy`() {
        untouched(example)
        untouched(FactoryEdit.layout(example))
        // With the Web agent a manager too (a second department beside Mobile), and after Tidy.
        val two = FactoryEdit.makeManager(example, "wa")
        untouched(FactoryEdit.layout(two))
        // A factory without managers is laid out exactly as before: one column per row, centred.
        val plain: Factory = CrundiJson.decodeFromJsonElement(FakeApi.json("factory-template-pair")["factory"]!!.jsonObject)
        val laid = FactoryEdit.layout(plain)
        assertEquals(plain.nodes.size, laid.nodes.map { it.position }.toSet().size)
        assertTrue(FactoryEdit.departments(plain).isEmpty())
    }

    // ─── Switching the role off ───

    @Test fun `the role cannot be switched off while the node has branches or the department holds steps`() {
        assertEquals("Remove its branches first: the department still has 2 branches", FactoryEdit.cannotUnmanage(example, "lead"))
        // The Web agent made a manager: its loop (Web reviewer, Approved?) is its department.
        val wa = FactoryEdit.makeManager(example, "wa")
        assertEquals(setOf("wr", "dOk"), FactoryEdit.departments(wa)["wa"]!!.own)
        val why = FactoryEdit.cannotUnmanage(wa, "wa")
        assertEquals("Its department still holds 2 steps: take them out of its frame first (or use Undo if you just switched this on)", why)
        // The UI agent made a manager: its plain way out stays in its branch, so the UI reviewer is in its
        // department (the server's branchTree, F171) and switching it off is refused in the server's words.
        val uia = FactoryEdit.makeManager(example, "uia")
        assertEquals(setOf("uir"), FactoryEdit.departments(uia)["uia"]!!.own)
        assertTrue("uir" in FactoryEdit.departments(uia)["lead"]!!.members)
        assertEquals("Its department still holds 1 step: take it out of its frame first (or use Undo if you just switched this on)", FactoryEdit.cannotUnmanage(uia, "uia"))
        // Someone whose department holds nothing (the UI reviewer: its way back to the Mobile lead became its Finish)
        // can go back, and is as they were: its step gets its one way out again.
        val made = FactoryEdit.makeManager(example, "uir")
        assertEquals(emptySet<String>(), FactoryEdit.departments(made)["uir"]!!.own)
        assertEquals("", FactoryEdit.cannotUnmanage(made, "uir"))
        val back = FactoryEdit.unmakeManager(made, "uir")
        assertNull(person(back, "uir").role); assertNull(person(back, "uir").department)
        assertEquals("employee", node(back, "uir").type)
        assertEquals(example.edges, back.edges)
        assertEquals("out", back.edges.first { it.source == "uir" && it.kind == "flow" }.sourceHandle)
        assertEquals("", FactoryEdit.cannotUnmanage(example, "api"))
    }

    // ─── Branches of a node ───

    @Test fun `the first branch takes over the one way out and the last gives it back`() {
        val uia = FactoryEdit.makeManager(example, "uia")
        val one = FactoryEdit.addBranch(uia, "uia")
        val b = FactoryEdit.branchesOf(node(one, "uia")).single()
        assertTrue(b.id.startsWith("b_") && b.id.length == 14); assertEquals("Branch 1", b.name)
        assertEquals(b.id, one.edges.first { it.source == "uia" && it.kind == "flow" }.sourceHandle)
        val two = FactoryEdit.addBranch(one, "uia")
        assertEquals(listOf("Branch 1", "Branch 2"), FactoryEdit.branchesOf(node(two, "uia")).map { it.name })
        assertEquals("Design", FactoryEdit.branchesOf(node(FactoryEdit.renameBranch(two, "uia", b.id, "Design"), "uia")).first().name)
        // Deleting one that is not the last removes its connection.
        val lessLead = FactoryEdit.removeBranch(example, "lead", "ui")
        assertEquals(listOf("backend"), FactoryEdit.branchesOf(node(lessLead, "lead")).map { it.id })
        assertTrue(lessLead.edges.none { it.source == "lead" && it.sourceHandle == "ui" })
        // Deleting the last hands what it led to back to "out", and the node has no branches key again.
        val none = FactoryEdit.removeBranch(one, "uia", b.id)
        assertNull(node(none, "uia").branches)
        assertEquals("out", none.edges.first { it.source == "uia" && it.kind == "flow" }.sourceHandle)
        // The Director's node takes branches too; an ordinary step never.
        assertEquals(3, FactoryEdit.branchesOf(node(FactoryEdit.addBranch(example, "dir"), "dir")).size)
        assertEquals(example, FactoryEdit.addBranch(example, "api"))
    }

    @Test fun `who manages here offers nobody who already manages, and never nobody`() {
        val c = FactoryEdit.managerCandidates(example, "lead").map { it.id }
        assertTrue("lead" in c && "api" in c && "manager" !in c)
        val two = FactoryEdit.makeManager(example, "wa")
        assertFalse("wa" in FactoryEdit.managerCandidates(two, "lead").map { it.id })
        assertTrue("wa" in FactoryEdit.managerCandidates(two, "wa").map { it.id })
        // An empty choice, the Director, or someone who manages elsewhere changes nothing.
        assertEquals(two, FactoryEdit.setManagerOf(two, "lead", ""))
        assertEquals(two, FactoryEdit.setManagerOf(two, "lead", "manager"))
        assertEquals(two, FactoryEdit.setManagerOf(two, "lead", "wa"))
        // Someone else takes the node: they get the role, the one before loses it.
        val swapped = FactoryEdit.setManagerOf(example, "lead", "sync")
        assertEquals("sync", node(swapped, "lead").employeeId)
        assertEquals("manager", person(swapped, "sync").role); assertEquals("keep", person(swapped, "sync").memory)
        assertNull(person(swapped, "lead").role)
    }

    @Test fun `Fable is in the model list and a saved model that is not listed is kept`() {
        assertEquals(listOf("", "fable", "opus", "sonnet", "haiku"), FactoryEdit.MODELS.map { it.first })
        assertEquals("Fable", FactoryEdit.MODELS.first { it.first == "fable" }.second)
        assertEquals(FactoryEdit.MODELS, FactoryEdit.modelOptions("fable"))
        assertEquals(FactoryEdit.MODELS + ("claude-next" to "claude-next"), FactoryEdit.modelOptions("claude-next"))
        assertEquals(listOf("fable", "opus", "sonnet", "haiku"), FactoryEdit.modelOptions("haiku", blank = false).map { it.first })
        assertEquals("Manager · Mobile · 2 branches", FactoryEdit.managerLine(example, person(example, "lead")))
    }

    // ─── The run view ───

    private val run = FactoryRun(
        "r1", status = "running", snapshot = example,
        tokens = listOf(
            RunToken("t0", "dir", "Director", "idle", "manager", "Director"),
            RunToken("t3", "lead", "Mobile lead", "idle", "lead", "Mobile lead", branch = TokenBranch("dir", "mobile", 1)),
            RunToken("t9", "api", "API agent", "work", "api", "API agent", branch = TokenBranch("lead", "backend", 2)),
        ),
        branches = listOf(
            RunBranches("dir", "manager", "Director", "idle", 0, listOf(RunBranchState("mobile", "Mobile", true, 1), RunBranchState("web", "Web", false, 1))),
            RunBranches("lead", "lead", "Mobile lead", "idle", 2, listOf(RunBranchState("backend", "Backend", true, 2), RunBranchState("ui", "UI", false, 1, stopped = true))),
        ),
    )

    @Test fun `a branch reads out, back, stopped, escalated or not sent`() {
        assertEquals("out, round 2", LiveRun.branchLine(RunBranchState("b", "B", true, 2)))
        assertEquals("back (1 round)", LiveRun.branchLine(RunBranchState("b", "B", false, 1)))
        assertEquals("back (3 rounds)", LiveRun.branchLine(RunBranchState("b", "B", false, 3)))
        assertEquals("stopped in round 1", LiveRun.branchLine(RunBranchState("b", "B", false, 1, stopped = true)))
        assertEquals("escalated in round 2", LiveRun.branchLine(RunBranchState("b", "B", false, 2, escalated = true)))
        assertEquals("not sent", LiveRun.branchLine(RunBranchState("b", "B")))
        // A branch that is out says where its work is, as the web does.
        assertEquals("out, round 2 · at API agent", LiveRun.branchLine(RunBranchState("b", "B", true, 2), "API agent"))
        assertEquals(listOf("Mobile: out, round 1 · at Mobile lead", "Web: back (1 round)"), LiveRun.branchLines(run, "dir"))
        assertEquals(listOf("Backend: out, round 2 · at API agent", "UI: stopped in round 1", "2 returns to read"), LiveRun.branchLines(run, "lead"))
        assertTrue(LiveRun.branchLines(run, "api").isEmpty())
        // A run from a server without branches says nothing of them.
        assertTrue(LiveRun.branchLines(FactoryRun("r0"), "dir").isEmpty())
    }

    @Test fun `a waiting manager and a step in a branch say so`() {
        assertEquals(listOf("Director · waiting for its branches", "Mobile lead · waiting for its branches"), LiveRun.waiting(run))
        assertEquals("Backend, round 2", LiveRun.branchOf(run, run.tokens[2]))
        assertEquals("Mobile, round 1", LiveRun.branchOf(run, run.tokens[1]))
        assertNull(LiveRun.branchOf(run, run.tokens[0]))
        val w = LiveRun.working(run).single()
        assertEquals("API agent", w.name); assertEquals("Starting (Backend, round 2)", w.what)
        // The Dry run's holder (convert.js holdLive; F247), said by the step itself: the word, and a hollow dot while it waits.
        assertEquals("Waiting for its branches" to mv.obitech.crundi.ui.ds.DsDotKind.Parked, RunView(run, live = true).hold(node(example, "lead")))
        assertEquals("Working" to mv.obitech.crundi.ui.ds.DsDotKind.Ok, RunView(run.copy(tokens = listOf(run.tokens[0].copy(nodeId = "dir", status = "work"))), live = true).hold(node(example, "dir")))
        assertEquals("On a job" to mv.obitech.crundi.ui.ds.DsDotKind.Ok, RunView(run.copy(tokens = listOf(run.tokens[0].copy(nodeId = "dir", status = "delegated"))), live = true).hold(node(example, "dir")))
        assertEquals("Waiting on you" to mv.obitech.crundi.ui.ds.DsDotKind.Warn, RunView(run.copy(tokens = listOf(run.tokens[0].copy(nodeId = "dir", status = "ask"))), live = true).hold(node(example, "dir")))
        assertNull(RunView(run, live = true).hold(node(example, "uir")))
        // A closed department says who holds the work anywhere in it: its manager's and its steps' tokens together.
        val lead = FactoryEdit.departments(example).getValue("lead")
        val inLead = run.tokens.filter { it.nodeId in lead.members }
        assertTrue(inLead.size >= 2)
        assertEquals(holdWords(inLead.map { it.status }), RunView(run, live = true).holdIn(lead.members)?.first)
        // "×N" counts only those who hold it that way (F262): one at work and one waiting is "Working".
        assertEquals("Working", holdWords(listOf("idle", "work")))
        assertEquals("Working ×2", holdWords(listOf("idle", "work", "work")))
        assertEquals("Waiting ×2", holdWords(listOf("join", "wait", "idle")))
        assertTrue(LiveRun.waiting(run.copy(status = "paused")).isEmpty())
    }

    @Test fun `the timeline tells what the branches did`() {
        assertEquals("Mobile lead sent Backend out (round 2): Now sync", LiveRun.branchEvent(run, RunHistoryItem(9, "branch-out", "lead", branch = "backend", name = "Backend", round = 2, message = "Now sync")))
        assertEquals("Director sent Mobile out (round 1)", LiveRun.branchEvent(run, RunHistoryItem(2, "branch-out", "dir", branch = "mobile", round = 1)))
        assertEquals("UI came back to Mobile lead (round 1)", LiveRun.branchEvent(run, RunHistoryItem(12, "branch-back", "lead", branch = "ui", round = 1)))
        // Who handed it back, or the Join it came back from (the web's "Handed back by" / "after").
        assertEquals("UI came back to Mobile lead (round 1), handed back by UI reviewer", LiveRun.branchEvent(run, RunHistoryItem(12, "branch-back", "lead", branch = "ui", round = 1, from = "UI reviewer")))
        assertEquals("Backend came back to Mobile lead (round 1) after Parts done", LiveRun.branchEvent(run, RunHistoryItem(12, "branch-back", "lead", branch = "backend", round = 1, after = "Parts done")))
        assertEquals("Backend escalated to Mobile lead in round 1: The schema is missing", LiveRun.branchEvent(run, RunHistoryItem(13, "branch-back", "lead", branch = "backend", round = 1, escalated = true, reason = "The schema is missing")))
        assertEquals("Branches merged back together", LiveRun.branchEvent(run, RunHistoryItem(14, "join", "jParts")))
        assertEquals("UI's work merged into Mobile lead's folder (round 1)", LiveRun.branchEvent(run, RunHistoryItem(16, "branch-merged", "lead", branch = "ui", name = "UI", round = 1)))
        assertEquals("Web's work did not merge into Director's folder: told to Director (same.txt)", LiveRun.branchEvent(run, RunHistoryItem(17, "branch-merged", "dir", branch = "web", name = "Web", round = 1, escalated = true, reason = "same.txt")))
        assertEquals("The work Mobile lead's branches still had out was brought back into its folder", LiveRun.branchEvent(run, RunHistoryItem(18, "department-merged", "lead")))
        assertNull(LiveRun.branchEvent(run, RunHistoryItem(15, "handoff", "api")))
    }

    @Test fun `a run with branches is read from the server's JSON, and one without as before`() {
        val r = CrundiJson.decodeFromString(FactoryRun.serializer(), """{"id":"r1","status":"running","tokens":[{"id":"t0","nodeId":"dir","status":"idle","employeeId":"manager","employee":"Director"},{"id":"t5","nodeId":"wa","status":"work","employeeId":"wa","employee":"Web agent","branch":{"home":"dir","id":"web","round":1}}],"branches":[{"nodeId":"dir","rosterId":"manager","name":"Director","status":"idle","unread":0,"list":[{"id":"mobile","name":"Mobile","out":true,"round":1},{"id":"web","name":"Web","out":false,"round":1,"escalated":true}]}],"history":[{"seq":3,"type":"branch-out","nodeId":"dir","branch":"web","name":"Web","round":1,"by":"manager","message":"Build the site"}]}""")
        assertEquals("idle", r.tokens[0].status)
        assertEquals(TokenBranch("dir", "web", 1), r.tokens[1].branch)
        assertEquals(listOf("Mobile: out, round 1", "Web: escalated in round 1"), LiveRun.branchLines(r, "dir"))
        assertEquals("Web", r.history[0].name); assertEquals("Build the site", r.history[0].message)
        val old = CrundiJson.decodeFromString(FactoryRun.serializer(), """{"id":"r0","status":"running","tokens":[{"id":"t0","nodeId":"m","status":"work"}]}""")
        assertTrue(old.branches.isEmpty()); assertNull(old.tokens[0].branch)
    }

    // ─── Review of part 3 (F49 to F58, F63) ───

    private val liveRun = run.copy(
        managerChatId = "dchat",
        employees = mapOf(
            "manager" to RunEmployee("dchat", null, name = "Director"), "lead" to RunEmployee("c2", null, name = "Mobile lead"),
            "api" to RunEmployee("c3", "t9", name = "API agent"),
        ),
    )

    @Test fun `a manager's node opens that manager's chat, the Director's only its own`() {
        // The Mobile lead is waiting for its branches (idle, its usual state): its node opens ITS chat.
        assertEquals("idle", liveRun.tokens.first { it.nodeId == "lead" }.status)
        assertEquals(OpenChat("c2", "Mobile lead"), LiveRun.chatAt(liveRun, "lead"))
        assertEquals(OpenChat("dchat", "Director"), LiveRun.chatAt(liveRun, "dir"))
        assertEquals(OpenChat("c3", "API agent"), LiveRun.chatAt(liveRun, "api"))
        // A manager with no chat yet opens nothing, never the Director's.
        assertNull(LiveRun.chatAt(liveRun.copy(employees = liveRun.employees - "lead"), "lead"))
        // At work on its node: still its own chat and name.
        val working = liveRun.copy(tokens = liveRun.tokens.map { if (it.nodeId == "lead") it.copy(status = "work", employee = "") else it })
        val d = RunView(working, live = true).doing(node(example, "lead"))!!
        assertEquals("c2", d.chatId); assertEquals("Mobile lead", d.who)
        val noChat = RunView(working.copy(employees = working.employees - "lead"), live = true).doing(node(example, "lead"))!!
        assertEquals("", noChat.chatId)
        // The step pane's button says whose chat it opens.
        assertEquals(LiveRun.StepChat("c2", "Open Mobile lead's chat", "crown"), LiveRun.stepChat(liveRun, node(example, "lead")))
        assertEquals(LiveRun.StepChat("dchat", "Open the Director's transcript", "crown"), LiveRun.stepChat(liveRun, node(example, "dir"), "transcript"))
        assertEquals(LiveRun.StepChat("c3", "Open their chat", "message-square"), LiveRun.stepChat(liveRun, node(example, "api")))
        assertNull(LiveRun.stepChat(liveRun, node(example, "uia")))
    }

    @Test fun `a job handed to a manager is drawn on its node`() {
        val job = liveRun.copy(tokens = liveRun.tokens + RunToken("t30", "", "", "work", "lead", "Mobile lead", job = "Check the schema"))
        val d = RunView(job, live = true).doing(node(example, "lead"))!!
        assertEquals("t30", d.job); assertEquals("c2", d.chatId); assertTrue(d.text.startsWith("Job: "))
    }

    @Test fun `visits are handoffs, and the timeline names people`() {
        val h = listOf(
            RunHistoryItem(1, "start"),
            RunHistoryItem(2, "handoff", "dir", "manager", "Two tracks"),
            RunHistoryItem(3, "branch-out", "dir", "manager", branch = "mobile", name = "Mobile", round = 1),
            RunHistoryItem(4, "handoff", "lead", "lead", "Split"),
            RunHistoryItem(5, "branch-out", "lead", "lead", branch = "backend", name = "Backend", round = 1),
            RunHistoryItem(6, "escalate", "api", "api"),
            RunHistoryItem(7, "branch-back", "lead", branch = "backend", name = "Backend", round = 1, escalated = true, reason = "The schema is missing"),
            RunHistoryItem(8, "escalate", "uia"),
            RunHistoryItem(9, "branch-back", "lead", branch = "ui", name = "UI", round = 2, escalated = true),
            RunHistoryItem(10, "escalate", "wa", "wa"),
            RunHistoryItem(11, "limit"),   // as the server writes it: { type: "limit", edgeId }, nobody named
            RunHistoryItem(12, "finish", "dir", "manager"),
        )
        val r = liveRun.copy(history = h)
        // The step pane of a manager's node: its handoffs only, never its branches' events.
        assertEquals(listOf(4), LiveRun.visits(r, "lead").map { it.seq })
        assertEquals(listOf(2), LiveRun.visits(r, "dir").map { it.seq })
        assertEquals("Mobile lead", LiveRun.person(r, "lead")); assertEquals("Director", LiveRun.person(r, "manager"))
        assertEquals("Someone", LiveRun.person(r, "")); assertEquals("A name as it came", LiveRun.person(r, "A name as it came"))
        assertEquals(
            listOf(
                "Started", "Director handed off", "Director sent Mobile out (round 1)", "Mobile lead handed off", "Mobile lead sent Backend out (round 1)",
                // Inside a department an escalation goes to its manager: who escalated, then where it went; never "to the Director".
                "API agent escalated", "Backend escalated to Mobile lead in round 1: The schema is missing",
                "UI escalated to Mobile lead in round 2",
                // Outside any department it does go to the Director.
                "Web agent sent it to the Director", "A loop reached its round limit", "Director finished",
            ),
            LiveRun.timeline(r).map { it.text },
        )
        assertFalse(LiveRun.timeline(r).any { "manager " in it.text || it.text.startsWith("lead ") || " · uir" in it.text })
        // A factory from before the rename: the stored "Manager" reads Director.
        val old = r.copy(snapshot = example.copy(roster = example.roster.map { if (it.id == "manager") it.copy(name = "Manager") else it }))
        assertEquals("Director handed off", LiveRun.timeline(old)[1].text)
        // A run without its snapshot still names people from who is in it.
        assertEquals("Mobile lead handed off", LiveRun.timeline(r.copy(snapshot = null))[3].text)
    }

    @Test fun `a permission request is said to go to the nearest manager`() {
        assertEquals("Mobile lead, their manager", LiveRun.deciderOf(liveRun, "API agent"))
        assertEquals("Mobile lead, their manager", LiveRun.deciderOf(liveRun, "uir"))
        assertEquals("the Director of this factory", LiveRun.deciderOf(liveRun, "Web agent"))
        assertEquals("the Director of this factory", LiveRun.deciderOf(liveRun, "Mobile lead"))
        assertEquals("the Director of this factory", LiveRun.deciderOf(liveRun.copy(snapshot = null), "API agent"))
        // A manager without branches is passed over: its people answer to the one above with branches.
        val plain = liveRun.copy(snapshot = FactoryEdit.makeManager(example, "wa"))
        assertEquals("the Director of this factory", LiveRun.deciderOf(plain, "Web reviewer"))
    }

    @Test fun `departments are the web editor's, for every factory of the shared fixture`() {
        val cases = FakeApi.json("factory-departments")["cases"]!!.jsonArray
        assertTrue(cases.size >= 12)
        for (c in cases) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val f: Factory = CrundiJson.decodeFromJsonElement(o["factory"]!!)
            val want = o["departments"]!!.jsonObject
            val got = FactoryEdit.departments(f)
            assertEquals("$name: which managers have a department", want.keys.sorted(), got.keys.sorted())
            for ((id, w) in want) {
                val d = got[id]!!; val x = w.jsonObject
                fun list(k: String) = x[k]!!.jsonArray.map { it.jsonPrimitive.content }
                assertEquals("$name: the steps of $id", list("own"), d.own.sorted())
                assertEquals("$name: the managers inside $id", list("inner"), d.inner.sorted())
                assertEquals("$name: the manager above $id", x["parent"]!!.jsonPrimitive.content, d.parent)
                assertEquals("$name: how deep $id is", x["depth"]!!.jsonPrimitive.content.toInt(), d.depth)
                assertEquals("$name: everything in $id", list("members"), d.members.sorted())
            }
            for ((who, why) in o["cannotUnmanage"]!!.jsonObject) assertEquals("$name: switching $who off", why.jsonPrimitive.content, FactoryEdit.cannotUnmanage(f, who))
        }
        // The one the app used to get wrong: A (no branches) -> X -> B -> Finish to A.
        val loop = cases.first { it.jsonObject["name"]!!.jsonPrimitive.content == "a manager without branches whose loop holds another manager" }.jsonObject
        val f: Factory = CrundiJson.decodeFromJsonElement(loop["factory"]!!)
        val deps = FactoryEdit.departments(f)
        assertEquals(setOf("x", "b"), deps["a"]!!.own); assertEquals("a", deps["b"]!!.parent)
        assertTrue(FactoryEdit.cannotUnmanage(f, "a").startsWith("Its department still holds 2 steps"))
    }

    @Test fun `a manager who still runs a department is neither removed nor is its node deleted`() {
        // With branches.
        assertEquals("Mobile lead runs a department and cannot be removed yet. Remove its branches first: the department still has 2 branches.", FactoryEdit.cannotRemove(example, "lead"))
        assertEquals("Mobile lead's node cannot be deleted yet. Remove its branches first: the department still has 2 branches.", FactoryEdit.cannotDelete(example, "lead"))
        assertEquals(example, FactoryEdit.removeEmployee(example, "lead"))
        assertEquals(example, FactoryEdit.deleteNodes(example, listOf("lead")))
        // Without branches, while its frame still holds steps.
        val wa = FactoryEdit.makeManager(example, "wa")
        assertTrue(FactoryEdit.cannotRemove(wa, "wa").startsWith("Web agent runs a department and cannot be removed yet. Its department still holds 2 steps"))
        assertTrue(FactoryEdit.cannotDelete(wa, "wa").contains("Its department still holds 2 steps"))
        assertEquals(wa, FactoryEdit.deleteNodes(wa, listOf("wa")))
        // An ordinary step, an employee, and a manager whose department holds nothing go as before.
        assertEquals("", FactoryEdit.cannotRemove(example, "api")); assertEquals("", FactoryEdit.cannotDelete(example, "api"))
        assertTrue(FactoryEdit.removeEmployee(example, "api").roster.none { it.id == "api" })
        // The UI agent's department holds the UI reviewer (F171): its node stays.
        val uia = FactoryEdit.makeManager(example, "uia")
        assertTrue(FactoryEdit.cannotDelete(uia, "uia").contains("Its department still holds 1 step"))
        val uir = FactoryEdit.makeManager(example, "uir")
        assertEquals("", FactoryEdit.cannotDelete(uir, "uir"))
        val gone = FactoryEdit.deleteNodes(uir, listOf("uir"))
        assertTrue(gone.nodes.none { it.id == "uir" })
        // Its node gone, the manager is offered in the Add panel again, and placing it gives it a manager node.
        assertEquals(listOf("uir"), FactoryEdit.managersWithoutNode(gone).map { it.id })
        assertTrue(FactoryEdit.managersWithoutNode(example).isEmpty())
        val placed = FactoryEdit.makeManager(gone, "uir")
        assertTrue(placed.nodes.any { FactoryEdit.isManagerNode(it) && it.employeeId == "uir" })
        assertTrue(FactoryEdit.managersWithoutNode(placed).isEmpty())
        // Who manages here says who would become a manager by it.
        assertEquals("Mobile lead", FactoryEdit.managerChoiceLabel(person(example, "lead")))
        assertEquals("API agent (becomes a manager)", FactoryEdit.managerChoiceLabel(person(example, "api")))
    }

    @Test fun `the canvas holds every frame, its title and border included`() {
        val m = GraphModel(example)
        val ext = m.extent
        fun holds(r: GRect) = ext.x <= r.x && ext.y <= r.y && ext.r >= r.r && ext.b >= r.b
        for (fr in m.frames + listOfNotNull(m.director)) assertTrue(fr.id, holds(fr.rect))
        // The frame round the leftmost steps reaches past them: the steps alone would cut its border.
        assertTrue(ext.x < m.rects.values.minOf { it.x })
        // A frame whose manager is the top step: its title strip lies above every step, and still inside.
        val top = GraphModel(example.copy(nodes = example.nodes.map { if (it.id == "lead") it.copy(position = Position(it.position.x, -400.0)) else it }))
        val lead = top.frameOf("lead")!!.rect
        assertTrue(lead.y < -400f && top.extent.y <= lead.y)
    }

    @Test fun `after Tidy no frame is touched, whoever is made a manager`() {
        for (id in employees) {
            val f = FactoryEdit.makeManager(example, id)
            untouched(FactoryEdit.layout(f))
            // And from their step: the same factory, so the same picture.
            assertEquals(f, FactoryEdit.makeManager(example, id, id))
        }
    }

    // ─── The last review's findings (F66 to F78, the app's half) ───

    @Test fun `making someone a manager and back gives the web editor's factories, round limits kept`() {
        val makes = FakeApi.json("factory-departments")["makes"]!!.jsonArray
        assertTrue(makes.size >= 6)
        var limited = 0
        for (m in makes) {
            val o = m.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val who = o["person"]!!.jsonPrimitive.content
            val step = o["step"]!!.jsonPrimitive.content.ifEmpty { null }
            val before: Factory = CrundiJson.decodeFromJsonElement(o["before"]!!)
            val made: Factory = CrundiJson.decodeFromJsonElement(o["made"]!!)
            val got = FactoryEdit.makeManager(before, who, step)
            assertEquals("$name: made a manager", made, got)
            if (got.edges.any { it.source == (step ?: who) && it.sourceHandle == "finish" && it.maxRounds > 0 }) limited++
            if (o["unmade"] is kotlinx.serialization.json.JsonNull) {
                assertTrue("$name: the switch off is refused, as on the web", FactoryEdit.cannotUnmanage(got, who).isNotEmpty())
            } else {
                val unmade: Factory = CrundiJson.decodeFromJsonElement(o["unmade"]!!)
                assertEquals("$name: the switch off is allowed", "", FactoryEdit.cannotUnmanage(got, who))
                assertEquals("$name: an ordinary employee again", unmade, FactoryEdit.unmakeManager(got, who))
            }
        }
        // The connection that becomes the Finish keeps its round limit (it used to be erased).
        assertTrue(limited >= 2)
    }

    @Test fun `a refused delete changes nothing, also among others selected, and asks about the node itself`() {
        // Deleted together with a step that may go: the manager's node stays with every connection it had.
        val both = FactoryEdit.deleteNodes(example, listOf("lead", "wa"))
        assertTrue(both.nodes.any { it.id == "lead" } && both.nodes.none { it.id == "wa" })
        assertEquals(example.edges.filter { it.source == "lead" || it.target == "lead" }, both.edges.filter { it.source == "lead" || it.target == "lead" })
        assertEquals(example.edges.filter { it.source != "wa" && it.target != "wa" }, both.edges)
        assertEquals(example, FactoryEdit.deleteNodes(example, listOf("lead")))
        // A person with two manager nodes (a factory written as text): the question is about the node being deleted.
        val spare = FactoryNode("lead0", "manager", "", Position(900.0, 0.0), "lead")
        val two = example.copy(nodes = listOf(spare) + example.nodes)
        assertEquals("Mobile lead's node cannot be deleted yet. Remove its branches first: the department still has 2 branches.", FactoryEdit.cannotDelete(two, "lead"))
        assertEquals(two, FactoryEdit.deleteNodes(two, listOf("lead")))
        assertEquals("", FactoryEdit.cannotDelete(two, "lead0"))
        assertTrue(FactoryEdit.deleteNodes(two, listOf("lead0")).nodes.none { it.id == "lead0" })
    }

    @Test fun `a manager's node added again lands where the view is`() {
        // The UI reviewer is made a manager, its node (holding nothing) is deleted: the Add panel offers it again.
        val gone = FactoryEdit.deleteNodes(FactoryEdit.makeManager(example, "uir"), listOf("uir"))
        assertEquals(listOf("uir"), FactoryEdit.managersWithoutNode(gone).map { it.id })
        val at = Position(512.0, 304.0)
        val placed = FactoryEdit.makeManager(gone, "uir", at = at)
        val n = placed.nodes.first { FactoryEdit.isManagerNode(it) && it.employeeId == "uir" }
        assertTrue("in the middle of the view, not beside the flow: ${n.position}", kotlin.math.abs(n.position.x - at.x) <= 16 && kotlin.math.abs(n.position.y - at.y) <= 16)
        val beside = FactoryEdit.makeManager(gone, "uir").nodes.first { FactoryEdit.isManagerNode(it) && it.employeeId == "uir" }
        assertTrue(beside.position.x > gone.nodes.maxOf { it.position.x })
    }

    @Test fun `fit goes as far out as the overview, by one rule`() {
        // A very wide factory: the fit button reaches the same floor a view that opens fitted does.
        assertEquals(FIT_FLOOR, fitScale(390f, 800f, 100_000f, 100_000f), 0.0001f)
        // 15% to 200%, the web's range (the build spec's 3.3.3).
        assertEquals(0.15f, FIT_FLOOR, 0.0001f)
        assertEquals(2f, ZOOM_MAX, 0.0001f)
        assertEquals(0.15f, fitScale(300f, 300f, 2000f, 2000f), 0.0001f)   // below the old floor of 0.2
        assertEquals(1.2f, fitScale(1000f, 1000f, 100f, 100f), 0.0001f)
        assertEquals(1f, fitScale(100f, 100f, 0f, 0f), 0.0001f)
    }

    @Test fun `a permission request goes to the Gatekeeper first when the factory has one`() {
        val gated = liveRun.copy(gatekeeper = true)
        assertEquals("the Gatekeeper, which answers first", LiveRun.deciderOf(gated, "API agent"))
        assertEquals("the Gatekeeper, which answers first", LiveRun.deciderOf(gated, "Web agent"))
        // Read from the run's own copy of the factory too (an older server sends no flag).
        val bySnapshot = liveRun.copy(snapshot = example.copy(settings = example.settings.copy(gatekeeper = example.settings.gatekeeper.copy(enabled = true))))
        assertEquals("the Gatekeeper, which answers first", LiveRun.deciderOf(bySnapshot, "API agent"))
        assertEquals("Mobile lead, their manager", LiveRun.deciderOf(liveRun, "API agent"))
    }

    @Test fun `the timeline says every kind in words and never its raw name`() {
        val h = listOf(
            RunHistoryItem(1, "ask-reply", "ask1", reply = "yes", note = "Go on"),
            RunHistoryItem(2, "wait-done", "dOk", outcome = "done"),
            RunHistoryItem(3, "wait-done", "dOk", outcome = "timeout", detail = "CI did not answer"),
            RunHistoryItem(4, "no-progress", "uia", "uia"),
            RunHistoryItem(5, "limit"),
            RunHistoryItem(6, "run-limits", by = "person"),
            RunHistoryItem(7, "run-limits", by = "manager"),
            RunHistoryItem(8, "recover"),
            RunHistoryItem(9, "reopen"),
            RunHistoryItem(10, "retire", employeeId = "wa"),
            RunHistoryItem(11, "delegate", employeeId = "api", task = "Check the schema"),
            RunHistoryItem(12, "step-failed", "wa", "wa", reason = "Auto mode could not check this action"),
            RunHistoryItem(13, "a-kind-from-the-future", by = "wr"),
        )
        val lines = LiveRun.timeline(liveRun.copy(history = h))
        assertEquals(
            listOf(
                "You replied", "Approved?: over", "Approved?: gave up waiting",
                "UI agent handed off three times with no change: sent to its manager", "A loop reached its round limit",
                "Run limits changed", "The Director changed the run's limits", "Recovered", "Back to work",
                "Web agent stopped for now", "The Director handed API agent a job",
                "Web agent's turn failed: Auto mode could not check this action",
            ),
            lines.map { it.text },
        )
        // A kind the app has no words for is left out; nothing reads like a type name or a roster id.
        assertFalse(lines.any { Regex("^[A-Z][a-z]+-[a-z]+").containsMatchIn(it.text) || " · person" in it.text || "a-kind" in it.text })
        assertEquals("warn", lines.first { it.text.startsWith("Web agent's turn failed") }.kind)
        assertEquals("Go on", lines[0].sub); assertEquals("CI did not answer", lines[2].sub); assertEquals("Check the schema", lines[10].sub)
    }

    @Test fun `the rest of the timeline's kinds, their second lines, and an escalation nobody raised`() {
        val json = """[
          {"seq":1,"type":"delegate-done","employeeId":"api","summary":"Schema checked"},
          {"seq":2,"type":"delegate-escalated","employeeId":"api","summary":"No access"},
          {"seq":3,"type":"secret-used","secret":"deploy key","employee":"API agent","approvedBy":["gatekeeper","manager"],"preauthorised":false},
          {"seq":4,"type":"secret-used","secret":"deploy key","employee":"Web agent","approvedBy":["manager"],"ok":false},
          {"seq":5,"type":"secret-used","secret":"npm token","employee":"UI agent","approvedBy":[],"preauthorised":true,"ok":true},
          {"seq":6,"type":"trigger-message","name":"Grafana","title":"Disk is full","key":"alert-7"},
          {"seq":7,"type":"worker-offline","name":"Laptop"},
          {"seq":8,"type":"worker-online","name":"Laptop"},
          {"seq":9,"type":"reopen","reason":"The header is still wrong"},
          {"seq":10,"type":"run-limits","by":"person","edges":{"eWebNo":{"from":2,"to":5}},"maxMinutes":600,"maxHandoffs":300},
          {"seq":11,"type":"run-limits","by":"manager","edges":{"eWebNo":0}},
          {"seq":12,"type":"escalate","nodeId":"wa","reason":"Web agent's step failed twice"},
          {"seq":13,"type":"escalate","nodeId":"wa","by":"wa","reason":"Stuck"}
        ]"""
        val h = CrundiJson.decodeFromString(kotlinx.serialization.builtins.ListSerializer(RunHistoryItem.serializer()), json)
        val lines = LiveRun.timeline(liveRun.copy(history = h))
        assertEquals(
            listOf(
                "API agent finished the job it was handed", "API agent could not do the job it was handed",
                "API agent used the secret \"deploy key\"", "Web agent was refused the secret \"deploy key\"", "UI agent used the secret \"npm token\"",
                "Mid-run: trigger \"Grafana\" fired again; passed to the Director",
                "The PC Laptop went offline: its steps wait", "The PC Laptop is back",
                "Back to work", "Run limits changed", "The Director changed the run's limits",
                "Sent to the Director", "Web agent sent it to the Director",
            ),
            lines.map { it.text },
        )
        // A refused use is a warning; one with no `ok` at all (an older server) reads as used.
        assertEquals(listOf("plain", "warn", "plain"), lines.subList(2, 5).map { it.kind })
        assertTrue(h[2].ok && !h[3].ok && h[4].ok)
        // The second lines, as the web timeline has them.
        assertEquals("Schema checked", lines[0].sub); assertEquals("No access", lines[1].sub)
        assertEquals("Approved by the Gatekeeper, then the Director", lines[2].sub)
        assertEquals("Decided by the Director", lines[3].sub)
        assertEquals("Pre-authorised", lines[4].sub)
        assertEquals("[alert-7] Disk is full", lines[5].sub)
        assertEquals("The header is still wrong", lines[8].sub)
        assertEquals("Approved? → Web agent: 5 rounds · 600 minutes · 300 handoffs", lines[9].sub)
        assertEquals("Approved? → Web agent: no limit", lines[10].sub)
        assertFalse(lines.any { "Someone" in it.text })
    }

    @Test fun `pinch and the zoom out button stop where fit stops`() {
        // A factory that fits at the floor: the first touch of a pinch keeps it there.
        assertEquals(FIT_FLOOR, pinchScale(FIT_FLOOR, 1f), 0.0001f)
        assertEquals(FIT_FLOOR, pinchScale(0.2f, 0.5f), 0.0001f)
        assertEquals(ZOOM_MAX, pinchScale(1.9f, 2f), 0.0001f)
        // The Zoom out button never zooms in, and stops at the same floor; Zoom in stops at 200%.
        assertTrue(zoomOutScale(0.16f) <= 0.16f)
        assertEquals(FIT_FLOOR, zoomOutScale(0.16f), 0.0001f)
        assertEquals(FIT_FLOOR, zoomOutScale(FIT_FLOOR), 0.0001f)
        assertEquals(0.8f, zoomOutScale(1f), 0.0001f)
        assertEquals(1.25f, zoomInScale(1f), 0.0001f)
        assertEquals(ZOOM_MAX, zoomInScale(1.9f), 0.0001f)
        // The strip's figure.
        assertEquals("100%", zoomWords(1f)); assertEquals("15%", zoomWords(FIT_FLOOR)); assertEquals("85%", zoomWords(0.849f))
    }

    @Test fun `an old factory's page shows today's words and a manager's node is not headed Director`() {
        val old = example.copy(
            roster = example.roster.map { if (it.id == "manager") it.copy(name = "Manager", persona = "You are the Manager of this factory. You own the task.") else it },
            nodes = example.nodes.map { if (it.id == "dir") it.copy(label = "Manager: next card") else if (it.id == "lead") it.copy(label = "") else it },
        )
        // What the page prints: the node's heading, the Team list's name and persona.
        assertEquals("Director: next card", FactoryEdit.shownLabel(node(old, "dir")))
        assertEquals("Manager", FactoryEdit.shownLabel(node(old, "lead")).ifEmpty { lookOf(node(old, "lead")).kind })
        assertEquals("Director", lookOf(node(old, "dir").copy(label = "")).kind)
        assertEquals("Director", FactoryEdit.shownName(person(old, "manager")))
        assertEquals("You are the Director of this factory. You own the task.", FactoryEdit.shownPersona(person(old, "manager").persona))
        // Nothing stored was changed.
        assertEquals("Manager", person(old, "manager").name); assertEquals("Manager: next card", node(old, "dir").label)
    }

    // ─── The canvas (the build spec's 3.3.3, 3.4.2, 3.4.3): frames, a Finish that leads on, returns inside frames ───

    private val onward = FactoryGraphFixtures.finishOnward
    private fun route(m: GraphModel, edgeId: String) = m.routes.first { it.edge.id == edgeId }
    private fun inside(p: androidx.compose.ui.geometry.Offset, r: GRect) = p.x >= r.x && p.x <= r.r && p.y >= r.y && p.y <= r.b

    @Test fun `a Finish that leads on keeps the steps after it out of the department's frame`() {
        val deps = FactoryEdit.departments(onward)
        // The Mobile lead's department is what it was: its Finish is not its own.
        assertEquals(setOf("dParts", "api", "data", "sync", "jParts", "uia", "uir"), deps["lead"]!!.own)
        assertEquals("", FactoryEdit.homeOf(deps, "mt")); assertEquals("", FactoryEdit.homeOf(deps, "mok"))
        // Tidy puts no step of the Director's branch inside the frame, with one or two departments.
        untouched(onward)
        untouched(FactoryGraphFixtures.twoDepartments)
        // Nested: a manager inside the Mobile lead's Backend whose Finish leads on to a step of that branch.
        var f = FactoryEdit.makeManager(onward, "api")
        f = f.copy(
            roster = f.roster + FactoryMember("at", "API tester"),
            nodes = f.nodes + FactoryNode("at", "employee", "API tester", Position(0.0, 0.0), "at"),
            // Its one way out becomes its Finish, leading on to the API tester, who hands on to the Join.
            edges = f.edges.map { if (it.source == "api" && it.kind == "flow") it.copy(sourceHandle = "finish", target = "at") else it } + FactoryEdge("eAt", "flow", "at", "out", "jParts"),
        )
        val nested = sound(f)
        assertEquals("lead", nested["api"]!!.parent)
        assertTrue("at" in nested["lead"]!!.own); assertFalse("at" in nested["api"]!!.own)
        untouched(FactoryEdit.layout(f))
    }

    @Test fun `each connection is drawn as its kind, returns inside their frame`() {
        val m = GraphModel(onward)
        val lead = m.rects["lead"]!!
        val frame = m.frameOf("lead")!!.rect
        // The Finish leaves the manager on its right, in --ok, and leads on to the Mobile tester's side.
        val fin = route(m, "eLeadFin")
        assertEquals(EdgeKind.Finish, fin.kind)
        // Each line starts and ends at its handle's point, 3 outside the edge (convert.js HANDLE_OFF).
        assertEquals(lead.r + 3f, fin.points.first().x, 0.01f); assertEquals(lead.cy, fin.points.first().y, 0.01f)
        val mt = m.rects["mt"]!!
        val end = fin.points.last()
        assertEquals("the Finish ends over the Mobile tester's top", androidx.compose.ui.geometry.Offset(mt.cx, mt.y - 3f), end)
        assertEquals(EdgeWords("Finish"), edgeWords(m, fin, null))
        // A branch's returns go back up inside the frame, as the web's: along its lanes past the right of its
        // steps (the room Tidy keeps), into the manager's top.
        val stepsRight = m.deps["lead"]!!.own.mapNotNull { m.rects[it]?.r }.max()
        for ((id, words) in listOf("eUiBack" to "UI back", "eBackendBack" to "Backend back")) {
            val r = route(m, id)
            assertEquals(id, EdgeKind.Return, r.kind)
            assertTrue("$id leaves the frame: ${r.points}", r.points.all { inside(it, frame) })
            assertEquals(lead.cx, r.points.last().x, 0.01f); assertEquals(lead.y - 3f, r.points.last().y, 0.01f)
            assertTrue(r.points.any { it.x > stepsRight })
            assertEquals(words, edgeWords(m, r, null)!!.text)
        }
        // Two returns into one manager take two lanes.
        assertTrue(route(m, "eUiBack").points.maxOf { it.x } != route(m, "eBackendBack").points.maxOf { it.x })
        // A branch on its way out says its name; a decision its answer and limit; going back up a loop is a loop.
        assertEquals("UI", edgeWords(m, route(m, "eUi"), null)!!.text)
        assertEquals(EdgeKind.Flow, route(m, "eUi").kind)
        val no = route(m, "eMokNo")
        assertEquals(EdgeKind.Loop, no.kind)
        assertEquals("no, max 2", edgeWords(m, no, null)!!.text)
        assertEquals(m.rects["lead"]!!.cx, no.points.last().x, 0.01f); assertEquals(m.rects["lead"]!!.y - 3f, no.points.last().y, 0.01f)
        // Back to the Director: a return in the Director's lanes past everything, into its top, inside its frame.
        val yes = route(m, "eMokYes")
        assertEquals(EdgeKind.Return, yes.kind)
        assertEquals(m.rects["dir"]!!.cx, yes.points.last().x, 0.01f); assertEquals(m.rects["dir"]!!.y - 3f, yes.points.last().y, 0.01f)
        assertTrue(yes.points.all { inside(it, m.director!!.rect) })
        assertEquals("yes: back to the Director", edgeWords(m, yes, null)!!.text)
        // The Director's frame holds everything, the words on the lines too.
        val all = m.rects.values + m.frames.map { it.rect }
        assertTrue(all.all { it.x >= m.director!!.rect.x && it.r <= m.director!!.rect.r && it.y >= m.director!!.rect.y && it.b <= m.director!!.rect.b })
        for (r in m.routes) assertTrue("${r.edge.id}'s words are outside the Director's frame", inside(r.label, m.director!!.rect))
        // Every route is orthogonal.
        for (r in m.routes) for ((a, b) in r.points.zipWithNext()) assertTrue("${r.edge.id} has a slanted stretch", kotlin.math.abs(a.x - b.x) < 0.01f || kotlin.math.abs(a.y - b.y) < 0.01f)
    }

    private fun onSegment(p: androidx.compose.ui.geometry.Offset, a: androidx.compose.ui.geometry.Offset, b: androidx.compose.ui.geometry.Offset) =
        p.x >= minOf(a.x, b.x) - 0.01f && p.x <= maxOf(a.x, b.x) + 0.01f && p.y >= minOf(a.y, b.y) - 0.01f && p.y <= maxOf(a.y, b.y) + 0.01f

    @Test fun `a closed department is its frame alone, and its Finish still leads on`() {
        val m = GraphModel(onward, closed = setOf("lead"))
        val deps = FactoryEdit.departments(onward)
        // Everything in it is hidden behind the frame; the frame stands where the open one began.
        for (id in deps["lead"]!!.members) assertEquals("lead", m.hiddenBy[id])
        assertEquals(listOf("lead"), m.closedShown)
        val closed = m.frameOf("lead")!!
        assertTrue(closed.closed)
        // Its small box stands at its manager's place (convert.js): 16 left of it, its title's 60 above it.
        val lead = node(onward, "lead").position
        assertEquals(lead.x.toFloat() - 16f, closed.rect.x, 0.01f); assertEquals(lead.y.toFloat() - 60f, closed.rect.y, 0.01f)
        assertEquals(GraphSize.CLOSED_W, closed.rect.w, 0.01f)
        assertEquals(GraphSize.CLOSED_H, closed.rect.h, 0.01f)
        // No line reaches into it but to the frame itself, and none is drawn twice.
        assertTrue(m.routes.none { it.source in deps["lead"]!!.own || it.target in deps["lead"]!!.own })
        assertEquals(m.routes.size, m.routes.map { "${it.source}|${it.edge.sourceHandle}|${it.target}" }.toSet().size)
        // A closed department is a step for every line (F217): the Director's Mobile branch comes into the middle of its
        // top, and its Finish leaves the middle of its right side to the Mobile tester, each 3 outside the edge where
        // React Flow puts a handle's point (convert.js HANDLE_OFF).
        assertEquals(androidx.compose.ui.geometry.Offset(closed.rect.cx, closed.rect.y - 3f), route(m, "eMobile").points.last())
        val fin = route(m, "eLeadFin")
        assertEquals(EdgeKind.Finish, fin.kind)
        assertEquals(androidx.compose.ui.geometry.Offset(closed.rect.r + 3f, closed.rect.cy), fin.points.first())
        assertEquals("mt", fin.target)
        // The loop back into the department comes to the frame.
        assertEquals("lead", route(m, "eMokNo").target)
        // A closed department whose manager's step has an issue says it, and its box is 22 taller to say so: the
        // validation's words, as the web's.
        val warn = mapOf("wa" to NodeIssue("Web agent has no branches yet", error = false))
        val two = GraphModel(FactoryGraphFixtures.twoDepartments, closed = setOf("wa"), nodeIssues = warn)
        assertEquals("Web agent has no branches yet", two.frameOf("wa")!!.warning)
        assertEquals(GraphSize.CLOSED_WARN_H, two.frameOf("wa")!!.rect.h, 0.01f)
        assertEquals("", two.frameOf("lead")!!.warning)
        assertEquals(GraphSize.CLOSED_H, GraphModel(FactoryGraphFixtures.twoDepartments, closed = setOf("wa")).frameOf("wa")!!.rect.h, 0.01f)
        // Closing an outer department hides the inner one with it; the inner's own fold is kept for when it opens.
        val three = FactoryEdit.layout(mv.obitech.crundi.screens.PlanningFakes.threeLevels)
        val d3 = FactoryEdit.departments(three)
        val outer = d3.values.first { it.depth == 0 }.id
        val inner = d3.values.first { it.depth == 1 }.id
        val both = GraphModel(three, closed = setOf(outer, inner))
        assertEquals(listOf(outer), both.closedShown)
        assertEquals(outer, both.hiddenBy[inner])
        // Only the inner closed: the outer frame holds the closed one.
        val onlyInner = GraphModel(three, closed = setOf(inner))
        val o = onlyInner.frameOf(outer)!!.rect; val i = onlyInner.frameOf(inner)!!.rect
        assertTrue(i.x >= o.x && i.y >= o.y && i.r <= o.r && i.b <= o.b)
    }

    @Test fun `a frame says its department, its manager, branches and people, and a closed one what it warns of`() {
        val deps = FactoryEdit.departments(onward)
        assertEquals("Mobile", FactoryEdit.frameName(onward, "lead"))
        assertEquals("Mobile lead, 2 branches, 6 people", FactoryEdit.frameLine(onward, deps["lead"]!!))
        val two = FactoryGraphFixtures.twoDepartments
        assertEquals("Web agent, 2 people", FactoryEdit.frameLine(two, FactoryEdit.departments(two)["wa"]!!))
        // A closed box's warning line: the step's first warning, else its first error (nodes.jsx DeptNode).
        val v = mv.obitech.crundi.api.model.FactoryValidation(
            ok = false,
            errors = listOf(mv.obitech.crundi.api.model.FactoryIssue(message = "No way in", nodeId = "lead")),
            warnings = listOf(mv.obitech.crundi.api.model.FactoryIssue(message = "Set to Fresh", nodeIds = listOf("lead", "mt"))),
        )
        assertEquals(NodeIssue("Set to Fresh", error = false), nodeIssues(v)["lead"])
        assertEquals(NodeIssue("No way in", error = true), nodeIssues(v.copy(warnings = emptyList()))["lead"])
        assertEquals(null, nodeIssues(v)["mok"])
        // A node's line: a manager's model and memory, a person's model.
        assertEquals("Default model, keeps memory", nodeSub(node(onward, "lead"), onward))
        assertEquals("Sonnet, keeps memory", nodeSub(node(onward, "mt"), onward))
        assertEquals("", nodeSub(node(onward, "mok"), onward))
    }

    @Test fun `in a run the canvas shows each node's state, the branches' rounds and the unread returns`() {
        val run = FactoryGraphFixtures.run
        val f = run.snapshot!!
        val v = RunView(run, live = true, since = mapOf("sync" to 1000L))
        // A manager with branches out says how many, and its unread return.
        assertEquals("1 of 2 out, 1 unread", v.nodeLive(node(f, "lead"))!!.sub)
        assertEquals("2 of 2 out", v.nodeLive(node(f, "dir"))!!.sub)
        // Someone at work: a still green dot (nothing pulses, decision 15), what they do, and their clock.
        val sync = v.nodeLive(node(f, "sync"))!!
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Ok, sync.dot)
        assertEquals("Running npm test", sync.sub); assertEquals(1000L, sync.since)
        // Waiting on the person: amber, said in --warn.
        val wa = v.nodeLive(node(f, "wa"))!!
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Warn, wa.dot); assertTrue(wa.warn)
        assertEquals("Needs you: a permission", wa.sub)
        // Done: a tick and a grey dot; not reached yet: hollow and faded.
        assertTrue(v.nodeLive(node(f, "uir"))!!.done)
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Parked, v.nodeLive(node(f, "mt"))!!.dot)
        assertTrue(v.nodeLive(node(f, "mt"))!!.notStarted)
        // A run that is not moving runs no clock.
        val paused = RunView(run.copy(status = "paused"), live = true, since = mapOf("sync" to 1000L)).nodeLive(node(f, "sync"))!!
        assertNull(paused.since)
        // Without a run: nothing.
        assertNull(RunView(null).nodeLive(node(f, "sync")))
        // The frames: where each department stands.
        // Mobile is out in round 1 of the Director's branch, whatever the rounds of its own branches (Backend r2).
        assertEquals(FrameLine("Out, round 1"), v.deptLine("lead"))
        assertEquals(FrameLine("Working"), v.deptLine("wa"))
        assertEquals(FrameLine("Not started", "idle"), RunView(run.copy(tokens = emptyList(), history = emptyList(), branches = emptyList())).deptLine("lead"))
        assertNull(v.directorLine())
        assertEquals("Out, round 1", v.closedLive(node(f, "lead"))!!.sub)
        // The server's own words when it sends its view (live.js liveDecor), as on the web.
        fun said(state: String, round: Int = 3, at: String = "", after: String = "") = RunView(run.copy(view = mv.obitech.crundi.api.model.RunView(line = "Mobile and Web out", departments = listOf(
            mv.obitech.crundi.api.model.ViewDepartment("lead", state = state, round = round, finishedAt = at, after = after.ifEmpty { null }?.let { mv.obitech.crundi.api.model.ViewAfter("mt", it) })))), live = true)
        assertEquals(FrameLine("Out, round 3"), said("waiting").deptLine("lead"))
        assertEquals(FrameLine("Out, round 3"), said("out").deptLine("lead"))
        assertEquals(FrameLine("Finished ${FactoryRunRows.hm(java.time.Instant.parse("2026-12-13T21:02:00Z").toEpochMilli())}, then Mobile tester"), said("after", at = "2026-12-13T21:02:00Z", after = "Mobile tester").deptLine("lead"))
        assertEquals(FrameLine("Stopped"), said("stopped").deptLine("lead"))
        assertEquals(FrameLine("Escalated in round 3", "warn"), said("escalated").deptLine("lead"))
        assertTrue(said("escalated").closedLive(node(f, "lead"))!!.warn)
        assertTrue(said("not-started").closedLive(node(f, "lead"))!!.notStarted)
        assertEquals(FrameLine("Mobile and Web out"), said("working").directorLine())
        assertEquals("bad", RunView(run.copy(view = mv.obitech.crundi.api.model.RunView(line = "Failed", lineTone = "bad")), live = true).directorLine()!!.tone)
        // A closed department's dot, tick and clock are the server's row's, whoever holds the manager's step (F264).
        fun row(state: String, dot: String, tone: String = "", tick: Boolean = false, tokens: List<mv.obitech.crundi.api.model.RunToken> = emptyList(), status: String = "running") = RunView(run.copy(status = status, tokens = tokens, view = mv.obitech.crundi.api.model.RunView(
            tree = listOf(mv.obitech.crundi.api.model.ViewRow("dept:lead", subTone = tone, state = mv.obitech.crundi.api.model.ViewRowState(dot, tick = tick), target = mv.obitech.crundi.api.model.ViewTarget(nodeId = "lead")),
                mv.obitech.crundi.api.model.ViewRow("mgr:lead", state = mv.obitech.crundi.api.model.ViewRowState("warn", since = 5L), target = mv.obitech.crundi.api.model.ViewTarget(nodeId = "lead"))),
            departments = listOf(mv.obitech.crundi.api.model.ViewDepartment("lead", state = state, round = 1)))), live = true, since = mapOf("lead" to 5L)).closedLive(node(f, "lead"))!!
        assertEquals(NodeLive(mv.obitech.crundi.ui.ds.DsDotKind.Warn, "Escalated in round 1", warn = true, done = false, notStarted = false), row("escalated", "warn", tone = "warn"))
        assertEquals(NodeLive(mv.obitech.crundi.ui.ds.DsDotKind.Bad, "Stopped", warn = false, done = false, notStarted = false), row("stopped", "bad", tone = "bad"))
        assertEquals(NodeLive(mv.obitech.crundi.ui.ds.DsDotKind.Ok, "Finished", warn = false, done = false, notStarted = false), row("after", "live"))
        assertEquals(NodeLive(mv.obitech.crundi.ui.ds.DsDotKind.Parked, "Out, round 1", warn = false, done = false, notStarted = false), row("waiting", "parked", tokens = run.tokens))
        assertEquals(NodeLive(mv.obitech.crundi.ui.ds.DsDotKind.Parked, "Finished", warn = false, done = true, notStarted = false), row("finished", "idle", tick = true))
        assertEquals(NodeLive(mv.obitech.crundi.ui.ds.DsDotKind.Parked, "Not started", warn = false, done = false, notStarted = true), row("not-started", "parked"))
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Parked, row("working", "live", status = "paused").dot)
        // Without the view: finished only by its Finish, with its time and the step after it; at work again says so; an escalation keeps the frame's own line (F266).
        fun old(vararg h: mv.obitech.crundi.api.model.RunHistoryItem, tokens: List<mv.obitech.crundi.api.model.RunToken> = emptyList()) =
            RunView(run.copy(tokens = tokens, branches = emptyList(), history = h.toList()), live = true, times = mapOf(7 to java.time.Instant.parse("2026-12-13T21:02:00Z").toEpochMilli())).deptLine("lead")
        val fin = mv.obitech.crundi.api.model.RunHistoryItem(7, "handoff", "lead", finish = true)
        val then = FactoryEdit.nodeName(f, node(f, "mt"))
        assertEquals(FrameLine("Finished ${FactoryRunRows.hm(java.time.Instant.parse("2026-12-13T21:02:00Z").toEpochMilli())}, then $then"), old(fin))
        assertEquals(FrameLine("Working"), old(fin, tokens = listOf(mv.obitech.crundi.api.model.RunToken("t1", "lead", status = "work"))))
        assertNull(old(fin, mv.obitech.crundi.api.model.RunHistoryItem(9, "escalate", "lead")))
        assertNull(old(mv.obitech.crundi.api.model.RunHistoryItem(3, "handoff", "lead")))
        // A long run sends its last lines only: a department not in them is not said to be "Not started".
        assertNull(old(mv.obitech.crundi.api.model.RunHistoryItem(40, "handoff", "dir")))
        // The replay of a run that is over: the server lists no department's branches any more, the lines say how they stood.
        val lines = run.history + listOf(
            mv.obitech.crundi.api.model.RunHistoryItem(19, "branch-back", "lead", branch = "backend", round = 2),
            mv.obitech.crundi.api.model.RunHistoryItem(20, "handoff", "lead", finish = true),
            mv.obitech.crundi.api.model.RunHistoryItem(21, "branch-back", "dir", branch = "mobile", round = 1),
            mv.obitech.crundi.api.model.RunHistoryItem(22, "branch-out", "dir", branch = "mobile", round = 2),
            mv.obitech.crundi.api.model.RunHistoryItem(23, "branch-out", "lead", branch = "backend", round = 3),
            mv.obitech.crundi.api.model.RunHistoryItem(24, "escalate", "lead"))
        val done = run.copy(status = "finished", tokens = emptyList(), history = lines, branches = run.branches.filter { it.nodeId == "dir" }.map { b -> b.copy(list = b.list.map { it.copy(out = false) }) })
        fun at(seq: Int) = RunView(replayRun(done, lines.indexOfFirst { it.seq == seq } + 1))
        assertEquals(FrameLine("Not started", "idle"), at(2).deptLine("lead"))
        assertEquals(FrameLine("Working"), at(3).deptLine("lead"))
        assertEquals(FrameLine("Out, round 1"), at(6).deptLine("lead"))
        assertEquals(2, at(15).branchState("lead", "backend")!!.round)
        assertEquals(FrameLine("Working"), at(19).deptLine("lead"))
        assertEquals(FrameLine("Finished, then $then"), at(20).deptLine("lead"))
        assertEquals(FrameLine("Working"), at(22).deptLine("lead"))
        assertEquals(FrameLine("Out, round 2"), at(23).deptLine("lead"))
        // Its escalation stops its branches, with no line of their own; it is not finished.
        assertNull(at(24).deptLine("lead"))
        assertTrue(at(24).branchState("lead", "backend")!!.stopped)
        // The lines: a branch carries its round, a return its unread dot, a loop its rounds used.
        val m = GraphModel(f)
        assertEquals(EdgeWords("Backend", round = 2, out = true), edgeWords(m, route(m, "eBackend"), v))
        assertEquals(EdgeWords("UI", round = 1, out = false), edgeWords(m, route(m, "eUi"), v))
        assertEquals(EdgeWords("UI back", unread = true), edgeWords(m, route(m, "eUiBack"), v))
        assertEquals(EdgeWords("Backend back", unread = false), edgeWords(m, route(m, "eBackendBack"), v))
        assertEquals("no, 1 of 2", edgeWords(m, route(m, "eMokNo"), v)!!.text)
        // The lines taken are --t3, the one leading to work now --ok.
        assertTrue(v.used(f.edges.first { it.id == "eUiRev" }))
        assertTrue(v.hot(f.edges.first { it.source == "dParts" && it.target == "sync" }))
        assertFalse(v.hot(f.edges.first { it.id == "eUiBack" }))
        // Out now and Returns to read, from the run.
        val out = v.outNow()
        assertEquals(listOf("Mobile", "Web", "Backend"), out.map { it.name })
        assertEquals("Mobile, round 2", out.first { it.name == "Backend" }.where)
        assertEquals("Sync agent", out.first { it.name == "Backend" }.at)
        assertEquals("Web agent waits for a permission", out.first { it.name == "Web" }.at)
        assertTrue(out.first { it.name == "Web" }.warn)
        assertEquals(listOf(ReturnRow("UI", "back from UI reviewer, for Mobile lead", "lead")), v.returnsToRead())
    }

    @Test fun `routes are drawn with round corners and ids sort as the web's`() {
        val pts = listOf(
            androidx.compose.ui.geometry.Offset(0f, 0f), androidx.compose.ui.geometry.Offset(0f, 0f), androidx.compose.ui.geometry.Offset(0f, 10f),
            androidx.compose.ui.geometry.Offset(0f, 20f), androidx.compose.ui.geometry.Offset(100f, 20f), androidx.compose.ui.geometry.Offset(100f, 120f),
        )
        val s = GraphModel.simplify(pts)
        assertEquals(4, s.size)
        // Words sorted as the web sorts them (localeCompare): marks, digits, letters whatever their case, small first on a tie.
        assertEquals(listOf("e_1", "e1", "ea", "eA", "eB", "eb2"), listOf("eB", "eA", "ea", "eb2", "e1", "e_1").sortedWith { a, b -> GraphModel.collate(a, b) })
    }

    @Test fun `the frames' folds open and close one by one or all at once`() {
        val folds = FrameFolds.of()
        folds.toggle("lead"); assertTrue(folds.isClosed("lead"))
        folds.closeAll(listOf("lead", "wa")); assertEquals(setOf("lead", "wa"), folds.closed)
        folds.toggle("wa"); assertEquals(setOf("lead"), folds.closed)
        folds.openAll(); assertTrue(folds.closed.isEmpty())
    }

    // ─── Phase 7a: Tidy by department (decision 16), the server's view ───

    /** Every segment of every route misses every node but its own two ends. */
    private fun noLineThroughANode(m: GraphModel) {
        for (r in m.routes) for (i in 0 until r.points.size - 1) {
            val a = r.points[i]; val b = r.points[i + 1]
            val x0 = minOf(a.x, b.x); val x1 = maxOf(a.x, b.x); val y0 = minOf(a.y, b.y); val y1 = maxOf(a.y, b.y)
            for ((id, q) in m.rects) {
                if (id == r.source || id == r.target) continue
                assertFalse("${r.edge.id} (${r.source} to ${r.target}) runs through $id", x1 > q.x + 2 && x0 < q.r - 2 && y1 > q.y + 2 && y0 < q.b - 2)
            }
        }
    }

    @Test fun `Tidy gives the server's positions, the open sizes whatever is closed`() {
        // src/factory-model.js layoutFactory over the same factories (android/tools/gen-factory-data.mjs), always for
        // the open sizes and the widths it guesses from the words (layoutWidthOf), so every client's Tidy is the same.
        val cases = FakeApi.json("factory-layout")["cases"]!!.jsonArray.map { it.jsonObject }
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]!!.jsonPrimitive.content
            val f = CrundiJson.decodeFromJsonElement<Factory>(c["factory"]!!)
            val want = c["positions"]!!.jsonObject.mapValues { (_, v) -> CrundiJson.decodeFromJsonElement<Position>(v) }
            assertEquals(name, want, FactoryEdit.layout(f).nodes.associate { it.id to it.position })
        }
        // The Finish onward example: End beside the Director, the steps after Web shell's Finish in a column to its right.
        val onward = FactoryEdit.layout(CrundiJson.decodeFromJsonElement<Factory>(FakeApi.json("factory-finish-onward"))).nodes.associate { it.id to it.position }
        assertEquals(onward["dir"]!!.y, onward["end"]!!.y, 0.0); assertTrue(onward["end"]!!.x < onward["dir"]!!.x)
        assertTrue(onward["webtester"]!!.x > onward["paneldev"]!!.x && onward["dOk"]!!.y > onward["webtester"]!!.y)
    }

    @Test fun `after Tidy no line runs through a node, in the example and with two departments`() {
        noLineThroughANode(GraphModel(FactoryEdit.layout(example)))
        noLineThroughANode(GraphModel(FactoryGraphFixtures.twoDepartments))
        // A factory without branches keeps the layered layout it had.
        val plain = CrundiJson.decodeFromJsonElement<Factory>(FakeApi.json("factory-template-pair")["factory"]!!)
        val tidied = FactoryEdit.layout(plain)
        assertEquals(plain.nodes.map { it.id }, tidied.nodes.map { it.id })
    }

    @Test fun `the server's view gives the timers and Out now when it sends one`() {
        val view = CrundiJson.decodeFromJsonElement<mv.obitech.crundi.api.model.RunView>(FakeApi.json("factory-view-r7-running")["view"]!!)
        val since = ServerView.since(view)
        assertEquals(1797806692000L, since["dir"])
        assertEquals(1797805645000L, since["owner"])
        val f = FactoryGraphFixtures.example
        val out = ServerView.out(view, f)!!
        assertEquals(listOf("Owner", "Web shell", "Shell", "Panels"), out.map { it.name })
        assertEquals("round 1", out[0].where); assertTrue(out[0].warn)
        assertEquals("round 1", out[1].where)
        assertEquals("Web shell, round 2 of 3", out[2].where); assertEquals("Web reviewer, reviewing", out[2].at)
        val back = ServerView.returns(view, f)!!
        assertEquals(listOf("Design system", "Tokens"), back.map { it.name })
        assertEquals("read by the Director now", back[0].words)
        // No view: the canvas works it out from the run, as before.
        assertNull(ServerView.out(null, f)); assertTrue(ServerView.since(null).isEmpty())
    }

    @Test fun `a step in a run shows the server's own row where there is one`() {
        val run = FactoryGraphFixtures.run
        val row = mv.obitech.crundi.api.model.ViewRow("tok:1", sub = "Panel dev waits for a permission", subTone = "warn", state = mv.obitech.crundi.api.model.ViewRowState("warn", since = 9L), target = mv.obitech.crundi.api.model.ViewTarget(nodeId = "wa"))
        val said = run.copy(view = mv.obitech.crundi.api.model.RunView(tree = listOf(row)))
        val n = node(run.snapshot!!, "wa")
        assertEquals(NodeLive(mv.obitech.crundi.ui.ds.DsDotKind.Warn, "Panel dev waits for a permission", warn = true, done = false, notStarted = false, since = 9L), RunView(said, live = true).nodeLive(n))
        // Without a row, and in the replay, the client's own words.
        assertEquals("Needs you: a permission", RunView(run, live = true).nodeLive(n)!!.sub)
        assertEquals("Needs you: a permission", RunView(said).nodeLive(n)!!.sub)
    }
}
