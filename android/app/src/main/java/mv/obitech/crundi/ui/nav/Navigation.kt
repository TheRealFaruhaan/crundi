package mv.obitech.crundi.ui.nav

import androidx.compose.runtime.staticCompositionLocalOf
import androidx.navigation.NavGraph
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import java.net.URLDecoder
import java.net.URLEncoder
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.planning.FactoryRoutes
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.ShellTabs

/**
 * Route names. An area's front page is its key ("files"). Everything under
 * an area starts with that key and a slash ("files/view?path=..."), so the
 * shell can tell which tab is current from any route. Each area package
 * declares its own detail routes in its own Routes object; only the few that
 * other parts of the app open live here.
 */
object Routes {
    /** One chat, full screen. Opened by notifications, live cards, the approvals list and other areas. */
    const val CHAT = "chats/chat/{chatId}?card={card}"
    /** [card]: a factory card in the Director's band to bring into view (a waiting item's id or token). */
    fun chat(chatId: String, card: String? = null) = "chats/chat/" + URLEncoder.encode(chatId, "UTF-8") + (if (card.isNullOrEmpty()) "" else "?card=" + URLEncoder.encode(card, "UTF-8"))

    /** The "things waiting on you" list behind the top bar's counter (owned by ui.chats). */
    const val APPROVALS = "chats/approvals"

    /** Crundi's inbox (ui.inbox): its threads, from the drawer's envelope. */
    const val INBOX = "inbox"
    fun inbox() = INBOX

    /**
     * One inbox thread as a conversation, at item [open] if given. A
     * notification may know only the item: [key] empty, the screen asks the
     * server for the item's thread.
     */
    const val INBOX_THREAD = "inbox/thread?key={key}&open={open}"
    fun inboxThread(key: String?, open: String? = null): String {
        val q = listOfNotNull(key?.takeIf { it.isNotEmpty() }?.let { "key=" + enc(it) }, open?.takeIf { it.isNotEmpty() }?.let { "open=" + enc(it) })
        return "inbox/thread" + if (q.isEmpty()) "" else "?" + q.joinToString("&")
    }
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    /** The area a route belongs to, or null. */
    fun areaOf(route: String?): Area? = Area.byKey(route?.substringBefore('/')?.substringBefore('?'))

    /** True for an area's front page, and the Inbox, which the phone's bottom bar has: the shell shows its top bar and tabs there and nowhere else. */
    fun isAreaRoot(route: String?): Boolean = route != null && (Area.byKey(route)?.tab == true || route == INBOX || ShellTabs.all.any { it.route == route })
}

/**
 * Moving round the app. Get it with LocalNavigator.current. Usage is not a screen of its own (F342): a link to it
 * ("/?tab=usage") opens the meters sheet over what is shown ([openUsage]), the one usage view, as the top bar's
 * meters do and the web's usage dialog does.
 */
class Navigator(private val nav: NavHostController?, private val openUsage: () -> Unit = {}) {
    /**
     * Set by a screen that may hold what could not be saved (the factory editor) while it is shown: anything that opens
     * something else in its place (a notification, the jump list, a card) goes through it, and it says whether and when
     * to go on.
     */
    var gate: ((go: () -> Unit) -> Unit)? = null
    private fun leaving(go: () -> Unit) { gate?.invoke(go) ?: go() }

    /** Go to an area's front page, as tapping its tab does (one entry per area, state kept). */
    fun area(area: Area) {
        if (area == Area.Usage) { openUsage(); return }
        tab(area.key)
    }

    /**
     * Show a tab's page ([route]: an area's key, or Homepool's and Workers' pages), as tapping it in the bar or the
     * rail does: one entry per tab, its own state kept. What was opened over the tab one is on and is not that tab's
     * (the Inbox, App settings, a notification's chat) goes first, unsaved: a tab's saved state is only its own, so
     * what was tapped is always what shows (card bb9d07a541a4907e: the Inbox, saved under the Workbench and restored
     * with it, made the Workbench tab do nothing). The start (the Workbench) is never popped, so its state is its own
     * entry's: nothing saved under its id is ever restored over it.
     */
    fun tab(route: String) {
        val n = nav ?: return
        leaving { tabNow(n, route) }
    }

