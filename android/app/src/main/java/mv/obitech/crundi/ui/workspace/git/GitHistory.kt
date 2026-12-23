package mv.obitech.crundi.ui.workspace.git

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.flow.distinctUntilChanged
import mv.obitech.crundi.api.model.GitBlameBlock
import mv.obitech.crundi.api.model.GitCommitRow
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.ds.DiffFigures
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsPickButton
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.workspace.files.FileCode
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * G12 Compare, G13 a file's history and G14 its blame (build spec 7b, 7.1; the mockup's compareView and historyView).
 * Wide, each spans the tab under its own bar (Back, its title and controls), its list on the left and the open diff
 * (or a commit's details) on the right; on the phone and in a panel each is a screen of its own, a diff opening over
 * it. A commit's row opens its details; a hold its menu. Nothing moves by itself.
 */

// ─── G12: Compare ───

/** Why Compare's Merge is off: [head] (the compare's first end) already has everything in the second. Null while unknown. */
internal fun gitCompareMergeWhy(c: GitCompareView, head: String): String? {
    val d = c.data ?: return null
    return if (c.from == head && d.aheadCount == 0) "$head already has everything in ${c.to}" else null
}

/** Two refs with a swap; what only one has, each way, with counts; the files from their base to the second; the diffs. */
@Composable
internal fun GitCompareScreen(state: GitTabState, ui: GitUi, w: GitWhere, width: Dp, geometry: GitGraphGeometry) {
    val c = state.compare ?: return
    val repo = state.repos.firstOrNull { it.repo == c.repo } ?: return
    val head = repo.head?.branch?.takeUnless { repo.head.detached } ?: "HEAD"
    val canMerge = c.to != head && c.to != "HEAD" && !state.collaborator
    val pickers = @Composable { mod: Modifier, fill: Boolean ->
        Row(mod, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            GitRefPicker(state, repo, c.from, ui, w, if (fill) Modifier.weight(1f) else Modifier.width(DsGitDimens.ComparePickW)) { ui.setCompare(it, c.to) }
            DsIconButton("swap", "Swap them", ui::swapCompare, row = !w.phone)
            GitRefPicker(state, repo, c.to, ui, w, if (fill) Modifier.weight(1f) else Modifier.width(DsGitDimens.ComparePickW)) { ui.setCompare(c.from, it) }
        }
    }
    LaunchedEffect(c.repo) { ui.loadRefs(c.repo) }
    val why = gitCompareMergeWhy(c, head)
    val merge = @Composable { mod: Modifier ->
        // Off, in its place, with the reason beside it (under it on the phone) when the other end brings nothing.
        // Wide names both ends (the web's "Merge feature/x into dev…"); the phone's foot is the mockup's "Merge into main…".
        val button = @Composable { m: Modifier -> DsButton(if (w.wide) "Merge ${c.to} into $head…" else "Merge into $head…", { ui.merge(c.repo, c.to) }, m, icon = "git-merge", enabled = state.graphs && why == null) }
        if (why == null) button(mod)
        else if (w.wide) Row(mod, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(why, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis)
            button(Modifier)
        } else Column(mod, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            button(Modifier.fillMaxWidth())
            Text(why, style = DsType.Meta)
        }
    }
    Column(Modifier.fillMaxSize()) {
        if (w.wide) GitSubBar(onBack = ui::back) {
            Text("Compare", style = DsType.Control.copy(fontWeight = FontWeight.Medium))
            pickers(Modifier, false)
            Spacer(Modifier.weight(1f))
            if (canMerge) merge(Modifier)
        } else {
            // The phone's "…" (the web's t-more): Swap them, and the merge with both ends named.
            GitPageBar("Compare", { ui.back() }) {
                var more by remember { mutableStateOf(false) }
                Box {
                    DsIconButton("more", "More", { more = true })
                    DsActionMenu(
                        more, { more = false },
                        dsActs(listOfNotNull(
                            DsActItem("Swap them", "swap") { ui.swapCompare() },
                            if (canMerge) DsActItem("Merge ${c.to} into $head…", "git-merge", why = why ?: if (!state.graphs) "This server is too old for it" else null) { ui.merge(c.repo, c.to) } else null,
                        )),
                        title = "Compare", alignEnd = true, phone = true,
                    )
                }
            }
            pickers(Modifier.fillMaxWidth().padding(DsDimens.S3), true)
            Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        }
        val list = @Composable { mod: Modifier -> GitCompareList(state, c, repo, ui, w, mod) }
        if (w.wide) GitSplit(width, DsGitDimens.ListShare, DsGitDimens.ListMin, DsGitDimens.ListMax, left = { list(Modifier.fillMaxSize()) }, right = { rw -> GitWideRight(state, ui, w, rw, geometry) })
        else {
            list(Modifier.weight(1f).fillMaxWidth())
            if (canMerge) {
                Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
                merge(Modifier.fillMaxWidth().padding(DsDimens.S3))
            }
        }
    }
}

@Composable
private fun GitCompareList(state: GitTabState, c: GitCompareView, repo: GitRepo, ui: GitUi, w: GitWhere, modifier: Modifier) {
    val d = c.data
    val r = c.repo
    // Wide: the first file's diff stands beside the list as it comes.
    LaunchedEffect(d) {
        val f = d?.files?.firstOrNull() ?: return@LaunchedEffect
        if (w.wide && state.diff == null) ui.openDiff(r, f.file, "range:${d.base.ifEmpty { c.from }}..${c.to}", f.from)
    }
    Box(modifier) {
        when {
            d == null && c.error != null -> DsEmpty("Could not compare them", icon = "alert-triangle", body = c.error, action = "Try again", onAction = { ui.openCompare(r, c.from, c.to) })
            d == null -> DsLoading()
            else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = DsDimens.S3)) {
                item(key = "seg") {
                    DsSegmented(
                        listOf("Only in ${c.to}", "Only in ${c.from}"), if (c.behind) 1 else 0, { ui.compareSide(it == 1) },
                        Modifier.fillMaxWidth().padding(if (w.phone) DsDimens.S3 else DsDimens.S2), counts = listOf(d.aheadCount.toString(), d.behindCount.toString()), fill = true,
                    )
                }
                val rows = if (c.behind) d.behind else d.ahead
                val total = if (c.behind) d.behindCount else d.aheadCount
                if (rows.isEmpty()) item(key = "none") {
                    Text("No commit is only in ${if (c.behind) c.from else c.to}", style = DsType.Meta, modifier = Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2))
                }
                items(rows, key = { "c:" + it.hash }) { k ->
                    GitCommitListRow(state, repo, k, ui, w, on = false, end = { Text(k.short, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T3)) }) {
                        ui.openCommit(r, k.hash, over = true)
                    }
                }
                if (total > rows.size) item(key = "more") { Text("And ${GitWords.commits(total - rows.size)} more", style = DsType.Meta, modifier = Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2)) }
                val pad = if (w.phone) DsDimens.S3 else DsDimens.S2
                item(key = "fh") {
                    DsSectionHead("Files", Modifier.padding(horizontal = pad), count = d.filesCount.toString()) {
                        DiffFigures(d.files.sumOf { it.add }, d.files.sumOf { it.del })
                    }
                }
                val of = "range:${d.base.ifEmpty { c.from }}..${c.to}"
                val open = state.diff?.takeIf { it.of == of }?.file
                items(d.files, key = { "f:" + it.file }) { f -> GitCommitFileRow(f, w.wide && f.file == open, w, pad) { ui.openDiff(r, f.file, of, f.from) } }
                if (d.filesCount > d.files.size) item(key = "fmore") { Text("And ${GitWords.files(d.filesCount - d.files.size)} more", style = DsType.Meta, modifier = Modifier.padding(horizontal = pad, vertical = DsDimens.S2)) }
            }
        }
    }
}

