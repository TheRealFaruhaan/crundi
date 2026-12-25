package mv.obitech.crundi.ui.planning

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import mv.obitech.crundi.api.FactoriesApi
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.FactoryTrigger
import mv.obitech.crundi.api.model.RunToken
import mv.obitech.crundi.api.model.ViewRow
import mv.obitech.crundi.api.model.WaitItem
import mv.obitech.crundi.api.model.timeMs
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.chats.ChatRoute
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsBenchDimens
import mv.obitech.crundi.ui.ds.DsPanelRun
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListCardRow
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsPanelFold
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSheetInfo
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.dsWorkTime
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.LocalWorkbench
import mv.obitech.crundi.ui.workbench.PaneHead
import mv.obitech.crundi.ui.workbench.PaneInfo
import mv.obitech.crundi.ui.workbench.PaneKind

/*
 * The workbench's Factory pane (spec 7a 3.6 and 3.7, the web's #bench in app/vendor/crundi-factory-bench.js):
 * - while a run of this project is going: Tree (the Waiting for you card, the Time / Handoffs / Cost tiles, the
 *   departments and branches) or Canvas (the wait line over the live canvas), and the foot (Pause, Stop, Run
 *   detail); the pane's header carries the run, its live dot and timer, Tree | Canvas and Open in Factories, and
 *   on the phone its "…" sheet holds O5's rows (the figures, Tree and Canvas, Run detail, Pause, Stop). A person's
 *   transcript opens over the panel ("‹ Tree", "‹ Canvas"). A server without 'factory-run-view' gets the canvas
 *   with today's needs line;
 * - with none: what a factory is, Start a factory, the earlier runs and the project's triggers.
 * Nothing polls: the factoryRun event refreshes, and one safety refetch a minute runs while a live run is shown.
 */

/** Run statuses that make the pane the live panel, as the web panel's. */
internal val LIVE_STATUSES = setOf("starting", "running", "waiting", "paused", "crashed", "finishing")

/**
 * A person's chat opened inside the pane. [card]: the factory card its band brings into view first (a Waiting row
 * or the wait line pressed: the item's id for a permission, its token for an Ask me), as the web opens the run at it.
 */
data class OpenChat(val chatId: String, val name: String, val card: String? = null)

/**
 * The words and choices of the live view, worked out from the run's summary
 * the way the web's Viewer does (pure, for tests).
 */
internal object LiveRun {
    private val stopped = setOf("crashed", "paused", "stopped", "finished")

    /** Someone at work, for the working-now strip. */
    data class Worker(val id: String, val nodeId: String, val name: String, val what: String, val state: String, val chatId: String, val blocked: Boolean)

    enum class Tone { Bad, You, Info }
    enum class Act { Recover, OpenResult, CarryOn, Answer, OpenManager, Resume }

    /** What needs the person, said once at the top, with the one action that answers it. */
    data class Needs(val tone: Tone, val text: String, val act: Act?, val label: String)

