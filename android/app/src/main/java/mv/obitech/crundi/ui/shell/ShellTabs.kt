package mv.obitech.crundi.ui.shell

import mv.obitech.crundi.ui.nav.Routes
import mv.obitech.crundi.ui.operations.SettingsPage

/** The two groups of tabs (Layout › Tabs): the project's tools, then "This server"'s. */
enum class TabGroup { Project, Server }

/**
 * One tab of the shell, as the web's tab bar has it (3.5): its key, label and icon, its group, and where it
 * goes, an [area]'s front page or a [route] (Homepool and Workers are Settings pages on Android, Q9d, so the
 * two clients list the same tabs). [global] tabs show with no project chosen, as the web's GLOBAL_TABS.
 */
data class ShellTab(val key: String, val label: String, val icon: String, val group: TabGroup, val global: Boolean, val area: Area? = null, val route: String? = null) {
    /** The route this tab opens. */
    val target: String get() = route ?: area!!.key
}

object ShellTabs {
    private fun a(area: Area, group: TabGroup) = ShellTab(area.key, area.label, area.icon, group, area.global, area = area)

    val Workbench = a(Area.Workbench, TabGroup.Project)
    val Git = a(Area.Git, TabGroup.Project)
    val Kanban = a(Area.Kanban, TabGroup.Project)
    val Homepool = ShellTab("homepool", "Homepool", "homepool", TabGroup.Server, true, route = SettingsPage.Homepool.route)
    val Workers = ShellTab("workers", "Workers", "workers", TabGroup.Server, true, route = SettingsPage.Workers.route)

    /** Every tab in the web's order: Workbench to Schedule, then Services to Settings. */
    val all: List<ShellTab> = listOf(
        Workbench, Git, a(Area.Files, TabGroup.Project), Kanban, a(Area.Notes, TabGroup.Project), a(Area.MindMap, TabGroup.Project),
        a(Area.Media, TabGroup.Project), a(Area.Panels, TabGroup.Project), a(Area.Factories, TabGroup.Project), a(Area.Schedules, TabGroup.Project),
        a(Area.Services, TabGroup.Server), a(Area.Docker, TabGroup.Server), Homepool, Workers, a(Area.Browsers, TabGroup.Server),
        a(Area.Info, TabGroup.Server), a(Area.Secrets, TabGroup.Server), a(Area.Settings, TabGroup.Server),
    )

    /**
     * Not a collaborator's (the web's COLLAB_HIDDEN_TABS): the server refuses them anyway, so they are not shown a door
     * that opens onto a refusal. Settings stays on Android: it holds this phone's own settings (SettingsKnow.has).
     */
    val collabHidden: Set<String> = setOf("secrets", "schedules", "docker", "homepool", "workers", "info", "panels", "factories", "notes")

    /** The tabs shown: every one with a project open, else only the global ones (as today); a [collaborator] has fewer. */
    fun shown(hasProject: Boolean, collaborator: Boolean = false): List<ShellTab> = all.filter { (hasProject || it.global) && !(collaborator && it.key in collabHidden) }

    /** [route] is on a tab a collaborator does not have: they are taken to the Workbench. */
    fun hiddenFrom(route: String?): Boolean = of(route)?.key in collabHidden

    /**
     * Where a [collaborator] standing on [route] is taken (the web's applyRoleToUi): from a tab that is not theirs to the
     * Workbench, from a page of Settings that is the owner's to their own Settings list; null where they stay.
     */
    fun collabLanding(collaborator: Boolean, route: String?): Area? = when {
        !collaborator || route == null -> null
        hiddenFrom(route) -> Area.Workbench
        SettingsPage.byRoute(route)?.let { it !in mv.obitech.crundi.ui.operations.SettingsKnow.COLLABORATOR_PAGES } == true -> Area.Settings
        else -> null
    }

    /** The phone's bottom bar holds these three tabs (and Inbox, More); the More sheet lists the rest. */
    val inBottomBar: Set<String> = setOf(Workbench.key, Kanban.key, Git.key)

    /** The More sheet's tabs: every shown tab not in the bottom bar, by group. */
    fun more(hasProject: Boolean, collaborator: Boolean = false): List<ShellTab> = shown(hasProject, collaborator).filter { it.key !in inBottomBar }

    /** The tab a route belongs to: an area's, or Homepool's and Workers' pages. */
    fun of(route: String?): ShellTab? {
        if (route == null) return null
        all.firstOrNull { it.route != null && (route == it.route || route.startsWith(it.route + "/")) }?.let { return it }
        val area = Routes.areaOf(route) ?: return null
        return all.firstOrNull { it.area == area }
    }

    /** The count or dot a tab carries (Factories and Secrets counts; Settings' update, -1), from ShellData.tabBadges. */
    fun mark(tab: ShellTab, data: ShellData): Int =
        // An update is the owner's to install: a collaborator's Settings carries no dot for it.
        if (data.confined && tab.key == "settings") 0 else data.tabBadges[tab.key] ?: 0
}
