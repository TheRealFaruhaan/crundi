package mv.obitech.crundi.ui.planning

import kotlinx.serialization.Serializable
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.CrField
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryAsk
import mv.obitech.crundi.api.model.FactoryBranch
import mv.obitech.crundi.api.model.FactoryDecision
import mv.obitech.crundi.api.model.FactoryEdge
import mv.obitech.crundi.api.model.FactoryJoin
import mv.obitech.crundi.api.model.FactoryMember
import mv.obitech.crundi.api.model.FactoryNode
import mv.obitech.crundi.api.model.FactoryTools
import mv.obitech.crundi.api.model.FactoryWait
import mv.obitech.crundi.api.model.Option
import mv.obitech.crundi.api.model.Position
import kotlin.math.max
import kotlin.math.roundToInt

// ═══ What the editor offers, as the web's (src/factory-personas.js, factory-model.js, factory-cr.js) ═══

@Serializable data class PersonaTemplate(val key: String, val name: String = "", val memory: String = "keep", val deny: List<String> = emptyList(), val skills: List<String> = emptyList(), val presets: List<String> = emptyList(), val persona: String = "")
@Serializable data class PresetInfo(val key: String, val label: String = "")
@Serializable data class CrLimits(val title: Int = 120, val section: Int = 6000, val sections: Int = 12, val label: Int = 60, val hint: Int = 300)

/**
 * The persona templates, permission presets, the Director's default persona
 * and the default change request form: the server's own lists, copied into
 * resources/…/factory-editor-data.json by android/tools/gen-factory-data.mjs
 * (npm run check fails when they drift apart).
 */
@Serializable
data class FactoryEditorData(
    val personas: List<PersonaTemplate> = emptyList(),
    val readOnly: List<String> = listOf("Edit", "Write", "MultiEdit", "NotebookEdit"),
    val presets: List<PresetInfo> = emptyList(),
    val defaultPresets: List<String> = listOf("git-read", "tests"),
    val managerPersona: String = "",
    val crTemplate: List<CrField> = emptyList(),
    val crLimits: CrLimits = CrLimits(),
) {
    companion object {
        val bundled: FactoryEditorData by lazy {
            runCatching {
                val text = FactoryEditorData::class.java.getResourceAsStream("/mv/obitech/crundi/factory-editor-data.json")!!.bufferedReader().use { it.readText() }
                CrundiJson.decodeFromString(serializer(), text)
            }.getOrDefault(FactoryEditorData())
        }
    }
}

// ═══ Changing a factory: the web editor's moves (tools/factory-flow/src), as pure functions ═══

/**
 * Every change the web editor makes to a factory, kept the same: adding a
 * step lands where the web's palette puts it, connecting replaces what the
 * output led to and gives a loop a round limit of 3, deleting a person takes
 * their steps with them. Pure, so the unit tests hold them to the web.
 */
object FactoryEdit {
    const val MANAGER_ID = "manager"
    val AGENTS = setOf("manager", "employee")
    /** The server capability for managers, departments and branches (docs/factory-branches.md). */
    const val BRANCHES = "factory-branches"
    fun branchesSupported(capabilities: Set<String>): Boolean = BRANCHES in capabilities
    val EDIT_TOOLS = listOf("Edit", "Write", "MultiEdit", "NotebookEdit")
    val MODELS = listOf("" to "Default", "fable" to "Fable", "opus" to "Opus", "sonnet" to "Sonnet", "haiku" to "Haiku")
    val EFFORTS = listOf("" to "Default") + listOf("low", "medium", "high", "xhigh", "max").map { it to it }
    val KIND_LABEL = mapOf("start" to "Start", "manager" to "Director", "employee" to "Employee", "decision" to "Decision", "join" to "Join", "ask" to "Ask me", "wait" to "Wait", "end" to "End")

    /**
     * The model choices for a person or the Gatekeeper (convert.js
     * modelOptions): a saved value that is not in the list is shown and kept
     * through an edit. [blank]: with "Default" (the Gatekeeper has none).
     */
    fun modelOptions(value: String, blank: Boolean = true): List<Pair<String, String>> {
        val list = if (blank) MODELS else MODELS.filter { it.first.isNotEmpty() }
        return if (value.isNotEmpty() && list.none { it.first == value }) list + (value to value) else list
    }

    // ─── Old defaults, read as today's word (factory-model.js shownName, shownLabel, shownPersona) ───
    //
    // Until branches the top role was called the Manager, and every factory
    // made then stores that word. Nothing stored is rewritten; wherever one of
    // these is shown it is read through these. A name the person chose is kept.

    /** The name to show for a person. */
    fun shownName(m: FactoryMember?): String = when {
        m == null -> ""
        m.id == MANAGER_ID && m.name.trim() == "Manager" -> "Director"
        else -> m.name
    }

    /** The label to show for a step (only the Director's own node is ever changed). */
    fun shownLabel(n: FactoryNode?): String {
        val label = n?.label.orEmpty()
        if (n == null || n.type != "manager" || !n.employeeId.isNullOrEmpty()) return label
        if (label.trim() == "Manager") return "Director"
        return if (Regex("^Manager\\s*:").containsMatchIn(label)) "Director" + label.substring("Manager".length) else label
    }

    private const val OLD_PERSONA = "You are the Manager of this factory."
    /** A persona as shown: the old default's opening sentence says Director. */
    fun shownPersona(text: String?): String {
        val t = text.orEmpty()
        return if (t.startsWith(OLD_PERSONA)) "You are the Director of this factory." + t.substring(OLD_PERSONA.length) else t
    }

    // ─── Managers and branches (factory-model.js, convert.js) ───

