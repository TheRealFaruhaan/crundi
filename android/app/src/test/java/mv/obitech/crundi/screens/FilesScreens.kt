package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.ui.ds.DsAskBody
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workspace.PickedFile
import mv.obitech.crundi.ui.workspace.files.FakeFiles
import mv.obitech.crundi.ui.workspace.files.FakeFiles.Companion.ROOT
import mv.obitech.crundi.ui.workspace.files.FakeFiles.Companion.SEATS
import mv.obitech.crundi.ui.workspace.files.FakePdf
import mv.obitech.crundi.ui.workspace.files.FileItem
import mv.obitech.crundi.ui.workspace.files.FilePicture
import mv.obitech.crundi.ui.workspace.files.FileUpload
import mv.obitech.crundi.ui.workspace.files.FilesStore
import mv.obitech.crundi.ui.workspace.files.FilesTab
import mv.obitech.crundi.ui.workspace.files.FindState
import mv.obitech.crundi.ui.workspace.files.NameForm
import mv.obitech.crundi.ui.workspace.files.docMenu
import mv.obitech.crundi.ui.workspace.files.rowItems
import mv.obitech.crundi.ui.workspace.files.tidy
import org.junit.Test
import org.robolectric.annotation.Config

/** The Files tab (build spec 7b, 7.2) in the mockup's states, at a phone's 390; "-wide" at 1280, the tree or the list beside the open files. */
@Config(qualifiers = "+w390dp-h844dp")
open class FilesScreens : ScreenshotTest() {
    protected open val at = ""
    protected open val wide = false
    private val fake = FakeFiles()

