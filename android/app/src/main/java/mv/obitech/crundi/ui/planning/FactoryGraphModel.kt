package mv.obitech.crundi.ui.planning

import androidx.compose.ui.geometry.Offset
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryEdge
import mv.obitech.crundi.api.model.FactoryIssue
import mv.obitech.crundi.api.model.FactoryNode
import mv.obitech.crundi.api.model.FactoryValidation
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Where everything on the factory canvas lies (the build spec's 3.3.3), worked
 * out without drawing so it can be tested: each node's box, the department
 * frames (open or closed), the Director's frame round the whole factory, and
 * each connection as an orthogonal route with the point its words sit on.
 * In the units the factory stores its positions in (dp at 100%).
 *
 * The rules are the web canvas's, step for step (tools/factory-flow/src/convert.js
 * toFlow and placeSideWords, nodes.jsx loopPath and React Flow's
 * smooth step), so both clients draw a factory the same way (F23, F38, F217):
 * a connection back up the flow runs in a lane past the right of the department
 * both its ends are in, the Director's lanes past everything; a line that would
 * cut through a frame or a step goes round on a clear line; the words on a line
 * never cover a step, other words or a frame's border.
 */
internal data class GRect(val x: Float, val y: Float, val w: Float, val h: Float) {
    val r get() = x + w
    val b get() = y + h
    val cx get() = x + w / 2
    val cy get() = y + h / 2
}

/**
 * How a connection is drawn: [Flow] down to the next step, [Loop] back up a
 * loop in its lane, [Return] back to the manager whose branch it is in, a
 * manager's [Finish], and a dashed [Note].
 */
internal enum class EdgeKind { Flow, Loop, Return, Finish, Note }

/**
 * One connection as drawn: from [source] to [target] (a closed frame stands for what it holds), its corners,
 * where its words sit ([label]) and what they say as the web's convert.js edgeRole words them ([words]).
 */
internal data class EdgeRoute(val edge: FactoryEdge, val source: String, val target: String, val kind: EdgeKind, val points: List<Offset>, val label: Offset, val words: String = "")

/**
 * A frame: a manager's department ([closed]: drawn as its small box), or the Director's round the whole factory.
 * [warning]: a closed one's warning line, the first warning of its manager's step else its first error ([bad]).
 */
internal data class FrameDraw(val id: String, val depth: Int, val rect: GRect, val closed: Boolean, val warning: String = "", val director: Boolean = false, val bad: Boolean = false, val headW: Float? = null)

internal object GraphSize {
    /** The slot Tidy keeps for a node (factory-model.js LAYOUT.W): a node is drawn at its position, as the web draws it, centred in its slot by Tidy. */
    const val SLOT = 200f
    /** A closed department (convert.js CLOSED_W, CLOSED_H): its title, line, branch chips and Finish; 22 taller with a warning line. */
    const val CLOSED_W = 400f
    const val CLOSED_H = 96f
    const val CLOSED_WARN_H = 118f
    /** How far inside its frame a side line and its words keep, at least (convert.js SIDE_IN). */
    const val SIDE_IN = 8f
    /** How far a loop runs under its source and over its target before it turns (convert.js LOOP_DROP). */
    const val LOOP_DROP = 16f
    /** Words on a line: 20 high, 8 apart (convert.js WORDS_H, WORDS_GAP). */
    const val WORDS_H = 20f
    const val WORDS_GAP = 8f
    /** An error's card in the editor: 8 right of its step, 148 wide (nodes.jsx IssueMark). */
    const val ISSUE_GAP = 8f
    const val ISSUE_W = 148f

    /** Width and height of a node (the build spec's 3.3.3). */
    fun of(n: FactoryNode): Pair<Float, Float> = when {
        FactoryEdit.isDirectorNode(n) -> 200f to 56f
        FactoryEdit.isManagerNode(n) -> 200f to 52f
        n.type == "employee" || n.type == "ask" || n.type == "end" -> 184f to 44f
        else -> 160f to 32f
    }

    /** The room words on a line take (convert.js wordsWidth): 11 px type, 6 px each side. */
    fun wordsWidth(s: String): Float = (ceil(s.length * 6.2) + 14).toFloat()
}

/** The words of who holds a step in a Dry run, by its token's status (convert.js HOLD_WORDS). */
internal val HOLD_WORDS = mapOf("work" to "Working", "answer" to "Deciding", "ask" to "Waiting on you", "join" to "Waiting", "wait" to "Waiting", "delegated" to "On a job", "idle" to "Waiting for its branches")

/** Who holds a step, in words (convert.js holdWords): the first holder not waiting for its branches, "×N" when N hold it that way (F262); "" when nobody does. */
internal fun holdWords(statuses: List<String>): String {
    val list = statuses.filter { it in HOLD_WORDS }
    if (list.isEmpty()) return ""
    val t = list.firstOrNull { it != "idle" } ?: list.first()
    val words = HOLD_WORDS.getValue(t)
    val n = list.count { HOLD_WORDS[it] == words }
    return words + if (n > 1) " ×$n" else ""
}

/** What a closed department's box warns of: the message and whether it is an error (convert.js issuesBy, nodes.jsx DeptNode). */
internal data class NodeIssue(val message: String, val error: Boolean)

/**
 * Each step's issue as a closed department's box shows it: its first warning, else its first error (the validation's,
 * by the step's id and the ids it names).
 */
internal fun nodeIssues(v: FactoryValidation?): Map<String, NodeIssue> {
    if (v == null) return emptyMap()
    val out = LinkedHashMap<String, NodeIssue>()
    fun add(list: List<FactoryIssue>, error: Boolean) {
        for (i in list) for (id in listOfNotNull(i.nodeId?.ifEmpty { null }) + i.nodeIds) {
            val had = out[id]
            if (had == null || (had.error && !error)) out[id] = NodeIssue(i.message, error)
        }
    }
    add(v.errors, true); add(v.warnings, false)
    return out
}

/** Each step's first error, which the editor shows in a card beside it (convert.js issuesBy, nodes.jsx IssueMark). */
internal fun nodeErrors(v: FactoryValidation?): Map<String, String> {
    val out = LinkedHashMap<String, String>()
    for (i in v?.errors.orEmpty()) for (id in listOfNotNull(i.nodeId?.ifEmpty { null }) + i.nodeIds) out.putIfAbsent(id, i.message)
    return out
}

/**
 * The canvas's geometry for [f] with the departments in [closed] closed, and
 * a node being dragged ([drag]: its id and how far, in dp). [size] is each
 * node's box as drawn. [nodeIssues]: the validation's issues by step (a closed
 * box with one is 22 taller, its warning line). [errors]: the editor's error cards ([nodeErrors]), which every
 * connection's words keep clear of. Who holds a step in a Dry run
 * is said in the step itself (F247), so it changes nothing here.
 */
