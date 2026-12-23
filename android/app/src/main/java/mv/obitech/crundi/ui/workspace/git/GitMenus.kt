package mv.obitech.crundi.ui.workspace.git

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import mv.obitech.crundi.api.model.GitBranch
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.ds.DsAct
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.dsActs

/*
 * The commit, branch, remote-branch and tag menus (build spec 7b, 7.1; drawn as the mockup's commitMenu, branchMenu,
 * wtMenu and tagMenu, in their order), as one table: each row says what it is on, its group, its words and what it
 * does. A group is a separator; a destructive row is last, in --bad. An unavailable row keeps its place and says why
 * under it (4.3). Every act goes through POST /api/git/do (the store asks first when the server says so); the forms
 * a row opens are drawn by [GitMenuHost], Merge and Reset by [GitFormHost] with the server's preview.
 */

/** What a menu is opened on. */
enum class GitMenuOn { Commit, Branch, Remote, Tag }

/** What a row needs to know: the repository, the commit, and the ref when the menu is a mark's. */
@Immutable
data class GitMenuCtx(
    val repo: GitRepo,
    val hash: String,
    val subject: String = "",
    val body: String = "",
    /** The branch, remote branch or tag the menu is on (its full name). */
    val ref: String? = null,
    /** The branch checked out in another worktree: its folder. */
    val elsewhere: String? = null,
    val current: Boolean = false,
    val graphs: Boolean = true,
    val busy: Boolean = false,
    val short: String = hash.take(7),
    val parents: List<String> = emptyList(),
    /** The local branch as the refs have it (its upstream, ahead), once read. */
    val branch: GitBranch? = null,
    /** The remote a new upstream goes to ("origin"), when there is one. */
    val remote: String? = null,
    /** Every remote branch, for Upstream…'s list. */
    val remoteBranches: List<String> = emptyList(),
    /** The other branches [ref] can be merged into: not the head's, not one open in another worktree ([mergeTargets]). */
    val targets: List<String> = emptyList(),
    /** Commits chosen for one cherry-pick (G6). */
    val picked: List<String> = emptyList(),
    /** Merge commits among [picked]. */
    val pickedMerges: Int = 0,
    val phone: Boolean = false,
) {
    /** The branch the head is on ("dev"), or null when detached. */
    val here get() = repo.head?.branch?.takeUnless { repo.head.detached }
    /** The head's name in a row's words: the branch, or HEAD. */
    val head get() = here ?: "HEAD"
    val isHead get() = repo.head?.hash == hash
    val isMerge get() = parents.size > 1
    /** This commit and others are chosen: Cherry-pick takes them all. */
    val many get() = hash in picked && picked.size > 1
}

/** A form a row opens, drawn by the menu's host ([GitMenuHost]). */
sealed interface GitMenuForm {
    data class NewBranch(val at: String, val label: String) : GitMenuForm
    data class StashBranch(val hash: String) : GitMenuForm
    data class NewTag(val at: String, val label: String, val remote: String?) : GitMenuForm
    data class Rename(val name: String) : GitMenuForm
    data class Upstream(val name: String, val upstream: String?, val suggest: String, val options: List<String> = emptyList()) : GitMenuForm
    /** A merge commit's side, for [act] (revert or cherry-pick). */
    data class Parent(val act: String, val hash: String, val short: String, val parents: List<String>) : GitMenuForm
}

/** One row of the table. [why] says why it cannot be chosen now; [note] is a line under it otherwise. */
class GitMenuRow(
    val on: Set<GitMenuOn>,
    val group: Int,
    val label: (GitMenuCtx) -> String,
    val icon: String? = null,
    val danger: Boolean = false,
    val shows: (GitMenuCtx) -> Boolean = { true },
    val why: (GitMenuCtx) -> String? = { null },
    val note: (GitMenuCtx) -> String? = { null },
    val value: (GitMenuCtx) -> String? = { null },
    val keycap: (GitMenuCtx) -> String? = { null },
    val run: (GitMenuCtx, GitUi, (GitMenuForm) -> Unit) -> Unit,
)

