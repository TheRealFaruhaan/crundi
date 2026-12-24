package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.WeekFields
import java.util.Locale
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The one date and time picker (docs/build/redesign-7c.md, 1.4; the web's CrundiDS.when), never the system's: a field
 * that opens a calendar, a time, or both. What is right for both clients is in scripts/fixtures/when.json, and the
 * sizes in page-components.json (DsWhenTest). Nothing ticks: "today" is read when the picker opens.
 */

/** What a picker gives: a day "2026-12-24", a time "09:00", or both "2026-12-24T09:00"; local, and "" when not set. */
enum class DsWhenKind(val hasDay: Boolean, val hasTime: Boolean) { Date(true, false), Time(false, true), DateTime(true, true) }

/** The picker's sizes. A cell and a row are the web's on touch: 44. */
object DsWhenDimens {
    val Cell = DsDimens.Touch
    val CellShape = DsDimens.ShapeCtl
    val GridW = Cell * 7
    val DayText = DsType.Desc.merge(DsType.Figures).copy(fontSize = 12.5.sp, color = DsColors.T1)
    val WeekdayH = 24.dp
    val WeekdayText = DsType.Meta.copy(fontSize = 12.sp)
    val Row = DsDimens.Touch
    /** The columns of hours and minutes: seven rows in a popover; on the phone five, or three under a calendar. */
    val ColsH = 308.dp
    val ColsHPhone = 220.dp
    val ColsHPhoneBoth = 132.dp
    val TimeW = 112.dp
    val TimeWPhone = 308.dp
    val TimeField = DsDimens.HSm
    val TimeFieldPhone = DsDimens.HField
    val Gap = DsDimens.S3
    val Pad = DsDimens.S2
    const val OffAlpha = .4f

    // A field of each kind at a setting row's end (the phone's a little wider than a select's).
    val DateWPhone = 184.dp
    val TimeFieldWPhone = 112.dp
    val DateTimeW = 240.dp
}

/** How wide a DsWhenField is at the end of a setting row (DsSettingRow's controlW). */
@Composable
fun dsWhenWidth(kind: DsWhenKind, phone: Boolean = dsPhone()): Dp = when {
    kind == DsWhenKind.DateTime -> DsWhenDimens.DateTimeW
    !phone -> DsPageDimens.SetControlW
    kind == DsWhenKind.Date -> DsWhenDimens.DateWPhone
    else -> DsWhenDimens.TimeFieldWPhone
}

/** The picker's pure parts (the web's CrundiDS.whenParts), held to scripts/fixtures/when.json. */
object DsWhen {
    /** The time a day chosen without one gets. */
    const val DEFAULT_TIME = "09:00"

    private val SHAPE = Regex("""^(\d{4}-\d\d-\d\d)?(?:[T ](?=\d))?(?:(\d\d:\d\d)(?::\d\d(?:\.\d+)?)?)?$""")
    private val DAY = DateTimeFormatter.ofPattern("EEE d MMM yyyy", Locale.ENGLISH)

    /** [v] as a value of the [kind], or "" when it is not one (31 February, 24:00, a day without its time). */
    fun value(kind: DsWhenKind, v: String?): String {
        val m = SHAPE.find(v.orEmpty().trim()) ?: return ""
        val d = m.groupValues[1].takeIf { it.isNotEmpty() && date(it) != null }.orEmpty()
        val t = m.groupValues[2].takeIf { it.isNotEmpty() && it.take(2).toInt() < 24 && it.drop(3).toInt() < 60 }.orEmpty()
        return when (kind) { DsWhenKind.Date -> d; DsWhenKind.Time -> t; DsWhenKind.DateTime -> if (d.isNotEmpty() && t.isNotEmpty()) "${d}T$t" else "" }
    }

    internal fun date(d: String): LocalDate? = runCatching { LocalDate.parse(d) }.getOrNull()

    /** The day of a value in words, "Thu 24 Dec 2026"; "" for a time. */
    fun day(kind: DsWhenKind, v: String): String = if (!kind.hasDay) "" else date(value(kind, v).take(10))?.let(DAY::format).orEmpty()

    /** The time of a value, "09:00"; "" for a day. */
    fun time(kind: DsWhenKind, v: String): String = if (!kind.hasTime) "" else value(kind, v).takeLast(5)

    /** The 42 days shown for a month: from the first day of the week ([first], 0 is Sunday) its first day is in. */
    fun grid(month: YearMonth, first: Int): List<LocalDate> {
        val one = month.atDay(1)
        val lead = (one.dayOfWeek.value % 7 - first + 7) % 7
        return List(42) { one.plusDays((it - lead).toLong()) }
    }

    private val PARTED = Regex("""^(\d{1,2})[:. hH](\d{1,2})$""")
    private val HOUR = Regex("""^(\d{1,2})$""")
    private val RUN = Regex("""^(\d{1,2})(\d\d)$""")

    /** A typed time: "9", "09:07", "9.07", "907", "1745"; "" when it is not one. */
    fun typed(text: String): String {
        val t = text.trim()
        val m = PARTED.find(t) ?: HOUR.find(t) ?: RUN.find(t) ?: return ""
        val h = m.groupValues[1].toInt()
        val min = m.groupValues.getOrNull(2)?.toIntOrNull() ?: 0
        return if (h > 23 || min > 59) "" else hm(h, min)
    }

    internal fun hm(h: Int, m: Int) = two(h) + ":" + two(m)
    internal fun two(n: Int) = n.toString().padStart(2, '0')

    /** The week's first day as the device's locale says; 0 is Sunday. */
    fun firstDay(locale: Locale = Locale.getDefault()): Int = WeekFields.of(locale).firstDayOfWeek.value % 7

    /** [v] within [min] and [max]; a day's limit on a value with a time is that whole day. */
    fun clamp(kind: DsWhenKind, v: String, min: String, max: String): String {
        if (v.isEmpty()) return v
        val lo = if (kind == DsWhenKind.DateTime && min.length == 10) min + "T00:00" else min
        val hi = if (kind == DsWhenKind.DateTime && max.length == 10) max + "T23:59" else max
        return if (lo.isNotEmpty() && v < lo) lo else if (hi.isNotEmpty() && v > hi) hi else v
    }

    /** A limit for a [kind]: a value of it, or for a datetime a day alone. */
    fun limit(kind: DsWhenKind, v: String?): String = if (kind == DsWhenKind.DateTime) value(kind, v).ifEmpty { value(DsWhenKind.Date, v) } else value(kind, v)
}

/**
 * An open picker: what is chosen so far. [draft] is "" until something is chosen; [result] is what the field takes when
 * the picker closes, however it closes.
 */
@Stable
class DsWhenState(val kind: DsWhenKind, val value: String, private val min: String = "", private val max: String = "", val today: LocalDate, val first: Int = DsWhen.firstDay()) {
    var day by mutableStateOf(if (kind.hasDay) DsWhen.date(value.take(10)) else null)
        private set
    var time by mutableStateOf(if (kind.hasTime) value.takeLast(5) else "")
        private set
    /** Where the arrows stand in the calendar, and the month it shows. */
    var cursor by mutableStateOf(within(day ?: today))
        private set
    var month by mutableStateOf(YearMonth.from(cursor))
        private set
    var draft by mutableStateOf("")
        private set
    var cleared by mutableStateOf(false)
        private set
    /** What stands in the time's field, and whether it is not a time. */
    var typed by mutableStateOf(time)
        private set
    var wrong by mutableStateOf(false)
        private set
    /** Counts the times the columns should move to what is chosen: a typed time does it. */
    var reveals by mutableIntStateOf(0)
        private set

    val hour: Int get() = if (time.isEmpty()) -1 else time.take(2).toInt()
    val minute: Int get() = if (time.isEmpty()) -1 else time.drop(3).toInt()
    val result: String get() = if (cleared) "" else draft.ifEmpty { value }

    private fun within(d: LocalDate): LocalDate {
        val lo = DsWhen.date(min.take(10)); val hi = DsWhen.date(max.take(10))
        return if (lo != null && d < lo) lo else if (hi != null && d > hi) hi else d
    }
    fun dayOff(d: LocalDate): Boolean = within(d) != d
    fun canTurn(n: Int): Boolean = if (n < 0) min.isEmpty() || month.toString() > min.take(7) else max.isEmpty() || month.toString() < max.take(7)

    /** Is nothing from [from] to [to] to be had on the chosen day? */
    private fun timeOff(from: String, to: String): Boolean {
        if (kind == DsWhenKind.Time) return (min.isNotEmpty() && to < min) || (max.isNotEmpty() && from > max)
        val d = day ?: return false
        return (min.length > 10 && "${d}T$to" < min) || (max.length > 10 && "${d}T$from" > max)
    }
    fun hourOff(h: Int): Boolean = timeOff(DsWhen.hm(h, 0), DsWhen.hm(h, 59))
    fun minuteOff(m: Int): Boolean = DsWhen.hm(if (hour < 0) 9 else hour, m).let { timeOff(it, it) }

    private fun choose() {
        if (kind == DsWhenKind.DateTime) { if (day == null) day = within(today); if (time.isEmpty()) time = DsWhen.DEFAULT_TIME }
        val raw = when (kind) { DsWhenKind.Date -> day.toString(); DsWhenKind.Time -> time; DsWhenKind.DateTime -> "${day}T$time" }
        val v = DsWhen.clamp(kind, raw, min, max)
        draft = v
        if (kind.hasDay) day = DsWhen.date(v.take(10))
        if (kind.hasTime) time = v.takeLast(5)
    }

    fun pick(d: LocalDate) {
        if (dayOff(d)) return
        day = d; cursor = d; month = YearMonth.from(d)
        val had = time
        choose()
        if (kind.hasTime) { typed = time; wrong = false; if (time != had) reveals++ }
    }
    fun turn(n: Int) { if (!canTurn(n)) return; month = month.plusMonths(n.toLong()); cursor = within(month.atDay(1)) }
    /** The arrows' move: to [d], or the nearest day in reach. */
    fun go(d: LocalDate) { cursor = within(d); month = YearMonth.from(cursor) }
    fun pickHour(h: Int) { time = DsWhen.two(h) + ":" + time.drop(3).ifEmpty { "00" }; choose(); typed = time; wrong = false }
    fun pickMinute(m: Int) { time = time.take(2).ifEmpty { "09" } + ":" + DsWhen.two(m); choose(); typed = time; wrong = false }

    /** The time's field as one types: taken once it is a time of three characters ("1" may still become "17:45"). */
    fun type(text: String) {
        typed = text.take(5); wrong = false
        val v = DsWhen.typed(typed)
        if (v.isEmpty() || (typed.trim().length < 3 && ':' !in typed)) return
        time = v; choose(); reveals++
    }

    /** Takes what stands in the time's field; false when it is not a time. */
    fun settle(): Boolean {
        if (!kind.hasTime || cleared) return true
        val raw = typed.trim(); val v = DsWhen.typed(raw)
        if (raw.isNotEmpty() && v.isEmpty()) { wrong = true; return false }
        if (v.isNotEmpty() && v != time) { time = v; choose(); reveals++ }
        typed = time
        return true
    }

    /** Done: with nothing chosen and nothing set, a datetime takes the day and the time that stand there. */
    fun done(): Boolean {
        if (!settle()) return false
        if (kind == DsWhenKind.DateTime && draft.isEmpty() && value.isEmpty()) choose()
        return true
    }
    fun clear() { cleared = true; draft = "" }
}

/**
 * A field for a day, a time or both ([kind]): the select's, 32 high (40 on the phone, 28 with [small]), with a 14
 * calendar or clock, the value ("Thu 24 Dec 2026, 09:00", the time in mono) and a chevron; "Not set" in --t3. It opens
 * the picker in a popover, on the phone in a sheet with the field's [label]. [onChange] hears once, when the picker
 * closes, and only when something else was chosen. [min] and [max] are values of the same kind (a day for a datetime
 * too); [optional] adds Clear.
 */
@Composable
fun DsWhenField(
    value: String, onChange: (String) -> Unit, kind: DsWhenKind, label: String, modifier: Modifier = Modifier,
    min: String = "", max: String = "", optional: Boolean = false, small: Boolean = false, enabled: Boolean = true,
) {
    val v = DsWhen.value(kind, value)
    var open by remember { mutableStateOf<DsWhenState?>(null) }
    val words = whenWords(kind, v)
    Box(modifier) {
        DsSelectField(
            words.text, {
                val today = Instant.ofEpochMilli(System.currentTimeMillis()).atZone(ZoneId.systemDefault()).toLocalDate()
                open = DsWhenState(kind, v, DsWhen.limit(kind, min), DsWhen.limit(kind, max), today)
            },
            Modifier.fillMaxWidth().then(if (small) Modifier else Modifier.heightIn(min = dsFieldHeight())),
            small = small, placeholder = "Not set", open = open != null, enabled = enabled, label = label,
            icon = if (kind == DsWhenKind.Time) "clock" else "calendar", iconSize = DsDimens.FieldIcon, rich = words.takeIf { it.isNotEmpty() },
        )
        open?.let { st ->
            val shut = {
                // Taken once, however it closes: Done, a day, a touch outside, Back.
                if (open === st) { open = null; st.settle(); if (st.result != v) onChange(st.result) }
            }
            if (dsPhone()) DsBottomSheet(onDismiss = shut, title = label) { DsWhenBody(st, shut, optional, phone = true) }
            else DsFloatingLayer(shut, alignEnd = false) { m -> DsWhenPanel(st, shut, label, m, optional) }
        }
    }
}

private fun whenWords(kind: DsWhenKind, v: String): AnnotatedString = dsWhenWords(DsWhen.day(kind, v), DsWhen.time(kind, v))

/** A day and a time as every field shows them: "Thu 24 Dec 2026, 09:00", the time in mono; either may be "". */
internal fun dsWhenWords(d: String, t: String): AnnotatedString = buildAnnotatedString {
    append(d)
    if (d.isNotEmpty() && t.isNotEmpty()) append(", ")
    if (t.isNotEmpty()) withStyle(SpanStyle(fontFamily = DsType.Mono, fontFeatureSettings = DsType.Tabular)) { append(t) }
}

/** The popover's panel (also what pictures draw): the menu's surface, as wide as the picker, 8 round it. */
@Composable
internal fun DsWhenPanel(st: DsWhenState, onDone: () -> Unit, label: String, modifier: Modifier = Modifier, optional: Boolean = false) {
    Column(
        modifier.dsFloatShadow(DsDimens.RPop).background(DsColors.Bg2, DsDimens.ShapePop).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapePop)
            .padding(DsDimens.Hairline).verticalScroll(rememberScrollState()).padding(DsWhenDimens.Pad).semantics { paneTitle = label },
    ) { DsWhenBody(st, onDone, optional, phone = false) }
}

