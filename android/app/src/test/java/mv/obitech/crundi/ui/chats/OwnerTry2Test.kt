package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.ChatSuggestion
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.components.CodeBlock
import mv.obitech.crundi.ui.components.LocalCodeFill
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** The owner's second try: the suggestion over the transcript (issue 11 reopened) and the chat's code block (issue 14). */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
class OwnerTry2Test {
    @get:Rule val compose = createComposeRule()

    private val chat = ChatState(
        "try2", loaded = true, project = "crundi", title = "Long chat", status = "running", model = "opus",
        messages = (1..14).flatMap { i ->
            listOf(
                ChatEntry("u$i", "user", text = "Question number $i about the build"),
                ChatEntry("a$i", "assistant-text", text = "Answer number $i: the build reads the notes, runs the tests and writes the pictures."),
            )
        },
        state = AgentState.Idle,
        suggestion = ChatSuggestion("Run the tests on Windows too"),
    )

    // Issue 11: the chip lies over the log's bottom (the log runs on behind it to the composer), and the last
    // message, at the log's end, stands clear above it.
    @Test fun theSuggestionLiesOverTheTranscript() {
        compose.setContent {
            CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { ChatScreen(ChatUi(chat), object : ChatActions {}) } }
        }
        compose.waitForIdle()
        val log = compose.onNodeWithTag("chat-log-area").fetchSemanticsNode().boundsInRoot
        val band = compose.onNodeWithTag("chat-sug").fetchSemanticsNode().boundsInRoot
        val last = compose.onNodeWithText("Answer number 14", substring = true).fetchSemanticsNode().boundsInRoot
        assertTrue("the band is inside the log's area: $band in $log", band.top >= log.top && band.bottom <= log.bottom + 0.5f)
        assertEquals("the log runs to the band's foot", log.bottom, band.bottom + with(compose.density) { 4.dp.toPx() }, 1f)
        assertTrue("the last message clears the chip: $last over $band", last.bottom <= band.top + 0.5f)
    }

    // Issue 14: in the chat, a block with no language (or with one) has no header band: the code starts 8 from the
    // block's top, and Copy sits over its top right corner, 6 in. Nothing names the language.
    @Test fun aChatCodeBlockHasNoHeader() {
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalCodeFill provides DsColors.Bg1) {
                    Box(Modifier.width(320.dp)) { CodeBlock("npm run check", Modifier) }
                }
            }
        }
        val dp = compose.density.density
        val copy = compose.onNodeWithTag("code-copy").fetchSemanticsNode().boundsInRoot
        val code = compose.onNodeWithText("npm run check").fetchSemanticsNode().boundsInRoot
        assertEquals(6f, copy.top / dp, 1f)
        assertEquals(320f - 6f, copy.right / dp, 1f)
        assertEquals("no band over the code", 8f, code.top / dp, 1.5f)
    }

    @Test fun aChatCodeBlockNamesNoLanguage() {
        compose.setContent {
            CrundiTheme { CompositionLocalProvider(LocalCodeFill provides DsColors.Bg1) { CodeBlock("val x = 1", Modifier, language = "kotlin") } }
        }
        compose.onAllNodesWithText("kotlin").assertCountEquals(0)
    }

    // F129: the band coming moves only a reader at the very end (the web's stickBottom); scrolled up a little, the
    // reader's place stays where it was.
    private fun liveChat(): androidx.compose.runtime.MutableState<ChatState> {
        val state = androidx.compose.runtime.mutableStateOf(chat.copy(suggestion = null))
        compose.setContent {
            CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { ChatScreen(ChatUi(state.value), object : ChatActions {}) } }
        }
        compose.waitForIdle()
        return state
    }

    @Test fun theBandComingMovesAReaderAtTheEnd() {
        val state = liveChat()
        state.value = chat
        compose.waitForIdle()
        val band = compose.onNodeWithTag("chat-sug").fetchSemanticsNode().boundsInRoot
        val last = compose.onNodeWithText("Answer number 14", substring = true).fetchSemanticsNode().boundsInRoot
        assertTrue("the last message clears the chip: $last over $band", last.bottom <= band.top + 0.5f)
    }

    @Test fun theBandComingLeavesAReaderScrolledUpALittle() {
        val state = liveChat()
        // Up a little: a slow drag of 40 dp, well short of the jump button's "far".
        compose.onNodeWithTag("chat-log-area").performTouchInput {
            val y = center.y
            down(androidx.compose.ui.geometry.Offset(center.x, y))
            repeat(10) { moveBy(androidx.compose.ui.geometry.Offset(0f, 4.dp.toPx())) }
            up()
        }
        compose.waitForIdle()
        val before = compose.onNodeWithText("Answer number 13", substring = true).fetchSemanticsNode().boundsInRoot
        state.value = chat
        compose.waitForIdle()
        val after = compose.onNodeWithText("Answer number 13", substring = true).fetchSemanticsNode().boundsInRoot
        assertEquals("not moved: $before then $after", before.top, after.top, 1f)
    }
}