object GitMenus {
    private val C = setOf(GitMenuOn.Commit)
    private val B = setOf(GitMenuOn.Branch)
    private val R = setOf(GitMenuOn.Remote)
    private val T = setOf(GitMenuOn.Tag)

    /** Why nothing that writes can be done: an older server, or another operation running. */
    private fun busyWhy(c: GitMenuCtx) = when {
        !c.graphs -> GIT_NOT_SUPPORTED
        c.busy -> "Another git operation is running here"
        else -> null
    }

    /** Also while a merge, rebase, cherry-pick or revert is under way (4.3: "Finish the merge first"). */
    private fun historyWhy(c: GitMenuCtx) = busyWhy(c) ?: c.repo.doing?.let { "Finish the ${it.kind.ifEmpty { "merge" }} first" }

    /** A branch that cannot go: the one the head is on, or one checked out elsewhere. */
    private fun branchWhy(c: GitMenuCtx) = when {
        c.current -> "This is the branch you are on"
        c.elsewhere != null -> "Checked out in ${c.elsewhere}"
        else -> null
    }

    private val noBranch = "New commits there belong to no branch"

    /*
     * Rule 4.3 (F111): an act that cannot be used keeps its place, greyed, with the reason; nothing is hidden for being
     * the commit or the branch you are on, or a branch open in another worktree.
     */
    private fun onHead(c: GitMenuCtx) = if (c.isHead && !c.many) "This is the commit you are on" else null
    private fun onCurrent(c: GitMenuCtx) = if (c.current) "This is the branch you are on" else null
    private fun noHere(c: GitMenuCtx) = if (c.here == null) "No branch is checked out" else null
    private fun openElsewhere(c: GitMenuCtx) = c.elsewhere?.let { "Checked out in $it" }

