package mv.obitech.crundi.ui.workspace.git

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.api.model.GitTag
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsFormLeave
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.dsFormCancel
import mv.obitech.crundi.ui.ds.DsAskLists
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSelectField
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsOptionTile
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.ask
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The forms of 4.2 that are not questions about loss (G16), drawn as the mockup's dialogs (sheets on the phone):
 * Merge and Reset show the server's preview first (POST /api/git/preview, its words as sent); New tag, Rename,
 * Set upstream, a merge commit's side, Push to; and the head's lists: Remotes and Tags. Each form's inside is its own
 * composable, so a picture draws it without the dialog.
 */

/** The open preview form of the tab (Merge, Reset), as a dialog. */
@Composable
internal fun GitFormHost(state: GitTabState, ui: GitUi, w: GitWhere) {
    val f = state.form ?: return
    val repo = state.repos.firstOrNull { it.repo == f.repo } ?: state.repo ?: return
    when (f.act) {
        "merge" -> DsDialog(ui::closeForm, gitMergeTitle(f, repo), closeButton = false, phone = w.phone) { GitMergeBody(f, repo, ui, state.mergeTargets(repo, f.args["ref"] as? String)) }
        "reset" -> DsDialog(ui::closeForm, gitResetTitle(f, repo), closeButton = false, phone = w.phone) { GitResetBody(f, repo, ui) }
    }
}

/** A ref as a form names it: a branch or tag by its name, a commit by its short hash. */
private fun refLabel(ref: String) = if (Regex("^[0-9a-f]{40}$").matches(ref)) ref.take(7) else ref

private fun headName(repo: GitRepo) = repo.head?.branch?.takeUnless { repo.head.detached } ?: "HEAD"

/** "Merge feat/seat-map into main" (the mockup's), or the server's title when it sends one. */
internal fun gitMergeTitle(f: GitFormView, repo: GitRepo) =
    f.preview?.title?.takeIf { it.isNotEmpty() && !f.loading } ?: "Merge ${refLabel(f.args["ref"] as? String ?: "")} into ${f.args["into"] as? String ?: headName(repo)}"

/** "Reset main to c90d114?" until the server's question is read. */
internal fun gitResetTitle(f: GitFormView, repo: GitRepo) =
    f.preview?.title?.ifEmpty { null } ?: "Reset ${headName(repo)} to ${(f.args["hash"] as? String ?: "").take(7)}?"

/** The message the box starts with, as git words it (sent only when changed, so git's own stands otherwise). */
internal fun gitMergeMessage(ref: String, head: String = "main", remote: Boolean = false) =
    (if (Regex("^[0-9a-f]{7,40}$", RegexOption.IGNORE_CASE).matches(ref)) "Merge commit '$ref'" else "Merge ${if (remote) "remote-tracking " else ""}branch '$ref'") +
        if (head == "main" || head == "master" || head == "HEAD") "" else " into $head"

/** What Merge sends: the message only when the person changed it (git's own stands otherwise), and the boxes ticked. */
internal fun gitMergeArgs(message: String, start: String, noFf: Boolean, squash: Boolean): Map<String, Any?> = mapOf(
    "message" to message.trim().takeIf { !squash && it != start && it.isNotEmpty() },
    "noFf" to (noFf && !squash).takeIf { it },
    "squash" to squash.takeIf { it },
)

/**
 * Merge (4.2): what comes in ("4 commits, 5 files") as the server words it, the conflicts it foresees, the message,
 * "Always make a merge commit", "Squash into one change" (then nothing is committed by itself). Merge sends it.
 */
