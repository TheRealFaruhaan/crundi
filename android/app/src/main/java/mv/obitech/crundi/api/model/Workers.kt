package mv.obitech.crundi.api.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

// ─── Workers (capability "workers"; specs/workers-protocol.md) ───
// GET /api/workers answers { workers:[...], codes:[{code,expiresAt}] }.
// Everything has a default: the server adds fields freely and an older one
// leaves some out. Times may come as epoch ms or as ISO text; [timeMs]
// (State.kt) reads either.

@Serializable data class WorkerCpu(val model: String = "", val cores: Int = 0, val threads: Int = 0)

@Serializable data class WorkerGpu(val vendor: String = "", val name: String = "", val vramMb: Long? = null)

/** Of the worker's work folder. */
@Serializable data class WorkerDisk(val path: String = "", val freeMb: Long = 0, val totalMb: Long = 0)

@Serializable data class WorkerAllow(val chats: Boolean = false, val commands: Boolean = false)

/** What a worker says of its PC (the link's `info` frame). */
@Serializable
data class WorkerInfo(
    val os: String = "",
    val osVersion: String = "",
    val arch: String = "",
    val hostname: String = "",
    val cpu: WorkerCpu? = null,
    val ramMb: Long = 0,
    val ramFreeMb: Long = 0,
    val load: List<Double>? = null,
    val gpus: List<WorkerGpu> = emptyList(),
    val disk: WorkerDisk? = null,
    val workDir: String = "",
    val onBattery: Boolean? = null,
    val idleSec: Long? = null,
    /** Tool name to version, the found ones only (a non-text value beside them, like claudeLoggedIn, is skipped by [toolVersions]). */
    val tools: JsonObject = JsonObject(emptyMap()),
    val claudeLoggedIn: Boolean? = null,
    val allow: WorkerAllow? = null,
    val paused: Boolean = false,
) {
    /** The tools found with their versions, by name. */
    val toolVersions: List<Pair<String, String>>
        get() = tools.entries.mapNotNull { (k, v) -> (v as? JsonPrimitive)?.takeIf { it.isString }?.content?.let { k to it } }.sortedBy { it.first }

    /** RAM in whole GB, rounded down (as the ram:<n>g label). */
    val ramGb: Long get() = ramMb / 1024
}

/** One of the last log lines a worker sent (`log` frames). Read from either an object or a bare string. */
data class WorkerLogLine(val at: Long, val level: String, val text: String)

/** One event of a worker's history (joined, connected, renamed, paused, terminal opened...). */
data class WorkerEvent(val at: Long, val what: String, val fields: Map<String, String>)

private fun JsonObject.text(vararg keys: String): String? = keys.firstNotNullOfOrNull { k -> (this[k] as? JsonPrimitive)?.contentOrNull }

fun workerLogLine(e: JsonElement): WorkerLogLine? = when (e) {
    is JsonPrimitive -> e.contentOrNull?.let { WorkerLogLine(0, "info", it) }
    is JsonObject -> WorkerLogLine(timeMs(e["at"] ?: e["t"] ?: e["time"] ?: e["ts"]), e.text("level") ?: "info", e.text("text", "message", "msg").orEmpty())
    else -> null
}

fun workerEvent(e: JsonElement): WorkerEvent? {
    if (e is JsonPrimitive) return e.contentOrNull?.let { WorkerEvent(0, it, emptyMap()) }
    val o = e as? JsonObject ?: return null
    val timeKeys = setOf("at", "t", "time", "ts")
    val whatKeys = listOf("what", "event", "type", "kind")
    val whatKey = whatKeys.firstOrNull { (o[it] as? JsonPrimitive)?.isString == true }
    val fields = o.entries.filter { it.key !in timeKeys && it.key != whatKey && it.value is JsonPrimitive }
        .associate { it.key to ((it.value as JsonPrimitive).contentOrNull ?: "") }
    return WorkerEvent(timeMs(timeKeys.firstNotNullOfOrNull { o[it] }), whatKey?.let { o.text(it) }.orEmpty(), fields)
}