    /** The table, each menu in the mockup's order. */
    val table: List<GitMenuRow> = listOf(
        // ─── Commit: cherry-pick, new branch, revert ───
        GitMenuRow(C, 0, { c -> if (c.many) "Cherry-pick ${c.picked.size} commits onto ${c.head}" else "Cherry-pick onto ${c.head}" }, "git-cherry-pick",
            why = { c -> historyWhy(c) ?: onHead(c) ?: if (c.many && c.pickedMerges > 0) "A merge commit needs a side" else null },
        ) { c, ui, form ->
            when {
                c.many -> ui.cherryPick(c.repo.repo, c.picked)
                c.isMerge -> form(GitMenuForm.Parent("cherry-pick", c.hash, c.short, c.parents))
                else -> ui.cherryPick(c.repo.repo, listOf(c.hash))
            }
        },
        GitMenuRow(C, 0, { c -> if (c.hash in c.picked) "Take it out of the choice" else "Choose several…" }, "check-square",
            note = { c -> if (c.hash in c.picked) null else if (c.phone) "Then tap the others: one cherry-pick takes them all" else "Then tap or click the others: one cherry-pick takes them all" },
            why = { c -> if (c.hash in c.picked) null else historyWhy(c) ?: onHead(c) },
        ) { c, ui, _ -> ui.pick(c.hash) },
        GitMenuRow(C, 0, { "New branch here…" }, "git-branch", why = ::busyWhy) { c, _, form -> form(GitMenuForm.NewBranch(c.hash, c.short)) },
        GitMenuRow(C, 0, { "Revert" }, "undo", why = ::historyWhy, note = { c -> if (c.isMerge) "A merge commit: you choose the side it keeps" else null }) { c, ui, form ->
            if (c.isMerge) form(GitMenuForm.Parent("revert", c.hash, c.short, c.parents)) else ui.revert(c.repo.repo, c.hash)
        },
        // ─── Commit: merge, rebase, reset ───
        GitMenuRow(C, 1, { c -> "Merge into ${c.head}…" }, "git-merge", why = { c -> historyWhy(c) ?: onHead(c) }) { c, ui, _ -> ui.merge(c.repo.repo, c.hash) },
        GitMenuRow(C, 1, { c -> "Rebase ${c.head} onto this…" }, "git-rebase", why = { c -> historyWhy(c) ?: onHead(c) ?: noHere(c) }) { c, ui, _ -> ui.rebase(c.repo.repo, c.hash) },
        GitMenuRow(C, 1, { c -> "Reset ${c.head} to here…" }, "rotate-ccw", why = { c -> historyWhy(c) ?: onHead(c) }) { c, ui, _ -> ui.reset(c.repo.repo, c.hash) },
        // ─── Commit: tag, compare, check out ───
        GitMenuRow(C, 2, { "New tag here…" }, "tag", why = ::busyWhy) { c, _, form -> form(GitMenuForm.NewTag(c.hash, c.short, c.remote)) },
        GitMenuRow(C, 2, { c -> "Compare with ${c.head}" }, "git-compare", why = { c -> if (!c.graphs) GIT_NOT_SUPPORTED else onHead(c) }) { c, ui, _ -> ui.openCompare(c.repo.repo, c.head, c.hash) },
        GitMenuRow(C, 2, { "Check out this commit" }, "git-commit", note = { noBranch }, why = { c -> historyWhy(c) ?: onHead(c) }) { c, ui, _ -> ui.checkout(c.repo.repo, hash = c.hash) },
        // ─── Commit: copies ───
        GitMenuRow(C, 3, { "Copy the hash" }, "copy", value = { if (it.phone) null else it.short }) { c, ui, _ -> ui.copy(c.hash, "Hash") },
        GitMenuRow(C, 3, { "Copy the message" }, "copy") { c, ui, _ -> ui.copy(listOf(c.subject, c.body).filter { it.isNotBlank() }.joinToString("\n\n"), "Message") },

        // ─── Branch (and one checked out in another worktree): check out, merge, rebase ───
        GitMenuRow(B, 0, { "Check out" }, "check", why = { c -> branchWhy(c) ?: historyWhy(c) }, keycap = { if (it.phone) null else "Enter" }) { c, ui, _ -> ui.checkout(c.repo.repo, ref = c.ref) },
        GitMenuRow(B, 0, { c -> if (c.current) "Merge into another branch…" else "Merge into ${c.head}…" }, "git-merge",
            why = { c -> historyWhy(c) ?: if (c.current && c.targets.isEmpty()) "There is no other branch to merge it into" else null },
        ) { c, ui, _ -> ui.merge(c.repo.repo, c.ref!!, if (c.current) c.targets.firstOrNull { it == "main" || it == "master" } ?: c.targets.first() else null) },
        // Both ways (owner, 23 Dec): this branch on top of the head's, and the head's on top of it.
        GitMenuRow(B, 0, { c -> "Rebase it onto ${c.head}…" }, "git-rebase", shows = { !it.current }, why = { c -> historyWhy(c) ?: openElsewhere(c) ?: noHere(c) }) { c, ui, _ -> ui.rebase(c.repo.repo, c.head, c.ref) },
        GitMenuRow(B, 0, { c -> "Rebase ${c.head} onto it…" }, "git-rebase", why = { c -> historyWhy(c) ?: onCurrent(c) ?: noHere(c) }) { c, ui, _ -> ui.rebase(c.repo.repo, c.ref!!) },
        // ─── Branch: push, pull, compare, new branch ───
        GitMenuRow(B, 1, { "Push" }, "arrow-up", why = ::busyWhy,
            note = { c -> if (c.branch != null && c.branch.upstream == null && c.remote != null) "It has no upstream yet: this makes ${c.remote}/${c.ref}" else null },
            value = { c -> c.branch?.ahead?.takeIf { it > 0 }?.toString() },
        ) { c, ui, _ ->
            val track = c.branch != null && c.branch.upstream == null
            if (c.current) ui.push(c.repo.repo, setUpstream = track) else ui.pushBranch(c.repo.repo, c.ref, setUpstream = track)
        },
        GitMenuRow(B, 1, { "Pull" }, "arrow-down", shows = { it.current }, why = ::busyWhy, value = { c -> c.repo.behind.takeIf { it > 0 }?.toString() }) { c, ui, _ -> ui.pull(c.repo.repo) },
        GitMenuRow(B, 1, { c -> "Compare with ${c.head}" }, "git-compare", why = { c -> if (!c.graphs) GIT_NOT_SUPPORTED else onCurrent(c) }) { c, ui, _ -> ui.openCompare(c.repo.repo, c.head, c.ref!!) },
        GitMenuRow(B, 1, { "New branch from it…" }, "git-branch", why = ::busyWhy) { c, _, form -> form(GitMenuForm.NewBranch(c.ref!!, c.ref)) },
        // ─── Branch: names ───
        GitMenuRow(B, 2, { "Rename…" }, "pencil", why = { c -> busyWhy(c) ?: openElsewhere(c) }) { c, _, form -> form(GitMenuForm.Rename(c.ref!!)) },
        GitMenuRow(B, 2, { "Upstream…" }, "cloud", why = { c -> busyWhy(c) ?: openElsewhere(c) }, value = { it.branch?.upstream }) { c, _, form ->
            form(GitMenuForm.Upstream(c.ref!!, c.branch?.upstream, c.branch?.upstream ?: "${c.remote ?: "origin"}/${c.ref}", c.remoteBranches))
        },
        GitMenuRow(B, 2, { "Copy the name" }, "copy") { c, ui, _ -> ui.copy(c.ref.orEmpty(), "Name") },
        // ─── Branch: delete, last ───
        GitMenuRow(B, 3, { "Delete…" }, "trash", danger = true, why = { c -> branchWhy(c) ?: busyWhy(c) }) { c, ui, _ -> ui.branchDelete(c.repo.repo, c.ref!!, c.branch?.upstream != null) },

        // ─── A remote branch ───
        GitMenuRow(R, 0, { "Check out" }, "check", why = ::historyWhy) { c, ui, _ -> ui.checkout(c.repo.repo, ref = c.ref) },
        GitMenuRow(R, 0, { c -> "Merge into ${c.head}…" }, "git-merge", why = ::historyWhy) { c, ui, _ -> ui.merge(c.repo.repo, c.ref!!) },
        GitMenuRow(R, 0, { c -> "Rebase ${c.head} onto it…" }, "git-rebase", why = { c -> historyWhy(c) ?: noHere(c) }) { c, ui, _ -> ui.rebase(c.repo.repo, c.ref!!) },
        GitMenuRow(R, 0, { c -> "Compare with ${c.head}" }, "git-compare", why = { if (!it.graphs) GIT_NOT_SUPPORTED else null }) { c, ui, _ -> ui.openCompare(c.repo.repo, c.head, c.ref!!) },
        GitMenuRow(R, 1, { "New branch from it…" }, "git-branch", why = ::busyWhy) { c, _, form -> form(GitMenuForm.NewBranch(c.ref!!, c.ref)) },
        GitMenuRow(R, 1, { "Copy the name" }, "copy") { c, ui, _ -> ui.copy(c.ref.orEmpty(), "Name") },
        GitMenuRow(R, 2, { "Delete on the remote…" }, "trash", danger = true, why = ::busyWhy) { c, ui, _ -> ui.remoteBranchDelete(c.repo.repo, c.ref!!) },

        // ─── A tag ───
        GitMenuRow(T, 0, { "Check out this tag" }, "git-commit", note = { noBranch }, why = ::historyWhy) { c, ui, _ -> ui.checkout(c.repo.repo, ref = c.ref, hash = c.hash) },
        GitMenuRow(T, 0, { "New branch here…" }, "git-branch", why = ::busyWhy) { c, _, form -> form(GitMenuForm.NewBranch(c.ref!!, c.ref)) },
        GitMenuRow(T, 1, { "Push the tag" }, "arrow-up", why = { c -> busyWhy(c) ?: if (c.remote == null) "No remote" else null }) { c, ui, _ -> ui.tagPush(c.repo.repo, c.ref!!) },
        GitMenuRow(T, 1, { c -> "Compare with ${c.head}" }, "git-compare", why = { if (!it.graphs) GIT_NOT_SUPPORTED else null }) { c, ui, _ -> ui.openCompare(c.repo.repo, c.head, c.ref!!) },
        GitMenuRow(T, 1, { "Copy the name" }, "copy") { c, ui, _ -> ui.copy(c.ref.orEmpty(), "Name") },
        GitMenuRow(T, 2, { "Delete…" }, "trash", danger = true, why = ::busyWhy) { c, ui, _ -> ui.tagDelete(c.repo.repo, c.ref!!) },
    )

