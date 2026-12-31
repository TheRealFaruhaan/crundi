package mv.obitech.crundi.api.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/*
 * Worktrees under each project (docs/worktrees.md; the server's shapes in docs/build/next-4.md B and C): what the
 * server says of them, the order and the groups every client shows, the words of a row, the folder a new one gets.
 * The PC client holds the same rules in native-v2/crates/core/src/worktrees.rs; both are tested on the same fixtures
 * (test resources worktrees/, the same files as native-v2/crates/core/fixtures/worktrees/).
 *
 * A worktree is reached by its alias, from the server: the folder's things (its workbench, Files, Git, opening a path,
 * the resume list, uploads, a new chat or terminal there) use it; the project's (Kanban, mind map, notes, media,
 * schedules, secrets, widgets, factories) use the project.
 */

object Worktrees {
    /** The server's capability: without it nothing is asked and nothing extra is shown. */
    const val CAP = "worktrees"
    /** The live event after a create, remove, prune, a worktree's git event, or a chat in one ending its turn. */
    const val EVENT = "worktrees"
    /** Status is read four at a time; one read per project at once, the rest join it. */
    const val AT_ONCE = 4


    const val GONE = "Its folder is gone: only Clean up"
    const val MERGE_DETACHED = "Not on a branch: nothing to merge back"
    const val MERGE_NOTHING = "No commits to merge back"
    const val FACTORY_ONLY = "Only for a factory run's worktree"
}

/*
 * A worktree's alias (`crundi@login-page-3fa91c`) comes from the server and is never built or taken apart here. A chat,
 * terminal, notification or service keeps `project` as its project's and carries `worktree: { alias, id, branch }`
 * beside it (the Director's ruling of 30 Dec, over next-4.md A).
 */

/** A chat's, terminal's or service's worktree (`worktree`). */
@Serializable
data class PaneWorktree(val alias: String = "", val id: String = "", val branch: String? = null) {
    /** Beside a chat's title in the project's list: the branch, else the id. */
    val tag get() = branch?.ifEmpty { null } ?: id
}

/** The folder an entry belongs to: its worktree's alias, else its project. */
val Pane.folder: String get() = worktree?.alias?.ifEmpty { null } ?: project

/**
 * The workbench an entry is listed in (owner 30 Dec; the Director's ruling): [open] is the folder on show and [home]
 * its project. An open worktree lists its own; a project its own chats and terminals and its worktrees' chats (not
 * their terminals), the branch beside them.
 */
fun listedIn(p: Pane, open: String, home: String, chat: Boolean): Boolean {
    if (open.isEmpty()) return false
    if (open != home) return p.folder == open
    return p.project == open && (chat || p.worktree?.alias.isNullOrEmpty())
}

/** Who made it, from where it lives. */
enum class WorktreeKind(val group: String, val icon: String, val made: String) {
    Crundi("", "git-branch", "Made in Crundi"),
    Hand("", "git-branch", "Made by hand"),
    Factory("Factory runs", "factory", "A factory run's"),
    Collaborator("Collaborators", "users", "A collaborator's"),
    Worker("PCs", "monitor", "A worker PC's chat's");

    val grouped get() = this == Factory || this == Collaborator || this == Worker

    companion object {
        fun of(s: String) = when (s) {
            "crundi" -> Crundi
            "factory" -> Factory
            "collaborator" -> Collaborator
            "worker" -> Worker
            else -> Hand
        }
    }
}

@Serializable
data class WorktreeOwner(val label: String? = null, val runId: String? = null, val running: Boolean = false, val chat: String? = null, val worker: String? = null)

