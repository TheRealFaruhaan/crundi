package mv.obitech.crundi.api.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// ─── Kanban ───

@Serializable data class KanbanTodo(val id: String, val text: String = "", val done: Boolean = false, val deleted: Boolean = false, val createdAt: String = "", val updatedAt: String = "")

@Serializable data class LinkedIdea(val id: String, val text: String = "", val parentId: String? = null)

@Serializable
data class KanbanTask(
    val id: String,
    val title: String = "",
    val description: String = "",
    /** backlog, todo, in_progress, done */
    val status: String = "todo",
    val todos: List<KanbanTodo> = emptyList(),
    val deleted: Boolean = false,
    val deletedAt: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
    /** Mind-map ideas linked to this task (GET /api/kanban only). */
    val mindmapNodes: List<LinkedIdea> = emptyList(),
    /** The newest run this card's kanban trigger started ('kanban-card-run'; an older server sends none). */
    val run: KanbanRun? = null,
) {
    val todosDone get() = todos.count { it.done && !it.deleted }
    val todosTotal get() = todos.count { !it.deleted }
}

/** A card's run (O3): its dot from [tone] ("" running, warn, bad, over), "Factory <short>" and its [line]. */
@Serializable data class KanbanRun(val id: String = "", val short: String = "", val status: String = "", val line: String = "", val tone: String = "")

@Serializable data class KanbanEvent(val id: String = "", val ts: String = "", val action: String = "", val message: String = "", val taskId: String? = null, val todoId: String? = null)

/** GET /api/kanban: [statuses] are the four columns in order. */
@Serializable
data class KanbanBoard(
    val statuses: List<String> = listOf("backlog", "todo", "in_progress", "done"),
    val tasks: List<KanbanTask> = emptyList(),
    val deletedTasks: List<KanbanTask> = emptyList(),
    val history: List<KanbanEvent> = emptyList(),
) {
    fun column(status: String) = tasks.filter { it.status == status && !it.deleted }

    companion object {
        /** The desktop's column titles. */
        val TITLES = mapOf("backlog" to "Backlog", "todo" to "To do", "in_progress" to "In progress", "done" to "Done")
    }
}

// ─── Notes ───

/**
 * One block of a note page. Text kinds (p, h1, h2, h3, bullet, number, quote,
 * todo) carry [text] as sanitised inline HTML (b, i, code, a, s); todo adds
 * [checked]; code has plain [text] and [lang]; table has [rows] and [header];
 * divider has nothing else. A paragraph or list item nests [level] deep (0 to
 * 5; its children are the blocks right after it that sit deeper), and
 * [folded] hides those children: both kept through a load and a save, as the
 * server keeps them (src/notes-store.js).
 */
@Serializable
data class NoteBlock(
    val id: String,
    val type: String = "p",
    val text: String = "",
    val checked: Boolean = false,
    val lang: String = "",
    val wrap: Boolean = false,
    val rows: List<List<String>> = emptyList(),
    val header: Boolean = false,
    val level: Int = 0,
    val folded: Boolean = false,
)

@Serializable data class NoteSummary(val id: String, val title: String = "", val createdAt: String = "", val updatedAt: String = "", val deleted: Boolean = false, val deletedAt: String? = null, val preview: String = "", val version: Int = 0)

@Serializable data class NotePage(val id: String, val title: String = "", val blocks: List<NoteBlock> = emptyList(), val version: Int = 0, val createdAt: String = "", val updatedAt: String = "", val deleted: Boolean = false, val deletedAt: String? = null)

/** A save's answer: the new version, or a conflict carrying the page as it now is. */
data class NoteSave(val version: Int, val updatedAt: String = "", val title: String = "", val conflict: NotePage? = null)

// ─── Mind map ───

@Serializable data class LinkedTask(val project: String = "", val taskId: String = "", val todoId: String? = null)

/** What a node's linked task or todo is now: [kind] task or todo; [missing] when it was deleted. */
@Serializable
data class LinkInfo(
    val kind: String = "",
    val project: String = "",
    val taskId: String = "",
    val todoId: String? = null,
    val title: String = "",
    val description: String = "",
    val status: String = "",
    val deleted: Boolean = false,
    val todosDone: Int = 0,
    val todosTotal: Int = 0,
    val taskTitle: String = "",
    val text: String = "",
    val done: Boolean = false,
    val missing: Boolean = false,
)

@Serializable
data class MindNode(
    val id: String,
    val text: String = "",
    val notes: List<String> = emptyList(),
    val parentId: String? = null,
    val project: String? = null,
    val linkedTask: LinkedTask? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
    /** The project this idea belongs to, its own or inherited. */
    val effectiveProject: String? = null,
    val linkedTaskInfo: LinkInfo? = null,
)

