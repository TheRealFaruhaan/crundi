package mv.obitech.crundi.voice

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import mv.obitech.crundi.ui.shell.UsageGlance
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Cru's usage rings (docs/build/redesign-5.md 1.2) against the cases both clients read: src/test/resources/
 * cru-rings.json (the web's scripts/fixtures/cru-rings.json, byte for byte, once it lands; the cases were
 * worked out by the web's own CrundiDS.pace and paceSentence).
 */
class CruRingsTest {
    private val fixture: JsonObject by lazy {
        Json.parseToJsonElement(javaClass.classLoader!!.getResource("cru-rings.json")!!.readText().replace("\r\n", "\n")).jsonObject
    }

    private fun window(e: kotlinx.serialization.json.JsonElement?): CruRings.Window? =
        if (e == null || e is JsonNull) null else e.jsonObject.let { CruRings.Window(it["used"]!!.jsonPrimitive.double, (it["resetsAt"] as? kotlinx.serialization.json.JsonPrimitive)?.let { p -> if (p is JsonNull) 0L else p.long } ?: 0L) }

    @Test fun everyCaseOfTheSharedFixture() {
        val cases = fixture["cases"]!!.jsonArray
        assertTrue("the fixture has its cases", cases.size >= 8)
        for (c in cases) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val input = o["input"]!!.jsonObject
            val now = input["now"]?.jsonPrimitive?.long ?: fixture["now"]!!.jsonPrimitive.long
            val m = CruRings.of(
                five = window(input["five"]), week = window(input["week"]), now = now,
                updatedAt = (input["updatedAt"] as? kotlinx.serialization.json.JsonPrimitive)?.long ?: 0L,
                stale = (input["stale"] as? kotlinx.serialization.json.JsonPrimitive)?.content == "true",
                error = (input["error"] as? kotlinx.serialization.json.JsonPrimitive)?.content,
            )
            val expect = o["expect"]!!.jsonObject
            for ((key, ring) in listOf("week" to m.week, "five" to m.five)) {
                val e = expect[key]!!.jsonObject
                val arcs = e["arcs"]!!.jsonArray
                assertEquals("$name $key: arcs", arcs.size, ring.arcs.size)
                for ((i, a) in arcs.withIndex()) {
                    val ao = a.jsonObject
                    val got = ring.arcs[i]
                    assertEquals("$name $key arc $i a0", ao["a0"]!!.jsonPrimitive.double, got.a0, 0.011)
                    assertEquals("$name $key arc $i a1", ao["a1"]!!.jsonPrimitive.double, got.a1, 0.011)
                    assertEquals("$name $key arc $i kind", ao["kind"]!!.jsonPrimitive.content, got.kind.word)
                    assertEquals("$name $key arc $i colour", ao["color"]!!.jsonPrimitive.content, got.color)
                }
                val tick = e["tick"]
                if (tick == null || tick is JsonNull) assertNull("$name $key: no tick", ring.tick)
                else assertEquals("$name $key: tick", tick.jsonObject["a"]!!.jsonPrimitive.double, ring.tick!!, 0.011)
            }
            assertEquals("$name: label", expect["label"]!!.jsonPrimitive.content, m.label)
        }
    }

    /** UAT F82: when the sample was taken and why it is stale come once, after the last sentence, never per window. */
    @Test fun theFreshnessIsSaidOnceAtTheEnd() {
        val at = 1_797_249_600_000L
        val u = UsageGlance(weekUsed = 0.7f, weekElapsed = 0f, fiveHourUsed = 0.03f, fiveHourElapsed = 0f, weekResetsAt = at + 296_352_000L, fiveHourResetsAt = at + 4 * 3_600_000L, fetchedAt = at - 120_000L, arrivedAt = at, stale = true, error = "429")
        val label = CruRings.of(u).label
        assertEquals(1, Regex("Updated ").findAll(label).count())
        assertEquals(1, Regex("Last known").findAll(label).count())
        assertTrue(label, label.endsWith("Resets in 4h 0m. Updated 2 minutes ago. Last known: the live refresh failed, status 429"))
    }

    @Test fun theSegmentsLeaveSixDegreeGapsFromTwelveOClock() {
        val m = CruRings.of(null, null, 0L)
        assertEquals(7, m.week.arcs.size)
        assertEquals(5, m.five.arcs.size)
        assertEquals(3.0, m.week.arcs[0].a0, 0.001)
        assertEquals(360.0 / 7 - 3, m.week.arcs[0].a1, 0.01)
        assertEquals(360.0 / 7 + 3, m.week.arcs[1].a0, 0.01)
        assertTrue("no sample: tracks only", (m.week.arcs + m.five.arcs).all { it.kind == CruRings.Kind.Track })
        assertNull(m.week.tick)
    }

    @Test fun theTopBarsSampleAtItsArrival() {
        // Rule 2: worked out at the sample's arrival, never on a clock; a window the server did not send has no sample.
        val at = 1_797_249_600_000L
        val u = UsageGlance(weekUsed = 0.7f, weekElapsed = 0f, fiveHourUsed = 0.03f, fiveHourElapsed = 0f, weekResetsAt = at + 296_352_000L, fiveHourResetsAt = at + 4 * 3_600_000L, arrivedAt = at, hasFiveHour = false)
        val m = CruRings.of(u)
        assertTrue(m.week.tick != null)
        assertTrue(m.five.arcs.all { it.kind == CruRings.Kind.Track })
        assertTrue(m.label.startsWith("Week: 70% used, 51% of the week gone, 19 points ahead of pace"))
        assertTrue(m.label.endsWith("5 hours: not known yet"))
        assertTrue("over pace takes the over colour", m.week.arcs.any { it.kind == CruRings.Kind.Over && it.color.startsWith("#") })
    }
}
