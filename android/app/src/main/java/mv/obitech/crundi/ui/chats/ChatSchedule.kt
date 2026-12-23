package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale
import mv.obitech.crundi.api.model.ChatScheduleItem
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.operations.Fmt
import mv.obitech.crundi.ui.planning.dashedBorder
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * Send later and the scheduled messages (build spec 3, 3.5; src/chat-schedule.js):
 * the split Send's menu of times, this chat's waiting messages as dashed rows
 * above the box, and the project's list (from the "…" menu and sheet).
 */

/**
 * The project's scheduled messages, as the chat screen loads them (every
 * minute while the chat shows, and when a turn ends): [open] while the
 * Scheduled messages list shows. [limitWarmup]: the limit warmer is on, which
 * "When the usage limit resets" needs.
 */
data class ScheduleUi(
    val open: Boolean = false,
    val items: List<ChatScheduleItem> = emptyList(),
    val loaded: Boolean = false,
    val loadFailed: Boolean = false,
    val limitWarmup: Boolean = true,
)

/** What the Scheduled messages list can be asked to do. */
interface ScheduleActions {
    /** Open the project's Scheduled messages list. */
    fun schedule() {}
    fun scheduleClose() {}
    fun scheduleCancel(item: ChatScheduleItem) {}
}

/** A scheduled message with the chat it was written in ([chatId] "" for one written for the whole project, or from an older server). */
data class Scheduled(val item: ChatScheduleItem, val chatId: String = item.chat?.id.orEmpty(), val chatTitle: String = item.chat?.title.orEmpty())

/** Send later's choices (D8), in the menu's order. */
enum class SendLaterChoice { InAnHour, Tonight, TomorrowMorning, Pick, TurnEnd, LimitReset }

/** Send later's times and what makes a choice unavailable (3.5), from [now] in [zone]. */
object SendLater {
    /** How far ahead the picker starts. */
    const val SOON = 30 * 60_000L

    /** What the picker starts at: [SOON] ahead, up to the next five minutes, as "2026-12-24T09:05". */
    fun soon(now: Long, zone: ZoneId = ZoneId.systemDefault()): String {
        val t = ZonedDateTime.ofInstant(Instant.ofEpochMilli(now + SOON), zone).truncatedTo(ChronoUnit.MINUTES)
        return t.plusMinutes(((5 - t.minute % 5) % 5).toLong()).toLocalDateTime().format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm"))
    }

    /** The moment picked, or null when it has passed (the minute it is now still counts). */
    fun picked(value: String, now: Long, zone: ZoneId = ZoneId.systemDefault()): Long? =
        LocalDateTime.parse(value).atZone(zone).toInstant().toEpochMilli().takeIf { it >= now - 60_000 }

    private val HM = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT)

    /** When a timed choice sends, epoch ms; null for the others. */
    fun at(choice: SendLaterChoice, now: Long, zone: ZoneId = ZoneId.systemDefault()): Long? {
        val t = ZonedDateTime.ofInstant(Instant.ofEpochMilli(now), zone)
        return when (choice) {
            SendLaterChoice.InAnHour -> (now + 3_600_000L) / 60_000L * 60_000L
            SendLaterChoice.Tonight -> t.toLocalDate().atTime(22, 0).atZone(zone).toInstant().toEpochMilli()
            SendLaterChoice.TomorrowMorning -> t.toLocalDate().plusDays(1).atTime(9, 0).atZone(zone).toInstant().toEpochMilli()
            else -> null
        }
    }

    /** The time at the item's end, in mono: "16:42", "22:00", "09:00"; none for the rest. */
    fun time(choice: SendLaterChoice, now: Long, zone: ZoneId = ZoneId.systemDefault()): String? =
        at(choice, now, zone)?.let { HM.format(Instant.ofEpochMilli(it).atZone(zone)) }

    /** Why [choice] cannot be chosen now, or null. */
    fun unavailable(choice: SendLaterChoice, text: String, limitWarmup: Boolean, now: Long, zone: ZoneId = ZoneId.systemDefault()): String? = when {
        text.isBlank() -> "Write a message first"
        choice == SendLaterChoice.Tonight && ZonedDateTime.ofInstant(Instant.ofEpochMilli(now), zone).toLocalTime() >= LocalTime.of(22, 0) -> "Already past 22:00"
        choice == SendLaterChoice.LimitReset && !limitWarmup -> "Needs the limit warmer, which is off. Turn it on in Settings"
        else -> null
    }

    fun title(choice: SendLaterChoice): String = when (choice) {
        SendLaterChoice.InAnHour -> "In 1 hour"
        SendLaterChoice.Tonight -> "Tonight"
        SendLaterChoice.TomorrowMorning -> "Tomorrow morning"
        SendLaterChoice.Pick -> "Pick a date and time…"
        SendLaterChoice.TurnEnd -> "When this turn ends"
        SendLaterChoice.LimitReset -> "When the usage limit resets"
    }

    /** When a scheduled message goes, for its row: "16:42" today, "Tomorrow 09:00", "14 Dec, 09:00" (the web's dateText), or the trigger in words. */
    fun whenWords(it: ChatScheduleItem, now: Long, zone: ZoneId = ZoneId.systemDefault()): String = when (it.trigger.type) {
        "turn-end" -> "when this turn ends"
        "limit-reset" -> "when the limit resets"
        else -> {
            val ms = it.nextFireAt ?: it.trigger.at?.let { a -> runCatching { Instant.parse(a).toEpochMilli() }.getOrNull() }
            if (ms == null) "at a time" else {
                val t = Instant.ofEpochMilli(ms).atZone(zone)
                val today = LocalDate.ofInstant(Instant.ofEpochMilli(now), zone)
                when (t.toLocalDate()) {
                    today -> HM.format(t)
                    today.plusDays(1) -> "Tomorrow " + HM.format(t)
                    else -> Fmt.date(ms, now, zone)
                }
            }
        }
    }
}

