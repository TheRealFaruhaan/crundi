package mv.obitech.crundi.ui.planning

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import mv.obitech.crundi.api.FactoriesApi
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryNode
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.RunBranchState
import mv.obitech.crundi.api.model.RunBranches
import mv.obitech.crundi.api.model.RunAsk
import mv.obitech.crundi.api.model.RunFigures
import mv.obitech.crundi.api.model.RunHistoryItem
import mv.obitech.crundi.api.model.RunToken
import mv.obitech.crundi.api.model.WaitItem
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsBarMeta
import mv.obitech.crundi.ui.ds.DsBarSep
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsBreadcrumb
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsCrumb
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLane
import mv.obitech.crundi.ui.ds.DsLaneBar
import mv.obitech.crundi.ui.ds.DsLanes
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMarkdown
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsOptionTiles
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.DsRunDimens
import mv.obitech.crundi.ui.ds.DsScreenBar
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelectField
import mv.obitech.crundi.ui.ds.DsSheetInfo
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.DsSlider
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsStat
import mv.obitech.crundi.ui.ds.DsStatTiles
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.dsWorkTime
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.PaneInfo
import mv.obitech.crundi.ui.workbench.PaneKind

/*
 * A factory run (spec 7a 3.4 and 3.5): Live | Detail.
 * Live on a wide screen is the bar, the needs line, the live canvas (A2's FactoryGraph, read-only) with the replay
 * slider under it, and the Director's chat docked at the right (its band shows the run's cards). On the phone: the
 * panel header, Live | Detail, the Waiting for you card, the run's tree (or the canvas), and the dock to the
 * Director's chat; "…" holds O5's rows. Detail is the handoffs (with the replay), the department history, rounds,
 * run limits with the permission modes, cost and the merge result. Without the server's view ('factory-run-view')
 * Live keeps today's pane of the run (RunPane) under the canvas. No poll: the factoryRun event refetches, and one
 * 60 s safety refetch runs only while the screen is shown and the run is live (D6).
 */

@Stable
class RunCallbacks(
    val onBack: () -> Unit = {},
    val onPause: () -> Unit = {},
    /** Pause with its choices (the server lists 'factory-pause-options'): stop the turns now, carry on after the usage reset. */
    val onPauseWith: (now: Boolean, resumeOnReset: Boolean) -> Unit = { _, _ -> },
    /** Offer Pause's choices rather than a plain Pause. */
    val pauseOptions: Boolean = false,
    val onResume: () -> Unit = {},
    val onStop: () -> Unit = {},
    val onRecover: (String) -> Unit = {},
    val onAnswer: (RunAsk, replyId: String, note: String) -> Unit = { _, _, _ -> },
    val onEndWait: (RunToken, outcome: String) -> Unit = { _, _ -> },
    val onManagerMode: (String) -> Unit = {},
    val onTeamMode: (String) -> Unit = {},
    val onFinish: (choice: String, note: String?) -> Unit = { _, _ -> },
    val onOpenChat: (String) -> Unit = {},
    /** Open a chat at one of the Director's band cards ([card]: a permission's id or an ask's token), as its Waiting row points. */
    val onOpenChatAt: (chatId: String, card: String) -> Unit = { c, _ -> onOpenChat(c) },
    val onDiff: () -> Unit = {},
    val onRetry: () -> Unit = {},
    /** Move an offline PC's steps to this server ([FactoryRun.pcsAway], by worker id). */
    val onMoveToServer: (String) -> Unit = {},
    /** Offer to change this run's loop limits and caps (the server lists 'factory-run-limits'). */
    val runLimits: Boolean = false,
    /** This run's limits: loops by connection id (0 = no limit), and the time and handoff caps; only what changed. */
    val onRunLimits: (edges: Map<String, Int>, maxMinutes: Int?, maxHandoffs: Int?) -> Unit = { _, _, _ -> },
    /** Answer one of the run's waiting items (view.waiting): throws with the server's words when it fails. */
    val onAnswerWait: suspend (WaitItem, WaitAnswer) -> Unit = { _, _ -> },
    /** The crumbs: the Factories list, and this run's factory. */
    val onFactories: (() -> Unit)? = null,
)

/** The run screen's two views. */
enum class RunMode(val label: String) { Live("Live"), Detail("Detail") }

@Composable
fun FactoryRunRoute(id: String, onAllRuns: (() -> Unit)? = null, detail: Boolean = false) {
    val services = LocalAppServices.current
    val api = services.api
    val nav = LocalNavigator.current
    val host = LocalHost.current
    // A refetch that only moves the clock is not put in (sameRun): the screen runs its clock itself from since.
    val loader = rememberLoader(id, events = arrayOf("factoryRun"), accept = { it.id == null || it.id == id }, same = ::sameRun) { api.factories.run(id) }
    val actions = rememberActions { loader.refresh() }
    val shell by services.shell.state.collectAsStateWithLifecycle()
    val caps = shell.capabilities
    val pauseOptions = PauseOptions.supported(caps)
    val runLimits = RunLimits.supported(caps)
    // D6: events do the work; one safety refetch a minute while the screen is shown and the run is at work
    // (not paused or crashed: nothing of theirs moves by itself).
    SafetyRefetch(loader, live = loader.load.valueOrNull?.status in LIVE_RUN)
    val openChat: (String) -> Unit = { c -> if (host.isBubble) host.openInMain("/chat/$c") else nav.chat(c) }
    val openChatAt: (String, String) -> Unit = { c, card -> if (host.isBubble) host.openInMain("/chat/$c") else nav.chat(c, card) }
    // The journal (each event's time): Detail's handoff times, lanes and rounds. Read on, from where it was, when the
    // run's history grows; an older server or a failure leaves the rows without times.
    var events by remember(id) { mutableStateOf<List<JsonObject>>(emptyList()) }
    val historyAt = loader.load.valueOrNull?.history?.size ?: -1
    LaunchedEffect(id, historyAt) {
        if (historyAt < 0) return@LaunchedEffect
        runCatching { api.factories.events(id, events.size) }.onSuccess { e -> if (e.events.isNotEmpty()) events = if (e.from == events.size) events + e.events else e.events }
    }
    val answers = remember(caps) { WaitAnswers(api.factories, caps, openChat) }
    val cb = remember(id, pauseOptions, runLimits, answers) {
        RunCallbacks(
            onBack = { onAllRuns?.invoke() ?: nav.back() },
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
            onOpenChat = openChat,
            onOpenChatAt = openChatAt,
            onDiff = { nav.to(FactoryRoutes.diff(id)) },
            onRetry = { loader.refresh() },
            onMoveToServer = { w -> actions.run { api.factories.moveToServer(id, w) } },
            runLimits = runLimits,
            onRunLimits = { e, m, h -> actions.run { api.factories.setRunLimits(id, e, m, h) } },
            onAnswerWait = { w, a ->
                val r = loader.load.valueOrNull ?: error("The run is not loaded yet")
                answers.answer(r, w, a)
                loader.refresh()
            },
            onFactories = onAllRuns,
        )
    }
    Box(Modifier.fillMaxSize()) {
        FactoryRunScreen(loader.load, cb, runView = FactoriesApi.Caps.RUN_VIEW in caps, initialMode = if (detail) RunMode.Detail else RunMode.Live, events = events)
        ActionError(actions)
    }
}

// ─── Words ───

internal object RunWords {
    /** The bar's state word and dot: Running, Waiting on you, Paused, Crashed, Finished: your decision. */
    fun state(r: FactoryRun): Pair<String, DsDotKind> = when {
        r.awaitingFinish -> "Finished: your decision" to DsDotKind.Warn
        r.status == "crashed" -> "Crashed" to DsDotKind.Bad
        r.status == "failed" -> "Failed" to DsDotKind.Bad
        r.status == "paused" || r.waitingOn == "paused" -> "Paused" to DsDotKind.Idle
        r.status == "waiting" || r.openWaiting.isNotEmpty() -> "Waiting on you" to DsDotKind.Warn
        r.status in setOf("starting", "running", "finishing") -> "Running" to DsDotKind.Ok
        r.status == "stopped" -> "Stopped" to DsDotKind.Idle
        // Discarded: the frame and the bar say the same (WS-27).
        r.outcome?.how == "discarded" -> "Discarded" to DsDotKind.Idle
        r.status == "finished" -> "Finished" to DsDotKind.Idle
        else -> r.status.replaceFirstChar { it.uppercase() } to DsDotKind.Idle
    }

    /** The web's pausedText: by the usage limit, by the Director (with its reason), or by the person. */
    fun pausedText(p: JsonObject?): String = p?.let { LiveRun.pausedText(it) }.orEmpty()

    /** The figures a run has without the server's view (an older server): its caps, handoffs and cost. */
    fun figures(r: FactoryRun, now: Long): RunFigures = r.view?.figures ?: RunFigures(
        elapsedMs = r.caps?.usedMinutes?.let { it * 60_000L } ?: (if (r.createdAtMs > 0) ((if (r.active) now else r.updatedAtMs.takeIf { it > 0 } ?: now) - r.createdAtMs) else 0L),
        maxMinutes = r.caps?.maxMinutes ?: 0,
        handoffs = r.caps?.handoffs ?: r.handoffs,
        maxHandoffs = r.caps?.maxHandoffs ?: 0,
        costUsd = r.usage.costUsd,
    )

    /** The change request's title (the run's task on an older server): shown after the run's name and id. */
    fun title(r: FactoryRun): String = r.cr?.title?.trim()?.ifEmpty { null } ?: r.task.trim()

    /** "Started 13 Dec, 19:42", and where from when the change request says. */
    fun started(r: FactoryRun): String = if (r.createdAtMs > 0) "Started " + shortDateTime(r.createdAtMs) + startedFrom(r) else ""
    /** " from the kanban card", " by the trigger "Nightly"", as the web's run bar; "" for a run a person started. */
    fun startedFrom(r: FactoryRun): String {
        val t = r.trigger ?: return ""
        return if (t.cardId.isNotEmpty()) " from the kanban card" else if (t.name.isNotEmpty()) " by the trigger \u201c${t.name}\u201d" else ""
    }

    /** The handoffs filter: All | Sent | Back | Needs you. */
    enum class Filter(val label: String) { All("All"), Sent("Sent"), Back("Back"), You("Needs you") }

    /**
     * One row of Detail's handoffs (the web's timeline row, Detail.jsx): its time ([at], from the journal), its kind
     * [k] (the icon and the filter), [who] to whom with the [kind] word in its [tone], or [main] alone; [sub] under it.
     * [replay]: how many history lines the canvas shows when the row is pressed.
     */
    data class HRow(
        val key: String, val at: Long?, val k: String, val main: String, val sub: String = "",
        val who: List<String> = emptyList(), val kind: String = "", val tone: String = "", val what: String = "",
        val back: Boolean = false, val type: String = "", val replay: Int = 0,
    )

    /** The web's KIND_ICON and KIND_TONE. */
    fun iconOf(k: String) = when (k) {
        "handoff" -> "send"; "finish" -> "flag"; "escalate", "you", "ask" -> "alert-triangle"; "crash" -> "alert-circle"
        "merged" -> "branch"; "start" -> "play"; "department" -> "crown"; else -> "circle"
    }
    fun toneOf(k: String) = when (k) { "finish", "merged" -> "ok"; "escalate", "you", "ask" -> "warn"; "crash" -> "bad"; else -> "" }

    private val BACK_WORDS = Regex("came back|merged into|finished", RegexOption.IGNORE_CASE)
    private val MERGE_WORDS = Regex("merged into|did not merge|conflicted", RegexOption.IGNORE_CASE)
    fun isBack(t: HRow) = t.k == "finish" || t.back || BACK_WORDS.containsMatchIn(t.main)
    fun matches(t: HRow, f: Filter) = when (f) {
        Filter.All -> true
        Filter.Sent -> t.k == "handoff"
        Filter.Back -> isBack(t)
        Filter.You -> t.k in setOf("escalate", "you", "ask", "crash")
    }
    /** A merge row of the merge result: a run's merge, a branch's work into its manager's folder (or not). */
    fun isMerge(t: HRow) = t.k == "merged" || t.type in setOf("merged", "merge", "branch-merged", "department-merged") || MERGE_WORDS.containsMatchIn(t.main)

    /** Whoever sits on a manager node, by name ("Director" for the Director's). */
    fun managerAt(r: FactoryRun, nodeId: String): String {
        val n = r.snapshot?.nodes?.firstOrNull { it.id == nodeId }
        if (n == null || FactoryEdit.isDirectorNode(n)) return "Director"
        return FactoryEdit.shownName(r.snapshot?.roster?.firstOrNull { it.id == FactoryEdit.rosterOfNode(n) }).ifEmpty { r.branches.firstOrNull { it.nodeId == nodeId }?.name?.ifEmpty { null } ?: "its manager" }
    }

    private fun ev(e: JsonObject?, k: String) = (e?.get(k) as? JsonPrimitive)?.contentOrNull.orEmpty()

    /**
     * The handoffs, oldest first: each history line in the timeline's words with its who, kind and tone (Viewer
     * describe, convert branchLines), and the journal's lines the history does not keep (setup, the Director getting
     * the task, permissions decided, pause and resume, limits reached, a rule granted, …), at their times.
     */
    fun rows(r: FactoryRun, events: List<JsonObject> = emptyList()): List<HRow> {
        val of = RunJournal.eventOf(r.history, events)
        val lines = LiveRun.timeline(r).associateBy { it.seq }
        val out = mutableListOf<Pair<Int, HRow>>()
        r.history.forEachIndexed { i, h ->
            val line = lines[h.seq] ?: return@forEachIndexed
            val e = of[h.seq]?.let { events.getOrNull(it) }
            val at = RunJournal.timeOf(h, of, events)
            val pay = e?.get("payload") as? JsonObject
            val who = { id: String -> LiveRun.person(r, id) }
            val base = HRow("h${h.seq}", at, if (line.kind == "warn") "escalate" else "info", line.text, line.sub, type = h.type, replay = i + 1)
            val row = when (h.type) {
                "start" -> base.copy(k = "start", main = "Started", sub = line.sub.ifEmpty { LiveRun.first(r.task, 160) })
                "handoff" -> if ((pay?.get("finish") as? JsonPrimitive)?.booleanOrNull == true)
                    base.copy(k = "finish", main = "${who(h.by)} finished", who = listOf(who(h.by)), kind = "Finish", tone = "ok")
                    else base.copy(k = "handoff", who = listOf(who(h.by)), kind = "handoff")
                "finish" -> base.copy(k = "finish", who = listOf(LiveRun.person(r, h.by, "Director")), kind = "Finish", tone = "ok")
                "escalate" -> base.copy(k = "escalate", who = if (h.by.isNotEmpty()) listOf(who(h.by)) else listOf("Someone", "Director"), kind = "escalated", tone = "warn")
                "ask", "ask-reply" -> base.copy(k = "info", who = listOf("you"), kind = "Ask me", tone = "warn")
                "delegate" -> base.copy(k = "handoff", who = listOf("Director", who(h.employeeId)), kind = "job")
                "crash" -> base.copy(k = "crash")
                "merged", "merge" -> base.copy(k = "merged")
                "branch-out" -> base.copy(k = "handoff", who = listOf(if (h.by.isNotEmpty()) who(h.by) else managerAt(r, h.nodeId), h.name.ifEmpty { h.branch }), kind = "sent, round ${h.round}", sub = h.message)
                "branch-back" -> if (h.escalated) base.copy(k = "escalate", who = listOf(h.name.ifEmpty { h.branch }, managerAt(r, h.nodeId)), kind = "escalated", tone = "warn", sub = h.reason)
                    else base.copy(k = "info", who = listOf(h.name.ifEmpty { h.branch }, managerAt(r, h.nodeId)), kind = "back", tone = "accent", back = true,
                        sub = if (h.from.isNotEmpty()) "Handed back by ${h.from}" else if (h.after.isNotEmpty()) "After ${h.after}" else "")
                else -> base
            }
            out += (of[h.seq] ?: -1) to row
        }
        // The journal's own lines, each after the history lines of the events before it.
        events.forEachIndexed { j, e ->
            val row = journalLine(r, e) ?: return@forEachIndexed
            out += j to row.copy(key = "e$j", at = RunJournal.at(e), replay = r.history.count { h -> (of[h.seq] ?: -1) <= j }.coerceAtLeast(1))
        }
        return out.withIndex().sortedWith(compareBy({ it.value.first }, { if (it.value.second.key.startsWith("h")) 0 else 1 }, { it.index })).map { it.value.second }
    }