/** The whole mind map (every project the caller can see), as a flat list linked by [MindNode.parentId]. */
@Serializable data class MindMap(val nodes: List<MindNode> = emptyList()) {
    fun roots(project: String? = null) = nodes.filter { it.parentId == null && (project == null || it.effectiveProject == null || it.effectiveProject.equals(project, true)) }
    fun children(id: String) = nodes.filter { it.parentId == id }
}

// ─── Schedules ───

/** When a schedule fires. [mode]: once, recurring, or webhook (called, not timed: no days or time). days: 0 = Sunday .. 6 = Saturday. */
@Serializable data class ScheduleWhen(val mode: String = "recurring", val time: String = "09:00", val date: String = "", val days: List<Int> = emptyList())

/**
 * What a schedule does. [kind]: agent (a terminal Claude), chat (a chat),
 * command (a shell command), service (start/stop/toggle [serviceKey]).
 * The desktop sends every field whatever the kind.
 */
@Serializable
data class ScheduleAction(
    val kind: String = "chat",
    val agent: String = "claude",
    /** agent: normal or skip; chat: permission mode */
    val mode: String = "",
    val model: String = "",
    val effort: String = "",
    val prompt: String = "",
    /** agent: continue, new, resume; chat: new, resume */
    val session: String = "new",
    val sessionId: String = "",
    val cwd: String = "",
    val command: String = "",
    val serviceKey: String = "",
    /** start, stop, toggle */
    val op: String = "start",
)

/** A condition that must hold when a schedule fires: usage (metric 5h/week, op below/above/equal, value), terminals (op, value), kanban (taskId, todoId, status). */
@Serializable
data class ScheduleCondition(
    val type: String = "usage",
    val metric: String = "",
    val op: String = "",
    val value: Double = 0.0,
    val taskId: String = "",
    val todoId: String = "",
    val status: String = "",
)

/**
 * How a webhook (a schedule's "When called", a factory trigger's) is called
 * (server 1.21.1). [auth]: key (in the URL, X-Crundi-Key or Bearer) or
 * signature (HMAC-SHA256 of the raw body with [secret], in
 * [signatureHeader]; with [timestampHeader], of "time:body", as Grafana
 * does). [idempotency]: a template such as {{payload.groupKey}}; a call
 * whose key was already seen is not processed again. The server makes the
 * key and secret and never takes them from input, so they are null here
 * unless read from it. Every field is nullable so that what an older server
 * did not send is not sent back.
 */
@Serializable
data class HookSettings(
    val key: String? = null,
    val secret: String? = null,
    val auth: String? = null,
    val signatureHeader: String? = null,
    val timestampHeader: String? = null,
    val idempotency: String? = null,
) {
    val signed get() = auth == "signature"
    /** For a save: what may be set, without the credentials. */
    fun forSave() = copy(key = null, secret = null)
}

@Serializable
data class Schedule(
    val id: String = "",
    val name: String = "",
    val project: String = "",
    val enabled: Boolean = true,
    val tz: String = "",
    val action: ScheduleAction = ScheduleAction(),
    val `when`: ScheduleWhen = ScheduleWhen(),
    val conditions: List<ScheduleCondition> = emptyList(),
    /** For when.mode webhook (server 1.21.1; absent before, and on schedules not saved since). */
    val webhook: HookSettings? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
    val lastRun: String? = null,
    val lastMet: Boolean = false,
) {
    val calledNotTimed get() = `when`.mode == "webhook"
}

@Serializable data class ScheduleServiceChoice(val key: String, val name: String = "", val alias: String = "", val status: String = "")

/** GET /api/schedules: the schedules and the services an action can pick. */
@Serializable data class Schedules(val schedules: List<Schedule> = emptyList(), val services: List<ScheduleServiceChoice> = emptyList())

/** A message queued to send to a chat later (GET /api/chat-schedule). trigger.type: time (with at), turn-end, limit-reset. */
@Serializable data class ChatTrigger(val type: String = "time", val at: String? = null)

@Serializable
data class ChatScheduleItem(
    val id: String,
    val project: String = "",
    val text: String = "",
    val trigger: ChatTrigger = ChatTrigger(),
    /** pending, sent, failed */
    val status: String = "pending",
    val createdAt: Long = 0,
    val firedAt: Long = 0,
    val error: String = "",
    val nextFireAt: Long? = null,
    /** The chat that sends it (id, conversation, title); null for the project's own, or from an older server. */
    val chat: ChatScheduleChat? = null,
)

/** The chat a scheduled message belongs to: its [id], the Claude conversation it carries on, and its title then. */
@Serializable data class ChatScheduleChat(val id: String = "", val conversation: String = "", val title: String = "")

@Serializable data class ChatSchedule(val items: List<ChatScheduleItem> = emptyList(), val recent: List<ChatScheduleItem> = emptyList(), val limitWarmup: Boolean = false)

// ─── Factories ───

