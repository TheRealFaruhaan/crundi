package mv.obitech.crundi.screens

import android.os.SystemClock
import java.time.Instant
import java.util.TimeZone

/**
 * The one instant every screenshot is drawn at: 13 December 2026, 03:35:00 on
 * the server's clock (12 December, 22:35:00 UTC). That is when the pictures
 * of record of redesign phase 1 were drawn, so the day counts and dates on a
 * picture read as they do there, and every fixture under
 * src/test/resources/api is in its past.
 *
 * A picture must come out the same on every run, so that "this screen did not
 * change" can be shown by comparing files. Two things make that so:
 * - the fakes take their times from [NOW], never from the wall clock;
 * - the app's own code is given the same instant: ScreenshotTest has
 *   Robolectric stand in for System.currentTimeMillis() in the app's classes
 *   (its `instrumentedPackages`) and sets that clock to [NOW] before each test.
 *
 * What this cannot reach is code that asks Java itself for the time
 * (Calendar.getInstance(), Instant.now(), Date()): it still gets the wall
 * clock. Keep what such code is given at least a day before [NOW]: then it
 * is never "today" on any day a test runs, and what is drawn is the same (a
 * full date, never a bare time or "3 h ago"). The inbox's message stamps are
 * the one such place today (InboxScreens). A test that needs the time itself
 * (a wait loop) calls FixedClock.realMillis(); only RestingScreenshotTest
 * may (FixedClockTest checks).
 *
 * The clock the app reads does move while a test draws, by a few seconds at
 * most and not by the wall clock: with shoot() it is 30 ms past [NOW] at a
 * picture's first composition, and each further shoot() in the same test adds
 * 75 ms. So test data sits in the middle of what it should read as
 * ("1 h 59 min 30 s" for "1h 59m"), never on an edge.
 *
 * A reading in whole seconds (a recording's "0:07") cannot be seconds from an
 * edge. Put it at the start of its second (exactly 7 s before [NOW], which
 * leaves it 970 ms), and draw it with shoot(), first in its test.
 */
object FixedClock {
    const val NOW = 1_797_114_900_000L

    val instant: Instant = Instant.ofEpochMilli(NOW)

    /** The zone times of day are written in: the server's in the fixtures, so a picture reads the same on any machine. */
    val zone: TimeZone = TimeZone.getTimeZone("Indian/Maldives")

    private var machinesOwn: TimeZone? = null

    /**
     * Put the clock the app's code reads at [NOW], and the time zone at [zone].
     * Robolectric starts every test at its own zero, so this is called before each one.
     */
    fun set() {
        check(SystemClock.setCurrentTimeMillis(NOW)) { "the test's clock is already past the fixed instant" }
        pinZone()
    }

    /** Write times of day in [zone] from here on, remembering the machine's own zone. */
    fun pinZone() {
        if (machinesOwn == null) machinesOwn = TimeZone.getDefault()
        TimeZone.setDefault(zone)
    }

    /** Give the machine's own time zone back, for the tests that are not screenshots. */
    fun restore() {
        machinesOwn?.let { TimeZone.setDefault(it) }
        machinesOwn = null
    }

    /**
     * The real time, in milliseconds, for a test that must wait a real while (a loop that lets
     * background work finish). This is the one place under screens/ that reads the wall clock:
     * never use it for anything a picture draws.
     */
    fun realMillis(): Long = java.time.Clock.systemUTC().millis()
}
