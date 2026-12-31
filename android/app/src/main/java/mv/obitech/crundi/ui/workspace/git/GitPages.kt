package mv.obitech.crundi.ui.workspace.git

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import mv.obitech.crundi.api.model.GitChangedFile
import mv.obitech.crundi.api.model.GitCommitInfo
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.ds.DiffAction
import mv.obitech.crundi.ui.ds.DiffFigures
import mv.obitech.crundi.ui.ds.DiffNavArrows
import mv.obitech.crundi.ui.ds.DiffPick
import mv.obitech.crundi.ui.ds.DsAct
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDiff
import mv.obitech.crundi.ui.ds.DsDiffBar
import mv.obitech.crundi.ui.ds.DsDiffModel
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsNote
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.rememberDiffNav
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * What opens over the tab (G5 diffs, G7 a commit's or a stash's details, G11 a conflicted file). On the phone and in
 * a panel each fills the tab with its own bar and Back; wide, it stands beside the list or the graph, and a commit's
 * file opens its diff under the commit's details. It never leaves the workbench panel it is in.
 */

/** The innermost page, in the box it has ([width] wide). */
@Composable
internal fun GitPageView(state: GitTabState, page: GitPage, ui: GitUi, w: GitWhere, width: Dp, geometry: GitGraphGeometry) {
    when (page) {
        is GitDiffPage -> {
            val under = state.pages.getOrNull(state.pages.size - 2) as? GitCommitPage
            if (w.wide && under != null) GitCommitDetails(state, under, ui, w, width, withDiff = true)
            else GitDiffScreen(state, ui, w, width)
        }
        is GitCommitPage -> GitCommitDetails(state, page, ui, w, width, withDiff = false)
        is GitConflictPage -> GitConflictScreen(state, ui, w, width)
        is GitComparePage -> GitCompareScreen(state, ui, w, width, geometry)
        is GitFilePage -> GitFileScreen(state, page, ui, w, width, geometry)
    }
}

/** A page's bar on the phone and in a panel: Back, the title (and its folder or count under it), then its tools. */
@Composable
internal fun GitPageBar(title: String, onBack: () -> Unit, sub: String? = null, mono: Boolean = false, tools: @Composable RowScope.() -> Unit = {}) {
    Column {
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsGitDimens.HeadH).padding(start = DsDimens.S1, end = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            DsIconButton("arrow-left", "Back", onBack)
            Column(Modifier.weight(1f).semantics(mergeDescendants = true) { heading() }) {
                val base = DsType.Control.copy(fontWeight = FontWeight.SemiBold)
                Text(title, style = if (mono) base.merge(DsType.Figures).copy(fontFamily = DsType.Mono) else base, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!sub.isNullOrEmpty()) Text(sub, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.StartEllipsis)
            }
            tools()
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    }
}

// ─── G5: a file's diff ───

/**
 * The open diff. Work: lines and changes can be staged or discarded (the owner's); staged: unstaged; a commit's or a
 * stash's: read only. Its box decides its form: under 641 one column of numbers and wrapped lines, from 641 the
 * Unified / Side by side switch (side by side from 900 until the person chooses).
 */