    /** A journal event the history keeps no line of, as the web's timeline says it (null: not worth a line). */
    fun journalLine(r: FactoryRun, e: JsonObject): HRow? {
        val who = { id: String -> LiveRun.person(r, id, "") }
        val first = { k: String -> LiveRun.first(ev(e, k), 160) }
        val flag = { k: String -> (e[k] as? JsonPrimitive)?.booleanOrNull == true }
        return when (ev(e, "type")) {
            "setup" -> HRow("", null, if (ev(e, "status") == "ok") "info" else "escalate", "Setup command ${if (ev(e, "status") == "ok") "ran" else "failed"}", ev(e, "command"))
            "begin" -> HRow("", null, "info", "The Director got the task")
            "perm-decided" -> {
                val by = ev(e, "by")
                if (by !in setOf("manager", "deny-list", "gatekeeper")) return null
                val decider = ev(e, "decider").ifEmpty { null }?.let(who) ?: "the Director"
                val passed = ev(e, "decision") == "escalated"
                val what = if (passed) (if (by == "gatekeeper") "passed on" else "passed up") else ev(e, "decision")
                val byWords = when (by) { "deny-list" -> " (never allowed)"; "gatekeeper" -> " by the Gatekeeper"; else -> " by $decider" }
                val input = e["input"] as? JsonObject
                val sub = (ev(e, "reason").ifEmpty { ev(input, "command").ifEmpty { ev(input, "url") } }).lineSequence().firstOrNull().orEmpty().take(200)
                val chain = listOf(ev(e, "employee"), when (by) { "gatekeeper" -> "the Gatekeeper"; "deny-list" -> ""; else -> decider }, if (passed) "you" else "").filter { it.isNotEmpty() }
                HRow("", null, if (ev(e, "decision") == "allowed") "info" else "escalate", "${ev(e, "employee")}: ${ev(e, "toolName")} $what$byWords", sub, chain, "permission", "warn", what = "${ev(e, "toolName")} $what")
            }
            "secrets-unlocked" -> HRow("", null, "info", "Secrets unlocked for this run: " + ((e["secrets"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { ev(it as? JsonObject, "name").ifEmpty { null } }?.joinToString(", ") ?: ""), "Kept in memory only, until the run ends")
            "manager-message" -> HRow("", null, "info", "${if (ev(e, "by").isNotEmpty()) who(ev(e, "by")) else "The Director"} ${if (flag("hold")) "held" else if (flag("interrupt")) "stopped and told" else "told"} ${who(ev(e, "employeeId"))}", first("text"))
            "team-mode" -> HRow("", null, "info", if (ev(e, "mode") == "bypass") "The team now runs with bypass" else "The team asks again")
            "policy" -> HRow("", null, "info", "The Director set its permission policy", first("text"))
            "rule" -> HRow("", null, "info", "Rule granted", ev(e, "rule"))
            "pause" -> HRow("", null, "escalate", (when (ev(e, "by")) { "usage" -> "Paused: usage limit"; "manager" -> "Paused by the Director"; else -> "Paused" }) + (if (ev(e, "mode") == "now") ", turns in progress stopped" else ""),
                listOf(ev(e, "reason"), if (flag("resumeOnReset")) "Carries on by itself when the usage window resets" else "").filter { it.isNotEmpty() }.joinToString(" · "))
            "hold" -> HRow("", null, "info", "${who(ev(e, "employeeId"))} woke by itself and was told to hold", if (ev(e, "why") == "held") "The Director had told them to wait" else "The run is paused")
            "resume" -> HRow("", null, "info", "Resumed")
            "cap" -> HRow("", null, "escalate", "Limit reached (${ev(e, "limit")} ${if (ev(e, "which") == "maxMinutes") "minutes" else "handoffs"})")
            "stop" -> HRow("", null, "crash", "Stopped")
            else -> null
        }
    }

    /** Detail's time: 21:04 in the phone's zone. */
    fun hm(ms: Long?): String = if (ms == null || ms <= 0) "" else FactoryRunRows.hm(ms)

    /** A span of time in the one shape durations have (F194): "42:00", "1:05:00"; none for no time. */
    fun dur(ms: Long): String = if (ms <= 0) "" else dsWorkTime(ms)

    /** One round of a branch: out at [from] (its history line [fromSeq]), back at [to] ([toSeq]), failed (escalated), its return unread; [stopped]: the run ended while it was out. */
    data class Round(
        val home: String, val branch: String, val name: String, val round: Int, val from: Long?, val to: Long?,
        val fromSeq: Int, val toSeq: Int?, val failed: Boolean = false, val unread: Boolean = false, val message: String = "", val stopped: Boolean = false,
    ) { val out get() = toSeq == null && !stopped }

    /** The managers' turns: a handoff at a manager's node, and when. */
    data class Turn(val home: String, val seq: Int, val at: Long?)

    /**
     * The branches' rounds through the run and the managers' turns (the web's roundsOf), from the history, each dated
     * by its journal event. A return is unread until its manager's next handoff. A run that is over has nothing out
     * (F62): what was out when it ended is stopped.
     */
    fun roundsOf(r: FactoryRun, events: List<JsonObject>): Pair<List<Round>, List<Turn>> {
        val times = RunJournal.times(r.history, events)
        val at = { seq: Int -> times[seq] }
        val rounds = mutableListOf<Round>()
        val turns = mutableListOf<Turn>()
        val open = mutableMapOf<String, Int>()
        for (h in r.history) {
            val key = h.nodeId + "|" + h.branch
            when (h.type) {
                "branch-out" -> { open[key] = rounds.size; rounds += Round(h.nodeId, h.branch, h.name.ifEmpty { h.branch }, h.round, at(h.seq), null, h.seq, null, message = h.message) }
                "branch-back" -> open.remove(key)?.let { i -> rounds[i] = rounds[i].copy(to = at(h.seq), toSeq = h.seq, failed = h.escalated, unread = true) }
                "handoff" -> if (h.nodeId.isNotEmpty()) {
                    turns += Turn(h.nodeId, h.seq, at(h.seq))
                    for (i in rounds.indices) if (rounds[i].home == h.nodeId && rounds[i].toSeq != null && rounds[i].toSeq!! < h.seq) rounds[i] = rounds[i].copy(unread = false)
                }
            }
        }
        return (if (r.active) rounds else rounds.map { if (it.toSeq == null) it.copy(stopped = true) else it }) to turns
    }

    /** The department select (3.5): "The Director's branches" when the Director has branches, then each department. */
    fun deptOptions(r: FactoryRun): List<Pair<String, String>> {
        val f = r.snapshot ?: return r.view?.departments.orEmpty().map { it.nodeId to it.name }
        val director = f.nodes.firstOrNull { FactoryEdit.isDirectorNode(it) }
        val deps = FactoryEdit.departments(f)
        return listOfNotNull(director?.takeIf { FactoryEdit.branchesOf(it).isNotEmpty() }?.let { it.id to "The Director's branches" }) +
            deps.keys.map { id -> id to FactoryEdit.nodeName(f, f.nodes.firstOrNull { it.id == id }) }
    }

    /** "Web lead, out since 21:04, round 1 of the Director's branch" (or "last back 21:40", "nothing is out now" once the run is over, "not started"). */
    fun deptLine(r: FactoryRun, m: String, mine: List<Round>): String = buildString {
        val f = r.snapshot
        val node = f?.nodes?.firstOrNull { it.id == m }
        append(when { f == null -> r.view?.departments?.firstOrNull { it.nodeId == m }?.name.orEmpty(); FactoryEdit.isDirectorNode(node) -> "Director"; else -> FactoryEdit.nodeName(f, node) })
        val out = mine.filter { it.out }
        val back = mine.lastOrNull { it.toSeq != null }?.let { hm(it.to).ifEmpty { "#${it.toSeq}" } }
        append(when { out.isNotEmpty() -> ", out since " + hm(out.first().from).ifEmpty { "#${out.first().fromSeq}" }; !r.active && mine.isNotEmpty() -> ", nothing is out now" + (back?.let { ", last back " + it } ?: ""); back != null -> ", last back $back"; else -> ", not started" })
        // Its own round in the branch above it, when the department is itself out in one.
        val d = r.view?.departments?.firstOrNull { it.nodeId == m }
        val parent = f?.let { FactoryEdit.departments(it)[m]?.parent }.orEmpty()
        if (d != null && d.round > 0 && !FactoryEdit.isDirectorNode(node)) {
            val above = f?.nodes?.firstOrNull { it.id == parent }
            append(", round ${d.round} of " + if (above == null || FactoryEdit.isDirectorNode(above)) "the Director's branch" else "${managerAt(r, parent)}'s branch")
        }
    }

    /** What a department cost (the web's deptCost): its manager and everyone in it, by the run's usage per person. */
    fun deptCost(r: FactoryRun, m: String): Double {
        val f = r.snapshot ?: return 0.0
        val by = r.usage.byEmployee
        val d = FactoryEdit.departments(f)[m]
        val people = (if (d != null) listOf(m) + d.members else listOf(m)).mapNotNull { id -> f.nodes.firstOrNull { it.id == id } }
            .mapNotNull { n -> n.employeeId?.ifEmpty { null } ?: if (n.type == "manager") FactoryEdit.MANAGER_ID else null }.toSet()
        return people.sumOf { by[it]?.costUsd ?: 0.0 }
    }

    /** The cost rows (the web's costBy): the Director (and anyone placed nowhere), then each department; share of the largest. */
    data class CostRow(val id: String, val name: String, val cost: Double, val share: Float)
    fun costRows(r: FactoryRun): List<CostRow> {
        val by = r.usage.byEmployee
        val f = r.snapshot
        val rows = mutableListOf(Triple("", "Director", mutableSetOf(FactoryEdit.MANAGER_ID)))
        if (f != null) for (d in FactoryEdit.departments(f).values) {
            val people = (d.own + d.id).mapNotNull { id -> f.nodes.firstOrNull { it.id == id }?.employeeId?.ifEmpty { null } }.toMutableSet()
            rows += Triple(d.id, FactoryEdit.nodeName(f, f.nodes.firstOrNull { it.id == d.id }), people)
        }
        val placed = rows.flatMap { it.third }.toSet()
        for (id in by.keys) if (id !in placed) rows[0].third += id
        val costs = rows.map { (id, name, people) -> Triple(id, name, people.sumOf { by[it]?.costUsd ?: 0.0 }) }
        val max = maxOf(0.0001, costs.maxOfOrNull { it.third } ?: 0.0)
        return costs.map { (id, name, c) -> CostRow(id, name, c, (c / max).toFloat().coerceIn(0f, 1f)) }.filter { it.cost > 0 || it.id.isEmpty() }
    }

    /** Whether the diff can be opened: the server says while the worktree exists; without its word, not once the run was decided (merged, kept, undone, discarded), which removes it (F199, F230). */
    fun canDiff(r: FactoryRun): Boolean = r.branch.isNotEmpty() && (r.canDiff ?: (r.outcome?.how.isNullOrEmpty() && r.status !in setOf("merged", "discarded")))

    /** A step that still held the work when the run stopped, crashed or ended (the web's words, F243). */
    fun hereWhen(r: FactoryRun): String = "here when it " + when (r.status) { "crashed" -> "crashed"; "stopped", "failed" -> "stopped"; else -> "ended" }

    /** How the run ended, in the merge result's words. */
    fun endWords(r: FactoryRun): String {
        val o = r.outcome ?: return "Not yet"
        val parent = r.parentBranch.ifEmpty { "its branch" }; val branch = r.branch.ifEmpty { "its branch" }
        return when (o.how) {
            "merged", "auto" -> "Merged into $parent as one commit ${o.commit.take(7)}"
            "undone" -> "Undone. $parent is back where it was; the work is kept on $branch."
            "kept" -> "Kept on the branch $branch. Nothing was merged."
            "discarded" -> "Discarded. The worktree and branch are gone."
            "" -> "Not yet"
            else -> o.how
        }
    }
}

/**
 * The run's journal (GET /api/factory-runs/events) against its history: which event made each history line, so
 * Detail can say when. The history keeps no times (the web replays the journal for them); the lines an event makes
 * come in the event's order, so each is matched to the next event of a kind that makes it, and the lines that ride
 * on another (a branch going out after its manager's handoff, a join, a loop's limit) take that event's time.
 */
internal object RunJournal {
    private val MADE_BY: Map<String, Set<String>> = mapOf(
        "start" to setOf("start"),
        "handoff" to setOf("handoff"), "finish" to setOf("handoff"), "delegate-done" to setOf("handoff"), "delegate-escalated" to setOf("handoff"),
        "escalate" to setOf("handoff", "escalate"),
        "ask" to setOf("ask-reply"), "ask-reply" to setOf("ask-reply"),
        "wait-done" to setOf("wait-done"), "delegate" to setOf("delegate"), "reopen" to setOf("reopen"),
        "retire" to setOf("retire"), "secret-used" to setOf("secret-used"), "trigger-message" to setOf("trigger-message"),
        "step-failed" to setOf("step-failed"), "worker-offline" to setOf("worker-offline", "worker-away"), "worker-online" to setOf("worker-online"),
        "run-limits" to setOf("run-limits"), "recover" to setOf("recover"), "crash" to setOf("crash"),
        "merged" to setOf("merged"), "merge" to setOf("merged"), "kept" to setOf("kept"), "discarded" to setOf("discarded"), "undone" to setOf("undone"),
        "branch-merged" to setOf("effect-done"), "department-merged" to setOf("effect-done"),
    )
    /** Logged just before the handoff that makes it (three handoffs with no change). */
    private val BEFORE_NEXT = setOf("no-progress")

    fun at(e: JsonObject): Long? = (e["at"] as? JsonPrimitive)?.contentOrNull?.let { parseInstant(it)?.toEpochMilli() }

    /** When a history line was made: the server's word, else its event's ([of]: eventOf). */
    fun timeOf(h: RunHistoryItem, of: Map<Int, Int>, events: List<JsonObject>): Long? =
        parseInstant(h.at)?.toEpochMilli() ?: of[h.seq]?.let { events.getOrNull(it) }?.let { at(it) }

    /** When each history line was made, by its seq. */
    fun times(history: List<RunHistoryItem>, events: List<JsonObject>): Map<Int, Long> {
        val of = eventOf(history, events)
        return history.mapNotNull { h -> timeOf(h, of, events)?.let { h.seq to it } }.toMap()
    }

    /**
     * Each history line's event, by its seq (an index into [events]); none without a journal. A long run sends only its
     * last lines: those are matched by their own times, or, from a server that sends none, from the end back.
     */
    fun eventOf(history: List<RunHistoryItem>, events: List<JsonObject>): Map<Int, Int> {
        if (events.isEmpty() || history.isEmpty()) return emptyMap()
        val types = events.map { (it["type"] as? JsonPrimitive)?.contentOrNull.orEmpty() }
        val out = HashMap<Int, Int>()
        val waiting = mutableListOf<Int>()
        if (history.all { it.at.isNotEmpty() }) {
            val ats = events.map { (it["at"] as? JsonPrimitive)?.contentOrNull.orEmpty() }
            var from = 0
            for (h in history) {
                val same = (from until ats.size).filter { ats[it] == h.at }
                val j = same.firstOrNull { types[it] in MADE_BY[h.type].orEmpty() } ?: same.firstOrNull() ?: continue
                out[h.seq] = j; from = j
            }
            return out
        }
        if (history.first().type != "start") {
            var next = types.size
            for (h in history.asReversed()) {
                val want = MADE_BY[h.type]
                when {
                    h.type in BEFORE_NEXT -> if (next < types.size) out[h.seq] = next
                    want != null -> {
                        var j = next - 1
                        while (j >= 0 && types[j] !in want) j--
                        if (j >= 0) { next = j; out[h.seq] = j; for (w in waiting) out[w] = j; waiting.clear() }
                    }
                    else -> waiting += h.seq
                }
            }
            return out
        }
        var cur = -1
        for (h in history) {
            val want = MADE_BY[h.type]
            when {
                h.type in BEFORE_NEXT -> waiting += h.seq
                want != null -> {
                    var j = cur + 1
                    while (j < types.size && types[j] !in want) j++
                    if (j < types.size) cur = j
                    if (cur >= 0) { out[h.seq] = cur; for (w in waiting) out[w] = cur; waiting.clear() }
                }
                cur >= 0 -> out[h.seq] = cur
            }
        }
        if (cur >= 0) for (w in waiting) out[w] = cur
        return out
    }
}

/** The replay's own token: where the history line shown was made. */
internal const val REPLAY_TOKEN = "replay"

/**
 * Where the departments stand after [history], from the snapshot and the lines alone (the replay; F266): the server
 * lists only the managers with a seat now, and by the end of a run a finished department has none. A test drives the
 * real engine at random and holds this to the web's words after every step (FactoryReplayTest, replay-walks.mjs).
 */
internal class ReplaySeats(private val f: Factory, private val history: List<RunHistoryItem>) {
    private val tree = FactoryEdit.walkTree(f)
    private val byId = f.nodes.associateBy { it.id }
    private val out = f.edges.filter { it.kind != "note" }.associateBy { it.source + "|" + it.sourceHandle }
    private val sentAt = HashMap<String, Int?>()
    private val seated = HashMap<String, Boolean>()

    /** What a decision's answer in a handoff picks: "yes", an option's id, several, or "none". */
    private fun picks(n: FactoryNode, a: JsonElement): List<String> {
        val said = if (a is JsonArray) a.map { (it as? JsonPrimitive)?.contentOrNull.orEmpty() }.ifEmpty { listOf("none") } else listOf((a as? JsonPrimitive)?.contentOrNull.orEmpty())
        return said.map { v ->
            val w = v.trim().lowercase()
            when (w) { "true" -> "yes"; "false" -> "no"; else -> n.decision?.options?.firstOrNull { it.id.lowercase() == w || it.label.lowercase() == w }?.id ?: w }
        }
    }

    /** Nothing was picked at this Join's fork, up to the line [seq]: the work passes it without waiting (else the engine writes a "join" line when all are there). */
    private fun passes(join: FactoryNode, seq: Int): Boolean {
        val fork = join.join?.forkId?.let { byId[it] } ?: return false
        return lastAnswer(fork.id, seq)?.let { picks(fork, it) } == listOf("none")
    }

    /** What was last answered to this decision, up to the line [seq]. */
    private fun lastAnswer(id: String, seq: Int): JsonElement? = history.lastOrNull { it.seq <= seq && (it.answers as? JsonObject)?.containsKey(id) == true }?.let { (it.answers as JsonObject)[id] }

    /** Whether going out by [handle] of [from] at the line [seq] comes to [to], over the decisions [answers] settles on the way. */
    private fun leads(seq: Int, from: String, handle: String, answers: JsonObject?, to: String, seen: Int = 0): Boolean {
        val t = out["$from|$handle"]?.target ?: return false
        if (t == to) return true
        val n = byId[t] ?: return false
        if (seen > 20) return false
        if (n.type == "join") return passes(n, seq) && leads(seq, t, "out", null, to, seen + 1)
        if (n.type != "decision") return false
        // A pick-many not answered again keeps its last picks, as in the engine.
        val a = answers?.get(t) ?: (if (n.decision?.kind == "many") lastAnswer(t, seq) else null) ?: return false
        return picks(n, a).any { leads(seq, t, it, answers, to, seen + 1) }
    }

    /** The lines whose way was closed by its round limit: the work went to the manager above instead. */
    private val closed: Set<Int> = history.zipWithNext().filter { (_, next) -> next.type == "limit" }.map { it.first.seq }.toSet()

    /** Whether this line brought the work to the node [to]. */
    private fun brings(h: RunHistoryItem, to: String): Boolean = h.seq !in closed && when (h.type) {
        "handoff" -> {
            val n = byId[h.nodeId]
            val answers = h.answers as? JsonObject
            if (n?.type == "decision") {
                // Answered by somebody else, at the decision itself.
                val e = out.values.firstOrNull { it.target == h.nodeId }
                e != null && leads(h.seq, e.source, e.sourceHandle, answers, to)
            } else leads(h.seq, h.nodeId, if (h.finish) "finish" else "out", answers, to)
        }
        "ask-reply" -> leads(h.seq, h.nodeId, h.reply, null, to)
        "wait-done" -> leads(h.seq, h.nodeId, if ("${h.nodeId}|out" in out) "out" else h.outcome.ifEmpty { "done" }, null, to)
        "join" -> leads(h.seq, h.nodeId, "out", null, to)
        "branch-out" -> leads(h.seq, h.nodeId, h.branch, history.lastOrNull { it.seq < h.seq && it.nodeId == h.nodeId && it.type == "handoff" }?.answers as? JsonObject, to)
        else -> false
    }

    private fun lastEnd(id: String) = history.lastOrNull { it.nodeId == id && endsTurn(it) }?.seq ?: 0

    /** When the branch this manager's department sits in was sent out, while it still is; null when it is not. The Director's is out from the start. */
    fun sent(id: String): Int? = sentAt.getOrPut(id) {
        val m = tree.managers[id] ?: return@getOrPut null
        val parent = m.parent ?: return@getOrPut 0
        val from = (sent(parent) ?: return@getOrPut null).takeIf { atWork(parent) } ?: return@getOrPut null
        val line = if (FactoryEdit.branchesOf(byId[parent]).isEmpty())
            // A Director without branches sends no branch out: its handoff does.
            history.lastOrNull { it.nodeId == parent && it.type == "handoff" && !it.finish }
        else history.lastOrNull { it.nodeId == parent && it.branch == m.parentBranch && (it.type == "branch-out" || it.type == "branch-back") }?.takeIf { it.type == "branch-out" }
        line?.seq?.takeIf { it > from && it > lastEnd(parent) }
    }

    /** The manager sits at its department now: the work came to it, and its round has not ended since (sent back to, it is at work again). */
    fun atWork(id: String): Boolean = seated.getOrPut(id) {
        if (tree.managers[id]?.parent == null) return@getOrPut true
        val from = sent(id) ?: return@getOrPut false
        val lines = history.filter { it.seq >= from }
        // A manager without branches hands the work on, as any step does.
        val plain = FactoryEdit.branchesOf(byId[id]).isEmpty()
        val last = lines.lastOrNull { it.nodeId == id && (endsTurn(it) || it.type == "dept-round" || (plain && it.type == "handoff")) }
        when {
            last == null -> lines.any { (it.seq > from && it.nodeId == id) || brings(it, id) }
            last.type == "dept-round" -> true
            else -> lines.any { it.seq > last.seq && brings(it, id) }
        }
    }

    /** The round its department is out in. */
    fun round(id: String): Int = tree.managers[id]?.let { m -> history.lastOrNull { it.nodeId == m.parent && it.branch == m.parentBranch && it.type == "branch-out" }?.round } ?: 1

    /** Every manager's branches: one is out when its last line sent it out and its manager still sits there (an escalation stops them without a line of their own). */
    fun branches(): List<RunBranches> = tree.managers.values.mapNotNull { m ->
        val list = FactoryEdit.branchesOf(byId[m.nodeId]).ifEmpty { return@mapNotNull null }
        val from = sent(m.nodeId)?.takeIf { atWork(m.nodeId) }?.let { maxOf(it, lastEnd(m.nodeId)) }
        RunBranches(m.nodeId, m.rosterId, FactoryEdit.shownName(f.roster.firstOrNull { it.id == m.rosterId }), list = list.map { b ->
            val last = history.lastOrNull { it.nodeId == m.nodeId && it.branch == b.id && (it.type == "branch-out" || it.type == "branch-back") }
            val sent = last?.type == "branch-out"
            val out = sent && from != null && last!!.seq > from
            RunBranchState(b.id, b.name, out = out, round = last?.round ?: 0, stopped = sent && !out, escalated = last?.escalated == true)
        })
    }
}

/** A manager's line that ends its department's round: its Finish, or its escalation. */
internal fun endsTurn(h: RunHistoryItem) = h.type == "escalate" || (h.type == "handoff" && h.finish)

/** A run as it stood after its [n]th history line (the replay): what was visited by then, where it was, and which branches were out. */
internal fun replayRun(r: FactoryRun, n: Int): FactoryRun {
    val upTo = r.history.take(n.coerceIn(1, r.history.size))
    val at = upTo.lastOrNull { it.nodeId.isNotEmpty() }?.nodeId
    val branches = r.snapshot?.let { ReplaySeats(it, upTo).branches() } ?: emptyList()
    return r.copy(history = upTo, tokens = listOfNotNull(at?.let { RunToken(REPLAY_TOKEN, it, status = "work") }), status = "running", branches = branches, view = null, edgeCounts = null)
}

// ─── The screen ───

/** At least this wide, the run screen has the bar and the Director's chat beside the canvas (the phone's under it). */
private val WIDE = 641.dp
/** From here Detail has three columns. */
private val DETAIL_THREE = 1280.dp
/** The Director's docked chat. */
private val CHAT_W = 420.dp
private val DETAIL_SIDE = 400.dp

@Composable
fun FactoryRunScreen(
    run: mv.obitech.crundi.ui.planning.Load<FactoryRun>,
    cb: RunCallbacks = RunCallbacks(),
    initialSelected: String? = null,
    now: Long = System.currentTimeMillis(),
    /** The server sends the run's view ('factory-run-view'): the new Live; without it, today's pane of the run. */
    runView: Boolean = true,
    initialMode: RunMode = RunMode.Live,
    initialCanvas: Boolean = false,
    initialReplay: Int? = null,
    initialSheet: Boolean = false,
    /** The run's journal (GET /api/factory-runs/events): the times of Detail's handoffs, lanes and rounds. */
    events: List<JsonObject> = emptyList(),
    /** The Director's chat docked at the right (the real chat in the app; a still one in pictures). */
    chat: @Composable (String) -> Unit = { DockedChat(it) },
) {
    var mode by rememberSaveable { mutableStateOf(initialMode) }
    var selected by remember { mutableStateOf(initialSelected) }
    var canvas by rememberSaveable { mutableStateOf(initialCanvas) }
    var replay by remember { mutableStateOf(initialReplay) }
    var sheet by remember { mutableStateOf(initialSheet) }
    var stopping by remember { mutableStateOf(false) }
    var recovering by remember { mutableStateOf(false) }
    var chatOpen by rememberSaveable { mutableStateOf(true) }
    // The docked chat opened at a card (a Waiting row, the needs line): which, and a count for a second press.
    var dockCard by remember { mutableStateOf<String?>(null) }
    var dockTick by remember { mutableIntStateOf(0) }
    val folds = remember { mutableStateMapOf<String, Boolean>() }
    val r = run.valueOrNull
    val view = r?.view?.takeIf { runView }
    val ctl = RunControl(
        cb, onStop = { stopping = true }, onRecover = { recovering = true },
        onReplay = { n -> replay = n; mode = RunMode.Live; canvas = true },
    )
    BoxWithConstraints(Modifier.fillMaxSize().background(DsColors.Bg0).imePadding().testTag("fac-run")) {
        val wide = maxWidth >= WIDE
        val three = maxWidth >= DETAIL_THREE
        when (run) {
            is Load.Loading -> DsLoading()
            is Load.Failed -> DsFailed(run.message, cb.onRetry)
            is Load.Ready -> {
                val rr = run.value
                // The canvas's department frames, kept per factory: the bar's Open all / Close all set them (3.4.1).
                val frames = rememberFrameFolds(rr.snapshot?.id ?: rr.factoryId)
                val pickNode: (String?) -> Unit = { id ->
                    val c = id?.let { LiveRun.chatAt(rr, it) }
                    when {
                        id == null -> selected = null
                        c != null && c.chatId == rr.managerChatId && wide -> chatOpen = true
                        c != null -> cb.onOpenChat(c.chatId)
                        else -> selected = id
                    }
                }
                // A Waiting item opens the Director's chat at its card: the docked one beside the run, or the chat itself.
                val openAt: (WaitItem?) -> Unit = { w ->
                    val card = w?.let { cardOf(it) }
                    if (wide) { mode = RunMode.Live; chatOpen = true; if (card != null) { dockCard = card; dockTick++ } }
                    else if (card != null) cb.onOpenChatAt(rr.managerChatId, card) else cb.onOpenChat(rr.managerChatId)
                }
                // Detail's waiting rows open the same way.
                val detailCtl = RunControl(ctl.cb, ctl.onStop, ctl.onRecover, ctl.onReplay, onOpenAt = openAt)
                if (wide) Column(Modifier.fillMaxSize()) {
                    RunBar(rr, mode, { mode = it }, ctl, now, chatOpen = chatOpen, onChat = { chatOpen = !chatOpen }, frames = frames.takeIf { rr.snapshot != null })
                    NeedsLine(rr, ctl) { openAt(rr.openWaiting.firstOrNull()) }
                    Row(Modifier.fillMaxWidth().weight(1f)) {
                        Box(Modifier.weight(1f).fillMaxHeight()) {
                            if (mode == RunMode.Live) {
                                if (view == null && rr.snapshot == null) Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) { RunPane(rr, cb, now) }
                                else LiveCanvas(rr, view, frames, selected, pickNode, replay, { replay = it }, slider = true, events = events)
                            } else DetailBody(rr, view, detailCtl, now, columns = if (three) 3 else 2, events = events)
                        }
                        if (mode == RunMode.Live && chatOpen && rr.managerChatId.isNotEmpty()) DirectorColumn(rr, now, { chatOpen = false }, onFull = { cb.onOpenChat(rr.managerChatId) }) {
                            androidx.compose.runtime.CompositionLocalProvider(
                                mv.obitech.crundi.ui.chats.LocalChatCard provides dockCard,
                                mv.obitech.crundi.ui.chats.LocalChatCardTick provides dockTick,
                            ) { chat(rr.managerChatId) }
                        }
                    }
                } else Column(Modifier.fillMaxSize()) {
                    PhoneHeader(rr, now, onMore = { sheet = true }, onClose = cb.onBack)
                    DsSegmented(
                        listOf(RunMode.Live.label, RunMode.Detail.label), mode.ordinal, { mode = RunMode.entries[it] },
                        Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), fill = true,
                    )
                    // The dock to the Director's chat lies over the foot of the list; the list keeps room for it (A1-20).
                    var dockPx by remember { mutableIntStateOf(0) }
                    val dockRoom = with(LocalDensity.current) { dockPx.toDp() }
                    val docked = rr.managerChatId.isNotEmpty() && mode == RunMode.Live
                    Box(Modifier.fillMaxWidth().weight(1f)) {
                        when {
                            mode == RunMode.Detail -> DetailBody(rr, view, detailCtl, now, columns = 1, events = events)
                            view == null -> Column(Modifier.fillMaxSize()) {
                                Box(Modifier.fillMaxWidth().weight(0.46f)) { LiveCanvas(rr, null, frames, selected, pickNode, replay, { replay = it }, slider = replay != null, events = events) }
                                Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
                                Column(Modifier.fillMaxWidth().weight(0.54f).verticalScroll(rememberScrollState()).padding(DsDimens.S3).padding(bottom = if (docked) dockRoom else 0.dp), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                                    NeedsLine(rr, ctl, padded = false) { cb.onOpenChat(rr.managerChatId) }
                                    RunPane(rr, cb, now)
                                }
                            }
                            // The canvas takes the whole height (F175); the dock lies over its foot, as the canvas pans
                            // (the replay's slider keeps clear of it).
                            canvas || replay != null -> Column(Modifier.fillMaxSize().padding(bottom = if (docked && replay != null) dockRoom else 0.dp)) {
                                WaitLine(rr.openWaiting) { canvas = false; replay = null }
                                Box(Modifier.fillMaxWidth().weight(1f)) { LiveCanvas(rr, view, frames, selected, pickNode, replay, { replay = it }, slider = replay != null, events = events) }
                            }
                            else -> LiveTree(rr, view, ctl, folds, now, bottom = if (docked) dockRoom else 0.dp, onOpenAt = openAt)
                        }
                        if (docked) DirectorDock(rr, Modifier.align(Alignment.BottomCenter).onSizeChanged { dockPx = it.height }) { cb.onOpenChat(rr.managerChatId) }
                    }
                }
                if (sheet) DsBottomSheet(onDismiss = { sheet = false }, title = sheetTitle(rr)) {
                    MoreSheetRows(
                        rr, view, now, mode, canvas || replay != null, ctl,
                        onMode = { mode = it; sheet = false },
                        onCanvas = { canvas = it; replay = null; mode = RunMode.Live; sheet = false },
                        onFoldAll = { open -> view?.let { v -> folds.putAll(foldable(v.tree).associateWith { open }) }; sheet = false },
                        done = { sheet = false },
                    )
                }
                selected?.let { id ->
                    DsBottomSheet(onDismiss = { selected = null }) {
                        Column(Modifier.padding(horizontal = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) { StepPane(rr, id, cb) { selected = null } }
                    }
                }
                if (stopping) StopDialog({ stopping = false }) { stopping = false; cb.onStop() }
                if (recovering) RecoverDialog(rr, { recovering = false }) { n -> recovering = false; cb.onRecover(n) }
            }
        }
    }
}

/** The Director's band card a waiting item is: a permission by its id, an ask by its token (the band's focus). */
internal fun cardOf(w: WaitItem): String? = (if (w.kind == "ask") w.tokenId else w.id).ifEmpty { null }

/** The callbacks with the screen's own: Stop asks first, Recover takes a note, a handoff row replays. */
private class RunControl(val cb: RunCallbacks, val onStop: () -> Unit, val onRecover: () -> Unit, val onReplay: (Int) -> Unit, val onOpenAt: (WaitItem) -> Unit = {})

/** "Stop this factory? Its team stops; the worktree is kept." with Stop in red. */
@Composable
private fun StopDialog(onDismiss: () -> Unit, onStop: () -> Unit) {
    DsDialog(onDismiss, "Stop this factory?", description = "Its team stops; the worktree is kept", closeButton = false) {
        Row(Modifier.fillMaxWidth().padding(DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
            DsButton("Cancel", onDismiss, variant = DsButtonVariant.Ghost, small = true)
            DsButton("Stop", onStop, variant = DsButtonVariant.Danger, small = true, icon = "stop")
        }
    }
}

/** Recover, with a note for the team (optional). */
@Composable
private fun RecoverDialog(r: FactoryRun, onDismiss: () -> Unit, onRecover: (String) -> Unit) {
    var note by remember { mutableStateOf("") }
    DsDialog(onDismiss, "Recover this run?", description = "It stopped: " + (r.crash?.str("reason") ?: r.crash?.str("message") ?: r.error.ifEmpty { "something went wrong" })) {
        Column(Modifier.padding(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsTextArea(note, { note = it }, Modifier.fillMaxWidth(), placeholder = "Anything the team should know (optional)", minLines = 2)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
                DsButton("Cancel", onDismiss, variant = DsButtonVariant.Ghost, small = true)
                DsButton("Recover", { onRecover(note) }, variant = DsButtonVariant.Primary, small = true, icon = "rotate-ccw")
            }
        }
    }
}

// ─── The bar (3.4.1) ───

@Composable
private fun RunBar(r: FactoryRun, mode: RunMode, onMode: (RunMode) -> Unit, ctl: RunControl, now: Long, chatOpen: Boolean, onChat: () -> Unit, frames: FrameFolds? = null) = BoxWithConstraints {
    val room = maxWidth
    val (word, dot) = RunWords.state(r)
    val depts = remember(r.snapshot) { r.snapshot?.let { FactoryEdit.departments(it).keys }.orEmpty() }
    DsScreenBar(
        Modifier.testTag("fac-run-bar"),
        crumbs = {
            // The names first, the change request's title after them in what is left (WS-7, A1-10), the state word always whole.
            Row(Modifier.weight(1f, fill = false), verticalAlignment = Alignment.CenterVertically) {
            DsBreadcrumb(
                listOf(DsCrumb("Factories", onClick = ctl.cb.onFactories ?: ctl.cb.onBack), DsCrumb(r.factoryName.ifEmpty { "Factory" })) + listOfNotNull(FactoryWords.short(r).ifEmpty { null }?.let { DsCrumb(it, mono = true) }),
                icon = "factory",
            )
            RunWords.title(r).takeIf { it.isNotEmpty() }?.let {
                Text(it, style = DsType.Desc.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = DsDimens.S2).weight(1f, fill = false).testTag("fac-run-title"))
            }
            }
            Row(Modifier.padding(start = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap)) {
                DsStatusDot(dot)
                Text(word, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1)
            }
        },
        meta = {
            DsSegmented(listOf(RunMode.Live.label, RunMode.Detail.label), mode.ordinal, { onMode(RunMode.entries[it]) })
            if (mode == RunMode.Live) {
                // Open all / Close all (3.4.1): the canvas's department frames.
                if (frames != null && depts.isNotEmpty()) {
                    DsIconButton("max", "Open all", { frames.openAll() }, modifier = Modifier.testTag("fac-open-all"))
                    DsIconButton("min", "Close all", { frames.closeAll(depts) }, modifier = Modifier.testTag("fac-close-all"))
                }
                if (room >= DsPlanningDimens.BarFoldMost) BarFigures(r, now, of = room >= DsPlanningDimens.BarFold, handoffs = room >= DsPlanningDimens.BarFoldMore)
            } else DsBarMeta(if (room < DsPlanningDimens.BarFold) Modifier.weight(.6f, fill = false) else Modifier) {
                Text(RunWords.started(r), maxLines = 1)
                if (r.branch.isNotEmpty()) {
                    DsBarSep()
                    Text(dsFigures("Worktree ", r.branch, figure = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        },
        actions = {
            if (r.managerChatId.isNotEmpty() && mode == RunMode.Live) DsIconButton("message-square", if (chatOpen) "Hide the Director's chat" else "Show the Director's chat", onChat, on = chatOpen)
            RunButtons(r, ctl, small = true)
        },
    )
}

/** Time "1:52:10 of 8:00:00", Handoffs "34 of 200", "$18.40": the only part of the bar that ticks, and only while the clock runs. */
@Composable
private fun BarFigures(r: FactoryRun, now: Long, of: Boolean = true, handoffs: Boolean = true) {
    val f = RunWords.figures(r, now)
    val clock = rememberRunNow(f.since != null)
    val w = FactoryWords.figures(f, if (f.since != null) clock else now)
    val timeOf = if (of) w.timeOf.removePrefix("of ") else ""
    val handoffsOf = if (of) w.handoffsOf.removePrefix("of ") else ""
    DsBarMeta(Modifier.testTag("fac-run-figures")) {
        Text(dsFigures("Time ", w.time, if (timeOf.isNotEmpty()) " of " else "", timeOf, figure = DsColors.T1), maxLines = 1)
        if (handoffs) {
            DsBarSep()
            Text(dsFigures("Handoffs ", w.handoffs, if (handoffsOf.isNotEmpty()) " of " else "", handoffsOf, figure = DsColors.T1), maxLines = 1)
        }
        DsBarSep()
        Text(dsFigures("", w.cost, figure = DsColors.T1), maxLines = 1)
    }
}

/** Pause (its choice) or Resume, and Stop (asks first) while the run is live. */
@Composable
private fun RunButtons(r: FactoryRun, ctl: RunControl, small: Boolean) {
    var choosing by remember { mutableStateOf(false) }
    val live = r.active
    // A crashed run only recovers, also when it was paused before (F207): the needs line under the bar has Recover.
    if (r.canResume && (r.status == "paused" || r.waitingOn == "paused")) DsButton("Resume", ctl.cb.onResume, small = small, icon = "play")
    else if (r.status in setOf("running", "waiting")) DsButton("Pause", { if (ctl.cb.pauseOptions) choosing = true else ctl.cb.onPause() }, small = small, icon = "pause")
    if (live) DsButton("Stop", ctl.onStop, variant = DsButtonVariant.GhostDanger, small = small, icon = "stop")
    if (choosing) PauseChoiceDialog({ choosing = false }) { now, reset -> choosing = false; ctl.cb.onPauseWith(now, reset) }
}

/** The needs line under the bar: today's one action per state (Recover, Open the result, Let it carry on, Answer, Open its chat, Resume, Move to this server). */
@Composable
private fun NeedsLine(r: FactoryRun, ctl: RunControl, padded: Boolean = true, onAnswer: () -> Unit) {
    val n = LiveRun.needs(r)
    val away = r.pcsAway.firstOrNull().takeIf { r.takesAnswers }
    val mod = if (padded) Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2) else Modifier
    when {
        n != null -> DsAlertLine(
            when (n.tone) { LiveRun.Tone.Bad -> DsAlertTone.Bad; LiveRun.Tone.You -> DsAlertTone.Warn; LiveRun.Tone.Info -> DsAlertTone.Info },
            n.text, mod.testTag("fac-needs"),
            actionLabel = n.act?.let { n.label },
            onAction = {
                when (n.act) {
                    LiveRun.Act.Recover -> ctl.onRecover()
                    LiveRun.Act.CarryOn, LiveRun.Act.Resume -> ctl.cb.onResume()
                    LiveRun.Act.OpenResult, LiveRun.Act.OpenManager -> ctl.cb.onOpenChat(r.managerChatId)
                    LiveRun.Act.Answer -> onAnswer()
                    null -> Unit
                }
            },
            actionIcon = null,
        )
        away != null -> DsAlertLine(
            DsAlertTone.Warn, "${away.worker.ifEmpty { away.workerId.ifEmpty { "A PC" } }} is away" + (if (away.employees.isNotEmpty()) ": " + away.employees.joinToString(", ") else ""),
            mod.testTag("fac-needs"), actionLabel = "Move to this server", onAction = { ctl.cb.onMoveToServer(away.workerId) }, icon = "server", actionIcon = null,
        )
    }
}

// ─── The canvas, live or replayed ───

@Composable
private fun LiveCanvas(r: FactoryRun, view: mv.obitech.crundi.api.model.RunView?, frames: FrameFolds, selected: String?, onSelect: (String?) -> Unit, replay: Int?, onReplay: (Int?) -> Unit, slider: Boolean, events: List<JsonObject>) {
    val snap = r.snapshot
    val times = remember(r.history, events) { RunJournal.times(r.history, events) }
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxWidth().weight(1f).testTag("fac-live-canvas")) {
            if (snap != null) {
                val shown = remember(r, replay) { if (replay != null) replayRun(r, replay) else r }
                // The server's view gives the Out now card, the node timers and their words (A1-1); a replay has none.
                FactoryGraph(snap, shown, selected, onSelect, live = replay == null, follow = replay == null, folds = frames, times = times, serverView = view.takeIf { replay == null })
            } else DsEmpty("This run has no graph to show")
        }
        val n = r.history.size
        if (slider && n > 1) ReplayBar(replay, n, onReplay)
    }
}

/** Below the canvas: the slider over the run's history, the step it shows, and Back to live (or "Live" at its end). */
@Composable
private fun ReplayBar(at: Int?, n: Int, onReplay: (Int?) -> Unit) {
    Row(
        Modifier.fillMaxWidth().background(DsColors.Bg1).padding(horizontal = DsDimens.S3).testTag("fac-replay"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        DsSlider(at ?: n, n, { v -> onReplay(if (v >= n) null else v) }, Modifier.weight(1f), label = "Replay the run")
        Text(if (at == null) "Live" else "${at} of $n", style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2), maxLines = 1)
        if (at != null) DsButton("Back to live", { onReplay(null) }, variant = DsButtonVariant.Ghost, small = true, icon = "play")
    }
}

/** On the phone's canvas: the wait line at the top ("Waiting for you: allow `pnpm build` and 1 more"); a tap goes back to the tree. */
@Composable
private fun WaitLine(waiting: List<WaitItem>, onOpen: () -> Unit) {
    val line = FactoryWords.waitLine(waiting) ?: return
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2).testTag("fac-waitline"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsStatusDot(DsDotKind.Warn)
        Text(line, style = DsType.Desc.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// ─── The Director's chat, docked (3.4.4) ───

/**
 * The docked chat: the real Director's chat, as a pane shows one, at the chat's own text size. Its header is the
 * dock's (DirectorColumn sets LocalChatDock): ChatScreen draws it with the chat's tools (decision 14).
 */
@Composable
private fun DockedChat(chatId: String) {
    val p = LocalPane.current
    val scale = mv.obitech.crundi.ui.chats.ChatTextSize.scale(androidx.compose.ui.platform.LocalContext.current)
    androidx.compose.runtime.CompositionLocalProvider(LocalPane provides (p?.copy(fontScale = scale) ?: PaneInfo("factory-director", PaneKind.Factory, fontScale = scale))) { mv.obitech.crundi.ui.chats.ChatRoute(chatId) }
}

/**
 * The right column, 420 wide: the Director's chat with the dock's head (crown --warn, "Director", the run and its
 * mono id, the live dot and timer), the chat's tools, Full screen and Close (hides the column).
 */
@Composable
private fun DirectorColumn(r: FactoryRun, now: Long, onClose: () -> Unit, onFull: (() -> Unit)? = null, body: @Composable () -> Unit) {
    val dock = remember(r.factoryName, r.short, r.view?.short, r.status, r.view?.figures?.since, r.openWaiting.isEmpty(), onClose, onFull) {
        mv.obitech.crundi.ui.chats.ChatDock(onClose, onFull) { DirectorHead(r, now) }
    }
    Row(Modifier.fillMaxHeight()) {
        Box(Modifier.width(DsDimens.Hairline).fillMaxHeight().background(DsColors.Line))
        Column(Modifier.width(CHAT_W).fillMaxHeight().background(DsColors.Bg1).testTag("fac-dchat")) {
            androidx.compose.runtime.CompositionLocalProvider(mv.obitech.crundi.ui.chats.LocalChatDock provides dock) {
                Box(Modifier.fillMaxWidth().weight(1f)) { body() }
            }
        }
    }
}

/** The dock's head: crown --warn, "Director" (never cut), "Crundi redesign, r7" (cut first), the live dot and timer. */
@Composable
private fun androidx.compose.foundation.layout.RowScope.DirectorHead(r: FactoryRun, now: Long) {
    DsIcon("crown", size = DsDimens.IconRow, tint = DsColors.Warn)
    Text("Director", style = DsType.Label, maxLines = 1, softWrap = false)
    Text(buildAnnotatedString {
        append(r.factoryName.ifEmpty { "Factory" })
        FactoryWords.short(r).takeIf { it.isNotEmpty() }?.let { append(", "); withStyle(SpanStyle(fontFamily = DsType.Mono)) { append(it) } }
    }, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
    LiveMark(r, now)
}

/** The live dot and the run's mono timer (still unless the clock runs); a dot alone when it does not. */
@Composable
private fun LiveMark(r: FactoryRun, now: Long) {
    val (_, dot) = RunWords.state(r)
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap)) {
        // It pulses only while somebody works (view.working), as in the Factories list.
        DsStatusDot(dot, live = r.view?.figures?.since != null && r.view.working == true)
        val since = r.view?.figures?.since
        if (since != null) mv.obitech.crundi.ui.ds.DsWorkTimer(since)
    }
}

/** The phone's dock to the Director's chat: crown, "Director" over its last line, then Chat. */
@Composable
private fun DirectorDock(r: FactoryRun, modifier: Modifier = Modifier, onChat: () -> Unit) {
    val line = r.view?.tree?.firstOrNull { it.kind == "director" }?.sub.orEmpty()
        .ifEmpty { r.employees.values.firstOrNull { it.chatId == r.managerChatId }?.activity?.text.orEmpty() }
    Row(
        modifier.fillMaxWidth().padding(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S2)
            .heightIn(min = DsPlanningDimens.LcardRowMinPhone)
            .background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
            .clickable(onClick = onChat).padding(horizontal = DsDimens.S3).testTag("fac-dock"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon("crown", size = DsDimens.IconRow, tint = DsColors.Warn)
        Column(Modifier.weight(1f)) {
            Text("Director", style = DsType.Label, maxLines = 1)
            if (line.isNotEmpty()) Text(line, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DsButton("Chat", onChat, small = true, icon = "message-square")
    }
}

/**
 * The Director's chat band (Chat.kt, between the transcript and the wait line): the run's cards from its view,
 * answered here; the chat's wait line of kind factory brings its card into view ([focus]: the item's id or token).
 * The Director's own requests are left out (decision 22): this chat shows them as its own permission prompt.
 * Nothing on a server without the view, or before the run loads.
 */
@Composable
fun FactoryChatBand(runId: String, modifier: Modifier = Modifier, focus: String? = null, focusTick: Int = 0) {
    val services = LocalAppServices.current
    val api = services.api
    val caps = services.shell.state.collectAsStateWithLifecycle().value.capabilities
    if (FactoriesApi.Caps.RUN_VIEW !in caps) return
    val nav = LocalNavigator.current
    val host = LocalHost.current
    val loader = rememberLoader(runId, events = arrayOf("factoryRun"), accept = { it.id == null || it.id == runId }) { api.factories.run(runId) }
    val r = loader.load.valueOrNull ?: return
    val answers = remember(caps) { WaitAnswers(api.factories, caps) { c -> if (host.isBubble) host.openInMain("/chat/$c") else nav.chat(c) } }
    FactoryChatCards(bandItems(r.openWaiting), { w, a -> answers.answer(r, w, a); loader.refresh() }, modifier, focus, focusTick)
}

/** The band's cards, at most half the screen high (they scroll), each brought into view when the wait line points at it. */
@Composable
fun FactoryChatCards(waiting: List<WaitItem>, onAnswer: suspend (WaitItem, WaitAnswer) -> Unit, modifier: Modifier = Modifier, focus: String? = null, focusTick: Int = 0) {
    if (waiting.isEmpty()) return
    val tall = LocalConfiguration.current.screenHeightDp.dp
    Column(
        modifier.fillMaxWidth().heightIn(max = tall * 0.5f).verticalScroll(rememberScrollState())
            .padding(horizontal = DsDimens.S2, vertical = DsDimens.S1).testTag("fac-band"),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        for (w in waiting.distinctBy { it.key }) key(w.key) {
            val bring = remember { BringIntoViewRequester() }
            val mine = focus != null && (focus == w.id || focus == w.tokenId)
            LaunchedEffect(mine, focus, focusTick) { if (mine) runCatching { bring.bringIntoView() } }
            Box(Modifier.bringIntoViewRequester(bring)) { FactoryWaitCards(listOf(w), onAnswer) }
        }
    }
}

// ─── The phone's Live (3.4.5) ───

/** The phone's panel header: crown, the factory, its mono short id, the change request (--t2, cut first), the live mark, "…" and Close. */
@Composable
private fun PhoneHeader(r: FactoryRun, now: Long, onMore: () -> Unit, onClose: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().height(DsPlanningDimens.BarH).padding(start = DsDimens.S3, end = DsDimens.S1).testTag("fac-run-head"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon("crown", size = DsDimens.Icon, tint = DsColors.Warn)
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(r.factoryName.ifEmpty { "Factory" }, style = DsType.PhTitlePhone, maxLines = 1, overflow = TextOverflow.Ellipsis, softWrap = false, modifier = Modifier.weight(1f, fill = false).semantics { heading() })
            FactoryWords.short(r).takeIf { it.isNotEmpty() }?.let { Text(it, style = DsType.PhTitlePhone.merge(DsType.Figures).copy(fontFamily = DsType.Mono), maxLines = 1, softWrap = false) }
            RunWords.title(r).takeIf { it.isNotEmpty() }?.let {
                Text(it, style = DsType.Desc.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false).testTag("fac-run-title"))
            }
            LiveMark(r, now)
        }
        DsIconButton("more", "More", onMore)
        DsIconButton("x", "Close", onClose)
    }
}

/** The phone's Live: the pause line, Waiting for you (a row opens the Director's chat at its card), the needs line, the tree; room at the foot for the dock. */
@Composable
private fun LiveTree(r: FactoryRun, view: mv.obitech.crundi.api.model.RunView, ctl: RunControl, folds: MutableMap<String, Boolean>, now: Long, bottom: androidx.compose.ui.unit.Dp, onOpenAt: (WaitItem?) -> Unit) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S3).padding(bottom = DsDimens.S3 + bottom),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        var err by remember { mutableStateOf<String?>(null) }
        // Paused, the line and its Resume come first (unless the needs line below already says it).
        if (r.paused != null && r.canResume && (r.openWaiting.isNotEmpty() || LiveRun.needs(r)?.act != LiveRun.Act.Resume)) DsAlertLine(DsAlertTone.Info, RunWords.pausedText(r.paused), icon = "pause", actionLabel = "Resume", onAction = ctl.cb.onResume, actionIcon = "play")
        WaitingForYouCard(r.openWaiting, ctl.cb.onAnswerWait, onOpenChat = { w -> onOpenAt(w) }, onError = { err = it })
        err?.let { DsAlertLine(DsAlertTone.Bad, it, actionLabel = "Dismiss", onAction = { err = null }, actionIcon = null) }
        if (r.openWaiting.isEmpty()) NeedsLine(r, ctl, padded = false) { onOpenAt(null) }
        // No "Departments and branches" head on the phone (F46): the tree is the panel's body.
        RunTree(view.tree, folds, onFold = { m -> folds.putAll(m) }, onPick = { row ->
            val c = row.target?.chatId.orEmpty()
            if (c.isNotEmpty()) ctl.cb.onOpenChat(c)
        }, head = false)
        LiveExtras(r, ctl, now)
    }
}

/** What stays from today's panel at the tree's foot: the Wait steps, the review findings. */
@Composable
private fun ColumnScope.LiveExtras(r: FactoryRun, ctl: RunControl, now: Long) {
    for (t in r.openWaits) WaitCard(t, ctl.cb, now)
    if (r.findings.isNotEmpty()) Findings(r)
}

/** The "…" sheet's title: the factory and the run's short id ("Crundi redesign, r7"). */
private fun sheetTitle(r: FactoryRun) = r.factoryName.ifEmpty { "Factory" } + (FactoryWords.short(r).takeIf { it.isNotEmpty() }?.let { ", $it" } ?: "")

/**
 * O5's rows in the phone's "…" sheet, as the web's (crundi-factory-bench.js phoneSheet): the figures, Live and Run
 * detail (ticked), in Live Tree and Canvas (ticked) with Open all / Close all for the tree, Pause or Resume (Let it
 * carry on at a limit, Recover alone on a crashed run), Stop last in red (asks).
 */
@Composable
private fun ColumnScope.MoreSheetRows(
    r: FactoryRun, view: mv.obitech.crundi.api.model.RunView?, now: Long, mode: RunMode, canvas: Boolean, ctl: RunControl,
    onMode: (RunMode) -> Unit, onCanvas: (Boolean) -> Unit, onFoldAll: (Boolean) -> Unit, done: () -> Unit,
) {
    var choosing by remember { mutableStateOf(false) }
    DsSheetInfo(FactoryWords.infoLine(RunWords.figures(r, now), now))
    // The check at the chosen row's end (the web's ds-sheet__value), so every row's icon lines up (F197).
    DsSheetRow("list", "Live", { onMode(RunMode.Live) }, ticked = mode == RunMode.Live, tickAtEnd = true)
    DsSheetRow("history", "Run detail", { onMode(RunMode.Detail) }, ticked = mode == RunMode.Detail, tickAtEnd = true)
    if (mode == RunMode.Live && view != null) {
        DsSheetRow("list", "Tree", { onCanvas(false) }, ticked = !canvas, tickAtEnd = true)
        DsSheetRow("network", "Canvas", { onCanvas(true) }, ticked = canvas, tickAtEnd = true)
        if (!canvas) {
            DsSheetRow("max", "Open all", { onFoldAll(true) })
            DsSheetRow("min", "Close all", { onFoldAll(false) })
        }
    }
    BenchWords.pauseAct(r)?.let { (t, ic) ->
        DsSheetRow(ic, t, {
            when {
                t == "Recover" -> { done(); ctl.onRecover() }
                t != "Pause" -> { done(); ctl.cb.onResume() }
                ctl.cb.pauseOptions -> choosing = true
                else -> { done(); ctl.cb.onPause() }
            }
        })
    }
    if (r.active) DsSheetRow("stop", "Stop", { done(); ctl.onStop() }, danger = true)
    if (choosing) PauseChoiceDialog({ choosing = false }) { n, reset -> choosing = false; done(); ctl.cb.onPauseWith(n, reset) }
}

/** The "…" sheet as a picture draws it (no window). */
@Composable
internal fun RunMoreSheetPreview(r: FactoryRun, now: Long, canvas: Boolean = false, mode: RunMode = RunMode.Live) {
    DsSheetSurface(title = sheetTitle(r)) { MoreSheetRows(r, r.view, now, mode, canvas, RunControl(RunCallbacks(), {}, {}, {}), {}, {}, {}, {}) }
}

// ─── Detail (3.5, the web's Detail.jsx) ───

@Composable
private fun DetailBody(r: FactoryRun, view: mv.obitech.crundi.api.model.RunView?, ctl: RunControl, now: Long, columns: Int, events: List<JsonObject>) {
    var filter by rememberSaveable { mutableStateOf(RunWords.Filter.All) }
    // The folding sections: rounds, limits, cost, merge (findings fold on their own); open until folded.
    val folds = remember { mutableStateMapOf<String, Boolean>() }
    fun open(id: String) = folds[id] ?: true
    fun toggle(id: String) { folds[id] = !open(id) }
    val rows = remember(r.history, r.snapshot, r.employees, events) { RunWords.rows(r, events) }
    val phone = columns == 1
    val handoffs: @Composable ColumnScope.() -> Unit = { HandoffsPanel(rows, filter, { filter = it }, ctl.onReplay, phone) }
    val history: @Composable ColumnScope.() -> Unit = { DeptHistory(r, view, events, open("rounds")) { toggle("rounds") } }
    val needs: @Composable ColumnScope.() -> Unit = { DetailNeeds(r, ctl, now) }
    val rest: @Composable ColumnScope.() -> Unit = {
        LimitsSection(r, ctl.cb, now, open("limits")) { toggle("limits") }
        CostSection(r, open("cost")) { toggle("cost") }
        if (r.findings.isNotEmpty()) DetailPanel { Findings(r) }
        MergeSection(r, ctl.cb, rows, open("merge")) { toggle("merge") }
        r.cr?.let { DetailPanel { CrCard(it) } }
    }
    val col = Modifier.verticalScroll(rememberScrollState()).padding(DsDimens.S3)
    val gap = Arrangement.spacedBy(DsDimens.S4)
    when (columns) {
        // The phone: the three figures, what needs the person, the department history, the handoffs, then the rest.
        1 -> Column(Modifier.fillMaxSize().then(col).testTag("fac-detail"), verticalArrangement = gap) {
            DetailTiles(r, now)
            needs()
            history()
            handoffs()
            rest()
        }
        2 -> Row(Modifier.fillMaxSize().testTag("fac-detail")) {
            Column(Modifier.weight(1f).fillMaxHeight().then(col), verticalArrangement = gap) { handoffs() }
            Column(Modifier.weight(1f).fillMaxHeight().then(col), verticalArrangement = gap) { needs(); history(); rest() }
        }
        else -> Row(Modifier.fillMaxSize().testTag("fac-detail")) {
            Column(Modifier.weight(1f).fillMaxHeight().then(col), verticalArrangement = gap) { handoffs() }
            Column(Modifier.weight(1f).fillMaxHeight().then(col), verticalArrangement = gap) { history() }
            Column(Modifier.width(DETAIL_SIDE).fillMaxHeight().then(col), verticalArrangement = gap) { needs(); rest() }
        }
    }
}

/** The phone's Time, Handoffs and Cost, each "of" on a line of its own (ds-stat--stack); the clock runs only while the run's does. */
@Composable
private fun DetailTiles(r: FactoryRun, now: Long) {
    val f = RunWords.figures(r, now)
    val clock = rememberRunNow(f.since != null)
    val w = FactoryWords.figures(f, if (f.since != null) clock else now)
    DsStatTiles(
        listOf(DsStat("Time", w.time, w.timeOf.ifEmpty { null }), DsStat("Handoffs", w.handoffs, w.handoffsOf.ifEmpty { null }), DsStat("Cost", w.cost)),
        Modifier.testTag("fac-tiles"), stack = true,
    )
}

/** A framed panel of Detail: --bg1, 1 px --line, radius 12. */
@Composable
private fun DetailPanel(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().background(DsColors.Bg1, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard).padding(DsDimens.S3),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S2), content = content,
    )
}

