package mv.obitech.crundi.ui.chats

/**
 * The Edit tool's line diff (build spec 3, D22), as the web's
 * CrundiDS.lineDiff: a longest common subsequence over lines, no library.
 * Held to the fixture both clients share (scripts/fixtures/chat-diff.json,
 * copied byte for byte to test resources chat-diff.json, whose note has the rule).
 */
object ChatDiff {
    /** A line's kind: context, added or removed. */
    enum class Kind(val mark: Char) { Same(' '), Added('+'), Removed('-') }

    data class Line(val kind: Kind, val text: String)

    /**
     * The diff: the first [max] [lines], how many there are in all
     * ([total]), and how many were [added] and [removed] (of all of them).
     */
    data class Result(val lines: List<Line>, val added: Int, val removed: Int, val total: Int) {
        /** How many lines were left out ("Show all 1,204 lines"). */
        val more: Int get() = total - lines.size
        /** More lines than were kept. */
        val cut: Boolean get() = more > 0
    }

    /** The lines of a text: line ends \n, \r\n or \r; one at the very end makes no empty line; none for an empty text. */
    fun split(text: String): List<String> {
        if (text.isEmpty()) return emptyList()
        val l = text.replace("\r\n", "\n").replace('\r', '\n').split('\n')
        return if (l.last().isEmpty()) l.dropLast(1) else l
    }

    /** Past this many cells (the changed part's lines of [a] times its lines of [b]) nothing is matched: all of it removed, then all added. */
    const val MAX_CELLS = 1_000_000L
    const val MAX_LINES = 400

    /**
     * The common head and tail are the same lines; between them the longest
     * common subsequence of whole lines, walked from the start, a removal
     * before an addition on a tie. [max] lines are kept (0: counts only).
     */
    fun lines(a: String, b: String, max: Int = MAX_LINES): Result {
        val aa = split(a)
        val bb = split(b)
        var head = 0
        while (head < aa.size && head < bb.size && aa[head] == bb[head]) head++
        var tail = 0
        while (tail < aa.size - head && tail < bb.size - head && aa[aa.size - 1 - tail] == bb[bb.size - 1 - tail]) tail++
        val x = aa.subList(head, aa.size - tail)
        val y = bb.subList(head, bb.size - tail)
        val all = ArrayList<Line>(aa.size + bb.size)
        for (k in 0 until head) all += Line(Kind.Same, aa[k])
        var i = 0
        var j = 0
        if (x.isNotEmpty() && y.isNotEmpty() && x.size.toLong() * y.size <= MAX_CELLS) {
            // dp[i][j]: the LCS length of x[i..] and y[j..], one row of y.size + 1 per line of x.
            val w = y.size + 1
            val dp = IntArray((x.size + 1) * w)
            for (r in x.size - 1 downTo 0) for (c in y.size - 1 downTo 0) {
                dp[r * w + c] = if (x[r] == y[c]) dp[(r + 1) * w + c + 1] + 1 else maxOf(dp[(r + 1) * w + c], dp[r * w + c + 1])
            }
            while (i < x.size && j < y.size) {
                when {
                    x[i] == y[j] -> { all += Line(Kind.Same, x[i]); i++; j++ }
                    dp[(i + 1) * w + j] >= dp[i * w + j + 1] -> { all += Line(Kind.Removed, x[i]); i++ }
                    else -> { all += Line(Kind.Added, y[j]); j++ }
                }
            }
        }
        while (i < x.size) all += Line(Kind.Removed, x[i++])
        while (j < y.size) all += Line(Kind.Added, y[j++])
        for (k in aa.size - tail until aa.size) all += Line(Kind.Same, aa[k])
        return Result(all.take(max.coerceAtLeast(0)), all.count { it.kind == Kind.Added }, all.count { it.kind == Kind.Removed }, all.size)
    }
}
