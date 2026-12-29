package mv.obitech.crundi.ui.nav

import androidx.activity.ComponentActivity
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.navigation.NavGraph
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.shell.Area
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Card bb9d07a541a4907e: the Inbox opened from Workbench stuck there, the Workbench tab doing nothing. On the real
 * NavHost with the real Navigator, at the routes the app uses: a tab always shows what was tapped, keeps its own
 * state, and what was opened over it (the Inbox, App settings, a notification's chat) is not saved into it.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp")
class NavigatorTabsTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private lateinit var host: NavHostController
    private lateinit var nav: Navigator

    private val card = "kanban/card"

    private fun start() {
        compose.setContent {
            val h = rememberNavController()
            host = h
            nav = remember(h) { Navigator(h) }
            NavHost(h, Area.Workbench.key) {
                composable(Area.Workbench.key) {
                    // The Workbench's own state (its panel, its scroll): kept by its entry.
                    var n by rememberSaveable { mutableIntStateOf(0) }
                    Button({ n++ }) { Text("Workbench $n") }
                }
                composable(Area.Kanban.key) { Text("Kanban") }
                composable(card) { Text("A card") }
                composable(Area.Git.key) { Text("Git") }
                composable(Area.Settings.key) { Text("Settings") }
                composable(SettingsPage.Device.route) { Text("App settings") }
                composable(SettingsPage.Workers.route) { Text("Workers") }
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

    @Test fun workbenchInboxWorkbenchShowsTheWorkbench() {
        start()
        act { nav.inbox() }
        assertEquals(Routes.INBOX, here)
        act { nav.area(Area.Workbench) }
        assertEquals("the Workbench tab shows the Workbench", Area.Workbench.key, here)
        compose.onNodeWithText("Workbench 0").assertExists()
        // And again: still the Workbench, and the Inbox still opens.
        act { nav.area(Area.Workbench) }
        assertEquals(Area.Workbench.key, here)
        act { nav.inbox() }
        assertEquals(Routes.INBOX, here)
    }

    @Test fun theOldWayInToTheInboxIsFixedToo() {
        start()
        // A route opened with to() over the Workbench (as the drawer's envelope did): the tab still shows the Workbench.
        act { nav.to(Routes.inbox()) }
        act { nav.area(Area.Workbench) }
        assertEquals(Area.Workbench.key, here)
        assertEquals(listOf<String?>(Area.Workbench.key), stack)
    }

    @Test fun theWorkbenchKeepsItsOwnState() {
        start()
        repeat(3) { compose.onNodeWithText("Workbench", substring = true).performClick() }
        compose.onNodeWithText("Workbench 3").assertExists()
        act { nav.area(Area.Kanban) }
        act { nav.inbox() }
        act { nav.area(Area.Workbench) }
        compose.onNodeWithText("Workbench 3").assertExists()
    }

    @Test fun anotherTabShowsWhatWasTappedAndKeepsItsOwnPlace() {
        start()
        act { nav.area(Area.Kanban) }
        act { nav.to(card) }
        act { nav.inbox() }
        act { nav.area(Area.Kanban) }
        assertEquals("Kanban comes back at its own card, without the Inbox over it", card, here)
        act { nav.area(Area.Git) }
        assertEquals(Area.Git.key, here)
        act { nav.area(Area.Kanban) }
        assertEquals(card, here)
        assertEquals(listOf<String?>(Area.Workbench.key, Area.Kanban.key, card), stack)
    }

    @Test fun everyRouteOpenedOverATabIsNotSavedIntoIt() {
        start()
        // App settings from the drawer, over the Workbench.
        act { nav.to(SettingsPage.Device.route) }
        act { nav.area(Area.Workbench) }
        assertEquals(Area.Workbench.key, here)
        // A notification's chat over Kanban.
        act { nav.area(Area.Kanban) }
        act { nav.chat("c1") }
        act { nav.area(Area.Kanban) }
        assertEquals(Area.Kanban.key, here)
        // An Inbox thread from a notification over Git.
        act { nav.area(Area.Git) }
        act { nav.to(Routes.inboxThread("k1")) }
        act { nav.area(Area.Git) }
        assertEquals(Area.Git.key, here)
        // A tab that is a page (Workers), then another tab, then back: each what was tapped.
        act { nav.tab(SettingsPage.Workers.route) }
        assertEquals(SettingsPage.Workers.route, here)
        act { nav.area(Area.Kanban) }
        assertEquals(Area.Kanban.key, here)
        act { nav.tab(SettingsPage.Workers.route) }
        assertEquals(SettingsPage.Workers.route, here)
        act { nav.area(Area.Workbench) }
        assertEquals(Area.Workbench.key, here)
    }

    @Test fun tappingTheTabOneIsOnDoesNoHarm() {
        start()
        act { nav.area(Area.Kanban) }
        act { nav.to(card) }
        val before = stack
        act { nav.area(Area.Kanban) }
        assertEquals(before, stack)
        act { nav.inbox() }
        val inInbox = stack
        act { nav.inbox() }
        assertEquals("the Inbox tapped on the Inbox: no second one", inInbox, stack)
    }

    @Test fun backFromTheInboxGoesToTheTabItWasOpenedOver() {
        start()
        act { nav.area(Area.Kanban) }
        act { nav.inbox() }
        act { nav.to(Routes.inboxThread("k1")) }
        assertEquals(Routes.INBOX_THREAD, here)
        act { nav.back() }
        assertEquals("a thread's back: the list", Routes.INBOX, here)
        act { nav.back() }
        assertEquals("the Inbox's back: the tab it came from", Area.Kanban.key, here)
    }

    @Test fun theInboxTappedInAThreadShowsItsListAndItsCloseGoesBack() {
        start()
        act { nav.area(Area.Git) }
        act { nav.inbox() }
        act { nav.to(Routes.inboxThread("k1")) }
        act { nav.inbox() }
        assertEquals(Routes.INBOX, here)
        act { nav.to(Routes.inboxThread("k2")) }
        act { assertEquals(true, nav.closeInbox()) }
        assertEquals("the Inbox's x: back to the tab it was opened over", Area.Git.key, here)
        // A thread from a notification, with no list: the Inbox tab puts the list in its place.
        act { nav.to(Routes.inboxThread("k3")) }
        act { nav.inbox() }
        assertEquals(listOf<String?>(Area.Workbench.key, Area.Git.key, Routes.INBOX), stack)
    }

    @Test fun whatIsOverATabIsCountedRightWithoutABrowser() {
        assertEquals(0, Navigator.overlaysOver(listOf(Area.Workbench.key)))
        assertEquals(1, Navigator.overlaysOver(listOf(Area.Workbench.key, Routes.INBOX)))
        assertEquals(2, Navigator.overlaysOver(listOf(Area.Workbench.key, Area.Kanban.key, card, Routes.INBOX, Routes.INBOX_THREAD)))
        assertEquals(0, Navigator.overlaysOver(listOf(Area.Workbench.key, Area.Kanban.key, card)))
        assertEquals(1, Navigator.overlaysOver(listOf(Area.Workbench.key, SettingsPage.Device.route)))
        assertEquals(0, Navigator.overlaysOver(listOf(Area.Workbench.key, Area.Settings.key, SettingsPage.Device.route)))
        assertEquals(0, Navigator.overlaysOver(listOf(Area.Workbench.key, SettingsPage.Workers.route)))
    }
}
