package mv.obitech.crundi.ui.chats

import java.io.File
import java.time.LocalDateTime
import java.time.ZoneId
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The three pure helpers the web and the app share (build spec 3, 1.1 and
 * 6.2: ChatDaysTest, ChatDiffTest, UploadWordsTest), each held to the one
 * fixture both clients read: scripts/fixtures/chat-days.json, chat-diff.json
 * and upload-error.json, the one source, copied byte for byte to test
 * resources/ (scripts/test-chat-shared.mjs holds the web to them, and the
 * copies equal). Where the two clients' rules differ, the fixture wins.
 */
class ChatSharedFixturesTest {
    private fun fixture(name: String): JsonArray {
        // Read as text with \r\n made \n: a Windows checkout gives the same cases.
        val text = javaClass.classLoader!!.getResource(name)!!.readText().replace("\r\n", "\n")
        return CrundiJson.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
    }
    private fun JsonObject.s(k: String) = this[k]!!.jsonPrimitive.content

    // ─── ChatDays ───

    @Test fun dayLabelsMatchTheSharedFixtureInEveryZone() {
        // The cases are wall-clock times, read in the zone under test: they hold in any zone, a summer-time change included.
        for (zone in listOf("UTC", "Indian/Maldives", "Europe/London", "America/Los_Angeles", "Pacific/Kiritimati").map(ZoneId::of)) {
            for (c in fixture("chat-days.json").map { it.jsonObject }) {
                fun ms(k: String) = LocalDateTime.parse(c.s(k).replace(' ', 'T')).atZone(zone).toInstant().toEpochMilli()
                assertEquals("${c.s("at")} seen at ${c.s("now")} in $zone", c.s("label"), ChatDays.label(ms("at"), ms("now"), zone))
            }
        }
    }

    @Test fun aDayStartsWhereTheLocalDateChangesAndNeverWithoutATime() {
        val z = ZoneId.of("Indian/Maldives")
        fun ms(t: String) = LocalDateTime.parse(t).atZone(z).toInstant().toEpochMilli()
        assertTrue(ChatDays.startsDay(ms("2026-12-16T09:00:00"), 0, z))
        assertFalse(ChatDays.startsDay(ms("2026-12-16T09:00:00"), ms("2026-12-16T01:00:00"), z))
        assertTrue(ChatDays.startsDay(ms("2026-12-16T00:00:00"), ms("2026-12-15T23:59:59"), z))
        // An older server's history has no times: no markers at all.
        assertFalse(ChatDays.startsDay(0, 0, z))
        assertFalse(ChatDays.startsDay(0, ms("2026-12-15T23:59:59"), z))
    }

    // ─── ChatDiff ───

    @Test fun lineDiffsMatchTheSharedFixture() {
        for (c in fixture("chat-diff.json").map { it.jsonObject }) {
            val max = c["max"]?.jsonPrimitive?.intOrNull ?: ChatDiff.MAX_LINES
            val r = ChatDiff.lines(c.s("a"), c.s("b"), max)
            val name = c.s("name")
            val want = c["lines"]!!.jsonArray.map { it.jsonObject.s("k") + it.jsonObject.s("t") }
            assertEquals(name, want, r.lines.map { "${it.kind.mark}${it.text}" })
            assertEquals("$name: add", c["add"]!!.jsonPrimitive.intOrNull, r.added)
            assertEquals("$name: del", c["del"]!!.jsonPrimitive.intOrNull, r.removed)
            assertEquals("$name: total", c["total"]!!.jsonPrimitive.intOrNull, r.total)
            assertEquals("$name: more", c["more"]!!.jsonPrimitive.intOrNull, r.more)
        }
    }

