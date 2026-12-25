package mv.obitech.crundi.ui

import kotlin.math.abs
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.longOrNull
import mv.obitech.crundi.ui.ds.Pacing
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The usage pacing rules (the build spec's 2.7) against the one fixture both
 * clients read: src/test/resources/usage-pace.json, a byte-for-byte copy of
 * scripts/fixtures/usage-pace.json (scripts/test-usage-pace.mjs holds the web's
 * CrundiDS.pace to the same cases and checks the two files are the same).
 */
class PacingTest {
    private val fixture: JsonObject by lazy {
        val text = javaClass.classLoader!!.getResource("usage-pace.json")!!.readText().replace("\r\n", "\n")
        Json.parseToJsonElement(text).jsonObject
    }

    @Test
    fun everyCaseOfTheSharedFixture() {
        val now = fixture["now"]!!.jsonPrimitive.long
        val cases = fixture["cases"]!!.jsonArray
        assertTrue("the fixture has its cases (about 20)", cases.size >= 15)
        for (c in cases) {
            val name = c.jsonObject["name"]!!.jsonPrimitive.content
            val input = c.jsonObject["input"]!!.jsonObject
            val expect = c.jsonObject["expect"]!!.jsonObject
            val resetsAt = input["resetsAt"].longOrZero()
            val windowMs = input["windowMs"]!!.jsonPrimitive.long
            val n = input["segments"]!!.jsonPrimitive.int
            val m = Pacing.pace(input["used"]!!.jsonPrimitive.double, resetsAt, windowMs, now)

            assertEquals("$name: known", expect["known"]!!.jsonPrimitive.boolean, m.known)
            assertEquals("$name: past", expect["past"]!!.jsonPrimitive.boolean, m.past)
            if (m.known) {
                near("$name: gone", expect["gone"]!!.jsonPrimitive.double, m.gone)
                near("$name: gap", expect["gap"]!!.jsonPrimitive.double, m.gap)
                val tick = expect["tick"]!!.jsonObject
                val (si, within) = Pacing.tick(n, m.gone)
                assertEquals("$name: tick segment", tick["seg"]!!.jsonPrimitive.int, si)
                near("$name: tick within", tick["at"]!!.jsonPrimitive.double, within)
            } else {
                assertTrue("$name: no gone, gap or tick", expect["gone"] is JsonNull && expect["gap"] is JsonNull && expect["tick"] is JsonNull)
            }
            assertEquals("$name: over", expect["over"]!!.jsonPrimitive.boolean, m.over)
            assertEquals("$name: ahead", expect["ahead"]!!.jsonPrimitive.boolean, m.ahead)
            assertEquals("$name: word", expect["word"]!!.jsonPrimitive.content, m.word.orEmpty())
            val colour = expect["overColor"]
            if (colour is JsonNull) assertNull("$name: no over colour", m.overColor)
            else assertEquals("$name: over colour", colour!!.jsonPrimitive.content, Pacing.hex(m.overColor!!))
            assertEquals("$name: reset", expect["reset"]!!.jsonPrimitive.content, Pacing.remaining(resetsAt, now))
            val segs = expect["segs"]!!.jsonArray
            assertEquals("$name: segments", n, segs.size)
            segs.forEachIndexed { i, s ->
                val f = Pacing.segment(i, n, m)
                near("$name: segment $i fill", s.jsonObject["fill"]!!.jsonPrimitive.double, f.neutral)
                near("$name: segment $i over", s.jsonObject["over"]!!.jsonPrimitive.double, f.over)
            }
            val ago = input["updatedAgoMs"]?.jsonPrimitive?.longOrNull
            val stale = input["stale"]?.jsonPrimitive?.boolean ?: false
            val error = input["error"]?.jsonPrimitive?.content
            val sentence = Pacing.sentence(input["name"]!!.jsonPrimitive.content, m, now, updatedAt = if (ago != null) now - ago else 0, stale = stale, error = error)
            assertEquals("$name: sentence", expect["sentence"]!!.jsonPrimitive.content, sentence)
        }
    }

    @Test
    fun theTickStandsInsideItsOwnSegmentGapsCounted() {
        // 7 segments in 112 with 2 between: each is 100 / 7. 51% gone is segment 3 at 0.57: 100 / 7 * 3.57 + 3 * 2.
        assertEquals(100f / 7f * 3.57f + 6f, Pacing.tickLeft(7, 51.0, 112f, 2f), 0.01f)
        // At 100% gone the tick is at the very end of the last segment, never past it.
        assertEquals(112f, Pacing.tickLeft(7, 100.0, 112f, 2f), 0.01f)
        assertEquals(0f, Pacing.tickLeft(5, 0.0, 80f, 2f), 0.01f)
    }

    /** F284: why the refresh failed is one plain clause at the end, never the raw error in brackets. */
    @Test
    fun aStaleSentenceEndsInOnePlainClause() {
        val now = 1_797_114_900_000L
        val m = Pacing.pace(40.0, now + 3_600_000L * 24 * 3, Pacing.WEEK_MS, now)
        val s = Pacing.sentence("Week", m, now, stale = true, error = "Not signed in to Claude (no OAuth token found)")
        assertTrue(s, s.endsWith(". Last known: the live refresh failed, not signed in to Claude"))
        assertEquals("not signed in to Claude", Pacing.refreshReason("Not signed in to Claude (no OAuth token found)"))
        assertEquals("usage API returned 503", Pacing.refreshReason("Usage API returned 503"))
        assertEquals("Claude session expired, use Claude once to refresh it", Pacing.refreshReason("Claude session expired — use Claude once to refresh it"))
        assertEquals("status 429", Pacing.refreshReason("429"))
        assertEquals("fetch failed", Pacing.refreshReason("fetch failed (ECONNRESET (socket hang up))."))
        assertNull(Pacing.refreshReason(null))
        assertNull(Pacing.refreshReason("  "))
        // No reason: the words stop at "failed".
        assertTrue(Pacing.sentence("Week", m, now, stale = true).endsWith("Last known: the live refresh failed"))
    }

    @Test
    fun theOverColourRunsFromAmberToBadInRgb() {
        assertEquals("#f59e0b", Pacing.hex(Pacing.overColor(0.0)))
        assertEquals("#d0736c", Pacing.hex(Pacing.overColor(25.0)))
        assertEquals("#d0736c", Pacing.hex(Pacing.overColor(60.0)))
    }

    @Test
    fun agoIsWorkedOutFromTheSampleNeverTicking() {
        val now = 10_000_000L
        assertEquals("just now", Pacing.ago(now - 59_000, now))
        assertEquals("1 minute ago", Pacing.ago(now - 60_000, now))
        assertEquals("59 minutes ago", Pacing.ago(now - 3_540_000, now))
        assertEquals("2 days ago", Pacing.ago(now - 172_800_000, now))
    }

    private fun JsonElement?.longOrZero(): Long = if (this == null || this is JsonNull) 0L else jsonPrimitive.long

    /** The fixture's numbers are to 4 decimals. */
    private fun near(what: String, want: Double, got: Double) {
        assertTrue("$what: wanted $want, got $got", abs(want - got) < 6e-5)
    }
}
