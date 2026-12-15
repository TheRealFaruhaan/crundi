package mv.obitech.crundi.screens

import android.os.SystemClock
import java.io.File
import java.time.ZoneId
import java.util.Calendar
import java.util.Date
import java.util.TimeZone
import mv.obitech.crundi.ui.planning.ago
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The fixed instant holds: in a screenshot class the app's own code reads
 * FixedClock.NOW for the time, each test starts there whatever ran before
 * it, that clock does not follow the wall clock, times of day are written in
 * one zone on any machine, and no screenshot's test data reads the wall clock.
 */
class FixedClockTest : ScreenshotTest() {
    /** What the app's code takes for "now": the lists' ago() reads the system clock in its default argument, inside the app's class. */
    private fun agoByTheApp(ms: Long) = ago(ms)

    @Test
    fun theAppsCodeReadsTheFixedInstant() {
        assertEquals("2026-12-12T22:35:00Z", FixedClock.instant.toString())
        assertEquals("just now", agoByTheApp(FixedClock.NOW))
        assertEquals("2h ago", agoByTheApp(FixedClock.NOW - 2 * 3_600_000L - 30_000))
        assertEquals("3d ago", agoByTheApp(FixedClock.NOW - 3 * 86_400_000L - 30_000))
        // The wall clock is somewhere else: past the fixed instant, and moving.
        assertTrue(FixedClock.realMillis() - FixedClock.NOW > 60_000L)
        assertEquals(agoByTheApp(FixedClock.NOW - 5 * 60_000L), ago(FixedClock.NOW - 5 * 60_000L, FixedClock.NOW))
    }

    /** Each test starts at the fixed instant again, whatever ran before it, and real time passing does not move it. */
    @Test
    fun everyTestStartsThereAndRealTimeDoesNotMoveIt() {
        assertEquals(FixedClock.NOW, SystemClock.uptimeMillis())
        Thread.sleep(50)
        assertEquals(FixedClock.NOW, SystemClock.uptimeMillis())
        assertEquals("just now", agoByTheApp(FixedClock.NOW - 30_000))
    }

    /**
     * No screenshot's test data reads the wall clock. A test class is not given the stand-in clock
     * (only the app's own classes are), so this check is what keeps a picture's data off the real
     * time: every way of asking for it is looked for, in every file under screens/, comments
     * included. The one real-time read a test needs is FixedClock.realMillis(), and only the one
     * file with a real wait in it may call it: test data must not reach the wall clock through it.
     */
    @Test
    fun theTestDataNeverReadsTheWallClock() {
        val folder = File("src/test/java/mv/obitech/crundi/screens")
        val sources = folder.walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()
        assertTrue("run from android/app", sources.size > 20)
        // FixedClock.kt holds the one real-time read and explains the rule; this file names the patterns.
        val allowed = setOf("FixedClock.kt", "FixedClockTest.kt")
        // The one wait loop: the at-rest rule's looks (shootLive draws through it too).
        val mayWait = setOf("RestingScreenshotTest.kt")
        assertTrue(sources.map { it.name }.containsAll(allowed + mayWait))
        for (f in sources) {
            if (f.name in allowed) continue
            val text = f.readText()
            for ((what, pattern) in WallClockReads) {
                val hit = pattern.find(text)
                assertTrue("${f.relativeTo(folder)} reads the wall clock ($what: \"${hit?.value}\"). Take the time from FixedClock.", hit == null)
            }
            if (f.name !in mayWait) assertTrue("${f.relativeTo(folder)} calls FixedClock.realMillis(): that is for a wait loop, never for test data", !text.contains("realMillis"))
        }
    }

