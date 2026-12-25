package mv.obitech.crundi.ui.workspace.git

import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.text.withStyle
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import mv.obitech.crundi.api.model.GitGraphRow
import mv.obitech.crundi.api.model.GitRefMark
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsPickButton
import mv.obitech.crundi.ui.ds.DsRefMark
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * G6, the graph: the lanes as the server laid them out (the client only draws, at the sizes of geometry.json), the
 * subject, its marks, author, time and short hash; HEAD ringed; "6 files changed, not committed" first when there are
 * any, opening Changes. Commits chosen for one cherry-pick (Choose several…, then a tap or a hold on others) are
 * marked, with a band over the list. Search (message, author or hash) gives a flat list; the branch filter shows chosen branches; both
 * clear. The next page loads as the list nears its end. An older server or a collaborator: History, a plain list.
 * Nothing moves by itself: the list is redrawn only when its rows change.
 */

@Composable
internal fun GitGraphScreen(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere, geometry: GitGraphGeometry) {
    val r = repo.repo
    val g = state.graph[r]
    LaunchedEffect(r) { if (state.graph[r] == null) ui.openGraph(r) }
    val history = state.collaborator || !state.graphs
    Column(Modifier.fillMaxSize()) {
        if (!history) GitGraphTools(state, repo, g, ui, w)
        if (state.picked.isNotEmpty() && !history) GitPickBand(state, repo, ui, w)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                g == null || (g.rows.isEmpty() && g.loading) -> DsLoading()
                g.rows.isEmpty() && g.error != null -> DsEmpty("Could not read the history", icon = "alert-triangle", body = g.error, action = "Try again", onAction = { ui.openGraph(r, g.refs, g.search) })
                g.rows.isEmpty() && g.search.isNotEmpty() -> DsEmpty("No commit matches", icon = "search", body = "Search looks at the message, the author and the hash.", action = "Clear the search", onAction = { ui.openGraph(r, g.refs) })
                g.rows.isEmpty() && repo.head?.unborn == true || g.rows.isEmpty() && g.refs.isEmpty() ->
                    DsEmpty("No commits yet", icon = "git-commit", body = GIT_UNBORN_WORDS)
                g.rows.isEmpty() -> DsEmpty("No commits on these branches", icon = "filter", action = "Show all branches", onAction = { ui.openGraph(r) })
                else -> GitGraphList(state, repo, g, ui, w, geometry)
            }
        }
    }
}

/** The search field and the branch filter. */
@Composable
private fun GitGraphTools(state: GitTabState, repo: GitRepo, g: GitGraphView?, ui: GitUi, w: GitWhere) {
    val r = repo.repo
    var q by remember(r) { mutableStateOf(g?.search.orEmpty()) }
    // Search as the person stops typing (300 ms), or at once by the keyboard's Search.
    LaunchedEffect(q) {
        if (q.trim() == (state.graph[r]?.search ?: "")) return@LaunchedEffect
        delay(300)
        ui.openGraph(r, state.graph[r]?.refs.orEmpty(), q.trim())
    }
    var filter by remember { mutableStateOf(false) }
    val refs = g?.refs.orEmpty()
    val here = repo.head?.branch
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth()) {
    // Too narrow for the field's 200 beside the filter and Compare (a commit open beside the graph): Compare folds to its
    // icon and the filter to "All" first (F113).
    val tight = maxWidth < DsGitDimens.GraphToolsRoomy
    val label = when {
        refs.isEmpty() -> if (w.wide && !tight) "All branches" else "All"
        refs.size == 1 && refs[0] == here -> "Current branch"
        refs.size == 1 -> refs[0]
        else -> "${refs.size} branches"
    }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = if (w.phone) DsDimens.S3 else DsDimens.S2, vertical = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        // The field and the filter one height (F101).
        DsSmallField(
            q, { q = it }, Modifier.weight(1f).widthIn(min = DsGitDimens.GraphSearchMin), placeholder = "Message, author or hash", leading = "search", touch = false, height = if (w.phone) DsGitDimens.PickHPhone else null,
            keyboard = KeyboardOptions(imeAction = ImeAction.Search),
            actions = KeyboardActions(onSearch = { ui.openGraph(r, refs, q.trim()) }),
            trailing = if (q.isNotEmpty()) ({ DsIconButton("x", "Clear the search", { q = ""; ui.openGraph(r, refs) }, row = true) }) else null,
        )
        Box {
            DsPickButton(label, { filter = true; ui.loadRefs(r) }, Modifier.widthIn(max = DsGitDimens.RefMax), icon = "filter", open = filter, phone = w.phone)
            val all = state.refs[r]
            val locals = all?.branches.orEmpty().map { it.name }
            val remotes = all?.remotes.orEmpty().flatMap { rm -> rm.branches.filter { it.local == null }.map { it.name } }
            fun toggle(n: String) = ui.openGraph(r, if (n in refs) refs - n else refs + n, g?.search.orEmpty())
            DsActionMenu(
                filter, { filter = false },
                dsActs(
                    listOf(
                        DsActItem("All branches", ticked = refs.isEmpty(), onClick = { ui.openGraph(r, emptyList(), g?.search.orEmpty()) }),
                        DsActItem("Current branch", ticked = refs.size == 1 && refs[0] == here, why = if (here == null) "No branch, at ${repo.head?.short.orEmpty()}" else null,
                            onClick = { if (here != null) ui.openGraph(r, listOf(here), g?.search.orEmpty()) }),
                    ),
                    locals.map { n -> DsActItem(n, ticked = n in refs, keepOpen = true, onClick = { toggle(n) }) },
                    remotes.map { n -> DsActItem(n, ticked = n in refs, keepOpen = true, onClick = { toggle(n) }) },
                ),
                title = "Show", alignEnd = true, phone = w.phone,
            )
        }
        // Wide: Compare at the bar's end, as the mockup (narrow, it is in the head's "…").
        if (w.wide) mv.obitech.crundi.ui.ds.DsButton(
            "Compare", { gitCompareFromHead(state, repo, ui) }, variant = mv.obitech.crundi.ui.ds.DsButtonVariant.Ghost, icon = "git-compare", iconOnly = tight,
        )
    }
    }
}