    /** [tab], the leave check already asked. */
    private fun tabNow(n: NavHostController, route: String) {
        repeat(overlaysOver(routes(n))) { n.popBackStack() }
        val start = n.graph.findStartDestination()
        n.navigate(route) {
            popUpTo(start.id) { saveState = true }
            launchSingleTop = true
            restoreState = start.route != route
        }
    }

    /** The Inbox, a place of its own: opened over the tab one is on (back goes there); already open, back to its list. */
    fun inbox() {
        val n = nav ?: return
        leaving {
            val st = routes(n)
            if (st.contains(Routes.INBOX)) { n.popBackStack(Routes.INBOX, inclusive = false); return@leaving }
            // A thread opened by itself (a notification): the list in its place.
            var top = st.size - 1
            while (top > 0 && isInbox(st[top])) { n.popBackStack(); top-- }
            n.navigate(Routes.INBOX) { launchSingleTop = true }
        }
    }

    /** The Inbox's own close (its x): back to the tab it was opened over. False when it is not open. */
    fun closeInbox(): Boolean {
        val n = nav ?: return false
        val st = routes(n)
        val at = st.indexOfFirst { isInbox(it) }
        if (at <= 0) return false
        repeat(st.size - at) { n.popBackStack() }
        return true
    }

    /**
     * Follow a link (a notification, an Inbox item, a link in a chat, a waiting card): the one way in from outside
     * (F26). A tab's own page is a tab change ([tab]); a page of another tab's (a Settings page from Kanban) is that
     * tab, then the page on it, so it is never left over the tab one was on; the Inbox is [inbox]; anything that is
     * no tab's (a chat, the approvals) opens over what is shown ([to]).
     */
    fun open(route: String) {
        if (route == Area.Usage.key) { openUsage(); return }
        val n = nav ?: return
        if (route == Routes.INBOX) { inbox(); return }
        if (isInbox(route)) {
            // A thread over a thread: one thread at a time, its list under it when it was open.
            leaving {
                var st = routes(n)
                while (st.size > 1 && isInbox(st.last()) && st.last() != Routes.INBOX) { n.popBackStack(); st = routes(n) }
                n.navigate(route) { launchSingleTop = true }
            }
            return
        }
        val tab = ShellTabs.of(route)
        if (tab == null) { to(route); return }
        if (route == tab.target) { tab(route); return }
        // The tab, then its page: one move, so the leave check (the factory editor's) is asked once for both (F51).
        leaving {
            val here = routes(n)
            if (currentTab(here) != tab || overlaysOver(here) > 0) tabNow(n, tab.target)
            n.navigate(route) { launchSingleTop = true }
            linked = n.currentBackStackEntry?.id
        }
    }

    /**
     * The page a link last opened on a tab (a factory's run, a file), while it is still on top: a project change that
     * comes with it (the link's project) keeps it (F46). Anything else on top, and it is forgotten ([stackChanged]).
     */
    private var linked: String? = null

    /** The back stack changed: a page a link opened is no longer kept from a project change once another is on top. */
    fun stackChanged() {
        val n = nav ?: return
        if (linked != null && n.currentBackStackEntry?.id != linked) linked = null
    }

    /**
     * The project shown changed from [from]: what the project's tabs kept of the old one (an open file, a card) is
     * dropped, so a tab tapped next opens at its own page, not at the old project's file (F34). Never what a person
     * just opened (F46):
     * - no project before (the saved one arriving as the app starts, after a notification opened a page): nothing;
     * - on the tab one is on, only its own pages directly over its page (a file, a card, a git page), and only when
     *   nothing else is over them: a chat, the Inbox, Approvals, Settings or another tab's page stays, and so does
     *   everything under it;
     * - a page a link opened with the change (the link's project) stays.
     * What the other project tabs saved when they were left is dropped in every case but the first.
     */
    fun projectChanged(from: String?) {
        val n = nav ?: return
        if (from == null) return
        val st = routes(n)
        val root = tabRootAt(st)
        val tab = ShellTabs.of(st.getOrNull(root))
        if (tab?.group == mv.obitech.crundi.ui.shell.TabGroup.Project && root > 0) {
            val above = (root + 1 until st.size)
            val own = above.all { ShellTabs.of(st[it]) == tab && !isInbox(st[it]) }
            val keep = linked != null && n.currentBackStack.value.filter { it.destination !is NavGraph }.drop(root + 1).any { it.id == linked }
            if (own && !keep) repeat(st.size - 1 - root) { n.popBackStack() }
        }
        linked = null
        for (t in ShellTabs.all) if (t.group == mv.obitech.crundi.ui.shell.TabGroup.Project && t.target !in routes(n)) runCatching { n.clearBackStack(t.target) }
    }