@Composable
internal fun GitDiffScreen(state: GitTabState, ui: GitUi, w: GitWhere, width: Dp, modifier: Modifier = Modifier, under: Boolean = false) {
    val d = state.diff ?: return
    val owner = !state.collaborator
    val work = d.of == "work"
    val index = d.of == "index"
    val data = d.data
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val wv = width.value
    val split = DsDiffModel.split(wv, state.splitChosen)
    val compact = DsDiffModel.compact(wv)
    val rows = remember(data, split) { data?.let { DsDiffModel.rows(it, split) }.orEmpty() }
    val nav = data?.let { rememberDiffNav(it, rows, list) }
    val canLines = state.graphs && owner
    val actions = when {
        work && canLines -> listOf(DiffAction.Discard, DiffAction.Stage)
        work && !state.graphs && d.patch != null -> listOf(DiffAction.Stage)
        index && canLines -> listOf(DiffAction.Unstage)
        else -> emptyList()
    }
    val busy = state.doing[d.repo] != null
    val repo = state.repos.firstOrNull { it.repo == d.repo }
    val abs = if (repo != null && repo.dir.isNotEmpty()) absPath(repo.dir, d.file) else d.file
    val changed = state.views[d.repo]?.info?.files?.firstOrNull { it.file == d.file && it.staged == index }
    val discard = { ui.discard(d.repo, listOf(changed?.let(GitWords::changed) ?: GitChangedFile(d.file, d.from))) }
    var menu by remember { mutableStateOf(false) }
    val menuItems = dsActs(
        if (w.wide || !DsDiffModel.canSplit(wv)) emptyList() else listOf(
            DsActItem("Side by side", ticked = split) { ui.setSplit(true) },
            DsActItem("Unified", ticked = !split) { ui.setSplit(false) },
        ),
        if (w.wide) emptyList() else listOf(DsActItem(if (state.wholeFile) "Show the changed parts" else "Show the whole file", "file-text") { ui.setWholeFile(!state.wholeFile) }),
        listOfNotNull(
            if (data?.status == "deleted") null else DsActItem("Open the file", "file") { ui.openFile(abs) },
            DsActItem("Show in Files", "folder") { ui.showInFiles(abs.substringBeforeLast('/', abs.substringBeforeLast('\\', ""))) },
        ),
        // The file's own acts, as its row's menu (F105): Stage or Unstage, File history and Blame, Copy the path, Discard… last.
        listOfNotNull(
            if (work) DsActItem("Stage file", "plus", why = if (busy) BUSY_WHY else null) { ui.stage(d.repo, listOf(d.file)) } else null,
            if (index) DsActItem("Unstage file", "minus", why = if (busy) BUSY_WHY else null) { ui.unstage(d.repo, listOf(d.file)) } else null,
        ),
        if (!owner || !(work || index)) emptyList() else listOf(
            DsActItem("File history", "history", why = if (!state.graphs) GIT_NOT_SUPPORTED else if (changed?.status == "untracked") NO_HISTORY_YET else null) { ui.openFileHistory(d.repo, d.file) },
            DsActItem("Blame", "user", why = if (!state.graphs) GIT_NOT_SUPPORTED else if (changed?.status == "untracked") NO_HISTORY_YET else if (data?.status == "deleted") "The file is deleted" else null) { ui.openFileHistory(d.repo, d.file, blame = true) },
        ),
        listOf(DsActItem("Copy the path", "copy") { ui.copy(abs, "Path") }),
        // STEP 5: this file stashed from the part it is open in, before Discard….
        listOfNotNull(
            if (repo != null && (work || index) && changed?.status != "conflicted" && !(work && (data?.submodule == true || changed?.submodule == true))) gitStashFileItem(state, repo, d.file, index, ui) else null,
            if (work && owner) DsActItem("Discard…", "rotate-ccw", danger = true, why = if (busy) BUSY_WHY else null, onClick = discard) else null,
        ),
    )
    Column(modifier.fillMaxSize().background(DsGitDimens.DiffBg)) {
        if (w.wide) {
            if (data != null) DsDiffBar(
                data, nav, canSplit = DsDiffModel.canSplit(wv), split = split, onSplit = ui::setSplit,
                whole = state.wholeFile, onWhole = ui::setWholeFile, scope = scope,
            ) {
                // The whole file: Stage file with its border, then Discard… (the --bad ghost), the web's order (F219).
                if (work) DsButton("Stage file", { ui.stage(d.repo, listOf(d.file)) }, small = true, icon = "plus", enabled = !busy)
                if (work && owner) DsButton("Discard…", discard, small = true, icon = "rotate-ccw", variant = DsButtonVariant.GhostDanger, enabled = !busy)
                if (index) DsButton("Unstage file", { ui.unstage(d.repo, listOf(d.file)) }, small = true, icon = "minus", enabled = !busy)
                Box {
                    DsIconButton("more", "More", { menu = true }, row = true, open = menu)
                    DsActionMenu(menu, { menu = false }, menuItems, title = d.file.substringAfterLast('/'), alignEnd = true, phone = false)
                }
                if (!under) DsIconButton("x", "Close", ui::closeDiff, row = true)
            }
        } else {
            GitPageBar(d.file.substringAfterLast('/'), { ui.back() }, sub = d.file.substringBeforeLast('/', "").ifEmpty { null }) {
                if (nav != null && nav.count > 0) DiffNavArrows(nav, scope, row = false)
                Box {
                    DsIconButton("more", "More", { menu = true }, open = menu)
                    DsActionMenu(menu, { menu = false }, menuItems, title = d.file.substringAfterLast('/'), alignEnd = true, phone = w.phone)
                }
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                data == null && d.error != null -> DsEmpty("Could not read the diff", icon = "alert-triangle", body = d.error, action = "Try again", onAction = ui::reloadDiff)
                data == null -> DsLoading()
                else -> DsDiff(
                    data, Modifier.fillMaxSize(), split = split, rows = rows, state = list,
                    selection = d.selection, onSelection = if (canLines && actions.isNotEmpty()) ui::chooseLines else null,
                    actions = actions,
                    onHunk = { a, h -> if (a == DiffAction.Discard && !owner) Unit else ui.lines(a.to, listOf(DiffPick(h.id))) },
                    onLines = { a, sel -> ui.lines(a.to, sel.picks()) },
                    busy = busy, onShowAll = ui::showAll, changed = d.changed, onReload = ui::reloadDiff, compact = compact,
                )
            }
        }
        // The phone's and a panel's foot: the whole file at once.
        if (!w.wide && data != null && d.selection.isEmpty && (work || index)) Row(
            Modifier.fillMaxWidth().padding(DsDimens.S3), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            if (work && owner) DsButton("Discard…", discard, Modifier.weight(1f), icon = "rotate-ccw", variant = DsButtonVariant.GhostDanger, enabled = !busy)
            if (work) DsButton("Stage file", { ui.stage(d.repo, listOf(d.file)) }, Modifier.weight(1f), icon = "plus", enabled = !busy)
            if (index) DsButton("Unstage file", { ui.unstage(d.repo, listOf(d.file)) }, Modifier.weight(1f), icon = "minus", enabled = !busy)
        }
    }
}

