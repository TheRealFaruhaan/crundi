package mv.obitech.crundi.api

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import mv.obitech.crundi.api.model.ChatPlace
import mv.obitech.crundi.api.model.ChatPlaces
import mv.obitech.crundi.api.model.ChatPull
import mv.obitech.crundi.api.model.PcPullRun
import mv.obitech.crundi.api.model.PullAnswer
import mv.obitech.crundi.api.model.PullPreview
import mv.obitech.crundi.api.model.PullPreviewAnswer
import mv.obitech.crundi.api.model.WorkerCode
import mv.obitech.crundi.api.model.WorkerEvent
import mv.obitech.crundi.api.model.WorkerJob
import mv.obitech.crundi.api.model.WorkerJobAnswer
import mv.obitech.crundi.api.model.WorkerJobs
import mv.obitech.crundi.api.model.WorkerStorage
import mv.obitech.crundi.api.model.WorkersOverview
import mv.obitech.crundi.api.model.workerHistory

/**
 * Workers, the owner's PCs working for this server (capability
 * [CAPABILITY]; specs/workers-protocol.md, "Server HTTP API"). Owner only:
 * a collaborator gets 403. The server pushes `{type:"workers"}` on the UI
 * websocket whenever anything changes ([CrundiClient.workerChanges]); the
 * screen then asks for the list again.
 */
class WorkersApi internal constructor(private val rpc: Rpc) {
    suspend fun list(): WorkersOverview = rpc.read(rpc.get(PATH), null)

    private suspend fun act(action: String, vararg fields: Pair<String, Any?>) =
        rpc.post(PATH, mapOf("action" to action, *fields))

    /** A join code for a new PC: 8 characters, single use, 10 minutes. */
    suspend fun code(): WorkerCode = rpc.read(act("code"), null)
    suspend fun rename(id: String, name: String) { act("rename", "id" to id, "name" to name) }
    /** Only what is given changes. [labels]: the owner's own labels, the whole list. */
    suspend fun set(
        id: String, allowChats: Boolean? = null, allowCommands: Boolean? = null, paused: Boolean? = null, labels: List<String>? = null,
        notOnBattery: Boolean? = null, onlyWhenAwayMin: Int? = null,
    ) {
        act(
            "set", "id" to id, "allowChats" to allowChats, "allowCommands" to allowCommands, "paused" to paused, "labels" to labels,
            "notOnBattery" to notOnBattery, "onlyWhenAwayMin" to onlyWhenAwayMin,
        )
    }
    /** Its key stops working; the worker is kept, shown as revoked. */
    suspend fun revoke(id: String) { act("revoke", "id" to id) }
    /** A new join code for a revoked worker, if the answer carries one. */
    suspend fun reissue(id: String): WorkerCode? {
        val a = act("reissue", "id" to id)
        return (a["code"] as? JsonPrimitive)?.contentOrNull?.let { rpc.read<WorkerCode>(a, null) }
    }
    suspend fun remove(id: String) { act("remove", "id" to id) }
    /** The worker's event log, newest first. */
    suspend fun history(id: String): List<WorkerEvent> = workerHistory(act("history", "id" to id))

    /**
     * The worker's jobs (commands chats ran on it), newest first. Null when
     * the server has no jobs yet (a phase-1 server answers "Unknown action.").
     */
    suspend fun jobs(id: String): List<WorkerJob>? = try {
        rpc.read<WorkerJobs>(act("jobs", "id" to id), null).jobs
    } catch (e: ApiException) {
        if (e.message.startsWith("Unknown action", ignoreCase = true)) null else throw e
    }
    /** One job with the last [tailBytes] of its output in [WorkerJob.tail]. */
    suspend fun jobLog(job: String, tailBytes: Int = JOB_TAIL): WorkerJob? =
        rpc.read<WorkerJobAnswer>(act("job-log", "job" to job, "tailBytes" to tailBytes), null).job
    suspend fun cancelJob(job: String): WorkerJob? = rpc.read<WorkerJobAnswer>(act("job-cancel", "job" to job), null).job

    // ─── What Crundi keeps on a PC, and cleaning it up (capability [STORAGE_CAPABILITY]) ───
    // Each answers at once; the fresh report and a cleanup's results follow as `worker-storage`
    // ([CrundiClient.workerStorage]). A refusal still says what the server knows: it is thrown as
    // [StorageRefused] with the status it carried (offline, needs an update, busy) and the last report.

    /** The last report and how the scan and the cleanup are going; with [scan] it starts a new measure first. */
    suspend fun storage(id: String, scan: Boolean = false): WorkerStorage =
        storageAnswer { act(if (scan) "worker-storage" else "worker-storage-status", "id" to id) }

