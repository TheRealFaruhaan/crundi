package mv.obitech.crundi.ui.shell

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.WorktreesApi
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.Worktree
import mv.obitech.crundi.api.model.WorktreeKind
import mv.obitech.crundi.api.model.heldWords
import mv.obitech.crundi.api.model.WorktreeList
import mv.obitech.crundi.api.model.WorktreeRemovePlan
import mv.obitech.crundi.api.model.WorktreeRow
import mv.obitech.crundi.api.model.Worktrees
import mv.obitech.crundi.api.model.worktreeFolderLine
import mv.obitech.crundi.api.model.worktreeRows
import mv.obitech.crundi.api.model.worktreeSize
import mv.obitech.crundi.api.model.worktreesTaken
import mv.obitech.crundi.api.model.worktreeSentence
import mv.obitech.crundi.api.model.worktreeUsable
import mv.obitech.crundi.api.str
import android.widget.Toast
import androidx.compose.ui.platform.LocalContext
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsChip
import mv.obitech.crundi.ui.ds.DsAskCommit
import mv.obitech.crundi.ui.ds.DsAskFile
import mv.obitech.crundi.ui.ds.DsAskAlt
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsFieldNote
import mv.obitech.crundi.ui.ds.DsFoot
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * The worktrees under each project (docs/build/next-4.md E), on the phone's project sheet and the tablet's names list:
 * the arrow at a project's row, its rows (its own by name, the groups Factory runs, Collaborators and PCs, the gone ones
 * dimmed with Clean up only), a worktree's menu, New worktree, Remove. The words and the order are the model's
 * (api/model/Worktrees.kt), the same as the PC's and the web's. Rows are asked only while they are on screen.
 */
val LocalWorktrees = staticCompositionLocalOf<WorktreesStore?> { null }

/** What a worktree row or menu asks of the app. */
sealed interface WorktreeAct {
    data class Open(val alias: String, val project: String) : WorktreeAct
    /** A new chat (or a shell) started in it: its workbench, a new panel. */
    data class NewPane(val alias: String, val project: String, val chat: Boolean) : WorktreeAct
    data class Files(val alias: String, val project: String) : WorktreeAct
    /** The project's Git tab, on its branch against the worktree's, where Merge is. */
    data class MergeBack(val project: String, val branch: String, val into: String, val name: String = branch, val note: String? = null) : WorktreeAct
    data class OpenRun(val id: String) : WorktreeAct
    data class New(val project: String) : WorktreeAct
    data class Remove(val project: String, val alias: String) : WorktreeAct
    /** Clean up, the project's (F85): [ask], the question it needs, worked out from the list when it is handled. */
    data class Prune(val project: String, val ask: mv.obitech.crundi.api.model.WorktreeCleanUp? = null) : WorktreeAct
}

/** The store's view, or nothing where there is no store (a picture, an older server). */
@Composable
fun worktreesView(): WorktreesView {
    val s = LocalWorktrees.current ?: return WorktreesView()
    return s.view.collectAsState().value
}

/** While composed with [on], the rows of [project] are on screen: the store reads them (and reads them no more after). */
@Composable
fun WorktreesShown(project: String, on: Boolean) {
    val s = LocalWorktrees.current ?: return
    DisposableEffect(s, project, on) {
        if (on) s.show(project, true)
        onDispose { if (on) s.show(project, false) }
    }
}

/** The arrow at a project row's end: its worktrees open under it, or closed (kept on this device). */
@Composable
fun WorktreeArrow(p: ProjectSummary, open: Boolean, onToggle: () -> Unit) {
    val n = p.worktrees
    DsIconButton(
        if (open) "chevron-down" else "chevron-right",
        if (open) "Hide its worktrees" else "Show its $n worktree${if (n == 1) "" else "s"}",
        onToggle, row = true,
    )
}

/** A worktree's dot from its chats (its folder's), as a project's. */
fun worktreeDot(state: DotState?): DsPanelState? = state?.let { projectDot(ProjectSummary(alias = "", state = it)) }