    /** The first line of [t], at most [n] characters (the web's first()). */
    fun first(t: String?, n: Int): String {
        val line = t.orEmpty().lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() }.orEmpty()
        return if (line.length > n) line.take(n - 1) + "…" else line
    }

    /** Everyone at work right now, with what they are doing this second. */
    fun working(r: FactoryRun): List<Worker> {
        if (r.status in stopped) return emptyList()
        return r.tokens.filter { it.status == "work" || it.status == "answer" }.map { t ->
            val e = r.employees[t.employeeId]
            val name = t.employee.ifEmpty { e?.name?.ifEmpty { null } ?: FactoryEdit.shownName(r.snapshot?.roster?.firstOrNull { it.id == t.employeeId }).ifEmpty { "Someone" } }
            val what = when {
                e?.held == true -> "Held by the Director"
                t.job != null -> "Job: " + first(t.job, 50)
                else -> e?.activity?.text?.ifEmpty { null } ?: if (t.status == "answer") "Deciding" else "Starting"
            } + (branchOf(r, t)?.let { " ($it)" } ?: "")
            Worker(t.id, t.nodeId, name, what, e?.activity?.state.orEmpty(), e?.chatId.orEmpty(), t.blocked)
        }
    }

    // ─── Managers and their branches ('factory-branches'; an older server sends none of it) ───

    /** Where one branch stands, as its manager's node says it (the web's branchStateText); [at]: the step(s) its work is at while it is out. */
    fun branchLine(b: mv.obitech.crundi.api.model.RunBranchState, at: String = ""): String = when {
        b.out -> "out, round ${b.round}" + if (at.isNotEmpty()) " · at $at" else ""
        b.stopped -> "stopped in round ${b.round}"
        b.escalated -> "escalated in round ${b.round}"
        b.round > 0 -> "back (${b.round} round${if (b.round == 1) "" else "s"})"
        else -> "not sent"
    }

    /** A manager's branches, one line each, then the returns it has not read yet. Empty for every other step. */
    fun branchLines(r: FactoryRun, nodeId: String): List<String> {
        val b = r.branches.firstOrNull { it.nodeId == nodeId } ?: return emptyList()
        return b.list.map { "${it.name.ifEmpty { it.id }}: ${branchLine(it, if (it.out) branchAt(r, nodeId, it.id) else "")}" } +
            if (b.unread > 0) listOf("${b.unread} return${if (b.unread == 1) "" else "s"} to read") else emptyList()
    }

    /** Where a branch that is out stands: the step(s) its tokens are at, by their shown label, else their person's name (the web's Viewer). */
    fun branchAt(r: FactoryRun, home: String, branchId: String): String =
        r.tokens.filter { it.branch?.home == home && it.branch.id == branchId }.mapNotNull { t ->
            val n = r.snapshot?.nodes?.firstOrNull { it.id == t.nodeId }
            FactoryEdit.shownLabel(n).ifEmpty { FactoryEdit.shownName(r.snapshot?.roster?.firstOrNull { it.id == FactoryEdit.rosterOfNode(n) }) }.ifEmpty { null }
        }.distinct().joinToString(", ")

    /**
     * Whoever the server names by roster id (a history line's `by`), as the
     * person reads them: their shown name ("manager" is the Director). A
     * name, or anything that is no roster id, is said as it is.
     */
    fun person(r: FactoryRun, by: String, fallback: String = "Someone"): String {
        if (by.isEmpty()) return fallback
        r.snapshot?.roster?.firstOrNull { it.id == by }?.let { m -> FactoryEdit.shownName(m).ifEmpty { null }?.let { return it } }
        r.employees[by]?.name?.ifEmpty { null }?.let { return it }
        return if (by == FactoryEdit.MANAGER_ID) "Director" else by
    }

    /**
     * Who answers for a person: the nearest manager above them that has
     * branches, else the Director (the server's managerNodeOf). In words for
     * "it went to …": "the Director of this factory" or "Mobile lead, their manager".
     */
    fun deciderOf(r: FactoryRun, employee: String): String {
        // A Gatekeeper answers first, whoever asked (it passes on what it is unsure of).
        if (r.gatekeeper || r.snapshot?.settings?.gatekeeper?.enabled == true) return "the Gatekeeper, which answers first"
        val snap = r.snapshot ?: return "the Director of this factory"
        val m = snap.roster.firstOrNull { it.id == employee } ?: snap.roster.firstOrNull { it.name == employee || FactoryEdit.shownName(it) == employee }
        if (m == null || m.id == FactoryEdit.MANAGER_ID) return "the Director of this factory"
        val deps = FactoryEdit.departments(snap)
        val byId = snap.nodes.associateBy { it.id }
        val node = snap.nodes.firstOrNull { FactoryEdit.rosterOfNode(it) == m.id } ?: return "the Director of this factory"
        // Their own department does not count: a manager answers to the one above it.
        var home = if (FactoryEdit.isManagerNode(node)) deps[node.id]?.parent.orEmpty() else FactoryEdit.homeOf(deps, node.id)
        var guard = 0
        while (home.isNotEmpty() && FactoryEdit.branchesOf(byId[home]).isEmpty() && guard++ < 64) home = deps[home]?.parent.orEmpty()
        if (home.isEmpty()) return "the Director of this factory"
        return FactoryEdit.shownName(snap.roster.firstOrNull { it.id == byId[home]?.employeeId }).ifEmpty { "their manager" }.let { if (it == "their manager") it else "$it, their manager" }
    }

    /** What happened at a step, newest last: the handoffs there (the web counts and lists only those). */
    fun visits(r: FactoryRun, nodeId: String) = r.history.filter { it.nodeId == nodeId && it.type == "handoff" }

    /** The chat a step's pane opens, and its button: the Director's for the Director's node, a manager's own for its node. */
    data class StepChat(val chatId: String, val label: String, val icon: String)
    fun stepChat(r: FactoryRun, n: mv.obitech.crundi.api.model.FactoryNode, what: String = "chat"): StepChat? {
        if (FactoryEdit.isDirectorNode(n)) return r.managerChatId.takeIf { it.isNotEmpty() }?.let { StepChat(it, "Open the Director's $what", "crown") }
        val chat = n.employeeId?.let { r.employees[it]?.chatId }.orEmpty()
        if (chat.isEmpty()) return null
        if (n.type != "manager") return StepChat(chat, "Open their $what", "message-square")
        val name = FactoryEdit.shownName(r.snapshot?.roster?.firstOrNull { it.id == n.employeeId })
        return StepChat(chat, if (name.isEmpty()) "Open their $what" else "Open $name's $what", "crown")
    }

    /** One line of the timeline: [kind] is plain, good, warn, muted, ask or branch (its colour); [sub] the detail under it. */
    data class Line(val seq: Int, val text: String, val kind: String, val sub: String)

    /**
     * The run's history as the timeline says it, oldest first. People are
     * named, never shown as roster ids; an escalation inside a department
     * says who escalated, and the branch line after it says who it went to.
     */
    fun timeline(r: FactoryRun): List<Line> = r.history.mapIndexedNotNull { i, h ->
        val next = r.history.getOrNull(i + 1)
        val inDepartment = next != null && next.type == "branch-back" && next.escalated
        val (text, kind) = when (h.type) {
            "start" -> "Started" to "plain"
            "handoff" -> "${person(r, h.by)} handed off" to "plain"
            "finish" -> "${person(r, h.by, "The Director")} finished" to "good"
            "escalate" -> when {
                // One the engine raised itself (a step that failed twice, a round limit, no progress) has no person.
                !inDepartment -> (if (h.by.isEmpty()) "Sent to the Director" else "${person(r, h.by)} sent it to the Director") to "warn"
                h.by.isNotEmpty() -> "${person(r, h.by)} escalated" to "warn"
                else -> return@mapIndexedNotNull null   // the branch line after it says it all
            }
            "crash" -> "It stopped" to "warn"
            "merged", "merge" -> "Merged" to "good"
            "kept" -> "Kept on its branch" to "good"
            "discarded" -> "Discarded" to "muted"
            "undone" -> "Merge undone" to "warn"
            "ask" -> "You answered: ${h.reply}" to "ask"
            // The web timeline's words (Viewer.jsx describe()), never the raw kind.
            "ask-reply" -> "You replied" to "ask"
            "wait-done" -> "${stepLabel(r, h.nodeId, "Wait")}: ${if (h.outcome == "timeout") "gave up waiting" else "over"}" to if (h.outcome == "timeout") "warn" else "plain"
            "no-progress" -> "${person(r, h.by)} handed off three times with no change: sent to its manager" to "warn"
            "limit" -> "A loop reached its round limit" to "warn"
            "run-limits" -> (if (h.by == "manager") "The Director changed the run's limits" else "Run limits changed") to "plain"
            "recover" -> "Recovered" to "plain"
            "reopen" -> "Back to work" to "warn"
            "retire" -> "${person(r, h.employeeId)} stopped for now" to "muted"
            "delegate" -> "The Director handed ${person(r, h.employeeId)} a job" to "plain"
            "delegate-done" -> "${person(r, h.employeeId)} finished the job it was handed" to "plain"
            "delegate-escalated" -> "${person(r, h.employeeId)} could not do the job it was handed" to "warn"
            "secret-used" -> "${h.employee.ifEmpty { "Someone" }} ${if (h.ok) "used" else "was refused"} the secret \"${h.secret}\"" to if (h.ok) "plain" else "warn"
            "trigger-message" -> "Mid-run: trigger \"${h.name}\" fired again; passed to the Director" to "plain"
            "worker-offline" -> "The PC ${h.name.ifEmpty { "of someone" }} went offline: its steps wait" to "warn"
            "worker-online" -> "The PC ${h.name.ifEmpty { "of someone" }} is back" to "plain"
            // A step whose turn ended with an error (Claude Code's is_error): who, and why.
            "step-failed" -> "${person(r, h.by)}'s turn failed${if (h.reason.isNotBlank()) ": " + first(h.reason, 200) else ""}" to "warn"
            "branch-out", "branch-back", "branch-merged", "department-merged", "join" -> (branchEvent(r, h) ?: h.type) to if (h.escalated) "warn" else "branch"
            // A kind this app has no words for is left out, not printed as its raw name.
            else -> return@mapIndexedNotNull null
        }
        Line(h.seq, text, kind, subOf(r, h))
    }

    /** The second line of a timeline entry, per kind, as the web timeline has it (Viewer.jsx describe()). */
    private fun subOf(r: FactoryRun, h: mv.obitech.crundi.api.model.RunHistoryItem): String = when (h.type) {
        "reopen", "crash" -> first(h.reason, 200)
        "trigger-message" -> (if (h.key.isNotEmpty()) "[${h.key}] " else "") + h.title
        "run-limits" -> limitsChanged(r, h)
        "secret-used" -> {
            val names = mapOf("manager" to "the Director", "gatekeeper" to "the Gatekeeper", "person" to "you", "crundi" to "Crundi")
            val by = h.approvedBy.joinToString(", then ") { names[it] ?: it }
            listOfNotNull(if (h.preauthorised) "Pre-authorised" else null, if (by.isNotEmpty()) (if (h.ok) "Approved by " else "Decided by ") + by else null).joinToString(" · ")
        }
        else -> listOf(h.summary, h.note, h.detail, h.task).firstOrNull { it.isNotBlank() }.orEmpty()
    }

    /** What a change of the run's limits changed: each loop with its new rounds, the minutes, the handoffs. */
    private fun limitsChanged(r: FactoryRun, h: mv.obitech.crundi.api.model.RunHistoryItem): String {
        val bits = mutableListOf<String>()
        (h.edges as? kotlinx.serialization.json.JsonObject)?.forEach { (id, v) ->
            // The history line has { from, to }; a bare number is read too.
            val to = ((v as? kotlinx.serialization.json.JsonObject)?.get("to") as? JsonPrimitive ?: v as? JsonPrimitive)?.contentOrNull?.toDoubleOrNull()?.toInt() ?: 0
            val e = r.snapshot?.edges?.firstOrNull { it.id == id }
            val name = if (e != null) "${stepLabel(r, e.source, e.source)} → ${stepLabel(r, e.target, e.target)}" else id
            bits += "$name: ${if (to > 0) "$to rounds" else "no limit"}"
        }
        if (h.maxMinutes > 0) bits += "${h.maxMinutes} minutes"
        if (h.maxHandoffs > 0) bits += "${h.maxHandoffs} handoffs"
        return bits.joinToString(" · ")
    }

    /** A step's label as shown, for a history line that names a node. */
    private fun stepLabel(r: FactoryRun, nodeId: String, fallback: String): String =
        r.snapshot?.nodes?.firstOrNull { it.id == nodeId }?.let { FactoryEdit.shownLabel(it).ifEmpty { null } } ?: fallback

    /** The branch a token is in, in words: "Mobile, round 1" (null when it is in none). */
    fun branchOf(r: FactoryRun, t: mv.obitech.crundi.api.model.RunToken): String? {
        val at = t.branch ?: return null
        val name = r.branches.firstOrNull { it.nodeId == at.home }?.list?.firstOrNull { it.id == at.id }?.name?.ifEmpty { null }
            ?: r.snapshot?.nodes?.firstOrNull { it.id == at.home }?.let { n -> FactoryEdit.branchesOf(n).firstOrNull { it.id == at.id }?.name?.ifEmpty { null } }
            ?: at.id
        return "$name, round ${at.round}"
    }

    /** A manager waiting for its branches, for the strip under those at work: "Mobile lead · waiting for its branches". */
    fun waiting(r: FactoryRun): List<String> {
        if (r.status in stopped) return emptyList()
        return r.tokens.filter { it.status == "idle" }.map { t ->
            val name = t.employee.ifEmpty { r.employees[t.employeeId]?.name?.ifEmpty { null } ?: FactoryEdit.shownName(r.snapshot?.roster?.firstOrNull { it.id == t.employeeId }).ifEmpty { "A manager" } }
            "$name · waiting for its branches"
        }
    }

    /** The name of whoever sits on a manager node, for the timeline. */
    private fun managerAt(r: FactoryRun, nodeId: String): String {
        val n = r.snapshot?.nodes?.firstOrNull { it.id == nodeId }
        val who = FactoryEdit.shownName(r.snapshot?.roster?.firstOrNull { it.id == FactoryEdit.rosterOfNode(n) })
        return who.ifEmpty { r.branches.firstOrNull { it.nodeId == nodeId }?.name?.ifEmpty { null } ?: if (n == null || FactoryEdit.isDirectorNode(n)) "the Director" else "its manager" }
    }

    /**
     * The timeline's line for what branches do (the web's Viewer describe):
     * a branch going out, coming back or escalating, and the parallel
     * branches of a Join merging. Null for every other kind of entry.
     */
    fun branchEvent(r: FactoryRun, h: mv.obitech.crundi.api.model.RunHistoryItem): String? {
        val name = h.name.ifEmpty { r.snapshot?.nodes?.firstOrNull { it.id == h.nodeId }?.let { n -> FactoryEdit.branchesOf(n).firstOrNull { it.id == h.branch }?.name?.ifEmpty { null } } ?: h.branch.ifEmpty { "A branch" } }
        val manager = managerAt(r, h.nodeId)
        return when (h.type) {
            "branch-out" -> "$manager sent $name out (round ${h.round})" + if (h.message.isNotBlank()) ": " + first(h.message, 120) else ""
            "branch-back" -> if (h.escalated) "$name escalated to $manager in round ${h.round}" + (if (h.reason.isNotBlank()) ": " + first(h.reason, 120) else "")
                else "$name came back to $manager (round ${h.round})" + when { h.after.isNotBlank() -> " after ${h.after}"; h.from.isNotBlank() -> ", handed back by ${h.from}"; else -> "" }
            // Its work going into its manager's folder (a merge that did not fit says so, with the files).
            "branch-merged" -> if (h.escalated) "$name's work did not merge into $manager's folder: told to $manager" + (if (h.reason.isNotBlank()) " (" + first(h.reason, 120) + ")" else "") else "$name's work merged into $manager's folder (round ${h.round})"
            "department-merged" -> "The work $manager's branches still had out was brought back into its folder" + if (h.escalated) ", with conflicts" else ""
            "join" -> "Branches merged back together"
            else -> null
        }
    }

    private fun num(o: kotlinx.serialization.json.JsonObject?, k: String) = (o?.get(k) as? JsonPrimitive)?.contentOrNull.orEmpty()

    fun needs(r: FactoryRun): Needs? = when {
        r.status == "crashed" -> Needs(Tone.Bad, FactoryWords.sentence("It stopped: " + (r.crash?.str("reason")?.ifEmpty { null } ?: "it was interrupted")) + " Recover picks it up where it was.", Act.Recover, "Recover")
        // Over: it takes no answer and carries on from nothing (F207, F232).
        !r.active -> null
        r.status == "finishing" -> Needs(
            Tone.You, "Done. The result is in the Director's chat: merge it, ask for changes, keep the branch or discard it.",
            if (r.managerChatId.isNotEmpty()) Act.OpenResult else null, "Open the result",
        )
        r.capHit != null -> {
            val limit = num(r.capHit, "limit")
            Needs(Tone.You, "It reached its limit ($limit ${if (num(r.capHit, "which") == "maxMinutes") "minutes" else "handoffs"})", Act.CarryOn, "Let it carry on")
        }
        r.openAsks.isNotEmpty() -> Needs(Tone.You, "A question for you: " + r.asks[0].prompt.replace("**", ""), Act.Answer, "Answer")
        r.waitingOn == "manager" -> Needs(Tone.You, "The Director is talking to you in its chat", if (r.managerChatId.isNotEmpty()) Act.OpenManager else null, "Open its chat")
        // The Director's own request, waiting in its chat: its docked chat leaves it out of the band, so the line says it.
        r.openWaiting.any { it.own } -> Needs(
            Tone.You, FactoryWords.waitLine(r.openWaiting)?.text.orEmpty(), if (r.managerChatId.isNotEmpty()) Act.OpenManager else null, "Open its chat",
        )
        r.paused != null -> Needs(Tone.Info, pausedText(r.paused), Act.Resume, "Resume")
        else -> null
    }

    /** What a paused run says about itself: who paused it, and whether it carries on by itself (the web's pausedText). */
    fun pausedText(p: kotlinx.serialization.json.JsonObject): String {
        val by = p.str("by")
        val reason = p.str("reason").orEmpty()
        if (by == "usage") return "Paused: usage reached the limit set for this run; it carries on by itself after the window resets"
        val head = if (by == "manager") "Paused by the Director" + if (reason.isNotEmpty()) ": $reason" else "" else "Paused"
        val resets = (p["resumeOnReset"] as? JsonPrimitive)?.contentOrNull == "true"
        return when {
            resets -> "$head; it carries on by itself when the usage window resets"
            else -> head
        }
    }

    /** How long is left of a wait, in the web's words: "2 h 5 min", "12 min" (a countdown in words; a duration is [dsWorkTime]). */
    fun left(ms: Long): String {
        val m = ms / 60_000
        return if (m >= 60) "${m / 60} h ${m % 60} min" else if (m >= 1) "$m min" else "under a minute"
    }

    /** Where a Wait step stands: "12 min left", "trying (3 so far)", or the signal it waits for. */
    fun waitWords(w: mv.obitech.crundi.api.model.RunWait, now: Long): String = when (w.kind) {
        "command" -> "trying (${w.tries} so far)"
        "signal" -> w.what.ifEmpty { "waiting for a signal" }
        else -> timeMs(w.deadline).let { at -> if (at > now) "${left(at - now)} left" else "any moment now" }
    }

    /** Handoffs, time, turns and spend, open findings. */
    fun progress(r: FactoryRun, now: Long): String = listOfNotNull(
        "${r.handoffs} handoff${if (r.handoffs == 1) "" else "s"}",
        if (r.createdAtMs > 0) dsWorkTime(now - r.createdAtMs) else null,
        if (r.usage.turns > 0) "${r.usage.turns} turns" + if (r.usage.costUsd > 0) " · $" + "%.2f".format(r.usage.costUsd) else "" else null,
        if (r.findings.isNotEmpty()) "${r.findings.count { it.status == "open" || it.status == "claimed" }} open findings" else null,
    ).joinToString(" · ")

    /** The state chip's words, the web viewer's stateLabel. */
    fun stateLabel(status: String) = when (status) {
        "running" -> "Running"; "waiting" -> "Waiting on you"; "paused" -> "Paused"; "crashed" -> "Crashed"
        "finishing" -> "Done: your decision"; "finished" -> "Finished"; "stopped" -> "Stopped"; "starting" -> "Starting"
        else -> status
    }

    /**
     * Tapping a step: the chat of whoever is at work there, or of the step's
     * person while their session is live (the Director's for the Director), as
     * the web's onNodeClick in panel mode. Null: show the step's history.
     */
    fun chatAt(r: FactoryRun, nodeId: String): OpenChat? {
        val n = r.snapshot?.nodes?.firstOrNull { it.id == nodeId } ?: return null
        RunView(r, live = true).doing(n)?.let { d -> if (d.chatId.isNotEmpty()) return OpenChat(d.chatId, d.who.ifEmpty { "Chat" }) }
        // The Director's chat only for the Director's own node: a manager's node opens that manager's chat, as any employee's does.
        return when {
            FactoryEdit.isDirectorNode(n) -> r.managerChatId.takeIf { it.isNotEmpty() }?.let { OpenChat(it, "Director") }
            n.type == "employee" || n.type == "manager" -> n.employeeId?.let { r.employees[it] }?.takeIf { it.chatId.isNotEmpty() }?.let { e ->
                OpenChat(e.chatId, FactoryEdit.shownName(r.snapshot.roster.firstOrNull { it.id == n.employeeId }).ifEmpty { e.name.ifEmpty { "Chat" } })
            }
            else -> null
        }
    }

    /** Pause while it moves, Resume while paused (never on a crashed run: it only recovers), Stop while it lives (the web viewer's controls). */
    fun controls(r: FactoryRun): List<String> = listOfNotNull(
        if (r.status in setOf("running", "waiting") && r.paused == null) "pause" else null,
        if (r.paused != null && r.canResume) "resume" else null,
        if (r.status in setOf("running", "waiting", "paused", "crashed", "finishing")) "stop" else null,
    )
}

