package mv.obitech.crundi.ui.workspace.git

import androidx.compose.runtime.Immutable
import mv.obitech.crundi.api.model.GitChangedFile
import mv.obitech.crundi.api.model.GitConflictSides
import mv.obitech.crundi.api.model.GitFile
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.ds.DiffPick
import mv.obitech.crundi.ui.ds.DiffSelection
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/*
 * What the Git tab's screens can ask for (G1 to G18), apart from where it goes: the live route hands the tab
 * [StoreGitUi] over its GitTabStore, pictures and tests a no-op. Every method has a default that does nothing.
 */
interface GitUi {
    // ─── The tab ───
    fun select(repo: String) {}
    fun fold(repo: String, open: Boolean) {}
    fun setView(view: String) {}
    fun back(): Boolean = false
    fun closePages() {}
    fun refresh() {}

    // ─── Changes and commit ───
    fun stage(repo: String, files: List<String>) {}
    fun unstage(repo: String, files: List<String>) {}
    fun discard(repo: String, files: List<GitChangedFile>) {}
    fun setDraft(repo: String, text: String) {}
    fun restoreDraft(repo: String) {}
    fun commit(repo: String) {}
    fun amend(repo: String) {}
    fun setAmend(repo: String, on: Boolean) {}

    // ─── Sync ───
    fun fetch(repo: String, prune: Boolean = false) {}
    fun pull(repo: String, how: String? = null) {}
    fun push(repo: String, setUpstream: Boolean = false, tags: Boolean = false, force: Boolean = false) {}
    fun cancelOp(id: String) {}
    fun dismissFailure(repo: String) {}
    fun retry(repo: String, more: Map<String, Any?> = emptyMap()) {}

    // ─── Diffs ───
    fun openDiff(repo: String, file: String, of: String, from: String? = null) {}
    fun closeDiff() {}
    fun chooseLines(sel: DiffSelection) {}
    fun lines(to: String, picks: List<DiffPick>) {}
    fun setWholeFile(whole: Boolean) {}
    fun setSplit(split: Boolean) {}
    fun showAll() {}
    fun reloadDiff() {}

    // ─── Graph, commits, branches, stashes ───
    fun openGraph(repo: String, refs: List<String> = emptyList(), search: String = "") {}
    fun moreGraph(repo: String, firstVisible: String? = null) {}
    fun anchorUsed(repo: String) {}
    fun graphPlace(repo: String, opened: Int): Pair<Int, Int> = 0 to 0
    fun keepGraphPlace(repo: String, opened: Int, index: Int, offset: Int) {}
    fun openCommit(repo: String, hash: String, stash: Boolean = false, over: Boolean = false) {}
    /** A merge's files compared with its parent number [parent] (0: the first). */
    fun commitAgainst(repo: String, hash: String, parent: Int) {}
    fun loadRefs(repo: String) {}
    fun loadStashes(repo: String) {}
    fun checkout(repo: String, ref: String? = null, hash: String? = null, changes: String? = null) {}
    fun createBranch(repo: String, name: String, at: String? = null, checkout: Boolean = true) {}
    /** [what]: null for everything (as before), "staged" or "unstaged" for one part (`git-stash-parts`). */
    fun stashSave(repo: String, message: String, untracked: Boolean, what: String? = null) {}
    /** One part stashed at one press (STEP 5): the staged changes or the others, or only [files] of that part. */
    fun stashPart(repo: String, staged: Boolean, files: List<String>? = null) {}
    fun stash(repo: String, what: String, hash: String) {}
    fun stashBranch(repo: String, hash: String, name: String) {}

    // ─── Step B: history, branches, tags ───
    /** [into]: another branch than the head's (it is checked out first); null for the head's. */
    fun merge(repo: String, ref: String, into: String? = null) {}
    /** [branch]: another branch than the head's (it is checked out first); null for the head's. */
    fun rebase(repo: String, onto: String, branch: String? = null) {}
    fun cherryPick(repo: String, hashes: List<String>, parent: Int? = null) {}
    fun pick(hash: String) {}
    fun clearPicks() {}
    fun revert(repo: String, hash: String, parent: Int? = null) {}
    fun reset(repo: String, hash: String) {}
    fun tagCreate(repo: String, name: String, at: String, message: String?, push: Boolean) {}
    fun tagDelete(repo: String, name: String) {}
    fun tagPush(repo: String, name: String) {}
    fun branchRename(repo: String, name: String, to: String) {}
    fun branchDelete(repo: String, name: String, hasRemote: Boolean) {}
    fun remoteBranchDelete(repo: String, name: String) {}
    fun upstream(repo: String, name: String, upstream: String?) {}
    fun pushBranch(repo: String, branch: String?, setUpstream: Boolean = false, remote: String? = null, tags: Boolean = false, force: Boolean = false) {}
    fun stashThenRetry(repo: String) {}
    fun fetchRemote(repo: String, remote: String?, prune: Boolean = false) {}