/** What is in the popover or the sheet: the calendar, the time, or both (side by side, on the phone under each other), then Clear and Done. */
@Composable
internal fun DsWhenBody(st: DsWhenState, onDone: () -> Unit, optional: Boolean, phone: Boolean) {
    val clear = optional && st.value.isNotEmpty()
    val done = { if (st.done()) onDone() }
    Column(if (phone) Modifier.fillMaxWidth() else Modifier) {
        if (phone) Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsWhenDimens.Gap)) {
            if (st.kind.hasDay) Calendar(st, onDone, Modifier.widthIn(max = DsWhenDimens.GridW).fillMaxWidth())
            if (st.kind.hasTime) TimeColumns(st, done, phone, Modifier.widthIn(max = DsWhenDimens.TimeWPhone).fillMaxWidth())
        } else Row(horizontalArrangement = Arrangement.spacedBy(DsWhenDimens.Gap)) {
            if (st.kind.hasDay) Calendar(st, onDone, Modifier.width(DsWhenDimens.GridW))
            if (st.kind.hasTime) TimeColumns(st, done, phone, Modifier.width(DsWhenDimens.TimeW))
        }
        if (clear || st.kind.hasTime) {
            val wide = (if (st.kind.hasDay) DsWhenDimens.GridW else 0.dp) + (if (st.kind.hasTime) DsWhenDimens.TimeW else 0.dp) + (if (st.kind == DsWhenKind.DateTime) DsWhenDimens.Gap else 0.dp)
            val tall = if (phone) Modifier.heightIn(min = DsDimens.HField) else Modifier
            Row(
                (if (phone) Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2) else Modifier.width(wide)).padding(top = DsDimens.S2),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                if (clear) DsButton("Clear", { st.clear(); onDone() }, tall, variant = DsButtonVariant.Ghost, small = true)
                Spacer(Modifier.weight(1f))
                if (st.kind.hasTime) DsButton("Done", done, tall, variant = DsButtonVariant.Primary, small = true)
            }
        }
    }
}

