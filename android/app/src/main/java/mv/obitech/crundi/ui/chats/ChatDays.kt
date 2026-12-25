package mv.obitech.crundi.ui.chats

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

/**
 * Day markers in a chat's log (build spec 3, D17): the words of the marker
 * before the first entry of each local day, as the web's
 * CrundiDS.dayLabel. Held to the fixture both clients share
 * (scripts/fixtures/chat-days.json, copied byte for byte to test resources
 * chat-days.json).
 */
object ChatDays {
    /**
     * "Today", "Yesterday", the weekday within six days ("Monday"), else
     * "Mon 14 Dec", and "14 Dec 2025" when it is not this year. Counted in
     * whole calendar days of [zone]; a day after now takes the date form.
     */
    fun label(at: Long, now: Long, zone: ZoneId = ZoneId.systemDefault()): String {
        val day = dayOf(at, zone)
        val today = dayOf(now, zone)
        val back = ChronoUnit.DAYS.between(day, today)
        return when {
            back == 0L -> "Today"
            back == 1L -> "Yesterday"
            back in 2..6 -> name(day.dayOfWeek, TextStyle.FULL)
            day.year != today.year -> "${day.dayOfMonth} ${month(day)} ${day.year}"
            else -> "${name(day.dayOfWeek, TextStyle.SHORT)} ${day.dayOfMonth} ${month(day)}"
        }
    }

    /** The local day of [at]: two entries of the same day share it, and a marker goes where it changes. */
    fun dayOf(at: Long, zone: ZoneId = ZoneId.systemDefault()): LocalDate = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()

    /**
     * Whether an entry at [at] starts a new day after one at [before] (0: none
     * before it). An entry with no time (an older server's) never does.
     */
    fun startsDay(at: Long, before: Long, zone: ZoneId = ZoneId.systemDefault()): Boolean =
        at > 0 && (before <= 0 || dayOf(at, zone) != dayOf(before, zone))

    private fun name(d: DayOfWeek, style: TextStyle) = d.getDisplayName(style, Locale.UK)
    private fun month(d: LocalDate) = d.month.getDisplayName(TextStyle.SHORT, Locale.UK).take(3)
}