    /** The Director's own node: the manager node that names nobody. */
    fun isDirectorNode(n: FactoryNode?) = n != null && n.type == "manager" && n.employeeId.isNullOrEmpty()
    /** A manager's own node (not the Director's). */
    fun isManagerNode(n: FactoryNode?) = n != null && n.type == "manager" && !n.employeeId.isNullOrEmpty()
    /** Start, End and the Director's own node are always there; a manager's node is an ordinary one. */
    fun isFixed(n: FactoryNode?) = n != null && (n.type == "start" || n.type == "end" || isDirectorNode(n))
    /** A manager node's branches (none for every other step). */
    fun branchesOf(n: FactoryNode?): List<FactoryBranch> = if (n?.type == "manager") n.branches.orEmpty() else emptyList()
    /** The roster id of the person at a step: the Director's node is "manager". */
    fun rosterOfNode(n: FactoryNode?): String = when (n?.type) { "manager" -> n.employeeId?.ifEmpty { null } ?: MANAGER_ID; "employee" -> n.employeeId.orEmpty(); else -> "" }
    /** The kind's word for a step: a manager's own node is a Manager, the top one the Director. */
    fun kindWord(n: FactoryNode): String = if (isManagerNode(n)) "Manager" else KIND_LABEL[n.type] ?: n.type

    private val rnd = java.security.SecureRandom()

    /** As factory-model.js genId: the prefix and 12 hex digits. */
    fun genId(prefix: String = ""): String {
        val b = ByteArray(6).also { rnd.nextBytes(it) }
        return prefix + b.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }

    // ─── The graph ───

    /** The outputs a step offers (factory-model.js outputsOf). */
    fun outputsOf(n: FactoryNode): List<String> = when (n.type) {
        "start", "employee", "join" -> listOf("out")
        // With branches, each is an output; without, the one "out" as before.
        "manager" -> branchesOf(n).let { b -> if (b.isEmpty()) listOf("out", "finish") else b.map { it.id } + "finish" }
        "decision" -> {
            val d = n.decision ?: FactoryDecision()
            if (d.kind == "yesno") listOf("yes", "no") else d.options.map { it.id } + if (d.kind == "many") listOf("none") else emptyList()
        }
        "ask" -> n.ask?.replies?.map { it.id }.orEmpty()
        "wait" -> if (n.wait?.kind == "command" || n.wait?.kind == "signal") listOf("done", "timeout") else listOf("out")
        else -> emptyList()
    }

    /** The words for an output, as the canvas shows them (convert.js handleLabel). */
    fun handleLabel(n: FactoryNode, h: String): String = when {
        h == "finish" -> "Finish"
        n.type == "manager" && branchesOf(n).any { it.id == h } -> branchesOf(n).first { it.id == h }.name.ifEmpty { "Branch" }
        h == "out" -> ""
        h == "note" -> "Note"
        n.type == "decision" -> when (h) { "yes" -> "Yes"; "no" -> "No"; "none" -> "None"; else -> n.decision?.options?.firstOrNull { it.id == h }?.label ?: "?" }
        n.type == "ask" -> n.ask?.replies?.firstOrNull { it.id == h }?.label ?: "?"
        n.type == "wait" -> when (h) { "done" -> "Done"; "timeout" -> "Timed out"; else -> "" }
        else -> h
    }

    /** What a step is called in the panels (Inspector.jsx name()). */
    fun nodeName(f: Factory, n: FactoryNode?): String = when {
        n == null -> "?"
        n.label.isNotEmpty() -> shownLabel(n)
        n.type == "employee" || isManagerNode(n) -> shownName(f.roster.firstOrNull { it.id == n.employeeId }).ifEmpty { kindWord(n) }
        else -> kindWord(n)
    }

    /** Steps reachable from [roots] over flow connections (factory-model.js reachable). */
    fun reachable(f: Factory, roots: Collection<String>): Set<String> {
        val ids = f.nodes.map { it.id }.toSet()
        val out = f.edges.filter { it.kind == "flow" && it.source in ids && it.target in ids }.groupBy { it.source }
        val seen = LinkedHashSet<String>()
        val stack = ArrayDeque(roots.filter { it in ids })
        while (stack.isNotEmpty()) {
            val id = stack.removeLast()
            if (!seen.add(id)) continue
            for (e in out[id].orEmpty()) stack.addLast(e.target)
        }
        return seen
    }

    // ─── Steps ───

    /** A new step, as Editor.jsx newNode: kind is employee:<id>, decision:yesno|one|many, join, ask or wait. */
    fun newNode(kind: String, position: Position): FactoryNode {
        val type = kind.substringBefore(':')
        val arg = kind.substringAfter(':', "")
        val base = FactoryNode(genId("n_"), type, "", position)
        return when (type) {
            "employee" -> base.copy(employeeId = arg)
            "decision" -> base.copy(decision = FactoryDecision(arg.ifEmpty { "yesno" }, "", if (arg == "yesno" || arg.isEmpty()) emptyList() else listOf(Option(genId("o_"), "Option 1"), Option(genId("o_"), "Option 2")), null))
            "join" -> base.copy(join = FactoryJoin(""))
            "ask" -> base.copy(ask = FactoryAsk("", listOf(Option(genId("o_"), "Go ahead"), Option(genId("o_"), "Stop"))))
            "wait" -> base.copy(wait = FactoryWait("command", 10.0, "09:00", "", 60.0, 60.0, ""))
            else -> base
        }
    }

    /** Snapped to the canvas grid, as the web's (16). */
    fun snap(p: Position) = Position((p.x / 16).roundToInt() * 16.0, (p.y / 16).roundToInt() * 16.0)

    /** Add a step at [at]; a pick-any decision comes with its Join, 240 below. Answers the factory and the new step's id. */
    fun addNode(f: Factory, kind: String, at: Position): Pair<Factory, String> {
        val p = snap(at)
        val n = newNode(kind, p)
        val extra = if (kind == "decision:many") listOf(newNode("join", Position(p.x, p.y + 240)).copy(label = "Join", join = FactoryJoin(n.id))) else emptyList()
        return f.copy(nodes = f.nodes + n + extra) to n.id
    }

    fun updateNode(f: Factory, id: String, fn: (FactoryNode) -> FactoryNode) = f.copy(nodes = f.nodes.map { if (it.id == id) fn(it) else it })
    fun updateEdge(f: Factory, id: String, fn: (FactoryEdge) -> FactoryEdge) = f.copy(edges = f.edges.map { if (it.id == id) fn(it) else it })
    fun updateMember(f: Factory, id: String, fn: (FactoryMember) -> FactoryMember) = f.copy(roster = f.roster.map { if (it.id == id) fn(it) else it })

