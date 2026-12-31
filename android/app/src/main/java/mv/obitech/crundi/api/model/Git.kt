package mv.obitech.crundi.api.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonEncoder
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put

/*
 * Git, as the server answers it: the shapes of build spec 7b, section 3,
 * field for field (docs/build/redesign-7b.md). Moved here out of Workspace.kt
 * with today's shapes (GitStatus, GitFile, GitDiff, GitCommit, GitLog,
 * GitCommitDetail), which stay as they were so an older server still reads.
 *
 * Every field has a default: an older server leaves the new ones out, and a
 * newer one may add more (CrundiJson ignores them).
 */

// ─── Today's shapes, with the new fields of 3.2 ───

/** One changed file. The same path can appear twice on an older server: once staged, once not. */
@Serializable
data class GitFile(
    val file: String,
    /** Porcelain XY code. */
    val xy: String = "",
    val staged: Boolean = false,
    /** added, deleted, renamed, modified, untracked, conflicted */
    val status: String = "modified",
    val add: Int? = null,
    val del: Int? = null,
    /** The old name of a rename. */
    val from: String? = null,
    /** A conflicted file's kind (2.6): both-modified, deleted-by-us, … */
    val conflict: String? = null,
    /** A submodule whose commit moved (2.4): a real change of the parent. */
    val submodule: Boolean = false,
    val binary: Boolean = false,
)

/**
 * GET /api/git/info: today's branch, files, ahead and behind, and on a server with `git-repos` one entry of
 * [GitRepos.repos] spread in (3.2). With `since` and nothing changed: [same] and [rev] only.
 */
@Serializable
data class GitStatus(
    val branch: String = "",
    val files: List<GitFile> = emptyList(),
    val ahead: Int = 0,
    val behind: Int = 0,
    /** Files past the 5,000 listed (2.4). */
    val more: Int = 0,
    val same: Boolean = false,
    val repo: String = "",
    val name: String = "",
    val dir: String = "",
    val kind: String = "root",
    val above: Boolean = false,
    val linkedTo: GitLinkedTo? = null,
    val rev: String? = null,
    val head: GitHead? = null,
    val upstream: GitUpstream? = null,
    val counts: GitCounts? = null,
    val stashes: Int = 0,
    val doing: GitDoing? = null,
    val worktrees: List<GitWorktree> = emptyList(),
    val op: GitOp? = null,
) {
    val staged get() = files.filter { it.staged }
    /** Every file that is not staged (today's screen lists conflicted ones here too). */
    val unstaged get() = files.filter { !it.staged }
    /** Changes (G3): not staged and not conflicted. */
    val changes get() = files.filter { !it.staged && it.status != "conflicted" }
    /** Conflicts (G3): one row each. */
    val conflicted get() = files.filter { it.status == "conflicted" }
}

/** GET /api/git/diff: the unified diff and both whole versions (today's; the new screens ask [GitFileDiff]). */
@Serializable data class GitDiff(val diff: String = "", val old: String = "", val new: String = "", val file: String = "")

/** One commit of the history (GET /api/git/log). [date] is ISO 8601; [refs] are branch and tag names ("HEAD -> main"). */
@Serializable
data class GitCommit(
    val hash: String,
    val short: String = hash.take(7),
    val parents: List<String> = emptyList(),
    val author: String = "",
    val email: String = "",
    val date: String = "",
    val refs: List<String> = emptyList(),
    val subject: String = "",
    val body: String = "",
)

/** GET /api/git/log: a page of history; [more] when older commits follow. */
@Serializable data class GitLog(val commits: List<GitCommit> = emptyList(), val more: Boolean = false)

/** A file a commit changed, with its line counts. */
@Serializable data class GitCommitFile(val file: String, val add: Int = 0, val del: Int = 0, val binary: Boolean = false)

/** GET /api/git/show: one commit with its files and patch. */
@Serializable
data class GitCommitDetail(
    val hash: String,
    val short: String = hash.take(7),
    val parents: List<String> = emptyList(),
    val author: String = "",
    val email: String = "",
    val date: String = "",
    val refs: List<String> = emptyList(),
    val subject: String = "",
    val body: String = "",
    val files: List<GitCommitFile> = emptyList(),
    val diff: String = "",
    val truncated: Boolean = false,
)

// ─── Repositories (GET /api/git/repos) ───

