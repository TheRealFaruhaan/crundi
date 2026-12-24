package mv.obitech.crundi.ui.planning

import mv.obitech.crundi.api.model.RunView as ServerRunView
import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerInputChange
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.withTimeoutOrNull
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryEdge
import mv.obitech.crundi.api.model.FactoryNode
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.Position
import mv.obitech.crundi.api.model.RunBranchState
import mv.obitech.crundi.api.model.RunBranches
import mv.obitech.crundi.api.model.RunHistoryItem
import mv.obitech.crundi.api.model.RunLoop
import mv.obitech.crundi.api.model.RunToken
import mv.obitech.crundi.api.model.ViewRow
import mv.obitech.crundi.api.model.ViewRowState
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPill
import mv.obitech.crundi.ui.ds.DsMinimap
import mv.obitech.crundi.ui.ds.DsMiniItem
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsWorkTimer
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** How each kind of step looks: icon, its colour, kind word. As tools/factory-flow/src/nodes.jsx. */
internal data class NodeLook(val icon: String, val head: Color, val kind: String)

internal fun lookOf(type: String) = when (type) {
    "start" -> NodeLook("play", DsColors.Ok, "Start")
    "manager" -> NodeLook("crown", DsColors.Warn, "Director")
    // A manager's own node (the Director's is the one above).
    "manager:own" -> NodeLook("crown", DsColors.Accent, "Manager")
    "employee" -> NodeLook("user", DsColors.T3, "Step")
    "decision" -> NodeLook("decide", DsColors.T3, "Decision")
    "join" -> NodeLook("join", DsColors.T3, "Join")
    "ask" -> NodeLook("ask", DsColors.Warn, "Ask me")
    "wait" -> NodeLook("wait", DsColors.T3, "Wait")
    "end" -> NodeLook("flag", DsColors.Ok, "Result")
    else -> NodeLook("circle", DsColors.T3, type)
}

/** The look of a step: a manager's own node says Manager, the top one Director. */
internal fun lookOf(n: FactoryNode) = lookOf(if (FactoryEdit.isManagerNode(n)) "manager:own" else n.type)

/** A step's state in a run. */
internal enum class NodeState { Idle, Visited, Active, Retired }

/** Who is at a step this second and what they are doing (the live graph, as the web's node.data.doing). */
internal data class Doing(val who: String, val text: String, val state: String, val chatId: String, val job: String? = null)

/**
 * What a node shows in a run (3.4.2): its state dot (still: green says someone
 * works there), the sub line ([warn] when it waits on the person; empty keeps
 * the node's own line), a tick when it is [done], faded when [notStarted],
 * and the start of its mono timer ([since], only while live).
 */
internal data class NodeLive(val dot: DsDotKind, val sub: String, val warn: Boolean, val done: Boolean, val notStarted: Boolean, val since: Long? = null)

/** A frame's line in a run and its tone: "" (--t3), idle (not started), warn or bad (live.js's frames). */
internal data class FrameLine(val text: String, val tone: String = "")

/** A branch that is out now, for the Out now card: "**Shell**, Web shell, round 2: Web reviewer". */
internal data class OutRow(val name: String, val where: String, val at: String, val warn: Boolean, val nodeId: String)

/** A return its manager has not read yet: "**UI** back from UI reviewer, for Mobile lead". */
internal data class ReturnRow(val name: String, val words: String, val nodeId: String)

/**
 * What the run says about each step: tokens on it, visited, blocked, retired.
 * [live] (the workbench pane's live graph) adds who is at work there and
 * what they are doing, and draws a job the Director handed out on that
 * person's own step, as the web's viewer does. [since] is when each node's
 * live clock started (the run's `view`, D10): a node without one shows no
 * timer. [times] is when each history line was made, by its seq (the journal's).
 */
internal class RunView(val run: FactoryRun?, val live: Boolean = false, val since: Map<String, Long> = emptyMap(), val times: Map<Int, Long> = emptyMap()) {
    private val visited: Set<String> = run?.history?.mapNotNull { it.nodeId.ifEmpty { null } }?.toSet().orEmpty() +
        run?.tokens?.map { it.nodeId }.orEmpty() + (run?.snapshot?.nodes?.filter { it.type == "start" }?.map { it.id }.takeIf { run != null }.orEmpty())

    /** Set in the replay (replayRun), whose run has no tokens but the shown line's. */
    private val replaySeats: ReplaySeats? by lazy { run?.takeIf { r -> r.tokens.any { it.id == REPLAY_TOKEN } }?.let { r -> r.snapshot?.let { ReplaySeats(it, r.history) } } }

    fun tokens(id: String) = run?.tokens?.filter { it.nodeId == id }.orEmpty()

    /** The run is moving (not crashed, paused, stopped or finished): there is live activity to show. */
    private val moving = live && run != null && run.status !in setOf("crashed", "paused", "stopped", "finished")

    /**
     * A live run that is not moving (crashed, paused, stopped, finished): no green anywhere, neither a step's dot, a
     * branch's chip nor the way to the work; where someone was stays marked, hollow (live.js, F238).
     */
    val still = live && run != null && !moving

    /** Jobs the Director handed out, each drawn on the first step of its person (nodeId of that step to the token). */
    private val jobs: Map<String, RunToken> = if (!moving) emptyMap() else buildMap {
        for (t in run!!.tokens.filter { it.job != null && it.status == "work" }) {
            // On that person's own step: an employee's, or a manager's node (a job may go to a manager too).
            val at = run.snapshot?.nodes?.firstOrNull { (it.type == "employee" || FactoryEdit.isManagerNode(it)) && it.employeeId == t.employeeId && tokens(it.id).none { k -> k.status == "work" || k.status == "answer" } } ?: continue
            if (!containsKey(at.id)) put(at.id, t)
        }
    }

    /** Who is here now and what they are doing, from their chat; null when nobody is at work here. */
    fun doing(n: FactoryNode): Doing? {
        if (!moving) return null
        val r = run!!
        val tok = tokens(n.id).firstOrNull { it.status == "work" || it.status == "answer" }
        if (tok != null) {
            val e = r.employees[tok.employeeId]
            // The Director's chat and name only for the Director's own node; a manager's node is its manager's.
            val director = FactoryEdit.isDirectorNode(n)
            val chat = e?.chatId?.ifEmpty { null } ?: if (director) r.managerChatId else ""
            val who = tok.employee.ifEmpty { e?.name?.ifEmpty { null } ?: FactoryEdit.shownName(r.snapshot?.roster?.firstOrNull { it.id == tok.employeeId }).ifEmpty { if (director) "Director" else "" } }
            return Doing(who, e?.activity?.text?.ifEmpty { null } ?: if (tok.status == "answer") "Deciding" else "Starting", e?.activity?.state.orEmpty(), chat)
        }
        val job = jobs[n.id] ?: return null
        val e = r.employees[job.employeeId]
        return Doing(job.employee.ifEmpty { e?.name.orEmpty() }, "Job: " + (e?.activity?.text?.ifEmpty { null } ?: job.job.orEmpty().lineSequence().firstOrNull().orEmpty().take(60)), e?.activity?.state.orEmpty(), e?.chatId.orEmpty(), job.id)
    }

    /**
     * Where the work is, for the camera to follow: steps with someone working,
     * deciding, asking, waiting or joining there, and the steps a job is drawn on.
     */
    fun activeIds(): List<String> {
        if (run == null || !live) return emptyList()
        val at = run.tokens.filter { it.nodeId.isNotEmpty() && it.job == null && it.status in setOf("work", "answer", "ask", "wait", "join") }.map { it.nodeId }
        return (at + jobs.keys).distinct().sorted()
    }

    fun state(n: FactoryNode): NodeState {
        if (run == null) return NodeState.Idle
        val emp = n.employeeId?.let { e -> run.employees[e] }
        return when {
            tokens(n.id).isNotEmpty() || n.id in jobs -> NodeState.Active
            emp?.retired == true -> NodeState.Retired
            n.id in visited -> NodeState.Visited
            else -> NodeState.Idle
        }
    }

    fun visited(id: String) = id in visited

    private fun blocked(t: List<RunToken>) = t.any { it.blocked } || t.firstOrNull()?.let { f -> run?.permissions?.any { p -> !p.sent && p.employee.isNotEmpty() && p.employee == f.employee } } == true

    /**
     * Who holds a step in the Dry run (convert.js holdLive; F247), said by the step itself in its sub line and dot: the
     * word of the first token at work there (else the first), "Working", "Deciding", "Waiting on you", "Waiting", "On a
     * job" (the Director's job handed out) or "Waiting for its branches", with "×2" when two hold it, and its dot:
     * --warn waiting on you, --ok at work, hollow while waiting.
     */
    fun hold(n: FactoryNode): Pair<String, DsDotKind>? = holdIn(listOf(n.id))

    /** Who holds the work anywhere in [ids] (a closed department: its manager and every step in it). */
    fun holdIn(ids: Collection<String>): Pair<String, DsDotKind>? {
        val list = ids.distinct().flatMap { tokens(it) }.filter { it.status in HOLD_WORDS }
        if (list.isEmpty()) return null
        val t = list.firstOrNull { it.status != "idle" } ?: list.first()
        val dot = when (t.status) { "ask" -> DsDotKind.Warn; "work", "answer", "delegated" -> DsDotKind.Ok; else -> DsDotKind.Parked }
        return holdWords(list.map { it.status }) to dot
    }

    /** The last thing said at this step (the newest handoff there). */
    fun lastSummary(id: String) = run?.history?.lastOrNull { it.nodeId == id && it.summary.isNotEmpty() }?.summary

    // ─── The live canvas (3.4.2, 3.4.3) ───

    private fun branchesAt(home: String): RunBranches? = run?.branches?.firstOrNull { it.nodeId == home }

    /** One of a manager's branches as it stands in the run. */
    fun branchState(home: String, id: String): RunBranchState? = branchesAt(home)?.list?.firstOrNull { it.id == id }

    /** A loop's limit and use in the run ('factory-run-limits'). */
    fun loop(edgeId: String): RunLoop? = run?.loops?.firstOrNull { it.edgeId == edgeId }

