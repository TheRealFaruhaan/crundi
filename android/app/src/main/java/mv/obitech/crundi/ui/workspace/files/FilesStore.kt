package mv.obitech.crundi.ui.workspace.files

import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.Folder
import mv.obitech.crundi.api.model.TransferDone
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.chats.UploadWords
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.routeMissing
import mv.obitech.crundi.ui.ds.DsAskAlt
import mv.obitech.crundi.ui.ds.DsAskFile
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.workspace.PickedFile

/** A file or folder as a row has it; [size] is -1 where it was not said. */
data class FileItem(val name: String, val path: String, val isDir: Boolean, val size: Long = -1)

/** What was cut or copied and waits for a place. */
data class FileClip(val paths: List<String>, val copy: Boolean)

/** What was found, for the words [q]. */
data class FileFound(val q: String, val items: List<Hit> = emptyList(), val more: Boolean = false, val ignored: Boolean = false, val error: String? = null) {
    data class Hit(val item: FileItem, val folder: String)
}

/** A folder unfolded in the tree. */
data class FileKids(val items: List<FileItem> = emptyList(), val error: String? = null)

/** A line of the list. */
sealed interface FileRow {
    val key: String
    data class Up(val path: String) : FileRow { override val key get() = "up:$path" }
    data class Entry(val item: FileItem, val level: Int = 0, val tree: Boolean = false, val open: Boolean = false, val folder: String? = null) : FileRow { override val key get() = "p:" + item.path }
    data class Note(val text: String, val level: Int, override val key: String) : FileRow
}

/** A file on its way to the server; one that failed stays, with the reason and Retry. */
@Stable
class FileUpload(val id: Int, val file: PickedFile, val dir: String) {
    /** It may take the place of a file of its name: the person said so. */
    internal var over = false
    /** There was such a file after all, and it has not been asked about yet. */
    internal var met by mutableStateOf(false)
    var sent by mutableLongStateOf(0L)
    var running by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    /** "4.1 MB of 6.8 MB", then "Saving" while the server writes it. */
    val words get() = if (file.size in 1..sent) "Saving" else if (file.size > 0) fileSize(sent) + " of " + fileSize(file.size) else fileSize(sent)
}

/** A file on its way to this phone. */
@Stable
class FileDownload(val name: String, val size: Long, internal val path: String = "") {
    var done by mutableLongStateOf(0L)
    internal var job: Job? = null
    val words get() = if (size > 0) fileSize(done) + " of " + fileSize(size) else fileSize(done)
}

/** What was answered: nothing, the button, or the third answer beside Cancel. */
enum class FileAnswer { No, Yes, Other }

/** A question on show (DsAsk): [run] does it and says what went wrong, or null. [icon]: the button's; [alt]: a third answer. */
@Stable
class FileQuestion(val spec: DsAskSpec, val icon: String?, val alt: DsAskAlt?, internal val run: suspend () -> String?, internal val answer: CompletableDeferred<FileAnswer>) {
    var busy by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
}

/** A name being asked for: a new file, a new folder, another name. */
@Stable
class FileNaming(val title: String, val ok: String, val value: String, val chosen: Int, val hint: String, internal val taken: (String) -> Boolean, internal val run: suspend (String) -> String?) {
    var busy by mutableStateOf(false)
    var refused by mutableStateOf<String?>(null)
    /** What is wrong with what is typed, or null. */
    fun wrong(name: String): String? = name.trim().let { n -> if (n.isEmpty()) null else fileNameError(n) ?: if (taken(n)) "$n is already here" else null }
}

/** A line of a menu; a null title is a rule between two groups. */
class FileMenuItem(val title: String?, val icon: String = "", val danger: Boolean = false, val key: String? = null, val run: () -> Unit = {})

/** An open menu: a sheet on the phone, else at its [anchor] ("row:<path>", "new", "doc", "above", "at"). */
class FileMenu(val anchor: String, val title: String, val items: List<FileMenuItem>, val at: Offset = Offset.Zero)

/** What a search says over its rows. */
fun matchWords(f: FileFound): String =
    f.items.size.toString() + (if (f.more) "+" else "") + (if (f.items.size == 1 && !f.more) " match" else " matches") + if (f.ignored) ". Ignored files are not searched." else ""

/**
 * The Files tab of one project: where it is, what is open and chosen, and what is on its way. It outlives the screen
 * (a tab left, a phone turned), so text that is not saved and uploads that run are still there. It asks the server
 * when something is done or looked at, never on a clock, and an answer that says the same changes nothing.
 */
@Stable
class FilesStore(val port: FilesPort, private val scope: CoroutineScope, val project: String? = "") {
    /** The server renames and makes folders (capability files-rename). */
    var canRename by mutableStateOf(false)
    /** The server says so itself when a file is there already or is another than the one read (capability files-guard). */
    var guarded = false
    /** The Git tab can show a file's history (capability git-graph; a collaborator has none). */
    var gitOn by mutableStateOf(false)
    /** A collaborator: nothing above their own folder is offered. */
    var confined by mutableStateOf(false)
    /** The list and the open files stand side by side. */
    var wide by mutableStateOf(false)
    var tree by mutableStateOf(port.tree)
        private set