    // ─── A form with the server's preview (Merge, Reset) ───
    fun formArgs(args: Map<String, Any?>) {}
    fun submitForm(more: Map<String, Any?> = emptyMap()) {}
    fun closeForm() {}

    // ─── Compare, file history, blame ───
    fun openCompare(repo: String, from: String, to: String) {}
    fun setCompare(from: String, to: String) {}
    fun swapCompare() {}
    fun compareSide(behind: Boolean) {}
    fun openFileHistory(repo: String, file: String, blame: Boolean = false) {}
    fun setFileView(blame: Boolean) {}
    fun blameAt(repo: String, file: String, rev: String) {}
    fun moreHistory() {}
    fun moreBlame() {}

    // ─── Under way ───
    fun continueOp(repo: String, message: String? = null) {}
    fun skipOp(repo: String) {}
    fun abortOp(repo: String) {}
    fun openConflict(repo: String, file: String) {}
    fun choose(n: Int, choice: String?) {}
    fun showBase(n: Int, on: Boolean) {}
    fun editConflict(on: Boolean) {}
    fun setConflictText(t: String) {}
    fun resolve(how: String? = null, anyway: Boolean = false) {}
    fun unresolve(repo: String, file: String) {}

    // ─── The question ───
    fun confirm() {}
    fun dismissAsk() {}
    fun askAlt() {}
    fun askOption(on: Boolean) {}

    // ─── A collaborator's ───
    fun collabPush() {}
    fun collabAskMerge(note: String) {}

    // ─── Outside the tab ───
    fun copy(text: String, what: String) {}
    /** A short note in the tab's toast (why a greyed button is off). */
    fun say(text: String) {}
    fun openFile(path: String) {}
    fun showInFiles(dir: String) {}
    /** A Terminal panel in the workbench (the empty state's Open a terminal). */
    fun openTerminal() {}
}