    /** The returns [home] has not read yet: the newest branch-backs, as many as the server counts unread. */
    fun unreadReturns(home: String): List<RunHistoryItem> {
        val n = branchesAt(home)?.unread ?: 0
        if (n <= 0) return emptyList()
        return run?.history?.filter { it.type == "branch-back" && it.nodeId == home }.orEmpty().takeLast(n)
    }

    /** A manager's branches in a few words: "2 of 3 out, 1 unread". */
    private fun branchesLine(b: RunBranches): String {
        val out = b.list.count { it.out }
        return "$out of ${b.list.size} out" + if (b.unread > 0) ", ${b.unread} unread" else ""
    }

    /** The server's own row for a step, as live.js takes it: the first of the tree that points at it. Null: an older server, or the replay. */
    private fun rowOf(id: String): Pair<ViewRow, ViewRowState>? = run?.takeIf { live }?.view?.tree?.firstOrNull { it.target?.nodeId == id }?.let { r -> r.state?.let { r to it } }

    private fun rowDot(st: ViewRowState) = when (st.dot) {
        "live" -> if (still) DsDotKind.Parked else DsDotKind.Ok
        "ok", "done" -> DsDotKind.Idle
        "warn" -> DsDotKind.Warn
        "bad" -> DsDotKind.Bad
        else -> DsDotKind.Parked
    }

    /** What a node shows in the run; null without a run. */
    fun nodeLive(n: FactoryNode): NodeLive? {
        if (run == null) return null
        rowOf(n.id)?.let { (row, st) ->
            return NodeLive(rowDot(st), row.sub, warn = row.subTone == "warn", done = st.tick, notStarted = st.dot.isEmpty() && !st.tick && tokens(n.id).isEmpty(), since = st.since?.takeIf { moving })
        }
        val b = branchesAt(n.id)?.takeIf { it.list.isNotEmpty() }
        val clock = if (moving) since[n.id] else null
        return when (state(n)) {
            NodeState.Active -> {
                val t = tokens(n.id).ifEmpty { listOfNotNull(jobs[n.id]) }
                val first = t.firstOrNull()
                val d = doing(n)
                val (sub, warn) = when {
                    blocked(t) -> "Needs you: a permission" to true
                    first?.status == "ask" -> "Waiting for your answer" to true
                    b != null && (first?.status == "idle" || b.list.any { it.out }) -> branchesLine(b) to false
                    d != null -> d.text to false
                    first?.status == "wait" -> "Waiting" to false
                    first?.status == "join" || first?.status == "idle" -> "Waiting for its branches" to false
                    first?.status == "finished" -> "Finished" to false
                    first?.status == "answer" -> "Deciding" to false
                    else -> "Working" to false
                }
                NodeLive(if (warn) DsDotKind.Warn else if (still) DsDotKind.Parked else DsDotKind.Ok, sub, warn, done = false, notStarted = false, since = clock)
            }
            NodeState.Retired -> NodeLive(DsDotKind.Idle, "Retired", false, done = true, notStarted = false)
            NodeState.Visited -> NodeLive(DsDotKind.Idle, b?.let { branchesLine(it) }.orEmpty(), false, done = true, notStarted = false)
            NodeState.Idle -> NodeLive(DsDotKind.Parked, "", false, done = false, notStarted = true)
        }
    }

    /**
     * A department's frame line in the run (live.js liveDecor's frames): the server's own word on it ("Out, round 1": its
     * round in its parent's branch, never its own branches'; "Working", "Finished 21:02, then Web tester", "Escalated in
     * round 1", in amber). Without one (an older server, the replay) the same from the run: at work first, then finished
     * only when its manager's last turn was its Finish, not started until it took one (F266). Null: nothing to say (the frame keeps its own line).
     */
    fun deptLine(home: String): FrameLine? {
        val r = run ?: return null
        r.view?.departments?.firstOrNull { it.nodeId == home }?.let { d ->
            val at = parseInstant(d.finishedAt)?.let { " " + FactoryRunRows.hm(it.toEpochMilli()) }.orEmpty()
            val round = max(1, d.round)
            return when (d.state) {
                "not-started" -> FrameLine("Not started", "idle")
                "out", "waiting" -> FrameLine("Out, round $round")
                "working" -> FrameLine("Working")
                "finished" -> FrameLine("Finished$at")
                "after" -> FrameLine("Finished$at" + d.after?.label?.ifEmpty { null }?.let { ", then $it" }.orEmpty())
                "stopped" -> FrameLine("Stopped")
                "escalated" -> FrameLine("Escalated in round $round", "warn")
                else -> null
            }
        }
        val last = r.history.lastOrNull { it.nodeId == home && (it.type == "handoff" || it.type == "escalate") }
        val finished = last?.finish == true
        // The replay has only the lines: where each department stood by then is worked out from them (ReplaySeats).
        val seats = replaySeats
        val round = seats?.round(home) ?: r.snapshot?.let { FactoryEdit.walkTree(it) }?.managers?.get(home)?.let { m -> m.parent?.let { branchState(it, m.parentBranch) } }?.round ?: 1
        return when {
            branchesAt(home)?.list?.any { it.out } == true -> FrameLine("Out, round ${max(1, round)}")
            seats?.atWork(home) ?: tokens(home).isNotEmpty() -> FrameLine("Working")
            finished -> {
                val f = r.snapshot
                val to = f?.edges?.firstOrNull { it.source == home && it.sourceHandle == "finish" }?.let { e -> f.nodes.firstOrNull { it.id == e.target } }?.takeIf { it.type != "manager" }
                FrameLine("Finished" + times[last!!.seq]?.let { " " + FactoryRunRows.hm(it) }.orEmpty() + (if (f != null && to != null) ", then " + FactoryEdit.nodeName(f, to) else ""))
            }
            // Only the last lines of a long run are sent: what came before them is not known.
            last != null || r.history.firstOrNull()?.let { it.type != "start" && it.seq > 1 } == true -> null
            else -> FrameLine("Not started", "idle")
        }
    }

    /** The Director's frame's line (live.js): how a run that is over ended, else the server's line in its tone ("Mobile and Web out", "1 waiting on you" in amber, "Failed" in red); null without either. */
    fun directorLine(): FrameLine? {
        val r = run?.takeIf { live } ?: return null
        val how = when (r.outcome?.how) { "merged", "auto" -> "Merged"; "kept" -> "Kept on its branch"; "discarded" -> "Discarded"; "undone" -> "Merge undone"; else -> "" }
        val over = if (how.isNotEmpty() && r.status in setOf("finished", "stopped", "merged", "kept", "discarded")) how
            else when (r.status) { "merged" -> "Merged"; "kept" -> "Kept on its branch"; "discarded" -> "Discarded"; else -> "" }
        if (over.isNotEmpty()) return FrameLine(over)
        return r.view?.takeIf { it.line.isNotEmpty() }?.let { FrameLine(it.line, it.lineTone) }
    }

    /**
     * What a closed department's box shows in the run (Viewer.jsx): the department's own line, with the dot, tick and clock
     * of the server's row for it (the first tree row that points at it, as live.js takes it; F264), else its manager's;
     * faded until it starts.
     */
    fun closedLive(n: FactoryNode): NodeLive? {
        val own = nodeLive(n) ?: return null
        val line = deptLine(n.id)
        val row = run?.view?.tree?.firstOrNull { it.target?.nodeId == n.id }
        val x = row?.state?.let { st -> NodeLive(rowDot(st), "", warn = row.subTone == "warn", done = st.tick, notStarted = false, since = st.since?.takeIf { moving }) } ?: own
        return x.copy(sub = line?.text.orEmpty(), warn = line?.tone == "warn" || (line?.tone != "idle" && x.warn), notStarted = line?.tone == "idle")
    }

    /** A connection taken in this run: the server's count (edgeCounts, F245; a department that finished took its Finish), else, on an older server, both its ends reached. */
    fun used(e: FactoryEdge): Boolean {
        val counts = run?.edgeCounts ?: return run != null && visited(e.source) && visited(e.target)
        return (counts[e.id] ?: 0) > 0 || (e.sourceHandle == "finish" && run.view?.departments.orEmpty().any { it.nodeId == e.source && it.state in setOf("finished", "after") })
    }

    /** A connection on the way to where work is now: drawn in --ok, held still. */
    fun hot(e: FactoryEdge) = run != null && !still && visited(e.source) && tokens(e.target).any { it.status != "idle" }

    /** Branches out now, every manager's, for the Out now card. */
    fun outNow(): List<OutRow> {
        val r = run ?: return emptyList()
        val snap = r.snapshot
        return r.branches.flatMap { b ->
            b.list.filter { it.out }.map { st ->
                val toks = r.tokens.filter { it.branch?.home == b.nodeId && it.branch.id == st.id }
                val asking = toks.firstOrNull { it.status == "ask" }
                val stuck = toks.firstOrNull { blocked(listOf(it)) }
                val home = snap?.nodes?.firstOrNull { it.id == b.nodeId }
                val dept = if (home != null && FactoryEdit.isManagerNode(home)) FactoryEdit.frameName(snap, home.id) else ""
                val at = when {
                    stuck != null -> stuck.employee.ifEmpty { "Someone" } + " waits for a permission"
                    asking != null -> "Ask me waits for your answer"
                    else -> LiveRun.branchAt(r, b.nodeId, st.id)
                }
                OutRow(st.name.ifEmpty { st.id }, listOf(dept, "round ${st.round}").filter { it.isNotEmpty() }.joinToString(", "), at, stuck != null || asking != null, toks.firstOrNull()?.nodeId?.ifEmpty { null } ?: b.nodeId)
            }
        }
    }

    /** Returns waiting to be read, every manager's, for the same card. */
    fun returnsToRead(): List<ReturnRow> {
        val r = run ?: return emptyList()
        return r.branches.flatMap { b ->
            val reader = if (b.nodeId == r.snapshot?.nodes?.firstOrNull { FactoryEdit.isDirectorNode(it) }?.id) "the Director" else b.name.ifEmpty { "its manager" }
            unreadReturns(b.nodeId).map { h ->
                val from = h.from.ifEmpty { h.after }
                ReturnRow(h.name.ifEmpty { h.branch }, "back" + (if (from.isNotEmpty()) " from $from" else "") + ", for $reader", b.nodeId)
            }
        }
    }
}