/** The answer of GET /api/git/repos; with `since` unchanged only [same] and [rev]. */
@Serializable
data class GitRepos(
    val rev: String = "",
    val same: Boolean = false,
    /** More than 50 were found: "Only the first 50 are shown". */
    val truncated: Boolean = false,
    val repos: List<GitRepo> = emptyList(),
)

/** One working copy of a project (3.2): the root, a repository in a sub-folder, or a submodule. */
@Serializable
data class GitRepo(
    /** Its path under the project with "/", "" for the root: what every route takes as `repo`. */
    val repo: String = "",
    val name: String = "",
    /**
     * What the repository button says (card cfe17c00): its name, or, when two share it, the shortest end of the path that
     * tells them apart (`work/api`). The server's, else [gitLabelled] works it out the same way.
     */
    val label: String? = null,
    val dir: String = "",
    /** root, nested or submodule */
    val kind: String = "root",
    /** The project is a sub-folder of this larger repository; its paths are from [dir]. */
    val above: Boolean = false,
    /** The project is itself a linked worktree of this one. */
    val linkedTo: GitLinkedTo? = null,
    val rev: String = "",
    val head: GitHead? = null,
    val upstream: GitUpstream? = null,
    val ahead: Int = 0,
    val behind: Int = 0,
    val counts: GitCounts = GitCounts(),
    val stashes: Int = 0,
    val doing: GitDoing? = null,
    val worktrees: List<GitWorktree> = emptyList(),
    /** The operation running here (3.3). */
    val op: GitOp? = null,
    /** Only when this one could not be read: why. The others still show. */
    val error: String? = null,
) {
    val isSubmodule get() = kind == "submodule"
    /** The repository button's words. */
    val button get() = label?.ifEmpty { null } ?: name.ifEmpty { "Root" }
}

/**
 * The labels an older server does not give, by its rule (docs/build/next-4.md D): a name that no other repository of the
 * list has needs none; two that share one get the shortest end of their folder's path that no other of that name ends in.
 */
fun gitLabelled(repos: List<GitRepo>): List<GitRepo> {
    fun shown(r: GitRepo) = r.name.ifEmpty { r.repo }
    fun parts(r: GitRepo) = r.dir.ifEmpty { r.repo }.split('/', '\\').filter { it.isNotEmpty() }
    fun end(p: List<String>, k: Int) = p.takeLast(k).joinToString("/")
    val paths = repos.map(::parts)
    return repos.mapIndexed { i, r ->
        if (!r.label.isNullOrEmpty()) return@mapIndexed r
        val others = repos.indices.filter { it != i && shown(repos[it]) == shown(r) }
        if (others.isEmpty()) return@mapIndexed r
        val p = paths[i]
        val k = (1..p.size).firstOrNull { k -> others.all { end(paths[it], k) != end(p, k) } } ?: p.size
        r.copy(label = end(p, k))
    }
}

@Serializable data class GitLinkedTo(val dir: String = "", val branch: String? = null, val short: String? = null) {
    /** As the person reads it: [short] from a newer server, else [dir]. */
    val place get() = short?.ifEmpty { null } ?: dir
}

@Serializable
data class GitHead(
    val branch: String? = null,
    val detached: Boolean = false,
    val hash: String = "",
    val short: String = "",
    /** No commits yet. */
    val unborn: Boolean = false,
)

/** The branch's upstream; [gone] when the remote branch was deleted. */
@Serializable data class GitUpstream(val name: String = "", val gone: Boolean = false)

@Serializable data class GitCounts(val files: Int = 0, val staged: Int = 0, val unstaged: Int = 0, val untracked: Int = 0, val conflicted: Int = 0)

/** An operation git says is under way (G10). */
@Serializable
data class GitDoing(
    /** merge, rebase, cherry-pick or revert */
    val kind: String = "",
    val step: Int = 0,
    val of: Int = 0,
    val label: String = "",
    val canSkip: Boolean = false,
    /** git's own message for the commit that ends it (MERGE_MSG, without its # lines): the commit box starts with it. */
    val message: String? = null,
)

@Serializable
data class GitWorktree(
    val dir: String = "",
    /** The place as the person reads it ("../gitproj-fix", "~/…"); a newer server sends it beside [dir]. */
    val short: String? = null,
    val name: String = "",
    val branch: String? = null,
    val head: String = "",
    val detached: Boolean = false,
    val locked: Boolean = false,
    val prunable: Boolean = false,
    val current: Boolean = false,
) {
    /** Where it is, as shown (the README's contract 6: `short || dir`). */
    val place get() = short?.ifEmpty { null } ?: dir
}