@Serializable data class FactorySummary(val id: String, val name: String = "", val description: String = "", val version: Int = 0, val createdAt: String = "", val updatedAt: String = "", val nodeCount: Int = 0, val employeeCount: Int = 0, val runnable: Boolean = false, val errorCount: Int = 0, val warningCount: Int = 0, val crTemplate: List<CrField> = emptyList(), val secrets: List<String> = emptyList(),
    /** Phase 7a (optional; an older server sends none): the departments by name, the people's names (the filter), whether a run recovers by itself. */
    val departments: List<String>? = null, val people: List<String> = emptyList(), val autoRecover: Boolean? = null,
    /** [nodeCount] without Start and End, which are not steps (optional; an older server sends only [nodeCount]). */
    val stepCount: Int? = null) {
    /** The steps to show. */
    val steps get() = stepCount ?: nodeCount
}

/** A skill this machine has (GET /api/skills): offered for pinning in the factory editor. */
@Serializable data class SkillBrief(val name: String, val description: String = "", val scope: String = "")

/** One section of a change request form. */
@Serializable data class CrField(val id: String, val label: String = "", val hint: String = "", val required: Boolean = false, val list: Boolean = false)

@Serializable data class FactoryTemplate(val id: String, val name: String = "", val description: String = "", val goodFor: String = "", val team: List<String> = emptyList(), val steps: Int = 0)

@Serializable data class Position(val x: Double = 0.0, val y: Double = 0.0)

@Serializable data class Option(val id: String, val label: String = "")

@Serializable data class FactoryDecision(val kind: String = "yesno", val question: String = "", val options: List<Option> = emptyList(), val answeredBy: String? = null, val review: Boolean = false)
@Serializable data class FactoryAsk(val prompt: String = "", val replies: List<Option> = emptyList())
@Serializable data class FactoryWait(val kind: String = "time", val minutes: Double = 0.0, val at: String = "", val command: String = "", val every: Double = 0.0, val timeout: Double = 0.0, val what: String = "")
/** A Join's pick-any decision ([forkId]): whose parallel branches meet here. */
@Serializable data class FactoryJoin(val forkId: String = "")

/**
 * A step of a factory's flow. [type]: start, manager, employee, decision,
 * join, ask, wait, end. A node of type manager without [employeeId] is the
 * Director's; with one it is that manager's own node. Out handles
 * ([FactoryEdge.sourceHandle]): out for start/employee/join; out and finish
 * for manager, or one per branch and finish when it has [branches]; yes/no or option ids (and
 * none) for decision; reply ids for ask; done/timeout or out for wait.
 */
@Serializable
data class FactoryNode(
    val id: String,
    val type: String = "employee",
    val label: String = "",
    val position: Position = Position(),
    val employeeId: String? = null,
    val decision: FactoryDecision? = null,
    val ask: FactoryAsk? = null,
    val wait: FactoryWait? = null,
    val join: FactoryJoin? = null,
    /**
     * Employee and Director steps: the worker PC this step runs on, overriding
     * its person's [FactoryMember.runsOn] ('' = as the person). Null when the
     * server never sent it (an older server): a save then leaves it out.
     */
    val runsOn: String? = null,
    /**
     * A manager node's branches ('factory-branches'): each is an output of the
     * node ([FactoryEdge.sourceHandle] is its id) that starts a line of work
     * ending back at the same node. The Director's node may have them too.
     * Null when the node has none (the single "out" as before): a save then
     * leaves the key out, or clears it where the server had it.
     */
    val branches: List<FactoryBranch>? = null,
)

/** One branch of a manager node: [id] is the node's output handle, [name] what the person calls it. */
@Serializable data class FactoryBranch(val id: String, val name: String = "")

/** [kind] flow or note (a note edge feeds a node's "notein"). [maxRounds] 0 = no limit. */
@Serializable data class FactoryEdge(val id: String, val kind: String = "flow", val source: String = "", val sourceHandle: String = "out", val target: String = "", val requireNote: Boolean = false, val noteLabel: String = "", val maxRounds: Int = 0)

@Serializable
data class FactoryMember(
    val id: String,
    val name: String = "",
    val persona: String = "",
    val model: String = "",
    val effort: String = "",
    val memory: String = "keep",
    val tools: FactoryTools = FactoryTools(),
    val skills: List<String> = emptyList(),
    /** Permission presets for this person only (the factory's apply to everyone). */
    val presets: List<String> = emptyList(),
    /**
     * Where their chats run: '' = this server, or a worker PC's name or id
     * (workers-protocol.md, phase 5). Null when the server never sent it (an
     * older server): a save then leaves it out.
     */
    val runsOn: String? = null,
    /**
     * "manager" for someone who runs a department with its own branches
     * ('factory-branches'); null for everyone else, and never on the Director
     * (the roster id "manager"). [department] is what their frame is called.
     */
    val role: String? = null,
    val department: String? = null,
    /**
     * Auto-compact for this person's chats in a run ('factory-autocompact'): a whole number of tokens from
     * 100000 to 1000000, or the string "auto" sent to clear one (the server keeps Auto as the field absent).
     * Null when the server never sent it: a save then leaves it out (FactoryJson), so a factory without it
     * saves exactly as before.
     */
    val autocompact: kotlinx.serialization.json.JsonPrimitive? = null,
)