/** A tone's colour: ok, warn, bad, accent; none for the rest. */
private fun toneColor(tone: String) = when (tone) { "ok" -> DsColors.Ok; "warn" -> DsColors.Warn; "bad" -> DsColors.Bad; "accent" -> DsColors.Accent; else -> null }

/** Handoffs: All | Sent | Back | Needs you (on the phone one ghost button that steps through them), newest first; a row replays the canvas to there. */
@Composable
private fun HandoffsPanel(rows: List<RunWords.HRow>, filter: RunWords.Filter, onFilter: (RunWords.Filter) -> Unit, onReplay: (Int) -> Unit, phone: Boolean) {
    val shown = remember(rows, filter) { rows.asReversed().filter { RunWords.matches(it, filter) } }
    DetailPanel(Modifier.testTag("fac-handoffs")) {
        DsSectionHead("Handoffs", count = rows.size.toString(), end = {
            if (phone) DsButton(filter.label, { onFilter(RunWords.Filter.entries[(filter.ordinal + 1) % RunWords.Filter.entries.size]) }, variant = DsButtonVariant.Ghost, small = true)
            else DsSegmented(RunWords.Filter.entries.map { it.label }, filter.ordinal, { onFilter(RunWords.Filter.entries[it]) })
        })
        if (shown.isEmpty()) Text(if (filter == RunWords.Filter.All) "Nothing has happened yet" else "None of these yet", style = DsType.Desc)
        shown.forEachIndexed { i, t -> key(t.key) { HandoffRow(t, newest = i == 0 && filter == RunWords.Filter.All) { onReplay(t.replay) } } }
    }
}

