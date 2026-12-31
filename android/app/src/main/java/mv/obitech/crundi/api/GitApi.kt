package mv.obitech.crundi.api

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import mv.obitech.crundi.api.model.GitBlame
import mv.obitech.crundi.api.model.GitCommitDetail
import mv.obitech.crundi.api.model.GitCommitInfo
import mv.obitech.crundi.api.model.GitCompare
import mv.obitech.crundi.api.model.GitConflict
import mv.obitech.crundi.api.model.GitConflicts
import mv.obitech.crundi.api.model.GitDiff
import mv.obitech.crundi.api.model.GitError
import mv.obitech.crundi.api.model.GitFileDiff
import mv.obitech.crundi.api.model.GitFileHistory
import mv.obitech.crundi.api.model.GitGraphPage
import mv.obitech.crundi.api.model.GitLog
import mv.obitech.crundi.api.model.GitOp
import mv.obitech.crundi.api.model.GitPreview
import mv.obitech.crundi.api.model.GitRefs
import mv.obitech.crundi.api.model.GitRepos
import mv.obitech.crundi.api.model.GitStashes
import mv.obitech.crundi.api.model.GitStatus

/**
 * Git of a project (build spec 7b, section 3), moved out of WorkspaceApi.kt.
 *
 * Every route takes the project's alias and, on a server with [Caps.REPOS], `repo`: the repository's path
 * under the project with "/" ("" or null is the root). `repo` is never sent to an older server, which would
 * ignore it and act on the root: callers pass null there (GitTabStore does). `worktree` is in the routes but
 * nothing sends it yet.
 *
 * Today's routes ([status], [diff], [stage], [unstage], [stageHunk], [discard], [commit], [push], [pull], [log],
 * [show]) answer as they did, so today's screen and an older server keep working.
 */
class GitApi internal constructor(private val rpc: Rpc) {

    /** The two capabilities of 3.1 (src/client-version.js). */
    object Caps {
        /** GET /api/git/repos, and `repo` on every route. */
        const val REPOS = "git-repos"
        /** The graph, refs, stash, compare, history, blame, conflicts, and POST /api/git/do, preview, cancel. */
        const val GRAPH = "git-graph"
        /** The act `commit` of POST /api/git/do: a commit whose hook runs long can be cancelled. Without it: POST /api/git/commit. */
        const val COMMIT_ACT = "git-commit-act"
        /** `stash-save` takes `what` ("staged" | "unstaged") and `files`: a part of the changes is stashed alone. */
        const val STASH_PARTS = "git-stash-parts"
    }

    private fun q(project: String, repo: String?, vararg more: Pair<String, String?>): Map<String, String?> =
        linkedMapOf("project" to project, "repo" to repo).apply { more.forEach { put(it.first, it.second) } }

    private fun body(project: String, repo: String?, vararg more: Pair<String, Any?>): LinkedHashMap<String, Any?> =
        linkedMapOf<String, Any?>("project" to project, "repo" to repo).apply { more.forEach { put(it.first, it.second) } }

    // ─── Reads ───

    /** Every repository of the project (G1). [since] the last `rev`: unchanged answers [GitRepos.same]. [fresh] skips the 60 s cache. */
    suspend fun repos(project: String, since: String? = null, fresh: Boolean = false): GitRepos =
        rpc.read(rpc.get("/api/git/repos", mapOf("project" to project, "since" to since, "fresh" to if (fresh) "1" else null)), null)

    /** Branch, changed files, ahead/behind (and on a new server the repository's entry). Not a repo: ApiException with the server's words. */
    suspend fun status(project: String, repo: String? = null, since: String? = null): GitStatus =
        rpc.read(rpc.get("/api/git/info", q(project, repo, "since" to since)), null)

    /** Today's diff: the unified patch and both whole versions. */
    suspend fun diff(project: String, file: String, staged: Boolean): GitDiff =
        rpc.read(rpc.get("/api/git/diff", mapOf("project" to project, "file" to file, "cached" to if (staged) "1" else "0")), null)

    /**
     * A file's diff in parts (3.4). [of]: "work" (against what is staged), "index" (staged against HEAD),
     * "commit:<hash>[:<parent>]", "range:<a>..<b>" or "stash:<hash>". [whole] asks context=all; [full] past
     * the 5,000-line cut; [from] the old name of a rename.
     */
    suspend fun diffParts(project: String, repo: String?, file: String, of: String, whole: Boolean = false, from: String? = null, full: Boolean = false): GitFileDiff =
        rpc.read(rpc.get("/api/git/diff", q(project, repo, "file" to file, "parts" to "1", "of" to of, "context" to if (whole) "all" else "3", "from" to from, "full" to if (full) "1" else null)), null)

    /** The branch's history, newest first: [limit] commits after skipping [skip] (the older server's History). */
    suspend fun log(project: String, limit: Int = 50, skip: Int = 0, repo: String? = null): GitLog =
        rpc.read(rpc.get("/api/git/log", q(project, repo, "limit" to limit.toString(), "skip" to skip.toString())), null)