@Serializable
data class Worktree(
    val alias: String = "",
    val id: String = "",
    /** The branch, or the short commit of a detached one. */
    val name: String = "",
    val dir: String = "",
    val short: String = "",
    val branch: String? = null,
    val head: String = "",
    val detached: Boolean = false,
    @SerialName("kind") val kindName: String = "hand",
    val owner: WorktreeOwner = WorktreeOwner(),
    /** "ok", or "gone": its folder is not there. */
    val state: String = "ok",
    /** Files changed, untracked counted; null when not read. */
    val changes: Int? = null,
    val ahead: Int = 0,
    val behind: Int = 0,
    val against: String? = null,
    val locked: Boolean = false,
    val lockReason: String? = null,
    val doing: String? = null,
    /** It is a project of its own in the list: its row opens that. */
    val project: String? = null,
    val error: String? = null,
    /** A gone, detached one: commits only its record holds (Clean up keeps it unless forced); null when the server could not tell. */
    val loose: Int? = 0,
) {
    val kind get() = WorktreeKind.of(kindName)
    val gone get() = state == "gone"
    val place get() = short.ifEmpty { dir }

    /** The row's title: the branch; in an opened group, who it belongs to (the branch when that is not known). */
    fun title(inGroup: Boolean): String = if (inGroup) owner.label?.ifEmpty { null } ?: name else name

    /**
     * The row's mono words, only what applies, as the web's `lineParts`: "folder gone"; else "unreadable", "3 changed",
     * "↑2 ↓1", the operation in progress ("merge"), " · " between; "locked" when nothing else is said (F80).
     */
    val marks: String get() = marksWith(ab = true, word = true)

    /** The marks with or without ahead/behind ([ab], kept when nothing stands before it) and the word "changed". */
    internal fun marksWith(ab: Boolean, word: Boolean): String {
        if (gone) return "folder gone"
        val out = ArrayList<String>()
        if (error != null) out += "unreadable"
        changes?.takeIf { it > 0 }?.let { out += if (word) "$it changed" else "$it" }
        val abv = listOfNotNull(if (ahead > 0) "↑$ahead" else null, if (behind > 0) "↓$behind" else null)
        if (abv.isNotEmpty() && (ab || out.isEmpty())) out += abv.joinToString(" ")
        doing?.takeIf { it.isNotEmpty() }?.let { out += it }
        if (locked && out.isEmpty()) out += "locked"
        return out.joinToString(" · ")
    }

    /**
     * The marks a row short of room shows (next-4.md E, F80), as on every client: all of them while the name [nameW]
     * wide fits beside them in [room]; else ahead/behind gives way and the name is cut, down to [keep]; only then
     * "3 changed" is "3". [width] measures marks; [gap] lies between the name and them.
     */
    fun fitMarks(nameW: Float, room: Float, keep: Float, gap: Float, width: (String) -> Float): String {
        fun left(m: String) = if (m.isEmpty()) room else room - width(m) - gap
        val full = marksWith(ab = true, word = true)
        if (nameW <= left(full)) return full
        val short = marksWith(ab = false, word = true)
        if (left(short) >= minOf(nameW, keep)) return short
        return marksWith(ab = false, word = false)
    }

    /** The menu's line under its title: the words without the name the title already says. */
    val line: String get() {
        val head = if (detached) "No branch, at $name" else name
        return words.removePrefix(head).removePrefix(" · ").ifEmpty { words }
    }

    val words: String get() {
        val p = ArrayList<String>()
        p += if (detached) "No branch, at $name" else name
        when {
            gone -> p += "Its folder is gone"
            error != null -> p += "Git could not read it: $error"
            else -> {
                when (val c = changes) {
                    null -> {}
                    0 -> p += "No changes"
                    else -> p += "$c changed file${if (c == 1) "" else "s"}"
                }
                val on = against ?: "its branch"
                if (ahead > 0) p += "$ahead commit${if (ahead == 1) "" else "s"} ahead of $on"
                if (behind > 0) p += "$behind commit${if (behind == 1) "" else "s"} behind $on"
                doing?.let { p += "A $it is in progress" }
            }
        }
        if (locked) p += lockReason?.trim()?.ifEmpty { null }?.let { "Locked: $it" } ?: "Locked"
        val l = owner.label?.ifEmpty { null }
        p += when {
            l != null && kind == WorktreeKind.Factory -> "Factory run $l${if (owner.running) ", running" else ""}"
            l != null && kind == WorktreeKind.Collaborator -> "$l's"
            l != null && kind == WorktreeKind.Worker -> l
            else -> kind.made
        }
        p += place
        return p.joinToString(" · ")
    }

    /**
     * Merge back is offered: null; else why not. "Nothing to merge" only when it is counted against the project's
     * branch ([base]) and is not ahead of it; against anything else the compare says what there is (F32).
     */
    fun mergeBackRefused(base: String?): String? = when {
        gone -> Worktrees.GONE
        detached || branch == null -> Worktrees.MERGE_DETACHED
        ahead == 0 && base != null && against == base -> Worktrees.MERGE_NOTHING
        else -> null
    }

    /** What Merge back says first when it has uncommitted changes: the merge brings only its commits (the PC's words). */
    val mergeNote: String? get() = changes?.takeIf { it > 0 }?.let { c ->
        val one = c == 1
        "$name has $c change${if (one) "" else "s"} that ${if (one) "is" else "are"} not committed: the merge brings only its commits. Commit ${if (one) "it" else "them"} in the worktree first to bring ${if (one) "it" else "them"} too."
    }
}