/** What the live pane has open: a transcript, the selected step; and whether the camera follows. */
@Stable
class LivePaneState(chat: OpenChat? = null, follow: Boolean = true, selected: String? = null) {
    var chat by mutableStateOf(chat)
    var follow by mutableStateOf(follow)
    var selected by mutableStateOf(selected)
}

// ═══ The panel's state, shared with its header and its "…" ═══

/** The panel's body while a run goes: Tree or Canvas. */
enum class BenchView { Tree, Canvas }

/** What the panel asks before it acts (from its foot or the phone's "…" sheet). */
enum class BenchAsk { Pause, Stop, Recover }

/**
 * What the Factory pane's header and its "…" read from the pane's body (3.6): the run it shows (null while nothing
 * runs: the header is then "Factory" and Refresh, as 3.7 has it), Tree or Canvas, and what the rows do. One per
 * pane, by the pane's key ([FactoryBenches]).
 */
@Stable
class FactoryBench(view: BenchView = FactoryBenches.lastView) {
    var run by mutableStateOf<FactoryRun?>(null)
    var view by mutableStateOf(view)
    /** The run has a view to draw a tree from (the server's 'factory-run-view'); without it the panel is the canvas. */
    var tree by mutableStateOf(true)
    var ask by mutableStateOf<BenchAsk?>(null)
    var onDetail: () -> Unit = {}
    /** Open in Factories: the run on its Live tab (Run detail opens it on Detail). */
    var onOpen: () -> Unit = {}
    var onResume: () -> Unit = {}
    fun show(v: BenchView) { view = v; FactoryBenches.lastView = v; FactoryBenches.store?.putView(v) }
}

