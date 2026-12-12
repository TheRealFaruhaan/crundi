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
        assertTrue(FactoryEdit.deleteNodes(FactoryEdit.makeManager(example, "uia"), listOf("uia")).nodes.none { it.id == "uia" })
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
        val boxes = FactoryEdit.frameBoxes(deps) { id -> f.nodes.firstOrNull { it.id == id }?.let { floatArrayOf(it.position.x.toFloat(), it.position.y.toFloat(), 220f, 110f) } }
        assertEquals(deps.keys, boxes.map { it.id }.toSet())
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
        val boxes = FactoryEdit.frameBoxes(FactoryEdit.departments(laid)) { id -> rect(laid, id) }.associateBy { it.id }
        fun inside(a: FactoryEdit.FrameBox, b: FactoryEdit.FrameBox) = a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h
        assertTrue(inside(boxes["deep"]!!, boxes["api"]!!)); assertTrue(inside(boxes["api"]!!, boxes["lead"]!!))
    }

    private fun rect(f: Factory, id: String): FloatArray? = f.nodes.firstOrNull { it.id == id }?.let { n -> floatArrayOf(n.position.x.toFloat(), n.position.y.toFloat(), if (n.type == "start" || n.type == "end") 170f else 220f, 110f) }

    /** No step outside a department lies inside (or across) its frame. */
    private fun untouched(f: Factory) {
        val deps = FactoryEdit.departments(f)
        for (b in FactoryEdit.frameBoxes(deps) { id -> rect(f, id) }) {
            for (n in f.nodes) {
                if (n.id in deps[b.id]!!.members) continue
                val r = rect(f, n.id)!!
                assertFalse("\"${FactoryEdit.nodeName(f, n)}\" touches the frame of ${FactoryEdit.frameTitle(f, b.id)}", b.holds(r[0], r[1], r[2], r[3]))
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
        assertEquals("Remove its branches first: the department still has 2 branches.", FactoryEdit.cannotUnmanage(example, "lead"))
        // The Web agent made a manager: its loop (Web reviewer, Approved?) is its department.
        val wa = FactoryEdit.makeManager(example, "wa")
        assertEquals(setOf("wr", "dOk"), FactoryEdit.departments(wa)["wa"]!!.own)
        val why = FactoryEdit.cannotUnmanage(wa, "wa")
        assertEquals("Its department still holds 2 steps: take them out of its frame first (or use Undo if you just switched this on).", why)
        // Someone whose department holds nothing can go back, and is as they were.
        val uia = FactoryEdit.makeManager(example, "uia")
        assertEquals("", FactoryEdit.cannotUnmanage(uia, "uia"))
        val back = FactoryEdit.unmakeManager(uia, "uia")
        assertNull(person(back, "uia").role); assertNull(person(back, "uia").department)
        assertEquals("employee", node(back, "uia").type)
        assertEquals(example.edges, back.edges)
        // One whose step had become a Finish gets its one way out again.
        val uir = FactoryEdit.unmakeManager(FactoryEdit.makeManager(example, "uir"), "uir")
        assertEquals("out", uir.edges.first { it.source == "uir" && it.kind == "flow" }.sourceHandle)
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
        assertEquals("Recommended for managers: keeps the context of the department.", FactoryEdit.MANAGER_MEMORY_NOTE)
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
        assertEquals("waiting for its branches", RunView(run, live = true).pill(node(example, "lead"))!!.first)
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
        val uia = FactoryEdit.makeManager(example, "uia")
        assertEquals("", FactoryEdit.cannotDelete(uia, "uia"))
        val gone = FactoryEdit.deleteNodes(uia, listOf("uia"))
        assertTrue(gone.nodes.none { it.id == "uia" })
        // Its node gone, the manager is offered in the Add panel again, and placing it gives it a manager node.
        assertEquals(listOf("uia"), FactoryEdit.managersWithoutNode(gone).map { it.id })
        assertTrue(FactoryEdit.managersWithoutNode(example).isEmpty())
        val placed = FactoryEdit.makeManager(gone, "uia")
        assertTrue(placed.nodes.any { FactoryEdit.isManagerNode(it) && it.employeeId == "uia" })
        assertTrue(FactoryEdit.managersWithoutNode(placed).isEmpty())
        // Who manages here says who would become a manager by it.
        assertEquals("Mobile lead", FactoryEdit.managerChoiceLabel(person(example, "lead")))
        assertEquals("API agent (becomes a manager)", FactoryEdit.managerChoiceLabel(person(example, "api")))
    }

    @Test fun `the canvas holds every frame, its title and border included`() {
        val deps = FactoryEdit.departments(example)
        val boxes = FactoryEdit.frameBoxes(deps) { id -> rect(example, id) }
        val steps = example.nodes.map { rect(example, it.id)!! }
        val ext = FactoryEdit.extent(steps, boxes)
        for (b in boxes) assertTrue(ext[0] <= b.x && ext[1] <= b.y && ext[2] >= b.x + b.w && ext[3] >= b.y + b.h)
        // The frame round the leftmost steps reaches past them: the steps alone would cut its border.
        val onlySteps = FactoryEdit.extent(steps, emptyList())
        assertTrue(ext[0] < onlySteps[0])
        assertTrue(steps.minOf { it[1] } == onlySteps[1])
        assertEquals(listOf(0f, 0f, 0f, 0f), FactoryEdit.extent(emptyList(), emptyList()).toList())
        // A frame whose manager is the top step: its title strip lies above every step, and still inside.
        val top = example.copy(nodes = example.nodes.map { if (it.id == "lead") it.copy(position = Position(it.position.x, -400.0)) else it })
        val tb = FactoryEdit.frameBoxes(FactoryEdit.departments(top)) { id -> rect(top, id) }
        val te = FactoryEdit.extent(top.nodes.map { rect(top, it.id)!! }, tb)
        assertTrue(te[1] < -400f && te[1] <= tb.minOf { it.y })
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
        // The UI agent is made a manager, its node (holding nothing) is deleted: the Add panel offers it again.
        val gone = FactoryEdit.deleteNodes(FactoryEdit.makeManager(example, "uia"), listOf("uia"))
        assertEquals(listOf("uia"), FactoryEdit.managersWithoutNode(gone).map { it.id })
        val at = Position(512.0, 304.0)
        val placed = FactoryEdit.makeManager(gone, "uia", at = at)
        val n = placed.nodes.first { FactoryEdit.isManagerNode(it) && it.employeeId == "uia" }
        assertTrue("in the middle of the view, not beside the flow: ${n.position}", kotlin.math.abs(n.position.x - at.x) <= 16 && kotlin.math.abs(n.position.y - at.y) <= 16)
        val beside = FactoryEdit.makeManager(gone, "uia").nodes.first { FactoryEdit.isManagerNode(it) && it.employeeId == "uia" }
        assertTrue(beside.position.x > gone.nodes.maxOf { it.position.x })
    }

    @Test fun `fit goes as far out as the overview, by one rule`() {
        // A very wide factory: the fit button reaches the same floor a view that opens fitted does.
        assertEquals(FIT_FLOOR, fitScale(390f, 800f, 100_000f, 100_000f), 0.0001f)
        assertEquals(0.1f, FIT_FLOOR, 0.0001f)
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
        // A factory that fits at 0.12: the first touch of a pinch must not jump it to the old floor of 0.15.
        assertEquals(0.12f, pinchScale(0.12f, 1f), 0.0001f)
        assertEquals(FIT_FLOOR, pinchScale(0.12f, 0.5f), 0.0001f)
        assertEquals(3f, pinchScale(2.9f, 2f), 0.0001f)
        // The Zoom out button never zooms in, and stops at the same floor.
        assertTrue(zoomOutScale(0.12f) <= 0.12f)
        assertEquals(FIT_FLOOR, zoomOutScale(0.12f), 0.0001f)
        assertEquals(FIT_FLOOR, zoomOutScale(FIT_FLOOR), 0.0001f)
        assertEquals(0.8f, zoomOutScale(1f), 0.0001f)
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
}