/** GET /api/worktrees: the list, or [same] with its rev. */
@Serializable
data class WorktreeList(
    val rev: String = "",
    val same: Boolean = false,
    val project: String = "",
    val repo: Boolean = false,
    val branch: String? = null,
    val root: String = "",
    val gone: Int = 0,
    val worktrees: List<Worktree> = emptyList(),
) {
    /** Its rows in the order every client shows, sorted once per list (a new revision is a new list, F42). */
    @kotlinx.serialization.Transient val rows: List<WorktreeRow> by lazy { worktreeOrder(this) }
}

/** One row under an expanded project. */
sealed interface WorktreeRow {
    data class One(val w: Worktree) : WorktreeRow
    /** A group of one kind, closed at first. */
    data class Group(val kind: WorktreeKind, val members: List<Worktree>) : WorktreeRow
}

/**
 * The order on every client (next-4.md B): Crundi's and by hand together by name, the groups (Factory runs,
 * Collaborators, PCs, each by who it belongs to), then the gone ones, whatever their kind.
 */
fun worktreeRows(l: WorktreeList): List<WorktreeRow> = l.rows

internal fun worktreeOrder(l: WorktreeList): List<WorktreeRow> {
    val all = l.worktrees
    val out = ArrayList<WorktreeRow>()
    all.filter { !it.gone && !it.kind.grouped }.sortedBy { it.name.lowercase() }.forEach { out += WorktreeRow.One(it) }
    for (k in listOf(WorktreeKind.Factory, WorktreeKind.Collaborator, WorktreeKind.Worker)) {
        val m = all.filter { !it.gone && it.kind == k }.sortedWith(compareBy({ it.title(true).lowercase() }, { it.name.lowercase() }))
        if (m.isNotEmpty()) out += WorktreeRow.Group(k, m)
    }
    all.filter { it.gone }.sortedBy { it.name.lowercase() }.forEach { out += WorktreeRow.One(it) }
    return out
}

/**
 * One thing Remove would lose: a file, an untracked folder with its file count ([files]), a repository nested in it,
 * or an operation in progress (`status` "in-progress", [doing]).
 */