/** A ref chosen from the repository's branches, remote branches and tags (the refs as read). */
@Composable
private fun GitRefPicker(state: GitTabState, repo: GitRepo, value: String, ui: GitUi, w: GitWhere, modifier: Modifier, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val refs = state.refs[repo.repo]
    val kind = when {
        refs?.tags?.any { it.name == value } == true -> "tag"
        refs?.remotes?.any { r -> r.branches.any { it.name == value } } == true -> "cloud"
        Regex("^[0-9a-f]{7,40}$").matches(value) -> "git-commit"
        else -> "git-branch"
    }
    Box(modifier) {
        DsPickButton(if (Regex("^[0-9a-f]{40}$").matches(value)) value.take(7) else value, { open = true; ui.loadRefs(repo.repo) }, Modifier.fillMaxWidth(), icon = kind, open = open, phone = w.phone, fill = true)
        fun item(n: String, icon: String) = DsActItem(n, icon, ticked = n == value, onClick = { onPick(n) })
        DsActionMenu(
            open, { open = false },
            dsActs(
                refs?.branches.orEmpty().map { item(it.name, "git-branch") },
                refs?.remotes.orEmpty().flatMap { r -> r.branches.map { item(it.name, "cloud") } },
                refs?.tags.orEmpty().map { item(it.name, "tag") },
            ),
            title = if (w.phone) "Compare" else null, phone = w.phone,
        )
    }
}

