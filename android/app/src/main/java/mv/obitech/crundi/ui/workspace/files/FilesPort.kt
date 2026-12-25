package mv.obitech.crundi.ui.workspace.files

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.RectF
import android.graphics.pdf.PdfRenderer
import android.media.ExifInterface
import android.os.ParcelFileDescriptor
import android.widget.Toast
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import java.io.File
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import mv.obitech.crundi.Downloads
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.model.FileSearch
import mv.obitech.crundi.api.model.FileText
import mv.obitech.crundi.api.model.Folder
import mv.obitech.crundi.api.model.ResolvedFile
import mv.obitech.crundi.api.model.TransferResult
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.workspace.PickedFile

/** A repository of the project: what its routes take ([repo]) and where it is ([dir], absolute). */
data class RepoPlace(val repo: String, val dir: String)

/** A picture as it is drawn, with the size of its file's own pixels (what 100% is). */
class FilePicture(val image: ImageBitmap, val width: Int, val height: Int)

/** An open PDF: its pages are drawn one at a time, when they are looked at. */
interface PdfPages {
    val count: Int
    /** A page's height over its width. */
    fun ratio(page: Int): Float
    /** The page [width] pixels wide. */
    suspend fun draw(page: Int, width: Int): ImageBitmap?
    fun close()
}

/** What the Files tab asks of the server and of the phone; pictures and tests stand in for both. */
interface FilesPort {
    suspend fun list(dir: String?): Folder
    suspend fun search(q: String): FileSearch
    suspend fun resolve(path: String): ResolvedFile
    suspend fun read(path: String): FileText
    /** Its new revision, "" where the server has none; [base]: only over that one (files-guard, FilesApi.write). */
    suspend fun write(path: String, text: String, base: String? = null): String
    suspend fun create(dir: String, name: String): String
    suspend fun mkdir(dir: String, name: String): String
    suspend fun rename(path: String, name: String): String
    suspend fun delete(path: String)
    suspend fun transfer(items: List<String>, to: String, copy: Boolean): TransferResult
    /** [fresh]: never over a file that is there (files-guard). */
    suspend fun upload(dir: String, file: PickedFile, fresh: Boolean, progress: Progress)
    /** Into the phone's Downloads; where it went, to be said. */
    suspend fun save(path: String, name: String, size: Long, progress: (Long) -> Unit): String
    /** Null: not a picture this phone can draw. */
    suspend fun picture(path: String): FilePicture?
    suspend fun pdf(path: String): PdfPages?
    suspend fun repos(): List<RepoPlace>
    /** The changed files of a repository, from its own folder. */
    suspend fun changed(repo: String): List<String>
    fun toast(text: String)
    fun copy(text: String)
    /** The wide layout shows a tree, or a list (remembered on this phone). */
    var tree: Boolean
}

/**
 * The Git tab's way in from a file: a path and the view of it, "history", "blame" or "diff". The screen in front sets it
 * (FilesRoutes); the one behind it has its own back when that one goes. Nothing is drawn from it, so it is not state.
 */
object FilesGit {
    private val ways = ArrayList<(path: String, view: String) -> Unit>()
    /** Takes this way from now on, until the answer is called. */
    fun into(way: (path: String, view: String) -> Unit): () -> Unit { ways += way; return { ways.remove(way) } }
    fun openFile(path: String, view: String) { ways.lastOrNull()?.invoke(path, view) }
}

/** The real one: a project of the server the app is on. */
class ServerFiles(context: Context, internal var api: CrundiClient, private val project: String) : FilesPort {
    private val ctx = context.applicationContext
    private val prefs = ctx.getSharedPreferences("files", Context.MODE_PRIVATE)

    override suspend fun list(dir: String?) = api.files.list(project, dir)
    override suspend fun search(q: String) = api.files.search(project, q)
    override suspend fun resolve(path: String) = api.files.resolve(project, path)
    override suspend fun read(path: String) = api.files.read(project, path)
    override suspend fun write(path: String, text: String, base: String?) = api.files.write(project, path, text, base)
    override suspend fun create(dir: String, name: String) = api.files.create(project, dir, name)
    override suspend fun mkdir(dir: String, name: String) = api.files.mkdir(project, dir, name)
    override suspend fun rename(path: String, name: String) = api.files.rename(project, path, name)
    override suspend fun delete(path: String) = api.files.delete(project, path)
    override suspend fun transfer(items: List<String>, to: String, copy: Boolean) = api.files.transfer(project, items, to, copy)
    override suspend fun upload(dir: String, file: PickedFile, fresh: Boolean, progress: Progress) { api.files.upload(project, dir, file.name, file.size, progress, fresh, file.open) }
    override suspend fun save(path: String, name: String, size: Long, progress: (Long) -> Unit): String {
        val s = Downloads.save(ctx, name, size = size, onProgress = progress) { sink -> api.files.download(project, path, sink) }
        return "Saved ${s.name} to ${s.where}"
    }
    override suspend fun repos(): List<RepoPlace> = api.git.repos(project).repos.filter { it.dir.isNotEmpty() }.map { RepoPlace(it.repo, it.dir) }
    override suspend fun changed(repo: String): List<String> = api.git.status(project, repo).files.map { it.file }
    override fun toast(text: String) = Toast.makeText(ctx, text, Toast.LENGTH_SHORT).show()
    override fun copy(text: String) { ctx.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("path", text)) }
    override var tree: Boolean
        get() = prefs.getString("view", "tree") != "list"
        set(v) = prefs.edit().putString("view", if (v) "tree" else "list").apply()

    /** The file in the app's cache, so that a large one is never held in memory whole; [use] has it, then it is gone unless kept. */
    private suspend fun fetched(path: String): File = withContext(Dispatchers.IO) {
        val f = ViewFiles.next(ctx.cacheDir)
        try { f.outputStream().use { api.files.download(project, path, it) }; f } catch (t: Throwable) { f.delete(); throw t }
    }

    override suspend fun picture(path: String): FilePicture? {
        val f = fetched(path)
        return withContext(Dispatchers.IO) { try { FileDraw.picture(f, extOf(path) == "svg") } finally { f.delete() } }
    }

    override suspend fun pdf(path: String): PdfPages? {
        val f = fetched(path)
        return withContext(Dispatchers.IO) { FileDraw.pdf(f) }
    }
}