/** One handoff: the mono time (the newest in --t1), the kind's icon in its tone, "Web lead to Director back" (the kind in its tone), the detail under it. */
@Composable
private fun HandoffRow(t: RunWords.HRow, newest: Boolean, onClick: () -> Unit) {
    val tone = toneColor(t.tone.ifEmpty { RunWords.toneOf(t.k) })
    val main = if (t.who.isEmpty()) AnnotatedString(t.main) else buildAnnotatedString {
        t.who.forEachIndexed { j, w ->
            if (j > 0) withStyle(SpanStyle(color = DsColors.T2)) { append(" to ") }
            withStyle(SpanStyle(fontWeight = FontWeight.Medium)) { append(w) }
        }
        append(" ")
        withStyle(SpanStyle(color = toneColor(t.tone) ?: DsColors.T2)) { append(t.kind) }
    }
    val sub = if (t.who.isNotEmpty() && t.what.isNotEmpty()) listOf(t.what, t.sub).filter { it.isNotEmpty() }.joinToString(": ") else t.sub
    Row(
        Modifier.fillMaxWidth().clickable(onClickLabel = "Show the run at this point", onClick = onClick).padding(vertical = DsDimens.S1).testTag("fac-handoff"),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Text(RunWords.hm(t.at), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = if (newest) DsColors.T1 else DsColors.T3), maxLines = 1, modifier = Modifier.width(DsRunDimens.HrowTimeW))
        DsIcon(RunWords.iconOf(t.k), size = DsRunDimens.HrowIcon, tint = tone ?: DsColors.T2, modifier = Modifier.padding(top = DsDimens.S05))
        Column(Modifier.weight(1f)) {
            Text(main, style = DsType.Label.copy(fontWeight = FontWeight.Normal, color = DsColors.T1))
            if (sub.isNotEmpty()) Text(sub, style = DsType.Desc, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/**
 * Department history: the select ("The Director's branches", then each department), its line, Branches out, To
 * read and Cost, the lanes on a time axis ("now" at the right while the run is live), then its rounds, newest first.
 */
@Composable
private fun DeptHistory(r: FactoryRun, view: mv.obitech.crundi.api.model.RunView?, events: List<JsonObject>, roundsOpen: Boolean, onRounds: () -> Unit) {
    val options = remember(r.snapshot, view?.departments) { RunWords.deptOptions(r) }
    val (rounds, turns) = remember(r.history, r.snapshot, events) { RunWords.roundsOf(r, events) }
    var pick by rememberSaveable { mutableStateOf("") }
    var menu by remember { mutableStateOf(false) }
    val m = pick.takeIf { p -> options.any { it.first == p } } ?: (options.firstOrNull { o -> rounds.any { it.home == o.first } } ?: options.firstOrNull())?.first.orEmpty()
    DetailPanel(Modifier.testTag("fac-depts")) {
        // The select beside the title, or on the phone on its own line under it: at 360 the two do not fit on one (as the web's).
        val phone = dsPhoneNow()
        val select: @Composable () -> Unit = {
            Box {
                DsSelectField(options.firstOrNull { it.first == m }?.second.orEmpty(), { menu = true }, if (phone) Modifier.fillMaxWidth() else Modifier.widthIn(max = DsRunDimens.DeptSelectMax), small = !phone, open = menu)
                DsMenu(menu, { menu = false }, alignEnd = !phone) {
                    for ((id, name) in options) DsMenuItem(name, { pick = id; menu = false }, selected = id == m)
                }
            }
        }
        DsSectionHead("Department history", end = { if (options.isNotEmpty() && !phone) select() })
        if (options.isNotEmpty() && phone) select()
        if (options.isEmpty()) { Text("This factory has no departments or branches", style = DsType.Desc); return@DetailPanel }
        val mine = rounds.filter { it.home == m }
        val node = r.snapshot?.nodes?.firstOrNull { it.id == m }
        Text(RunWords.deptLine(r, m, mine), style = DsType.Desc)
        val branches = FactoryEdit.branchesOf(node).map { it.id to it.name.ifEmpty { "Branch" } }.ifEmpty { mine.map { it.branch to it.name }.distinct() }
        DsStatTiles(
            listOf(
                DsStat("Branches out", mine.count { it.out }.toString(), "of ${branches.size}"),
                DsStat("To read", mine.count { !it.out && it.unread }.toString()),
                DsStat("Cost", FactoryWords.money(RunWords.deptCost(r, m))),
            ),
            large = true, bare = true,
        )
        DeptLanes(r, view, m, node, branches, mine, turns.filter { it.home == m }, events)
        DsSectionHead("Rounds", count = mine.size.toString(), folded = !roundsOpen, onToggle = onRounds)
        if (roundsOpen) {
            if (mine.isEmpty()) Text("No round has gone out yet", style = DsType.Desc)
            for (x in mine.asReversed()) {
                val words = (if (x.stopped) "Was out when the run ended" else if (x.failed) "Escalated" else if (!x.out) (if (x.unread) "Back, unread" else "Back, read") else "Out now") + (if (x.message.isNotEmpty()) ": " + x.message else "")
                val time = if (x.from != null) RunWords.hm(x.from) + (if (x.to != null) " " + RunWords.dur(x.to - x.from) else "") else "#${x.fromSeq}" + (x.toSeq?.let { "–#$it" } ?: "")
                DsListRow(
                    "${x.name}, round ${x.round}", sub = words, quiet = true, wrap = true,
                    lead = { DsStatusDot(when { x.out -> if (r.takesAnswers) DsDotKind.Ok else DsDotKind.Parked; x.failed -> DsDotKind.Bad; x.unread -> DsDotKind.Unread; else -> DsDotKind.Parked }) },
                    rt = listOf(dsFigures("", time)),
                )
            }
        }
    }
}

/** The lanes: the manager's turns, then each branch with its rounds as bars, from the first time to the run's last change. */
@Composable
private fun DeptLanes(
    r: FactoryRun, view: mv.obitech.crundi.api.model.RunView?, m: String, node: mv.obitech.crundi.api.model.FactoryNode?, branches: List<Pair<String, String>>,
    mine: List<RunWords.Round>, turns: List<RunWords.Turn>, events: List<JsonObject>,
) {
    // Times from the journal; an older server (or a journal not read yet) draws the same lanes over the history's lines.
    val timed = events.isNotEmpty() && (mine.any { it.from != null } || turns.any { it.at != null })
    val live = r.status in setOf("running", "waiting")
    // "now": the run's last change, so a still run draws the same each time.
    val now = if (timed) r.updatedAtMs.takeIf { it > 0 } ?: events.lastOrNull()?.let { RunJournal.at(it) } ?: r.createdAtMs else (r.history.maxOfOrNull { it.seq } ?: 0) + 1L
    fun t(at: Long?, seq: Int?): Long? = if (timed) at else seq?.toLong()
    val waits = view?.out.orEmpty().filter { it.tone == "warn" }.map { it.home + "|" + it.branch }.toSet()
    val times = mine.flatMap { listOfNotNull(t(it.from, it.fromSeq), t(it.to, it.toSeq) ?: now) } + turns.mapNotNull { t(it.at, it.seq) }
    val t0 = times.minOrNull() ?: (now - if (timed) 3_600_000L else 1L)
    val t1 = maxOf(now, times.maxOrNull() ?: now, t0 + if (timed) 60_000L else 1L)
    val lanes = listOf(DsLane(if (node != null && !FactoryEdit.isDirectorNode(node)) FactoryEdit.nodeName(r.snapshot!!, node) else "Director", turns = turns.mapNotNull { t(it.at, it.seq) })) +
        branches.map { (id, name) ->
            DsLane(name, mine.filter { it.branch == id }.mapNotNull { x ->
                val a = t(x.from, x.fromSeq) ?: return@mapNotNull null
                val tone = when { x.failed -> "bad"; !x.out || !live -> "done"; "$m|$id" in waits -> "wait"; else -> "live" }
                DsLaneBar(a, t(x.to, x.toSeq) ?: now, tone, "r${x.round}", unread = x.unread && !x.failed)
            })
        }
    DsLanes(lanes, t0, t1, tick = if (timed) { ms -> RunWords.hm(ms) } else { s -> "#$s" }, nowWord = if (live) "now" else null)
}

/** What needs the person, in Detail: a crash (Recover with a note), a limit, a PC away, Wait steps, questions on an older server. */
@Composable
private fun ColumnScope.DetailNeeds(r: FactoryRun, ctl: RunControl, now: Long) {
    if (r.status == "crashed") DsAlertLine(DsAlertTone.Bad, "It stopped: " + (r.crash?.str("reason") ?: r.crash?.str("message") ?: r.error.ifEmpty { "something went wrong" }), actionLabel = "Recover", onAction = ctl.onRecover, actionIcon = "rotate-ccw")
    r.capHit?.takeIf { r.takesAnswers }?.let { c -> DsAlertLine(DsAlertTone.Warn, "It reached its limit (${c.str("reason") ?: c.str("kind") ?: "time or handoffs"})" + if (ctl.cb.runLimits && r.caps != null) ". Or raise it under Run limits." else "", actionLabel = "Let it carry on", onAction = ctl.cb.onResume, actionIcon = "play") }
    if (r.takesAnswers) for (a in r.pcsAway) DsAlertLine(DsAlertTone.Warn, "${a.worker.ifEmpty { a.workerId.ifEmpty { "A PC" } }} is offline" + (if (a.employees.isNotEmpty()) ": " + a.employees.joinToString(", ") else ""), actionLabel = "Move to this server", onAction = { ctl.cb.onMoveToServer(a.workerId) }, icon = "server", actionIcon = null)
    if (r.view == null) for (a in r.openAsks) AskCard(a, ctl.cb)
    // The questions and requests out now, each opening the Director's chat at its card; the rest has its own line here.
    r.openWaiting.filter { it.kind in setOf("permission", "ask", "secret") }.takeIf { it.isNotEmpty() }?.let { w ->
        var err by remember { mutableStateOf<String?>(null) }
        WaitingForYouCard(w, ctl.cb.onAnswerWait, onOpenChat = { ctl.onOpenAt(it) }, onError = { err = it })
        err?.let { DsAlertLine(DsAlertTone.Bad, it, actionLabel = "Dismiss", onAction = { err = null }, actionIcon = null) }
    }
    if (r.view == null && r.takesAnswers) for (p in r.permissions.filter { !it.sent }) DsAlertLine(DsAlertTone.Warn, "${p.employee.ifEmpty { "Someone" }} asks to use ${p.toolName}. It went to ${LiveRun.deciderOf(r, p.employee)}.", icon = "shield")
    for (t in r.openWaits) WaitCard(t, ctl.cb, now)
}

/**
 * Run limits: Time (its clock "1:52:10 of 8:00:00"), Handoffs, then each loop ("Builder to Reviewer", in pieces up
 * to 12 rounds); Change opens the editor in place (Done closes it); the permission modes, shown at all times and
 * live only while the run is.
 */
@Composable
private fun LimitsSection(r: FactoryRun, cb: RunCallbacks, now: Long, open: Boolean, onToggle: () -> Unit) {
    val caps = r.caps
    var change by remember { mutableStateOf(false) }
    val canChange = cb.runLimits && r.active && caps != null
    DetailPanel(Modifier.testTag("fac-limits")) {
        DsSectionHead("Run limits", folded = !open, onToggle = onToggle, end = { if (canChange) DsButton(if (change) "Done" else "Change", { change = !change }, variant = DsButtonVariant.Ghost, small = true) })
        if (!open) return@DetailPanel
        val f = RunWords.figures(r, now)
        if (f.maxMinutes > 0) TimeLimit(f, now)
        if (caps != null) LimitRow("Handoffs", "${caps.handoffs} of ${caps.maxHandoffs}") { DsMeterLine(Modifier.fillMaxWidth(), value = frac(caps.handoffs, caps.maxHandoffs), label = "${caps.handoffs} of ${caps.maxHandoffs} handoffs") }
        for (l in r.loops) LimitRow("${l.from} to ${l.to}", if (l.maxRounds > 0) "${l.used} of ${l.maxRounds}" else "${l.used}, no limit") {
            if (l.maxRounds in 1..12) DsMeterLine(Modifier.fillMaxWidth(), segments = l.maxRounds, done = l.used.coerceAtMost(l.maxRounds), current = l.used.takeIf { it < l.maxRounds }, tone = if (l.usedUp) DsColors.Warn else null, label = "${l.used} of ${l.maxRounds} rounds")
            else DsMeterLine(Modifier.fillMaxWidth(), value = frac(l.used, l.maxRounds), label = if (l.maxRounds > 0) "${l.used} of ${l.maxRounds} rounds" else "${l.used} rounds, no limit")
        }
        // The usage limit (the web's "Usage … pause at 85%"): where the run pauses in the 5-hour window.
        r.limits?.let { l -> LimitRow("Usage", "pause at ${l.pauseAt5h}%") { DsMeterLine(Modifier.fillMaxWidth(), value = 0f, mark = l.pauseAt5h / 100f, label = "Pauses at ${l.pauseAt5h}% of the 5-hour window") } }
        if (r.loops.isEmpty() && caps == null && f.maxMinutes <= 0 && r.limits == null) Text("This server does not report the run's limits", style = DsType.Desc)
        if (change && canChange) RunLimitsCard(r, cb, startOpen = true, onApplied = { change = false })
        PermissionModes(r, cb, enabled = r.active)
    }
}

/** The Time row: the run's clock (still unless it runs) of its limit, in the one time figure the run screen uses. */
@Composable
private fun TimeLimit(f: mv.obitech.crundi.api.model.RunFigures, now: Long) {
    val clock = rememberRunNow(f.since != null)
    val at = if (f.since != null) clock else now
    val w = FactoryWords.figures(f, at)
    val max = f.maxMinutes * 60_000L
    LimitRow("Time", w.time + " " + w.timeOf) {
        DsMeterLine(Modifier.fillMaxWidth(), value = if (max > 0) (f.elapsedAt(at).toFloat() / max).coerceIn(0f, 1f) else 0f, label = "Time ${w.time} ${w.timeOf}")
    }
}

private fun frac(a: Int, b: Int) = if (b <= 0) 0f else (a.toFloat() / b).coerceIn(0f, 1f)

@Composable
private fun LimitRow(name: String, figure: String, line: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = DsDimens.HCtl), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Text(name, style = DsType.Desc.copy(color = DsColors.T1), modifier = Modifier.width(DsRunDimens.LimitNameW))
        Box(Modifier.weight(1f)) { line() }
        Text(figure, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2), maxLines = 1, modifier = Modifier.widthIn(min = DsRunDimens.LimitFigMin, max = DsRunDimens.LimitFigMax))
    }
}