    var folder by mutableStateOf<Folder?>(null)
    var items by mutableStateOf<List<FileItem>>(emptyList())
        private set
    var error by mutableStateOf<String?>(null)
    /** The folder that could not be read: it is where the person is, though nothing of it is known. */
    var lost by mutableStateOf<String?>(null)
    /** Why a second look at the folder on show failed (offline too): its rows stay, the reason over them (F77). */
    var stale by mutableStateOf<String?>(null)
        private set
    private var seq = 0
    /** The folder being gone to, until it has come. */
    private var going: String? = null

    /** The unfolded folders, by path, and what is in them. */
    val open = mutableStateMapOf<String, String>()
    val kids = mutableStateMapOf<String, FileKids>()

    var query by mutableStateOf("")
        private set
    var found by mutableStateOf<FileFound?>(null)
    private var searchJob: Job? = null

    var picking by mutableStateOf(false)
    var chosen by mutableStateOf<List<String>>(emptyList())
    /** The row the keyboard is at. */
    var at by mutableStateOf("")
    private var from = ""
    var clip by mutableStateOf<FileClip?>(null)

    val uploads = mutableStateListOf<FileUpload>()
    val downloads = mutableStateListOf<FileDownload>()
    private var upJob: Job? = null
    private var upId = 0

    val docs = mutableStateListOf<FileDoc>()
    var doc by mutableStateOf<FileDoc?>(null)
    /** In a narrow pane: the open file is on show, over its list. */
    var showing by mutableStateOf(false)

    var menu by mutableStateOf<FileMenu?>(null)
    /** The questions waiting: saving a file asks its own over the one that saves and closes. The last is on show. */
    private val questions = mutableStateListOf<FileQuestion>()
    val question: FileQuestion? get() = questions.lastOrNull()
    var naming by mutableStateOf<FileNaming?>(null)
    /** Where menus, forms and questions are drawn: the last one there (a file over a chat stands above a Files pane). */
    internal val hosts = mutableStateListOf<Any>()
    var repos by mutableStateOf<List<RepoPlace>>(emptyList())
    /** Opens the system's picker of files for a folder; the screen sets it. */
    var pickFiles: (dir: String) -> Unit = {}
    /** A phone shows a file as a screen of its own: how, or null where the tab shows it itself. */
    var openRoute: ((path: String) -> Unit)? = null

    val root get() = folder?.root.orEmpty()
    val inside get() = folder?.inside == true
    val asTree get() = wide && tree && found == null
    fun rel(path: String) = relPath(root, path)
    fun said(dir: String) = saidFolder(root, dir)

    /** The lines of the list, in order. */
    val rows: List<FileRow> by derivedStateOf {
        val f = folder
        val hits = found
        val gone = lost
        when {
            gone != null -> parentOf(gone).takeIf { it.isNotEmpty() && !(confined && samePath(gone, root)) }?.let { listOf(FileRow.Up(it)) }.orEmpty()
            f == null -> emptyList()
            hits != null -> hits.items.map { FileRow.Entry(it.item, folder = it.folder) }
            asTree -> buildList { walk(items, 0, this) }
            else -> buildList { f.parent?.let { add(FileRow.Up(it)) }; items.forEach { add(FileRow.Entry(it)) } }
        }
    }

    private fun walk(list: List<FileItem>, level: Int, out: MutableList<FileRow>) {
        for (e in list) {
            val k = normPath(e.path)
            val on = e.isDir && k in open
            out += FileRow.Entry(e, level, tree = true, open = on)
            val inIt = if (on) kids[k] else null
            when {
                inIt == null -> {}
                inIt.error != null -> out += FileRow.Note(inIt.error, level + 1, "err:$k")
                inIt.items.isEmpty() -> out += FileRow.Note("Empty", level + 1, "none:$k")
                else -> walk(inIt.items, level + 1, out)
            }
        }
    }

    // ─── Where it is ───

    private fun why(t: Throwable, path: String): String = plainError(t.message.orEmpty(), path).takeIf { it != t.message } ?: errorText(t)
    private fun FilesStore.itemsOf(f: Folder) = f.entries.map { FileItem(it.name, it.path, it.isDir, if (it.isDir) -1 else it.size) }

    /** Sets a folder as if it had come (pictures and tests start here). */
    fun show(f: Folder) {
        if (folder != f) folder = f
        val list = itemsOf(f)
        if (items != list) items = list
    }

    fun go(dir: String?) {
        clearSearch()
        chosen = emptyList(); picking = false; showing = false
        load(dir, true)
    }

    /** The same place again, asked of the server: after something was done, on Refresh, on coming back. */
    fun refresh() {
        load(going ?: lost ?: folder?.path, going != null)
        if (found != null) runSearch(0)
        open.values.toList().forEach(::loadKids)
        doc?.let(::recheck)
    }

    private fun load(dir: String?, moved: Boolean) {
        if (project == null) return
        val mine = ++seq
        if (moved) { going = dir; stale = null }
        scope.launch {
            try {
                val f = port.list(dir)
                if (mine != seq) return@launch
                show(f)
                error = null; lost = null; stale = null
                if (f.fellBack) port.toast("That folder no longer exists. Showing ${said(f.path)} instead")
                if (moved && asTree) open.values.toList().forEach(::loadKids)
            } catch (c: CancellationException) { throw c } catch (t: Throwable) {
                if (mine != seq) return@launch
                // A place that was on show stays on show when only a second look at it failed, whatever the reason,
                // and says why over its rows (F77, as the web's).
                if (!moved && lost == null && folder != null) stale = why(t, dir.orEmpty())
                else { error = why(t, dir.orEmpty()); if (dir != null) lost = dir }
            } finally { if (mine == seq) going = null }
        }
    }