/** Where a branch is checked out: an object on a new server, a bare folder from an early one. */
@Serializable(with = GitWorktreeRefSerializer::class)
data class GitWorktreeRef(val dir: String = "", val name: String = "", val short: String? = null) {
    /** As the person reads it: [short] from a newer server, else [dir]. */
    val place get() = short?.ifEmpty { null } ?: dir
}

// ─── The graph (GET /api/git/graph) and refs ───

/** A page of the graph. [flat] for a search: no lanes. [cursor] null when the history ends. */
@Serializable
data class GitGraphPage(
    val rev: String = "",
    val cursor: String? = null,
    val total: Int? = null,
    val flat: Boolean = false,
    val rows: List<GitGraphRow> = emptyList(),
)

/** One commit of the graph with its lanes laid out by the server (2.5, D2): the client only draws. */
@Serializable
data class GitGraphRow(
    val hash: String,
    val short: String = hash.take(7),
    val parents: List<String> = emptyList(),
    val author: String = "",
    val email: String = "",
    val date: String = "",
    val subject: String = "",
    @Serializable(with = GitRefMarksSerializer::class) val refs: List<GitRefMark> = emptyList(),
    /** The dot's lane. */
    val lane: Int = 0,
    /** 0 to 7: the series colour of the dot's lane. */
    val color: Int = 0,
    /** Lanes in use on this row. */
    val width: Int = 1,
    val segs: List<GitSeg> = emptyList(),
) {
    val isMerge get() = parents.size > 1
}

/**
 * One stroke of a row (2.5). `through`: the top edge at [from] to the bottom edge at [to]; `in`: the top edge
 * at [from] to the dot; `out`: the dot to the bottom edge at [to].
 */
@Serializable data class GitSeg(val from: Int = 0, val to: Int = 0, val color: Int = 0, val part: String = "through")

/** A mark on a commit: a branch, a remote branch, a tag, or a detached HEAD. */
@Serializable
data class GitRefMark(
    val name: String,
    /** branch, remote, tag or head */
    val kind: String = "branch",
    val current: Boolean = false,
    /** Its upstream stands on this commit too. */
    val remote: String? = null,
    val worktree: GitWorktreeRef? = null,
)

/** GET /api/git/refs. */
@Serializable
data class GitRefs(
    val rev: String = "",
    val head: GitHead? = null,
    val branches: List<GitBranch> = emptyList(),
    val remotes: List<GitRemote> = emptyList(),
    val tags: List<GitTag> = emptyList(),
)

@Serializable
data class GitBranch(
    val name: String,
    val hash: String = "",
    val short: String = hash.take(7),
    val subject: String = "",
    val date: String = "",
    val current: Boolean = false,
    val upstream: String? = null,
    val gone: Boolean = false,
    val ahead: Int = 0,
    val behind: Int = 0,
    /** Merged into the current branch. */
    val merged: Boolean = false,
    /** Checked out in another folder. */
    val worktree: GitWorktreeRef? = null,
)

@Serializable data class GitRemote(val name: String, val url: String = "", val fetchedAt: String? = null, val branches: List<GitRemoteBranch> = emptyList())

@Serializable data class GitRemoteBranch(val name: String, val hash: String = "", val subject: String = "", val date: String = "", val local: String? = null)

@Serializable data class GitTag(val name: String, val hash: String = "", val annotated: Boolean = false, val message: String = "", val date: String = "")

// ─── Commits, stashes, compare, history, blame ───

/** GET /api/git/show with parts=1, under "commit": the commit without its patch; each file opens its own diff. */
@Serializable
data class GitCommitInfo(
    val hash: String,
    val short: String = hash.take(7),
    val parents: List<String> = emptyList(),
    val author: String = "",
    val email: String = "",
    val date: String = "",
    val committer: String = "",
    val committedAt: String = "",
    val subject: String = "",
    val body: String = "",
    @Serializable(with = GitRefMarksSerializer::class) val refs: List<GitRefMark> = emptyList(),
    val files: List<GitChangedFile> = emptyList(),
    /** Files past those listed: "cut short". */
    val more: Int = 0,
    /** The parent the files are compared with, when one was asked for; null from a server that does not know it. */
    val against: String? = null,
)

/** A file a commit, a compare or a preview names, with its +/−. */
@Serializable
data class GitChangedFile(
    val file: String,
    val from: String? = null,
    val status: String = "modified",
    val add: Int = 0,
    val del: Int = 0,
    val binary: Boolean = false,
)