/** The tab's actions on its store. [outside] reaches past the tab: the clipboard, Files. */
class StoreGitUi(private val s: GitTabStore, private val outside: GitOutside) : GitUi {
    override fun select(repo: String) = s.select(repo)
    override fun fold(repo: String, open: Boolean) = s.fold(repo, open)
    override fun setView(view: String) = s.setView(view)
    override fun back() = s.back()
    override fun closePages() = s.closePages()
    override fun refresh() = s.refreshNow()
    override fun stage(repo: String, files: List<String>) = s.stage(repo, files)
    override fun unstage(repo: String, files: List<String>) = s.unstage(repo, files)
    override fun discard(repo: String, files: List<GitChangedFile>) = s.discard(repo, files)
    override fun setDraft(repo: String, text: String) = s.setDraft(repo, text)
    override fun restoreDraft(repo: String) = s.restoreDraft(repo)
    override fun commit(repo: String) = s.commit(repo)
    override fun amend(repo: String) = s.amend(repo)
    override fun setAmend(repo: String, on: Boolean) = s.setAmend(repo, on)
    override fun fetch(repo: String, prune: Boolean) = s.fetch(repo, prune)
    override fun say(text: String) = s.say(text)
    override fun pull(repo: String, how: String?) = s.pull(repo, how)
    override fun push(repo: String, setUpstream: Boolean, tags: Boolean, force: Boolean) = s.push(repo, setUpstream, tags, force)
    override fun cancelOp(id: String) { s.cancelOp(id) }
    override fun dismissFailure(repo: String) = s.dismissFailure(repo)
    override fun retry(repo: String, more: Map<String, Any?>) = s.retry(repo, more)
    override fun openDiff(repo: String, file: String, of: String, from: String?) = s.openDiff(repo, file, of, from)
    override fun closeDiff() = s.closeDiff()
    override fun chooseLines(sel: DiffSelection) = s.chooseLines(sel)
    override fun lines(to: String, picks: List<DiffPick>) = s.lines(to, picks)
    override fun setWholeFile(whole: Boolean) = s.setWholeFile(whole)
    override fun setSplit(split: Boolean) = s.setSplit(split)
    override fun showAll() = s.showAll()
    override fun reloadDiff() { s.reloadDiff() }
    override fun openGraph(repo: String, refs: List<String>, search: String) = s.openGraph(repo, refs, search)
    override fun moreGraph(repo: String, firstVisible: String?) = s.moreGraph(repo, firstVisible)
    override fun anchorUsed(repo: String) = s.anchorUsed(repo)
    override fun graphPlace(repo: String, opened: Int) = s.graphPlace(repo, opened)
    override fun keepGraphPlace(repo: String, opened: Int, index: Int, offset: Int) = s.keepGraphPlace(repo, opened, index, offset)
    override fun openCommit(repo: String, hash: String, stash: Boolean, over: Boolean) = s.openCommit(repo, hash, stash, over)
    override fun commitAgainst(repo: String, hash: String, parent: Int) = s.commitAgainst(repo, hash, parent)
    override fun loadRefs(repo: String) = outside.launch { s.loadRefs(repo) }
    override fun loadStashes(repo: String) = outside.launch { s.loadStashes(repo) }
    override fun checkout(repo: String, ref: String?, hash: String?, changes: String?) = s.checkout(repo, ref, hash, changes)
    override fun createBranch(repo: String, name: String, at: String?, checkout: Boolean) = s.createBranch(repo, name, at, checkout)
    override fun stashSave(repo: String, message: String, untracked: Boolean, what: String?) = s.stashSave(repo, message, untracked, what)
    override fun stashPart(repo: String, staged: Boolean, files: List<String>?) = s.stashPart(repo, staged, files)
    override fun stash(repo: String, what: String, hash: String) = s.stash(repo, what, hash)
    override fun stashBranch(repo: String, hash: String, name: String) = s.stashBranch(repo, hash, name)
    override fun merge(repo: String, ref: String, into: String?) = s.mergeForm(repo, ref, into)
    override fun rebase(repo: String, onto: String, branch: String?) = s.rebase(repo, onto, branch)
    override fun cherryPick(repo: String, hashes: List<String>, parent: Int?) = s.cherryPick(repo, hashes, parent)
    override fun pick(hash: String) = s.pick(hash)
    override fun clearPicks() = s.clearPicks()
    override fun revert(repo: String, hash: String, parent: Int?) = s.revert(repo, hash, parent)
    override fun reset(repo: String, hash: String) = s.openForm(repo, "reset", mapOf("hash" to hash, "mode" to "mixed"))
    override fun tagCreate(repo: String, name: String, at: String, message: String?, push: Boolean) = s.tagCreate(repo, name, at, message, push)
    override fun tagDelete(repo: String, name: String) = s.tagDelete(repo, name)
    override fun tagPush(repo: String, name: String) = s.tagPush(repo, name)
    override fun branchRename(repo: String, name: String, to: String) = s.branchRename(repo, name, to)
    override fun branchDelete(repo: String, name: String, hasRemote: Boolean) = s.branchDelete(repo, name, hasRemote)
    override fun remoteBranchDelete(repo: String, name: String) = s.remoteBranchDelete(repo, name)
    override fun upstream(repo: String, name: String, upstream: String?) = s.upstream(repo, name, upstream)
    override fun pushBranch(repo: String, branch: String?, setUpstream: Boolean, remote: String?, tags: Boolean, force: Boolean) = s.pushBranch(repo, branch, setUpstream, remote, tags, force)
    override fun stashThenRetry(repo: String) = s.stashThenRetry(repo)
    override fun fetchRemote(repo: String, remote: String?, prune: Boolean) = s.fetchRemote(repo, remote, prune)
    override fun formArgs(args: Map<String, Any?>) = s.formArgs(args)
    override fun submitForm(more: Map<String, Any?>) = s.submitForm(more)
    override fun closeForm() = s.closeForm()
    override fun openCompare(repo: String, from: String, to: String) = s.openCompare(repo, from, to)
    override fun setCompare(from: String, to: String) = s.setCompare(from, to)
    override fun swapCompare() = s.swapCompare()
    override fun compareSide(behind: Boolean) = s.compareSide(behind)
    override fun openFileHistory(repo: String, file: String, blame: Boolean) = s.openFileHistory(repo, file, blame)
    override fun setFileView(blame: Boolean) = s.setFileView(blame)
    override fun blameAt(repo: String, file: String, rev: String) = s.blameAt(repo, file, rev)
    override fun moreHistory() = s.moreHistory()
    override fun moreBlame() = s.moreBlame()
    override fun askOption(on: Boolean) = s.askOption(on)
    override fun continueOp(repo: String, message: String?) = s.continueOp(repo, message)
    override fun skipOp(repo: String) = s.skipOp(repo)
    override fun abortOp(repo: String) = s.abortOp(repo)
    override fun openConflict(repo: String, file: String) = s.openConflict(repo, file)
    override fun choose(n: Int, choice: String?) = s.choose(n, choice)
    override fun showBase(n: Int, on: Boolean) = s.showBase(n, on)
    override fun editConflict(on: Boolean) = s.editConflict(on)
    override fun setConflictText(t: String) = s.setConflictText(t)
    override fun resolve(how: String?, anyway: Boolean) = s.resolve(how, anyway)
    override fun unresolve(repo: String, file: String) = s.unresolve(repo, file)
    override fun confirm() = s.confirm()
    override fun dismissAsk() = s.dismissAsk()
    override fun askAlt() = s.askAlt()
    override fun collabPush() = s.collabPush()
    override fun collabAskMerge(note: String) = s.collabAskMerge(note)
    override fun copy(text: String, what: String) = outside.copy(text, what)
    override fun openFile(path: String) = outside.openFile(path)
    override fun showInFiles(dir: String) = outside.showInFiles(dir)
    override fun openTerminal() = outside.openTerminal()
}