// ─── G7: a commit's details ───

/**
 * A commit (or a stash): subject, message, marks, author and time, the hash to copy, its parents (each opens over
 * it), and its files, each opening its diff. A merge chooses the parent its files are compared with. Wide, the
 * open file's diff stands under the details ([withDiff]).
 */
@Composable
internal fun GitCommitDetails(state: GitTabState, page: GitCommitPage, ui: GitUi, w: GitWhere, width: Dp, withDiff: Boolean) {
    val r = page.repo
    val repo = state.repos.firstOrNull { it.repo == r } ?: return
    val cv = state.commit(r, page.hash)
    val info = cv?.info
    val parent = cv?.parent ?: 0
    var menu by remember { mutableStateOf(false) }
    var form by remember { mutableStateOf<GitMenuForm?>(null) }
    val ctx = state.menuCtx(repo, page.hash, info?.short ?: page.hash.take(7), info?.subject.orEmpty(), info?.parents.orEmpty(), w.phone, body = info?.body.orEmpty())
    val items: List<DsAct> = if (page.stash) stashItems(r, page.hash, ui) { form = it } else if (state.collaborator) dsActs(
        listOf(DsActItem("Copy hash", "copy") { ui.copy(page.hash, "Hash") }),
    ) else GitMenus.items(GitMenuOn.Commit, ctx, ui) { form = it }
    val title = if (page.stash) "Stash" else info?.short ?: page.hash.take(7)
    val of = { f: GitChangedFile ->
        val p = info?.parents.orEmpty()
        when {
            page.stash -> "stash:${page.hash}"
            p.size > 1 && parent > 0 -> "commit:${page.hash}:${p[parent]}"
            else -> "commit:${page.hash}"
        }
    }
    val openFile = state.diff?.takeIf { withDiff }?.file
    Column(Modifier.fillMaxSize()) {
        if (!w.wide) GitPageBar(title, { ui.back() }, mono = !page.stash) {
            DsIconButton("copy", "Copy hash", { ui.copy(page.hash, "Hash") })
            Box {
                DsIconButton("more", "More", { menu = true }, open = menu)
                DsActionMenu(menu, { menu = false }, items, title = info?.subject ?: title, alignEnd = true, phone = w.phone)
            }
        }
        when {
            info == null && cv?.error != null -> DsEmpty("Could not read the commit", icon = "alert-triangle", body = cv.error, action = "Try again", onAction = { ui.openCommit(r, page.hash, page.stash) })
            info == null -> DsLoading()
            else -> BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
                val h = maxHeight
                Column(Modifier.fillMaxSize()) {
                    LazyColumn(
                        if (withDiff) Modifier.fillMaxWidth().heightIn(max = h * .45f) else Modifier.weight(1f).fillMaxWidth(),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = DsDimens.S2),
                    ) {
                        item(key = "head") {
                            GitCommitHead(info, page, ui, w, items, menu, { menu = it }, r, cv.patch != null || !state.graphs)
                        }
                        if (page.stash && !state.collaborator) item(key = "stash") { GitStashActions(r, page.hash, ui, w) }
                        commitFiles(info, cv.shown, parent, { ui.commitAgainst(r, page.hash, it) }, openFile, w) { f -> ui.openDiff(r, f.file, of(f), f.from) }
                    }
                    if (withDiff) {
                        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
                        GitDiffScreen(state, ui, w, width, Modifier.weight(1f), under = true)
                    }
                }
            }
        }
    }
    GitMenuHost(r, form, ui) { form = null }
}

