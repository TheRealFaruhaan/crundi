package mv.obitech.crundi.ui.workspace.git

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import mv.obitech.crundi.api.GIT_UNSUPPORTED
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.dsFormCancel
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsNote
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsSheetGroup
import mv.obitech.crundi.ui.ds.DsSheetNote
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSeparator
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The head's two lists: the branch switcher with create (G8) and the stashes (G9), a popover by their button when
 * wide and a sheet on the phone; and the small forms that name something (New branch, a branch from a stash).
 */

/** G8: search; local branches (the current one ticked, ↓↑, last commit's time, "Checked out in …"); each remote's own; create. */
@Composable
internal fun GitBranchSheet(open: Boolean, onDismiss: () -> Unit, state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    var q by remember(open) { mutableStateOf("") }
    var elsewhere by remember(open) { mutableStateOf<String?>(null) }
    // A row's "…" (F223, as the web's): the list closes and the branch's menu opens in its place.
    var rowMenu by remember { mutableStateOf<Pair<GitMenuOn, GitMenuCtx>?>(null) }
    var form by remember { mutableStateOf<GitMenuForm?>(null) }
    val more: @Composable (GitMenuOn, () -> GitMenuCtx) -> Unit = { on, ctx ->
        DsIconButton("more", "More", { rowMenu = on to ctx(); onDismiss() }, row = !w.phone)
    }
    val r = repo.repo
    DsPopover(open, onDismiss, "Branches", alignEnd = false) {
        val pad = DsDimens.S2
        DsSmallField(
            q, { q = it }, Modifier.fillMaxWidth().padding(horizontal = pad, vertical = DsDimens.S1), placeholder = "Find a branch, or name a new one",
            leading = "search", touch = w.phone, keyboard = KeyboardOptions(imeAction = ImeAction.Go),
            actions = KeyboardActions(onGo = { if (q.isNotBlank()) { onDismiss(); ui.createBranch(r, q) } }),
            trailing = if (q.isNotEmpty()) ({ DsIconButton("x", "Clear", { q = "" }, row = true) }) else null,
        )
        val refs = state.refs[r]
        when {
            !state.graphs -> DsNote(GIT_UNSUPPORTED, Modifier.padding(pad))
            refs == null -> GitListWait(state.refsError[r], "the branches") { ui.loadRefs(r) }
            else -> {
                val now = java.time.Instant.now()
                val zone = java.time.ZoneId.systemDefault()
                val needle = q.trim()
                val locals = refs.branches.filter { needle.isEmpty() || it.name.contains(needle, true) }
                for (b in locals) {
                    val other = b.worktree?.takeIf { !b.current && it.dir.isNotEmpty() }
                    DsSheetRow(
                        if (b.current) "check" else if (other != null) "layers" else "git-branch", b.name,
                        { if (!b.current && other == null) { onDismiss(); ui.checkout(r, ref = b.name) } },
                        value = listOfNotNull(b.behind.takeIf { it > 0 }?.let { "↓$it" }, b.ahead.takeIf { it > 0 }?.let { "↑$it" }, GitWords.age(b.date, now, zone).ifEmpty { null }).joinToString(" "),
                        description = when { other != null -> "Checked out in ${other.place}"; b.upstream == null -> "Not pushed"; b.gone -> "Its remote branch is gone"; else -> null },
                        unavailable = other != null, padH = pad,
                        trailing = { more(GitMenuOn.Branch) { state.menuCtx(repo, b.hash, b.hash.take(7), b.subject, emptyList(), w.phone, ref = b.name, current = b.current, elsewhere = other?.place) } },
                    )
                }
                for (rm in refs.remotes) {
                    val only = rm.branches.filter { it.local == null && (needle.isEmpty() || it.name.contains(needle, true)) }
                    if (only.isEmpty() && needle.isNotEmpty()) continue
                    DsSheetGroup("On ${rm.name} only", padH = pad)
                    for (b in only) DsSheetRow("cloud", b.name.removePrefix(rm.name + "/"), { onDismiss(); ui.checkout(r, ref = b.name) }, value = GitWords.age(b.date, now, zone), padH = pad,
                        trailing = { more(GitMenuOn.Remote) { state.menuCtx(repo, b.hash, b.hash.take(7), b.subject, emptyList(), w.phone, ref = b.name) } })
                    DsSheetNote(listOfNotNull(rm.url.ifEmpty { null }, rm.fetchedAt?.let { "fetched " + GitWords.ago(it, now, zone) }).joinToString(", "), padH = pad)
                }
                if (needle.isNotEmpty() && refs.branches.none { it.name == needle }) {
                    DsSheetSeparator()
                    val from = repo.head?.branch ?: repo.head?.short.orEmpty()
                    DsSheetRow("plus", "Create $needle", { onDismiss(); ui.createBranch(r, needle) }, description = "from $from", padH = pad)
                    DsSheetRow("git-commit", "Create it from another place…", { elsewhere = needle }, padH = pad)
                    if (repo.counts.files > 0) DsSheetNote(repo.counts.files.let { n -> if (n == 1) "Your 1 changed file comes with you." else "Your $n changed files come with you." }, padH = pad)
                } else if (locals.isEmpty() && needle.isEmpty()) DsSheetNote("No branches yet", padH = pad)
            }
        }
    }
    rowMenu?.let { (on, c) ->
        DsActionMenu(true, { rowMenu = null }, GitMenus.items(on, c, ui) { form = it }, title = c.ref, phone = w.phone)
    }
    GitMenuHost(r, form, ui) { form = null }
    elsewhere?.let { n ->
        GitNameAtForm("New branch", "Create", n, { elsewhere = null }, second = "Start at", secondValue = repo.head?.branch ?: repo.head?.short.orEmpty(), checkout = true) { name, at, c ->
            onDismiss(); ui.createBranch(r, name, at.ifBlank { null }, c)
        }
    }
}