/** What the tab reaches outside itself. */
interface GitOutside {
    fun launch(block: suspend () -> Unit)
    fun copy(text: String, what: String)
    fun openFile(path: String)
    fun showInFiles(dir: String)
    fun openTerminal() {}
}

/**
 * Asks the Git tab to open a file's history or blame from outside it (Files' row menu: History, Blame; the web's
 * CrundiGit openFile(path, view)). [path] is absolute or relative to the project; [view] is "history", "blame" or "diff".
 * The tab takes it when it shows the project; going to the Git tab is the caller's.
 */
object GitOpen {
    private val want = kotlinx.coroutines.flow.MutableStateFlow<Triple<String, String, String>?>(null)
    val wanted: kotlinx.coroutines.flow.StateFlow<Triple<String, String, String>?> get() = want
    fun open(project: String, path: String, view: String = "history") { if (project.isNotEmpty() && path.isNotEmpty()) want.value = Triple(project, path, view) }
    /** The file asked for in [project] and its view, taken (the next call gives null). */
    fun take(project: String?): Pair<String, String>? {
        val w = want.value ?: return null
        if (w.first != project) return null
        return if (want.compareAndSet(w, null)) w.second to w.third else null
    }

    /** The request whose project has been shown (or gone to) once. */
    private var seen: Triple<String, String, String>? = null

    /**
     * The app follows a request into its project ([known]: a project of the list): the project to go to, or null. A
     * request not taken (the person left before the tab loaded) whose project was shown and then left is dropped, so
     * a later change of project does not jump back to it (F207).
     */
    fun projectFor(current: String?, known: (String) -> Boolean): String? {
        val w = want.value ?: return null
        if (w.first == current) { seen = w; return null }
        if (seen === w) { want.compareAndSet(w, null); seen = null; return null }
        if (!known(w.first)) return null
        seen = w
        return w.first
    }
}

/** Where the tab is drawn: its form, the repository folder for absolute paths, and the moment times are worked out from. */
@Immutable
data class GitWhere(val form: GitForm, val now: Instant = Instant.now(), val zone: ZoneId = ZoneId.systemDefault()) {
    val wide get() = form == GitForm.Wide
    val phone get() = form == GitForm.Phone
}

/** Words the Git screens share (the server words errors, questions and results; these are the screens' own). */
object GitWords {
    /** "12 min", "3 h", "Yesterday", "20 Dec", "20 Dec 2025": a commit's age in a list, worked out when drawn. */
    fun age(iso: String, now: Instant, zone: ZoneId): String {
        val t = parse(iso) ?: return ""
        val secs = java.time.Duration.between(t, now).seconds
        val day = t.atZone(zone).toLocalDate()
        val today = now.atZone(zone).toLocalDate()
        return when {
            secs < 60 -> "now"
            secs < 3600 -> "${secs / 60} min"
            day == today -> "${secs / 3600} h"
            day == today.minusDays(1) -> "Yesterday"
            day.year == today.year -> DateTimeFormatter.ofPattern("d MMM", Locale.UK).format(day)
            else -> DateTimeFormatter.ofPattern("d MMM yyyy", Locale.UK).format(day)
        }
    }