/**
 * What the panel keeps on this device, as the web keeps it in localStorage (crundi.facBench.*): Tree or Canvas, each
 * run's tree folds, and the folds of Earlier runs and Triggers while nothing runs.
 */
class BenchStore(ctx: android.content.Context) {
    private val prefs = ctx.getSharedPreferences("crundi.facBench", android.content.Context.MODE_PRIVATE)
    fun view(): BenchView? = prefs.getString("view", null)?.let { v -> BenchView.entries.firstOrNull { it.name == v } }
    fun putView(v: BenchView) { prefs.edit().putString("view", v.name).apply() }
    fun folds(runId: String): Map<String, Boolean>? = prefs.getString("folds.$runId", null)?.let { s ->
        runCatching { mv.obitech.crundi.api.CrundiJson.decodeFromString<Map<String, Boolean>>(s) }.getOrNull()
    }
    fun putFolds(runId: String, f: Map<String, Boolean>) { prefs.edit().putString("folds.$runId", mv.obitech.crundi.api.CrundiJson.encodeToString(f)).apply() }
    /** A section of the panel with nothing running ("past", "trig"): open or folded, null until the person chose. */
    fun section(name: String): Boolean? = if (prefs.contains("sect.$name")) prefs.getBoolean("sect.$name", true) else null
    fun putSection(name: String, open: Boolean) { prefs.edit().putBoolean("sect.$name", open).apply() }
}

/** The Factory panes' states by pane key, for PaneFrame's header and sheet; Tree or Canvas and each run's folds, as last left. */
object FactoryBenches {
    private val benches = mutableStateMapOf<String, FactoryBench>()
    /** Tree or Canvas, as last chosen (the web keeps it per browser). */
    var lastView = BenchView.Tree
    /** Each run's folds in its tree, as the person left them. */
    val folds = mutableMapOf<String, Map<String, Boolean>>()
    /** Where they are kept on the device (the app's; none in pictures and tests). */
    var store: BenchStore? = null
        private set
    /** Once, from the app: the view last chosen comes back. */
    fun attach(s: BenchStore) { if (store == null) { store = s; s.view()?.let { lastView = it } } }
    fun foldsOf(runId: String): Map<String, Boolean> = folds[runId] ?: store?.folds(runId)?.also { folds[runId] = it }.orEmpty()
    fun putFolds(runId: String, f: Map<String, Boolean>) { folds[runId] = f; store?.putFolds(runId, f) }
    fun of(key: String): FactoryBench? = benches[key]
    internal fun put(key: String, b: FactoryBench) { benches[key] = b }
    internal fun drop(key: String, b: FactoryBench) { if (benches[key] === b) benches.remove(key) }
}

/** The panel's words (pure, for tests). */
internal object BenchWords {
    /** The run in the header's kind place: "Crundi redesign, r7" (the server's short id; none from an older server). */
    fun runName(r: FactoryRun) = listOf(r.factoryName.ifEmpty { "Factory" }, FactoryWords.short(r)).filter { it.isNotEmpty() }.joinToString(", ")

    /** Whether the run's clock runs: the view's since, or (no view) a moving run that is not paused. */
    fun live(r: FactoryRun): Boolean = r.view?.figures?.since != null || (r.view == null && r.status in setOf("running", "waiting", "starting") && r.paused == null)

    /**
     * The header's dot and timer (the web's head().state): green with the timer while its clock runs, pulsing only
     * while somebody works (view.working, UAT F210); paused hollow; waiting on you (also while its clock runs, F240)
     * or crashed amber. A run that is over has no colour.
     */
    fun state(r: FactoryRun): DsPanelState {
        val live = live(r)
        val since = r.view?.figures?.since ?: if (live) r.createdAtMs else 0L
        val (say, dot) = when {
            r.status == "crashed" -> "Crashed" to DsDotKind.Warn
            !r.active -> RunWords.state(r).first to DsDotKind.Parked
            r.paused != null && !live -> "Paused" to DsDotKind.Parked
            r.openWaiting.isNotEmpty() -> "Waiting on you" to DsDotKind.Warn
            live -> "Running" to DsDotKind.Ok
            else -> "Waiting on you" to DsDotKind.Parked
        }
        return DsPanelState(dot, null, live = live && dot == DsDotKind.Ok && r.view?.working == true, say = say, since = if (live) since else 0L)
    }

    /**
     * What the run's buttons offer now, one rule for the bar, the foot and the phone's sheets (the web's runControl):
     * Recover alone on a crashed run, also when it was paused before (Resume would leave it stuck, UAT F207); else
     * Pause, Resume or Let it carry on; null when none fits.
     */
    fun pauseAct(r: FactoryRun): Pair<String, String>? = when {
        r.status == "crashed" -> "Recover" to "rotate-ccw"
        !r.active -> null
        r.canResume -> (if (r.capHit != null) "Let it carry on" else "Resume") to "play"
        r.status in setOf("running", "waiting", "starting") -> "Pause" to "pause"
        else -> null
    }

    /** One row of the phone's "…" sheet (O5): [act] tree, canvas, detail, pause, resume, recover, stop. */
    data class Row(val icon: String, val title: String, val act: String, val checked: Boolean? = null, val danger: Boolean = false)

