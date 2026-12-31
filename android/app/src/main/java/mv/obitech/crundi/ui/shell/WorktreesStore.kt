package mv.obitech.crundi.ui.shell

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.flow.updateAndGet
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.WorktreesApi
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.Worktree
import mv.obitech.crundi.api.model.WorktreeKind
import mv.obitech.crundi.api.model.WorktreeList
import mv.obitech.crundi.api.model.Worktrees
import mv.obitech.crundi.ui.workspace.git.GitPrefs
import mv.obitech.crundi.ui.workspace.git.MemoryGitPrefs

/** What the rows read: each project's list, why one could not be read, what is open. */
data class WorktreesView(
    val lists: Map<String, WorktreeList> = emptyMap(),
    val errors: Map<String, String> = emptyMap(),
    /** Projects whose rows are open under them (kept on this device). */
    val open: Set<String> = emptySet(),
    /** Groups opened, closed at first: (project, kind). */
    val groups: Set<Pair<String, WorktreeKind>> = emptySet(),
) {
    /** A worktree by its alias, if its project's list was read. */
    fun find(alias: String): Worktree? = lists.values.firstNotNullOfOrNull { l -> l.worktrees.firstOrNull { it.alias == alias } }
}

/**
 * The worktrees under each project (docs/build/next-4.md B): asked only while rows are on screen (the rail's or sheet's
 * open rows, a menu), when a `worktrees` event comes for one shown, and when the app comes back. Never on a timer.
 * Four reads at once, one per project; a project asked again while its read is out is read once more after it. The
 * same rules as the PC's `crundi_core::worktrees::Asker`.
 *
 * [enabled] says whether worktrees exist for this sign-in (the capability, the owner): without it nothing is asked.
 */
class WorktreesStore(
    private val api: WorktreesApi,
    private val scope: CoroutineScope,
    private val prefs: GitPrefs = MemoryGitPrefs(),
    private val enabled: () -> Boolean = { true },
) {
    private val _view = MutableStateFlow(WorktreesView(open = prefs.get(OPEN_KEY)?.split('\n')?.filter { it.isNotEmpty() }?.toSet().orEmpty()))
    val view: StateFlow<WorktreesView> = _view

    private val shown = HashMap<String, Int>()
    private val out = HashSet<String>()
    private val queue = ArrayDeque<String>()
    private val again = HashSet<String>()
    /** What the next read of each asks for: null every row, else the worktrees named (one alone: `worktree=`). */
    private val wants = HashMap<String, MutableSet<String>?>()

    /** How many reads were sent (the tests', and the review's count of a still screen). */
    @Volatile var asked = 0
        private set

    @Synchronized fun show(project: String, on: Boolean) {
        if (on) {
            if (!enabled()) return
            val n = (shown[project] ?: 0) + 1
            shown[project] = n
            if (n == 1) want(project, null)
        } else {
            val n = (shown[project] ?: 0) - 1
            if (n <= 0) { shown.remove(project); queue.remove(project); again.remove(project); wants.remove(project) } else shown[project] = n
        }
    }

    fun shown(project: String) = synchronized(this) { project in shown }

    /**
     * The live event `worktrees` { project, rev, worktree? }: read again if shown and the rev is not the one held; only
     * [worktree] when it names one. One during a read is read after it, never dropped (F48).
     */
    @Synchronized fun event(project: String, rev: String, worktree: String? = null) {
        if (!enabled() || project !in shown) return
        if (project !in out && rev.isNotEmpty() && _view.value.lists[project]?.rev == rev) return
        want(project, worktree?.ifEmpty { null })
    }

    /** A worktree's menu opens: that one is read again, its line and Merge back's reason fresh (F50). */
    @Synchronized fun one(project: String, alias: String) {
        if (!enabled() || _view.value.lists[project] == null) return
        want(project, alias)
    }

    /** The app came back: what is shown is asked again, quietly. */
    @Synchronized fun back() {
        if (!enabled()) return
        shown.keys.sorted().forEach { want(it, null) }
    }

    /** After a change from here (the server's event reads it again too). */
    @Synchronized fun changed(project: String) { if (project in shown) want(project, null) }

    private fun want(p: String, only: String?) {
        when {
            only == null -> wants[p] = null
            p !in wants -> wants[p] = mutableSetOf(only)
            else -> wants[p]?.add(only)
        }
        if (p in out) { again += p; return }
        if (p !in queue) queue.addLast(p)
        pump()
    }

    private fun pump() {
        while (out.size < Worktrees.AT_ONCE) {
            val p = queue.removeFirstOrNull() ?: break
            out += p
            val since = _view.value.lists[p]?.rev
            // One worktree named, and a list to keep the others of: that one; else every row.
            val w = wants.remove(p)
            val one = w?.singleOrNull()?.takeIf { since != null }
            asked++
            scope.launch { took(p, read(p, since, one)) }
        }
    }

    private suspend fun read(p: String, since: String?, one: String?): Result<WorktreeList> = try { Result.success(api.list(p, since, one)) } catch (e: CancellationException) { throw e } catch (e: Exception) {
        Result.failure(if (e is ApiException && e.notFound && e.body?.get("code") == null) ApiException(404, "This server does not list worktrees") else e)
    }

    @Synchronized private fun took(p: String, r: Result<WorktreeList>) {
        out -= p
        r.fold(
            onSuccess = { l ->
                _view.update { v ->
                    if (l.same) { if (p in v.errors) v.copy(errors = v.errors - p) else v }
                    else if (v.lists[p] != l || p in v.errors) v.copy(lists = v.lists + (p to l), errors = v.errors - p) else v
                }
            },
            onFailure = { e -> val w = errorText(e); _view.update { v -> if (v.errors[p] != w) v.copy(errors = v.errors + (p to w)) else v } },
        )
        // Asked during the read: read again after it, for what was asked (F48).
        if (again.remove(p) && (p in shown || p in wants)) { if (p !in queue) queue.addLast(p) } else wants.remove(p)
        pump()
    }

    /** The arrow: open or close the rows under a project, kept on this device. */
    fun toggle(project: String) {
        // One change at a time (F39): a list read landing between the read and the write is never lost.
        val v = _view.updateAndGet { v -> v.copy(open = if (project in v.open) v.open - project else v.open + project) }
        prefs.put(OPEN_KEY, v.open.sorted().joinToString("\n").ifEmpty { null })
    }

    fun toggleGroup(project: String, kind: WorktreeKind) {
        val k = project to kind
        _view.update { v -> v.copy(groups = if (k in v.groups) v.groups - k else v.groups + k) }
    }

    /** Signed out, or another server: nothing held but what is open. */
    @Synchronized fun reset() {
        out.clear(); queue.clear(); again.clear(); wants.clear()
        _view.update { WorktreesView(open = it.open) }
    }

    private companion object { const val OPEN_KEY = "worktrees-open" }
}
