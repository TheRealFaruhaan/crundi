package mv.obitech.crundi.ui.planning

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.NoteBlock
import mv.obitech.crundi.api.model.NotePage
import mv.obitech.crundi.api.model.NoteSave
import mv.obitech.crundi.ui.chats.ChatDays
import java.time.Instant
import java.time.ZoneId

/**
 * The words, lists and Markdown of the Notes tab, as the web's (app/vendor/crundi-notes.js): no Compose here, so
 * the unit tests hold them to the web's.
 */

/** A kind of block, in the web's slash-menu order (TYPES): its type, name, icon and Markdown shortcut. */
data class NoteKind(val type: String, val name: String, val icon: String, val hint: String)

val NOTE_KINDS = listOf(
    NoteKind("p", "Text", "type", ""),
    NoteKind("h1", "Heading 1", "hash", "#"),
    NoteKind("h2", "Heading 2", "hash", "##"),
    NoteKind("h3", "Heading 3", "hash", "###"),
    NoteKind("todo", "To-do", "check-square", "[]"),
    NoteKind("bullet", "Bulleted list", "list", "-"),
    NoteKind("number", "Numbered list", "list-ordered", "1."),
    NoteKind("quote", "Quote", "quote", ">"),
    NoteKind("code", "Code", "code", "```"),
    NoteKind("table", "Table", "table", ""),
    NoteKind("divider", "Divider", "minus", "---"),
)

/** The slash menu's kinds for what is typed after "/": by a word of the name, or the type's start (the web's openSlash). */
fun slashMatches(query: String): List<NoteKind> {
    val q = query.lowercase()
    return NOTE_KINDS.filter { q.isEmpty() || it.name.lowercase().contains(q) || it.type.startsWith(q) }
}

fun slashHead(query: String) = if (query.isEmpty()) "Turn this into, or add" else "Blocks matching “$query”"
const val SLASH_NONE = "No such block"

/** A code block's language, as the web's editor knows it (CM.langs): its id, name and the other names it goes by. */
data class NoteLang(val id: String, val name: String, val aliases: List<String> = emptyList())

val NOTE_LANGS = listOf(
    NoteLang("plain", "Plain text", listOf("text", "txt", "plaintext", "")),
    NoteLang("bash", "Shell", listOf("sh", "shell", "zsh", "bash", "console")),
    NoteLang("javascript", "JavaScript", listOf("js", "mjs", "cjs", "node")),
    NoteLang("typescript", "TypeScript", listOf("ts", "mts", "cts")),
    NoteLang("jsx", "JSX", listOf("jsx")),
    NoteLang("tsx", "TSX", listOf("tsx")),
    NoteLang("json", "JSON", listOf("json", "jsonl", "json5")),
    NoteLang("html", "HTML", listOf("html", "htm", "svelte")),
    NoteLang("css", "CSS", listOf("css", "scss", "less")),
    NoteLang("markdown", "Markdown", listOf("md", "mdx", "markdown")),
    NoteLang("python", "Python", listOf("py", "pyw", "python3")),
    NoteLang("go", "Go", listOf("go", "golang")),
    NoteLang("rust", "Rust", listOf("rs", "rust")),
    NoteLang("java", "Java", listOf("java")),
    NoteLang("kotlin", "Kotlin", listOf("kt", "kts", "kotlin")),
    NoteLang("csharp", "C#", listOf("cs", "c#", "csharp")),
    NoteLang("scala", "Scala", listOf("scala")),
    NoteLang("c", "C", listOf("c", "h")),
    NoteLang("cpp", "C++", listOf("cpp", "cxx", "cc", "hpp", "c++")),
    NoteLang("swift", "Swift", listOf("swift")),
    NoteLang("ruby", "Ruby", listOf("rb", "ruby")),
    NoteLang("php", "PHP", listOf("php")),
    NoteLang("lua", "Lua", listOf("lua")),
    NoteLang("sql", "SQL", listOf("sql", "psql", "mysql")),
    NoteLang("yaml", "YAML", listOf("yml", "yaml")),
    NoteLang("toml", "TOML", listOf("toml")),
    NoteLang("ini", "INI / .env", listOf("ini", "env", "properties", "conf", "cfg")),
    NoteLang("xml", "XML", listOf("xml", "svg", "xsl", "xsd", "plist")),
    NoteLang("dockerfile", "Dockerfile", listOf("dockerfile", "docker")),
    NoteLang("powershell", "PowerShell", listOf("ps1", "psm1", "powershell", "pwsh")),
    NoteLang("diff", "Diff", listOf("diff", "patch")),
    NoteLang("vue", "Vue", listOf("vue")),
)