/**
 * The rows under an open project. [open] is the folder on show (a lit row), [dots] each worktree's dot by alias.
 * [indent] puts the rows under the project's name.
 */
@Composable
fun WorktreeRowsUnder(project: ProjectSummary, view: WorktreesView, open: String?, dots: Map<String, DotState>, small: Boolean, indent: Dp, onAct: (WorktreeAct) -> Unit) {
    val store = LocalWorktrees.current
    WorktreesShown(project.alias, true)
    Column(Modifier.fillMaxWidth()) {
        view.errors[project.alias]?.let { Text(it, style = DsType.Meta, modifier = Modifier.padding(start = indent, top = DsDimens.S1, bottom = DsDimens.S1, end = DsDimens.S2)) }
        val list = view.lists[project.alias] ?: return@Column
        // Keyed by alias (F30): a row's state, its open menu above all, stays with its worktree when the list changes.
        for (r in worktreeRows(list)) when (r) {
            is WorktreeRow.One -> key(r.w.alias) { WorktreeRowView(project.alias, list, r.w, inGroup = false, open = open, dot = worktreeDot(dots[r.w.alias]), small = small, indent = indent, onAct = onAct) }
            is WorktreeRow.Group -> key("group:" + r.kind.name) {
                val groupOpen = (project.alias to r.kind) in view.groups
                val dot = r.members.mapNotNull { dots[it.alias] }.minByOrNull { STRONGEST.indexOf(it).let { i -> if (i < 0) STRONGEST.size else i } }?.let(::worktreeDot)
                GroupRow(r.kind, r.members.size, groupOpen, dot, small, indent) { store?.toggleGroup(project.alias, r.kind) }
                if (groupOpen) for (m in r.members) key(m.alias) { WorktreeRowView(project.alias, list, m, inGroup = true, open = open, dot = worktreeDot(dots[m.alias]), small = small, indent = indent + DsDimens.S4, onAct = onAct) }
            }
        }
    }
}

private fun kindIcon(k: WorktreeKind) = when (k) { WorktreeKind.Factory -> "factory"; WorktreeKind.Collaborator -> "users"; WorktreeKind.Worker -> "monitor"; else -> "git-branch" }

@Composable
private fun GroupRow(kind: WorktreeKind, count: Int, open: Boolean, dot: DsPanelState?, small: Boolean, indent: Dp, onToggle: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = if (small) DsDimens.HCtl else DsDimens.HRow)
            .combinedClickable(role = Role.Button, onClickLabel = if (open) "Close the group" else "Open the group", onClick = onToggle)
            .padding(start = indent, end = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon(kindIcon(kind), size = DsDimens.IconRow, tint = DsColors.T3)
        Text(kind.group, style = if (small) DsType.Label else DsType.SheetRow, color = DsColors.T2, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        dot?.let { DsStatusDot(it.dot, live = false) }
        Text("$count", style = DsType.Meta.merge(DsType.Figures))
        DsIcon(if (open) "chevron-down" else "chevron-right", size = DsDimens.IconSm, tint = DsColors.T3)
    }
}

