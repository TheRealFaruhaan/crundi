package mv.obitech.crundi.ui.workspace.files

import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.text.input.TextFieldValue
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.Credentials
import mv.obitech.crundi.api.OkHttpTransport
import mv.obitech.crundi.ui.workspace.PickedFile
import mv.obitech.crundi.ui.workspace.git.GitOpen
import mv.obitech.crundi.ui.workspace.git.GitTabStore
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The Files tab against a real server, from its store to the disk. Skipped unless CRUNDI_TRY_URL and CRUNDI_TRY_TOKEN
 * name one that runs on this machine with the projects of scripts/seed-git-try.mjs and nothing else: it writes there.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class FilesServerTest {
    private val one = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + one)
    private val toasts = ArrayList<String>()
    private lateinit var api: CrundiClient
    private lateinit var root: String
    private lateinit var alias: String
    private lateinit var s: FilesStore

    @Before fun find() = runBlocking {
        val url = System.getenv("CRUNDI_TRY_URL").orEmpty()
        val token = System.getenv("CRUNDI_TRY_TOKEN").orEmpty()
        assumeTrue("no server given", url.isNotEmpty() && token.isNotEmpty())
        api = CrundiClient(OkHttpTransport(url, object : Credentials { override fun token() = token; override fun renew(stale: String?) = token }, "android-test/99.0.0", "test"), scope)
        val all = api.projects.list()
        assertEquals("only the seeded projects", setOf("git", "two"), all.map { it.alias.substringAfterLast('-') }.toSet())
        val git = all.first { it.alias.endsWith("-git") }
        // What a run that failed left behind.
        listOf("crlf.bat", "big.txt", "raw.txt", "p.svg", "up one.bin", "up two.bin", "empty.txt", "decks", "cards", "new one.js", "two.js", "late.js").forEach { File(git.path, it).deleteRecursively() }
        open(git.alias)
    }
    private fun open(project: String) = runBlocking {
        alias = project
        val real = ServerFiles(ApplicationProvider.getApplicationContext(), api, project)
        val port = object : FilesPort by real { override fun toast(text: String) { toasts += text }; override fun copy(text: String) {} }
        s = FilesStore(port, scope, project).apply { canRename = true; gitOn = true }
        on { s.showTree(false); s.go(null); s.loadRepos() }
        until("the folder") { s.folder != null && s.repos.isNotEmpty() }
        root = s.folder!!.path
    }
    @After fun end() { scope.cancel(); one.close() }

    private fun <T> on(run: () -> T): T = runBlocking { withContext(one) { run().also { Snapshot.sendApplyNotifications() } } }
    private fun until(what: String, ok: () -> Boolean) = runBlocking {
        val done = withTimeoutOrNull(15_000) { while (!withContext(one) { ok() }) delay(20); true }
        assertTrue("$what did not come. Error: ${s.error}, question: ${s.question?.spec?.title} ${s.question?.error}, name: ${s.naming?.refused}, said: $toasts", done == true)
    }
    private fun names() = s.items.map { it.name }
    private fun item(name: String) = s.items.first { it.name == name }
    private fun disk(path: String) = File(root, path)
    private fun type(d: FileDoc, text: String) = on { d.text = TextFieldValue(text) }
    private fun opened(path: String): FileDoc = on { s.openFile(joinPath(root, path)) }.also { d -> until("$path opened") { d.body != DocBody.Loading } }
    private fun named(name: String, ask: () -> Unit) { on { ask(); s.answerName(name) }; until("the name $name") { s.naming == null || s.naming!!.refused != null } }

    @Test fun listAndSearch() {
        assertTrue(names().containsAll(listOf("docs", "src", "README.md"))); assertTrue(s.inside && s.items.first().isDir)
        on { s.go(joinPath(root, "docs")) }; until("docs") { s.folder!!.path.endsWith("docs") }
        assertTrue("meeting notes.md" in names() && "r\u00e9sum\u00e9.md" in names())
        on { s.search("ROUTES"); s.runSearch(0) }; until("the matches") { s.found != null }
        assertEquals(listOf("routes.js" to "src"), s.found!!.items.map { it.item.name to it.folder })
        on { s.go(joinPath(root, "not-there")) }; until("the folder above") { s.folder!!.path == root }
        assertTrue(toasts.last().startsWith("That folder no longer exists"))
    }

    @Test fun readAndSave() {
        val d = opened("docs/r\u00e9sum\u00e9.md"); assertEquals(DocBody.Text, d.body)
        type(d, "\u00e9t\u00e9 \u2713\n"); on { s.save(d) }; until("the save") { !d.saving && !d.dirty }
        assertEquals("\u00e9t\u00e9 \u2713\n", disk("docs/r\u00e9sum\u00e9.md").readText())
        // Written by somebody else since: asked, and no leaves it.
        disk("docs/r\u00e9sum\u00e9.md").writeText("theirs\n")
        type(d, "mine\n"); on { s.save(d) }; until("the question") { s.question != null }
        assertEquals("Save over a newer r\u00e9sum\u00e9.md?", s.question!!.spec.title)
        on { s.answer(false) }; until("the no") { !d.saving }; assertTrue(d.changed && d.dirty); assertEquals("theirs\n", disk("docs/r\u00e9sum\u00e9.md").readText())
        // Closed with a save, over the newer one.
        var closed = false
        on { s.close(d) { closed = true } }; until("the question") { s.question != null }; on { s.answer(true) }; until("the newer file's question") { s.question?.spec?.confirm == "Save over it" }
        on { s.answer(true) }; until("the close") { closed }
        assertEquals("mine\n", disk("docs/r\u00e9sum\u00e9.md").readText()); assertNull(s.question)
        // A file of Windows keeps its line ends.
        disk("crlf.bat").writeText("@echo off\r\necho one\r\n")
        val w = opened("crlf.bat"); type(w, w.text.text.replace("one", "two")); on { s.save(w) }; until("the save") { !w.saving && !w.dirty }
        assertEquals("@echo off\r\necho two\r\n", disk("crlf.bat").readText())
        // Gone from the disk: said, and put back by a save.
        disk("crlf.bat").delete(); on { s.recheck(w) }; until("gone") { w.gone }
        on { s.save(w) }; until("the save") { !w.saving && !w.gone }; assertTrue(disk("crlf.bat").delete())
    }

    @Test fun whatCannotBeShown() {
        disk("big.txt").writeText("x".repeat(1_100_000)); disk("raw.txt").writeBytes(ByteArray(300) { (it % 7).toByte() })
        assertEquals(DocBody.NotShown("It is larger than 1 MB: 1.0 MB."), opened("big.txt").body)
        assertEquals(DocBody.NotShown("It looks like a binary file, 300 B."), opened("raw.txt").body)
        assertEquals("This file is not there", (opened("none.txt").body as DocBody.Failed).title)
        disk("p.svg").writeText("<svg xmlns='http://www.w3.org/2000/svg' width='40' height='20'><rect width='40' height='20'/></svg>")
        assertEquals(40 to 20, (opened("p.svg").body as DocBody.Picture).picture.let { it.width to it.height })
        listOf("big.txt", "raw.txt", "p.svg").forEach { assertTrue(disk(it).delete()) }
    }

    @Test fun uploadAndDownload() {
        val bytes = ByteArray(700_000) { (it * 31).toByte() }
        fun picked(name: String, b: ByteArray) = PickedFile(name, b.size.toLong()) { b.inputStream() }
        on { s.upload(listOf(picked("up one.bin", bytes), picked("empty.txt", ByteArray(0))), root) }
        until("the uploads") { s.uploads.isEmpty() && "up one.bin" in names() && "empty.txt" in names() }
        assertTrue(bytes.contentEquals(disk("up one.bin").readBytes())); assertEquals(0L, disk("empty.txt").length())
        on { s.upload(listOf(picked("up one.bin", ByteArray(3)), picked("up two.bin", ByteArray(4))), root) }; until("the question") { s.question != null }
        assertEquals("Replace \u201cup one.bin\u201d?", s.question!!.spec.title)
        on { s.answerOther() }; until("the rest") { s.uploads.isEmpty() && "up two.bin" in names() }; assertEquals(700_000L, disk("up one.bin").length())
        on { s.upload(listOf(picked("up one.bin", ByteArray(3))), root) }; until("the question") { s.question != null }
        assertNull(s.question!!.alt); on { s.answer(true) }; until("the replacing") { s.uploads.isEmpty() && disk("up one.bin").length() == 3L }
        disk("up one.bin").writeBytes(bytes)
        val sink = java.io.ByteArrayOutputStream()
        runBlocking { api.files.download(alias, joinPath(root, "up one.bin"), sink) }; assertTrue(bytes.contentEquals(sink.toByteArray()))
        on { s.download(listOf(FileItem("up one.bin", joinPath(root, "up one.bin"), false, 700_000))) }; until("the download") { s.downloads.isEmpty() }
        assertEquals("Saved up one.bin to Downloads", toasts.last())
        on { s.delete(s.items.filter { it.name.startsWith("up ") || it.name == "empty.txt" }) }; until("the question") { s.question != null }
        assertEquals("Delete 3 files?", s.question!!.spec.title); on { s.answer(true) }; until("the delete") { s.question == null && "empty.txt" !in names() }
        assertFalse(disk("up one.bin").exists() || disk("up two.bin").exists() || disk("empty.txt").exists())
    }

    @Test fun newRenameMoveAndDelete() {
        named("decks") { s.create(true, root) }; until("the folder") { "decks" in names() }; assertTrue(disk("decks").isDirectory)
        named("new one.js") { s.create(false, root) }; until("the file") { s.doc?.name == "new one.js" && "new one.js" in names() }
        // Taken, though the list here does not know it yet: the server says so and the form stays.
        disk("late.js").writeText("late")
        named("late.js") { s.rename(item("new one.js")) }; assertEquals("\u201clate.js\u201d already exists", s.naming?.refused); on { s.naming = null }
        named("late.js") { s.create(false, root) }; assertEquals("\u201clate.js\u201d already exists", s.naming?.refused); on { s.naming = null }
        named("two.js") { s.rename(item("new one.js")) }; until("the new name") { "two.js" in names() }
        assertNull(s.naming); assertEquals("two.js", s.doc!!.name); assertTrue(disk("two.js").exists() && !disk("new one.js").exists())
        // Cut and put into the folder; the open file goes with it. Copied beside itself it takes another name.
        on { s.clip(listOf(item("two.js").path), false); s.paste(item("decks").path) }; until("the move") { "two.js" !in names() }
        assertEquals(joinPath(joinPath(root, "decks"), "two.js"), s.doc!!.path); assertTrue(disk("decks/two.js").exists())
        on { s.clip(listOf(item("late.js").path), true); s.paste(root) }; until("the copy") { names().count { it.startsWith("late") } == 2 }
        assertTrue(toasts.last().contains("that name was taken"))
        named("cards") { s.rename(item("decks")) }; until("the folder's name") { "cards" in names() }; assertTrue(s.doc!!.path.contains("cards"))
        on { s.delete(s.items.filter { it.name == "cards" || it.name.startsWith("late") }); }; until("the question") { s.question != null }
        assertEquals("Delete 2 files and 1 folder?", s.question!!.spec.title)
        on { s.answer(true) }; until("the delete") { s.question == null && "cards" !in names() }; assertFalse(disk("cards").exists()); assertNull(s.doc)
    }

    @Test fun intoGit() {
        FilesGit.into { path, view -> GitOpen.open(alias, path, view) }
        fun git(path: String, view: String): GitTabStore {
            assertTrue("$path is in a repository", s.canGit(path))
            val g = GitTabStore(api.git, alias, scope, emptySet())
            runBlocking { withContext(one) { g.refresh() } }
            on { s.toGit(path, view); val (p, v) = GitOpen.take(alias)!!; assertTrue(g.openPath(p, v)) }
            return g
        }
        val routes = joinPath(joinPath(root, "src"), "routes.js")
        git(routes, "history").let { g -> until("the history") { g.state.value.history?.loading == false }; val h = g.state.value.history!!; assertNull(h.error); assertTrue(h.commits.size > 3); assertEquals("src/routes.js", h.file) }
        git(routes, "blame").let { g -> until("the blame") { g.state.value.blame?.loading == false }; val b = g.state.value.blame!!; assertNull(b.error); assertTrue(b.data!!.text.isNotEmpty()) }
        git(routes, "diff").let { g -> until("the change") { g.state.value.diff?.loading == false }; val d = g.state.value.diff!!; assertNull(d.error); assertEquals("work", d.of); assertTrue(d.data!!.add > 0) }
        val d = opened("src/routes.js"); until("its change is known") { d.inGit }
        // A repository in a folder of a project that is not one.
        open(alias.removeSuffix("git") + "two")
        assertFalse(s.canGit(joinPath(root, "README.md")))
        git(joinPath(joinPath(root, "web"), "index.html"), "history").let { g -> until("the history") { g.state.value.history?.loading == false }; assertEquals("web" to "index.html", g.state.value.history!!.let { it.repo to it.file }); assertTrue(g.state.value.history!!.commits.isNotEmpty()) }
    }
}
