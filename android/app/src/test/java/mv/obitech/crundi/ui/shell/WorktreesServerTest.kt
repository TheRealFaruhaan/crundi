package mv.obitech.crundi.ui.shell

import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import mv.obitech.crundi.Api
import mv.obitech.crundi.BuildConfig
import mv.obitech.crundi.Gate
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.WorktreesApi
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.Credentials
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.OkHttpTransport
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.api.model.Worktrees
import mv.obitech.crundi.ui.workspace.git.MemoryGitPrefs
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Worktrees against a real dev Crundi (scripts/seed-worktrees.mjs, native-v2/test/tools/wt-live.sh), from the app's
 * own API and store: the rows, every Remove refusal, what would be lost, New worktree with odd names, Remove with its
 * branch, Merge back's words, Clean up; and an older server, asked nothing. Skipped unless CRUNDI_WT_URL and
 * CRUNDI_WT_TOKEN name the seeded server (CRUNDI_WT_OLD_URL and _TOKEN an older one); it writes there.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class WorktreesServerTest {
    private val one = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + one)
    @After fun end() { scope.cancel(); one.close() }

    /** The app's transport, each path it asks kept. */
    private class Counted(val t: Transport) : Transport by t {
        val asked = java.util.Collections.synchronizedList(ArrayList<String>())
        override suspend fun exchange(request: ApiRequest, progress: Progress?) = t.exchange(request, progress).also { asked += "${request.method} ${request.path}" }
    }
    private fun client(urlVar: String, tokenVar: String): Pair<CrundiClient, Counted> {
        val url = System.getenv(urlVar).orEmpty()
        val token = System.getenv(tokenVar).orEmpty()
        assumeTrue("no server given", url.isNotEmpty() && token.isNotEmpty())
        val t = Counted(OkHttpTransport(url, object : Credentials { override fun token() = token; override fun renew(stale: String?) = token }, "android-test/99.0.0", "test"))
        return CrundiClient(t, scope) to t
    }
    private fun caps(urlVar: String): Set<String> = Gate.judge(Api.handshake(System.getenv(urlVar).orEmpty()).json!!, BuildConfig.VERSION_NAME, BuildConfig.MIN_SERVER).capabilities

    @Test fun theSeededServer() = runBlocking {
        val (api, _) = client("CRUNDI_WT_URL", "CRUNDI_WT_TOKEN")
        assertTrue(Worktrees.CAP in caps("CRUNDI_WT_URL"))
        val w = api.worktrees
        // The rows: every kind the seed makes, a group's owner said.
        val l = w.list("trees")
        assertTrue("${l.worktrees.size} rows", l.worktrees.size >= 20)
        assertEquals(setOf("crundi", "factory", "collaborator", "worker", "hand"), l.worktrees.map { it.kindName }.toSet())
        assertTrue(api.projects.list().first { it.alias == "trees" }.worktrees > 0)
        fun alias(name: String) = l.worktrees.first { it.name == name }.alias
        // Each refusal, in the server's words, OK alone; busy with a shell of its own run in one (closed after).
        val shell = api.terminals.create(alias("with-link"), shell = true)
        try {
            // Lena's branch from the list (F79): the seed names it with a suffix of its own each time.
            val lena = l.worktrees.first { it.kind == mv.obitech.crundi.api.model.WorktreeKind.Collaborator && it.name.startsWith("collab/lena") }.name
            for ((name, why) in listOf("factory/login-page-running-s_live" to "factory run", lena to "Lena", "pc/trees-pc/5eed0001" to "Trees PC", "with-link" to "Close it")) {
                val p = w.removePlan(alias(name))
                assertFalse(name, p.can)
                assertTrue("$name: ${p.reason}", p.reason.orEmpty().contains(why))
                if (name == "with-link") assertTrue(p.busy.map { it.words }.toString(), p.busy.isNotEmpty())
            }
        } finally { api.terminals.close(shell.id) }
        // Things to lose: the letter and the path, the ignored ones said, build folders with their size; force needed.
        val env = w.removePlan(alias("env-work"))
        assertTrue(env.can && env.loses)
        assertTrue(env.changes.map { it.words }.toString(), env.changes.any { it.words == "README.md" })
        assertTrue(env.ignoredWords.toString(), env.ignoredWords.any { it.startsWith(".env (ignored") })
        assertTrue(env.skipped.map { it.file }.toString(), env.skipped.any { it.file.startsWith("node_modules") })
        // Merge back with changes not committed: the Director's words.
        val login = w.list("trees").worktrees.first { it.name == "login-page" }
        assertTrue(login.mergeNote.orEmpty(), login.mergeNote.orEmpty().matches(Regex("login-page has \\d+ changes? that (is|are) not committed: the merge brings only its commits\\. Commit them in the worktree first to bring them too\\.")))
        // New worktree with odd names: made, or refused with the server's words.
        val stamp = System.currentTimeMillis() % 100000
        val made = w.create("trees", "android/ünï-$stamp")
        assertTrue(made.alias, made.alias.startsWith("trees@"))
        for (bad in listOf("spaces in it", "-leading-dash", "a..b")) {
            val e = runCatching { w.create("trees", bad) }.exceptionOrNull()
            assertTrue("$bad: $e", e is ApiException && e.message.orEmpty().isNotBlank())
        }
        // Remove a clean one with its branch: offered ticked (merged), gone after, the branch too.
        val clean = w.removePlan(made.alias)
        assertTrue(clean.can && !clean.loses)
        assertEquals(true, clean.branchTick?.second)
        assertTrue("its branch said gone (branchDeleted)", w.remove(made.alias, clean, deleteBranch = true))
        assertFalse(w.list("trees").worktrees.any { it.alias == made.alias })
        // F70: a branch not merged that moves after the dialog opened: the token goes all the same, refused as stale
        // with what it would do now; nothing removed, the branch kept. (A server from before step 3: removed; skipped.)
        val moved = w.create("trees", "moved/a-$stamp")
        fun git(vararg a: String) = ProcessBuilder("git", "-c", "user.name=t", "-c", "user.email=t@t", *a).directory(java.io.File(moved.dir)).redirectErrorStream(true).start().waitFor()
        if (java.io.File(moved.dir).isDirectory) {
            java.io.File(moved.dir, "one.txt").writeText("1\n"); git("add", "."); git("commit", "-qm", "one")
            val first = w.removePlan(moved.alias)
            assertEquals(false, first.branchTick?.second)
            java.io.File(moved.dir, "two.txt").writeText("2\n"); git("add", "."); git("commit", "-qm", "two")
            val e = runCatching { w.remove(moved.alias, first, deleteBranch = true) }.exceptionOrNull()
            if (System.getenv("CRUNDI_WT_STEP3") == "1") assertTrue("a server of step 3 refuses it as stale", e != null)
            if (e != null) {
                assertTrue("$e", e is ApiException && WorktreesApi.staleList(e) != null)
                assertTrue("not removed", w.list("trees").worktrees.any { it.alias == moved.alias })
                val now = w.removePlan(moved.alias)
                w.remove(moved.alias, now, deleteBranch = false)
            }
        }
        // Clean up: its answer said, as the web's (an older shape, `kept` alone, still reads).
        val pr = w.prune("trees")
        assertTrue(pr.words.first, Regex("^(Forgot |Kept |Nothing to clean up|Cleaned up)").containsMatchIn(pr.words.first))
        // The store reads the list for a project shown, once.
        val (api2, counted) = client("CRUNDI_WT_URL", "CRUNDI_WT_TOKEN")
        val s = WorktreesStore(api2.worktrees, scope, MemoryGitPrefs())
        s.show("trees", true)
        withTimeoutOrNull(15_000) { while (s.view.value.lists["trees"] == null) delay(50) }
        assertTrue(s.view.value.lists["trees"]!!.worktrees.size >= 20)
        delay(1500)
        assertEquals(listOf("GET /api/worktrees"), counted.asked.toList())
    }

    @Test fun anOlderServerIsAskedNothing() = runBlocking {
        val (api, counted) = client("CRUNDI_WT_OLD_URL", "CRUNDI_WT_OLD_TOKEN")
        val c = caps("CRUNDI_WT_OLD_URL")
        assertFalse(Worktrees.CAP in c)
        // As AppGraph gates it: off without the capability; a project shows no arrow (worktrees 0).
        val projects = api.projects.list()
        assertTrue(projects.isNotEmpty() && projects.all { it.worktrees == 0 })
        val s = WorktreesStore(api.worktrees, scope, MemoryGitPrefs(), enabled = { Worktrees.CAP in c })
        projects.forEach { s.show(it.alias, true) }
        s.back()
        delay(1500)
        assertEquals("only the projects", listOf("GET /api/projects"), counted.asked.toList())
        assertTrue(s.view.value.lists.isEmpty() && s.view.value.errors.isEmpty())
        // A cold start with a worktree kept open from a newer server (F28, F74): its project opens, no @ alias is sent.
        val p = projects.first().alias
        val prefs = androidx.test.core.app.ApplicationProvider.getApplicationContext<android.content.Context>().getSharedPreferences("wt-old", android.content.Context.MODE_PRIVATE)
        prefs.edit().putString("project.old", p).putString("project.old.wt", "$p@login-page-3ca312\n$p").commit()
        val src = mv.obitech.crundi.api.LiveShellSource(api, "old", "test", prefs, "project.old", about = { "1.21.11" to c })
        val job = scope.launch { src.state.collect {} }
        val d = kotlinx.coroutines.withTimeout(20_000) { src.state.first { it.projects.isNotEmpty() } }
        delay(1500)
        job.cancel()
        assertEquals(p, d.currentProject)
        assertEquals("the kept worktree is not opened", null, d.currentWorktree)
        val at = counted.asked.filter { it.contains('@') || it.contains("%40") }
        assertTrue("no @ alias asked: $at", at.isEmpty())
    }
}
