package mv.obitech.crundi.api

import mv.obitech.crundi.api.model.Worktree
import mv.obitech.crundi.api.model.WorktreePruned
import mv.obitech.crundi.api.model.WorktreeList
import mv.obitech.crundi.api.model.WorktreeRemovePlan

/**
 * Worktrees under each project (docs/build/next-4.md B and C), owner only, on a server with [mv.obitech.crundi.api.model.Worktrees.CAP].
 * Without it nothing here is called. Errors are [ApiException]s with the server's words; Remove's `stale` (409) carries
 * the new list in its body ([staleList]).
 */
class WorktreesApi internal constructor(private val rpc: Rpc) {
    /**
     * A project's worktrees; [since] its last `rev`: unchanged answers [WorktreeList.same]. [worktree]: that one is read
     * again and the others kept (step 3: an event that names it, its menu opening); the answer is the whole list.
     */
    suspend fun list(project: String, since: String? = null, worktree: String? = null): WorktreeList =
        rpc.read(rpc.get("/api/worktrees", mapOf("project" to project, "since" to since?.ifEmpty { null }, "worktree" to worktree?.ifEmpty { null })), null)

    /** New worktree…: [branch] new or existing, from [from] (HEAD when null). Answers the new one. */
    suspend fun create(project: String, branch: String, from: String? = null): Worktree =
        rpc.read(rpc.post(DO, mapOf("act" to "create", "project" to project, "branch" to branch, "from" to from?.trim()?.ifEmpty { null }), slow = true), "worktree")

    /**
     * Clean up: `git worktree prune`; [force], the gone ones the person was shown and agreed to lose the commits of
     * (step 3, F58: never `true`): any other that holds commits is kept. Answers the ones kept (`kept` [{alias, name,
     * loose}]), and what was cleared, closed and deleted with them (`cleared`, `closed`, `services`).
     */
    suspend fun prune(project: String, force: List<String> = emptyList()): WorktreePruned =
        rpc.read(rpc.post(DO, linkedMapOf<String, Any?>("act" to "prune", "project" to project).apply { if (force.isNotEmpty()) put("force", force) }, slow = true), null)

    /** What Remove would do. */
    suspend fun removePlan(alias: String): WorktreeRemovePlan = rpc.read(rpc.get("/api/worktrees/remove", mapOf("alias" to alias)), null)

    /** Remove, as [plan] listed it, with the person's choice for the branch. True when its branch went (`branchDeleted`). */
    suspend fun remove(alias: String, plan: WorktreeRemovePlan, deleteBranch: Boolean): Boolean =
        rpc.post(DO, plan.body(alias, deleteBranch), slow = true)["branchDeleted"].let { b -> b is kotlinx.serialization.json.JsonPrimitive && (b.content == "true" || (b.isString && b.content.isNotEmpty())) }

    companion object {
        const val DO = "/api/worktrees/do"
        /** A Remove refused (`stale`, `confirm`, `unmerged`; 409): what it would do now, its `preview`, to list again. */
        fun staleList(e: ApiException): WorktreeRemovePlan? =
            e.body?.takeIf { it.str("code") in setOf("stale", "confirm", "unmerged") }?.get("preview")?.let { runCatching { CrundiJson.decodeFromJsonElement(WorktreeRemovePlan.serializer(), it) }.getOrNull() }
    }
}