/** The modes' tiles and words (3.5), the same as the web's. */
internal object RunModes {
    val director = listOf(DsOption("normal", "Ask me", "It asks before it acts"), DsOption("bypass", "I trust the Director", "It acts without asking"))
    val team = listOf(DsOption("ask", "Ask the Director", "Requests go up to it"), DsOption("bypass", "Bypass too", "The team acts without asking"))
}

/** The run's permission modes as option tiles: the Director's own actions, and the team's; [enabled] while the run is live. */
@Composable
private fun PermissionModes(r: FactoryRun, cb: RunCallbacks, enabled: Boolean = true) {
    Text("The Director's own actions", style = DsType.Meta, modifier = Modifier.padding(top = DsDimens.S2))
    DsOptionTiles(RunModes.director, if (r.managerMode == "bypass") "bypass" else "normal", cb.onManagerMode, Modifier.fillMaxWidth().testTag("fac-mode-director"), enabled = enabled)
    Text("The team's actions", style = DsType.Meta)
    DsOptionTiles(RunModes.team, if (r.teamMode == "bypass") "bypass" else "ask", cb.onTeamMode, Modifier.fillMaxWidth().testTag("fac-mode-team"), enabled = enabled)
}

/** Cost and usage: the cost so far, its turns, chats and time at work, then a row each for the Director and each department. */
@Composable
private fun CostSection(r: FactoryRun, open: Boolean, onToggle: () -> Unit) {
    val u = r.usage
    val rows = remember(r.usage, r.snapshot) { RunWords.costRows(r) }
    DetailPanel(Modifier.testTag("fac-cost")) {
        DsSectionHead("Cost and usage", folded = !open, onToggle = onToggle)
        if (!open) return@DetailPanel
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(FactoryWords.money(u.costUsd), style = DsType.Label.merge(DsType.Figures).copy(fontFamily = DsType.Mono, fontSize = DsRunDimens.CostBig, lineHeight = DsRunDimens.CostBig * 1.2f))
            Text("so far, ${u.turns} turns in ${u.chats} chats" + (if (u.activeMs > 0) ", ${dsWorkTime(u.activeMs)} at work" else ""), style = DsType.Meta, modifier = Modifier.padding(bottom = DsDimens.S1))
        }
        for (c in rows) LimitRow(c.name, FactoryWords.money(c.cost)) { DsMeterLine(Modifier.fillMaxWidth(), value = c.share, label = "${c.name} ${FactoryWords.money(c.cost)}") }
    }
}