    fun moveNode(f: Factory, id: String, to: Position) = updateNode(f, id) { it.copy(position = Position(to.x.roundToInt().toDouble(), to.y.roundToInt().toDouble())) }

    /** Delete steps (never Start, the Director or End), their connections, and any Join's link to them. */
    fun deleteNodes(f: Factory, ids: Collection<String>): Factory {
        // Nor a manager's node while its department still holds branches or steps ([cannotDelete]).
        val gone = ids.filter { id -> f.nodes.firstOrNull { it.id == id }?.let { !isFixed(it) } == true && cannotDelete(f, id).isEmpty() }.toSet()
        if (gone.isEmpty()) return f
        return f.copy(
            nodes = f.nodes.filter { it.id !in gone }.map { n -> if (n.type == "join" && n.join?.forkId in gone) n.copy(join = FactoryJoin("")) else n },
            edges = f.edges.filter { it.source !in gone && it.target !in gone },
        )
    }

    /** Delete a connection; the Director's Finish stays. */
    fun deleteEdge(f: Factory, id: String) = f.copy(edges = f.edges.filter { it.id != id || it.sourceHandle == "finish" })

    /** Drop the flow connections leaving [nodeId] from outputs not in [keep]. */
    private fun dropHandles(f: Factory, nodeId: String, keep: Collection<String>) = f.copy(edges = f.edges.filterNot { it.source == nodeId && it.kind == "flow" && it.sourceHandle !in keep })

    // ─── Connecting (Editor.jsx isValidConnection, onConnect) ───

    /** May [source]'s output [handle] lead to [target]? "note" is the note handle of a person. */
    fun canConnect(f: Factory, source: String, handle: String, target: String): Boolean {
        val s = f.nodes.firstOrNull { it.id == source } ?: return false
        val t = f.nodes.firstOrNull { it.id == target } ?: return false
        if (source == target) return false
        if (handle == "note") return s.type in AGENTS && t.type in AGENTS
        if (handle !in outputsOf(s) || t.type == "start") return false
        // A manager finishes to its own manager; only the Director's Finish reaches End.
        if (handle == "finish") return if (isManagerNode(s)) t.type == "manager" else t.type == "end"
        if (t.type == "end") return false
        return true
    }

    /**
     * Connect, as the web: a flow output leads to one place, so its old
     * connection goes; one that closes a loop gets a round limit of 3 (a loop
     * without one cannot run). Null when it may not connect. The flag: it got
     * that limit.
     */
    fun connect(f: Factory, source: String, handle: String, target: String): Pair<Factory, Boolean>? {
        if (!canConnect(f, source, handle, target)) return null
        if (handle == "note") {
            if (f.edges.any { it.kind == "note" && it.source == source && it.target == target }) return f to false
            return f.copy(edges = f.edges + FactoryEdge(genId("e_"), "note", source, "note", target, false, "", 0)) to false
        }
        val kept = f.copy(edges = f.edges.filterNot { it.kind == "flow" && it.source == source && it.sourceHandle == handle })
        // A branch, and the way back through one, needs no round limit: its
        // manager decides each round. Loops inside a branch still get one.
        val s = f.nodes.first { it.id == source }
        val isBranch = branchesOf(s).any { it.id == handle } || (handle == "finish" && isManagerNode(s))
        val inner = kept.copy(edges = kept.edges.filterNot { e -> branchesOf(kept.nodes.firstOrNull { it.id == e.source }).any { it.id == e.sourceHandle } })
        val loop = !isBranch && source in reachable(inner, listOf(target))
        return kept.copy(edges = kept.edges + FactoryEdge(genId("e_"), "flow", source, handle, target, false, "", if (loop) 3 else 0)) to loop
    }

    /** Where each output of a step leads now (null: nowhere yet), and its notes. */
    fun connectionsOf(f: Factory, n: FactoryNode): List<Pair<String, FactoryEdge?>> =
        outputsOf(n).map { h -> h to f.edges.firstOrNull { it.kind == "flow" && it.source == n.id && it.sourceHandle == h } }

    // ─── Decisions, asks, waits (Inspector.jsx) ───

    /** Change a decision's kind; outputs that no longer exist lose their connections. */
    fun setDecisionKind(f: Factory, nodeId: String, kind: String): Factory {
        val n = f.nodes.firstOrNull { it.id == nodeId } ?: return f
        val d = n.decision ?: FactoryDecision()
        return if (kind == "yesno") dropHandles(updateNode(f, nodeId) { it.copy(decision = d.copy(kind = kind, options = emptyList())) }, nodeId, listOf("yes", "no"))
        else {
            val opts = if (d.options.size < 2) listOf(Option(genId("o_"), "Option 1"), Option(genId("o_"), "Option 2")) else d.options
            dropHandles(updateNode(f, nodeId) { it.copy(decision = d.copy(kind = kind, options = opts)) }, nodeId, opts.map { it.id } + if (kind == "many") listOf("none") else emptyList())
        }
    }

    fun addOption(f: Factory, nodeId: String) = updateNode(f, nodeId) { n -> n.decision?.let { d -> n.copy(decision = d.copy(options = d.options + Option(genId("o_"), "Option " + (d.options.size + 1)))) } ?: n }
    fun removeOption(f: Factory, nodeId: String, optionId: String) = updateNode(f, nodeId) { n -> n.decision?.let { d -> n.copy(decision = d.copy(options = d.options.filter { it.id != optionId })) } ?: n }
        .let { it.copy(edges = it.edges.filterNot { e -> e.source == nodeId && e.sourceHandle == optionId }) }
    fun addReply(f: Factory, nodeId: String) = updateNode(f, nodeId) { n -> n.ask?.let { a -> n.copy(ask = a.copy(replies = a.replies + Option(genId("o_"), "Reply " + (a.replies.size + 1)))) } ?: n }
    fun removeReply(f: Factory, nodeId: String, replyId: String) = updateNode(f, nodeId) { n -> n.ask?.let { a -> n.copy(ask = a.copy(replies = a.replies.filter { it.id != replyId })) } ?: n }
        .let { it.copy(edges = it.edges.filterNot { e -> e.source == nodeId && e.sourceHandle == replyId }) }

