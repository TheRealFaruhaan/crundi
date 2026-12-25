package mv.obitech.crundi.screens

import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.ChatRecap
import mv.obitech.crundi.api.model.ChatSuggestion
import mv.obitech.crundi.api.model.ChatWaitingOn
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import mv.obitech.crundi.ui.shell.Host
import org.junit.Rule
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The owner's second try: a long chat at its end with a suggestion lying over
 * the transcript (issue 11 reopened: the text runs on behind and beside the
 * chip to the composer), and code blocks as the web's, with and without a
 * language (issue 14: no header band, Copy over the top right corner).
 */
class OwnerFix2Screens : ScreenshotTest() {
    @get:Rule val compose = createComposeRule()
    private val none = object : ChatActions {}

    /** As shoot(), but once the screen has settled: the log moves clear of the band after the band is measured. */
    private fun settled(name: String, content: @Composable () -> Unit) {
        compose.setContent { Frame(FakeServices.default(), Host.None, content) }
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/outputs/screens/$name.png")
    }
    private val now = FixedClock.NOW

    private val chat = ChatState(
        "ownerfix2", loaded = true, project = "crundi", title = "Long chat", status = "running", model = "opus",
        messages = (1..6).flatMap { i ->
            listOf(
                ChatEntry("u$i", "user", text = "Step $i: what is left on the build?", at = now - (40 - i) * 60_000L),
                ChatEntry("a$i", "assistant-text", text = "Step $i is done. The notes are read, the tests ran and the pictures are written; the next step starts from the same folder so nothing is built twice.", at = now - (39 - i) * 60_000L),
            )
        } + listOf(
            ChatEntry("u7", "user", text = "Show me the commands.", at = now - 120_000),
            ChatEntry("a7", "assistant-text", text = "Without a language:\n\n```\nnpm run check\nflock /tmp/crundi-build.lock ./gradlew --no-daemon testPlayDebugUnitTest\n```\n\nAnd with one:\n\n```kotlin\nval PullThreshold = 112.dp\n```\n\nBoth copy from the corner.", at = now - 60_000),
        ),
        state = AgentState.Idle,
        suggestion = ChatSuggestion("Now run the same on Windows and tell me what differs"),
    )

    @Test fun phone() = settled("owner-fix2-suggestion-over-log") { ChatScreen(ChatUi(chat), none) }
    @Test @Config(qualifiers = Chat3CardScreens.TABLET) fun tablet() = settled("owner-fix2-suggestion-over-log-tablet") { ChatScreen(ChatUi(chat), none) }
    @Test @Config(qualifiers = Chat3CardScreens.TABLET) fun pane() = settled("owner-fix2-suggestion-over-log-pane") { ChatScreen(ChatUi(chat, inPane = true), none) }

    /** The whole band as the web settled it: recap and suggestion over the transcript's foot, the wait line in flow under it. */
    @Test fun band() = settled("owner-fix2-band") {
        val c = chat.copy(
            recap = ChatRecap("Six steps are done and the commands are listed; the suggestion asks for Windows next.", at = now - 60_000, why = "idle"),
            waitingOn = ChatWaitingOn("permission", "Waiting for you: allow `npm test -- --grep chat`"),
            state = AgentState.Waiting,
        )
        ChatScreen(ChatUi(c, recapOk = true), none)
    }
}