/**
 * The merge result: while it waits on the person, the finish decision; each merge on the way (a branch's work into
 * its manager's folder); the run branch into its parent and how it ended; Undo and Open the diff; the worktree branch.
 */
@Composable
private fun MergeSection(r: FactoryRun, cb: RunCallbacks, rows: List<RunWords.HRow>, open: Boolean, onToggle: () -> Unit) {
    val merges = remember(rows) { rows.filter { RunWords.isMerge(it) } }
    val deciding = r.awaitingFinish || r.status == "finishing"
    val ended = r.outcome?.takeIf { it.how.isNotEmpty() }
    val canUndo = ended != null && ended.how in setOf("merged", "auto")
    val canDiff = RunWords.canDiff(r)
    var undoing by remember { mutableStateOf(false) }
    DetailPanel(Modifier.testTag("fac-merge")) {
        DsSectionHead("Merge result", count = merges.size.takeIf { it > 0 }?.toString(), folded = !open, onToggle = onToggle)
        if (!open) return@DetailPanel
        if (deciding) FinishCard(r, cb)
        for (t in merges.asReversed()) key(t.key) {
            DsListRow(t.main, sub = t.sub.ifEmpty { null }, quiet = true, wrap = true, lead = { DsStatusDot(if (t.k == "escalate") DsDotKind.Bad else DsDotKind.Ok) }, rt = listOfNotNull(RunWords.hm(t.at).ifEmpty { null }?.let { dsFigures("", it) }))
        }
        if (!deciding) DsListRow(
            "Run branch into ${r.parentBranch.ifEmpty { "its branch" }}", sub = RunWords.endWords(r), quiet = true, wrap = true,
            lead = { DsStatusDot(if (ended != null && ended.how != "discarded") DsDotKind.Ok else DsDotKind.Parked) },
        )
        if (!deciding && ended != null && ended.summary.isNotBlank()) DsMarkdown(ended.summary)
        if (!deciding && (canUndo || canDiff)) Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (canUndo) DsButton("Undo", { undoing = true }, small = true, icon = "rotate-ccw")
            if (canDiff) DsButton("Open the diff", cb.onDiff, variant = DsButtonVariant.Ghost, small = true, icon = "branch")
        }
        if (r.branch.isNotEmpty()) Text(dsFigures("Worktree branch ", r.branch, figure = DsColors.T2), style = DsType.Meta)
    }
    if (undoing) DsDialog({ undoing = false }, "Undo the merge?", description = "${r.parentBranch.ifEmpty { "The branch" }} goes back where it was; the work stays on ${r.branch}", closeButton = false) {
        Row(Modifier.fillMaxWidth().padding(DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
            DsButton("Cancel", { undoing = false }, variant = DsButtonVariant.Ghost, small = true)
            DsButton("Undo", { undoing = false; cb.onFinish("undo", null) }, variant = DsButtonVariant.Primary, small = true, icon = "rotate-ccw")
        }
    }
}