    /** Switching between one route and Done / Timed out: the old routes no longer fit. */
    fun setWaitKind(f: Factory, nodeId: String, kind: String): Factory {
        val n = f.nodes.firstOrNull { it.id == nodeId } ?: return f
        val w = n.wait ?: FactoryWait()
        fun two(k: String) = k == "command" || k == "signal"
        val g = if (two(kind) != two(w.kind)) f.copy(edges = f.edges.filter { it.source != nodeId || it.kind == "note" }) else f
        return updateNode(g, nodeId) { it.copy(wait = w.copy(kind = kind)) }
    }

    // ─── The team (Roster.jsx) ───

    /** A new person from a persona template (or blank), with a name nobody else has. Skills not on this machine are left off. */
    fun newEmployee(f: Factory, template: PersonaTemplate?, skills: Collection<String>? = null): FactoryMember {
        val stem = template?.name ?: "New employee"
        var name = stem
        var i = 2
        while (f.roster.any { it.name.equals(name, ignoreCase = true) }) name = stem + " " + i++
        return FactoryMember(
            genId("emp_"), name, template?.persona.orEmpty(), "", "", template?.memory ?: "keep",
            FactoryTools(emptyList(), template?.deny.orEmpty()),
            template?.skills.orEmpty().filter { skills == null || it in skills },
            template?.presets.orEmpty(),
        )
    }

    /** Add a person; with [assignTo], that step becomes theirs. */
    fun addEmployee(f: Factory, m: FactoryMember, assignTo: String? = null): Factory {
        val g = f.copy(roster = f.roster + m)
        return if (assignTo == null) g else updateNode(g, assignTo) { it.copy(employeeId = m.id) }
    }

    /** Remove a person, their steps and those steps' connections; decisions they answered go back to whoever arrives. */
    fun removeEmployee(f: Factory, id: String): Factory {
        // A manager whose department still holds branches or steps stays ([cannotRemove]).
        if (cannotRemove(f, id).isNotEmpty()) return f
        val gone = f.nodes.filter { (it.type == "employee" || isManagerNode(it)) && it.employeeId == id }.map { it.id }.toSet()
        return f.copy(
            nodes = f.nodes.filter { it.id !in gone }.map { n -> if (n.type == "decision" && n.decision?.answeredBy == id) n.copy(decision = n.decision.copy(answeredBy = null)) else n },
            edges = f.edges.filter { it.source !in gone && it.target !in gone },
            roster = f.roster.filter { it.id != id },
        )
    }

    fun stepsOf(f: Factory, id: String) = f.nodes.count { (it.type == "employee" || isManagerNode(it)) && it.employeeId == id }

    // ─── Departments (convert.js departments): what a manager's frame holds ───

    /**
     * A manager's department: its own node [id], the steps of its branches
     * ([own], with the managers directly inside it in [inner]), the manager
     * above it ([parent], "" when none), how deep it is nested, and everything
     * drawn inside its frame ([members]: its own, and the departments inside).
     */
    data class Department(val id: String, val own: Set<String>, val inner: List<String>, val parent: String, val depth: Int, val members: Set<String>)

    /**
     * Every manager's department, worked out from the wiring alone (not from
     * what Start can reach), so a department is there from the moment someone
     * is made a manager. The Director has none: its department is the whole
     * factory. A walk from each of the manager node's outputs but Finish,
     * stopping at Start, End, the Director's node and the manager itself; a
     * manager met on the way is inside (and is followed only through its
     * Finish), unless it already holds this one. Two departments are never
     * each other's parent: a parent that would close a ring is not taken.
     */
    fun departments(f: Factory): Map<String, Department> {
        val nodes = f.nodes.associateBy { it.id }
        val out = f.edges.filter { it.kind != "note" && it.source in nodes && it.target in nodes }.groupBy { it.source }
        fun stop(n: FactoryNode?) = n == null || n.type == "start" || n.type == "end" || isDirectorNode(n)
        fun reaches(from: String, to: String): Boolean {
            val seen = HashSet<String>(); val stack = ArrayDeque(listOf(from))
            while (stack.isNotEmpty()) {
                val id = stack.removeLast()
                if (id == to) return true
                if (!seen.add(id)) continue
                val n = nodes[id]
                if (stop(n)) continue
                // Through another manager only by its Finish (convert.js reaches): what it sends
                // out is its own department's, and a way back that leads through the manager
                // above (its branch going round again) is not this one's own loop.
                for (e in out[id].orEmpty()) if (!isManagerNode(n) || e.sourceHandle == "finish") stack.addLast(e.target)
            }
            return false
        }
        val own = LinkedHashMap<String, LinkedHashSet<String>>()
        val inner = LinkedHashMap<String, MutableList<String>>()
        for (m in f.nodes.filter { isManagerNode(it) }) {
            val mine = LinkedHashSet<String>(); val inside = mutableListOf<String>()
            val hasBranches = branchesOf(m).isNotEmpty()
            val stack = ArrayDeque(out[m.id].orEmpty().filter { it.sourceHandle != "finish" }.map { it.target })
            val seen = HashSet<String>()
            while (stack.isNotEmpty()) {
                val id = stack.removeLast()
                if (id == m.id || !seen.add(id)) continue
                val n = nodes[id]
                if (stop(n)) continue
                // Without branches its department is its one loop: the steps that come
                // back to it (a manager among them is inside it, and is passed by its Finish).
                if (!hasBranches && !reaches(id, m.id)) continue
                mine.add(id)
                if (isManagerNode(n)) { inside.add(id); for (e in out[id].orEmpty()) if (e.sourceHandle == "finish") stack.addLast(e.target); continue }
                for (e in out[id].orEmpty()) stack.addLast(e.target)
            }
            own[m.id] = mine; inner[m.id] = inside
        }
        // A manager found inside two departments belongs to the first; never a ring.
        val parent = HashMap<String, String>()
        fun above(id: String): List<String> { val chain = mutableListOf<String>(); var p = parent[id]; while (p != null && p !in chain && chain.size < 64) { chain.add(p); p = parent[p] }; return chain }
        for ((d, list) in inner) for (c in list) {
            if (c == d || c in parent || c !in own) continue
            if (d in above(c) || c in above(d) || c == d) continue
            parent[c] = d
        }
        val depth = own.keys.associateWith { above(it).size }
        val members = own.mapValues { (id, mine) -> LinkedHashSet<String>().apply { add(id); addAll(mine) } }
        for (id in own.keys.sortedByDescending { depth[it] ?: 0 }) parent[id]?.let { p -> members[p]?.addAll(members[id].orEmpty()) }
        return own.keys.associateWith { id -> Department(id, own[id]!!, inner[id]!!.filter { parent[it] == id }, parent[id].orEmpty(), depth[id] ?: 0, members[id]!!) }
    }

