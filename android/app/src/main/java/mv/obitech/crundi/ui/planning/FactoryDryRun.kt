package mv.obitech.crundi.ui.planning

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.put
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FactoryJson
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsPill
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The Dry run (the build spec's D5 and 2.3.4; tools/factory-flow/src/DryRun.jsx):
 * walk the flow by hand, answering for whoever has the work, before spending
 * anything on Claude. The web runs its bundled engine; Android sends each step
 * to POST /api/factories/dry-run ({ definition, state, action } to { state, log,
 * needs }), which runs the same engine, so both say the same. A server without
 * 'factory-dry-run' (or whose route answers 501 or 404) says it does not support it.
 */

object FactoryDryRun {
    const val CAP = "factory-dry-run"
    const val UNSUPPORTED = "This server does not support it"

    /** A route the next step may take (requirements().route, a decision's next, a branch's route). */
    @Serializable data class Route(
        val decision: Decision? = null, val requireNote: Boolean = false, val edgeId: String = "", val noteLabel: String = "",
        val to: To? = null, val maxRounds: Int = 0, val used: Int = 0,
    )
    @Serializable data class To(val name: String = "", val label: String = "", val type: String = "", val answeredBy: String = "")
    @Serializable data class Choice(val id: String = "", val label: String = "")
    @Serializable data class Next(val answer: String = "", val next: Route? = null)
    @Serializable data class Decision(
        val id: String = "", val kind: String = "yesno", val options: List<Choice> = emptyList(), val question: String = "", val label: String = "",
        val lastPicks: List<String>? = null, val branches: List<Next> = emptyList(),
    )
    @Serializable data class Branch(val id: String = "", val name: String = "", val out: Boolean = false, val round: Int = 0, val stopped: Boolean = false, val escalated: Boolean = false, val route: Route? = null)
    @Serializable data class Branches(val list: List<Branch> = emptyList(), val unread: Int = 0)
    @Serializable data class NoteTarget(val key: String = "", val to: String = "", val label: String = "")
    @Serializable data class Ask(val prompt: String = "", val replies: List<Choice> = emptyList())
    /**
     * Who acts and what they must answer: the route's needs entry (tokenId, nodeId, status, name; ask for a
     * question to you) with the engine's requirements(run, tokenId), read flat or from `requirements`.
     */
    @Serializable data class Needs(
        val tokenId: String = "", val nodeId: String = "", val status: String = "", val name: String = "", val ask: Ask? = null,
        val mode: String = "work", val who: String = "", val canFinish: Boolean = false,
        val branches: Branches? = null, val route: Route? = null, val noteTargets: List<NoteTarget> = emptyList(), val waiting: Boolean = false,
    )
    /** The log the route keeps: the last 80 lines (src/factory-dryrun.js LOG_MAX). */
    const val LOG_MAX = 80

    /** One step's answer: the state to send back, the log, each actor's needs, an error the engine gave (a handoff refused). */
    data class Step(val state: JsonElement?, val run: FactoryRun?, val log: List<String>, val needs: Map<String, Needs>, val error: String = "")

    /** Who acts now: as the web, the tokens working, deciding, asked or waiting, and an idle manager that may send a branch out. */
    data class Actor(val tokenId: String, val nodeId: String, val status: String, val needs: Needs?)

    /** The server's answer, read whatever the needs' shape: a list with tokenIds, or an object by tokenId. */
    fun parse(answer: JsonObject): Step {
        val state = answer["state"]?.takeIf { it is JsonObject }
        // The engine's run, read as a run (a state without an id gets the Dry run's).
        val run = (state as? JsonObject)?.let { s -> runCatching { CrundiJson.decodeFromJsonElement<FactoryRun>(if ("id" in s) s else JsonObject(s + ("id" to JsonPrimitive("dry")))) }.getOrNull() }
        val log = (answer["log"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.content }.orEmpty()
        val needs = LinkedHashMap<String, Needs>()
        fun read(o: JsonObject): Needs? {
            // The requirements flat on the entry or under `requirements`; the entry's own fields win.
            val flat = JsonObject((o["requirements"] as? JsonObject).orEmpty() + o.filterKeys { it != "requirements" })
            return runCatching { CrundiJson.decodeFromJsonElement<Needs>(flat) }.getOrNull()
        }
        when (val n = answer["needs"]) {
            is JsonArray -> for (x in n) (x as? JsonObject)?.let(::read)?.let { if (it.tokenId.isNotEmpty()) needs[it.tokenId] = it }
            is JsonObject -> if (n["tokenId"] is JsonPrimitive) read(n)?.let { needs[it.tokenId] = it }
                else for ((k, v) in n) (v as? JsonObject)?.let(::read)?.let { needs[k] = it.copy(tokenId = k) }
            else -> {}
        }
        val error = (answer["error"] as? JsonPrimitive)?.content?.takeIf { answer["ok"] == JsonPrimitive(false) || answer["state"] == null }.orEmpty()
        return Step(state, run, log, needs, error)
    }

    fun actors(step: Step): List<Actor> {
        // The route names each actor's step and status; an older answer only the state's tokens.
        if (step.needs.values.any { it.nodeId.isNotEmpty() && it.status.isNotEmpty() }) return step.needs.values.map { Actor(it.tokenId, it.nodeId, it.status, it) }
        return step.run?.tokens.orEmpty()
            .filter { it.status in setOf("work", "answer", "ask", "wait") || (it.status == "idle" && it.id in step.needs) }
            .map { Actor(it.id, it.nodeId, it.status, step.needs[it.id]) }
    }

    /** The definition as the editor saves it: the typed factory over the server's last copy, so nothing it does not know is lost. */
    fun definition(f: Factory, raw: JsonObject?): JsonObject = FactoryJson.forSave(f, raw)

    /**
     * The lines the route added: its log is the one sent ([sent], the last 80) with the new lines after it, cut to
     * the last 80 again; the new ones are what follows the longest end of [sent] it starts with.
     */
    fun newLines(sent: List<String>, answer: List<String>): List<String> {
        for (n in 1..answer.size) {
            val keep = answer.size - n
            if (keep <= sent.size && answer.subList(0, keep) == sent.subList(sent.size - keep, sent.size)) return answer.subList(keep, answer.size)
        }
        return answer
    }

    fun start() = buildJsonObject { put("type", "start") }

    /** A handoff, as the web's Dry run sends it: the summary, the decisions' answers, the notes, the branches sent out or Finish. */
    fun handoff(tokenId: String, answers: Map<String, JsonElement>, notes: Map<String, String>, send: List<String>, finish: Boolean = false, noChange: Boolean = false, summary: String = "Dry run step") = buildJsonObject {
        put("type", "handoff")
        put("tokenId", tokenId)
        put("payload", buildJsonObject {
            put("summary", summary)
            put("answers", JsonObject(answers))
            put("notes", JsonObject(notes.filterValues { it.isNotBlank() }.mapValues { JsonPrimitive(it.value) }))
            if (send.isNotEmpty() && !finish) put("send", JsonArray(send.map { b -> buildJsonObject { put("branch", b); put("message", "Dry run") } }))
            if (finish) put("finish", true)
        })
        put("noChange", noChange)
    }

    /** Escalate: the person gives the work back up with a reason (the route's escalate action). */
    fun escalate(tokenId: String, reason: String) = buildJsonObject { put("type", "escalate"); put("tokenId", tokenId); put("reason", reason) }

    fun askReply(tokenId: String, replyId: String, note: String) = buildJsonObject { put("type", "askReply"); put("tokenId", tokenId); put("replyId", replyId); put("note", note) }

    fun waitDone(tokenId: String, outcome: String) = buildJsonObject { put("type", "waitDone"); put("tokenId", tokenId); put("outcome", outcome) }

    /** A route answered 501 (not built) or 404 (no such route): the server does not support the Dry run. */
    fun unsupported(e: ApiException) = e.status == 501 || e.status == 404

    /** "Then: Web reviewer (round 2 of 3)" or "Then: Director is asked "Approved?"". */
    fun thenWords(r: Route): String {
        val to = r.to ?: To()
        val what = when {
            to.name.isNotEmpty() || to.answeredBy.isNotEmpty() -> if (to.type == "decision") "${to.answeredBy} is asked \"${to.label}\"" else to.name
            else -> to.label.ifEmpty { to.type }
        }
        return "Then: $what" + if (r.maxRounds > 0) " (round ${minOf(r.used + 1, r.maxRounds)} of ${r.maxRounds})" else ""
    }

    /** A branch chip's words: "Shell · out, round 2", "Panels · back (1)". */
    fun branchWords(b: Branch): String = b.name + when {
        b.out -> " · out, round ${b.round}"
        b.stopped -> " · stopped in round ${b.round}"
        b.escalated -> " · escalated in round ${b.round}"
        b.round > 0 -> " · back (${b.round})"
        else -> ""
    }
}

/** The Dry run's state on the editor: kept while the panel is closed, shown on the canvas. */
@Stable
class DryRunState {
    var step by mutableStateOf<FactoryDryRun.Step?>(null)
    /** The whole walk's log, from Start; the route is sent its last 80 lines each step and answers with them and the new ones. */
    var log by mutableStateOf<List<String>>(emptyList())
    var error by mutableStateOf("")
    var unsupported by mutableStateOf(false)
    var busy by mutableStateOf(false)
    var answers by mutableStateOf<Map<String, JsonElement>>(emptyMap())
    var notes by mutableStateOf<Map<String, String>>(emptyMap())
    /** Per token: the branches that manager is about to send out. */
    var sends by mutableStateOf<Map<String, List<String>>>(emptyMap())
    var noChange by mutableStateOf(false)

    fun end() { step = null; log = emptyList(); error = ""; answers = emptyMap(); notes = emptyMap(); sends = emptyMap() }

    /** The log to send with the next step. */
    fun sent(): List<String> = log.takeLast(FactoryDryRun.LOG_MAX)

    /** The route's answer to [action]: a refused step keeps the walk where it was and says why. */
    fun applied(action: JsonObject, s: FactoryDryRun.Step) {
        if (s.error.isNotEmpty()) { error = s.error; return }
        val start = (action["type"] as? JsonPrimitive)?.content == "start"
        log = if (start) s.log else log + FactoryDryRun.newLines(sent(), s.log)
        error = ""
        step = s
        answers = emptyMap(); notes = emptyMap(); sends = emptyMap()
    }
}

/** The Dry run panel (a side panel tab on a wider screen, a sheet on the phone). */
@Composable
internal fun ColumnScope.DryRunPanel(st: FactoryEditorState, actions: EditorActions) {
    val d = st.dry
    val scope = rememberCoroutineScope()
    val call = actions.dryRun
    fun send(action: JsonObject) {
        if (call == null || d.busy) return
        d.busy = true
        scope.launch {
            try { d.applied(action, FactoryDryRun.parse(call(FactoryDryRun.definition(st.factory, st.raw), d.step?.state, if (d.step == null) emptyList() else d.sent(), action))) }
            catch (e: ApiException) { if (FactoryDryRun.unsupported(e)) d.unsupported = true else d.error = errorText(e) }
            finally { d.busy = false }
        }
    }
    val supported = st.hasDryRun && call != null && !d.unsupported
    val step = d.step
    if (step == null) {
        DryHint("Walk through the flow by hand, answering for each person, before spending anything on Claude. The canvas shows where the work is and how many rounds each loop has used.")
        if (!supported) DsAlertLine(DsAlertTone.Info, FactoryDryRun.UNSUPPORTED, icon = "alert-circle")
        else if (!st.validation.ok) DsAlertLine(DsAlertTone.Bad, "Fix the problems first: a factory that cannot run cannot be walked either", icon = "alert-circle")
        DsButton("Start a dry run", { send(FactoryDryRun.start()) }, variant = DsButtonVariant.Primary, small = true, icon = "play", enabled = supported && st.validation.ok, busy = d.busy)
        if (d.error.isNotEmpty()) DsAlertLine(DsAlertTone.Bad, d.error, icon = "alert-circle")
        return
    }
    val run = step.run
    // The handoffs are counted once, in the panel's head (dryRunRole); here the way out (DryRun.jsx).
    DsButton("End the dry run", { d.end() }, variant = DsButtonVariant.Ghost, small = true, icon = "x")
    if (run?.status == "finishing") DsAlertLine(DsAlertTone.Done, "Finished: the Director would now present the result", icon = "check")
    for (a in FactoryDryRun.actors(step)) ActorCard(st, a) { send(it) }
    if (d.error.isNotEmpty()) DsAlertLine(DsAlertTone.Bad, d.error, icon = "alert-circle")
    if (d.log.isNotEmpty()) SelectionContainer {
        Text(
            d.log.joinToString("\n"), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2, fontFamily = DsType.Mono),
            modifier = Modifier.fillMaxWidth().background(DsColors.Bg0, DsDimens.ShapeCard).padding(DsDimens.S3),
        )
    }
}

@Composable
private fun DryHint(text: String) = Text(text, style = DsType.Meta.copy(color = DsColors.T3))

@Composable
private fun ActorCard(st: FactoryEditorState, a: FactoryDryRun.Actor, send: (JsonObject) -> Unit) {
    val f = st.factory
    val d = st.dry
    val node = f.nodes.firstOrNull { it.id == a.nodeId }
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).padding(DsDimens.S3),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        when {
            a.status == "wait" && node?.wait != null -> {
                val w = node.wait
                val two = w.kind == "command" || w.kind == "signal"
                Head("wait", (node.label.ifEmpty { "Wait" }) + ": " + waitText(w))
                Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    DsButton(if (two) "Done" else "Time passes", { send(FactoryDryRun.waitDone(a.tokenId, "done")) }, small = true)
                    if (two) DsButton("Timed out", { send(FactoryDryRun.waitDone(a.tokenId, "timeout")) }, small = true)
                }
            }
            a.status == "ask" && node?.ask != null -> {
                Head("ask", "You are asked: " + node.ask.prompt)
                DsSmallField(d.notes["__ask"].orEmpty(), { v -> d.notes = d.notes + ("__ask" to v) }, Modifier.fillMaxWidth(), placeholder = "Optional note", height = DsPlanningDimens.Field32)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    for (r in node.ask.replies) DsButton(r.label, { send(FactoryDryRun.askReply(a.tokenId, r.id, d.notes["__ask"].orEmpty())) }, small = true)
                }
            }
            else -> {
                val q = a.needs ?: FactoryDryRun.Needs(tokenId = a.tokenId)
                val who = f.roster.firstOrNull { it.id == q.who }?.let { FactoryEdit.shownName(it) } ?: q.who.ifEmpty { "Someone" }
                val label = node?.let { FactoryEdit.shownLabel(it) }.orEmpty()
                Head(
                    if (q.who == FactoryEdit.MANAGER_ID || f.roster.firstOrNull { it.id == q.who }?.role == "manager") "crown" else "user",
                    who + " " + (if (q.waiting) "is waiting for its branches" else if (a.status == "answer") "is asked to decide" else "has the work") + if (label.isNotEmpty() && label != who) " · $label" else "",
                )
                q.route?.let { RouteBox(d, it) }
                val b = q.branches
                val mine = d.sends[a.tokenId].orEmpty().filter { id -> b?.list?.any { it.id == id && !it.out } == true }
                if (b != null) {
                    Text((if (q.waiting) "Send another branch out meanwhile?" else "Which branches go out now?") + if (b.unread > 0) " (${b.unread} more return${if (b.unread == 1) "" else "s"} to read after this)" else "", style = DsType.Control.copy(color = DsColors.T1))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                        for (x in b.list) Box(Modifier.clickable(enabled = !x.out) {
                            val cur = d.sends[a.tokenId].orEmpty()
                            d.sends = d.sends + (a.tokenId to if (x.id in cur) cur - x.id else cur + x.id)
                        }) { DsPill(FactoryDryRun.branchWords(x), edge = x.id in mine, off = x.out, branch = true, icon = "branch") }
                    }
                    for (x in b.list.filter { it.id in mine && it.route != null }) RouteBox(d, x.route!!)
                    DryHint(if (q.waiting) "It is woken when a branch comes back. Meanwhile it may send out a branch that is not out." else "Send none to keep waiting for the ones that are out. Finish is refused while a branch is out or a return is unread.")
                }
                if (q.route == null && b == null) DryHint("No decisions here")
                for (n in q.noteTargets) DsSmallField(
                    d.notes[n.key].orEmpty(), { v -> d.notes = d.notes + (n.key to v) }, Modifier.fillMaxWidth(),
                    placeholder = "Optional note for ${n.to}" + if (n.label.isNotEmpty()) " (${n.label})" else "", height = DsPlanningDimens.Field32,
                )
                fun go(finish: Boolean = false) = send(FactoryDryRun.handoff(a.tokenId, d.answers, d.notes, mine, finish, d.noChange))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    DsButton(if (b != null) (if (mine.isNotEmpty()) "Send out" else "Wait") else "Hand off", { go() }, variant = DsButtonVariant.Primary, small = true, enabled = !(q.waiting && mine.isEmpty()) && !d.busy)
                    if (q.canFinish && !q.waiting) DsButton("Finish", { go(finish = true) }, small = true, enabled = !d.busy)
                    if (q.mode == "work" && !q.waiting && q.who != FactoryEdit.MANAGER_ID) DsButton("Escalate", { send(FactoryDryRun.escalate(a.tokenId, "Stuck in the dry run")) }, variant = DsButtonVariant.Ghost, small = true, enabled = !d.busy)
                }
                if (q.who != FactoryEdit.MANAGER_ID && a.status == "work" && b == null) DsCheckbox(d.noChange, { d.noChange = it }, label = "Pretend nothing changed in the code (tests the no-progress check)")
            }
        }
    }
}

