package mv.obitech.crundi.ui.workspace.files

import android.os.ParcelFileDescriptor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ExperimentalComposeApi
import androidx.compose.runtime.Recomposer
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.SseFrame
import mv.obitech.crundi.ui.nav.DeepLinks
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.StaticShellSource
import mv.obitech.crundi.ui.workspace.git.GitOpen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** The Files screen as the app opens it, over a server that answers from a table. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class FilesRouteTest {
    @get:Rule val rule = createComposeRule()
    private val root = "/p/harbour"
    private var role = "owner"
    private val http = FakeTransport("https://${java.util.UUID.randomUUID()}.example.com").apply {
        on("GET /api/files/list", """{"ok":true,"path":"$root","root":"$root","inside":true,"crumbs":[],"entries":[{"name":"a.js","type":"file","size":9,"path":"$root/a.js"}]}""")
        on("GET /api/files/read", """{"ok":true,"content":"let a = 1\n","size":10}""")
        on("GET /api/git/repos", """{"ok":true,"repos":[{"repo":"","name":"","dir":"$root"}]}""")
        on("GET /api/git/status", """{"ok":true,"files":[]}""")
    }
    private fun services(http: FakeTransport = this.http, project: String = "harbour") = object : AppServices {
        override val shell = StaticShellSource(ShellData(currentProject = project, projects = listOf(ProjectSummary("harbour"), ProjectSummary("notes")), capabilities = setOf("files-rename", "files-guard", "git-graph")))
        override val api = CrundiClient(http.apply { initialEvents += SseFrame("state", "{\"role\":\"$role\"}") })
    }
    private val sent = ArrayList<String>()
    private val bubble = object : Host { override val isBubble = true; override fun openInMain(path: String) { sent += path } }
    private fun show(services: AppServices = services(), host: Host = Host.None, content: @Composable () -> Unit) {
        rule.mainClock.autoAdvance = false
        rule.setContent { CompositionLocalProvider(LocalAppServices provides services, LocalHost provides host, content = content) }
    }

    private fun settled(text: String): Boolean {
        val end = System.nanoTime() + 10_000_000_000L
        while (System.nanoTime() < end) {
            rule.mainClock.advanceTimeByFrame(); rule.waitForIdle()
            if (rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()) { repeat(60) { rule.mainClock.advanceTimeByFrame(); rule.waitForIdle() }; return true }
            Thread.sleep(10)
        }
        return false
    }
    @OptIn(ExperimentalComposeApi::class)
    private fun compositions() = Recomposer.runningRecomposers.value.sumOf { it.changeCount }

    /** Nothing changes on screen: nothing is composed again (rule 2). */
    @Test fun theListAtRestIsStill() {
        show { FilesRoute() }
        assertTrue(settled("a.js"))
        val was = compositions()
        repeat(60) { rule.mainClock.advanceTimeByFrame(); rule.waitForIdle() }
        assertEquals(was, compositions())
    }

    @Test fun anOpenFileAtRestIsStill() {
        show { FileViewRoute("$root/a.js") {} }
        assertTrue(settled("a.js"))
        val was = compositions()
        repeat(60) { rule.mainClock.advanceTimeByFrame(); rule.waitForIdle() }
        assertEquals(was, compositions())
    }

    private fun menu(): List<String?> { rule.onNodeWithContentDescription("More").performClick(); assertTrue(settled("Copy the path")); return listOf("File history", "Blame").filter { rule.onAllNodesWithText(it).fetchSemanticsNodes().isNotEmpty() } }

    /** A bubble has no Git tab: the app is sent to it, with the chat's own project, by the link the web page has. */
    @Test fun fromABubbleTheAppIsSentToGit() {
        show(services(project = "notes"), bubble) { FileViewRoute("$root/a b&c.js", "harbour") {} }
        assertTrue(settled("a b&c.js"))
        assertTrue("the chat's project is asked", http.requests.filter { it.path == "/api/files/read" }.all { it.query["project"] == "harbour" })
        assertEquals(listOf("File history", "Blame"), menu())
        rule.onNodeWithText("Blame").performClick()
        rule.mainClock.advanceTimeByFrame(); rule.waitForIdle()
        assertEquals(listOf("/#git-open=harbour&%2Fp%2Fharbour%2Fa%20b%26c.js&blame&&"), sent)
        assertEquals(Area.Git.key, DeepLinks.open(sent[0]))
        assertNull(GitOpen.take("notes")); assertEquals("$root/a b&c.js" to "blame", GitOpen.take("harbour"))
    }

    @Test fun aCollaboratorHasNoHistory() {
        role = "collaborator"
        show { FileViewRoute("$root/a.js") {} }
        assertTrue(settled("a.js")); assertEquals(emptyList<String>(), menu())
    }

    /** The Git tab takes a file of its own project only: the app goes to the one that is asked for. */
    @Test fun theAppGoesToTheProjectAskedFor() {
        val s = services(project = "notes")
        show(s) { CrundiApp(s, Host.None) }
        rule.runOnUiThread { GitOpen.open("harbour", "$root/a.js", "history") }
        val end = System.nanoTime() + 10_000_000_000L
        while (s.shell.state.value.currentProject != "harbour" && System.nanoTime() < end) { rule.mainClock.advanceTimeByFrame(); rule.waitForIdle(); Thread.sleep(5) }
        assertEquals("harbour", s.shell.state.value.currentProject)
        GitOpen.take("harbour")
    }

    @Test fun anotherServerKeepsWhatIsNotSaved() {
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val a = CrundiClient(http); val s = FilesStores.of(ctx, a, "harbour")
        assertNotSame(s, FilesStores.of(ctx, CrundiClient(FakeTransport("https://other.example.com")), "harbour"))
        assertSame("come back to, it is as it was", s, FilesStores.of(ctx, a, "harbour"))
        val again = CrundiClient(http); assertSame("paired again too", s, FilesStores.of(ctx, again, "harbour")); assertSame(again, (s.port as ServerFiles).api)
    }

    /** F211: the kept stores are the signed-in person's: someone else on the same server starts with nothing open. */
    @Test fun anotherPersonOnTheSameServerDoesNotSeeTheLastOnesFiles() {
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val s = FilesStores.of(ctx, CrundiClient(http), "harbour", "ada")
        assertSame("the same person, paired again", s, FilesStores.of(ctx, CrundiClient(http), "harbour", "ada"))
        val other = FilesStores.of(ctx, CrundiClient(http), "harbour", "bob")
        assertNotSame(s, other)
        assertNotSame("and when the first comes back, nothing of the second's", other, FilesStores.of(ctx, CrundiClient(http), "harbour", "ada"))
    }

    @Test fun nothingIsLeftOfFilesThatWereLookedAt() {
        val dir = File(ApplicationProvider.getApplicationContext<android.content.Context>().cacheDir, "views").apply { mkdirs() }
        val old = File(dir, "view-1").apply { writeText("x") }; val other = File(dir, "note").apply { writeText("x") }
        ViewFiles.sweep(dir); assertFalse(old.exists()); assertTrue(other.exists())
        // No PDF: its file is let go of, then taken away.
        val bad = File(dir, "view-2").apply { writeText("not a pdf") }
        var fd: ParcelFileDescriptor? = null
        assertNull(FileDraw.pdf(bad) { fd = it; throw java.io.IOException("file not in PDF format") })
        assertFalse(bad.exists()); assertFalse("closed", fd!!.fileDescriptor.valid())
    }
}