internal class GraphModel(
    val f: Factory,
    private val closed: Set<String> = emptySet(),
    private val drag: Pair<String, Offset>? = null,
    private val size: (FactoryNode) -> Pair<Float, Float> = GraphSize::of,
    private val nodeIssues: Map<String, NodeIssue> = emptyMap(),
    private val errors: Map<String, String> = emptyMap(),
    /** While a step is dragged: the lines as they stood ([lines]), so none is searched for on the way (the web's draft). */
    private val draft: Map<String, List<P>>? = null,
) {
    val deps: Map<String, FactoryEdit.Department> = FactoryEdit.departments(f)
    val byId: Map<String, FactoryNode> = f.nodes.associateBy { it.id }
    private val tree = FactoryEdit.walkTree(f)
    /** Branches or departments: the Director's frame is drawn round the whole factory. */
    val branched: Boolean = tree.uses && tree.director.isNotEmpty()

    private fun isClosed(id: String) = id in closed && id in deps

    /** The branch a step works in: its manager's node and the branch's id (the server's branchTree). */
    fun branchAt(id: String): Pair<String, String>? = tree.nodeBranch[id]

    /** A node inside a closed department is drawn as that department (the outermost closed one). */
    private val repOf: Map<String, String> = f.nodes.associate { n ->
        n.id to (deps.values.filter { isClosed(it.id) && n.id in it.members }.minByOrNull { it.depth }?.id ?: n.id)
    }
    private fun hidden(id: String) = repOf[id] != id
    private fun shownClosed(id: String) = isClosed(id) && repOf[id] == id

    /** The node, or the closed frame that stands for it. */
    fun rep(id: String) = repOf[id] ?: id

    /** What is hidden in a closed department: each such node to the closed one standing for it (a closed manager to itself). */
    val hiddenBy: Map<String, String> = buildMap { for (n in f.nodes) if (hidden(n.id) || shownClosed(n.id)) put(n.id, repOf.getValue(n.id)) }

    /** Closed departments shown (not inside another closed one). */
    val closedShown: List<String> = f.nodes.map { it.id }.filter { shownClosed(it) }

    // ─── Boxes, in doubles as the web's ───

    private class B(val x0: Double, val y0: Double, val x1: Double, val y1: Double, val id: String = "", val frame: Boolean = false)
    private class Box(var x: Double, var y: Double, var w: Double, var h: Double, val closed: Boolean) {
        val r get() = x + w
        val b get() = y + h
        fun rect() = B(x, y, x + w, y + h)
    }
    private class Vis(val e: FactoryEdge, val s: String, val t: String)
    private class Role(val role: String, val label: String)
    private class Run(val down: Double, val up: Double)
    private class Words(val x: Double, val y: Double, val x0: Double, val x1: Double)

    private fun posX(id: String): Double? = byId[id]?.let { it.position.x + (drag?.takeIf { d -> d.first == id }?.second?.x ?: 0f) }
    private fun posY(id: String): Double? = byId[id]?.let { it.position.y + (drag?.takeIf { d -> d.first == id }?.second?.y ?: 0f) }
    private fun sizeOf(id: String): Pair<Double, Double> = byId[id]?.let { size(it) }?.let { it.first.toDouble() to it.second.toDouble() } ?: (200.0 to 56.0)
    /** A closed department's box: 22 taller when its manager's step has an issue (its warning line). */
    private fun closedH(id: String): Double = (if (nodeIssues[id] != null) GraphSize.CLOSED_WARN_H else GraphSize.CLOSED_H).toDouble()
    private fun zOf(id: String): Pair<Double, Double> = if (shownClosed(id)) GraphSize.CLOSED_W.toDouble() to closedH(id) else sizeOf(id)

    /** The departments [id] is in, innermost first. */
    private fun chainOf(id: String): List<String> {
        val out = mutableListOf<String>()
        var h = FactoryEdit.homeOf(deps, id)
        while (h.isNotEmpty() && h !in out) { out.add(h); h = deps[h]?.parent.orEmpty() }
        return out
    }
    private fun commonHome(a: String, b: String): String { val cb = chainOf(b).toSet(); return chainOf(a).firstOrNull { it in cb }.orEmpty() }
    private fun holds(fid: String, id: String) = deps[fid]?.let { fid == id || id in it.members } == true

    /** What a connection is, for its colour and its words (convert.js edgeRole). */
    private fun roleOf(e: FactoryEdge): Role {
        val s = byId[e.source]; val t = byId[e.target]
        if (e.kind == "note") return Role("note", e.noteLabel.ifEmpty { "note" })
        val bits = when {
            e.requireNote -> listOf(e.noteLabel.ifEmpty { "note" } + " required")
            e.noteLabel.isNotEmpty() -> listOf(e.noteLabel)
            else -> emptyList()
        }
        if (e.sourceHandle == "finish") return Role("finish", (listOf("Finish") + bits).joinToString(", "))
        val br = FactoryEdit.branchesOf(s).firstOrNull { it.id == e.sourceHandle }
        if (br != null) return Role("branch", (listOf(br.name.ifEmpty { "Branch" }) + bits).joinToString(", "))
        val raw = if (s != null) FactoryEdit.handleLabel(s, e.sourceHandle) else ""
        val hl = if (raw in LOWER) raw.lowercase() else raw
        val max = if (e.maxRounds > 0) listOf("max ${e.maxRounds}") else emptyList()
        val at = tree.nodeBranch[e.source]
        if (t != null && t.type == "manager" && at != null && at.first == t.id) {
            val b = FactoryEdit.branchesOf(t).firstOrNull { it.id == at.second }
            val name = b?.let { it.name.ifEmpty { it.id } }.orEmpty()
            val who = if (!t.employeeId.isNullOrEmpty()) FactoryEdit.shownName(f.roster.firstOrNull { it.id == t.employeeId }).ifEmpty { FactoryEdit.shownLabel(t) }.ifEmpty { "its manager" } else "the Director"
            val words = when { hl.isNotEmpty() -> "$hl: back to $who"; name.isNotEmpty() -> "$name back"; else -> "" }
            return Role("return", (listOf(words) + max + bits).filter { it.isNotEmpty() }.joinToString(", "))
        }
        return Role("flow", (listOf(hl) + max + bits).filter { it.isNotEmpty() }.joinToString(", "))
    }

    /** Where everything is drawn: every visible node, and each closed frame by its manager's id. */
    val rects: Map<String, GRect>
    val frames: List<FrameDraw>
    val director: FrameDraw?
    val routes: List<EdgeRoute>

    /** Each line's points by its connection's id, as found: a drawing made while a step is dragged starts from them. */
    val lines: Map<String, List<P>>

    /** A point of a route, in the factory's units. */
    internal data class P(val x: Double, val y: Double)

    /** The web's numbers for one connection (convert.js toFlow's edge data: laneX, laneDown, laneUp, labelX, wordsX, route). */
    internal data class EdgeGeo(
        val laneX: Double? = null, val laneDown: Double? = null, val laneUp: Double? = null,
        val labelX: Double? = null, val labelY: Double? = null, val wordsX: Double? = null, val wordsY: Double? = null, val route: List<P>? = null,
    )
    /** Each drawn connection's [EdgeGeo], by its id. */
    internal val geo: Map<String, EdgeGeo>

    init {
        // The connections as drawn: ends moved onto a closed department, the ones inside it gone.
        val visible = mutableListOf<Vis>()
        val roles = HashMap<String, Role>()
        for (e in f.edges) {
            val s = repOf[e.source] ?: continue
            val t = repOf[e.target] ?: continue
            val note = e.kind == "note"
            if (s == t && e.source != e.target && (hidden(e.source) || hidden(e.target) || shownClosed(s))) continue
            // Only notes and a department's own Finish leave a closed department.
            if (s != e.source && !note) continue
            if (shownClosed(s) && s == e.source && !note && e.sourceHandle != "finish") continue
            roles[e.id] = roleOf(e)
            visible.add(Vis(e, s, t))
        }

        // ─── Where everything is drawn (convert.js toFlow; F23, F38, F217, F220) ───
        // A closed department is a step for every line and every word: its small box stands at its manager's place (16
        // left of it and 60 over it), lines come in at its top and its Finish leaves its right side.
        fun at(id: String): P? {
            val x = posX(id) ?: return null; val y = posY(id) ?: return null
            return if (shownClosed(id)) P(x - PAD, y - PAD - HEAD) else P(x, y)
        }
        fun rectOf(id: String): B { val p = at(id)!!; val z = zOf(id); return B(p.x, p.y, p.x + z.first, p.y + z.second, id) }
        // The handles as drawn: the bottom outputs at (i + 1) / (n + 1) of the width, the Finish at the middle of the right
        // side, the input at the top's middle, each HANDLE_OFF outside the edge (React Flow's handle point).
        fun outX(id: String, handle: String): Double {
            val p = at(id)!!; val z = zOf(id); val n = byId[id]
            val outs = (if (n != null && !shownClosed(id)) FactoryEdit.outputsOf(n) else emptyList()).filter { it != "finish" }
            val i = outs.indexOf(handle)
            return p.x + z.first * (if (i >= 0) (i + 1).toDouble() / (outs.size + 1) else 0.5)
        }
        fun outPt(id: String, handle: String): Pt {
            val p = at(id)!!; val z = zOf(id)
            return if (handle == "finish") Pt(p.x + z.first + HANDLE_OFF, p.y + z.second / 2, Side.Right) else Pt(outX(id, handle), p.y + z.second + HANDLE_OFF, Side.Bottom)
        }
        fun inPt(id: String): Pt { val p = at(id)!!; val z = zOf(id); return Pt(p.x + z.first / 2, p.y - HANDLE_OFF, Side.Top) }
        val drawn = visible.filter { it.e.kind != "note" && at(it.s) != null && at(it.t) != null }
        val ends = drawn.associateBy { it.e.id }
        // Every step and every closed box as it stands.
        val stepRects = f.nodes.filter { !hidden(it.id) && at(it.id) != null }.map { rectOf(it.id) }

        // Loops (connections back up the flow) run in lanes past the right edge of the department both ends are in, else
        // past the right edge of the whole flow.
        val backs = drawn.filter { it.e.kind == "flow" && it.e.sourceHandle != "finish" && at(it.t)!!.y < at(it.s)!!.y - 20 }.sortedBy { at(it.s)!!.y }
        val lanesIn = LinkedHashMap<String, MutableList<Vis>>()
        for (v in backs) lanesIn.getOrPut(commonHome(v.s, v.t)) { mutableListOf() }.add(v)
        class Ends(val sx: Double, val sy: Double, val tx: Double, val ty: Double, val down: Double, val up: Double)
        fun loopEnds(e: FactoryEdge): Ends? {
            val v = ends[e.id] ?: return null
            val a = outPt(v.s, e.sourceHandle); val b = inPt(v.t)
            return Ends(a.x, a.y, b.x, b.y, a.y + LOOP_DROP, b.y - LOOP_DROP)
        }
        // A loop's runs to and from its lane go round what lies between (F23), each held to the lines' rules (runOk, 8
        // kept from steps): through nothing in obs, 8 from the border and off the head of every frame in frs (those that
        // hold one of its ends). The nearest height that is allowed, from 16 under its source (and over its target) on.
        val laneRuns = LinkedHashMap<String, Run>()
        fun runAround(e: FactoryEdge, x: Double, obs: List<B>, frs: List<RF>): Run? {
            val g = loopEnds(e) ?: return null
            val v = ends.getValue(e.id)
            val l = Line(obs, frs, v.s, v.t)
            fun okDown(y: Double) = runOk(P(g.sx, g.sy), P(g.sx, y), l, true, false, SIDE_IN, false) && runOk(P(g.sx, y), P(x, y), l, false, false, SIDE_IN, false)
            fun okUp(y: Double) = runOk(P(x, y), P(g.tx, y), l, false, false, SIDE_IN, false) && runOk(P(g.tx, y), P(g.tx, g.ty), l, false, true, SIDE_IN, false)
            val below = mutableListOf(g.down); val above = mutableListOf(g.up)
            for (o in obs) { below.add(o.y1 + LOOP_DROP); above.add(o.y0 - LOOP_DROP) }
            for (fr in frs) {
                below.add(fr.y0 + 12); below.add(fr.y1 + 12); above.add(fr.y0 - 12); above.add(fr.y1 - 12)
                for (r in fr.heads) { below.add(r.y1 + 8); above.add(r.y0 - 8) }
            }
            val down = below.distinct().filter { it >= g.down }.sorted().firstOrNull { okDown(it) } ?: g.down
            val up = above.distinct().filter { it <= g.up }.sortedDescending().firstOrNull { okUp(it) } ?: g.up
            return Run(down, up).also { laneRuns[e.id] = it }
        }
        val boxes = LinkedHashMap<String, Box>()
        // The frames that hold one end of a line but not the other, with their heads, for runOk.
        val headWords = HashMap<String, Pair<String, String>>()
        fun wordsOfHead(id: String) = headWords.getOrPut(id) { FactoryEdit.frameName(f, id) to (deps[id]?.let { FactoryEdit.frameLine(f, it) }.orEmpty()) }
        fun oneEnd(v: Vis): List<RF> {
            val out = mutableListOf<RF>()
            for ((id, b) in boxes) {
                if (b.closed || holds(id, v.s) == holds(id, v.t)) continue
                val (title, sub) = wordsOfHead(id)
                out.add(RF(id, b.x, b.y, b.r, b.b, headRects(b.x, b.y, b.w, title, sub), { n -> holds(id, n) }))
            }
            return out
        }
        // What a loop of a department goes round: its steps, the closed boxes and the frames inside it, but its own two ends
        // and the frames that hold them.
        fun obstaclesIn(members: Set<String>, v: Vis): List<B> {
            val out = mutableListOf<B>()
            for (id in members) {
                if (id == v.s || id == v.t || hidden(id) || posX(id) == null) continue
                val b = boxes[id]
                if (b != null) { if (!holds(id, v.s) && !holds(id, v.t)) out.add(b.rect()); continue }
                out.add(rectOf(id))
            }
            return out
        }
        // Frames, innermost first: each round its members, the frames inside it and its own lanes. A closed one is its small box.
        val lane = LinkedHashMap<String, Double>(); val laneIdx = HashMap<String, Int>()
        for (d in deps.values.sortedByDescending { it.depth }) {
            if (hidden(d.id) || posX(d.id) == null) continue
            if (shownClosed(d.id)) { val p = at(d.id)!!; boxes[d.id] = Box(p.x, p.y, GraphSize.CLOSED_W.toDouble(), closedH(d.id), closed = true); continue }
            var x0 = Double.POSITIVE_INFINITY; var y0 = Double.POSITIVE_INFINITY; var x1 = Double.NEGATIVE_INFINITY; var y1 = Double.NEGATIVE_INFINITY
            for (id in listOf(d.id) + d.own) {
                if (posX(id) == null || hidden(id)) continue
                val inner = boxes[id]
                val r = if (inner != null && id != d.id) inner.rect() else rectOf(id)
                x0 = min(x0, r.x0); y0 = min(y0, r.y0); x1 = max(x1, r.x1); y1 = max(y1, r.y1)
            }
            if (x0 == Double.POSITIVE_INFINITY) continue
            var bx = x0 - PAD; var by = y0 - PAD - HEAD
            // Its lanes: the first 24 past its members, one every LANE; a lane never nearer its ends than the line can turn.
            var right = x1 + PAD; var bottom = y1 + PAD
            lanesIn[d.id].orEmpty().forEachIndexed { i, v ->
                val g = loopEnds(v.e)
                val x = max(x1 + 24 + i * LANE, if (g != null) max(g.sx, g.tx) + 32 else Double.NEGATIVE_INFINITY)
                lane[v.e.id] = x; laneIdx[v.e.id] = i
                right = max(right, x + LANE + PAD)
                val run = runAround(v.e, x, obstaclesIn(d.members, v), oneEnd(v))
                if (run != null) bottom = max(bottom, run.down + PAD)
                // Its whole line inside, 8 from the border and under the head (so a frame is as tall now as it will be).
                if (g != null && run != null) for (p in loopPoints(g.sx, g.sy, g.tx, g.ty, x, run.down, run.up)) {
                    by = min(by, p.y - SIDE_IN - HEAD); bx = min(bx, p.x - SIDE_IN); right = max(right, p.x + SIDE_IN); bottom = max(bottom, p.y + SIDE_IN)
                }
            }
            boxes[d.id] = Box(bx, by, right - bx, bottom - by, closed = false)
        }
        var right = Double.NEGATIVE_INFINITY
        for (r in stepRects) right = max(right, r.x1)
        for (b in boxes.values) right = max(right, b.r)
        if (right == Double.NEGATIVE_INFINITY) right = 0.0
        for ((home, list) in lanesIn) {
            if (home.isNotEmpty() && boxes[home]?.closed == false) continue
            list.forEachIndexed { i, v ->
                val g = loopEnds(v.e)
                val x = max(right + 32 + i * LANE, if (g != null) max(g.sx, g.tx) + 32 else Double.NEGATIVE_INFINITY)
                lane[v.e.id] = x; laneIdx[v.e.id] = i
                val top = mutableListOf<B>()
                for (r in stepRects) if (r.id != v.s && r.id != v.t && r.id !in boxes) top.add(r)
                for ((id, b) in boxes) if (!holds(id, v.s) && !holds(id, v.t)) top.add(b.rect())
                runAround(v.e, x, top, oneEnd(v))
            }
        }

        // A department's frame holds its own lines too (both ends inside it), 8 inside and under its head: grown for them,
        // and every frame round it grown with it.
        val route = LinkedHashMap<String, List<P>>()
        val smoothIds = HashSet<String>()
        // The Director's own Finish runs over the others that come into the Director, not along them (F254; the web's offOf).
        fun offOf(v: Vis) = if (v.e.sourceHandle == "finish" && v.s == tree.director) FINISH_OFF else 16.0
        fun grow() {
            for (d in deps.values.sortedByDescending { it.depth }) {
                val b = boxes[d.id] ?: continue
                if (b.closed) continue
                var x0 = b.x; var y0 = b.y; var x1 = b.r; var y1 = b.b
                for (v in drawn) {
                    if (commonHome(v.s, v.t) != d.id) continue
                    val pts = route[v.e.id] ?: continue
                    for (p in pts) { x0 = min(x0, p.x - SIDE_IN); x1 = max(x1, p.x + SIDE_IN); y0 = min(y0, p.y - SIDE_IN - HEAD); y1 = max(y1, p.y + SIDE_IN) }
                }
                for (id in d.own) { val c = boxes[id]; if (c != null && id != d.id) { x0 = min(x0, c.x - PAD); y0 = min(y0, c.y - PAD - HEAD); x1 = max(x1, c.r + PAD); y1 = max(y1, c.b + PAD) } }
                b.x = x0; b.y = y0; b.w = x1 - x0; b.h = y1 - y0
            }
        }
        // The loops first, in their lanes, and the frames grown round them.
        for (v in drawn) {
            val x = lane[v.e.id] ?: continue
            val a = outPt(v.s, v.e.sourceHandle); val b = inPt(v.t); val r = laneRuns[v.e.id]
            route[v.e.id] = loopPoints(a.x, a.y, b.x, b.y, x, r?.down, r?.up)
        }
        grow()
        // The heads of the frames as they stand now: a frame's title and sub line end before the line into its manager
        // comes down (headW, the most they take; F38), and its fold toggle.
        val heads = HashMap<String, Pair<Double, List<B>>>()
        fun headOf(id: String, x: Double, y: Double, w: Double, title: String, sub: String, isDirector: Boolean) {
            val entry = if (byId[id] != null && at(id) != null) inPt(id).x else Double.POSITIVE_INFINITY
            val room = entry - (x + 16) - 12
            val hw = headWidth(w, title, sub, isDirector, if (entry > x + 16 && room >= 60) room else Double.POSITIVE_INFINITY)
            heads[id] = hw to headRects(x, y, w, title, sub, isDirector, hw)
        }
        for (d in deps.values) {
            val b = boxes[d.id] ?: continue
            if (b.closed) continue
            val (title, sub) = wordsOfHead(d.id)
            headOf(d.id, b.x, b.y, b.w, title, sub, false)
        }
        // The Director's frame as it will stand round every step, closed box and loop (its words may widen it later).
        fun dirBox(): DoubleArray? {
            var x0 = Double.POSITIVE_INFINITY; var y0 = Double.POSITIVE_INFINITY; var x1 = Double.NEGATIVE_INFINITY; var y1 = Double.NEGATIVE_INFINITY
            for (r in stepRects) { x0 = min(x0, r.x0); y0 = min(y0, r.y0); x1 = max(x1, r.x1); y1 = max(y1, r.y1) }
            for (b in boxes.values) { x0 = min(x0, b.x); y0 = min(y0, b.y); x1 = max(x1, b.r); y1 = max(y1, b.b) }
            if (x0 == Double.POSITIVE_INFINITY) return null
            for (pts in route.values) for (p in pts) { x0 = min(x0, p.x - SIDE_IN + PAD); x1 = max(x1, p.x + SIDE_IN - PAD); y0 = min(y0, p.y - SIDE_IN + PAD); y1 = max(y1, p.y + SIDE_IN - PAD) }
            return doubleArrayOf(x0, y0, x1, y1)
        }
        if (branched) dirBox()?.let { r -> headOf(tree.director, r[0] - PAD, r[1] - PAD - HEAD, r[2] - r[0] + PAD * 2, directorTitle(f.name), DIRECTOR_SUB, true) }
        // Every other line (F220, F38): React Flow's smooth step when every run of it is allowed (runOk: through no step but
        // its own ends on its first and last runs, 8 from every frame's border, off every frame's head, out of every frame
        // that holds neither end, inside every frame that holds both); else the shortest line with the fewest turns that
        // is (orthoRoute); else one that may leave the frame of its ends, which then grows round it.
        run {
            val frs = mutableListOf<RF>()
            for ((id, b) in boxes) if (!b.closed) frs.add(RF(id, b.x, b.y, b.r, b.b, heads[id]?.second.orEmpty(), { n -> holds(id, n) }))
            if (branched) dirBox()?.let { r -> frs.add(RF(tree.director, r[0] - PAD, r[1] - PAD - HEAD, r[2] + PAD, r[3] + PAD, heads[tree.director]?.second.orEmpty(), { true })) }
            for (v in drawn) {
                val e = v.e
                if (e.id in lane) continue
                val a = outPt(v.s, e.sourceHandle); val b = inPt(v.t)
                val l = Line(stepRects, frs, v.s, v.t)
                val smooth = smoothStep(a, b, offOf(v)).first
                val kept = draft?.get(e.id)
                val pts = when {
                    // A line whose ends have not moved stays as it was, the others are drawn plainly, until the step is let go.
                    draft != null -> kept?.takeIf { it.first().x == a.x && it.first().y == a.y && it.last().x == b.x && it.last().y == b.y } ?: smooth
                    routeOk(smooth, l, KEEP) -> smooth
                    else -> orthoRoute(a, b, l) ?: orthoRoute(a, b, l, false) ?: smooth
                }
                if (pts === smooth) smoothIds.add(e.id)
                route[e.id] = pts
            }
        }
        grow()

        // The words on side lines (placeSideWords): a lane's stay inside its own department's frame.
        val laneFrame = HashMap<String, Box>()
        for ((home, list) in lanesIn) { val b = boxes[home]; if (b != null && !b.closed) for (v in list) laneFrame[v.e.id] = b }
        val taken = mutableListOf<B>()
        for (r in stepRects) taken.add(B(r.x0 - 4, r.y0 - 4, r.x1 + 4, r.y1 + 4))
        // An error's card stands right of its step, over the lines: words keep clear of it as of a step.
        for (r in stepRects) if (!shownClosed(r.id)) errors[r.id]?.let { m ->
            taken.add(B(r.x1 + GraphSize.ISSUE_GAP - 4, r.y0 - 4, r.x1 + GraphSize.ISSUE_GAP + GraphSize.ISSUE_W + 4, r.y0 + 14 + 16 * ceil(m.length / 17.0) + 4))
        }
        val open = boxes.values.filter { !it.closed }
        fun across(r: B) = open.any { b -> r.x0 < b.r && r.x1 > b.x && r.y0 < b.b && r.y1 > b.y && !(r.x0 >= b.x + 4 && r.x1 <= b.r - 4 && r.y0 >= b.y + HEAD && r.y1 <= b.b - 4) }
        fun free(r: B) = !across(r) && taken.none { o -> r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0 }
        val half = WORDS_H / 2 + WORDS_GAP / 2
        val labelAt = LinkedHashMap<String, Words>()
        run {
            fun span(v: Vis): Double {
                val ps = at(v.s)!!; val pt = at(v.t)!!
                val r = laneRuns[v.e.id]; val zs = zOf(v.s)
                return if (r != null) r.down - r.up else ps.y + zs.second - pt.y + 2 * LOOP_DROP
            }
            val list = drawn.filter { it.e.id in lane && roles[it.e.id]?.label?.isNotEmpty() == true }.map { it to span(it) }
                .sortedWith { a, b -> a.second.compareTo(b.second).takeIf { it != 0 } ?: lane.getValue(a.first.e.id).compareTo(lane.getValue(b.first.e.id)).takeIf { it != 0 } ?: collate(a.first.e.id, b.first.e.id) }
            for ((v, _) in list) {
                val e = v.e
                val x = lane.getValue(e.id); val words = roles.getValue(e.id).label
                val ps = at(v.s)!!; val pt = at(v.t)!!
                val zs = zOf(v.s)
                val r = laneRuns[e.id]
                val bottom = r?.down ?: (ps.y + zs.second + LOOP_DROP); val top = r?.up ?: (pt.y - LOOP_DROP)
                val want = top + (bottom - top) * (0.25 + 0.17 * ((laneIdx[e.id] ?: 0) % 4))
                val w = GraphSize.wordsWidth(words).toDouble()
                val lo = min(top, bottom) + WORDS_H / 2; val hi = max(top, bottom) - WORDS_H / 2
                val ys = mutableListOf(want)
                var dd = 4.0
                while (dd <= max(0.0, hi - lo) + 4) { if (want - dd >= lo) ys.add(want - dd); if (want + dd <= hi) ys.add(want + dd); dd += 4 }
                val fr = laneFrame[e.id]
                val inL = fr?.let { it.x + SIDE_IN } ?: Double.NEGATIVE_INFINITY
                val inR = fr?.let { it.r - SIDE_IN } ?: Double.POSITIVE_INFINITY
                val spots = (listOf(x - w / 2 to x + w / 2, x + 6 to x + 6 + w, x - 6 - w to x - 6) + (if (fr != null) listOf(inR - w to inR) else emptyList()))
                    .filter { (a, b) -> a >= inL && b <= inR }
                var pick: Words? = null
                loop@ for ((ax0, ax1) in spots) {
                    for (y in ys) {
                        if (y < lo - 0.5 || y > hi + 0.5) continue
                        if (free(B(ax0 - WORDS_GAP / 2, y - half, ax1 + WORDS_GAP / 2, y + half))) { pick = Words((ax0 + ax1) / 2, y, ax0, ax1); break@loop }
                    }
                }
                val p = pick ?: run { val ax0 = max(inL, min(x - w / 2, inR - w)); Words(ax0 + w / 2, want, ax0, ax0 + w) }
                taken.add(B(p.x0 - WORDS_GAP / 2, p.y - half, p.x1 + WORDS_GAP / 2, p.y + half))
                labelAt[e.id] = Words(jsRound(p.x), jsRound(p.y), jsRound(p.x0), jsRound(p.x1))
            }
        }

        // The words of every other line, on the line as drawn: where React Flow puts them (the middle of its route) or the
        // nearest free place along the same line; a branch's just over the frame it comes into; else beside the line.
        val entryWords = LinkedHashMap<String, P>()
        val noteWords = HashMap<String, P>()
        val runs = route.flatMap { (id, p) -> (1 until p.size).map { i -> B(min(p[i].x, p[i - 1].x), min(p[i].y, p[i - 1].y), max(p[i].x, p[i - 1].x), max(p[i].y, p[i - 1].y), id) } }
        val plainList = drawn.filter { it.e.id !in lane && it.e.id !in labelAt }
            .sortedWith { p, q -> (if (roles[q.e.id]?.role == "branch") 1 else 0).compareTo(if (roles[p.e.id]?.role == "branch") 1 else 0).takeIf { it != 0 } ?: collate(p.e.id, q.e.id) }
        fun clearOf(id: String, o: B) = runs.none { q -> q.id != id && q.x0 < o.x1 && q.x1 > o.x0 && q.y0 < o.y1 && q.y1 > o.y0 }
        for (v in plainList) {
            val r = roles[v.e.id] ?: continue
            val pts = route[v.e.id] ?: continue
            if (r.label.isEmpty()) continue
            val w = GraphSize.wordsWidth(r.label).toDouble()
            fun rect(x: Double, y: Double) = B(x - w / 2 - WORDS_GAP / 2, y - half, x + w / 2 + WORDS_GAP / 2, y + half)
            val a = outPt(v.s, v.e.sourceHandle); val b = boxes[v.t]; val inT = inPt(v.t)
            val spots = mutableListOf<P>()
            if (r.role == "branch" && b != null && !b.closed) { var y = b.y - WORDS_H / 2 - 4; repeat(12) { spots.add(P(inT.x, y)); y -= 4 } }
            val entry = spots.toList()
            // A routed branch's: on its last run across, by the step it goes to, never on the way it shares with others.
            // Along the line, from React Flow's middle outwards, 4 a step; then beside each upright and over each run.
            val mid = if (v.e.id in smoothIds) smoothStep(a, inT, offOf(v)).second else (if (r.role == "branch") lastAcross(pts) else null) ?: middleOf(pts)
            val fromMid = alongLine(pts, mid)
            // A routed branch's: every place by its own stretch (40 up or down of it) before any on the shared way.
            val own = r.role == "branch" && v.e.id !in smoothIds
            for (g in if (own) fromMid.partition { abs(it.y - mid.y) <= 40 }.toList() else listOf(fromMid)) {
                for (o in g) if (o.y > a.y + half && o.y < inT.y - half) spots.add(P(o.x, o.y))
                for (o in g) if (o.up && o.y > a.y + half && o.y < inT.y - half) { spots.add(P(o.x + w / 2 + 6, o.y)); spots.add(P(o.x - w / 2 - 6, o.y)) }
                for (o in g) if (!o.up) { spots.add(P(o.x, o.y - half - 2)); spots.add(P(o.x, o.y + half + 2)) }
            }
            // Clear of every other line where it may stand (F261); a Finish's first on its own upright, off its corners; a
            // branch's only over the frame it goes into or on its own last run across, else as it was: it stays by its step.
            val best = when (r.role) {
                "finish" -> fromMid.filter { it.up && it.toEnd >= half }.map { P(it.x, it.y) } + spots
                "branch" -> entry + fromMid.filter { !it.up && abs(it.y - mid.y) < 1 }.map { P(it.x, it.y) }
                else -> spots
            }
            val at = best.firstOrNull { val o = rect(it.x, it.y); clearOf(v.e.id, o) && free(o) } ?: spots.firstOrNull { free(rect(it.x, it.y)) } ?: mid
            taken.add(rect(at.x, at.y))
            entryWords[v.e.id] = P(jsRound(at.x), jsRound(at.y))
        }

        // A note's words on its own dashed line, a smooth step from the left of its source (72% down) to the left of its
        // target (30%): in its middle, else the nearest free place along it, else beside it.
        val noteLines = HashMap<String, List<P>>()
        for (v in visible) {
            if (v.e.kind != "note" || at(v.s) == null || at(v.t) == null) continue
            fun left(id: String, down: Double): Pt { val p = at(id)!!; return Pt(p.x - HANDLE_OFF, p.y + zOf(id).second * (if (shownClosed(id)) 0.5 else down), Side.Left) }
            val (pts, mid) = smoothStep(left(v.s, 0.72), left(v.t, 0.3), NOTE_OFF)
            noteLines[v.e.id] = pts
            val words = roles.getValue(v.e.id).label
            if (words.isEmpty()) continue
            val w = GraphSize.wordsWidth(words).toDouble()
            fun rect(p: P) = B(p.x - w / 2 - WORDS_GAP / 2, p.y - half, p.x + w / 2 + WORDS_GAP / 2, p.y + half)
            val on = alongLine(pts, mid)
            val spots = listOf(mid) + on.map { P(it.x, it.y) } + on.filter { it.up }.flatMap { listOf(P(it.x - w / 2 - 6, it.y), P(it.x + w / 2 + 6, it.y)) }
            val at = spots.firstOrNull { val o = rect(it); clearOf(v.e.id, o) && free(o) } ?: spots.firstOrNull { free(rect(it)) } ?: spots.first()
            taken.add(rect(at))
            noteWords[v.e.id] = P(jsRound(at.x), jsRound(at.y))
        }

        geo = visible.associate { v ->
            val id = v.e.id
            id to EdgeGeo(lane[id], laneRuns[id]?.down?.takeIf { id in lane }, laneRuns[id]?.up?.takeIf { id in lane },
                labelAt[id]?.x, labelAt[id]?.y, (entryWords[id] ?: noteWords[id])?.x, (entryWords[id] ?: noteWords[id])?.y, route[id])
        }

        // What is drawn: the nodes, the frames, the Director's frame round everything.
        val rs = LinkedHashMap<String, GRect>()
        for (n in f.nodes) {
            if (hidden(n.id) || at(n.id) == null) continue
            val r = rectOf(n.id)
            rs[n.id] = GRect(r.x0.toFloat(), r.y0.toFloat(), (r.x1 - r.x0).toFloat(), (r.y1 - r.y0).toFloat())
        }
        rects = rs
        frames = deps.values.sortedBy { it.depth }.mapNotNull { d ->
            val b = boxes[d.id] ?: return@mapNotNull null
            val issue = nodeIssues[d.id]
            FrameDraw(d.id, d.depth, GRect(b.x.toFloat(), b.y.toFloat(), b.w.toFloat(), b.h.toFloat()), closed = b.closed, warning = issue?.message.orEmpty(), bad = issue?.error == true, headW = heads[d.id]?.first?.toFloat())
        }
        director = if (!branched) null else run {
            var x0 = Double.POSITIVE_INFINITY; var y0 = Double.POSITIVE_INFINITY; var x1 = Double.NEGATIVE_INFINITY; var y1 = Double.NEGATIVE_INFINITY
            for (r in stepRects) { x0 = min(x0, r.x0); y0 = min(y0, r.y0); x1 = max(x1, r.x1); y1 = max(y1, r.y1) }
            for (b in boxes.values) { x0 = min(x0, b.x); y0 = min(y0, b.y); x1 = max(x1, b.r); y1 = max(y1, b.b) }
            if (x0 == Double.POSITIVE_INFINITY) return@run null
            // Every line as drawn and every line's words stay inside the frame, 8 from its border at least (F23, F38).
            fun keep(px0: Double, py0: Double, px1: Double, py1: Double) { x0 = min(x0, px0 - SIDE_IN + PAD); x1 = max(x1, px1 + SIDE_IN - PAD); y0 = min(y0, py0 - SIDE_IN + PAD); y1 = max(y1, py1 + SIDE_IN - PAD) }
            for (pts in route.values) for (p in pts) keep(p.x, p.y, p.x, p.y)
            for (r in labelAt.values) keep(r.x0, r.y - WORDS_H / 2, r.x1, r.y + WORDS_H / 2)
            for ((id, r) in entryWords) { val w = GraphSize.wordsWidth(roles.getValue(id).label).toDouble(); keep(r.x - w / 2, r.y - WORDS_H / 2, r.x + w / 2, r.y + WORDS_H / 2) }
            FrameDraw(
                tree.director, -1,
                GRect((x0 - PAD).toFloat(), (y0 - PAD - HEAD).toFloat(), ((x1 - x0) + PAD * 2).toFloat(), ((y1 - y0) + PAD * 2 + HEAD).toFloat()),
                closed = false, director = true, headW = heads[tree.director]?.first?.toFloat(),
            )
        }

        // Each connection's line as drawn, and where its words sit: on a lane they move with the lane as drawn.
        lines = route
        routes = visible.map { v ->
            val e = v.e
            val role = roles.getValue(e.id)
            val kind = when {
                e.kind == "note" -> EdgeKind.Note
                role.role == "finish" -> EdgeKind.Finish
                role.role == "return" -> EdgeKind.Return
                e.id in lane -> EdgeKind.Loop
                else -> EdgeKind.Flow
            }
            val sr = rs[v.s]; val tr = rs[v.t]
            if (sr == null || tr == null) return@map EdgeRoute(e, v.s, v.t, kind, emptyList(), Offset.Zero, role.label)
            val pts: List<P>; val words: P
            val path = route[e.id]
            if (path == null) {
                pts = noteLines.getValue(e.id); words = noteWords[e.id] ?: middleOf(pts)
            } else {
                pts = path
                val la = labelAt[e.id]; val ew = entryWords[e.id]
                val laneX = lane[e.id]
                words = when {
                    la != null -> P(la.x + (if (laneX != null) path[2].x - laneX else 0.0), la.y)
                    ew != null -> ew
                    // No words: the middle of its upright for a loop, else the middle of the line (nodes.jsx middleOf).
                    laneX != null -> P(path[2].x, (path[2].y + path[3].y) / 2)
                    else -> middleOf(path)
                }
            }
            EdgeRoute(e, v.s, v.t, kind, simplify(pts.map { Offset(it.x.toFloat(), it.y.toFloat()) }), Offset(words.x.toFloat(), words.y.toFloat()), role.label)
        }
    }

    /** The frame of a department as drawn now (open or closed). */
    fun frameOf(id: String) = frames.firstOrNull { it.id == id }

    /** All that is drawn: left, top, right, bottom. */
    val extent: GRect by lazy {
        var x0 = Float.MAX_VALUE; var y0 = Float.MAX_VALUE; var x1 = -Float.MAX_VALUE; var y1 = -Float.MAX_VALUE
        fun take(r: GRect) { x0 = min(x0, r.x); y0 = min(y0, r.y); x1 = max(x1, r.r); y1 = max(y1, r.b) }
        rects.values.forEach(::take); frames.forEach { take(it.rect) }; director?.let { take(it.rect) }
        for (r in routes) {
            r.points.forEach { take(GRect(it.x - 4, it.y - 4, 8f, 8f)) }
            val w = max(GraphSize.wordsWidth(r.words), 30f)
            take(GRect(r.label.x - w / 2, r.label.y - 12, w, 24f))
        }
        if (x0 == Float.MAX_VALUE) GRect(0f, 0f, 0f, 0f) else GRect(x0, y0, x1 - x0, y1 - y0)
    }

    /** A place along a line: on an upright or not, and how far from that upright's end. */
    private class Along(val x: Double, val y: Double, val up: Boolean, val toEnd: Double)
    /** Every 4 along a line's points, the nearest to [mid] first (convert.js alongLine). */
    private fun alongLine(pts: List<P>, mid: P): List<Along> {
        val along = mutableListOf<Along>()
        for (i in 1 until pts.size) {
            val p = pts[i - 1]; val q = pts[i]
            val n = max(1, floor(jsHypot(q.x - p.x, q.y - p.y) / 4).toInt())
            for (k in 0..n) along.add(Along(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n, p.x == q.x, (abs(q.y - p.y) * min(k, n - k)) / n))
        }
        return along.sortedBy { jsHypot(it.x - mid.x, it.y - mid.y) }
    }

    private enum class Side(val dx: Int, val dy: Int) { Left(-1, 0), Right(1, 0), Top(0, -1), Bottom(0, 1) }
    /** A handle's point and its side. */
    private class Pt(val x: Double, val y: Double, val side: Side)
    /** A frame for the lines' rules (route.js runOk): its box, its head's rects, and whether it holds a node. */
    private class RF(val id: String, val x0: Double, val y0: Double, val x1: Double, val y1: Double, val heads: List<B>, val holds: (String) -> Boolean)
    /** A line for the rules: what it goes round, the frames, its two ends, and how many of them each frame holds (frameEnds). */
    private class Line(val steps: List<B>, val frames: List<RF>, val src: String, val tgt: String) {
        val ends = IntArray(frames.size) { (if (frames[it].holds(src)) 1 else 0) + (if (frames[it].holds(tgt)) 1 else 0) }
    }
    /** The router's queue entry: cost and estimate, the order it came in (ties go to the first), its state and place. */
    private class Item(val c: Double, val o: Int, val k: Int, val i: Int, val j: Int, val d: Int, val f: Int)

    /**
     * React Flow's smooth step (route.js smoothPoints and smoothLabel; @xyflow/system getPoints), offset [offset]: the
     * points of the line from handle [s] to handle [t], repeats and points in the middle of a straight run left out, and
     * where React Flow puts its words.
     */
    private fun smoothStep(s: Pt, t: Pt, offset: Double): Pair<List<P>, P> {
        val sp = s.side; val tp = t.side
        val sgx = s.x + sp.dx * offset; val sgy = s.y + sp.dy * offset
        val tgx = t.x + tp.dx * offset; val tgy = t.y + tp.dy * offset
        val horizontal = sp == Side.Left || sp == Side.Right
        val onX = horizontal
        val cur = if (horizontal) (if (sgx < tgx) 1 else -1) else (if (sgy < tgy) 1 else -1)
        fun sd(x: Boolean) = if (x) sp.dx else sp.dy
        fun td(x: Boolean) = if (x) tp.dx else tp.dy
        var points: List<P>
        val cx: Double; val cy: Double
        var sOffX = 0.0; var sOffY = 0.0; var tOffX = 0.0; var tOffY = 0.0
        if (sd(onX) * td(onX) == -1) {
            cx = (sgx + tgx) / 2; cy = (sgy + tgy) / 2
            val vsplit = listOf(P(cx, sgy), P(cx, tgy)); val hsplit = listOf(P(sgx, cy), P(tgx, cy))
            points = if (sd(onX) == cur) (if (onX) vsplit else hsplit) else (if (onX) hsplit else vsplit)
        } else {
            val st = listOf(P(sgx, tgy)); val ts = listOf(P(tgx, sgy))
            points = if (onX) (if (sp.dx == cur) ts else st) else (if (sp.dy == cur) st else ts)
            if (sp == tp) {
                val diff = abs(if (onX) s.x - t.x else s.y - t.y)
                if (diff <= offset) {
                    val gap = min(offset - 1, offset - diff)
                    if (sd(onX) == cur) {
                        val v = (if ((if (onX) sgx else sgy) > (if (onX) s.x else s.y)) -1 else 1) * gap
                        if (onX) sOffX = v else sOffY = v
                    } else {
                        val v = (if ((if (onX) tgx else tgy) > (if (onX) t.x else t.y)) -1 else 1) * gap
                        if (onX) tOffX = v else tOffY = v
                    }
                }
            } else {
                val same = sd(onX) == td(!onX)
                val sO = if (onX) sgy else sgx; val tO = if (onX) tgy else tgx
                val gt = sO > tO; val lt = sO < tO
                val flip = (sd(onX) == 1 && ((!same && gt) || (same && lt))) || (sd(onX) != 1 && ((!same && lt) || (same && gt)))
                if (flip) points = if (onX) st else ts
            }
            val spx = sgx + sOffX; val spy = sgy + sOffY; val tpx = tgx + tOffX; val tpy = tgy + tOffY
            val p0 = points[0]
            val mx = max(abs(spx - p0.x), abs(tpx - p0.x)); val my = max(abs(spy - p0.y), abs(tpy - p0.y))
            if (mx >= my) { cx = (spx + tpx) / 2; cy = p0.y } else { cx = p0.x; cy = (spy + tpy) / 2 }
        }
        val gs = P(sgx + sOffX, sgy + sOffY); val gt = P(tgx + tOffX, tgy + tOffY)
        val out = mutableListOf(P(s.x, s.y))
        if (gs.x != points.first().x || gs.y != points.first().y) out.add(gs)
        out.addAll(points)
        if (gt.x != points.last().x || gt.y != points.last().y) out.add(gt)
        out.add(P(t.x, t.y))
        // Drop repeats and points in the middle of a straight run.
        val pts = mutableListOf<P>()
        for (p in out) {
            val q = pts.lastOrNull()
            if (q != null && q.x == p.x && q.y == p.y) continue
            val r = if (pts.size >= 2) pts[pts.size - 2] else null
            if (q != null && r != null && ((r.x == q.x && q.x == p.x) || (r.y == q.y && q.y == p.y))) pts[pts.size - 1] = p else pts.add(p)
        }
        return pts to P(cx, cy)
    }


    companion object {
        private const val PAD = 16.0
        private const val HEAD = 44.0
        private const val LANE = 24.0
        private const val SIDE_IN = 8.0
        private const val LOOP_DROP = 16.0
        /** How far the Director's own Finish leaves it and comes in over the Result (the others: 16). */
        private const val FINISH_OFF = 28.0
        private const val WORDS_H = 20.0
        private const val WORDS_GAP = 8.0
        /** Built-in output words are written small on the line ("no, max 2"); the person's own words keep their case. */
        private val LOWER = setOf("Yes", "No", "None", "Done", "Timed out")

        /** How far outside a node's edge a handle's point is (convert.js HANDLE_OFF: React Flow's 8 handle and its border). */
        private const val HANDLE_OFF = 3.0
        /** How far a note's line runs out before it turns (route.js smoothStep's own). */
        private const val NOTE_OFF = 16.0
        /** The Director's frame's words (convert.js dirTitle, dirSub): the factory's name with "(Director)" once. */
        private const val DIRECTOR_SUB = "The Director's department, the whole factory"
        private fun directorTitle(name: String) = if (Regex("\\(Director\\)\\s*$").containsMatchIn(name)) name else name.ifEmpty { "Untitled factory" } + " (Director)"

        /**
         * How wide a frame's head is (convert.js headWidth): the longer of its title (13 px, 7.6 a letter at most, and its
         * 13 px crown and 6 before it but on the Director's) and its sub line (12 px, 6.8 a letter), at most the frame's
         * width less 64 and [cap] (it ends before the line into its manager comes down; F38).
         */
        fun headWidth(w: Double, title: String, sub: String, director: Boolean = false, cap: Double = Double.POSITIVE_INFINITY): Double =
            minOf(w - 64, cap, max((if (director) 0.0 else 19.0) + title.length * 7.6, sub.length * 6.8))

        /**
         * What a frame's head covers (convert.js headRects): its title and sub line from 16 in and 10 down to 50 down, as
         * wide as [headW] (else [headWidth]), and its open-close button at the top right (the Director's has none).
         */
        private fun headRects(x: Double, y: Double, w: Double, title: String, sub: String, director: Boolean = false, headW: Double? = null): List<B> {
            val tw = (headW ?: headWidth(w, title, sub, director)) + 4
            val words = B(x + 16, y + 10, x + 16 + tw, y + 50)
            return if (director) listOf(words) else listOf(words, B(x + w - 40, y + 4, x + w - 4, y + 40))
        }

        // ─── The lines' rules and the router (route.js; F220, F38) ───
        // A line's run may touch its own source only as its first run and its own target only as its last; it keeps KEEP
        // from every frame's border (inside or out; crossing one is fine), off every frame's title, sub line and fold
        // toggle (HEAD_PAD round them), out of every frame that holds neither of its ends (KEEP round it), and inside,
        // KEEP from its border and under its head, every frame that holds both.
        private const val KEEP = 8.0
        private const val HEAD_PAD = 4.0
        private const val FRAME_TOP = 44.0
        private const val ROUTE_PAD = 8.0
        private const val BEND = 32.0
        private const val TURN = 12.0
        /** A line that comes from above better goes this far straight down into its step (LATE less dear): room for its words on the run before. */
        private const val LAST = 16.0
        private const val LATE = 8.0
        /** A run across inside a frame that holds one of the line's ends: of two ways as long, the line turns outside the frame and comes straight down (F260). */
        private const val INNER = 1.0

        /** Is the run p→q allowed on line [l] (route.js runOk)? [first], [last]: the line's first or last run; [pad]: kept from every step. */
        private fun runOk(p: P, q: P, l: Line, first: Boolean, last: Boolean, pad: Double, contain: Boolean = true, steps: List<B> = l.steps): Boolean {
            val x0 = min(p.x, q.x); val x1 = max(p.x, q.x); val y0 = min(p.y, q.y); val y1 = max(p.y, q.y)
            for (s in steps) {
                if ((first && s.id == l.src) || (last && s.id == l.tgt)) continue
                if (x1 > s.x0 - pad + 1 && x0 < s.x1 + pad - 1 && y1 > s.y0 - pad + 1 && y0 < s.y1 + pad - 1) return false
            }
            for (i in l.frames.indices) {
                val f = l.frames[i]; val k = l.ends[i]
                if (k == 0) {
                    if (x1 > f.x0 - KEEP && x0 < f.x1 + KEEP && y1 > f.y0 - KEEP && y0 < f.y1 + KEEP) return false
                    continue
                }
                if (k == 2 && contain && (x0 < f.x0 + KEEP || x1 > f.x1 - KEEP || y0 < f.y0 + FRAME_TOP + KEEP || y1 > f.y1 - KEEP)) return false
                if (y0 == y1 && x1 > f.x0 - KEEP && x0 < f.x1 + KEEP && (abs(y0 - f.y1) < KEEP || (y0 > f.y0 - KEEP && y0 < f.y0 + FRAME_TOP + KEEP))) return false
                if (x0 == x1 && y1 > f.y0 - KEEP && y0 < f.y1 + KEEP && (abs(x0 - f.x0) < KEEP || abs(x0 - f.x1) < KEEP)) return false
                for (r in f.heads) if (x1 > r.x0 - HEAD_PAD && x0 < r.x1 + HEAD_PAD && y1 > r.y0 - HEAD_PAD && y0 < r.y1 + HEAD_PAD) return false
            }
            return true
        }

        /** Are all the runs of [pts] allowed on line [l] (route.js routeOk)? */
        private fun routeOk(pts: List<P>, l: Line, pad: Double = 0.0, contain: Boolean = true): Boolean {
            for (i in 1 until pts.size) if (!runOk(pts[i - 1], pts[i], l, i == 1, i == pts.size - 1, pad, contain)) return false
            return true
        }

        /** Sorted values with those nearer than 1 to the one before left out; the values of [must] kept as they are (route.js axis). */
        private fun axis(values: List<Double>, must: List<Double>): DoubleArray {
            val v = (values.filter { x -> x.isFinite() && must.none { m -> abs(m - x) < 1 } } + must).sorted()
            val out = ArrayList<Double>()
            for (x in v) if (out.isEmpty() || x - out[out.size - 1] >= 1 || must.any { it == x }) out.add(x)
            return out.toDoubleArray()
        }
        private fun DoubleArray.at(x: Double): Int { for (i in indices) if (this[i] == x) return i; return -1 }

        /**
         * The shortest line with the fewest turns from [a] (leaving down, or right from a Finish on the side) to [b] (coming
         * in from above), as route.js orthoRoute finds it: the same grid, the same order of runs (down, right, left, up),
         * the same costs and the same ties (the first found). null when there is none.
         */
        private fun orthoRoute(a: Pt, b: Pt, l: Line, contain: Boolean = true): List<P>? {
            val right = a.side == Side.Right
            val xs0 = arrayListOf(a.x, b.x); val lastRun = if (a.y < b.y - 48) LAST else TURN; val ys0 = arrayListOf(a.y, b.y, b.y - 16, b.y - lastRun, a.y + 16)
            var mx0 = min(a.x, b.x); var my0 = min(a.y, b.y); var mx1 = max(a.x, b.x); var my1 = max(a.y, b.y)
            fun take(x0: Double, y0: Double, x1: Double, y1: Double, m: Double) {
                xs0.add(x0 - m); xs0.add(x1 + m); ys0.add(y0 - m); ys0.add(y1 + m)
                mx0 = min(mx0, x0); my0 = min(my0, y0); mx1 = max(mx1, x1); my1 = max(my1, y1)
            }
            for (s in l.steps) take(s.x0, s.y0, s.x1, s.y1, ROUTE_PAD + 4)
            for (f in l.frames) {
                take(f.x0, f.y0, f.x1, f.y1, KEEP + 4)
                xs0.add(f.x0 + KEEP + 4); xs0.add(f.x1 - KEEP - 4); ys0.add(f.y0 + FRAME_TOP + KEEP + 4); ys0.add(f.y1 - KEEP - 4)
                for (r in f.heads) { xs0.add(r.x0 - HEAD_PAD - 4); xs0.add(r.x1 + HEAD_PAD + 4); ys0.add(r.y1 + HEAD_PAD + 4) }
            }
            xs0.add(mx0 - 48); xs0.add(mx1 + 48); ys0.add(my0 - 48); ys0.add(my1 + 48)
            val xs = axis(xs0, listOf(a.x, b.x)); val ys = axis(ys0, listOf(a.y, b.y)); val nx = xs.size; val ny = ys.size
            val ax = xs.at(a.x); val ay = ys.at(a.y); val bx = xs.at(b.x); val by = ys.at(b.y)
            if (ax < 0 || ay < 0 || bx < 0 || by < 0) return null
            // Directions: 0 down, 1 right, 2 left, 3 up.
            val dxs = intArrayOf(0, 1, -1, 0); val dys = intArrayOf(1, 0, 0, -1)
            val start = if (right) 1 else 0
            fun key(i: Int, j: Int, d: Int, f: Int) = ((i * ny + j) * 4 + d) * 2 + f
            val size = nx * ny * 8
            val g = DoubleArray(size) { Double.POSITIVE_INFINITY }; val from = IntArray(size) { -1 }
            val okRun = ByteArray(nx * ny * 16)
            val heap = java.util.PriorityQueue<Item>(64) { u, v -> if (u.c != v.c) u.c.compareTo(v.c) else u.o.compareTo(v.o) }
            var order = 0
            // What is left at least: the distance, and the turns it must still make to come down into b.
            fun est(i: Int, j: Int, d: Int): Double {
                val x = xs[i]; val y = ys[j]
                val turns = when (d) { 0 -> if (x == b.x && y <= b.y) 0 else 2; 3 -> 2; else -> if (y > b.y) 3 else 1 }
                return abs(x - b.x) + abs(y - b.y) + turns * BEND
            }
            val inner = l.frames.filterIndexed { i, _ -> l.ends[i] == 1 }
            fun within(y: Double, x0: Double, x1: Double) = inner.any { f -> y > f.y0 && y < f.y1 && max(x0, x1) > f.x0 && min(x0, x1) < f.x1 }
            val pp = ROUTE_PAD - 1
            val rowSteps = ys.map { y -> l.steps.filter { s -> y > s.y0 - pp && y < s.y1 + pp } }
            val colSteps = xs.map { x -> l.steps.filter { s -> x > s.x0 - pp && x < s.x1 + pp } }
            val k0 = key(ax, ay, start, 1)
            g[k0] = 0.0; heap.add(Item(est(ax, ay, start), order++, k0, ax, ay, start, 1))
            var goal = -1; var n = 0
            while (heap.isNotEmpty() && n++ < 200000) {
                val it = heap.poll()!!
                val k = it.k; val i = it.i; val j = it.j; val d = it.d; val f = it.f
                val gk = g[k]
                if (i == bx && j == by && d == 0) { goal = k; break }
                for (nd in 0..3) {
                    if (nd == 3 - d) continue
                    val turn = nd != d
                    if (turn && f == 1 && (if (right) xs[i] - a.x else ys[j] - a.y) < TURN) continue
                    val ni = i + dxs[nd]; val nj = j + dys[nd]
                    if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue
                    if (turn && nd == 0 && i == bx && ys[j] > b.y - TURN) continue
                    val nf = if (f == 1 && !turn) 1 else 0
                    val p = P(xs[i], ys[j]); val q = P(xs[ni], ys[nj])
                    val last = nd == 0 && ni == bx && q.y <= b.y
                    val rk = ((i * ny + j) * 4 + nd) * 4 + (if (nf == 1) 2 else 0) + (if (last) 1 else 0)
                    if (okRun[rk].toInt() == 0) okRun[rk] = if (runOk(p, q, l, nf == 1, last, ROUTE_PAD, contain, if (nd == 0 || nd == 3) colSteps[i] else rowSteps[j])) 1 else 2
                    if (okRun[rk].toInt() == 2) continue
                    val nk = key(ni, nj, nd, nf)
                    val ng = gk + abs(q.x - p.x) + abs(q.y - p.y) + (if (turn) BEND + (if (nd == 0 && i == bx && ys[j] > b.y - lastRun) LATE else 0.0) else 0.0) +
                        (if ((nd == 1 || nd == 2) && within(p.y, p.x, q.x)) INNER else 0.0)
                    if (g[nk] <= ng) continue
                    g[nk] = ng; from[nk] = k
                    heap.add(Item(ng + est(ni, nj, nd), order++, nk, ni, nj, nd, nf))
                }
            }
            if (goal < 0) return null
            val pts = ArrayList<P>()
            var k = goal
            while (k >= 0) { val st = k / 8; pts.add(P(xs[st / ny], ys[st % ny])); k = from[k] }
            pts.reverse()
            return straight(pts)
        }

        /** The points with repeats and the points in the middle of a straight run left out (route.js straight). */
        private fun straight(points: List<P>): List<P> {
            val pts = ArrayList<P>()
            for (p in points) {
                val q = pts.lastOrNull()
                if (q != null && q.x == p.x && q.y == p.y) continue
                val r = if (pts.size >= 2) pts[pts.size - 2] else null
                if (q != null && r != null && ((r.x == q.x && q.x == p.x) || (r.y == q.y && q.y == p.y))) pts[pts.size - 1] = p else pts.add(p)
            }
            return pts
        }

        /** The middle of a line's last run across (route.js lastAcross); null without one. */
        private fun lastAcross(pts: List<P>): P? {
            for (i in pts.size - 1 downTo 1) if (pts[i].y == pts[i - 1].y) return P((pts[i].x + pts[i - 1].x) / 2, pts[i].y)
            return null
        }

        /** The point halfway along a line's points (route.js middleOf). */
        private fun middleOf(pts: List<P>): P {
            var total = 0.0
            for (i in 1 until pts.size) total += abs(pts[i].x - pts[i - 1].x) + abs(pts[i].y - pts[i - 1].y)
            var left = total / 2
            for (i in 1 until pts.size) {
                val p = pts[i - 1]; val q = pts[i]; val len = abs(q.x - p.x) + abs(q.y - p.y)
                if (len >= left && len > 0) return P(p.x + ((q.x - p.x) * left) / len, p.y + ((q.y - p.y) * left) / len)
                left -= len
            }
            return pts[0]
        }

        /** loopPath's points (route.js loopPoints): down under the source, along to the lane, up, along over the target, and in. */
        private fun loopPoints(sx: Double, sy: Double, tx: Double, ty: Double, laneX: Double, downAt: Double?, upAt: Double?): List<P> {
            val side = maxOf(laneX, sx + 32, tx + 32)
            val down = if (downAt != null) max(downAt, sy + 16) else sy + 16
            val up = if (upAt != null) min(upAt, ty - 16) else ty - 16
            return listOf(P(sx, sy), P(sx, down), P(side, down), P(side, up), P(tx, up), P(tx, ty))
        }

        /** As JavaScript's Math.round: halves go up. */
        private fun jsRound(x: Double) = floor(x + 0.5)

        /** As JavaScript's Math.hypot (V8: scaled by the larger, Kahan summed), so distances order as the web's do. */
        private fun jsHypot(a: Double, b: Double): Double {
            val x = abs(a); val y = abs(b)
            val m = max(x, y)
            if (m == 0.0) return 0.0
            var sum = 0.0; var comp = 0.0
            for (v in doubleArrayOf(x, y)) { val n = v / m; val s = n * n - comp; val pre = sum + s; comp = (pre - sum) - s; sum = pre }
            return sqrt(sum) * m
        }

        /**
         * Ids in the order JavaScript's localeCompare puts them (the web sorts its words by it): marks before
         * digits before letters, letters by their letter whatever their case, and on a tie the small letter first.
         */
        fun collate(a: String, b: String): Int {
            fun cls(c: Char) = when { c.isLetter() -> 2; c.isDigit() -> 1; else -> 0 }
            for (i in 0 until min(a.length, b.length)) {
                val x = a[i]; val y = b[i]
                if (cls(x) != cls(y)) return cls(x).compareTo(cls(y))
                val c = x.lowercaseChar().compareTo(y.lowercaseChar())
                if (c != 0) return c
            }
            if (a.length != b.length) return a.length.compareTo(b.length)
            for (i in a.indices) if (a[i] != b[i]) return if (a[i].isLowerCase()) -1 else 1
            return 0
        }

        /** Drop corners that do not turn, and points on top of each other. */
        fun simplify(p: List<Offset>): List<Offset> {
            val a = ArrayList<Offset>()
            for (q in p) if (a.isEmpty() || (a.last() - q).getDistance() > 0.5f) a.add(q)
            var i = 1
            while (i < a.size - 1) {
                val u = a[i - 1]; val v = a[i]; val w = a[i + 1]
                if ((abs(u.x - v.x) < 0.5f && abs(v.x - w.x) < 0.5f) || (abs(u.y - v.y) < 0.5f && abs(v.y - w.y) < 0.5f)) a.removeAt(i) else i++
            }
            return a
        }
    }
}

