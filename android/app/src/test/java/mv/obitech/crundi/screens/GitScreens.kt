package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.serialization.Serializable
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.GitFileDiff
import mv.obitech.crundi.api.model.GitGraphRow
import mv.obitech.crundi.api.model.GitRefMark
import mv.obitech.crundi.api.model.GitPreview
import mv.obitech.crundi.ui.ds.DiffAction
import mv.obitech.crundi.ui.ds.DiffLineRef
import mv.obitech.crundi.ui.ds.DiffSelection
import mv.obitech.crundi.ui.ds.DsAskBody
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsDiff
import mv.obitech.crundi.ui.ds.DsDiffBar
import mv.obitech.crundi.ui.ds.DsDiffModel
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.ask
import mv.obitech.crundi.ui.ds.rememberDiffNav
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.api.model.GitCommitInfo
import mv.obitech.crundi.api.model.GitConflict
import mv.obitech.crundi.api.model.GitCounts
import mv.obitech.crundi.api.model.GitOp
import mv.obitech.crundi.api.model.GitRepos
import mv.obitech.crundi.api.model.GitStatus
import mv.obitech.crundi.api.model.GitBlame
import mv.obitech.crundi.api.model.GitBlameBlock
import mv.obitech.crundi.api.model.GitChangedFile
import mv.obitech.crundi.api.model.GitCommitRow
import mv.obitech.crundi.api.model.GitCompare
import mv.obitech.crundi.api.model.GitRefs
import mv.obitech.crundi.ui.workspace.git.GitBlameView
import mv.obitech.crundi.ui.workspace.git.GitComparePage
import mv.obitech.crundi.ui.workspace.git.GitCompareView
import mv.obitech.crundi.ui.workspace.git.GitFilePage
import mv.obitech.crundi.ui.workspace.git.GitHistoryView
import mv.obitech.crundi.ui.workspace.git.GitCommitPage
import mv.obitech.crundi.ui.ds.DsActionRows
import mv.obitech.crundi.ui.workspace.git.gitMergeTitle
import mv.obitech.crundi.ui.workspace.git.gitResetTitle
import mv.obitech.crundi.ui.workspace.git.GitMergeBody
import mv.obitech.crundi.ui.workspace.git.GitUpstreamBody
import mv.obitech.crundi.ui.workspace.git.GitParentBody
import mv.obitech.crundi.ui.workspace.git.gitParentTitle
import mv.obitech.crundi.ui.workspace.git.GitTagsBody
import mv.obitech.crundi.ui.workspace.git.GitMenuForm
import mv.obitech.crundi.ui.workspace.git.GitResetBody
import mv.obitech.crundi.ui.workspace.git.GitPushToBody
import mv.obitech.crundi.ui.workspace.git.gitPushToTitle
import mv.obitech.crundi.ui.workspace.git.menuCtx
import mv.obitech.crundi.ui.workspace.git.GitMenuOn
import mv.obitech.crundi.ui.workspace.git.GitMenus
import mv.obitech.crundi.ui.workspace.git.GitFormView
import mv.obitech.crundi.ui.workspace.git.GitCommitView
import mv.obitech.crundi.ui.workspace.git.GitConflictPage
import mv.obitech.crundi.ui.workspace.git.GitConflictView
import mv.obitech.crundi.ui.workspace.git.GitDiffPage
import mv.obitech.crundi.ui.workspace.git.GitDiffView
import mv.obitech.crundi.ui.workspace.git.GitGraphGeometry
import mv.obitech.crundi.ui.workspace.git.GitGraphView
import mv.obitech.crundi.ui.workspace.git.GitRepoView
import mv.obitech.crundi.ui.workspace.git.GitRetry
import mv.obitech.crundi.ui.workspace.git.GitTab
import mv.obitech.crundi.ui.workspace.git.GitTabState
import mv.obitech.crundi.ui.workspace.git.GitUi
import mv.obitech.crundi.ui.workspace.git.GitWhere
import mv.obitech.crundi.ui.workspace.git.GitForm
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.width
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import java.time.Instant
import java.time.ZoneId
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Phase 7b's Git on Android: the diff view (DsDiff with its bar) in each state, the question (DsAsk) as a sheet on
 * the phone and a dialog on a wide screen, and the Git tab itself in the states of mockups/git-redesign.html
 * (changes, amend, repositories, a diff, lines chosen, the graph, a commit, a search, running, a failure, merging,
 * a conflicted file and its editor, a collaborator's, not a repository, no commits). At a phone's 390; "-wide" at
 * 1280, where the tab takes its wide form; "git-tab-panel" a workbench panel's 367.
 */
@Config(qualifiers = "+w390dp-h844dp")
open class GitScreens : ScreenshotTest() {
    protected open val at = ""

    private fun fx(name: String) = javaClass.classLoader!!.getResource(name)!!.readText()
    private fun diff(name: String): GitFileDiff = CrundiJson.decodeFromString(fx("git/$name.json"))
    @Serializable private data class Graph(val rows: List<GitGraphRow> = emptyList())
    private fun graph(name: String) = CrundiJson.decodeFromString<Graph>(fx("git-graph/$name.json")).rows
    private fun preview(name: String): GitPreview =
        CrundiJson.decodeFromJsonElement(GitPreview.serializer(), CrundiJson.parseToJsonElement(fx("git/$name.json")).let { (it as kotlinx.serialization.json.JsonObject)["preview"]!! })

    @Composable
    private fun DiffScreen(d: GitFileDiff, split: Boolean = false, selection: DiffSelection = DiffSelection(), changed: Boolean = false, whole: Boolean = false) = DsTheme {
        val wide = LocalConfiguration.current.screenWidthDp >= DsGitDimens.DiffSplitMin.value
        val rows = remember(d, split) { DsDiffModel.rows(d, split) }
        val list = rememberLazyListState()
        val nav = rememberDiffNav(d, rows, list)
        Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
            DsDiffBar(d, nav, canSplit = wide, split = split, whole = whole, onWhole = {}, scope = rememberCoroutineScope())
            DsDiff(
                d, Modifier.weight(1f), split = split, rows = rows, state = list, selection = selection, onSelection = {},
                actions = listOf(DiffAction.Discard, DiffAction.Stage), onShowAll = {}, changed = changed, onReload = {}, compact = !wide,
            )
        }
    }

    // ─── The diff ───
    @Test fun diffUnified() = shoot("git-diff$at") { DiffScreen(diff("diff-words")) }
    @Test fun diffLinesChosen() = shoot("git-diff-lines$at") {
        DiffScreen(diff("diff-words"), selection = DiffSelection(setOf(DiffLineRef(0, 1), DiffLineRef(0, 3), DiffLineRef(0, 4))))
    }
    @Test fun diffChangedUnderneath() = shoot("git-diff-changed$at") {
        DiffScreen(diff("diff-words"), selection = DiffSelection(setOf(DiffLineRef(1, 1))), changed = true, whole = true)
    }
    @Test fun diffBinary() = shoot("git-diff-binary$at") { DiffScreen(diff("diff-binary")) }
    @Test fun diffSubmodule() = shoot("git-diff-submodule$at") { DiffScreen(diff("diff-submodule")) }
    @Test fun diffLineEndings() = shoot("git-diff-crlf$at") { DiffScreen(diff("diff-crlf")) }
    @Test fun diffTruncated() = shoot("git-diff-truncated$at") { DiffScreen(diff("diff-truncated")) }
    @Test fun diffNone() = shoot("git-diff-none$at") { DiffScreen(GitFileDiff(file = "src/same.js")) }

    // ─── The question ───
    @Composable
    private fun Ask(p: GitPreview, changed: Boolean = false, busy: Boolean = false, error: String? = null, alt: mv.obitech.crundi.ui.ds.DsAskAlt? = null) = DsTheme {
        val phone = LocalConfiguration.current.screenWidthDp <= DsDimens.PhoneMaxWidth.value
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = if (phone) Alignment.BottomCenter else Alignment.Center) {
            if (phone) DsSheetSurface(Modifier.fillMaxWidth(), title = p.title, form = true, dialog = true) { DsAskBody(p.ask(changed), {}, {}, busy, error, alt = alt) }
            else DsDialogPanel(p.title, {}, closeButton = false) { DsAskBody(p.ask(changed), {}, {}, busy, error, alt = alt) }
        }
    }

    @Test fun askDiscard() = shoot("git-ask$at") { Ask(preview("do-confirm")) }
    @Test fun askLists() = shoot("git-ask-lists$at") { Ask(preview("preview-reset")) }
    @Test fun askChanged() = shoot("git-ask-changed$at") { Ask(preview("do-stale"), changed = true) }
    @Test fun askCheckout() = shoot("git-ask-checkout$at") {
        Ask(mv.obitech.crundi.ui.workspace.git.GitTabStore.inTheWay(mapOf("ref" to "feature/clash"), model("do-dirty")), alt = mv.obitech.crundi.ui.ds.DsAskAlt("Discard them…", danger = true))
    }
    @Test fun askBusy() = shoot("git-ask-busy$at") { Ask(preview("do-confirm"), busy = true) }

    // ─── The tab (G1 to G18), drawn from its state as the mockup places it ───
    private inline fun <reified T> model(name: String): T = CrundiJson.decodeFromString(fx("git/$name.json"))
    private val now = Instant.parse("2026-12-22T13:30:00+05:00")
    private val zone = ZoneId.of("Asia/Karachi")
    private val geometry by lazy { GitGraphGeometry.parse(fx("git/geometry.json")) }
    private val info: GitStatus get() = model("info-mixed")
    private val one: GitRepos get() = model("repos-one")
    private val several: GitRepos get() = model("repos-several")
    private fun rows() = graph("crossing").let { rs -> rs + graph("one-merge").filter { r -> rs.none { it.hash == r.hash } } }
    private val headHash get() = rows().first { r -> r.refs.any { it.current } }.hash

    private fun base(repos: GitRepos = one, i: GitStatus = info) = GitTabState(
        project = "crundi", loaded = true, rev = repos.rev, repos = repos.repos, truncated = repos.truncated, selected = "",
        views = mapOf("" to GitRepoView(i)), drafts = mapOf("" to "Graph: rows meet the next"),
    )

    private fun graphState(page: Boolean = false): GitTabState {
        val head = info.head!!.copy(hash = headHash)
        val repo = one.repos.first().copy(head = head)
        val c = model<JsonObject>("show-merge")["commit"]!!.let { CrundiJson.decodeFromJsonElement(GitCommitInfo.serializer(), it) }
        return base().copy(
            repos = listOf(repo), view = "graph",
            graph = mapOf("" to GitGraphView(rows(), end = true)),
            pages = if (page) listOf(GitCommitPage("", c.hash)) else emptyList(),
            commits = if (page) mapOf("${""}:${c.hash}" to GitCommitView(c, loading = false)) else emptyMap(),
        )
    }

    @Composable
    private fun Tab(state: GitTabState, mouse: Boolean? = null) = DsTheme { GitTab(state, object : GitUi {}, where = { GitWhere(it, now, zone) }, geometry = geometry, mouse = mouse) }

    // ─── Step B: compare, a file's history and blame, chosen commits ───
    private val refs: GitRefs get() = model("refs")
    private val compare: GitCompare get() = model("compare")
    private val cmpCommits get() = rows().take(4).map { GitCommitRow(it.hash, it.short, it.parents, it.author, it.email, it.date, it.subject) }
    private fun compareState(wide: Boolean): GitTabState {
        val c = compare.copy(ahead = cmpCommits, aheadCount = 4, behind = cmpCommits.take(2), behindCount = 2,
            files = listOf(GitChangedFile("src/webapp.js", status = "modified", add = 18, del = 4), GitChangedFile("src/graph.js", status = "added", add = 41)), filesCount = 2)
        val of = "range:${c.base}..${c.to}"
        return base().copy(
            refs = mapOf("" to refs), compare = GitCompareView("", c.from, c.to, c, loading = false),
            pages = if (wide) listOf(GitComparePage(""), GitDiffPage("")) else listOf(GitComparePage("")),
            diff = if (wide) GitDiffView("", "src/webapp.js", of, data = diff("diff-words"), loading = false) else null,
        )
    }
    private fun historyState(wide: Boolean, blame: Boolean = false): GitTabState {
        val h = cmpCommits.mapIndexed { i, k -> k.copy(file = if (i == 3) "src/old-webapp.js" else "src/webapp.js", add = 3 + i * 5, del = i) }
        val page = GitFilePage("", "src/webapp.js", blame)
        return base().copy(
            pages = if (wide && !blame) listOf(page, GitDiffPage("")) else listOf(page),
            history = GitHistoryView("", "src/webapp.js", h, end = true, loading = false),
            blame = if (blame) GitBlameView("", "src/webapp.js", data = blameOf(h), loading = false) else null,
            diff = if (wide && !blame) GitDiffView("", "src/webapp.js", "commit:${h[0].hash}", data = diff("diff-words"), loading = false) else null,
        )
    }
    /** A blame of the diff fixture's lines, in blocks of the history's commits (one not committed yet). */
    private fun blameOf(h: List<GitCommitRow>): GitBlame {
        val text = diff("diff-words").hunks.flatMap { hk -> hk.lines.filter { !it.removed && !it.note }.map { it.t } }.take(30)
        var n = 1
        val blocks = mutableListOf<GitBlameBlock>()
        val sizes = listOf(3, 1, 4, 2, 6, 1, 5, 8)
        sizes.forEachIndexed { i, size ->
            if (n > text.size) return@forEachIndexed
            val k = h[i % h.size]
            val count = size.coerceAtMost(text.size - n + 1)
            blocks += if (i == 5) GitBlameBlock(n, count, "0000000", uncommitted = true, author = "You")
            else GitBlameBlock(n, count, k.hash, k.short, k.author, k.date, k.subject, previous = mv.obitech.crundi.api.model.GitBlamePrevious("1111111", "src/webapp.js"))
            n += count
        }
        if (n <= text.size) blocks += GitBlameBlock(n, text.size - n + 1, h[0].hash, h[0].short, h[0].author, h[0].date, h[0].subject)
        return GitBlame("src/webapp.js", "HEAD", text.size, 1, text, blocks)
    }

    @Test fun tabCompare() = shoot("git-tab-compare$at") { Tab(compareState(at.isNotEmpty())) }
    /** The other end brings nothing: Merge stays in its place, off, with the reason. */
    @Test fun tabCompareNothing() = shoot("git-tab-compare-nothing$at") {
        val st = compareState(at.isNotEmpty())
        val head = st.repos.first().head!!.branch!!
        val c = st.compare!!.data!!.copy(from = head, to = "feature/x", ahead = emptyList(), aheadCount = 0)
        Tab(st.copy(compare = st.compare.copy(from = head, to = "feature/x", data = c)))
    }
    @Test fun tabHistory() = shoot("git-tab-history$at") { Tab(historyState(at.isNotEmpty())) }
    @Test fun tabBlame() = shoot("git-tab-blame$at") { Tab(historyState(at.isNotEmpty(), blame = true)) }
    @Test fun tabGraphPicked() = shoot("git-tab-graph-picked$at") {
        Tab(graphState().let { g -> g.copy(picked = g.graph[""]!!.rows.drop(2).take(2).map { it.hash }, refs = mapOf("" to refs)) })
    }

    @Test fun tabChanges() = shoot("git-tab-changes$at") { Tab(base()) }
    @Test fun tabAmend() = shoot("git-tab-amend$at") { Tab(base().copy(amending = setOf(""))) }
    @Test fun tabRepos() = shoot("git-tab-repos$at") { Tab(base(several).copy(open = setOf(""))) }
    @Test fun tabDiff() = shoot("git-tab-diff$at") {
        Tab(base().copy(diff = GitDiffView("", "src/webapp.js", "work", data = diff("diff-words"), loading = false), pages = listOf(GitDiffPage(""))))
    }
    /** The narrowest wide tab (900): the file's tools never push Stage file or Discard off the end. */
    @Test @Config(qualifiers = "+w900dp-h700dp") fun tabDiff900() { if (at.isEmpty()) shoot("git-tab-diff-900") {
        Tab(base().copy(diff = GitDiffView("", "src/webapp.js", "work", data = diff("diff-words"), loading = false), pages = listOf(GitDiffPage(""))))
    } }
    @Test @Config(qualifiers = "+w960dp-h700dp") fun tabDiff960() { if (at.isEmpty()) shoot("git-tab-diff-960") {
        Tab(base().copy(diff = GitDiffView("", "src/webapp.js", "work", data = diff("diff-words"), loading = false), pages = listOf(GitDiffPage(""))))
    } }
    @Test fun tabDiffLines() = shoot("git-tab-lines$at") {
        Tab(base().copy(diff = GitDiffView("", "src/webapp.js", "work", data = diff("diff-words"), loading = false, selection = DiffSelection(setOf(DiffLineRef(0, 3), DiffLineRef(0, 5)))), pages = listOf(GitDiffPage(""))))
    }
    @Test fun tabGraph() = shoot("git-tab-graph$at") { Tab(graphState()) }
    /** After a fetch: origin/main stands over main, and the uncommitted row's dashes run on to HEAD's ring. */
    @Test fun tabGraphHeadBelow() = shoot("git-tab-graph-behind$at") {
        val g = graphState()
        val rs = g.graph[""]!!.rows
        val head = rs[3]
        val moved = rs.mapIndexed { i, r ->
            when (i) {
                0 -> r.copy(refs = listOf(GitRefMark("origin/main", "remote")))
                3 -> r.copy(refs = listOf(GitRefMark("main", "branch", current = true)) + r.refs)
                else -> r
            }
        }
        val repo = g.repos.first().let { it.copy(head = it.head!!.copy(hash = head.hash)) }
        Tab(g.copy(repos = listOf(repo), graph = mapOf("" to GitGraphView(moved, end = true))))
    }
    @Test fun tabCommit() = shoot("git-tab-commit$at") { Tab(graphState(page = true)) }
    @Test fun tabSearch() = shoot("git-tab-search$at") {
        Tab(graphState().let { it.copy(graph = mapOf("" to GitGraphView(rows().take(3), end = true, search = "login", flat = true))) })
    }
    @Test fun tabRunning() = shoot("git-tab-running$at") {
        Tab(base().copy(ops = model<JsonObject>("op-running")["op"]!!.let { mapOf("g_7f2" to CrundiJson.decodeFromJsonElement(GitOp.serializer(), it)) }))
    }
    /** Rows on show that could not be asked for again (F91). */
    @Test fun tabStale() = shoot("git-tab-stale$at") { Tab(base().copy(stale = "Could not read git")) }
    @Test fun tabFailure() = shoot("git-tab-failure$at") {
        Tab(base().copy(failures = mapOf("" to mv.obitech.crundi.api.model.GitError("The remote cannot be reached", "network", "fatal: unable to access the remote: error 500", act = "fetch")), retry = mapOf("" to GitRetry("fetch", emptyMap()))))
    }
    /** Changes in the way of a merge: stash them, then try again. */
    @Test fun tabFailureStash() = shoot("git-tab-failure-stash$at") {
        Tab(base().copy(failures = mapOf("" to model<mv.obitech.crundi.api.model.GitError>("do-dirty").copy(error = "Your changes to 2 files are in the way", act = "merge")), retry = mapOf("" to GitRetry("merge", mapOf("ref" to "feature/x")))))
    }
    @Test fun tabMerging() = shoot("git-tab-merging$at") {
        val i: GitStatus = model("info-conflicts")
        Tab(base(i = i).copy(repos = listOf(one.repos.first().copy(doing = i.doing, counts = i.counts!!)), conflicts = mapOf("" to model("conflicts"))))
    }
    private fun conflictState(edit: Boolean = false): GitTabState {
        val i: GitStatus = model("info-conflicts")
        val c: GitConflict = model("conflict-text")
        val v = GitConflictView("", c.file, c, loading = false, editing = edit, text = if (edit) c.text else null)
        return base(i = i).copy(repos = listOf(one.repos.first().copy(doing = i.doing, counts = i.counts!!)), conflicts = mapOf("" to model("conflicts")), conflict = v, pages = listOf(GitConflictPage("", c.file)))
    }
    @Test fun tabConflict() = shoot("git-tab-conflict$at") { Tab(conflictState()) }
    @Test fun tabConflictEditor() = shoot("git-tab-conflict-editor$at") { Tab(conflictState(edit = true)) }
    @Test fun tabCollaborator() = shoot("git-tab-collab$at") { Tab(base().copy(collaborator = true)) }
    @Test fun tabNotARepo() = shoot("git-tab-norepo$at") { Tab(GitTabState(project = "ledger", loaded = true)) }
    @Test fun tabNoCommits() = shoot("git-tab-empty$at") {
        Tab(base(i = info.copy(files = emptyList())).copy(repos = listOf(one.repos.first().copy(head = info.head!!.copy(unborn = true), counts = GitCounts()))))
    }
}