    fun fold(path: String) {
        val k = normPath(path)
        if (open.remove(k) == null) { open[k] = path; if (k !in kids) loadKids(path) }
    }

    /** The last look at each folder: an answer to an earlier one that comes after it is old. */
    private val kidSeq = HashMap<String, Int>()
    private fun loadKids(path: String) {
        val k = normPath(path)
        val mine = (kidSeq[k] ?: 0) + 1
        kidSeq[k] = mine
        scope.launch {
            val got = try { port.list(path).let { f -> if (f.fellBack) null else FileKids(itemsOf(f)) } } catch (c: CancellationException) { throw c } catch (t: Throwable) { FileKids(error = why(t, path)) }
            if (kidSeq[k] != mine) return@launch
            if (got == null) { open.remove(k); kids.remove(k) } else if (kids[k] != got) kids[k] = got
        }
    }

    fun showTree(on: Boolean) {
        if (tree == on) return
        tree = on; port.tree = on
        chosen = chosen.takeIf { it.size == 1 && items.any { e -> e.path == it[0] } }.orEmpty(); picking = false
    }

    fun loadRepos() {
        if (!gitOn || repos.isNotEmpty() || project == null) return
        scope.launch { try { repos = port.repos() } catch (c: CancellationException) { throw c } catch (_: Throwable) { /* without it, no way into Git is offered */ } }
    }
    fun repoOf(path: String): RepoPlace? = repos.filter { underPath(it.dir, path) }.maxByOrNull { it.dir.length }
    fun canGit(path: String) = gitOn && repoOf(path) != null
    fun toGit(path: String, view: String) = FilesGit.openFile(path, view)

    // ─── Searching ───

    fun search(q: String) {
        if (q == query) return
        query = q
        if (q.isBlank()) clearSearch(q) else runSearch(220)
    }
    fun clearSearch(q: String = "") {
        searchJob?.cancel()
        query = q
        if (found != null) { found = null; chosen = emptyList(); picking = false }
    }
    fun runSearch(wait: Long) {
        searchJob?.cancel()
        val q = query.trim()
        if (q.isEmpty()) return
        // Only the last words asked for are answered: a new search ends the one before.
        searchJob = scope.launch {
            if (wait > 0) delay(wait)
            try {
                val r = port.search(q)
                found = FileFound(q, r.entries.map { FileFound.Hit(FileItem(it.name, it.path, it.isDir), it.rel.substringBeforeLast('/', "")) }, r.truncated, r.gitignoreApplied)
                chosen = chosen.filter { p -> r.entries.any { it.path == p } }
            } catch (c: CancellationException) { throw c } catch (t: Throwable) { found = FileFound(q, error = errorText(t)) }
        }
    }

    // ─── Choosing ───

    private fun entries(): List<FileItem> = rows.mapNotNull { (it as? FileRow.Entry)?.item }
    fun chosenItems(): List<FileItem> { val s = chosen.toHashSet(); return entries().filter { it.path in s } }
    fun choose(paths: List<String>, pick: Boolean = false) { chosen = paths; picking = pick }
    fun pick(path: String) { from = path; at = path; choose(listOf(path), true) }
    /** A row put in or taken out. On the phone the choosing goes on with none; with a mouse it ends there. */
    fun toggle(path: String, phone: Boolean = true) {
        val n = if (path in chosen) chosen - path else chosen + path
        from = path; at = path
        choose(n, n.size > 1 || (picking && (phone || n.isNotEmpty())))
    }
    fun one(path: String) { from = path; at = path; choose(listOf(path)) }
    /** Every row from the last one chosen to this one (Shift). */
    fun range(path: String) {
        val keys = entries().map { it.path }
        val b = keys.indexOf(path)
        val a = keys.indexOf(from).let { if (it < 0) b else it }
        if (b < 0) return
        at = path
        choose(keys.subList(minOf(a, b), maxOf(a, b) + 1).toList(), a != b)
    }
    val allChosen get() = entries().size.let { it > 0 && chosen.size >= it }
    /** All of them, or none when all are. */
    fun all() = choose(if (allChosen) emptyList() else entries().map { it.path }, true)
    fun stopPicking() = choose(emptyList())
    /** The rows a drag or a key acts on: all that are chosen when [path] is one of them. */
    fun acting(path: String): List<String> = if (chosen.size > 1 && path in chosen) chosen else listOf(path)

    /** Where New file, Upload and Paste put things: the folder on view; in a tree, the chosen folder or the chosen file's. */
    fun target(): String {
        val f = folder ?: return ""
        if (asTree && chosen.size == 1) chosenItems().firstOrNull()?.let { return if (it.isDir) it.path else parentOf(it.path) }
        return f.path
    }

    // ─── Cut, copy, move ───

    fun clip(paths: List<String>, copy: Boolean) { clip = FileClip(paths, copy); chosen = emptyList(); picking = false }
    fun isCut(path: String): Boolean = clip?.let { c -> !c.copy && c.paths.any { underPath(it, path) } } == true
    fun paste(dir: String) {
        val c = clip ?: return
        clip = null
        transfer(c.paths, dir, c.copy)
    }

