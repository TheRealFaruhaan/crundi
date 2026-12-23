package mv.obitech.crundi.ui

import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlinx.serialization.json.Json
import mv.obitech.crundi.api.LiveShellSource
import mv.obitech.crundi.api.model.CollabInfo
import mv.obitech.crundi.ui.shell.AccessGlance
import mv.obitech.crundi.ui.shell.accessMeter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A collaborator's Access meter: its figures and its sentence are the web's (renderCollabBar). */
class AccessMeterTest {
    private fun at(day: Int, hour: Int, minute: Int = 0, year: Int = 2026) = LocalDateTime.of(year, 12, day, hour, minute).toInstant(ZoneOffset.UTC).toEpochMilli()
    private fun meter(a: AccessGlance, now: Long) = accessMeter(a, now, ZoneOffset.UTC)

    @Test fun theTickIsTheTimeAndTheFillTheTokens() {
        val m = meter(AccessGlance(endsAt = at(20, 14, 2), startedAt = at(10, 14, 2), used = 1_200_000, limit = 5_000_000), at(14, 14, 2))
        assertEquals("Access: 40% of your time used, ends 20 Dec, 14:02. Tokens: 1.2M of 5M (24%)", m.said)
        assertEquals(40.0, m.pace.gone, 0.01); assertEquals(24.0, m.pace.used, 0.01)
        assertEquals("6d 0h left", m.left)
        assertTrue(m.hasLimit)
        assertEquals("16 under", m.paceWord)
    }

    @Test fun withoutALimitItIsEmptyAndWithoutATimeItSaysOnlyTheTokens() {
        val free = meter(AccessGlance(endsAt = at(2, 9, year = 2027), startedAt = at(12, 9)), at(14, 9))
        assertFalse(free.hasLimit)
        // Its time is known, so the meter could say one: with no limit there is no pace to speak of (F53).
        assertTrue(free.pace.known); assertNull(free.paceWord)
        assertTrue(free.said, free.said.endsWith("ends 2 Dec 2027, 09:00. No token limit"))
        // Its start is not known, or the end has passed: when it ends, with no share, tick or time left.
        val old = meter(AccessGlance(endsAt = at(20, 14, 2), used = 900, limit = 500), at(14, 9))
        assertEquals("Access: ends 20 Dec, 14:02. Tokens: 900 of 500 (100%)", old.said)
        assertFalse(old.pace.known); assertEquals("", old.left)
        assertEquals("Access. No token limit", meter(AccessGlance(), at(14, 9)).said)
    }

    @Test fun theInvitationThatEndsSoonestCounts() {
        val json = Json { ignoreUnknownKeys = true }
        val c = json.decodeFromString<CollabInfo>("""{"name":"Aisha","projects":["crundi","atlas"],"expiresAt":2000,"invitations":[
            {"id":"b","project":"atlas","createdAt":500,"expiresAt":9000},{"id":"a","project":"crundi","createdAt":1000,"expiresAt":2000}],
            "usage":{"used":7,"limit":10,"over":false,"identity":"aisha","name":"Aisha"}}""")
        assertEquals(AccessGlance(endsAt = 2000, startedAt = 1000, used = 7, limit = 10), LiveShellSource.accessOf(c))
        // An older server without the invitations or the usage: the person's own end, and nothing else.
        assertEquals(AccessGlance(endsAt = 2000), LiveShellSource.accessOf(json.decodeFromString<CollabInfo>("""{"name":"Aisha","expiresAt":2000,"usage":null}""")))
        assertNull(json.decodeFromString<CollabInfo>("""{}""").usage)
    }
}