@Serializable data class WorktreeChange(val file: String = "", val status: String = "", val files: Int? = null, val repo: Boolean = false, val doing: String? = null, val sub: String? = null) {
    /** Beside its letter: the path alone where the letter says it, words only where it does not, and the submodule it is in (the PC's `Change::words`). */
    val words: String get() {
        if (status == "in-progress") return "A ${doing ?: "git operation"} in progress"
        val said = buildList {
            when {
                repo -> add("a repository of its own")
                files != null -> add("$files file${if (files == 1) "" else "s"}")
                status !in LETTERED -> add(status)
            }
            sub?.let { add("in $it") }
        }
        return if (said.isEmpty()) file else "$file (${said.joinToString(", ")})"
    }

    private companion object {
        /** The statuses a letter says (M, A, D, R, U, T). */
        val LETTERED = setOf("modified", "added", "deleted", "renamed", "copied", "untracked", "type-changed")
    }
}
/** Build output that goes with it (`node_modules/`), the server's `skipped`: no force needed. */
@Serializable data class WorktreeSkipped(val file: String = "", val bytes: Long = 0, val capped: Boolean = false)
/** What runs in it and stops a Remove. */
@Serializable data class WorktreeBusy(val kind: String = "", val id: String = "", val title: String = "") {
    /**
     * As the refusal lists it, the web's `busyName`: "Terminal Shell", "Program bash (pid 4242)", but "Chat (new)",
     * never "Chat Chat (new)": the kind word goes when the title already starts with it (Director, step 3).
     */
    val words: String get() {
        val k = when (kind) { "service" -> "Service"; "terminal" -> "Terminal"; "process" -> "Program"; else -> "Chat" }
        val t = title.ifEmpty { id }
        return if (t.lowercase().startsWith(k.lowercase())) t else "$k $t"
    }
}
/** An ignored folder Remove would delete, counted (`ignoredFolders`): [capped] when the count stopped there. */
@Serializable data class WorktreeIgnoredFolder(val file: String = "", val files: Int = 0, val bytes: Long = 0, val capped: Boolean = false)

/** Bytes as the remove list says them: "120 MB". */
fun worktreeSize(b: Long): String {
    val k = 1024.0
    val f = b.toDouble()
    return when {
        f < k -> "$b B"
        f < k * k -> "%.0f KB".format(java.util.Locale.ROOT, f / k)
        f < k * k * k -> "%.0f MB".format(java.util.Locale.ROOT, f / k / k)
        else -> "%.1f GB".format(java.util.Locale.ROOT, f / k / k / k)
    }
}
@Serializable data class WorktreeLoose(val short: String = "", val subject: String = "", val sub: String? = null) {
    /** Its subject, and the submodule it is in. */
    val words get() = sub?.let { "$subject (in $it)" } ?: subject
}
/** One Clean up kept: it holds [loose] commits nothing else has (null: it could not be told). */
@Serializable data class WorktreeKept(val alias: String = "", val name: String = "", val loose: Int? = 0)

/** Commits only a gone record holds: "3 commits"; unknown, "commits that may be in no branch". */
fun worktreeLooseWords(n: Int?): String = if (n == null) "commits that may be in no branch" else "$n commit${if (n == 1) "" else "s"}"

/** Clean up's question for a gone record with commits only in it (the PC's `clean_up_words`). */
fun worktreeCleanUpWords(n: Int?): String =
    if (n == null) "Commits that may be in no branch would go with it."
    else "${worktreeLooseWords(n)} only in it would go: nothing else holds ${if (n == 1) "it" else "them"}."

/** Gone, and alone holding commits, or detached with them not counted: Clean up asks first (the web's cleanUp `holding`). */
val Worktree.holdsAlone get() = gone && ((loose ?: 0) > 0 || (loose == null && detached))

/** What it alone holds, for Clean up's list: "3 commits", "commits git could not count". */
val Worktree.heldWords get() = loose?.takeIf { it > 0 }?.let { worktreeLooseWords(it) } ?: "commits git could not count"

/**
 * Clean up's question for a project (F85, the web's cleanUp; the PC's `CleanUp`): [gone], what it forgets (a locked
 * one stays); [holding], those of them that alone hold commits. None holding: no question. One: its own question.
 * More: one question listing them all, Clean up and lose them ([force], the ones listed) or Keep those.
 */