    /**
     * Clean up: remove [copies] (those holding work only when also in [confirm], by their folder's name), the
     * finished chats' copies ([staleDays]: 0 any age, else not used for that many days; null: not asked), the caches
     * of [cacheCopies] (or of every copy with [allCaches]) and with [own] the worker's own files. The answer carries
     * the cleanup that started ([WorkerStorage.clean]).
     */
    suspend fun storageClean(
        id: String, copies: List<String> = emptyList(), confirm: List<String> = emptyList(), staleDays: Int? = null,
        cacheCopies: List<String>? = null, allCaches: Boolean = false, own: Boolean = false,
    ): WorkerStorage = storageAnswer {
        val caches: Map<String, Any?>? = when {
            allCaches -> mapOf("all" to true)
            cacheCopies != null || own -> mapOf("copies" to cacheCopies.orEmpty(), "own" to own.takeIf { it })
            else -> null
        }
        act(
            "worker-storage-clean", "id" to id,
            "copies" to copies.takeIf { it.isNotEmpty() }, "confirm" to confirm.takeIf { it.isNotEmpty() },
            "stale" to staleDays?.let { d -> if (d > 0) mapOf("finished" to true, "days" to d) else mapOf("finished" to true) },
            "caches" to caches,
        )
    }

    private suspend fun storageAnswer(ask: suspend () -> JsonObject): WorkerStorage = try {
        CrundiJson.decodeFromJsonElement(WorkerStorage.serializer(), ask())
    } catch (e: ApiException) {
        val body = e.body
        if (body == null || e.offline || e.signedOut) throw e
        val known = runCatching { CrundiJson.decodeFromJsonElement(WorkerStorage.serializer(), body) }.getOrNull() ?: throw e
        throw StorageRefused(e, known.copy(error = e.message))
    }

    /**
     * The PCs a new chat may run on now (the web's loadChatPlaces). Empty when
     * there are none, for a collaborator (403), and on a server without PC
     * chats ("Unknown action." or no /api/workers at all): the choice is not shown.
     */
    suspend fun chatPlaces(): List<ChatPlace> = try {
        rpc.read<ChatPlaces>(act("chat-places"), null).places.filter { it.where.startsWith("worker:") }
    } catch (e: ApiException) {
        if (e.offline || e.signedOut) throw e else emptyList()
    }

    /**
     * Bring a PC chat's changes back to the server now ("Bring changes back").
     * A server without it throws [ApiException] with [unsupported] true.
     */
    suspend fun pullChat(chat: String): ChatPull = try {
        rpc.read(act("chat-pull", "chat" to chat), null)
    } catch (e: ApiException) {
        if (unsupported(e)) throw ApiException(e.status, ErrorWords.NOT_SUPPORTED, e.body) else throw e
    }

    // ─── The same, looked at first and in the background (capability [PULL_CAPABILITY]) ───
    // The server answers each of these at once; how the pull goes comes over
    // the event stream ("pc-pull") and from [pullStatus].

    /** What a pull would bring, each row ticked as last chosen. Asks the PC: up to two minutes ([Rpc.post] slow). */
    suspend fun pullPreview(chat: String): PullPreview =
        rpc.read<PullPreviewAnswer>(rpc.post(PATH, mapOf("action" to "chat-pull-preview", "chat" to chat), slow = true), null).preview ?: PullPreview()
    /**
     * Start it. [leave]: what was unticked; [take]: the caches that were
     * ticked (both remembered by the server for the chat). [all]: everything,
     * for a PC whose worker cannot preview. Answers at once with the run; a
     * second start joins the one that is running.
     */
    suspend fun pullStart(chat: String, leave: List<String> = emptyList(), take: List<String> = emptyList(), all: Boolean = false): PcPullRun? =
        rpc.read<PullAnswer>(if (all) act("chat-pull-start", "chat" to chat, "all" to true) else act("chat-pull-start", "chat" to chat, "leave" to leave, "take" to take), null).pull
    /** How it is going, or how the last one ended; [PcPullRun.idle] when the server knows of none (it restarted). */
    suspend fun pullStatus(chat: String): PcPullRun = rpc.read<PullAnswer>(act("chat-pull-status", "chat" to chat), null).pull ?: PcPullRun(state = "idle")
    /** Call it off while it is arriving. Throws when nothing is arriving any more ([pullStatus] says what became of it). */
    suspend fun pullCancel(chat: String): PcPullRun? = rpc.read<PullAnswer>(act("chat-pull-cancel", "chat" to chat), null).pull

    companion object {
        /** The handshake's name for look, choose, progress and cancel (src/client-version.js CAPABILITIES). */
        const val PULL_CAPABILITY = "pc-pull"
        fun pullSupported(capabilities: Set<String>): Boolean = PULL_CAPABILITY in capabilities
        /** An older server: no such action, or no workers route at all. */
        fun unsupported(e: ApiException): Boolean =
            e.message.startsWith("Unknown action", ignoreCase = true) || ((e.notFound || e.status == 405) && e.message.trim().trimEnd('.').equals("Not found", ignoreCase = true))
        /** How much of a job's output the page shows: 64 KB, as the web. */
        const val JOB_TAIL = 65536
        const val PATH = "/api/workers"
        const val CAPABILITY = "workers"
        /** What Crundi keeps on each PC and cleaning it up (src/client-version.js CAPABILITIES). */
        const val STORAGE_CAPABILITY = "worker-storage"
        fun supported(capabilities: Set<String>): Boolean = CAPABILITY in capabilities
    }
}

/** A storage ask the server refused, with what it still knows ([storage]: its error, the last report, offline, busy). */
class StorageRefused(cause: ApiException, val storage: WorkerStorage) : Exception(cause.message, cause) {
    val status: Int = cause.status
}