/** Claude Code tool rules for one person: always allowed, never allowed. */
@Serializable data class FactoryTools(val allow: List<String> = emptyList(), val deny: List<String> = emptyList())

/**
 * A factory's settings, every field src/factory-model.js keeps (normalizeFactory).
 * Fields a newer server adds survive a save all the same: the editor saves
 * over the server's own JSON (FactoryJson.forSave).
 */
@Serializable
data class FactorySettings(
    val managerMode: String = "normal",
    val mergeMode: String = "ask",
    val setupCommand: String = "",
    val autoRecover: Boolean = false,
    val teamMode: String = "ask",
    val presets: List<String> = listOf("git-read", "tests"),
    val rules: List<String> = emptyList(),
    val managerRules: Boolean = true,
    val crTemplate: List<CrField> = emptyList(),
    val limits: FactoryLimits = FactoryLimits(),
    /** The Director's check-in, minutes (5 to 1440); 0: the Director chooses. */
    val tickMinutes: Int = 0,
    /**
     * Minutes a PC holding steps may be offline before the owner is told and
     * can move them to the server (0..1440, 0 waits forever; the server's
     * default is 30). Null when the server's copy has none (an older server):
     * a save then leaves it out.
     */
    val workerOfflineMinutes: Int? = null,
    val gatekeeper: FactoryGatekeeper = FactoryGatekeeper(),
    val caps: FactoryCaps = FactoryCaps(),
    /** Secrets a run may use without a PIN at each use (ids only; 'factory-secrets'). Their PINs are asked at the start. */
    val secrets: List<String> = emptyList(),
)

/** How hard a run may use the person's Claude usage (normalizeLimits). */
/**
 * paceOnly: past pauseAt, pause only when ahead of pace; always at paceCeiling (factory-model.js normalizeLimits).
 * The pace fields are null when the server's copy has none (an older server): a save then leaves them out
 * rather than adding keys it never sent (FactoryJson.overlay skips a null the server did not have).
 */
@Serializable data class FactoryLimits(val pauseAt5h: Int = 100, val pauseAtWeek: Int = 100, val maxParallel: Int = 0, val oneAtATimeAbove: Int = 0, val paceOnly: Boolean? = null, val paceCeiling: Int? = null, val paceResumeBehind: Int? = null)
@Serializable data class FactoryGatekeeper(val enabled: Boolean = false, val model: String = "haiku")
@Serializable data class FactoryCaps(val maxHandoffs: Int = 200, val maxMinutes: Int = 480, val tokenBudget: Long = 0)

/** A factory's definition (GET /api/factories/get). */
@Serializable
data class Factory(
    val id: String = "",
    val name: String = "",
    val description: String = "",
    val version: Int = 0,
    val createdAt: String = "",
    val updatedAt: String = "",
    val settings: FactorySettings = FactorySettings(),
    val roster: List<FactoryMember> = emptyList(),
    val nodes: List<FactoryNode> = emptyList(),
    val edges: List<FactoryEdge> = emptyList(),
)

/** A problem validateFactory found, and where: a step ([nodeId], or several: [nodeIds]), a connection, a person. */
@Serializable data class FactoryIssue(val code: String = "", val message: String = "", val fix: String = "", val nodeId: String? = null, val edgeId: String? = null, val employeeId: String? = null, val nodeIds: List<String> = emptyList(), val handle: String? = null, val skill: String? = null)
@Serializable data class FactoryValidation(val ok: Boolean = true, val errors: List<FactoryIssue> = emptyList(), val warnings: List<FactoryIssue> = emptyList())

/**
 * A factory and whether it can run. [raw] is the definition exactly as the
 * server sent it: saving goes over it, so nothing the app does not know is lost.
 */
data class FactoryDetail(
    val factory: Factory,
    val validation: FactoryValidation,
    val raw: JsonObject? = null,
    /** The definition's tree, the same rows as a run's ('factory-run-view'; empty from an older server). */
    val tree: List<ViewRow> = emptyList(),
    /** The Auto-compact sizes offered (tokens), and each model's window. */
    val autocompactSizes: List<Long> = emptyList(),
    val modelWindows: Map<String, Long> = emptyMap(),
    /**
     * The whole answer of GET /api/factories/get, for its optional parts a newer server adds ('factory-run-view':
     * tree, autocompactSizes, modelWindows; FactoryEdit reads them). Null after a save.
     */
    val answer: JsonObject? = null,
)

// ─── Factory runs ───

@Serializable data class RunWait(val kind: String = "", val what: String = "", val startedAt: JsonElement? = null, val deadline: JsonElement? = null, val timeoutAt: JsonElement? = null, val tries: Int = 0, val last: String = "")

