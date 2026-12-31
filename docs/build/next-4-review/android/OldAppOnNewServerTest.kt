package mv.obitech.crundi.rv8

import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import mv.obitech.crundi.BuildConfig
import mv.obitech.crundi.Gate
import mv.obitech.crundi.Api
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.Credentials
import mv.obitech.crundi.api.OkHttpTransport
import mv.obitech.crundi.api.ServerEvent
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Reviewer, next-4 step 8: the Android app of 1.21.11 (1.1.5), its own API classes and models, against the new
 * server: handshake, the rail's projects, the state, a worktree's chat, Files, Git and services of its project, and
 * the event stream while a worktree is made and removed. Skipped unless RV8_URL and RV8_TOKEN name the server.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class OldAppOnNewServerTest {
    private val one = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + one)
    @After fun end() { scope.cancel(); one.close() }
    private fun say(s: String) = println("RV8 $s")

    @Test fun theOldAppOnTheNewServer() = runBlocking {
        val url = System.getenv("RV8_URL").orEmpty(); val token = System.getenv("RV8_TOKEN").orEmpty()
        assumeTrue("no server given", url.isNotEmpty() && token.isNotEmpty())
        val api = CrundiClient(OkHttpTransport(url, object : Credentials { override fun token() = token; override fun renew(stale: String?) = token }, "android/1.1.5", "test"), scope)
        val hs = Api.handshake(url).json!!
        val v = Gate.judge(hs, BuildConfig.VERSION_NAME, BuildConfig.MIN_SERVER)
        say("handshake: app ${BuildConfig.VERSION_NAME}, server ${v.serverVersion}, ok ${v.ok}, worktrees cap ${"worktrees" in v.capabilities}")
        assertTrue("the gate lets the old app in", v.ok)

        val projects = api.projects.list()
        say("projects: ${projects.size}; any @ alias: ${projects.any { '@' in it.alias }}")
        assertTrue(projects.any { it.alias == "trees" })
        assertFalse("no worktree is a project of the rail", projects.any { '@' in it.alias })

        val st = withTimeoutOrNull(15_000) { api.events.state.filterNotNull().first() }
        assertTrue("the state came and was read", st != null)
        say("state: ${st!!.projects.size} projects, ${st.terminals.size} panes; panes with @: ${st.terminals.count { '@' in it.project }}")

        val chats = api.chats.list()
        val wtChat = chats.firstOrNull { it.id == System.getenv("RV8_CHAT") }
        say("chats: ${chats.size}; the worktree's chat: ${wtChat?.let { "${it.title} in ${it.project}" } ?: "not listed"}")
        assertTrue("the worktree's chat is listed, in its project", wtChat != null && wtChat.project == "trees")
        val hist = api.chats.history(wtChat!!.id)
        say("its history: ${hist.keys.take(8)}")

        val folder = api.files.list("trees")
        say("Files of trees: ${folder.entries.size} items")
        assertTrue(folder.entries.isNotEmpty())
        val repos = api.git.repos("trees")
        val status = api.git.status("trees")
        say("Git of trees: ${repos.repos.size} repos; status branch ${status.branch}, ${status.files.size} files")
        val svcs = api.services.list()
        say("services: ${svcs.size}; in a worktree: ${svcs.count { "@" in it.alias }}")

        // The event stream while the new server makes and removes a worktree: the old app reads on.
        val seen = ArrayList<ServerEvent>()
        val listen = scope.async { withTimeoutOrNull(12_000) { api.events.changes.collect { seen += it } } }
        delay(1500)
        val made = Api.handshake(url) // keep the connection busy a moment
        assertTrue(made.json != null)
        System.getenv("RV8_POKE")?.let { ProcessBuilder("sh", "-c", it).inheritIO().start().waitFor() }
        delay(6000)
        listen.cancel()
        say("events while a worktree was made and removed: ${seen.map { it.name }.groupingBy { it }.eachCount()}")
        val st2 = api.events.lastState
        say("state after: ${st2?.projects?.size} projects, status ${api.events.status.value}")
        assertEquals("still connected and reading", "Connected", api.events.status.value.name)
    }
}