    /** Whether these may land in [dir]: not in themselves, and not where they all are already. */
    fun canDrop(paths: List<String>, dir: String) = inside && paths.none { underPath(it, dir) } && !paths.all { samePath(parentOf(it), dir) }

    fun transfer(paths: List<String>, dir: String, copy: Boolean) {
        scope.launch {
            val done = ArrayList<TransferDone>()
            val bad = ArrayList<String>()
            for (some in paths.chunked(TRANSFER_MOST)) {
                try { port.transfer(some, dir, copy).let { r -> done += r.done; r.failed.forEach { bad += baseName(it.from) + ": " + it.error } } }
                catch (c: CancellationException) { throw c } catch (t: Throwable) { bad += errorText(t) }
            }
            if (!copy) done.forEach { follow(it.from, it.to) }
            if (done.isNotEmpty()) {
                val named = done.filter { it.renamed }
                port.toast(
                    (if (copy) "Copied " else "Moved ") + (if (done.size == 1) baseName(done[0].from) else "${done.size} items") + " to " + said(dir) +
                        when {
                            named.isEmpty() -> ""
                            done.size == 1 -> ". Renamed to ${named[0].name.ifEmpty { baseName(named[0].to) }}: that name was taken"
                            else -> ". ${named.size} renamed: " + (if (named.size == 1) "that name was" else "those names were") + " taken"
                        },
                )
            }
            if (bad.isNotEmpty()) port.toast(few(bad))
            refresh()
        }
    }
    private fun few(l: List<String>) = l.take(3).joinToString(". ") + if (l.size > 3) ". And ${l.size - 3} more" else ""

    /** What stood at [from] stands at [to]: open files, chosen rows, the cut mark and the unfolded folders follow. */
    fun follow(from: String, to: String) {
        fun mv(p: String) = movedPath(p, from, to)
        docs.forEach { d -> if (underPath(from, d.path)) { d.path = mv(d.path); d.gone = false } }
        clip = clip?.let { it.copy(paths = it.paths.map(::mv)) }
        chosen = chosen.map(::mv); at = mv(at); this.from = mv(this.from)
        val was = open.values.toList()
        if (was.any { underPath(from, it) }) { open.clear(); was.forEach { val p = mv(it); open[normPath(p)] = p } }
        kids.keys.toList().filter { underPath(from, it) }.forEach { k -> kids.remove(k)?.let { v -> kids[normPath(mv(k))] = v.copy(items = v.items.map { it.copy(path = mv(it.path)) }) } }
        folder?.let { if (underPath(from, it.path)) folder = it.copy(path = mv(it.path)) }
    }

    // ─── New, rename, delete ───

    private fun namesIn(dir: String): List<String> =
        (if (folder?.path?.let { samePath(it, dir) } == true) items else kids[normPath(dir)]?.items.orEmpty()).map { it.name }

    private suspend fun trying(what: String, run: suspend () -> Unit): String? =
        try { run(); null } catch (c: CancellationException) { throw c } catch (t: Throwable) { if (routeMissing(t)) "$what is not supported by this server" else errorText(t) }

    fun create(dirs: Boolean, dir: String) {
        val taken = namesIn(dir)
        naming = FileNaming((if (dirs) "New folder in " else "New file in ") + said(dir), "Create", "", 0, if (dirs) "" else "name.js", { it in taken }) { name ->
            trying(if (dirs) "New folder" else "New file") {
                val made = (if (dirs) port.mkdir(dir, name) else port.create(dir, name)).ifEmpty { joinPath(dir, name) }
                port.toast("Created ${baseName(made)}")
                if (asTree && folder?.path?.let { samePath(it, dir) } == false) open[normPath(dir)] = dir
                clearSearch()
                one(made)
                refresh()
                // An empty file is for typing in.
                if (!dirs) open(FileItem(name, made, false, 0), edit = true)
            }
        }
    }

    fun rename(item: FileItem) {
        val taken = namesIn(parentOf(item.path))
        val dot = if (item.isDir) -1 else item.name.lastIndexOf('.')
        naming = FileNaming("Rename ${item.name}", "Rename", item.name, if (dot > 0) dot else item.name.length, "", { it in taken && !it.equals(item.name, ignoreCase = true) }) { name ->
            if (name == item.name) null else trying("Rename") {
                val to = port.rename(item.path, name).ifEmpty { joinPath(parentOf(item.path), name) }
                follow(item.path, to)
                port.toast("Renamed to ${baseName(to)}")
                refresh()
            }
        }
    }

    fun answerName(name: String) {
        val n = naming ?: return
        val v = name.trim()
        if (n.busy || v.isEmpty() || n.wrong(v) != null) return
        n.busy = true; n.refused = null
        scope.launch {
            val e = n.run(v)
            n.busy = false
            if (e == null) { if (naming === n) naming = null } else n.refused = e
        }
    }

    /** Asks, and does it while the question waits: what was answered, once it is done. */
    private suspend fun ask(spec: DsAskSpec, icon: String? = null, alt: DsAskAlt? = null, run: suspend () -> String? = { null }): FileAnswer {
        val q = FileQuestion(spec, icon, alt, run, CompletableDeferred())
        questions += q
        return try { q.answer.await() } finally { questions -= q }
    }
    fun answer(yes: Boolean) {
        val q = question ?: return
        if (q.busy) return
        if (!yes) { q.answer.complete(FileAnswer.No); return }
        q.busy = true; q.error = null
        scope.launch {
            val e = q.run()
            q.busy = false
            if (e == null) q.answer.complete(FileAnswer.Yes) else q.error = e
        }
    }
    /** The third answer of the question on show. */
    fun answerOther() { question?.takeIf { it.alt != null && !it.busy }?.answer?.complete(FileAnswer.Other) }