/** Where the run is: one token per active branch of the flow. status: moving, work, answer, ask, wait, join, delegated, finished, idle (a manager waiting for its branches). */
@Serializable data class RunToken(
    val id: String, val nodeId: String = "", val label: String = "", val status: String = "", val employeeId: String = "", val employee: String = "", val blocked: Boolean = false, val wait: RunWait? = null,
    /** A job the Director handed out (factory_delegate): the task, on a token that belongs to no step. */
    val job: String? = null,
    /** In one of a manager's branches ('factory-branches'): which, and its round. */
    val branch: TokenBranch? = null,
)

/** What a person is doing this second, from their chat (servers from 1.21: the tool in flight, thinking, writing). state: working, idle, ... */
@Serializable data class RunActivity(val state: String = "", val text: String = "", val at: JsonElement? = null)

@Serializable data class RunEmployee(
    val chatId: String = "", val busy: String? = null, val queued: Int = 0, val retired: Boolean = false, val name: String = "",
    /** Held by the Director (not handed new work for now). */
    val held: Boolean = false,
    /** Missing from older servers: the live view then says "Starting" or "Deciding". */
    val activity: RunActivity? = null,
)

/** Someone with work waiting for a free seat (the run's limit on people at once). */
@Serializable data class RunSeat(val tokenId: String = "", val employeeId: String = "", val employee: String = "")

/**
 * A PC holding a run's steps that is offline ([FactoryRun.pcsAway]): since
 * when, for how many minutes, whether past the factory's workerOfflineMinutes
 * ([overdue]), and who is waiting on it.
 */
@Serializable data class RunPcAway(
    val workerId: String = "",
    val worker: String = "",
    val since: JsonElement? = null,
    val minutes: Int = 0,
    val overdue: Boolean = false,
    val employees: List<String> = emptyList(),
) {
    val sinceMs get() = timeMs(since)
}

/** A review finding. status: open, claimed, closed, dismissed. */
@Serializable data class RunFinding(val id: String, val text: String = "", val where: String = "", val blocking: Boolean = false, val status: String = "open", val by: String = "", val reopened: Int = 0)

/** An Ask step waiting on the person: answer with one of [replies]. */
@Serializable data class RunAsk(val tokenId: String, val nodeId: String = "", val prompt: String = "", val replies: List<Option> = emptyList())

@Serializable data class RunPermission(val id: String = "", val employee: String = "", val toolName: String = "", val input: JsonElement? = null, val at: JsonElement? = null, val sent: Boolean = false)

@Serializable data class RunCrSection(val id: String = "", val label: String = "", val text: String = "")
@Serializable data class RunCr(val title: String = "", val sections: List<RunCrSection> = emptyList(), val file: String = "")

@Serializable data class RunUsage(val costUsd: Double = 0.0, val turns: Int = 0, val chats: Int = 0, val activeMs: Long = 0,
    /** Per person (the roster id, MANAGER_ID for the Director): the Detail's cost rows. */
    val byEmployee: Map<String, EmployeeUsage> = emptyMap())

@Serializable data class EmployeeUsage(val costUsd: Double = 0.0, val turns: Int = 0)

@Serializable data class RunOutcome(val summary: String = "", val how: String = "", val commit: String = "")

@Serializable data class RunHistoryItem(val seq: Int = 0, val type: String = "", val nodeId: String = "", val by: String = "", val summary: String = "", val answers: JsonElement? = null, val reply: String = "", val note: String = "", val outcome: String = "", val detail: String = "",
    /** branch-out, branch-back ('factory-branches'): the branch's id and [name], its [round], what it was sent out with ([message]), and for a return that was an escalation [escalated] with its [reason]. */
    val branch: String = "", val name: String = "", val round: Int = 0, val message: String = "", val escalated: Boolean = false, val reason: String = "",
    /** branch-back: who handed the branch back ([from], a name), or the Join it came back from ([after], its label). */
    val from: String = "", val after: String = "",
    /** handoff: it was its manager's Finish. */
    val finish: Boolean = false,
    /** When it was made ('factory-run-view'); empty from an older server (the journal then dates it). */
    val at: String = "",
    /** Who a line is about when it is not the one who acted (retire, delegate: a roster id; secret-used: a name), and what (the job, the secret, a PC's name is [name]). */
    val employeeId: String = "", val employee: String = "", val task: String = "", val secret: String = "",
    /** secret-used: false when the use was refused (an older server sends none: it reads as used), who approved it, and whether it was pre-authorised. */
    val ok: Boolean = true, val approvedBy: List<String> = emptyList(), val preauthorised: Boolean = false,
    /** trigger-message: the request's [title] and its idempotency [key]. run-limits: what changed ([edges]: connection id to its new rounds, as a number or { from, to }; [maxMinutes]; [maxHandoffs]). */
    val title: String = "", val key: String = "", val edges: JsonElement? = null, val maxMinutes: Int = 0, val maxHandoffs: Int = 0)