/** The language a block's lang names ("sh", "ts", "Python"), or null for one the editor does not know. */
fun findLang(name: String): NoteLang? {
    val n = name.trim().lowercase()
    return NOTE_LANGS.firstOrNull { it.id == n || it.name.lowercase() == n || n in it.aliases }
}

/** What the language button says: the language's name, an unknown id as it is, "Plain text" for none. */
fun langName(id: String): String = findLang(id)?.name ?: if (id.isNotEmpty() && id != "plain") id else "Plain text"

/** The language menu's search (the web's openLangMenu): by a word of the name, or the id's start. */
fun langMatches(query: String): List<NoteLang> {
    val q = query.trim().lowercase()
    return NOTE_LANGS.filter { q.isEmpty() || it.name.lowercase().contains(q) || it.id.startsWith(q) }
}
const val LANG_NONE = "No such language"

// ─── Markdown (the web's toMarkdown and inlineMd) ───

private val LISTY = setOf("todo", "bullet", "number")

/** A block's inline HTML as Markdown: **bold**, *italic*, ~~struck~~, `code`, [links](url); underline has no mark. */
fun inlineMd(html: String): String = buildString {
    for (r in NoteText.parseHtml(html)) {
        var t = r.text.replace(' ', ' ')
        if (r.code) t = "`$t`"
        else {
            val shows = t.isNotBlank()
            if (r.s && shows) t = "~~$t~~"
            if (r.i && shows) t = "*$t*"
            if (r.b && shows) t = "**$t**"
        }
        if (!r.href.isNullOrEmpty()) t = "[$t](${r.href})"
        append(t)
    }
}

/** The numbers of numbered items ("1.", "2." …, each nesting level on its own), "" for the rest (listNumbers). */
fun noteNumbers(blocks: List<NoteBlock>): List<String> {
    val n = IntArray(NOTE_LEVEL_MAX + 1)
    return blocks.map { b ->
        val l = noteDepth(b)
        if (b.type !in LISTY) { for (e in l..NOTE_LEVEL_MAX) n[e] = 0; "" }
        else {
            for (d in l + 1..NOTE_LEVEL_MAX) n[d] = 0
            if (b.type == "number") { n[l]++; "${n[l]}." } else { n[l] = 0; "" }
        }
    }
}

private fun noteDepth(b: NoteBlock) = if (b.type in NESTY_TYPES) b.level.coerceIn(0, NOTE_LEVEL_MAX) else 0

/**
 * Blocks as Markdown, as the web's Copy: headings by #, lists two spaces a level, to-dos as "- [x]", quotes by ">",
 * code fenced with its language, tables with a "---" line under the first row, "---" for a divider. Lists and
 * to-dos stay tight; everything else has a blank line between.
 */