/**
 * The run's `view` as the server words it (the build spec's 1.5.2, 'factory-run-view'): the live
 * clocks by node (a tree row's state.since), the Out now rows and the returns to read. Null where the
 * server sent no view, so the canvas works them out from the run as before.
 */
internal object ServerView {
    /** Each node's live clock start, from the tree rows' state (the first row of a node wins). */
    fun since(view: ServerRunView?): Map<String, Long> {
        val out = LinkedHashMap<String, Long>()
        for (r in view?.tree.orEmpty()) {
            val at = r.state?.since ?: continue
            val node = r.target?.nodeId.orEmpty()
            if (node.isNotEmpty() && node !in out) out[node] = at
        }
        return out
    }

    /** "Shell, Web shell, round 2 of 3: Web reviewer, reviewing", where the branch's step is. */
    fun out(view: ServerRunView?, f: Factory): List<OutRow>? = view?.out?.map { o ->
        val where = listOf(o.dept.takeIf { it != o.name }.orEmpty(), if (o.round > 0) "round ${o.round}" + (if (o.of > 0) " of ${o.of}" else "") else "").filter { it.isNotEmpty() }.joinToString(", ")
        OutRow(o.name, where, o.words, o.tone == "warn", nodeOf(f, o.step, o.home))
    }

    /** "Design system read by the Director now", "Tokens queued for Web lead". */
    fun returns(view: ServerRunView?, f: Factory): List<ReturnRow>? = view?.returns?.map { ReturnRow(it.name, it.words, it.home) }

    private fun nodeOf(f: Factory, step: String, home: String): String =
        f.nodes.firstOrNull { step.isNotEmpty() && FactoryEdit.nodeName(f, it) == step }?.id ?: home
}


/** The out handles of a step, in order, with their labels. */
internal fun handlesOf(n: FactoryNode, edges: List<FactoryEdge>): List<Pair<String, String>> {
    val used = edges.filter { it.source == n.id && it.kind != "note" }.map { it.sourceHandle }
    val base = when (n.type) {
        // With branches, each is an output named after it; without, the one "out" as before.
        "manager" -> FactoryEdit.branchesOf(n).let { b -> if (b.isEmpty()) listOf("out" to "", "finish" to "Finish") else b.map { it.id to it.name.ifEmpty { "Branch" } } + ("finish" to "Finish") }
        "decision" -> when (n.decision?.kind) {
            "yesno", null -> listOf("yes" to "Yes", "no" to "No")
            else -> n.decision?.options.orEmpty().map { it.id to it.label }
        }
        "ask" -> n.ask?.replies?.map { it.id to it.label }.orEmpty()
        "wait" -> if (n.wait?.kind in setOf("command", "signal")) listOf("done" to "Done", "timeout" to "Timed out") else listOf("out" to "")
        "end" -> emptyList()
        else -> listOf("out" to "")
    }
    val extra = used.filter { u -> base.none { it.first == u } }.distinct().map { it to if (it == "none") "None" else it }
    return base + extra
}

internal fun nodeBody(n: FactoryNode, f: Factory): String = when (n.type) {
    "start" -> "The task comes in"
    "manager" -> if (!FactoryEdit.isManagerNode(n)) "Leads the team, decides the end" else f.roster.firstOrNull { it.id == n.employeeId }?.let { m ->
        val b = FactoryEdit.branchesOf(n).size
        "Runs " + (m.department?.ifEmpty { null } ?: FactoryEdit.shownName(m).ifEmpty { "a department" }) + " · " + if (b == 0) "no branches yet" else "$b branch${if (b == 1) "" else "es"}"
    } ?: "Nobody assigned"
    "employee" -> f.roster.firstOrNull { it.id == n.employeeId }?.let { m ->
        listOf(FactoryEdit.shownName(m), m.model.ifEmpty { "default model" }, if (m.memory == "fresh") "fresh each time" else "keeps memory").joinToString(" · ")
    } ?: "Nobody assigned"
    "decision" -> n.decision?.let { d ->
        listOf(d.question.ifEmpty { null }, when (d.kind) { "yesno" -> "Yes / no"; "many" -> "Pick any"; else -> "Pick one" }).filterNotNull().joinToString(" — ")
    } ?: "Yes / no"
    "join" -> "Waits for the branches"
    "ask" -> n.ask?.prompt.orEmpty()
    "wait" -> n.wait?.let(::waitText) ?: ""
    "end" -> "The result, presented by the Director"
    else -> ""
}

/**
 * A node's one line under its name on the canvas (3.3.3), as the web's (nodes.jsx body): a person's model, and
 * "keeps memory" for the Director and a manager unless Fresh, for a step only when set to Keep ("Opus, high, keeps
 * memory"); for the other steps a few words of what they do.
 */
internal fun nodeSub(n: FactoryNode, f: Factory): String {
    val person = if (n.type == "employee" || n.type == "manager") f.roster.firstOrNull { it.id == FactoryEdit.rosterOfNode(n) } else null
    fun model(m: mv.obitech.crundi.api.model.FactoryMember): String {
        val name = if (m.model.isEmpty()) "Default model" else FactoryEdit.MODELS.firstOrNull { it.first == m.model }?.second ?: m.model
        return name + (if (m.effort.isNotEmpty()) ", " + m.effort else "")
    }
    return when (n.type) {
        "start" -> "The task comes in"
        "manager" -> if (person == null && FactoryEdit.isManagerNode(n)) "Nobody assigned"
        else listOfNotNull(person?.let(::model), if (person != null && person.memory != "fresh") "keeps memory" else null).joinToString(", ")
        "employee" -> if (person == null) "Nobody assigned" else model(person) + (if (person.memory == "keep") ", keeps memory" else "")
        "join" -> f.nodes.firstOrNull { it.id == n.join?.forkId }?.let { "Waits for " + it.label.ifEmpty { "its decision" } } ?: "Choose which decision it joins"
        "ask" -> n.ask?.prompt?.ifEmpty { null } ?: "No question yet"
        "wait" -> n.wait?.let(::waitText).orEmpty()
        "end" -> "Presented by the Director"
        else -> ""
    }
}

/**
 * The editor's hold on the graph ([FactoryGraph] edit). A tap on a step
 * selects it (or, while connecting, connects to it); a long press and drag
 * moves it; a long press without moving starts connecting from it. Each
 * connection's label (or a dot on an unlabelled one) is tapped to select
 * it. Every callback is the editor's; the graph only reports.
 */
class GraphEdit(
    val selectedEdge: String? = null,
    /** Connecting from this step's output (step id to output): steps it may not lead to are dimmed. */
    val connectFrom: Pair<String, String>? = null,
    val canConnectTo: (String) -> Boolean = { true },
    val onMove: (String, Position) -> Unit = { _, _ -> },
    val onLongPress: (String) -> Unit = {},
    /** Nothing moves now (a dry run is on): a step held and dragged stays where it is, and [onMove] says why. */
    val still: Boolean = false,
    val onEdge: (String) -> Unit = {},
    val onBackground: () -> Unit = {},
    /** The middle of what is on screen, in factory coordinates: where Add puts a step. */
    val onViewCentre: (Position) -> Unit = {},
    /** Centre the camera on this step whenever [focusKey] changes (going to an issue). */
    val focusNode: String? = null,
    val focusKey: Int = 0,
    /** The errors to show on the canvas: a step's id to its first error's words (a card beside it, its edge in --bad). */
    val issues: Map<String, String> = emptyMap(),
    /** Connections with an error: drawn in --bad. */
    val edgeIssues: Set<String> = emptySet(),
    /** Fit the whole flow in view whenever this changes (the bar's Fit, after Tidy). */
    val fitKey: Int = 0,
    /** The factory's validation: a closed department whose manager's step has an issue shows it, 22 taller. */
    val validation: mv.obitech.crundi.api.model.FactoryValidation? = null,
)

/** How far zoom goes (the build spec's 3.3.3: 15% to 200%); "fit" never zooms in past 120%. */
internal const val FIT_FLOOR = 0.15f
internal const val ZOOM_MAX = 2f
/** A pinch: never further out than fit goes ([FIT_FLOOR]), so a view that opened fitted does not jump at the first touch. */
internal fun pinchScale(scale: Float, zoom: Float): Float = (scale * zoom).coerceIn(FIT_FLOOR, ZOOM_MAX)

/** The Zoom out button: one step out, down to the same floor (it never zooms in). */
internal fun zoomOutScale(scale: Float): Float = (scale / 1.25f).coerceAtLeast(FIT_FLOOR)

/** The Zoom in button: one step in, up to 200%. */
internal fun zoomInScale(scale: Float): Float = (scale * 1.25f).coerceAtMost(ZOOM_MAX)

internal fun fitScale(boxW: Float, boxH: Float, contentW: Float, contentH: Float): Float =
    if (contentW <= 0f || contentH <= 0f) 1f else min(boxW / contentW, boxH / contentH).coerceIn(FIT_FLOOR, 1.2f)

/** The zoom strip's figure: "85%". */
internal fun zoomWords(scale: Float) = "${(scale * 100).roundToInt()}%"

/**
 * Which department frames are closed, per factory, kept on this device
 * (3.3.3): each frame's own toggle, and the bar's Open all and Close all.
 */
@Stable
class FrameFolds internal constructor(initial: Set<String>, private val save: (Set<String>) -> Unit = {}) {
    var closed: Set<String> by mutableStateOf(initial)
        private set
    fun isClosed(id: String) = id in closed
    fun toggle(id: String) = put(if (id in closed) closed - id else closed + id)
    fun openAll() = put(emptySet())
    fun closeAll(ids: Collection<String>) = put(ids.toSet())
    private fun put(v: Set<String>) { if (v != closed) { closed = v; save(v) } }

    companion object {
        /** Folds held in memory only (tests, pictures). */
        fun of(closed: Set<String> = emptySet()) = FrameFolds(closed)
    }
}

private const val FOLDS_PREFS = "factory-frames"

