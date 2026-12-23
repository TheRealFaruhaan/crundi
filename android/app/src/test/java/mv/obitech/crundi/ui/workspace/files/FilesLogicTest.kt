package mv.obitech.crundi.ui.workspace.files

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.text.input.TextFieldValue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.workspace.PickedFile
import mv.obitech.crundi.ui.workspace.files.FakeFiles.Companion.ROOT
import mv.obitech.crundi.ui.workspace.files.FakeFiles.Companion.SEATS
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Files tab without its screen (build spec 7b, F1 to F14): names and words, and what the store does with a server. */
@OptIn(ExperimentalCoroutinesApi::class)
class FilesLogicTest {
    private val port = FakeFiles()
    private fun run(body: suspend TestScope.(FilesStore) -> Unit) = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val s = FilesStore(port, scope, "harbour").apply { canRename = true }
        s.go(SEATS)
        body(s)
    }
    private fun FilesStore.item(name: String) = items.first { it.name == name }
    private fun FilesStore.names() = rows.map { when (it) { is FileRow.Up -> ".."; is FileRow.Entry -> it.item.name; is FileRow.Note -> it.text } }
    private fun picked(name: String, size: Long = 10) = PickedFile(name, size) { ByteArray(size.toInt()).inputStream() }

    // ─── Names, sizes, kinds ───

    @Test fun pathsOfBothKinds() {
        assertEquals("b.js", baseName("/a/b.js")); assertEquals("b.js", baseName("C:\\a\\b.js")); assertEquals("a", baseName("/a/"))
        assertEquals("/a", parentOf("/a/b")); assertEquals("/", parentOf("/a")); assertEquals("C:\\", parentOf("C:\\a")); assertEquals("", parentOf("a"))
        assertTrue(underPath("C:\\p", "C:/p/x")); assertFalse(underPath("/a/b", "/a/bc")); assertTrue(underPath("/", "/a"))
        assertEquals("C:\\p\\x", joinPath("C:\\p", "x")); assertEquals("/p/x", joinPath("/p/", "x"))
        assertEquals("src/a.js", relPath("/p", "/p/src/a.js")); assertEquals("/q/a", relPath("/p", "/q/a"))
        assertEquals("p", saidFolder("/x/p", "/x/p")); assertEquals("src", saidFolder("/x/p", "/x/p/src"))
        assertEquals("/b/c/d", movedPath("/a/c/d", "/a", "/b")); assertEquals("/ab", movedPath("/ab", "/a", "/b"))
    }

    @Test fun sizesAsTheWebSaysThem() {
        assertEquals(listOf("", "0 B", "412 B", "3.1 KB", "88 KB", "3.4 MB", "1.0 MB"), listOf(-1L, 0, 412, 3174, 90_112, 3_565_158, 1_048_300).map(::fileSize))
    }

    @Test fun kindsAndIcons() {
        assertEquals(FileKind.Picture, FileKinds.of("a.SVG")); assertEquals(FileKind.Pdf, FileKinds.of("a.pdf")); assertEquals(FileKind.Text, FileKinds.of("a.kt"))
        assertTrue(FileKinds.isBinary("x.db")); assertTrue(FileKinds.isSource("x.svg"))
        assertEquals(listOf("folder", "code", "docker", "settings", "git-branch", "lock", "file", "book"), listOf("src" to true, "a.js" to false, "Dockerfile" to false, ".env.local" to false, ".gitignore" to false, "package-lock.json" to false, "LICENSE" to false, "a.pdf" to false).map { FileKinds.icon(it.first, it.second) })
    }

    @Test fun badNames() {
        assertNotNull(fileNameError("a/b")); assertNotNull(fileNameError("a\\b")); assertNotNull(fileNameError("..")); assertNull(fileNameError(".env"))
        assertEquals("Permission denied: /p/x", plainError("EACCES: permission denied, scandir '/p/x'", "/p/x"))
        // The path not known (a project's own folder, a first load): no colon and no path, as the web's.
        assertEquals("Permission denied", plainError("EACCES: permission denied", ""))
        assertEquals("It is not there", plainError("ENOENT: no such file or directory", ""))
    }

    @Test fun pathWithALine() {
        assertEquals("src/a.js" to 12, pathAndLine("src/a.js:12")); assertEquals("src/a.js" to 12, pathAndLine("src/a.js:12:5"))
        assertEquals("C:\\a.js" to 0, pathAndLine("C:\\a.js")); assertEquals("a.js" to 0, pathAndLine("a.js"))
    }

    // ─── Code colours ───

    @Test fun colours() {
        val c = FileCode.highlight(FakeFiles.HOLD, "js")
        fun at(s: String) = FileCode.colorAt(c, FakeFiles.HOLD.indexOf(s))
        assertEquals(DsColors.Series5, at("import")); assertEquals(DsColors.Series7, at("'./store.js'")); assertEquals(DsColors.Series2, at("60_000")); assertEquals(DsColors.Series2, at("MINUTE"))
        assertEquals(DsColors.Series1, at("holdSeat")); assertEquals(DsColors.T3, at("/** A seat")); assertEquals(DsColors.T1, at("holds }"))
        val y = "a: 1 # it's\nurl: http://x"
        assertEquals(DsColors.T3, FileCode.colorAt(FileCode.highlight(y, "yml"), y.indexOf("it's")))
        val j = "{\"a\": \"b\"}"
        assertEquals(DsColors.T1, FileCode.colorAt(FileCode.highlight(j, "json"), 1)); assertEquals(DsColors.Series7, FileCode.colorAt(FileCode.highlight(j, "json"), 6))
        val h = "<a href=\"x\">it's</a>"
        assertEquals(DsColors.Series8, FileCode.colorAt(FileCode.highlight(h, "html"), 1)); assertEquals(DsColors.Series6, FileCode.colorAt(FileCode.highlight(h, "html"), 3))
        // Whatever is thrown at it, it ends and keeps the text.
        for (bad in listOf("\"", "'", "`", "/*", "<", "<!--", "\\", "\"\\", "'''", "#", "<a href=\"")) for (l in listOf("js", "py", "html", "md", "sql", "css", "json")) assertEquals(bad, FileCode.highlight(bad, l).text)
    }

    @Test fun aLongJsonIsColouredInNoTime() {
        val b = "{" + (1..40_000).joinToString(",") { "\"k$it\" : \"v$it\"" } + "}"
        val t = System.nanoTime(); val c = FileCode.highlight(b, "json"); val ms = (System.nanoTime() - t) / 1_000_000
        assertTrue("it took $ms ms", ms < 5000)
        assertEquals(DsColors.T1, FileCode.colorAt(c, b.indexOf("k1"))); assertEquals(DsColors.Series7, FileCode.colorAt(c, b.indexOf("v1")))
    }

    // ─── Folders, the tree, a search ───

    @Test fun listAndTree() = run { s ->
        assertEquals(listOf("..", "fixtures", "icons", "deck-photo.jpg"), s.names().take(4))
        s.wide = true; s.go(null)
        assertTrue(s.asTree); assertEquals("public", s.names().first())
        s.fold("$ROOT/src"); s.fold("$ROOT/src/photos")
        assertEquals(listOf("src", "checkout", "photos", "Empty", "search", "seats", "app.js"), s.names().let { it.subList(it.indexOf("src"), it.indexOf("src") + 7) })
        s.fold("$ROOT/src"); assertFalse("app.js" in s.names())
    }

    @Test fun sameAnswerChangesNothing() = run { s ->
        val f = s.folder; val i = s.items
        s.refresh()
        assertTrue(f === s.folder); assertTrue(i === s.items)
    }

    @Test fun aFolderThatCannotBeRead() = run { s ->
        port.refuse["list $SEATS/icons"] = ApiException(500, "EACCES: permission denied")
        s.go("$SEATS/icons")
        assertEquals("$SEATS/icons", s.lost); assertEquals("Permission denied: $SEATS/icons", s.error); assertEquals(listOf<FileRow>(FileRow.Up(SEATS)), s.rows)
        port.refuse.clear(); s.refresh()
        assertNull(s.lost); assertEquals("$SEATS/icons", s.folder?.path)
    }

    /** F77: a second look at the folder on show that fails, offline too, keeps its rows and says why over them; the next answer, or another folder, clears it. */
    private val OFFLINE = "The server cannot be reached. Check the connection and try again."

    @Test fun aRefreshThatFailsKeepsTheRows() = run { s ->
        s.go(SEATS)
        val rows = s.rows
        port.refuse["list $SEATS"] = ApiException(0, "Could not reach the server")
        s.refresh()
        assertEquals(SEATS, s.folder?.path); assertTrue(rows == s.rows); assertNull(s.lost); assertNull(s.error)
        assertEquals(OFFLINE, s.stale)
        assertTrue("no toast for it", port.toasts.none { it == OFFLINE })
        port.refuse["list $SEATS"] = ApiException(500, "EACCES: permission denied")
        s.refresh()
        assertEquals("Permission denied: $SEATS", s.stale); assertTrue(rows == s.rows)
        port.refuse.clear(); s.refresh()
        assertNull(s.stale)
        port.refuse["list $SEATS"] = ApiException(0, "Could not reach the server")
        s.refresh(); assertEquals(OFFLINE, s.stale)
        port.refuse.clear(); s.go("$ROOT/src")
        assertNull("another folder clears it", s.stale)
    }

    @Test fun aFolderThatIsGone() = run { s ->
        s.go("$SEATS/nowhere")
        assertEquals(SEATS, s.folder?.path); assertEquals("That folder no longer exists. Showing src/seats instead", port.toasts.last())
    }

    @Test fun searchAsksOnceForTheLastWords() = run { s ->
        s.search("h"); s.search("ho"); s.search("hold")
        assertTrue(port.asked.none { it.startsWith("search") })
        testScheduler.advanceTimeBy(300)
        assertEquals(listOf("search hold"), port.asked.filter { it.startsWith("search") })
        assertEquals("3 matches. Ignored files are not searched.", matchWords(s.found!!)); assertEquals("src/seats", (s.rows.first() as FileRow.Entry).folder)
        s.clearSearch(); assertNull(s.found); assertEquals("..", s.names().first())
        assertEquals("1 match", matchWords(FileFound("q", listOf(FileFound.Hit(FileItem("a", "/a", false), "")))))
        assertEquals("1+ matches", matchWords(FileFound("q", listOf(FileFound.Hit(FileItem("a", "/a", false), "")), more = true)))
    }

    @Test fun crumbsKeepWhatIsAboveBehindOne() = run { s ->
        val (above, steps) = crumbsOf(s, wide = false)
        assertEquals(listOf("home", "crew", "projects"), above.map { it.name }); assertEquals(listOf("harbour", "src", "seats"), steps.map { it.name })
        assertEquals(6, crumbsOf(s, wide = true).second.size)
        s.confined = true
        assertEquals(0, crumbsOf(s, wide = true).first.size); assertEquals(3, crumbsOf(s, wide = true).second.size)
    }

    // ─── Choosing, cutting, moving ───

    @Test fun choosing() = run { s ->
        s.pick("$SEATS/hold.js"); assertTrue(s.picking)
        s.toggle("$SEATS/map.js"); assertEquals(2, s.chosen.size)
        s.toggle("$SEATS/map.js"); s.toggle("$SEATS/hold.js"); assertTrue("on the phone it goes on with none", s.picking)
        s.one("$SEATS/hold.js"); s.range("$SEATS/holds.log"); assertEquals(listOf("hold.js", "hold.test.js", "holds.log"), s.chosenItems().map { it.name })
        assertFalse(s.allChosen); s.all(); assertEquals(s.items.size, s.chosen.size); assertTrue(s.allChosen)
        s.all(); assertTrue("a second time, none, and the choosing goes on", s.chosen.isEmpty() && s.picking)
    }

    @Test fun cutAndPaste() = run { s ->
        s.openFile("$SEATS/hold.js")
        s.clip(listOf("$SEATS/hold.js"), false); assertTrue(s.isCut("$SEATS/hold.js")); assertTrue(s.chosen.isEmpty())
        s.go("$ROOT/src/checkout"); s.paste(s.target())
        assertNull(s.clip); assertTrue("$ROOT/src/checkout/hold.js" in port.disk)
        assertEquals("the open file goes with it", "$ROOT/src/checkout/hold.js", s.docs[0].path)
        assertEquals("Moved hold.js to src/checkout", port.toasts.last())
        s.clip(listOf("$ROOT/src/checkout/pay.js"), true); s.paste("$ROOT/src/checkout")
        assertEquals("Copied pay.js to src/checkout. Renamed to pay.js (1): that name was taken", port.toasts.last())
    }

    @Test fun whereARowMayLand() = run { s ->
        assertTrue(s.canDrop(listOf("$SEATS/hold.js"), "$SEATS/fixtures")); assertFalse("it is there already", s.canDrop(listOf("$SEATS/hold.js"), SEATS))
        assertFalse("not in itself", s.canDrop(listOf("$SEATS/fixtures"), "$SEATS/fixtures"))
        s.go("/home/crew"); assertFalse("outside the project nothing moves", s.canDrop(listOf("/home/crew/projects"), "/home"))
    }

    @Test fun moreThanTheServerTakesInOneGo() = run { s ->
        val all = (1..450).map { "$SEATS/f$it.txt" }; all.forEach { port.disk[it] = "x" }
        s.transfer(all, "$ROOT/src/search", false)
        assertEquals(0, all.count { it in port.disk }); assertEquals("Moved 450 items to src/search", port.toasts.last())
        // One lot is refused: the others are there, and both are said.
        val back = (1..250).map { "$ROOT/src/search/f$it.txt" }
        port.refuse["copy " + back.take(200).joinToString(",") + " $SEATS"] = ApiException(500, "The disk is full")
        s.transfer(back, SEATS, true)
        assertEquals("Copied 50 items to src/seats", port.toasts.takeLast(2)[0]); assertTrue("The disk is full" in port.toasts.last())
    }

    @Test fun aLateAnswerForAFolderIsNotTaken() = run { s ->
        s.wide = true; s.go(ROOT)
        val gate = CompletableDeferred<Unit>(); var first = true
        port.slow = { d -> if (d == "$ROOT/src/checkout" && first) { first = false; gate.await() } }
        s.fold("$ROOT/src"); s.fold("$ROOT/src/checkout")
        port.disk["$ROOT/src/checkout/new.js"] = "x"; s.refresh(); assertTrue("new.js" in s.names())
        gate.complete(Unit); assertTrue("the older list came last", "new.js" in s.names())
    }

    // ─── New, rename, delete ───

    @Test fun newFile() = run { s ->
        s.create(false, SEATS)
        val n = s.naming!!
        assertEquals("New file in src/seats", n.title); assertEquals("hold.js is already here", n.wrong("hold.js")); assertNotNull(n.wrong("a/b")); assertNull(n.wrong(""))
        s.answerName("hold.js"); assertTrue(port.asked.none { it.startsWith("create") })
        s.answerName(" aisle.js ")
        assertNull(s.naming); assertEquals("$SEATS/aisle.js", s.doc?.path); assertTrue(s.doc!!.editing); assertEquals(listOf("$SEATS/aisle.js"), s.chosen)
    }

    @Test fun olderServerSaysSo() = run { s ->
        port.refuse["mkdir $SEATS/new"] = ApiException(404, "Not found")
        s.create(true, SEATS); s.answerName("new")
        assertEquals("New folder is not supported by this server", s.naming?.refused)
        s.canRename = false; s.gitOn = true; s.loadRepos()
        val menu = rowItems(s, s.item("hold.js")).mapNotNull { it.title }
        assertFalse("Rename…" in menu); assertFalse("New folder" in menu); assertTrue("File history" in menu)
        s.gitOn = false; assertFalse("Blame" in rowItems(s, s.item("hold.js")).mapNotNull { it.title })
    }

    @Test fun renameChoosesTheNameAndIsFollowed() = run { s ->
        s.openFile("$SEATS/hold.js"); s.clip(listOf("$SEATS/hold.js"), true)
        s.rename(s.item("hold.js")); assertEquals(4, s.naming!!.chosen); assertNull(s.naming!!.wrong("Hold.js"))
        s.answerName("keep.js")
        assertEquals("$SEATS/keep.js", s.doc?.path); assertEquals(listOf("$SEATS/keep.js"), s.clip?.paths); assertEquals("Renamed to keep.js", port.toasts.last())
        s.rename(FileItem("fixtures", "$SEATS/fixtures", true)); assertEquals(8, s.naming!!.chosen)
    }

    @Test fun deleteAsksAndSaysWhatGoes() = run { s ->
        assertEquals("Delete 2 files and 1 folder?", s.deleteSpec(listOf(s.item("hold.js"), s.item("map.js"), s.item("icons"))).title)
        assertTrue(s.deleteSpec(listOf(s.item("icons"))).body.endsWith("It is a folder: everything in it goes too."))
        val d = s.openFile("$SEATS/hold.js"); d.text = TextFieldValue("mine")
        s.delete(listOf(s.item("hold.js")))
        assertEquals("hold.js is open with changes that are not saved.", s.question!!.spec.note)
        s.answer(false); assertNull(s.question); assertTrue("$SEATS/hold.js" in port.disk)
        s.delete(listOf(s.item("hold.js"))); s.answer(true)
        assertFalse("$SEATS/hold.js" in port.disk); assertTrue("unsaved text stays, and says so", d.gone && d in s.docs); assertEquals("Deleted hold.js", port.toasts.last())
        s.save(d); assertEquals("mine", port.disk["$SEATS/hold.js"]); assertFalse(d.gone)
    }

    @Test fun deleteThatIsRefusedStays() = run { s ->
        port.refuse["delete $SEATS/map.js"] = ApiException(400, "It is in use")
        s.delete(listOf(s.item("map.js"))); s.answer(true)
        assertEquals("map.js: It is in use", s.question?.error); assertFalse(s.question!!.busy)
        s.answer(false); assertNull(s.question)
    }

    @Test fun menuHasNoRuleAtItsEnds() = run { s ->
        s.go("/home/crew/projects")
        for (i in s.items) { val m = rowItems(s, i).tidy(); assertNotNull(m.first().title); assertNotNull(m.last().title); assertFalse("outside, nothing is changed", m.any { it.title == "Delete…" || it.title == "Cut" }) }
        s.go(SEATS)
        assertEquals(listOf("Open", "Select", null, "Cut", "Copy", "Copy the path", "Rename…", null, "New file", "New folder", "Download", null, "Delete…"), rowItems(s, s.item("hold.js")).tidy().map { it.title })
        assertEquals("Edit the source", rowItems(s, s.item("lower-deck.svg"))[1].title)
    }

    // ─── Uploads and downloads ───

    @Test fun uploadsGoOneByOneAndAFailedOneStays() = run { s ->
        val gate = CompletableDeferred<Unit>()
        port.hold = { f, p -> if (f.name == "a.png") { p(4, 10); gate.await() } }
        port.refuse["upload $SEATS/b.png"] = ApiException(413, "Payload Too Large")
        s.upload(listOf(picked("a.png"), picked("b.png"), picked("c.png"), picked("empty.txt", 0)), SEATS)
        assertEquals(4, s.uploads.size); assertTrue(s.uploads[0].running); assertEquals("4 B of 10 B", s.uploads[0].words); assertFalse(s.uploads[1].running)
        gate.complete(Unit)
        assertEquals(listOf("b.png"), s.uploads.map { it.file.name }); assertEquals("The file is too large for the server", s.uploads[0].error)
        assertTrue("create $SEATS/empty.txt" in port.asked); assertEquals("Uploaded 3 files to src/seats", port.toasts.last())
        port.refuse.clear(); s.retry(s.uploads[0]); assertTrue(s.uploads.isEmpty())
    }

    @Test fun uploadOverAFileAsks() = run { s ->
        s.upload(listOf(picked("map.js")), SEATS)
        assertEquals("Replace \u201cmap.js\u201d?", s.question?.spec?.title); assertTrue(port.asked.none { it.startsWith("upload") })
        s.answer(true); assertTrue("upload $SEATS/map.js" in port.asked)
    }

    @Test fun uploadToAFolderNotLookedAtAsks() = run { s ->
        port.disk["$ROOT/src/checkout/new.js"] = "theirs"
        s.upload(listOf(picked("new.js")), "$ROOT/src/checkout")
        assertEquals("Replace \u201cnew.js\u201d?", s.question?.spec?.title); s.answer(false); assertEquals("theirs", port.disk["$ROOT/src/checkout/new.js"])
        // A folder that cannot be listed gets nothing from a server that would not say so itself.
        port.refuse["list $ROOT/src/checkout"] = ApiException(500, "EACCES: permission denied")
        s.upload(listOf(picked("new.js")), "$ROOT/src/checkout")
        assertTrue(port.asked.none { it.startsWith("upload") }); assertEquals("Nothing uploaded: src/checkout could not be read. Permission denied: $ROOT/src/checkout", port.toasts.last())
        s.guarded = true; port.guards = true
        s.upload(listOf(picked("other.js")), "$ROOT/src/checkout"); assertTrue("upload $ROOT/src/checkout/other.js fresh" in port.asked)
    }

    @Test fun aFileMadeInBetweenIsAskedAbout() = run { s ->
        s.guarded = true; port.guards = true
        // Both are made by somebody else while the first is on its way.
        port.hold = { f, p -> if (f.name == "a.png") { port.disk["$SEATS/a.png"] = "theirs"; port.disk["$SEATS/b.png"] = "theirs" }; p(f.size, f.size) }
        s.upload(listOf(picked("a.png"), picked("b.png"), picked("c.png"), picked("map.js")), SEATS)
        assertEquals("the one that was there", "Replace \u201cmap.js\u201d?", s.question?.spec?.title); s.answer(true)
        assertEquals("the rest is there, then these are asked about at once", "Replace 2 files?", s.question?.spec?.title); assertTrue("$SEATS/c.png" in port.disk)
        assertEquals("x", port.disk["$SEATS/map.js"]); assertEquals("theirs", port.disk["$SEATS/a.png"])
        s.answer(true); assertEquals("x", port.disk["$SEATS/a.png"]); assertEquals("x", port.disk["$SEATS/b.png"]); assertTrue(s.uploads.isEmpty()); assertEquals("Uploaded 4 files to src/seats", port.toasts.last())
        port.disk.remove("$SEATS/a.png"); port.disk.remove("$SEATS/b.png")
        s.upload(listOf(picked("a.png")), SEATS); s.answer(false); assertEquals("theirs", port.disk["$SEATS/a.png"]); assertTrue(s.uploads.isEmpty()); assertNull(s.question)
    }

    @Test fun anEmptyFileTakesAPlaceToo() = run { s ->
        s.upload(listOf(picked("map.js", 0)), SEATS); s.answer(true)
        assertEquals("", port.disk["$SEATS/map.js"]); assertTrue(s.uploads.isEmpty())
        s.guarded = true; port.guards = true
        s.upload(listOf(picked("map.css", 0), picked("e.txt", 0)), SEATS); s.answer(true)
        assertTrue("upload $SEATS/map.css" in port.asked && "upload $SEATS/e.txt fresh" in port.asked)
    }

    @Test fun downloadsGoOneAfterAnother() = run { s ->
        val gate = CompletableDeferred<Unit>()
        port.saving = { if (it.endsWith("map.js")) gate.await() }
        s.download(listOf(s.item("map.js"), s.item("map.css"), s.item("hold.js")))
        assertEquals(listOf("save $SEATS/map.js"), port.asked.filter { it.startsWith("save") }); assertEquals(3, s.downloads.size)
        gate.complete(Unit); assertTrue(s.downloads.isEmpty()); assertEquals(3, port.asked.count { it.startsWith("save") })
        port.saving = { awaitCancellation() }
        s.download(listOf(s.item("map.js"), s.item("map.css"))); s.cancelDownloads(); assertTrue(s.downloads.isEmpty())
        port.saving = {}; s.download(listOf(s.item("hold.js"))); assertEquals("Saved hold.js to Downloads", port.toasts.last())
        assertEquals("the second was not begun", 0, port.asked.takeLast(3).count { it == "save $SEATS/map.css" })
    }

    @Test fun uploadLeavesOutWhatIsThere() = run { s ->
        s.upload(listOf(picked("map.js"), picked("new.js")), SEATS)
        assertEquals("Leave out", s.question?.alt?.label)
        s.answerOther(); assertNull(s.question)
        assertEquals(listOf("upload $SEATS/new.js"), port.asked.filter { it.startsWith("upload") })
        s.upload(listOf(picked("map.js"), picked("map.css")), SEATS)
        assertNull("nothing would be left", s.question!!.alt); assertEquals(listOf("code" to "10 B", "code" to "10 B"), s.question!!.spec.files.map { it.icon to it.size })
        s.answer(false)
    }

    @Test fun uploadsCalledOff() = run { s ->
        port.hold = { _, _ -> awaitCancellation() }
        s.upload(listOf(picked("a.png"), picked("b.png")), SEATS); s.cancelUploads()
        assertTrue(s.uploads.isEmpty()); assertFalse("upload $SEATS/b.png" in port.asked)
        port.hold = { _, _ -> }; s.upload(listOf(picked("c.png")), SEATS); assertTrue("$SEATS/c.png" in port.disk)
    }

    // ─── Open files ───

    @Test fun textThatIsSavedKeepsItsLineEnds() = run { s ->
        port.disk["$SEATS/w.txt"] = "a\r\nb\r\n"
        val d = s.openFile("$SEATS/w.txt")
        assertEquals("a\nb\n", d.text.text); assertFalse(d.dirty)
        d.text = TextFieldValue("a\nc\n"); assertTrue(d.dirty)
        s.save(d); assertEquals("a\r\nc\r\n", port.disk["$SEATS/w.txt"]); assertFalse(d.dirty)
    }

    @Test fun aNewerFileIsNotWrittenOverUnasked() = run { s ->
        val d = s.openFile("$SEATS/hold.js")
        d.text = TextFieldValue("mine"); port.disk["$SEATS/hold.js"] = "Claude's"
        s.save(d); assertEquals("Save over a newer hold.js?", s.question?.spec?.title)
        s.answer(false); assertTrue(d.changed && d.dirty); assertEquals("Claude's", port.disk["$SEATS/hold.js"]); assertFalse(d.saving)
        s.save(d); s.answer(true); assertEquals("mine", port.disk["$SEATS/hold.js"]); assertFalse(d.changed || d.dirty)
    }

    /** F208: the newer copy is over 1 MB, so the check cannot read it: it counts as changed, and the person is asked. */
    @Test fun aNewerCopyTooLargeToReadIsAskedAbout() = run { s ->
        for (guard in listOf(false, true)) {
            s.guarded = guard; port.guards = guard; port.disk["$SEATS/hold.js"] = "first$guard"
            val d = s.openFile("$SEATS/hold.js"); s.load(d); d.text = TextFieldValue("mine$guard")
            port.disk["$SEATS/hold.js"] = "big$guard"
            port.refuse["read $SEATS/hold.js"] = ApiException(200, "File too large (>1MB)")
            s.save(d); assertEquals("Save over a newer hold.js?", s.question?.spec?.title); s.answer(false)
            assertEquals("big$guard", port.disk["$SEATS/hold.js"]); assertTrue(d.changed && d.dirty)
            s.save(d); s.answer(true); assertEquals("mine$guard", port.disk["$SEATS/hold.js"]); assertFalse(d.dirty)
            port.refuse.clear(); s.close(d)
        }
    }

    @Test fun aSaveNobodyCouldCheckIsNotMade() = run { s ->
        val d = s.openFile("$SEATS/hold.js"); d.text = TextFieldValue("mine"); port.disk["$SEATS/hold.js"] = "theirs"
        port.refuse["read $SEATS/hold.js"] = ApiException(500, "EIO"); s.save(d)
        assertEquals("theirs", port.disk["$SEATS/hold.js"]); assertTrue(d.failed!!, d.failed!!.startsWith("the file on disk could not be checked. ")); assertTrue(d.dirty)
    }

    @Test fun goneAndWrittenAgainIsAskedAbout() = run { s ->
        for (guard in listOf(false, true)) {
            s.guarded = guard; port.guards = guard; port.disk["$SEATS/hold.js"] = "first$guard"
            val d = s.openFile("$SEATS/hold.js"); s.load(d); d.text = TextFieldValue("mine")
            port.disk.remove("$SEATS/hold.js"); s.recheck(d); assertTrue(d.gone)
            port.disk["$SEATS/hold.js"] = "theirs"; s.save(d)
            assertEquals("Save over a newer hold.js?", s.question?.spec?.title); s.answer(false)
            assertEquals("theirs", port.disk["$SEATS/hold.js"]); assertTrue("said over the text", d.changed && !d.gone)
            s.save(d); s.answer(true); assertEquals("mine", port.disk["$SEATS/hold.js"]); assertFalse(d.dirty)
            // Gone without having been seen to go.
            d.text = TextFieldValue("mine 2"); port.disk.remove("$SEATS/hold.js"); s.save(d)
            assertEquals("Put hold.js back?", s.question?.spec?.title); s.answer(false); assertTrue(d.gone); assertFalse("$SEATS/hold.js" in port.disk)
            s.save(d); assertNull("asked once", s.question); assertEquals("mine 2", port.disk["$SEATS/hold.js"]); assertFalse(d.gone || d.dirty)
            s.close(d)
        }
    }

    @Test fun whatIsWrittenBetweenTheCheckAndTheSaveIsKept() = run { s ->
        s.guarded = true; port.guards = true
        val d = s.openFile("$SEATS/hold.js"); d.text = TextFieldValue("mine")
        port.before = { port.disk["$SEATS/hold.js"] = "theirs" }; s.save(d)
        assertEquals("Save over a newer hold.js?", s.question?.spec?.title)
        // And again while that was being asked: asked again.
        port.before = { port.disk["$SEATS/hold.js"] = "theirs 2" }; s.answer(true)
        assertEquals("theirs 2", port.disk["$SEATS/hold.js"]); assertEquals("Save over it", s.question?.spec?.confirm)
        s.answer(true); assertEquals("mine", port.disk["$SEATS/hold.js"]); assertFalse(d.dirty || d.saving)
        // The answer's revision is the next save's: nothing is read, nothing asked.
        val n = port.asked.size; d.text = TextFieldValue("mine 2"); s.save(d); assertEquals("mine 2", port.disk["$SEATS/hold.js"]); assertFalse(port.asked.drop(n).any { it.startsWith("read") })
    }

    @Test fun mixedLineEndsStayAsTheyAre() = run { s ->
        port.disk["$SEATS/m.txt"] = "a\r\nb\nc\r\nd\re\r\n"
        val d = s.openFile("$SEATS/m.txt"); assertEquals("a\nb\nc\nd\ne\n", d.text.text)
        d.text = TextFieldValue("a\nB\nc\nd\ne\n"); s.save(d); assertEquals("a\r\nB\nc\r\nd\re\r\n", port.disk["$SEATS/m.txt"])
        d.text = TextFieldValue("a\nB\nnew\nc\nd\ne\n"); d.text = TextFieldValue("a\nB\nnew\nc\nd\nE\n")
        s.save(d); assertEquals("a new line has the usual one", "a\r\nB\nnew\r\nc\r\nd\rE\r\n", port.disk["$SEATS/m.txt"])
        d.text = TextFieldValue("a\nE\n"); d.text = TextFieldValue(d.saved); assertFalse(d.dirty)
        d.text = TextFieldValue("a\nB\nnew\nc\nd\nE\nf"); s.save(d); assertEquals("a\r\nB\nnew\r\nc\r\nd\rE\r\nf", port.disk["$SEATS/m.txt"])
    }

    @Test fun comeBackTo() = run { s ->
        val d = s.openFile("$SEATS/hold.js")
        port.disk["$SEATS/hold.js"] = "new"; s.recheck(d); assertEquals("not changed here: the new text is shown", "new", d.text.text)
        d.text = TextFieldValue("mine"); port.disk["$SEATS/hold.js"] = "newer"; s.recheck(d); assertTrue(d.changed); assertEquals("mine", d.text.text)
        port.disk.remove("$SEATS/hold.js"); s.recheck(d); assertTrue(d.gone)
    }

    @Test fun saveThatFailsKeepsTheText() = run { s ->
        val d = s.openFile("$SEATS/hold.js"); d.text = TextFieldValue("mine")
        port.refuse["write $SEATS/hold.js"] = ApiException(500, "EACCES: permission denied"); s.save(d)
        assertEquals("Permission denied: $SEATS/hold.js", d.failed); assertTrue(d.dirty); assertFalse(d.saving)
    }

    @Test fun closingAsksOnlyWhenSomethingIsLost() = run { s ->
        val a = s.openFile("$SEATS/hold.js"); val b = s.openFile("$SEATS/map.js")
        s.close(b); assertEquals(listOf(a), s.docs.toList()); assertTrue(s.doc === a)
        a.text = TextFieldValue("mine"); var closed = false
        s.close(a) { closed = true }; assertEquals("Discard your changes?", s.question?.spec?.title)
        s.answer(false); assertFalse(closed)
        s.close(a) { closed = true }; assertEquals("Save and close", s.question?.spec?.confirm); s.answerOther(); assertTrue(closed); assertNull(s.doc)
    }

    @Test fun saveAndClose() = run { s ->
        fun typed() = s.openFile("$SEATS/hold.js").also { it.text = TextFieldValue("mine") }
        var closed = false
        // Refused: the question stays and says why, and so does the text.
        val a = typed(); port.refuse["write $SEATS/hold.js"] = ApiException(400, "The disk is full")
        s.close(a) { closed = true }; s.answer(true)
        assertEquals("The disk is full", s.question?.error); assertFalse(closed || s.question!!.busy); assertTrue(a.dirty)
        port.refuse.clear(); s.answer(true)
        assertTrue(closed); assertNull(s.question); assertEquals("mine", port.disk["$SEATS/hold.js"]); assertNull(s.doc)
        // Newer on disk: its own question comes over this one, and a no leads back to it.
        val b = s.openFile("$SEATS/hold.js").also { it.text = TextFieldValue("mine 2") }; closed = false
        port.disk["$SEATS/hold.js"] = "Claude's"
        s.close(b) { closed = true }; s.answer(true)
        assertEquals("Save over a newer hold.js?", s.question?.spec?.title); s.answer(false)
        assertEquals("Discard your changes?", s.question?.spec?.title); assertEquals("Not saved: the file on disk is newer", s.question?.error)
        s.answer(true); s.answer(true)
        assertTrue(closed); assertNull(s.question); assertEquals("mine 2", port.disk["$SEATS/hold.js"])
    }

    @Test fun whatCannotBeShown() = run { s ->
        assertEquals("It looks like a binary file, 3.4 MB.", (s.openFile("$SEATS/seats.db").body as DocBody.NotShown).why)
        port.disk["$SEATS/odd"] = "a\u0000b"; assertTrue(s.openFile("$SEATS/odd").body is DocBody.NotShown)
        port.disk["$SEATS/big.txt"] = "x"; port.refuse["read $SEATS/big.txt"] = ApiException(400, "File too large")
        assertEquals("It is larger than 1 MB: 1 B.", (s.openFile("$SEATS/big.txt").body as DocBody.NotShown).why)
        assertEquals("This file is not there", (s.openFile("$SEATS/none.js").body as DocBody.Failed).title)
        port.disk["$SEATS/latin"] = "caf\ufffd"; val l = s.openFile("$SEATS/latin", edit = true); assertFalse(l.editable || l.editing)
    }

    @Test fun aChatsShortPath() = run { s ->
        val d = s.openFile("src/seats/hold.js", line = 7)
        assertEquals("$SEATS/hold.js", d.path); assertTrue(d === s.openFile("$SEATS/hold.js")); assertTrue(d === s.find("src/seats/hold.js"))
    }

    @Test fun outsideIsReadOnly() = run { s ->
        s.go("/home/crew/projects/notes"); port.disk["/home/crew/projects/notes/a.md"] = "x"
        val d = s.openFile("/home/crew/projects/notes/a.md", edit = true)
        assertTrue(d.outside); assertFalse(d.editing); d.text = TextFieldValue("y"); s.save(d); assertEquals("x", port.disk["/home/crew/projects/notes/a.md"])
    }

    @Test fun findAndReplace() = run { s ->
        port.disk["$SEATS/f.txt"] = "Seat seat SEAT"
        val d = s.openFile("$SEATS/f.txt", edit = true); d.find = FindState()
        s.findIn(d, "seat"); assertEquals(listOf(0, 5, 10), d.find!!.hits.map { it.from }); assertEquals("1 of 3", d.find!!.words)
        d.find = d.find!!.step(-1); assertEquals("3 of 3", d.find!!.words)
        d.find = d.find!!.copy(put = "x"); s.replace(d, false); assertEquals("Seat seat x", d.text.text); assertEquals(2, d.find!!.hits.size)
        s.replace(d, true); assertEquals("x x x", d.text.text); assertEquals("None", d.find!!.words)
    }

    @Test fun findInThreeWays() = run { s ->
        port.disk["$SEATS/f.txt"] = "Seat seats a_seat (seat) seat1\nseat 12"
        val d = s.openFile("$SEATS/f.txt", edit = true); d.find = FindState()
        s.findIn(d, "seat"); assertEquals("1 of 6", d.find!!.words)
        s.findAs(d, d.find!!.copy(sameCase = true)); assertEquals("1 of 5", d.find!!.words)
        s.findAs(d, d.find!!.copy(sameCase = false, word = true)); assertEquals("Seat, (seat) and the last line's, from where it was", "2 of 3", d.find!!.words)
        s.findAs(d, d.find!!.copy(word = false, regex = true)); s.findIn(d, "^seat"); assertEquals("each line has a start", listOf(0, 31), d.find!!.hits.map { it.from })
        s.findIn(d, "(sea"); assertEquals("Not valid", d.find!!.words); assertTrue(d.find!!.hits.isEmpty())
        s.replace(d, true); assertFalse("nothing to replace", d.dirty)
        s.findIn(d, "(sea)(t) (\\d+)"); assertEquals("1 of 1", d.find!!.words)
        d.find = d.find!!.copy(put = "$3$2$$ $& $9"); s.replace(d, false)
        assertTrue(d.text.text, d.text.text.endsWith("\n12t$ seat 12 $9"))
        s.findIn(d, "x*"); assertTrue("one of no length is a place", d.find!!.hits.isNotEmpty())
        // What stood for a group stands for itself without the box.
        port.disk["$SEATS/g.txt"] = "a.b axb"; val e = s.openFile("$SEATS/g.txt", edit = true); e.find = FindState(put = "$1")
        s.findIn(e, "a.b"); assertEquals("1 of 1", e.find!!.words); s.replace(e, true); assertEquals("$1 axb", e.text.text)
    }

    @Test fun replaceAllIsAllOfThem() = run { s ->
        port.disk["$SEATS/f.txt"] = "a ".repeat(5000)
        val d = s.openFile("$SEATS/f.txt", edit = true); d.find = FindState(put = "b")
        s.findIn(d, "a"); assertEquals("1 of 2000+", d.find!!.words)
        s.replace(d, true); assertEquals("b ".repeat(5000), d.text.text)
    }

    @Test fun threeAnswersShareTheRow() {
        assertEquals(listOf(100, 100, 100), mv.obitech.crundi.ui.ds.askShares(listOf(70, 76, 90), 300))
        assertEquals(listOf(90, 90, 120), mv.obitech.crundi.ui.ds.askShares(listOf(70, 76, 120), 300))
    }

    @Test fun linesAndPlaces() {
        assertEquals(1, lineOf("a\nb", 2)); assertEquals(0, lineOf("a\nb", 1)); assertEquals(2, startOfLine("a\nb\nc", 1)); assertEquals(4, startOfLine("a\nb\nc", 9))
    }

    @Test fun zoomKeepsThePictureInSight() {
        val z = ZoomState().apply { room = Size(400f, 800f); fitted = Size(400f, 300f); fit = .5f }
        assertEquals(50, z.percent)
        z.turn(); assertEquals(100, z.percent)
        z.pan(Offset(9999f, 9999f)); assertEquals(200f, z.x, .1f); assertEquals("it is lower than its room: it stays in the middle", 0f, z.y, .1f)
        z.turn(); assertEquals(1f, z.k, .001f); assertEquals(0f, z.x, .001f)
        z.to(100f); assertEquals(ZoomState.MOST, z.k, .001f)
    }
}