/** A worker, as GET /api/workers lists it. */
@Serializable
data class Worker(
    val id: String = "",
    val name: String = "",
    /** tray, headless, electron or native. */
    val kind: String = "",
    val version: String = "",
    /** How it updates: "self" (updates itself), "app" (with the PC app), or "" (not said; older servers). */
    val updates: String = "",
    val online: Boolean = false,
    val connectedSince: JsonElement? = null,
    val lastSeenAt: JsonElement? = null,
    val info: WorkerInfo? = null,
    /** Every label: those the server derives from info, and the owner's own. */
    val labels: List<String> = emptyList(),
    val customLabels: List<String> = emptyList(),
    val allowChats: Boolean = false,
    val allowCommands: Boolean = false,
    val paused: Boolean = false,
    /** Who paused it: "pc" (the tray) or the owner; null when not paused. */
    val pausedBy: String? = null,
    val createdAt: JsonElement? = null,
    val deviceId: String? = null,
    val logs: List<JsonElement> = emptyList(),
    /** Its key was revoked: the worker is kept but cannot link until it joins again. */
    val revoked: Boolean = false,
    /** Its link offers jobs (a phase-2 worker): it can run commands from chats. */
    val canRunJobs: Boolean = false,
    /** Running a job now. */
    val busy: Boolean = false,
    /** Jobs wait while the PC runs on battery. Null on older servers (the setting is hidden then). */
    val notOnBattery: Boolean? = null,
    /** Jobs start only after the PC has been idle this many minutes (0: any time). Null on older servers. */
    val onlyWhenAwayMin: Int? = null,
) {
    val title: String get() = name.ifEmpty { id }
    val connectedMs: Long get() = timeMs(connectedSince)
    val lastSeenMs: Long get() = timeMs(lastSeenAt)
    val createdMs: Long get() = timeMs(createdAt)
    /** The labels the server worked out, without the owner's own. */
    val derivedLabels: List<String> get() = labels.filter { it !in customLabels }
    val logLines: List<WorkerLogLine> get() = logs.mapNotNull(::workerLogLine)
}

/** The files a job sent back to the server. */
@Serializable data class WorkerJobArtifacts(val path: String = "", val bytes: Long = 0, val count: Int = 0, val expired: Boolean = false)

/** What was copied to the PC before a job ran. */
@Serializable data class WorkerJobCopy(val files: Int = 0, val sent: Int = 0, val bytes: Long = 0, val removed: Int = 0)

/**
 * A job: a command a chat ran on a worker (worker_run). As the server's
 * src/workers-jobs.js view(); [tail] only from action "job-log".
 */
@Serializable
data class WorkerJob(
    val job: String = "",
    val worker: String? = null,
    val workerId: String? = null,
    val project: String? = null,
    val command: String = "",
    val source: String? = null,
    val branch: String? = null,
    val commit: String? = null,
    val cwd: String = "",
    /** starting, preparing, running, collecting, done, failed, cancelled, refused, lost or error. */
    val state: String = "",
    val running: Boolean = false,
    val phase: String? = null,
    val detail: String? = null,
    /** The PC went away while it ran. */
    val offline: Boolean = false,
    val exitCode: Int? = null,
    val durationMs: Long? = null,
    val timedOut: Boolean? = null,
    val cancelled: Boolean? = null,
    val createdAt: JsonElement? = null,
    val startedAt: JsonElement? = null,
    val endedAt: JsonElement? = null,
    val logBytes: Long = 0,
    val log: String? = null,
    val artifacts: WorkerJobArtifacts? = null,
    val copy: WorkerJobCopy? = null,
    val notes: List<String> = emptyList(),
    val error: String = "",
    val tail: String? = null,
) {
    val createdMs: Long get() = timeMs(createdAt)
    val startedMs: Long get() = timeMs(startedAt)
    val endedMs: Long get() = timeMs(endedAt)
}

@Serializable data class WorkerJobs(val jobs: List<WorkerJob> = emptyList())

@Serializable data class WorkerJobAnswer(val job: WorkerJob? = null)

/** A join code: 8 characters, single use, 10 minutes. */
@Serializable
data class WorkerCode(val code: String = "", val expiresAt: JsonElement? = null) {
    val expiresMs: Long get() = timeMs(expiresAt)
}

@Serializable
data class WorkersOverview(val workers: List<Worker> = emptyList(), val codes: List<WorkerCode> = emptyList())

/** The history of one worker: whichever array the answer carries ("history", "events", "entries", "log" or "items"). */
fun workerHistory(answer: JsonObject): List<WorkerEvent> {
    val arr = listOf("history", "events", "entries", "log", "items").firstNotNullOfOrNull { answer[it] as? JsonArray } ?: return emptyList()
    return arr.mapNotNull(::workerEvent).sortedByDescending { it.at }
}

/** Custom labels as the owner types them: comma separated, [a-z0-9:._-], up to 20. Null with the reason when one is not allowed. */
fun parseWorkerLabels(text: String): Pair<List<String>?, String?> {
    val parts = text.split(',').map { it.trim().lowercase() }.filter { it.isNotEmpty() }.distinct()
    val bad = parts.firstOrNull { !WORKER_LABEL.matches(it) }
    return when {
        bad != null -> null to "\"$bad\" is not a label: use a-z, 0-9 and : . _ - only, up to 40 characters."
        parts.size > 20 -> null to "Up to 20 labels."
        else -> parts to null
    }
}

private val WORKER_LABEL = Regex("^[a-z0-9:._-]{1,40}$")