    /** O5's rows after the info line, in order: Tree and Canvas ticked, Run detail, Pause or Resume (Recover on a crashed run), Stop last in red while there is a run to stop. */
    fun sheetRows(r: FactoryRun, view: BenchView, tree: Boolean = true): List<Row> = buildList {
        if (tree) {
            add(Row("list", "Tree", "tree", checked = view == BenchView.Tree))
            add(Row("network", "Canvas", "canvas", checked = view == BenchView.Canvas))
        }
        add(Row("history", "Run detail", "detail"))
        pauseAct(r)?.let { (t, ic) -> add(Row(ic, t, when (t) { "Pause" -> "pause"; "Recover" -> "recover"; else -> "resume" })) }
        if (r.active) add(Row("stop", "Stop", "stop", danger = true))
    }

    /** The card a waiting item opens the Director's chat at: a permission's id, an Ask me's token (null: none). */
    fun card(w: WaitItem): String? = when (w.kind) {
        "permission" -> w.id.ifEmpty { null }
        "ask" -> w.tokenId.ifEmpty { null }
        else -> null
    }

    /** The phone's dock: the Director's row's line, else the run's. */
    fun dockLine(r: FactoryRun) = r.view?.tree.orEmpty().firstOrNull { it.kind == "director" }?.sub?.ifEmpty { null } ?: r.view?.line.orEmpty()

    /** "Waiting for you: …" as the canvas' wait line says it, the commands in mono. */
    fun waitLine(waiting: List<WaitItem>): AnnotatedString? = FactoryWords.waitLine(waiting)

    /** What a Wait step says (today's wait card): minutes left, tries, or the signal. */
    fun waitHead(t: RunToken, now: Long): String {
        val w = t.wait ?: return ""
        return "${t.label.ifEmpty { "Wait" }}: ${LiveRun.waitWords(w, now)}"
    }
}

// ═══ The pane ═══

/** The Factory pane's body: the run going in this project, else the start page (3.7). */
@Composable
fun FactoryPaneRoute() {
    val services = LocalAppServices.current
    val api = services.api
    val nav = LocalNavigator.current
    val project = LocalWorkbench.current?.project ?: currentProject()
    val paneKey = LocalPane.current?.key
    val ctx = androidx.compose.ui.platform.LocalContext.current
    if (!androidx.compose.ui.platform.LocalInspectionMode.current) remember { FactoryBenches.attach(BenchStore(ctx.applicationContext)) }
    val bench = remember(paneKey) { FactoryBench() }
    if (paneKey != null) DisposableEffect(paneKey, bench) { FactoryBenches.put(paneKey, bench); onDispose { FactoryBenches.drop(paneKey, bench) } }
    if (project == null) {
        bench.run = null
        DsEmpty("Pick a project", icon = "factory", body = "A Factory pane shows the current project's factory. Choose a project from the menu at the top left.")
        return
    }
    val runs = rememberLoader(project, events = arrayOf("factoryRun")) { api.factories.runs(project) }
    when (val l = runs.load) {
        is Load.Loading -> DsLoading()
        is Load.Failed -> DsFailed(l.message, onRetry = { runs.refresh() })
        is Load.Ready -> {
            val active = l.value.sortedByDescending { it.createdAtMs }.firstOrNull { it.status in LIVE_STATUSES }
            if (active != null) key(active.id) { FactoryLiveRoute(active.id, bench, onEnded = { runs.refresh() }) }
            else {
                LaunchedEffect(Unit) { bench.run = null }
                val triggers = rememberLoader(project, events = arrayOf("factories", "factoryRun")) { api.factories.triggers(project) }
                FactoryPanelScreen(
                    l.value, triggers.load,
                    FactoryPanelCallbacks(
                        onStart = { nav.to(FactoryRoutes.start(null)) },
                        onOpenRun = { nav.to(FactoryRoutes.run(it.id)) },
                        onOpenTrigger = { nav.to(FactoryRoutes.trigger(it?.id)) },
                    ),
                )
            }
        }
    }
}

/** What the live panel does: the run's controls ([run]), Run detail, and answering what waits on the person. */
@Stable
class BenchCallbacks(
    val run: RunCallbacks = RunCallbacks(),
    val onDetail: () -> Unit = {},
    val onOpen: () -> Unit = {},
    val onAnswer: suspend (WaitItem, WaitAnswer) -> Unit = { _, _ -> },
    val onError: (String) -> Unit = {},
)

/** One run's panel: fetched on the factoryRun event, and once a minute while it is shown and live (D6). */
@Composable
fun FactoryLiveRoute(id: String, bench: FactoryBench = remember { FactoryBench() }, onEnded: () -> Unit = {}) {
    val services = LocalAppServices.current
    val api = services.api
    val nav = LocalNavigator.current
    // A refetch that only moves the clock is not put in (sameRun): the panel runs its clock itself from since (F142).
    val loader = rememberLoader(id, events = arrayOf("factoryRun"), accept = { it.id == null || it.id == id }, same = ::sameRun) { api.factories.run(id) }
    val actions = rememberActions { loader.refresh() }
    val state = remember(id) { LivePaneState() }
    val run = loader.load.valueOrNull
    SafetyRefetch(loader, live = run?.status in setOf("starting", "running", "waiting", "finishing"))
    val ended by rememberUpdatedState(onEnded)
    val status = run?.status
    LaunchedEffect(status) { if (status != null && status !in LIVE_STATUSES) ended() }
    val shell by services.shell.state.collectAsStateWithLifecycle()
    val caps = shell.capabilities
    val pauseOptions = PauseOptions.supported(caps)
    val runView = FactoriesApi.Caps.RUN_VIEW in caps
    val answers = remember(caps) { WaitAnswers(api.factories, caps) { chatId -> state.chat = OpenChat(chatId, "Director") } }
    val cb = remember(id, pauseOptions, answers) {
        BenchCallbacks(
            run = RunCallbacks(
                onPause = { actions.run { api.factories.pause(id) } },
                onPauseWith = { now, reset -> actions.run { api.factories.pause(id, now, reset) } },
                pauseOptions = pauseOptions,
                onResume = { actions.run { api.factories.resume(id) } },
                onStop = { actions.run { api.factories.stop(id) } },
                onRecover = { n -> actions.run { api.factories.recover(id, n.ifBlank { null }) } },
                onAnswer = { a, r, n -> actions.run { api.factories.answerAsk(id, a.tokenId, r, n.ifBlank { null }) } },
                onEndWait = { t, o -> actions.run { api.factories.endWait(id, t.id, o) } },
                onManagerMode = { m -> actions.run { api.factories.setManagerMode(id, m) } },
                onTeamMode = { m -> actions.run { api.factories.setTeamMode(id, m) } },
                onFinish = { c, n -> actions.run { api.factories.finish(id, c, n) } },
                // A person's chat opens as their live transcript inside the pane.
                onOpenChat = { chatId ->
                    val r = loader.load.valueOrNull
                    val name = when {
                        r == null -> "Chat"
                        chatId == r.managerChatId -> "Director"
                        else -> r.employees.values.firstOrNull { it.chatId == chatId }?.name?.ifEmpty { null } ?: "Chat"
                    }
                    state.chat = OpenChat(chatId, name)
                },
                onDiff = { nav.to(FactoryRoutes.diff(id)) },
                onRetry = { loader.refresh() },
                onMoveToServer = { w -> actions.run { api.factories.moveToServer(id, w) } },
            ),
            onDetail = { nav.to(FactoryRoutes.run(id, detail = true)) },
            onOpen = { nav.to(FactoryRoutes.run(id)) },
            onAnswer = { w, a -> loader.load.valueOrNull?.let { r -> answers.answer(r, w, a) }; loader.refresh() },
            onError = { actions.message = it },
        )
    }
    Box(Modifier.fillMaxSize()) {
        FactoryLiveScreen(loader.load, cb, state, bench = bench, runView = runView, busy = actions.busy, transcript = { PaneTranscript(it) }, onOpenChat = { nav.chat(it.chatId, it.card) })
        ActionError(actions)
    }
}

/**
 * The live panel (3.6). [runView]: the server sends the run's view (else the canvas with today's needs line).
 * [transcript] draws a person's chat over the panel (the real chat in the app; a still one in pictures);
 * [onOpenChat] opens a chat on its own screen (at its card, if it has one).
 */