    /** The rows for [on], grouped, as menu items. */
    fun items(on: GitMenuOn, c: GitMenuCtx, ui: GitUi, form: (GitMenuForm) -> Unit): List<DsAct> {
        val rows = table.filter { on in it.on && it.shows(c) }
        val groups = rows.groupBy { it.group }.toSortedMap().values.map { g ->
            g.map { r ->
                val why = r.why(c)
                DsActItem(
                    r.label(c), icon = r.icon, danger = r.danger, why = why, description = r.note(c), value = r.value(c), keycap = r.keycap(c),
                    onClick = { if (why == null) r.run(c, ui, form) },
                )
            }
        }
        return dsActs(*groups.toTypedArray())
    }
}

const val GIT_NOT_SUPPORTED = "Not supported by this server"

/** The branches [ref] can be merged into: the head's first (unless it is [ref]), then the others no other folder has checked out. */
internal fun GitTabState.mergeTargets(repo: GitRepo, ref: String?): List<String> {
    val here = repo.head?.branch?.takeUnless { repo.head.detached } ?: "HEAD"
    return listOf(here).filter { it != ref } +
        refs[repo.repo]?.branches.orEmpty().filter { it.name != here && it.name != ref && (it.worktree == null || it.current) }.map { it.name }
}

/** A menu's context from the tab's state: the refs as read, the chosen commits, the remote new upstreams go to. */
internal fun GitTabState.menuCtx(
    repo: GitRepo, hash: String, short: String, subject: String, parents: List<String>, phone: Boolean,
    ref: String? = null, current: Boolean = false, elsewhere: String? = null, body: String = "",
): GitMenuCtx {
    val r = repo.repo
    val refs = refs[r]
    val rows = graph[r]?.rows.orEmpty().associateBy { it.hash }
    return GitMenuCtx(
        repo, hash, subject, body, ref = ref, elsewhere = elsewhere, current = current, graphs = graphs,
        busy = opIn(r) != null || doing[r] != null, short = short, parents = parents,
        branch = refs?.branches?.firstOrNull { it.name == ref },
        remote = refs?.remotes?.let { rs -> rs.firstOrNull { it.name == "origin" } ?: rs.firstOrNull() }?.name,
        targets = mergeTargets(repo, ref).drop(1).takeIf { !current } ?: mergeTargets(repo, ref),
        remoteBranches = refs?.remotes.orEmpty().flatMap { rm -> rm.branches.map { it.name } },
        picked = picked, pickedMerges = picked.count { (rows[it]?.parents?.size ?: 0) > 1 }, phone = phone,
    )
}

