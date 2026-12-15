package mv.obitech.crundi.ui.ds

import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/**
 * Usage pacing: the rules of the build spec's 2.7, one for one with the web's
 * CrundiDS.pace and CrundiDS.paceSentence (app/vendor/crundi-ds.js). Both are
 * held to the one fixture, scripts/fixtures/usage-pace.json (a copy in
 * src/test/resources; PacingTest here, scripts/test-usage-pace.mjs there).
 *
 * Pure: nothing here reads the clock. The caller passes `now`, the time of the
 * usage sample's arrival, so the meters are worked out again only when a new
 * sample comes (rule 2: no clock in the top bar).
 */
object Pacing {
    /** The two windows' lengths. */
    const val WEEK_MS: Long = 7L * 24 * 3_600_000
    const val FIVE_HOURS_MS: Long = 5L * 3_600_000

    /** The over-pace colour runs from this, just ahead, to --bad at OVER_FULL points ahead. */
    private const val OVER_FROM = 0xF59E0B
    private const val OVER_TO = 0xD0736C
    const val OVER_FULL = 25.0

    /**
     * The model of one meter. `used` is the server's utilization; `resetsAt`
     * is epoch ms, 0 or less when not known; `windowMs` the window's length.
     */
    fun pace(used: Double, resetsAt: Long, windowMs: Long, now: Long): PaceModel {
        val u = used.coerceIn(0.0, 100.0)
        // A reset that is not known, or already past (the sample is from the window before), gives no tick, word or colour.
        val known = resetsAt > 0 && windowMs > 0 && resetsAt > now
        if (!known) return PaceModel(used = u, gone = 0.0, gap = 0.0, known = false, past = resetsAt > 0 && resetsAt <= now, word = null, ahead = false, overColor = null, resetsAt = resetsAt)
        val gone = ((now - (resetsAt - windowMs)).toDouble() / windowMs * 100.0).coerceIn(0.0, 100.0)
        val gap = u - gone
        val r = gap.roundHalfUp()
        val word = when {
            r >= 1 -> "$r ahead"
            r <= -1 -> "${-r} under"
            else -> "on pace"
        }
        return PaceModel(used = u, gone = gone, gap = gap, known = true, past = false, word = word, ahead = r >= 1, overColor = if (gap > 0) overColor(gap) else null, resetsAt = resetsAt)
    }

    /** #f59e0b at a gap of 0 to #d0736c at 25 and past, linear in RGB, each channel rounded. */
    fun overColor(gap: Double): Color {
        val t = (gap / OVER_FULL).coerceIn(0.0, 1.0)
        fun ch(shift: Int): Int {
            val a = OVER_FROM shr shift and 0xFF
            val b = OVER_TO shr shift and 0xFF
            return (a + (b - a) * t).roundHalfUp().toInt()
        }
        return Color(0xFF000000.toInt() or (ch(16) shl 16) or (ch(8) shl 8) or ch(0))
    }

    /** "#f59e0b": the colour as the web writes it, for tests and the fixture. */
    fun hex(c: Color): String = "#%06x".format((c.value shr 32).toLong() and 0xFFFFFF)

    /**
     * Where the tick stands in a track of `n` segments: in segment `si`, at
     * `within` of it (0 to 1). Gaps are counted, so the tick is inside its own
     * segment: its left edge is (width - (n-1)*gap) / n * (si + within) + si * gap.
     */
    fun tick(n: Int, gone: Double): Pair<Int, Double> {
        val at = gone * n / 100.0
        val si = minOf(n - 1, floor(at).toInt()).coerceAtLeast(0)
        return si to (at - si)
    }

    /** The tick's left edge in px, for a track `width` px wide of `n` segments `gap` px apart. */
    fun tickLeft(n: Int, gone: Double, width: Float, gap: Float): Float {
        val (si, within) = tick(n, gone)
        return ((width - (n - 1) * gap) / n * (si + within) + si * gap).toFloat()
    }

    /**
     * How much of segment `i` of `n` is filled, 0 to 1: the neutral fill
     * (min(used, gone), in --t2, from the segment's start) and the over-pace
     * stretch right after it (from gone to used, only when used is past gone,
     * in the over colour). With no reset known the fill is all neutral.
     */
    fun segment(i: Int, n: Int, m: PaceModel): SegmentFill {
        val lo = i * 100.0 / n
        val hi = (i + 1) * 100.0 / n
        fun w(v: Double) = ((v - lo) / (hi - lo)).coerceIn(0.0, 1.0)
        if (!m.known) return SegmentFill(w(m.used), 0.0)
        val neutral = w(minOf(m.used, m.gone))
        val over = if (m.gap > 0) (w(m.used) - neutral).coerceAtLeast(0.0) else 0.0
        return SegmentFill(neutral, over)
    }

    /** Time to the reset: "3d 10h", "4h 12m", "42m" (today's fmtRemaining), "<1m" in the last minute. "" when not known or past. */
    fun remaining(resetsAt: Long, now: Long): String {
        if (resetsAt <= 0 || resetsAt <= now) return ""
        val ms = resetsAt - now
        if (ms < 60_000) return "<1m"
        val d = ms / 86_400_000
        val h = ms % 86_400_000 / 3_600_000
        val min = ms % 3_600_000 / 60_000
        return when { d > 0 -> "${d}d ${h}h"; h > 0 -> "${h}h ${min}m"; else -> "${min}m" }
    }