/** The same pictures at 1280 ("-wide"): side by side, the question as a dialog. */
@Config(qualifiers = "+w1280dp-h800dp")
class GitScreensWide : GitScreens() {
    override val at = "-wide"
    /** With a mouse: a file row's actions are quiet until it is hovered (none is, in a picture). */
    @Test fun tabChangesMouse() = shoot("git-tab-changes-mouse-wide") {
        DsTheme {
            val s = GitTabState(
                project = "crundi", loaded = true, repos = CrundiJson.decodeFromString<GitRepos>(javaClass.classLoader!!.getResource("git/repos-one.json")!!.readText()).repos,
                views = mapOf("" to GitRepoView(CrundiJson.decodeFromString<GitStatus>(javaClass.classLoader!!.getResource("git/info-mixed.json")!!.readText()))),
            )
            GitTab(s, object : GitUi {}, mouse = true)
        }
    }
    /** A workbench panel's 367: one screen at a time, as the phone, on a wide screen. */
    @Test fun tabPanel() = shoot("git-tab-panel") {
        Box(Modifier.width(367.dp).fillMaxHeight()) { DsTheme { GitTab(GitTabState(project = "crundi", loaded = true, repos = CrundiJson.decodeFromString<GitRepos>(javaClass.classLoader!!.getResource("git/repos-one.json")!!.readText()).repos, views = mapOf("" to GitRepoView(CrundiJson.decodeFromString<GitStatus>(javaClass.classLoader!!.getResource("git/info-mixed.json")!!.readText())))), object : GitUi {}) } }
    }
    @Test fun diffSideBySide() = shoot("git-diff-split-wide") {
        val d: GitFileDiff = CrundiJson.decodeFromString(javaClass.classLoader!!.getResource("git/diff-words.json")!!.readText())
        DsTheme {
            val rows = remember(d) { DsDiffModel.rows(d, true) }
            val list = rememberLazyListState()
            Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                DsDiffBar(d, rememberDiffNav(d, rows, list), canSplit = true, split = true, onWhole = {}, scope = rememberCoroutineScope())
                DsDiff(d, Modifier.weight(1f), split = true, rows = rows, state = list, selection = DiffSelection(setOf(DiffLineRef(0, 3))), onSelection = {}, actions = listOf(DiffAction.Stage, DiffAction.Discard))
            }
        }
    }
}

