package mv.obitech.crundi.ui.ds

import org.junit.Assert.assertEquals
import org.junit.Test

/** F74 (9): one "ago" for every screen, each keeping its web page's words. */
class DsAgoTest {
    private val now = 1_800_000_000_000L
    private fun at(s: Long) = now - s * 1000

    @Test fun eachScreensWordsComeFromTheOneHelper() {
        assertEquals("just now", DsAgo.SHORT.words(at(59), now))
        assertEquals("4 min ago", DsAgo.SHORT.words(at(4 * 60 + 59), now))
        assertEquals("3 h ago", DsAgo.SHORT.words(at(3 * 3600), now))
        assertEquals("2 d ago", DsAgo.SHORT.words(at(2 * 86_400), now))
        assertEquals("5m ago", DsAgo.COMPACT.words(at(5 * 60), now))
        assertEquals("3d ago", DsAgo.COMPACT.words(at(3 * 86_400 + 5), now))
        assertEquals("just now", DsAgo.CHAT.words(at(44), now))
        assertEquals("1m ago", DsAgo.CHAT.words(at(45), now))
        assertEquals("yesterday", DsAgo.CHAT.words(at(86_400 + 10), now))
        assertEquals("1m ago", DsAgo.PLANNING.words(at(50), now))
        assertEquals("2m ago", DsAgo.PLANNING.words(at(90), now))
        assertEquals("21 Oct", DsAgo.PLANNING.words(at(8 * 86_400), now) { "21 Oct" })
        assertEquals("yesterday", DsAgo.DAYS.words(at(30 * 3600), now))
        assertEquals("4 days ago", DsAgo.DAYS.words(at(4 * 86_400), now))
        assertEquals("1 minute ago", DsAgo.LONG.words(at(61), now))
        assertEquals("3 hours ago", DsAgo.LONG.words(at(3 * 3600), now))
        assertEquals("1 day ago", DsAgo.LONG.words(at(86_400), now))
        assertEquals("30 h ago", DsAgo.DOCKER.words(at(30 * 3600), now))
        assertEquals("12 days ago", DsAgo.DOCKER.words(at(12 * 86_400), now))
        assertEquals("3 months ago", DsAgo.DOCKER.words(at(95 * 86_400), now))
        assertEquals("2 years ago", DsAgo.DOCKER.words(at(800 * 86_400), now))
        // A time ahead of the phone's clock is not "-3 min ago".
        assertEquals("just now", DsAgo.LONG.words(now + 180_000, now))
    }
}
