package mv.obitech.crundi.ui.operations

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.text.AnnotatedString
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import mv.obitech.crundi.api.model.UsagePoint
import mv.obitech.crundi.ui.ds.DsMeterKind
import mv.obitech.crundi.ui.ds.Pacing
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The meters sheet's history chart (3.2.3), held to the web's renderUsageChart, and the sheet's words. */
class UsageChartTest {
    private val hour = 3_600_000L
    private val now = 1_797_114_900_000L
    private fun iso(ms: Long) = Instant.ofEpochMilli(ms).toString()

    /** F162 (c): the legend names no colour, and the metrics are named as the Window control names them. */
    @Test fun legendReadsActualTargetUnderOver() {
        val g = usageLegend(listOf(UsageMetric.Week, UsageMetric.Five))
        assertEquals(listOf("Week", "5 hours"), g.map { it.metric.title })
        assertEquals(listOf("actual", "target", "under pace", "over pace"), g[0].items.map { it.second })
        assertEquals(listOf("actual", "target", "under pace", "over pace"), g[1].items.map { it.second })
        assertEquals(listOf(UsageLegendMark.Actual, UsageLegendMark.Target, UsageLegendMark.Under, UsageLegendMark.Over), g[0].items.map { it.first })
        assertTrue(usageLegend(emptyList()).isEmpty())
    }

    /** F162 (b): the two segmented controls are named, as the web's. */
    @Test fun theControlsAreNamedWindowAndRange() {
        assertEquals("Window", USAGE_WINDOW)
        assertEquals("Range", USAGE_RANGE)
        assertEquals(listOf("5h", "Day", "Week", "Month"), UsageRanges.map { it.second })
    }

    /** F162 (c): the over band is on the over-pace ramp by how far over it is, never the old saturated red. */
    @Test fun theOverBandTakesTheOverPaceRamp() {
        assertEquals("#f59e0b", Pacing.hex(usageOverColor(0.0)))
        assertEquals("#d0736c", Pacing.hex(usageOverColor(25.0)))
        assertEquals("#d0736c", Pacing.hex(usageOverColor(60.0)))
        val over = usageBand(listOf(UsageSample(0f, 10f, 20f, 4.0), UsageSample(10f, 8f, 18f, 12.0)))
        assertEquals(12.0, over.single().gap, 0.0)
        assertEquals(0.0, usageBand(listOf(UsageSample(0f, 30f, 20f, -10.0), UsageSample(10f, 30f, 18f, -12.0))).single().gap, 0.0)
    }

    @Test fun bandIsOverAboveTheTargetAndUnderBelowIt() {
        // y grows downwards: over (actual above the target) has the smaller ay.
        val over = usageBand(listOf(UsageSample(0f, 10f, 20f, 10.0), UsageSample(10f, 8f, 18f, 10.0)))
        assertEquals(listOf(UsageBand.Over), over.map { it.band })
        assertEquals(4, over[0].points.size)
        val under = usageBand(listOf(UsageSample(0f, 30f, 20f, -10.0), UsageSample(10f, 30f, 18f, -12.0)))
        assertEquals(listOf(UsageBand.Under), under.map { it.band })
        // Lines that meet draw nothing.
        assertTrue(usageBand(listOf(UsageSample(0f, 5f, 5f, 0.0), UsageSample(10f, 5f, 5f, 0.0))).isEmpty())
    }

    @Test fun aCrossingIsCutIntoTwoTriangles() {
        val pieces = usageBand(listOf(UsageSample(0f, 10f, 20f, 10.0), UsageSample(10f, 30f, 20f, -10.0)))
        assertEquals(listOf(UsageBand.Over, UsageBand.Under), pieces.map { it.band })
        assertEquals(3, pieces[0].points.size)
        // Cut halfway, where the actual line crosses the target.
        assertEquals(Offset(5f, 20f), pieces[0].points.last())
        assertEquals(Offset(5f, 20f), pieces[1].points.first())
    }