@Composable
private fun Head(icon: String, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        DsIcon(icon, size = DsDimens.IconRow + 1.dp, tint = DsColors.T2)
        Text(text, style = DsType.Label.copy(color = DsColors.T1))
    }
}

/** A route: its required note, then its question (with what each answer leads to) or where it goes. */
@Composable
private fun RouteBox(d: DryRunState, r: FactoryDryRun.Route) {
    if (r.requireNote) DsSmallField(d.notes[r.edgeId].orEmpty(), { v -> d.notes = d.notes + (r.edgeId to v) }, Modifier.fillMaxWidth(), placeholder = "Required: " + r.noteLabel.ifEmpty { "a note" }, height = DsPlanningDimens.Field32)
    val q = r.decision
    if (q == null) { DryHint(FactoryDryRun.thenWords(r)); return }
    val cur = d.answers[q.id]
    val handles = if (q.kind == "yesno") listOf("yes", "no") else q.options.map { it.id }
    fun label(h: String) = if (q.kind == "yesno") (if (h == "yes") "Yes" else "No") else q.options.firstOrNull { it.id == h }?.label ?: h
    val picked: List<String> = when {
        q.kind != "many" -> listOfNotNull((cur as? JsonPrimitive)?.content)
        cur is JsonArray -> cur.mapNotNull { (it as? JsonPrimitive)?.content }
        cur == null -> q.lastPicks.orEmpty()
        else -> emptyList()
    }
    fun toggle(h: String) {
        d.answers = d.answers + (q.id to if (q.kind != "many") JsonPrimitive(h) else JsonArray((if (h in picked) picked - h else picked + h).map { JsonPrimitive(it) }))
    }
    Text(q.question.ifEmpty { q.label }, style = DsType.Control.copy(color = DsColors.T1))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        for (h in handles) Box(Modifier.clickable { toggle(h) }) { DsPill(label(h), edge = h in picked, off = h !in picked) }
        if (q.kind == "many") {
            val none = cur is JsonArray && cur.isEmpty()
            Box(Modifier.clickable { d.answers = d.answers + (q.id to JsonArray(emptyList())) }) { DsPill("None", edge = none, off = !none) }
        }
    }
    if (q.kind == "many" && q.lastPicks != null && cur == null) DryHint("Last time's picks are used unless you change them")
    val chosen = if (q.kind == "many") picked.ifEmpty { listOf("none") } else picked
    for (h in chosen) q.branches.firstOrNull { it.answer == h }?.next?.let { RouteBox(d, it) }
}

/** A wait's words, as the web's waitText (nodes.jsx): "For 2 h", "Until `npm test` succeeds · 60 min max". */
internal fun waitText(w: mv.obitech.crundi.api.model.FactoryWait): String {
    fun lim(m: Int) = if (m >= 120 && m % 60 == 0) "${m / 60} h" else "$m min"
    return when (w.kind) {
        "time" -> "For " + lim(w.minutes.toInt())
        "until" -> "Until " + w.at
        "command" -> (if (w.command.isNotEmpty()) "Until `${w.command}` succeeds" else "No command yet") + " · " + lim(w.timeout.toInt()) + " max"
        else -> "For a signal" + (if (w.what.isNotEmpty()) ": " + w.what else "") + " · " + lim(w.timeout.toInt()) + " max"
    }
}