    /** Open a route on top of the current one (a screen's own detail: a card, a file, a run). A link from outside goes through [open]. */
    fun to(route: String) {
        if (route == Area.Usage.key) { openUsage(); return }
        val n = nav ?: return
        leaving { n.navigate(route) { launchSingleTop = true } }
    }

    fun chat(chatId: String, card: String? = null) = to(Routes.chat(chatId, card))

    fun back(): Boolean = nav?.popBackStack() ?: false

    companion object {
        /** For tests and previews: goes nowhere. */
        val None = Navigator(null)

        /** The back stack's routes, bottom first (the graph itself left out). */
        private fun routes(n: NavHostController): List<String?> = n.currentBackStack.value.filter { it.destination !is NavGraph }.map { it.destination.route }

        private fun isInbox(route: String?) = route == Routes.INBOX || route?.startsWith(Routes.INBOX + "/") == true

        /** A tab's own page: an area's front page, or a tab that is a page (Homepool, Workers). */
        private fun isTabRoot(route: String?) = route != null && ShellTabs.all.any { it.target == route }

        /**
         * Where the tab one is on starts: the lowest tab page above the start (a link once put another tab's page
         * over it, F26), else the start.
         */
        private fun tabRootAt(routes: List<String?>): Int = (1 until routes.size).firstOrNull { isTabRoot(routes[it]) } ?: 0

        /** The tab one is on. */
        private fun currentTab(routes: List<String?>) = ShellTabs.of(routes.getOrNull(tabRootAt(routes)))

        /**
         * How many routes at the top of [routes] (bottom first) are not the current tab's own: everything from the first
         * route above the tab's page that belongs to another tab, or to none (the Inbox, a chat, App settings over the
         * Workbench). The tab's own details above its page (a Kanban card) stay; they are its state.
         */
        fun overlaysOver(routes: List<String?>): Int {
            if (routes.isEmpty()) return 0
            val root = tabRootAt(routes)
            val tab = ShellTabs.of(routes[root])
            val foreign = (root + 1 until routes.size).firstOrNull { ShellTabs.of(routes[it]) != tab || isInbox(routes[it]) } ?: return 0
            return routes.size - foreign
        }
    }
}

val LocalNavigator = staticCompositionLocalOf { Navigator.None }

/**
 * Turning a server path (what notifications, live cards and bubbles carry)
 * into a route. Unknown paths give null: the app just opens.
 */
object DeepLinks {
    private val chat = Regex("^/chat/([A-Za-z0-9_-]{1,80})/?$")