    /** The innermost department a step is drawn in ("" when none). */
    fun homeOf(deps: Map<String, Department>, id: String): String = deps.values.filter { id in it.members }.maxByOrNull { it.depth }?.id.orEmpty()

    /** A frame's title: the department's name and its manager ("Mobile · Mobile lead"), once when they are the same word. */
    fun frameTitle(f: Factory, managerNodeId: String): String {
        val m = f.roster.firstOrNull { it.id == f.nodes.firstOrNull { n -> n.id == managerNodeId }?.employeeId }
        val name = shownName(m)
        val dept = m?.department?.ifEmpty { null } ?: name.ifEmpty { "Department" }
        return if (name.isEmpty() || dept.trim().equals(name.trim(), ignoreCase = true)) dept else "$dept · $name"
    }

    /** A frame's box, in the units its steps are placed in. */
    data class FrameBox(val id: String, val depth: Int, val x: Float, val y: Float, val w: Float, val h: Float) {
        fun holds(px: Float, py: Float, pw: Float, ph: Float) = px < x + w && px + pw > x && py < y + h && py + ph > y
    }
    const val FRAME_PAD = 22f
    const val FRAME_HEAD = 26f

    /**
     * The frames to draw, outermost first: each is the box round its
     * manager's node, its steps and the frames inside it, with padding, a
     * title strip on top and room on the right for the returns that go back
     * up inside it. [rect] says where a step is: x, y, width, height (null:
     * not placed).
     */
    fun frameBoxes(deps: Map<String, Department>, rect: (String) -> FloatArray?): List<FrameBox> {
        val boxes = LinkedHashMap<String, FrameBox>()
        for (d in deps.values.sortedByDescending { it.depth }) {
            var x0 = Float.MAX_VALUE; var y0 = Float.MAX_VALUE; var x1 = -Float.MAX_VALUE; var y1 = -Float.MAX_VALUE
            fun take(ax: Float, ay: Float, bx: Float, by: Float) { x0 = minOf(x0, ax); y0 = minOf(y0, ay); x1 = maxOf(x1, bx); y1 = maxOf(y1, by) }
            for (id in listOf(d.id) + d.own) {
                val inner = boxes[id]
                if (inner != null && id != d.id) { take(inner.x, inner.y, inner.x + inner.w, inner.y + inner.h); continue }
                val r = rect(id) ?: continue
                take(r[0], r[1], r[0] + r[2], r[1] + r[3])
            }
            if (x0 == Float.MAX_VALUE) continue
            boxes[d.id] = FrameBox(d.id, d.depth, x0 - FRAME_PAD, y0 - FRAME_PAD - FRAME_HEAD, (x1 - x0) + FRAME_PAD * 2 + 22f, (y1 - y0) + FRAME_PAD * 2 + FRAME_HEAD)
        }
        return boxes.values.sortedBy { it.depth }
    }

    // ─── Making and unmaking a manager (Roster.jsx's switch and the step's: one path) ───

    /** By the Memory field of a manager (Roster.jsx). */
    const val MANAGER_MEMORY_NOTE = "Recommended for managers: keeps the context of the department."

    /** A manager in the Team list: "Manager · Mobile · 2 branches". */
    fun managerLine(f: Factory, m: FactoryMember): String {
        val b = branchesOf(managerNodeOf(f, m.id)).size
        return listOf("Manager", m.department?.ifEmpty { null } ?: m.name, if (b == 0) "no branches yet" else "$b branch${if (b == 1) "" else "es"}").filter { it.isNotEmpty() }.joinToString(" · ")
    }

    /** The manager node a person sits on, if any. */
    fun managerNodeOf(f: Factory, employeeId: String) = f.nodes.firstOrNull { isManagerNode(it) && it.employeeId == employeeId }

    /**
     * Make someone a manager (convert.js makeManager): the role on the person,
     * a department named after them, Memory "keep", and their step becomes
     * their manager node (or one is added), so the department has its frame at
     * once. [stepId]: the step it was asked from, when they have several.
     * Never the Director. The switch in the Team panel and the step's "Make X
     * a manager" both come here.
     */
    fun makeManager(f: Factory, employeeId: String, stepId: String? = null, at: Position? = null): Factory {
        val p = f.roster.firstOrNull { it.id == employeeId } ?: return f
        if (p.id == MANAGER_ID) return f
        var g = updateMember(f, employeeId) { it.copy(role = "manager", department = it.department?.ifEmpty { null } ?: it.name.ifEmpty { "Department" }, memory = "keep") }
        if (managerNodeOf(g, employeeId) != null) return g
        val step = g.nodes.firstOrNull { it.id == stepId && it.type == "employee" && it.employeeId == employeeId } ?: g.nodes.firstOrNull { it.type == "employee" && it.employeeId == employeeId }
        if (step != null) {
            g = updateNode(g, step.id) { it.copy(type = "manager") }
            // A step that handed straight on to a manager (or the Director) now finishes to it.
            val o = g.edges.firstOrNull { it.source == step.id && it.kind != "note" && it.sourceHandle == "out" }
            val t = o?.let { e -> g.nodes.firstOrNull { it.id == e.target } }
            if (o != null && t?.type == "manager" && g.edges.none { it.source == step.id && it.sourceHandle == "finish" }) g = updateEdge(g, o.id) { it.copy(sourceHandle = "finish") }   // its round limit stays, as on the web (convert.js makeManager)
            return g
        }
        val dir = g.nodes.firstOrNull { isDirectorNode(it) }
        val right = g.nodes.maxOfOrNull { it.position.x } ?: 0.0
        // A node of their own: where the caller says (the middle of the view, from the Add panel), else beside the flow.
        return g.copy(nodes = g.nodes + FactoryNode(genId("n_"), "manager", "", snap(at ?: Position(right + 320, (dir?.position?.y ?: 0.0) + 176)), employeeId))
    }