@Composable
internal fun ColumnScope.GitMergeBody(f: GitFormView, repo: GitRepo, ui: GitUi, targets: List<String> = emptyList()) {
    val ref = f.args["ref"] as? String ?: ""
    val here = headName(repo)
    // Another branch than the head's is checked out first; what comes in and what conflicts are read again for it.
    val head = f.args["into"] as? String ?: here
    val name = refLabel(ref)
    val start = remember(ref, head) { gitMergeMessage(ref, head) }
    var message by remember(ref) { mutableStateOf(start) }
    // git's own words follow the branch while the person has not changed them.
    var filled by remember(ref) { mutableStateOf(start) }
    LaunchedEffect(start) { if (message == filled) message = start; filled = start }
    var noFf by remember(ref) { mutableStateOf(false) }
    var squash by remember(ref) { mutableStateOf(false) }
    // Into (when there is a choice), Message and the two checks: with three changed, closing asks first (ruling 34).
    DsFormLeave(DsLeave.of(f.busy, listOfNotNull(if (targets.size > 1) here to head else null, start to message, false to noFf, false to squash)))
    val cancel = dsFormCancel(ui::closeForm)
    FormColumn {
        // The web's: the commits that come in, then the files that will conflict, each list once; the server's note when
        // there is none (whether it conflicts is not known).
        val p = f.preview.takeUnless { f.loading }?.let { it.copy(files = emptyList(), moreFiles = 0) }
        GitPreviewPart(f.copy(preview = p), lists = true, note = false)
        if (p != null && p.note.isNotEmpty() && p.conflicts.isNullOrEmpty()) Text(p.note, style = DsType.Desc)
        if (targets.size > 1) {
            DsFieldLabel("Into")
            DsSelect(head, targets.map { DsOption(it, it) }, { t -> ui.formArgs(if (t == "HEAD") f.args - "into" else f.args + ("into" to t)) }, Modifier.fillMaxWidth(), label = "Into", enabled = !f.busy)
        }
        DsFieldLabel("Message")
        DsTextArea(message, { message = it }, Modifier.fillMaxWidth(), minLines = 2, maxLines = 6, enabled = !squash && !f.busy)
        Text("Used when a merge commit is made", style = DsType.Meta)
        GitCheckHint(noFf, { noFf = it }, "Always make a merge commit", "Even when the branch could simply move up to $name", enabled = !squash && !f.busy)
        GitCheckHint(squash, { squash = it }, "Squash into one change", "The changes wait staged for one commit of your own", enabled = !f.busy)
        DsAskButtons(
            ok = "Merge", onOk = {
                ui.submitForm(gitMergeArgs(message, start, noFf, squash))
            },
            onCancel = cancel, busy = f.busy,
            // Nothing to bring in there: another branch can be chosen.
            enabled = f.error == null && p != null && p.commits.isNotEmpty(),
        )
    }
}

/** The three modes of Reset as option tiles, one line each (the mockup's words). */
internal fun gitResetModes(head: String, short: String) = listOf(
    DsOption("soft", "Keep the changes staged", "Soft: only $head moves"),
    DsOption("mixed", "Keep the changes, not staged", "Mixed: $head moves and nothing is staged"),
    DsOption("hard", "Throw the changes away", "Hard: every file is as it was in $short"),
)

/**
 * Reset (4.2): the three modes as tiles; the server's words for the chosen one (what leaves the branch, what is
 * lost) read again as the mode changes, with its lists; the button repeats its verb ("Reset", "Reset and discard").
 */