/** The subject, the message, the marks, who and when, the hash and the parents. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GitCommitHead(
    info: GitCommitInfo, page: GitCommitPage, ui: GitUi, w: GitWhere, items: List<DsAct>, menu: Boolean, setMenu: (Boolean) -> Unit,
    r: String, older: Boolean,
) {
    val pad = if (w.phone) DsDimens.S3 else DsDimens.S4
    Column(Modifier.fillMaxWidth().padding(horizontal = pad, vertical = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Row(verticalAlignment = Alignment.Top) {
            Text(
                info.subject.ifEmpty { "(no message)" }, style = DsType.DialogTitle,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            if (w.wide) {
                Box {
                    DsIconButton("more", "More", { setMenu(true) }, row = true, open = menu)
                    DsActionMenu(menu, { setMenu(false) }, items, title = info.subject, alignEnd = true, phone = false)
                }
                DsIconButton("x", "Close", ui::closePages, row = true)
            }
        }
        if (info.body.isNotBlank()) Text(info.body.trim(), style = DsType.Desc.copy(fontSize = DsType.Control.fontSize, lineHeight = DsType.Body.lineHeight))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S1), itemVerticalAlignment = Alignment.CenterVertically) {
            GitMarks(info.refs)
            if (info.author.isNotEmpty()) Text(info.author, style = DsType.Meta.copy(color = DsColors.T2, fontWeight = FontWeight.Medium))
            Text(GitWords.ago(info.date, w.now, w.zone), style = DsType.Meta)
            if (w.wide) Row(
                Modifier.clickable { ui.copy(info.hash, "Hash") }.semantics(mergeDescendants = true) { contentDescription = "Copy hash ${info.short}" },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05),
            ) {
                Text(info.short, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2))
                DsIcon("copy", size = DsDimens.IconRow, tint = DsColors.T3)
            }
        }
        if (info.committer.isNotEmpty() && info.committer != info.author) {
            Text("Committed by ${info.committer}" + (info.committedAt.takeIf { it.isNotEmpty() }?.let { ", " + GitWords.ago(it, w.now, w.zone) } ?: ""), style = DsType.Meta)
        }
        if (info.parents.isNotEmpty() && !page.stash) Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            for (p in info.parents) Row(
                Modifier.clickable { ui.openCommit(r, p, over = true) }.semantics(mergeDescendants = true) { contentDescription = "Parent ${p.take(7)}" },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05),
            ) {
                DsIcon("arrow-down", size = DsDimens.IconRow, tint = DsColors.T3)
                Text(p.take(7), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2))
            }
        }
        if (older) DsNote("This server shows the commit's whole patch: update it for each file's own diff.")
    }
}

/** A commit's files, with the parent switch of a merge; [onOpen] opens one's diff. */
private fun LazyListScope.commitFiles(
    info: GitCommitInfo, side: GitCommitSide?, parent: Int, setParent: (Int) -> Unit, openFile: String?, w: GitWhere, onOpen: (GitChangedFile) -> Unit,
) {
    val pad = if (w.phone) DsDimens.S3 else DsDimens.S4  // the subject's inset over them
    // The design system's parent switch: "Against 1f50fd6" on each item, no label before it (F114).
    if (info.parents.size > 1) item(key = "parents") {
        DsSegmented(info.parents.map { "Against ${it.take(7)}" }, parent, setParent, Modifier.padding(horizontal = pad, vertical = DsDimens.S1))
    }
    // The files are the chosen parent's own (GitTabStore.commitAgainst): nothing of the first's while they are read.
    if (side == null) { item(key = "reading") { DsLoading(fill = false) }; return }
    item(key = "fh") {
        DsSectionHead("Files", Modifier.padding(horizontal = pad), count = side.files.size.toString()) {
            DiffFigures(side.files.sumOf { it.add }, side.files.sumOf { it.del })
        }
    }
    items(side.files, key = { "f:" + it.file }) { f -> GitCommitFileRow(f, f.file == openFile, w, pad) { onOpen(f) } }
    if (side.more > 0) item(key = "more") { DsNote("And ${GitWords.files(side.more)} more: the list is cut short", Modifier.padding(pad)) }
    if (side.files.isEmpty() && side.more == 0) item(key = "none") { DsNote("No files changed", Modifier.padding(pad)) }
}

