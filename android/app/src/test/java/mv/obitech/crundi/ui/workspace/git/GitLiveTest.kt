package mv.obitech.crundi.ui.workspace.git

import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.BuildConfig
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.Credentials
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.api.OkHttpTransport
import mv.obitech.crundi.api.model.GitChangedFile
import mv.obitech.crundi.ui.ds.DiffPick
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.FixMethodOrder
import org.junit.Test
import org.junit.runners.MethodSorters

/**
 * The Git tab's store against a real server (round 6): the real [GitTabStore] over the real [CrundiClient] and
 * [OkHttpTransport], its event stream included, on the owner's try repositories of scripts/seed-git-try.mjs. After each
 * act it checks what the store shows and what git itself says in the repository.
 *
 * Skipped unless three variables are set (it never runs in the ordinary suite):
 *  - CRUNDI_LIVE_URL   the dev server, "http://127.0.0.1:4620";
 *  - CRUNDI_LIVE_AUTH  a file holding {"refreshToken": "…"} (from POST /api/auth/setup); rotated as it is used;
 *  - CRUNDI_LIVE_TRY   the try's folder: its devdata/ and the seeded gitproj/, twoproj/ beside it.
 *
 * It refuses to run unless the server's projects are exactly chk-git and chk-two, both inside the try's folder, and
 * the try is outside this repository: it never touches a real project. Each test seeds the repositories again first
 * (seed-git-try.mjs --again, run with node from the repository's root).
 */
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class GitLiveTest {
    private val url: String? = System.getenv("CRUNDI_LIVE_URL")?.trimEnd('/')
    private val authFile: String? = System.getenv("CRUNDI_LIVE_AUTH")
    private val tryDir: String? = System.getenv("CRUNDI_LIVE_TRY")

    /** One thread, as the app's store has (its screen's scope, on the main thread): the store is not written from two at once. */
    private val one = java.util.concurrent.Executors.newSingleThreadExecutor { Thread(it, "store").apply { isDaemon = true } }
    private val thread = one.asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + thread)

    /** A call on the store, on its thread (as the app's taps are, on the main thread). */
    private fun <T> GitTabStore.on(b: suspend GitTabStore.() -> T): T = runBlocking(thread) { b() }
    private lateinit var client: CrundiClient
    private val said = java.util.Collections.synchronizedList(mutableListOf<String>())
    /** The store's doing and running operations as they changed, for a failure's message. */
    private val trace = java.util.Collections.synchronizedList(mutableListOf<String>())
    private val root = File("../..").canonicalFile
    private val gitproj get() = File(tryDir!!, "gitproj")

    private val creds = object : Credentials {
        @Volatile private var tok: String? = null
        override fun token() = tok

        @Synchronized override fun renew(stale: String?): String {
            tok?.let { if (it != stale) return it }
            val f = File(authFile!!)
            val rt = Json.parseToJsonElement(f.readText()).jsonObject["refreshToken"]!!.jsonPrimitive.content
            val c = URL("$url/api/auth/refresh").openConnection() as HttpURLConnection
            c.requestMethod = "POST"; c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write("""{"refreshToken":"$rt"}""".toByteArray()) }
            val body = (if (c.responseCode < 400) c.inputStream else c.errorStream).readBytes().decodeToString()
            val o = Json.parseToJsonElement(body).jsonObject
            val t = o["token"]?.jsonPrimitive?.content ?: error("The server refused the refresh token: $body")
            f.writeText("""{"refreshToken":"${o["refreshToken"]!!.jsonPrimitive.content}"}""")
            tok = t
            return t
        }
    }

    @Before fun start() {
        assumeTrue("Set CRUNDI_LIVE_URL, CRUNDI_LIVE_AUTH and CRUNDI_LIVE_TRY to drive a real server", url != null && authFile != null && tryDir != null)
        val t = File(tryDir!!).canonicalFile
        check(File(t, "devdata").isDirectory) { "$t has no devdata: not a try's folder" }
        check(!t.path.startsWith(root.path)) { "$t is inside this repository" }
        client = CrundiClient(OkHttpTransport(url!!, creds, "android-${BuildConfig.STORE}/${BuildConfig.VERSION_NAME}", "GitLiveTest"), scope)
        val projects = runBlocking { client.projects.list() }
        assertEquals("The server must hold only the try's projects", setOf("chk-git", "chk-two"), projects.map { it.alias }.toSet())
        for (p in projects) check(File(p.path).canonicalPath.startsWith(t.path + File.separator)) { "${p.alias} is ${p.path}, outside the try" }
        reseed()
    }

    @After fun stop() { scope.cancel(); one.shutdown() }

    // ─── Helpers ───

    private fun run(dir: File, vararg cmd: String, env: Map<String, String> = emptyMap(), ok: Boolean = true): Pair<Int, String> {
        val pb = ProcessBuilder(*cmd).directory(dir).redirectErrorStream(true)
        pb.environment().remove("PROJECTS_DIR"); pb.environment().remove("TELEGRAM_BOT_TOKEN")
        pb.environment().putAll(env)
        val p = pb.start()
        val out = p.inputStream.readBytes().decodeToString()
        check(p.waitFor(180, TimeUnit.SECONDS)) { "${cmd.joinToString(" ")} did not end" }
        if (ok) check(p.exitValue() == 0) { "${cmd.joinToString(" ")} failed: $out" }
        return p.exitValue() to out.trim()
    }

    /** git in the try's gitproj (or [dir]), its output. */
    private fun git(vararg a: String, dir: File = gitproj): String = run(dir, "git", *a).second
    private fun gitOk(vararg a: String, dir: File = gitproj): Boolean = run(dir, "git", *a, ok = false).first == 0
    private fun head(dir: File = gitproj) = git("rev-parse", "HEAD", dir = dir)
    private fun branch() = git("branch", "--show-current")
    private fun status() = git("status", "--porcelain=v1")

    private fun reseed() {
        run(root, "node", "scripts/seed-git-try.mjs", "$tryDir/devdata", "chk", tryDir!!, "--again",
            env = mapOf("TRY_DIR" to tryDir, "DOTENV_PATH" to "$tryDir/devdata/.env"))
        check(File(gitproj, ".git").exists())
    }

    private fun open(project: String = "chk-git"): GitTabStore {
        val s = GitTabStore(client.git, project, scope, setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH), MemoryGitPrefs(), events = client.events.changes("git", "git-op"), everyMs = 700)
        scope.launch { s.watch() }
        scope.launch { s.said.collect { said += it } }
        val t0 = System.currentTimeMillis()
        scope.launch {
            var last = ""
            s.state.collect { st -> val b = "doing=${st.doing} ops=${st.ops.values.map { "${it.id}:${it.act}:${it.state}" }} ask=${st.ask?.preview?.title} failures=${st.failures.values.map { it.code }} said=${said.size}"; if (b != last) { last = b; trace += "${System.currentTimeMillis() - t0}ms $b" } }
        }
        await(s, "the repositories") { it.loaded && it.repos.isNotEmpty() }
        return s
    }

    private fun brief(st: GitTabState) = "doing=${st.doing} ops=${st.ops.values.map { "${it.act}:${it.state}" }} failures=${st.failures.mapValues { "${it.value.code}: ${it.value.error}" }} ask=${st.ask?.preview?.title} form=${st.form?.act}/${st.form?.error} said=$said"

    private fun await(s: GitTabStore, what: String, ms: Long = 30_000, ok: (GitTabState) -> Boolean): GitTabState = runBlocking {
        withTimeoutOrNull(ms) { s.state.first { ok(it) } } ?: throw AssertionError("Waited for $what; the store shows ${brief(s.state.value)}")
    }

    /** The act has ended: nothing doing or running in [repo]. */
    private fun settle(s: GitTabStore, repo: String = "", what: String = "the act to end"): GitTabState {
        Thread.sleep(150)
        return await(s, what) { it.doing[repo] == null && it.opIn(repo) == null && it.form?.busy != true && it.ask?.busy != true }
    }

    /** Settled, and no failure shown. */
    private fun done(s: GitTabStore, what: String, repo: String = ""): GitTabState {
        val st = settle(s, repo, what)
        assertNull("$what failed: ${brief(st)}", st.failures[repo])
        return st
    }

    /** The repository row as the store has it once the server's list moved past [before] (its rev). */
    private fun fresh(s: GitTabStore, repo: String = "", what: String = "the list to show the change", ok: (GitTabState) -> Boolean): GitTabState {
        s.on { poke() }
        return await(s, what) { ok(it) }
    }

    /** The store said something [ok] within a few seconds (its words come a moment after the state). */
    private fun heard(what: String, ok: (String) -> Boolean) {
        val until = System.currentTimeMillis() + 5_000
        while (System.currentTimeMillis() < until) { if (synchronized(said) { said.any(ok) }) return; Thread.sleep(50) }
        throw AssertionError("Waited for $what; the store said $said")
    }

    private fun files(st: GitTabState, repo: String = "") = st.views[repo]?.info?.files.orEmpty()

    // ─── Reading ───

    @Test fun a_readsWhatTheServerHas() {
        val s = open()
        var st = s.state.value
        assertEquals(listOf("", "libs/shared", "tools/helper"), st.repos.map { it.repo })
        val rootRepo = st.repos[0]
        assertEquals("dev", rootRepo.head?.branch)
        assertEquals("origin/dev", rootRepo.upstream?.name)
        assertEquals(1, rootRepo.stashes)
        assertEquals("fix/login", rootRepo.worktrees.single().branch)
        assertTrue(st.repos[1].isSubmodule)
        assertEquals("nested", st.repos[2].kind)

        // Changes: the staged rename, a file staged and changed again, the CRLF file, names with spaces and accents.
        st = await(s, "the root's changes") { it.views[""]?.info != null }
        val fs = files(st)
        assertEquals("docs/old-name.md", fs.single { it.status == "renamed" }.from)
        assertEquals(listOf(true, false), fs.filter { it.file == "src/routes.js" }.map { it.staged }.sorted().reversed())
        assertTrue(fs.any { it.file == "docs/meeting notes.md" })
        assertTrue(fs.any { it.file == "docs/résumé.md" && it.status == "untracked" })

        // A diff with changed words.
        s.on { openDiff("", "src/server.js", "work") }
        st = await(s, "the diff of src/server.js") { it.diff?.data != null || it.diff?.error != null }
        assertNull(st.diff!!.error)
        val d = st.diff!!.data!!
        assertTrue("several hunks", d.hunks.size >= 2)
        assertTrue("changed words marked", d.hunks.flatMap { it.lines }.any { it.w.isNotEmpty() })
        assertTrue(d.token.isNotEmpty())
        // The CRLF file: its endings said, its lines without \r.
        s.on { openDiff("", "windows.bat", "work") }
        st = await(s, "the diff of windows.bat") { it.diff?.file == "windows.bat" && (it.diff.data != null || it.diff.error != null) }
        assertEquals("crlf", st.diff!!.data!!.eol)
        assertTrue(st.diff!!.data!!.hunks.flatMap { it.lines }.none { it.t.endsWith("\r") })
        // Names with a space and with accents, one of them new.
        for (f in listOf("docs/meeting notes.md" to "work", "docs/résumé.md" to "work", "docs/new-name.md" to "index")) {
            s.on { openDiff("", f.first, f.second) }
            st = await(s, "the diff of ${f.first}") { it.diff?.file == f.first && (it.diff.data != null || it.diff.error != null) }
            assertNull("${f.first}: ${st.diff!!.error}", st.diff!!.error)
            assertEquals(f.first, st.diff!!.data!!.file)
        }
        s.on { closeDiff() }

        // The graph and its next page (more than 100 commits: 60 more on a branch of their own).
        val tree = git("rev-parse", "main^{tree}")
        var tip = git("rev-parse", "main")
        repeat(60) { tip = git("commit-tree", tree, "-p", tip, "-m", "Many ${it + 1}") }
        git("branch", "many", tip)
        s.on { setView("graph") }
        s.on { openGraph("") }
        st = await(s, "the graph's first page") { it.graph[""]?.loading == false }
        assertNull(st.graph[""]!!.error)
        assertEquals(100, st.graph[""]!!.rows.size)
        assertFalse(st.graph[""]!!.end)
        s.on { moreGraph("") }
        st = await(s, "the graph's next page") { it.graph[""]?.loading == false && it.graph[""]!!.rows.size > 100 }
        val total = git("rev-list", "--all", "--count").toInt()
        assertTrue("every commit read once (${st.graph[""]!!.rows.size} of about $total)", st.graph[""]!!.rows.map { it.hash }.toSet().size == st.graph[""]!!.rows.size)
        assertTrue(st.graph[""]!!.end)
        assertTrue(st.graph[""]!!.rows.any { r -> r.refs.any { it.name == "dev" && it.current } })
        // Search.
        s.on { openGraph("", search = "Routes: add route 1") }
        st = await(s, "the search") { it.graph[""]?.loading == false && it.graph[""]!!.search.isNotEmpty() }
        assertTrue(st.graph[""]!!.flat)
        assertTrue(st.graph[""]!!.rows.isNotEmpty() && st.graph[""]!!.rows.all { it.subject.contains("Routes: add route 1") })

        // Refs: branches with the worktree's, remotes, tags; stashes.
        s.on { loadRefs(""); loadStashes("") }
        st = s.state.value
        val refs = st.refs[""]!!
        assertTrue(refs.branches.single { it.name == "dev" }.current)
        assertEquals("gitproj-fix", refs.branches.single { it.name == "fix/login" }.worktree?.name)
        assertTrue(refs.remotes.single { it.name == "origin" }.branches.any { it.name == "origin/feature/ready" })
        assertTrue(refs.tags.single { it.name == "v0.2" }.annotated)
        assertEquals("Half-done part 2", st.stashes[""]!!.single().message.substringAfter(": "))

        // A commit (a merge).
        val merge = git("rev-parse", "dev^{/Merge branch 'main' into dev}")
        s.on { openCommit("", merge) }
        st = await(s, "the merge's details") { it.commit("", merge)?.info != null || it.commit("", merge)?.error != null }
        val c = st.commit("", merge)!!.info!!
        assertEquals(2, c.parents.size)
        assertEquals("Merge branch 'main' into dev", c.subject)
        s.on { closePages() }

        // Compare dev with feature/clash.
        s.on { openCompare("", "dev", "feature/clash") }
        st = await(s, "the compare") { it.compare?.data != null || it.compare?.error != null }
        assertNull(st.compare!!.error)
        assertEquals(git("rev-list", "--count", "dev..feature/clash").toInt(), st.compare!!.data!!.aheadCount)
        assertEquals(git("rev-list", "--count", "feature/clash..dev").toInt(), st.compare!!.data!!.behindCount)
        s.on { back() }

        // File history and blame of a file with many commits.
        s.on { openFileHistory("", "src/app.js") }
        st = await(s, "the history of src/app.js") { it.history?.loading == false }
        assertNull(st.history!!.error)
        assertEquals(git("log", "--oneline", "--follow", "--", "src/app.js").lines().size, st.history!!.commits.size)
        s.on { setFileView(true) }
        st = await(s, "the blame of src/app.js") { it.blame?.loading == false }
        assertNull(st.blame!!.error)
        val b = st.blame!!.data!!
        assertEquals(File(gitproj, "src/app.js").readLines().size, b.lines)
        assertEquals(b.text.size, b.blocks.sumOf { it.count })

        // The other project: not a repository, two in its sub-folders.
        val two = open("chk-two")
        assertEquals(listOf("api", "web"), two.state.value.repos.map { it.repo }.sorted())
    }

    // ─── Changing ───

    /** The question the server asked, answered yes. */
    private fun yes(s: GitTabStore, what: String, tick: Boolean = false): GitTabState {
        val a = await(s, "the question of $what") { it.ask != null && !it.ask.busy }.ask!!
        assertTrue("$what asks in the server's words", a.preview.title.isNotEmpty() && a.preview.token.isNotEmpty())
        if (tick) {
            assertNotNull("$what carries a box", a.option)
            s.on { askOption(true) }
            await(s, "the question of $what asked again") { it.ask?.busy == false && it.ask.option?.on == true }
        }
        s.on { confirm() }
        await(s, "$what's question to close") { it.ask == null }
        return done(s, what)
    }

    /** The act ended, its question (when it asks one) answered yes. */
    private fun answered(s: GitTabStore, what: String): GitTabState {
        Thread.sleep(150)
        val st = await(s, "$what (or its question)") { (it.ask != null && !it.ask.busy) || (it.doing[""] == null && it.opIn("") == null) }
        return if (st.ask != null) yes(s, what) else done(s, what)
    }

    private fun stashes() = git("stash", "list").lines().filter { it.isNotBlank() }

    @Test fun b_changesTheWorkingCopy() {
        val s = open()
        await(s, "the root's changes") { it.views[""]?.info != null }

        // Stage and unstage a whole file.
        s.on { stage("", listOf("src/server.js")) }
        done(s, "stage")
        assertTrue(git("diff", "--cached", "--name-only").lines().contains("src/server.js"))
        fresh(s, what = "server.js staged in the store") { files(it).any { f -> f.file == "src/server.js" && f.staged } && files(it).none { f -> f.file == "src/server.js" && !f.staged } }
        s.on { unstage("", listOf("src/server.js")) }
        done(s, "unstage")
        assertFalse(git("diff", "--cached", "--name-only").lines().contains("src/server.js"))
        fresh(s, what = "server.js unstaged in the store") { files(it).none { f -> f.file == "src/server.js" && f.staged } }

        // A hunk, then single lines.
        s.on { openDiff("", "src/server.js", "work") }
        var st = await(s, "the diff of src/server.js") { it.diff?.data != null }
        val hunks = st.diff!!.data!!.hunks
        val first = hunks.first()
        s.on { lines("stage", listOf(DiffPick(first.id))) }
        done(s, "stage a hunk")
        // Said with its lines (it said "Staged 0 lines" before the server counted a whole hunk's).
        val n = first.lines.count { it.k == "+" || it.k == "-" }
        heard("the hunk's words") { it == "Staged $n lines" }
        val cached = git("diff", "--cached", "--", "src/server.js")
        for (l in first.lines.filter { it.k == "+" }) assertTrue("the hunk's line ${l.t} staged", cached.contains("+" + l.t))
        st = await(s, "the diff read again") { it.diff?.data != null && it.diff.data.hunks.size == hunks.size - 1 }
        val next = st.diff!!.data!!.hunks.first()
        val one = next.lines.indexOfFirst { it.k == "+" }
        s.on { lines("stage", listOf(DiffPick(next.id, listOf(one)))) }
        done(s, "stage one line")
        val cached2 = git("diff", "--cached", "--", "src/server.js")
        assertTrue("the one line staged", cached2.contains("+" + next.lines[one].t))
        next.lines.filterIndexed { i, l -> l.k == "+" && i != one }.forEach { assertFalse("only that line: ${it.t}", cached2.contains("+" + it.t)) }
        // Unstage that line again, from the staged side.
        s.on { openDiff("", "src/server.js", "index") }
        st = await(s, "the staged diff") { it.diff?.of == "index" && it.diff.data != null }
        val staged = st.diff!!.data!!.hunks.first { h -> h.lines.any { it.k == "+" && it.t == next.lines[one].t } }
        s.on { lines("unstage", listOf(DiffPick(staged.id, listOf(staged.lines.indexOfFirst { it.k == "+" && it.t == next.lines[one].t })))) }
        done(s, "unstage one line")
        assertFalse(git("diff", "--cached", "--", "src/server.js").contains("+" + next.lines[one].t))
        s.on { closeDiff() }

        // Discard, with its question.
        s.on { discard("", listOf(GitChangedFile("docs/meeting notes.md", status = "modified"))) }
        yes(s, "discard")
        assertFalse(status().contains("meeting notes.md"))

        // Commit what is staged (the rename among it), then amend it.
        s.on { setDraft("", "Live: the staged work") }
        s.on { commit("") }
        done(s, "commit")
        assertEquals("Live: the staged work", git("log", "-1", "--format=%s"))
        val parent = git("rev-parse", "HEAD~1")
        s.on { setDraft("", "Live: the staged work, amended") }
        s.on { amend("") }
        done(s, "amend")
        assertEquals("Live: the staged work, amended", git("log", "-1", "--format=%s"))
        assertEquals(parent, git("rev-parse", "HEAD~1"))
        fresh(s, what = "the head moved in the store") { it.repos.first().head?.hash == head() }
        // The rename is history now: the file's history follows it.
        s.on { openFileHistory("", "docs/new-name.md") }
        st = await(s, "the history of docs/new-name.md") { it.history?.loading == false }
        assertNull(st.history!!.error)
        assertTrue("the rename named", st.history!!.commits.any { it.from == "docs/old-name.md" })
        assertTrue(st.history!!.commits.size >= 2)
        s.on { closePages() }

        // Stash with new files, pop; stash again, apply, drop.
        assertEquals(1, stashes().size)
        s.on { stashSave("", "Live stash", untracked = true) }
        done(s, "stash")
        assertEquals(2, stashes().size)
        assertFalse(File(gitproj, "notes/todo.md").exists())
        assertEquals("", git("status", "--porcelain=v1", "--untracked-files=all").lines().filterNot { it.contains("libs/shared") || it.isBlank() }.joinToString("\n"))
        st = await(s, "the stashes in the store") { it.stashes[""]?.size == 2 }
        var live = st.stashes[""]!!.first { it.message.contains("Live stash") }
        s.on { stash("", "pop", live.hash) }
        done(s, "pop")
        assertEquals(1, stashes().size)
        assertTrue(File(gitproj, "notes/todo.md").exists())
        s.on { stashSave("", "Live stash 2", untracked = true) }
        done(s, "stash again")
        st = await(s, "the second stash in the store") { it.stashes[""]?.any { x -> x.message.contains("Live stash 2") } == true }
        live = st.stashes[""]!!.first { it.message.contains("Live stash 2") }
        s.on { stash("", "apply", live.hash) }
        done(s, "apply")
        assertEquals(2, stashes().size)
        assertTrue(File(gitproj, "notes/todo.md").exists())
        s.on { stash("", "drop", live.hash) }
        yes(s, "drop")
        assertEquals(1, stashes().size)
        await(s, "the dropped stash gone from the store") { it.stashes[""]?.size == 1 }
    }

    /** A failure says how the store's doing and operations went just before it. */
    private fun traced(body: () -> Unit) = try { body() } catch (e: Throwable) {
        throw AssertionError("${e.message}\n  said: $said\n  the store went:\n    ${trace.takeLast(14).joinToString("\n    ")}", e)
    }

    @Test fun c_remotesBranchesAndTags() = traced {
        val s = open()
        // Put the uncommitted work away first, so pull and checkout have a clean tree.
        s.on { stashSave("", "Out of the way", untracked = true) }
        done(s, "stash")

        // Fetch: origin's two commits come in; dev is behind by them.
        s.on { fetch("") }
        done(s, "fetch")
        assertEquals(git("rev-parse", "origin/dev"), git("ls-remote", "origin", "refs/heads/dev").split('\t').first())
        st(fresh(s, what = "dev behind by 2") { it.repos.first().behind == 2 })
        // Pull.
        s.on { pull("") }
        done(s, "pull")
        assertEquals(git("rev-parse", "origin/dev"), head())
        // A commit of our own, then push.
        File(gitproj, "live.txt").writeText("from the live test\n")
        s.on { stage("", listOf("live.txt")) }; done(s, "stage live.txt")
        s.on { setDraft("", "Live: a file to push") }; s.on { commit("") }; done(s, "commit live.txt")
        s.on { push("") }
        done(s, "push")
        assertEquals("dev on origin; the store went ${trace.takeLast(8)}", head(), git("ls-remote", "origin", "refs/heads/dev").split('\t').first())
        // Push to… another remote.
        val backup = File(tryDir!!, "gitproj-backup.git")
        backup.deleteRecursively()
        run(File(tryDir!!), "git", "init", "-q", "--bare", backup.path)
        git("remote", "add", "backup", backup.path)
        s.on { pushBranch("", null, remote = "backup") }
        done(s, "push to backup")
        assertEquals(head(), git("rev-parse", "dev", dir = backup))
        assertEquals("origin/dev", git("rev-parse", "--abbrev-ref", "dev@{upstream}"))

        // A branch: create (checked out), a commit on it, rename, push with its upstream, back to dev, delete here and on origin.
        s.on { createBranch("", "live/one") }
        done(s, "branch-create")
        assertEquals("live/one", branch())
        File(gitproj, "one.txt").writeText("one\n")
        s.on { stage("", listOf("one.txt")) }; done(s, "stage one.txt")
        s.on { setDraft("", "Live: one") }; s.on { commit("") }; done(s, "commit one")
        s.on { branchRename("", "live/one", "live/two") }
        done(s, "branch-rename")
        assertEquals("live/two", branch())
        s.on { pushBranch("", "live/two", setUpstream = true) }
        done(s, "push live/two")
        assertEquals("live/two's upstream; the store went ${trace.takeLast(8)}", "origin/live/two", run(gitproj, "git", "rev-parse", "--abbrev-ref", "live/two@{upstream}", ok = false).second)
        s.on { checkout("", ref = "dev") }
        done(s, "checkout dev")
        assertEquals("dev", branch())
        s.on { branchDelete("", "live/two", hasRemote = true) }
        yes(s, "branch-delete", tick = true)
        assertFalse(gitOk("rev-parse", "--verify", "-q", "refs/heads/live/two"))
        assertEquals("", git("ls-remote", "origin", "refs/heads/live/two"))
        // A branch on origin only: delete it there.
        git("push", "-q", "origin", "dev:refs/heads/live/three")
        s.on { fetch("") }; done(s, "fetch live/three")
        s.on { remoteBranchDelete("", "origin/live/three") }
        yes(s, "remote-branch-delete")
        assertEquals("", git("ls-remote", "origin", "refs/heads/live/three"))

        // A tag: create with a message, push, delete here and on origin.
        s.on { tagCreate("", "v9.9", at = head(), message = "Live tag") }
        done(s, "tag-create")
        assertEquals("tag", git("cat-file", "-t", "v9.9"))
        s.on { tagPush("", "v9.9") }
        done(s, "tag-push")
        assertTrue(git("ls-remote", "--tags", "origin").contains("refs/tags/v9.9"))
        s.on { tagDelete("", "v9.9") }
        yes(s, "tag-delete", tick = true)
        assertFalse(gitOk("rev-parse", "--verify", "-q", "refs/tags/v9.9"))
        assertFalse(git("ls-remote", "--tags", "origin").contains("refs/tags/v9.9"))
        s.on { loadRefs("") }
        assertTrue(s.state.value.refs[""]!!.tags.none { it.name == "v9.9" })
    }

    private fun st(x: GitTabState) = x

    // ─── History ───

    /** The form's preview read (or its error). */
    private fun formReady(s: GitTabStore, what: String) = await(s, "the $what form") { it.form != null && !it.form.loading }.form!!

    /** The form sent; a question it raises (confirm, stale) answered with the new preview's token. */
    private fun submit(s: GitTabStore, what: String, more: Map<String, Any?> = emptyMap()) {
        s.on { submitForm(more) }
        repeat(2) {
            val st = await(s, "the $what form to be answered") { it.form == null || !it.form.busy }
            if (st.form == null) return
            assertNull("$what: ${st.form.error}", st.form.error)
            s.on { submitForm(more) }
        }
        await(s, "the $what form to close") { it.form == null }
    }

    private fun mergeHead() = File(gitproj, ".git/MERGE_HEAD").exists()
    private fun rebasing() = File(gitproj, ".git/rebase-merge").exists() || File(gitproj, ".git/rebase-apply").exists()

    /** Every conflicted file of [repo] opened in turn, each part chosen ([side] a or b), and resolved. */
    private fun resolveAll(s: GitTabStore, side: String = "b") {
        s.on { loadConflicts("") }
        var st = await(s, "the conflicts") { it.conflicts[""]?.files?.isNotEmpty() == true }
        val names = st.conflicts[""]!!.files.map { it.file }
        assertEquals(names, git("diff", "--name-only", "--diff-filter=U").lines().filter { it.isNotBlank() }.sorted().let { u -> names.filter { it in u } })
        s.on { openConflict("", names.first()) }
        var seen = 0
        while (true) {
            st = await(s, "a conflicted file") { it.conflict?.data != null || it.conflict?.error != null || it.conflict == null }
            val c = st.conflict ?: break
            assertNull("${c.file}: ${c.error}", c.error)
            val parts = c.data!!.parts.mapNotNull { it.n }
            assertTrue("${c.file} has parts", parts.isNotEmpty())
            // Part by part.
            for (n in parts) { s.on { choose(n, side) } }
            assertTrue(s.state.value.conflict!!.ready)
            val file = c.file
            s.on { resolve() }
            await(s, "$file resolved") { it.conflict?.file != file && it.doing[""] == null }
            assertFalse("$file has no markers", File(gitproj, file).readText().contains("<<<<<<<"))
            seen++
            if (seen > names.size) error("The conflicts did not end: ${brief(s.state.value)}")
        }
        assertEquals(names.size, seen)
        assertEquals("", git("diff", "--name-only", "--diff-filter=U"))
    }

    @Test fun d_mergesRebasesPicksRevertsResets() = traced {
        val s = open()
        s.on { stashSave("", "Out of the way", untracked = true) }
        done(s, "stash")

        // Merge feature/ready: clean, a merge commit.
        s.on { openForm("", "merge", mapOf("ref" to "feature/ready")) }
        assertNotNull(formReady(s, "merge").preview)
        submit(s, "merge feature/ready", mapOf("noFf" to true))
        done(s, "merge feature/ready")
        assertTrue(gitOk("merge-base", "--is-ancestor", "feature/ready", "HEAD"))
        assertEquals(2, git("rev-list", "--parents", "-n1", "HEAD").split(' ').size - 1)
        val readyMerge = head()

        // Merge feature/clash: it stops on conflicts, resolved part by part, then Continue.
        s.on { openForm("", "merge", mapOf("ref" to "feature/clash")) }
        formReady(s, "merge feature/clash")
        submit(s, "merge feature/clash")
        settle(s, what = "the merge to stop")
        assertTrue("the merge stopped", mergeHead())
        await(s, "the store to say it stopped") { it.repos.first().doing?.kind == "merge" }
        resolveAll(s)
        s.on { continueOp("") }
        done(s, "continue the merge")
        assertFalse(mergeHead())
        assertEquals(git("rev-parse", "feature/clash"), git("rev-parse", "HEAD^2"))
        fresh(s, what = "the merge ended in the store") { it.repos.first().doing == null }

        // The same once more, with Abort.
        git("reset", "-q", "--hard", readyMerge)
        s.on { openForm("", "merge", mapOf("ref" to "feature/clash")) }
        formReady(s, "merge feature/clash again")
        submit(s, "merge feature/clash again")
        settle(s, what = "the merge to stop again")
        assertTrue(mergeHead())
        s.on { abortOp("") }
        answered(s, "abort the merge")
        assertFalse(mergeHead())
        assertEquals(readyMerge, head())
        fresh(s, what = "the abort in the store") { it.repos.first().doing == null }

        // A rebase that stops: feature/clash onto dev. Its first stop resolved and continued; its next skipped.
        s.on { rebase("", onto = "dev", branch = "feature/clash") }
        answered(s, "the rebase, until it stops")
        assertTrue("the rebase stopped", rebasing())
        await(s, "the store to say it is rebasing") { it.repos.first().doing?.kind == "rebase" }
        resolveAll(s)
        s.on { continueOp("") }
        answered(s, "the rebase to go on")
        assertTrue("it stops again on the next commit", rebasing())
        await(s, "the store to say it can skip") { it.repos.first().doing?.canSkip == true }
        s.on { skipOp("") }
        answered(s, "skip")
        assertFalse(rebasing())
        assertEquals("feature/clash", branch())
        assertTrue(gitOk("merge-base", "--is-ancestor", "dev", "feature/clash"))
        assertTrue(File(gitproj, "src/clash.js").exists())
        s.on { checkout("", ref = "dev") }
        done(s, "back to dev")

        // Cherry-pick two commits, made on a branch of their own.
        git("checkout", "-q", "-b", "picks")
        val picks = (1..2).map { i -> File(gitproj, "pick$i.txt").writeText("pick $i\n"); git("add", "pick$i.txt"); git("commit", "-q", "-m", "Pick $i"); head() }
        git("checkout", "-q", "dev")
        s.on { cherryPick("", picks) }
        done(s, "cherry-pick")
        assertEquals(listOf("Pick 2", "Pick 1"), git("log", "-2", "--format=%s").lines())
        assertTrue(File(gitproj, "pick1.txt").exists() && File(gitproj, "pick2.txt").exists())

        // Revert a merge (its first parent kept).
        s.on { revert("", readyMerge, parent = 1) }
        done(s, "revert the merge")
        assertTrue(git("log", "-1", "--format=%s").startsWith("Revert"))
        assertFalse(File(gitproj, "src/ready.js").exists())

        // The three resets: soft (the commit undone, its change staged), mixed (unstaged), hard (gone).
        val reverted = head()
        val before = git("rev-parse", "HEAD~1")
        s.on { openForm("", "reset", mapOf("hash" to before, "mode" to "mixed")) }
        val f = formReady(s, "reset")
        s.on { formArgs(f.args + ("mode" to "soft")) }
        await(s, "the soft reset's preview") { it.form?.args?.get("mode") == "soft" && !it.form.loading }
        submit(s, "reset --soft")
        done(s, "reset --soft")
        assertEquals(before, head())
        assertTrue(git("diff", "--cached", "--name-only").contains("src/ready.js"))
        s.on { openForm("", "reset", mapOf("hash" to before, "mode" to "mixed")) }
        formReady(s, "reset --mixed")
        submit(s, "reset --mixed")
        done(s, "reset --mixed")
        assertEquals("", git("diff", "--cached", "--name-only"))
        assertTrue(status().contains("src/ready.js"))
        s.on { openForm("", "reset", mapOf("hash" to reverted, "mode" to "mixed")) }
        val h = formReady(s, "reset --hard")
        s.on { formArgs(h.args + ("mode" to "hard")) }
        await(s, "the hard reset's preview") { it.form?.args?.get("mode") == "hard" && !it.form.loading }
        submit(s, "reset --hard")
        done(s, "reset --hard")
        assertEquals(reverted, head())
        assertEquals("", git("status", "--porcelain=v1", "--untracked-files=no").lines().filterNot { it.contains("libs/shared") || it.isBlank() }.joinToString("\n"))

        // A commit checked out (detached HEAD), and back.
        val old = git("rev-parse", "HEAD~3")
        s.on { checkout("", hash = old) }
        answered(s, "check out a commit")
        assertEquals("", branch())
        assertEquals(old, head())
        fresh(s, what = "detached in the store") { it.repos.first().head?.detached == true }
        s.on { checkout("", ref = "dev") }
        done(s, "back to dev")
        assertEquals("dev", branch())
        fresh(s, what = "on dev in the store") { it.repos.first().head?.branch == "dev" }
    }

    // ─── Refusals ───

    @Test fun e_refusals() = traced {
        val s = open()
        await(s, "the root's changes") { it.views[""]?.info != null }

        // A merge with something staged (the seed's staged rename and routes.js): refused, nothing merged.
        val was = head()
        s.on { openForm("", "merge", mapOf("ref" to "feature/ready")) }
        val f = formReady(s, "merge with something staged")
        if (f.error == null && f.preview != null) {
            s.on { submitForm() }
            await(s, "the refusal") { (it.form == null || !it.form.busy) && it.doing[""] == null }
        }
        val st = settle(s, what = "the refused merge")
        val words = st.form?.error ?: st.failures[""]?.error
        assertNotNull("the merge is refused and says why: ${brief(st)} form=${st.form}", words)
        assertEquals(was, head())
        assertFalse(mergeHead())
        s.on { closeForm(); dismissFailure("") }

        // A stale token: the file changes between the question and its answer.
        s.on { discard("", listOf(GitChangedFile("src/server.js", status = "modified"))) }
        val ask = await(s, "the discard question") { it.ask != null && !it.ask.busy }.ask!!
        File(gitproj, "src/server.js").appendText("// changed meanwhile\n")
        s.on { confirm() }
        val again = await(s, "the question asked again") { it.ask?.stale == true && !it.ask.busy }.ask!!
        assertTrue(again.preview.token != ask.preview.token)
        assertTrue("nothing discarded yet", File(gitproj, "src/server.js").readText().contains("changed meanwhile"))
        s.on { confirm() }
        await(s, "the question to close") { it.ask == null }
        done(s, "discard after the stale question")
        assertFalse(File(gitproj, "src/server.js").readText().contains("changed meanwhile"))

        // Busy: an act while another runs (a slow pre-commit hook holds the amend).
        val hook = File(gitproj, ".git/hooks/pre-commit")
        hook.writeText("#!/bin/sh\nsleep 4\n"); hook.setExecutable(true)
        try {
            s.on { amend("") }
            // The last commit is on origin: asked first.
            await(s, "the amend's question") { it.ask != null && !it.ask.busy }
            s.on { confirm() }
            await(s, "the amend to run") { it.opIn("") != null }
            Thread.sleep(400)
            val r = s.on { client.git.act("chk-git", null, "branch-create", mapOf("name" to "while-busy")) }
            assertTrue("refused as busy: $r", r is mv.obitech.crundi.api.GitDo.Failed && r.error.code == "busy")
            assertFalse(gitOk("rev-parse", "--verify", "-q", "refs/heads/while-busy"))
            await(s, "the amend's question to close", ms = 60_000) { it.ask == null }
            done(s, "the amend")
            heard("the amend's words") { it.startsWith("Amended") }
        } finally { hook.delete() }

        // Deleting the branch you are on.
        s.on { branchDelete("", "dev") }
        val gone = settle(s, what = "the refused delete")
        val why = gone.failures[""]?.error
        assertNull("refused before any question", gone.ask)
        assertEquals("deleting dev is refused: ${brief(gone)}", "current-branch", gone.failures[""]?.code)
        assertTrue(gitOk("rev-parse", "--verify", "-q", "refs/heads/dev"))
        println("LIVE refusals: merge staged = $words; delete current = $why")
    }
}
