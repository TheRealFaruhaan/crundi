package mv.obitech.crundi.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The waits between the tries for Cru's socket, the web's linkWait. The rest of CruLink is run by CruReconnectTest. */
class CruLinkTest {
    @Test fun atOnceThenInStepsThenEveryFifteenSeconds() =
        assertEquals(listOf(0L, 1_000, 2_000, 4_000, 8_000, 15_000, 15_000, 15_000), listOf(0, 1, 2, 3, 4, 5, 6, 60).map { CruLink.wait(it, 0.5) })

    @Test fun eachATenthEarlierOrLaterTheFirstAtOnce() {
        assertEquals(13_500L, CruLink.wait(5, 0.0))
        assertEquals(16_500L, CruLink.wait(5, 1.0))
        assertEquals(0L, CruLink.wait(0, 1.0))
        assertTrue(CruLink.wait(1, 0.0) == 900L)
    }
}