/** One worktree's row: its branch (in a group, who it belongs to), its dot, its marks; a tap opens it, a long press its menu. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun WorktreeRowView(project: String, list: WorktreeList, t: Worktree, inGroup: Boolean, open: String?, dot: DsPanelState?, small: Boolean, indent: Dp, onAct: (WorktreeAct) -> Unit) {
    // The alias its menu was opened for (F30): shown only while this row is that worktree's.
    var menuFor by remember { mutableStateOf<String?>(null) }
    val menu = menuFor == t.alias
    val store = LocalWorktrees.current
    // Its menu opens: that one is read again, the menu drawn from the answer (F50).
    LaunchedEffect(menu) { if (menu) store?.one(project, t.alias) }
    // Its menu open as it leaves the list (removed elsewhere): the menu goes with the row, and says so (F71).
    val ctx = LocalContext.current
    val menuOpen by rememberUpdatedState(menu)
    DisposableEffect(t.alias) {
        onDispose { if (menuOpen && store != null && !worktreeUsable(store.view.value.lists[project], t.alias)) Toast.makeText(ctx.applicationContext, "The worktree ${t.name} is no longer there", Toast.LENGTH_LONG).show() }
    }
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val lit = t.alias == open
    val title = t.title(inGroup)
    Box {
        Row(
            Modifier.fillMaxWidth().heightIn(min = if (small) DsDimens.HCtl else DsDimens.HRow)
                .background(if (lit || pressed) DsColors.Selected else Color.Transparent, DsDimens.ShapeSheetRow)
                // A gone one opens nothing: its menu (Clean up) instead.
                .combinedClickable(interactionSource = src, indication = null, role = Role.Button, onLongClick = { menuFor = t.alias }, onLongClickLabel = "Worktree menu", onClick = { if (t.gone) menuFor = t.alias else onAct(WorktreeAct.Open(t.alias, project)) })
                .semantics { contentDescription = t.words }
                .padding(start = indent, end = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsIcon(if (inGroup) "git-branch" else kindIcon(t.kind), size = DsDimens.IconRow, tint = DsColors.T3)
            TitleAndMarks(title, t, if (t.gone) DsColors.T3 else if (lit) DsColors.T1 else DsColors.T2, dot, small, Modifier.weight(1f))
        }
        WorktreeMenu(project, list, t, menu, { menuFor = null }, onAct)
    }
}

/**
 * A row's title, its dot and the marks that fit beside the whole title (next-4.md E): short of room, ahead/behind goes
 * first, then the word "changed" (the number stays); after that the title is cut.
 */
@Composable
private fun TitleAndMarks(title: String, t: Worktree, color: Color, dot: DsPanelState?, small: Boolean, modifier: Modifier) {
    val measurer = rememberTextMeasurer()
    val style = DsType.Meta.merge(DsType.Figures)
    val titleStyle = if (small) DsType.Label else DsType.SheetRow
    BoxWithConstraints(modifier) {
        val density = LocalDensity.current
        val gap = with(density) { DsDimens.S2.roundToPx() }
        val dotW = if (dot != null) with(density) { (DsDimens.Dot + DsDimens.S2).roundToPx() } else 0
        val room = constraints.maxWidth - dotW
        val tw = remember(title, titleStyle) { measurer.measure(title, titleStyle, maxLines = 1).size.width }
        // Short of room (F80, every client): ahead/behind first, then the name down to RowNameKeep, only then "3 changed" is "3".
        val keep = with(density) { DsDimens.RowNameKeep.roundToPx() }
        val pick = t.fitMarks(tw.toFloat(), room.toFloat(), keep.toFloat(), gap.toFloat()) { m -> measurer.measure(m, style, maxLines = 1).size.width.toFloat() }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            // The name takes the room; the dot and the marks stand at the row's right end, as the PC's.
            Text(title, style = titleStyle, color = color, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            dot?.let { DsStatusDot(it.dot, live = false) }
            if (pick.isNotEmpty()) Text(pick, style = style, maxLines = 1, softWrap = false)
        }
    }
}