    fun deleteSpec(rows: List<FileItem>): DsAskSpec {
        val one = rows.singleOrNull()
        val dirs = rows.count { it.isDir }
        val files = rows.size - dirs
        val unsaved = docs.filter { d -> d.dirty && rows.any { underPath(it.path, d.path) } }.map { it.name }
        return DsAskSpec(
            title = if (one != null) "Delete \u201c${one.name}\u201d?" else "Delete " + listOfNotNull(if (files > 0) plural(files, "file") else null, if (dirs > 0) plural(dirs, "folder") else null).joinToString(" and ") + "?",
            body = "This permanently removes ${if (one != null) "it" else "them"} from disk and cannot be undone." +
                when { dirs == 0 -> ""; one != null -> " It is a folder: everything in it goes too."; else -> " Everything in the ${if (dirs == 1) "folder" else "folders"} goes too." },
            note = if (unsaved.isEmpty()) "" else unsaved.joinToString(", ") + (if (unsaved.size == 1) " is" else " are") + " open with changes that are not saved.",
            confirm = "Delete", danger = true,
            files = if (one != null) emptyList() else rows.map { DsAskFile(rel(it.path), icon = FileKinds.icon(it.name, it.isDir), size = fileSize(it.size)) },
        )
    }

    fun delete(rows: List<FileItem>) {
        if (rows.isEmpty()) return
        scope.launch {
            val gone = ArrayList<FileItem>()
            val bad = ArrayList<String>()
            ask(deleteSpec(rows), icon = "trash") {
                bad.clear()
                for (r in rows) if (r !in gone) {
                    try { port.delete(r.path); gone += r } catch (c: CancellationException) { throw c } catch (t: Throwable) {
                        if ((t as? ApiException)?.status == 404) gone += r else bad += r.name + ": " + errorText(t)
                    }
                }
                if (rows.size == 1 && bad.isNotEmpty()) bad[0] else null
            }
            if (gone.isEmpty() && bad.isEmpty()) return@launch
            fun left(p: String) = gone.none { underPath(it.path, p) }
            docs.toList().forEach { d -> if (!left(d.path)) { if (d.dirty) d.gone = true else drop(d) } }
            if (gone.isNotEmpty()) port.toast("Deleted " + if (gone.size == 1) gone[0].name else "${gone.size} items")
            if (bad.isNotEmpty() && rows.size > 1) port.toast("Not deleted. " + few(bad))
            chosen = chosen.filter(::left)
            if (chosen.isEmpty()) picking = false
            clip = clip?.let { c -> c.copy(paths = c.paths.filter(::left)).takeIf { it.paths.isNotEmpty() } }
            refresh()
        }
    }

    // ─── Uploads and downloads ───

    /**
     * The folder is listed first, whatever is on screen: it may never have been unfolded, or have changed since. A server
     * with files-guard says it again for a file made in between ([send]); on an older one, a folder that cannot be listed
     * gets nothing.
     */
    fun upload(files: List<PickedFile>, dir: String) {
        if (files.isEmpty()) return
        scope.launch {
            val there = try { port.list(dir) } catch (c: CancellationException) { throw c } catch (t: Throwable) {
                if (!guarded) { port.toast("Nothing uploaded: ${said(dir)} could not be read. " + why(t, dir)); return@launch }
                null
            }
            // To Windows "Map.js" is "map.js".
            fun key(n: String) = if ('\\' in dir) n.lowercase() else n
            val taken = there?.takeIf { !it.fellBack }?.entries.orEmpty().filter { !it.isDir }.mapTo(HashSet()) { key(it.name) }
            val clash = files.filter { key(it.name) in taken }
            val answer = if (clash.isEmpty()) FileAnswer.Other else askOver(clash, dir, more = files.size > clash.size)
            if (answer == FileAnswer.No) return@launch
            for (f in files) if (answer == FileAnswer.Yes || f !in clash) uploads += FileUpload(++upId, f, dir).apply { over = f in clash }
            send()
        }
    }

    /** An upload takes the place of a file of the same name: asked, once, for all of them. [dir]: "" for several folders. */
    private suspend fun askOver(l: List<PickedFile>, dir: String, more: Boolean): FileAnswer = ask(
        DsAskSpec(
            title = if (l.size == 1) "Replace \u201c${l[0].name}\u201d?" else "Replace ${l.size} files?",
            body = (if (l.size == 1) "A file with that name is" else "Files with those names are") + " in ${if (dir.isEmpty()) "their folders" else said(dir)} already. What is there now is lost.",
            confirm = "Replace", danger = true,
            files = if (l.size == 1) emptyList() else l.map { DsAskFile(it.name, icon = FileKinds.icon(it.name, false), size = fileSize(it.size)) },
        ),
        alt = if (more) DsAskAlt("Leave out") else null,
    )

    /** One file to its folder, never over another without the word for it where the server can say so. */
    private suspend fun sendOne(u: FileUpload) {
        // An empty file has no bytes to send: an older server makes it, or empties the one that is there.
        if (u.file.size == 0L && !guarded) { if (u.over) port.write(joinPath(u.dir, u.file.name), "") else port.create(u.dir, u.file.name); return }
        var told = 0L
        port.upload(u.dir, u.file, fresh = guarded && !u.over) { n, _ ->
            val now = System.nanoTime() / 1_000_000
            if (now - told > 120 || n >= u.file.size) { told = now; u.sent = n }
        }
    }

