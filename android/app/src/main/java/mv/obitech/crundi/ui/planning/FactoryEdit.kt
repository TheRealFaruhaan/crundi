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
import mv.obitech.crundi.api.model.ViewRow
import mv.obitech.crundi.api.model.ViewTarget
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.roundToInt

// ═══ What the editor offers, as the web's (src/factory-personas.js, factory-model.js, factory-cr.js) ═══

@Serializable data class PersonaTemplate(val key: String, val name: String = "", val memory: String = "keep", val deny: List<String> = emptyList(), val skills: List<String> = emptyList(), val presets: List<String> = emptyList(), val persona: String = "")
@Serializable data class PresetInfo(val key: String, val label: String = "")
/** A model's window by its name ([match], the server's regular expression, case-blind). */
@Serializable data class ModelWindow(val match: String, val window: Long)
/** The Auto-compact sizes the model menu offers, the range a factory file may name, and the models' windows. */
@Serializable data class AutocompactData(
    val sizes: List<Long> = listOf(200_000, 300_000, 400_000, 600_000, 800_000, 1_000_000),
    val min: Long = 100_000,
    val max: Long = 1_000_000,
    val windows: List<ModelWindow> = emptyList(),
)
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
    /** Auto-compact's sizes and each model's window (src/chat-defaults.js, src/chat-models.js): the editor's own when the server sends none. */
    val autocompact: AutocompactData = AutocompactData(),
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

    /** A person's model as a line shows it (Panel.jsx modelLabel): "Opus 4.8, high", "Default model". */
    fun modelLabel(model: String, effort: String = ""): String {
        val m = if (model.isEmpty()) "Default model" else modelOptions(model).firstOrNull { it.first == model }?.second ?: model
        return if (effort.isNotEmpty()) "$m, $effort" else m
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
    fun canConnect(f: Factory, source: String, handle: String, target: String, onward: Boolean = false): Boolean {
        val s = f.nodes.firstOrNull { it.id == source } ?: return false
        val t = f.nodes.firstOrNull { it.id == target } ?: return false
        if (source == target) return false
        if (handle == "note") return s.type in AGENTS && t.type in AGENTS
        if (handle !in outputsOf(s) || t.type == "start") return false
        // A manager finishes to the manager it reports to, or with [onward] on to a step of that manager's
        // branch ([finishTargets]); only the Director's Finish reaches End.
        if (handle == "finish") return if (isManagerNode(s)) target in finishTargets(f, source, onward) else t.type == "end"
        if (t.type == "end") return false
        return true
    }

    /** An output already leads to that very step (a note's: from one person to the other): led there again, it is no edit. */
    fun connected(f: Factory, source: String, handle: String, target: String): Boolean =
        f.edges.any { it.source == source && it.target == target && if (handle == "note") it.kind == "note" else it.kind != "note" && it.sourceHandle == handle }

    /**
     * Connect, as the web: a flow output leads to one place, so its old
     * connection goes; one that closes a loop gets a round limit of 3 (a loop
     * without one cannot run). Null when it may not connect. The flag: it got
     * that limit.
     */
    fun connect(f: Factory, source: String, handle: String, target: String, onward: Boolean = false): Pair<Factory, Boolean>? {
        if (!canConnect(f, source, handle, target, onward)) return null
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
     * Every manager's department, as the web's (convert.js departments, F171): who is in which is the server's
     * walk ([walkTree], branchTree): each manager's branches as it finds them (a manager without branches has
     * the one branch "out", and a manager met in a branch takes only its Finish onward there). Managers not
     * wired in yet are walked as roots of their own (loose), so a department has its frame from the moment
     * someone is made a manager. The Director has none: its department is the whole factory.
     */
    fun departments(f: Factory): Map<String, Department> {
        val tree = walkTree(f, loose = true)
        val nodes = f.nodes.associateBy { it.id }
        val own = LinkedHashMap<String, LinkedHashSet<String>>()
        val inner = LinkedHashMap<String, MutableList<String>>()
        for (m in f.nodes.filter { isManagerNode(it) }) {
            val mine = LinkedHashSet<String>(); val inside = mutableListOf<String>()
            for (b in tree.managers[m.id]?.branches.orEmpty()) for (id in b.nodes) {
                mine.add(id)
                if (isManagerNode(nodes[id]) && tree.managers[id]?.parent == m.id) inside.add(id)
            }
            own[m.id] = mine; inner[m.id] = inside
        }
        val parent = own.keys.mapNotNull { id -> tree.managers[id]?.parent?.takeIf { it in own }?.let { id to it } }.toMap()
        fun depthOf(id: String, guard: Int = 0): Int = parent[id]?.takeIf { guard < 20 }?.let { 1 + depthOf(it, guard + 1) } ?: 0
        val depth = own.keys.associateWith { depthOf(it) }
        // Everything in an inner department is in the outer one too (deepest first).
        val members = own.mapValues { (id, mine) -> LinkedHashSet<String>().apply { add(id); addAll(mine) } }
        for (id in own.keys.sortedByDescending { depth[it] ?: 0 }) parent[id]?.let { p -> members[p]?.addAll(members[id].orEmpty()) }
        return own.keys.associateWith { id -> Department(id, own[id]!!, inner[id]!!, parent[id].orEmpty(), depth[id] ?: 0, members[id]!!) }
    }

    /** The innermost department a step is drawn in ("" when none). */
    /** Where a person works (Panel.jsx homeOfPerson): their department's node ("" the Director's; null not in the flow), whom they report to, and its name. */
    data class PersonHome(val dept: String?, val parent: String, val name: String) { val inFlow get() = dept != null }

    fun homeOfPerson(f: Factory, rosterId: String): PersonHome {
        val own = f.nodes.firstOrNull { isManagerNode(it) && it.employeeId == rosterId }
        val step = own ?: f.nodes.firstOrNull { it.type == "employee" && it.employeeId == rosterId } ?: return PersonHome(null, "", "Not in the flow")
        val tree = walkTree(f)
        if (own != null) return PersonHome(own.id, tree.managers[own.id]?.parent.orEmpty(), "")
        val home = homeOf(departments(f), step.id)
        return PersonHome(home, home.ifEmpty { tree.director }, if (home.isNotEmpty()) frameName(f, home) else "Director's department")
    }

    fun homeOf(deps: Map<String, Department>, id: String): String = deps.values.filter { id in it.members }.maxByOrNull { it.depth }?.id.orEmpty()

    /** A frame's title: the department's name and its manager ("Mobile · Mobile lead"), once when they are the same word. */
    fun frameTitle(f: Factory, managerNodeId: String): String {
        val m = f.roster.firstOrNull { it.id == f.nodes.firstOrNull { n -> n.id == managerNodeId }?.employeeId }
        val name = shownName(m)
        val dept = m?.department?.ifEmpty { null } ?: name.ifEmpty { "Department" }
        return if (name.isEmpty() || dept.trim().equals(name.trim(), ignoreCase = true)) dept else "$dept · $name"
    }

    /** A department's name, its frame's title ("Web shell"): the department, else its manager's name. */
    fun frameName(f: Factory, managerNodeId: String): String {
        val m = f.roster.firstOrNull { it.id == f.nodes.firstOrNull { n -> n.id == managerNodeId }?.employeeId }
        return m?.department?.trim()?.ifEmpty { null } ?: shownName(m).ifEmpty { "Department" }
    }

    /**
     * The line under a frame's title (the build spec's 3.3.3): its manager,
     * its branches when it has any, and how many people work in it, the
     * manager included, and whoever answers its decisions ("Web lead, 3 branches, 5 people"; convert.js frameSub).
     */
    fun frameLine(f: Factory, d: Department): String {
        val node = f.nodes.firstOrNull { it.id == d.id }
        val who = f.roster.firstOrNull { it.id == node?.employeeId }?.let { shownName(it) } ?: "Nobody assigned"
        val b = branchesOf(node).size
        val people = d.members.flatMap { id ->
            val n = f.nodes.firstOrNull { it.id == id }
            listOfNotNull(rosterOfNode(n).ifEmpty { null }, n?.takeIf { it.type == "decision" }?.decision?.answeredBy?.ifEmpty { null })
        }.toSet().size
        return listOfNotNull(
            who.ifEmpty { null },
            if (b > 0) "$b branch${if (b == 1) "" else "es"}" else null,
            "$people ${if (people == 1) "person" else "people"}",
        ).joinToString(", ")
    }

    // ─── Making and unmaking a manager (Roster.jsx's switch and the step's: one path) ───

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
        if (b > 0) return "Remove its branches first: the department still has $b ${if (b == 1) "branch" else "branches"}"
        val held = departments(f)[node.id]?.own.orEmpty()
        // The web's words (convert.js cannotUnmanage), so the two say the same.
        if (held.isNotEmpty()) return "Its department still holds ${held.size} ${if (held.size == 1) "step" else "steps"}: take ${if (held.size == 1) "it" else "them"} out of its frame first (or use Undo if you just switched this on)"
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
        return "$name runs a department and cannot be removed yet. $why."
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
        return "${person ?: "This manager"}'s node cannot be deleted yet. $why."
    }

    /** Managers who sit on no node (theirs was deleted): the Add panel offers each again, as the web's palette does. */
    fun managersWithoutNode(f: Factory): List<FactoryMember> =
        f.roster.filter { m -> m.id != MANAGER_ID && m.role == "manager" && f.nodes.none { isManagerNode(it) && it.employeeId == m.id } }

    /** The words on a "Who manages here" choice: someone who is no manager yet "becomes a manager". */
    fun managerChoiceLabel(m: FactoryMember): String = m.name.ifEmpty { "Unnamed" } + if (m.role == "manager") "" else " (becomes a manager)"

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
    /** Can run commands: Bash is not among the tools never allowed. */
    fun setCanRun(m: FactoryMember, on: Boolean) = m.copy(tools = m.tools.copy(deny = if (on) m.tools.deny.filter { it != "Bash" } else (m.tools.deny + "Bash").distinct()))
    fun setCanEditFiles(m: FactoryMember, on: Boolean) = m.copy(tools = m.tools.copy(deny = if (on) m.tools.deny.filter { it !in EDIT_TOOLS } else (m.tools.deny + EDIT_TOOLS).distinct()))

    /** "a, /b ,c" as the web's pinned skills field reads it. */
    fun splitList(v: String, stripSlash: Boolean = false) = v.split(',').map { it.trim().let { s -> if (stripSlash) s.removePrefix("/") else s } }.filter { it.isNotEmpty() }

    // ─── Skills named in text (factory-skills.js findMentions) ───

    private val MENTION = Regex("""(^|[\s(\[{,;"'`])/([a-z0-9][a-z0-9-]*(?::[a-z0-9][a-z0-9-]*)?)(?![\w/:-]|\.\w)""")
    fun findMentions(text: String?): List<String> = MENTION.findAll(text.orEmpty()).map { it.groupValues[2] }.distinct().toList()

    // ─── Auto-compact for a person (the build spec's 3.3.5, O10) ───

    /** The server keeps Auto-compact per person (src/client-version.js). */
    const val AUTOCOMPACT = "factory-autocompact"
    /** A manager's Finish may lead on to a step of its parent's branch. */
    const val FINISH_ONWARD = "factory-finish-onward"

    /** The person's size in tokens, or null for Auto (absent, "auto", or anything out of range). */
    fun autocompactOf(m: FactoryMember?, data: AutocompactData = AutocompactData()): Long? {
        val p = m?.autocompact ?: return null
        val n = if (p.isString) p.content.trim().toLongOrNull() else p.content.toDoubleOrNull()?.toLong()
        return n?.takeIf { it in data.min..data.max }
    }

    /** "Auto", or the size as the model menu writes it ("400k", "1M"). */
    fun autocompactWord(n: Long?): String = if (n == null) "Auto" else mv.obitech.crundi.ui.ds.DsContext.size(n)

    /**
     * A model's window: the server's (GET /api/factories/get modelWindows, by alias or full id), else the
     * bundled table's, else 0 (not known: the list is not capped).
     */
    fun windowOf(model: String, server: Map<String, Long>, data: AutocompactData): Long {
        val id = model.trim().ifEmpty { "default" }
        server[id]?.let { return it }
        for (w in data.windows) if (runCatching { Regex(w.match, RegexOption.IGNORE_CASE).containsMatchIn(id) }.getOrDefault(false)) return w.window
        return 0
    }

    /**
     * The sizes offered for a person (O10): the model menu's, up to their model's [window] (0: all), with the
     * size their file names put in its place when the list does not have it.
     */
    fun autocompactChoices(current: Long?, window: Long, sizes: List<Long>): List<Long> {
        val list = sizes.filter { window <= 0 || it <= window }.toMutableList()
        if (current != null) list.add(current)
        return list.distinct().sorted()
    }

    /**
     * Set a person's Auto-compact: a size, or Auto ([n] null). Auto goes to the server as "auto" where the
     * person had a size (it keeps Auto as the field absent); a person who never had one keeps none, so their
     * part of the file stays as it was.
     */
    fun setAutocompact(f: Factory, id: String, n: Long?): Factory = updateMember(f, id) { m ->
        m.copy(autocompact = when {
            n != null -> kotlinx.serialization.json.JsonPrimitive(n)
            m.autocompact == null -> null
            else -> kotlinx.serialization.json.JsonPrimitive("auto")
        })
    }

    /** The line under the Auto-compact field (3.3.5). */
    fun autocompactHint(m: FactoryMember): String = "When this person's chat compacts its conversation. Auto uses Claude Code's setting for ${if (m.model.isEmpty()) "the default model" else modelLabel(m.model)}."

    /** A size as the Auto-compact menu's row value says it: "200,000 tokens". */
    fun tokensLong(n: Long): String = "%,d".format(java.util.Locale.US, n) + " tokens"

    // ─── Where each step works (factory-model.js branchTree) ───

    /**
     * The branch each step works in: its manager's node (or the Director's) and the branch's handle ("out" for
     * a node without branches). Walked from the Director's node, each manager's branches in turn: a manager met
     * on the way works in that branch and is passed by its Finish, so the steps after a Finish that leads on
     * are its parent's. Managers Start cannot reach yet come after the rest.
     */
    fun branchAt(f: Factory): Map<String, Pair<String, String>> {
        val byId = f.nodes.associateBy { it.id }
        val out = f.edges.filter { it.kind != "note" && it.source in byId && it.target in byId }.groupBy { it.source }
        val at = LinkedHashMap<String, Pair<String, String>>()
        val known = HashSet<String>()
        val queue = ArrayDeque<FactoryNode>()
        f.nodes.firstOrNull { isDirectorNode(it) }?.let { queue.addLast(it); known.add(it.id) }
        val later = ArrayDeque(f.nodes.filter { isManagerNode(it) })
        while (queue.isNotEmpty() || later.isNotEmpty()) {
            val m = if (queue.isNotEmpty()) queue.removeFirst() else later.removeFirst().takeIf { known.add(it.id) } ?: continue
            val handles = branchesOf(m).map { it.id }.ifEmpty { listOf("out") }
            for (b in handles) {
                val first = out[m.id].orEmpty().firstOrNull { it.sourceHandle == b } ?: continue
                val seen = HashSet<String>(); val stack = ArrayDeque(listOf(first.target))
                while (stack.isNotEmpty()) {
                    val id = stack.removeFirst()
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
        return at
    }

    // ─── Where a Finish may go (the build spec's 3.3.6) ───

    /**
     * Where [nodeId]'s Finish may lead (convert.js finishTargets). The Director's: End. A manager's: its
     * parent's node, and with [onward] (the server has 'factory-finish-onward') any step of its parent's
     * same branch that is not of its own department, Start and End aside. A manager the walk does not place
     * yet (not wired in) keeps the old rule: any manager's node.
     */
    fun finishTargets(f: Factory, nodeId: String, onward: Boolean): Set<String> {
        val node = f.nodes.firstOrNull { it.id == nodeId } ?: return emptySet()
        if (node.type != "manager") return emptySet()
        if (isDirectorNode(node)) return f.nodes.filter { it.type == "end" }.map { it.id }.toSet()
        val at = branchAt(f)
        val home = at[nodeId] ?: return f.nodes.filter { it.type == "manager" && it.id != nodeId }.map { it.id }.toSet()
        val out = linkedSetOf(home.first)
        if (!onward) return out
        val own = departments(f)[nodeId]?.members.orEmpty()
        for ((id, b) in at) {
            if (id == nodeId || b != home || id in own) continue
            val n = f.nodes.firstOrNull { it.id == id } ?: continue
            if (n.type == "start" || n.type == "end") continue
            out.add(id)
        }
        return out
    }

    /** The node [managerNodeId] reports to: its parent's (the Director's, or the manager above), null when not wired in. */
    fun parentOf(f: Factory, managerNodeId: String): FactoryNode? = branchAt(f)[managerNodeId]?.let { (home, _) -> f.nodes.firstOrNull { it.id == home } }

    /**
     * Where a manager's Finish leads, in words (3.3.6): "Director" when it goes straight back, else the next
     * steps of its parent's branch up to the next decision ("Web tester, then Approved? in the Director's
     * branch"), and "…" when more follow. "Nowhere yet" when it is not connected.
     */
    fun finishWords(f: Factory, managerNodeId: String): String {
        val fin = f.edges.firstOrNull { it.source == managerNodeId && it.sourceHandle == "finish" && it.kind != "note" }
        val t = fin?.let { e -> f.nodes.firstOrNull { it.id == e.target } } ?: return "Nowhere yet"
        val parent = parentOf(f, managerNodeId)
        if (t.type == "manager" && (parent == null || t.id == parent.id)) return nodeName(f, t)
        val names = mutableListOf(nodeName(f, t))
        var cur = t
        var more = false
        val seen = hashSetOf(t.id)
        while (cur.type != "decision") {
            val next = f.edges.filter { it.source == cur.id && it.kind != "note" }.mapNotNull { e -> f.nodes.firstOrNull { it.id == e.target } }
            val n = next.singleOrNull() ?: break
            if (n.type == "manager" || n.type == "end" || !seen.add(n.id)) break
            if (names.size >= 3) { more = true; break }
            names.add(nodeName(f, n)); cur = n
        }
        val whose = when {
            parent == null -> ""
            isDirectorNode(parent) -> " in the Director's branch"
            else -> " in " + nodeName(f, parent) + "'s branch"
        }
        return names.first() + names.drop(1).joinToString("") { ", then $it" } + (if (more) ", then …" else "") + whose
    }

    /**
     * "Add a step after the Finish" (3.3.6): a new employee step between [managerNodeId]'s Finish and where it
     * led, the Finish keeping its connection (it cannot be deleted) and the new step leading on. The new step's
     * id comes back with the factory; null when [managerNodeId] is not a manager's node.
     */
    fun addStepAfterFinish(f: Factory, managerNodeId: String): Pair<Factory, String>? {
        val m = f.nodes.firstOrNull { it.id == managerNodeId && isManagerNode(it) } ?: return null
        val fin = f.edges.firstOrNull { it.source == m.id && it.sourceHandle == "finish" && it.kind != "note" }
        val target = fin?.let { e -> f.nodes.firstOrNull { it.id == e.target } }
        val at = if (target != null) Position((m.position.x + target.position.x) / 2 + 120, max(m.position.y, target.position.y) + 96) else Position(m.position.x + 320, m.position.y)
        val n = newNode("employee:", snap(at))
        var g = f.copy(nodes = f.nodes + n)
        g = if (fin != null) updateEdge(g, fin.id) { it.copy(target = n.id) } else g.copy(edges = g.edges + FactoryEdge(genId("e_"), "flow", m.id, "finish", n.id))
        if (target != null) g = g.copy(edges = g.edges + FactoryEdge(genId("e_"), "flow", n.id, "out", target.id))
        return g to n.id
    }

    // ─── A manager's branches in its panel (3.3.4) ───

    /** One row of the Branches list: the branch, its first step, who works in it, its loop limit, and its first error. */
    data class BranchRow(val id: String, val name: String, val first: String?, val people: Int, val maxRounds: Int, val error: String)

    fun branchRows(f: Factory, nodeId: String, errors: List<mv.obitech.crundi.api.model.FactoryIssue> = emptyList()): List<BranchRow> {
        val node = f.nodes.firstOrNull { it.id == nodeId } ?: return emptyList()
        val at = branchAt(f)
        val deps = departments(f)
        return branchesOf(node).map { b ->
            val inIt = at.filter { it.value == (nodeId to b.id) }.keys
            // Everyone at work in it, the departments inside it included.
            val all = inIt.flatMap { id -> deps[id]?.members ?: setOf(id) }.toSet()
            val people = all.mapNotNull { id -> f.nodes.firstOrNull { it.id == id }?.let { rosterOfNode(it) }?.ifEmpty { null } }.toSet().size
            val limit = f.edges.filter { it.kind != "note" && it.source in all && it.maxRounds > 0 }.maxOfOrNull { it.maxRounds } ?: 0
            val first = f.edges.firstOrNull { it.source == nodeId && it.sourceHandle == b.id && it.kind != "note" }
            val err = errors.firstOrNull { e -> (e.nodeId != null && e.nodeId in inIt) || e.nodeIds.any { it in inIt } || (e.edgeId != null && e.edgeId == first?.id) }?.message.orEmpty()
            BranchRow(b.id, b.name.ifEmpty { "Branch" }, first?.id, people, limit, err)
        }
    }

    /** The right-hand words of a branch row: "2 people, loop max 3", "1 person", "Nobody yet". */
    fun branchWords(r: BranchRow): String =
        (if (r.people == 0) "Nobody yet" else "${r.people} ${if (r.people == 1) "person" else "people"}") + if (r.maxRounds > 0) ", loop max ${r.maxRounds}" else ""

    // ─── The Team tree (3.3.2) ───

    /** A group of the Team tree: a department ([id] its manager's node; "" the Director's) and its people, manager first. */
    data class TeamGroup(val id: String, val name: String, val people: List<FactoryMember>)

    /**
     * The team by department, as the editor's left column shows it: the Director's department first (the
     * Director and everyone who works in no department, or nowhere yet), then each department in the order
     * of its manager's node, its manager first. A person working in several is in the innermost one of their
     * first step.
     */
    fun teamGroups(f: Factory): List<TeamGroup> {
        val deps = departments(f)
        val home = LinkedHashMap<String, String>()
        for (n in f.nodes) {
            val who = rosterOfNode(n).ifEmpty { null } ?: continue
            if (who in home) continue
            home[who] = if (isManagerNode(n)) n.id else homeOf(deps, n.id)
        }
        val order = listOf("") + f.nodes.filter { isManagerNode(it) && it.id in deps }.map { it.id }
        return order.map { d ->
            val people = f.roster.filter { (home[it.id] ?: "") == d }
            val mgr = f.nodes.firstOrNull { it.id == d }?.employeeId
            TeamGroup(d, if (d.isEmpty()) "Director's department" else frameName(f, d), people.sortedBy { if (it.id == MANAGER_ID || it.id == mgr) 0 else 1 })
        }
    }

    // ─── The read view's tree (3.3.8, rows of 1.5.3) ───

    /** One manager's branches as factory-model.js branchTree walks them: each branch's steps in the walk's order. */
    class WalkBranch(val id: String, val name: String, val nodes: MutableList<String> = mutableListOf())
    class WalkManager(val nodeId: String, val rosterId: String, val parent: String?, val parentBranch: String, val branches: MutableList<WalkBranch> = mutableListOf())
    /** The walk: the Director's node, every manager by node id (the Director's first), each step's (home, branch), and whether the factory uses managers or branches. */
    class WalkTree(val director: String, val managers: Map<String, WalkManager>, val nodeBranch: Map<String, Pair<String, String>>, val uses: Boolean)

    /**
     * factory-model.js branchTree, step for step (a stack, so a branch's steps come in the server's order).
     * [loose] (branchTree's opts.loose): a manager the Director's walk does not reach (not wired in yet) is
     * walked as a root of its own, so its department is there while it is being drawn.
     */
    fun walkTree(f: Factory, loose: Boolean = false): WalkTree {
        val byId = f.nodes.associateBy { it.id }
        val out = f.edges.filter { it.kind != "note" && it.source in byId && it.target in byId }.groupBy { it.source }
        val managers = LinkedHashMap<String, WalkManager>()
        val nodeBranch = HashMap<String, Pair<String, String>>()
        val uses = f.nodes.any { it.type == "manager" && (!it.employeeId.isNullOrEmpty() || branchesOf(it).isNotEmpty()) }
        val dir = f.nodes.firstOrNull { isDirectorNode(it) }
        if (dir == null && !loose) return WalkTree("", managers, nodeBranch, uses)
        val queue = ArrayDeque<FactoryNode>()
        if (dir != null) { managers[dir.id] = WalkManager(dir.id, MANAGER_ID, null, ""); queue.addLast(dir) }
        fun walk() { while (queue.isNotEmpty()) {
            val m = queue.removeFirst()
            val info = managers.getValue(m.id)
            val list = branchesOf(m).map { it.id to it.name }.ifEmpty { listOf("out" to "") }
            for ((bid, bname) in list) {
                val br = WalkBranch(bid, bname).also { info.branches.add(it) }
                val first = out[m.id].orEmpty().firstOrNull { it.sourceHandle == bid } ?: continue
                val seen = HashSet<String>(); val stack = ArrayList(listOf(first.target))
                while (stack.isNotEmpty()) {
                    val id = stack.removeAt(stack.size - 1)
                    if (id == m.id || !seen.add(id)) continue
                    val n = byId.getValue(id)
                    if (n.type == "manager") {
                        if (id in managers) continue
                        managers[id] = WalkManager(id, rosterOfNode(n), m.id, bid)
                        nodeBranch[id] = m.id to bid; br.nodes.add(id); queue.addLast(n)
                        for (e in out[id].orEmpty()) if (e.sourceHandle == "finish") stack.add(e.target)
                        continue
                    }
                    if (n.type == "end" || n.type == "start") continue
                    val at = nodeBranch[id]
                    if (at != null && at != (m.id to bid)) continue
                    nodeBranch[id] = m.id to bid; br.nodes.add(id)
                    for (e in out[id].orEmpty()) stack.add(e.target)
                }
            }
        } }
        walk()
        if (loose) for (n in f.nodes) {
            if (n.type != "manager" || n.employeeId.isNullOrEmpty() || n.id in managers || n.id in nodeBranch) continue
            managers[n.id] = WalkManager(n.id, rosterOfNode(n), null, "")
            queue.addLast(n)
            walk()
        }
        return WalkTree(dir?.id.orEmpty(), managers, nodeBranch, uses)
    }

    /** The server's rows when it sends them (GET /api/factories/get `tree`), else the same worked out here. */
    fun treeRows(f: Factory, answer: kotlinx.serialization.json.JsonObject?): List<ViewRow> {
        val sent = answer?.get("tree") as? kotlinx.serialization.json.JsonArray
        if (sent != null) runCatching { return CrundiJson.decodeFromJsonElement(kotlinx.serialization.builtins.ListSerializer(ViewRow.serializer()), sent) }
        return definitionTree(f)
    }

    /**
     * The definition as a tree, src/factory-view.js definitionTree's rows for a server without `tree`: the
     * Director, then its branches in its fork's order; a branch that leads to a department is the department's
     * row, with its manager, its own branches in order and, when its Finish leads on, its "After Finish" row.
     * A branch's line names its people in the order of its steps.
     */
    fun definitionTree(f: Factory): List<ViewRow> {
        val tree = walkTree(f).managers
        val rows = mutableListOf<ViewRow>()
        val dir = f.nodes.firstOrNull { isDirectorNode(it) } ?: return rows
        val byId = f.nodes.associateBy { it.id }
        val roster = f.roster.associateBy { it.id }
        val out = HashMap<String, FactoryEdge>().apply { for (e in f.edges) if (e.kind != "note") put(e.source + "|" + e.sourceHandle.ifEmpty { "out" }, e) }
        fun who(id: String) = shownName(roster[id]).ifEmpty { if (id == MANAGER_ID) "Director" else id }
        fun label(n: FactoryNode?) = if (n == null) "" else shownLabel(n).ifEmpty { who(rosterOfNode(n)) }.ifEmpty { n.type }
        fun deptName(id: String) = byId[id]?.let { n -> roster[rosterOfNode(n)]?.department?.ifEmpty { null } ?: label(n) }.orEmpty()
        fun plural(n: Int, one: String, many: String) = "$n ${if (n == 1) one else many}"
        fun deptOf(home: String, b: String) = out["$home|$b"]?.let { byId[it.target] }?.takeIf { it.type == "manager" && !it.employeeId.isNullOrEmpty() }?.id
        fun people(home: String, b: String): List<String> {
            val names = mutableListOf<String>()
            for (x in tree[home]?.branches?.firstOrNull { it.id == b }?.nodes.orEmpty()) {
                val n = byId[x] ?: continue
                val w = if (n.type == "manager") "" else rosterOfNode(n)
                if (w.isNotEmpty() && who(w) !in names) names.add(who(w))
            }
            return names
        }
        fun headcount(id: String): Int {
            val set = hashSetOf(rosterOfNode(byId[id]))
            fun walk(x: String) {
                for (b in tree[x]?.branches.orEmpty()) for (y in b.nodes) {
                    rosterOfNode(byId[y]).takeIf { it.isNotEmpty() }?.let { set.add(it) }
                    if (y != x && y in tree) walk(y)
                }
            }
            walk(id)
            return set.size
        }
        // The route that sends a department a new round after its Finish led on (routeBack).
        fun routeBack(id: String): Pair<FactoryEdge, String>? {
            val m = tree[id] ?: return null
            val inside = hashSetOf(id)
            fun walk(x: String) { for (b in tree[x]?.branches.orEmpty()) for (y in b.nodes) if (inside.add(y) && y in tree) walk(y) }
            walk(id)
            val e = f.edges.firstOrNull { it.kind != "note" && it.target == id && it.source !in inside && it.source != m.parent } ?: return null
            val src = byId[e.source]
            val ans = if (src?.type != "decision") "" else when (e.sourceHandle) { "yes" -> "yes"; "no" -> "no"; else -> src.decision?.options?.firstOrNull { it.id == e.sourceHandle }?.label.orEmpty() }
            return e to if (ans.isNotEmpty()) "a $ans sends a new round" else "it can send a new round"
        }
        fun row(id: String, parent: String, level: Int, kind: String, icon: String, name: String, sub: String = "", k: String = "", node: String) =
            ViewRow(id, parent, level, kind, icon, name, k, sub, open = true, target = ViewTarget(nodeId = node))
        fun branchRows(home: String, parent: String, level: Int) {
            for (b in branchesOf(byId[home])) {
                val d = deptOf(home, b.id)
                if (d == null) {
                    val names = people(home, b.id)
                    val e = out["$home|${b.id}"]
                    val sub = if (names.size > 1) names.dropLast(1).joinToString(", ") + ", then " + names.last() else names.firstOrNull().orEmpty()
                    rows.add(row("branch:$home/${b.id}", parent, level, "branch", "branch", b.name.ifEmpty { b.id }, sub, node = e?.target ?: home))
                    continue
                }
                val rid = "dept:$d"
                val whoId = rosterOfNode(byId[d])
                val own = branchesOf(byId[d])
                rows.add(row(rid, parent, level, "department", "crown", deptName(d),
                    listOfNotNull(who(whoId).ifEmpty { null }, if (own.isNotEmpty()) plural(own.size, "branch", "branches") else null, plural(headcount(d), "person", "people")).joinToString(", "), node = d))
                rows.add(row("mgr:$d", rid, level + 1, "manager", "crown", who(whoId), k = "manager", node = d))
                branchRows(d, rid, level + 1)
                // Its Finish leads on (afterOf): the step it leads to, the next one, and the route back.
                val m = tree[d]
                val fin = out["$d|finish"]
                if (m?.parent != null && fin != null && fin.target != m.parent) {
                    val target = byId[fin.target]
                    val on = out["${fin.target}|out"]
                    val next = if (on != null && on.target != m.parent) byId[on.target] else null
                    val back = routeBack(d)
                    val then = listOfNotNull(next?.let { "then " + label(it) }, back?.let { (e, words) -> words + if (e.maxRounds > 0) " (max ${e.maxRounds})" else "" }).joinToString(", ")
                    rows.add(row("after:$d", rid, level + 1, "after", "flask", "After Finish: " + label(target), then.replaceFirstChar { it.uppercase() }, node = fin.target))
                }
            }
        }
        val bs = branchesOf(dir)
        rows.add(row("dir", "", 0, "director", "crown", who(MANAGER_ID),
            listOfNotNull(if (bs.isNotEmpty()) plural(bs.size, "branch", "branches") else null, plural(f.roster.size, "person", "people")).joinToString(", "), node = dir.id))
        branchRows(dir.id, "dir", 1)
        return rows
    }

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

    /**
     * Tidy the layout, as factory-model.js layoutFactory: without managers or branches, top to bottom, layers by
     * the longest path from Start, each layer centred, End last; with them, by department ([TidyByDepartment],
     * layoutDepartments). Always the open sizes, whatever is closed on a canvas, and the widths the server guesses
     * from the words (layoutWidthOf), never drawn ones, so every client's Tidy gives the very same positions.
     */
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
        val tree = walkTree(f)
        if (!tree.uses || tree.director.isEmpty()) {
            val rows = LinkedHashMap<Int, MutableList<String>>()
            for (n in f.nodes) rows.getOrPut(layer[n.id] ?: 0) { mutableListOf() }.add(n.id)
            for ((l, ids) in rows) {
                val width = ids.size * w + (ids.size - 1) * gap
                ids.forEachIndexed { i, id -> pos[id] = Position(Math.round(-width / 2.0 + i * (w + gap)).toDouble(), (l * (h + gap)).toDouble()) }
            }
            return f.copy(nodes = f.nodes.map { it.copy(position = pos[it.id] ?: Position()) })
        }
        val tidy = TidyByDepartment(f, tree).positions
        return f.copy(nodes = f.nodes.map { n -> n.copy(position = tidy[n.id] ?: Position()) })
    }
}

/**
 * Tidy with departments: factory-model.js layoutDepartments, step for step, so the app's Tidy gives the
 * positions the server's and the web's do (docs/build/redesign-7a.md 3.3.3). Each department compact in its
 * frame (its manager on top, its branches side by side under it, each branch's steps top to bottom, the
 * departments inside it the same way) with room on its right for its returns' lanes; the steps after a
 * department's Finish in a column to its right. The Director heads the factory with End beside it; its
 * branches holding a department stand in a column on the left, its own steps stacked on the right. Each
 * department keeps room for its small box too, so closing one never stacks steps. A position is a node's top
 * left, centred in its 200 slot by the width the server guesses from its words (layoutWidthOf).
 */
private class TidyByDepartment(val f: Factory, val tree: FactoryEdit.WalkTree) {
    companion object {
        const val W = 200.0; const val H = 56.0; const val GX = 48.0; const val GY = 56.0; const val PAD = 16.0; const val HEAD = 44.0
        const val LANE = 24.0; const val LANE0 = 24.0; const val CLOSED_W = 400.0; const val CLOSED_H = 118.0
        const val DIR_GAP = 72.0; const val BLOCK_GAP = 64.0; const val ROW_GAP = 32.0; const val BUS = 112.0
    }

    private interface Block { val w: Double; val h: Double; fun place(x: Double, y: Double) }

    private val byId = f.nodes.associateBy { it.id }
    private val pos = HashMap<String, Position>()
    private fun at(x: Double, y: Double) = Position(Math.round(x).toDouble(), Math.round(y).toDouble())
    private fun isDept(id: String) = byId[id].let { n -> n != null && n.type == "manager" && !n.employeeId.isNullOrEmpty() && id in tree.managers }
    private fun keyOf(at: Pair<String, String>) = at.first + "|" + at.second
    // The order things were found walking the flow, so a layer keeps the flow's own order.
    private val rank = LinkedHashMap<String, Int>().apply { for (m in tree.managers.values) for (b in m.branches) for (id in b.nodes) if (id !in this) put(id, size) }
    private val byRank = Comparator<String> { a, b -> (rank[a] ?: 1_000_000_000).compareTo(rank[b] ?: 1_000_000_000) }
    private val items = LinkedHashMap<String, MutableList<String>>()
    private val loose = mutableListOf<String>()
    private val keep = FactoryEdit.layoutEdges(f).map { (a, b) -> "$a>$b" }.toSet()
    private val flows = f.edges.filter { it.kind != "note" && it.source in byId && it.target in byId }

    init {
        for (n in f.nodes) {
            if (n.id == tree.director || n.type == "start" || n.type == "end") continue
            val at = tree.nodeBranch[n.id]
            if (at == null) { loose.add(n.id); continue }
            items.getOrPut(keyOf(at)) { mutableListOf() }.add(n.id)
        }
        for ((k, list) in items) items[k] = list.sortedWith(byRank).toMutableList()
    }

    /** The item of a branch that holds a node: the node, or the department inside the branch that holds it. */
    private fun repIn(key: String, id: String): String? {
        var x = id
        repeat(80) {
            val at = tree.nodeBranch[x] ?: return null
            if (keyOf(at) == key) return x
            x = at.first
        }
        return null
    }

    /** The departments a node is in, innermost first (a manager is in its own). */
    private fun chain(id: String): List<String> {
        val out = if (isDept(id)) mutableListOf(id) else mutableListOf()
        var at = tree.nodeBranch[id]; var guard = 0
        while (at != null && guard < 80) { if (isDept(at.first)) out.add(at.first); at = tree.nodeBranch[at.first]; guard++ }
        return out
    }
    private fun common(a: String, b: String): String { val cb = chain(b).toSet(); return chain(a).firstOrNull { it in cb }.orEmpty() }
    /** A department's lanes: the connections back up inside it (its returns, its loops). */
    private fun lanesOf(m: String) = flows.count { e -> e.sourceHandle != "finish" && (e.target == m || "${e.source}>${e.target}" !in keep) && common(e.source, e.target) == m }

    /** The width the server guesses for a node from its words (layoutWidthOf, nothing measured). */
    private fun widthOf(n: FactoryNode): Double {
        val who = f.roster.firstOrNull { it.id == (if (n.type == "manager") n.employeeId?.ifEmpty { null } ?: FactoryEdit.MANAGER_ID else n.employeeId) }
        val words = when (n.type) {
            "employee", "manager" -> max(who?.name?.ifEmpty { null }?.length ?: n.label.length, 18)
            "decision" -> (n.label.ifEmpty { null } ?: n.decision?.question?.ifEmpty { null } ?: "Decision").length + 6
            else -> n.label.ifEmpty { n.type }.length
        }
        return max(128.0, minOf(W, Math.round(56 + words * 7.0).toDouble()))
    }

    private fun nodeBox(id: String) = object : Block {
        override val w = W; override val h = H
        override fun place(x: Double, y: Double) { pos[id] = at(x + (W - widthOf(byId.getValue(id))) / 2, y) }
    }

    private fun branchBox(key: String, seen: Set<String>): Block? {
        val ids = items[key].orEmpty()
        if (ids.isEmpty()) return null
        val boxes = LinkedHashMap<String, Block>().apply { for (id in ids) put(id, if (isDept(id)) deptBox(id, seen) else nodeBox(id)) }
        // Layers by the longest way in, over the connections that read forward.
        val next = ids.associateWith { LinkedHashSet<String>() }; val prev = ids.associateWith { LinkedHashSet<String>() }
        for (e in flows) {
            if ("${e.source}>${e.target}" !in keep) continue
            val a = repIn(key, e.source); val b = repIn(key, e.target)
            if (a != null && b != null && a != b && a in next && b in next) { next.getValue(a).add(b); prev.getValue(b).add(a) }
        }
        val layer = HashMap<String, Int>().apply { for (id in ids) put(id, 0) }
        var moved = true; var round = 0
        while (moved && round < ids.size + 2) {
            moved = false
            for (a in ids) for (b in next.getValue(a)) if (layer.getValue(b) < layer.getValue(a) + 1) { layer[b] = layer.getValue(a) + 1; moved = true }
            round++
        }
        val rows = mutableListOf<MutableList<String>>()
        for (id in ids) { val l = layer.getValue(id); while (rows.size <= l) rows.add(mutableListOf()); rows[l].add(id) }
        val shown = rows.filter { it.isNotEmpty() }.toMutableList()
        // Each row in the order of the row above it (where its steps come from).
        for (r in 1 until shown.size) {
            val above = shown[r - 1].withIndex().associate { (i, id) -> id to i }
            fun mid(id: String): Double { val ps = prev.getValue(id).filter { it in above }; return if (ps.isEmpty()) 1e6 else ps.sumOf { above.getValue(it) }.toDouble() / ps.size }
            shown[r] = shown[r].sortedWith(compareBy<String> { mid(it) }.then(byRank)).toMutableList()
        }
        val rowW = shown.map { r -> r.sumOf { boxes.getValue(it).w } + (r.size - 1) * GX }
        val rowH = shown.map { r -> r.maxOf { boxes.getValue(it).h } }
        // A branch that starts with an open department and goes on after its Finish: the steps after it
        // stand in a column to the frame's right, from its manager's row.
        val first = shown[0].singleOrNull()
        val head = if (first != null && isDept(first) && shown.size > 1) boxes.getValue(first) else null
        if (head != null) {
            val tailW = rowW.drop(1).max(); val tailH = rowH.drop(1).sum() + (shown.size - 2) * GY
            val top = PAD + HEAD
            return object : Block {
                override val w = head.w + BUS + tailW; override val h = max(head.h, top + tailH)
                override fun place(x: Double, y: Double) {
                    head.place(x, y)
                    var cy = y + top
                    for (i in 1 until shown.size) {
                        var cx = x + head.w + BUS + (tailW - rowW[i]) / 2
                        for (id in shown[i]) { val b = boxes.getValue(id); b.place(cx, cy); cx += b.w + GX }
                        cy += rowH[i] + GY
                    }
                }
            }
        }
        val bw = rowW.max(); val bh = rowH.sum() + (shown.size - 1) * GY
        return object : Block {
            override val w = bw; override val h = bh
            override fun place(x: Double, y: Double) {
                var cy = y
                shown.forEachIndexed { i, r ->
                    var cx = x + (bw - rowW[i]) / 2
                    for (id in r) { val b = boxes.getValue(id); b.place(cx, cy); cx += b.w + GX }
                    cy += rowH[i] + GY
                }
            }
        }
    }

    private fun deptBox(m: String, seen: Set<String>): Block {
        if (m in seen) return nodeBox(m)
        val inner = seen + m
        val info = tree.managers.getValue(m)
        val kids = info.branches.mapNotNull { b -> branchBox(m + "|" + b.id, inner) }
        val kidsW = kids.sumOf { it.w } + max(0, kids.size - 1) * GX
        val kidsH = kids.maxOfOrNull { it.h }?.coerceAtLeast(0.0) ?: 0.0
        val cw = max(W, kidsW); val ch = H + if (kids.isNotEmpty()) GY + kidsH else 0.0
        val lanes = lanesOf(m)
        val padR = PAD + if (lanes > 0) LANE0 + lanes * LANE else 0.0
        // Room for its small box too: closed, it stands 16 left of its manager and as wide as CLOSED_W.
        val mgrAt = PAD + (cw - W) / 2 + (W - widthOf(byId.getValue(m))) / 2
        return object : Block {
            override val w = max(cw + PAD + padR, ceil(mgrAt - PAD + CLOSED_W)); override val h = max(ch + PAD * 2 + HEAD, CLOSED_H)
            override fun place(x: Double, y: Double) {
                val ix = x + PAD; val iy = y + PAD + HEAD
                nodeBox(m).place(ix + (cw - W) / 2, iy)
                var kx = ix + (cw - kidsW) / 2
                for (k in kids) { k.place(kx, iy + H + GY); kx += k.w + GX }
            }
        }
    }

    val positions: Map<String, Position> by lazy {
        val d = tree.director
        val big = mutableListOf<Block>(); val small = mutableListOf<Block>()
        for (b in tree.managers.getValue(d).branches) {
            val key = d + "|" + b.id
            val ids = items[key].orEmpty()
            if (ids.isEmpty()) continue
            // A department in the branch: the left column; the Director's own steps (one or several): on the right.
            val box = branchBox(key, setOf(d)) ?: continue
            if (ids.any { isDept(it) }) big.add(box) else small.add(box)
        }
        val leftW = big.maxOfOrNull { it.w }?.coerceAtLeast(0.0) ?: 0.0
        val dirX = if (big.isNotEmpty()) max(W + GX, leftW - W) else 0.0
        val rightX = dirX + W + BUS
        pos[d] = Position(dirX, 0.0)
        f.nodes.firstOrNull { it.type == "start" }?.let { pos[it.id] = Position(dirX, -(H + GY)) }
        f.nodes.firstOrNull { it.type == "end" }?.let { pos[it.id] = Position(dirX - GX - W, 0.0) }
        var y = H + DIR_GAP; var bottom = H
        for (b in big) { b.place(0.0, y); y += b.h + BLOCK_GAP; bottom = max(bottom, y - BLOCK_GAP) }
        y = H + DIR_GAP
        for (b in small) { b.place(rightX, y); y += b.h + ROW_GAP; bottom = max(bottom, y - ROW_GAP) }
        // Steps the Director's branches do not reach: a row of their own under everything.
        loose.sortedWith(byRank).forEachIndexed { i, id -> if (id !in pos) pos[id] = Position(i * (W + GX), bottom + BLOCK_GAP) }
        pos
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
