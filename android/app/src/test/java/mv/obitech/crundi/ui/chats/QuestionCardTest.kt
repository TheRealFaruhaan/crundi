package mv.obitech.crundi.ui.chats

import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.semantics.SemanticsActions
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.ChatEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The question card (build spec 3, 3.2.4; 6.2 QuestionCardTest): keys 1 to 9
 * pick, Esc skips, a note picks without sending and goes with the answer,
 * several choices wait for Send, several questions go one by one with
 * "1 of 3" and Back, and the answered card is one line.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
@OptIn(ExperimentalTestApi::class)
class QuestionCardTest {
    @get:Rule val compose = createComposeRule()

    private fun obj(s: String): JsonObject = CrundiJson.parseToJsonElement(s).jsonObject

    private fun question(vararg qs: String, status: String = "pending", answered: String? = null) = ChatEntry(
        "q1", "question", status = status, input = obj("""{"questions":[${qs.joinToString(",")}]}"""),
        answeredInput = answered?.let(::obj),
    )

    private val first = """{"question":"Which should I do first?","header":"Order","multiSelect":false,"options":[
        {"label":"Write the restart test","description":"A chat is closed, Crundi restarts"},
        {"label":"Carry the long title","description":"It reads the same everywhere"},
        {"label":"Both","description":""}]}"""
    private val many = """{"question":"Which clients?","header":"Clients","multiSelect":true,"options":[
        {"label":"Web","description":""},{"label":"Android","description":""},{"label":"PC","description":""}]}"""

    /** What the card asked the chat to do. */
    private class Seen : EntryActions {
        var answers: Map<String, String>? = null
        var notes: Map<String, String> = emptyMap()
        var skipped = false
        override fun answer(e: ChatEntry, answers: Map<String, String>, notes: Map<String, String>) { this.answers = answers; this.notes = notes }
        override fun dismissQuestion(e: ChatEntry) { skipped = true }
    }

    private fun show(e: ChatEntry, seen: Seen = Seen()): Seen {
        compose.setContent { QuestionCard(e, seen) }
        return seen
    }

    @Test fun aKeyPicksThatOptionAndOneChoiceSendsAtOnce() {
        val seen = show(question(first))
        compose.onNodeWithTag("question-card").performSemanticsAction(SemanticsActions.RequestFocus)
        compose.onNodeWithTag("question-card").performKeyInput { pressKey(Key.Two) }
        compose.waitForIdle()
        assertEquals(mapOf("Which should I do first?" to "Carry the long title"), seen.answers)
    }

    @Test fun escSkipsAndAKeyPastTheOptionsDoesNothing() {
        val seen = show(question(first))
        compose.onNodeWithTag("question-card").performSemanticsAction(SemanticsActions.RequestFocus)
        compose.onNodeWithTag("question-card").performKeyInput { pressKey(Key.Seven) }
        compose.waitForIdle()
        assertNull(seen.answers)
        compose.onNodeWithTag("question-card").performKeyInput { pressKey(Key.Escape) }
        compose.waitForIdle()
        assertTrue(seen.skipped)
    }

    @Test fun keysAreTheFieldsWhileTypingSomethingElse() {
        val seen = show(question(first))
        compose.onNodeWithContentDescription("Something else").performTextInput("1")
        compose.onNodeWithTag("question-card").performKeyInput { pressKey(Key.One) }
        compose.waitForIdle()
        // Typed, not picked: nothing has gone, and the own words wait for Send.
        assertNull(seen.answers)
        compose.onNodeWithText("Send").performClick()
        compose.waitForIdle()
        assertEquals("1", seen.answers?.get("Which should I do first?")?.take(1))
    }

    @Test fun aNotePicksWithoutSendingAndGoesWithTheAnswer() {
        val seen = show(question(first))
        compose.onAllNodesWithContentDescriptionFirst("Add a note to this choice").performClick()
        compose.waitForIdle()
        assertNull("the note button never sends", seen.answers)
        compose.onAllNodes(androidx.compose.ui.test.hasSetTextAction())[0].performTextInput("for sorting")
        compose.onNodeWithText("Send").performClick()
        compose.waitForIdle()
        assertEquals(mapOf("Which should I do first?" to "Write the restart test"), seen.answers)
        assertEquals(mapOf("Which should I do first?" to "for sorting"), seen.notes)
    }

    @Test fun severalChoicesWaitForSend() {
        val seen = show(question(many))
        compose.onNodeWithText("Web").performClick()
        compose.onNodeWithText("PC").performClick()
        compose.waitForIdle()
        assertNull(seen.answers)
        compose.onNodeWithText("Send").performClick()
        compose.waitForIdle()
        assertEquals(mapOf("Which clients?" to "Web, PC"), seen.answers)
    }

    @Test fun severalQuestionsGoOneByOneWithBack() {
        val seen = show(question(first, many))
        compose.onNodeWithText("1 of 2").assertExistsNow()
        compose.onNodeWithText("Both").performClick()
        compose.waitForIdle()
        assertNull("the first answer moves to the next question", seen.answers)
        compose.onNodeWithText("2 of 2").assertExistsNow()
        compose.onNodeWithText("Back").performClick()
        compose.onNodeWithText("1 of 2").assertExistsNow()
        compose.onNodeWithText("Write the restart test").performClick()
        compose.onNodeWithText("Android").performClick()
        compose.onNodeWithText("Send").performClick()
        compose.waitForIdle()
        assertEquals(mapOf("Which should I do first?" to "Write the restart test", "Which clients?" to "Android"), seen.answers)
    }

    @Test fun anAnsweredCardIsOneLineWithItsNote() {
        show(question(first, status = "allowed", answered = """{"answers":{"Which should I do first?":"Both"},"annotations":{"Which should I do first?":{"notes":"for sorting"}}}"""))
        compose.onNodeWithText("Which should I do first?").assertExistsNow()
        compose.onNodeWithText("Both").assertExistsNow()
        compose.onNodeWithText("Note: for sorting").assertExistsNow()
        assertEquals(
            listOf(AnsweredLine("Which should I do first?", "Both", "for sorting")),
            answeredLines(question(first, status = "allowed", answered = """{"answers":{"Which should I do first?":"Both"},"annotations":{"Which should I do first?":{"notes":"for sorting"}}}""")),
        )
    }

    @Test fun aSkippedCardSaysSo() {
        assertEquals("Skipped", answeredLines(question(first, status = "denied")).single().answer)
    }

    @Test fun anOrphanedCardSaysWhyAndHasNoSkip() {
        show(question(first, status = "unanswered"))
        compose.onNodeWithText("This question outlived the session that asked it. Answering sends your choice as a message.").assertExistsNow()
        assertEquals(0, compose.onAllNodesWithTextCount("Skip"))
    }

    private fun androidx.compose.ui.test.SemanticsNodeInteraction.assertExistsNow() = assertExists()
    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithContentDescriptionFirst(d: String) =
        onAllNodes(androidx.compose.ui.test.hasContentDescription(d))[0]
    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTextCount(t: String) =
        onAllNodes(androidx.compose.ui.test.hasText(t)).fetchSemanticsNodes().size
}
