package mv.obitech.crundi.ui.ds

import androidx.compose.runtime.Immutable

/** How one unit of an "ago" is written: "5m", "5 min", "5 minutes". */
enum class DsAgoUnit { Compact, Short, Long }

/**
 * How long ago something was, in words: the one helper every screen's "ago" is (F74). Each screen keeps the words
 * its web page uses, given as one of the presets below (or its own): "just now" under [justNow] seconds, then
 * minutes, hours (under [hoursUntil] hours), days ("yesterday" for one when [yesterday]); from [monthsFrom] days
 * months and, from two years, years; from [datesFrom] days the [date] the caller gives. Worked out when shown, never
 * ticking (nothing is drawn while idle). A time in the future is "just now".
 */
@Immutable
data class DsAgo(
    val justNow: Int = 60,
    val min: DsAgoUnit = DsAgoUnit.Short,
    /** Minutes to the nearest, not down ("1m ago" from 30 s). */
    val roundMin: Boolean = false,
    val hour: DsAgoUnit = DsAgoUnit.Short,
    val hoursUntil: Int = 24,
    val day: DsAgoUnit = DsAgoUnit.Short,
    val yesterday: Boolean = false,
    val monthsFrom: Int? = null,
    val datesFrom: Int? = null,
) {
    /** The words for [at] seen at [now] (both epoch ms); past [datesFrom] days, [date] of [at]. */
    fun words(at: Long, now: Long, date: (Long) -> String = { "" }): String {
        val s = maxOf(0L, now - at) / 1000
        if (s < justNow) return "just now"
        if (s < 3600) return unit(if (roundMin) maxOf(1L, (s + 30) / 60) else maxOf(1L, s / 60), min, "m", "min", "minute") + " ago"
        if (s < hoursUntil * 3600L) return unit(s / 3600, hour, "h", "h", "hour") + " ago"
        val days = s / 86_400
        if (datesFrom != null && days >= datesFrom) return date(at)
        if (monthsFrom != null && days >= monthsFrom) {
            return if (days < 730) unit(s / (30L * 86_400), DsAgoUnit.Long, "mo", "mo", "month") + " ago"
            else unit(s / (365L * 86_400), DsAgoUnit.Long, "y", "y", "year") + " ago"
        }
        if (yesterday && days == 1L) return "yesterday"
        return unit(days, day, "d", "d", "day") + " ago"
    }

    private fun unit(n: Long, how: DsAgoUnit, compact: String, short: String, long: String) = when (how) {
        DsAgoUnit.Compact -> "$n$compact"
        DsAgoUnit.Short -> "$n $short"
        DsAgoUnit.Long -> "$n $long" + if (n == 1L) "" else "s"
    }

    companion object {
        /** "just now", "4 min ago", "3 h ago", "2 d ago": Workers' (the web's wk). */
        val SHORT = DsAgo()
        /** "just now", "5m ago", "2h ago", "3d ago": a PC's and a widget's times. */
        val COMPACT = DsAgo(min = DsAgoUnit.Compact, hour = DsAgoUnit.Compact, day = DsAgoUnit.Compact)
        /** "just now" (under 45 s), "3m ago", "2h ago", "yesterday", "4d ago": a chat's. */
        val CHAT = COMPACT.copy(justNow = 45, yesterday = true)
        /** As [CHAT], minutes to the nearest, and the date from a week: the planning tabs'. */
        val PLANNING = CHAT.copy(roundMin = true, datesFrom = 7)
        /** "just now", "12 min ago", "5 h ago", "yesterday", "4 days ago": the factories' (the web's ago()). */
        val DAYS = DsAgo(day = DsAgoUnit.Long, yesterday = true)
        /** As [DAYS], the date from a week: files' times. */
        val DAYS_THEN_DATE = DAYS.copy(datesFrom = 7)
        /** "just now", "1 minute ago", "3 hours ago", "2 days ago": usage samples (the web's agoText). */
        val LONG = DsAgo(min = DsAgoUnit.Long, hour = DsAgoUnit.Long, day = DsAgoUnit.Long)
        /** As [LONG], the commit's own date from a week: git's. */
        val LONG_THEN_DATE = LONG.copy(datesFrom = 7)
        /** "just now", "5 min ago", "30 h ago", "12 days ago", "3 months ago", "2 years ago": Docker's (the desktop's). */
        val DOCKER = DsAgo(hoursUntil = 48, day = DsAgoUnit.Long, monthsFrom = 60)
    }
}
