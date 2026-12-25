package mv.obitech.crundi.ui.workspace.files

import androidx.compose.ui.graphics.ImageBitmap
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.model.Crumb
import mv.obitech.crundi.api.model.FileEntry
import mv.obitech.crundi.api.model.FileHit
import mv.obitech.crundi.api.model.FileSearch
import mv.obitech.crundi.api.model.FileText
import mv.obitech.crundi.api.model.Folder
import mv.obitech.crundi.api.model.ResolvedFile
import mv.obitech.crundi.api.model.TransferDone
import mv.obitech.crundi.api.model.TransferResult
import mv.obitech.crundi.ui.workspace.PickedFile

/** A project on a disk that is a map: paths to texts, null for a folder. What it is asked is in [asked]. */
class FakeFiles(val disk: MutableMap<String, String?> = sample(), val root: String = ROOT) : FilesPort {
    val asked = ArrayList<String>()
    val toasts = ArrayList<String>()
    var copied = ""
    /** Refusals by the call and its path: "read /p/a.txt" to what is thrown. */
    val refuse = HashMap<String, Throwable>()
    var picture: FilePicture? = null
    var pdf: PdfPages? = null
    var repos = listOf(RepoPlace("", ROOT))
    var changed = emptyList<String>()
    /** It answers as a server with files-guard: a file has a revision, and nothing is put over another unasked. */
    var guards = false
    /** What happens on the disk just before the next write: somebody else's. */
    var before: (() -> Unit)? = null
    private fun rev(path: String) = disk[path]?.let { "r" + it.hashCode() }
    /** files-guard's refusal; a `stale` one names the copy on disk's rev, as the server's does. */
    private fun no(code: String, rev: String? = null): Nothing = throw ApiException(409, "Refused", kotlinx.serialization.json.JsonObject(
        mapOf("code" to kotlinx.serialization.json.JsonPrimitive(code)) + (rev?.let { mapOf("rev" to kotlinx.serialization.json.JsonPrimitive(it)) } ?: emptyMap()),
    ))
    /** What an upload waits for before it ends. */
    var hold: suspend (PickedFile, Progress) -> Unit = { f, p -> p(f.size, f.size) }

    /** What a download waits for before it ends. */
    var saving: suspend (String) -> Unit = {}
    /** What a folder's answer, made already, waits for on its way. */
    var slow: suspend (String) -> Unit = {}

    private fun ask(what: String) { asked += what; refuse[what]?.let { throw it } }
    private fun missing(): Nothing = throw ApiException(404, "Not found")

    override suspend fun list(dir: String?): Folder {
        val d = dir ?: root
        ask("list $d")
        if (d !in disk) return list(parentOf(d)).copy(fellBack = true)
        val at = disk.keys.filter { parentOf(it) == d }.map { FileEntry(baseName(it), if (disk[it] == null) "dir" else "file", sizes[baseName(it)] ?: disk[it]?.length?.toLong() ?: 0, it) }
            .sortedWith(compareBy({ !it.isDir }, { it.name.lowercase() }))
        slow(d)
        val crumbs = generateSequence(d) { p -> parentOf(p).takeIf { it.isNotEmpty() && it != "/" } }.toList().reversed().map { Crumb(baseName(it), it) }
        return Folder(at, crumbs, d, root, parentOf(d), inside = underPath(root, d))
    }
    override suspend fun search(q: String): FileSearch {
        ask("search $q")
        return FileSearch(disk.keys.filter { it != root && underPath(root, it) && baseName(it).contains(q, true) }.map { FileHit(baseName(it), relPath(root, it), if (disk[it] == null) "dir" else "file", it) }, gitignoreApplied = true)
    }
    override suspend fun resolve(path: String): ResolvedFile { ask("resolve $path"); val p = if (isAbsolute(path)) path else joinPath(root, path); if (p !in disk) missing(); return ResolvedFile(p, disk[p] == null, sizes[baseName(p)] ?: disk[p]?.length?.toLong() ?: 0) }
    override suspend fun read(path: String): FileText { ask("read $path"); val t = disk[path] ?: missing(); return FileText(t, t.length.toLong(), if (guards) rev(path)!! else "") }
    override suspend fun write(path: String, text: String, base: String?): String {
        ask("write $path" + if (base != null) " over ${if (base == "none") base else "a revision"}" else "")
        before?.let { before = null; it() }
        if (guards && base != null && base != (rev(path) ?: "none")) no(if (path in disk) "stale" else "gone", rev(path))
        disk[path] = text
        return if (guards) rev(path)!! else ""
    }
    override suspend fun create(dir: String, name: String): String { ask("create $dir/$name"); return joinPath(dir, name).also { disk[it] = "" } }
    override suspend fun mkdir(dir: String, name: String): String { ask("mkdir $dir/$name"); return joinPath(dir, name).also { disk[it] = null } }
    override suspend fun rename(path: String, name: String): String { ask("rename $path $name"); return joinPath(parentOf(path), name).also { shift(path, it) } }
    override suspend fun delete(path: String) { ask("delete $path"); if (path !in disk) missing(); disk.keys.filter { underPath(path, it) }.forEach(disk::remove) }
    override suspend fun transfer(items: List<String>, to: String, copy: Boolean): TransferResult {
        ask((if (copy) "copy " else "move ") + items.joinToString(",") + " $to")
        // As the server before files-guard: what is over 200 is dropped without a word.
        return TransferResult(items.take(200).map { from ->
            val want = joinPath(to, baseName(from))
            val dest = if (want in disk) "$want (1)" else want
            if (copy) disk[dest] = disk[from] else shift(from, dest)
            TransferDone(from, dest, baseName(dest), want != dest)
        })
    }
    private fun shift(from: String, to: String) = disk.keys.filter { underPath(from, it) }.forEach { val v = disk.remove(it); disk[movedPath(it, from, to)] = v }
    override suspend fun upload(dir: String, file: PickedFile, fresh: Boolean, progress: Progress) {
        ask("upload $dir/${file.name}" + if (fresh) " fresh" else ""); hold(file, progress)
        if (fresh && joinPath(dir, file.name) in disk) no("exists")
        disk[joinPath(dir, file.name)] = "x"
    }
    override suspend fun save(path: String, name: String, size: Long, progress: (Long) -> Unit): String { ask("save $path"); saving(path); return "Saved $name to Downloads" }
    override suspend fun picture(path: String) = picture
    override suspend fun pdf(path: String) = pdf
    override suspend fun repos() = repos
    override suspend fun changed(repo: String) = changed
    override fun toast(text: String) { toasts += text }
    override fun copy(text: String) { copied = text }
    override var tree = true