/** G9: put away what is not committed, and the stashes: message, branch, time, files; Apply, Pop, Drop; a stash opens its files. */
@Composable
internal fun GitStashSheet(open: Boolean, onDismiss: () -> Unit, state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    var name by remember(open) { mutableStateOf("") }
    var untracked by remember(open) { mutableStateOf(true) }
    var part by remember(open) { mutableStateOf(0) }
    val r = repo.repo
    val off = state.opIn(r) != null || state.doing[r] != null
    // STEP 5: with both parts there, which one goes (Everything first); with one part, everything is that part.
    val parts = gitStashParts(state, repo)
    val what = if (parts) STASH_WHAT[part] else null
    DsPopover(open, onDismiss, "Put away what is not committed", alignEnd = true) {
        val pad = DsDimens.S2
        if (parts) DsSegmented(
            STASH_CHOICES, part, { part = it }, Modifier.fillMaxWidth().padding(horizontal = pad).padding(top = DsDimens.S1), fill = true,
            counts = gitStashCounts(repo).map { it.toString() },
        )
        Row(Modifier.fillMaxWidth().padding(horizontal = pad).padding(top = if (parts) DsDimens.S2 else DsDimens.S1, bottom = DsDimens.S1), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsSmallField(name, { name = it }, Modifier.weight(1f), placeholder = "A name for it", touch = w.phone, enabled = repo.counts.files > 0)
            DsButton("Stash", { onDismiss(); ui.stashSave(r, name, what == null && untracked && repo.counts.untracked > 0, what) }, enabled = repo.counts.files > 0 && !off)
        }
        // The new files go with everything alone: a part never takes them.
        if (repo.counts.untracked > 0 && what == null) DsCheckbox(
            untracked, { untracked = it }, Modifier.padding(horizontal = pad),
            label = "With the ${GitWords.files(repo.counts.untracked)} git does not track yet",
        )
        if (repo.counts.files == 0) DsSheetNote("Nothing to put away: there are no changes", padH = pad)
        DsSheetSeparator()
        val list = state.stashes[r]
        when {
            list == null -> GitListWait(state.stashesError[r], "the stashes") { ui.loadStashes(r) }
            list.isEmpty() -> DsSheetNote("No stashes", padH = pad)
            else -> {
                val now = java.time.Instant.now()
                val zone = java.time.ZoneId.systemDefault()
                for (s in list) Row(
                    Modifier.fillMaxWidth().heightIn(min = if (w.phone) DsDimens.Row2HPhone else DsDimens.HRow).clickable { onDismiss(); ui.openCommit(r, s.hash, stash = true) }.padding(horizontal = pad),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(s.message.ifEmpty { "A stash" }, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(stashLine(s, now, zone), style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    DsButton("Apply", { onDismiss(); ui.stash(r, "apply", s.hash) }, variant = DsButtonVariant.Ghost, small = true, enabled = !off)
                    DsButton("Pop", { onDismiss(); ui.stash(r, "pop", s.hash) }, variant = DsButtonVariant.Ghost, small = true, enabled = !off)
                    DsIconButton("trash", "Drop…", { onDismiss(); ui.stash(r, "drop", s.hash) }, enabled = !off)
                }
            }
        }
    }
}

/** The Stashes sheet's choice (STEP 5), Everything first, and what each sends as `what` (null: everything). */
internal val STASH_CHOICES = listOf("Everything", "Staged", "Not staged")
private val STASH_WHAT = listOf(null, "staged", "unstaged")
/** The count beside each choice, as the web's: every changed file, the staged ones, the rest with the new ones. */
internal fun gitStashCounts(repo: GitRepo) = listOf(repo.counts.files, repo.counts.staged, repo.counts.unstaged + repo.counts.untracked)

/** The choice shows with `git-stash-parts` when both parts are there: something staged, and something not. */
internal fun gitStashParts(state: GitTabState, repo: GitRepo) =
    gitStashPartsOn(state, repo) && repo.counts.staged > 0 && repo.counts.unstaged + repo.counts.untracked > 0

/** "On main, 2 hours ago, 4 files". */
internal fun stashLine(s: mv.obitech.crundi.api.model.GitStash, now: java.time.Instant, zone: java.time.ZoneId) =
    listOfNotNull(s.branch.ifEmpty { null }?.let { "On $it" }, GitWords.ago(s.date, now, zone).ifEmpty { null }, GitWords.files(s.files)).joinToString(", ")

/**
 * A form that names something (New branch, a branch from a stash): one name, and an optional [second] field (Start
 * at). The name has no spaces; the server says why any other name will not do (bad-ref) where it failed.
 */
@Composable
internal fun GitNameAtForm(
    title: String, ok: String, initial: String, onDismiss: () -> Unit,
    second: String? = null, secondValue: String = "",
    /** The New name of a rename ("That is its name now" while unchanged). */
    rename: Boolean = false,
    /** New branch: "Check it out", ticked (the web's). */
    checkout: Boolean = false,
    onOk: (String, String, Boolean) -> Unit,
) {
    var name by remember { mutableStateOf(initial) }
    var other by remember { mutableStateOf(secondValue) }
    var check by remember { mutableStateOf(true) }
    val clean = name.trim()
    val same = rename && clean == initial
    val bad = gitBadName(clean)
    val go = { if (clean.isNotEmpty() && !bad && !same) { onDismiss(); onOk(clean, other.trim(), checkout && check) } }
    // Name, Start at and Check it out: with all three changed, closing asks first (ruling 34).
    val leave = DsLeave.of(false, listOfNotNull(initial to name, if (second != null) secondValue to other else null, if (checkout) true to check else null))
    DsDialog(onDismiss, title, closeButton = false, leave = leave) {
        val cancel = dsFormCancel(onDismiss)
        Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsFieldLabel(if (rename) "New name" else "Name")
            DsSmallField(
                name, { name = it }, Modifier.fillMaxWidth(), placeholder = "feature/…", mono = true,
                error = if (bad) GIT_BAD_NAME else if (same && name.isNotEmpty() && name != initial) "That is its name now" else null,
                keyboard = KeyboardOptions(imeAction = if (second == null) ImeAction.Go else ImeAction.Next),
                actions = KeyboardActions(onGo = { go() }),
            )
            if (second != null) {
                DsFieldLabel(second)
                DsSmallField(other, { other = it }, Modifier.fillMaxWidth(), placeholder = "A branch, a tag or a commit", mono = true, keyboard = KeyboardOptions(imeAction = ImeAction.Go), actions = KeyboardActions(onGo = { go() }))
            }
            if (checkout) mv.obitech.crundi.ui.ds.DsCheckbox(check, { check = it }, label = "Check it out")
            DsAskButtons(ok, go, cancel, enabled = clean.isNotEmpty() && !bad && !same)
        }
    }
}

/** The one-field form. */
@Composable
internal fun GitNameForm(title: String, ok: String, initial: String, onDismiss: () -> Unit, rename: Boolean = false, checkout: Boolean = false, onOk: (String, Boolean) -> Unit) =
    GitNameAtForm(title, ok, initial, onDismiss, second = null, rename = rename, checkout = checkout) { n, _, c -> onOk(n, c) }

/** A list still being read, or the reason it could not be read with Try again, where the list goes (F56): never a spinner for ever. */
@Composable
internal fun GitListWait(error: String?, what: String, onRetry: () -> Unit) {
    if (error == null) DsLoading(Modifier.heightIn(min = DsDimens.HRow), fill = false)
    else mv.obitech.crundi.ui.ds.DsEmpty("Could not read $what", icon = "alert-triangle", body = error, action = "Try again", onAction = onRetry, fill = false)
}