private val MONTH = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH)
private val SPOKEN_DAY = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy", Locale.ENGLISH)

/**
 * A month: its name between two chevrons, the weekday letters, 7 by 6 days. The grid is one stop for a keyboard: the
 * arrows go a day or a week, Page Up and Down a month, Home and End the week's ends, Enter chooses. A day chosen closes
 * a date's picker.
 */
@Composable
private fun Calendar(st: DsWhenState, onDone: () -> Unit, modifier: Modifier) {
    val days = remember(st.month, st.first) { DsWhen.grid(st.month, st.first) }
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    val grid = remember { FocusRequester() }
    val input = LocalInputModeManager.current
    // Opened with a keyboard, the keys start on the day and not on the month's chevron.
    LaunchedEffect(Unit) { if (input.inputMode != InputMode.Touch) runCatching { grid.requestFocus() } }
    val pick = { d: LocalDate -> if (!st.dayOff(d)) { st.pick(d); if (st.kind == DsWhenKind.Date) onDone() } }
    Column(modifier) {
        Row(Modifier.fillMaxWidth().height(DsWhenDimens.Cell).padding(horizontal = DsDimens.S2), verticalAlignment = Alignment.CenterVertically) {
            DsIconButton("chevron-left", "Earlier month", { st.turn(-1) }, enabled = st.canTurn(-1))
            Text(MONTH.format(st.month), style = DsType.Label, textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite })
            DsIconButton("chevron-right", "Later month", { st.turn(1) }, enabled = st.canTurn(1))
        }
        Row(Modifier.fillMaxWidth().padding(top = DsDimens.S1).height(DsWhenDimens.WeekdayH).clearAndSetSemantics { }, verticalAlignment = Alignment.CenterVertically) {
            for (i in 0 until 7) Text(DayOfWeek.of((st.first + i + 6) % 7 + 1).name.take(1), style = DsWhenDimens.WeekdayText, textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
        }
        Column(
            Modifier.fillMaxWidth().focusRequester(grid).onKeyEvent { e ->
                if (e.type != KeyEventType.KeyDown) return@onKeyEvent false
                val at = st.cursor
                val inWeek = ((at.dayOfWeek.value % 7 - st.first + 7) % 7).toLong()
                val to = when (e.key) {
                    Key.DirectionLeft -> at.minusDays(1); Key.DirectionRight -> at.plusDays(1)
                    Key.DirectionUp -> at.minusDays(7); Key.DirectionDown -> at.plusDays(7)
                    Key.PageUp -> at.minusMonths(1); Key.PageDown -> at.plusMonths(1)
                    Key.MoveHome -> at.minusDays(inWeek); Key.MoveEnd -> at.plusDays(6 - inWeek)
                    Key.Enter, Key.NumPadEnter, Key.DirectionCenter, Key.Spacebar -> { pick(at); return@onKeyEvent true }
                    else -> return@onKeyEvent false
                }
                st.go(to)
                true
            }.focusable(interactionSource = src),
        ) {
            for (week in days.chunked(7)) Row(Modifier.fillMaxWidth()) {
                for (d in week) Day(d, st, focused && d == st.cursor, Modifier.weight(1f)) { pick(d) }
            }
        }
    }
}

