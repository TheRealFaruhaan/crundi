package mv.obitech.crundi.rv8

import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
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
import mv.obitech.crundi.api.Credentials
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.LiveShellSource
import mv.obitech.crundi.api.OkHttpTransport
import mv.obitech.crundi.api.WorktreesApi
import mv.obitech.crundi.api.model.WorktreeCleanUp
import mv.obitech.crundi.api.model.Worktrees
import mv.obitech.crundi.api.model.worktreeOpenGone
import mv.obitech.crundi.api.model.worktreeUsable
import mv.obitech.crundi.api.str
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Reviewer, next-4 step 8: the app's own classes against a live dev Crundi with the worktrees seed (RV8_URL, RV8_TOKEN,
 * RV8_SEED; RV8_OLD_URL a v1.21.11). F70 (a commit made after Remove was opened, the branch ticked), F88 (a count an
 * event told overtaken by the next live state), Clean up with several (one gone since kept), F28's guards on the live
 * answers. Writes to the seed (worktrees rv8a/…, removed again).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class Rv8LiveTest {
    private val one = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + one)
    @After fun end() { scope.cancel(); one.close() }
    private fun say(s: String) = println("RV8 $s")
    private val url get() = System.getenv("RV8_URL").orEmpty()
    private val token get() = System.getenv("RV8_TOKEN").orEmpty()
    private val seed get() = System.getenv("RV8_SEED").orEmpty()
    private fun client() = CrundiClient(OkHttpTransport(url, object : Credentials { override fun token() = token; override fun renew(stale: String?) = token }, "android-test/99.0.0", "test"), scope)
    private fun git(dir: String, vararg a: String): String {
        val p = ProcessBuilder("git", "-c", "user.name=rv8", "-c", "user.email=rv8@example.invalid", *a).directory(File(dir)).redirectErrorStream(true).start()
        val out = p.inputStream.bufferedReader().readText(); p.waitFor(); return out.trim()
    }
    private val app get() = "$seed/repos/app"
    private val stamp = (System.currentTimeMillis() % 100000).toString()

    @Test fun f70LateCommitWithTheBranchTicked() = runBlocking<Unit> {
        assumeTrue(url.isNotEmpty() && token.isNotEmpty() && seed.isNotEmpty())
        val api = client().worktrees
        val w = api.create("trees", "rv8a/late-$stamp")
        git(w.dir, "commit", "-q", "--allow-empty", "-m", "unmerged one")
        val plan = api.removePlan(w.alias)
        say("plan: loses ${plan.loses}, merged ${plan.merged}, unmerged ${plan.unmerged}, token ${plan.token.isNotEmpty()}; body ${plan.body(w.alias, true)}")
        git(w.dir, "commit", "-q", "--allow-empty", "-m", "late $stamp")
        val late = git(w.dir, "rev-parse", "HEAD")
        val e = runCatching { api.remove(w.alias, plan, deleteBranch = true) }.exceptionOrNull()
        val code = (e as? ApiException)?.body?.str("code")
        val again = (e as? ApiException)?.let { WorktreesApi.staleList(it) }
        say("F70: answer ${(e as? ApiException)?.status} $code; asked again with ${again?.let { "unmerged ${it.unmerged}, merged ${it.merged}" }}; late commit in a branch: ${git(app, "branch", "--contains", late).isNotEmpty()}")
        assertEquals("stale", code)
        assertTrue("the late commit is still in its branch", git(app, "branch", "--contains", late).isNotEmpty())
        // Pressed again from what it now shows: removed, the branch deleted as shown.
        assertTrue(again != null)
        api.remove(w.alias, again!!, deleteBranch = true)
        assertTrue(git(app, "branch", "--list", "rv8a/late-$stamp").isEmpty())
    }

    @Test fun f88TheNextLiveStateOvertakesAToldCount() = runBlocking<Unit> {
        assumeTrue(url.isNotEmpty() && token.isNotEmpty())
        val c = client()
        val caps = Gate.judge(Api.handshake(url).json!!, BuildConfig.VERSION_NAME, BuildConfig.MIN_SERVER).capabilities
        val src = LiveShellSource(c, "rv8", "owner", null, "project.rv8", about = { "dev" to caps })
        // The app's own wiring (AppGraph): an event's count goes to the shell, stamped with the state it came after.
        scope.launch { c.events.changes(Worktrees.EVENT).collect { e -> e.data.str("count")?.toIntOrNull()?.let { n -> src.worktreeCount(e.project.orEmpty(), n, e.seq) } } }
        val first = withTimeoutOrNull(20_000) { src.state.first { d -> d.projects.any { it.alias == "trees-many" } } }!!
        val n0 = first.projects.first { it.alias == "trees-many" }.worktrees
        // A count told by an event (a phone that heard it, then slept through the change that undid it).
        src.worktreeCount("trees-many", n0 + 7, c.events.stateSeq.value)
        val told = withTimeoutOrNull(5_000) { src.state.first { d -> d.projects.first { it.alias == "trees-many" }.worktrees == n0 + 7 } }
        say("F88: state ${n0}, told ${n0 + 7}, shown ${told?.projects?.first { it.alias == "trees-many" }?.worktrees}")
        // Something newer from the server: a chat made anywhere sends the state again.
        val made = c.terminals.create("trees-quiet", shell = true)
        val back = withTimeoutOrNull(15_000) { src.state.first { d -> d.projects.first { it.alias == "trees-many" }.worktrees == n0 } }
        say("F88: after the next live state, shown ${back?.projects?.first { it.alias == "trees-many" }?.worktrees ?: "still the told one"}")
        runCatching { c.terminals.close(made.id) }
        assertTrue("the told count was shown", told != null)
        assertTrue("the next live state overtook the told count", back != null)
    }

    @Test fun cleanUpForcesOnlyTheOnesListed() = runBlocking<Unit> {
        assumeTrue(url.isNotEmpty() && token.isNotEmpty() && seed.isNotEmpty())
        val api = client().worktrees
        fun mk(k: String, n: Int): Pair<String, String> {
            val dir = "$seed/trees/hand/rv8a-$stamp-$k"
            git(app, "worktree", "add", "-q", "--detach", dir, "HEAD")
            repeat(n) { i -> File(dir, "c$i.txt").writeText("$k$i\n"); git(dir, "add", "."); git(dir, "commit", "-qm", "rv8a $k$i") }
            return dir to git(dir, "rev-parse", "HEAD")
        }
        val a = mk("a", 2); val b = mk("b", 1); val d = mk("d", 1)
        File(a.first).deleteRecursively(); File(b.first).deleteRecursively()
        api.create("trees", "rv8a/nudge-$stamp")
        var l = api.list("trees")
        repeat(30) { if (l.worktrees.count { it.gone && (it.loose ?: 0) > 0 } < 2) { delay(500); l = api.list("trees") } }
        val c = WorktreeCleanUp.of(l.worktrees)
        say("Clean up: ${c.title} ${c.words} force ${c.force}")
        File(d.first).deleteRecursively()
        delay(1000)
        val r = api.prune("trees", c.force)
        say("Clean up answered: cleared ${r.cleared}, kept ${r.kept.map { "${it.name} ${it.loose}" }}")
        val l2 = api.list("trees")
        val dRow = l2.worktrees.firstOrNull { it.dir == d.first }
        assertTrue("the listed two cleared", l2.worktrees.none { it.dir == a.first || it.dir == b.first })
        assertTrue("the one gone since kept, named", dRow != null && dRow.gone && r.kept.any { it.alias == dRow.alias })
        assertTrue("its commit still in git", git(app, "cat-file", "-t", d.second) == "commit")
        api.prune("trees", listOf(dRow!!.alias))
        val nudge = api.list("trees").worktrees.first { it.branch == "rv8a/nudge-$stamp" }
        api.remove(nudge.alias, api.removePlan(nudge.alias), deleteBranch = true)
    }

    @Test fun f28GuardsOnTheLiveAnswers() = runBlocking<Unit> {
        assumeTrue(url.isNotEmpty() && token.isNotEmpty())
        val api = client().worktrees
        val w = api.create("trees", "rv8a/f28-$stamp")
        api.remove(w.alias, api.removePlan(w.alias), deleteBranch = true)
        val l = api.list("trees")
        say("F28: after Remove, open gone ${worktreeOpenGone(l, w.alias)}, usable ${worktreeUsable(l, w.alias)}")
        assertTrue(worktreeOpenGone(l, w.alias))
        assertTrue(!worktreeUsable(l, w.alias))
        val old = System.getenv("RV8_OLD_URL").orEmpty()
        if (old.isNotEmpty()) {
            val oc = Gate.judge(Api.handshake(old).json!!, BuildConfig.VERSION_NAME, BuildConfig.MIN_SERVER).capabilities
            val kept = LiveShellSource.worktreeKept(w.alias to "trees", "trees", oc, false)
            say("F28 on 1.21.11: worktrees cap ${Worktrees.CAP in oc}; kept worktree opened: $kept")
            assertNull(kept)
        }
    }
}