    /** Why a person's manager role cannot be switched off right now ("" when it can): its node still has branches, or its department still holds steps. */
    fun cannotUnmanage(f: Factory, employeeId: String): String {
        val node = managerNodeOf(f, employeeId) ?: return ""
        return cannotUnmanageNode(f, node)
    }

    /** The same question for one manager's node (a person may have a second one in a factory written as text). */
    fun cannotUnmanageNode(f: Factory, node: FactoryNode): String {
        val b = branchesOf(node).size
        if (b > 0) return "Remove its branches first: the department still has $b ${if (b == 1) "branch" else "branches"}."
        val held = departments(f)[node.id]?.own.orEmpty()
        // The web's words (convert.js cannotUnmanage), so the two say the same.
        if (held.isNotEmpty()) return "Its department still holds ${held.size} ${if (held.size == 1) "step" else "steps"}: take ${if (held.size == 1) "it" else "them"} out of its frame first (or use Undo if you just switched this on)."
        return ""
    }

    /**
     * Why someone cannot be removed from the team right now ("" when they
     * can): a manager whose department still holds branches or steps stays,
     * as with its switch (the web's removeEmployee).
     */
    fun cannotRemove(f: Factory, employeeId: String): String {
        val why = cannotUnmanage(f, employeeId)
        if (why.isEmpty()) return ""
        val name = shownName(f.roster.firstOrNull { it.id == employeeId }).ifEmpty { "This person" }
        return "$name runs a department and cannot be removed yet. $why"
    }

    /**
     * Why a step cannot be deleted right now ("" when it can): a manager's
     * node whose department still holds branches or steps. Deleting it would
     * be the switch-off by another door.
     */
    fun cannotDelete(f: Factory, nodeId: String): String {
        val n = f.nodes.firstOrNull { it.id == nodeId }
        if (!isManagerNode(n)) return ""
        // The node being deleted, not the person's first one; and the web's sentence (convert.js cannotDeleteNode).
        val why = cannotUnmanageNode(f, n!!)
        if (why.isEmpty()) return ""
        val person = f.roster.firstOrNull { it.id == n.employeeId }?.let { shownName(it) }?.ifEmpty { null }
        return "${person ?: "This manager"}'s node cannot be deleted yet. $why"
    }

    /** Managers who sit on no node (theirs was deleted): the Add panel offers each again, as the web's palette does. */
    fun managersWithoutNode(f: Factory): List<FactoryMember> =
        f.roster.filter { m -> m.id != MANAGER_ID && m.role == "manager" && f.nodes.none { isManagerNode(it) && it.employeeId == m.id } }

    /** The words on a "Who manages here" choice: someone who is no manager yet "becomes a manager". */
    fun managerChoiceLabel(m: FactoryMember): String = m.name.ifEmpty { "Unnamed" } + if (m.role == "manager") "" else " (becomes a manager)"

    /**
     * What the canvas must hold: every step and every frame (a frame reaches
     * past its steps by its padding, its title and its lanes). Returns left,
     * top, right, bottom over [rects] (x, y, width, height) and [frames].
     */
    fun extent(rects: List<FloatArray>, frames: List<FrameBox>): FloatArray {
        var x0 = Float.MAX_VALUE; var y0 = Float.MAX_VALUE; var x1 = -Float.MAX_VALUE; var y1 = -Float.MAX_VALUE
        for (r in rects) { x0 = minOf(x0, r[0]); y0 = minOf(y0, r[1]); x1 = maxOf(x1, r[0] + r[2]); y1 = maxOf(y1, r[1] + r[3]) }
        for (b in frames) { x0 = minOf(x0, b.x); y0 = minOf(y0, b.y); x1 = maxOf(x1, b.x + b.w); y1 = maxOf(y1, b.y + b.h) }
        return if (x0 == Float.MAX_VALUE) floatArrayOf(0f, 0f, 0f, 0f) else floatArrayOf(x0, y0, x1, y1)
    }

    /** Switch the role off (the caller has checked [cannotUnmanage]): the node is an ordinary step again. */
    fun unmakeManager(f: Factory, employeeId: String): Factory {
        var g = updateMember(f, employeeId) { it.copy(role = null, department = null) }
        for (n in f.nodes.filter { isManagerNode(it) && it.employeeId == employeeId }) {
            g = updateNode(g, n.id) { it.copy(type = "employee", branches = null) }
            // Its Finish is its one way out again, when it had no other.
            val hasOut = g.edges.any { it.source == n.id && it.kind != "note" && it.sourceHandle == "out" }
            if (!hasOut) g = g.copy(edges = g.edges.map { if (it.source == n.id && it.sourceHandle == "finish") it.copy(sourceHandle = "out") else it })
            g = g.copy(edges = g.edges.filterNot { it.source == n.id && it.kind != "note" && it.sourceHandle != "out" })
        }
        return g
    }

    /** Who may manage at this node: everyone but the Director and those who already sit on another manager node. Never an empty choice. */
    fun managerCandidates(f: Factory, nodeId: String): List<FactoryMember> =
        f.roster.filter { m -> m.id != MANAGER_ID && f.nodes.none { isManagerNode(it) && it.id != nodeId && it.employeeId == m.id } }

    /** Someone else manages at this node: they get the role, and whoever did loses it when they sit on no other manager node. */
    fun setManagerOf(f: Factory, nodeId: String, employeeId: String): Factory {
        val node = f.nodes.firstOrNull { it.id == nodeId && isManagerNode(it) } ?: return f
        if (employeeId.isEmpty() || employeeId == node.employeeId || managerCandidates(f, nodeId).none { it.id == employeeId }) return f
        val before = node.employeeId.orEmpty()
        var g = updateNode(f, nodeId) { it.copy(employeeId = employeeId) }
        g = updateMember(g, employeeId) { it.copy(role = "manager", department = it.department?.ifEmpty { null } ?: it.name.ifEmpty { "Department" }, memory = "keep") }
        if (g.nodes.none { isManagerNode(it) && it.employeeId == before }) g = updateMember(g, before) { it.copy(role = null, department = null) }
        return g
    }