@Composable
private fun Day(d: LocalDate, st: DsWhenState, ring: Boolean, modifier: Modifier, onPick: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val on = d == st.day
    val off = st.dayOff(d)
    Box(
        modifier.height(DsWhenDimens.Cell).alpha(if (off) DsWhenDimens.OffAlpha else 1f).dsFocusRing(ring, DsWhenDimens.CellShape, inside = true)
            .background(if (on) DsColors.T1 else if (pressed) DsColors.Pressed else Color.Transparent, DsWhenDimens.CellShape)
            .then(if (d == st.today && !on) Modifier.border(DsDimens.Hairline, DsColors.Line2, DsWhenDimens.CellShape) else Modifier)
            .focusProperties { canFocus = false }
            .clickable(interactionSource = src, indication = null, enabled = !off, role = Role.Button, onClick = onPick)
            .semantics { contentDescription = SPOKEN_DAY.format(d) + if (d == st.today) ", today" else ""; selected = on },
        contentAlignment = Alignment.Center,
    ) {
        Text(
            d.dayOfMonth.toString(), modifier = Modifier.clearAndSetSemantics { }, maxLines = 1,
            style = DsWhenDimens.DayText.copy(color = if (on) DsColors.Bg0 else if (YearMonth.from(d) != st.month) DsColors.T3 else DsColors.T1),
        )
    }
}

