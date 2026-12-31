package mv.obitech.crundi.ui.workspace.git

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.GitError
import mv.obitech.crundi.api.model.GitOp
import mv.obitech.crundi.api.model.GitPreview
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsAskLists
import mv.obitech.crundi.ui.ds.ask
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCodeBlock
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsNote
import mv.obitech.crundi.ui.ds.DsPickButton
import mv.obitech.crundi.ui.ds.DsSheetGroup
import mv.obitech.crundi.ui.ds.DsSheetNote
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The head of the tab (G1 picker, G2) and the bands under it: a running operation (G15), a failure in the place it
 * happened (4.1), something under way (G10), and the notes of a detached HEAD, a linked worktree and a larger
 * repository. A collaborator's head (G18) has their branch as a label and their two buttons.
 */

/** The words a button says while its act runs ("Pulling…"), as today's. */
private fun busyWord(act: String) = when (act) { "fetch" -> "Fetching…"; "pull" -> "Pulling…"; "push" -> "Pushing…"; else -> null }

internal const val BUSY_WHY = "Another git operation is running here"
/** The server's words to a collaborator for an act that is the owner's. */
internal const val COLLAB_WHY = "Not available to collaborator access"

/**
 * Why a Stash is off now (STEP 5), or null: the plain Stash's rule, for a part's and a file's too. Another act
 * running here, a merge (or rebase…) under way, or a collaborator's access.
 */
/**
 * Stash parts are offered here (STEP 5, the web's rule): with `git-stash-parts`, and hidden (not off) for a
 * collaborator and before the first commit.
 */
internal fun gitStashPartsOn(state: GitTabState, repo: GitRepo): Boolean =
    state.stashParts && state.graphs && !state.collaborator && repo.head?.unborn != true

internal fun gitStashWhy(state: GitTabState, repo: GitRepo): String? = when {
    state.collaborator -> COLLAB_WHY
    state.opIn(repo.repo) != null || state.doing[repo.repo] != null -> BUSY_WHY
    repo.doing != null -> "Finish the ${repo.doing.kind.ifEmpty { "merge" }} first"
    else -> null
}
private const val OLDER_WHY = GIT_NOT_SUPPORTED

@Composable
internal fun GitHead(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    var picking by remember { mutableStateOf(false) }
    var branches by remember { mutableStateOf(false) }
    var stashes by remember { mutableStateOf(false) }
    var more by remember { mutableStateOf(false) }
    var dialog by remember { mutableStateOf<String?>(null) }
    val r = repo.repo
    val act = state.doing[r]
    val sync = gitSyncWhy(state, repo)
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = if (w.wide) DsGitDimens.HeadH else DsGitDimens.HeadHPhone).padding(horizontal = DsDimens.S3),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            if (state.repos.size > 1) {
                Box {
                    DsPickButton(repo.button, { picking = true }, Modifier.widthIn(max = DsGitDimens.RepoMax), open = picking, ghost = true, phone = w.phone)
                    GitRepoPicker(picking, { picking = false }, state, ui, w)
                }
                Text("/", style = DsType.Control.copy(color = DsColors.T3))
            }
            Box(Modifier.widthIn(max = DsGitDimens.BranchMax)) {
                DsPickButton(
                    GitWords.branch(repo).ifEmpty { "…" }, { branches = true; ui.loadRefs(r) },
                    icon = if (repo.head?.detached == true) "git-commit" else "git-branch", open = branches, phone = w.phone,
                )
                GitBranchSheet(branches, { branches = false }, state, repo, ui, w)
            }
            if (w.wide) {
                Spacer(Modifier.width(DsDimens.S2))
                GitSyncButton("Fetch", "refresh", 0, act == "fetch", sync.fetch, w, ui) { ui.fetch(r) }
                GitSyncButton("Pull", "arrow-down", repo.behind, act == "pull", sync.pull, w, ui) { ui.pull(r) }
                GitSyncButton("Push", "arrow-up", repo.ahead, act == "push", sync.push, w, ui) { ui.push(r) }
                Spacer(Modifier.weight(1f))
                if (state.graphs) Box {
                    GitSyncButton("Stashes", "archive", repo.stashes, false, null, w, ui) { stashes = true; ui.loadStashes(r) }
                    GitStashSheet(stashes, { stashes = false }, state, repo, ui, w)
                }
                GitViewSwitch(state, repo, ui, Modifier.width(DsGitDimens.ViewSwitchW))
            } else {
                Spacer(Modifier.weight(1f))
                GitSyncButton("Pull", "arrow-down", repo.behind, act == "pull", sync.pull, w, ui) { ui.pull(r) }
                GitSyncButton("Push", "arrow-up", repo.ahead, act == "push", sync.push, w, ui) { ui.push(r) }
            }
            Box {
                DsIconButton("more", "More", { more = true; if (state.graphs) ui.loadRefs(r) }, open = more)
                DsActionMenu(more, { more = false }, moreItems(state, repo, ui, w, { stashes = true; ui.loadStashes(r) }) { dialog = it }, alignEnd = true, phone = w.phone)
                if (!w.wide) GitStashSheet(stashes, { stashes = false }, state, repo, ui, w)
            }
            when (dialog) {
                "remotes" -> GitRemotesDialog(state, repo, ui, w) { dialog = null }
                "tags" -> GitTagsDialog(state, repo, ui, w) { dialog = null }
                "push-to" -> GitPushToForm(state, repo, ui) { dialog = null }
            }
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    }
}

