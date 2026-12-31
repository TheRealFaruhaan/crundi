package mv.obitech.crundi.ui.workspace.git

import java.io.File
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import mv.obitech.crundi.Api
import mv.obitech.crundi.BuildConfig
import mv.obitech.crundi.Gate
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.Credentials
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.api.OkHttpTransport
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import androidx.test.ext.junit.runners.AndroidJUnit4

/**
 * Stash parts (card 60a28b402c67eb2b) against a real dev Crundi on the worktrees seed (native-v2/test/tools/wt-live.sh),
 * from the app's own API and store: the staged part, one file, a new file alone, overlap's words and files, and an
 * older server, which is offered none of it. Skipped unless CRUNDI_WT_URL, CRUNDI_WT_TOKEN and CRUNDI_WT_SEED (the seed's
 * folder: its repos/app is project trees) name a server with `git-stash-parts`; CRUNDI_WT_OLD_URL and _TOKEN an older one.
 * It writes in the seed's repository, never elsewhere.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class GitStashPartsServerTest {
    private val one = java.util.concurrent.Executors.newSingleThreadExecutor { Thread(it, "store").apply { isDaemon = true } }
    private val thread = one.asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + thread)
    private val said = java.util.Collections.synchronizedList(mutableListOf<String>())
    @After fun end() { scope.cancel(); one.shutdown() }

    private fun caps(url: String): Set<String> = Gate.judge(Api.handshake(url).json!!, BuildConfig.VERSION_NAME, BuildConfig.MIN_SERVER).capabilities

    private fun open(urlVar: String, tokenVar: String): Pair<GitTabStore, Set<String>> {
        val url = System.getenv(urlVar).orEmpty()
        val token = System.getenv(tokenVar).orEmpty()
        assumeTrue("no server given", url.isNotEmpty() && token.isNotEmpty())
        val client = CrundiClient(OkHttpTransport(url, object : Credentials { override fun token() = token; override fun renew(stale: String?) = token }, "android-test/99.0.0", "test"), scope)
        val caps = caps(url)
        val s = GitTabStore(client.git, "trees", scope, caps, MemoryGitPrefs(), events = client.events.changes("git", "git-op"), everyMs = 700)
        scope.launch { s.watch() }
        scope.launch { s.said.collect { said += it } }
        await(s, "the repositories") { it.loaded && it.repos.isNotEmpty() }
        return s to caps
    }

    private fun await(s: GitTabStore, what: String, ms: Long = 30_000, ok: (GitTabState) -> Boolean): GitTabState = runBlocking {
        withTimeoutOrNull(ms) { s.state.first { ok(it) } } ?: throw AssertionError("Waited for $what; the store shows failures=${s.state.value.failures} doing=${s.state.value.doing} said=$said")
    }
    private fun settle(s: GitTabStore): GitTabState { Thread.sleep(200); return await(s, "the act to end") { it.doing[""] == null && it.opIn("") == null } }
    private fun heard(what: String, ok: (String) -> Boolean) {
        val until = System.currentTimeMillis() + 8_000
        while (System.currentTimeMillis() < until) { if (synchronized(said) { said.any(ok) }) return; Thread.sleep(50) }
        throw AssertionError("Waited for $what; the store said $said")
    }

    private val app get() = File(System.getenv("CRUNDI_WT_SEED").orEmpty(), "repos/app")
    private fun git(vararg a: String): String {
        val p = ProcessBuilder("git", *a).directory(app).redirectErrorStream(true).start()
        val out = p.inputStream.readBytes().decodeToString()
        check(p.waitFor(60, TimeUnit.SECONDS) && p.exitValue() == 0) { "git ${a.joinToString(" ")}: $out" }
        return out.trim()
    }
    private fun write(f: String, t: String) = File(app, f).writeText(t)
    private fun fresh() { git("reset", "-q", "--hard", "HEAD"); git("clean", "-qf", "--", "notes.txt") }
    private fun stashes() = git("stash", "list").lines().count { it.isNotBlank() }

    @Test fun theServerWithParts() {
        assumeTrue("no seed given", System.getenv("CRUNDI_WT_SEED").orEmpty().isNotEmpty())
        check(app.resolve(".git").exists()) { "$app is not the seed's repository" }
        val (s, caps) = open("CRUNDI_WT_URL", "CRUNDI_WT_TOKEN")
        assertTrue("the server lists git-stash-parts", GitApi.Caps.STASH_PARTS in caps)
        assertTrue(s.state.value.stashParts)
        fresh()
        write("src/app.js", "export const a = 2;\n"); git("add", "src/app.js")
        write("src/config.js", "export const port = 4001;\n"); write("notes.txt", "new\n")
        s.refreshNow()
        // The Stashes choice shows once the list counts both parts.
        await(s, "both parts counted") { st -> st.repos.firstOrNull { it.repo == "" }?.let { gitStashParts(st, it) } == true }

        // The staged part: the server's words, and where they wait.
        val n0 = stashes()
        said.clear()
        s.stashPart("", staged = true)
        settle(s)
        heard("the staged part stashed") { it.endsWith(". Stashes… brings them back") && it.startsWith("Stashed ") }
        assertEquals(n0 + 1, stashes())
        assertEquals("", git("diff", "--cached", "--name-only"))
        assertTrue(git("status", "--porcelain").contains("src/config.js"))

        // One file of the changes, then a new file alone.
        said.clear()
        s.stashPart("", staged = false, files = listOf("src/config.js"))
        settle(s)
        heard("one file stashed") { it == "Stashed src/config.js. Stashes… brings them back" }
        assertFalse(git("status", "--porcelain").contains("config"))
        said.clear()
        s.stashPart("", staged = false, files = listOf("notes.txt"))
        settle(s)
        heard("a new file stashed") { it == "Stashed notes.txt. Stashes… brings them back" }
        assertEquals("", git("status", "--porcelain"))

        // Overlap: the server's words and the file, nothing touched.
        write("src/app.js", "export const a = 3;\n"); git("add", "src/app.js"); write("src/app.js", "export const a = 4;\n")
        val n1 = stashes()
        s.refreshNow()
        s.stashPart("", staged = true)
        val st = await(s, "the overlap refusal") { it.failures[""] != null }
        val e = st.failures[""]!!
        assertEquals("overlap", e.code)
        assertTrue(e.error, e.error.contains("same lines"))
        assertEquals(listOf("src/app.js"), e.files.map { it.file })
        assertEquals(n1, stashes())
        assertEquals("MM src/app.js", git("status", "--porcelain"))
        fresh()
    }

    @Test fun anOlderServerIsOfferedNone() {
        val (s, caps) = open("CRUNDI_WT_OLD_URL", "CRUNDI_WT_OLD_TOKEN")
        assertFalse(GitApi.Caps.STASH_PARTS in caps)
        val st = s.state.value
        assertFalse(st.stashParts)
        val repo = st.repos.first()
        assertFalse(gitStashParts(st, repo))
        assertNull(gitStashFileItem(st, repo, "src/app.js", staged = false, ui = object : GitUi {}))
    }
}