    /** One commit: message, files with line counts, and its patch (cut at 400 KB, see [GitCommitDetail.truncated]). */
    suspend fun show(project: String, hash: String, repo: String? = null): GitCommitDetail =
        rpc.read(rpc.get("/api/git/show", q(project, repo, "hash" to hash)), "commit")

    /** One commit without its patch (G7); a stash's hash works too. [against]: a merge's other parent, whose files are listed then (a server that knows it says so in the answer). */
    suspend fun commitInfo(project: String, repo: String?, hash: String, against: String? = null): GitCommitInfo =
        rpc.read(rpc.get("/api/git/show", q(project, repo, "hash" to hash, "parts" to "1", "against" to against)), "commit")

    /**
     * A page of the graph (G6): [limit] rows (at most 300) from [cursor]; [refs] only these; [search] a flat
     * list. Refs that moved since the cursor: [GitStale] (start again from the top).
     */
    suspend fun graph(project: String, repo: String?, limit: Int = 100, cursor: String? = null, refs: List<String> = emptyList(), search: String? = null): GitGraphPage =
        staleAware { rpc.read(rpc.get("/api/git/graph", q(project, repo, "limit" to limit.toString(), "cursor" to cursor, "refs" to refs.takeIf { it.isNotEmpty() }?.joinToString(","), "q" to search?.takeIf { it.isNotBlank() })), null) }

    suspend fun refs(project: String, repo: String?): GitRefs = rpc.read(rpc.get("/api/git/refs", q(project, repo)), null)

    suspend fun stashes(project: String, repo: String?): GitStashes = rpc.read(rpc.get("/api/git/stash", q(project, repo)), null)

    suspend fun compare(project: String, repo: String?, from: String, to: String): GitCompare =
        rpc.read(rpc.get("/api/git/compare", q(project, repo, "from" to from, "to" to to)), null)

    suspend fun fileHistory(project: String, repo: String?, file: String, cursor: String? = null): GitFileHistory =
        rpc.read(rpc.get("/api/git/file-history", q(project, repo, "file" to file, "cursor" to cursor)), null)

    suspend fun blame(project: String, repo: String?, file: String, rev: String? = null, start: Int = 1, count: Int = 500): GitBlame =
        rpc.read(rpc.get("/api/git/blame", q(project, repo, "file" to file, "rev" to rev, "start" to start.toString(), "count" to count.toString())), null)

    suspend fun conflicts(project: String, repo: String?): GitConflicts = rpc.read(rpc.get("/api/git/conflicts", q(project, repo)), null)

    suspend fun conflict(project: String, repo: String?, file: String): GitConflict = rpc.read(rpc.get("/api/git/conflict", q(project, repo, "file" to file)), null)

    /** A running or finished operation (a phone back from sleep asks this; it never sends the act again). */
    suspend fun op(id: String): GitOp = rpc.read(rpc.get("/api/git/op", mapOf("id" to id)), "op")

    // ─── Today's writes ───

    suspend fun stage(project: String, files: List<String>, repo: String? = null) { rpc.post("/api/git/stage", body(project, repo, "files" to files)) }
    suspend fun unstage(project: String, files: List<String>, repo: String? = null) { rpc.post("/api/git/unstage", body(project, repo, "files" to files)) }
    /** Stage part of a file: [patch] is a unified diff of the hunk (git apply --cached). The older server's way; a new one takes the act `lines`. */
    suspend fun stageHunk(project: String, patch: String) { rpc.post("/api/git/stageHunk", mapOf("project" to project, "patch" to patch)) }
    /** Throw away a file's changes (an untracked file is deleted). The older server's way; a new one takes the act `discard`. */
    suspend fun discard(project: String, file: String) { rpc.post("/api/git/discard", mapOf("project" to project, "file" to file)) }
    /** A commit runs the hooks, which can take long: the slow read limit, so a slow hook is not "the server cannot be reached" (A26). */
    suspend fun commit(project: String, message: String, repo: String? = null) { rpc.post("/api/git/commit", body(project, repo, "message" to message), slow = true) }
    suspend fun push(project: String) { rpc.post("/api/git/push", mapOf("project" to project), slow = true) }
    /** Answers git's output. */
    suspend fun pull(project: String): String = rpc.post("/api/git/pull", mapOf("project" to project), slow = true).str("output") ?: ""

    // ─── A collaborator's own two (3.6): the web's top bar has them, the Git tab has them on both clients ───

    /** Push your branch (POST /api/collab/push): the server builds the refspec from the invitation. Answers the branch's name. */
    suspend fun collabPush(project: String): String = rpc.post("/api/collab/push", mapOf("project" to project), slow = true).str("branch").orEmpty()