/** The frames' folds of [factoryId] on this device. */
@Composable
fun rememberFrameFolds(factoryId: String): FrameFolds {
    val ctx = LocalContext.current
    val still = LocalInspectionMode.current
    return remember(factoryId, still) {
        val prefs = if (still) null else ctx.getSharedPreferences(FOLDS_PREFS, Context.MODE_PRIVATE)
        FrameFolds(prefs?.getStringSet(factoryId, null)?.toSet().orEmpty()) { v -> prefs?.edit()?.putStringSet(factoryId, v)?.apply() }
    }
}

/** Below this canvas width the legend folds to its button and the Out now card to its head (3.3.3, 3.4.2). */
private val CANVAS_NARROW = 900.dp

/**
 * A factory's flow on the design system (the build spec's 3.3.3 and 3.4.2):
 * the Director and manager nodes, the department frames (open, or closed to
 * their title, branches and Finish; returns drawn inside them), orthogonal
 * connections with their labels on the line, the legend and the zoom strip.
 * With a [run] the nodes carry their state (a dot, a tick, faded until
 * started), branches their rounds, returns their unread dot, and the Out now
 * card lists what is out and what waits to be read. Nothing moves while
 * nothing changes: the only motion is a working node's live dot, a live
 * timer, and Follow's one tween per change.
 * Pinch or the strip to zoom; drag to pan; tap a step to select it.
 */