// ─── Run limits, Pause: kept for the workbench pane too ───

/** This run's own loop limits and caps can be changed only when the server lists it; an older one hides the card. */
internal object RunLimits {
    const val CAPABILITY = "factory-run-limits"
    fun supported(capabilities: Set<String>): Boolean = CAPABILITY in capabilities

    /** What [edges], [maxMinutes] and [maxHandoffs] change against [r]: only the values that differ. */
    fun changes(r: FactoryRun, edges: Map<String, Int>, maxMinutes: Int, maxHandoffs: Int): Triple<Map<String, Int>, Int?, Int?> {
        val e = r.loops.mapNotNull { l -> edges[l.edgeId]?.takeIf { it != l.maxRounds }?.let { l.edgeId to it } }.toMap()
        val caps = r.caps ?: return Triple(e, null, null)
        return Triple(e, maxMinutes.takeIf { it != caps.maxMinutes }, maxHandoffs.takeIf { it != caps.maxHandoffs })
    }

    fun summary(r: FactoryRun): String {
        val c = r.caps ?: return ""
        val full = r.loops.count { it.usedUp }
        return "${c.usedMinutes} of ${c.maxMinutes} min · ${c.handoffs} of ${c.maxHandoffs} handoffs" +
            if (r.loops.isEmpty()) "" else " · ${r.loops.size} loop${if (r.loops.size == 1) "" else "s"}" + if (full > 0) ", $full used up" else ""
    }
}

/**
 * This run's loop limits and caps, as the web's Run limits editor: each loop with what it used, the time and
 * handoff limits; for this run only. Folded to its summary until opened ([startOpen] in Detail's Change).
 */
@Composable
internal fun RunLimitsCard(r: FactoryRun, cb: RunCallbacks, startOpen: Boolean = false, onApplied: () -> Unit = {}) {
    val caps = r.caps ?: return
    var open by remember { mutableStateOf(startOpen) }
    val key = r.loops.joinToString { "${it.edgeId}:${it.maxRounds}" } + "|${caps.maxMinutes}|${caps.maxHandoffs}"
    var edges by remember(key) { mutableStateOf(r.loops.associate { it.edgeId to it.maxRounds.toString() }) }
    var minutes by remember(key) { mutableStateOf(caps.maxMinutes.toString()) }
    var handoffs by remember(key) { mutableStateOf(caps.maxHandoffs.toString()) }
    val digits = { v: String -> v.filter { it.isDigit() }.take(5) }
    val num = KeyboardOptions(keyboardType = KeyboardType.Number)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        if (!startOpen) DsListRow("Run limits", sub = RunLimits.summary(r), lead = { DsIcon("sliders", size = DsDimens.IconRow, tint = DsColors.T3) }, onClick = { open = !open },
            trailing = { DsIcon(if (open) "chevron-up" else "chevron-down", size = DsDimens.IconRow, tint = DsColors.T3) })
        if (open) {
            for (l in r.loops) {
                Text("${l.from} → ${l.to}: ${l.used} used" + (if (l.usedUp) " (used up)" else "") + " · rounds, 0: no limit", style = DsType.Desc)
                DsSmallField(edges[l.edgeId].orEmpty(), { v -> edges = edges + (l.edgeId to digits(v)) }, Modifier.width(DsRunDimens.LimitFieldW), mono = true, keyboard = num)
            }
            Text("Time limit, minutes (${caps.usedMinutes} used)", style = DsType.Desc)
            DsSmallField(minutes, { minutes = digits(it) }, Modifier.width(DsRunDimens.LimitFieldW), mono = true, keyboard = num)
            Text("Handoff limit (${caps.handoffs} made)", style = DsType.Desc)
            DsSmallField(handoffs, { handoffs = digits(it) }, Modifier.width(DsRunDimens.LimitFieldW), mono = true, keyboard = num)
            Text("For this run only; the factory keeps its own. The Director is told, and a run stopped at a limit carries on once the new one leaves room.", style = DsType.Meta)
            DsButton("Apply to this run", {
                val (e, m, h) = RunLimits.changes(r, edges.mapValues { it.value.toIntOrNull() ?: 0 }, minutes.toIntOrNull() ?: 0, handoffs.toIntOrNull() ?: 0)
                if (e.isNotEmpty() || m != null || h != null) cb.onRunLimits(e, m, h)
                if (!startOpen) open = false
                onApplied()
            }, variant = DsButtonVariant.Primary, small = true)
        }
    }
}

/** Pause's choices are offered only when the server lists them; an older one does a plain pause. */
internal object PauseOptions {
    const val CAPABILITY = "factory-pause-options"
    fun supported(capabilities: Set<String>): Boolean = CAPABILITY in capabilities
}

/**
 * Pause, with its choices, as the web's: let the steps in progress finish their turn, or stop them now (they
 * carry on at Resume); and optionally carry on by itself when the usage window resets.
 */
@Composable
internal fun PauseChoiceDialog(onDismiss: () -> Unit, onPick: (now: Boolean, resumeOnReset: Boolean) -> Unit) {
    var reset by remember { mutableStateOf(false) }
    DsDialog(onDismiss, "Pause this factory?", description = "Nobody new starts a step. Steps in progress can finish their turn, or stop now and carry on at Resume.") {
        Column(Modifier.padding(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) { PauseChoiceBody(reset, { reset = it }, onPick) }
    }
}

/** The dialog's choices, apart from its window (for screenshot tests). */
@Composable
internal fun PauseChoiceBody(reset: Boolean, onReset: (Boolean) -> Unit, onPick: (now: Boolean, resumeOnReset: Boolean) -> Unit) {
    DsCheckbox(reset, onReset, label = "Carry on by itself when usage resets")
    DsButton("Let current steps finish", { onPick(false, reset) }, Modifier.fillMaxWidth(), variant = DsButtonVariant.Primary)
    DsButton("Stop them now", { onPick(true, reset) }, Modifier.fillMaxWidth(), variant = DsButtonVariant.Danger)
}

// ─── The run's pane (an older server's Live, and the workbench pane's drawer) ───

@Composable
private fun KV(k: String, v: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Text(k, style = DsType.Desc, modifier = Modifier.width(DsRunDimens.KvKeyW))
        Text(v, style = DsType.Desc.copy(color = DsColors.T1), modifier = Modifier.weight(1f))
    }
}

