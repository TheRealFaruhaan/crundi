package mv.obitech.crundi.ui.workspace.git

import android.content.Context
import androidx.compose.runtime.Immutable
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.GIT_UNSUPPORTED
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.api.GitDo
import mv.obitech.crundi.api.GitStale
import mv.obitech.crundi.api.ServerEvent
import mv.obitech.crundi.api.str
import mv.obitech.crundi.api.model.GitBlame
import mv.obitech.crundi.api.model.GitChangedFile
import mv.obitech.crundi.api.model.GitCompare
import mv.obitech.crundi.api.model.GitCommitRow
import mv.obitech.crundi.api.model.GitCommit
import mv.obitech.crundi.api.model.GitCommitDetail
import mv.obitech.crundi.api.model.GitCommitInfo
import mv.obitech.crundi.api.model.GitConflict
import mv.obitech.crundi.api.model.GitConflicts
import mv.obitech.crundi.api.model.GitCounts
import mv.obitech.crundi.api.model.GitError
import mv.obitech.crundi.api.model.gitLabelled
import mv.obitech.crundi.api.model.GitFileDiff
import mv.obitech.crundi.api.model.GitGraphRow
import mv.obitech.crundi.api.model.GitHead
import mv.obitech.crundi.api.model.GitHunk
import mv.obitech.crundi.api.model.GitLine
import mv.obitech.crundi.api.model.GitOp
import mv.obitech.crundi.api.model.GitPreview
import mv.obitech.crundi.api.model.GitRefMarksSerializer
import mv.obitech.crundi.api.model.GitRefs
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.api.model.GitStash
import mv.obitech.crundi.api.model.GitStatus
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DiffPick
import mv.obitech.crundi.ui.ds.DiffSelection

/*
 * The Git tab's state (build spec 7b, 3 and 5), apart from how it is drawn, so it is the same for every screen
 * and testable on the JVM.
 *
 * It learns of changes without redrawing (5): one quiet question, GET /api/git/repos?since=<rev>, every 8 s
 * while [watch] runs (the screen runs it under repeatOnLifecycle(STARTED), so never in the background), at once
 * on a `git` event and after an own write, one at a time. `same: true` writes nothing: [state] keeps the very
 * same object. Changed: only the repositories whose own rev changed are asked for their info, and the open view
 * (graph, refs, diff) for its data. The commit text and the folds are kept per repository on this device.
 *
 * Acts go one way (3.3): do; if told to, ask (the question as the server sent it) and do again with its token;
 * `stale` changes the open question in place; a running one is followed by `git-op` events and can be cancelled.
 *
 * An older server (no `git-repos`): the root repository only, info every 8 s compared whole (equal is `same`),
 * today's routes for stage, discard, commit, pull and push, and "not supported" for what it lacks. Without
 * `git-graph` the history is /api/git/log, a plain list.
 */

/** runCatching that never takes a cancellation for a failure (F54): the coroutine ends and nothing is written. */
/**
 * errorText, and for a worktree whose main repository is gone (card cfe17c00, code `main-gone`) the path the server names
 * with its words, when they do not hold it already.
 */
internal fun gitErrorText(e: Throwable): String {
    val words = errorText(e)
    val b = (e as? ApiException)?.body ?: return words
    if (b.str("code") != "main-gone") return words
    val path = b.str("detail")?.ifEmpty { null } ?: b.str("path")?.ifEmpty { null } ?: return words
    return if (path in words) words else "${words.trimEnd('.')}: $path"
}

private inline fun <T> attempt(block: () -> T): Result<T> = try { Result.success(block()) } catch (e: CancellationException) { throw e } catch (e: Exception) { Result.failure(e) }

/** Where the tab keeps what this device remembers (the commit text, the folds, Whole file). */
interface GitPrefs {
    fun get(key: String): String?
    fun put(key: String, value: String?)
}

class MemoryGitPrefs : GitPrefs {
    private val m = HashMap<String, String>()
    override fun get(key: String) = m[key]
    override fun put(key: String, value: String?) { if (value == null) m.remove(key) else m[key] = value }
}

class SharedGitPrefs(ctx: Context) : GitPrefs {
    private val p = ctx.getSharedPreferences("git-tab", Context.MODE_PRIVATE)
    override fun get(key: String): String? = p.getString(key, null)
    override fun put(key: String, value: String?) { p.edit().apply { if (value == null) remove(key) else putString(key, value) }.apply() }
}

/** One repository's changes (G3). */
@Immutable
data class GitRepoView(val info: GitStatus? = null, val loading: Boolean = false, val error: String? = null)

/** One repository's graph (G6): its pages so far. [flat] for a search or an older server's plain list. */
@Immutable
data class GitGraphView(
    val rows: List<GitGraphRow> = emptyList(),
    val cursor: String? = null,
    val end: Boolean = false,
    val loading: Boolean = false,
    val error: String? = null,
    val refs: List<String> = emptyList(),
    val search: String = "",
    val flat: Boolean = false,
    /** After the refs moved under a page: the commit to keep in view. */
    val anchor: String? = null,
    /** Which opening of the graph this is (openGraph counts them): a kept scroll place belongs to one opening only (F189). */
    val opened: Int = 0,
)

/** The open question (G16): what it asks, and the act it answers. [local] for an older server's own questions. */
@Immutable
data class GitAsk(
    val repo: String,
    val act: String,
    val args: Map<String, Any?>,
    val preview: GitPreview,
    val busy: Boolean = false,
    val stale: Boolean = false,
    val local: (suspend () -> Unit)? = null,
    /** A box the question carries ("On origin too"): ticking it asks again with its argument. */
    val option: GitAskOption? = null,
    /** Changes in a checkout's way: the answer stashes them, its third button discards them (then the server asks). */
    val inWay: Boolean = false,
    /** What the act does once it has worked (F52): kept while the question is open, run after its answer. */
    val then: (suspend () -> Unit)? = null,
)

/** A question's box: its words, the argument it sets, and whether it is ticked. */
@Immutable
data class GitAskOption(val label: String, val arg: String, val on: Boolean = false)

/**
 * A form that shows the server's preview before the person chooses (Merge, Reset, 4.2): what [act] with [args] would
 * do, read again when an option changes it. [stale]: it changed since it was shown. [busy] while the act runs.
 */
@Immutable
data class GitFormView(
    val repo: String,
    val act: String,
    val args: Map<String, Any?>,
    val preview: GitPreview? = null,
    val loading: Boolean = true,
    val error: String? = null,
    val stale: Boolean = false,
    val busy: Boolean = false,
)

/** G12: two refs compared, [behind] showing what only [from] has. */
@Immutable
data class GitCompareView(
    val repo: String,
    val from: String,
    val to: String,
    val data: GitCompare? = null,
    val loading: Boolean = true,
    val error: String? = null,
    val behind: Boolean = false,
)

/** G13: a file's commits across renames, 50 a page. */
@Immutable
data class GitHistoryView(
    val repo: String,
    val file: String,
    val commits: List<GitCommitRow> = emptyList(),
    val cursor: String? = null,
    val end: Boolean = false,
    val loading: Boolean = true,
    val error: String? = null,
)

/** G14: a file's blame at [rev] (null: as it is now), 500 lines a page. */
@Immutable
data class GitBlameView(
    val repo: String,
    val file: String,
    val rev: String? = null,
    val data: GitBlame? = null,
    val loading: Boolean = true,
    val error: String? = null,
) {
    /** More lines than read so far. */
    val more get() = data != null && data.start - 1 + data.text.size < data.lines
}

/** The open diff (G5). [changed]: the file changed underneath while lines were chosen. */
@Immutable
data class GitDiffView(
    val repo: String,
    val file: String,
    /** work, index, commit:<hash>[:<parent>], range:<a>..<b>, stash:<hash> */
    val of: String,
    val from: String? = null,
    val full: Boolean = false,
    val data: GitFileDiff? = null,
    val loading: Boolean = true,
    val error: String? = null,
    val changed: Boolean = false,
    val selection: DiffSelection = DiffSelection(),
    /** An older server's own patch of the file, for today's Stage of a change (stageHunk). */
    val patch: String? = null,
)

/** One screen opened over the tab, innermost last (System Back closes it first). */
@Immutable
sealed interface GitPage {
    val repo: String
}

/** The open diff ([GitTabState.diff]): beside the list when wide, a screen of its own otherwise. */
data class GitDiffPage(override val repo: String) : GitPage

/** A commit's details (G7), or a stash's ([stash]) with its actions. */
data class GitCommitPage(override val repo: String, val hash: String, val stash: Boolean = false) : GitPage

/** A conflicted file (G11), in [GitTabState.conflict]. */
data class GitConflictPage(override val repo: String, val file: String) : GitPage

/** Two refs compared (G12), in [GitTabState.compare]. */
data class GitComparePage(override val repo: String) : GitPage

/** A file's history (G13) or its blame ([blame], G14, at [rev]), in [GitTabState.history] and [GitTabState.blame]. */
data class GitFilePage(override val repo: String, val file: String, val blame: Boolean = false, val rev: String? = null) : GitPage

/** A commit's details as read: [patch] only from an older server (today's show), whose diffs are cut from it. */
@Immutable
data class GitCommitView(
    val info: GitCommitInfo? = null, val loading: Boolean = true, val error: String? = null, val patch: String? = null,
    /** A merge's parent its files are compared with (0: the first), and the files of the others, once read. */
    val parent: Int = 0, val sides: Map<Int, GitCommitSide> = emptyMap(),
) {
    /** What the list shows: the chosen parent's own files; null while they are read. */
    val shown: GitCommitSide? get() = if (parent == 0) info?.let { GitCommitSide(it.files, it.more) } else sides[parent]
}

/** A merge's files against one of its parents, and how many more there are past those listed. */
@Immutable
data class GitCommitSide(val files: List<GitChangedFile> = emptyList(), val more: Int = 0)

/**
 * The conflicted file in view (G11). [choices]: each conflict's choice by its number (a, b, ab or ba); [base]: the
 * conflicts whose common base is shown; [text] the plain editor's text once Edit was chosen; [markers] the server
 * found conflict markers left in it (the person may mark it resolved anyway).
 */
@Immutable
data class GitConflictView(
    val repo: String,
    val file: String,
    val data: GitConflict? = null,
    val loading: Boolean = true,
    val error: String? = null,
    val choices: Map<Int, String> = emptyMap(),
    val base: Set<Int> = emptySet(),
    val editing: Boolean = false,
    val text: String? = null,
    val markers: Boolean = false,
    val busy: Boolean = false,
) {
    val conflictCount get() = data?.parts?.count { it.isConflict } ?: 0
    val left get() = conflictCount - choices.size
    /** Every conflict has its choice (or the text was edited, or the file is a whole-file kind). */
    val ready get() = if (editing) text != null else conflictCount > 0 && left == 0
}

/** The act a failure came from, so its alert can offer the way on (Stash and check out, Push and track, Try again). */
@Immutable
data class GitRetry(val act: String, val args: Map<String, Any?>)