@Composable
fun FactoryGraph(
    factory: Factory, run: FactoryRun?, selected: String?, onSelect: (String?) -> Unit, modifier: Modifier = Modifier,
    /** The live graph (the workbench pane): each active step shows who is there and what they are doing. */
    live: Boolean = false,
    /** Keep the camera on the steps where people are working, moving with them (the pane's Follow). */
    follow: Boolean = false,
    /** Panned, zoomed or moved by hand: the pane stops following. */
    onManualMove: () -> Unit = {},
    /** The factory editor: move, connect, select connections ([GraphEdit]). */
    edit: GraphEdit? = null,
    /** Open fitted to the whole factory (every frame in view) instead of full size on the step at work. */
    overview: Boolean = false,
    /** Which department frames are closed (kept per factory on this device). */
    folds: FrameFolds = rememberFrameFolds(factory.id),
    /** When each node's live clock started (the run's `view`): its mono timer while live. */
    since: Map<String, Long> = emptyMap(),
    /** When each of the run's history lines was made, by its seq (its journal): "Finished 21:02" without the server's view. */
    times: Map<Int, Long> = emptyMap(),
    /** The run's `view` from the server ('factory-run-view'), when it sends one: the timers and Out now are its. */
    serverView: ServerRunView? = null,
    /** The Dry run: each step that holds the work says it in its sub line and dot, a closed department too ([RunView.hold]; F247). */
    holders: Boolean = false,
    /** The minimap at the top right: the editor's when it is not on a phone (Editor.jsx: !phone), whatever the canvas's width. */
    minimap: Boolean = false,
) {
    val view = remember(run, live, since, serverView, times) { RunView(run, live, ServerView.since(serverView) + since, times) }
    val serverOut = remember(serverView, factory) { ServerView.out(serverView, factory) }
    val serverReturns = remember(serverView, factory) { ServerView.returns(serverView, factory) }
    val nodes = factory.nodes
    if (nodes.isEmpty()) {
        Box(modifier.fillMaxSize().background(DsColors.Bg0), contentAlignment = Alignment.Center) { Text("This factory has no steps yet", style = DsType.Desc) }
        return
    }
    /** The step being dragged, and how far (dp). */
    var drag by remember { mutableStateOf<Pair<String, Offset>?>(null) }
    val closed = folds.closed
    // The validation's issues (a closed box with one is taller): the canvas is laid out with them, as the web's toFlow is.
    val issues = remember(edit?.validation) { nodeIssues(edit?.validation) }
    // While a step is dragged its lines are drawn from the last settled drawing's; let go, every line is found again.
    val settled = remember { arrayOfNulls<GraphModel>(1) }
    val model = remember(factory, closed, drag, issues, edit?.issues) {
        GraphModel(factory, closed, drag, nodeIssues = issues, errors = edit?.issues.orEmpty(), draft = if (drag != null) settled[0]?.lines else null).also { if (drag == null) settled[0] = it }
    }
    val ext = model.extent
    // While editing the origin stays where it was when the factory opened, so
    // moving or adding a step never shifts everything else on screen.
    val origin = remember(factory.id, edit != null) { Offset(ext.x, ext.y) }
    val minX = if (edit != null) origin.x else ext.x
    val minY = if (edit != null) origin.y else ext.y
    val pad = 28f
    fun gx(x: Float) = x - minX + pad
    fun gy(y: Float) = y - minY + pad
    val width = gx(ext.r) + pad
    val height = gy(ext.b) + pad
    // Left of and above the origin (only while editing): 0 in the viewer.
    val left0 = min(0f, gx(ext.x) - pad)
    val top0 = min(0f, gy(ext.y) - pad)

    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }
    var box by remember { mutableStateOf(IntSize.Zero) }
    var fitted by remember(factory.id) { mutableStateOf(false) }
    /** What the view last did on request (fit, or go to a step) and for which request; a person moving it ends that. */
    var viewFor by remember { mutableStateOf(ViewFor()) }
    fun moved() { viewFor = viewFor.copy(mode = ViewMode.Moved); onManualMove() }
    val density = LocalDensity.current.density
    fun rectOf(id: String) = model.rects[model.rep(id)]
    fun fit() {
        if (box.width == 0) return
        val cw = width - left0; val ch = height - top0
        // One floor for the fit button and for a view that opens fitted, so a render shows what the app gives.
        val s = fitScale(box.width.toFloat(), box.height.toFloat(), cw * density, ch * density)
        scale = s
        offset = Offset((box.width - cw * density * s) / 2f - left0 * density * s, max(0f, (box.height - ch * density * s) / 2f) - top0 * density * s)
    }
    /**
     * Readable, not everything: fitting a whole factory onto a phone made step
     * titles a few pixels high. Opens at full size centred on the step at work
     * (or the last one reached, or the start); the fit button is the overview.
     */
    fun focus(opening: Boolean = false) {
        if (box.width == 0) return
        // Opening with a step chosen (the editor going back to it): on that step.
        val at = (if (opening) selected?.let { id -> nodes.firstOrNull { it.id == id } } else null)
            ?: nodes.firstOrNull { view.tokens(it.id).isNotEmpty() }
            ?: run?.history?.lastOrNull { it.nodeId.isNotEmpty() }?.let { h -> nodes.firstOrNull { it.id == h.nodeId } }
            ?: nodes.firstOrNull { it.type == "start" } ?: nodes.first()
        val r = rectOf(at.id) ?: return
        val s = 1f
        scale = s
        offset = Offset(box.width / 2f - gx(r.cx) * density * s, box.height * 0.4f - gy(r.cy) * density * s)
    }
    /** The opening view, once, as soon as the canvas's size is known (set while composing, so no frame is drawn at the origin first). */
    fun open(w: Int, h: Int) {
        if (follow || fitted || w <= 0 || h <= 0) return
        box = IntSize(w, h)
        if (overview) fit() else focus(opening = true)
        fitted = true
    }

    // The editor: where the middle of the screen is, and going to a step.
    if (edit != null) {
        val report by rememberUpdatedState(edit.onViewCentre)
        LaunchedEffect(scale, offset, box) {
            if (box.width == 0) return@LaunchedEffect
            val cx = (box.width / 2f - offset.x) / (scale * density) - pad + minX - GraphSize.SLOT / 2
            val cy = (box.height / 2f - offset.y) / (scale * density) - pad + minY
            report(Position(cx.toDouble(), cy.toDouble()))
        }
        // Again when the canvas changes size (a sheet opening or closing) after the last thing asked: the step stays
        // in view, a fitted view stays fitted to the room left (the phone's Dry run sheet, F204), until the person moves it.
        LaunchedEffect(edit.focusKey, box) {
            val r = edit.focusNode?.let { rectOf(it) } ?: return@LaunchedEffect
            if (box.width == 0 || edit.focusKey == 0) return@LaunchedEffect
            if (edit.focusKey == viewFor.focus && viewFor.mode != ViewMode.Focus) return@LaunchedEffect
            viewFor = viewFor.copy(focus = edit.focusKey, mode = ViewMode.Focus)
            val s = max(scale, 0.9f)
            scale = s
            offset = Offset(box.width / 2f - gx(r.cx) * density * s, box.height * 0.35f - gy(r.cy) * density * s)
        }
        LaunchedEffect(edit.fitKey, box) {
            if (edit.fitKey == 0 || box.width == 0) return@LaunchedEffect
            if (edit.fitKey == viewFor.fit && viewFor.mode != ViewMode.Fit) return@LaunchedEffect
            viewFor = viewFor.copy(fit = edit.fitKey, mode = ViewMode.Fit)
            fit()
        }
    }

    /**
     * Follow the work, as the web's fitView on the active steps (padding 0.45,
     * at most 0.95): zoom to where people are working and move with it, in one
     * 450 ms tween per change that ends. On a phone a wide spread of parallel
     * steps would be fitted into unreadably small cards, so it never goes below
     * [FOLLOW_MIN_SCALE]. With nobody at a step, it goes to the step last
     * reached, as opening the graph does.
     */
    val activeKey = view.activeIds().joinToString(",")
    val inspect = LocalInspectionMode.current
    LaunchedEffect(follow, activeKey, box) {
        if (!follow || box.width == 0) return@LaunchedEffect
        val rs = activeKey.split(',').filter { it.isNotEmpty() }.mapNotNull { rectOf(it) }
        val (s1, o1) = if (rs.isEmpty()) {
            focus(); scale to offset
        } else {
            val l = rs.minOf { gx(it.x) }; val t = rs.minOf { gy(it.y) }
            val r = rs.maxOf { gx(it.r) }; val b = rs.maxOf { gy(it.b) }
            val s = min(box.width / ((r - l) * density * 1.45f), box.height / ((b - t) * density * 1.45f)).coerceIn(FOLLOW_MIN_SCALE, 0.95f)
            s to Offset(box.width / 2f - (l + r) / 2f * density * s, box.height / 2f - (t + b) / 2f * density * s)
        }
        if (inspect || !fitted) { scale = s1; offset = o1; fitted = true; return@LaunchedEffect }
        val s0 = scale; val o0 = offset
        androidx.compose.animation.core.animate(0f, 1f, animationSpec = androidx.compose.animation.core.tween(450)) { f, _ ->
            scale = s0 + (s1 - s0) * f
            offset = o0 + (o1 - o0) * f
        }
    }

    val editBackground = rememberUpdatedState(edit?.onBackground ?: {})
    val editMove = rememberUpdatedState<(String, Position) -> Unit>(edit?.onMove ?: { _, _ -> })
    val director = nodes.firstOrNull { FactoryEdit.isDirectorNode(it) }
    // A run's lines (taken, on the way to the work) in the run's views; the editor's dry run keeps the lines' own
    // colours, as the web's editor does (it marks no line hot or used).
    val runLines = run != null && edit == null
    // Every label's words, once per change of the factory, the folds or the run.
    val words = remember(model, view) { model.routes.map { edgeWords(model, it, if (run != null) view else null) } }
    BoxWithConstraints(
        modifier.fillMaxSize().clipToBounds().background(DsColors.Bg0).onSizeChanged { box = it }
            .then(if (edit != null) Modifier.pointerInput(Unit) { detectTapGestures(onTap = { editBackground.value() }) } else Modifier)
            .pointerInput(Unit) {
                detectTransformGestures { centroid, pan, zoom, _ ->
                    moved()
                    val ns = pinchScale(scale, zoom)
                    offset = (offset - centroid) * (ns / scale) + centroid + pan
                    scale = ns
                }
            },
    ) {
        val narrow = maxWidth < CANVAS_NARROW
        if (constraints.hasBoundedWidth && constraints.hasBoundedHeight) open(constraints.maxWidth, constraints.maxHeight)
        Layout(
            content = {
                // The Director's frame round everything, then the departments, outermost first: they lie under the steps.
                model.director?.let {
                    Box(Modifier.layoutId("F")) { DirectorFrame(factory, view.takeIf { run != null && !holders }, it.headW) { director?.let { onSelect(it.id) } } }
                }
                for (fr in model.frames) {
                    Box(Modifier.layoutId("f:" + fr.id)) {
                        // The Dry run: a frame keeps its own line; a closed one says who holds the work in it (F247).
                        val hold = if (holders && fr.closed) view.holdIn(model.deps[fr.id]?.members.orEmpty() + fr.id) else null
                        DepartmentFrame(factory, model, fr, view.takeIf { run != null && !holders }, hold, onToggle = { folds.toggle(fr.id) }) { onSelect(fr.id) }
                    }
                }
                for (n in nodes) {
                    if (n.id in model.hiddenBy) continue
                    val c = edit?.connectFrom
                    // The Dry run: only who holds the work, in the step's own dot and sub line (convert.js holdLive; F247).
                    val live = if (holders) view.hold(n)?.let { (words, dot) -> NodeLive(dot, words, warn = dot == DsDotKind.Warn, done = false, notStarted = false) } else view.nodeLive(n)
                    // The step held leaves the canvas (Undo with another finger, its department closed): the drag ends with it (F258).
                    if (edit != null) DisposableEffect(n.id) { onDispose { if (drag?.first == n.id) drag = null } }
                    Box(Modifier.layoutId("n:" + n.id)) {
                        GraphNode(
                            n, factory, live, selected = n.id == selected || c?.first == n.id,
                            dim = c != null && c.first != n.id && edit?.canConnectTo?.invoke(n.id) == false,
                            error = edit?.issues?.containsKey(n.id) == true,
                            gestures = if (edit == null) null else Modifier.editGestures(
                                n.id, onTap = { onSelect(n.id) }, onLongPress = { edit.onLongPress(n.id) },
                                onDrag = { d -> if (!edit.still) drag = n.id to d },
                                onDragEnd = { d ->
                                    drag = null
                                    editMove.value(n.id, Position(n.position.x + d.x, n.position.y + d.y))
                                },
                            ),
                            onClick = { onSelect(if (edit == null && selected == n.id) null else n.id) },
                        )
                    }
                }
                // The labels on the lines; in the editor each is the connection's handle (a dot when it has no words).
                model.routes.forEachIndexed { i, r ->
                    val w = words[i]
                    val picked = edit?.selectedEdge == r.edge.id
                    if (w == null && edit == null) return@forEachIndexed
                    Box(Modifier.layoutId("l:$i")) {
                        val tone = edgeColor(r, view, runLines, picked, edit?.edgeIssues?.contains(r.edge.id) == true)
                        val tap: (() -> Unit)? = if (edit != null && r.source == r.edge.source && r.target == r.edge.target) ({ edit.onEdge(r.edge.id) }) else null
                        if (w == null) EdgeDot(tone, picked, tap) else EdgeLabel(w, labelTone(r, tone), picked, tap)
                    }
                }
                // The errors, each beside its step (the editor only).
                if (edit != null) for ((id, text) in edit.issues) {
                    // (A closed department's box has its own line for it.)
                    if (model.rects[id] == null || id in model.hiddenBy || model.frameOf(id)?.closed == true) continue
                    Box(Modifier.layoutId("i:$id")) { InlineIssue(text) }
                }
            },
            modifier = Modifier
                .wrapContentSize(Alignment.TopStart, unbounded = true)
                .graphicsLayer { translationX = offset.x; translationY = offset.y; scaleX = scale; scaleY = scale; transformOrigin = TransformOrigin(0f, 0f) }
                .drawBehind {
                    val d = density
                    model.routes.forEach { r ->
                        val picked = edit?.selectedEdge == r.edge.id
                        val c = edgeColor(r, view, runLines, picked, edit?.edgeIssues?.contains(r.edge.id) == true)
                        val pts = r.points.map { Offset(gx(it.x) * d, gy(it.y) * d) }
                        drawPath(
                            orthoPath(pts, 6f * d), c,
                            style = Stroke(
                                (if (picked) 2f else 1.5f) * d, cap = StrokeCap.Round, join = StrokeJoin.Round,
                                pathEffect = if (r.kind == EdgeKind.Note) PathEffect.dashPathEffect(floatArrayOf(5 * d, 4 * d)) else null,
                            ),
                        )
                        arrowHead(pts, c, d)
                    }
                }
                .drawWithContent {
                    drawContent()
                    // The ports over the nodes' edges, where the lines leave (nodes.jsx Outputs): 8 round, hollow; a Finish in --ok on the right.
                    val d = density
                    for (n in nodes) {
                        if (n.id in model.hiddenBy) continue
                        val r = model.rects[n.id] ?: continue
                        val outs = FactoryEdit.outputsOf(n)
                        val bottom = outs.filter { it != "finish" }
                        bottom.forEachIndexed { i, _ -> port(Offset(gx(r.x + r.w * (i + 1) / (bottom.size + 1)) * d, gy(r.b) * d), DsColors.Line2, d) }
                        if ("finish" in outs) port(Offset(gx(r.r) * d, gy(r.cy) * d), DsColors.Ok, d)
                    }
                    for (id in model.closedShown) {
                        val r = model.rects[id] ?: continue
                        port(Offset(gx(r.r) * d, gy(r.cy) * d), DsColors.Ok, d)
                    }
                },
        ) { measurables, _ ->
            val placed = measurables.map { m ->
                val id = m.layoutId as String
                val rect: GRect? = when {
                    id == "F" -> model.director?.rect
                    id.startsWith("f:") -> model.frameOf(id.substring(2))?.rect
                    id.startsWith("n:") -> model.rects[id.substring(2)]
                    else -> null
                }
                val p = if (rect != null) m.measure(Constraints.fixed((rect.w * density).roundToInt().coerceAtLeast(0), (rect.h * density).roundToInt().coerceAtLeast(0)))
                else m.measure(Constraints())
                Triple(id, rect, p)
            }
            layout((width * density).roundToInt(), (height * density).roundToInt()) {
                for ((id, rect, p) in placed) {
                    when {
                        rect != null -> p.place((gx(rect.x) * density).roundToInt(), (gy(rect.y) * density).roundToInt())
                        id.startsWith("l:") -> {
                            val at = model.routes[id.substring(2).toInt()].label
                            p.place((gx(at.x) * density).roundToInt() - p.width / 2, (gy(at.y) * density).roundToInt() - p.height / 2)
                        }
                        id.startsWith("i:") -> {
                            val r = model.rects[id.substring(2)] ?: continue
                            p.place((gx(r.r + GraphSize.ISSUE_GAP) * density).roundToInt(), (gy(r.y) * density).roundToInt())
                        }
                    }
                }
            }
        }
        if (minimap && box.width > 0) {
            val k = scale * density
            val items = remember(model, view, edit?.issues) {
                fun rect(r: GRect) = androidx.compose.ui.geometry.Rect(gx(r.x), gy(r.y), gx(r.r), gy(r.b))
                listOfNotNull(model.director).plus(model.frames).map { DsMiniItem(rect(it.rect), DsColors.Accent.copy(alpha = MINI_FRAME)) } +
                    nodes.filter { it.id !in model.hiddenBy }.mapNotNull { n ->
                        val r = model.rects[n.id] ?: return@mapNotNull null
                        val live = view.nodeLive(n)
                        DsMiniItem(rect(r), when {
                            edit?.issues?.containsKey(n.id) == true -> DsColors.Bad
                            live?.dot == DsDotKind.Ok && !live.done -> DsColors.Ok
                            live?.dot == DsDotKind.Warn -> DsColors.Warn
                            else -> DsColors.T3.copy(alpha = MINI_STEP)
                        })
                    }
            }
            DsMinimap(
                items, androidx.compose.ui.geometry.Rect(-offset.x / k, -offset.y / k, (box.width - offset.x) / k, (box.height - offset.y) / k),
                onPan = { dlt -> moved(); offset -= dlt * (scale * density) },
                onJump = { p -> moved(); offset = Offset(box.width / 2f - p.x * scale * density, box.height / 2f - p.y * scale * density) },
                modifier = Modifier.align(Alignment.TopEnd).padding(DsDimens.S3),
            )
        }
        // The legend at the bottom left: a card, or its button on a narrow canvas.
        Legend(narrow, Modifier.align(Alignment.BottomStart).padding(DsDimens.S3))
        Column(Modifier.align(Alignment.BottomEnd).padding(DsDimens.S3), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (run != null) OutNowCard(serverOut ?: view.outNow(), serverReturns ?: view.returnsToRead(), narrow) { onSelect(it) }
            ZoomStrip(
                scale,
                onOut = { moved(); scale = zoomOutScale(scale) },
                onIn = { moved(); scale = zoomInScale(scale) },
                onFit = { moved(); viewFor = viewFor.copy(mode = ViewMode.Fit); fit() },
                onFocus = { moved(); focus() },
                focusLabel = if (run != null) "Go to the current step" else "Go to the start",
            )
        }
    }
}