/** Draws the form a menu row asked for, and closes it when done. */
@Composable
internal fun GitMenuHost(repo: String, form: GitMenuForm?, ui: GitUi, onDone: () -> Unit) {
    when (form) {
        is GitMenuForm.NewBranch -> GitNameForm("New branch at ${form.label}", "Create", "", onDismiss = onDone, checkout = true) { name, c ->
            ui.createBranch(repo, name, form.at, c); onDone()
        }
        is GitMenuForm.StashBranch -> GitNameForm("New branch from this stash", "Create", "", onDismiss = onDone) { name, _ ->
            ui.stashBranch(repo, form.hash, name); onDone()
        }
        is GitMenuForm.NewTag -> GitNewTagForm(form, onDone) { name, message, push -> ui.tagCreate(repo, name, form.at, message, push) }
        is GitMenuForm.Rename -> GitNameForm("Rename ${form.name}", "Rename", form.name, onDismiss = onDone, rename = true) { to, _ ->
            if (to != form.name) ui.branchRename(repo, form.name, to); onDone()
        }
        is GitMenuForm.Upstream -> GitUpstreamForm(form, onDone) { up -> ui.upstream(repo, form.name, up) }
        is GitMenuForm.Parent -> GitParentForm(form, onDone) { n ->
            if (form.act == "revert") ui.revert(repo, form.hash, n) else ui.cherryPick(repo, listOf(form.hash), n)
        }
        null -> {}
    }
}