    // ─── A manager node's branches (Inspector.jsx) ───

    /** Add a branch to a manager node (the Director's too). The first takes over what the node's "out" led to. */
    fun addBranch(f: Factory, nodeId: String): Factory {
        val n = f.nodes.firstOrNull { it.id == nodeId && it.type == "manager" } ?: return f
        val have = branchesOf(n)
        val b = FactoryBranch(genId("b_"), "Branch " + (have.size + 1))
        val g = updateNode(f, nodeId) { it.copy(branches = have + b) }
        return if (have.isEmpty()) g.copy(edges = g.edges.map { if (it.source == nodeId && it.kind != "note" && it.sourceHandle == "out") it.copy(sourceHandle = b.id, maxRounds = 0) else it }) else g
    }

    fun renameBranch(f: Factory, nodeId: String, branchId: String, name: String) =
        updateNode(f, nodeId) { n -> n.copy(branches = branchesOf(n).map { if (it.id == branchId) it.copy(name = name.take(120)) else it }) }

    /** Delete a branch and its connection; the last one hands what it led to back to the node's "out". */
    fun removeBranch(f: Factory, nodeId: String, branchId: String): Factory {
        val n = f.nodes.firstOrNull { it.id == nodeId } ?: return f
        val left = branchesOf(n).filter { it.id != branchId }
        if (left.size == branchesOf(n).size) return f
        val g = updateNode(f, nodeId) { it.copy(branches = left.ifEmpty { null }) }
        return if (left.isEmpty()) g.copy(edges = g.edges.map { if (it.source == nodeId && it.sourceHandle == branchId) it.copy(sourceHandle = "out") else it })
        else g.copy(edges = g.edges.filterNot { it.source == nodeId && it.sourceHandle == branchId })
    }

    fun canEditFiles(m: FactoryMember) = EDIT_TOOLS.none { it in m.tools.deny }
    fun setCanEditFiles(m: FactoryMember, on: Boolean) = m.copy(tools = m.tools.copy(deny = if (on) m.tools.deny.filter { it !in EDIT_TOOLS } else (m.tools.deny + EDIT_TOOLS).distinct()))

    /** "a, /b ,c" as the web's pinned skills field reads it. */
    fun splitList(v: String, stripSlash: Boolean = false) = v.split(',').map { it.trim().let { s -> if (stripSlash) s.removePrefix("/") else s } }.filter { it.isNotEmpty() }

    // ─── Skills named in text (factory-skills.js findMentions) ───

    private val MENTION = Regex("""(^|[\s(\[{,;"'`])/([a-z0-9][a-z0-9-]*(?::[a-z0-9][a-z0-9-]*)?)(?![\w/:-]|\.\w)""")
    fun findMentions(text: String?): List<String> = MENTION.findAll(text.orEmpty()).map { it.groupValues[2] }.distinct().toList()

    // ─── Tidy the layout (factory-model.js layoutEdges, layoutFactory) ───

    /** Flow connections that read top to bottom: every one except those going back up a loop. */
    fun layoutEdges(f: Factory): List<Pair<String, String>> {
        val out = LinkedHashMap<String, MutableList<FactoryEdge>>().apply { for (n in f.nodes) put(n.id, mutableListOf()) }
        for (e in f.edges) if (e.kind != "note" && e.source in out && e.target in out) out[e.source]!!.add(e)
        for ((k, list) in out) out[k] = list.sortedBy { if (it.maxRounds > 0) 1 else 0 }.toMutableList()
        val state = HashMap<String, Int>()
        val keep = mutableListOf<Pair<String, String>>()
        fun visit(id: String) {
            state[id] = 1
            for (e in out[id].orEmpty()) {
                if (state[e.target] == 1) continue
                keep.add(id to e.target)
                if (e.target !in state) visit(e.target)
            }
            state[id] = 2
        }
        f.nodes.firstOrNull { it.type == "start" }?.let { visit(it.id) }
        for (n in f.nodes) if (n.id !in state) visit(n.id)
        return keep
    }