/** What the canvas's view last did on request: fitted ([fit] the request's key), went to a step ([focus]), or was moved since. */
private enum class ViewMode { None, Fit, Focus, Moved }
private data class ViewFor(val fit: Int = 0, val focus: Int = 0, val mode: ViewMode = ViewMode.None)

/** A connection's colour (3.3.3, 3.4.2): a flow --line-2 (--t3 once taken, --ok on the way to the work now), a return --accent, a Finish --ok, a note dashed --warn; --bad at 70% with an error, --accent selected. */
private fun edgeColor(r: EdgeRoute, view: RunView, inRun: Boolean, picked: Boolean, error: Boolean): Color = when {
    picked -> DsColors.Accent
    error -> DsColors.Bad.copy(alpha = .7f)
    inRun && view.hot(r.edge) -> DsColors.Ok
    r.kind == EdgeKind.Return -> DsColors.Accent
    r.kind == EdgeKind.Finish -> DsColors.Ok
    r.kind == EdgeKind.Note -> DsColors.Warn
    inRun && view.used(r.edge) -> DsColors.T3
    else -> DsColors.Line2
}

/** A label's words take its line's colour, but a plain flow's line is too faint to read: those are --t2. */
private fun labelTone(r: EdgeRoute, line: Color) = if (line == DsColors.Line2 || line == DsColors.T3) DsColors.T2 else line

/** An orthogonal route with its corners rounded to [radius]. */
internal fun orthoPath(p: List<Offset>, radius: Float): Path {
    val path = Path()
    if (p.isEmpty()) return path
    path.moveTo(p[0].x, p[0].y)
    for (i in 1 until p.size - 1) {
        val a = p[i - 1]; val b = p[i]; val c = p[i + 1]
        val r = min(radius, min((b - a).getDistance(), (c - b).getDistance()) / 2)
        val inDir = (b - a).let { it / max(it.getDistance(), 0.001f) }
        val outDir = (c - b).let { it / max(it.getDistance(), 0.001f) }
        val p1 = b - inDir * r; val p2 = b + outDir * r
        path.lineTo(p1.x, p1.y)
        path.quadraticTo(b.x, b.y, p2.x, p2.y)
    }
    path.lineTo(p.last().x, p.last().y)
    return path
}

/** A small open arrowhead at the end of a route, along its last stretch. */
private fun DrawScope.arrowHead(p: List<Offset>, c: Color, d: Float) {
    if (p.size < 2) return
    val end = p.last(); val prev = p[p.size - 2]
    val v = end - prev
    val len = v.getDistance()
    if (len < 0.5f) return
    val u = v / len
    val n = Offset(-u.y, u.x)
    val a = 5f * d
    val head = Path().apply {
        moveTo((end - u * a + n * a * 0.8f).x, (end - u * a + n * a * 0.8f).y)
        lineTo(end.x, end.y)
        lineTo((end - u * a - n * a * 0.8f).x, (end - u * a - n * a * 0.8f).y)
    }
    drawPath(head, c, style = Stroke(1.5f * d, cap = StrokeCap.Round, join = StrokeJoin.Round))
}

/** A port: 8 round, hollow on the page, its ring 1.5 in [c]. */
private fun DrawScope.port(at: Offset, c: Color, d: Float) {
    drawCircle(DsColors.Bg0, 4f * d, at)
    drawCircle(c, 3.25f * d, at, style = Stroke(1.5f * d))
}

/** A dashed rounded outline, [width] wide (a department's frame). */
private fun Modifier.dashedFrame(color: Color, radius: Dp, width: Dp = DsDimens.Drawn) = drawBehind {
    val w = width.toPx()
    drawRoundRect(
        color, topLeft = Offset(w / 2, w / 2), size = Size(size.width - w, size.height - w), cornerRadius = CornerRadius(radius.toPx()),
        style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(DsDimens.S15.toPx(), DsDimens.S1.toPx()))),
    )
}

// ─── Sizes and words of the canvas's own pieces (the build spec's 3.3.3), all from the design system's scale ───

private val FrameRadius = 16.dp
/** Room a closed frame keeps on its right for its Finish (the web's .ff-dept padding-right 64). */
private val ClosedFinishRoom = 64.dp
/** Room an open frame's head keeps on its right for the toggle (.ff-frame-head right 48). */
private val FrameToggleRoom = 48.dp
private val NodeRadius = 10.dp
private val SmallNodeRadius = DsDimens.RCtl
private val NameStyle = DsType.Label.copy(fontSize = 12.5.sp, lineHeight = 16.sp)
private val KindStyle = DsType.Meta.copy(fontSize = 11.sp, lineHeight = 13.sp, fontWeight = FontWeight.Medium)
private val SubStyle = DsType.Meta.copy(fontSize = 11.sp, lineHeight = 14.sp)
private val LabelStyle = DsType.Meta.copy(fontSize = 11.sp, lineHeight = 13.sp)
private val TagStyle = DsType.MonoSmall.copy(color = DsColors.T2)

/**
 * A node (3.3.3): the Director's and a manager's with their kind word and
 * crown, a person's step with its model, the small ones (a decision, a join,
 * a wait, the start) on --bg1 with a round limit tag. Selected: a 1 px --bg0
 * gap then a 2 px accent ring. An error: its edge --bad at 70%. In a run, a
 * still state dot at the right with its mono timer while live, a tick once
 * done, faded until started; in the Dry run, who holds the work there in
 * its dot and sub line ("Working ×2").
 */
@Composable
private fun GraphNode(n: FactoryNode, f: Factory, live: NodeLive?, selected: Boolean, dim: Boolean, error: Boolean, gestures: Modifier?, onClick: () -> Unit) {
    GraphNodeCard(n, f, live, selected, dim, error, gestures, onClick)
}