/**
 * Fetch, Pull and Push: the icon and the word with its count when wide; the icon and the count alone on the phone and in a
 * panel. Off ([why]): greyed in its place, and a press says why (rule 4.3; the web's title).
 */
@Composable
private fun GitSyncButton(text: String, icon: String, count: Int, busy: Boolean, why: String?, w: GitWhere, ui: GitUi, onClick: () -> Unit) {
    val on = why == null
    Box {
        if (w.wide) DsButton(
            if (busy) busyWord(text.lowercase()) ?: text else if (count > 0) "$text  $count" else text, onClick,
            variant = DsButtonVariant.Ghost, icon = icon, busy = busy, enabled = on, hint = why,
        )
        else DsButton(if (count > 0) count.toString() else text, onClick, variant = DsButtonVariant.Ghost, icon = icon, busy = busy, enabled = on, iconOnly = count == 0, hint = why ?: text)
        if (!on && !busy) Box(Modifier.matchParentSize().clickable(onClickLabel = why) { ui.say(why!!) })
    }
}

/** The head's "…" (the mockup's moreMenu): Fetch, Stashes and Compare when not wide; fetch and pull; push; Refresh, Remotes, Tags. */
private fun moreItems(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere, openStashes: () -> Unit, open: (String) -> Unit): List<mv.obitech.crundi.ui.ds.DsAct> {
    val r = repo.repo
    val older = if (!state.graphs) OLDER_WHY else null
    val sync = gitSyncWhy(state, repo)
    // Pull with… and Force push… need the branch's upstream (F110).
    val noUp = if (repo.upstream == null) "It follows no remote branch" else null
    val fetched = state.refs[r]?.remotes?.mapNotNull { it.fetchedAt }?.maxOrNull()
    val branch = repo.head?.branch
    val refs = state.refs[r]
    return dsActs(
        if (w.wide) emptyList() else listOf(
            DsActItem("Fetch", "refresh", why = sync.fetch, description = fetched?.let { "Last fetched " + GitWords.ago(it, java.time.Instant.now(), java.time.ZoneId.systemDefault()) }) { ui.fetch(r) },
            DsActItem("Stashes…", "archive", why = older, value = repo.stashes.takeIf { it > 0 }?.toString(), onClick = openStashes),
            DsActItem("Compare…", "git-compare", why = older) { gitCompareFromHead(state, repo, ui) },
        ),
        listOf(
            DsActItem("Fetch all and prune", "refresh", why = sync.fetch, description = "Also forgets branches deleted on the remotes") { ui.fetch(r, prune = true) },
            DsActItem("Pull with a rebase", "arrow-down", why = sync.pull ?: older ?: noUp, description = if (repo.ahead > 0) "Your ${GitWords.commits(repo.ahead)} go on top of theirs" else null) { ui.pull(r, "rebase") },
            DsActItem("Pull with a merge", "arrow-down", why = sync.pull ?: older ?: noUp) { ui.pull(r, "merge") },
        ),
        listOfNotNull(
            DsActItem("Push with the tags", "arrow-up", why = sync.push ?: older) { ui.push(r, tags = true) },
            if (repo.upstream == null && branch != null) DsActItem("Push and track", "cloud", why = sync.push ?: older, description = "origin/$branch") { ui.push(r, setUpstream = true) } else null,
            DsActItem("Push to…", "cloud", why = sync.push ?: older) { open("push-to") },
            DsActItem("Force push…", "alert-triangle", danger = true, why = sync.push ?: older ?: noUp) { ui.push(r, force = true) },
        ),
        listOf(
            DsActItem("Refresh", "refresh") { ui.refresh() },
            DsActItem("Remotes…", "server", why = older, value = refs?.remotes?.size?.takeIf { it > 0 }?.toString()) { open("remotes") },
            DsActItem("Tags…", "tag", why = older, value = refs?.tags?.size?.takeIf { it > 0 }?.toString()) { open("tags") },
        ),
    )
}