/**
 * Step B's menus and forms, whose sheets and dialogs have no picture of their own in a tab: each one's content drawn
 * on its own at the phone's 390, as the sheet it is there (the commit menu, the branch menu, Reset, Merge).
 */
@Config(qualifiers = "+w390dp-h844dp")
class GitScreensForms : ScreenshotTest() {
    private fun fx(name: String) = javaClass.classLoader!!.getResource(name)!!.readText()
    private val repo get() = CrundiJson.decodeFromString<GitRepos>(fx("git/repos-one.json")).repos.first()
    private val refs get() = CrundiJson.decodeFromString<GitRefs>(fx("git/refs.json"))
    private val state get() = GitTabState(project = "crundi", loaded = true, repos = listOf(repo), refs = mapOf("" to refs))
    private val preview: GitPreview get() =
        CrundiJson.decodeFromJsonElement(GitPreview.serializer(), (CrundiJson.parseToJsonElement(fx("git/preview-reset.json")) as JsonObject)["preview"]!!)

    @Composable
    private fun Sheet(title: String, dialog: Boolean = false, content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) = DsTheme {
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
            // A menu keeps its quiet heading; a form's title is the dialog's (DsDialog on the phone).
            DsSheetSurface(Modifier.fillMaxWidth(), title = title, form = dialog, dialog = dialog, content = content)
        }
    }

    @Test fun commitMenu() = shoot("git-menu-commit") {
        val c = state.menuCtx(repo, "c90d114aa", "c90d114", "Seat map: the arrow keys move between rows", listOf("91be0a3"), phone = true)
        Sheet("Seat map: the arrow keys move between rows  c90d114") { DsActionRows(GitMenus.items(GitMenuOn.Commit, c, object : GitUi {}) {}) {} }
    }
    @Test fun branchMenu() = shoot("git-menu-branch") {
        val c = state.menuCtx(repo, "9f3c1a2", "9f3c1a2", "Fix the sign-in loop", emptyList(), phone = true, ref = "feature/old")
        Sheet("feature/old") { DsActionRows(GitMenus.items(GitMenuOn.Branch, c, object : GitUi {}) {}) {} }
    }
    @Test fun resetForm() = shoot("git-form-reset") {
        val f = GitFormView("", "reset", mapOf("hash" to "3f2a1c9aa", "mode" to "hard"), preview, loading = false)
        Sheet(gitResetTitle(f, repo), dialog = true) { GitResetBody(f, repo, object : GitUi {}) }
    }
    /** Push to… with two remotes: Remote, Branch (what it follows under it), the three checks. */
    @Test fun pushToForm() = shoot("git-form-push-to") {
        val two = refs.copy(remotes = refs.remotes + mv.obitech.crundi.api.model.GitRemote("backup", "/srv/git/backup.git"))
        val st = state.copy(refs = mapOf("" to two))
        val r = repo.copy(head = repo.head!!.copy(branch = "dev"))
        Sheet(gitPushToTitle(two.remotes.map { it.name }), dialog = true) { GitPushToBody(st, r, object : GitUi {}) {} }
    }
    @Test fun mergeForm() = shoot("git-form-merge") {
        val f = GitFormView("", "merge", mapOf("ref" to "feature/x"), GitPreview(act = "merge", body = "4 commits, 5 files.", commits = preview.commits, conflicts = listOf("src/seats/map.js")), loading = false)
        Sheet(gitMergeTitle(f, repo), dialog = true) { GitMergeBody(f, repo, object : GitUi {}, listOf("main", "feature/old")) }
    }
    /** Upstream…: the remote branches to follow, None, the help line and Save (F121). */
    @Test fun upstreamForm() = shoot("git-form-upstream") {
        val f = GitMenuForm.Upstream("feature/x", "origin/feature/x", "origin/feature/x", refs.remotes.flatMap { r -> r.branches.map { it.name } })
        Sheet("Upstream of feature/x", dialog = true) { GitUpstreamBody(f, {}) {} }
    }
    /** A merge commit's side: the web's two tiles with what each keeps (F121). */
    @Test fun parentForm() = shoot("git-form-parent") {
        val f = GitMenuForm.Parent("revert", "7e1d0c4aa", "7e1d0c4", listOf("1f50fd6aa", "91be0a3bb"))
        Sheet(gitParentTitle(f), dialog = true) { GitParentBody(f, {}) {} }
    }
    /** Tags: each tag, then New tag at the head… and Done (F121). */
    @Test fun tagsList() = shoot("git-form-tags") {
        Sheet("Tags", dialog = true) { GitTagsBody(state, repo, object : GitUi {}, GitWhere(GitForm.Phone, Instant.parse("2026-12-22T13:30:00+05:00"), java.time.ZoneOffset.ofHours(5)), {}) {} }
    }
}
