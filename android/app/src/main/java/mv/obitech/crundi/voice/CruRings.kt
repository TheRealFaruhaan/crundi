package mv.obitech.crundi.voice

import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color
import mv.obitech.crundi.ui.ds.PaceModel
import mv.obitech.crundi.ui.ds.Pacing
import mv.obitech.crundi.ui.shell.UsageGlance
import mv.obitech.crundi.ui.theme.DsColors
import kotlin.math.floor

/**
 * Cru's usage rings (docs/build/redesign-5.md 1.2), one for one with the web's CrundiDS.cruRings: the week
 * outer in 7 segments, the five-hour window inner in 5, clockwise from 12 o'clock, a 6 degree gap between
 * segments. Each segment has its track (--bg3), the usage up to the pace point from its start (--t2), then
 * only the stretch ahead of pace in the over-pace colour; a --t1 tick at the pace point. No reset known: no
 * tick and no over colour; no sample: the tracks alone.
 *
 * Built on the phase 2 pace model (Pacing.pace, Pacing.segment, Pacing.tick): nothing here re-derives pace.
 * Pure (the caller passes `now`, the sample's arrival), and held to the web's cases in cru-rings.json
 * (CruRingsTest).
 */
object CruRings {
    const val WEEK_SEGMENTS = 7
    const val FIVE_SEGMENTS = 5
    /** Each segment gives up this much at each end: 6 degrees between neighbours. */
    const val HALF_GAP = 3.0

    /** One window's sample: `used` 0 to 100, `resetsAt` epoch ms (0 or less: not known). */
    data class Window(val used: Double, val resetsAt: Long)

    enum class Kind(val word: String) { Track("track"), Fill("fill"), Over("over") }

    /** One arc, in degrees clockwise from 12 o'clock to 2 decimals; [color] as the web writes it ("--bg3", "--t2", "#e0873f"). */
    @Immutable
    data class Arc(val a0: Double, val a1: Double, val kind: Kind, val color: String)

    /** One ring: its arcs in drawing order, and the pace tick's angle (null: no reset known, or no sample). */
    @Immutable
    data class Ring(val arcs: List<Arc>, val tick: Double?)

    /**
     * Both rings and their words: the two pace sentences, week first, joined by ". " (the rings' label and tooltip),
     * then once, at the end, when the sample was taken and why it is stale (the design system's meters).
     */
    @Immutable
    data class Model(val week: Ring, val five: Ring, val label: String)

    fun of(five: Window?, week: Window?, now: Long, updatedAt: Long = 0, stale: Boolean = false, error: String? = null): Model {
        val w = ring(week, WEEK_SEGMENTS, Pacing.WEEK_MS, now)
        val f = ring(five, FIVE_SEGMENTS, Pacing.FIVE_HOURS_MS, now)
        val parts = arrayListOf(w.second, f.second)
        if (updatedAt > 0) parts += "Updated " + Pacing.ago(updatedAt, now)
        if (stale) parts += "Last known: the live refresh failed" + (Pacing.refreshReason(error)?.let { ", $it" } ?: "")
        return Model(w.first, f.first, parts.joinToString(". "))
    }

    /** From the top bar's sample (UsageGlance, 0 to 1), at its arrival (rule 2: no clock). A window the server did not send has no sample. */
    fun of(u: UsageGlance?): Model {
        if (u == null) return of(null, null, 0L)
        return of(
            five = if (u.hasFiveHour) Window(u.fiveHourUsed * 100.0, u.fiveHourResetsAt) else null,
            week = if (u.hasWeek) Window(u.weekUsed * 100.0, u.weekResetsAt) else null,
            now = u.arrivedAt,
            updatedAt = u.fetchedAt, stale = u.stale, error = u.error.ifEmpty { null },
        )
    }

    private fun ring(win: Window?, n: Int, windowMs: Long, now: Long): Pair<Ring, String> {
        val name = if (windowMs == Pacing.WEEK_MS) "Week" else "5 hours"
        val m: PaceModel? = win?.let { Pacing.pace(it.used, it.resetsAt, windowMs, now) }
        val arcs = ArrayList<Arc>(n * 3)
        val span = 360.0 / n - HALF_GAP * 2
        for (i in 0 until n) {
            val s = i * 360.0 / n + HALF_GAP
            val e = (i + 1) * 360.0 / n - HALF_GAP
            arcs += Arc(r2(s), r2(e), Kind.Track, "--bg3")
            if (m == null) continue
            val seg = Pacing.segment(i, n, m)
            if (seg.neutral > 0) arcs += Arc(r2(s), r2(s + seg.neutral * span), Kind.Fill, "--t2")
            val over = m.overColor
            if (seg.over > 0 && over != null) arcs += Arc(r2(s + seg.neutral * span), r2(s + (seg.neutral + seg.over) * span), Kind.Over, Pacing.hex(over))
        }
        val tick = m?.takeIf { it.known }?.let { val (si, within) = Pacing.tick(n, it.gone); r2(si * 360.0 / n + HALF_GAP + within * span) }
        val words = if (m == null) "$name: not known yet" else Pacing.sentence(name, m, now)
        return Ring(arcs, tick) to words
    }

    /** The colour an arc is drawn in. */
    fun color(a: Arc): Color = when (a.color) {
        "--bg3" -> DsColors.MeterTrack
        "--t2" -> DsColors.T2
        else -> runCatching { Color(0xFF000000 or a.color.removePrefix("#").toLong(16)) }.getOrDefault(DsColors.Warn)
    }

    /** JavaScript's Math.round to 2 decimals: halves up, as the web's. */
    private fun r2(x: Double): Double = floor(x * 100 + 0.5) / 100
}