    /** A store that has answered already, at [dir] (wide: at the project, unfolded down to it). */
    private fun store(dir: String = SEATS, list: Boolean = !wide): FilesStore = FilesStore(fake, CoroutineScope(SupervisorJob() + Dispatchers.Unconfined), "harbour").apply {
        canRename = true; gitOn = true; loadRepos(); this.wide = this@FilesScreens.wide
        showTree(!list)
        if (list) go(dir) else { go(ROOT); listOf("$ROOT/src", "$ROOT/src/checkout", SEATS).forEach(::fold) }
    }
    private fun hold(s: FilesStore) = s.openFile("$SEATS/hold.js", 3174)
    private fun show(name: String, s: FilesStore, over: (@Composable () -> Unit)? = null) = shoot(name + at) {
        DsTheme {
            Box(Modifier.fillMaxSize()) {
                FilesTab(s, dsPhone())
                if (over != null) Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = if (wide) Alignment.Center else Alignment.BottomCenter) { over() }
            }
        }
    }

    @Test fun folder() = show("files-folder", store().apply { if (wide) { hold(this); openFile("$ROOT/src/checkout/pay.js"); select(docs[0]) } })
    @Test fun list() { if (wide) show("files-list", store(list = true).apply { hold(this) }) }
    @Test fun none() { if (wide) show("files-none", store()) }
    @Test fun outside() = show("files-outside", store("/home/crew/projects", list = true))
    @Test fun empty() = show("files-emptydir", store("$ROOT/src/photos", list = true))
    @Test fun failed() = show("files-listerror", store(list = true).apply { fake.refuse["list $SEATS/icons"] = ApiException(500, "EACCES: permission denied"); go("$SEATS/icons") })
    @Test fun noProject() = show("files-no-project", FilesStore(fake, CoroutineScope(Dispatchers.Unconfined), null))
    @Test fun found() = show("files-search", store().apply { search("hold"); runSearch(0) })
    @Test fun nothingFound() = show("files-nomatch", store().apply { search("jetty"); runSearch(0) })
    @Test fun chosen() = show("files-selected", store(list = true).apply { if (wide) hold(this); choose(listOf("hold.js", "hold.test.js", "map.js").map { "$SEATS/$it" }, true) })
    @Test fun cut() = show("files-cut", store(list = true).apply { clip(listOf("hold.js", "hold.test.js", "map.js").map { "$SEATS/$it" }, false) })
    @Test fun clip() = show("files-clip", store("$ROOT/src/checkout", list = true).apply { clip(listOf("hold.js", "hold.test.js", "map.js").map { "$SEATS/$it" }, false) })
    @Test fun upload() = show("files-upload", store(list = true).apply {
        fun f(id: Int, n: String, size: Long) = FileUpload(id, PickedFile(n, size) { ByteArray(0).inputStream() }, SEATS)
        uploads += f(1, "timetable.pdf", 900_000).apply { error = "The file is too large for the server" }
        uploads += f(2, "deck-photo-2.jpg", 7_130_316).apply { sent = 4_299_161; running = true }
        uploads += f(3, "a.jpg", 1); uploads += f(4, "b.jpg", 1)
    })
    @Test fun menu() = store(list = true).let { s ->
        val rows = rowItems(s, FileItem("hold.js", "$SEATS/hold.js", false)).tidy()
        show("files-menu", s) {
            if (wide) DsMenuPanel(title = "hold.js") { rows.forEach { x -> x.title?.let { DsMenuItem(it, {}, tick = false, icon = x.icon, keycap = x.key, danger = x.danger) } ?: DsMenuSeparator() } }
            else DsSheetSurface(title = "hold.js") { rows.forEach { x -> x.title?.let { DsSheetRow(x.icon, it, {}, danger = x.danger) } ?: DsMenuSeparator() } }
        }
    }
    private fun form(name: String, s: FilesStore) = s.naming!!.let { n -> show(name, s) { if (wide) DsDialogPanel(n.title, {}, closeButton = false) { NameForm(s, n, false) {} } else DsSheetSurface(title = n.title, form = true, dialog = true) { NameForm(s, n, true) {} } } }
    @Test fun new() = form("files-new", store(list = true).apply { create(false, SEATS) })
    @Test fun rename() = form("files-rename-taken", store(list = true).apply { rename(FileItem("map.js", "$SEATS/map.js", false)); naming!!.refused = "map.js is already here" })
    private fun ask(name: String, s: FilesStore) = s.question!!.let { q -> show(name, s) { if (wide) DsDialogPanel(q.spec.title, {}, closeButton = false) { DsAskBody(q.spec, {}, {}, icon = q.icon, alt = q.alt) } else DsSheetSurface(title = q.spec.title, form = true, dialog = true) { DsAskBody(q.spec, {}, {}, icon = q.icon, alt = q.alt) } } }
    @Test fun replace() = ask("files-replace", store(list = true).apply { upload(listOf("deck-photo.jpg" to 7_130_316L, "map.js" to 11_264L, "new.js" to 90L).map { (n, z) -> PickedFile(n, z) { ByteArray(0).inputStream() } }, SEATS) })
    @Test fun delete() = ask("files-delete", store(list = true).apply { choose(listOf("hold.js", "hold.test.js", "map.js").map { "$SEATS/$it" }); delete(chosenItems()); stopPicking() })
    @Test fun leave() = ask("files-leave", store(list = true).apply { hold(this).let { edit(it); it.text = TextFieldValue(it.text.text + "// mine\n"); it.wantsFocus = false; close(it) } })

    @Test fun open() { if (!wide) show("files-open", store().apply { hold(this) }) }
    @Test fun unsaved() = show("files-unsaved", store().apply {
        val d = hold(this); edit(d)
        val t = d.text.text.replace("HOLD_MINUTES = 10", "HOLD_MINUTES = 12"); d.text = TextFieldValue(t, TextRange(t.indexOf("12;") + 3))
    })
    @Test fun changed() = show("files-changed", store().apply { val d = hold(this); edit(d); d.wantsFocus = false; d.text = TextFieldValue("// mine\n" + d.text.text); d.changed = true; d.failed = "Permission denied: $SEATS/hold.js" })
    @Test fun find() = show("files-find", store().apply { val d = hold(this); edit(d); d.wantsFocus = false; d.find = FindState(); findIn(d, "seat"); d.find = d.find!!.step(2) })
    @Test fun findNotValid() { if (!wide) show("files-find-regex", store().apply { val d = hold(this); d.find = FindState(regex = true, word = true); findIn(d, "seat(") }) }
    @Test fun notShown() = show("files-toobig", store().apply { openFile("$SEATS/seats.db", 3_565_158) })
    @Test fun picture() = show("files-image", store().apply { fake.picture = FilePicture(boat(1200, 480), 1200, 480); openFile("$SEATS/lower-deck.svg", 18_432) })
    @Test fun pdf() = show("files-pdf", store().apply { fake.pdf = FakePdf({ _, w -> page(w) }); openFile("$ROOT/ferry-plan.pdf", 1_887_436) })
    @Test fun fileMenu() { if (!wide) store().let { s ->
        val d = hold(s); d.inGit = true; docMenu(s, d); val m = s.menu!!; s.menu = null
        show("files-file-menu", s) { DsSheetSurface(title = m.title) { m.items.forEach { x -> x.title?.let { DsSheetRow(x.icon, it, {}, danger = x.danger) } ?: DsMenuSeparator() } } }
    } }

    private fun boat(w: Int, h: Int) = ImageBitmap(w, h).also { b ->
        val c = Canvas(b)
        c.drawRoundRect(0f, 0f, w.toFloat(), h.toFloat(), 90f, 90f, Paint().apply { color = DsColors.Bg3 })
        for (i in 0 until 8) for (j in 0 until 4) c.drawRoundRect(80f + i * 120, 60f + j * 95, 150f + i * 120, 115f + j * 95, 12f, 12f, Paint().apply { color = if ((i + j) % 5 == 0) DsColors.Series2 else DsColors.Series1 })
    }
    private fun page(w: Int) = ImageBitmap(w, (w * 1.414f).toInt()).also { b ->
        val c = Canvas(b)
        val k = w / 100f
        c.drawRect(0f, 0f, w.toFloat(), b.height.toFloat(), Paint().apply { color = androidx.compose.ui.graphics.Color.White })
        for (i in 0 until 18) c.drawRect(10 * k, (12 + i * 6) * k, (if (i % 4 == 3) 60 else 90) * k, (14 + i * 6) * k, Paint().apply { color = DsColors.T3 })
    }
}

@Config(qualifiers = "+w1280dp-h800dp-land")
class FilesWideScreens : FilesScreens() {
    override val at = "-wide"
    override val wide = true
}

/** Between the two: a tablet under 900 has one column with the narrow head, at a mouse's sizes. */
@Config(qualifiers = "+w800dp-h1000dp")
class FilesMiddleScreens : ScreenshotTest() {
    private fun store() = FilesStore(FakeFiles(), CoroutineScope(SupervisorJob() + Dispatchers.Unconfined), "harbour").apply { canRename = true; gitOn = true; loadRepos(); go(SEATS) }
    @Test fun folder() = shoot("files-folder-800") { DsTheme { FilesTab(store(), dsPhone()) } }
    @Test fun unsaved() = shoot("files-unsaved-800") {
        DsTheme { FilesTab(store().apply { openFile("$SEATS/hold.js", 3174).let { edit(it); it.wantsFocus = false; it.text = TextFieldValue(it.text.text + "// mine\n") } }, dsPhone()) }
    }
}