/** G1 on the phone and in a panel (and the wide head's name): one row per repository, the one in view ticked. */
@Composable
private fun GitRepoPicker(open: Boolean, onDismiss: () -> Unit, state: GitTabState, ui: GitUi, w: GitWhere) {
    if (!open) return
    val title = "Repositories in ${state.project}"
    if (w.phone) mv.obitech.crundi.ui.ds.DsBottomSheet(onDismiss, title = title) {
        for (x in state.repos) DsSheetRow(
            null, x.name.ifEmpty { "Root" }, { onDismiss(); ui.select(x.repo) }, ticked = x.repo == state.repo?.repo,
            description = repoLine(x), value = repoFigures(x),
        )
        if (state.truncated) DsSheetNote("Only the first 50 are shown")
    } else DsMenu(true, onDismiss, title = title) {
        for (x in state.repos) DsMenuItem(
            x.name.ifEmpty { "Root" }, { onDismiss(); ui.select(x.repo) }, selected = x.repo == state.repo?.repo,
            description = repoLine(x), trailing = repoFigures(x)?.let { { GitRepoFigures(x, countLast = true) } },
        )
    }
}

/** A repository's second line: its path when it differs from its name, its branch, a submodule, why it could not be read. */
internal fun repoLine(x: GitRepo): String = x.error ?: listOfNotNull(
    x.repo.takeIf { it.isNotEmpty() && it != x.name },
    GitWords.branch(x).ifEmpty { null },
    "Submodule".takeIf { x.isSubmodule },
    x.doing?.label,
).joinToString(", ")

/** "↓1 ↑4 6": behind, ahead, changed files. */
internal fun repoFigures(x: GitRepo): String? = listOfNotNull(
    x.behind.takeIf { it > 0 }?.let { "↓$it" }, x.ahead.takeIf { it > 0 }?.let { "↑$it" }, x.counts.files.takeIf { it > 0 }?.toString(),
).joinToString(" ").ifEmpty { null }