// ─── G13 and G14: a file's history and blame ───

/** A file's history or blame, under its bar with the History / Blame switch. */
@Composable
internal fun GitFileScreen(state: GitTabState, page: GitFilePage, ui: GitUi, w: GitWhere, width: Dp, geometry: GitGraphGeometry) {
    val repo = state.repos.firstOrNull { it.repo == page.repo } ?: return
    val name = page.file.substringAfterLast('/')
    val dir = page.file.substringBeforeLast('/', "")
    val abs = if (repo.dir.isNotEmpty()) absPath(repo.dir, page.file) else page.file
    var menu by remember { mutableStateOf(false) }
    val items = dsActs(listOf(
        DsActItem("Open the file", "file") { ui.openFile(abs) },
        DsActItem("Show in Files", "folder") { ui.showInFiles(abs.substringBeforeLast('/', abs.substringBeforeLast('\\', ""))) },
        DsActItem("Copy the path", "copy") { ui.copy(abs, "Path") },
    ))
    val at = page.rev?.takeIf { page.blame }?.let { "at ${it.take(7)}" }
    val switch = @Composable { mod: Modifier, fill: Boolean ->
        DsSegmented(listOf("History", "Blame"), if (page.blame) 1 else 0, { ui.setFileView(it == 1) }, mod, fill = fill)
    }
    Column(Modifier.fillMaxSize()) {
        if (w.wide) GitSubBar(onBack = ui::back) {
            Text(name, style = DsType.Control.copy(fontWeight = FontWeight.Medium), maxLines = 1)
            Text(listOfNotNull(dir.ifEmpty { null }, at).joinToString("  "), style = DsType.Meta, maxLines = 1, overflow = TextOverflow.StartEllipsis, modifier = Modifier.widthIn(max = DsGitDimens.ComparePickW))
            switch(Modifier, false)
            Spacer(Modifier.weight(1f))
            Box {
                DsIconButton("more", "More", { menu = true }, row = true, open = menu)
                DsActionMenu(menu, { menu = false }, items, title = name, alignEnd = true, phone = false)
            }
        } else {
            GitPageBar(name, { ui.back() }, sub = listOfNotNull(dir.ifEmpty { null }, at).joinToString("  ").ifEmpty { null }) {
                Box {
                    DsIconButton("more", "More", { menu = true }, open = menu)
                    DsActionMenu(menu, { menu = false }, items, title = name, alignEnd = true, phone = w.phone)
                }
            }
            switch(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), true)
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (page.blame) GitBlameList(state, repo, ui, w)
            else if (w.wide) GitSplit(width, DsGitDimens.ListShare, DsGitDimens.ListMin, DsGitDimens.ListMax, left = { GitHistoryList(state, repo, page, ui, w) }, right = { rw -> GitWideRight(state, ui, w, rw, geometry) })
            else GitHistoryList(state, repo, page, ui, w)
        }
    }
}