fun noteMarkdown(blocks: List<NoteBlock>): String {
    val nums = noteNumbers(blocks)
    val out = blocks.mapIndexed { bi, b ->
        val t = if (b.type == "code" || b.type == "table" || b.type == "divider") "" else inlineMd(b.text)
        fun rest(s: String, pad: String) = s.replace("\n", "\n" + pad)
        val ind = if (b.type in LISTY) "  ".repeat(noteDepth(b)) else ""
        when (b.type) {
            "h1" -> "# $t"
            "h2" -> "## $t"
            "h3" -> "### $t"
            "todo" -> ind + "- [" + (if (b.checked) "x" else " ") + "] " + rest(t, "$ind  ")
            "bullet" -> "$ind- " + rest(t, "$ind  ")
            "number" -> ind + nums[bi] + " " + rest(t, ind + " ".repeat(nums[bi].length + 1))
            "quote" -> "> " + t.replace("\n", "\n> ")
            "divider" -> "---"
            "p" -> { val pi = "  ".repeat(noteDepth(b)); pi + rest(t, pi) }
            "code" -> "```" + b.lang + "\n" + b.text + "\n```"
            "table" -> {
                val rows = b.rows.map { r -> r.map { c -> inlineMd(c).replace("\n", " ").replace("|", "\\|") } }
                if (rows.isEmpty()) null
                else {
                    fun line(r: List<String>) = "| " + r.joinToString(" | ") + " |"
                    (listOf(line(rows[0]), line(rows[0].map { "---" })) + rows.drop(1).map(::line)).joinToString("\n")
                }
            }
            else -> t
        }
    }
    val sb = StringBuilder()
    var first = true
    out.forEachIndexed { i, s ->
        if (s == null) return@forEachIndexed
        val tight = i > 0 && blocks[i].type in LISTY && blocks[i - 1].type in LISTY
        if (!first) sb.append(if (tight) "\n" else "\n\n")
        sb.append(s); first = false
    }
    return sb.toString()
}

// ─── Text size and the last page (the web's crundi_notes_font and crundi_notes_last_<project>) ───

/** The notes' text size: 14 at rest, as the web's NOTES_FONT_BASE, 11 to 26, one step at a time; shared by every page. */
object NotesFont {
    const val BASE = 14
    const val MIN = 11
    const val MAX = 26
    /** The next size: [dir] below 0 smaller, above 0 larger, 0 back to [BASE]. */
    fun step(now: Int, dir: Int): Int = if (dir == 0) BASE else (now + if (dir < 0) -1 else 1).coerceIn(MIN, MAX)
    fun scale(size: Int) = size.toFloat() / BASE
}

/** What the Notes tab keeps on the phone: the text size and each project's last page. */
class NotesPrefs(private val read: (String) -> String?, private val write: (String, String?) -> Unit) {
    var font: Int
        get() = read(FONT)?.toIntOrNull()?.coerceIn(NotesFont.MIN, NotesFont.MAX) ?: NotesFont.BASE
        set(v) = write(FONT, if (v == NotesFont.BASE) null else v.toString())

    fun last(project: String): String? = read(LAST + project)?.takeIf { it.isNotEmpty() }
    fun setLast(project: String, id: String?) = write(LAST + project, id)

    companion object {
        const val FONT = "crundi_notes_font"
        const val LAST = "crundi_notes_last_"
        fun of(ctx: Context): NotesPrefs {
            val p = ctx.applicationContext.getSharedPreferences("crundi_notes", Context.MODE_PRIVATE)
            return NotesPrefs({ p.getString(it, null) }) { k, v -> p.edit().apply { if (v == null) remove(k) else putString(k, v) }.apply() }
        }
    }
}

/** The selection bar's count. */
fun selectedWords(n: Int) = if (n == 1) "1 block selected" else "$n blocks selected"

/**
 * When a page was edited, by the clock, as the web's `when`: "14:05" today, else "Yesterday", "Monday",
 * "Mon 14 Dec" (ChatDays, the web's CrundiDS.dayLabel); blank with no time. It stays true while the screen stands.
 */
fun noteWhen(iso: String?, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): String {
    val at = parseInstant(iso)?.toEpochMilli() ?: return ""
    val day = ChatDays.label(at, now, zone)
    if (day != "Today") return day
    val t = Instant.ofEpochMilli(at).atZone(zone)
    return "%02d:%02d".format(t.hour, t.minute)
}

/**
 * A page's saves, one at a time (F29): a save asked for while one is under way (leaving the page during an autosave)
 * waits for it, then saves only what is still unsaved, with the version that one brought back, so the page never
 * conflicts with itself. [save] sends the page on its version; [copy] keeps the person's words as a page of their own
 * when someone else saved first. [fresh] makes a page of the words when the page itself was deleted for good elsewhere.
 */