/** A field for any minute over the hours, 00 to 23, and the minutes by five; each column stands at its value when it opens and when a time is typed. */
@Composable
private fun TimeColumns(st: DsWhenState, onDone: () -> Unit, phone: Boolean, modifier: Modifier) {
    val colsH = if (!phone) DsWhenDimens.ColsH else if (st.kind.hasDay) DsWhenDimens.ColsHPhoneBoth else DsWhenDimens.ColsHPhone
    Column(modifier, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        DsSmallField(
            st.typed, st::type, Modifier.fillMaxWidth().semantics { contentDescription = "Time" }, placeholder = "HH:MM", mono = true, centred = true,
            error = if (st.wrong) "Not a time" else null, height = if (phone) DsWhenDimens.TimeFieldPhone else DsWhenDimens.TimeField,
            keyboard = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done), actions = KeyboardActions(onDone = { onDone() }),
            onFocus = { if (!it) st.settle() },
        )
        Row(Modifier.fillMaxWidth().height(colsH), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            Numbers("hours", 24, 1, st.hour, 9, st.reveals, colsH, st::hourOff, st::pickHour, Modifier.weight(1f))
            Numbers("minutes", 12, 5, st.minute, 0, st.reveals, colsH, st::minuteOff, st::pickMinute, Modifier.weight(1f))
        }
    }
}

