package mv.obitech.crundi.screens

import androidx.compose.runtime.CompositionLocalProvider
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatRecap
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.ChatSuggestion
import mv.obitech.crundi.api.model.ChatWaitingOn
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.chats.LocalChatPullPreview
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The owner's try (shared/owner-try-issues.md), one chat with every piece it
 * named: the ground Bg0 with code on Bg1 (9; Bg1 with code on Bg0 in a wide
 * pane), tool rows and groups with no rail, on the text's edge (7), the recap
 * (3), the suggestion chip (4b, 11) and the wait line (6) inside the
 * composer's margins, and the pull ring under the log, apart from the chip.
 */
class OwnerFixChatScreens : ScreenshotTest() {
    private val none = object : ChatActions {}
    private fun obj(s: String): JsonObject = CrundiJson.parseToJsonElement(s).jsonObject
    private val now = FixedClock.NOW
    private fun tool(id: String, name: String, input: String, group: String = "", summary: String = "") =
        ChatEntry(id, "tool", toolUseId = "tu_$id", name = name, input = obj(input), result = "ok", status = "done", at = now - 600_000, group = group, groupSummary = summary)

    private val chat = ChatState(
        "ownerfix", loaded = true, project = "crundi", title = "Speak it", status = "running", model = "opus",
        messages = listOf(
            ChatEntry("u1", "user", text = "Read the build notes aloud, then search the repo for the old pull threshold.", at = now - 900_000),
            ChatEntry("a1", "assistant-text", text = "The threshold sits in `DsDimens`:\n\n```kotlin\nval PullThreshold = 112.dp // drag distance only, the open height is unchanged\n```\n\nI'll load the speak tool first.", at = now - 880_000),
            tool("s1", "ToolSearch", """{"query":"select:speak"}""", group = "g1", summary = "Loaded speak tool"),
            tool("s2", "ToolSearch", """{"query":"speak"}""", group = "g1", summary = "Loaded speak tool"),
            ChatEntry("p1", "permission", toolName = "Speak", status = "allowed", at = now - 700_000),
            ChatEntry("p2", "permission", toolName = "Bash", status = "denied", at = now - 650_000),
            tool("r1", "Read", """{"file_path":"android/app/src/main/java/mv/obitech/crundi/ui/theme/DsDimens.kt"}"""),
            ChatEntry("a2", "assistant-text", text = "Done. The pull now takes a longer drag before it opens.", at = now - 500_000),
        ),
        state = AgentState.Waiting,
        suggestion = ChatSuggestion("Now check the same on the compact chat page and the PC client, and tell me what differs"),
        recap = ChatRecap("You asked for the build notes read aloud; Speak was allowed and Bash denied. The pull threshold is now 112.", at = now - 60_000, why = "idle"),
        waitingOn = ChatWaitingOn("permission", "Waiting for you: allow `npm test -- --grep chat`"),
    )
    private fun ui(pane: Boolean = false) = ChatUi(chat, recapOk = true, asideOk = true, inPane = pane)

    @Test fun phone() = shoot("owner-fix-chat") { ChatScreen(ui(), none) }
    @Test @Config(qualifiers = Chat3CardScreens.TABLET) fun tablet() = shoot("owner-fix-chat-tablet") { ChatScreen(ui(), none) }
    @Test @Config(qualifiers = Chat3CardScreens.TABLET) fun pane() = shoot("owner-fix-chat-pane") { ChatScreen(ui(pane = true), none) }

    /** The pull ring two thirds round, under the log: the chip stays clear of it. */
    @Test fun pull() = shoot("owner-fix-pull") { CompositionLocalProvider(LocalChatPullPreview provides 0.66f) { ChatScreen(ui(), none) } }

    /** The open group: its calls under the head, the head still on the text's edge. */
    @Test fun groupOpen() = shoot("owner-fix-group-open") { ChatScreen(ui().copy(open = setOf("g:s1")), none) }
}