/** Compare… from the head: the branch with its upstream, or with the first other branch. */
internal fun gitCompareFromHead(state: GitTabState, repo: GitRepo, ui: GitUi) {
    val here = repo.head?.branch?.takeUnless { repo.head.detached } ?: "HEAD"
    val other = repo.upstream?.name ?: state.refs[repo.repo]?.branches?.firstOrNull { !it.current }?.name ?: here
    ui.openCompare(repo.repo, here, other)
}

/**
 * The commits chosen for one cherry-pick: how many, Cherry-pick them, or Clear. On the phone the reason has the
 * band's width (it wraps, never cut) and the button goes under it, full width.
 */
@Composable
private fun GitPickBand(state: GitTabState, repo: GitRepo, ui: GitUi, w: GitWhere) {
    val n = state.picked.size
    val c = state.menuCtx(repo, state.picked.last(), "", "", emptyList(), w.phone)
    val why = GitMenus.table.first { it.icon == "git-cherry-pick" }.why(c.copy(picked = state.picked))
    val button: @Composable (Modifier) -> Unit = { m ->
        mv.obitech.crundi.ui.ds.DsButton(
            if (n == 1) "Cherry-pick" else "Cherry-pick $n commits", { ui.cherryPick(repo.repo, state.picked) }, m,
            variant = mv.obitech.crundi.ui.ds.DsButtonVariant.Primary, icon = "git-cherry-pick", enabled = why == null, small = !w.phone,
        )
    }
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg1).padding(horizontal = if (w.phone) DsDimens.S3 else DsDimens.S2, vertical = DsDimens.S1),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            mv.obitech.crundi.ui.ds.DsIcon("check-square", size = DsDimens.IconRow, tint = DsColors.T2)
            Column(Modifier.weight(1f)) {
                Text(if (n == 1) "1 commit chosen" else "$n commits chosen", style = DsType.Control, maxLines = 1)
                Text(
                    why ?: "Tap or hold others to add them", style = DsType.Meta,
                    maxLines = if (w.phone) Int.MAX_VALUE else 1, overflow = TextOverflow.Ellipsis,
                )
            }
            if (!w.phone) button(Modifier)
            DsIconButton("x", "Clear", { ui.clearPicks() }, row = !w.phone)
        }
        if (w.phone) button(Modifier.fillMaxWidth())
    }
}