@Composable
private fun GitHistoryList(state: GitTabState, repo: GitRepo, page: GitFilePage, ui: GitUi, w: GitWhere) {
    val h = state.history
    val r = repo.repo
    val list = rememberLazyListState()
    val near by remember { derivedStateOf { (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= list.layoutInfo.totalItemsCount - 10 } }
    LaunchedEffect(h?.commits?.size, h?.end) { snapshotFlow { near }.distinctUntilChanged().collect { if (it && h != null && !h.end && !h.loading) ui.moreHistory() } }
    fun open(k: GitCommitRow) = ui.openDiff(r, k.file ?: page.file, "commit:${k.hash}", k.from)
    LaunchedEffect(h?.commits?.firstOrNull()?.hash) {
        val k = h?.commits?.firstOrNull() ?: return@LaunchedEffect
        if (w.wide && state.diff == null) open(k)
    }
    when {
        h == null || (h.commits.isEmpty() && h.loading) -> DsLoading()
        h.commits.isEmpty() && h.error != null -> DsEmpty("Could not read its history", icon = "alert-triangle", body = h.error, action = "Try again", onAction = { ui.openFileHistory(r, page.file) })
        h.commits.isEmpty() -> DsEmpty("No commit has this file yet", icon = "history", body = "Its history starts with the first commit that has it.")
        else -> LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = DsDimens.S1)) {
            val openHash = state.diff?.of?.removePrefix("commit:")?.substringBefore(':')
            items(h.commits, key = { it.hash }) { k ->
                GitCommitListRow(
                    state, repo, k, ui, w, on = w.wide && k.hash == openHash,
                    renamed = k.file?.takeIf { it != page.file },
                    extra = listOf(DsActItem("Blame at this commit", "user") { ui.blameAt(r, k.file ?: page.file, k.hash) }),
                    end = { DiffFigures(k.add ?: 0, k.del ?: 0) },
                ) { open(k) }
            }
            if (h.loading) item(key = "more") { DsLoading(Modifier.height(DsDimens.HRow), fill = false) }
            if (h.error != null) item(key = "error") { DsEmpty("Could not read more", icon = "alert-triangle", body = h.error, action = "Try again", onAction = ui::moreHistory, fill = false) }
        }
    }
}

/**
 * A commit in a list (Compare, a file's history; the web's gt-cl__r): its subject over "author, age" (and the name the
 * file had then), with [end] at the right. A tap [onOpen]s; a hold opens the commit's menu with [extra] first.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun GitCommitListRow(
    state: GitTabState, repo: GitRepo, k: GitCommitRow, ui: GitUi, w: GitWhere, on: Boolean,
    renamed: String? = null, extra: List<DsActItem> = emptyList(), end: @Composable () -> Unit, onOpen: () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    var form by remember { mutableStateOf<GitMenuForm?>(null) }
    val author = k.author.substringBefore(' ')
    Box {
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsGitDimens.CommitRowH)
                .then(if (w.phone) Modifier.drawBehind { phoneRule() } else Modifier)
                .background(if (on) DsColors.Bg2 else Color.Transparent, if (w.phone) androidx.compose.ui.graphics.RectangleShape else DsDimens.ShapeCtl)
                .then(if (on) Modifier.gitChosenEdge() else Modifier)
                .combinedClickable(onClick = onOpen, onLongClick = { if (!state.collaborator) { menu = true; ui.loadRefs(repo.repo) } })
                .padding(horizontal = DsDimens.S3, vertical = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
        ) {
            Column(Modifier.weight(1f)) {
                Text(k.subject.ifEmpty { "(no message)" }, style = DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    buildAnnotatedString {
                        append(listOf(author, GitWords.age(k.date, w.now, w.zone)).filter { it.isNotEmpty() }.joinToString(", "))
                        if (renamed != null) { append(", then named "); withStyle(SpanStyle(fontFamily = DsType.Mono)) { append(renamed) } }
                    },
                    style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            end()
        }
        if (menu) {
            val c = state.menuCtx(repo, k.hash, k.short, k.subject, k.parents, w.phone)
            val items = GitMenus.items(GitMenuOn.Commit, c, ui) { form = it }
            DsActionMenu(true, { menu = false }, if (extra.isEmpty()) items else dsActs(extra) + listOf(mv.obitech.crundi.ui.ds.DsActSep) + items, title = k.subject, alignEnd = true, phone = w.phone)
        }
        GitMenuHost(repo.repo, form, ui) { form = null }
    }
}

/**
 * G14: each line with its number and text; beside the first line of each block its commit's author, subject (wide)
 * and age. A tap opens that commit; a hold also offers "Before this" (the version before it, under the name it had).
 */
