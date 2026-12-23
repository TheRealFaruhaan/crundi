package mv.obitech.crundi.ui.workspace.files

import java.util.Locale

/*
 * Names, paths, sizes and kinds of files, as the web's crundi-files.js has them (build spec 7b, 7.2). A path is the
 * server's own and absolute, with either slash: the server may be a Windows PC.
 */

private fun cut(p: String) = maxOf(p.lastIndexOf('/'), p.lastIndexOf('\\'))

/** The last part of a path. */
fun baseName(path: String): String {
    var p = path
    while (p.length > 1 && cut(p) == p.length - 1) p = p.dropLast(1)
    return p.substring(cut(p) + 1)
}

/** The folder a path stands in, "" when it has none. */
fun parentOf(path: String): String {
    val i = cut(path)
    return when {
        i > 0 -> if (path[i - 1] == ':') path.substring(0, i + 1) else path.substring(0, i)
        i == 0 -> path.substring(0, 1)
        else -> ""
    }
}

/** With "/" and no slash at its end: for comparing. */
fun normPath(path: String): String = path.replace('\\', '/').trimEnd('/')
fun samePath(a: String, b: String): Boolean = normPath(a) == normPath(b)

/** [path] is [dir] or stands somewhere in it. */
fun underPath(dir: String, path: String): Boolean {
    val a = normPath(dir)
    val b = normPath(path)
    return a == b || b.startsWith("$a/")
}

fun isAbsolute(path: String): Boolean = Regex("^([a-zA-Z]:[\\\\/]|[\\\\/])").containsMatchIn(path)

fun joinPath(dir: String, name: String): String {
    val sep = if ('\\' in dir && '/' !in dir) "\\" else "/"
    return dir.trimEnd('/', '\\') + sep + name.replace("/", sep)
}

/** A path as it is said: from the project's folder ([root]) when it is inside it. */
fun relPath(root: String, path: String): String =
    if (root.isNotEmpty() && isAbsolute(path) && underPath(root, path)) normPath(path).drop(normPath(root).length + 1) else normPath(path)

/** A folder as it is said: the project's own by its name. */
fun saidFolder(root: String, dir: String): String = relPath(root, dir).ifEmpty { baseName(dir).ifEmpty { dir } }

/** What stood at [from] stands at [to] now: [path] with it, if it was there or under it. */
fun movedPath(path: String, from: String, to: String): String = if (path.isNotEmpty() && underPath(from, path)) to + path.drop(from.length) else path

fun extOf(name: String): String {
    val n = baseName(name).lowercase(Locale.ROOT)
    val i = n.lastIndexOf('.')
    return if (i > 0) n.substring(i + 1) else ""
}

/** "0 B", "412 B", "3.1 KB", "88 KB", "3.4 MB": one figure after the point under ten. */
fun fileSize(bytes: Long): String {
    if (bytes < 0) return ""
    if (bytes < 1024) return "$bytes B"
    var n = bytes.toDouble()
    var i = -1
    do { n /= 1024; i++ } while (n >= 1023.5 && i < UNITS.size - 1)
    return (if (n < 10) String.format(Locale.US, "%.1f", n) else Math.round(n).toString()) + " " + UNITS[i]
}
private val UNITS = listOf("KB", "MB", "GB", "TB")

/** What is wrong with a new name, or null: one name in the folder, never a path. The server says the same. */
fun fileNameError(name: String): String? = when {
    '/' in name || '\\' in name -> "A name cannot contain / or \\"
    name == "." || name == ".." -> "That name is not allowed"
    else -> null
}

/** Node's own words for the refusals of a disk, as a person would say them. */
fun plainError(words: String, path: String): String = when {
    // No colon and no path when the path is not known (a project's own folder, a first load), as the web's.
    words.startsWith("EACCES") || words.startsWith("EPERM") -> "Permission denied" + normPath(path).let { if (it.isEmpty()) "" else ": $it" }
    words.startsWith("ENOENT") -> "It is not there" + normPath(path).let { if (it.isEmpty()) "" else ": $it" }
    else -> words
}

fun plural(n: Int, one: String, many: String = one + "s"): String = "$n " + if (n == 1) one else many

/** How a file opens. */
enum class FileKind { Text, Picture, Pdf }

object FileKinds {
    private fun set(s: String) = s.split(' ').toSet()
    private val pictures = set("png jpg jpeg gif webp bmp ico svg avif heic")

    /** Never text, whatever their first bytes: said at once, without fetching them. */
    private val binary = set(
        "zip gz tgz bz2 xz 7z rar tar jar war apk aab ipa dmg iso exe msi dll so dylib a o obj lib bin class pyc wasm db sqlite sqlite3 mdb " +
            "mp3 m4a aac ogg oga opus flac wav wma mp4 m4v mov avi mkv webm mpg mpeg woff woff2 ttf otf eot psd ai sketch fig tif tiff raw " +
            "doc docx xls xlsx ppt pptx odt ods odp keystore jks p12 pfx",
    )
    private val icons: Map<String, String> = buildMap {
        fun of(icon: String, exts: String) = exts.split(' ').forEach { put(it, icon) }
        of("code", "js mjs cjs ts mts cts tsx jsx json jsonl html htm css scss sass less py pyw go rs java kt kts c h cc cpp cxx hpp cs swift rb php lua sql vue svelte xml scala dart r pl ex exs clj wat graphql proto gradle")
        of("terminal", "sh bash zsh fish ps1 psm1 bat cmd")
        of("settings", "yml yaml toml ini conf cfg env properties editorconfig example plist")
        of("file-text", "md mdx markdown txt rst tex doc docx odt rtf")
        of("list", "log csv tsv xls xlsx ods")
        of("image", "png jpg jpeg gif webp bmp ico svg avif heic tif tiff psd")
        of("book", "pdf epub")
        of("archive", "zip gz tgz bz2 xz 7z rar tar jar apk aab dmg iso")
        of("database", "db sqlite sqlite3 mdb")
        of("music", "mp3 m4a aac ogg oga opus flac wav wma")
        of("film", "mp4 m4v mov avi mkv webm mpg mpeg")
        of("lock", "lock pem key crt cer p12 pfx keystore jks")
        of("type", "woff woff2 ttf otf eot")
    }

    fun of(name: String): FileKind = when (extOf(name)) { in pictures -> FileKind.Picture; "pdf" -> FileKind.Pdf; else -> FileKind.Text }
    fun isBinary(name: String): Boolean = extOf(name) in binary
    /** A picture whose file is text worth editing. */
    fun isSource(name: String): Boolean = extOf(name) == "svg"

    /** A file's icon: the set's shape by its type, drawn in grey (F1). */
    fun icon(name: String, isDir: Boolean): String {
        if (isDir) return "folder"
        val b = baseName(name).lowercase(Locale.ROOT)
        return when {
            b == "dockerfile" || b.startsWith("dockerfile.") -> "docker"
            b == ".env" || b.startsWith(".env.") -> "settings"
            b.startsWith(".git") -> "git-branch"
            b == "package-lock.json" -> "lock"
            else -> icons[extOf(b)] ?: "file"
        }
    }
}
