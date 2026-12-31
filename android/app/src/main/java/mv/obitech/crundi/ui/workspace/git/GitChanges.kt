package mv.obitech.crundi.ui.workspace.git

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.isMetaPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import mv.obitech.crundi.api.model.GitFile
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.api.model.GitStatus
import mv.obitech.crundi.ui.ds.DsAct
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsComposerField
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DiffFigures
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.paneDragSource

/*
 * G3 Changes and G4 Commit, for one repository; and G1's list when wide with several (each unfolds to its own
 * changes, commit box and sync, the folds kept per project). Rows are keyed, so a quiet refresh rewrites only the
 * rows that differ; the commit text is the store's, kept per repository on this device.
 */

/** One repository's changes with its commit box under them (the phone, a panel, the wide form with one repository). */
@Composable
internal fun GitChanges(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    val r = repo.repo
    val v = state.views[r]
    val info = v?.info
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                info == null && v?.error != null -> DsEmpty("Could not read the changes", icon = "alert-triangle", body = v.error, action = "Try again", onAction = ui::refresh)
                info == null -> GitLoading("Reading the changes")
                info.files.isEmpty() && state.conflicts[r]?.resolved.isNullOrEmpty() -> GitClean(repo, ui, state.collaborator)
                else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = if (w.phone) DsDimens.S3 else DsDimens.S2, vertical = DsDimens.S1)) {
                    gitChangeItems(state, repo, info, ui, w)
                }
            }
        }
        if (info != null) GitCommitBox(state, repo, info, ui, w, Modifier.padding(DsDimens.S2))
    }
}

/** No changes: the files match the last commit (G3), or no commits yet (G17). */
@Composable
private fun GitClean(repo: GitRepo, ui: GitUi, collaborator: Boolean = false) = if (repo.head?.unborn == true)
    DsEmpty("No commits yet", icon = "git-commit", body = GIT_UNBORN_WORDS)
else DsEmpty("No changes", icon = "check", body = gitCleanWords(repo), action = if (collaborator) "Open the history" else "Open the graph", onAction = { ui.setView("graph") })

/** F124's one set of words: before the first commit, and a clean repository. */
internal const val GIT_UNBORN_WORDS = "Make a file, stage it and commit it."
internal fun gitCleanWords(repo: GitRepo) = "Every file here is as it was in ${repo.head?.short?.ifEmpty { null } ?: "the last commit"}."

/** The spinner with what it waits for (the web's gt-loading). */
@Composable
internal fun GitLoading(words: String, fill: Boolean = true) {
    Box(if (fill) Modifier.fillMaxSize() else Modifier.fillMaxWidth().padding(DsDimens.S3), contentAlignment = Alignment.Center) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            mv.obitech.crundi.ui.ds.DsSpinner()
            Text(words, style = DsType.Meta)
        }
    }
}