    /**
     * The hover sentence, and the meters sheet's: "Week: 70% used, 51% of the
     * week gone, 19 points ahead of pace. Resets in 3d 10h", then (Q7) when the
     * sample is from ("Updated 2 minutes ago", worked out from `now`, never
     * ticking) and, if stale, why, as one plain clause (F284): "Last known: the live refresh failed, not signed in
     * to Claude" (refreshReason), or "Last known: the live refresh failed" when no reason came; no full stop at
     * the end, as the sheet's other sentences (F299).
     * `name` is "Week" or "5 hours". `span` is what has gone ("the week", "the window"); by default "the week"
     * for "Week" and "the window" otherwise, so "Week, Opus" and "Week, Sonnet" pass "the week" (the web's opts.span).
     */
    fun sentence(name: String, m: PaceModel, now: Long, updatedAt: Long = 0, stale: Boolean = false, error: String? = null, span: String? = null): String {
        val used = m.used.roundHalfUp()
        val parts = ArrayList<String>()
        if (m.past) {
            parts += "$name: $used% used. It has reset since this sample"
        } else if (!m.known) {
            parts += "$name: $used% used. When it resets is not known"
        } else {
            val spanWords = span ?: if (name == "Week") "the week" else "the window"
            val g = m.gap.roundHalfUp()
            val pace = when {
                g >= 1 -> "${points(g)} ahead of pace"
                g <= -1 -> "${points(-g)} under pace"
                else -> "on pace"
            }
            val left = remaining(m.resetsAt, now)
            parts += "$name: $used% used, ${m.gone.roundHalfUp()}% of $spanWords gone, $pace. Resets in " + (if (left == "<1m") "under a minute" else left)
        }
        if (updatedAt > 0) parts += "Updated " + ago(updatedAt, now)
        // No full stop at the end, as every other sentence in the sheet (F299).
        if (stale) parts += "Last known: the live refresh failed" + (refreshReason(error)?.let { ", $it" } ?: "")
        return parts.joinToString(". ")
    }

    /**
     * Why the live refresh failed, in plain lower-case words for the end of a sentence (F284), or null when there
     * is no reason. The server's "Not signed in to Claude (no OAuth token found)" is "not signed in to Claude";
     * anything else loses its bracketed asides and its closing stop, its dashes become commas, and its first
     * letter is lowered unless the first word is a name or an acronym ("Claude", "API"); a bare status is
     * "status 429".
     */
    fun refreshReason(error: String?): String? {
        val raw = error?.trim().orEmpty()
        if (raw.isEmpty()) return null
        if (raw.startsWith("not signed in to claude", ignoreCase = true)) return "not signed in to Claude"
        var r = raw
        while (true) {
            val next = r.replace(Regex("\\s*\\([^()]*\\)"), "")
            if (next == r) break
            r = next
        }
        r = r.replace(Regex("\\s+[\u2014\u2013-]\\s+"), ", ").trim().trimEnd('.', ';', ':', ',', ' ')
        if (r.isEmpty()) return null
        if (r.all { it.isDigit() }) return "status $r"
        val first = r.substringBefore(' ')
        val keep = first == "Claude" || (first.length > 1 && first.drop(1).any { it.isUpperCase() })
        return if (keep) r else r.replaceFirstChar { it.lowercaseChar() }
    }

    /** "1 point", "19 points". */
    private fun points(n: Long) = if (n == 1L) "1 point" else "$n points"

    /** "just now", "1 minute ago", "2 minutes ago", "3 hours ago", "2 days ago". */
    fun ago(at: Long, now: Long): String {
        val s = ((now - at) / 1000).coerceAtLeast(0)
        if (s < 60) return "just now"
        val m = s / 60
        if (m < 60) return if (m == 1L) "1 minute ago" else "$m minutes ago"
        val h = m / 60
        if (h < 24) return if (h == 1L) "1 hour ago" else "$h hours ago"
        val d = h / 24
        return if (d == 1L) "1 day ago" else "$d days ago"
    }

    /** JavaScript's Math.round: halves go up (towards +infinity), so -1.5 is -1, as on the web. */
    private fun Double.roundHalfUp(): Long = floor(this + 0.5).roundToLong()
}

/**
 * One meter's numbers (Pacing.pace). `gone` and `gap` are 0 when no reset is
 * known; `word` is "19 ahead", "13 under" or "on pace", null when not known;
 * `ahead` is the word being "ahead" (the compact meter's percent takes the over
 * colour then); `overColor` is set only while used is past gone (`over`).
 */
@Immutable
data class PaceModel(
    val used: Double,
    val gone: Double,
    val gap: Double,
    val known: Boolean,
    /** The reset is known but already past: the window has rolled over since this sample. */
    val past: Boolean,
    val word: String?,
    val ahead: Boolean,
    val overColor: Color?,
    val resetsAt: Long,
) {
    /** Used is past gone: the stretch after the tick is coloured (the word may still be "on pace"). */
    val over: Boolean get() = known && gap > 0

    /** The percent as the meter writes it: "70%". */
    val percent: String get() = "${(used + 0.5).let { kotlin.math.floor(it) }.roundToInt()}%"

    companion object {
        /** No sample: an empty track, no tick. */
        val Empty = PaceModel(0.0, 0.0, 0.0, known = false, past = false, word = null, ahead = false, overColor = null, resetsAt = 0)
    }
}

/** How full a segment is: the neutral part and the over-pace part, each 0 to 1 of the segment. */
@Immutable
data class SegmentFill(val neutral: Double, val over: Double)