    /** Top to bottom: layers by longest path from Start, each layer centred, End last. */
    fun layout(f: Factory): Factory {
        val w = 240; val h = 130; val gap = 40
        val dag = LinkedHashMap<String, MutableList<String>>().apply { for (n in f.nodes) put(n.id, mutableListOf()) }
        for ((a, b) in layoutEdges(f)) dag[a]!!.add(b)
        val order = mutableListOf<String>()
        val seen = HashSet<String>()
        fun topo(id: String) { if (!seen.add(id)) return; for (t in dag[id].orEmpty()) topo(t); order.add(id) }
        for (n in f.nodes) topo(n.id)
        order.reverse()
        val layer = HashMap<String, Int>()
        for (id in order) if (id !in layer) layer[id] = 0
        for (id in order) for (t in dag[id].orEmpty()) layer[t] = max(layer[t] ?: 0, layer[id]!! + 1)
        f.nodes.firstOrNull { it.type == "end" }?.let { end ->
            val top = layer.values.maxOrNull() ?: 0
            layer[end.id] = top + if (layer[end.id] == top) 0 else 1
        }
        val pos = HashMap<String, Position>()
        val deps = departments(f)
        val branched = deps.isNotEmpty() || f.nodes.any { branchesOf(it).isNotEmpty() }
        if (!branched) {
            val rows = LinkedHashMap<Int, MutableList<String>>()
            for (n in f.nodes) rows.getOrPut(layer[n.id] ?: 0) { mutableListOf() }.add(n.id)
            for ((l, ids) in rows) {
                val width = ids.size * w + (ids.size - 1) * gap
                ids.forEachIndexed { i, id -> pos[id] = Position(Math.round(-width / 2.0 + i * (w + gap)).toDouble(), (l * (h + gap)).toDouble()) }
            }
            return f.copy(nodes = f.nodes.map { it.copy(position = pos[it.id] ?: Position()) })
        }
        // With managers and branches: each branch gets its own band of columns
        // (a manager's branches side by side inside its band), with room between
        // bands and rows for a frame's padding, its title and the frames nested
        // in it, so a department's frame holds its own steps and nobody else's.
        val nest = (deps.values.maxOfOrNull { it.depth } ?: -1) + 1
        val bandGap = 3 * gap + 60 * nest
        val pitch = h + gap + 50 * nest
        val byId = f.nodes.associateBy { it.id }
        val out = f.edges.filter { it.kind != "note" && it.source in byId && it.target in byId }.groupBy { it.source }
        // The branch each step sits in: walked from the Director's node, each manager's branches in turn (factory-model.js branchTree).
        val at = HashMap<String, Pair<String, String>>()
        val known = HashSet<String>()
        val queue = ArrayDeque<FactoryNode>()
        f.nodes.firstOrNull { isDirectorNode(it) }?.let { queue.addLast(it); known.add(it.id) }
        // Managers Start cannot reach yet are laid out too, after the rest.
        val later = ArrayDeque(f.nodes.filter { isManagerNode(it) })
        while (queue.isNotEmpty() || later.isNotEmpty()) {
            val m = if (queue.isNotEmpty()) queue.removeFirst() else later.removeFirst().takeIf { known.add(it.id) } ?: continue
            val handles = branchesOf(m).map { it.id }.ifEmpty { listOf("out") }
            for (b in handles) {
                val first = out[m.id].orEmpty().firstOrNull { it.sourceHandle == b } ?: continue
                val seen = HashSet<String>(); val stack = ArrayDeque(listOf(first.target))
                while (stack.isNotEmpty()) {
                    val id = stack.removeLast()
                    if (id == m.id || !seen.add(id)) continue
                    val n = byId[id] ?: continue
                    if (n.type == "start" || n.type == "end" || isDirectorNode(n)) continue
                    if (isManagerNode(n)) {
                        if (!known.add(id)) continue
                        at[id] = m.id to b; queue.addLast(n)
                        for (e in out[id].orEmpty()) if (e.sourceHandle == "finish") stack.addLast(e.target)
                        continue
                    }
                    if (id in at) continue
                    at[id] = m.id to b
                    for (e in out[id].orEmpty()) stack.addLast(e.target)
                }
            }
        }
        // A step's band: the branches it sits in, outermost first; a manager's
        // node heads a band of its own (its department), with its branches inside.
        fun pathOf(id: String, guard: Int = 0): List<String> {
            val mine = if (isManagerNode(byId[id])) listOf("dept:$id") else emptyList()
            val (home, b) = at[id] ?: return mine
            if (guard > 50) return mine
            val own = branchesOf(byId[home]).isNotEmpty() || !isDirectorNode(byId[home])
            return (if (own) pathOf(home, guard + 1) + "$home|$b" else pathOf(home, guard + 1)) + mine
        }
        class Band(val own: MutableList<String> = mutableListOf(), val kids: LinkedHashMap<String, Band> = LinkedHashMap(), var width: Double = 0.0, var ownW: Double = 0.0)
        val root = Band()
        for (n in f.nodes) { var band = root; for (k in pathOf(n.id)) band = band.kids.getOrPut(k) { Band() }; band.own.add(n.id) }
        fun rowsOf(b: Band) = b.own.groupBy { layer[it] ?: 0 }
        // A band's own steps take a block of columns of their own, between its
        // inner bands (half of them on each side), so nothing shares a column
        // with a band it is not in.
        fun widthOf(b: Band): Double {
            val kids = b.kids.values.map { widthOf(it) }
            b.ownW = (rowsOf(b).values.maxOfOrNull { it.size * w + (it.size - 1) * gap } ?: 0).toDouble()
            val parts = kids + if (b.ownW > 0) listOf(b.ownW) else emptyList()
            b.width = maxOf(parts.sum() + max(0, parts.size - 1) * bandGap, w.toDouble())
            return b.width
        }
        fun place(b: Band, left: Double) {
            val kids = b.kids.values.toList()
            val parts = kids.sumOf { it.width } + b.ownW + max(0, kids.size + (if (b.ownW > 0) 1 else 0) - 1) * bandGap
            var x = left + (b.width - parts) / 2
            val before = kids.take(kids.size / 2)
            for (k in before) { place(k, x); x += k.width + bandGap }
            if (b.ownW > 0) {
                for ((l, ids) in rowsOf(b)) {
                    val width = ids.size * w + (ids.size - 1) * gap
                    ids.forEachIndexed { i, id -> pos[id] = Position(Math.round(x + (b.ownW - width) / 2 + i * (w + gap)).toDouble(), (l * pitch).toDouble()) }
                }
                x += b.ownW + bandGap
            }
            for (k in kids.drop(kids.size / 2)) { place(k, x); x += k.width + bandGap }
        }
        widthOf(root)
        place(root, -root.width / 2)
        return f.copy(nodes = f.nodes.map { it.copy(position = pos[it.id] ?: Position()) })
    }
}

/**
 * Undo and redo, as the web editor's: up to 100 steps; typing into one field
 * ([key]) within 1.5 seconds is one step, not one per letter.
 */
class EditHistory(private val max: Int = 100) {
    private val past = ArrayDeque<Factory>()
    private val future = ArrayDeque<Factory>()
    private var lastKey = ""
    private var lastAt = 0L

    val canUndo get() = past.isNotEmpty()
    val canRedo get() = future.isNotEmpty()

    /** [prev] is the factory before a change. */
    fun record(prev: Factory, key: String = "", now: Long = System.currentTimeMillis()) {
        val coalesce = key.isNotEmpty() && key == lastKey && now - lastAt < 1500
        lastKey = key; lastAt = now
        if (coalesce) return
        past.addLast(prev)
        if (past.size > max) past.removeFirst()
        future.clear()
    }

    fun undo(cur: Factory): Factory? = past.removeLastOrNull()?.also { future.addLast(cur); lastKey = "" }
    fun redo(cur: Factory): Factory? = future.removeLastOrNull()?.also { past.addLast(cur); lastKey = "" }
    fun clear() { past.clear(); future.clear(); lastKey = "" }
}