/** How a worker updates, in words ("updates itself", "updates with the PC app"); "" when not said. */
fun workerUpdatesWords(updates: String): String = when (updates) { "self" -> "updates itself"; "app" -> "updates with the PC app"; else -> "" }

/** A PC a new chat may run on now (POST /api/workers chat-places): online, chats allowed, claude there. */
@Serializable data class ChatPlace(val id: String = "", val name: String = "", val where: String = "") {
    val title: String get() = name.ifEmpty { id }
}

@Serializable data class ChatPlaces(val places: List<ChatPlace> = emptyList())

/** POST /api/workers chat-pull: where a PC chat's changes landed ([branch] empty for a folder that is not a git repo). */
@Serializable data class ChatPull(val branch: String = "", val worktree: String = "", val head: String = "") {
    /** What the chat says once they are back (the web's toast). */
    val words: String get() = "Changes brought back" + (if (branch.isNotEmpty()) " on branch $branch" else "") + (if (worktree.isNotEmpty()) " ($worktree)" else "")
}

// ─── "Bring changes back", looked at first and in the background (capability "pc-pull") ───
// specs/workers-protocol.md, "Bringing work back: look, choose, cancel". Every
// field has a default: a server that sends less, or more, is read all the same.

/** One line of the preview: a file, or a folder standing for all in it ([dir]; a cache folder is always one). */
@Serializable data class PullRow(
    val path: String = "",
    val size: Long = 0,
    /** "added" | "changed" | "removed" (on the PC). */
    val status: String = "changed",
    val dir: Boolean = false,
    /** A folder's files. */
    val files: Int = 0,
    val cache: Boolean = false,
    /** 10 MB or more. */
    val large: Boolean = false,
    /** As the person last chose (a cache starts unticked). */
    val ticked: Boolean = true,
) {
    val removed: Boolean get() = status == "removed"
    /** How many files this row stands for. */
    val count: Int get() = if (dir) files else 1
    /** What it weighs when it comes (a removal is a change, not bytes). */
    val weight: Long get() = if (removed) 0 else size
}

/** The commits of a git chat: they come whole. [bytes] null when the PC's git cannot say. */
@Serializable data class PullCommits(val count: Int = 0, val bytes: Long? = null)
/** What did not fit the list: it comes with the pull, it is only not listed. */
@Serializable data class PullMore(val files: Int = 0, val bytes: Long = 0)

/** Where the work lands on the server: a review branch ([kind] "branch") or a folder beside a project without git ("folder"). */
@Serializable data class PullDestination(
    val kind: String = "",
    val branch: String = "",
    /** ".crundi/pc-changes/<chat>/" for a folder. */
    val rel: String = "",
    /** The folder on the server (a branch: its worktree). */
    val path: String = "",
    val project: String = "",
) {
    val isBranch: Boolean get() = kind == "branch"
}

/** POST /api/workers chat-pull-preview. [supported] false: the PC's worker is too old to say ([reason]). */
@Serializable data class PullPreview(
    val supported: Boolean = true,
    val pc: String = "",
    val source: String = "",
    val nothing: Boolean = false,
    val commits: PullCommits? = null,
    val rows: List<PullRow> = emptyList(),
    val more: PullMore? = null,
    val destination: PullDestination? = null,
    val reason: String = "",
)
@Serializable data class PullPreviewAnswer(val preview: PullPreview? = null)

/** How a pull ended. */
@Serializable data class PullResult(
    val ok: Boolean = false,
    val nothing: Boolean = false,
    val cancelled: Boolean = false,
    /** The whole sentence ("Brought back 12 files, 3.4 MB, to branch pc/pc/1a2b3c4d."). */
    val text: String = "",
    val error: String = "",
    /** "Left on <PC>: 2 files, 141 MB." or "". */
    val leftText: String = "",
    val destination: PullDestination? = null,
)

/** A "bring back" on the server: how far it is, or how it ended. [state] "idle" when the server knows of none. */
@Serializable data class PcPullRun(
    val id: String = "",
    val chat: String = "",
    val pc: String = "",
    /** "running" | "applying" | "done" | "failed" | "cancelled" | "idle". */
    val state: String = "",
    val receivedBytes: Long = 0,
    /** 0: the PC's worker does not say how much is coming (an older one). */
    val totalBytes: Long = 0,
    /** -1: not said. */
    val files: Int = -1,
    val canCancel: Boolean = false,
    val result: PullResult? = null,
) {
    /** Still arriving, or being put in place. */
    val going: Boolean get() = state == "running" || state == "applying"
    val applying: Boolean get() = state == "applying"
    val idle: Boolean get() = state == "idle" || state.isEmpty()
}
@Serializable data class PullAnswer(val pull: PcPullRun? = null, val joined: Boolean = false)