@Composable
private fun GraphNodeCard(n: FactoryNode, f: Factory, live: NodeLive?, selected: Boolean, dim: Boolean, error: Boolean, gestures: Modifier?, onClick: () -> Unit) {
    val look = lookOf(n)
    val director = FactoryEdit.isDirectorNode(n)
    val manager = FactoryEdit.isManagerNode(n)
    val small = n.type in setOf("decision", "join", "wait", "start")
    val shape = RoundedCornerShape(if (small) SmallNodeRadius else NodeRadius)
    val edge = when {
        error -> DsColors.Bad.copy(alpha = .7f)
        director -> DsColors.Warn.copy(alpha = .45f)
        manager -> DsColors.Accent.copy(alpha = .45f)
        else -> DsColors.Line2
    }
    // A step without its own label is called by its person, as the web's nodeTitle (F249).
    val name = FactoryEdit.shownLabel(n).ifEmpty { (if (manager || n.type == "employee") FactoryEdit.shownName(f.roster.firstOrNull { it.id == n.employeeId }) else "").ifEmpty { if (n.type == "employee") "Employee" else look.kind } }
    val sub = live?.sub?.ifEmpty { null } ?: nodeSub(n, f)
    val limit = if (n.type == "decision") f.edges.filter { it.source == n.id && it.maxRounds > 0 }.maxOfOrNull { it.maxRounds } else null
    Box(
        Modifier.fillMaxSize()
            .alpha(when { dim -> .35f; live?.notStarted == true -> .55f; else -> 1f })
            .drawBehind {
                if (selected) {
                    // A 1 px gap in the page colour, then the 2 px ring (O7).
                    val gap = 1.dp.toPx(); val ring = 2.dp.toPx()
                    val rr = (if (small) SmallNodeRadius else NodeRadius).toPx()
                    drawRoundRect(DsColors.Accent, Offset(-gap - ring, -gap - ring), Size(size.width + 2 * (gap + ring), size.height + 2 * (gap + ring)), CornerRadius(rr + gap + ring))
                    drawRoundRect(DsColors.Bg0, Offset(-gap, -gap), Size(size.width + 2 * gap, size.height + 2 * gap), CornerRadius(rr + gap))
                }
            }
            .clip(shape)
            .background(if (small || n.type == "end") DsColors.Bg1 else DsColors.Bg2)
            .border(DsDimens.Hairline, edge, shape)
            .then(gestures ?: Modifier.clickable(onClick = onClick)),
    ) {
        Row(Modifier.fillMaxSize().padding(horizontal = DsDimens.S3), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsIcon(look.icon, size = if (small) DsDimens.IconSm else DsDimens.IconBtn, tint = look.head)
            Column(Modifier.weight(1f)) {
                if (director || manager) Text(look.kind, style = KindStyle.copy(color = look.head), maxLines = 1)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                    if (live?.done == true) DsIcon("check", size = DsDimens.IconRow, tint = DsColors.T3)
                    Text(name, style = NameStyle.copy(color = if (small) DsColors.T2 else DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (!small && sub.isNotEmpty()) Text(sub, style = SubStyle.copy(color = if (live?.warn == true) DsColors.Warn else DsColors.T3), maxLines = 1, overflow = TextOverflow.Ellipsis)
                else if (small && live?.sub?.isNotEmpty() == true) Text(live.sub, style = SubStyle.copy(color = if (live.warn) DsColors.Warn else DsColors.T3), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (limit != null) GraphTag("max $limit")
            if (live != null) Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                // Still, even while someone works (the Director's decision 15): the timer shows it is live.
                DsStatusDot(live.dot)
                live.since?.let { DsWorkTimer(it) }
            }
        }
    }
}

/** The Director's frame's title: the factory's name and "(Director)", once (a factory named "… (Director)" keeps its own). */
internal fun directorFrameTitle(name: String): String {
    val n = name.trim().ifEmpty { "Untitled factory" }
    return if (n.endsWith("(Director)", ignoreCase = true)) n else "$n (Director)"
}

/**
 * The Director's frame: the whole factory, dashed --warn at 45%, its title
 * the factory's name with "(Director)" and a line under it. A tap on the
 * title selects the Director.
 */
@Composable
private fun DirectorFrame(f: Factory, view: RunView?, headW: Float?, onTitle: () -> Unit) {
    val line = view?.directorLine()
    Box(Modifier.fillMaxSize().dashedFrame(DsColors.Warn.copy(alpha = .45f), FrameRadius)) {
        FrameTitle(
            directorFrameTitle(f.name),
            line?.text ?: "The Director's department, the whole factory",
            DsColors.Warn, onTitle, Modifier.padding(start = DsDimens.S4, top = DsDimens.S3).headWidth(headW), tone = line?.tone.orEmpty(),
        )
    }
}

/**
 * A department's frame (3.3.3, nodes.jsx FrameNode and DeptNode): radius 16, dashed --accent at 50% over a 5% fill
 * (--bad at 55% when nobody manages it), its crown and name over its one line ("Web lead, 3 branches, 5 people"; in
 * a run, where it stands), 16 in and 12 down, and its Open/Close toggle 8 from its top right. Closed, its small box,
 * solid so no line shows through it: the name with its line beside it, its branches as chips, its warning (--warn,
 * or --bad for an error; the validation's), and "Finish" in --ok at the middle of its right side by its port.
 */
@Composable
private fun DepartmentFrame(f: Factory, m: GraphModel, fr: FrameDraw, view: RunView?, hold: Pair<String, DsDotKind>?, onToggle: () -> Unit, onTitle: () -> Unit) {
    val name = FactoryEdit.frameName(f, fr.id)
    val own = m.deps[fr.id]?.let { FactoryEdit.frameLine(f, it) }.orEmpty()
    // Open, its line says where it stands in the run; closed, its box says it under its own line, as the web's (hold: the Dry run's).
    val stands = if (fr.closed) null else view?.deptLine(fr.id)
    val line = stands?.text ?: own
    val live = if (!fr.closed) null else hold?.let { (words, dot) -> NodeLive(dot, words, warn = dot == DsDotKind.Warn, done = false, notStarted = false) } ?: m.byId[fr.id]?.let { view?.closedLive(it) }
    val person = f.roster.firstOrNull { it.id == m.byId[fr.id]?.employeeId }
    val edge = when {
        fr.closed && fr.warning.isNotEmpty() -> (if (fr.bad) DsColors.Bad else DsColors.Warn).copy(alpha = .55f)
        !fr.closed && (person == null || person.role != "manager") -> DsColors.Bad.copy(alpha = .55f)
        else -> DsColors.Accent.copy(alpha = .5f)
    }
    val tint = DsColors.Accent.copy(alpha = .05f)
    Box(
        Modifier.fillMaxSize()
            .alpha(if (live?.notStarted == true) .55f else 1f)
            .clip(RoundedCornerShape(FrameRadius))
            .background(if (fr.closed) tint.compositeOver(DsColors.Bg0) else tint)
            .dashedFrame(edge, FrameRadius)
            .then(if (fr.closed) Modifier.clickable(onClick = onTitle) else Modifier),
    ) {
        if (!fr.closed) {
            FrameTitle(name, line, DsColors.Accent, onTitle, Modifier.padding(start = DsDimens.S4, top = DsDimens.S3, end = FrameToggleRoom).headWidth(fr.headW), icon = "crown", tone = stands?.tone.orEmpty())
        } else {
            // Closed: 12 round its words, 64 clear on the right where "Finish" stands.
            Column(Modifier.fillMaxWidth().padding(start = DsDimens.S4, top = DsDimens.S3, end = ClosedFinishRoom, bottom = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Row(Modifier.padding(end = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    FrameName(name, DsColors.Accent, "crown")
                    if (line.isNotEmpty()) Text(line, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    // In a run or a Dry run: where it stands, its dot and its clock at the right of its head (nodes.jsx DeptNode's StateMark).
                    if (live != null) DsStatusDot(live.dot)
                    live?.since?.let { DsWorkTimer(it) }
                }
                // ...and its words in place of the branches (the web's ff-dept-line: the head's dot, the words; --warn waiting on you; F262).
                if (live != null && live.sub.isNotEmpty()) Row(Modifier.fillMaxWidth().height(DsDimens.HPill), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    if (live.done) DsIcon("check", size = DsDimens.IconRow, tint = DsColors.T3) else DsStatusDot(live.dot)
                    Text(live.sub, style = DsType.Meta.copy(color = if (live.warn) DsColors.Warn else DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
                } else Row(Modifier.fillMaxWidth().height(DsDimens.HPill), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    val node = m.byId[fr.id]
                    for (b in FactoryEdit.branchesOf(node)) {
                        val round = view?.branchState(fr.id, b.id)?.round ?: 0
                        DsPill(b.name.ifEmpty { "Branch" } + (if (round > 0) " r$round" else ""), edge = true, branch = true, icon = "branch")
                    }
                }
                if (fr.warning.isNotEmpty() && view == null && hold == null) Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(DsDimens.S15)) {
                    val tone = if (fr.bad) DsColors.Bad else DsColors.Warn
                    DsIcon(if (fr.bad) "alert-circle" else "alert-triangle", size = DsDimens.IconRow, tint = tone, modifier = Modifier.padding(top = DsDimens.Hairline))
                    Text(fr.warning, style = DsType.Meta.copy(color = tone), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            Text("Finish", style = FinishStyle, modifier = Modifier.align(Alignment.CenterEnd).padding(end = DsDimens.S4))
        }
        DsIconButton(
            if (fr.closed) "max" else "min", if (fr.closed) "Open $name" else "Close $name", onToggle, row = true,
            modifier = Modifier.align(Alignment.TopEnd).padding(top = DsDimens.S2, end = DsDimens.S2), tint = DsColors.Accent,
        )
    }
}

/** A frame's title (13 / 500 in its colour, after its 13 [icon] 6 apart) over its one line (12 --t3); a tap goes to its manager. */
@Composable
private fun FrameTitle(title: String, line: String, color: Color, onTap: () -> Unit, modifier: Modifier = Modifier, icon: String? = null, tone: String = "") {
    Column(modifier.clip(RoundedCornerShape(DsDimens.RPill)).clickable(onClick = onTap), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
        FrameName(title, color, icon)
        if (line.isNotEmpty()) Text(line, style = when (tone) { "warn" -> DsType.Meta.copy(color = DsColors.Warn); "bad" -> DsType.Meta.copy(color = DsColors.Bad); else -> DsType.Meta }, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** A frame's head as wide as the model found room for (convert.js headW: it ends before the line into its manager; F38). */
private fun Modifier.headWidth(w: Float?): Modifier = if (w != null && w > 0f) widthIn(max = w.dp) else this

/** A frame's name: its 13 icon, 6 apart, and the words in 13 / 500. */
@Composable
private fun FrameName(title: String, color: Color, icon: String?) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S15)) {
        if (icon != null) DsIcon(icon, size = DsDimens.IconRow, tint = color)
        Text(title, style = DsType.Label.copy(color = color), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * A still pill with an edge (ds-pill--edge, 20 high on the canvas): a branch,
 * with its icon; in a run its dot and round ("● Shell r2").
 */
@Composable
private fun EdgePill(text: String, round: Int = 0, out: Boolean = false, still: Boolean = false, color: Color = DsColors.T2, border: Color = DsColors.Line, fill: Color = DsColors.Bg2, picked: Boolean = false, unread: Boolean = false, onClick: (() -> Unit)? = null) {
    val shape = RoundedCornerShape(DsDimens.RPill)
    Row(
        Modifier.height(ChipH).clip(shape).background(fill).border(DsDimens.Hairline, if (picked) DsColors.Accent else border, shape)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = DsDimens.S15),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        when {
            unread -> DsStatusDot(DsDotKind.Unread)
            round > 0 -> DsStatusDot(chipDot(out, still))
        }
        Text(text, style = LabelStyle.copy(color = color), maxLines = 1, softWrap = false)
        if (round > 0) Text("r$round", style = TagStyle.copy(color = DsColors.T3))
    }
}

/** A branch's round chip's dot: --ok while out, hollow once back; out on a run that is not moving, hollow --parked (F238). */
private fun chipDot(out: Boolean, still: Boolean) = when { out && still -> DsDotKind.Parked; out -> DsDotKind.Ok; else -> DsDotKind.Idle }

/** A connection's label on its line: 20 high, --bg1, a 1 px edge in its colour at 50%, 11 in its colour; tapped in the editor. */
@Composable
private fun EdgeLabel(w: EdgeWords, tone: Color, picked: Boolean, onClick: (() -> Unit)?) {
    EdgePill(
        if (w.unread) "${w.text}, unread" else w.text, round = w.round, out = w.out, still = w.still, color = tone,
        border = tone.copy(alpha = .5f), fill = DsColors.Bg1, picked = picked, unread = w.unread, onClick = onClick,
    )
}

/** The handle of a connection without words (the editor only): a 10 round dot on the line, 30 to touch. */
@Composable
private fun EdgeDot(tone: Color, picked: Boolean, onClick: (() -> Unit)?) {
    Box(Modifier.size(PortTouch).clip(CircleShape).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier), contentAlignment = Alignment.Center) {
        Box(Modifier.size(PortDot).background(DsColors.Bg1, CircleShape).border(DsDimens.Drawn, if (picked) DsColors.Accent else tone, CircleShape))
    }
}

/** A mono tag (DsTag): a round limit, "max 3"; on the canvas on --bg1 so a line under it does not show through, ringed in the accent when picked. */
@Composable
private fun GraphTag(text: String, picked: Boolean = false) {
    val shape = RoundedCornerShape(DsDimens.RKbd)
    DsTag(text, Modifier.background(DsColors.Bg1, shape).then(if (picked) Modifier.border(DsDimens.Hairline, DsColors.Accent, shape) else Modifier))
}

/** An error beside its step, 148 wide: --bad-dim over the canvas, so no line shows through; a --bad edge at 50%, its icon and words in --bad. */
@Composable
private fun InlineIssue(text: String) {
    val shape = RoundedCornerShape(DsDimens.RCtl)
    Row(
        Modifier.width(GraphSize.ISSUE_W.dp).background(DsColors.BadDim.compositeOver(DsColors.Bg0), shape).border(DsDimens.Hairline, DsColors.Bad.copy(alpha = .5f), shape).padding(horizontal = DsDimens.S2, vertical = DsDimens.S15),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S15),
    ) {
        DsIcon("alert-circle", size = DsDimens.IconRow, tint = DsColors.Bad, modifier = Modifier.padding(top = DsDimens.S05))
        Text(text, style = DsType.Meta.copy(color = DsColors.Bad, lineHeight = IssueLine))
    }
}

/**
 * The legend (3.3.3): a card at the canvas's bottom left saying what each
 * line and the frame mean; on a narrow canvas its button, which opens it.
 */
@Composable
private fun Legend(narrow: Boolean, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        if (!narrow || open) Column(
            Modifier.background(DsColors.Bg1, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard).padding(horizontal = DsDimens.S4, vertical = DsDimens.S3),
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            LegendLine(DsColors.Line2, "Sends work")
            LegendLine(DsColors.Accent, "Returns to its manager")
            LegendLine(DsColors.Ok, "Finish, to the parent")
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Box(Modifier.size(KeyW, KeyH).clip(RoundedCornerShape(DsDimens.RKbd)).background(DsColors.Accent.copy(alpha = .05f)).dashedFrame(DsColors.Accent.copy(alpha = .5f), DsDimens.RKbd))
                Text("Department", style = DsType.Meta.copy(color = DsColors.T2))
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                GraphTag("max 3")
                Text("Round limit", style = DsType.Meta.copy(color = DsColors.T2))
            }
        }
        if (narrow) Box(Modifier.background(DsColors.Bg1, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl).padding(DsDimens.S05)) {
            DsIconButton("help-circle", if (open) "Hide the legend" else "Show the legend", { open = !open }, row = true, on = open)
        }
    }
}

@Composable
private fun LegendLine(c: Color, words: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Box(Modifier.size(KeyW, DsDimens.Drawn).background(c))
        Text(words, style = DsType.Meta.copy(color = DsColors.T2))
    }
}

/**
 * The zoom strip at the bottom right (3.3.3): zoom out, the mono percentage,
 * zoom in, fit; then going to the step at work (or the start).
 */
@Composable
private fun ZoomStrip(scale: Float, onOut: () -> Unit, onIn: () -> Unit, onFit: () -> Unit, onFocus: () -> Unit, focusLabel: String) {
    Row(
        Modifier.background(DsColors.Bg1, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl).padding(DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05),
    ) {
        DsIconButton("zoom-out", "Zoom out", onOut, row = true, enabled = scale > FIT_FLOOR + 0.001f)
        Text(zoomWords(scale), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2), modifier = Modifier.padding(horizontal = DsDimens.S15), maxLines = 1, softWrap = false)
        DsIconButton("zoom-in", "Zoom in", onIn, row = true, enabled = scale < ZOOM_MAX - 0.001f)
        DsIconButton("fit", "Fit to the screen", onFit, row = true)
        DsIconButton("pin", focusLabel, onFocus, row = true)
    }
}

/**
 * Out now and Returns to read (3.4.2): one card above the zoom, at most 420
 * wide; folded to its head on a narrow canvas. A tap on a row selects where
 * that branch is.
 */
@Composable
private fun OutNowCard(out: List<OutRow>, returns: List<ReturnRow>, narrow: Boolean, onRow: (String) -> Unit) {
    if (out.isEmpty() && returns.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    val unfolded = !narrow || open
    Column(
        Modifier.widthIn(max = NowMaxW).background(DsColors.Bg1, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
            .padding(start = DsDimens.S4, end = DsDimens.S4, top = DsDimens.S2, bottom = DsDimens.S25),
    ) {
        @Composable
        fun Head(words: String, n: Int, chevron: Boolean) {
            Row(
                Modifier.heightIn(min = NowRowH).then(if (narrow) Modifier.clickable { open = !open } else Modifier),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S15),
            ) {
                Text(words, style = DsType.Meta.copy(color = DsColors.T2))
                Text(n.toString(), style = DsType.Meta.merge(DsType.Figures))
                if (chevron) DsIcon(if (open) "chevron-down" else "chevron-up", size = DsDimens.IconSm, tint = DsColors.T3)
            }
        }
        if (out.isNotEmpty()) {
            Head("Out now", out.size, narrow)
            if (unfolded) for (o in out) Row(
                Modifier.fillMaxWidth().heightIn(min = NowRowH).clickable { onRow(o.nodeId) },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                DsStatusDot(if (o.warn) DsDotKind.Warn else DsDotKind.Ok)
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(color = DsColors.T1, fontWeight = FontWeight.Medium)) { append(o.name) }
                        append(", ${o.where}")
                        if (o.at.isNotEmpty()) {
                            append(": ")
                            if (o.warn) withStyle(SpanStyle(color = DsColors.Warn)) { append(o.at) } else append(o.at)
                        }
                    },
                    style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (returns.isNotEmpty()) {
            if (out.isNotEmpty() && unfolded) Box(Modifier.padding(vertical = DsDimens.S15).fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
            if (out.isEmpty() || unfolded) Head("Returns to read", returns.size, narrow && out.isEmpty())
            if (unfolded) for (r in returns) Row(
                Modifier.fillMaxWidth().heightIn(min = NowRowH).clickable { onRow(r.nodeId) },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                Box(Modifier.size(DsDimens.Dot).background(DsColors.Accent, CircleShape))
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(color = DsColors.T1, fontWeight = FontWeight.Medium)) { append(r.name) }
                        append(" ${r.words}")
                    },
                    style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/**
 * A step's touches in the editor: tap; long press and drag to move (the
 * distance in dp, as it goes and at the end); long press and let go to
 * connect from it. Panning the canvas takes a touch that moves before the
 * long press.
 */
private fun Modifier.editGestures(key: String, onTap: () -> Unit, onLongPress: () -> Unit, onDrag: (Offset) -> Unit, onDragEnd: (Offset) -> Unit): Modifier = composed {
    val tap by rememberUpdatedState(onTap)
    val long by rememberUpdatedState(onLongPress)
    val dragTo by rememberUpdatedState(onDrag)
    val dragEnd by rememberUpdatedState(onDragEnd)
    val haptics = LocalHapticFeedback.current
    pointerInput(key) {
        awaitEachGesture {
            val down = awaitFirstDown()
            var up: PointerInputChange? = null
            val r = withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) { up = waitForUpOrCancellation(); if (up != null) 1 else 2 } ?: 0
            if (r == 1) { up?.consume(); tap(); return@awaitEachGesture }
            if (r == 2) return@awaitEachGesture
            haptics.performHapticFeedback(androidx.compose.ui.hapticfeedback.HapticFeedbackType.LongPress)
            var moved = Offset.Zero
            var dragging = false
            while (true) {
                val ev = awaitPointerEvent()
                val c = ev.changes.firstOrNull { it.id == down.id } ?: break
                if (!c.pressed) { c.consume(); break }
                val d = c.positionChange()
                if (d != Offset.Zero) {
                    moved += d
                    if (!dragging && moved.getDistance() > viewConfiguration.touchSlop) dragging = true
                    if (dragging) dragTo(moved / density)
                    c.consume()
                }
            }
            if (dragging) dragEnd(moved / density) else long()
        }
    }.semantics { onClick { tap(); true }; onLongClick { long(); true } }
}

/** The minimap's fills: a frame at 6% of the accent, a step not at work --t3 at 50% (the web's miniColor). */
private const val MINI_FRAME = .06f
private const val MINI_STEP = .5f

/** Below this the follow camera makes step cards too small to read on a phone. */
private const val FOLLOW_MIN_SCALE = 0.65f

/** The desktop's run-status chip: label and colour, with waitingOn taking over while running. */
fun runStatus(status: String, waitingOn: String): Pair<String, Color> {
    if (status == "running" && waitingOn.isNotEmpty()) return when (waitingOn) {
        "usage" -> "Paused: usage limit"; "paused" -> "Paused"; "cap" -> "Reached its limit"; "ask" -> "A question for you"
        "manager" -> "The Director is talking to you"; else -> waitingOn
    } to DsColors.Warn
    return when (status) {
        "starting" -> "Starting" to DsColors.T2
        "running" -> "Running" to DsColors.Ok
        "waiting" -> "Waiting on you" to DsColors.Warn
        "paused" -> "Paused" to DsColors.Warn
        "finishing" -> "Done: your decision" to DsColors.T2
        "finished" -> "Finished" to DsColors.T2
        "crashed" -> "Crashed" to DsColors.Bad
        "stopped" -> "Stopped" to DsColors.Bad
        else -> status.replaceFirstChar { it.uppercase() } to DsColors.T2
    }
}

/** A coloured outline chip: the colour on the text, the border at 40%. */
@Composable
fun OutlineChip(text: String, color: Color, modifier: Modifier = Modifier) {
    Text(
        text, style = DsType.Pill.copy(color = color, fontWeight = FontWeight.Medium), maxLines = 1,
        modifier = modifier.clip(DsDimens.ShapePill).border(DsDimens.Hairline, color.copy(alpha = 0.4f), DsDimens.ShapePill).padding(horizontal = DsDimens.PillPadH, vertical = DsDimens.S05),
    )
}

// ─── Its own sizes ───

private val FinishStyle = LabelStyle.copy(color = DsColors.Ok, fontSize = 12.sp)
private val ChipH = 20.dp
/** Where a connection starts: what takes the finger, and the ring drawn. */
private val PortTouch = 30.dp
private val PortDot = 10.dp
private val IssueLine = 16.sp
/** The legend's sample. */
private val KeyW = 24.dp
private val KeyH = 12.dp
/** What runs now, over the graph. */
private val NowMaxW = 420.dp
private val NowRowH = 22.dp
