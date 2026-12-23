package mv.obitech.crundi.api.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

// ─── What Crundi keeps on a PC, and cleaning it up (capability "worker-storage") ───
// POST /api/workers {action:"worker-storage" | "worker-storage-status" | "worker-storage-clean", id, ...}
// (specs/workers-protocol.md, "Storage"; src/workers-storage.js). The same answer comes again as
// {type:"worker-storage", id, storage} on the UI websocket and the SSE event "worker-storage".
// Everything has a default: an older server or PC app leaves parts out. The example data both clients test
// against is scripts/fixtures/workers-storage-ui.json.

/** The PC's disk where its work folder is, in bytes (a cleanup's may carry a fraction). */
@Serializable data class StorageDisk(val free: Double = 0.0, val total: Double = 0.0)

/** A live factory run that holds a chat's folder. */
@Serializable data class StorageFactory(val run: String = "", val name: String = "", val alive: Boolean = false)

/**
 * One copy of a project on the PC: the shared clone ("clone"), the jobs' copy ("jobs") or a chat's folder
 * ("chat"). [work]: "no", "yes" (not brought back) or "unknown", with [why]. [known] false: a chat the server has
 * no record of. [state] of a chat: running, parked, over or unknown. [usedAt] in ms.
 */
@Serializable
data class StorageCopy(
    val id: String = "",
    val kind: String = "",
    val chat: String? = null,
    val project: String = "",
    val source: String = "",
    val folder: String = "",
    val bytes: Long = 0,
    val files: Long = 0,
    val cacheBytes: Long = 0,
    val caches: List<String> = emptyList(),
    val usedAt: Long = 0,
    val inUse: Boolean = false,
    val work: String = "no",
    val why: String = "",
    val known: Boolean = true,
    /** A clone's: how many chat folders were made from it. */
    val chats: Int = 0,
    val title: String = "",
    val state: String = "",
    val factory: StorageFactory? = null,
    /** The scan stopped before it had measured all of it. */
    val partial: Boolean = false,
)

/** The worker's own files (pieces of pulls, spools, records, job logs). */
@Serializable data class StorageTemp(val id: String = "", val what: String = "", val bytes: Long = 0, val files: Long = 0)

/** A storage report: when it was made ([at], ms), how long it took, the disk, Crundi's [total], the copies. */
@Serializable
data class StorageReport(
    val at: JsonElement? = null,
    val tookMs: Long? = null,
    val workDir: String = "",
    /** The scan stopped at its limit (400,000 files or 20 seconds). */
    val partial: Boolean = false,
    val disk: StorageDisk? = null,
    val total: Long? = null,
    val copies: List<StorageCopy> = emptyList(),
    val temp: List<StorageTemp> = emptyList(),
) {
    val atMs: Long get() = timeMs(at)
}

/** A scan: running, done or failed. */
@Serializable
data class StorageScan(val req: String = "", val state: String = "", val startedAt: JsonElement? = null, val endedAt: JsonElement? = null, val error: String = "")

/** One item of a cleanup. [action]: delete, caches or temp. [refused]: in-use, work, work-unknown, has-chats, not-found or busy. */
@Serializable
data class CleanResult(
    val id: String = "",
    val action: String = "",
    val ok: Boolean = false,
    val freed: Long = 0,
    val files: Long = 0,
    /** Files that could not be removed, with [errors] naming some. */
    val failed: Int = 0,
    val errors: List<String> = emptyList(),
    val refused: String = "",
    val error: String = "",
    val title: String = "",
    val project: String = "",
)

@Serializable data class CleanAskedCaches(val copies: List<String> = emptyList(), val all: Boolean = false, val own: Boolean = false)

/** What the cleanup was asked to do. */
@Serializable data class CleanAsked(val copies: List<String> = emptyList(), val confirm: List<String> = emptyList(), val caches: CleanAskedCaches? = null)

/** A cleanup under way or how it ended; [disk] after it. */
@Serializable
data class StorageClean(
    val req: String = "",
    val state: String = "",
    val startedAt: JsonElement? = null,
    val endedAt: JsonElement? = null,
    val error: String = "",
    val results: List<CleanResult> = emptyList(),
    val freed: Long = 0,
    val asked: CleanAsked? = null,
    val disk: StorageDisk? = null,
) {
    val running: Boolean get() = state == "running"
}

/**
 * The storage status of one PC: its last [report] (with [reportAt]), the [scan] and the [clean] under way or last
 * done. [supported] false or [needsUpdate]: the PC app is too old ([note] says so). A refused ask carries [error]
 * (with [offline] or [busy] when that is why), and the report it had.
 */
@Serializable
data class WorkerStorage(
    val worker: String = "",
    val name: String = "",
    val online: Boolean = false,
    val supported: Boolean? = null,
    val report: StorageReport? = null,
    val reportAt: JsonElement? = null,
    val scan: StorageScan? = null,
    val clean: StorageClean? = null,
    val needsUpdate: Boolean = false,
    val note: String = "",
    val error: String = "",
    val offline: Boolean = false,
    val busy: Boolean = false,
) {
    val reportAtMs: Long get() = timeMs(reportAt)
    val scanning: Boolean get() = scan?.state == "running"
    val cleaning: Boolean get() = clean?.running == true
}