/** A commit in a list (compare, file history, a preview): with the file's own change in a file history. */
@Serializable
data class GitCommitRow(
    val hash: String,
    val short: String = hash.take(7),
    val parents: List<String> = emptyList(),
    val author: String = "",
    val email: String = "",
    val date: String = "",
    val subject: String = "",
    @Serializable(with = GitRefMarksSerializer::class) val refs: List<GitRefMark> = emptyList(),
    val file: String? = null,
    val from: String? = null,
    val status: String? = null,
    val add: Int? = null,
    val del: Int? = null,
)

/** GET /api/git/stash, newest first. */
@Serializable data class GitStashes(val stashes: List<GitStash> = emptyList())

/** One stash, always named by its [hash] (another session may push in between). [files] is how many. */
@Serializable data class GitStash(val hash: String, val message: String = "", val branch: String = "", val date: String = "", val files: Int = 0)

/** GET /api/git/compare: [ahead] is in [to] and not in [from]; at most 100 of each; files from [base] to [to]. */
@Serializable
data class GitCompare(
    val from: String = "",
    val to: String = "",
    val base: String = "",
    val ahead: List<GitCommitRow> = emptyList(),
    val aheadCount: Int = 0,
    val behind: List<GitCommitRow> = emptyList(),
    val behindCount: Int = 0,
    val files: List<GitChangedFile> = emptyList(),
    val filesCount: Int = 0,
)

/** GET /api/git/file-history: 50 a page, following renames; [cursor] null at the end. */
@Serializable data class GitFileHistory(val commits: List<GitCommitRow> = emptyList(), val cursor: String? = null)

/** GET /api/git/blame: [text] from line [start]; each block names the commit of [count] lines. */
@Serializable
data class GitBlame(
    val file: String = "",
    val rev: String = "",
    val lines: Int = 0,
    val start: Int = 1,
    val text: List<String> = emptyList(),
    val blocks: List<GitBlameBlock> = emptyList(),
)

@Serializable
data class GitBlameBlock(
    val start: Int = 1,
    val count: Int = 0,
    val hash: String = "",
    val short: String = hash.take(7),
    val author: String = "",
    val date: String = "",
    val subject: String = "",
    val uncommitted: Boolean = false,
    /** "Before this": the commit and name before. */
    val previous: GitBlamePrevious? = null,
)

@Serializable data class GitBlamePrevious(val hash: String = "", val file: String = "")

// ─── Conflicts ───

/** GET /api/git/conflicts. */
@Serializable
data class GitConflicts(
    val doing: GitDoing? = null,
    val files: List<GitConflictFile> = emptyList(),
    val resolved: List<String> = emptyList(),
    /** Whose each side is; null from a server that does not say. */
    val sides: GitConflictSides? = null,
    val canContinue: Boolean = false,
)

@Serializable data class GitConflictFile(val file: String, val kind: String = "both-modified", val binary: Boolean = false, val submodule: Boolean = false, val hunks: Int = 0)

/** GET /api/git/conflict: one file in parts. Over 1 MB [tooBig] and no parts. */
@Serializable
data class GitConflict(
    val file: String = "",
    val kind: String = "both-modified",
    val binary: Boolean = false,
    /** Sent back with `resolve`: the file as it was read. */
    val token: String = "",
    val eol: String = "lf",
    val sides: GitConflictSides = GitConflictSides(),
    val parts: List<GitConflictPart> = emptyList(),
    val text: String = "",
    val tooBig: Boolean = false,
)

@Serializable data class GitConflictSides(val a: GitConflictSide = GitConflictSide(), val b: GitConflictSide = GitConflictSide())

/** One side: a branch's name or a commit's hash and subject; [yours] on the person's own work. Never "ours" or "theirs". */
@Serializable data class GitConflictSide(val label: String = "", val sub: String? = null, val yours: Boolean = false)

/** Text both sides share ([t]), or conflict [n] with each side's text and the common [base]. */
@Serializable
data class GitConflictPart(
    @Serializable(with = GitTextSerializer::class) val t: String? = null,
    val n: Int? = null,
    @Serializable(with = GitTextSerializer::class) val a: String? = null,
    @Serializable(with = GitTextSerializer::class) val b: String? = null,
    @Serializable(with = GitTextSerializer::class) val base: String? = null,
) {
    val isConflict get() = n != null
}

// ─── A file's diff in parts (3.4) ───