@Composable
fun FactoryLiveScreen(
    run: Load<FactoryRun>,
    cb: BenchCallbacks = BenchCallbacks(),
    state: LivePaneState = remember { LivePaneState() },
    bench: FactoryBench = remember { FactoryBench() },
    runView: Boolean = true,
    busy: Boolean = false,
    phone: Boolean = dsPhone(),
    now: Long? = null,
    transcript: @Composable (OpenChat) -> Unit = { PaneTranscript(it) },
    onOpenChat: (OpenChat) -> Unit = {},
) {
    when (run) {
        is Load.Loading -> DsLoading()
        is Load.Failed -> DsFailed(run.message, onRetry = cb.run.onRetry)
        is Load.Ready -> {
            val r = run.value
            val view = if (runView) r.view else null
            // The header and the "…" read the run and the view from here.
            LaunchedEffect(bench, r) { bench.run = r }
            LaunchedEffect(bench, view != null) { bench.tree = view != null }
            bench.onDetail = cb.onDetail
            bench.onOpen = cb.onOpen
            bench.onResume = cb.run.onResume
            androidx.activity.compose.BackHandler(enabled = state.chat != null || state.selected != null) {
                if (state.chat != null) state.chat = null else state.selected = null
            }
            val canvas = bench.view == BenchView.Canvas || view == null
            Box(Modifier.fillMaxSize().testTag("fac-bench")) {
                Column(Modifier.fillMaxSize().imePadding()) {
                    Box(Modifier.fillMaxWidth().weight(1f)) {
                        if (canvas) CanvasBody(r, view, state, bench, cb, phone)
                        else TreeBody(r, view!!, phone, state, cb, now)
                    }
                    if (!phone) BenchFoot(r, bench, cb, busy)
                    if (phone && r.managerChatId.isNotEmpty()) Dock(r) { state.chat = OpenChat(r.managerChatId, "Director") }
                }
                state.chat?.let { c -> Over(c, if (canvas) "Canvas" else "Tree", { state.chat = null }, { onOpenChat(c) }) { key(c.chatId) { transcript(c) } } }
            }
            // A step tapped on the canvas with no chat to open: its card as a sheet.
            state.selected?.let { sel ->
                DsBottomSheet(onDismiss = { state.selected = null }, title = "Step") {
                    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                        StepPane(r, sel, cb.run, transcript = true) { state.selected = null }
                    }
                }
            }
            BenchAsks(r, bench, cb)
        }
    }
}

/** Pause's choices, Stop's question and Recover's note: asked from the foot or the phone's sheet. */
@Composable
private fun BenchAsks(r: FactoryRun, bench: FactoryBench, cb: BenchCallbacks) {
    when (bench.ask) {
        BenchAsk.Pause -> if (cb.run.pauseOptions) PauseChoiceDialog({ bench.ask = null }) { now, reset -> bench.ask = null; cb.run.onPauseWith(now, reset) }
            else LaunchedEffect(Unit) { bench.ask = null; cb.run.onPause() }
        BenchAsk.Stop -> DsDialog({ bench.ask = null }, "Stop this factory?", description = "Its team stops; the worktree is kept") {
            Row(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2).padding(top = DsDimens.S3, bottom = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
                DsButton("Cancel", { bench.ask = null }, variant = DsButtonVariant.Ghost)
                DsButton("Stop", { bench.ask = null; cb.run.onStop() }, variant = DsButtonVariant.Danger, icon = "stop")
            }
        }
        BenchAsk.Recover -> {
            var note by remember { mutableStateOf("") }
            DsDialog({ bench.ask = null }, "Recover this run?", description = "It picks up where it was. A note goes to the Director with it.") {
                DsTextArea(note, { note = it }, Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), placeholder = "A note for the Director (optional)")
                Row(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2).padding(top = DsDimens.S3, bottom = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
                    DsButton("Cancel", { bench.ask = null }, variant = DsButtonVariant.Ghost)
                    DsButton("Recover", { bench.ask = null; cb.run.onRecover(note) }, variant = DsButtonVariant.Primary, icon = "rotate-ccw")
                }
            }
        }
        null -> Unit
    }
}

/** Tree (3.6): the Waiting card, the tiles (not on the phone), the departments and branches, then what stays from today's panel. */
@Composable
private fun TreeBody(r: FactoryRun, v: mv.obitech.crundi.api.model.RunView, phone: Boolean, state: LivePaneState, cb: BenchCallbacks, now: Long?) {
    var folds by remember(r.id) { mutableStateOf(FactoryBenches.foldsOf(r.id)) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(DsDimens.S3).testTag("fac-tree-body")) {
        // An Ask me row: the Director's chat at its card, where it is answered (the web opens the run at it).
        WaitingForYouCard(r.openWaiting, cb.onAnswer, onOpenChat = { w -> if (r.managerChatId.isNotEmpty()) state.chat = OpenChat(r.managerChatId, "Director", BenchWords.card(w)) }, onError = cb.onError)
        if (r.openWaiting.isNotEmpty()) Spacer(Modifier.height(DsDimens.S2))
        if (!phone) {
            RunTiles(v.figures, now = now)
            Spacer(Modifier.height(DsDimens.S3))
        }
        RunTree(
            v.tree, folds, onFold = { folds = it; FactoryBenches.putFolds(r.id, it) },
            onPick = { row -> pick(r, row, state) },
            head = !phone,
        )
        BenchExtra(r, cb, now ?: System.currentTimeMillis())
    }
}

/** A tree row pressed: the Director's chat for the Director and an Ask me, a person's transcript for theirs. */
private fun pick(r: FactoryRun, row: ViewRow, state: LivePaneState) {
    val chat = row.target?.chatId.orEmpty()
    val token = row.target?.tokenId.orEmpty()
    when {
        row.kind == "director" || (chat.isNotEmpty() && chat == r.managerChatId) || (row.kind == "ask" && token.isNotEmpty()) ->
            if (r.managerChatId.isNotEmpty()) state.chat = OpenChat(r.managerChatId, "Director", token.takeIf { row.kind == "ask" && it.isNotEmpty() })
        chat.isNotEmpty() -> state.chat = OpenChat(chat, row.name)
    }
}