@Composable
internal fun ColumnScope.GitResetBody(f: GitFormView, repo: GitRepo, ui: GitUi) {
    val mode = f.args["mode"] as? String ?: "mixed"
    val hash = f.args["hash"] as? String ?: ""
    FormColumn {
        if (f.stale) DsAlertLine(DsAlertTone.Warn, mv.obitech.crundi.ui.ds.ASK_CHANGED)
        Column(Modifier.fillMaxWidth().selectableGroup(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            for (o in gitResetModes(headName(repo), hash.take(7))) DsOptionTile(o, o.value == mode, { ui.formArgs(f.args + ("mode" to o.value)) }, Modifier.fillMaxWidth(), enabled = !f.busy)
        }
        GitPreviewPart(f, lists = true)
        val p = f.preview
        DsAskButtons(
            ok = p?.confirm?.ifEmpty { null } ?: if (mode == "hard") "Reset and discard" else "Reset",
            onOk = { ui.submitForm() }, onCancel = ui::closeForm, busy = f.busy,
            danger = p?.danger ?: (mode == "hard"), icon = if (p?.danger ?: (mode == "hard")) "rotate-ccw" else null,
            enabled = p != null && !f.loading && f.error == null,
        )
    }
}

/** The preview's words and lists as sent; the spinner while it is read; why it could not be. */
@Composable
private fun GitPreviewPart(f: GitFormView, lists: Boolean, note: Boolean = true) {
    val p = f.preview
    when {
        f.error != null -> DsAlertLine(DsAlertTone.Bad, f.error)
        p == null -> DsLoading(Modifier.heightIn(min = DsDimens.HRow), fill = false)
        lists -> DsAskLists(p.ask(f.stale))
        p.body.isNotEmpty() -> Text(p.body, style = DsType.Desc)
    }
    if (note && p != null && p.note.isNotEmpty()) Text(p.note, style = DsType.Meta)
}

/** New tag (4.2, the mockup's new-tag): its name, a message if it should have one, Push it to origin. */
@Composable
internal fun GitNewTagForm(form: GitMenuForm.NewTag, onDone: () -> Unit, onOk: (String, String?, Boolean) -> Unit) {
    DsDialog(onDone, "New tag at ${form.label}", closeButton = false) { GitNewTagBody(form, onDone, onOk) }
}

@Composable
internal fun ColumnScope.GitNewTagBody(form: GitMenuForm.NewTag, onDone: () -> Unit, onOk: (String, String?, Boolean) -> Unit) {
    var name by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var push by remember { mutableStateOf(false) }
    val clean = name.trim()
    val bad = gitBadName(clean)
    val go = { if (clean.isNotEmpty() && !bad) { onDone(); onOk(clean, message.trim().ifEmpty { null }, push) } }
    // Name, Message and Push it there: with all three changed, closing asks first (ruling 34).
    DsFormLeave(DsLeave.of(false, listOfNotNull("" to name, "" to message, if (form.remote != null) false to push else null)))
    val cancel = dsFormCancel(onDone)
    FormColumn {
        DsFieldLabel("Name")
        DsSmallField(
            name, { name = it }, Modifier.fillMaxWidth(), placeholder = "v1.0.0", mono = true,
            error = if (bad) GIT_BAD_NAME else null,
            keyboard = KeyboardOptions(imeAction = ImeAction.Next),
        )
        DsFieldLabel("Message, if it should have one")
        DsTextArea(message, { message = it }, Modifier.fillMaxWidth(), minLines = 2, maxLines = 6)
        Text("With a message it is an annotated tag", style = DsType.Meta)
        if (form.remote != null) DsCheckbox(push, { push = it }, label = "Push it to ${form.remote}")
        DsAskButtons("Create", go, cancel, enabled = clean.isNotEmpty() && !bad)
    }
}

/** Set upstream (4.2, the web's): the remote branch it follows from the list, or None; a line of help; Save. */
@Composable
internal fun GitUpstreamForm(form: GitMenuForm.Upstream, onDone: () -> Unit, onOk: (String?) -> Unit) =
    DsDialog(onDone, "Upstream of ${form.name}", closeButton = false) { GitUpstreamBody(form, onDone, onOk) }

@Composable
internal fun GitUpstreamBody(form: GitMenuForm.Upstream, onDone: () -> Unit, onOk: (String?) -> Unit) {
    // Not on the remote yet: None, never the list's first (another branch's). One it follows that is gone there stays, and says so.
    val options = form.options.map { DsOption(it, it) } + DsOption("", "None", "It follows no remote branch")
    val gone = form.upstream?.takeIf { u -> form.options.none { it == u } }?.let { DsOption(it, "$it, no longer there") }
    var up by remember { mutableStateOf(form.upstream ?: form.options.firstOrNull { it == form.suggest } ?: "") }
    run {
        FormColumn {
            DsFieldLabel("It follows")
            Column(Modifier.fillMaxWidth().selectableGroup().heightIn(max = DsGitDimens.UpstreamListMax).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                for (o in listOfNotNull(gone) + options) DsOptionTile(o, up == o.value, { up = o.value }, Modifier.fillMaxWidth())
            }
            Text("Pull takes from it and Push sends to it; ahead and behind count against it", style = DsType.Meta)
            DsAskButtons("Save", { onDone(); if (up != (form.upstream ?: "")) onOk(up.ifEmpty { null }) }, onDone, icon = "cloud")
        }
    }
}

/** A merge commit's side for Revert or Cherry-pick: the web's two tiles with what each keeps (F121). */
@Composable
internal fun GitParentForm(form: GitMenuForm.Parent, onDone: () -> Unit, onOk: (Int) -> Unit) =
    DsDialog(onDone, gitParentTitle(form), closeButton = false) { GitParentBody(form, onDone, onOk) }

internal fun gitParentTitle(form: GitMenuForm.Parent) = "${if (form.act == "revert") "Revert" else "Cherry-pick"} ${form.short}?"

@Composable
internal fun GitParentBody(form: GitMenuForm.Parent, onDone: () -> Unit, onOk: (Int) -> Unit) {
    var at by remember { mutableStateOf(1) }
    val revert = form.act == "revert"
    val verb = if (revert) "Revert" else "Cherry-pick"
    run {
        FormColumn {
            Text("A merge commit has two sides. " + if (revert) "Keep:" else "Copy its changes against:", style = DsType.Desc)
            Column(Modifier.fillMaxWidth().selectableGroup(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                for (o in gitParentOptions(form.parents, revert)) DsOptionTile(o, at == o.value.toInt(), { at = o.value.toInt() }, Modifier.fillMaxWidth())
            }
            DsAskButtons(verb, { onDone(); onOk(at) }, onDone, icon = if (revert) "undo" else "git-cherry-pick")
        }
    }
}

/** The two sides of a merge commit, in the web's words. */
internal fun gitParentOptions(parents: List<String>, revert: Boolean) = parents.take(2).mapIndexed { i, p ->
    val first = i == 0
    DsOption(
        (i + 1).toString(), if (first) "The branch it was merged into" else "The branch that was merged",
        (if (first) "First parent " else "Second parent ") + p.take(7) + ": " + when {
            revert && first -> "what the merge brought in is taken out"
            revert -> "what the other side lacked is taken out"
            first -> "copies what the merge brought in"
            else -> "copies what the other side lacked"
        },
    )
}

/** The web's check for a branch or tag name, with the full sentence (F121). */
internal fun gitBadName(name: String) = Regex("""\s|~|\^|:|\?|\*|\[|\\|^-|\.\.|\.lock$|/$""").containsMatchIn(name)
internal const val GIT_BAD_NAME = "That name will not work: spaces and ~ ^ : ? * [ \\ are not allowed"

/** Push to…'s title: "Push to…" when there is a remote to choose, else "Push to origin" (the one there is). */
internal fun gitPushToTitle(remotes: List<String>) = if (remotes.size > 1) "Push to…" else "Push to ${remotes.firstOrNull() ?: "origin"}"

/** The branch select's second line: what it follows, or that it was never pushed. */
internal fun gitPushFollows(upstream: String?) = if (upstream.isNullOrEmpty()) "Not pushed yet" else "Follows $upstream"

/** What Push to… sends (the web's): the remote only when there are several to choose from. */
internal fun gitPushToArgs(remotes: List<String>, remote: String?, branch: String, track: Boolean, tags: Boolean, force: Boolean) =
    GitPushTo(remote.takeIf { remotes.size > 1 }, branch, track, tags, force)

internal data class GitPushTo(val remote: String?, val branch: String, val setUpstream: Boolean, val tags: Boolean, val force: Boolean)

/**
 * Push to… (the web's, step B): Remote (a select, only when there is more than one), Branch (every local branch, the
 * current one chosen, with what it follows under it), and the checks: Track it there (on when the branch follows
 * nothing), With the tags, Force (asked first by the server).
 */
@Composable
internal fun GitPushToForm(state: GitTabState, repo: GitRepo, ui: GitUi, onDone: () -> Unit) {
    val refs = state.refs[repo.repo]
    val remotes = refs?.remotes.orEmpty().map { it.name }
    DsDialog(onDone, gitPushToTitle(remotes), closeButton = false) { GitPushToBody(state, repo, ui, onDone) }
}

@Composable
internal fun ColumnScope.GitPushToBody(state: GitTabState, repo: GitRepo, ui: GitUi, onDone: () -> Unit) {
    val refs = state.refs[repo.repo]
    val remotes = refs?.remotes.orEmpty().map { it.name }
    val branches = refs?.branches.orEmpty()
    val current = repo.head?.branch?.takeUnless { repo.head.detached }
    var remote by remember(remotes) { mutableStateOf(remotes.firstOrNull { it == repo.upstream?.name?.substringBefore('/') } ?: remotes.firstOrNull()) }
    var branch by remember(current) { mutableStateOf(current ?: branches.firstOrNull()?.name.orEmpty()) }
    val upstream = branches.firstOrNull { it.name == branch }?.upstream ?: repo.upstream?.name?.takeIf { branch == current }
    var track by remember(branch) { mutableStateOf(upstream.isNullOrEmpty()) }
    var tags by remember { mutableStateOf(false) }
    var force by remember { mutableStateOf(false) }
    // As it opened: Remote (when there is a choice), Branch, and the three checks; four or five fields, so closing asks
    // first with three changed, or any once there are five (ruling 34).
    val startRemote = remember(remotes) { remote }
    val startBranch = remember(current) { branch }
    DsFormLeave(DsLeave.of(false, listOfNotNull(if (remotes.size > 1) startRemote to remote else null, startBranch to branch, upstream.isNullOrEmpty() to track, false to tags, false to force)))
    val cancel = dsFormCancel(onDone)
    var remoteMenu by remember { mutableStateOf(false) }
    var branchMenu by remember { mutableStateOf(false) }
    FormColumn {
        if (refs == null) { GitListWait(state.refsError[repo.repo], "the remotes") { ui.loadRefs(repo.repo) }; return@FormColumn }
        if (remotes.size > 1) {
            DsFieldLabel("Remote")
            Box {
                DsSelectField(remote.orEmpty(), { remoteMenu = true }, Modifier.fillMaxWidth(), open = remoteMenu, label = "Remote")
                DsMenu(remoteMenu, { remoteMenu = false }) {
                    for (r in remotes) DsMenuItem(r, { remote = r; remoteMenu = false }, selected = r == remote)
                }
            }
        }
        DsFieldLabel("Branch")
        Box {
            DsSelectField(branch, { branchMenu = true }, Modifier.fillMaxWidth(), open = branchMenu, label = "Branch")
            DsMenu(branchMenu, { branchMenu = false }) {
                for (b in branches) DsMenuItem(b.name, { branch = b.name; branchMenu = false }, selected = b.name == branch)
            }
        }
        Text(gitPushFollows(upstream), style = DsType.Meta)
        GitCheckHint(track, { track = it }, "Track it there", "Pull and Push then go there by themselves")
        DsCheckbox(tags, { tags = it }, label = "With the tags")
        GitCheckHint(force, { force = it }, "Force", "Their commits that you do not have are lost: you are asked first")
        DsAskButtons(
            "Push", {
                val a = gitPushToArgs(remotes, remote, branch, track, tags, force)
                onDone(); ui.pushBranch(repo.repo, a.branch, setUpstream = a.setUpstream, remote = a.remote, tags = a.tags, force = a.force)
            },
            cancel, enabled = branch.isNotEmpty() && remotes.isNotEmpty(),
        )
    }
}

/** A check with a quiet line under its label (what it does), the line in line with the label. */
@Composable
private fun GitCheckHint(checked: Boolean, onChange: (Boolean) -> Unit, label: String, hint: String, enabled: Boolean = true) {
    Column {
        DsCheckbox(checked, onChange, label = label, enabled = enabled)
        Text(hint, style = DsType.Meta, modifier = Modifier.padding(start = DsPlanningDimens.CheckBox + DsPlanningDimens.CheckLabelGap))
    }
}

/** Remotes (the mockup's remotes): each with its address and when it was last fetched, Copy the address and Fetch; Fetch all and prune. */
@Composable
internal fun GitRemotesDialog(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere, onDone: () -> Unit) {
    DsDialog(onDone, "Remotes", closeButton = false, phone = w.phone) { GitRemotesBody(state, repo, ui, w, onDone) }
}

@Composable
internal fun ColumnScope.GitRemotesBody(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere, onDone: () -> Unit) {
    val r = repo.repo
    val remotes = state.refs[r]?.remotes
    val busy = state.opIn(r) != null || state.doing[r] != null
    FormColumn {
        when {
            remotes == null -> GitListWait(state.refsError[r], "the remotes") { ui.loadRefs(r) }
            remotes.isEmpty() -> Text("No remotes", style = DsType.Desc)
            else -> Column(Modifier.fillMaxWidth().border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)) {
                remotes.forEachIndexed { i, rm ->
                    if (i > 0) Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = DsGitDimens.RemoteRowH).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
                    ) {
                        DsIcon("server", size = DsDimens.IconRow, tint = DsColors.T3)
                        Column(Modifier.weight(1f)) {
                            Text(rm.name, style = DsType.Label, maxLines = 1)
                            if (rm.url.isNotEmpty()) Text(rm.url, style = DsType.Meta.copy(fontFamily = DsType.Mono, color = DsColors.T2), maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
                            Text(
                                listOfNotNull(GitWords.branches(rm.branches.size), rm.fetchedAt?.let { "fetched " + GitWords.ago(it, w.now, w.zone) }).joinToString(", "),
                                style = DsType.Meta, maxLines = 1,
                            )
                        }
                        if (rm.url.isNotEmpty()) DsIconButton("copy", "Copy the address", { ui.copy(rm.url, "Address") }, row = !w.phone)
                        DsButton("Fetch", { ui.fetchRemote(r, rm.name) }, enabled = !busy && state.doing[r] != "fetch", busy = state.doing[r] == "fetch")
                    }
                }
            }
        }
        val n = remotes?.size ?: 0
        Row(Modifier.fillMaxWidth().padding(top = DsDimens.S1, bottom = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (n > 0) DsButton(when (n) { 1 -> "Fetch and prune"; 2 -> "Fetch both and prune"; else -> "Fetch all and prune" }, { ui.fetchRemote(r, null, prune = true) }, icon = "refresh", enabled = !busy)
            Spacer(Modifier.weight(1f))
            DsButton("Done", onDone)
        }
    }
}

/** Tags (built from the mockup's lists): each tag with its message or age; a tap opens the tag's menu. */
@Composable
internal fun GitTagsDialog(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere, onDone: () -> Unit) {
    var form by remember { mutableStateOf<GitMenuForm?>(null) }
    DsDialog(onDone, "Tags", closeButton = false, phone = w.phone) { GitTagsBody(state, repo, ui, w, onDone) { form = it } }
    GitMenuHost(repo.repo, form, ui) { form = null }
}

/** The Tags list's inside: each tag (a tap opens its menu), then New tag at the head… and Done. */
@Composable
internal fun GitTagsBody(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere, onDone: () -> Unit, onForm: (GitMenuForm) -> Unit) {
    var menu by remember { mutableStateOf<GitTag?>(null) }
    val tags = state.refs[repo.repo]?.tags
    run {
        FormColumn {
            when {
                tags == null -> GitListWait(state.refsError[repo.repo], "the tags") { ui.loadRefs(repo.repo) }
                tags.isEmpty() -> Text("No tags yet. A commit's menu has New tag here.", style = DsType.Desc)
                else -> for (t in tags) Box {
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = if (w.phone) DsDimens.Touch else DsDimens.HCtl).clickable { menu = t }.padding(horizontal = DsDimens.S1),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
                    ) {
                        DsIcon("tag", size = DsDimens.IconRow, tint = DsColors.T3)
                        Text(t.name, style = DsType.Control.copy(fontFamily = DsType.Mono), maxLines = 1)
                        Text(t.message.lineSequence().firstOrNull().orEmpty().ifEmpty { GitWords.age(t.date, w.now, w.zone) }, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text(t.hash.take(7), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T3))
                    }
                    if (menu == t) {
                        val c = state.menuCtx(repo, t.hash, t.hash.take(7), t.message, emptyList(), w.phone, ref = t.name)
                        DsActionMenu(true, { menu = null }, GitMenus.items(GitMenuOn.Tag, c, ui) { f -> onForm(f) }, title = t.name, alignEnd = true, phone = w.phone)
                    }
                }
            }
            val head = repo.head
            val remote = state.refs[repo.repo]?.remotes?.let { rs -> rs.firstOrNull { it.name == "origin" } ?: rs.firstOrNull() }?.name
            Row(Modifier.fillMaxWidth().padding(top = DsDimens.S1, bottom = DsDimens.S2), verticalAlignment = Alignment.CenterVertically) {
                // The web's "New tag at 340f18a…": a tag on the head, greyed with no commits yet.
                DsButton(
                    "New tag at ${head?.short?.ifEmpty { null } ?: "HEAD"}…", { if (head != null) onForm(GitMenuForm.NewTag(head.hash, head.short, remote)) },
                    variant = DsButtonVariant.Ghost, icon = "plus", enabled = head != null && !head.unborn && state.opIn(repo.repo) == null,
                    hint = if (head?.unborn == true) "No commits yet" else null,
                )
                Spacer(Modifier.weight(1f))
                DsButton("Done", onDone)
            }
        }
    }
}

/** A form's inside: 8 from the dialog's sides, its parts 8 apart. */
@Composable
internal fun FormColumn(content: @Composable ColumnScope.() -> Unit) =
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2), content = content)
