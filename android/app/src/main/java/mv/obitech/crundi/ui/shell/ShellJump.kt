package mv.obitech.crundi.ui.shell

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.ds.DsJumpGroup
import mv.obitech.crundi.ui.ds.DsJumpItem
import mv.obitech.crundi.ui.ds.DsJumpSheet
import mv.obitech.crundi.ui.ds.dsProjectLetters
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.planning.KanbanOpen
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workbench.LocalWorkbench
import mv.obitech.crundi.ui.workbench.LocalWorkbenchStore
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.paneHead
import mv.obitech.crundi.ui.workbench.paneIcon
import mv.obitech.crundi.ui.workbench.parkedWhy

/*
 * The jump list (3.9, Q5): one list, grouped, filtered as you type. Panels open in this project, chats and
 * terminals of every project not open here (live first, then parked), this project's Kanban cards (fetched once when the list opens), projects,
 * and tabs. With nothing typed: the last five places gone to, then the open panels. Nothing on the server
 * changes; the list is made from what the app already holds.
 */

/** The last places gone to from the jump list, newest first (in memory, while the app lives). */
object JumpRecent {
    val items = mutableStateListOf<DsJumpItem>()
    fun went(item: DsJumpItem) {
        items.removeAll { it.key == item.key }
        items.add(0, item.copy(key = item.key))
        while (items.size > 5) items.removeAt(items.lastIndex)
    }
}

/** The jump list over the app, with what each item does when chosen. */
@Composable
fun ShellJumpRoute(data: ShellData, onTab: (ShellTab) -> Unit, onDismiss: () -> Unit) {
    val services = LocalAppServices.current
    val nav = LocalNavigator.current
    val wb = LocalWorkbench.current
    val kept = LocalWorkbenchStore.current
    val state by services.api.events.state.collectAsStateWithLifecycle(initialValue = null)
    var cards by remember { mutableStateOf<List<DsJumpItem>>(emptyList()) }
    val project = data.currentProject
    LaunchedEffect(project) {
        if (project == null) return@LaunchedEffect
        runCatching { services.api.kanban.board(project) }.getOrNull()?.let { b ->
            cards = b.tasks.filter { !it.deleted }.map { t -> DsJumpItem("card:" + t.id, "kanban", t.title, columnName(t.status)) }
        }
    }
    val panes = wb?.panes()?.values?.toList().orEmpty()
    val groups = jumpGroups(panes, state?.terminals.orEmpty(), cards, data.projects, project, ShellTabs.shown(project != null, data.confined))
    val panels = groups.first { it.name == "Panels" }.items
    DsTheme {
        // Nothing typed: the last places gone to, then the open panels.
        // A tab gone to before that is not this person's (the owner's visit on this phone) is left out.
        val recent = JumpRecent.items.filter { !(data.confined && it.key.startsWith("tab:") && it.key.removePrefix("tab:") in ShellTabs.collabHidden) }
        DsJumpSheet(groups, empty = listOf(DsJumpGroup("Recent", recent), DsJumpGroup("Panels", panels.filter { p -> recent.none { it.key == p.key } })), onGo = { item ->
            onDismiss()
            JumpRecent.went(item)
            val (kind, id) = item.key.substringBefore(':') to item.key.substringAfter(':')
            when (kind) {
                "panel" -> {
                    nav.area(Area.Workbench)
                    panes.firstOrNull { it.key == id }?.let { v -> wb?.focus(v); wb?.reveal = v.key }
                }
                "chat" -> {
                    val p = state?.terminals?.firstOrNull { it.id == id }
                    val pane = panes.firstOrNull { it.paneId == id }
                    if (pane != null) { nav.area(Area.Workbench); wb?.focus(pane); wb?.reveal = pane.key }
                    else {
                        if (p != null && p.project.isNotEmpty() && p.project != project) {
                            // A terminal of another project: that project's workbench opens on it, not on the panel left there.
                            if (!p.isChat && p.paneKind != "ui") kept.setShown(p.project, "t:$id")
                            services.shell.selectProject(p.project)
                        }
                        // A chat opens on its own page; a terminal is a pane of its project's workbench.
                        if (p == null || p.isChat || p.paneKind == "ui") nav.chat(id) else { nav.area(Area.Workbench); wb?.reveal = "t:$id" }
                    }
                }
                "card" -> { KanbanOpen.taskId = id; nav.area(Area.Kanban) }
                "project" -> { services.shell.selectProject(id); nav.area(Area.Workbench) }
                "tab" -> ShellTabs.all.firstOrNull { it.key == id && !(data.confined && id in ShellTabs.collabHidden) }?.let(onTab)
            }
        }, onDismiss = onDismiss)
    }
}

