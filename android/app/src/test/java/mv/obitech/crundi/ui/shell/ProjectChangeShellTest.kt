package mv.obitech.crundi.ui.shell

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.navigation.NavGraph
import androidx.navigation.NavHostController
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.SseFrame
import mv.obitech.crundi.ui.nav.DeepLinks
import mv.obitech.crundi.ui.nav.Navigator
import mv.obitech.crundi.ui.nav.Routes
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F46: the shell's own answer to another project (CrundiApp's projectChanged) threw away a page the person had just
 * opened: another project's chat picked in the jump list on Kanban, Git or Files opened and vanished; a notification
 * tapped with the app closed (no project yet, the saved one arriving after) lost its chat, its factory run or its
 * card. Through the real shell (CrundiApp over a server that answers from a table), as the jump list and a
 * notification do it. A plain switch of project with a file open still drops the file (F34).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class ProjectChangeShellTest {
    @get:Rule val rule = createComposeRule()

    private val http = FakeTransport("https://${java.util.UUID.randomUUID()}.example.com")
    private fun services(project: String?) = object : AppServices {
        override val shell = StaticShellSource(ShellData(currentProject = project, projects = listOf(ProjectSummary("harbour"), ProjectSummary("notes"))))
        override val api = CrundiClient(http.apply { initialEvents += SseFrame("state", "{\"role\":\"owner\"}") })
    }
    private lateinit var nav: NavHostController
    private lateinit var s: AppServices

    private fun show(project: String?, openRoute: String? = null) {
        s = services(project)
        rule.mainClock.autoAdvance = false
        rule.setContent {
            val n = rememberNavController()
            nav = n
            CompositionLocalProvider(LocalAppServices provides s) { CrundiApp(s, Host.None, nav = n, openRoute = openRoute) }
        }
        frames()
    }
    private fun frames(n: Int = 30) = repeat(n) { rule.mainClock.advanceTimeByFrame(); rule.waitForIdle() }
    private fun act(f: () -> Unit) { rule.runOnUiThread(f); frames() }
    private val stack: List<String?> get() = nav.currentBackStack.value.filter { it.destination !is NavGraph }.map { it.destination.route }

    /** What the jump list does for a chat of another project (ShellJump): the project, then the chat. */
    private fun jumpToAnotherProjectsChat(tab: String) {
        show("harbour")
        act { Navigator(nav).tab(tab) }
        act { s.shell.selectProject("notes"); Navigator(nav).chat("c1") }
        assertEquals("on $tab, the chat stays open", listOf<String?>(Area.Workbench.key, tab, Routes.CHAT), stack)
    }
    @Test fun theJumpListsChatOfAnotherProjectStaysOnKanban() = jumpToAnotherProjectsChat(Area.Kanban.key)
    @Test fun theJumpListsChatOfAnotherProjectStaysOnGit() = jumpToAnotherProjectsChat(Area.Git.key)
    @Test fun theJumpListsChatOfAnotherProjectStaysOnFiles() = jumpToAnotherProjectsChat(Area.Files.key)

    /** A notification tapped with the app closed: the shell starts with no project, the saved one arrives after. */
    private fun notificationThenSavedProject(path: String, top: String) {
        show(null, DeepLinks.route(path))
        act { s.shell.selectProject("harbour") }
        assertEquals("$path stays: $stack", top, stack.last())
    }
    @Test fun aNotificationsChatStaysWhenTheSavedProjectArrives() = notificationThenSavedProject("/chat/c1", Routes.CHAT)
    @Test fun aNotificationsFactoryRunStaysWhenTheSavedProjectArrives() = notificationThenSavedProject("/factories/run/r1", "factories/run/{id}?view={view}")
    @Test fun aNotificationsCardStaysWhenTheSavedProjectArrives() {
        show(null, Routes.chat("c1", "k1"))
        act { s.shell.selectProject("harbour") }
        assertEquals(Routes.CHAT, stack.last())
    }

    /** A link that opens a tab's own page of another project, with that project: what it opened stays. */
    @Test fun aLinksPageStaysThroughItsProjectChange() {
        show("harbour", DeepLinks.route("/factories/run/r1"))
        act { s.shell.selectProject("notes") }
        assertEquals("factories/run/{id}?view={view}", stack.last())
    }

    /** A plain switch of project with a file open in Files: the file goes, Files opens at its own page (F34). */
    @Test fun aPlainSwitchWithAFileOpenStillDropsIt() {
        show("harbour")
        act { Navigator(nav).tab(Area.Files.key) }
        act { Navigator(nav).to("files/view?path=" + java.net.URLEncoder.encode("/p/harbour/a.js", "UTF-8")) }
        assertEquals("files/view?path={path}", stack.last())
        act { s.shell.selectProject("notes") }
        assertEquals(listOf<String?>(Area.Workbench.key, Area.Files.key), stack)
    }
}
