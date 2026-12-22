package mv.obitech.crundi.ui.nav

import androidx.compose.runtime.staticCompositionLocalOf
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

    /** True for an area's front page: the shell shows its top bar and tabs there and nowhere else. */
    fun isAreaRoot(route: String?): Boolean = route != null && (Area.byKey(route)?.tab == true || ShellTabs.all.any { it.route == route })
}

/**
 * Moving round the app. Get it with LocalNavigator.current. Usage is not a screen of its own (F342): a link to it
 * ("/?tab=usage") opens the meters sheet over what is shown ([openUsage]), the one usage view, as the top bar's
 * meters do and the web's usage dialog does.
 */
class Navigator(private val nav: NavHostController?, private val openUsage: () -> Unit = {}) {
    /** Go to an area's front page, as tapping its tab does (one entry per area, state kept). */
    fun area(area: Area) {
        if (area == Area.Usage) { openUsage(); return }
        val n = nav ?: return
        n.navigate(area.key) {
            popUpTo(n.graph.findStartDestination().id) { saveState = true }
            launchSingleTop = true
            restoreState = true
        }
    }

    /** Open a route on top of the current one. */
    fun to(route: String) {
        if (route == Area.Usage.key) { openUsage(); return }
        nav?.navigate(route) { launchSingleTop = true }
    }

    fun chat(chatId: String, card: String? = null) = to(Routes.chat(chatId, card))

    fun back(): Boolean = nav?.popBackStack() ?: false

    companion object {
        /** For tests and previews: goes nowhere. */
        val None = Navigator(null)
    }
}

val LocalNavigator = staticCompositionLocalOf { Navigator.None }

/**
 * Turning a server path (what notifications, live cards and bubbles carry)
 * into a route. Unknown paths give null: the app just opens.
 */
object DeepLinks {
    private val chat = Regex("^/chat/([A-Za-z0-9_-]{1,80})/?$")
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

    /** Open [path] in the app: its route, and for a widget link the Widgets tab told which widget. */
    fun open(path: String?): String? {
        widget(path)?.let { mv.obitech.crundi.ui.panels.WidgetsTabBus.open(it.id, it.project) }
        return route(path)
    }
}