class NoteSaver(
    private val save: suspend (title: String, blocks: List<NoteBlock>, version: Int) -> NoteSave,
    private val copy: suspend (title: String, blocks: List<NoteBlock>) -> Unit,
    private val fresh: suspend (title: String, blocks: List<NoteBlock>) -> NotePage? = { _, _ -> null },
) {
    private val one = Mutex()
    /** The page the words are in now, when theirs was deleted for good and they were made a page of their own; else null. */
    @Volatile var moved: String? = null
        private set
    /** What to tell of it. */
    @Volatile var movedWords: String? = null
        private set
    /** The page was deleted for good and its words are not a page yet: nobody can open it to try again. */
    @Volatile var stranded = false
        private set

    /** [block] alone, and to its end even when whoever asked has gone (a page left mid-save still saves). */
    private suspend fun <T> alone(block: suspend () -> T): T = withContext(NonCancellable) { one.withLock { block() } }

    /**
     * Saves what [ed] has unsaved, if anything. Returns the words to show when the page had changed elsewhere (the
     * person's version is then a copy, and the page shows theirs), else null. A refusal is thrown, the words staying in
     * the editor with its reason; offline, they stay and the status says so.
     */
    suspend fun save(ed: NoteEditor): String? = alone { if (!ed.dirty || ed.deleted) null else sendNow(ed) }

    private suspend fun sendNow(ed: NoteEditor): String? {
        val mark = ed.changes
        ed.status = SaveStatus.Saving
        try {
            val r = save(ed.title, ed.toBlocks(), ed.version)
            val c = r.conflict ?: run {
                ed.version = r.version; ed.updatedAt = r.updatedAt.ifEmpty { ed.updatedAt }
                ed.saved = mark
                ed.status = if (ed.dirty) SaveStatus.Editing else SaveStatus.Saved
                ed.error = null
                return null
            }
            val myTitle = ed.title.ifBlank { "Untitled" } + " (your copy)"
            copy(myTitle, ed.toBlocks())
            ed.load(c)
            return "This page was changed elsewhere. Your version was saved as “$myTitle”."
        } catch (e: ApiException) {
            // Deleted for good elsewhere: no save can ever land there, so the words become a page of their own.
            if (gone(e)) try {
                val page = fresh(ed.title, ed.toBlocks())
                if (page != null) {
                    moved = page.id
                    movedWords = "This page was deleted elsewhere. What you wrote is a page again: “${page.title.ifBlank { "Untitled" }}”."
                    stranded = false
                    ed.moveTo(page, mark)
                    return movedWords
                }
            } catch (f: ApiException) {
                stranded = true
                return refused(ed, if (f.offline) f else ApiException(404, "it was deleted elsewhere, and what you wrote could not be made a page again: " + errorText(f).trimEnd('.')))
            }
            return refused(ed, e)
        }
    }

    private fun gone(e: ApiException) = e.message.trim().trimEnd('.').equals("Page not found", ignoreCase = true)

    private fun refused(ed: NoteEditor, e: ApiException): String? {
        ed.status = if (e.offline) SaveStatus.Offline else SaveStatus.Failed
        ed.error = errorText(e)
        if (!e.offline) throw e
        return null
    }

    /**
     * Someone else saved version [v] of the page: [fetch] it and take it, but only while nothing here is unsaved, asked
     * again once it has come (F30: words typed while it was on its way stay). False when it was not taken.
     */
    suspend fun takeNewer(ed: NoteEditor, v: Int, fetch: suspend () -> NotePage): Boolean {
        if (ed.dirty || ed.status == SaveStatus.Saving || v <= ed.version) return false
        val page = fetch()
        return alone { if (ed.dirty || ed.deleted || page.version <= ed.version) false else { ed.load(page); true } }
    }
}

/**
 * One page's line of saves, outliving its editor (docs/design-system.md, Notes, Saving; the web's LINES in
 * crundi-notes.js): a page closed with words unsaved leaves them here. Offline they are tried every 4 s; refused they
 * wait, said once; either way the page has them when it is opened again, and tries them then (F70). A newer version on
 * the server is never written over: the save makes "<title> (your copy)" with them first (F30).
 */
