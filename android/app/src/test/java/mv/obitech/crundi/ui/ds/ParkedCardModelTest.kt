package mv.obitech.crundi.ui.ds

import java.time.LocalDateTime
import java.time.ZoneId
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.longOrNull
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.Pane
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The parked card's words and choices (build spec 4, 1.2, with the owner's O2: long by size only) against the
 * fixture the web's CrundiDS.parkedModel reads too (scripts/fixtures/parked-card.json, copied to test
 * resources/). Each row is decoded as the state broadcast's rows are, so the new fields are read as the app reads them.
 */
class ParkedCardModelTest {
    private val fixture = CrundiJson.parseToJsonElement(
        javaClass.classLoader!!.getResource("parked-card.json")!!.readText().replace("\r\n", "\n"),
    ).jsonObject

    /** The fixture's local times ("2026-12-18 12:00", or with seconds) in the zone the test runs in, as epoch ms; 0 stays unknown. */
    private fun local(el: JsonElement?, zone: ZoneId): Long {
        val p = el?.takeIf { it !is JsonNull }?.jsonPrimitive ?: return 0
        p.longOrNull?.let { return it }
        val t = p.content.trim()
        val at = LocalDateTime.parse(t.replace(' ', 'T').let { if (it.length == 16) "$it:00" else it })
        return at.atZone(zone).toInstant().toEpochMilli()
    }

    @Test fun everyFixtureRow() {
        val zone = ZoneId.systemDefault()
        val now = local(fixture["now"], zone)
        val cases = fixture["cases"]!!.jsonArray
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            // The row as the state broadcast sends it: parkedAt in epoch ms.
            val raw = o["row"]!!.jsonObject
            val row = CrundiJson.decodeFromJsonElement(Pane.serializer(), JsonObject(raw + ("parkedAt" to JsonPrimitive(local(raw["parkedAt"], zone))) + ("id" to JsonPrimitive("p"))))
            val want = o["out"]!!.jsonObject
            val m = ParkedCardModel.of(row, now, zone)
            fun s(k: String) = want[k]!!.jsonPrimitive.content
            assertEquals("$name: kind", s("kind"), m.kind)
            assertEquals("$name: why", s("why"), m.why)
            assertEquals("$name: when", s("when"), m.whenWords)
            assertEquals("$name: what", s("what"), m.what)
            val g = want["gauge"]
            if (g == null || g is JsonNull) assertEquals("$name: gauge", null, m.gauge)
            else {
                val go = g.jsonObject
                assertEquals("$name: gauge", ParkedCardModel.Gauge(go["tokens"]!!.jsonPrimitive.long, go["window"]!!.jsonPrimitive.long, go["compactAt"]!!.jsonPrimitive.long, go["modelName"]!!.jsonPrimitive.content), m.gauge)
            }
            assertEquals("$name: long", s("long"), m.long)
            assertEquals("$name: lead", s("lead"), m.lead)
            assertEquals("$name: note", s("note"), m.note)
            assertEquals("$name: primary", s("primary"), m.primary)
            assertEquals("$name: actions", want["actions"]!!.jsonArray.map { it.jsonPrimitive.content }, m.actions)
            assertEquals("$name: peek", want["peek"]!!.jsonPrimitive.boolean, m.peek)
            assertEquals("$name: strip", s("strip"), m.strip)
        }
    }

    @Test fun longIsPastAHundredThousandWhenTheRowDoesNotSay() {
        fun pane(tokens: Long) = Pane("p", kind = "parked", paneKind = "ui", hasSession = true, tokens = tokens)
        assertEquals("", ParkedCardModel.of(pane(100_000), 0).long)
        assertEquals("tokens", ParkedCardModel.of(pane(100_001), 0).long)
        // An older server's row: a gauge with no window from its tokens; none with no tokens.
        assertEquals(ParkedCardModel.Gauge(100_001, 0, 0, ""), ParkedCardModel.of(pane(100_001), 0).gauge)
        assertEquals(null, ParkedCardModel.of(pane(0), 0).gauge)
    }

    @Test fun aRowOfAnotherShapeNeverBreaks() {
        // `long` as a bare true, or something else again: the row still decodes, and only a true makes it long.
        val bare = CrundiJson.decodeFromString(Pane.serializer(), """{"id":"a","kind":"parked","paneKind":"ui","hasSession":true,"long":true}""")
        assertTrue(bare.longByTokens)
        val odd = CrundiJson.decodeFromString(Pane.serializer(), """{"id":"a","kind":"parked","paneKind":"ui","hasSession":true,"heavy":true,"long":"soon"}""")
        assertTrue("an odd shape falls back to heavy", odd.longByTokens)
        val none = CrundiJson.decodeFromString(Pane.serializer(), """{"id":"a","kind":"parked","paneKind":"ui","hasSession":true}""")
        assertFalse(none.longByTokens)
    }

    @Test fun whenWords() {
        val utc = ZoneId.of("UTC")
        fun at(t: String) = LocalDateTime.parse(t).atZone(utc).toInstant().toEpochMilli()
        val now = at("2026-12-18T12:00:00")
        assertEquals("just now", ParkedCardModel.whenWords(now - 59_000, now, utc))
        assertEquals("1 minute ago", ParkedCardModel.whenWords(now - 60_000, now, utc))
        assertEquals("59 minutes ago", ParkedCardModel.whenWords(now - 3_599_000, now, utc))
        assertEquals("1 hour ago", ParkedCardModel.whenWords(now - 3_600_000, now, utc))
        // Under a day it is hours, even across midnight; then local calendar days.
        assertEquals("13 hours ago", ParkedCardModel.whenWords(at("2026-12-17T23:00:00"), now, utc))
        assertEquals("yesterday", ParkedCardModel.whenWords(at("2026-12-17T08:00:00"), now, utc))
        assertEquals("2 days ago", ParkedCardModel.whenWords(at("2026-12-16T23:59:00"), now, utc))
        assertEquals("6 days ago", ParkedCardModel.whenWords(at("2026-12-12T00:01:00"), now, utc))
        assertEquals("11 Dec", ParkedCardModel.whenWords(at("2026-12-11T12:00:00"), now, utc))
        assertEquals("14 Dec 2025", ParkedCardModel.whenWords(at("2025-12-14T12:00:00"), now, utc))
        assertEquals("", ParkedCardModel.whenWords(0, now, utc))
        // A clock behind the server's: never "in the future".
        assertEquals("just now", ParkedCardModel.whenWords(now + 5_000, now, utc))
    }

    @Test fun theButtonsWordsAndTheirEchoes() {
        assertEquals(listOf("Resume", "Compact and resume", "New session"), listOf(ParkedMode.RESUME, ParkedMode.COMPACT, ParkedMode.NEW).map(ParkedMode::label))
        assertEquals(listOf("Resuming…", "Compacting…", "Starting…"), listOf(ParkedMode.RESUME, ParkedMode.COMPACT, ParkedMode.NEW).map(ParkedMode::echo))
    }

    @Test fun foldsByThePanesHeight() {
        assertEquals(DsParkedFold.Full, DsParkedFold.of(androidx.compose.ui.unit.Dp(330f)))
        assertEquals(DsParkedFold.Short, DsParkedFold.of(androidx.compose.ui.unit.Dp(329f)))
        assertEquals(DsParkedFold.Short, DsParkedFold.of(androidx.compose.ui.unit.Dp(210f)))
        assertEquals(DsParkedFold.Tiny, DsParkedFold.of(androidx.compose.ui.unit.Dp(209f)))
    }
}