/** A file of a commit: its letter, name and folder, +/−. */
@Composable
internal fun GitCommitFileRow(f: GitChangedFile, on: Boolean, w: GitWhere, pad: Dp, onOpen: () -> Unit) {
    val letter = changedLetter(f.status)
    val name = f.file.substringAfterLast('/')
    val dir = f.file.substringBeforeLast('/', "")
    val second = listOfNotNull(f.from?.let { "was ${it.substringAfterLast('/')}" }, dir.ifEmpty { null }).joinToString(", ")
    Row(
        Modifier.fillMaxWidth()
            // The phone's rows sit inside the page's inset, their lines too, as in Changes (F114).
            .then(if (w.phone) Modifier.padding(horizontal = pad) else Modifier)
            .heightIn(min = if (w.phone) DsGitDimens.FileHPhone else DsGitDimens.FileH)
            .then(if (w.phone) Modifier.drawBehind { phoneRule() } else Modifier)
            .background(if (on) DsColors.Bg2 else Color.Transparent)
            .then(if (on) Modifier.gitChosenEdge() else Modifier)
            .clickable(onClick = onOpen)
            .padding(horizontal = if (w.phone) DsDimens.S05 else pad),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Text(
            letter, style = DsGitDimens.Letter.copy(color = letterColor(letter)), textAlign = TextAlign.Center,
            modifier = Modifier.width(DsGitDimens.LetterW).semantics { contentDescription = GitWords.letter(letter) },
        )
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
        if (f.binary) Text("Binary", style = DsType.Meta) else DiffFigures(f.add, f.del)
    }
}

/** A stash's actions (G9): Apply, Pop, New branch from it…, Drop…. */
@Composable
private fun GitStashActions(repo: String, hash: String, ui: GitUi, w: GitWhere) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = if (w.phone) DsDimens.S3 else DsDimens.S4, vertical = DsDimens.S1),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsButton("Apply", { ui.stash(repo, "apply", hash) }, small = !w.phone)
        DsButton("Pop", { ui.stash(repo, "pop", hash) }, small = !w.phone)
        DsButton("Drop…", { ui.stash(repo, "drop", hash) }, small = !w.phone, variant = DsButtonVariant.Danger)
    }
}

/** A stash's menu: its actions and New branch from it. */
private fun stashItems(repo: String, hash: String, ui: GitUi, form: (GitMenuForm) -> Unit): List<DsAct> = dsActs(
    listOf(
        DsActItem("Apply", "download") { ui.stash(repo, "apply", hash) },
        DsActItem("Pop", "upload") { ui.stash(repo, "pop", hash) },
        DsActItem("New branch from this stash…", "git-branch") { form(GitMenuForm.StashBranch(hash)) },
    ),
    listOf(DsActItem("Copy hash", "copy") { ui.copy(hash, "Hash") }),
    listOf(DsActItem("Drop…", "trash", danger = true) { ui.stash(repo, "drop", hash) }),
)