/** What a connection's words say (on the line): [round] makes it a branch chip ("● Shell r2"; [still]: on a run not moving), [unread] a return not read yet. */
internal data class EdgeWords(val text: String, val round: Int = 0, val out: Boolean = false, val unread: Boolean = false, val still: Boolean = false)

/**
 * The words on a connection (3.3.3, 3.4.2), as the web's (convert.js edgeRole, live.js): a branch's name (with its
 * round in a run), "Finish", "<Branch> back" or "yes: back to the Director" on a return ("…, unread" in a run until
 * read), a decision's answer with its limit ("no, max 2"; "no, 0 of 2" in a run), a note's label. Null: nothing to say.
 */
internal fun edgeWords(m: GraphModel, r: EdgeRoute, view: RunView?): EdgeWords? {
    val e = r.edge
    if (r.kind == EdgeKind.Note) return r.words.ifEmpty { null }?.let { EdgeWords(it) }
    val s = m.byId[e.source]
    val branch = FactoryEdit.branchesOf(s).firstOrNull { it.id == e.sourceHandle }
    if (view?.run != null && s != null) {
        if (branch != null) {
            val st = view.branchState(s.id, branch.id)
            if (st != null && st.round > 0) return EdgeWords(r.words, round = st.round, out = st.out, still = view.still)
        }
        // A return waiting to be read: "UI back, unread".
        if (branch == null && e.sourceHandle != "finish" && r.kind == EdgeKind.Return) {
            val at = m.branchAt(e.source)
            val b = if (at != null && at.first == r.target) FactoryEdit.branchesOf(m.byId[r.target]).firstOrNull { it.id == at.second } else null
            if (b != null && view.unreadReturns(r.target).any { it.branch == b.id }) return EdgeWords("${b.name.ifEmpty { b.id }} back", unread = true)
        }
        if (e.maxRounds > 0 && branch == null) {
            val used = min(view.loop(e.id)?.used ?: 0, e.maxRounds)
            val m0 = Regex("max (\\d+)").find(r.words)
            val said = if (m0 == null) r.words else r.words.replaceRange(m0.range, "$used of ${m0.groupValues[1]}")
            return said.ifEmpty { null }?.let { EdgeWords(it) }
        }
    }
    return r.words.ifEmpty { null }?.let { EdgeWords(it) }
}