data class WorktreeCleanUp(val gone: List<Worktree>, val holding: List<Worktree>) {
    val title get() = "Clean up ${gone.size} worktree${if (gone.size == 1) "" else "s"}?"
    /** "Their folders are gone. 2 of them were detached and alone hold 5 commits, which would be lost." */
    val words: String get() {
        val lose = holding.sumOf { it.loose ?: 0 }
        val notCounted = holding.count { it.loose == null }
        fun c(n: Int) = "$n commit${if (n == 1) "" else "s"}"
        val what = if (lose > 0 && notCounted > 0) "${c(lose)} or more" else if (lose > 0) c(lose) else "commits git could not count"
        val who = if (holding.size == 1) "${holding[0].name} was detached and ${if (lose > 0) "alone holds " else "may alone hold "}"
            else "${holding.size} of them were detached and ${if (lose > 0) "alone hold " else "may alone hold "}"
        return "Their folders are gone. $who$what, which would be lost."
    }
    val force get() = holding.map { it.alias }

    companion object {
        fun of(list: List<Worktree>): WorktreeCleanUp {
            val gone = list.filter { it.gone && !it.locked }
            return WorktreeCleanUp(gone, gone.filter { it.holdsAlone })
        }
        /** Its answers when several hold commits, as the web's: the action, then the other one. */
        const val LOSE = "Clean up and lose them"
        const val KEEP = "Keep those"
    }
}

/** What Clean up answered (`cleared`, `kept`, `closed`, `services`; an older server, `kept` alone). */
@Serializable data class WorktreePruned(val cleared: JsonElement? = null, val kept: List<WorktreeKept> = emptyList(), val closed: Int = 0, val services: List<JsonElement> = emptyList()) {
    /**
     * Its words, and whether all went, as the web's `cleanedWords` (the PC's `prune_words`): "Forgot 2 gone worktrees,
     * with 1 closed chat and its service web; kept fix-x, which alone holds commits". An older server's bare answer:
     * "Cleaned up".
     */
    val words: Pair<String, Boolean> get() {
        if (cleared == null && kept.isEmpty()) return "Cleaned up" to true
        val n = when (val c = cleared) { is JsonPrimitive -> c.intOrNull ?: 0; is JsonArray -> c.size; else -> 0 }
        val k = kept.size
        fun plural(n: Int, w: String) = "$n $w${if (n == 1) "" else "s"}"
        // A kept one with loose null: git could not count its commits, so it may hold some.
        val holds = if (kept.any { it.loose == null }) "may alone hold" else if (k == 1) "alone holds" else "alone hold"
        val names = services.mapNotNull { (it as? JsonPrimitive)?.content ?: ((it as? JsonObject)?.get("name") as? JsonPrimitive)?.content }
        val with = buildList {
            if (closed > 0) add(plural(closed, "closed chat"))
            when (names.size) { 0 -> {}; 1 -> add("its service ${names[0]}"); else -> add(plural(names.size, "service")) }
        }
        val said = if (n > 0) "Forgot ${plural(n, "gone worktree")}${if (with.isEmpty()) "" else ", with ${with.joinToString(" and ")}"}" else ""
        val keptW = if (k > 0) "${if (n > 0) "kept " else "Kept "}${kept[0].name.takeIf { k == 1 && it.isNotEmpty() } ?: plural(k, "worktree")}, which $holds commits${if (n > 0) "" else ": Clean up asks about it next time"}" else ""
        val out = when { said.isNotEmpty() && keptW.isNotEmpty() -> "$said; $keptW"; said.isNotEmpty() -> said; keptW.isNotEmpty() -> keptW; else -> "Nothing to clean up" }
        return out to kept.isEmpty()
    }
}

