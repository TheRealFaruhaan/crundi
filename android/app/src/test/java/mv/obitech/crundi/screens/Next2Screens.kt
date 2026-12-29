package mv.obitech.crundi.screens

import mv.obitech.crundi.api.InboxLast
import mv.obitech.crundi.api.InboxThread
import mv.obitech.crundi.api.InboxThreadList
import mv.obitech.crundi.api.InboxThreads
import mv.obitech.crundi.api.KidScreen
import mv.obitech.crundi.api.KidStatus
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatFold
import mv.obitech.crundi.ui.chats.ChatMenuOverlay
import mv.obitech.crundi.ui.chats.ChatMenuRow
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.inbox.InboxThreadsEvents
import mv.obitech.crundi.ui.inbox.InboxThreadsScreen
import mv.obitech.crundi.ui.inbox.InboxThreadsUi
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.voice.KidCard
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The pictures of run next-2 (docs/build/next-2.md; copied to docs/build/next-2-shots/android/): a factory's long
 * prompt folded and open (C), the Inbox with its close (A), the bubble's chat menu at a bubble's size (B), the
 * parent's kid card saying where the kid screen is (D), and a tall sheet of the chat's at a bubble's size with its
 * strip of scrim above and its x (F27).
 */
class Next2Screens : ScreenshotTest() {
    private val now = FixedClock.NOW
    private val none = object : ChatActions {}

    private val prompt = (listOf("You are the Web and server builder in a factory run of the project crundi.", "") +
        (1..30).map { "Rule $it: read docs/build/next-runs.md and keep to it, build in few well-filled goes, and test what you changed." }).joinToString("\n")

    private val chat = ChatState(
        "next2", loaded = true, project = "crundi", title = "Web and server builder", status = "running", model = "opus",
        messages = listOf(
            ChatEntry("p1", "user", text = prompt, by = "system", at = now - 10 * 60_000L),
            ChatEntry("a1", "assistant-text", text = "Read the plan and the rules. Starting with the server's part.", at = now - 9 * 60_000L),
            ChatEntry("u2", "user", text = "Good. Tell me when D is done.", at = now - 60_000L),
        ),
        state = AgentState.Idle,
    )

    @Test fun foldedPrompt() { onPhone(); shoot("next2-fold-folded-390") { ChatScreen(ChatUi(chat), none) } }
    @Test fun openPrompt() { onPhone(1400); shoot("next2-fold-open-390") { ChatScreen(ChatUi(chat, open = setOf(ChatFold.key("p1"))), none) } }

    @Test fun inboxWithItsClose() {
        onPhone()
        val threads = InboxThreadList().loaded(InboxThreads(listOf(
            InboxThread("chat:c1", "chat", "Ship the inbox", "crundi", "crundi", "c1", InboxLast("i7", now - 2 * 60_000L, "permission", "Allow Bash: npm run deploy?"), unread = 2, count = 9),
            InboxThread("cru", "cru", "Cru", "", last = InboxLast("i5", now - 48 * 60_000L, "report", "What happened today"), count = 31),
        ), unread = 2))
        shoot("next2-inbox-close-390") { InboxThreadsScreen(InboxThreadsUi(threads), InboxThreadsEvents(onClose = {}), now = now) }
    }

    @Test @Config(qualifiers = "w320dp-h420dp") fun bubbleMenu() = shoot("next2-bubble-menu-320x420") {
        ChatMenuOverlay("Web and server builder", listOf(
            ChatMenuRow("Runs on farhan-RP-15", "", info = true) {},
            ChatMenuRow("Show the plan", "list") {},
            ChatMenuRow("Secrets for this chat", "key") {},
            ChatMenuRow("Text size", "type", value = "13 px", sub = { "Text size" to emptyList() }) {},
            ChatMenuRow("Scheduled messages", "clock") {},
            ChatMenuRow("Enter sends", "corner-down-left", switch = true, stay = true) {},
            ChatMenuRow("Copy session id", "copy", value = "1a2b3c4d") {},
            ChatMenuRow("Rename", "pencil") {},
            ChatMenuRow("Ask on the side", "message-square") {},
            ChatMenuRow("Open in Crundi", "external-link") {},
            ChatMenuRow("Put the bubble away", "minimize") {},
            ChatMenuRow("Close chat", "x", danger = true) {},
        )) {}
    }

    @Test @Config(qualifiers = "w320dp-h420dp") fun bubbleTallSheet() = shoot("next2-bubble-tall-sheet-320x420") {
        DsDialog({}, "Secrets for this chat", phone = true) {
            listOf("OPENAI_API_KEY", "GITHUB_TOKEN", "STRIPE_SECRET", "SENTRY_DSN", "DATABASE_URL", "SMTP_PASSWORD", "S3_SECRET_KEY", "MAPBOX_TOKEN")
                .forEach { DsSheetRow("key", it, {}) }
        }
    }

    @Test fun kidCardSaysWhere() {
        onPhone(300)
        shoot("next2-kid-card-pc-390") { KidCard(KidStatus(on = true, since = now - 12 * 60_000L, pinSet = true, playing = "Letters", screen = KidScreen("pg1", "farhan-RP-15", "pc")), now = now) }
    }
    @Test fun kidCardInABrowser() {
        onPhone(300)
        shoot("next2-kid-card-web-390") { KidCard(KidStatus(on = true, since = now - 3 * 60_000L, pinSet = true, screen = KidScreen("", "", "web")), now = now) }
    }
}
