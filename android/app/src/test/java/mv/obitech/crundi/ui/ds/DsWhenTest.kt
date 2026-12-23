package mv.obitech.crundi.ui.ds

import java.io.File
import java.time.LocalDate
import java.time.YearMonth
import java.util.Locale
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The picker's rules, and the page frame's sizes, held to the files the web is held to (scripts/fixtures). */
class DsWhenTest {
    private fun text(name: String) = javaClass.classLoader!!.getResource(name)!!.readText().replace("\r\n", "\n")
    private val cases = Json.parseToJsonElement(text("when.json")).jsonObject
    private fun each(name: String, check: (JsonObject) -> Unit) { val all = cases[name]!!.jsonArray; assertTrue(all.isNotEmpty()); all.forEach { check(it.jsonObject) } }
    private fun JsonObject.s(k: String) = this[k]!!.jsonPrimitive.content
    private fun kind(c: JsonObject) = DsWhenKind.entries.first { it.name.lowercase() == c.s("kind") }

    @Test fun theCopiesAreTheWebs() {
        for (name in listOf("when.json", "page-components.json")) {
            val web = File("../../scripts/fixtures/$name")
            if (web.exists()) assertEquals(name, web.readText().replace("\r\n", "\n"), text(name))
        }
    }

    @Test fun words() = each("text") { c -> assertEquals(c.s("day"), DsWhen.day(kind(c), c.s("value"))); assertEquals(c.s("time"), DsWhen.time(kind(c), c.s("value"))) }
    @Test fun values() = each("value") { c -> assertEquals(c.toString(), c.s("out"), DsWhen.value(kind(c), c.s("in"))) }
    @Test fun typed() = each("typed") { c -> assertEquals(c.toString(), c.s("out"), DsWhen.typed(c.s("in"))) }
    @Test fun clamps() = each("clamp") { c -> assertEquals(c.toString(), c.s("out"), DsWhen.clamp(kind(c), c.s("value"), c.s("min"), c.s("max"))) }
    @Test fun grids() = each("grid") { c ->
        val days = DsWhen.grid(YearMonth.of(c.s("year").toInt(), c.s("month").toInt()), c.s("first").toInt())
        assertEquals(42, days.size)
        assertEquals(c.s("from"), days.first().toString())
        assertEquals(c.s("to"), days.last().toString())
    }
    @Test fun theWeekStartsAsTheLocaleSays() {
        assertEquals(1, DsWhen.firstDay(Locale.UK)); assertEquals(0, DsWhen.firstDay(Locale.US))
        assertEquals(cases["whenNothingIsSet"]!!.jsonObject.s("time"), DsWhen.DEFAULT_TIME)
    }

    private val today = LocalDate.of(2026, 12, 15)
    private fun open(kind: DsWhenKind, value: String = "", min: String = "", max: String = "") = DsWhenState(kind, value, min, max, today, 1)

    @Test fun nothingChosenChangesNothing() {
        assertEquals("", open(DsWhenKind.DateTime).apply { turn(1); settle() }.result)
        assertEquals("2026-12-24", open(DsWhenKind.Date, "2026-12-24").apply { turn(1); go(today) }.result)
    }
    @Test fun doneWithNothingSetTakesTodayAtNine() {
        assertEquals("2026-12-15T09:00", open(DsWhenKind.DateTime).apply { assertTrue(done()) }.result)
        assertEquals("", open(DsWhenKind.Time).apply { assertTrue(done()) }.result)
    }
    @Test fun aDayGetsATimeAndATimeADay() {
        assertEquals("2026-12-20T09:00", open(DsWhenKind.DateTime).apply { pick(LocalDate.of(2026, 12, 20)) }.result)
        assertEquals("2026-12-15T14:00", open(DsWhenKind.DateTime).apply { pickHour(14) }.result)
        assertEquals("09:35", open(DsWhenKind.Time).apply { pickMinute(35) }.result)
    }
    @Test fun aTypedTimeIsTakenAtThreeCharactersAndAShortOneWhenItCloses() {
        val st = open(DsWhenKind.Time, "09:00")
        st.type("1"); assertEquals("09:00", st.result)
        st.type("17"); assertEquals("09:00", st.result)
        st.type("1745"); assertEquals("17:45", st.result)
        st.type("8"); assertTrue(st.settle()); assertEquals("08:00", st.result); assertEquals("08:00", st.typed)
    }
    @Test fun aTimeThatIsNotOneKeepsThePickerOpen() {
        val st = open(DsWhenKind.Time, "09:00").apply { type("12:60") }
        assertFalse(st.done()); assertTrue(st.wrong); assertEquals("09:00", st.result)
        st.type("12:5"); assertFalse(st.wrong)
    }
    @Test fun outOfReachIsNotChosen() {
        val st = open(DsWhenKind.DateTime, "", min = "2026-12-15T10:30", max = "2026-12-20")
        st.pick(LocalDate.of(2026, 12, 14)); assertEquals("", st.result)
        st.pick(LocalDate.of(2026, 12, 15)); assertEquals("2026-12-15T10:30", st.result)
        assertTrue(st.hourOff(9)); assertFalse(st.hourOff(10)); assertTrue(st.minuteOff(25)); assertFalse(st.minuteOff(30))
        assertFalse(st.canTurn(-1)); assertFalse(st.canTurn(1))
        st.go(LocalDate.of(2027, 1, 5)); assertEquals(LocalDate.of(2026, 12, 20), st.cursor)
    }
    @Test fun clearTakesItAway() { assertEquals("", open(DsWhenKind.Date, "2026-12-24").apply { clear() }.result) }