@Immutable
data class GitTabState(
    val project: String? = null,
    /** The server lists repositories (`git-repos`). */
    val lists: Boolean = true,
    /** The server has the graph and the acts (`git-graph`). */
    val graphs: Boolean = true,
    val collaborator: Boolean = false,
    /** The server stashes a part alone, staged or not, or some files of it (`git-stash-parts`). Without it: no part's Stash is shown. */
    val stashParts: Boolean = false,
    val loaded: Boolean = false,
    val rev: String? = null,
    val repos: List<GitRepo> = emptyList(),
    val truncated: Boolean = false,
    /** The list could not be read (G17): why. */
    val error: String? = null,
    /** The repository in view (the phone's picker; the head's). */
    val selected: String = "",
    /** Unfolded repositories (G1), kept per project. */
    val open: Set<String> = emptySet(),
    val views: Map<String, GitRepoView> = emptyMap(),
    val graph: Map<String, GitGraphView> = emptyMap(),
    val refs: Map<String, GitRefs> = emptyMap(),
    val stashes: Map<String, List<GitStash>> = emptyMap(),
    /** Running operations by id. */
    val ops: Map<String, GitOp> = emptyMap(),
    /** The act each repository is doing now (its buttons say so and the clashing ones are off). */
    val doing: Map<String, String> = emptyMap(),
    val ask: GitAsk? = null,
    /** The last failure of each repository, shown where it happened (4.1). */
    val failures: Map<String, GitError> = emptyMap(),
    val drafts: Map<String, String> = emptyMap(),
    val diff: GitDiffView? = null,
    /** Diffs show the whole file (O3), remembered on this device. */
    val wholeFile: Boolean = false,
    /** Side by side (true) or unified (false) as the person chose on this device; null until they choose. */
    val splitChosen: Boolean? = null,
    /** The view under the head (G2): changes or graph (a collaborator's graph is History, today's log). */
    val view: String = "changes",
    /** Screens opened over the tab, innermost last. */
    val pages: List<GitPage> = emptyList(),
    /** Commit details by "repo:hash". */
    val commits: Map<String, GitCommitView> = emptyMap(),
    /** Each repository's conflicts while something is under way (G3, G10). */
    val conflicts: Map<String, GitConflicts> = emptyMap(),
    val conflict: GitConflictView? = null,
    /** What each repository's last failure came from. */
    val retry: Map<String, GitRetry> = emptyMap(),
    /** A collaborator's Push your branch or Ask the owner to merge is on its way. */
    val collabBusy: String? = null,
    /** Why the repositories on show could not be asked for again: said over them, which stay (F91). */
    val stale: String? = null,
    /** Repositories whose commit box amends the last commit (G4). */
    val amending: Set<String> = emptySet(),
    val compare: GitCompareView? = null,
    val history: GitHistoryView? = null,
    val blame: GitBlameView? = null,
    /** Commits chosen in the graph for one cherry-pick, in the order chosen (G6). */
    val picked: List<String> = emptyList(),
    /** The open form that shows the server's preview first (Merge, Reset). */
    val form: GitFormView? = null,
    /** Why the branches and tags (refs) or the stashes of a repository could not be read: shown where they are listed. */
    val refsError: Map<String, String> = emptyMap(),
    val stashesError: Map<String, String> = emptyMap(),
) {
    val page: GitPage? get() = pages.lastOrNull()
    /** The page a wide tab draws across its whole width (Compare, a file's history or blame), and what is over it. */
    val widePage: GitPage? get() = pages.firstOrNull { it is GitComparePage || it is GitFilePage }
    fun commit(repo: String, hash: String) = commits["$repo:$hash"]
    val repo: GitRepo? get() = repos.firstOrNull { it.repo == selected } ?: repos.firstOrNull()
    val notARepo get() = loaded && error == null && repos.isEmpty()
    fun draft(repo: String) = drafts[repo].orEmpty()
    fun opIn(repo: String) = ops.values.firstOrNull { it.repo == repo && it.running }
}