/**
 * A factory run (GET /api/factory-runs, /get). status: starting, running,
 * waiting, paused, finishing, crashed, stopped, finished. waitingOn: usage,
 * paused, cap, ask, manager, or "".
 */
/** Where a token is in a manager's branches: the manager node [home], the branch [id] and its [round]. */
@Serializable data class TokenBranch(val home: String = "", val id: String = "", val round: Int = 0)

/** One branch of a manager in a run: out (on [round]), or back; [stopped]: taken back when its manager escalated; [escalated]: its round ended by an escalation. */
@Serializable data class RunBranchState(val id: String = "", val name: String = "", val out: Boolean = false, val round: Int = 0, val stopped: Boolean = false, val escalated: Boolean = false)

/** A manager (or the Director) and its branches as they stand ('factory-branches'). status: work, idle (waiting for its branches), delegated, finished. */
@Serializable data class RunBranches(val nodeId: String = "", val rosterId: String = "", val name: String = "", val status: String = "", val unread: Int = 0, val list: List<RunBranchState> = emptyList())

@Serializable
data class FactoryRun(
    val id: String,
    val project: String = "",
    val factoryId: String = "",
    val factoryName: String = "",
    val task: String = "",
    val cr: RunCr? = null,
    /** What started it, when not a person: a trigger ([RunTrigger.cardId] for a Kanban card's). */
    val trigger: RunTrigger? = null,
    val status: String = "",
    val waitingOn: String = "",
    val createdAt: JsonElement? = null,
    val updatedAt: JsonElement? = null,
    val handoffs: Int = 0,
    val branch: String = "",
    val parentBranch: String = "",
    val worktree: String = "",
    val managerChatId: String = "",
    val tokens: List<RunToken> = emptyList(),
    val employees: Map<String, RunEmployee> = emptyMap(),
    val usage: RunUsage = RunUsage(),
    val findings: List<RunFinding> = emptyList(),
    val asks: List<RunAsk> = emptyList(),
    val managerMode: String = "",
    val teamMode: String = "",
    /** The factory has a Gatekeeper: it answers the team's permission requests first. */
    val gatekeeper: Boolean = false,
    val permissions: List<RunPermission> = emptyList(),
    val outcome: RunOutcome? = null,
    val crash: JsonObject? = null,
    val capHit: JsonObject? = null,
    val paused: JsonObject? = null,
    val error: String = "",
    val timeLeftMs: Long? = null,
    val waitingForSeat: List<RunSeat> = emptyList(),
    /** Each manager's branches as they stand ('factory-branches'; an older server sends none). */
    val branches: List<RunBranches> = emptyList(),
    /** PCs holding steps that are offline now (newer servers); each can be moved to this server. */
    val pcsAway: List<RunPcAway> = emptyList(),
    /** The run's loops, with their limits and use ('factory-run-limits'; an older server sends none). */
    val loops: List<RunLoop> = emptyList(),
    /** The run's time and handoff limits in force, and what is used ('factory-run-limits'). */
    val caps: RunCaps? = null,
    /** The usage limits in force for this run (changed on the run, else the factory's): pause at a usage window's share. */
    val limits: FactoryLimits? = null,
    // Only from /get:
    val history: List<RunHistoryItem> = emptyList(),
    /** The factory as it was when the run started: the graph to draw. */
    val snapshot: Factory? = null,
    /** The screens' words, made by the server ('factory-run-view'; list rows carry only line, lineTone, working and figures). */
    val view: RunView? = null,
    /** The run's short name ("r7"), when the server sends it. */
    val short: String = "",
    /** The worktree is there to read the diff from (optional; an older server does not say). */
    val canDiff: Boolean? = null,
    /** How often the run took each connection, by its id (F245); null when the server does not say. */
    val edgeCounts: Map<String, Int>? = null,
) {
    val createdAtMs get() = timeMs(createdAt)
    val updatedAtMs get() = timeMs(updatedAt)
    val active get() = status in setOf("starting", "running", "waiting", "paused", "finishing", "crashed")
    /** It can be answered, resumed or have a wait ended: not once it is over, and a crashed one only recovers (UAT F206, F207). */
    val takesAnswers get() = active && status != "crashed"
    /** The Wait steps that can still be ended. */
    val openWaits get() = if (takesAnswers) tokens.filter { it.wait != null } else emptyList()
    /** The questions that can still be answered. */
    val openAsks get() = if (takesAnswers) asks else emptyList()
    /** What waits for the person now (the web's waitingOf): nothing once it is over, only the crash itself on a crashed one. */
    val openWaiting get() = view?.waiting.orEmpty().filter { takesAnswers || (status == "crashed" && it.kind == "crash") }
    /** It is stopped at a pause or a limit it can be sent on from (not once its result is being decided). */
    val canResume get() = takesAnswers && status != "finishing" && (paused != null || capHit != null || status == "paused")
    /** Ended with its work to decide on (merge, keep, discard). */
    val awaitingFinish get() = status == "finished" && outcome?.how.isNullOrEmpty()
}