    /** "1 hour ago", "3 days ago", "20 Dec": a commit's time in its details. */
    fun ago(iso: String, now: Instant, zone: ZoneId): String {
        val t = parse(iso) ?: return iso
        return mv.obitech.crundi.ui.ds.DsAgo.LONG_THEN_DATE.words(t.toEpochMilli(), now.toEpochMilli()) { age(iso, now, zone) }
    }

    private fun parse(iso: String): Instant? = runCatching { Instant.parse(iso) }.recoverCatching { java.time.OffsetDateTime.parse(iso).toInstant() }.getOrNull()

    /** A status letter's meaning, for its `title` and a screen reader. */
    fun letter(l: String) = when (l) {
        "M" -> "Modified"; "A" -> "Added"; "D" -> "Deleted"; "R" -> "Renamed"; "C" -> "Copied"; "U" -> "Not tracked yet"
        "T" -> "Its type changed"; "!" -> "Changed on both sides"; "S" -> "Submodule"; else -> "Changed"
    }

    /** An act as a failure's band names it (the web's ACT_WORDS): "Merge", "Pop the stash". */
    fun act(act: String?): String? = when (act) {
        null, "" -> null
        "push" -> "Push"; "pull" -> "Pull"; "fetch" -> "Fetch"; "merge" -> "Merge"; "rebase" -> "Rebase"; "cherry-pick" -> "Cherry-pick"
        "revert" -> "Revert"; "reset" -> "Reset"; "checkout" -> "Check out"; "commit" -> "Commit"; "amend" -> "Amend"; "stage" -> "Stage"
        "unstage" -> "Unstage"; "discard" -> "Discard"; "lines" -> "The chosen lines"; "resolve" -> "Mark resolved"; "unresolve" -> "Put the conflict back"
        "continue" -> "Continue"; "abort" -> "Abort"; "skip" -> "Skip"; "stash-save" -> "Stash"; "stash-apply" -> "Apply the stash"
        "stash-pop" -> "Pop the stash"; "stash-drop" -> "Drop the stash"; "stash-branch" -> "New branch from the stash"; "branch-create" -> "New branch"
        "branch-delete" -> "Delete the branch"; "branch-rename" -> "Rename"; "upstream" -> "Upstream"; "tag-create" -> "New tag"; "tag-push" -> "Push the tag"
        "tag-delete" -> "Delete the tag"; "remote-branch-delete" -> "Delete on the remote"; "read" -> "Reading"
        else -> null
    }

    /** A failure's second line (the web's): the act, then its repository when there are several ("Merge, in gitproj"). */
    fun failedIn(act: String?, repoName: String?): String? {
        val a = act(act)
        return when {
            repoName == null -> a
            a != null -> "$a, in $repoName"
            else -> "In $repoName"
        }
    }

    /** A conflict's kind (2.6), without ours or theirs; which side deleted or added it when the server says whose it is. */
    fun conflict(kind: String?, sides: GitConflictSides? = null): String {
        val side = when (kind) { "deleted-by-us", "added-by-us" -> sides?.a?.label; "deleted-by-them", "added-by-them" -> sides?.b?.label; else -> null }
        if (!side.isNullOrBlank()) return (if (kind!!.startsWith("deleted")) "deleted in " else "added in ") + side
        return conflictPlain(kind)
    }
    private fun conflictPlain(kind: String?) = when (kind) {
        "both-modified" -> "both changed it"
        "both-added" -> "both added it"
        "deleted-by-us", "deleted-by-them" -> "deleted on one side"
        "added-by-us", "added-by-them" -> "added on one side"
        "both-deleted" -> "deleted on both sides"
        else -> "changed on both sides"
    }

    /** The head's branch: its name, or "No branch, at 3f2a1c9". */
    fun branch(r: GitRepo?): String = when {
        r?.head == null -> ""
        r.head.detached || r.head.branch == null -> "No branch, at ${r.head.short.ifEmpty { r.head.hash.take(7) }}"
        else -> r.head.branch
    }

    fun files(n: Int) = if (n == 1) "1 file" else "$n files"
    fun branches(n: Int) = if (n == 1) "1 branch" else "$n branches"
    fun commits(n: Int) = if (n == 1) "1 commit" else "$n commits"
    fun conflicts(n: Int) = if (n == 1) "1 conflict" else "$n conflicts"

    /** A changed file as the questions and acts take it. */
    fun changed(f: GitFile) = GitChangedFile(f.file, f.from, f.status, f.add ?: 0, f.del ?: 0, f.binary)
}