/** What Remove would do (GET /api/worktrees/remove, and a `stale` answer's new list). */
@Serializable
data class WorktreeRemovePlan(
    val can: Boolean = false,
    val code: String? = null,
    val reason: String? = null,
    val busy: List<WorktreeBusy> = emptyList(),
    val changes: List<WorktreeChange> = emptyList(),
    val skipped: List<WorktreeSkipped> = emptyList(),
    val moreChanges: Int = 0,
    val ignored: List<String> = emptyList(),
    val ignoredFolders: List<WorktreeIgnoredFolder> = emptyList(),
    val moreIgnored: Int = 0,
    val loose: List<WorktreeLoose> = emptyList(),
    val moreLoose: Int = 0,
    val closed: Int = 0,
    val services: List<String> = emptyList(),
    val branch: String? = null,
    val merged: Boolean = false,
    val into: String? = null,
    val unmerged: Int? = null,
    val token: String = "",
) {
    /** Something would be lost: Remove then needs force with this list's token. */
    val loses get() = changes.isNotEmpty() || moreChanges > 0 || ignored.isNotEmpty() || moreIgnored > 0 || loose.isNotEmpty() || moreLoose > 0
    /** Each ignored one as the list says it: "x (ignored)", a folder "dist/ (ignored, 42 files, 6 KB)". */
    val ignoredWords: List<String> get() = ignored.map { f ->
        ignoredFolders.firstOrNull { it.file == f }?.let { d -> "$f (ignored, ${if (d.capped) "more than " else ""}${d.files} file${if (d.files == 1) "" else "s"}, ${worktreeSize(d.bytes)})" } ?: "$f (ignored)"
    }
    /** Rows not listed, for "and N more". */
    val more get() = moreChanges + moreIgnored + moreLoose

    /** The branch's tick: its words and whether it starts on (on for a merged one, off for an unmerged one). */
    val branchTick: Pair<String, Boolean>? get() {
        val b = branch ?: return null
        val to = into ?: "the project's branch"
        return if (merged) "Also delete the branch $b (merged into $to)" to true
        else "Also delete the branch $b: ${when (unmerged) { null -> "commits"; 1 -> "1 commit"; else -> "$unmerged commits" }} not merged into $to" to false
    }

    /**
     * The body of Remove, with the person's choice for the branch: its token always (F70: a branch that moved since,
     * or files changed since, is then refused as `stale`), force only when something would be lost.
     */
    fun body(alias: String, deleteBranch: Boolean): Map<String, Any?> = linkedMapOf<String, Any?>("act" to "remove", "alias" to alias).apply {
        if (loses) put("force", true)
        if (token.isNotEmpty()) put("token", token)
        if (deleteBranch) put("deleteBranch", if (merged) true else "unmerged")
    }

    /** What it says is lost, as the web's `loseWords` (F75): null when nothing is (the dialog says so its own way). */
    val loseWords: String? get() = worktreeLoseWords(changes.size + moreChanges + ignored.size + moreIgnored, loose.size + moreLoose)
}

private val DEVICES = setOf("con", "prn", "aux", "nul") + (1..9).map { "com$it" } + (1..9).map { "lpt$it" }

/**
 * The folder's name for a branch (next-4.md C): outside `[A-Za-z0-9._-]` as `-`, runs of `-` one, `.` and `-` off both
 * ends, 60 at most, a Windows device name with `-1` after it, `worktree` when nothing is left.
 */
fun worktreeFolderName(branch: String): String {
    val o = StringBuilder()
    for (ch in branch) {
        val c = if ((ch in 'a'..'z') || (ch in 'A'..'Z') || (ch in '0'..'9') || ch == '.' || ch == '_' || ch == '-') ch else '-'
        if (c == '-' && o.endsWith('-')) continue
        o.append(c)
    }
    var t = o.toString().trim('.', '-').take(60).trim('.', '-')
    if (t.isEmpty()) return "worktree"
    if (t.substringBefore('.').lowercase() in DEVICES) t += "-1"
    return t
}