    @Test fun monotoneGoesThroughItsPointsAndNeverOvershoots() {
        val f = monotone(doubleArrayOf(0.0, 1.0, 2.0, 3.0), doubleArrayOf(0.0, 10.0, 10.0, 40.0))
        assertEquals(10.0, f(1.0), 1e-9)
        assertEquals(40.0, f(3.0), 1e-9)
        assertEquals(0.0, f(-5.0), 1e-9)
        assertEquals(40.0, f(9.0), 1e-9)
        // Flat between two equal points: no bump over 10.
        for (i in 0..10) assertEquals(10.0, f(1.0 + i / 10.0), 1e-9)
    }

    @Test fun theWeekRangeFramesTheCurrentWindowToItsReset() {
        val reset = now + 2 * 24 * hour
        val pts = listOf(UsagePoint(at = now - hour, week = 50, weekOpt = 60, weekReset = iso(reset)))
        assertEquals(UsageFrame(reset - WEEK, reset), usageFrame("week", pts, now))
        // Day and month end now; 5h ends at the five-hour reset when there is one.
        assertEquals(UsageFrame(now - 24 * hour, now), usageFrame("day", pts, now))
        assertEquals(UsageFrame(now - 30 * 24 * hour, now), usageFrame("month", pts, now))
        assertEquals(UsageFrame(now - FIVE_HOURS, now), usageFrame("5h", pts, now))
    }

    @Test fun theTargetFallsBackToTheResetWhenTheServerSendsNone() {
        val reset = now + FIVE_HOURS / 2
        assertEquals(50, UsageMetric.Five.target(UsagePoint(at = now, five = 10, fiveReset = iso(reset))))
        assertEquals(7, UsageMetric.Five.target(UsagePoint(at = now, five = 10, fiveOpt = 7, fiveReset = iso(reset))))
        assertNull(UsageMetric.Week.target(UsagePoint(at = now, week = 10)))
    }

    @Test fun aSeriesNeedsTwoPointsInTheFrame() {
        val a = UsagePoint(at = now - 2 * hour, week = 10, weekOpt = 12)
        val b = UsagePoint(at = now - hour, week = 20, weekOpt = 14)
        assertNull(usageSeries(listOf(a), UsageMetric.Week, 0))
        assertNull(usageSeries(listOf(a, a.copy(week = 11)), UsageMetric.Week, 0)) // the same time twice is one point
        assertNotNull(usageSeries(listOf(a, b), UsageMetric.Week, 0))
        assertNull(usageSeries(listOf(a, b), UsageMetric.Week, now)) // both before the frame
    }

    @Test fun theChartSaysWhyItIsEmpty() {
        val pts = listOf(UsagePoint(at = now - 2 * hour, week = 10, weekOpt = 12), UsagePoint(at = now - hour, week = 20, weekOpt = 14))
        assertEquals("Choose Week or 5 hours under Window to see the chart.", usageChartModel(pts, "day", showWeek = false, showFive = false, now = now).message)
        // F284: two plain sentences, no dash.
        assertEquals("No usage recorded in this range yet. The chart fills in as samples come in.", usageChartModel(pts, "day", showWeek = false, showFive = true, now = now).message)
        val m = usageChartModel(pts, "day", showWeek = true, showFive = true, now = now)
        assertNull(m.message)
        assertEquals(listOf(UsageMetric.Week), m.series.map { it.metric })
    }