@Composable
private fun GitBlameList(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    val b = state.blame
    val r = repo.repo
    val data = b?.data
    when {
        b == null || (data == null && b.loading) -> DsLoading()
        data == null && b.error != null -> DsEmpty("Could not read the blame", icon = "alert-triangle", body = b.error, action = "Try again", onAction = { b.rev?.let { ui.blameAt(r, b.file, it) } ?: ui.openFileHistory(r, b.file, blame = true) })
        data == null || data.text.isEmpty() -> DsEmpty("The file is empty", icon = "file")
        else -> {
            val firstOf = remember(data) { data.blocks.associateBy { it.start } }
            val blockAt = remember(data) { blameIndex(data.blocks, data.start, data.text.size) }
            val list = rememberLazyListState()
            val near by remember { derivedStateOf { (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= list.layoutInfo.totalItemsCount - 40 } }
            LaunchedEffect(data.text.size) { snapshotFlow { near }.distinctUntilChanged().collect { if (it && b.more && !b.loading) ui.moreBlame() } }
            val numW = if (w.phone) DsGitDimens.DiffNumCompact else DsGitDimens.BlameNumW
            LazyColumn(Modifier.fillMaxSize().background(DsGitDimens.DiffBg), state = list) {
                itemsIndexed(data.text, key = { i, _ -> data.start + i }) { i, line ->
                    val n = data.start + i
                    val first = firstOf[n]
                    GitBlameLine(n, line, first, blockAt.getOrNull(i), numW, state, repo, ui, w)
                }
                if (b.loading) item(key = "more") { DsLoading(Modifier.height(DsDimens.HRow), fill = false) }
            }
        }
    }
}

/** Each line's block (by index from [start]). */
internal fun blameIndex(blocks: List<GitBlameBlock>, start: Int, lines: Int): List<GitBlameBlock?> {
    val out = arrayOfNulls<GitBlameBlock>(lines)
    for (bl in blocks) for (n in bl.start until bl.start + bl.count) { val i = n - start; if (i in 0 until lines) out[i] = bl }
    return out.toList()
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun GitBlameLine(n: Int, line: String, first: GitBlameBlock?, block: GitBlameBlock?, numW: Dp, state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    var menu by remember { mutableStateOf(false) }
    val r = repo.repo
    val text = DsGitDimens.DiffText
    Row(
        Modifier.fillMaxWidth().height(androidx.compose.foundation.layout.IntrinsicSize.Min)
            .then(if (first != null && n > 1) Modifier.drawBehind { drawLine(DsColors.Line, androidx.compose.ui.geometry.Offset(0f, 0f), androidx.compose.ui.geometry.Offset(size.width, 0f), DsDimens.Hairline.toPx()) } else Modifier),
    ) {
        // The block's cell: who, what and when on its first line, empty under it; a hairline at its end.
        Box(
            Modifier.width(if (w.phone) DsGitDimens.BlameWPhone else DsGitDimens.BlameW).fillMaxHeight()
                .drawBehind { val x = size.width - DsDimens.Hairline.toPx() / 2; drawLine(DsColors.Line, androidx.compose.ui.geometry.Offset(x, 0f), androidx.compose.ui.geometry.Offset(x, size.height), DsDimens.Hairline.toPx()) }
                .then(
                    if (block != null && !block.uncommitted) Modifier.combinedClickable(onClick = { ui.openCommit(r, block.hash, over = true) }, onLongClick = { menu = true })
                    else Modifier,
                ),
        ) {
            if (first != null) Row(
                Modifier.fillMaxWidth().padding(start = if (w.phone) DsDimens.S3 else DsDimens.S4, end = if (w.phone) DsDimens.S2 else DsDimens.S3)
                    .semantics(mergeDescendants = true) { contentDescription = if (first.uncommitted) "Not committed yet" else "${first.author}, ${first.subject}, ${first.short}" },
                horizontalArrangement = Arrangement.spacedBy(if (w.phone) DsDimens.S1 else DsDimens.S3),
            ) {
                val meta = DsType.Meta.copy(lineHeight = text.lineHeight, color = DsColors.T3)
                Text(if (first.uncommitted) "You" else first.author.substringBefore(' '), style = meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = if (w.phone) Modifier.weight(1f) else Modifier.width(DsGitDimens.BlameAuthorW))
                if (!w.phone) Text(if (first.uncommitted) "Not committed yet" else first.subject, style = meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                if (!first.uncommitted) Text(GitWords.age(first.date, w.now, w.zone), style = meta, maxLines = 1)
            }
            if (menu && block != null) DsActionMenu(
                true, { menu = false },
                dsActs(
                    listOf(DsActItem("Open the commit", "git-commit") { ui.openCommit(r, block.hash, over = true) }),
                    listOfNotNull(block.previous?.let { p -> DsActItem("Before this", "history", description = if (p.file != state.blame?.file) "Then named ${p.file}" else null) { ui.blameAt(r, p.file, p.hash) } }),
                    listOf(DsActItem("Copy the hash", "copy", value = if (w.phone) null else block.short) { ui.copy(block.hash, "Hash") }),
                ),
                title = block.subject, phone = w.phone,
            )
        }
        Text(n.toString(), style = DsGitDimens.DiffNum, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(numW).padding(end = DsGitDimens.DiffNumPad))
        // The code's colours, as the Files viewer gives them (the mockup's blame, F123).
        val lang = state.blame?.file?.let { FileCode.language(it) }.orEmpty()
        val shown = remember(line, lang) { FileCode.highlight(line.replace("\t", " ".repeat(DsGitDimens.DiffTab)), lang) }
        Text(shown, style = text, maxLines = 1, softWrap = false, overflow = TextOverflow.Clip, modifier = Modifier.weight(1f).padding(end = DsGitDimens.DiffTextPadEnd))
    }
}

// ─── Shared by the wide pages ───

/** A wide page's bar (the web's gt-sub): Back, then its title and controls; 40 high, a hairline under it. */
@Composable
internal fun GitSubBar(onBack: () -> Unit, content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit) {
    Column {
        Row(
            Modifier.fillMaxWidth().height(DsGitDimens.SubBarH).padding(start = DsDimens.S2, end = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsIconButton("arrow-left", "Back", { onBack() }, row = true)
            content()
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    }
}

/** A wide page's right side: what was opened over it (a diff, a commit's details), or a word to choose one. */
@Composable
internal fun GitWideRight(state: GitTabState, ui: GitUi, w: GitWhere, width: Dp, geometry: GitGraphGeometry) {
    val over = state.pages.dropWhile { it !is GitComparePage && it !is GitFilePage }.drop(1).lastOrNull()
    if (over != null) GitPageView(state, over, ui, w, width, geometry)
    else DsEmpty("Choose a file to see its changes", icon = "git-compare")
}