/** The sections of G3 as list items: Conflicts, Staged, Changes, each with its count and its action for all. */
internal fun LazyListScope.gitChangeItems(state: GitTabState, repo: GitRepo, info: GitStatus, ui: GitUi, w: GitWhere, pad: androidx.compose.ui.unit.Dp = androidx.compose.ui.unit.Dp(0f)) {
    val r = repo.repo
    @Composable fun Padded(content: @Composable () -> Unit) = Box(Modifier.padding(horizontal = pad)) { content() }
    val fk = foldKey(state, r)
    val owner = !state.collaborator
    val conflicts = info.conflicted
    val resolved = state.conflicts[r]?.resolved.orEmpty().filter { f -> conflicts.none { it.file == f } }
    if (conflicts.isNotEmpty() || resolved.isNotEmpty()) {
        item(key = "$r#ch") { Padded { GitSection(fk, "c", "Conflicts", conflicts.size, w, warn = true) } }
        items(conflicts, key = { "$r#c:" + it.file }) { f -> Padded { GitFileRow(state, repo, f, ui, w, sub = gitConflictSub(f, state.conflicts[r]?.sides)) } }
        items(resolved, key = { "$r#rs:$it" }) { f -> Padded { GitResolvedRow(fk, repo, f, ui, w, owner) } }
    }
    val staged = info.staged
    if (staged.isNotEmpty()) {
        item(key = "$r#sh") {
            Padded {
                GitSection(fk, "s", "Staged", staged.size, w) {
                    // STEP 5: the staged part stashed at one press, beside Unstage all (with `git-stash-parts`).
                    if (gitStashPartsOn(state, repo)) GitStashPartButton(state, repo, ui, w, staged = true)
                    DsIconButton("minus", "Unstage all", { ui.unstage(r, staged.map { it.file }) }, row = !w.phone)
                }
            }
        }
        items(staged, key = { "$r#s:" + it.file }) { f -> Padded { GitFileRow(state, repo, f, ui, w) } }
    }
    val changes = info.changes
    if (changes.isNotEmpty()) {
        item(key = "$r#uh") {
            // Discard all and Stage all; with `git-stash-parts` also this part's Stash (STEP 5). Stash with a name is Stashes….
            Padded {
                GitSection(fk, "u", "Changes", changes.size, w) {
                    if (gitStashPartsOn(state, repo)) GitStashPartButton(state, repo, ui, w, staged = false)
                    if (owner) DsIconButton("rotate-ccw", "Discard all…", { ui.discard(r, changes.map(GitWords::changed)) }, row = !w.phone)
                    DsIconButton("plus", "Stage all", { ui.stage(r, changes.map { it.file }) }, row = !w.phone)
                }
            }
        }
        items(changes, key = { "$r#u:" + it.file }) { f -> Padded { GitFileRow(state, repo, f, ui, w) } }
    }
    if (info.more > 0) item(key = "$r#more") {
        Text("and ${info.more} more files, not shown", style = DsType.Meta, modifier = Modifier.padding(horizontal = pad).padding(DsDimens.S2))
    }
    // Under the files, with one repository and on the phone too (F99): a branch open in another worktree, and where.
    val elsewhere = repo.worktrees.filter { !it.current && it.branch != null }
    items(elsewhere, key = { "$r#wt:" + it.dir }) { t -> Padded { GitWorktreeLine(t, w) } }
}

/**
 * "fix/login is open in ../gitproj-fix": the branch in --t1 500, the words, the place in mono (the server's short form when
 * it sends one), as the web's `.gt-wt`. A long branch gives way at 55 % of the row and ends in "…"; "is open in" stays
 * whole; the place keeps the rest and loses its start; the row is never wider than the list (owner, 31 Dec). A plain
 * Layout, no SubcomposeLayout. TalkBack reads it as one row, with the names whole.
 */