    /** The check above does see each way of reading the wall clock, and leaves the fixed clock's own names alone. */
    @Test
    fun theWallClockCheckSeesEveryWayOfAsking() {
        val reads = listOf(
            "val d = Date()", "x = Date()", "f(a, Date())", "Date( )",
            "System.currentTimeMillis()", "System.nanoTime()", "SystemClock.elapsedRealtime()", "SystemClock.uptimeMillis()",
            "Instant.now()", "Instant::now", "list.map(LocalDate::now)", "LocalDate.now()", "LocalTime.now()", "LocalDateTime.now(zone)", "ZonedDateTime.now(ZoneId.of(\"UTC\"))", "OffsetDateTime.now()", "Year.now()",
            "Calendar.getInstance()", "Calendar.getInstance(TimeZone.getDefault())", "Calendar.getInstance(Locale.US)", "GregorianCalendar()", "GregorianCalendar(zone)",
            "Clock.systemUTC()", "Clock.systemDefaultZone().millis()", "kotlin.system.measureTimeMillis { }", "TimeSource.Monotonic.markNow()",
        )
        for (r in reads) assertTrue("not caught: $r", WallClockReads.any { it.second.containsMatchIn(r) })
        val fine = listOf(
            "FixedClock.NOW - 7_000", "FixedClock.instant.minusSeconds(75)", "PlanningFakes.now", "now - 2 * min", "Date(1792322400000L)", "Date(at)",
            "Instant.ofEpochMilli(now)", "FixedClock.realMillis()", "private val now = FixedClock.NOW", "snowfall()", "Calendar.MONDAY",
        )
        for (r in fine) assertTrue("wrongly caught: $r", WallClockReads.none { it.second.containsMatchIn(r) })
    }

    /** Inside a screenshot test, times of day are written in FixedClock.zone. */
    @Test
    fun timesOfDayAreWrittenInOneZone() {
        assertEquals(FixedClock.zone, TimeZone.getDefault())
        assertEquals("Indian/Maldives", ZoneId.systemDefault().id)
    }

    /**
     * The pin holds on any machine, and the machine's own zone is given back. This server's own zone
     * is the pinned one, which would let a missing pin pass unseen, so the test first puts the
     * machine somewhere else and then does what ScreenshotTest does round every test: its @Before,
     * then its @After. (The clock has not moved yet at this point, so the @Before can run again.)
     *
     * The other zone is set here, inside the test, and not in a @BeforeClass: Robolectric keeps the
     * default zone it first saw in a sandbox and puts it back after every test (ShadowAlarmManager's
     * reset), so a zone set before the class is there for the first test only.
     */
    @Test
    fun theZoneIsPinnedOnAnyMachineAndGivenBackAfter() {
        backToThePhonesOwn()
        val machines = TimeZone.getDefault()
        // Somewhere that is neither this machine's zone nor the pinned one, wherever the machine is.
        val elsewhere = listOf("America/Sao_Paulo", "Asia/Tokyo", "Europe/Lisbon").map { TimeZone.getTimeZone(it) }
            .first { it.id != machines.id && it.rawOffset != machines.rawOffset && it.rawOffset != FixedClock.zone.rawOffset }
        try {
            TimeZone.setDefault(elsewhere)
            atTheFixedInstant()
            assertEquals("the zone was not pinned", FixedClock.zone, TimeZone.getDefault())
            assertEquals("Indian/Maldives", ZoneId.systemDefault().id)
            backToThePhonesOwn()
            assertEquals("the machine's zone was not given back", elsewhere, TimeZone.getDefault())
            // And again, as the next test would: the first round left nothing behind.
            FixedClock.pinZone()
            assertEquals(FixedClock.zone, TimeZone.getDefault())
            FixedClock.restore()
            assertEquals(elsewhere, TimeZone.getDefault())
        } finally {
            TimeZone.setDefault(machines)
        }
    }

    private companion object {
        /** Every way a Kotlin or Java source asks for the current time, as it would be written. */
        val WallClockReads: List<Pair<String, Regex>> = listOf(
            "Date with no time given" to Regex("""\bDate\(\s*\)"""),
            "a now()" to Regex("""\.now\("""),
            "a reference to now" to Regex("""::now\b"""),
            "Calendar.getInstance" to Regex("""Calendar\s*\.\s*getInstance\("""),
            "GregorianCalendar" to Regex("""\bGregorianCalendar\("""),
            "currentTimeMillis" to Regex("""currentTimeMillis"""),
            "nanoTime" to Regex("""nanoTime"""),
            "a java.time Clock" to Regex("""Clock\s*\.\s*system"""),
            "SystemClock" to Regex("""SystemClock\s*\."""),
            "measuring time" to Regex("""measureTime|measureNanoTime|TimeSource|markNow"""),
        )
    }
}