    /** One after another; one that fails stays, and does not hold up the rest. */
    private fun send() {
        if (upJob?.isActive == true) return
        upJob = scope.launch {
            val did = ArrayList<FileUpload>()
            while (true) {
                val u = uploads.firstOrNull { it.error == null && !it.met }
                if (u == null) {
                    // The rest is there. What stood in the way of these is asked about now, once for all of them.
                    val met = uploads.filter { it.met }
                    if (met.isEmpty()) break
                    val yes = askOver(met.map { it.file }, met[0].dir.takeIf { d -> met.all { samePath(it.dir, d) } }.orEmpty(), more = false) == FileAnswer.Yes
                    for (m in met) if (yes) { m.over = true; m.met = false } else uploads.remove(m)
                    continue
                }
                u.running = true; u.sent = 0
                try {
                    sendOne(u)
                    uploads.remove(u); did += u
                    if (folder?.path?.let { samePath(it, u.dir) } == true || normPath(u.dir) in kids) refresh()
                } catch (c: CancellationException) { throw c } catch (t: Throwable) {
                    if (refusal(t) == "exists") { u.met = true; u.sent = 0; continue }
                    u.error = UploadWords.line(u.file.name, t).substringAfter(u.file.name + ": ").replaceFirstChar { it.uppercase() }
                } finally { u.running = false }
            }
            if (did.isNotEmpty()) port.toast("Uploaded " + (if (did.size == 1) did[0].file.name else "${did.size} files") + if (did.all { samePath(it.dir, did[0].dir) }) " to " + said(did[0].dir) else "")
        }
    }
    fun retry(u: FileUpload) { u.error = null; send() }
    fun forget(u: FileUpload) { uploads.remove(u) }
    fun cancelUploads() {
        upJob?.cancel(); upJob = null
        uploads.removeAll { it.error == null }
        // What had gone before the cancel is there.
        refresh()
    }

    /** One after another, as they were chosen. */
    fun download(rows: List<FileItem>) {
        choose(emptyList())
        for (r in rows) if (!r.isDir) downloads += FileDownload(r.name, r.size, r.path)
        if (downJob?.isActive == true) return
        downJob = scope.launch {
            while (true) {
                val d = downloads.firstOrNull() ?: break
                d.job = launch {
                    try { port.toast(port.save(d.path, d.name, d.size.coerceAtLeast(0)) { d.done = it }) }
                    catch (c: CancellationException) { throw c } catch (t: Throwable) { port.toast("Not downloaded. ${d.name}: " + errorText(t)) }
                }
                d.job?.join()
                downloads.remove(d)
            }
        }
    }
    private var downJob: Job? = null
    fun cancelDownloads() { val all = downloads.toList(); downloads.clear(); all.forEach { it.job?.cancel() } }

    fun copyPaths(paths: List<String>) {
        port.copy(paths.joinToString("\n") { if (isAbsolute(it) || root.isEmpty()) it else joinPath(root, it) })
        port.toast(if (paths.size == 1) "Path copied" else "${paths.size} paths copied")
    }

    // ─── Open files ───

    fun find(path: String): FileDoc? = docs.firstOrNull { samePath(it.path, path) || it.asked == path }

    /** Opens a row: a folder is gone into (in the tree, unfolded), a file is shown. */
    fun open(item: FileItem, edit: Boolean = false, source: Boolean = false, into: Boolean = false) {
        if (item.isDir) { if (asTree && !into) fold(item.path) else go(item.path); return }
        openFile(item.path, item.size, edit || source, source)
        openRoute?.invoke(item.path)
    }

    /** The file at [path], opened or come back to. */
    fun openFile(path: String, size: Long = -1, edit: Boolean = false, source: Boolean = false, line: Int = 0): FileDoc {
        find(path)?.let { d ->
            doc = d; showing = true
            if (line > 0) d.line = line
            if (source && !d.asSource) asSource(d) else recheck(d)
            return d
        }
        val f = folder
        val d = FileDoc(path, size)
        d.asSource = source; d.line = line
        d.outside = f != null && !f.inside && f.root.isNotEmpty() && isAbsolute(path) && !underPath(f.root, path)
        d.editing = edit || wide; d.wantsFocus = edit
        docs += d
        doc = d; showing = true
        load(d)
        return d
    }

    fun select(d: FileDoc) { if (doc !== d) { doc = d; recheck(d) }; showing = true }

