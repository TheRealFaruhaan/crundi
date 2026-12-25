package mv.obitech.crundi.ui.workspace.git

import mv.obitech.crundi.api.model.GitFile

/*
 * The Git tab's pure helpers that need no screen: git's own patch read into parts (an older server's diffs, which
 * GitTabStore.legacyDiff turns into the new shape), a new file as a patch, a changed file's letter, and a path under
 * a folder for a drag onto a chat or a terminal.
 */

/** A unified diff, read into files, chunks and lines. */
object DiffParser {
    enum class Kind { Context, Added, Removed, Note }
    data class Line(val kind: Kind, val text: String, val oldNo: Int?, val newNo: Int?)
    data class Hunk(val header: String, val lines: List<Line>, val raw: String)
    data class File(val name: String, val header: String, val hunks: List<Hunk>, val binary: Boolean = false) {
        val added get() = hunks.sumOf { h -> h.lines.count { it.kind == Kind.Added } }
        val removed get() = hunks.sumOf { h -> h.lines.count { it.kind == Kind.Removed } }
    }

    private val hunkRe = Regex("^@@ -(\\d+)(?:,\\d+)? \\+(\\d+)(?:,\\d+)? @@")

    fun parse(diff: String): List<File> {
        val files = ArrayList<File>()
        val lines = diff.replace("\r\n", "\n").split('\n')
        var i = 0
        while (i < lines.size) {
            if (!lines[i].startsWith("diff --git") && !(files.isEmpty() && lines[i].startsWith("--- "))) { i++; continue }
            val head = StringBuilder()
            var name = lines[i].removePrefix("diff --git ").substringAfter(" b/", lines[i].substringAfterLast(' '))
            var binary = false
            while (i < lines.size && !lines[i].startsWith("@@") && !(head.isNotEmpty() && lines[i].startsWith("diff --git"))) {
                val l = lines[i]
                if (l.startsWith("+++ ") && l != "+++ /dev/null") name = l.removePrefix("+++ ").removePrefix("b/")
                else if (l.startsWith("--- ") && name.isEmpty()) name = l.removePrefix("--- ").removePrefix("a/")
                if (l.startsWith("Binary files")) binary = true
                head.append(l).append('\n'); i++
            }
            val hunks = ArrayList<Hunk>()
            while (i < lines.size && lines[i].startsWith("@@")) {
                val h = lines[i]
                val m = hunkRe.find(h)
                var o = m?.groupValues?.get(1)?.toIntOrNull() ?: 0
                var n = m?.groupValues?.get(2)?.toIntOrNull() ?: 0
                val raw = StringBuilder(h).append('\n')
                val out = ArrayList<Line>()
                i++
                while (i < lines.size && !lines[i].startsWith("@@") && !lines[i].startsWith("diff --git")) {
                    val l = lines[i]
                    when {
                        l.startsWith("+") -> { out += Line(Kind.Added, l.substring(1), null, n); n++ }
                        l.startsWith("-") -> { out += Line(Kind.Removed, l.substring(1), o, null); o++ }
                        l.startsWith("\\") -> out += Line(Kind.Note, l, null, null)
                        l.startsWith(" ") -> { out += Line(Kind.Context, l.substring(1), o, n); o++; n++ }
                        l.isEmpty() && i == lines.lastIndex -> { i++; continue }
                        else -> { out += Line(Kind.Context, l, o, n); o++; n++ }
                    }
                    raw.append(l).append('\n'); i++
                }
                hunks += Hunk(h, out, raw.toString())
            }
            files += File(name, head.toString(), hunks, binary)
        }
        return files
    }

    /** A patch of one chunk alone, for `git apply --cached` (the desktop's stage-a-chunk). */
    fun patchFor(file: File, hunk: Hunk): String {
        val head = file.header.lines().filter { it.startsWith("diff --git") || it.startsWith("--- ") || it.startsWith("+++ ") || it.startsWith("new file") || it.startsWith("deleted file") || it.startsWith("index ") }
        val withFiles = if (head.none { it.startsWith("--- ") }) head + listOf("--- a/${file.name}", "+++ b/${file.name}") else head
        return withFiles.joinToString("\n", postfix = "\n") + hunk.raw
    }
}

/** A whole new file as a diff that adds every line. */
fun newFileDiff(file: String, content: String): String {
    val lines = content.removeSuffix("\n").split('\n')
    return "diff --git a/$file b/$file\nnew file\n--- /dev/null\n+++ b/$file\n@@ -0,0 +1,${lines.size} @@\n" + lines.joinToString("\n") { "+$it" } + "\n"
}

/** The status letter: the index side for staged rows, the work tree side otherwise; U for untracked, ! for a conflict. */
fun statusLetter(f: GitFile): String {
    if (f.status == "conflicted") return "!"
    // A submodule whose commit moved: S, as the design system and the web (F108).
    if (f.submodule) return "S"
    val c = if (f.staged) f.xy.getOrNull(0) else f.xy.getOrNull(1)
    return when {
        f.status == "untracked" -> "U"
        c == null || c == ' ' || c == '?' -> f.status.take(1).uppercase()
        else -> c.toString()
    }
}

/** [rel] (as git reports it, with forward slashes) under [root], with the root's own separator. */
fun absPath(root: String, rel: String): String {
    if (rel.startsWith("/") || Regex("^[A-Za-z]:[\\\\/]").containsMatchIn(rel)) return rel
    val sep = if (root.contains('\\') && !root.contains('/')) '\\' else '/'
    return root.trimEnd('/', '\\') + sep + rel.replace('/', sep)
}

/** A commit's or a question's file's letter, from its status word. */
fun changedLetter(status: String): String = when (status) {
    "added" -> "A"; "deleted" -> "D"; "renamed" -> "R"; "copied" -> "C"; "untracked" -> "U"; "typechange" -> "T"; "conflicted" -> "!"
    else -> "M"
}