/** The files being looked at, in the app's cache. The app may be stopped with some there: the first one takes those away. */
internal object ViewFiles {
    private const val HEAD = "view-"
    private var swept = false
    @Synchronized fun next(dir: File): File {
        if (!swept) { swept = true; sweep(dir) }
        return File(dir, HEAD + UUID.randomUUID())
    }
    fun sweep(dir: File) { dir.listFiles { f -> f.name.startsWith(HEAD) }?.forEach { it.delete() } }
}

/** Pictures and PDF pages out of a file on the phone. */
internal object FileDraw {
    private const val MOST = 2560

    fun picture(f: File, svg: Boolean): FilePicture? = runCatching { if (svg) vector(f) else raster(f) }.getOrNull()

    private fun raster(f: File): FilePicture? {
        val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(f.path, b)
        if (b.outWidth <= 0) return null
        var sample = 1
        while (maxOf(b.outWidth, b.outHeight) / sample > MOST) sample *= 2
        val bmp = BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        val turn = when (runCatching { ExifInterface(f.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) }.getOrDefault(1)) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> 0f
        }
        val out = if (turn == 0f) bmp else Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, Matrix().apply { postRotate(turn) }, true)
        val side = turn == 90f || turn == 270f
        return FilePicture(out.asImageBitmap(), if (side) b.outHeight else b.outWidth, if (side) b.outWidth else b.outHeight)
    }

    private fun vector(f: File): FilePicture {
        val svg = f.inputStream().use { com.caverock.androidsvg.SVG.getFromInputStream(it) }
        val box = svg.documentViewBox
        val w = if (svg.documentWidth > 0) svg.documentWidth else box?.width() ?: 512f
        val h = if (svg.documentHeight > 0) svg.documentHeight else box?.height() ?: w
        if (box == null) svg.setDocumentViewBox(0f, 0f, w, h)
        val k = 2048f / maxOf(w, h, 1f)
        val pw = Math.round(w * k).coerceAtLeast(1)
        val ph = Math.round(h * k).coerceAtLeast(1)
        svg.setDocumentWidth("100%"); svg.setDocumentHeight("100%")
        val bmp = Bitmap.createBitmap(pw, ph, Bitmap.Config.ARGB_8888)
        svg.renderToCanvas(Canvas(bmp), RectF(0f, 0f, pw.toFloat(), ph.toFloat()))
        return FilePicture(bmp.asImageBitmap(), Math.round(w), Math.round(h))
    }

    /** Null (and the file gone) when it is not a PDF this phone can draw: damaged, or locked with a password. */
    fun pdf(f: File, read: (ParcelFileDescriptor) -> PdfRenderer = ::PdfRenderer): PdfPages? {
        var from: AutoCloseable? = null
        return try {
            val file = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY).also { from = it }
            PdfFile(f, read(file).also { from = it })
        } catch (_: Exception) { runCatching { from?.close() }; f.delete(); null }
    }

    private class PdfFile(private val file: File, private val pdf: PdfRenderer) : PdfPages {
        // One page may be open at a time.
        private val one = Mutex()
        private var closed = false
        private val ratios = FloatArray(pdf.pageCount)
        override val count = pdf.pageCount
        init { for (i in ratios.indices) pdf.openPage(i).use { ratios[i] = it.height.toFloat() / it.width.coerceAtLeast(1) } }
        override fun ratio(page: Int) = ratios[page]
        override suspend fun draw(page: Int, width: Int): ImageBitmap? = withContext(Dispatchers.IO) {
            one.withLock {
                if (closed) return@withLock null
                val w = width.coerceIn(1, MOST)
                val bmp = Bitmap.createBitmap(w, (w * ratios[page]).toInt().coerceIn(1, MOST * 2), Bitmap.Config.ARGB_8888)
                bmp.eraseColor(DsColors.Paper.toArgb())
                pdf.openPage(page).use { it.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY) }
                bmp.asImageBitmap()
            }
        }
        override fun close() {
            // Not while a page is being drawn: the drawing one ends first.
            Thread { kotlinx.coroutines.runBlocking { one.withLock { if (!closed) { closed = true; runCatching { pdf.close() }; file.delete() } } } }.start()
        }
    }
}