/** The trigger that started a run: its [id] and [name], how it fired ([source]), the Kanban card it came from. */
@Serializable data class RunTrigger(val id: String = "", val name: String = "", val source: String = "", val cardId: String = "", val key: String = "")

/** One loop of a run: the connection [edgeId] from [from] to [to], its limit ([maxRounds], 0 = none) and the rounds [used]. */
@Serializable data class RunLoop(val edgeId: String, val from: String = "", val to: String = "", val maxRounds: Int = 0, val used: Int = 0, val reopened: Int = 0) {
    val usedUp get() = maxRounds in 1..used
}

/** A run's caps in force: minutes of work and handoffs, each with what is used. */
@Serializable data class RunCaps(val maxMinutes: Int = 0, val usedMinutes: Int = 0, val maxHandoffs: Int = 0, val handoffs: Int = 0)

/** GET /api/factory-runs/precheck: where a run would start from. */
@Serializable data class RunPrecheck(val top: String = "", val branch: String = "", val commit: String = "", val dirty: Boolean = false, val active: FactoryRunBrief? = null)

/** GET /api/factory-runs/events: the run's journal from [from]; poll again from [total]. */
@Serializable data class RunEvents(val from: Int = 0, val total: Int = 0, val events: List<JsonObject> = emptyList())

@Serializable data class RunDiff(val diff: String = "", val truncated: Boolean = false)

@Serializable data class TriggerSchedule(val at: String = "09:00", val days: List<Int> = emptyList())
@Serializable data class TriggerKanban(val status: String = "")
@Serializable data class TriggerCr(val title: String = "", val sections: Map<String, String> = emptyMap())
/** POST /api/factory-triggers preview: the change request a sample would make, the fields it lacks, the idempotency key. */
@Serializable data class TriggerPreview(val title: String = "", val sections: Map<String, String> = emptyMap(), val missing: List<String> = emptyList(), val idem: String = "", val idemMissing: List<String> = emptyList())
@Serializable data class TriggerHistory(val at: JsonElement? = null, val outcome: String = "", val source: String = "", val runId: String? = null, val title: String? = null, val note: String? = null)

/** What starts a factory by itself. [kind]: schedule, kanban (a card enters [kanban] status), webhook. */
@Serializable
data class FactoryTrigger(
    val id: String = "",
    val name: String = "",
    val enabled: Boolean = true,
    val project: String = "",
    val factoryId: String = "",
    val kind: String = "schedule",
    val schedule: TriggerSchedule? = null,
    val kanban: TriggerKanban? = null,
    /** Servers before 1.21.1 send only the key. */
    val webhook: HookSettings? = null,
    val cr: TriggerCr = TriggerCr(),
    val mergeMode: String = "",
    /** queue, skip, or manager (1.21.1: tell the running Director, marked mid-run) */
    val ifBusy: String = "queue",
    /** A column that must hold a card for it to start a run ("" = always). Null: left as it is (servers before 'trigger-needs-cards' do not know it). */
    val needsCards: String? = null,
    val createdAt: JsonElement? = null,
    val lastFired: JsonElement? = null,
    val history: List<TriggerHistory> = emptyList(),
    /** Idempotency keys it remembers (30 days). */
    val seenCount: Int = 0,
    /** Calls waiting their turn ("Wait its turn"); the list's row says how many. */
    val queue: List<JsonElement> = emptyList(),
)

@Serializable data class CleanupItem(val id: String, val kind: String = "", val path: String = "", val project: String = "", val runId: String = "", val factoryName: String = "", val status: String = "", val branch: String = "", val repo: String = "", val bytes: Long = 0, val ageMs: Long = 0, val uncommitted: JsonElement? = null, val why: String = "")
@Serializable data class Cleanup(val items: List<CleanupItem> = emptyList(), val autoDeleteDays: Int = 0)

// ─── The run's view (capability 'factory-run-view', spec 1.5) ───

/** The tiles: a clock runs from [since] (epoch ms) while it is set; no [since] means still. */
@Serializable data class RunFigures(val elapsedMs: Long = 0, val maxMinutes: Int = 0, val handoffs: Int = 0, val maxHandoffs: Int = 0, val costUsd: Double = 0.0, val since: Long? = null) {
    /** The elapsed time at [now]: grows only while the clock runs. */
    fun elapsedAt(now: Long) = if (since != null) maxOf(elapsedMs, now - since) else elapsedMs
}

/** A tree row's state: [dot] (run, warn, bad, idle, done, ...), a timer from [since], its [text], [tick] (a done mark) and a [tag]. */
@Serializable data class ViewRowState(val dot: String = "", val since: Long? = null, val text: String = "", val tick: Boolean = false, val tag: String = "")

