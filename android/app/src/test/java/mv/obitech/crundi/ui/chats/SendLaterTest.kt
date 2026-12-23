package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.api.model.ChatScheduleItem
import mv.obitech.crundi.api.model.ChatTrigger
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

/** Send later (build spec 3, 3.5): its times, why a choice cannot be made, and the scheduled rows' words. */
class SendLaterTest {
    private val zone = ZoneId.of("Europe/London")
    private fun at(h: Int, m: Int, day: Int = 17) = ZonedDateTime.of(2026, 12, day, h, m, 30, 0, zone).toInstant().toEpochMilli()

    @Test fun theTimesAtEachItemsEnd() {
        val now = at(15, 41)
        assertEquals("16:41", SendLater.time(SendLaterChoice.InAnHour, now, zone))
        assertEquals("22:00", SendLater.time(SendLaterChoice.Tonight, now, zone))
        assertEquals("09:00", SendLater.time(SendLaterChoice.TomorrowMorning, now, zone))
        assertEquals(at(9, 0, 18) - 30_000, SendLater.at(SendLaterChoice.TomorrowMorning, now, zone))
        assertNull(SendLater.time(SendLaterChoice.TurnEnd, now, zone))
        assertNull(SendLater.time(SendLaterChoice.Pick, now, zone))
    }

    @Test fun whyAChoiceCannotBeMade() {
        assertEquals("Write a message first", SendLater.unavailable(SendLaterChoice.InAnHour, " ", true, at(10, 0), zone))
        assertEquals("Already past 22:00", SendLater.unavailable(SendLaterChoice.Tonight, "hi", true, at(22, 5), zone))
        assertNull(SendLater.unavailable(SendLaterChoice.Tonight, "hi", true, at(21, 59), zone))
        assertEquals("Needs the limit warmer, which is off. Turn it on in Settings", SendLater.unavailable(SendLaterChoice.LimitReset, "hi", false, at(10, 0), zone))
        assertNull(SendLater.unavailable(SendLaterChoice.LimitReset, "hi", true, at(10, 0), zone))
    }

    @Test fun aScheduledRowSaysWhenItGoes() {
        val now = at(15, 41)
        fun timed(ms: Long) = ChatScheduleItem("s", trigger = ChatTrigger("time", java.time.Instant.ofEpochMilli(ms).toString()))
        assertEquals("16:45", SendLater.whenWords(timed(at(16, 45)), now, zone))
        assertEquals("Tomorrow 09:00", SendLater.whenWords(timed(at(9, 0, 18)), now, zone))
        assertEquals("21 Dec, 09:00", SendLater.whenWords(timed(at(9, 0, 21)), now, zone))
        assertEquals("3 Jan 2027, 09:00", SendLater.whenWords(timed(ZonedDateTime.of(2027, 1, 3, 9, 0, 0, 0, zone).toInstant().toEpochMilli()), now, zone))
        assertEquals("when this turn ends", SendLater.whenWords(ChatScheduleItem("s", trigger = ChatTrigger("turn-end")), now, zone))
        assertEquals("when the limit resets", SendLater.whenWords(ChatScheduleItem("s", trigger = ChatTrigger("limit-reset")), now, zone))
    }

    /** The web's CrundiDS.dateText, which a scheduled row and a widget's history both say. */
    @Test fun aDateIsSaidAsTheWebSaysIt() {
        val now = at(15, 41)
        assertEquals("16:13", mv.obitech.crundi.ui.operations.Fmt.date(at(16, 13), now, zone))
        assertEquals("18 Oct, 16:13", mv.obitech.crundi.ui.operations.Fmt.date(ZonedDateTime.of(2026, 10, 18, 16, 13, 0, 0, zone).toInstant().toEpochMilli(), now, zone))
        assertEquals("18 Sep 2025, 16:13", mv.obitech.crundi.ui.operations.Fmt.date(ZonedDateTime.of(2025, 9, 18, 16, 13, 0, 0, zone).toInstant().toEpochMilli(), now, zone))
        assertEquals("-", mv.obitech.crundi.ui.operations.Fmt.date(0, now, zone))
    }

    @Test fun theServersItemIsReadWithItsChat() {
        val item = mv.obitech.crundi.api.CrundiJson.decodeFromString(ChatScheduleItem.serializer(), """{"id":"s1","project":"crundi","text":"go","trigger":{"type":"turn-end"},"chat":{"id":"c1","conversation":"9f1e","title":"Android API client"}}""")
        val s = Scheduled(item)
        assertEquals("c1", s.chatId)
        assertEquals("Android API client", s.chatTitle)
        assertEquals("go", s.item.text)
        // The project's own (no chat), as an older server sends every one.
        assertEquals("", Scheduled(ChatScheduleItem("s2", text = "x")).chatId)
    }

    @Test fun thePickerStartsAtARoundMomentHalfAnHourAhead() {
        assertEquals("2026-12-17T10:35", SendLater.soon(at(10, 2), zone))
        assertEquals("2026-12-17T10:30", SendLater.soon(at(10, 0), zone))
        assertEquals("2026-12-18T00:15", SendLater.soon(at(23, 41), zone))
        assertEquals(at(10, 30) - 30_000, SendLater.picked("2026-12-17T10:30", at(10, 0), zone))
        assertEquals(at(10, 0) - 30_000, SendLater.picked("2026-12-17T10:00", at(10, 0), zone))
        assertNull(SendLater.picked("2026-12-17T09:58", at(10, 0), zone))
    }
}