/** What runs, fails or is under way in the repository in view, and its notes, under the head. */
@Composable
internal fun GitBands(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    val r = repo.repo
    GitStale(state, ui)
    state.opIn(r)?.let { GitRunning(it, ui, w) }
    state.failures[r]?.let { GitFailure(it, state, repo, ui, w) }
    repo.error?.let { DsAlertLine(DsAlertTone.Bad, it, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Try again", onAction = ui::refresh, actionIcon = "refresh") }
    repo.doing?.let { GitUnderWay(state, repo, ui, w) }
    val notes = listOfNotNull(
        repo.linkedTo?.let { "This is a worktree of ${it.place}" },
        repo.dir.takeIf { repo.above }?.let { "Part of a larger repository: $it" },
    )
    for (n in notes) DsNote(n, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S1))
    if (repo.head?.detached == true && repo.doing == null && !state.collaborator) GitDetached(repo, ui)
}

/** The repositories on show could not be asked for again: they stay, why over them, with Retry (F91, as Files' F77). */
@Composable
private fun GitStale(state: GitTabState, ui: GitUi) {
    val why = state.stale ?: return
    DsAlertLine(DsAlertTone.Bad, "Could not refresh the repository: " + why.trim().trimEnd('.'), Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Retry", onAction = ui::refresh, icon = "alert-circle")
}

/** Over a page on the phone and in a panel (F57): what runs, with its Cancel, and what failed, with its ways on. */
@Composable
internal fun GitPageBands(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    GitStale(state, ui)
    state.opIn(repo.repo)?.let { GitRunning(it, ui, w) }
    state.failures[repo.repo]?.let { GitFailure(it, state, repo, ui, w) }
}

/** G15: what runs, how far, Cancel where it can be. A bar only with a figure; nothing moves when nothing does. */
@Composable
private fun GitRunning(op: GitOp, ui: GitUi, w: GitWhere) {
    Column(Modifier.fillMaxWidth().background(DsColors.Bg1).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            DsSpinner()
            Column(Modifier.weight(1f)) {
                Text(op.title, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val line = listOfNotNull(op.pct?.let { "$it%" }, op.line.ifEmpty { null }).joinToString(", ")
                if (line.isNotEmpty()) Text(line, style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (op.canCancel && w.wide) DsButton("Cancel", { ui.cancelOp(op.id) }, variant = DsButtonVariant.Ghost, small = true)
        }
        op.pct?.let { p ->
            Box(Modifier.fillMaxWidth().height(DsDimens.S1).clip(DsDimens.ShapeCtl).background(DsColors.Line2)) {
                Box(Modifier.fillMaxWidth(p.coerceIn(0, 100) / 100f).height(DsDimens.S1).background(DsColors.T2))
            }
        }
        if (op.canCancel && !w.wide) DsButton("Cancel", { ui.cancelOp(op.id) }, Modifier.fillMaxWidth(), variant = DsButtonVariant.Ghost)
    }
}

/** A failure's ways on, by its code (4.1, the web's): the words of the buttons are the screens'. */
internal fun gitFailureWays(e: GitError, retry: GitRetry?, repo: GitRepo, ui: GitUi): List<Pair<String, () -> Unit>> {
    val r = repo.repo
    val branch = repo.head?.branch
    return when (e.code) {
        // A checkout asks in a question of its own; any other act stashes, then tries again.
        "dirty" -> if (retry != null) listOf("Stash them, then try again" to { ui.stashThenRetry(r) }) else emptyList()
        // Nothing left of this commit (a cherry-pick or a rebase's step): skip it, or abort.
        "empty" -> if (e.act == "stash-save") emptyList() else listOfNotNull(("Skip this commit…" to { ui.skipOp(r) }).takeIf { repo.doing?.canSkip == true }, "Abort…" to { ui.abortOp(r) })
        "no-upstream" -> listOf("Push and track origin/${branch ?: ""}".trimEnd('/') to { ui.retry(r, mapOf("setUpstream" to true)) })
        // The branch follows another name (README contract 2): push to its own name on that remote, and track it.
        "other-name" -> if (e.remote != null && e.branch != null) listOf("Push to ${e.remote}/${e.branch} and track it" to { ui.dismissFailure(r); ui.pushBranch(r, e.branch, setUpstream = true, remote = e.remote) }) else emptyList()
        // Refused: Pull, or Force push… (the web's). Pull takes the branch checked out, so not after a push of another one (F51).
        "non-fast-forward" -> {
            val other = (retry?.args?.get("branch") as? String)?.takeIf { it != branch }
            val force = "Force push…" to { if (retry != null) ui.retry(r, mapOf("force" to true)) else { ui.dismissFailure(r); ui.push(r, force = true) } }
            if (other != null) listOf(force) else listOf("Pull" to { ui.dismissFailure(r); ui.pull(r) }, force)
        }
        "diverged" -> listOf("Merge" to { ui.retry(r, mapOf("how" to "merge")) }, "Rebase" to { ui.retry(r, mapOf("how" to "rebase")) })
        "in-progress", "conflict", "unresolved" -> emptyList()
        else -> if (retry != null && e.code in setOf("network", "timeout", "locked", "busy", "remote-moved", "auth", "git", "cancelled")) listOf("Try again" to { ui.retry(r) }) else emptyList()
    }
}

/** 4.1: a failure where it happened, in the server's words, with the action that helps and Details. */
@Composable
private fun GitFailure(e: GitError, state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    var details by remember { mutableStateOf(false) }
    val r = repo.repo
    val retry = state.retry[r]
    val ways = gitFailureWays(e, retry, repo, ui)
    // The web's band (F221): the server's sentence, then the act and, with several repositories, where ("Merge, in gitproj").
    val sub = GitWords.failedIn(e.act, if (state.repos.size > 1) repo.name.ifEmpty { repo.repo }.ifEmpty { state.project } else null)
    Column(Modifier.fillMaxWidth().background(DsColors.Bg1).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            DsIcon("alert-circle", size = DsDimens.IconRow, tint = DsColors.Bad, modifier = Modifier.padding(top = DsDimens.S05))
            Column(Modifier.weight(1f)) {
                Text(e.error, style = DsType.Label)
                if (sub != null) Text(sub, style = DsType.Desc)
            }
            if (w.wide) GitFailureActions(ways, e, details, { details = !details }, { ui.dismissFailure(r) }, false)
        }
        // A part's stash refused for files whose two parts share lines (STEP 5, `overlap`): which files, as a question lists them.
        if (e.code == "overlap" && e.files.isNotEmpty()) DsAskLists(GitPreview(files = e.files).ask(), w.phone)
        if (!w.wide) GitFailureActions(ways, e, details, { details = !details }, { ui.dismissFailure(r) }, true)
        // git's own words open in place, under the band (F118, the web's).
        if (details && !e.detail.isNullOrBlank()) DsCodeBlock(e.detail, Modifier.fillMaxWidth())
    }
}

@Composable
private fun GitFailureActions(ways: List<Pair<String, () -> Unit>>, e: GitError, open: Boolean, onDetails: () -> Unit, onClose: () -> Unit, fill: Boolean) {
    // The ways on and Details in one row, the web's (F221); on the phone Dismiss stands at the row's end.
    Row(if (fill) Modifier.fillMaxWidth() else Modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        for ((label, go) in ways) DsButton(label, go, small = !fill)
        if (!e.detail.isNullOrBlank()) DsButton(if (open) "Hide details" else "Details", onDetails, variant = DsButtonVariant.Ghost, small = !fill)
        if (fill) Spacer(Modifier.weight(1f))
        DsIconButton("x", "Dismiss", onClose)
    }
}

/** G10: a bar over every view while git says something is under way, however it began. */
@Composable
private fun GitUnderWay(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    val d = repo.doing ?: return
    val r = repo.repo
    val left = state.conflicts[r]?.files?.size ?: repo.counts.conflicted
    val off = state.opIn(r) != null || state.doing[r] != null
    val title = d.label + if (d.of > 0) ", ${d.step} of ${d.of}" else ""
    val sub = when {
        state.collaborator -> "Ask the owner to finish it"
        left > 0 -> if (left == 1) "1 file still conflicts" else "$left files still conflict"
        else -> "Every conflict is resolved"
    }
    Column(Modifier.fillMaxWidth().background(DsColors.Bg1).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            DsIcon(when (d.kind) { "rebase" -> "git-rebase"; "cherry-pick" -> "git-cherry-pick"; "revert" -> "undo"; else -> "git-merge" }, size = DsDimens.IconRow, tint = DsColors.Warn, modifier = Modifier.padding(top = DsDimens.S05))
            // One line when wide (the web's and the mockup's), two on the phone.
            if (w.wide) Row(Modifier.weight(1f).align(Alignment.CenterVertically), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                Text(sub, style = DsType.Desc, maxLines = 1, overflow = TextOverflow.Ellipsis)
            } else Column(Modifier.weight(1f)) {
                Text(title, style = DsType.Label)
                Text(sub, style = DsType.Desc)
            }
            if (w.wide && !state.collaborator) UnderWayButtons(d.canSkip, left == 0, off, ui, r, state.draft(r), false)
        }
        if (!w.wide && !state.collaborator) UnderWayButtons(d.canSkip, left == 0, off, ui, r, state.draft(r), true)
    }
}

@Composable
private fun UnderWayButtons(canSkip: Boolean, ready: Boolean, off: Boolean, ui: GitUi, r: String, message: String, fill: Boolean) {
    Row(if (fill) Modifier.fillMaxWidth() else Modifier, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        val m = if (fill) Modifier.weight(1f) else Modifier
        DsButton("Abort…", { ui.abortOp(r) }, variant = DsButtonVariant.GhostDanger, small = !fill, enabled = !off, modifier = m)
        if (canSkip) DsButton("Skip this commit…", { ui.skipOp(r) }, variant = DsButtonVariant.Ghost, small = !fill, enabled = !off, modifier = m)
        DsButton("Continue", { ui.continueOp(r, message) }, variant = DsButtonVariant.Primary, small = !fill, enabled = ready && !off, modifier = m)
    }
}

/** A detached HEAD: what it means, and a way to keep the work. */
@Composable
private fun GitDetached(repo: GitRepo, ui: GitUi) {
    var naming by remember { mutableStateOf(false) }
    DsAlertLine(
        DsAlertTone.Warn, "No branch is checked out. A commit made here is on no branch until you give it one.",
        Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "New branch here…", onAction = { naming = true }, actionIcon = "git-branch",
    )
    if (naming) GitNameForm("New branch", "Create", "", { naming = false }, checkout = true) { name, c -> ui.createBranch(repo.repo, name, repo.head?.hash, c) }
}

/** G18: a collaborator's head: their branch as a label, Push and Ask to merge (each asks first, as the web's top bar). */
@Composable
internal fun GitCollabHead(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    var asking by remember { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = if (w.wide) DsGitDimens.HeadH else DsGitDimens.HeadHPhone).padding(horizontal = DsDimens.S3),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsIcon("git-branch", size = DsDimens.IconRow, tint = DsColors.T3)
            Text(GitWords.branch(repo), style = DsType.Control.copy(fontWeight = FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            DsButton("Push", { asking = "push" }, variant = DsButtonVariant.Ghost, icon = "arrow-up", busy = state.collabBusy == "push", small = w.wide)
            DsButton("Ask to merge", { asking = "merge" }, icon = "git-merge", busy = state.collabBusy == "merge", small = w.wide)
            if (w.wide) GitViewSwitch(state, repo, ui, Modifier.width(DsGitDimens.ViewSwitchW))
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    }
    asking?.let { k -> GitCollabAsk(k, w, { asking = null }) { note -> if (k == "merge") ui.collabAskMerge(note) else ui.collabPush() } }
}

/** The web's own words for a collaborator's two questions (shlCollabAsk). */
@Composable
private fun GitCollabAsk(kind: String, w: GitWhere, onDismiss: () -> Unit, onGo: (String) -> Unit) {
    val merge = kind == "merge"
    var note by remember { mutableStateOf("") }
    DsDialog(onDismiss, if (merge) "Ask the owner to merge" else "Push your branch", closeButton = false, phone = w.phone) {
        Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(
                if (merge) "The owner gets your request with your note, and merges your branch when it is ready."
                else "Your branch goes up so the owner can see your work. Nothing is merged.",
                style = DsType.Desc,
            )
            if (merge) DsTextArea(note, { note = it.take(2000) }, Modifier.fillMaxWidth(), placeholder = "Anything the owner should know before merging? (optional)", minLines = 2, maxLines = 6)
            DsAskButtons(if (merge) "Ask to merge" else "Push", { onDismiss(); onGo(note) }, onDismiss, icon = if (merge) "git-merge" else "arrow-up", phone = w.phone)
        }
    }
}

/** A tag after a name: "submodule", "not pushed". */
@Composable
internal fun GitTag(text: String) = DsTag(text)

/** Why Fetch, Pull and Push are off (null: on), in the web's words (F89, F91; ruling 3). */
internal data class GitSyncWhy(val fetch: String? = null, val pull: String? = null, val push: String? = null)

internal fun gitSyncWhy(state: GitTabState, repo: GitRepo): GitSyncWhy {
    val r = repo.repo
    if (state.opIn(r) != null || state.doing[r] != null) return GitSyncWhy(BUSY_WHY, BUSY_WHY, BUSY_WHY)
    // Known only once the refs were read: then a repository with no remote says so on all three.
    if (state.refs[r]?.remotes?.isEmpty() == true) return GitSyncWhy(NO_REMOTE, NO_REMOTE, NO_REMOTE)
    val fetch = if (!state.graphs) OLDER_WHY else null
    val h = repo.head
    val sync = when {
        repo.doing != null -> "Finish the ${repo.doing.kind.ifEmpty { "merge" }} first"
        h?.detached == true -> "No branch is checked out"
        h?.unborn == true -> "No commits yet"
        else -> null
    }
    return GitSyncWhy(fetch, sync, sync)
}

internal const val NO_REMOTE = "This repository has no remote"
