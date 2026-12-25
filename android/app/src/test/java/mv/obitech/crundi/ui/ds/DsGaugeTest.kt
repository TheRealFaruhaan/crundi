package mv.obitech.crundi.ui.ds

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import mv.obitech.crundi.api.CrundiJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The token gauge's numbers (build spec 4, 1.1) against the fixture the web reads too
 * (scripts/fixtures/token-gauge.json, copied to test resources/): the cells, how many are filled and warn,
 * the two ticks' places, the head and the sentence.
 */
class DsGaugeTest {
    private fun cases(): JsonArray {
        // Read with \r\n made \n: a Windows checkout gives the same cases.
        val text = javaClass.classLoader!!.getResource("token-gauge.json")!!.readText().replace("\r\n", "\n")
        return CrundiJson.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
    }

    private fun JsonObject.share(k: String): Double? = this[k].let { if (it == null || it is JsonNull) null else it.jsonPrimitive.doubleOrNull }

    @Test fun everyFixtureCase() {
        val all = cases()
        assertTrue(all.size >= 10)
        for (c in all) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val i = o["in"]!!.jsonObject
            val want = o["out"]!!.jsonObject
            // Read as the web reads them: compactAt and modelName may be left out (0 and "").
            fun num(k: String) = i[k]?.takeIf { it !is JsonNull }?.jsonPrimitive?.longOrNull ?: 0L
            val g = DsGauge.cells(num("tokens"), num("window"), num("compactAt"), i["modelName"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content.orEmpty())
            assertEquals("$name: free", want["free"]!!.jsonPrimitive.boolean, g.free)
            assertEquals("$name: cells", want["cells"]!!.jsonPrimitive.int, g.cells)
            assertEquals("$name: on", want["on"]!!.jsonPrimitive.int, g.on)
            assertEquals("$name: warn", want["warn"]!!.jsonPrimitive.int, g.warn)
            assertShare("$name: tick100", want.share("tick100"), g.tick100)
            assertShare("$name: tickAc", want.share("tickAc"), g.tickAc)
            assertEquals("$name: head", want["head"]!!.jsonPrimitive.content, g.head)
            assertEquals("$name: of", want["of"]!!.jsonPrimitive.content, g.of)
            assertEquals("$name: sentence", want["sentence"]!!.jsonPrimitive.content, g.sentence)
        }
    }

    /** The fixture writes a share to four decimals. */
    private fun assertShare(what: String, want: Double?, got: Double?) {
        if (want == null || got == null) assertEquals(what, want, got) else assertEquals(what, want, got, 0.00005)
    }

    @Test fun anUnknownModelAtNothingLightsNoCellAndKeepsItsName() {
        val g = DsGauge.cells(0, 0, 0)
        assertEquals(1, g.cells)
        assertEquals(0, g.on)
        val named = DsGauge.cells(123_900, 0, 0, "Opus 9")
        assertEquals("Opus 9", named.of)
        assertEquals("123.9k tokens, Opus 9. Long from 100k", named.sentence)
        assertEquals("", DsGauge.cells(123_900, 0, 0).of)
    }

    @Test fun aCellIsFilledFromItsStartAndWarnsFromItsEnd() {
        // 1M: each cell 25k. 25 001 reaches into the second cell; the fourth ends at 100k exactly, so it is not warn.
        assertEquals(2, DsGauge.cells(25_001, 1_000_000, 0).on)
        assertEquals(0, DsGauge.cells(100_000, 1_000_000, 0).warn)
        assertEquals(1, DsGauge.cells(100_001, 1_000_000, 0).warn)
    }

    @Test fun anUnknownModelHasNoLimitAndNoAutoCompactTick() {
        val g = DsGauge.cells(1_200_000, 0, 967_000)
        assertTrue(g.free)
        assertEquals(120, g.cells)
        assertNull(g.tickAc)
        assertFalse(DsGauge.cells(9_000, 1_000_000, 0).free)
    }

    @Test fun counts() {
        assertEquals("0", DsGauge.count(-5))
        assertEquals("999", DsGauge.count(999))
        assertEquals("1.0k", DsGauge.count(1_000))
        assertEquals("999.9k", DsGauge.count(999_949))
        assertEquals("1.0M", DsGauge.count(999_950))
        assertEquals("1.2M", DsGauge.count(1_200_000))
    }
}