    fun load(d: FileDoc) {
        val mine = ++d.seq
        shut(d)
        d.body = DocBody.Loading; d.gone = false; d.changed = false; d.failed = null
        val kind = if (d.asSource) FileKind.Text else FileKinds.of(d.path)
        scope.launch {
            try {
                if (!isAbsolute(d.path)) {
                    // As a chat wrote it: made into one that exists.
                    val r = try { port.resolve(d.path) } catch (c: CancellationException) { throw c } catch (_: Throwable) { null }
                    if (mine != d.seq) return@launch
                    if (r != null) { d.path = r.file; if (d.size < 0) d.size = r.size }
                }
                when (kind) {
                    FileKind.Text -> {
                        if (FileKinds.isBinary(d.path)) { sizeOf(d); if (mine == d.seq) d.body = DocBody.NotShown(binaryWords(d)); return@launch }
                        val t = port.read(d.path)
                        if (mine != d.seq) return@launch
                        d.size = t.size
                        if (t.content.take(8000).contains('\u0000')) d.body = DocBody.NotShown(binaryWords(d))
                        else { d.take(t.content, t.rev); if (!d.editable) d.editing = false; lookAtGit(d) }
                    }
                    FileKind.Picture -> {
                        val p = port.picture(d.path)
                        if (mine != d.seq) return@launch
                        if (p == null) { sizeOf(d); if (mine == d.seq) d.body = DocBody.NotShown("It is not a picture this phone can draw" + sized(d) + ".") } else { d.body = DocBody.Picture(p); lookAtGit(d) }
                    }
                    FileKind.Pdf -> {
                        val p = port.pdf(d.path)
                        if (mine != d.seq) { p?.close(); return@launch }
                        if (p == null) { sizeOf(d); if (mine == d.seq) d.body = DocBody.NotShown("It is not a PDF this phone can draw" + sized(d) + ".") } else { d.body = DocBody.Pdf(p); lookAtGit(d) }
                    }
                }
            } catch (c: CancellationException) { throw c } catch (t: Throwable) {
                if (mine != d.seq) return@launch
                val status = (t as? ApiException)?.status
                if (t.message.orEmpty().contains("too large", ignoreCase = true)) { sizeOf(d); if (mine == d.seq) d.body = DocBody.NotShown("It is larger than 1 MB" + (if (d.size >= 0) ": " + fileSize(d.size) else "") + ".") }
                else if (status == 404) d.body = DocBody.Failed("This file is not there", normPath(d.path))
                else d.body = DocBody.Failed("This file could not be read", why(t, d.path))
            }
        }
    }
    private fun sized(d: FileDoc) = if (d.size >= 0) ", " + fileSize(d.size) else ""
    private fun binaryWords(d: FileDoc) = "It looks like a binary file" + sized(d) + "."
    private suspend fun sizeOf(d: FileDoc) {
        if (d.size >= 0) return
        try { d.size = port.resolve(d.path).size } catch (c: CancellationException) { throw c } catch (_: Throwable) { /* the words do without */ }
    }
    private fun shut(d: FileDoc) { (d.body as? DocBody.Pdf)?.pages?.close() }

    private fun lookAtGit(d: FileDoc) {
        val r = if (gitOn) repoOf(d.path) else null
        if (r == null) { d.inGit = false; return }
        scope.launch {
            val on = try { val f = normPath(d.path).drop(normPath(r.dir).length + 1); f in port.changed(r.repo) } catch (c: CancellationException) { throw c } catch (_: Throwable) { return@launch }
            if (d.inGit != on) d.inGit = on
        }
    }

    /** What is on disk now, looked at when the file is come back to: a same answer changes nothing. */
    fun recheck(d: FileDoc) {
        if (d.body != DocBody.Text || d.saving) return
        val mine = d.seq
        scope.launch {
            val t = try { port.read(d.path) } catch (c: CancellationException) { throw c } catch (t: Throwable) {
                if (mine == d.seq && (t as? ApiException)?.status == 404) d.gone = true
                return@launch
            }
            if (mine != d.seq || d.saving || d !in docs) return@launch
            d.gone = false
            when {
                t.content == d.disk -> { d.rev = t.rev; d.changed = false }
                d.dirty -> d.changed = true
                else -> { d.changed = false; d.size = t.size; d.take(t.content, t.rev) }
            }
        }
    }

    fun asSource(d: FileDoc) { d.asSource = true; d.editing = true; d.wantsFocus = true; load(d) }
    fun asPicture(d: FileDoc) = scope.launch { if (mayClose(d)) { d.asSource = false; load(d) } }.let {}
    fun edit(d: FileDoc) { if (d.editable && d.body == DocBody.Text) { d.editing = true; d.wantsFocus = true } }
    fun readAgain(d: FileDoc) = scope.launch { if (mayClose(d)) load(d) }.let {}
    fun takeDisk(d: FileDoc) = scope.launch {
        if (ask(DsAskSpec("Discard your changes?", "The text on disk takes the place of yours in ${d.name}.", confirm = "Discard", danger = true)) == FileAnswer.Yes) load(d)
    }.let {}

    /** The text stays whatever comes of it. */
    fun save(d: FileDoc) { saving(d) }

    /** The save on its way, or a new one: null when it is on disk, else why not. */
    private fun saving(d: FileDoc): Deferred<String?> {
        d.work?.let { if (it.isActive) return it }
        if (!d.editable || d.body != DocBody.Text || (!d.dirty && !d.gone)) return CompletableDeferred(value = null)
        d.saving = true; d.failed = null
        return scope.async { try { write(d) } finally { d.saving = false } }.also { d.work = it }
    }