/** The folder it will get: the root, and the name with `-2`, `-3`… when one of [taken] has it (letter case aside). */
/**
 * New worktree's folder line while the branch is typed: where it goes by the folder rule (C), and when that folder is
 * known to be there, that the server takes the next free name (the PC's `folder_line`).
 */
fun worktreeFolderLine(root: String, branch: String, taken: List<String>): String {
    val name = worktreeFolderName(branch.trim())
    val at = "${root.trimEnd('/')}/$name"
    return if (taken.any { it.equals(name, ignoreCase = true) }) "$at, or the next free name" else at
}

fun worktreeFolderFor(root: String, branch: String, taken: List<String>): String {
    val base = worktreeFolderName(branch)
    val t = taken.map { it.lowercase() }.toSet()
    var name = base
    var k = 2
    while (name.lowercase() in t) { name = "$base-$k"; k++ }
    return "${root.trimEnd('/')}/$name"
}

/** The names already taken under the root: the folder names of the worktrees that live in it. */
fun worktreesTaken(l: WorktreeList): List<String> {
    val root = l.root.trimEnd('/')
    return l.worktrees.mapNotNull { w -> w.place.trimEnd('/').let { p -> p.substringBeforeLast('/', "") .takeIf { it == root }?.let { p.substringAfterLast('/') } } }
}

/**
 * The open worktree [open] of this list's project is no longer in its list (removed or cleaned up elsewhere), or its
 * folder is gone: its project opens (the PC's `open_gone`).
 */
fun worktreeOpenGone(list: WorktreeList, open: String): Boolean = list.worktrees.none { it.alias == open && !it.gone }

/**
 * The toast after a Remove: ", and its branch" when the answer says `branchDeleted` (false or missing: it was kept);
 * with [opened], the project that opens because the worktree was open here (F28).
 */
fun worktreeRemovedWords(name: String, branch: Boolean, opened: String?): String {
    val b = if (branch) ", and its branch" else ""
    return if (opened == null) "Removed $name$b" else "Removed $name$b: $opened is open"
}

/**
 * Remove's words for what is lost (F75), as the web's `loseWords`: [files] rows of files that would go (changes and
 * ignored ones), [commits] commits only it holds; null when nothing is.
 */
fun worktreeLoseWords(files: Int, commits: Int): String? = when {
    files > 0 && commits == 0 -> "Its changes are lost: they are in no commit."
    files > 0 && commits == 1 -> "Its changes are lost, they are in no commit, and so is 1 commit no branch holds."
    files > 0 -> "Its changes are lost, they are in no commit, and so are $commits commits no branch holds."
    commits == 1 -> "A commit no branch holds is lost with it."
    commits > 1 -> "$commits commits no branch holds are lost with it."
    else -> null
}

/** A server's sentence as a dialog says it: its first letter up, a full stop at its end unless it has one. */
fun worktreeSentence(s: String): String {
    val t = s.trim()
    if (t.isEmpty()) return t
    val out = t.replaceFirstChar { it.uppercaseChar() }
    return if (out.last() in ".!?)") out else "$out."
}

/**
 * The worktree [alias] can still be used, as its project's list [l] says (F71, F76): false when the list was read and
 * holds it no more, or holds it with its folder gone; true while the list is not read.
 */
fun worktreeUsable(l: WorktreeList?, alias: String): Boolean = l == null || l.worktrees.any { it.alias == alias && !it.gone }

/**
 * A chat opened from a link (F36): the worktree to open with it, (its alias, its project), or null when it has none
 * or that worktree is the folder open now.
 */
fun worktreeOfLinkedChat(t: Pane?, currentFolder: String?): Pair<String, String>? {
    val a = t?.worktree?.alias?.ifEmpty { null } ?: return null
    return if (a == currentFolder || t.project.isEmpty()) null else a to t.project
}