/** What a row opens: the chat, the step on the canvas, the token. */
@Serializable data class ViewTarget(val chatId: String = "", val nodeId: String = "", val tokenId: String = "")

/** One row of the run's (or the definition's) tree, in order, with its [level] and [parent]. */
@Serializable data class ViewRow(
    val id: String = "",
    val parent: String = "",
    val level: Int = 0,
    /** director, manager, branch, employee, step, ... */
    val kind: String = "",
    val icon: String = "",
    val name: String = "",
    val k: String = "",
    val sub: String = "",
    /** "", warn or bad. */
    val subTone: String = "",
    val state: ViewRowState? = null,
    /** 1.5.3: a row is open unless the server says otherwise. */
    val open: Boolean = true,
    val target: ViewTarget? = null,
)

/** A branch out of its home: [words] like "Round 2 of 3, at Review" with [tone]. */
@Serializable data class ViewOut(val home: String = "", val branch: String = "", val name: String = "", val dept: String = "", val round: Int = 0, val of: Int = 0, val step: String = "", val words: String = "", val tone: String = "", val since: Long? = null)

/** A branch that came back to its home, and whether its manager is reading it. */
@Serializable data class ViewReturn(val home: String = "", val branch: String = "", val name: String = "", val what: String = "", val words: String = "", val at: String = "", val reading: Boolean = false)

@Serializable data class ViewAfter(val nodeId: String = "", val label: String = "")

/** A department's history lane (3.5). */
@Serializable data class ViewDepartment(val nodeId: String = "", val name: String = "", val manager: String = "", val state: String = "", val round: Int = 0, val finishedAt: String = "", val after: ViewAfter? = null)

@Serializable data class WaitReply(val id: String = "", val label: String = "", val hint: String = "")

/**
 * One thing the run waits on the person for. [kind]: permission, ask, secret,
 * cap, crash, finish, pc-away. [head] and [why] are the server's ready-made
 * sentences (DIRECTOR-DECISIONS 2); the card builds them only when absent.
 */
@Serializable data class WaitItem(
    val kind: String = "",
    val id: String = "",
    val title: String = "",
    val head: String = "",
    val mono: String = "",
    val sub: String = "",
    val who: String = "",
    val dept: String = "",
    val passedBy: String = "",
    val why: String = "",
    val cwd: String = "",
    val canRule: Boolean? = null,
    val secret: Boolean = false,
    val tokenId: String = "",
    val nodeId: String = "",
    /** An Ask's branch: where it waits ({ home, id, name }, or only its name as a plain string). */
    @Serializable(with = WaitBranchSerializer::class) val branch: WaitBranch? = null,
    val prompt: String = "",
    val replies: List<WaitReply> = emptyList(),
    /** Ask me offers "Something else" / Skip only when set (DIRECTOR-DECISIONS 3). */
    val other: Boolean = false,
    val skip: Boolean = false,
    val action: String = "",
    val label: String = "",
    val workerId: String = "",
    /** The Director's own request, waiting in its chat (UAT WC-9): answered once; its docked chat leaves it out of the band. */
    val own: Boolean = false,
    /** The rule "For this run" adds. */
    val rule: String = "",
) {
    /** One card per thing: a permission by id, an ask by token, the rest by kind and id or title. */
    val key get() = when (kind) {
        "permission" -> "p:$id"
        "ask" -> "a:${tokenId.ifEmpty { nodeId }}"
        else -> "$kind:${id.ifEmpty { title }}"
    }
}

/** Where an Ask waits: the branch [id] of [home], named [name]. */
@Serializable data class WaitBranch(val home: String = "", val id: String = "", val name: String = "")

/** [WaitBranch] from either form a server sends: the object, or a plain string (its name), as the web reads both (UAT F190). */
internal object WaitBranchSerializer : kotlinx.serialization.json.JsonTransformingSerializer<WaitBranch>(WaitBranch.serializer()) {
    override fun transformDeserialize(element: JsonElement): JsonElement = if (element is JsonPrimitive) JsonObject(mapOf("name" to element)) else element
}

@Serializable data class RunView(
    /** The run's short id ("r7"), the server's (UAT WC-1): every client shows it as it comes. */
    val short: String = "",
    val line: String = "",
    /** "", warn or bad. */
    val lineTone: String = "",
    /** Somebody is at work on a step right now; false while only a Wait, an Ask me or a permission is out. Null: an older server. */
    val working: Boolean? = null,
    val figures: RunFigures = RunFigures(),
    val tree: List<ViewRow> = emptyList(),
    val out: List<ViewOut> = emptyList(),
    val returns: List<ViewReturn> = emptyList(),
    val waiting: List<WaitItem> = emptyList(),
    val departments: List<ViewDepartment> = emptyList(),
)