    /**
     * Claude, or another window, may have written the file since it was read: then this would undo that, so it is asked
     * about. A server with files-guard compares and writes in one go; before one without it, the file is read first.
     */
    private suspend fun write(d: FileDoc): String? {
        try {
            val w = d.written()
            val guard = guarded && (d.gone || d.rev.isNotEmpty())
            var base = if (d.gone) GONE else d.rev
            if (!guard) mayWrite(d, w, d.gone) ?: return refused(d)
            var rev: String
            while (true) try {
                rev = port.write(d.path, w.content, base.takeIf { guard && it.isNotEmpty() })
                break
            } catch (e: ApiException) {
                if (!guard || refusal(e) !in STALE) throw e
                // What the person was asked about, and nothing newer: the refusal's own rev when the copy on disk is too large to read.
                base = mayWrite(d, w, false, e.body?.str("rev")) ?: return refused(d)
            }
            d.wrote(w, rev)
            port.toast("Saved ${d.name}")
            if (folder != null) refresh()
            lookAtGit(d)
            return null
        } catch (c: CancellationException) { throw c } catch (t: Throwable) {
            return (if (t.message == "Invalid path") "It is outside this project" else why(t, d.path)).also { d.failed = it }
        }
    }
    private fun refused(d: FileDoc) = if (d.gone) "Not saved: the file is no longer on disk" else "Not saved: the file on disk is newer"
    /** The code of a refusal of files-guard: "stale", "gone" or "exists". */
    private fun refusal(t: Throwable): String? = (t as? ApiException)?.takeIf { it.status == 409 }?.body?.str("code")

    /**
     * What is on disk now, looked at before text is put over it: what to write over ([GONE] for nothing there), or null
     * when the person said no. A look that fails stops the save. [gone]: it is known not to be there. [rev]: the newer copy's,
     * from a files-guard refusal.
     */
    private suspend fun mayWrite(d: FileDoc, w: FileDoc.Written, gone: Boolean, rev: String? = null): String? {
        val now = try { port.read(d.path) } catch (c: CancellationException) { throw c } catch (t: Throwable) {
            // Too large to read (over 1 MB, the read route's limit): it cannot be compared, so it counts as changed and the
            // person is asked; the save then goes over the rev the refusal named (F208).
            if (t.message.orEmpty().contains("too large", ignoreCase = true)) {
                if (ask(DsAskSpec("Save over a newer ${d.name}?", "It changed on disk since you opened it. Saving puts your text in its place.", confirm = "Save over it", danger = true)) == FileAnswer.Yes) return rev.orEmpty()
                d.gone = false; d.changed = true
                return null
            }
            if ((t as? ApiException)?.status != 404) throw Exception("the file on disk could not be checked. " + why(t, d.path))
            null
        }
        if (now == null) {
            if (gone || ask(DsAskSpec("Put ${d.name} back?", "It was deleted on disk since you opened it. Saving makes it again.", confirm = "Save")) == FileAnswer.Yes) return GONE
            d.gone = true
            return null
        }
        if (now.content == w.content || now.content == d.disk ||
            ask(DsAskSpec("Save over a newer ${d.name}?", "It changed on disk since you opened it. Saving puts your text in its place.", confirm = "Save over it", danger = true)) == FileAnswer.Yes
        ) return now.rev
        d.gone = false; d.changed = true
        return null
    }

    /** Before text is lost: Save and close, Discard, or stay. */
    private suspend fun mayClose(d: FileDoc): Boolean {
        if (!d.dirty) return true
        val spec = DsAskSpec("Discard your changes?", "${d.name} has changes that are not saved.", confirm = if (d.editable) "Save and close" else "Discard", danger = !d.editable)
        return if (d.editable) ask(spec, alt = DsAskAlt("Discard", danger = true)) { saving(d).await() } != FileAnswer.No else ask(spec) != FileAnswer.No
    }

    /** Closes a file, asking first when its text is not saved; [then] when it is closed. */
    fun close(d: FileDoc, then: () -> Unit = {}) {
        if (!d.dirty) { drop(d); then(); return }
        scope.launch { if (mayClose(d)) { drop(d); then() } }
    }
    private fun drop(d: FileDoc) {
        val i = docs.indexOf(d)
        if (i < 0) return
        docs.removeAt(i); d.seq++
        shut(d)
        if (doc === d) { doc = docs.getOrNull(minOf(i, docs.lastIndex)); if (doc == null) showing = false }
    }

    // ─── Find in a file ───

    fun findIn(d: FileDoc, q: String) {
        val f = d.find ?: FindState()
        d.find = f.copy(q = q).over(d.text.text, if (q.startsWith(f.q)) f.hits.getOrNull(f.at)?.from ?: 0 else 0)
    }
    /** Looked for in another way: the case, whole words, a regular expression. */
    fun findAs(d: FileDoc, how: FindState) { d.find = how.over(d.text.text) }
    /** The match on show, or every one, gives way to the other words. */
    fun replace(d: FileDoc, all: Boolean) {
        val f = d.find ?: return
        if (!d.editing || f.hits.isEmpty()) return
        val t = d.text.text
        val hits = if (all) f.matches(t, Int.MAX_VALUE).orEmpty() else listOf(f.hits[f.at])
        val out = StringBuilder(t.length)
        var i = 0
        for (h in hits) { out.append(t, i, h.from).append(f.putFor(t, h)); i = h.to }
        val end = if (all) 0 else out.length
        out.append(t, i, t.length)
        d.text = d.text.copy(text = out.toString(), selection = androidx.compose.ui.text.TextRange(end))
        d.find = f.over(out.toString(), from = end)
    }

    private companion object {
        /** The server takes no more than this in one go. */
        const val TRANSFER_MOST = 200
        /** The `base` of a file that is not there. */
        const val GONE = "none"
        val STALE = setOf("stale", "gone")
    }
}