    // ─── The page frame's sizes (page-components.json) ───

    private val sizes = Json.parseToJsonElement(text("page-components.json")).jsonObject
    private fun n(part: String, key: String) = (sizes[part]!!.jsonObject[key] as JsonElement).jsonPrimitive.content.toFloat()

    @Test fun theSizesAreTheWebs() {
        val d = DsPageDimens; val w = DsWhenDimens
        val dp = listOf(
            Triple("page", "maxW", DsPageWidth.Column.max), Triple("page", "formW", DsPageWidth.Form.max), Triple("page", "pad", d.Pad), Triple("page", "padPhone", d.PadPhone),
            Triple("page", "sectionGap", d.SectionGap), Triple("page", "footPadY", d.FootPadV), Triple("page", "footButtonPhone", d.FootButtonPhone),
            Triple("columns", "from", d.TwoFrom), Triple("columns", "list", d.ListW), Triple("columns", "nav", d.ListWSettings), Triple("columns", "listPad", d.ListPad),
            Triple("set", "minH", d.SetMin), Triple("set", "minHPhone", d.SetMinPhone), Triple("set", "padY", d.SetPadV), Triple("set", "stackPad", d.SetPadVStack), Triple("set", "gapX", d.SetGap),
            Triple("set", "gapStack", d.SetStackGap), Triple("set", "lineGap", d.SetLineGap), Triple("set", "chev", d.SetChevron), Triple("set", "controlW", d.SetControlW), Triple("set", "controlWPhone", d.SetControlWPhone),
            Triple("set", "dateWPhone", w.DateWPhone), Triple("set", "timeWPhone", w.TimeFieldWPhone), Triple("set", "datetimeW", w.DateTimeW),
            Triple("search", "w", d.SearchW), Triple("search", "icon", d.SearchIcon), Triple("search", "iconUnder", d.SearchIconUnder), Triple("search", "rowH", d.SearchRowH), Triple("search", "rowPadX", d.SearchRowPadH), Triple("search", "rowFieldH", d.SearchRowField),
            Triple("output", "padY", d.OutPadV), Triple("output", "padX", d.OutPadH), Triple("output", "maxH", d.OutMaxH), Triple("output", "copyInset", d.OutCopyInset), Triple("output", "endSlack", d.OutEndSlack),
            Triple("keyValue", "minH", d.KvMin), Triple("keyValue", "padY", d.KvPadV + d.KvTextPadV), Triple("keyValue", "keyW", d.KvKeyW), Triple("keyValue", "keyWPhone", d.KvKeyWPhone),
            Triple("when", "cellTouch", w.Cell), Triple("when", "weekdayH", w.WeekdayH), Triple("when", "rowTouch", w.Row), Triple("when", "colsHPhone", w.ColsHPhone), Triple("when", "colsHPhoneBoth", w.ColsHPhoneBoth),
            Triple("when", "timeW", w.TimeW), Triple("when", "timeWPhone", w.TimeWPhone), Triple("when", "timeField", w.TimeField), Triple("when", "timeFieldPhone", w.TimeFieldPhone), Triple("when", "gap", w.Gap), Triple("when", "pad", w.Pad),
        )
        for ((part, key, mine) in dp) assertEquals("$part.$key", n(part, key), mine.value, 0f)
        assertEquals(n("set", "label"), d.SetText.value, 0f); assertEquals(n("set", "labelPhone"), d.SetTextPhone.value, 0f)
        assertEquals(n("when", "dayText"), w.DayText.fontSize.value, 0f); assertEquals(n("when", "weekday"), w.WeekdayText.fontSize.value, 0f)
    }
}