class GitTabStore(
    private val api: GitApi,
    private val project: String,
    private val scope: CoroutineScope,
    capabilities: Set<String>,
    private val prefs: GitPrefs = MemoryGitPrefs(),
    collaborator: Boolean = false,
    /** The `git` and `git-op` events of the server's stream. */
    private val events: Flow<ServerEvent> = emptyFlow(),
    /** Every 8 s while watched (5). */
    private val everyMs: Long = 8_000,
) {
    /** A commit as an act, so a slow hook can be cancelled (F201); a collaborator's commit is its own route. */
    private val commitActs = !collaborator && GitApi.Caps.COMMIT_ACT in capabilities

    private val _state = MutableStateFlow(
        GitTabState(
            project = project,
            // Before the handshake's capabilities are known, ask the new route: a 404 then falls back.
            lists = capabilities.isEmpty() || GitApi.Caps.REPOS in capabilities,
            graphs = capabilities.isEmpty() || GitApi.Caps.GRAPH in capabilities,
            collaborator = collaborator,
            stashParts = GitApi.Caps.STASH_PARTS in capabilities,
            open = prefs.get(foldsKey())?.split('\n')?.filter { it.startsWith("r:") }?.map { it.removePrefix("r:") }?.toSet() ?: emptySet(),
            wholeFile = prefs.get(WHOLE_KEY) == "1",
            splitChosen = prefs.get(SPLIT_KEY)?.let { it == "1" },
        ),
    )
    val state: StateFlow<GitTabState> = _state

    private val _said = MutableSharedFlow<String>(extraBufferCapacity = 8)
    /** Results and short notes, for a toast (op.said, "Committed"). */
    val said: SharedFlow<String> = _said

    private val kick = Channel<Unit>(Channel.CONFLATED)
    /** The handshake's capabilities were not known: an older server is found by its 404. */
    private val probing = capabilities.isEmpty()
    private val oneAtATime = Mutex()
    /**
     * Operations whose end this store has already shown. The act's answer and the server's `git-op` events race: a
     * "running" event may come after the answer said it was done (it would stay running for ever, the repository busy),
     * and an end seen both ways would be said twice. Each end is taken once, whichever comes first.
     */
    private val ended = LinkedHashSet<String>()

    /** Takes [id]'s end: false when it was already taken. The oldest are let go past a few hundred. */
    private fun end(id: String): Boolean = synchronized(ended) {
        if (!ended.add(id)) return false
        if (ended.size > 256) ended.iterator().let { it.next(); it.remove() }
        true
    }

    private fun ended(id: String): Boolean = synchronized(ended) { id in ended }

    /**
     * Ends of operations this store does not hold (yet): the end event of an act can come before the act's own
     * "running" answer, which then takes it at once. Another client's operations end here too; the oldest are let go.
     */
    private val early = LinkedHashMap<String, GitOp>()

    private fun set(f: (GitTabState) -> GitTabState) {
        val old = _state.value
        val new = f(old)
        if (new != old) _state.value = new
    }

    private fun foldsKey() = "folds:$project"
    private fun draftKey(repo: String) = "draft:$project:$repo"
    /** What every route takes as `repo`: never sent to an older server (it would act on the root). */
    private fun repoArg(repo: String): String? = if (_state.value.lists) repo else null

    // ─── Learning of changes ───

    /** Ask now (on showing, a `git` event, after an own write). */
    fun poke() { kick.trySend(Unit) }

    /** The person's Refresh (Look again, Try again): the next question skips the server's 60 s cache (A16), so a new git init shows at once. */
    fun refreshNow() { freshNext = true; poke() }
    @Volatile private var freshNext = false

    /**
     * Keep the tab up to date while it is on screen: call it inside repeatOnLifecycle(STARTED). It returns when
     * cancelled. A phone back from sleep asks after the operations it saw running.
     */
    suspend fun watch() = coroutineScope {
        launch { events.collect { onEvent(it) } }
        launch { for (id in _state.value.ops.keys) attempt { api.op(id) }.onSuccess { onOp(it) } }
        while (isActive) {
            refresh()
            withTimeoutOrNull(everyMs) { kick.receive() }
        }
    }

    /** One quiet question; nothing is written when nothing changed. */
    suspend fun refresh() = oneAtATime.withLock {
        if (_state.value.lists) refreshList() else refreshOld()
    }

    /** The list was not answered: with nothing on show it is the tab's error; else the rows stay and it is said over them. */
    private fun failedAgain(s0: GitTabState, words: String) {
        if (!s0.loaded || s0.error != null) set { it.copy(loaded = true, error = words) }
        else if (s0.stale != words) set { it.copy(stale = words) }
    }

    private suspend fun refreshList() {
        val s0 = _state.value
        val fresh = freshNext.also { freshNext = false }
        val r = try { api.repos(project, since = s0.rev.takeIf { s0.error == null && !fresh }, fresh = fresh) } catch (e: ApiException) {
            if (probing && e.notFound && e.body?.get("code") == null) { set { it.copy(lists = false, graphs = false) }; refreshOld(); return }
            failedAgain(s0, gitErrorText(e))
            return
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            failedAgain(s0, gitErrorText(e))
            return
        }
        if (s0.stale != null) set { it.copy(stale = null) }
        if (r.same) { settleOps(s0.repos); catchUp(); return }
        val keep = r.repos.map { it.repo }.toSet()
        val repos = gitLabelled(r.repos)
        set { s ->
            s.copy(
                loaded = true, error = null, rev = r.rev, repos = repos, truncated = r.truncated,
                selected = if (s.selected in keep) s.selected else r.repos.firstOrNull()?.repo.orEmpty(),
                views = s.views.filterKeys { it in keep },
                ops = s.ops + r.repos.mapNotNull { it.op?.takeIf { op -> op.running && !ended(op.id) } }.associateBy { it.id },
            )
        }
        settleOps(r.repos)
        // Each repository's commit text kept on this device, there before its box shows (A15).
        for (x in r.repos) restoreDraft(x.repo)
        fillMergeMessages()
        catchUp()
    }

    /*
     * What each view was read at (F54): the repository's rev of its last good read, by "info:", "graph:", "refs:",
     * "stashes:", "conflicts:" and "diff:" (the open one) and the repository. A read that failed holds none, so the next quiet question (`same` or not) reads it
     * again; one read at the rev the list has is not asked again.
     */
    private val held = HashMap<String, String>()
    private fun revOf(repo: String) = _state.value.repos.firstOrNull { it.repo == repo }?.rev.orEmpty()
    private fun hold(key: String, rev: String, ok: Boolean) { if (ok) held[key] = rev else held.remove(key) }
    private fun stale(key: String, repo: String) = held["$key:$repo"] != revOf(repo)

    /**
     * The views that are shown and older than their repository, read again; the graph only while it is in view, the
     * lists of branches and stashes only after a failed read (their sheets read them when they open, A20).
     */
    private suspend fun catchUp() {
        val s = _state.value
        for (x in s.repos) {
            val repo = x.repo
            if ((repo == s.selected || repo in s.open || s.views[repo] != null) && stale("info", repo)) loadInfo(repo)
            if (s.graph[repo] != null && graphShown(repo) && graphBehind(repo)) reloadGraph(repo)
            if (s.refsError.containsKey(repo) || (s.refs.containsKey(repo) && graphShown(repo) && stale("refs", repo))) loadRefs(repo)
            if (s.stashesError.containsKey(repo)) loadStashes(repo)
            // The conflicts list and the open diff hold a rev too (F206): a failed or cancelled read is asked again.
            if ((s.conflicts.containsKey(repo) || x.doing != null || x.counts.conflicted > 0) && stale("conflicts", repo)) loadConflicts(repo)
            if (s.diff?.repo == repo && stale("diff", repo)) underneath()
        }
    }

    private fun graphShown(repo: String) = _state.value.let { it.view == "graph" && it.selected == repo }

    /*
     * git's own message for the commit that ends a merge fills an empty commit box once (README contract 7, F109). What
     * was filled is kept on the device beside the draft: when the merge ends (aborted, finished elsewhere) and the box
     * still says it, the box is emptied and the mark forgotten, so the next ordinary commit does not go out as "Merge
     * branch x", and the same merge started again fills it again (F193). The kept work on its conflicts goes too (F205).
     */
    private fun filledKey(repo: String) = "filled:$project:$repo"
    private fun fillMergeMessages() {
        for (x in _state.value.repos) {
            val filled = prefs.get(filledKey(x.repo))
            val m = x.doing?.message?.trim()?.ifEmpty { null }
            if (x.doing == null) {
                if (filled != null) {
                    restoreDraft(x.repo)
                    if (_state.value.draft(x.repo).trim() == filled) setDraft(x.repo, "")
                    prefs.put(filledKey(x.repo), null)
                }
                // A stash that stopped on conflicts has no `doing`: its files still hold the work.
                if (x.counts.conflicted == 0) conflictWork.keys.removeAll { k -> k.startsWith("${x.repo}:") }
                continue
            }
            if (m == null || filled == m) continue
            prefs.put(filledKey(x.repo), m)
            restoreDraft(x.repo)
            if (_state.value.draft(x.repo).isBlank()) setDraft(x.repo, m)
        }
    }

    /**
     * An operation the store holds as running that the server's list no longer shows running (its end event was
     * missed: the stream dropped, the phone slept): asked once for how it ended.
     */
    private suspend fun settleOps(repos: List<GitRepo>) {
        val running = repos.mapNotNull { it.op?.takeIf { op -> op.running }?.id }.toSet()
        for (id in _state.value.ops.keys - running) {
            try { onOp(api.op(id)) } catch (e: ApiException) {
                if (e.notFound) _state.value.ops[id]?.let { op -> set { it.copy(ops = it.ops - id) }; idle(op.repo, opTicket.remove(id)) }
            } catch (e: CancellationException) { throw e } catch (_: Exception) { }
        }
    }

    private suspend fun refreshOld() {
        val s0 = _state.value
        val info = try { api.status(project) } catch (e: CancellationException) { throw e } catch (e: Exception) {
            // One failed question does not turn a tab already shown into the error page (A25); a first one does.
            val words = gitErrorText(e)
            if (s0.loaded && s0.repos.isNotEmpty() && (e as? ApiException)?.offline == true) { failedAgain(s0, words); return }
            if (s0.error != words) set { it.copy(loaded = true, error = words, stale = null, repos = emptyList()) }
            return
        }
        if (s0.stale != null) set { it.copy(stale = null) }
        // Compared whole: equal is the same as `same`.
        if (s0.loaded && s0.views[""]?.info == info && s0.error == null) return
        val repo = legacyRepo(project, info)
        set { it.copy(loaded = true, error = null, repos = listOf(repo), selected = "", views = it.views + ("" to GitRepoView(info))) }
        if (s0.diff != null) underneath()
        if (s0.graph[""]?.rows?.isNotEmpty() == true) reloadGraph("")
    }

    private fun onEvent(e: ServerEvent) {
        if (e.project != project) return
        when (e.name) {
            "git" -> poke()
            "git-op" -> e.data["op"]?.let { attempt { CrundiJson.decodeFromJsonElement<GitOp>(it) }.getOrNull() }?.let(::onOp)
        }
    }

    /** An operation moved or ended (an event, or a phone back from sleep). */
    fun onOp(op: GitOp) {
        if (op.id.isNotEmpty() && ended(op.id)) return
        if (op.running) { set { it.copy(ops = it.ops + (op.id to op)) }; return }
        if (!_state.value.ops.containsKey(op.id)) {
            // Not this store's (or its "running" answer has not come): its own act stays in progress meanwhile.
            synchronized(early) { early[op.id] = op; if (early.size > 32) early.remove(early.keys.first()) }
            return
        }
        // This store's own: an act it started, or one whose answer is still on its way (its repository is held busy here).
        val mine = opTicket.containsKey(op.id) || opDone.containsKey(op.id) || opAct.containsKey(op.id) || _state.value.doing.containsKey(op.repo)
        if (!mine) {
            /*
             * Another client's operation (seen running in the list or by its events): it ends here as a read again
             * (F203). Its conflicts and its failure are that client's to show: nothing open here closes, and no Pull or
             * Force push… is offered. Kept as early, so if it was this store's own after all (its answer still on the
             * way), that answer takes it whole.
             */
            set { it.copy(ops = it.ops - op.id) }
            synchronized(early) { early[op.id] = op; if (early.size > 32) early.remove(early.keys.first()) }
            poke()
            return
        }
        set { it.copy(ops = it.ops - op.id) }
        idle(op.repo, opTicket.remove(op.id))
        val then = opDone.remove(op.id)
        // (Its answer not come yet: the act its repository is held busy for, when it is this one.)
        val again = opAct.remove(op.id) ?: asking[op.repo]?.takeIf { it.act == op.act && _state.value.doing[op.repo] == op.act }
        if (!end(op.id)) return
        if (op.state == "done" && then != null) scope.launch { then() }
        when {
            op.state == "done" -> { set { it.copy(failures = it.failures - op.repo, retry = it.retry - op.repo) }; if (op.said.isNotEmpty()) _said.tryEmit(saidOf(again?.act, again?.args.orEmpty(), op.said)) }
            op.error?.code == "conflict" -> scope.launch { openConflicts(op.repo) }
            op.state == "cancelled" -> _said.tryEmit(op.said.ifEmpty { "Cancelled" })
            // The act it came from, so its ways on (Try again, Merge, Push and track) run it again (F50).
            op.error != null -> set { it.copy(failures = it.failures + (op.repo to op.error.copy(act = again?.act ?: op.act.ifEmpty { null })), retry = if (again != null) it.retry + (op.repo to again) else it.retry - op.repo) }
        }
        poke()
    }

    // ─── Views ───

    /** The repository in view (the picker): what was open over the last one closes; its graph is read when shown. */
    fun select(repo: String) {
        if (_state.value.selected != repo) set { it.copy(selected = repo, pages = emptyList(), diff = null, conflict = null, compare = null, history = null, blame = null, picked = emptyList()) }
        if (_state.value.views[repo]?.info == null) scope.launch { loadInfo(repo) }
        if (_state.value.view == "graph") showGraph(repo)
    }

    /** The graph comes into view: read it, or read it again if the repository changed while it was not shown (A20). */
    private fun showGraph(repo: String) {
        if (_state.value.graph[repo] == null) openGraph(repo)
        else if (graphBehind(repo)) scope.launch { reloadGraph(repo) }
    }

    /** Unfold or fold a repository's own changes (G1), kept for the project. */
    fun fold(repo: String, open: Boolean) {
        set { it.copy(open = if (open) it.open + repo else it.open - repo) }
        prefs.put(foldsKey(), _state.value.open.joinToString("\n") { "r:$it" }.ifEmpty { null })
        if (open && _state.value.views[repo]?.info == null) scope.launch { loadInfo(repo) }
    }

    suspend fun loadInfo(repo: String) {
        // Read again after a failure: the reason stays until the answer, so a quiet question draws nothing meanwhile.
        _state.value.views[repo].let { v -> if (v?.info == null && v?.error == null) set { it.copy(views = it.views + (repo to GitRepoView(loading = true))) } }
        val rev = revOf(repo)
        val v = try { GitRepoView(api.status(project, repoArg(repo))) } catch (e: CancellationException) { throw e } catch (e: Exception) { GitRepoView(_state.value.views[repo]?.info, error = gitErrorText(e)) }
        hold("info:$repo", rev, v.error == null)
        set { it.copy(views = it.views + (repo to v)) }
        val i = v.info
        if (i != null && (i.doing != null || i.conflicted.isNotEmpty()) && !_state.value.conflicts.containsKey(repo)) loadConflicts(repo)
    }

    /** The graph from the top ([refs] only these branches; [search] a flat list). */
    fun openGraph(repo: String, refs: List<String> = emptyList(), search: String = "") {
        graphPlaces.remove(repo)
        graphMore -= repo
        set { it.copy(graph = it.graph + (repo to GitGraphView(loading = true, refs = refs, search = search, opened = ++graphOpens))) }
        scope.launch { graphPage(repo, more = false) }
    }

    /** The next page, as the list nears its end. [firstVisible] keeps the place if the refs moved meanwhile (F53: only then). */
    fun moreGraph(repo: String, firstVisible: String? = null) {
        val g = _state.value.graph[repo] ?: return
        if (g.loading || g.end) return
        if (firstVisible != null) graphTop[repo] = firstVisible else graphTop.remove(repo)
        graphMore += repo
        set { it.copy(graph = it.graph + (repo to g.copy(loading = true, error = null))) }
        scope.launch { graphPage(repo, more = true) }
    }

    /*
     * Where the graph's list was scrolled, kept while the tab is away (A18); not state, so keeping it draws nothing. The
     * place belongs to one opening of the graph: a search, a cleared search or another filter opens at the top, though
     * the old list, leaving the screen, keeps its place after openGraph forgot it (F189).
     */
    private val graphPlaces = HashMap<String, Triple<Int, Int, Int>>()
    private var graphOpens = 0
    fun graphPlace(repo: String, opened: Int): Pair<Int, Int> = graphPlaces[repo]?.takeIf { it.first == opened }?.let { it.second to it.third } ?: (0 to 0)
    fun keepGraphPlace(repo: String, opened: Int, index: Int, offset: Int) { graphPlaces[repo] = Triple(opened, index, offset) }

    /** The view scrolled to the kept place: it is let go, so no later page or reload jumps there again (F53). */
    fun anchorUsed(repo: String) = set { s -> s.graph[repo]?.takeIf { it.anchor != null }?.let { s.copy(graph = s.graph + (repo to it.copy(anchor = null))) } ?: s }

    /*
     * Each read of a graph takes a number, and only the latest one writes (F55): a slow search answered after the box
     * was cleared, or a page after the filter changed, is dropped.
     */
    private var graphReads = 0
    private val graphRead = HashMap<String, Int>()
    /** The first commit in view when the last page was asked for: the place kept if the refs moved under that page. */
    private val graphTop = HashMap<String, String>()
    /** A next page asked for and not written yet: a quiet reload that overtakes it asks for it again (F206). */
    private val graphMore = HashSet<String>()

    /*
     * The rev each graph's read from the top (not a next page) is out at (card 312160ec): coming back to the graph, or a
     * refresh, while it is out at the rev the list has asks nothing more; one out at an older rev is overtaken.
     */
    private val graphOut = HashMap<String, String>()
    private fun graphBehind(repo: String) = stale("graph", repo) && graphOut[repo] != revOf(repo)

    private suspend fun reloadGraph(repo: String) = graphPage(repo, more = false, quiet = true)

    private suspend fun graphPage(repo: String, more: Boolean, quiet: Boolean = false, again: Boolean = false) {
        val n = ++graphReads
        graphRead[repo] = n
        val rev = revOf(repo)
        if (!more) graphOut[repo] = rev else graphOut.remove(repo)
        val g = _state.value.graph[repo] ?: GitGraphView()
        val next = try {
            if (!_state.value.graphs || _state.value.collaborator) {
                // An older server, or a collaborator (the graph holds other people's work, 3.6): today's history, a plain list.
                // A quiet reload reads as many as were shown, so the place is kept (A14).
                val log = api.log(project, limit = if (quiet) maxOf(50, g.rows.size) else 50, skip = if (more) g.rows.size else 0, repo = repoArg(repo))
                val rows = log.commits.map(::legacyRow)
                g.copy(rows = if (more) g.rows + rows else rows, end = !log.more, loading = false, error = null, flat = true)
            } else if (quiet && g.rows.size > GRAPH_PAGE_MAX) {
                // More rows than one page holds: read again page by page up to as many as were shown (A14).
                val rows = ArrayList<GitGraphRow>()
                var cursor: String? = null
                var flat = false
                do {
                    val page = api.graph(project, repoArg(repo), limit = minOf(GRAPH_PAGE_MAX, maxOf(100, g.rows.size - rows.size)), cursor = cursor, refs = g.refs, search = g.search.ifEmpty { null })
                    rows += page.rows; cursor = page.cursor; flat = page.flat
                } while (cursor != null && rows.size < g.rows.size)
                g.copy(rows = rows, cursor = cursor, end = cursor == null, loading = false, error = null, flat = flat)
            } else {
                val limit = if (quiet) maxOf(100, g.rows.size) else 100
                val page = api.graph(project, repoArg(repo), limit = limit, cursor = if (more) g.cursor else null, refs = g.refs, search = g.search.ifEmpty { null })
                g.copy(rows = if (more) g.rows + page.rows else page.rows, cursor = page.cursor, end = page.cursor == null, loading = false, error = null, flat = page.flat)
            }
        } catch (e: GitStale) {
            if (graphRead[repo] != n) return
            // The refs moved under the page: start again from the top, keeping the place by the commit first in view.
            set { it.copy(graph = it.graph + (repo to GitGraphView(loading = true, refs = g.refs, search = g.search, anchor = graphTop.remove(repo) ?: g.anchor ?: g.rows.firstOrNull()?.hash, opened = g.opened))) }
            return graphPage(repo, more = false)
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            // A branch of the filter is gone (README contract 10): it leaves the filter and the graph is asked again, once.
            val missing = ((e as? ApiException)?.body?.takeIf { it.str("code") == "not-found" }?.get("refs") as? kotlinx.serialization.json.JsonArray)
                ?.mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }.orEmpty()
            if (!again && missing.isNotEmpty() && g.refs.any { it in missing }) {
                if (graphRead[repo] != n) return
                set { it.copy(graph = it.graph + (repo to GitGraphView(loading = true, refs = g.refs - missing.toSet(), search = g.search, opened = ++graphOpens))) }
                return graphPage(repo, more = false, again = true)
            }
            g.copy(loading = false, error = gitErrorText(e))
        }
        if (graphRead[repo] != n) return
        graphOut.remove(repo)
        hold("graph:$repo", rev, next.error == null)
        // A page asked for before this read and dropped by it: asked again, so the end of the list does not look finished.
        val wanted = graphMore.remove(repo) && !more
        set { it.copy(graph = it.graph + (repo to next)) }
        if (wanted && !next.end && next.error == null) moreGraph(repo)
    }

    /** The branches, remotes and tags. Not read: the reason goes where they are listed (the sheets, the menus), F56. */
    suspend fun loadRefs(repo: String) {
        if (!_state.value.graphs) return
        val rev = revOf(repo)
        attempt { api.refs(project, repoArg(repo)) }
            .onSuccess { r -> hold("refs:$repo", rev, true); set { it.copy(refs = it.refs + (repo to r), refsError = it.refsError - repo) } }
            .onFailure { e -> hold("refs:$repo", rev, false); set { it.copy(refsError = it.refsError + (repo to gitErrorText(e))) } }
    }

    suspend fun loadStashes(repo: String) {
        if (!_state.value.graphs) return
        val rev = revOf(repo)
        attempt { api.stashes(project, repoArg(repo)) }
            .onSuccess { r -> hold("stashes:$repo", rev, true); set { it.copy(stashes = it.stashes + (repo to r.stashes), stashesError = it.stashesError - repo) } }
            .onFailure { e -> hold("stashes:$repo", rev, false); set { it.copy(stashesError = it.stashesError + (repo to gitErrorText(e))) } }
    }

    // ─── The diff ───

    /** Open a file's diff: it takes the place of an open one (a commit's details stay under it). */
    fun openDiff(repo: String, file: String, of: String, from: String? = null) {
        set { it.copy(diff = GitDiffView(repo, file, of, from), pages = it.pages.filterNot { p -> p is GitDiffPage } + GitDiffPage(repo)) }
        scope.launch { loadDiff() }
    }

    fun closeDiff() = set { it.copy(diff = null, pages = it.pages.filterNot { p -> p is GitDiffPage }) }

    /** Side by side or unified, as the person chose: remembered on this device. */
    fun setSplit(split: Boolean) {
        prefs.put(SPLIT_KEY, if (split) "1" else "0")
        set { it.copy(splitChosen = split) }
    }

    // ─── Pages: what is open over the tab, and Back ───

    /** Changes or Graph (G2). Whatever was open over the other view closes. */
    fun setView(view: String) {
        if (_state.value.view == view) return
        set { it.copy(view = view, pages = emptyList(), diff = null, conflict = null, compare = null, history = null, blame = null, picked = emptyList()) }
        val s = _state.value
        if (view == "graph") showGraph(s.selected)
    }

    /** Back closes the innermost screen; false when nothing was open (the system then goes back itself). */
    fun back(): Boolean {
        val top = _state.value.pages.lastOrNull() ?: return false
        set { s ->
            val rest = s.pages.dropLast(1)
            s.copy(
                pages = rest,
                diff = if (top is GitDiffPage) null else s.diff,
                conflict = if (top is GitConflictPage) null else s.conflict,
                compare = if (top is GitComparePage) null else s.compare,
                history = if (top is GitFilePage && rest.none { it is GitFilePage }) null else s.history,
                blame = if (top is GitFilePage && rest.none { it is GitFilePage }) null else s.blame,
            )
        }
        // Back from an earlier version's blame: the one under it is read again.
        val under = _state.value.page as? GitFilePage
        if (top is GitFilePage && under != null) loadFilePage(under)
        return true
    }

    /** Close everything opened over the tab. */
    fun closePages() = set { it.copy(pages = emptyList(), diff = null, conflict = null, compare = null, history = null, blame = null) }

    /**
     * A commit's details (G7). [over]: opened from another commit (a parent), so Back returns to it; otherwise it
     * takes the place of what was open. A stash opens the same way with [stash].
     */
    fun openCommit(repo: String, hash: String, stash: Boolean = false, over: Boolean = false) {
        set { s ->
            val keep = if (over) s.pages.filterNot { it is GitDiffPage } else emptyList()
            s.copy(pages = keep + GitCommitPage(repo, hash, stash), diff = null)
        }
        if (_state.value.commit(repo, hash)?.info == null) scope.launch { loadCommit(repo, hash) }
    }

    suspend fun loadCommit(repo: String, hash: String) {
        val key = "$repo:$hash"
        set { it.copy(commits = it.commits + (key to (it.commits[key]?.copy(loading = true, error = null) ?: GitCommitView()))) }
        val v = try {
            if (_state.value.graphs) GitCommitView(api.commitInfo(project, repoArg(repo), hash), loading = false)
            else api.show(project, hash).let { d -> GitCommitView(legacyCommit(d), loading = false, patch = d.diff) }
        } catch (e: CancellationException) { throw e } catch (e: Exception) { GitCommitView(loading = false, error = gitErrorText(e)) }
        set { it.copy(commits = it.commits + (key to v)) }
    }

    /**
     * A merge compared with its parent [at]: the files are that parent's own, not the first's. A server that does not
     * know `against` answers with the first parent's: the compare of the two has them.
     */
    fun commitAgainst(repo: String, hash: String, at: Int) {
        val key = "$repo:$hash"
        val v = _state.value.commits[key] ?: return
        val p = v.info?.parents?.getOrNull(at) ?: return
        fun choose(n: Int) = set { it.copy(commits = it.commits + (key to (it.commits[key] ?: v).copy(parent = n))) }
        choose(at)
        if (_state.value.commits[key]?.shown != null) { followSide(repo, hash, at); return }
        scope.launch {
            try {
                val got = api.commitInfo(project, repoArg(repo), hash, against = p)
                val side = if (got.against == p) GitCommitSide(got.files, got.more)
                    else api.compare(project, repoArg(repo), p, hash).let { c -> GitCommitSide(c.files, (c.filesCount - c.files.size).coerceAtLeast(0)) }
                set { s -> s.commits[key]?.let { c -> s.copy(commits = s.commits + (key to c.copy(sides = c.sides + (at to side)))) } ?: s }
                if (_state.value.commits[key]?.parent == at) followSide(repo, hash, at)
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                if (_state.value.commits[key]?.parent == at) choose(0)
                _said.tryEmit(gitErrorText(e))
            }
        }
    }

    /** The commit's open file follows the parent chosen: the same file when that side changed it too, else the first of its list. */
    private fun followSide(repo: String, hash: String, at: Int) {
        val s = _state.value
        val d = s.diff?.takeIf { it.repo == repo && it.of.startsWith("commit:$hash") } ?: return
        val v = s.commits["$repo:$hash"] ?: return
        val files = v.shown?.files.orEmpty()
        val f = files.firstOrNull { it.file == d.file } ?: files.firstOrNull() ?: run { closeDiff(); return }
        openDiff(repo, f.file, "commit:$hash" + if (at > 0) ":" + v.info!!.parents[at] else "", f.from)
    }

    fun chooseLines(sel: DiffSelection) = set { s -> s.diff?.let { s.copy(diff = it.copy(selection = sel)) } ?: s }

    /** Whole file or changed parts (O3), remembered on this device. */
    fun setWholeFile(whole: Boolean) {
        prefs.put(WHOLE_KEY, if (whole) "1" else null)
        set { it.copy(wholeFile = whole) }
        if (_state.value.diff != null) scope.launch { loadDiff() }
    }

    /** "Show all of it": past the cut. */
    fun showAll() { set { s -> s.diff?.let { s.copy(diff = it.copy(full = true)) } ?: s }; scope.launch { loadDiff() } }

    fun reloadDiff() = scope.launch { loadDiff() }

    suspend fun loadDiff() {
        val d = _state.value.diff ?: return
        val s = _state.value
        val rev = revOf(d.repo)
        val next = try {
            var patch: String? = null
            val data = when {
                s.graphs -> api.diffParts(project, repoArg(d.repo), d.file, d.of, whole = s.wholeFile, from = d.from, full = d.full)
                // An older server: a commit's file is cut from the commit's own patch.
                d.of.startsWith("commit:") -> legacyDiff(d.file, filePatch(s.commit(d.repo, d.of.removePrefix("commit:").substringBefore(':'))?.patch.orEmpty(), d.file))
                // An untracked file has no diff from git: it is shown all added, and staged whole by Stage.
                else -> api.diff(project, d.file, staged = d.of == "index").let { g ->
                    patch = g.diff.ifEmpty { null }
                    legacyDiff(d.file, g.diff.ifEmpty { if (g.new.isNotEmpty() && g.old.isEmpty()) newFileDiff(d.file, g.new) else "" })
                }
            }
            data to patch
        } catch (e: CancellationException) { throw e } catch (e: Exception) { e }
        // Written into the diff as it is now, so lines chosen while it was read are kept (A24).
        _state.value.diff.let { now -> if (now?.file == d.file && now.of == d.of && now.repo == d.repo) hold("diff:${d.repo}", rev, next !is Exception) }
        set { st ->
            val now = st.diff
            if (now?.file != d.file || now.of != d.of || now.repo != d.repo) return@set st
            st.copy(diff = when (next) {
                is Exception -> now.copy(loading = false, error = gitErrorText(next))
                else -> {
                    @Suppress("UNCHECKED_CAST") val pair = next as Pair<GitFileDiff, String?>
                    val (data, patch) = pair
                    now.copy(data = data, loading = false, error = null, changed = false, selection = if (data == now.data) now.selection else DiffSelection(), patch = patch)
                }
            })
        }
        // The file was staged whole meanwhile: the diff follows it to Staged rather than stay as "No differences" (F66).
        val after = _state.value.diff
        if (after != null && after.of == "work" && after.data?.hunks?.isEmpty() == true && after.data.binary.not()) {
            val info = _state.value.views[after.repo]?.info
            if (info != null && info.staged.any { it.file == after.file } && info.changes.none { it.file == after.file }) {
                set { it.copy(diff = after.copy(of = "index", data = null, loading = true)) }
                loadDiff()
            }
        }
    }

    /** The repository changed under an open diff: reload it, unless lines are chosen (then say so). */
    private suspend fun underneath() {
        val d = _state.value.diff ?: return
        if (d.selection.isEmpty) loadDiff() else set { it.copy(diff = d.copy(changed = true)) }
    }

    // ─── The commit text ───

    fun setDraft(repo: String, text: String) {
        set { it.copy(drafts = it.drafts + (repo to text)) }
        prefs.put(draftKey(repo), text.ifEmpty { null })
    }

    /** The text kept on this device for [repo], read when it is first shown. */
    fun restoreDraft(repo: String) {
        if (_state.value.drafts.containsKey(repo)) return
        prefs.get(draftKey(repo))?.let { t -> set { it.copy(drafts = it.drafts + (repo to t)) } }
    }

    // ─── Writes ───

    /*
     * Each act holds its repository's "doing" with a ticket, and only that act's end lets it go: an operation's end
     * event can come before the act's answer (seen live), and the person may start the next act meanwhile, whose
     * "doing" the late answer must not clear. The store runs on one thread (its screen's scope).
     */
    private var tickets = 0
    private val holding = HashMap<String, Int>()
    private val opTicket = HashMap<String, Int>()
    /** What an act does when it has worked, kept while it runs as an operation (its end comes later, as an event). */
    private val opDone = HashMap<String, suspend () -> Unit>()

    /** [repo] is doing [act]: its ticket. */
    private fun busy(repo: String, act: String): Int {
        val n = ++tickets
        holding[repo] = n
        set { it.copy(doing = it.doing + (repo to act)) }
        return n
    }

    /** The act of [ticket] has ended: [repo]'s "doing" goes, unless a later act holds it. */
    private fun idle(repo: String, ticket: Int?) {
        if (ticket == null || holding[repo] != ticket) return
        holding.remove(repo)
        asking.remove(repo)
        set { it.copy(doing = it.doing - repo) }
    }

    /** A failure of today's routes (stage, unstage, commit): the server's own code and detail when it sent them (F59). It has no way on to try again. */
    private fun fail(repo: String, e: Throwable, act: String? = null) = set { it.copy(failures = it.failures + (repo to errorOf(e).copy(act = act)), retry = it.retry - repo) }

    /** Dismissed: the failure goes, and the act it came from with it (F50). */
    fun dismissFailure(repo: String) = set { it.copy(failures = it.failures - repo, retry = it.retry - repo) }

    /** A failure in the same place as any other, with no act to try again. */
    private fun failed(repo: String, e: GitError, act: String? = null) = set { it.copy(failures = it.failures + (repo to e.copy(act = act ?: e.act)), retry = it.retry - repo) }

    fun stage(repo: String, files: List<String>) = plain(repo, "stage") { api.stage(project, files, repoArg(repo)) }
    fun unstage(repo: String, files: List<String>) = plain(repo, "unstage") { api.unstage(project, files, repoArg(repo)) }

    fun commit(repo: String) {
        val msg = _state.value.draft(repo).trim()
        if (msg.isEmpty()) return
        // What was committed leaves the box; words typed while it ran stay (A26).
        if (commitActs) {
            act(repo, "commit", mapOf("message" to msg), onDone = { if (_state.value.draft(repo).trim() == msg) setDraft(repo, ""); refresh() })
            return
        }
        plain(repo, "commit", said = "Committed") {
            api.commit(project, msg, repoArg(repo))
            if (_state.value.draft(repo).trim() == msg) setDraft(repo, "")
            refresh()      // the new HEAD, before Amend can be asked for again: the server refuses to amend another commit (F19)
        }
    }

    /** Amend the last commit (an act, never a flag on `commit`, so an older server cannot mistake it). */
    fun amend(repo: String) {
        val msg = _state.value.draft(repo).trim()
        // The commit it amends (README contract 3): another HEAD meanwhile (a chat committed) answers `stale`.
        val expect = amendHead[repo] ?: _state.value.repos.firstOrNull { it.repo == repo }?.head?.hash?.ifEmpty { null }
        act(repo, "amend", mapOf("message" to msg.ifEmpty { null }, "expect" to expect), onDone = { setDraft(repo, ""); amendHead.remove(repo); set { it.copy(amending = it.amending - repo) } })
    }

    /** The HEAD each repository's amend box was filled in from (F19), and the message it filled in. */
    private val amendHead = HashMap<String, String>()
    private val amendFilled = HashMap<String, String>()

    private fun amendWentStale(repo: String) {
        amendHead.remove(repo)
        amendFilled.remove(repo)?.let { m -> if (_state.value.draft(repo).trim() == m.trim()) setDraft(repo, "") }
        set { it.copy(amending = it.amending - repo) }
    }

    /** The commit box amends (G4): it fills in the last commit's message when the box is empty, and its button says Amend. */
    fun setAmend(repo: String, on: Boolean) {
        set { it.copy(amending = if (on) it.amending + repo else it.amending - repo) }
        val head = _state.value.repos.firstOrNull { it.repo == repo }?.head?.hash?.ifEmpty { null }
        if (on && head != null) amendHead[repo] = head else amendHead.remove(repo)
        if (!on) amendFilled.remove(repo)
        if (!on || _state.value.draft(repo).isNotBlank() || head == null) return
        scope.launch {
            if (_state.value.commit(repo, head)?.info == null) loadCommit(repo, head)
            val c = _state.value.commit(repo, head)?.info ?: return@launch
            if (repo in _state.value.amending && _state.value.draft(repo).isBlank()) {
                val m = listOf(c.subject, c.body).filter { it.isNotBlank() }.joinToString("\n\n")
                amendFilled[repo] = m
                setDraft(repo, m)
            }
        }
    }

    /** Fetch, all remotes, with [prune] ("Fetch all and prune"). */
    fun fetch(repo: String, prune: Boolean = false) = act(repo, "fetch", mapOf("prune" to prune.takeIf { it }))

    /** Pull ([how]: ff, merge or rebase; none is git's own setting). An older server: today's route. */
    fun pull(repo: String, how: String? = null) {
        if (!_state.value.graphs) { plain(repo, "pull", said = "Pulled") { api.pull(project) }; return }
        act(repo, "pull", mapOf("how" to how))
    }

    fun push(repo: String, setUpstream: Boolean = false, tags: Boolean = false, force: Boolean = false) {
        if (!_state.value.graphs) { plain(repo, "push", said = "Pushed") { api.push(project) }; return }
        act(repo, "push", mapOf("setUpstream" to setUpstream.takeIf { it }, "tags" to tags.takeIf { it }, "force" to force.takeIf { it }))
    }

    /** Discard [files] (O2: back to what is staged; a new file is deleted). An older server: asked here, in 4.2's words. */
    fun discard(repo: String, files: List<GitChangedFile>) {
        if (!_state.value.graphs) {
            val p = legacyDiscardQuestion(files, _state.value.views[repo]?.info?.staged?.map { it.file }?.toSet().orEmpty())
            set { it.copy(ask = GitAsk(repo, "discard", emptyMap(), p, local = { for (f in files) api.discard(project, f.file) })) }
            return
        }
        act(repo, "discard", mapOf("files" to files.map { it.file }))
    }

    /** Stage, unstage or discard a hunk or lines of the open diff (3.4's token goes back with them). */
    fun lines(to: String, picks: List<DiffPick>) {
        val d = _state.value.diff ?: return
        val data = d.data ?: return
        if (!_state.value.graphs) {
            // An older server stages a whole change from git's own patch (today's stageHunk); nothing else.
            val file = d.patch?.let { DiffParser.parse(it).firstOrNull() }
            if (to != "stage" || d.of != "work" || file == null || picks.any { it.lines != null }) { _said.tryEmit(GIT_UNSUPPORTED); return }
            plain(d.repo, "lines") { for (p in picks) file.hunks.getOrNull(p.id)?.let { h -> api.stageHunk(project, DiffParser.patchFor(file, h)) }; loadDiff() }
            return
        }
        act(d.repo, "lines", mapOf("file" to d.file, "of" to if (d.of == "index") "index" else "work", "to" to to, "diff" to data.token, "hunks" to picks.map { it.toArg() }),
            onDone = { set { s -> s.diff?.let { s.copy(diff = it.copy(selection = DiffSelection())) } ?: s }; loadDiff() })
    }

    /** Any act of 3.3 by its name. */
    fun act(repo: String, act: String, args: Map<String, Any?> = emptyMap(), option: GitAskOption? = null, onDone: suspend () -> Unit = {}) {
        if (!_state.value.graphs) { _said.tryEmit(GIT_UNSUPPORTED); return }
        val n = busy(repo, act)
        asking[repo] = GitRetry(act, args)
        scope.launch {
            val r = api.act(project, repoArg(repo), act, args.filterValues { it != null })
            handle(repo, act, args, r, onDone, option, n)
        }
    }

    private suspend fun handle(repo: String, act: String, args: Map<String, Any?>, r: GitDo, onDone: suspend () -> Unit, option: GitAskOption? = null, ticket: Int? = null) {
        // An end the events already showed is not said again; one they have not is never taken as running after this.
        val endedOp = when (r) { is GitDo.Done -> r.op; is GitDo.Failed -> r.op; is GitDo.Conflict -> r.op; else -> null }?.id?.takeIf { it.isNotEmpty() }
        val shown = endedOp != null && !end(endedOp)
        if (endedOp != null) set { it.copy(ops = it.ops - endedOp) }
        when (r) {
            is GitDo.Done -> {
                idle(repo, ticket)
                set { it.copy(failures = it.failures - repo, retry = it.retry - repo) }
                if (!shown) r.words?.let { _said.tryEmit(saidOf(act, args, it)) }
                onDone()
                poke()
            }
            is GitDo.Running -> {
                // Its events may have ended it already (taken then) or come before this answer (taken now).
                if (ended(r.op.id)) idle(repo, ticket) else {
                    if (ticket != null) opTicket[r.op.id] = ticket
                    opDone[r.op.id] = onDone
                    opAct[r.op.id] = GitRetry(act, args)
                    set { it.copy(ops = it.ops + (r.op.id to r.op)) }
                    synchronized(early) { early.remove(r.op.id) }?.let { onOp(it) }
                }
            }
            // The question keeps what the act does once it has worked (F52). It is there before the act stops being shown as
            // running: never a moment where nothing runs and nothing is asked.
            is GitDo.Confirm -> { set { it.copy(ask = GitAsk(repo, act, args, r.preview, option = option, then = onDone)) }; idle(repo, ticket) }
            is GitDo.Stale -> { set { it.copy(ask = (it.ask ?: GitAsk(repo, act, args, r.preview, option = option, then = onDone)).copy(preview = r.preview, stale = true, busy = false)) }; idle(repo, ticket) }
            is GitDo.Conflict -> { idle(repo, ticket); set { it.copy(failures = it.failures - repo, retry = it.retry - repo) }; openConflicts(repo); poke() }
            is GitDo.Failed -> if (act == "checkout" && r.error.code == "dirty" && args["changes"] == null) {
                set { it.copy(failures = it.failures - repo, ask = GitAsk(repo, act, args, inTheWay(args, r.error), inWay = true)) }
                idle(repo, ticket)
            } else if (r.error.code == "cancelled") {
                // Cancelled by the person: a note, as the web's toast, not an alert (F66).
                idle(repo, ticket); _said.tryEmit(r.error.error.ifEmpty { "Cancelled" }); poke()
            } else if (act == "amend" && r.error.code == "stale") {
                // HEAD moved since the box was filled (F204): Amend is unticked and its filled message dropped, so the next
                // press is not refused again and the old commit's words do not go on the new one. No Try again: it would.
                amendWentStale(repo)
                set { it.copy(failures = it.failures + (repo to r.error.copy(act = act)), retry = it.retry - repo) }; idle(repo, ticket); poke()
            } else { set { it.copy(failures = it.failures + (repo to r.error.copy(act = act)), retry = it.retry + (repo to GitRetry(act, args))) }; idle(repo, ticket); poke() }
            GitDo.Unsupported -> { idle(repo, ticket); _said.tryEmit(GIT_UNSUPPORTED) }
        }
    }

    /** What each running operation was asked to do, so a failure that comes as its event can be tried again (F50). */
    private val opAct = HashMap<String, GitRetry>()
    /**
     * The act each repository is held busy for, while its answer is on its way: an operation's end that comes as its
     * events before that answer (a fast one, a part stashed) still knows what it was asked (its words, its retry).
     */
    private val asking = HashMap<String, GitRetry>()

    /**
     * A merge, a pull, a rebase or a stash stopped on conflicts (3.3, the web's openConflicts): Changes in view, what
     * was open over it closed, and the first conflicted file open.
     */
    private suspend fun openConflicts(repo: String) {
        set { it.copy(view = "changes", selected = repo, pages = emptyList(), diff = null, conflict = null, compare = null, history = null, blame = null, picked = emptyList(), form = null) }
        loadConflicts(repo)
        val s = _state.value
        val file = s.views[repo]?.info?.conflicted?.firstOrNull()?.file ?: s.conflicts[repo]?.files?.firstOrNull()?.file ?: return
        openConflict(repo, file)
    }

    /** `dirty`'s way on (not a checkout's): the changes stashed ("Before trying again", new files too), then the act again. */
    fun stashThenRetry(repo: String) {
        val r = _state.value.retry[repo] ?: return
        set { it.copy(failures = it.failures - repo) }
        act(repo, "stash-save", mapOf("message" to "Before trying again", "untracked" to true), onDone = {
            set { it.copy(retry = it.retry + (repo to r)) }
            retry(repo)
        })
    }

    /** A failure's way on: the same act again, with [more] arguments (changes: stash, setUpstream, how: merge…). */
    fun retry(repo: String, more: Map<String, Any?> = emptyMap()) {
        val r = _state.value.retry[repo] ?: return
        set { it.copy(failures = it.failures - repo, retry = it.retry - repo) }
        when {
            // An older server: today's routes, which take no arguments.
            !_state.value.graphs && r.act == "pull" -> pull(repo)
            !_state.value.graphs && r.act == "push" -> push(repo)
            // The same act with every argument it had (a push of another branch, to another remote: F51), and the new ones.
            else -> act(repo, r.act, r.args + more)
        }
    }

    // ─── Branches and stashes (step A: check out, create, stash) ───

    /** Check out a local or remote branch ([ref]) or a commit ([hash]). Changes in the way: a question offers Stash or Discard. */
    fun checkout(repo: String, ref: String? = null, hash: String? = null, changes: String? = null) =
        act(repo, "checkout", mapOf("ref" to ref, "hash" to hash, "changes" to changes), onDone = { loadRefs(repo) })

    /** A new branch [name] at [at] (HEAD when null), checked out by default. */
    fun createBranch(repo: String, name: String, at: String? = null, checkout: Boolean = true) =
        act(repo, "branch-create", mapOf("name" to name.trim(), "at" to at, "checkout" to checkout), onDone = { loadRefs(repo) })

    /**
     * Stash with a name. [what]: everything when null (as before), else one part, `staged` or `unstaged` (with
     * `git-stash-parts`); a part never takes [untracked], which goes with everything alone.
     */
    fun stashSave(repo: String, message: String, untracked: Boolean, what: String? = null) =
        act(repo, "stash-save", mapOf("what" to what, "message" to message.trim().ifEmpty { null }, "untracked" to untracked.takeIf { it && what == null }), onDone = { loadStashes(repo) })

    /**
     * Stash one part, at one press (STEP 5): the staged changes ([staged]) or the ones not staged, all of that part or
     * only [files] of it. The server says what went ("Stashed 3 staged files"); the toast adds where they wait.
     */
    fun stashPart(repo: String, staged: Boolean, files: List<String>? = null) =
        act(repo, "stash-save", mapOf("what" to if (staged) "staged" else "unstaged", "files" to files?.takeIf { it.isNotEmpty() }), onDone = { loadStashes(repo) })

    /** apply, pop or drop a stash, always by its hash. */
    fun stash(repo: String, what: String, hash: String) = act(repo, "stash-$what", mapOf("hash" to hash), onDone = {
        loadStashes(repo)
        if (what != "apply") set { s -> s.copy(pages = s.pages.filterNot { it is GitCommitPage && it.hash == hash }) }
    })

    fun stashBranch(repo: String, hash: String, name: String) = act(repo, "stash-branch", mapOf("hash" to hash, "name" to name.trim()), onDone = {
        loadStashes(repo); loadRefs(repo)
        set { s -> s.copy(pages = s.pages.filterNot { it is GitCommitPage && it.hash == hash }) }
    })

    // ─── Step B: the acts that join or rewrite history, branches, tags (3.3) ───

    /** The branch checked out in [repo] ("dev"), or null for a commit without one. */
    fun headBranch(repo: String): String? = _state.value.repos.firstOrNull { it.repo == repo }?.head?.let { h -> h.branch?.takeUnless { h.detached } }

    /** The Merge form for [ref]: the branch it goes into is always said, so another one checked out meanwhile does not take it. */
    fun mergeForm(repo: String, ref: String, into: String? = null) =
        openForm(repo, "merge", listOfNotNull("ref" to ref, (into ?: headBranch(repo))?.let { "into" to it }).toMap())

    /** Merge [ref] into the head: always a merge commit with [noFf]; [squash] commits nothing by itself. */
    fun merge(repo: String, ref: String, message: String? = null, noFf: Boolean = false, squash: Boolean = false) =
        act(repo, "merge", mapOf("ref" to ref, "into" to headBranch(repo), "message" to message?.trim()?.ifEmpty { null }, "noFf" to noFf.takeIf { it }, "squash" to squash.takeIf { it }), onDone = { loadRefs(repo) })

    /** Rebase the head (or [branch]) onto [onto]: the server asks first. */
    fun rebase(repo: String, onto: String, branch: String? = null) = act(repo, "rebase", mapOf("onto" to onto, "branch" to branch), onDone = { loadRefs(repo) })

    /**
     * Cherry-pick [hashes] onto the head, oldest first as the graph has them; [parent] for a merge commit. `on` says
     * which branch was asked for: another one checked out meanwhile, the server asks again. Revert the same.
     */
    fun cherryPick(repo: String, hashes: List<String>, parent: Int? = null) {
        val order = oldestFirst(repo, hashes)
        act(repo, "cherry-pick", mapOf("hashes" to order, "parent" to parent, "on" to headBranch(repo).orEmpty()), onDone = { set { it.copy(picked = emptyList()) } })
    }

    /** [hashes] oldest first: the graph lists the newest first, so its order reversed; ones it has not read go first. */
    fun oldestFirst(repo: String, hashes: List<String>): List<String> {
        val rows = _state.value.graph[repo]?.rows.orEmpty()
        val at = rows.withIndex().associate { it.value.hash to it.index }
        return hashes.distinct().sortedByDescending { at[it] ?: Int.MAX_VALUE }
    }

    /** Choose a commit for the cherry-pick, or let it go again. */
    fun pick(hash: String) = set { s -> s.copy(picked = if (hash in s.picked) s.picked - hash else s.picked + hash) }
    fun clearPicks() = set { it.copy(picked = emptyList()) }

    fun revert(repo: String, hash: String, parent: Int? = null) = act(repo, "revert", mapOf("hash" to hash, "parent" to parent, "on" to headBranch(repo).orEmpty()))

    fun tagCreate(repo: String, name: String, at: String, message: String? = null, push: Boolean = false) =
        act(repo, "tag-create", mapOf("name" to name.trim(), "at" to at, "message" to message?.trim()?.ifEmpty { null }, "push" to push.takeIf { it }), onDone = { loadRefs(repo) })

    /** The remote a tag goes to and is deleted from: origin, else the first one. */
    private fun mainRemote(repo: String) = _state.value.refs[repo]?.remotes.orEmpty().let { rs -> rs.firstOrNull { it.name == "origin" } ?: rs.firstOrNull() }?.name ?: "origin"

    /** Delete a tag: the question carries "On origin too". */
    fun tagDelete(repo: String, name: String) = act(repo, "tag-delete", mapOf("name" to name), option = GitAskOption(remoteToo(mainRemote(repo)), "remote"), onDone = { loadRefs(repo) })

    fun tagPush(repo: String, name: String) = act(repo, "tag-push", mapOf("name" to name))

    fun branchRename(repo: String, name: String, to: String) = act(repo, "branch-rename", mapOf("name" to name, "to" to to.trim()), onDone = { loadRefs(repo) })

    /**
     * Delete a branch; one with an upstream asks with "On origin too", or, where the branch it follows has another name
     * there, "dev on origin too": that one goes with it (then: "Delete both").
     */
    fun branchDelete(repo: String, name: String, hasRemote: Boolean = false) =
        act(repo, "branch-delete", mapOf("name" to name), option = if (hasRemote) GitAskOption(branchToo(repo, name), "remote") else null, onDone = { loadRefs(repo) })

    private fun branchToo(repo: String, name: String): String {
        val refs = _state.value.refs[repo]
        val up = refs?.branches?.firstOrNull { it.name == name }?.upstream ?: return remoteToo(mainRemote(repo))
        // A remote's own name may have a slash in it.
        val remote = refs.remotes.map { it.name }.filter { up.startsWith("$it/") }.maxByOrNull { it.length } ?: up.substringBefore('/')
        return remoteToo(remote, up.removePrefix("$remote/").takeIf { it != name })
    }

    fun remoteBranchDelete(repo: String, name: String) = act(repo, "remote-branch-delete", mapOf("name" to name), onDone = { loadRefs(repo) })

    /** Follow [upstream] ("origin/x"), or nothing when null. */
    fun upstream(repo: String, name: String, upstream: String?) = act(repo, "upstream", mapOf("name" to name, "upstream" to (upstream?.trim()?.ifEmpty { null } ?: NULL_ARG)), onDone = { loadRefs(repo) })

    /** Push a branch that is not the head's, or to another [remote] (Push to…). */
    fun pushBranch(repo: String, branch: String?, setUpstream: Boolean = false, remote: String? = null, tags: Boolean = false, force: Boolean = false) =
        act(repo, "push", mapOf("branch" to branch, "setUpstream" to setUpstream.takeIf { it }, "remote" to remote, "tags" to tags.takeIf { it }, "force" to force.takeIf { it }), onDone = { loadRefs(repo) })

    /** Fetch one remote ([remote]) or all, with [prune]. */
    fun fetchRemote(repo: String, remote: String?, prune: Boolean = false) =
        act(repo, "fetch", mapOf("remote" to remote, "prune" to prune.takeIf { it }), onDone = { loadRefs(repo) })

    /** The question's box ticked or not: the same act is asked again with its argument, and the question changes in place. */
    fun askOption(on: Boolean) {
        val a = _state.value.ask ?: return
        val o = a.option ?: return
        if (a.busy || o.on == on) return
        val args = if (on) a.args + (o.arg to true) else a.args - o.arg
        set { it.copy(ask = a.copy(option = o.copy(on = on), args = args, busy = true)) }
        scope.launch {
            val next = attempt { api.preview(project, repoArg(a.repo), a.act, args.filterValues { it != null }) }
            set { s ->
                val now = s.ask ?: return@set s
                // Read again: the new question in place. Not read: the box goes back and the question stays as it was.
                next.fold({ p -> s.copy(ask = now.copy(preview = p, busy = false)) }, { e -> s.copy(ask = now.copy(busy = false, option = o, args = a.args), failures = s.failures + (a.repo to errorOf(e).copy(act = a.act)), retry = s.retry - a.repo) })
            }
        }
    }

    // ─── Forms that show the server's preview first (Merge, Reset) ───

    /** Open a form for [act] and read what it would do. */
    fun openForm(repo: String, act: String, args: Map<String, Any?>) {
        if (!_state.value.graphs) { _said.tryEmit(GIT_UNSUPPORTED); return }
        set { it.copy(form = GitFormView(repo, act, args)) }
        scope.launch { loadForm() }
    }

    /** The form's options changed ([args]): read its preview again. */
    fun formArgs(args: Map<String, Any?>) {
        val f = _state.value.form ?: return
        if (f.args == args) return
        set { it.copy(form = f.copy(args = args, loading = true, error = null)) }
        scope.launch { loadForm() }
    }

    suspend fun loadForm() {
        val f = _state.value.form ?: return
        val next = try { f.copy(preview = api.preview(project, repoArg(f.repo), f.act, f.args.filterValues { it != null }), loading = false, error = null) }
            catch (e: CancellationException) { throw e } catch (e: Exception) { f.copy(loading = false, error = if ((e as? ApiException)?.notFound == true) GIT_UNSUPPORTED else gitErrorText(e)) }
        set { s -> if (s.form?.act == f.act && s.form.args == f.args) s.copy(form = next.copy(stale = s.form.stale)) else s }
    }

    fun closeForm() = set { s -> if (s.form?.busy == true) s else s.copy(form = null) }

    /**
     * The form's button: its act with [more] arguments (the message, the options), and the preview's token when it has
     * one. `stale` or `confirm` keep it open with the new preview and say so; anything else closes it and is handled as
     * every act is.
     */
    fun submitForm(more: Map<String, Any?> = emptyMap()) {
        val f = _state.value.form ?: return
        if (f.busy) return
        set { it.copy(form = f.copy(busy = true)) }
        val args = f.args + more
        val n = busy(f.repo, f.act)
        scope.launch {
            val token = f.preview?.token?.ifEmpty { null }
            when (val r = api.act(project, repoArg(f.repo), f.act, args.filterValues { it != null }, token = token)) {
                is GitDo.Stale -> { set { it.copy(form = f.copy(preview = r.preview, stale = true, busy = false)) }; idle(f.repo, n) }
                is GitDo.Confirm -> { set { it.copy(form = f.copy(preview = r.preview, stale = token != null, busy = false)) }; idle(f.repo, n) }
                else -> { set { it.copy(form = null) }; handle(f.repo, f.act, args, r, onDone = { loadRefs(f.repo) }, ticket = n) }
            }
        }
    }

    // ─── Compare, file history, blame (G12, G13, G14) ───

    /** Compare [from] with [to] (what [to] has that [from] has not, and the files from their base to [to]). */
    fun openCompare(repo: String, from: String, to: String) {
        if (!_state.value.graphs) { _said.tryEmit(GIT_UNSUPPORTED); return }
        set { s -> s.copy(pages = listOf(GitComparePage(repo)), compare = GitCompareView(repo, from, to), diff = null) }
        scope.launch { loadCompare() }
    }

    /** Change either side; the diff beside it closes. */
    fun setCompare(from: String, to: String) {
        val c = _state.value.compare ?: return
        if (c.from == from && c.to == to) return
        set { s -> s.copy(compare = c.copy(from = from, to = to, data = null, loading = true, error = null), diff = null, pages = s.pages.filterNot { it is GitDiffPage || it is GitCommitPage }) }
        scope.launch { loadCompare() }
    }

    fun swapCompare() { val c = _state.value.compare ?: return; setCompare(c.to, c.from) }

    /** Only in [GitCompareView.to] (false) or only in [GitCompareView.from] (true). */
    fun compareSide(behind: Boolean) = set { s -> s.compare?.let { s.copy(compare = it.copy(behind = behind)) } ?: s }

    suspend fun loadCompare() {
        val c = _state.value.compare ?: return
        val next = try { c.copy(data = api.compare(project, repoArg(c.repo), c.from, c.to), loading = false, error = null) }
            catch (e: CancellationException) { throw e } catch (e: Exception) { c.copy(loading = false, error = if ((e as? ApiException)?.notFound == true) GIT_UNSUPPORTED else gitErrorText(e)) }
        set { s -> if (s.compare?.from == c.from && s.compare.to == c.to) s.copy(compare = next.copy(behind = s.compare.behind)) else s }
    }

    /**
     * A file asked for from outside the tab ([GitOpen]: absolute, or relative to the project): its repository is the one
     * whose folder holds it most closely, and it opens there as [view] ("history", "blame", or "diff": its change). False when no
     * repository holds it.
     */
    fun openPath(path: String, view: String): Boolean {
        val s = _state.value
        val p = path.replace('\\', '/')
        val abs = p.startsWith("/") || Regex("^[A-Za-z]:/").containsMatchIn(p)
        // A relative path is under the root repository ("") at least; an absolute one only under a folder it names.
        fun under(base: String) = if (base.isEmpty()) !abs else p == base || p.startsWith(base.trimEnd('/') + "/")
        val repo = s.repos.filter { under(if (abs) it.dir.replace('\\', '/') else it.repo) }.maxByOrNull { (if (abs) it.dir else it.repo).length } ?: return false
        val base = (if (abs) repo.dir.replace('\\', '/') else repo.repo).trimEnd('/')
        val file = if (base.isEmpty()) p.trimStart('/') else p.removePrefix(base).trimStart('/')
        if (file.isEmpty()) return false
        if (s.selected != repo.repo) select(repo.repo)
        if (view == "diff") openChange(repo.repo, file) else openFileHistory(repo.repo, file, blame = view == "blame")
        return true
    }

    /** What changed in [file] since the last commit: what is not staged first, else what is. */
    private fun openChange(repo: String, file: String) {
        if (_state.value.view != "changes") setView("changes")
        scope.launch {
            if (_state.value.views[repo]?.info == null) loadInfo(repo)
            val f = _state.value.views[repo]?.info?.files.orEmpty().filter { it.file == file }.minByOrNull { it.staged }
            openDiff(repo, file, if (f?.staged == true) "index" else "work", f?.from)
        }
    }

    /** A file's history (G13), or its blame ([blame], G14). It takes the place of what was open. */
    fun openFileHistory(repo: String, file: String, blame: Boolean = false) {
        if (!_state.value.graphs) { _said.tryEmit(GIT_UNSUPPORTED); return }
        val page = GitFilePage(repo, file, blame)
        set { s -> s.copy(pages = listOf(page), diff = null, history = null, blame = null, compare = null) }
        loadFilePage(page)
    }

    /** History or Blame of the file in view. */
    fun setFileView(blame: Boolean) {
        val top = _state.value.pages.lastOrNull { it is GitFilePage } as? GitFilePage ?: return
        if (top.blame == blame) return
        val page = top.copy(blame = blame, rev = if (blame) top.rev else null)
        set { s -> s.copy(pages = s.pages.filterNot { it is GitDiffPage || it is GitCommitPage }.dropLast(1) + page, diff = null) }
        loadFilePage(page)
    }

    /** The file's blame at [rev] (Blame at this commit; Before this, under a block, with the name it had then). Back returns. */
    fun blameAt(repo: String, file: String, rev: String) {
        val page = GitFilePage(repo, file, blame = true, rev = rev)
        set { s -> s.copy(pages = s.pages.filterNot { it is GitDiffPage || it is GitCommitPage } + page, diff = null) }
        loadFilePage(page)
    }

    private fun loadFilePage(p: GitFilePage) {
        val s = _state.value
        if (p.blame) {
            if (s.blame?.file == p.file && s.blame.rev == p.rev && s.blame.repo == p.repo && s.blame.data != null) return
            set { it.copy(blame = GitBlameView(p.repo, p.file, p.rev)) }
            scope.launch { loadBlame(more = false) }
        } else {
            if (s.history?.file == p.file && s.history.repo == p.repo && s.history.commits.isNotEmpty()) return
            set { it.copy(history = GitHistoryView(p.repo, p.file)) }
            scope.launch { loadHistory(more = false) }
        }
    }

    /** The next 50 commits of the file, as the list nears its end. */
    fun moreHistory() {
        val h = _state.value.history ?: return
        if (h.loading || h.end) return
        set { it.copy(history = h.copy(loading = true)) }
        scope.launch { loadHistory(more = true) }
    }

    suspend fun loadHistory(more: Boolean) {
        val h = _state.value.history ?: return
        val next = try {
            val page = api.fileHistory(project, repoArg(h.repo), h.file, if (more) h.cursor else null)
            h.copy(commits = if (more) h.commits + page.commits else page.commits, cursor = page.cursor, end = page.cursor == null, loading = false, error = null)
        } catch (e: CancellationException) { throw e } catch (e: Exception) { h.copy(loading = false, error = if ((e as? ApiException)?.notFound == true) GIT_UNSUPPORTED else gitErrorText(e)) }
        set { s -> if (s.history?.file == h.file && s.history.repo == h.repo) s.copy(history = next) else s }
    }

    /** The next 500 lines of the blame. */
    fun moreBlame() {
        val b = _state.value.blame ?: return
        if (b.loading || !b.more) return
        set { it.copy(blame = b.copy(loading = true)) }
        scope.launch { loadBlame(more = true) }
    }

    suspend fun loadBlame(more: Boolean) {
        val b = _state.value.blame ?: return
        val start = if (more && b.data != null) b.data.start + b.data.text.size else 1
        val next = try {
            val page = api.blame(project, repoArg(b.repo), b.file, b.rev, start = start)
            val joined = if (more && b.data != null) b.data.copy(lines = page.lines, text = b.data.text + page.text, blocks = b.data.blocks + page.blocks) else page
            b.copy(data = joined, loading = false, error = null)
        } catch (e: CancellationException) { throw e } catch (e: Exception) { b.copy(loading = false, error = if ((e as? ApiException)?.notFound == true) GIT_UNSUPPORTED else gitErrorText(e)) }
        set { s -> if (s.blame?.file == b.file && s.blame.rev == b.rev && s.blame.repo == b.repo) s.copy(blame = next) else s }
    }

    // ─── Under way: conflicts, Continue, Skip, Abort (G10, G11) ───

    suspend fun loadConflicts(repo: String) {
        if (!_state.value.graphs || _state.value.collaborator) return
        val rev = revOf(repo)
        attempt { api.conflicts(project, repoArg(repo)) }
            .onSuccess { c -> hold("conflicts:$repo", rev, true); set { it.copy(conflicts = it.conflicts + (repo to c)) } }
            .onFailure { hold("conflicts:$repo", rev, false) }
    }

    fun continueOp(repo: String, message: String? = null) = act(repo, "continue", mapOf("message" to message?.trim()?.ifEmpty { null }), onDone = { setDraft(repo, ""); dropConflicts(repo) })
    fun skipOp(repo: String) = act(repo, "skip", onDone = { loadConflicts(repo) })
    fun abortOp(repo: String) = act(repo, "abort", onDone = { dropConflicts(repo) })

    private fun dropConflicts(repo: String) {
        conflictWork.keys.removeAll { k -> k.startsWith("$repo:") }
        set { it.copy(conflicts = it.conflicts - repo, conflict = null, pages = it.pages.filterNot { p -> p is GitConflictPage }) }
    }

    /** Open a conflicted file (G11). */
    fun openConflict(repo: String, file: String) {
        set { it.copy(conflict = GitConflictView(repo, file), pages = it.pages.filterNot { p -> p is GitConflictPage || p is GitDiffPage } + GitConflictPage(repo, file), diff = null) }
        scope.launch { loadConflict() }
    }

    suspend fun loadConflict() {
        val c = _state.value.conflict ?: return
        val k = conflictWork["${c.repo}:${c.file}"]
        val next = try {
            val data = api.conflict(project, repoArg(c.repo), c.file)
            val same = k?.token == data.token
            c.copy(
                data = data, loading = false, error = null, markers = false,
                choices = if (same) k!!.choices else emptyMap(), base = if (same) k!!.base else emptySet(),
                editing = k?.text != null || (same && k!!.editing), text = k?.text,
            )
        }
            catch (e: CancellationException) { throw e } catch (e: Exception) { c.copy(loading = false, error = gitErrorText(e)) }
        set { s -> if (s.conflict?.file == c.file && s.conflict.repo == c.repo) s.copy(conflict = next) else s }
    }

    private fun conflictSet(f: (GitConflictView) -> GitConflictView) { set { s -> s.conflict?.let { s.copy(conflict = f(it)) } ?: s }; keepConflict() }

    /*
     * What the person did in a conflicted file (its choices, the text edited by hand), kept by file and the file's token
     * (A17, W10): Back, another view, another file or leaving the tab lose nothing; opened again it is all there. After
     * a stale answer (a new token) the choices go, as the parts may differ, but text typed by hand stays.
     */
    private data class ConflictWork(val token: String, val choices: Map<Int, String>, val base: Set<Int>, val editing: Boolean, val text: String?)
    private val conflictWork = HashMap<String, ConflictWork>()

    private fun keepConflict() {
        val c = _state.value.conflict ?: return
        val d = c.data ?: return
        val key = "${c.repo}:${c.file}"
        val edited = c.editing && c.text != null && c.text != d.text
        if (c.choices.isEmpty() && c.base.isEmpty() && !edited) conflictWork.remove(key)
        else conflictWork[key] = ConflictWork(d.token, c.choices, c.base, c.editing, c.text.takeIf { edited })
    }

    /** A conflict's choice: a, b, ab (both, a first) or ba; null chooses again. */
    fun choose(n: Int, choice: String?) = conflictSet { it.copy(choices = if (choice == null) it.choices - n else it.choices + (n to choice)) }
    fun showBase(n: Int, on: Boolean) = conflictSet { it.copy(base = if (on) it.base + n else it.base - n) }

    /** Choose or Edit (the plain editor, with the file's text and its markers). */
    fun editConflict(on: Boolean) = conflictSet { it.copy(editing = on, text = if (on) (it.text ?: it.data?.text) else it.text, markers = false) }
    fun setConflictText(t: String) = conflictSet { it.copy(text = t, markers = false) }

    /**
     * Mark the file resolved: the chosen parts, the edited text ([anyway] past left-over markers), or [how] for the
     * whole file (a, b, keep, delete). Then the next conflicted file, or back to the list.
     */
    fun resolve(how: String? = null, anyway: Boolean = false) {
        val c = _state.value.conflict ?: return
        val d = c.data ?: return
        val args: Map<String, Any?> = when {
            how != null -> mapOf("how" to how)
            c.editing -> mapOf("how" to "text", "text" to c.text.orEmpty(), "anyway" to anyway.takeIf { it })
            else -> mapOf("how" to "parts", "choices" to d.parts.mapNotNull { p -> p.n?.let { c.choices[it] } })
        }
        conflictSet { it.copy(busy = true) }
        val n = busy(c.repo, "resolve")
        scope.launch {
            val r = api.act(project, repoArg(c.repo), "resolve", mapOf("file" to c.file, "conflict" to d.token) + args.filterValues { it != null })
            idle(c.repo, n)
            when {
                // Markers left in the text: the web's question, and its answer marks it resolved anyway (F116).
                r is GitDo.Failed && r.error.code == "markers" -> {
                    conflictSet { it.copy(busy = false, markers = true) }
                    set { it.copy(ask = GitAsk(c.repo, "resolve", emptyMap(), MARKERS_QUESTION, local = { resolve(anyway = true) })) }
                }
                r is GitDo.Failed && r.error.code == "stale" -> { conflictSet { it.copy(busy = false) }; failed(c.repo, r.error, "resolve"); loadConflict() }
                r is GitDo.Failed -> { conflictSet { it.copy(busy = false) }; failed(c.repo, r.error, "resolve") }
                r is GitDo.Unsupported -> { conflictSet { it.copy(busy = false) }; _said.tryEmit(GIT_UNSUPPORTED) }
                else -> {
                    conflictWork.remove("${c.repo}:${c.file}")
                    loadConflicts(c.repo)
                    val next = _state.value.conflicts[c.repo]?.files?.firstOrNull { it.file != c.file }
                    if (next != null) openConflict(c.repo, next.file)
                    else set { s -> s.copy(conflict = null, pages = s.pages.filterNot { it is GitConflictPage }) }
                    poke()
                }
            }
        }
    }

    /** Put a resolved file's conflict back. */
    fun unresolve(repo: String, file: String) = act(repo, "unresolve", mapOf("file" to file), onDone = { loadConflicts(repo) })

    // ─── A collaborator's two buttons (3.6, G18) ───

    /** Push your branch: it goes up so the owner can see the work; nothing is merged. */
    fun collabPush() = collab("push") { val b = api.collabPush(project); _said.tryEmit(if (b.isNotEmpty()) "Pushed $b" else "Pushed") }

    /** Ask the owner to merge, with an optional note. */
    fun collabAskMerge(note: String) = collab("merge") { api.collabAskMerge(project, note.trim()); _said.tryEmit("Sent to the owner") }

    private fun collab(what: String, block: suspend () -> Unit) {
        if (_state.value.collabBusy != null) return
        set { it.copy(collabBusy = what) }
        scope.launch {
            attempt { block() }.onFailure { e -> _said.tryEmit(gitErrorText(e)) }
            set { it.copy(collabBusy = null) }
        }
    }

    /** The question's button: the same act with its token. It stays open and busy until the answer. */
    fun confirm(onDone: suspend () -> Unit = {}) {
        val a = _state.value.ask ?: return
        if (a.busy) return
        if (a.inWay) { set { it.copy(ask = null) }; act(a.repo, a.act, a.args + ("changes" to "stash"), onDone = { loadRefs(a.repo) }); return }
        set { it.copy(ask = a.copy(busy = true)) }
        scope.launch {
            if (a.local != null) {
                attempt { a.local.invoke() }.onFailure { fail(a.repo, it, a.act) }
                set { it.copy(ask = null) }
                poke()
                return@launch
            }
            when (val r = api.act(project, repoArg(a.repo), a.act, a.args.filterValues { it != null }, token = a.preview.token)) {
                is GitDo.Stale -> set { it.copy(ask = a.copy(preview = r.preview, stale = true, busy = false)) }
                is GitDo.Confirm -> set { it.copy(ask = a.copy(preview = r.preview, stale = true, busy = false)) }
                else -> { set { it.copy(ask = null) }; handle(a.repo, a.act, a.args, r, a.then ?: onDone) }
            }
        }
    }

    /** The third button of a checkout's question: discard what is in the way (the server says what is lost and asks). */
    fun askAlt() {
        val a = _state.value.ask?.takeIf { it.inWay && !it.busy } ?: return
        set { it.copy(ask = null) }
        act(a.repo, a.act, a.args + ("changes" to "discard"), onDone = { loadRefs(a.repo) })
    }

    /** Cancel: closes the question, never while its answer runs. */
    fun dismissAsk() = set { s -> if (s.ask?.busy == true) s else s.copy(ask = null) }

    /** A short note for the toast. */
    fun say(text: String) { _said.tryEmit(text) }

    /** Stop a running fetch, pull or push. */
    fun cancelOp(id: String) = scope.launch { if (!api.cancel(id)) _said.tryEmit("It can no longer be cancelled") }

    private fun plain(repo: String, act: String, said: String? = null, block: suspend () -> Unit) {
        val n = busy(repo, act)
        scope.launch {
            try {
                attempt { block() }
                    .onSuccess { set { it.copy(failures = it.failures - repo, retry = it.retry - repo) }; said?.let { _said.tryEmit(it) } }
                    .onFailure { fail(repo, it, act) }
            } finally { idle(repo, n) }
            poke()
        }
    }

    /** The server's GitError when its answer has a code (a hook's words in its detail), else the words of the failure. */
    private fun errorOf(e: Throwable): GitError {
        val b = (e as? ApiException)?.body
        if (b != null && b["code"] != null) attempt { CrundiJson.decodeFromJsonElement<GitError>(b) }.getOrNull()?.let { return if (it.error.isEmpty()) it.copy(error = gitErrorText(e)) else it }
        return GitError(gitErrorText(e), if ((e as? ApiException)?.offline == true) "network" else "git")
    }

    companion object {
        const val WHOLE_KEY = "diff-whole"
        const val SPLIT_KEY = "diff-split"
        /** The question when the edited text still has conflict markers, in the web's words. */
        val MARKERS_QUESTION = GitPreview(
            act = "resolve", title = "The text still has conflict markers",
            body = "Lines starting <<<<<<<, ======= or >>>>>>> are still in it. Mark it resolved anyway?", confirm = "Mark resolved",
        )
        /** A part's stash says where it waits (STEP 5); every other act's words are the server's alone. */
        fun saidOf(act: String?, args: Map<String, Any?>, said: String): String =
            if (act == "stash-save" && args["what"] != null) said.trimEnd().trimEnd('.') + ". Stashes… brings them back" else said
        /** The most rows one graph page holds (the server's cap). */
        const val GRAPH_PAGE_MAX = 300
        /** The box of the Delete questions (the mockup's words). */
        /** The box of a delete's question: "On origin too", or "dev on origin too" for a branch called otherwise there. */
        fun remoteToo(remote: String, other: String? = null) = if (other != null) "$other on $remote too" else "On $remote too"
        /** A checkout's question when changes are in the way, in the web's words, with the server's list. */
        fun inTheWay(args: Map<String, Any?>, e: GitError) = GitPreview(
            act = "checkout", title = "Check out ${args["ref"] ?: (args["hash"] as? String)?.take(7) ?: ""}?",
            body = e.error, confirm = "Stash and check out", files = e.files,
        )

        /** `upstream: null` (follow nothing): sent as JSON null, unlike an argument left out. */
        val NULL_ARG = kotlinx.serialization.json.JsonNull

        /** Today's show as commit details: refs as names become marks. */
        fun legacyCommit(d: GitCommitDetail) = GitCommitInfo(
            hash = d.hash, short = d.short, parents = d.parents, author = d.author, email = d.email, date = d.date,
            subject = d.subject, body = d.body, refs = d.refs.map(GitRefMarksSerializer::refFromName),
            files = d.files.map { mv.obitech.crundi.api.model.GitChangedFile(it.file, add = it.add, del = it.del, binary = it.binary) },
            more = if (d.truncated) 1 else 0,
        )

        /** One file's part of a commit's whole patch ("diff --git a/x b/x" up to the next). */
        fun filePatch(patch: String, file: String): String {
            val parts = patch.split(Regex("(?m)^(?=diff --git )"))
            return parts.firstOrNull { p -> p.lineSequence().firstOrNull()?.let { it.endsWith(" b/$file") } == true }.orEmpty()
        }

        /** An older server's info as the one repository it has. */
        fun legacyRepo(project: String, s: GitStatus) = GitRepo(
            repo = "", name = project, kind = "root",
            head = GitHead(branch = s.branch.ifEmpty { null }, detached = s.branch.isEmpty() || s.branch == "HEAD"),
            ahead = s.ahead, behind = s.behind,
            counts = GitCounts(
                files = s.files.map { it.file }.distinct().size,
                staged = s.files.count { it.staged },
                unstaged = s.files.count { !it.staged && it.status != "untracked" },
                untracked = s.files.count { it.status == "untracked" },
                conflicted = s.files.count { it.status == "conflicted" },
            ),
        )

        /** A commit of today's /api/git/log as a graph row with no lanes. */
        fun legacyRow(c: GitCommit) = GitGraphRow(
            hash = c.hash, short = c.short, parents = c.parents, author = c.author, email = c.email, date = c.date, subject = c.subject,
            refs = c.refs.map(GitRefMarksSerializer::refFromName),
        )

        /** Today's patch read into parts, for an older server: no changed words, no token, no lines to choose. */
        fun legacyDiff(file: String, patch: String): GitFileDiff {
            val f = DiffParser.parse(patch).firstOrNull() ?: return GitFileDiff(file = file)
            val hunks = f.hunks.mapIndexed { i, h ->
                val m = Regex("^@@ -(\\d+)(?:,(\\d+))? \\+(\\d+)(?:,(\\d+))? @@ ?(.*)$").find(h.header)
                GitHunk(
                    id = i,
                    oldStart = m?.groupValues?.get(1)?.toIntOrNull() ?: 0, oldLines = m?.groupValues?.get(2)?.toIntOrNull() ?: 1,
                    newStart = m?.groupValues?.get(3)?.toIntOrNull() ?: 0, newLines = m?.groupValues?.get(4)?.toIntOrNull() ?: 1,
                    head = m?.groupValues?.get(5).orEmpty(),
                    lines = h.lines.map { l ->
                        when (l.kind) {
                            DiffParser.Kind.Added -> GitLine("+", n = l.newNo, t = l.text)
                            DiffParser.Kind.Removed -> GitLine("-", o = l.oldNo, t = l.text)
                            DiffParser.Kind.Note -> GitLine("\\", t = l.text.removePrefix("\\ "))
                            DiffParser.Kind.Context -> GitLine(" ", o = l.oldNo, n = l.newNo, t = l.text)
                        }
                    },
                )
            }
            return GitFileDiff(file = f.name.ifEmpty { file }, binary = f.binary, add = f.added, del = f.removed, hunks = hunks)
        }

        /** 4.2's discard questions, worded here only for an older server (a new one sends its own). */
        fun legacyDiscardQuestion(files: List<GitChangedFile>, staged: Set<String> = emptySet()): GitPreview {
            val news = files.count { it.status == "untracked" || it.status == "added" }
            // Today's route returns a file to its last commit: what is staged goes too, and the question says so (O2, F61).
            val note = if (files.any { it.file in staged }) "This server also throws away what is staged." else ""
            return if (files.size == 1) {
                val f = files[0]
                GitPreview(
                    act = "discard", title = "Discard your changes to ${f.file.substringAfterLast('/')}?",
                    body = if (news == 1) "This cannot be undone. The file is new, so it is deleted" else "This cannot be undone",
                    confirm = "Discard", danger = true, files = files, note = note,
                )
            } else GitPreview(
                act = "discard", title = "Discard your changes to ${files.size} files?",
                body = (if (news > 0) "$news of them ${if (news == 1) "is new and is" else "are new and are"} deleted. " else "") + "This cannot be undone.",
                confirm = "Discard", danger = true, files = files, note = note,
            )
        }
    }
}