/** What stays from today's panel at the foot of the tree: the paused line (a crashed run says Crashed, F207), the Wait steps and the review findings. */
@Composable
private fun BenchExtra(r: FactoryRun, cb: BenchCallbacks, now: Long) {
    val waits = r.openWaits
    val paused = r.paused?.takeIf { r.takesAnswers }
    val crashed = r.status == "crashed"
    if (paused == null && !crashed && waits.isEmpty() && r.findings.isEmpty()) return
    Column(Modifier.fillMaxWidth().padding(top = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        if (crashed) DsAlertLine(DsAlertTone.Warn, "Crashed", icon = "alert-triangle")
        paused?.let { DsAlertLine(DsAlertTone.Info, LiveRun.pausedText(it), icon = "pause") }
        if (waits.isNotEmpty()) DsListCard("Waits", Modifier.fillMaxWidth(), count = waits.size.toString()) {
            for (t in waits) {
                val w = t.wait!!
                val timeout = timeMs(w.timeoutAt)
                val sub = listOfNotNull(
                    if (w.kind in setOf("command", "signal") && timeout > now) "Gives up in ${LiveRun.left(timeout - now)}" else null,
                    w.last.ifEmpty { null }?.let { "Last: $it" },
                ).joinToString(" · ").ifEmpty { null }
                DsListCardRow(BenchWords.waitHead(t, now), sub = sub, icon = "wait", action = {
                    if (w.kind in setOf("command", "signal")) DsButton("Treat as timed out", { cb.run.onEndWait(t, "timeout") }, variant = DsButtonVariant.Ghost, small = true)
                    DsButton("End the wait now", { cb.run.onEndWait(t, "done") }, small = true)
                })
            }
        }
        if (r.findings.isNotEmpty()) {
            var open by remember { mutableStateOf(false) }
            val openN = r.findings.count { it.status == "open" || it.status == "claimed" }
            DsSectionHead("Review findings", count = "$openN of ${r.findings.size}", folded = !open, onToggle = { open = !open })
            if (open) for (i in r.findings) {
                val s = when (i.status) { "open" -> "open"; "claimed" -> "said fixed"; "closed" -> "verified"; "dismissed" -> "dismissed"; else -> i.status }
                DsListRow(i.id, quiet = true, wrap = true, sub = s + (if (i.blocking) ", blocking" else ", nit") + ": " + i.text + (if (i.where.isNotEmpty()) " (${i.where})" else ""),
                    lead = { DsStatusDot(if (i.status == "open") DsDotKind.Warn else DsDotKind.Idle) })
            }
        }
    }
}

/**
 * Canvas (3.6): the wait line on top (a press goes to Tree), then the live canvas, read-only, Follow at its top
 * right. Without the run's view: today's needs line in its place, with its one action.
 */
@Composable
private fun CanvasBody(r: FactoryRun, v: mv.obitech.crundi.api.model.RunView?, state: LivePaneState, bench: FactoryBench, cb: BenchCallbacks, phone: Boolean) {
    Column(Modifier.fillMaxSize()) {
        // The wait line opens what answers its first item: the Director's chat at its card (a permission, an Ask me),
        // else the Tree with the Waiting card and its action.
        if (v != null) BenchWords.waitLine(r.openWaiting)?.let {
            WaitLine(it) {
                val w = r.openWaiting.first()
                val card = BenchWords.card(w)
                if (card != null && r.managerChatId.isNotEmpty()) state.chat = OpenChat(r.managerChatId, "Director", card) else bench.show(BenchView.Tree)
            }
        }
        else LiveRun.needs(r)?.let { n ->
            Box(Modifier.padding(DsDimens.S2)) {
                DsAlertLine(
                    when (n.tone) { LiveRun.Tone.Bad -> DsAlertTone.Bad; LiveRun.Tone.You -> DsAlertTone.Warn; LiveRun.Tone.Info -> DsAlertTone.Info },
                    n.text, actionLabel = if (n.act != null) n.label else null, actionIcon = null,
                    onAction = {
                        when (n.act) {
                            LiveRun.Act.Recover -> bench.ask = BenchAsk.Recover
                            LiveRun.Act.CarryOn, LiveRun.Act.Resume -> cb.run.onResume()
                            LiveRun.Act.OpenResult, LiveRun.Act.OpenManager, LiveRun.Act.Answer -> state.chat = OpenChat(r.managerChatId, "Director")
                            null -> Unit
                        }
                    },
                )
            }
        }
        Box(Modifier.fillMaxWidth().weight(1f).testTag("fac-canvas")) {
            val snap = r.snapshot
            // The departments' folds, held here so the canvas' Open all and Close all reach them.
            val folds = rememberFrameFolds(snap?.id.orEmpty())
            if (snap != null) FactoryGraph(
                snap, r, null,
                onSelect = { nodeId ->
                    if (nodeId != null) {
                        val chat = LiveRun.chatAt(r, nodeId)
                        if (chat != null) state.chat = chat else state.selected = nodeId
                    }
                },
                live = true, follow = state.follow && state.chat == null, onManualMove = { if (state.follow) state.follow = false },
                folds = folds,
                // The server's view (Out now, the node timers, its words); null from a server without it.
                serverView = v,
            ) else DsEmpty("This run has no canvas to show")
            if (snap != null) Row(Modifier.align(Alignment.TopEnd).padding(DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                // Open all and Close all on the wide canvas (the run bar's, F41); the phone opens a frame by its own toggle.
                val depts = remember(snap) { FactoryEdit.departments(snap).keys }
                if (!phone && depts.isNotEmpty()) {
                    DsIconButton("max", "Open all", { folds.openAll() }, enabled = folds.closed.isNotEmpty())
                    DsIconButton("min", "Close all", { folds.closeAll(depts) }, enabled = !folds.closed.containsAll(depts))
                }
                DsIconButton("route", if (state.follow) "Following the work: tap to stop" else "Follow the work", { state.follow = !state.follow }, on = state.follow)
            }
        }
    }
}

/** "Waiting for you: allow `pnpm build` and 1 more" over the canvas: a ringed --warn dot, 13 / 500 --warn, a hairline under it. */
@Composable
private fun WaitLine(text: AnnotatedString, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = DsBenchDimens.BarH).clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = DsDimens.S3, vertical = DsDimens.S2).testTag("fac-waitline"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Box(Modifier.size(DsDimens.AlertIcon).border(DsDimens.Hairline, DsColors.Warn.copy(alpha = .5f), androidx.compose.foundation.shape.CircleShape), contentAlignment = Alignment.Center) {
            DsStatusDot(DsDotKind.Warn)
        }
        Text(text, style = DsType.Label.copy(color = DsColors.Warn), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
}

/** The foot (40, padding 0 12, a hairline above): Pause or Resume (Recover on a crashed run), Stop while there is a run to stop; then Move to this server and Run detail. */
@Composable
private fun BenchFoot(r: FactoryRun, bench: FactoryBench, cb: BenchCallbacks, busy: Boolean) {
    Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    Row(
        Modifier.fillMaxWidth().height(DsBenchDimens.BarH).padding(horizontal = DsDimens.S3).testTag("fac-foot"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        BenchWords.pauseAct(r)?.let { (t, ic) ->
            DsButton(t, { when (t) { "Pause" -> bench.ask = BenchAsk.Pause; "Recover" -> bench.ask = BenchAsk.Recover; else -> cb.run.onResume() } }, small = true, icon = ic, enabled = !busy)
        }
        if (r.active) DsButton("Stop", { bench.ask = BenchAsk.Stop }, variant = DsButtonVariant.GhostDanger, small = true, icon = "stop", enabled = !busy)
        Spacer(Modifier.weight(1f))
        if (r.takesAnswers) for (a in r.pcsAway) DsButton("Move to this server", { cb.run.onMoveToServer(a.workerId) }, variant = DsButtonVariant.Ghost, small = true, icon = "server", enabled = !busy,
            hint = "${a.worker} is offline: ${a.employees.joinToString(", ")} wait for it")
        DsButton("Run detail", cb.onDetail, variant = DsButtonVariant.Ghost, small = true, icon = "history")
    }
}

/** The phone's dock to the Director's chat: 52 high, the crown, "Director" over its line, and Chat. */
@Composable
private fun Dock(r: FactoryRun, onChat: () -> Unit) {
    Row(
        Modifier.padding(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S2).fillMaxWidth().height(DsBenchDimens.DockH)
            .background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
            .padding(start = DsDimens.S3, end = DsDimens.S1).testTag("fac-dock"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon("crown", size = DsDimens.Icon, tint = DsColors.Warn)
        Column(Modifier.weight(1f)) {
            Text("Director", style = DsType.Label, maxLines = 1)
            val line = BenchWords.dockLine(r)
            if (line.isNotEmpty()) Text(line, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DsButton("Chat", onChat, icon = "message-square")
    }
}

/** A person's transcript over the panel: "‹ Tree" or "‹ Canvas", their name, and Open on its own screen. */
@Composable
private fun Over(c: OpenChat, back: String, onBack: () -> Unit, onOpen: () -> Unit, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize().background(DsColors.Bg1).blockTouchesBelow().testTag("fac-over")) {
        Row(Modifier.fillMaxWidth().height(DsBenchDimens.BarH).padding(horizontal = DsDimens.S1), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsButton(back, onBack, variant = DsButtonVariant.Ghost, small = true, icon = "chevron-left")
            Text(c.name, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            DsIconButton("external-link", "Open on its own screen", onOpen)
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        Box(Modifier.fillMaxWidth().weight(1f)) { content() }
    }
}

/** The real chat, as a pane shows it (no header of its own), at the pane's text size once (the pane already scaled it), at its card when it has one. */
@Composable
private fun PaneTranscript(c: OpenChat) {
    val p = LocalPane.current
    CompositionLocalProvider(LocalPane provides (p?.copy(fontScale = 1f) ?: PaneInfo("factory-transcript", PaneKind.Factory))) { ChatRoute(c.chatId, card = c.card) }
}

/** Touches over this layer stop here, not at the canvas beneath. */
private fun Modifier.blockTouchesBelow() = this.then(Modifier.pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } })

// ═══ The header's hook (PaneFrame reads these for PaneKind.Factory) ═══

/** The Factory pane's header while a run goes: "Factory", the run in the kind's place, its dot and timer. Null: nothing runs. */
fun factoryPaneHead(paneKey: String): PaneHead? {
    val r = FactoryBenches.of(paneKey)?.run ?: return null
    return PaneHead("factory", "Factory", BenchWords.runName(r), BenchWords.state(r), "Close panel", false)
}

/** A run shows in this Factory pane: its header then carries the run, Tree | Canvas and the panel's own folds. */
fun factoryPaneHasRun(paneKey: String) = FactoryBenches.of(paneKey)?.run != null

/** The header's run after "Factory" (the web's fac-ph-run): the name and its mono short id, the dot, the timer from 504 up; under 458 the word "Factory" goes first, then the name truncates. */
@Composable
fun FactoryPaneRun(paneKey: String, width: androidx.compose.ui.unit.Dp, phone: Boolean = false) {
    val r = FactoryBenches.of(paneKey)?.run ?: return
    DsPanelRun(
        r.factoryName.ifEmpty { "Factory" }, BenchWords.state(r), timer = width >= DsBenchDimens.FoldTimer,
        title = if (width < DsBenchDimens.FoldWord) "" else "Factory", phone = phone, id = FactoryWords.short(r),
    )
}

/** The Factory pane's own fold while a run shows: Pin and Full screen go into "…" under 564 (the web's fac-ph), not at 360. */
fun factoryPaneFold(paneKey: String, fold: DsPanelFold, width: androidx.compose.ui.unit.Dp) =
    if (factoryPaneHasRun(paneKey) && width < DsBenchDimens.FoldOpen) fold.copy(pinFull = false) else fold

/**
 * The header's own tools while a run goes: Tree | Canvas (icons list and network; under 447 the icons alone)
 * and Open in Factories; with no run, Refresh. They fold into "…" with the panel's tools.
 */
@Composable
fun RowScope.FactoryPaneTools(paneKey: String, fold: DsPanelFold, width: androidx.compose.ui.unit.Dp, onRefresh: () -> Unit) {
    val b = FactoryBenches.of(paneKey)
    val r = b?.run
    if (b == null || r == null) { DsIconButton("refresh", "Refresh", onRefresh); return }
    if (!fold.tools) return
    if (b.tree) DsSegmented(
        if (width < DsBenchDimens.FoldSegWords) listOf("", "") else listOf("Tree", "Canvas"),
        if (b.view == BenchView.Tree) 0 else 1, { b.show(if (it == 0) BenchView.Tree else BenchView.Canvas) },
        icons = listOf("list", "network"),
        modifier = Modifier.semantics { contentDescription = "View: Tree or Canvas" },
    )
    if (width >= DsBenchDimens.FoldOpen) DsIconButton("max", "Open in Factories", b.onOpen)
}

/** The desktop "…" rows: Tree and Canvas ticked, then Open in Factories when it has folded. */
@Composable
fun ColumnScope.FactoryPaneMenuItems(paneKey: String, fold: DsPanelFold, width: androidx.compose.ui.unit.Dp, onRefresh: () -> Unit, done: () -> Unit) {
    val b = FactoryBenches.of(paneKey)
    if (b?.run == null) { if (!fold.tools) DsMenuItem("Refresh", { done(); onRefresh() }, tick = false, icon = "refresh"); return }
    if (b.tree) {
        DsMenuItem("Tree", { done(); b.show(BenchView.Tree) }, selected = b.view == BenchView.Tree, icon = "list")
        DsMenuItem("Canvas", { done(); b.show(BenchView.Canvas) }, selected = b.view == BenchView.Canvas, icon = "network")
    }
    if (!fold.tools || width < DsBenchDimens.FoldOpen) DsMenuItem("Open in Factories", { done(); b.onOpen() }, tick = false, icon = "max")
    DsMenuSeparator()
}

/** The phone's "…" sheet (O5): the figures, Tree and Canvas ticked, Run detail, Pause or Resume, Stop last in red (it asks). */
@Composable
fun ColumnScope.FactoryPaneSheetRows(paneKey: String, onRefresh: () -> Unit, done: () -> Unit) {
    val b = FactoryBenches.of(paneKey)
    val r = b?.run
    if (b == null || r == null) { DsSheetRow("refresh", "Refresh", { done(); onRefresh() }); return }
    r.view?.figures?.let { f ->
        val now = rememberRunNow(f.since != null)
        DsSheetInfo(FactoryWords.infoLine(f, now))
    }
    for (row in BenchWords.sheetRows(r, b.view, b.tree)) DsSheetRow(
        row.icon, row.title,
        {
            when (row.act) {
                "tree" -> b.show(BenchView.Tree)
                "canvas" -> b.show(BenchView.Canvas)
                "detail" -> { done(); b.onDetail() }
                "pause" -> { done(); b.ask = BenchAsk.Pause }
                "resume" -> { done(); b.onResume() }
                "recover" -> { done(); b.ask = BenchAsk.Recover }
                "stop" -> { done(); b.ask = BenchAsk.Stop }
            }
        },
        danger = row.danger,
        // Tree and Canvas are a ticked pair: the check at the chosen one's end (the web's sheet).
        trailing = if (row.checked == true) (@Composable { DsIcon("check", size = DsDimens.IconRow, tint = DsColors.T1) }) else null,
    )
}

// ═══ No run going: the panel's start page (3.7) ═══

@Stable
class FactoryPanelCallbacks(
    val onStart: () -> Unit = {},
    val onOpenRun: (FactoryRun) -> Unit = {},
    val onOpenTrigger: (FactoryTrigger?) -> Unit = {},
)

/** What a factory is and Start a factory, the earlier runs (the last 8, open) and the project's triggers (open when any). */
@Composable
fun FactoryPanelScreen(
    runs: List<FactoryRun>,
    triggers: Load<List<FactoryTrigger>>,
    cb: FactoryPanelCallbacks = FactoryPanelCallbacks(),
    now: Long = System.currentTimeMillis(),
    initialRunsOpen: Boolean = true,
    phone: Boolean = dsPhone(),
) {
    val store = FactoryBenches.store
    var runsOpen by remember { mutableStateOf(store?.section("past") ?: initialRunsOpen) }
    var triggersOpen by remember { mutableStateOf(store?.section("trig")) }
    val past = runs.sortedByDescending { it.createdAtMs }.take(8)
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(DsDimens.S3).testTag("fac-idle")) {
        Text(
            "A team you designed takes one change request to a merged result in its own worktree. One runs at a time per project.",
            style = DsType.Desc, modifier = Modifier.widthIn(max = DsBenchDimens.LedeMaxW).padding(bottom = DsDimens.S3),
        )
        DsButton("Start a factory", cb.onStart, variant = DsButtonVariant.Primary, icon = "play", modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(DsDimens.S4))
        if (past.isNotEmpty()) {
            DsSectionHead("Earlier runs", count = past.size.toString(), folded = !runsOpen, onToggle = { runsOpen = !runsOpen; store?.putSection("past", runsOpen) })
            if (runsOpen) for (r in past) RunRow(r, now, phone = phone) { cb.onOpenRun(r) }
            Spacer(Modifier.height(DsDimens.S4))
        }
        val list = triggers.valueOrNull.orEmpty()
        val tOpen = triggersOpen ?: list.isNotEmpty()
        // Its count (0 too) and Add a trigger in the head, so it is there folded or not (3.7, the web's).
        DsSectionHead(
            "Triggers", count = list.size.toString(), folded = !tOpen, onToggle = { triggersOpen = !tOpen; store?.putSection("trig", !tOpen) },
            end = { DsButton("Add a trigger", { cb.onOpenTrigger(null) }, variant = DsButtonVariant.Ghost, small = true, icon = "plus") },
        )
        if (tOpen) {
            when (triggers) {
                is Load.Loading -> DsLoading(fill = false)
                is Load.Failed -> DsFailed(triggers.message, onRetry = null)
                is Load.Ready -> if (list.isEmpty()) Text(
                    "Start a factory at a time of day, when a kanban card enters a column, or when a webhook is called. The change request is filled in from the card or the call.",
                    style = DsType.Meta, modifier = Modifier.padding(top = DsDimens.S1, bottom = DsDimens.S1),
                )
            }
            for (t in list) TriggerRow(t, now = now, phone = phone) { cb.onOpenTrigger(t) }
        }
    }
}