    /** F283: past a day the ticks fall on local midnights, every day, or every other day when a day is narrow. */
    @Test fun dayTicksFallOnLocalMidnightsOneOrTwoDaysApart() {
        for (zone in listOf(ZoneId.of("Indian/Maldives"), ZoneId.of("America/New_York"), ZoneId.of("UTC"))) {
            // A week ending at an odd hour, so no tick can come from the frame's own ends.
            val t1 = ZonedDateTime.of(2026, 12, 17, 15, 37, 0, 0, zone).toInstant().toEpochMilli()
            val frame = UsageFrame(t1 - 7 * 24 * hour, t1)
            fun check(widthDp: Float, step: Long) {
                val ticks = usageTicks(frame, widthDp, 48f, zone)
                assertTrue(ticks.isNotEmpty())
                val days = ticks.map { Instant.ofEpochMilli(it).atZone(zone) }
                for (d in days) {
                    assertEquals(LocalTime.MIDNIGHT, d.toLocalTime())
                    assertTrue(d.toInstant().toEpochMilli() in frame.t0..frame.t1)
                }
                days.zipWithNext { a, b -> assertEquals(step, b.toLocalDate().toEpochDay() - a.toLocalDate().toEpochDay()) }
                // Every midnight of that step in the frame is there.
                if (step == 1L) assertEquals(7, ticks.size) else assertTrue(ticks.size in 3..4)
            }
            check(600f, 1L) // about 86 a day: every day
            check(290f, 2L) // about 41 a day: every other day
        }
        // DST: midnights in New York across the November change are still midnights, a calendar day apart.
        val ny = ZoneId.of("America/New_York")
        val e = ZonedDateTime.of(2026, 11, 5, 12, 0, 0, 0, ny).toInstant().toEpochMilli()
        val ticks = usageTicks(UsageFrame(e - 7 * 24 * hour, e), 600f, 48f, ny)
        assertEquals(7, ticks.size)
        ticks.forEach { assertEquals(LocalTime.MIDNIGHT, Instant.ofEpochMilli(it).atZone(ny).toLocalTime()) }
        // F300: a Month range on a phone-wide plot (290 for 30 days, about 9.7 a day) steps ceil(48 / 9.7) = 5 days,
        // on midnights whose day number divides by 5, every one of them in the frame.
        val utc = ZoneId.of("UTC")
        val m1 = ZonedDateTime.of(2026, 12, 17, 15, 37, 0, 0, utc).toInstant().toEpochMilli()
        val month = UsageFrame(m1 - 30 * 24 * hour, m1)
        val monthTicks = usageTicks(month, 290f, 48f, utc).map { Instant.ofEpochMilli(it).atZone(utc).toLocalDate() }
        assertEquals(6, monthTicks.size)
        monthTicks.zipWithNext { a, b -> assertEquals(5L, b.toEpochDay() - a.toEpochDay()) }
        assertTrue(monthTicks.all { Math.floorMod(it.toEpochDay(), 5L) == 0L })
        // Wider still apart: 150 for a month is ceil(48 / 5) = 10 days.
        val wide = usageTicks(month, 150f, 48f, utc).map { Instant.ofEpochMilli(it).atZone(utc).toLocalDate() }
        wide.zipWithNext { a, b -> assertEquals(10L, b.toEpochDay() - a.toEpochDay()) }
        // A day or less keeps its five quarter labels.
        val d = UsageFrame(now - 24 * hour, now)
        assertEquals((0..4).map { d.t0 + d.span * it / 4 }, usageTicks(d, 290f, 48f))
    }

    @Test fun opusAndSonnetSayTheWeekGone() {
        val reset = now + 3 * 24 * hour
        val m = Pacing.pace(48.0, reset, Pacing.WEEK_MS, now)
        val s = Pacing.sentence("Week, Opus", m, now, span = "the week")
        assertTrue(s, s.startsWith("Week, Opus: 48% used, 57% of the week gone, "))
        // Without a span, a name other than "Week" keeps "the window" (the five hours).
        assertTrue(Pacing.sentence("5 hours", m, now).contains("of the window gone"))
    }

    @Test fun spendLikeTheWeb() {
        assertEquals("1 Jan", spendDay("2027-01-01"))
        assertEquals("soon", spendDay("soon"))
    }