/**
 * The jump list's groups, as the web's shlJumpItems: the open panels of this project (each with its header's
 * icon and kind: Chat, Terminal, why a parked pane closed, nothing for New panel, the header's kind or
 * "Panel" for the rest); the chats and terminals of every project that are not open here (live, then parked),
 * each with its project's name and state; this project's cards with their column; the projects ("Open" for
 * the one open); and the tabs ("This server" for the machine's).
 */
internal fun jumpGroups(
    panes: List<PaneView>,
    terminals: List<Pane>,
    cards: List<DsJumpItem>,
    projects: List<ProjectSummary>,
    current: String?,
    tabs: List<ShellTab>,
): List<DsJumpGroup> {
    val panels = panes.map { v ->
        val kind = when (v.kind) {
            PaneKind.Chat -> "Chat"
            PaneKind.Terminal -> "Terminal"
            PaneKind.Pending -> ""
            PaneKind.Parked -> parkedWhy(v.pane?.reason)
            else -> paneHead(v).kind ?: "Panel"
        }
        DsJumpItem("panel:" + v.key, paneHead(v).icon, v.title, kind)
    }
    val inGrid = panes.mapNotNull { it.paneId }.toSet()
    fun projectName(alias: String) = projects.firstOrNull { it.alias.equals(alias, ignoreCase = true) }?.name ?: alias
    val chats = terminals.filter { it.id !in inGrid }
        .sortedBy { if (it.isParked) 1 else 0 }
        .map { t ->
            val isChat = t.isChat || t.paneKind == "ui"
            val title = t.label.ifEmpty { if (isChat) "Chat" else "Terminal" }
            // Its own icon before the title when it has one (3.13), else its kind's.
            DsJumpItem("chat:" + t.id, paneIcon(t, if (isChat) "message-square" else "terminal"), title, projectName(t.project) + " \u00b7 " + jumpWord(t), match = title + " " + projectName(t.project))
        }
    val projectItems = projects.map { p -> DsJumpItem("project:" + p.alias, "folder", p.name, if (p.alias == current) "Open" else "", match = p.name + " " + p.alias, picture = p.icon, letters = dsProjectLetters(p.name)) }
    val tabItems = tabs.map { t -> DsJumpItem("tab:" + t.key, t.icon, t.label, if (t.group == TabGroup.Server) "This server" else "", match = t.label) }
    return listOf(
        DsJumpGroup("Panels", panels),
        DsJumpGroup("Chats", chats),
        DsJumpGroup("Cards", cards),
        DsJumpGroup("Projects", projectItems),
        DsJumpGroup("Tabs", tabItems),
    )
}

/** A chat's or terminal's state in the jump list (the web's): why it was parked, Exited, Needs input, Working, Waiting, Running, or Idle. */
internal fun jumpWord(t: Pane): String = when {
    t.isParked -> parkedWhy(t.reason)
    t.status == "exited" -> "Exited"
    else -> when (t.agentState ?: "running") {
        "needs-input" -> "Needs input"
        "working" -> "Working"
        "waiting" -> "Waiting"
        "running" -> "Running"
        else -> "Idle"
    }
}

private fun columnName(status: String): String = when (status) {
    "backlog" -> "Backlog"
    "todo" -> "To do"
    "in_progress" -> "In progress"
    "done" -> "Done"
    else -> status
}
