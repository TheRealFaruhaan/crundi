package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

/** Ruling 29: day first, the year only when it is not this year, today only the time; ruling 33: one failed-load form. */
class DockerDatesTest {
    private val utc = ZoneId.of("UTC")
    private fun ms(y: Int, mo: Int, d: Int, h: Int, mi: Int) = ZonedDateTime.of(y, mo, d, h, mi, 0, 0, utc).toInstant().toEpochMilli()
    private val now = ms(2026, 12, 23, 15, 0)

    @Test fun todayIsTheTimeAlone() = assertEquals("14:02", dkDate(ms(2026, 12, 23, 14, 2), now, utc))
    @Test fun thisYearHasNoYear() = assertEquals("20 Dec, 09:05", dkDate(ms(2026, 12, 20, 9, 5), now, utc))
    @Test fun anotherYearHasIt() = assertEquals("15 Sep 2025, 13:00", dkDate(ms(2025, 9, 15, 13, 0), now, utc))
    @Test fun aFailedLoadSaysWhatFailed() = assertEquals("Could not load the board: No answer", dsCouldNotLoad("the board", " No answer. "))
}