    /**
     * Each fact once, as the web's sheet: "72% of the window gone. Resets in 1h 23m, Wed 15:59", a 24-hour time
     * whatever the phone's own clock, the figures alone in mono.
     */
    @Test fun aMetersLineSaysWhatIsGoneAndWhenItEnds() {
        val utc = ZoneId.of("UTC")
        val at = Instant.parse("2026-12-23T14:36:00Z").toEpochMilli()
        val end = Instant.parse("2026-12-23T15:59:00Z").toEpochMilli()
        fun mono(t: AnnotatedString) = t.spanStyles.filter { it.item.fontFamily == DsType.Mono }.map { t.text.substring(it.start, it.end) }
        fun five(resetsAt: Long, now: Long) = goneLine(Pacing.pace(39.0, resetsAt, Pacing.FIVE_HOURS_MS, now), DsMeterKind.FiveHours, now, utc)
        assertEquals("Tue 06:05", resetDay(Instant.parse("2026-12-15T06:05:00Z").toEpochMilli(), zone = utc))
        val line = five(end, at)
        assertEquals("72% of the window gone. Resets in 1h 23m, Wed 15:59", line.text)
        assertEquals(listOf("72%", "1h 23m", "15:59"), mono(line))
        // Under a minute is words: only the time is in mono.
        val soon = five(end, end - 20_000)
        assertEquals("100% of the window gone. Resets in under a minute, Wed 15:59", soon.text)
        assertEquals(listOf("100%", "15:59"), mono(soon))
        val week = goneLine(Pacing.pace(61.0, at + 3 * 24 * hour, Pacing.WEEK_MS, at), DsMeterKind.Week, at, utc)
        assertEquals("57% of the week gone. Resets in 3d 0h, Sat 14:36", week.text)
        assertEquals("It has reset since this sample", five(at - hour, at).text)
        assertEquals("When it resets is not known", five(0, at).text)
    }

    @Test fun theSamplesAgeIsSaidOnceAndWhyItIsTheLastKnown() {
        assertEquals("Updated 2 minutes ago", usageAge(now - 2 * 60_000, false, null, now))
        assertEquals("Updated 2 hours ago. Last known: the live refresh failed, not signed in to Claude", usageAge(now - 2 * hour, true, "Not signed in to Claude (no OAuth token found)", now))
        assertEquals("", usageAge(0, false, null, now))
    }

    @Test fun aMeterIsReadAsTheWebs() {
        assertEquals("week 70%, 13 ahead of pace", meterSaid("Week", Pacing.pace(70.0, now + 3 * 24 * hour, Pacing.WEEK_MS, now)))
        assertEquals("5 hours 10%, 30 under pace", meterSaid("5 hours", Pacing.pace(10.0, now + 3 * hour, Pacing.FIVE_HOURS_MS, now)))
        assertEquals("5 hours unknown", meterSaid("5 hours", null))
    }

    /** Spec 7c (Usage): the read-out under a finger takes the sample nearest it, each drawn line's figures there. */
    @Test fun theReadoutTakesTheNearestSample() {
        val pts = listOf(
            UsagePoint(at = now - 3 * hour, week = 10, weekOpt = 12, five = 30, fiveOpt = 20),
            UsagePoint(at = now - 2 * hour, week = 20, weekOpt = 14, five = 40, fiveOpt = 40),
            UsagePoint(at = now - hour, week = 30, weekOpt = 16),
        )
        val m = usageChartModel(pts, "day", showWeek = true, showFive = true, now = now)
        val r = usageReadout(m, now - 2 * hour - 10 * 60_000L)!!
        assertEquals(now - 2 * hour, r.at)
        assertEquals(listOf(UsageMetric.Week, UsageMetric.Five), r.rows.map { it.metric })
        assertEquals(listOf(20 to 14, 40 to 40), r.rows.map { it.actual to it.target })
        // A sample only the week has: the five hours are left out there.
        val last = usageReadout(m, now)!!
        assertEquals(listOf(UsageMetric.Week), last.rows.map { it.metric })
        assertNull(usageReadout(usageChartModel(pts, "day", showWeek = false, showFive = false, now = now), now))
    }

    @Test fun theReadoutsWords() {
        assertEquals("6% over pace", usageVerdict(6))
        assertEquals("12% under pace", usageVerdict(-12))
        assertEquals("on pace", usageVerdict(0))
        val z = ZoneId.of("UTC")
        val t = ZonedDateTime.of(2026, 12, 23, 14, 5, 0, 0, z).toInstant().toEpochMilli()
        assertEquals("14:05", usageReadoutWhen(t, 24 * hour, z))
        assertEquals("23 Dec, 14:05", usageReadoutWhen(t, 7 * 24 * hour, z))
    }

    @Test fun spendWithoutALimitSaysSo() {
        assertEquals("\$3.50 of \$50.00", spendOf(3.5, 50.0))
        assertEquals("\$3.50, no limit", spendOf(3.5, 100_000.0))
        assertEquals("\$0.00 of \$0.00", spendOf(0.0, 0.0))
    }
}