    /** The chat a link opened last, until the shell has opened its folder (CrundiApp). */
    val linkedChat = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)
    private val factoryRun = Regex("^/factories/run/([A-Za-z0-9_-]{1,80})/?$")
    private val inbox = Regex("^/inbox(?:/([A-Za-z0-9_.:-]{1,120}))?/?$")
    private val inboxThreadKey = Regex("^[A-Za-z0-9_.:@-]{1,200}$")

    fun route(path: String?): String? {
        if (path.isNullOrEmpty() || !path.startsWith("/") || path.startsWith("//")) return null
        chat.find(path)?.let { return Routes.chat(it.groupValues[1]) }
        // "/factories/run/<id>": a factory run's live graph (the bubble's "Part of a factory · Open the live graph").
        factoryRun.find(path)?.let { return FactoryRoutes.run(it.groupValues[1]) }
        // "/approvals": what is waiting on the owner (a kid-mode question from the phone's notification).
        if (path.substringBefore('?').trimEnd('/') == "/approvals") return Routes.APPROVALS
        // "/inbox", "/inbox?thread=<key>", "/inbox/<id>?thread=<key>": Crundi's inbox, at
        // that thread and item (a notification that carries inboxThread / inboxId).
        inbox.find(path.substringBefore('?'))?.let { m ->
            val id = m.groupValues[1]
            val thread = path.substringAfter('?', "").split('&').firstOrNull { it.startsWith("thread=") }
                ?.let { runCatching { URLDecoder.decode(it.removePrefix("thread="), "UTF-8") }.getOrNull() }
                ?.takeIf { inboxThreadKey.matches(it) }
            return if (id.isEmpty() && thread == null) Routes.inbox() else Routes.inboxThread(thread, id)
        }
        // "/settings/voice": one of the Settings tab's pages (the phone's Voice settings links to Cru's).
        SettingsPage.byRoute(path.removePrefix("/").removeSuffix("/"))?.let { return it.route }
        // "/?widget=<id>[&project=<alias>]": the Widgets tab at that widget (the compact page's openMain; [widget]).
        if (widget(path) != null) return Area.Panels.key
        // "/#git-open=…": a file's history, blame or change in the Git tab (a file open in a bubble; [git]).
        if (gitAsk(path) != null) return Area.Git.key
        // "/?tab=services" and the like: the desktop's own way to point at a tab.
        val tab = path.substringAfter('?', "").split('&').firstOrNull { it.startsWith("tab=") }?.removePrefix("tab=")
        Area.byKey(tab)?.let { return it.key }
        return null
    }

    private val widgetId = Regex("^[A-Za-z0-9_.-]{1,80}$")

    /** The widget a "/?widget=<id>[&project=<alias>]" link points at, for the Widgets tab to select; null for any other link. */
    fun widget(path: String?): mv.obitech.crundi.ui.panels.WidgetAsk? {
        if (path.isNullOrEmpty() || !path.startsWith("/") || path.startsWith("//")) return null
        val q = path.substringAfter('?', "").split('&').associate { kv ->
            kv.substringBefore('=') to (runCatching { URLDecoder.decode(kv.substringAfter('=', ""), "UTF-8") }.getOrNull() ?: "")
        }
        val id = q["widget"]?.takeIf { widgetId.matches(it) } ?: return null
        return mv.obitech.crundi.ui.panels.WidgetAsk(id, q["project"]?.ifEmpty { null })
    }

    private const val GIT = "/#git-open="
    private fun coded(s: String) = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")
    /** The web's own link to a file in the Git tab: `/#git-open=<project>&<path>&<view>&<repo>&<file>`, each encoded, the last two for the web alone. */
    fun git(project: String, path: String, view: String): String = GIT + listOf(project, path, view, "", "").joinToString("&", transform = ::coded)
    /** The project, the file and its view that such a link names; null for any other. */
    fun gitAsk(path: String?): Triple<String, String, String>? {
        val p = path?.takeIf { it.startsWith(GIT) }?.removePrefix(GIT)?.split('&')?.takeIf { it.size == 5 } ?: return null
        val (project, file, view) = runCatching { p.map { URLDecoder.decode(it.replace("+", "%2B"), "UTF-8") } }.getOrNull() ?: return null
        return if (project.isEmpty() || file.isEmpty()) null else Triple(project, file, view.ifEmpty { "history" })
    }

    /** Open [path] in the app: its route, and for a link to a widget or a file's history the tab told which. */
    fun open(path: String?): String? {
        // A chat opened from outside (a bubble's Open in Crundi, a notification): its worktree opens with it (F36).
        path?.let { chat.find(it) }?.let { linkedChat.value = it.groupValues[1] }
        gitAsk(path)?.let { (project, file, view) -> mv.obitech.crundi.ui.workspace.git.GitOpen.open(project, file, view) }
        widget(path)?.let { mv.obitech.crundi.ui.panels.WidgetsTabBus.open(it.id, it.project) }
        return route(path)
    }
}