@Composable
private fun Numbers(what: String, count: Int, step: Int, chosen: Int, rest: Int, reveals: Int, high: Dp, off: (Int) -> Boolean, onPick: (Int) -> Unit, modifier: Modifier) {
    // The row of the value, or the last one before it, in the column's middle.
    // Counted in the rows' own whole pixels, or a rounding a row would put it off its line.
    val at = with(LocalDensity.current) { val row = DsWhenDimens.Row.roundToPx(); (row * ((if (chosen < 0) rest else chosen) / step) - (high.roundToPx() - row) / 2).coerceAtLeast(0) }
    val scroll = remember { ScrollState(at) }
    LaunchedEffect(reveals) { if (reveals > 0) scroll.scrollTo(at) }
    Column(modifier.height(high).verticalScroll(scroll)) {
        for (i in 0 until count) {
            val n = i * step
            val src = remember { MutableInteractionSource() }
            val pressed by src.collectIsPressedAsState()
            val focused by src.collectIsFocusedAsState()
            val on = n == chosen
            val no = off(n)
            Box(
                Modifier.fillMaxWidth().height(DsWhenDimens.Row).alpha(if (no) DsWhenDimens.OffAlpha else 1f).dsFocusRing(focused, DsWhenDimens.CellShape, inside = true)
                    .background(if (on || pressed) DsColors.Selected else Color.Transparent, DsWhenDimens.CellShape)
                    .clickable(interactionSource = src, indication = null, enabled = !no, role = Role.Button) { onPick(n) }
                    .semantics { contentDescription = "$n $what"; selected = on },
                contentAlignment = Alignment.Center,
            ) { Text(DsWhen.two(n), style = DsWhenDimens.DayText.copy(color = if (on || pressed) DsColors.T1 else DsColors.T2), maxLines = 1, modifier = Modifier.clearAndSetSemantics { }) }
        }
    }
}