/** A worktree's menu (next-4.md E): Open, New chat, New terminal, Open in Files, Merge back…, Remove…, a factory's Open the run; a gone one has Clean up only. */
@Composable
fun WorktreeMenu(project: String, list: WorktreeList?, t: Worktree, open: Boolean, onClose: () -> Unit, onAct: (WorktreeAct) -> Unit) {
    DsMenu(open, onClose, title = t.name, description = t.line) {
        val go = { a: WorktreeAct -> onClose(); onAct(a) }
        if (t.gone) {
            DsMenuItem("Clean up", { go(WorktreeAct.Prune(project)) }, tick = false, icon = "trash")
            return@DsMenu
        }
        DsMenuItem("Open", { go(WorktreeAct.Open(t.alias, project)) }, tick = false, icon = "folder")
        DsMenuItem("New chat", { go(WorktreeAct.NewPane(t.alias, project, chat = true)) }, tick = false, icon = "message-square")
        DsMenuItem("New terminal", { go(WorktreeAct.NewPane(t.alias, project, chat = false)) }, tick = false, icon = "terminal")
        DsMenuItem("Open in Files", { go(WorktreeAct.Files(t.alias, project)) }, tick = false, icon = "folder")
        DsMenuSeparator()
        // Into the project's branch, always (F32).
        val why = t.mergeBackRefused(list?.branch)
        DsMenuItem("Merge back…", { go(WorktreeAct.MergeBack(project, t.branch.orEmpty(), list?.branch.orEmpty(), t.name, t.mergeNote)) }, tick = false, icon = "git-merge", unavailable = why != null, description = why)
        t.owner.runId?.takeIf { t.kind == WorktreeKind.Factory }?.let { id -> DsMenuItem("Open the run", { go(WorktreeAct.OpenRun(id)) }, tick = false, icon = "factory") }
        DsMenuSeparator()
        DsMenuItem("Remove…", { go(WorktreeAct.Remove(project, t.alias)) }, tick = false, danger = true, icon = "trash")
    }
}

/**
 * Clean up's question (F85, the web's cleanUp): one that alone holds commits, asked about it (the PC's own words);
 * several, one question listing each with what it holds, Clean up and lose them or Keep those ([worktreeCleanUpAlt]).
 */
fun worktreeCleanUpSpec(c: mv.obitech.crundi.api.model.WorktreeCleanUp): DsAskSpec = c.holding.singleOrNull()?.let { t ->
    DsAskSpec(title = "Clean up ${t.name}?", body = mv.obitech.crundi.api.model.worktreeCleanUpWords(t.loose), confirm = "Clean up", danger = true)
} ?: DsAskSpec(
    title = c.title, body = c.words, confirm = mv.obitech.crundi.api.model.WorktreeCleanUp.LOSE, danger = true,
    things = c.holding.map { it.name }, thingEnds = c.holding.map { it.heldWords },
)

/** Clean up's other answer when several hold commits: forget the rest only. */
fun worktreeCleanUpAlt(c: mv.obitech.crundi.api.model.WorktreeCleanUp): DsAskAlt? =
    if (c.holding.size > 1) DsAskAlt(mv.obitech.crundi.api.model.WorktreeCleanUp.KEEP) else null

/**
 * The branches New worktree offers as picks (F101, the web's): from git refs, those not checked out here nor in any
 * other folder, 12 at most, in the server's order.
 */
fun worktreeFreeBranches(refs: mv.obitech.crundi.api.model.GitRefs): List<String> =
    refs.branches.filter { !it.current && it.worktree == null }.map { it.name }.take(12)