    @Test fun aDiffTooBigToMatchIsAllRemovedThenAllAdded() {
        val a = (1..1001).joinToString("\n") { "a$it" }
        val b = (1..1000).joinToString("\n") { "b$it" }
        val r = ChatDiff.lines(a, b, max = 5000)
        assertEquals(1001, r.removed)
        assertEquals(1000, r.added)
        assertTrue(r.lines.take(1001).all { it.kind == ChatDiff.Kind.Removed })
        assertTrue(r.lines.drop(1001).all { it.kind == ChatDiff.Kind.Added })
        // Kept to 400 lines by default, and says how many there are in all.
        val cut = ChatDiff.lines(a, b)
        assertEquals(400, cut.lines.size)
        assertEquals(2001, cut.total)
        assertTrue(cut.cut)
    }

    // ─── UploadWords ───

    @Test fun uploadErrorLinesMatchTheSharedFixture() {
        for (c in fixture("upload-error.json").map { it.jsonObject }) {
            val err = c["err"]!!.jsonObject
            val status = err["status"]?.jsonPrimitive?.intOrNull ?: 0
            val noProject = err["code"]?.jsonPrimitive?.content == "no-project"
            // A fetch that never reached the server (the web's TypeError) is the app's IOException.
            val offline = err["offline"]?.jsonPrimitive?.booleanOrNull == true || err["name"]?.jsonPrimitive?.content == "TypeError"
            val message = (err["message"] ?: err["error"])?.jsonPrimitive?.content.orEmpty()
            val name = c.s("name")
            assertEquals(name, c.s("line"), UploadWords.line(c.s("file"), status, message, noProject, offline))
            // The same from the errors the app's calls throw.
            val thrown: Throwable = if (offline) java.io.IOException(message) else ApiException(status, message)
            assertEquals("$name, thrown", c.s("line"), UploadWords.line(c.s("file"), thrown, noProject))
        }
    }

    @Test fun anErrorThatIsNotTheServersSaysItsOwnWordsOnce() {
        assertEquals("Could not upload a.png: permission denied", UploadWords.line("a.png", SecurityException("Permission denied. Try again.")))
        assertEquals("Could not upload a.png: the server cannot be reached. Check the connection and try again", UploadWords.line("a.png", java.net.SocketTimeoutException("timeout")))
        assertEquals("Could not upload a.png: the server cannot be reached. Check the connection and try again", UploadWords.line("a.png", java.net.UnknownHostException()))
    }

    // ─── ChatIcons ───

    /** The picker's names equal the web's list (app/vendor/crundi-chat-icons.js, CHAT_ICONS), once that file has it. */
    @Test fun chatIconsAreTheWebsList() {
        assertEquals(40, ChatIcons.ALL.size)
        assertEquals("one name once", ChatIcons.ALL.size, ChatIcons.ALL.toSet().size)
        assertTrue(ChatIcons.known("bug") && !ChatIcons.known("") && !ChatIcons.known("robot"))
        val js = File("../../app/vendor/crundi-chat-icons.js").takeIf { it.exists() }?.readText()?.replace("\r\n", "\n") ?: return
        val at = js.indexOf("CHAT_ICONS")
        if (at < 0) return // the run's stub, before the picker is written
        // The list's statement: from its name to the first ";" that ends a line. Its quoted lower-case words are the names, in order.
        val end = Regex(";\\s*\n").find(js, at)?.range?.first ?: js.length
        val web = Regex("'([a-z0-9-]+)'|\"([a-z0-9-]+)\"").findAll(js.substring(at, end))
            .map { it.groupValues[1].ifEmpty { it.groupValues[2] } }
            .filter { it !in setOf("work", "topics", "status", "name", "icons", "group", "label") }.toList()
        assertEquals("ChatIcons.kt and crundi-chat-icons.js list the same icons in the same order", ChatIcons.ALL, web)
    }

    /** Every chat icon, and every mode icon, is in the one set (after IconPaths.kt is made again from the web's ICON_PATHS). */
    @Test fun everyChatIconCanBeDrawn() {
        val all = mv.obitech.crundi.ui.icons.IconPaths.all
        val missing = (ChatIcons.ALL + listOf("shield", "pencil", "list", "zap", "slash", "shield-alert", "aside", "alert-triangle", "corner-down-left", "chevron-up", "code", "check-square"))
            .filter { !all.containsKey(it) }
        assertEquals(emptyList<String>(), missing)
    }
}