    /** Ask the owner to merge (POST /api/collab/request, kind merge) with an optional [note]. A conflict foreseen answers its words. */
    suspend fun collabAskMerge(project: String, note: String) { rpc.post("/api/collab/request", mapOf("kind" to "merge", "project" to project, "message" to note), slow = true) }

    // ─── Acts (3.3) ───

    /**
     * POST /api/git/do: [act] with its [args], and [token] when answering a question. It answers when finished,
     * or after 2 s with the operation running; see [GitDo] for every outcome. Never sent again by itself.
     */
    suspend fun act(project: String, repo: String?, act: String, args: Map<String, Any?> = emptyMap(), token: String? = null): GitDo =
        answerOf { rpc.post("/api/git/do", body(project, repo, "act" to act, "token" to token).apply { putAll(args) }, slow = true) }

    /** What [act] would do, changing nothing (the merge and rebase dialogs show it first). */
    suspend fun preview(project: String, repo: String?, act: String, args: Map<String, Any?> = emptyMap()): GitPreview =
        rpc.read(rpc.post("/api/git/preview", body(project, repo, "act" to act).apply { putAll(args) }), "preview")

    /** Stop a fetch, pull or push. False when it cannot be (too late, or not one that stops). */
    suspend fun cancel(id: String): Boolean = runCatching { rpc.post("/api/git/cancel", mapOf("id" to id)) }.isSuccess

    private suspend fun <T> staleAware(block: suspend () -> T): T = try { block() } catch (e: ApiException) {
        if (e.body?.str("code") == "stale") throw GitStale(e.message) else throw e
    }

    private suspend fun answerOf(block: suspend () -> JsonObject): GitDo {
        val o = try { block() } catch (e: ApiException) {
            val b = e.body
            // 400, 403, 404 without our shape: not this server's acts, or not allowed.
            if (b == null || b["code"] == null) return if (e.notFound) GitDo.Unsupported else GitDo.Failed(GitError(e.message, if (e.offline) "network" else "git"), e.status)
            return failed(b, e.status)
        }
        val op = o["op"]?.let { runCatching { CrundiJson.decodeFromJsonElement<GitOp>(it) }.getOrNull() }
        val rev = o.str("rev")
        return when {
            op == null -> GitDo.Done(null, rev, o.str("said"))
            op.running -> GitDo.Running(op, rev)
            op.state == "done" -> GitDo.Done(op, rev)
            op.error?.code == "conflict" -> GitDo.Conflict(op.error, op)
            else -> GitDo.Failed(op.error ?: GitError(op.said.ifEmpty { "Cancelled" }, if (op.state == "cancelled") "cancelled" else "git"), 200, op)
        }
    }

    private fun failed(b: JsonObject, status: Int): GitDo {
        val err = runCatching { CrundiJson.decodeFromJsonElement<GitError>(b) }.getOrElse { GitError(b.str("error").orEmpty(), b.str("code") ?: "git") }
        return when (err.code) {
            "confirm" -> err.preview?.let { GitDo.Confirm(it) } ?: GitDo.Failed(err, status)
            "stale" -> err.preview?.let { GitDo.Stale(it) } ?: GitDo.Failed(err, status)
            "conflict" -> GitDo.Conflict(err)
            else -> GitDo.Failed(err, status)
        }
    }
}

/** The graph's refs moved since its cursor: start again from the top, keeping the place by the first visible commit. */
class GitStale(message: String) : Exception(message)

/** Every way POST /api/git/do can end. One path for the client: do, ask if told to, do again with the token. */
sealed interface GitDo {
    /** Finished; [op] carries `said` for a toast (none on a quick act), or the answer's own [said] (a stash of a part). */
    data class Done(val op: GitOp?, val rev: String?, val said: String? = null) : GitDo {
        /** What to toast: the op's words, else the answer's. */
        val words get() = op?.said?.takeIf { it.isNotEmpty() } ?: said?.takeIf { it.isNotEmpty() }
    }
    /** Still running after 2 s: follow it by `git-op` events or [GitApi.op]. */
    data class Running(val op: GitOp, val rev: String?) : GitDo
    /** It would lose something: ask with [preview], then send the same body with its token. */
    data class Confirm(val preview: GitPreview) : GitDo
    /** What was asked changed: the open question takes this [preview] in place and says so. */
    data class Stale(val preview: GitPreview) : GitDo
    /** The merge or rebase stopped on conflicts: not an error on screen, the conflicts view opens. [op] when it ran as one. */
    data class Conflict(val error: GitError, val op: GitOp? = null) : GitDo
    /** A failure in the server's words (4.1), shown where it happened. */
    data class Failed(val error: GitError, val status: Int = 200, val op: GitOp? = null) : GitDo
    /** An older server: "This server does not support it yet. Update the server to use it". */
    data object Unsupported : GitDo
}

/** The words of 3.1 for a view or act an older server lacks. */
const val GIT_UNSUPPORTED = "This server does not support it yet. Update the server to use it"