@Composable
internal fun GitWorktreeLine(t: mv.obitech.crundi.api.model.GitWorktree, w: GitWhere) {
    Layout(
        content = {
            DsIcon("layers", size = DsDimens.IconRow, tint = DsColors.T3, modifier = Modifier.width(DsGitDimens.LetterW))
            Text(t.branch.orEmpty(), style = DsType.Meta, color = DsColors.T1, fontWeight = FontWeight.Medium, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
            Text("is open in", style = DsType.Meta, color = DsColors.T2, maxLines = 1, softWrap = false)
            Text(t.place, style = DsType.Meta, color = DsColors.T3, fontFamily = DsType.Mono, maxLines = 1, softWrap = false, overflow = TextOverflow.StartEllipsis)
        },
        modifier = Modifier.fillMaxWidth().heightIn(min = if (w.phone) DsGitDimens.FileHPhone else DsGitDimens.FileH)
            .padding(start = if (w.phone) DsDimens.S05 else DsDimens.S2).semantics(mergeDescendants = true) {},
    ) { parts, c ->
        val gap = DsDimens.S2.roundToPx()
        val loose = c.copy(minWidth = 0, minHeight = 0)
        val icon = parts[0].measure(loose)
        val words = parts[2].measure(loose)
        // What the branch and the place share; the branch first, up to 55 % of the row.
        val room = (c.maxWidth - icon.width - words.width - 3 * gap).coerceAtLeast(0)
        val branch = parts[1].measure(loose.copy(maxWidth = minOf((c.maxWidth * 0.55f).toInt(), room)))
        val place = parts[3].measure(loose.copy(maxWidth = (room - branch.width).coerceAtLeast(0)))
        val all = listOf(icon, branch, words, place)
        val h = maxOf(c.minHeight, all.maxOf { it.height })
        layout(c.maxWidth, h) {
            var x = 0
            for (p in all) { p.placeRelative(x, (h - p.height) / 2); x += p.width + gap }
        }
    }
}

/** The sections' folds ("project/repo#s"), kept while the app lives. */
private val folds = mutableStateOf(setOf<String>())

private fun foldKey(state: GitTabState, repo: String) = "${state.project}/$repo"

@Composable
private fun GitSection(fk: String, id: String, title: String, count: Int, w: GitWhere, warn: Boolean = false, end: (@Composable androidx.compose.foundation.layout.RowScope.() -> Unit)? = null) {
    val key = "$fk#$id"
    val folded = key in folds.value
    DsSectionHead(
        title, count = count.toString(), folded = folded, onToggle = { folds.value = if (folded) folds.value - key else folds.value + key }, warn = warn,
        // More room above a heading than under it, so it belongs to the group below (F100: the mockup's 38 and 30).
        modifier = Modifier.padding(top = if (w.phone) DsDimens.S4 else DsDimens.S3), end = end,
    )
}

/** Whether a section's rows show (folded sections keep their head). */
private fun shown(fk: String, f: GitFile): Boolean {
    val id = when { f.status == "conflicted" -> "c"; f.staged -> "s"; else -> "u" }
    return "$fk#$id" !in folds.value
}

/** The phone's hairline under a row (the mockup's). */
internal fun androidx.compose.ui.graphics.drawscope.DrawScope.phoneRule() {
    val h = DsDimens.Hairline.toPx()
    drawLine(DsColors.Line, androidx.compose.ui.geometry.Offset(0f, size.height - h / 2), androidx.compose.ui.geometry.Offset(size.width, size.height - h / 2), h)
}

/** A row chosen in a list whose detail shows beside it: the accent bar at its start (the web's is-sel). */
internal fun Modifier.gitChosenEdge() = drawBehind {
    val w = DsGitDimens.ChosenEdgeW.toPx()
    val inset = DsGitDimens.ChosenEdgeInset.toPx()
    drawRoundRect(
        DsGitDimens.ChosenEdge, topLeft = androidx.compose.ui.geometry.Offset(0f, inset),
        size = androidx.compose.ui.geometry.Size(w, (size.height - 2 * inset).coerceAtLeast(0f)), cornerRadius = androidx.compose.ui.geometry.CornerRadius(w / 2),
    )
}

/** A conflicted row's second line: its folder first, then what happened ("src, both changed it"), as the web's (F220). */
internal fun gitConflictSub(f: GitFile, sides: mv.obitech.crundi.api.model.GitConflictSides?) =
    listOfNotNull(f.file.substringBeforeLast('/', "").ifEmpty { null }, GitWords.conflict(f.conflict, sides)).joinToString(", ")

/** A status letter's colour: added and new in --ok, deleted in --bad, a conflict in --warn, the rest --t2. */
internal fun letterColor(l: String): Color = when (l) { "A", "U" -> DsColors.Ok; "D" -> DsColors.Bad; "!" -> DsColors.Warn; else -> DsColors.T2 }

/**
 * A changed file (G3): its letter (with its meaning for a screen reader), the name before its folder, the old name of
 * a rename, +/−, and Stage or Unstage and Discard. A tap opens its diff (or the conflict); a hold or "…" its menu; in
 * a workbench panel a hold and drag gives its absolute path to a chat, a terminal or a notes page. Wide with a mouse,
 * "…", Discard and Stage are quiet until the row is hovered or focused, and then take the place of +/− (the web's);
 * with touch they stay.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun GitFileRow(state: GitTabState, repo: GitRepo, f: GitFile, ui: GitUi, w: GitWhere, sub: String? = null) {
    if (!shown(foldKey(state, repo.repo), f)) return
    var menu by remember { mutableStateOf(false) }
    val r = repo.repo
    val letter = statusLetter(f)
    val conflicted = f.status == "conflicted"
    val owner = !state.collaborator
    val open = {
        if (conflicted) { if (owner) ui.openConflict(r, f.file) }
        else ui.openDiff(r, f.file, if (f.staged) "index" else "work", f.from)
    }
    val d = state.diff
    val on = w.wide && d != null && d.repo == r && d.file == f.file && (d.of == "index") == f.staged
    val abs = if (repo.dir.isNotEmpty()) absPath(repo.dir, f.file) else f.file
    val inPane = LocalPane.current != null
    val name = f.file.substringAfterLast('/')
    val dir = f.file.substringBeforeLast('/', "")
    val quiet = w.wide && LocalGitMouse.current
    val hover = remember { MutableInteractionSource() }
    val hovered by hover.collectIsHoveredAsState()
    var focusIn by remember { mutableStateOf(false) }
    val acts = !quiet || hovered || focusIn || menu
    Box {
        Row(
            Modifier.fillMaxWidth()
                .heightIn(min = if (w.phone) DsGitDimens.FileHPhone else DsGitDimens.FileH)
                .then(if (w.phone) Modifier.drawBehind { phoneRule() } else Modifier)
                .background(if (on || (quiet && acts)) DsColors.Bg2 else Color.Transparent, DsDimens.ShapeCtl)
                .then(if (on) Modifier.gitChosenEdge() else Modifier)
                .hoverable(hover)
                .onFocusChanged { focusIn = it.hasFocus }
                .paneDragSource("file", abs, name, onHold = { menu = true })
                .combinedClickable(onClick = open, onLongClick = if (inPane) null else ({ menu = true }))
                // On the phone the letter stands under the section's chevron (F100).
                .padding(start = if (w.phone) DsDimens.S05 else DsDimens.S2, end = if (w.phone) DsDimens.S05 else DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Text(
                letter, style = DsGitDimens.Letter.copy(color = letterColor(letter)), textAlign = TextAlign.Center,
                modifier = Modifier.width(DsGitDimens.LetterW).semantics { contentDescription = GitWords.letter(letter) },
            )
            val second = sub ?: listOfNotNull(f.from?.let { "was ${it.substringAfterLast('/')}" }, dir.ifEmpty { null }).joinToString(", ")
            if (w.phone) Column(Modifier.weight(1f).padding(vertical = DsDimens.S1)) {
                Text(name, style = DsType.Body, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (second.isNotEmpty()) Text(second, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.StartEllipsis)
            } else Text(
                buildAnnotatedString {
                    append(name)
                    if (second.isNotEmpty()) withStyle(SpanStyle(color = DsColors.T3, fontSize = DsType.Meta.fontSize)) { append("  $second") }
                },
                style = DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            if (!conflicted && !(quiet && acts)) DiffFigures(f.add ?: 0, f.del ?: 0)
            if (!conflicted && acts) {
                if (f.staged) DsIconButton("minus", "Unstage", { ui.unstage(r, listOf(f.file)) }, row = !w.phone)
                else {
                    if (owner) DsIconButton("rotate-ccw", "Discard…", { ui.discard(r, listOf(GitWords.changed(f))) }, row = !w.phone)
                    DsIconButton("plus", "Stage", { ui.stage(r, listOf(f.file)) }, row = !w.phone)
                }
            }
            // "…" on every form, the phone's too (F218, as the web's at 390): a hold is not the only way to the menu.
            if (acts) DsIconButton("more", "More", { menu = true }, row = !w.phone, open = menu)
        }
        DsActionMenu(menu, { menu = false }, gitFileMenu(state, repo, f, ui, abs), title = name, alignEnd = true, phone = w.phone)
    }
}

/** A changed file's menu (G3, the mockup's): Open the diff; Stage or Unstage, Discard; History, Blame; Open the file, Show in Files, Copy the path. */
internal fun gitFileMenu(state: GitTabState, repo: GitRepo, f: GitFile, ui: GitUi, abs: String): List<DsAct> {
    val r = repo.repo
    val owner = !state.collaborator
    val conflicted = f.status == "conflicted"
    val deleted = f.status == "deleted"
    val fresh = f.status == "untracked"
    val dir = abs.substringBeforeLast('/', abs.substringBeforeLast('\\', ""))
    // F107's order: open / stage / history and blame / copy / Discard… last, after a rule. A collaborator has no File
    // history or Blame (ruling 1), and no Discard.
    return dsActs(
        listOfNotNull(
            if (conflicted) (if (owner) DsActItem("Choose what to keep", "git-merge") { ui.openConflict(r, f.file) } else null)
            else DsActItem("Open the diff", "git-compare") { ui.openDiff(r, f.file, if (f.staged) "index" else "work", f.from) },
            if (deleted) null else DsActItem("Open the file", "file") { ui.openFile(abs) },
            DsActItem("Show in Files", "folder") { ui.showInFiles(dir) },
        ),
        if (conflicted) emptyList() else listOf(
            if (f.staged) DsActItem("Unstage", "minus") { ui.unstage(r, listOf(f.file)) } else DsActItem("Stage", "plus") { ui.stage(r, listOf(f.file)) },
        ),
        if (!owner) emptyList() else listOf(
            DsActItem("File history", "history", why = if (!state.graphs) GIT_NOT_SUPPORTED else if (fresh) NO_HISTORY_YET else null) { ui.openFileHistory(r, f.file) },
            DsActItem("Blame", "user", why = if (!state.graphs) GIT_NOT_SUPPORTED else if (fresh) NO_HISTORY_YET else if (deleted) "The file is deleted" else null) { ui.openFileHistory(r, f.file, blame = true) },
        ),
        listOf(DsActItem("Copy the path", "copy") { ui.copy(abs, "Path") }),
        // STEP 5: the file stashed from the section it stands in, before Discard….
        listOfNotNull(
            if (conflicted || f.submodule && !f.staged) null else gitStashFileItem(state, repo, f.file, f.staged, ui),
            if (owner && !f.staged && !conflicted) DsActItem("Discard…", "rotate-ccw", danger = true) { ui.discard(r, listOf(GitWords.changed(f))) } else null,
        ),
    )
}

/**
 * "Stash this file" of a file's menu and of its open diff (STEP 5): only [file], of the part it stands in ([staged] or
 * not). Null without `git-stash-parts`; off with why as the plain Stash. A new file goes with the changes not staged,
 * as the Changes section shows it (the server's "unstaged" takes the untracked files with it).
 */
internal fun gitStashFileItem(state: GitTabState, repo: GitRepo, file: String, staged: Boolean, ui: GitUi): DsActItem? {
    if (!gitStashPartsOn(state, repo)) return null
    val why = gitStashWhy(state, repo)
    return DsActItem("Stash this file", "archive", why = why) { ui.stashPart(repo.repo, staged, listOf(file)) }
}

/** A section's Stash (STEP 5): that part at one press, no question. Off: greyed in its place, and a press says why (rule 4.3). */
@Composable
private fun GitStashPartButton(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere, staged: Boolean) {
    val why = gitStashWhy(state, repo)
    Box {
        DsIconButton("archive", if (staged) "Stash the staged files" else "Stash these changes", { ui.stashPart(repo.repo, staged) }, row = !w.phone, enabled = why == null)
        if (why != null) Box(Modifier.matchParentSize().clickable(onClickLabel = why) { ui.say(why) })
    }
}

/** Why File history and Blame are off for a file git does not track yet (the web's words). */
internal const val NO_HISTORY_YET = "Git has no history for a new file yet"

/** A file whose conflict is resolved: it can be put back (G11). */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun GitResolvedRow(fk: String, repo: GitRepo, file: String, ui: GitUi, w: GitWhere, owner: Boolean) {
    if ("$fk#c" in folds.value) return
    var menu by remember { mutableStateOf(false) }
    Box {
        Row(
            Modifier.fillMaxWidth().heightIn(min = if (w.phone) DsGitDimens.FileHPhone else DsGitDimens.FileH)
                .combinedClickable(onClick = { if (owner) menu = true }, onLongClick = { if (owner) menu = true }).padding(horizontal = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsIcon("check", size = DsDimens.IconRow, tint = DsColors.Ok, modifier = Modifier.width(DsGitDimens.LetterW))
            // Two lines on the phone, one wide, as the other rows.
            if (w.phone) Column(Modifier.weight(1f)) {
                Text(file.substringAfterLast('/'), style = DsType.Body.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("resolved", style = DsType.Meta)
            } else Text(
                buildAnnotatedString {
                    append(file.substringAfterLast('/'))
                    withStyle(SpanStyle(color = DsColors.T3, fontSize = DsType.Meta.fontSize)) { append("  resolved") }
                },
                style = DsType.Control.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
        }
        DsActionMenu(menu, { menu = false }, listOf(DsActItem("Put the conflict back", "undo") { ui.unresolve(repo.repo, file) }), title = file.substringAfterLast('/'), alignEnd = true, phone = w.phone)
    }
}

/**
 * G4: the message (it grows), Amend the last commit, and Commit with the staged count (Amend when amending), Ctrl or
 * ⌘ Enter. With nothing staged Commit is off and says why. While something is under way the text is what Continue
 * commits. A collaborator has no Amend.
 */
@Composable
internal fun GitCommitBox(state: GitTabState, repo: GitRepo, info: GitStatus, ui: GitUi, w: GitWhere, modifier: Modifier = Modifier) {
    val r = repo.repo
    val text = state.draft(r)
    val staged = info.staged.size
    val amending = r in state.amending && !state.collaborator
    val under = repo.doing != null
    val busy = state.doing[r] == "commit" || state.doing[r] == "amend"
    val off = state.opIn(r) != null || (state.doing[r] != null && !busy)
    val can = !off && !busy && !under && (if (amending) true else staged > 0 && text.isNotBlank())
    val go = { if (can) { if (amending) ui.amend(r) else ui.commit(r) } }
    DsComposerField(
        text, { ui.setDraft(r, it) },
        modifier.fillMaxWidth().onPreviewKeyEvent { e ->
            if (e.type == KeyEventType.KeyDown && e.key == Key.Enter && (e.isCtrlPressed || e.isMetaPressed)) { go(); true } else false
        },
        // During a merge the box starts with git's own message (README contract 7); the placeholder is the web's.
        placeholder = "Commit message",
        minText = DsDimens.HField,
    ) {
        when {
            under -> Text(if (state.collaborator) "Ask the owner to finish it" else repo.doing?.kind.let { k -> if (k == null || k == "merge") "Continue commits this" else "Continue goes on with the $k" }, style = DsType.Meta, modifier = Modifier.weight(1f).padding(start = DsDimens.S1))
            else -> {
                if (!state.collaborator && state.graphs && repo.head?.unborn != true) DsCheckbox(amending, { ui.setAmend(r, it) }, label = "Amend the last commit", compact = true)
                Spacer(Modifier.weight(1f))
                if (staged == 0 && !amending) Text("Nothing is staged", style = DsType.Meta, modifier = Modifier.padding(end = DsDimens.S2))
                DsButton(
                    if (busy) (if (amending) "Amending…" else "Committing…") else if (amending) "Amend" else if (staged > 0) "Commit  $staged" else "Commit",
                    go, variant = DsButtonVariant.Primary, small = !w.phone, busy = busy, enabled = can,
                    hint = if (staged == 0 && !amending) "Nothing is staged" else null,
                )
            }
        }
    }
}

/** G1 when wide with several repositories: one row each, folding open to its own changes and commit box, parted by hairlines. */
@Composable
internal fun GitRepoList(state: GitTabState, ui: GitUi, w: GitWhere) {
    val pad = DsDimens.S2
    LazyColumn(Modifier.fillMaxSize()) {
        for (x in state.repos) {
            val open = x.repo in state.open || x.repo == state.repo?.repo
            item(key = "repo:" + x.repo) { GitRepoRow(state, x, open, ui) }
            if (open) {
                val v = state.views[x.repo]
                val info = v?.info
                when {
                    info == null && v?.error != null -> item(key = "err:" + x.repo) { Text(v.error, style = DsType.Desc.copy(color = DsColors.Bad), modifier = Modifier.padding(horizontal = pad).padding(DsDimens.S2)) }
                    info == null -> item(key = "load:" + x.repo) { DsLoading(Modifier.height(DsDimens.HRow), fill = false) }
                    else -> {
                        if (info.files.isEmpty()) item(key = "clean:" + x.repo) { Text("No changes", style = DsType.Meta, modifier = Modifier.padding(horizontal = pad + DsDimens.S3, vertical = DsDimens.S2)) }
                        gitChangeItems(state, x, info, ui, w, pad)
                        item(key = "box:" + x.repo) { GitCommitBox(state, x, info, ui, w, Modifier.padding(horizontal = pad + DsDimens.S1).padding(top = DsDimens.S1, bottom = DsDimens.S3)) }
                    }
                }
            }
            item(key = "rule:" + x.repo) { Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line)) }
        }
        if (state.truncated) item(key = "truncated") { Text("Only the first 50 are shown", style = DsType.Meta, modifier = Modifier.padding(DsDimens.S3)) }
    }
}

/**
 * A repository's row (the mockup's gt-rh): its name, "submodule" right after it, its path; at the end the changed
 * count, ↓ and ↑ each an icon with its number, then the branch (or the commit icon and short hash with none). One
 * that cannot be read says why in its row; one with something under way has the warning. The chosen one is --bg2
 * with the accent bar.
 */
@Composable
internal fun GitRepoRow(state: GitTabState, x: GitRepo, open: Boolean, ui: GitUi) {
    val on = x.repo == state.repo?.repo
    Row(
        Modifier.fillMaxWidth().height(DsGitDimens.RepoRowH).background(if (on) DsColors.Bg2 else Color.Transparent)
            .then(if (on) Modifier.gitChosenEdge() else Modifier)
            .clickable { if (on) ui.fold(x.repo, !open) else { ui.select(x.repo); ui.fold(x.repo, true) } }
            .padding(start = DsDimens.S3, end = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon(if (open) "chevron-down" else "chevron-right", size = DsDimens.PillChevron, tint = DsColors.T3)
        Text(x.name.ifEmpty { "Root" }, style = DsType.Control.copy(fontWeight = FontWeight.Medium), maxLines = 1, softWrap = false)
        if (x.isSubmodule) DsTag("submodule")
        Text(
            if (x.repo.isNotEmpty() && x.repo != x.name) x.repo else "", style = DsType.Meta.copy(color = DsColors.T3, fontFamily = DsType.Mono),
            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
        )
        if (x.error != null) {
            DsIcon("alert-triangle", size = DsDimens.IconRow, tint = DsColors.Bad)
            Text(x.error, style = DsType.Meta.copy(color = DsColors.Bad), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1.5f, fill = false))
            return@Row
        }
        if (x.doing != null) DsIcon("alert-triangle", size = DsDimens.IconRow, tint = DsColors.Warn, contentDescription = x.doing.label)
        GitRepoFigures(x)
        if (x.head != null) Row(Modifier.widthIn(max = DsGitDimens.RepoBranchMax), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            val named = !x.head.detached && x.head.branch != null
            DsIcon(if (named) "git-branch" else "git-commit", size = DsDimens.IconRow, tint = DsColors.T3)
            Text(
                if (named) x.head.branch!! else x.head.short.ifEmpty { x.head.hash.take(7) },
                style = if (named) DsType.Meta.copy(color = DsColors.T2) else DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2),
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** A repository's figures: the changed count in --t1, then ↓ and ↑ each as its icon and number (none when 0). [countLast]: the picker's order. */
@Composable
internal fun GitRepoFigures(x: GitRepo, countLast: Boolean = false) {
    val fig = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2)
    @Composable fun count() { if (x.counts.files > 0) Text(x.counts.files.toString(), style = fig.copy(color = DsColors.T1), maxLines = 1, softWrap = false) }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        if (!countLast) count()
        for ((icon, n) in listOf("arrow-down" to x.behind, "arrow-up" to x.ahead)) if (n > 0) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
            DsIcon(icon, size = DsGitDimens.RefIcon, tint = DsColors.T3, contentDescription = if (icon == "arrow-down") "$n behind" else "$n ahead")
            Text(n.toString(), style = fig, maxLines = 1, softWrap = false)
        }
        if (countLast) count()
    }
}