/**
 * New worktree…: a branch (new or there), from HEAD or what is typed; the folder it gets shown under it. With [git],
 * the free branches as picks under Branch, read once as it opens (none, and nothing said, where they cannot be read).
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun NewWorktreeDialog(project: String, list: WorktreeList?, api: WorktreesApi, onMade: (Worktree) -> Unit, onDismiss: () -> Unit, git: mv.obitech.crundi.api.GitApi? = null) {
    var branch by remember { mutableStateOf("") }
    var picks by remember { mutableStateOf(emptyList<String>()) }
    LaunchedEffect(project, git) { if (git != null) runCatching { git.refs(project, null) }.onSuccess { picks = worktreeFreeBranches(it) } }
    var from by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    DsDialog({ if (!busy) onDismiss() }, "New worktree", description = "A folder of its own on another branch, for work beside the project. It opens like a project.") {
        DsFieldLabel("Branch")
        DsTextField(branch, { branch = it; error = null }, placeholder = "login-page", isError = error != null, errorText = error ?: "", mono = true)
        // Where it goes, by the folder rule, as the branch is typed.
        // In mono, as the web's .shl-wt-new__at; the root alone while nothing is typed. A refusal stands in its place.
        val root = list?.root?.takeIf { it.isNotEmpty() }
        val where = root?.let { r -> if (branch.isBlank()) "${r.trimEnd('/')}/" else worktreeFolderLine(r, branch, worktreesTaken(list)) }
        // What is wrong takes the folder line's place (the web's .ds-dlg__err over .ds-dlg__d).
        error?.let { DsFieldNote(it, bad = true, under = true) } ?: where?.let { DsFieldNote("In $it", mono = true, under = true) }
        // The free branches, right under Branch's line (the web's .shl-wt-new__chips, 4 apart): a press puts one in.
        if (picks.isNotEmpty()) androidx.compose.foundation.layout.FlowRow(
            Modifier.padding(top = DsDimens.S1).semantics { contentDescription = "Branches no folder has" },
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) { for (b in picks) DsChip(b, selected = false, onClick = { branch = b; error = null }, mono = true) }
        DsFieldLabel("From", Modifier.padding(top = DsDimens.S3))
        DsTextField(from, { from = it }, placeholder = "HEAD", mono = true)
        DsFieldNote("A branch, tag or commit; HEAD when empty", under = true)
        DsFoot { m ->
            DsButton("Cancel", onDismiss, m, variant = DsButtonVariant.Ghost, enabled = !busy)
            DsButton("Create", {
                if (branch.isBlank()) { error = "A branch name is needed"; return@DsButton }
                busy = true
                scope.launch {
                    runCatching { api.create(project, branch.trim(), from.trim().ifEmpty { null }) }
                        .onSuccess { busy = false; onMade(it) }
                        .onFailure { busy = false; error = errorText(it) }
                }
            }, m, variant = DsButtonVariant.Primary, icon = "git-branch", busy = busy)
        }
    }
}

/** The dialog's words above the list (the same as the PC's `wt_menu::remove_words`). */
fun worktreeRemoveWords(plan: WorktreeRemovePlan, name: String): String {
    if (!plan.can) return worktreeSentence(plan.reason ?: "It cannot be removed")
    // What is lost, said as what it is (F75), as the web's loseWords: changes, commits no branch holds, or both.
    val p = mutableListOf(plan.loseWords ?: if (plan.loses) "Its changes are lost: they are in no commit." else "The folder of $name is deleted; nothing in it is lost.")
    if (plan.skipped.isNotEmpty()) p += "Build folders go with it."
    // Closed panes of it and its stopped services go with it (what runs is a refusal, never said here).
    if (plan.closed > 0) p += "${plan.closed} closed chat${if (plan.closed == 1) " goes" else "s go"} with it."
    when (plan.services.size) { 0 -> {}; 1 -> p += "Its service ${plan.services[0]} is deleted."; else -> p += "Its ${plan.services.size} services are deleted: ${plan.services.joinToString(", ")}." }
    return p.joinToString(" ")
}

/** The list's one letter for a change, as git's (the PC's `wt_menu::letter`). */
fun worktreeLetter(status: String) = when (status) { "modified" -> "M"; "added" -> "A"; "deleted" -> "D"; "renamed", "copied" -> "R"; "untracked" -> "U"; "type-changed" -> "T"; else -> "!" }

/**
 * Remove…: what it would do, from the server, then Remove with the token; a plan out of date is shown again, the tick
 * off (F70). Refused: "Remove name", why, what is in the way, and Close (F69, F72). Gone meanwhile: said, Close (F76).
 */
