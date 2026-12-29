package mv.obitech.crundi.ui.nav

import androidx.activity.ComponentActivity
import androidx.compose.material3.Text
import androidx.compose.runtime.remember
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.navigation.NavGraph
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.ShellTabs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F26: a link (a notification, an Inbox item, a link in a chat) to another tab's page left the tab one was on stuck
 * on that page: tapped, it showed the linked page for ever. On the real NavHost with the real Navigator and the
 * app's routes: a link goes through [Navigator.open], and after any link from any tab, every tab tapped shows itself.
 * Also F34: a notification's Inbox over an open thread is one Inbox, and another project leaves no old file in Files.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp")
class NavigatorLinksTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private lateinit var host: NavHostController
    private lateinit var nav: Navigator

    private val voice = SettingsPage.byRoute("settings/voice")?.route ?: SettingsPage.Device.route
    private val file = "files/view?path={path}"

    private fun start() {
        compose.setContent {
            val h = rememberNavController()
            host = h
            nav = remember(h) { Navigator(h) }
            NavHost(h, Area.Workbench.key) {
                for (t in ShellTabs.all) composable(t.target) { Text("Tab " + t.key) }
                if (ShellTabs.all.none { it.target == voice }) composable(voice) { Text("A Settings page") }
                composable(file) { Text("A file") }
                composable(Routes.INBOX) { Text("Inbox list") }
                composable(Routes.INBOX_THREAD) { Text("Inbox thread") }
                composable(Routes.CHAT) { Text("A chat") }
            }
        }
        compose.waitForIdle()
    }

    private fun act(f: () -> Unit) { compose.runOnUiThread(f); compose.waitForIdle() }
    private val here: String? get() = host.currentDestination?.route
    private val stack: List<String?> get() = host.currentBackStack.value.filter { it.destination !is NavGraph }.map { it.destination.route }

    /** What a link to [route] does in the app: the one way in from outside. */
    private fun link(route: String) = act { nav.open(route) }

    @Test fun afterALinkToAnyTabFromAnyTabEveryTabShowsItself() {
        start()
        val tabs = ShellTabs.all.map { it.target }
        val wrong = mutableListOf<String>()
        for (from in tabs) for (to in tabs) {
            if (from == to) continue
            act { nav.tab(from) }
            link(to)
            if (here != to) wrong += "on $from, a link to $to showed $here"
            for (t in tabs) {
                act { nav.tab(t) }
                if (here != t) { wrong += "on $from, link $to, then tab $t showed $here ($stack)"; break }
            }
        }
        assertTrue("${wrong.size} wrong: ${wrong.take(6)}", wrong.isEmpty())
    }

    @Test fun aLinkToAPageOfAnotherTabPutsItOnThatTab() {
        start()
        act { nav.area(Area.Kanban) }
        link(voice)
        assertEquals(voice, here)
        act { nav.area(Area.Kanban) }
        assertEquals("Kanban shows Kanban", Area.Kanban.key, here)
        act { nav.area(Area.Git) }
        assertEquals(Area.Git.key, here)
        act { nav.area(Area.Kanban) }
        assertEquals(Area.Kanban.key, here)
    }

    @Test fun theDesktopsOwnLinksToATab() {
        start()
        // "/?tab=git", "/?widget=…", "/#git-open=…": routes that are a tab's own page.
        for (path in listOf("/?tab=git", "/?widget=w1", "/?tab=files")) {
            act { nav.area(Area.Kanban) }
            val route = DeepLinks.route(path)!!
            link(route)
            assertEquals(path, route, here)
            act { nav.area(Area.Kanban) }
            assertEquals("after $path, Kanban shows Kanban", Area.Kanban.key, here)
        }
    }

    @Test fun aChatLinkOpensOverTheTabAndTheTabStillShowsItself() {
        start()
        act { nav.area(Area.Git) }
        link(Routes.chat("c1"))
        assertEquals(Routes.CHAT, here)
        act { nav.area(Area.Git) }
        assertEquals(Area.Git.key, here)
    }

    @Test fun aNotificationsInboxOverAThreadIsOneInbox() {
        start()
        act { nav.area(Area.Kanban) }
        act { nav.inbox() }
        act { nav.to(Routes.inboxThread("k1")) }
        link(Routes.inbox())
        assertEquals(listOf<String?>(Area.Workbench.key, Area.Kanban.key, Routes.INBOX), stack)
        // A thread's link over a thread: one thread, its list under it.
        link(Routes.inboxThread("k2"))
        link(Routes.inboxThread("k3"))
        assertEquals(listOf<String?>(Area.Workbench.key, Area.Kanban.key, Routes.INBOX, Routes.INBOX_THREAD), stack)
    }

    @Test fun anotherProjectLeavesNoOldFileInFiles() {
        start()
        act { nav.area(Area.Files) }
        act { nav.to("files/view?path=a.txt") }
        assertEquals(file, here)
        act { nav.area(Area.Workbench) }
        act { nav.projectChanged("harbour") }
        act { nav.area(Area.Files) }
        assertEquals("Files opens at its own page in the new project", Area.Files.key, here)
        // On Files when the project changes: its file goes.
        act { nav.to("files/view?path=b.txt") }
        act { nav.projectChanged("harbour") }
        assertEquals(Area.Files.key, here)
    }

    /** F46: what a person opened over the tab (a chat, the Inbox, Approvals, Settings) is never dropped by a project change. */
    @Test fun aProjectChangeNeverDropsWhatIsOverTheTab() {
        start()
        for (over in listOf(Routes.chat("c1"), Routes.inbox(), voice)) {
            act { nav.area(Area.Kanban) }
            act { nav.to("files/view?path=a.txt") }   // not Kanban's own: as a link left it
            act { if (over == Routes.inbox()) nav.inbox() else nav.to(over) }
            val was = stack
            act { nav.projectChanged("harbour") }
            assertEquals("over $over", was, stack)
        }
        // Kanban's own page under a chat stays too: only a run of the tab's own pages that reaches the top goes.
        act { nav.area(Area.Files) }
        act { nav.to("files/view?path=a.txt") }
        act { nav.to(Routes.chat("c2")) }
        val was = stack
        act { nav.projectChanged("harbour") }
        assertEquals(was, stack)
    }

    /** F46: no project before (the saved one arriving as the app starts): nothing at all is dropped. */
    @Test fun theFirstProjectDropsNothing() {
        start()
        act { nav.area(Area.Files) }
        act { nav.to("files/view?path=a.txt") }
        act { nav.projectChanged(null) }
        assertEquals(file, here)
    }

    /** F46: a page a link opened, still on top, stays through the project change that comes with it. */
    @Test fun aPageALinkOpenedStaysThroughItsProjectChange() {
        start()
        act { nav.area(Area.Kanban) }
        link("files/view?path=other.txt")
        act { nav.stackChanged() }
        act { nav.projectChanged("harbour") }
        assertEquals(file, here)
        // Once something else is on top, a page opened by hand afterwards goes as usual.
        act { nav.to("files/view?path=mine.txt") }
        act { nav.stackChanged() }
        act { nav.projectChanged("notes") }
        assertEquals(Area.Files.key, here)
    }

    /** F51: a link to another tab's page asks the leave check once, and the whole move happens when it says go. */
    @Test fun aLinkAsksTheLeaveCheckOnce() {
        start()
        act { nav.area(Area.Factories) }
        var asked = 0
        var pending: (() -> Unit)? = null
        // The factory editor's way: it keeps the last request and lets it go later.
        nav.gate = { go -> asked++; pending = go }
        link(voice)
        nav.gate = null
        act { pending?.invoke() }
        assertEquals(1, asked)
        // The page on its own tab, never over the factory editor's.
        assertEquals(listOf<String?>(Area.Workbench.key, ShellTabs.of(voice)!!.target, voice), stack)
    }

    @Test fun whatIsOverATabCountsFromTheLowestTabPage() {
        // A tab's page over another's (a link, before F26): everything above the lowest tab page that is not its own.
        assertEquals(1, Navigator.overlaysOver(listOf(Area.Workbench.key, Area.Kanban.key, Area.Git.key)))
        assertEquals(2, Navigator.overlaysOver(listOf(Area.Workbench.key, Area.Kanban.key, "kanban/card", Area.Git.key, "git/x")))
    }
}