    companion object {
        const val ROOT = "/home/crew/projects/harbour"
        const val SEATS = "$ROOT/src/seats"
        val sizes = mapOf("deck-photo.jpg" to 655_360L, "hold.js" to 3174L, "hold.test.js" to 1945L, "holds.log" to 90_112L, "lower-deck.svg" to 18_432L, "map.css" to 4096L, "map.js" to 11_264L, "prices.json" to 2764L, "README.md" to 1228L, "seats.db" to 3_565_158L,
            "pay.js" to 6348L, "receipt.html" to 3891L, "refund.js" to 2458L, "app.js" to 4812L, "routes.js" to 2252L, ".env.example" to 412L, "CHANGELOG.md" to 14_336L, "ferry-plan.pdf" to 1_887_436L, "package.json" to 1638L, "package-lock.json" to 217_088L, "route-photos.zip" to 39_845_888L)

        fun sample(): MutableMap<String, String?> = LinkedHashMap<String, String?>().apply {
            for (d in listOf("/home", "/home/crew", "/home/crew/projects", "/home/crew/projects/island-map", "/home/crew/projects/notes", ROOT, "$ROOT/public", "$ROOT/scripts", "$ROOT/src", "$ROOT/src/checkout", "$ROOT/src/photos", "$ROOT/src/search", SEATS, "$SEATS/fixtures", "$SEATS/icons", "$ROOT/vendor")) put(d, null)
            for (f in listOf("pay.js", "receipt.html", "refund.js")) put("$ROOT/src/checkout/$f", "//")
            for (f in listOf("app.js", "routes.js")) put("$ROOT/src/$f", "//")
            for (f in listOf("deck-photo.jpg", "hold.test.js", "holds.log", "lower-deck.svg", "map.css", "map.js", "prices.json", "README.md", "seats.db")) put("$SEATS/$f", "//")
            for (f in listOf(".env.example", "CHANGELOG.md", "ferry-plan.pdf", "package.json", "package-lock.json", "README.md", "route-photos.zip")) put("$ROOT/$f", "//")
            put("$SEATS/hold.js", HOLD)
        }

        val HOLD = """
            import { holds } from './store.js';
            import { events } from '../events.js';

            const MINUTE = 60_000;
            export const HOLD_MINUTES = 10;

            /** A seat somebody else holds, and until when. */
            export class SeatTaken extends Error {
              constructor(seat, until) { super('Seat ' + seat + ' is held'); this.until = until; }
            }

            /** Holds a seat for one basket while its owner pays. */
            export async function holdSeat(sailing, seat, who) {
              const key = `${'$'}{sailing.id}:${'$'}{seat}`;
              const until = Date.now() + HOLD_MINUTES * MINUTE;
              const held = await holds.get(key);
              if (held && held.who !== who && held.until > Date.now()) {
                throw new SeatTaken(seat, held.until);
              }
              await holds.set(key, { who, until });
              return { seat, until };
            }

            export async function releaseSeat(sailing, seat, who) {
              const key = `${'$'}{sailing.id}:${'$'}{seat}`;
              const held = await holds.get(key);
              if (!held || held.who !== who) return false;
              await holds.delete(key);
              events.emit('seat-free', { sailing: sailing.id, seat });
              return true;
            }

            /** Every hold of one sailing, the oldest first. */
            export async function heldSeats(sailing) {
              const all = await holds.list(sailing.id + ':');
              return all.sort((a, b) => a.until - b.until);
            }
        """.trimIndent() + "\n"
    }
}

/** Pages of a drawing, for pictures. */
class FakePdf(private val page: (Int, Int) -> ImageBitmap, override val count: Int = 3) : PdfPages {
    var closed = false
    override fun ratio(page: Int) = 1.414f
    override suspend fun draw(page: Int, width: Int): ImageBitmap = page(page, width)
    override fun close() { closed = true }
}
