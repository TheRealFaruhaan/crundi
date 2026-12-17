package mv.obitech.crundi.ui.chats

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.ChatReducer
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.ApprovalItem
import mv.obitech.crundi.api.model.Approvals
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Phase 3's UAT round 1 on the cards and the transcript: the escalated ask's
 * "Carry on without this" (F66), answered cards as one plain line (F7), the
 * question card's header word and controls (F6), no "−0" (F12), the
 * Approvals homepool item (F24) and "Starting Claude…" (F60, F27).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class ChatCardsFixTest {
    @get:Rule val compose = createComposeRule()

    private fun obj(s: String): JsonObject = CrundiJson.parseToJsonElement(s).jsonObject

    private val permission = ChatEntry(
        "p1", "permission", status = "pending", toolName = "Bash", displayName = "Bash", title = "Claude wants to run a command",
        input = obj("""{"command":"npm test"}"""),
    )

    // ─── F66: Carry on without this ───

    @Test fun anEscalatedAskCanBeTakenBack() {
        val t = FakeApi.transport().on("POST /api/collab/cancel", """{"ok":true}""")
        val s = FakeServices.default(transport = t)
        val e = permission.copy(escalated = true, raw = obj("""{"approvalId":"ap7"}"""))
        compose.setContent { CrundiTheme { CompositionLocalProvider(LocalAppServices provides s) { PermissionCard(e, object : EntryActions {}) } } }
        compose.onNodeWithText("Sent to the project owner. You will see the answer here.").assertExists()
        compose.onNodeWithText("Carry on without this").assertIsEnabled().performClick()
        compose.waitForIdle()
        compose.waitUntil(5_000) { t.requests.any { it.path == "/api/collab/cancel" } }
        val r = t.requests.last { it.path == "/api/collab/cancel" }
        assertEquals("POST", r.method)
        assertEquals("ap7", (r.json as? JsonObject)?.get("id")?.let { (it as JsonPrimitive).content })
        // Pressed once: it stays off while the answer comes.
        compose.onNodeWithText("Carry on without this").assertIsNotEnabled()
    }

    @Test fun aFactoryAskHasNothingToTakeBack() {
        val e = permission.copy(escalated = true, raw = obj("""{"approvalId":"ap7","routedTo":"manager"}"""))
        compose.setContent { CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { PermissionCard(e, object : EntryActions {}) } } }
        assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("Carry on without this")).fetchSemanticsNodes().size)
    }

    // ─── F7: answered, one plain line ───

    @Test fun anAnsweredAskIsOnePlainLine() {
        val closed = permission.copy(status = "unanswered")
        compose.setContent { CrundiTheme { androidx.compose.foundation.layout.Column { PermissionCard(permission.copy(status = "allowed"), object : EntryActions {}); PermissionCard(closed, object : EntryActions {}) } } }
        compose.onNodeWithText("Bash allowed").assertExists()
        // A closed ask says what it wanted, on the same line.
        compose.onNodeWithText("Bash never answered · Claude wants to run a command").assertExists()
        // No card around it: nothing but the line (no title, no frame's other parts).
        assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("Allow")).fetchSemanticsNodes().size)
    }

    @Test fun anAnsweredHomepoolRequestIsOnePlainLine() {
        val r = mv.obitech.crundi.api.model.ChatHomepoolRequest(requestId = "h1", kind = "key", name = "scraper", status = "approved", by = "chat")
        compose.setContent { CrundiTheme { HomepoolCardView(r, System.currentTimeMillis(), HomepoolDraft.of(r)) } }
        compose.onNodeWithTag("homepool-answered").assertExists()
        assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("Approve")).fetchSemanticsNodes().size)
    }

    // ─── F6: the question card's header word, Send never Next ───

    private val two = ChatEntry(
        "q1", "question", status = "pending", input = obj(
            """{"questions":[{"question":"Which clients?","header":"Clients","multiSelect":true,"options":[{"label":"Web"},{"label":"Android"}]},
            {"question":"When?","header":"When","options":[{"label":"Now"},{"label":"Later"}]}]}""",
        ),
    )

    @Test fun theQuestionSaysItsHeaderWordAndOnlySends() {
        compose.setContent { CrundiTheme { QuestionCard(two, object : EntryActions {}) } }
        compose.onNodeWithText("1 of 2").assertExists()
        compose.onNodeWithText("Clients").assertExists()
        compose.onNodeWithText("Web").performClick()
        compose.waitForIdle()
        // Several choices wait: the button is Send (it moves on), never Next.
        assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("Next")).fetchSemanticsNodes().size)
        compose.onNodeWithText("Send").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("2 of 2").assertExists()
        compose.onNodeWithText("When").assertExists()
        // Back sits in the head with "2 of 2".
        compose.onNodeWithText("Back").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("1 of 2").assertExists()
    }

    @Test fun oneQuestionWithAHeaderShowsTheWordAlone() {
        val one = ChatEntry("q2", "question", status = "pending", input = obj("""{"questions":[{"question":"Which branch?","header":"Branch","options":[{"label":"dev"},{"label":"main"}]}]}"""))
        compose.setContent { CrundiTheme { QuestionCard(one, object : EntryActions {}) } }
        compose.onNodeWithText("Branch").assertExists()
        assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("1 of 1")).fetchSemanticsNodes().size)
    }

    // ─── F12: no "−0" ───

    @Test fun aSideThatIsZeroIsLeftOut() {
        assertEquals("+2", diffCountsText(2, 0))
        assertEquals("−3", diffCountsText(0, 3))
        assertEquals("+2 −1", diffCountsText(2, 1))
        assertEquals("+0", diffCountsText(0, 0))
        assertEquals("+2", diffCounts(2, 0).text)
        assertEquals("+18 −4", diffCounts(18, 4).text)
        val onlyAdded = ChatEntry("e", "tool", name = "Edit", status = "done", input = obj("""{"old_string":"a","new_string":"a\nb\nc"}"""))
        assertFalse(toolResult(onlyAdded)!!.text.contains("−"))
    }

    // ─── F24: the Approvals homepool item ───

    @Test fun theHomepoolItemHasTheDesignSystemsButtonsAndASentenceCaseKind() {
        val state = ApprovalsState(Approvals(listOf(ApprovalItem("r1", source = "homepool", title = "Homepool: access for Scrape", sessionId = "c1", kind = "chat", createdAt = JsonPrimitive(0)))))
        compose.setContent { CrundiTheme { ApprovalsScreen(state, object : ApprovalsActions {}) } }
        compose.onNodeWithText("Homepool").assertExists()
        assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("HOMEPOOL")).fetchSemanticsNodes().size)
        for (b in listOf("Approve", "Refuse", "Open the chat")) compose.onNodeWithText(b).assertExists()
    }

    // ─── F60 / F27: "Starting Claude…" ───

    @Test fun startingClaudeShowsWhileItStartsAndGoesWhenItIsUpOrHasEnded() {
        var s = ChatState("c1", loaded = true, status = "running")
        s = ChatReducer.event(s, obj("""{"type":"entry","entry":{"id":"n1","kind":"notice","text":"Starting Claude…"}}"""))
        assertEquals(listOf(STARTING_CLAUDE), chatLogEntries(s).map { it.text })
        // The server patches it away once Claude is up.
        val up = ChatReducer.event(s, obj("""{"type":"patch","id":"n1","patch":{"kind":"gone","text":""}}"""))
        assertTrue(chatLogEntries(up).isEmpty())
        // A Claude that ended before its first turn: the notice does not stand above the ended one.
        val ended = ChatReducer.event(s, obj("""{"type":"exit","code":1}"""))
        assertTrue(chatLogEntries(ended).isEmpty())
        compose.setContent { CrundiTheme { ChatEntryView(s.visible.single(), "c1", emptySet(), object : EntryActions {}) } }
        compose.onNodeWithText(STARTING_CLAUDE).assertExists()
    }
}