class NoteLine internal constructor() {
    @Volatile private var sendFn: suspend (String, List<NoteBlock>, Int) -> NoteSave = { _, _, _ -> throw ApiException(0, "Not connected") }
    @Volatile private var copyFn: suspend (String, List<NoteBlock>) -> Unit = { _, _ -> }
    @Volatile private var freshFn: suspend (String, List<NoteBlock>) -> NotePage? = { _, _ -> null }
    /** One save at a time for the page, whoever asks (F29). */
    val saver = NoteSaver({ t, b, v -> sendFn(t, b, v) }, { t, b -> copyFn(t, b) }, { t, b -> freshFn(t, b) })
    /** The words a closed page left unsaved, until they are saved. */
    @Volatile var kept: NoteEditor? = null
        private set
    @Volatile private var open: NoteEditor? = null

    /** The server to save on (the page's route, each time it opens: the connection may have changed). */
    fun bind(save: suspend (String, List<NoteBlock>, Int) -> NoteSave, copy: suspend (String, List<NoteBlock>) -> Unit, fresh: suspend (String, List<NoteBlock>) -> NotePage? = { _, _ -> null }) { sendFn = save; copyFn = copy; freshFn = fresh }

    /** [ed]'s words are this page's now (its own was deleted for good): shown as they are once it opens, with [words] over them. */
    fun take(ed: NoteEditor, words: String?) { kept = ed; taken = words.orEmpty() }
    @Volatile private var taken: String? = null
    /** What to tell of words taken over ([take]), once; null: nothing. */
    fun takenWords(): String? = taken.also { taken = null }?.ifEmpty { null }

    /** The page opens: the words kept from an earlier visit, to show instead of reading the page; null to read it. */
    fun opened(): NoteEditor? {
        val k = kept?.takeIf { (it.dirty || taken != null) && !it.deleted }
        if (k == null) kept = null
        return k
    }

    /** [ed] is on screen: it saves itself, and a closed visit's tries stop. */
    fun join(ed: NoteEditor) { open = ed }

    /**
     * [ed]'s page closed: what it has unsaved is kept and sent, in [scope], once and then every [retryMs] while
     * offline. [say] is told what the person must know: refused (they are kept for the page), or saved as a copy.
     */
    fun leave(ed: NoteEditor, scope: CoroutineScope, say: (String) -> Unit, retryMs: Long = 4000): Job? {
        if (open === ed) open = null
        if (!ed.dirty || ed.deleted) { if (kept === ed) kept = null; return null }
        kept = ed
        return scope.launch {
            while (open !== ed) {
                try { saver.save(ed)?.let(say) } catch (e: ApiException) {
                    say("Could not save “${ed.title.ifBlank { "Untitled" }}”: ${errorText(e)}. What you wrote is kept: ${if (saver.stranded) "it is tried again when the notes are read next" else "open the page to try again"}")
                    return@launch
                }
                if (!ed.dirty || ed.deleted) { if (kept === ed) kept = null; return@launch }
                if (ed.status != SaveStatus.Offline) return@launch
                delay(retryMs)
            }
        }.also { job = it }
    }
    @Volatile private var job: Job? = null

    /** The page is not in the project any more, nor in its trash: nobody can open it, so the words it keeps go now. */
    internal fun rescue(scope: CoroutineScope, say: (String) -> Unit) {
        val k = kept ?: return
        if (open == null && k.dirty && job?.isActive != true) leave(k, scope, say)
    }

    /** The page was deleted here on purpose: words a refused save kept go with it. */
    fun forget() { kept = null }
}

/** The pages' lines, by project and page, for as long as the app runs. */
object NoteLines {
    private val lines = java.util.concurrent.ConcurrentHashMap<String, NoteLine>()
    fun of(project: String, id: String): NoteLine = lines.getOrPut("$project/$id") { NoteLine() }
    /** The project's pages, its trash too, are [there]: words waiting for one that is gone are saved as a page again. */
    fun rescue(project: String, there: Set<String>, scope: CoroutineScope, say: (String) -> Unit) {
        for ((k, l) in lines) if (k.startsWith("$project/") && k.removePrefix("$project/") !in there) l.rescue(scope, say)
    }
    /** Tests start with none. */
    internal fun clear() = lines.clear()
}