@Composable
fun RemoveWorktreeDialog(project: String, alias: String, rowName: String?, api: WorktreesApi, store: WorktreesStore?, onDone: (String, Boolean) -> Unit, onDismiss: () -> Unit) {
    var plan by remember { mutableStateOf<WorktreeRemovePlan?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var branch by remember { mutableStateOf<Boolean?>(null) }
    var gone by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    DisposableEffect(alias) {
        val job = scope.launch { runCatching { api.removePlan(alias) }.onSuccess { plan = it; branch = it.branchTick?.second }.onFailure { error = errorText(it) } }
        onDispose { job.cancel() }
    }
    val p = plan
    // Its name from its row, else the plan's branch; never its alias.
    val name = rowName ?: p?.branch ?: "this worktree"
    // Its list read again without it (removed elsewhere) while the dialog is open: said as it goes, not sending (F76).
    val lists = store?.view?.collectAsState()?.value?.lists
    if (gone == null && !busy && lists != null && !worktreeUsable(lists[project], alias) && lists[project]?.worktrees?.none { it.alias == alias } == true) gone = worktreeGoneWords(name)
    if (p == null && gone == null) {
        // Close alone has the focus (F102).
        if (error != null) DsDialog(onDismiss, "Remove $name?") {
            DsAlertLine(DsAlertTone.Bad, error!!)
            val close = remember { androidx.compose.ui.focus.FocusRequester() }
            DsFoot { m -> LaunchedEffect(Unit) { runCatching { close.requestFocus() } }; DsButton("Close", onDismiss, m.focusRequester(close)) }
        }
        return
    }
    val spec = when {
        gone != null -> DsAskSpec(title = "Remove $name", body = gone!!, confirm = "", cancel = "Close", closeOnly = true)
        !p!!.can -> worktreeRefusedSpec(p, name)
        else -> worktreeRemoveSpec(p, name)
    }
    DsAsk(spec, onOk = {
        val q = plan ?: return@DsAsk
        if (!q.can || gone != null) { onDismiss(); return@DsAsk }
        busy = true
        scope.launch {
            try {
                val went = api.remove(alias, q, branch == true)
                store?.changed(project)
                onDone(name, went)
            } catch (e: ApiException) {
                val code = e.body?.str("code")
                when {
                    // Not there: removed meanwhile, or its folder gone (the server's words say which).
                    code == "not-found" || code == "gone" -> { gone = if (lists?.get(project)?.worktrees?.any { it.alias == alias && it.gone } == true) worktreeSentence(errorText(e)) else worktreeGoneWords(name); error = null; store?.changed(project) }
                    // Out of date: what it would do now, in place, the tick off (F70).
                    else -> WorktreesApi.staleList(e)?.let { plan = it; branch = false; error = "This changed since you were asked. Check it again" } ?: run { error = errorText(e) }
                }
            } catch (e: Exception) { error = errorText(e) }
            busy = false
        }
    }, onCancel = onDismiss, busy = busy, error = error.takeIf { gone == null }, icon = if (p?.can == true && gone == null) "trash" else null, extra = p?.branchTick?.takeIf { p.can && gone == null }?.let { (words, _) ->
        @Composable { DsCheckbox(branch == true, { branch = it }, label = words) }
    })
}

/** A Remove whose worktree went meanwhile (F76). */
fun worktreeGoneWords(name: String) = "$name is no longer there: it was removed meanwhile."

/** A refused Remove (F69, F72), as the web's: "Remove name" with no question mark, why, what is in the way, Close. */
fun worktreeRefusedSpec(p: WorktreeRemovePlan, name: String) = DsAskSpec(
    title = "Remove $name", body = worktreeRemoveWords(p, name), confirm = "", cancel = "Close", closeOnly = true, things = p.busy.map { it.words },
)

/** Remove's question: what is lost, listed, and the action. */
fun worktreeRemoveSpec(p: WorktreeRemovePlan, name: String) = DsAskSpec(
    title = "Remove $name?", body = worktreeRemoveWords(p, name),
    confirm = if (p.loses) "Remove and lose them" else "Remove", danger = true,
    files = p.changes.map { DsAskFile(it.words, letter = worktreeLetter(it.status)) } + p.ignoredWords.map { DsAskFile(it, letter = "!") } + p.skipped.map { DsAskFile(it.file, size = worktreeSize(it.bytes)) },
    moreFiles = p.moreChanges + p.moreIgnored,
    commits = p.loose.map { DsAskCommit(it.short, it.words) }, moreCommits = p.moreLoose,
)

/** A group's dot is its strongest member's: needs you, then working, waiting, running. */
private val STRONGEST = listOf(DotState.NeedsInput, DotState.Error, DotState.Working, DotState.Waiting, DotState.Running)