/** GET /api/git/diff with parts=1. */
@Serializable
data class GitFileDiff(
    val file: String = "",
    val from: String? = null,
    val status: String = "modified",
    val binary: Boolean = false,
    val submodule: Boolean = false,
    /** lf, crlf or mixed */
    val eol: String = "lf",
    val add: Int = 0,
    val del: Int = 0,
    /** "Only line endings changed", a submodule's "9f3c1a2 to c062048": shown as sent. */
    val note: String = "",
    /** Over 5,000 lines or 400 KB: "Show all of it" asks again with full=1. */
    val truncated: Boolean = false,
    /** Sent back with the act `lines`, so the server knows the diff the lines were chosen in. */
    val token: String = "",
    val hunks: List<GitHunk> = emptyList(),
)

@Serializable
data class GitHunk(
    val id: Int = 0,
    val oldStart: Int = 0,
    val oldLines: Int = 0,
    val newStart: Int = 0,
    val newLines: Int = 0,
    /** The function or heading git names after the @@. */
    val head: String = "",
    val lines: List<GitLine> = emptyList(),
)

/**
 * One line: [k] is " " (context), "-", "+" or "\\" (git's "No newline at end of file"); [o] and [n] its old and
 * new numbers; [t] the text without its line ending; [w] the changed parts as UTF-16 [start, end) pairs.
 */
@Serializable
data class GitLine(val k: String = " ", val o: Int? = null, val n: Int? = null, val t: String = "", val w: List<List<Int>> = emptyList()) {
    val added get() = k == "+"
    val removed get() = k == "-"
    val changed get() = k == "+" || k == "-"
    val note get() = k == "\\"
}

// ─── Acts (3.3) ───

/** A running or finished operation. [state]: running, done, failed or cancelled. */
@Serializable
data class GitOp(
    val id: String = "",
    val act: String = "",
    val repo: String = "",
    val title: String = "",
    val state: String = "running",
    /** Git's own progress line ("Receiving objects"), and [pct] where one is known. */
    val line: String = "",
    val pct: Int? = null,
    val canCancel: Boolean = false,
    val startedAt: Long = 0,
    val endedAt: Long = 0,
    /** The result in words, for a toast: "Pushed 2 commits to origin/dev". */
    val said: String = "",
    val result: JsonObject? = null,
    val error: GitError? = null,
) {
    val running get() = state == "running"
}

/**
 * A failure as the server words it (4.1): [error] the plain sentence, [code] which one, [detail] git's own
 * words, and what goes with some codes: [files] (dirty, conflict), [worktree] (checked-out-elsewhere),
 * [commits] (not-merged), [preview] (confirm, stale).
 */
@Serializable
data class GitError(
    val error: String = "",
    val code: String = "git",
    val detail: String? = null,
    @Serializable(with = GitFileListSerializer::class) val files: List<GitChangedFile> = emptyList(),
    val worktree: GitWorktreeRef? = null,
    /** checked-out-elsewhere: [worktree]'s place as the person reads it, from a newer server. */
    val worktreeShort: String? = null,
    val commits: List<GitCommitRow> = emptyList(),
    val preview: GitPreview? = null,
    /** `other-name`: the upstream the branch follows ("origin/main"), and the remote and name a push of its own name would take. */
    val upstream: String? = null,
    val remote: String? = null,
    val branch: String? = null,
    /** The act that failed, as this client knows it (never sent): the band's "Merge, in gitproj" line (F221). */
    @kotlinx.serialization.Transient val act: String? = null,
)

/**
 * What an act would do, worded by the server once (D3), shown as sent: the question's [title], [body], [note]
 * and the button [confirm]. [token] goes back with the act. Lists are 20 at most, the rest counted.
 * [conflicts] are foreseen ones; null when not known (an older git).
 */
@Serializable
data class GitPreview(
    val act: String = "",
    val title: String = "",
    val body: String = "",
    val note: String = "",
    val confirm: String = "",
    val danger: Boolean = false,
    val token: String = "",
    val files: List<GitChangedFile> = emptyList(),
    val moreFiles: Int = 0,
    val commits: List<GitCommitRow> = emptyList(),
    val moreCommits: Int = 0,
    val conflicts: List<String>? = null,
)

// ─── Lenient readers ───