/** The run's own pane (what needs you, the CR, facts, findings, permissions); also the workbench pane's Details drawer, with its own [hint]. */
@Composable
internal fun ColumnScope.RunPane(r: FactoryRun, cb: RunCallbacks, now: Long, hint: String = "Tap a step to see what happened there and open that person's chat") {
    if (r.status == "crashed") CrashCard(r, cb)
    if (r.capHit != null && r.takesAnswers) Panel("It reached its limit", DsAlertTone.Warn) {
        Text("It reached its limit (${r.capHit.str("reason") ?: r.capHit.str("kind") ?: "time or handoffs"})", style = DsType.Desc.copy(color = DsColors.T1))
        DsButton("Let it carry on", cb.onResume, variant = DsButtonVariant.Primary, small = true)
        if (cb.runLimits && r.caps != null) Text("Or raise the limit for this run under Run limits", style = DsType.Desc)
    }
    if (r.takesAnswers) for (a in r.pcsAway) PcAwayCard(a, cb)
    for (a in r.openAsks) AskCard(a, cb)
    for (t in r.openWaits) WaitCard(t, cb, now)
    if (r.awaitingFinish || r.status == "finishing") FinishCard(r, cb)
    r.outcome?.takeIf { !it.how.isNullOrEmpty() }?.let { OutcomeCard(r, cb) }
    if (r.takesAnswers) for (p in r.permissions.filter { !it.sent }) DsAlertLine(DsAlertTone.Warn, "${p.employee.ifEmpty { "Someone" }} asks to use ${p.toolName}. It went to ${LiveRun.deciderOf(r, p.employee)}.", icon = "shield")

    r.cr?.let { cr -> CrCard(cr) }
    val live = r.employees.values.count { it.busy != null }
    KV("Task", r.cr?.title?.ifBlank { null } ?: r.task.ifBlank { "-" })
    KV("Project", r.project)
    KV("Handoffs", r.handoffs.toString())
    KV("Branch", listOf(r.branch, r.parentBranch.takeIf { it.isNotEmpty() }?.let { "from $it" }).filterNotNull().joinToString(" "))
    KV("Sessions", "$live live")
    KV("Spent", "${FactoryWords.money(r.usage.costUsd)} · ${r.usage.turns} turns" + if (r.usage.chats > 0) " in ${r.usage.chats} chats" else "")
    if (r.createdAtMs > 0) KV("Running for", dsWorkTime(now - r.createdAtMs))
    if (cb.runLimits && r.active && r.caps != null) RunLimitsCard(r, cb)
    if (r.managerChatId.isNotEmpty()) {
        if (r.takesAnswers && r.waitingOn == "manager") Text("The Director is talking to you in its chat", style = DsType.Desc)
        DsButton("Open the Director's chat", { cb.onOpenChat(r.managerChatId) }, small = true, icon = "crown")
    }
    if (r.findings.isNotEmpty()) Findings(r)
    if (r.active) PermissionModes(r, cb)
    Text(hint, style = DsType.Meta)
}

/** A card of the run's pane: --bg2, a hairline in its tone, radius 12, its title in that tone. */
@Composable
private fun Panel(title: String, tone: DsAlertTone, content: @Composable ColumnScope.() -> Unit) {
    val c = when (tone) { DsAlertTone.Bad -> DsColors.Bad; DsAlertTone.Warn -> DsColors.Warn; DsAlertTone.Done -> DsColors.Ok; DsAlertTone.Info -> DsColors.T2 }
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, c.copy(alpha = 0.5f), DsDimens.ShapeCard).padding(DsDimens.CardPad),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Text(title, style = DsType.CardTitle.copy(color = c), modifier = Modifier.semantics { heading() })
        content()
    }
}

/** A PC holding steps is offline: who waits on it, and "Move to this server". */
@Composable
private fun PcAwayCard(a: mv.obitech.crundi.api.model.RunPcAway, cb: RunCallbacks) {
    Panel("A PC is offline", if (a.overdue) DsAlertTone.Bad else DsAlertTone.Warn) {
        val since = if (a.sinceMs > 0) java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(a.sinceMs))
        else (a.since as? JsonPrimitive)?.contentOrNull.orEmpty()
        val who = a.worker.ifEmpty { a.workerId.ifEmpty { "A PC" } }
        Text("$who is offline" + (if (since.isNotEmpty()) " since $since" else "") + (if (a.employees.isNotEmpty()) ": " + a.employees.joinToString(", ") else ""), style = DsType.Desc.copy(color = DsColors.T1))
        DsButton("Move to this server", { cb.onMoveToServer(a.workerId) }, variant = DsButtonVariant.Primary, small = true, icon = "server")
    }
}

@Composable
private fun CrashCard(r: FactoryRun, cb: RunCallbacks) {
    var note by remember { mutableStateOf("") }
    Panel("It stopped", DsAlertTone.Bad) {
        Text("It stopped: ${r.crash?.str("reason") ?: r.crash?.str("message") ?: r.error.ifEmpty { "something went wrong" }}", style = DsType.Desc.copy(color = DsColors.T1))
        DsTextArea(note, { note = it }, Modifier.fillMaxWidth(), placeholder = "Anything the team should know (optional)", minLines = 2)
        DsButton("Recover", { cb.onRecover(note) }, variant = DsButtonVariant.Primary, small = true, icon = "rotate-ccw")
    }
}

/** A question for the person on a server without the view (today's Ask card). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AskCard(a: RunAsk, cb: RunCallbacks) {
    var note by remember(a.tokenId) { mutableStateOf("") }
    Panel("A question for you", DsAlertTone.Warn) {
        DsMarkdown(a.prompt)
        DsTextArea(note, { note = it }, Modifier.fillMaxWidth(), placeholder = "Optional note", minLines = 2)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            a.replies.forEachIndexed { i, rep -> DsButton(rep.label, { cb.onAnswer(a, rep.id, note) }, variant = if (i == 0) DsButtonVariant.Primary else DsButtonVariant.Default, small = true) }
        }
    }
}

@Composable
private fun WaitCard(t: RunToken, cb: RunCallbacks, now: Long) {
    val w = t.wait ?: return
    val timeout = mv.obitech.crundi.api.model.timeMs(w.timeoutAt)
    Panel("${t.label.ifEmpty { "Wait" }}: ${LiveRun.waitWords(w, now)}", DsAlertTone.Info) {
        if (w.kind in setOf("command", "signal") && timeout > now) Text("Gives up in ${LiveRun.left(timeout - now)}", style = DsType.Desc)
        if (w.last.isNotEmpty()) Text("Last: ${w.last}", style = DsType.Meta)
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsButton("End the wait now", { cb.onEndWait(t, "done") }, variant = DsButtonVariant.Primary, small = true)
            if (w.kind in setOf("command", "signal")) DsButton("Treat as timed out", { cb.onEndWait(t, "timeout") }, small = true)
        }
    }
}

/** The finish decision: Merge into dev, Request changes with a note, Keep the branch, Discard with Sure?. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FinishCard(r: FactoryRun, cb: RunCallbacks) {
    var asking by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf("") }
    var sure by remember { mutableStateOf(false) }
    // "Sure?" holds 3 s, then Discard is itself again: one change, then still.
    LaunchedEffect(sure) { if (sure) { delay(3000); sure = false } }
    Panel("Factory result · ${r.factoryName}", DsAlertTone.Done) {
        r.outcome?.summary?.takeIf { it.isNotBlank() }?.let { DsMarkdown(it) }
        Text("Look it over, then choose what happens to it", style = DsType.Desc)
        if (RunWords.canDiff(r)) DsButton("Show the full diff", cb.onDiff, variant = DsButtonVariant.Ghost, small = true, icon = "git-commit")
        if (asking) {
            DsTextArea(note, { note = it }, Modifier.fillMaxWidth(), placeholder = "What should change?", minLines = 3)
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsButton("Send to the Director", { cb.onFinish("changes", note); asking = false }, variant = DsButtonVariant.Primary, small = true, enabled = note.isNotBlank())
                DsButton("Cancel", { asking = false }, variant = DsButtonVariant.Ghost, small = true)
            }
        } else FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsButton("Merge into ${r.parentBranch.ifEmpty { "the branch" }}", { cb.onFinish("merge", null) }, variant = DsButtonVariant.Primary, small = true, icon = "git-merge")
            DsButton("Request changes", { asking = true }, small = true, icon = "pencil")
            DsButton("Keep branch", { cb.onFinish("keep", null) }, small = true, icon = "git-branch")
            DsButton(if (sure) "Sure? Discard" else "Discard", { if (sure) cb.onFinish("discard", null) else sure = true }, variant = DsButtonVariant.GhostDanger, small = true, icon = "trash")
        }
    }
}

@Composable
private fun OutcomeCard(r: FactoryRun, cb: RunCallbacks) {
    val o = r.outcome ?: return
    val text = when (o.how) {
        "merged", "auto" -> "Merged into ${r.parentBranch} as one commit ${o.commit.take(7)}"
        "undone" -> "Undone. ${r.parentBranch} is back where it was; the work is kept on ${r.branch}."
        "kept" -> "Kept on the branch ${r.branch}. Nothing was merged."
        "discarded" -> "Discarded. The worktree and branch are gone."
        else -> o.how
    }
    Panel("Factory result", DsAlertTone.Done) {
        if (o.summary.isNotBlank()) DsMarkdown(o.summary)
        Text(text, style = DsType.Desc.copy(color = DsColors.T1))
        if (o.how in setOf("merged", "auto")) DsButton("Undo", { cb.onFinish("undo", null) }, small = true, icon = "rotate-ccw")
    }
}

@Composable
private fun CrCard(cr: mv.obitech.crundi.api.model.RunCr) {
    var open by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth()) {
        DsSectionHead("Change request", folded = !open, onToggle = { open = !open })
        if (open) Column(Modifier.padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(cr.title, style = DsType.Label)
            for (s in cr.sections.filter { it.text.isNotBlank() }) {
                Text(s.label, style = DsType.Desc.copy(color = DsColors.T1, fontWeight = FontWeight.Medium))
                DsMarkdown(s.text)
            }
        }
    }
}

/** Review findings: "Review findings" with how many are open, a row each ("F3 open, blocking" over "Reviewer: what (where)"). */
@Composable
private fun Findings(r: FactoryRun) {
    var open by remember { mutableStateOf(true) }
    val openCount = r.findings.count { it.status in setOf("open", "claimed") }
    Column(Modifier.fillMaxWidth().testTag("fac-findings")) {
        DsSectionHead("Review findings", count = openCount.toString(), folded = !open, onToggle = { open = !open })
        if (open) for (f in r.findings) {
            val st = when (f.status) { "claimed" -> "said fixed"; "closed" -> "verified"; else -> f.status }
            DsListRow(
                "${f.id} $st" + (if (f.blocking) ", blocking" else ", nit") + (if (f.reopened > 0) ", reopened ${f.reopened}x" else ""), quiet = true, off = f.status in setOf("closed", "dismissed"), wrap = true,
                sub = (if (f.by.isNotEmpty()) f.by + ": " else "") + f.text + (if (f.where.isNotEmpty()) " (${f.where})" else ""),
                lead = { DsStatusDot(when (f.status) { "open" -> if (f.blocking) DsDotKind.Bad else DsDotKind.Warn; "claimed" -> DsDotKind.Warn; else -> DsDotKind.Parked }) },
            )
        }
    }
}

/** One step: who, now, visits and what was said there. [transcript]: the chat opens as a live transcript in the pane, as the web's panel words it. */
@Composable
internal fun ColumnScope.StepPane(r: FactoryRun, id: String, cb: RunCallbacks, transcript: Boolean = false, onClose: () -> Unit) {
    val snap = r.snapshot ?: return
    val n = snap.nodes.firstOrNull { it.id == id } ?: return
    val view = RunView(r)
    val tokens = view.tokens(id)
    val member = snap.roster.firstOrNull { it.id == n.employeeId }
    val emp = n.employeeId?.let { r.employees[it] }
    // Only handoffs count as visits and are listed (as on the web); what its branches did is in the timeline.
    val visits = LiveRun.visits(r, id)
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        DsIcon(lookOf(n).icon, size = DsDimens.Icon, tint = lookOf(n).head)
        Text(FactoryEdit.nodeName(snap, n), style = DsType.Label, modifier = Modifier.weight(1f).semantics { heading() })
        DsButton("Whole run", onClose, variant = DsButtonVariant.Ghost, small = true)
    }
    val now = when {
        // Nobody waits or works on a run that crashed or ended (F232, F243).
        tokens.isNotEmpty() && !r.takesAnswers -> RunWords.hereWhen(r)
        tokens.any { it.status == "ask" } -> "waiting for your reply"
        tokens.any { it.status == "join" } -> "waiting for the other branches"
        tokens.any { it.status == "wait" } -> "waiting"
        tokens.any { it.status == "idle" } -> "waiting for its branches"
        tokens.any { it.status == "answer" } -> "deciding"
        tokens.any { it.status == "finished" } -> "finished"
        tokens.isNotEmpty() -> "working on it"
        visits.isNotEmpty() || view.visited(id) -> "done"
        else -> "not reached yet"
    } + if (emp?.retired == true) " · session stopped for now" else ""
    KV("Who", when { FactoryEdit.isDirectorNode(n) -> "The Director"; n.type == "employee" || n.type == "manager" -> member?.let { FactoryEdit.shownName(it) } ?: "Nobody assigned"; else -> lookOf(n.type).kind })
    KV("Now", now)
    // A manager's node: where each of its branches stands. A step in a branch: which, and its round.
    LiveRun.branchLines(r, id).takeIf { it.isNotEmpty() }?.let { KV("Branches", it.joinToString("\n")) }
    tokens.firstNotNullOfOrNull { LiveRun.branchOf(r, it) }?.let { KV("Branch", it) }
    KV("Visits", visits.size.toString())
    // The Director's chat for the Director's node only; a manager's node opens that manager's own.
    LiveRun.stepChat(r, n, if (transcript) "transcript" else "chat")?.let { c -> DsButton(c.label, { cb.onOpenChat(c.chatId) }, small = true, icon = c.icon) }
    for (t in r.openWaits.filter { it.nodeId == id }) WaitCard(t, cb, System.currentTimeMillis())
    for (a in r.openAsks.filter { it.nodeId == id }) AskCard(a, cb)
    for (v in visits.reversed()) Column(Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard).padding(DsDimens.CardPad)) {
        Row {
            Text("${LiveRun.person(r, v.by)} · finished", style = DsType.Label, modifier = Modifier.weight(1f))
            Text("#${v.seq}", style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono))
        }
        if (v.summary.isNotBlank()) DsMarkdown(v.summary, Modifier.padding(top = DsDimens.S1))
        (v.answers as? JsonObject)?.takeIf { it.isNotEmpty() }?.let { a ->
            Text("Answers: " + a.entries.joinToString(", ") { "${it.key}: ${(it.value as? JsonPrimitive)?.contentOrNull ?: it.value.toString()}" }, style = DsType.Meta, modifier = Modifier.padding(top = DsDimens.S1))
        }
    }
    if (visits.isEmpty() && tokens.isEmpty()) Text("Nothing has happened here yet", style = DsType.Desc)
}

/** For pictures and tests: the Director's still chat stand-in. */
@Composable
internal fun StillDirectorChat(waiting: List<WaitItem>, onAnswer: suspend (WaitItem, WaitAnswer) -> Unit = { _, _ -> }) {
    Column(Modifier.fillMaxSize()) {
        // The dock's header as the real chat draws it at 420 (Secrets and Text size are rows of its "…" there).
        mv.obitech.crundi.ui.chats.LocalChatDock.current?.let { dock -> mv.obitech.crundi.ui.chats.ChatDockHeader(dock) { DsIconButton("more", "More", {}) } }
        Spacer(Modifier.weight(1f))
        FactoryChatCards(bandItems(waiting), onAnswer)
    }
}
