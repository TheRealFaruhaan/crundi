package mv.obitech.crundi.ui.chats

import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.time.ZoneId
import java.time.ZonedDateTime

/** The transcript's rows (build spec 3, 3.1): day markers, tool rows and their words, diffs, the activity row and the goal bar. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class ChatEntriesTest {
    @get:Rule val compose = createComposeRule()

    private val zone = ZoneId.of("Indian/Maldives")
    private fun at(day: Int, hour: Int) = ZonedDateTime.of(2026, 12, day, hour, 0, 0, 0, zone).toInstant().toEpochMilli()
    private val now = at(17, 15)
    private fun obj(vararg kv: Pair<String, Any>) = JsonObject(kv.associate { (k, v) ->
        k to when (v) { is JsonArray -> v; is JsonObject -> v; is Number -> JsonPrimitive(v); is Boolean -> JsonPrimitive(v); else -> JsonPrimitive(v.toString()) }
    })
    private fun tool(id: String, name: String, input: JsonObject = obj(), result: String? = "", isError: Boolean = false, status: String = "done", atMs: Long = 0) =
        ChatEntry(id, "tool", toolUseId = "tu_$id", name = name, input = input, result = result, isError = isError, status = status, at = atMs)

    private fun show(content: @Composable () -> Unit) = compose.setContent {
        CrundiTheme { CompositionLocalProvider(LocalInspectionMode provides true) { content() } }
    }
    private fun shows(text: String) = compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty()

    // ── Day markers (D17) ──

    @Test fun aMarkerBeforeTheFirstEntryOfEachDay() {
        val rows = listOf(
            ChatEntry("u1", "user", text = "a", at = at(15, 9)),
            ChatEntry("a1", "assistant-text", text = "b", at = at(15, 9) + 60_000),
            ChatEntry("u2", "user", text = "c", at = at(17, 10)),
            ChatEntry("a2", "assistant-text", text = "d", at = at(17, 11)),
        ).map { ChatRow.One(it) }
        val marks = chatDayMarks(rows, now, zone)
        assertEquals(4, marks.size)
        assertTrue(marks[0] != null && marks[0]!!.isNotEmpty())
        assertNull(marks[1])
        assertEquals("Today", marks[2])
        assertNull(marks[3])
    }

    @Test fun noMarkerWithoutATime() {
        val rows = listOf(ChatEntry("u1", "user", text = "a"), ChatEntry("a1", "assistant-text", text = "b")).map { ChatRow.One(it) }
        assertEquals(listOf<String?>(null, null), chatDayMarks(rows, now, zone))
        // An entry with no time between two of the same day starts nothing.
        val mixed = listOf(
            ChatEntry("u1", "user", text = "a", at = at(17, 9)), ChatEntry("x", "notice", text = "n"), ChatEntry("a1", "assistant-text", text = "b", at = at(17, 9)),
        ).map { ChatRow.One(it) }
        assertEquals(listOf("Today", null, null), chatDayMarks(mixed, now, zone))
    }

    @Test fun aBatchTakesTheDayOfItsFirstCall() {
        val rows = listOf<ChatRow>(
            ChatRow.One(ChatEntry("u1", "user", text = "a", at = at(16, 9))),
            ChatRow.Batch("g", "Read 2 files", listOf(tool("t1", "Read", atMs = at(17, 9)), tool("t2", "Read", atMs = at(17, 9)))),
        )
        assertEquals("Today", chatDayMarks(rows, now, zone)[1])
    }

    @Test fun theDayMarkerShowsItsWords() {
        show { DayMark("Today") }
        assertTrue(shows("Today"))
    }

    // ── Tool result words (3.1) ──

    @Test fun readCountsLines() {
        val text = (1..212).joinToString("\n") { "$it→line" }
        assertEquals("212 lines", toolResult(tool("r", "Read", result = text))?.text)
    }

    @Test fun editCountsItsDiff() {
        val old = (1..10).joinToString("\n") { "old $it" } + "\nkeep"
        val new = (1..4).joinToString("\n") { "x $it" } + "\nkeep\n" + (1..14).joinToString("\n") { "new $it" }
        val w = toolResult(tool("e", "Edit", obj("file_path" to "src/a.kt", "old_string" to old, "new_string" to new)))
        assertEquals(w?.added, 18)
        assertEquals(w?.removed, 10)
        assertEquals("+18 −10", w?.text)
    }

    @Test fun editWordsAreOkAndBadNumbers() {
        val w = toolResult(tool("e", "Edit", obj("old_string" to "a\nb\nc\nd", "new_string" to (1..18).joinToString("\n") { "n$it" })))
        assertEquals("+18 −4", w?.text)
    }

    @Test fun writeCountsItsLines() {
        assertEquals("+40", toolResult(tool("w", "Write", obj("content" to (1..40).joinToString("\n") { "l$it" })))?.text)
    }

    @Test fun bashExitCodeAndFailures() {
        val bad = toolResult(tool("b", "Bash", obj("command" to "npm test"), result = "1 failing\nExit code 1", isError = true))
        assertEquals("exit 1", bad?.text)
        assertTrue(bad!!.bad)
        assertNull(toolResult(tool("b2", "Bash", obj("command" to "ls"), result = "a\nb")))
        assertEquals("failed", toolResult(tool("g", "Glob", obj("pattern" to "*.kt"), result = "boom", isError = true))?.text)
        assertNull(toolResult(tool("r", "Read", status = "running")))
    }

    @Test fun globAndGrepCount() {
        assertEquals("4 files", toolResult(tool("g", "Glob", result = "a.kt\nb.kt\nc.kt\nd.kt"))?.text)
        assertEquals("4 files", toolResult(tool("g", "Grep", result = "Found 4 files\na\nb\nc\nd"))?.text)
        assertEquals("12 matches", toolResult(tool("g", "Grep", result = (1..12).joinToString("\n") { "a.kt:$it: x" }))?.text)
    }

    @Test fun clockAndShowAllWords() {
        assertEquals("0:07", runClock(7_400))
        assertEquals("2:05", runClock(125_000))
        assertEquals("Show all 1,204 lines", showAllWords(1204))
    }

    @Test fun toolRowsShowTheirWords() {
        val rows = listOf(
            tool("r", "Read", obj("file_path" to "/w/src/ChatLog.kt"), result = (1..212).joinToString("\n")),
            tool("b", "Bash", obj("command" to "npm test"), result = "Exit code 1", isError = true),
            tool("g", "Glob", obj("pattern" to "*.kt"), result = "nope", isError = true),
            tool("e", "Edit", obj("file_path" to "src/a.kt", "old_string" to "a\nb\nc\nd", "new_string" to (1..18).joinToString("\n") { "n$it" })),
        )
        show { androidx.compose.foundation.layout.Column { for (e in rows) ChatEntryView(e, "c1", emptySet(), object : EntryActions {}) } }
        assertTrue(shows("212 lines"))
        assertTrue(shows("exit 1"))
        assertTrue(shows("failed"))
        assertTrue(shows("+18"))
        assertTrue(shows("−4"))
    }

    // ── Diffs (D22) ──

    @Test fun anOpenEditShowsItsLines() {
        val e = tool("e", "Edit", obj("file_path" to "src/auth.ts", "old_string" to "const a = 1\nreturn a", "new_string" to "const a = 2\nreturn a"))
        show { ChatEntryView(e, "c1", setOf("e"), object : EntryActions {}) }
        assertTrue(shows("src/auth.ts"))
        assertTrue(shows("const a = 1"))
        assertTrue(shows("const a = 2"))
        assertTrue(shows("return a"))
    }

    @Test fun aLongDiffOffersAllItsLines() {
        val new = (1..1204).joinToString("\n") { "line $it" }
        show { DiffView("big.txt", "", new) }
        assertTrue(shows("Show all 1,204 lines"))
        compose.onNode(hasText("Show all 1,204 lines")).performClick()
        compose.waitForIdle()
        assertTrue(!shows("Show all 1,204 lines"))
    }

    // ── The activity row ──

    @Test fun compactingSaysSo() {
        val c = ChatState("c1", state = AgentState.Working, messages = listOf(
            ChatEntry("a", "assistant-text", text = "done"), ChatEntry("u", "user", text = "/compact keep the API notes"),
        ))
        assertEquals(COMPACTING, activity(c))
        show { ActivityRow(activity(c)!!) }
        assertTrue(shows("Compacting the conversation… this can take a while on a long session"))
        // Once Claude has answered, it is ordinary work again.
        val after = c.copy(messages = c.messages + ChatEntry("t", "assistant-text", text = "Compacted"))
        assertEquals("Working…", activity(after))
        assertEquals("Thinking", activity(c.copy(messages = listOf(ChatEntry("u", "user", text = "hi")))))
        assertNull(activity(c.copy(state = AgentState.Idle)))
    }

    @Test fun theEndedNotice() {
        assertEquals("This chat's Claude has ended (code 1). Put it away and resume it from the workbench, or start a new chat.", endedWords(1))
        assertEquals("This chat's Claude has ended. Put it away and resume it from the workbench, or start a new chat.", endedWords(0))
    }

    // ── The goal bar ──

    @Test fun theGoalBarShowsTheGoalAndClears() {
        var cleared = 0
        val goal = obj("condition" to "All tests pass on Windows", "looping" to true, "verdicts" to 3)
        show { ChatGoalBar(goal, onClear = { cleared++ }) }
        assertTrue(shows("Goal"))
        assertTrue(shows("All tests pass on Windows"))
        assertTrue(shows("check 3"))
        compose.onNode(hasText("Clear")).performClick()
        assertEquals(1, cleared)
    }

    @Test fun aStoppedGoalSaysHowToAsk() {
        show { ChatGoalBar(obj("condition" to "Ship it", "looping" to false, "verdicts" to 2), onClear = {}) }
        assertTrue(shows("The goal loop has stopped. Send /goal to ask for its current verdict."))
        assertEquals("running", goalChecks(0, true))
        assertEquals("set", goalChecks(0, false))
    }

    @Test fun noGoalNoBar() {
        show { ChatGoalBar(null, onClear = {}) }
        assertTrue(!shows("Goal"))
    }

    // F113: as the web's .cc-sug: the x at the chip's top right (4 in), not centred on a long suggestion.
    @Test fun theSuggestionsXIsAtItsTopRight() {
        val long = "Now check the same on the compact chat page and the PC client, and tell me every place where they differ from this one"
        show { androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.width(300.dp)) { SuggestionBubble(long, onSend = {}, onDismiss = {}) } }
        val chip = compose.onNode(hasText(long)).fetchSemanticsNode().boundsInRoot
        val x = compose.onNode(hasContentDescription("Dismiss the suggestion")).fetchSemanticsNode().boundsInRoot
        val dp = compose.density.density
        assertTrue("a long one wraps", chip.height > x.height * 2)
        assertEquals(4f, (x.top - chip.top) / dp, 1.5f)
        assertEquals(4f, (chip.right - x.right) / dp, 1.5f)
    }

    @Test fun theSuggestionSaysTapToSend() {
        var sent = 0
        var dropped = 0
        show { SuggestionBubble("Run the tests on Windows too", onSend = { sent++ }, onDismiss = { dropped++ }) }
        assertTrue(shows("Suggested, tap to send"))
        compose.onNode(hasText("Run the tests on Windows too")).performClick()
        compose.onNode(hasContentDescription("Dismiss the suggestion")).performClick()
        assertEquals(1, sent)
        assertEquals(1, dropped)
    }

    // Issue 7 (owner's try): a tool group has no rail nor indent of its own; its chevron is on the edge of the
    // message text, the same edge as an answered permission's "Bash denied".
    @Test fun aToolGroupsChevronIsOnTheMessageEdge() {
        val b = ChatRow.Batch("g", "Loaded speak tool", listOf(tool("t1", "Read"), tool("t2", "Read")))
        val perm = ChatEntry("p1", "permission", toolName = "Bash", status = "denied")
        show {
            androidx.compose.foundation.layout.Column {
                ToolBatchRow(b, "c1", emptySet(), object : EntryActions {})
                PermissionCard(perm, object : EntryActions {})
            }
        }
        val head = compose.onNode(hasText("Loaded speak tool"), useUnmergedTree = false).fetchSemanticsNode().boundsInRoot.left
        val group = compose.onNode(androidx.compose.ui.test.hasTestTag("tool-group")).fetchSemanticsNode().boundsInRoot.left
        val denied = compose.onNode(androidx.compose.ui.test.hasTestTag("perm-answered")).fetchSemanticsNode().boundsInRoot.left
        assertEquals(denied, group, 0.5f)
        // The row's press reaches 8 past the edge (the web's cc-trow); its chevron, 8 in, is on the edge.
        assertEquals(denied, head + with(compose.density) { mv.obitech.crundi.ui.theme.DsChatLog.RowBleed.toPx() }, 0.5f)
    }
}