/** Refs as objects (graph, show parts=1) or, from an older answer, as names ("HEAD -> main", "tag: v1"). */
object GitRefMarksSerializer : KSerializer<List<GitRefMark>> {
    private val list = kotlinx.serialization.builtins.ListSerializer(GitRefMark.serializer())
    override val descriptor: SerialDescriptor = list.descriptor
    override fun serialize(encoder: Encoder, value: List<GitRefMark>) = list.serialize(encoder, value)
    override fun deserialize(decoder: Decoder): List<GitRefMark> {
        val d = decoder as? JsonDecoder ?: return list.deserialize(decoder)
        val arr = d.decodeJsonElement() as? JsonArray ?: return emptyList()
        return arr.mapNotNull { e ->
            when (e) {
                is JsonObject -> runCatching { d.json.decodeFromJsonElement(GitRefMark.serializer(), e) }.getOrNull()
                is JsonPrimitive -> e.contentOrNull?.let(::refFromName)
                else -> null
            }
        }
    }

    /** One of git's decorations as a mark. */
    fun refFromName(s: String): GitRefMark = when {
        s.startsWith("HEAD -> ") -> GitRefMark(s.removePrefix("HEAD -> "), "branch", current = true)
        s == "HEAD" -> GitRefMark("HEAD", "head")
        s.startsWith("tag: ") -> GitRefMark(s.removePrefix("tag: "), "tag")
        s.contains('/') -> GitRefMark(s, "remote")
        else -> GitRefMark(s, "branch")
    }
}

/**
 * Files as objects (a refusal's answer: dirty) or as bare paths (an operation's error: a merge's conflicted files).
 * Seen live: the paths alone made the whole operation unreadable, so its end was never taken.
 */
object GitFileListSerializer : KSerializer<List<GitChangedFile>> {
    private val list = kotlinx.serialization.builtins.ListSerializer(GitChangedFile.serializer())
    override val descriptor: SerialDescriptor = list.descriptor
    override fun serialize(encoder: Encoder, value: List<GitChangedFile>) = list.serialize(encoder, value)
    override fun deserialize(decoder: Decoder): List<GitChangedFile> {
        val d = decoder as? JsonDecoder ?: return list.deserialize(decoder)
        val arr = d.decodeJsonElement() as? JsonArray ?: return emptyList()
        return arr.mapNotNull { e ->
            when (e) {
                is JsonObject -> runCatching { d.json.decodeFromJsonElement(GitChangedFile.serializer(), e) }.getOrNull()
                is JsonPrimitive -> e.contentOrNull?.takeIf { it.isNotEmpty() }?.let { GitChangedFile(it) }
                else -> null
            }
        }
    }
}

/** A text as one string, or as its lines (joined with "\n"). */
object GitTextSerializer : KSerializer<String> {
    override val descriptor: SerialDescriptor = kotlinx.serialization.descriptors.PrimitiveSerialDescriptor("GitText", kotlinx.serialization.descriptors.PrimitiveKind.STRING)
    override fun serialize(encoder: Encoder, value: String) = encoder.encodeString(value)
    override fun deserialize(decoder: Decoder): String {
        val d = decoder as? JsonDecoder ?: return decoder.decodeString()
        return when (val e = d.decodeJsonElement()) {
            is JsonArray -> e.joinToString("\n") { (it as? JsonPrimitive)?.contentOrNull.orEmpty() }
            is JsonPrimitive -> e.contentOrNull.orEmpty()
            else -> ""
        }
    }
}

object GitWorktreeRefSerializer : KSerializer<GitWorktreeRef> {
    override val descriptor: SerialDescriptor = kotlinx.serialization.descriptors.buildClassSerialDescriptor("GitWorktreeRef")
    override fun serialize(encoder: Encoder, value: GitWorktreeRef) {
        (encoder as JsonEncoder).encodeJsonElement(buildJsonObject { put("dir", value.dir); put("name", value.name); value.short?.let { put("short", it) } })
    }
    override fun deserialize(decoder: Decoder): GitWorktreeRef {
        val e: JsonElement = (decoder as JsonDecoder).decodeJsonElement()
        return when (e) {
            is JsonObject -> GitWorktreeRef(
                (e["dir"] as? JsonPrimitive)?.contentOrNull.orEmpty(), (e["name"] as? JsonPrimitive)?.contentOrNull.orEmpty(),
                (e["short"] as? JsonPrimitive)?.contentOrNull,
            )
            is JsonPrimitive -> e.contentOrNull.orEmpty().let { GitWorktreeRef(it, it.trimEnd('/', '\\').substringAfterLast('/').substringAfterLast('\\')) }
            else -> GitWorktreeRef()
        }
    }
}