/** At most this many of the chat's scheduled messages show as rows; the rest are "and 2 more". */
const val SCHEDULED_ROWS = 3

/**
 * This chat's waiting messages above the box (D9): each a dashed row, 32
 * high, radius 8: a clock, when it goes in mono, the message in --t2 on one
 * line, Edit and Cancel. At most three, then "and 2 more", which opens the
 * project's list ([onMore]).
 */
@Composable
fun ScheduledRows(items: List<Scheduled>, onEdit: (Scheduled) -> Unit, onCancel: (Scheduled) -> Unit, onMore: () -> Unit, now: Long = System.currentTimeMillis()) {
    if (items.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        for (s in items.take(SCHEDULED_ROWS)) Row(
            Modifier.fillMaxWidth().heightIn(min = DsDimens.HPill + DsDimens.S2).dashedBorder(DsColors.Line2, DsDimens.RCtl, DsDimens.Hairline).padding(start = DsDimens.S2, end = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsIcon("clock", size = DsDimens.IconRow, tint = DsColors.T3)
            // A time in mono; "when this turn ends" is words.
            Text(SendLater.whenWords(s.item, now), style = (if (s.item.trigger.type == "time") DsType.Meta.merge(DsType.Figures) else DsType.Meta).copy(color = DsColors.T1), maxLines = 1, softWrap = false)
            Text(s.item.text, style = DsType.Desc, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            DsIconButton("pencil", "Edit", { onEdit(s) }, row = true)
            DsIconButton("x", "Cancel this message", { onCancel(s) }, row = true)
        }
        val more = items.size - SCHEDULED_ROWS
        if (more > 0) Text(
            "and $more more", style = DsType.Meta.copy(color = DsColors.T2),
            modifier = Modifier.clickable(role = Role.Button, onClickLabel = "Show the scheduled messages", onClick = onMore).padding(horizontal = DsDimens.S2, vertical = DsDimens.S1),
        )
    }
}

/**
 * Scheduled messages (3.5, the project's list): a popover by the control
 * that opened it, on a phone a sheet: "For this project", each message with
 * when it goes (in mono, "next" on the first), its words and the chat it was
 * written in, and Cancel. [all]: the list with each message's chat, when
 * loaded; else the chat screen's own list, without chats.
 */
@Composable
fun SchedulePanel(s: ScheduleUi, a: ScheduleActions, modifier: Modifier = Modifier, all: List<Scheduled>? = null, now: Long = System.currentTimeMillis()) {
    DsTheme {
        DsPopover(expanded = true, onDismiss = a::scheduleClose, title = "Scheduled messages", description = "For this project") {
            val rows = all ?: s.items.map { Scheduled(it) }
            when {
                s.loadFailed && all == null -> Text("Could not load the scheduled messages.", style = DsType.Desc, modifier = Modifier.padding(DsDimens.S2))
                !s.loaded && all == null -> Text("Loading…", style = DsType.Desc, modifier = Modifier.padding(DsDimens.S2))
                rows.isEmpty() -> Text("Nothing scheduled for this project.", style = DsType.Desc, modifier = Modifier.padding(DsDimens.S2))
                else -> rows.forEachIndexed { i, r -> ScheduledListRow(r, next = i == 0, now = now) { a.scheduleCancel(r.item) } }
            }
        }
    }
}

/** One row of the project's list: when (mono; "next" first), the message, its chat, Cancel. */
@Composable
private fun ScheduledListRow(r: Scheduled, next: Boolean, now: Long, onCancel: () -> Unit) {
    val time = SendLater.whenWords(r.item, now)
    Row(
        Modifier.fillMaxWidth().heightIn(min = DsDimens.Row2H).padding(start = DsDimens.S2).semantics(mergeDescendants = true) {
            contentDescription = (if (next) "Next, " else "") + time + ": " + r.item.text + if (r.chatTitle.isNotEmpty()) ", in ${r.chatTitle}" else ""
        },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Column(Modifier.weight(1f).padding(vertical = DsDimens.S1)) {
            Text(r.item.text, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(buildAnnotatedString {
                if (next) { withStyle(SpanStyle(color = DsColors.T1)) { append("next") }; append(" · ") }
                if (r.item.trigger.type == "time") withStyle(DsType.Figures.toSpanStyle()) { append(time) } else append(time)
                if (r.chatTitle.isNotEmpty()) { append(" · "); append(r.chatTitle) }
            }, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (r.item.status == "failed" && r.item.error.isNotEmpty()) Text(r.item.error, style = DsType.Meta.copy(color = DsColors.Bad), maxLines = 2)
        }
        DsIconButton("x", "Cancel this message", onCancel, row = true)
    }
}