/** The rows, paged as the list nears its end; the place kept by a commit when the refs moved under a page. */
@Composable
private fun GitGraphList(state: GitTabState, repo: GitRepo, g: GitGraphView, ui: GitUi, w: GitWhere, geometry: GitGraphGeometry) {
    val r = repo.repo
    val s = geometry.of(w.form)
    /*
     * The place belongs to one opening of the graph (F189): a search, Clear the search or another filter makes a new
     * list state at the top, also when its answer comes in the same frame and this list never left the screen; the tab
     * coming back to the same opening finds its place again (A18).
     */
    val opened = g.opened
    val list = remember(r, opened) { ui.graphPlace(r, opened).let { (i, o) -> androidx.compose.foundation.lazy.LazyListState(i, o) } }
    DisposableEffect(r, opened) { onDispose { ui.keepGraphPlace(r, opened, list.firstVisibleItemIndex, list.firstVisibleItemScrollOffset) } }
    val flat = g.flat
    val columns = remember(g.rows, s) { graphColumns(g.rows, s) }
    val work = !flat && g.refs.isEmpty() && g.search.isEmpty() && repo.counts.files > 0 && repo.head?.unborn != true
    val open = (state.page as? GitCommitPage)?.hash ?: state.pages.filterIsInstance<GitCommitPage>().lastOrNull()?.hash
    val headHash = repo.head?.hash
    val near by remember(g) { androidx.compose.runtime.derivedStateOf { (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= list.layoutInfo.totalItemsCount - 20 } }
    LaunchedEffect(g.rows.size, g.end) {
        snapshotFlow { near }.distinctUntilChanged().collect { if (it && !g.end && !g.loading) ui.moreGraph(r, g.rows.getOrNull(list.firstVisibleItemIndex - if (work) 1 else 0)?.hash) }
    }
    // The place kept after the refs moved under a page: scrolled to once, then let go (F53).
    LaunchedEffect(g.anchor, g.rows) {
        val a = g.anchor ?: return@LaunchedEffect
        if (g.rows.isEmpty()) return@LaunchedEffect
        val i = g.rows.indexOfFirst { it.hash == a }
        if (i >= 0) list.scrollToItem(i + if (work) 1 else 0)
        ui.anchorUsed(r)
    }
    // The rows take the tab's state only through this, when a menu opens (A19): typing a commit message redraws no row.
    val current = androidx.compose.runtime.rememberUpdatedState(state)
    val stateNow = remember { { current.value } }
    val choosing = state.picked.isNotEmpty() && !state.collaborator
    // Where HEAD is among the rows: the uncommitted row's dashed line runs down to its ring, over any rows between.
    val headAt = remember(g.rows, headHash) { g.rows.indexOfFirst { it.hash == headHash } }
    val headLane = g.rows.getOrNull(headAt)?.lane ?: 0
    LazyColumn(Modifier.fillMaxSize(), state = list) {
        if (work) item(key = "work") {
            GitWorkRow(repo, headLane, headAt >= 0, columns, w, geometry, onOpen = { ui.setView("changes") })
        }
        itemsIndexed(g.rows, key = { _, row -> row.hash }) { i, row ->
            val line = when { !work || headAt < 0 || i > headAt -> WorkLine.None; i < headAt -> WorkLine.Through; else -> WorkLine.ToDot }
            GitGraphRowView(stateNow, row.hash in state.picked, choosing, state.collaborator, repo, row, columns, flat, row.hash == headHash, row.hash == open, ui, w, geometry, line, headLane)
        }
        if (g.loading) item(key = "more") { DsLoading(Modifier.height(DsDimens.HRow), fill = false) }
        if (g.error != null) item(key = "error") {
            DsEmpty("Could not read more", icon = "alert-triangle", body = g.error, action = "Try again", onAction = { ui.moreGraph(r) }, fill = false)
        }
    }
}

/** "6 files changed, not committed" over the head, its ring dashed: a tap opens Changes. */
@Composable
private fun GitWorkRow(repo: GitRepo, lane: Int, down: Boolean, columns: Int, w: GitWhere, geometry: GitGraphGeometry, onOpen: () -> Unit) {
    val s = geometry.of(w.form)
    Row(
        Modifier.fillMaxWidth().height(s.row.dp).combinedClickable(onClick = onOpen).padding(start = if (w.phone) DsDimens.S2 else 0.dp, end = DsDimens.S3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        GitGraphWork(lane, down, columns, w.form, geometry = geometry)
        Text("${GitWords.files(repo.counts.files)} changed, not committed", style = DsType.Control.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
    }
}

/**
 * One commit. Phone and panel: the subject, then its marks, author and age; wide: marks and subject, author, time,
 * short hash in one line. A tap opens its details; a hold (or a mark's hold) its menu.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun GitGraphRowView(
    stateNow: () -> GitTabState, picked: Boolean, choosing: Boolean, collaborator: Boolean, repo: GitRepo, row: GitGraphRow, columns: Int, flat: Boolean, head: Boolean, on: Boolean,
    ui: GitUi, w: GitWhere, geometry: GitGraphGeometry, work: WorkLine = WorkLine.None, workLane: Int = 0,
) {
    val r = repo.repo
    val s = geometry.of(w.form)
    var menu by remember { mutableStateOf<GitRefMark?>(null) }
    var commitMenu by remember { mutableStateOf(false) }
    var form by remember { mutableStateOf<GitMenuForm?>(null) }
    val bg = if (on || picked) DsColors.Bg2 else DsColors.Bg0
    val subject = row.subject.ifEmpty { "(no message)" }
    val subjectStyle = DsType.Control.copy(color = if (row.isMerge) DsColors.T2 else DsColors.T1)
    val author = if (row.author.isEmpty()) "" else row.author.substringBefore(' ')
    val age = GitWords.age(row.date, w.now, w.zone)
    fun ctx(m: GitRefMark?) = stateNow().menuCtx(
        repo, row.hash, row.short, row.subject, row.parents, w.phone, ref = m?.name, current = m?.current == true,
        elsewhere = m?.worktree?.let { it.place.ifEmpty { it.name } }?.takeIf { it.isNotEmpty() && m.current != true },
    )
    // While commits are chosen for a cherry-pick, a tap or a hold chooses (or lets go) this one too.
    val tap = { if (choosing) ui.pick(row.hash) else ui.openCommit(r, row.hash) }
    val hold = { if (choosing) ui.pick(row.hash) else if (!collaborator) { commitMenu = true; ui.loadRefs(r) } }
    Box {
        Row(
            Modifier.fillMaxWidth()
                .height(s.row.dp)
                // Wide, a chosen row is inset 8 with a radius (the web's, F112); edge to edge on the phone.
                .then(if (w.wide && (on || picked)) Modifier.gitChosenInset(bg) else Modifier.background(bg))
                .then(if (on || picked) Modifier.gitChosenEdge() else Modifier)
                .combinedClickable(onClick = tap, onLongClick = hold)
                // The first lane under the search field's edge on the phone (F101).
                .padding(start = if (flat) DsDimens.S3 else if (w.phone) DsDimens.S2 else 0.dp, end = DsDimens.S3),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (!flat) GitGraphLanes(row, columns, w.form, geometry = geometry, head = head, rowBg = bg, work = work, workLane = workLane)
            if (w.wide) {
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                    GitMarks(row.refs, onTap = tap, onHold = { if (!collaborator) { menu = it; ui.loadRefs(r) } })
                    Text(subject, style = subjectStyle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                }
                Text(author, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(DsGitDimens.GraphAuthorW).padding(start = DsDimens.S2))
                Text(age, style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1, modifier = Modifier.width(DsGitDimens.GraphTimeW))
                Text(row.short, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T3), maxLines = 1, modifier = Modifier.width(DsGitDimens.GraphHashW))
            } else {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                    Text(subject, style = subjectStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                        GitMarks(row.refs, onTap = tap, onHold = { if (!collaborator) { menu = it; ui.loadRefs(r) } })
                        // The author's first name in --t2, the age in --t3 (F112).
                        Text(
                            androidx.compose.ui.text.buildAnnotatedString {
                                if (author.isNotEmpty()) withStyle(androidx.compose.ui.text.SpanStyle(color = DsColors.T2)) { append(author) }
                                if (author.isNotEmpty() && age.isNotEmpty()) append("  ")
                                append(age)
                            },
                            style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1, overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
        val m = menu
        DsActionMenu(
            m != null, { menu = null },
            m?.let { GitMenus.items(markOn(it), ctx(it), ui) { f -> form = f } }.orEmpty(),
            title = m?.name, phone = w.phone,
        )
        // Built only while open (A19).
        DsActionMenu(commitMenu, { commitMenu = false }, if (commitMenu) GitMenus.items(GitMenuOn.Commit, ctx(null), ui) { f -> form = f } else emptyList(), title = if (w.phone) subject + "  " + row.short else subject, phone = w.phone)
        GitMenuHost(r, form, ui) { form = null }
    }
}

internal fun markOn(m: GitRefMark) = when (m.kind) { "remote" -> GitMenuOn.Remote; "tag" -> GitMenuOn.Tag; "head" -> GitMenuOn.Commit; else -> GitMenuOn.Branch }

/** A row's marks, the current branch first; a hold on one opens its menu. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun GitMarks(refs: List<GitRefMark>, onTap: () -> Unit = {}, onHold: ((GitRefMark) -> Unit)? = null) {
    if (refs.isEmpty()) return
    for (m in refs.sortedByDescending { it.current }) {
        DsRefMark(
            m.name, m.kind, current = m.current, worktree = m.worktree?.takeIf { !m.current }?.let { it.name.ifEmpty { it.dir.substringAfterLast('/') } },
            remote = m.remote, title = m.worktree?.place?.takeIf { it.isNotEmpty() }?.let { "Checked out in $it" },
            modifier = if (onHold != null) Modifier.combinedClickable(onClick = onTap, onLongClick = { onHold(m) }) else Modifier,
        )
    }
}


/** A chosen row's fill, 8 in from each side, with the control radius. */
private fun Modifier.gitChosenInset(bg: androidx.compose.ui.graphics.Color) = drawBehind {
    val inset = DsDimens.S2.toPx()
    drawRoundRect(bg, topLeft = androidx.compose.ui.geometry.Offset(inset, 0f), size = androidx.compose.ui.geometry.Size((size.width - 2 * inset).coerceAtLeast(0f), size.height), cornerRadius = androidx.compose.ui.geometry.CornerRadius(DsDimens.S2.toPx()))
}
