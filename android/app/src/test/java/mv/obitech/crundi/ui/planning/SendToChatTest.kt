package mv.obitech.crundi.ui.planning

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.SseFrame
import mv.obitech.crundi.api.model.NoteBlock
import mv.obitech.crundi.api.model.NotePage
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.nav.Navigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** Send to a chat (the web's notesChats): a parked chat is there and says why it takes nothing; without a chat the item itself does. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
class SendToChatTest {
    @get:Rule val compose = createComposeRule()

    private val open = Pane("c1", "crundi", title = "Release notes", order = 2)
    private val parked = Pane("p1", "Crundi", title = "Old work", kind = "parked", paneKind = "ui", order = 1)
    private val others = listOf(Pane("t1", "crundi", kind = "terminal"), Pane("p2", "crundi", kind = "parked", paneKind = "terminal"), Pane("c9", "ledger", title = "Elsewhere"))

    @Test fun theProjectsChatsAndWhyOneTakesNothing() {
        val st = ServerState(terminals = others + open + parked)
        assertEquals(listOf("p1", "c1"), SendToChat.chats(st, "crundi")!!.map { it.id })
        assertEquals(listOf("Resume this pane first", null), SendToChat.items(SendToChat.chats(st, "crundi")!!) {}.map { it.why })
        assertNull(SendToChat.why(st, "crundi"))
        assertEquals("This project has no chat open", SendToChat.why(ServerState(terminals = others), "crundi"))
        // A parked one alone can still be chosen to see why; before the state is known nothing is said.
        assertNull(SendToChat.why(ServerState(terminals = listOf(parked)), "crundi")); assertNull(SendToChat.why(null, "crundi"))
    }

    private fun show(state: String, http: FakeTransport = FakeTransport(), content: @Composable () -> Unit) {
        http.initialEvents.add(SseFrame("state", state))
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(FakeServices.shellData, http), LocalNavigator provides Navigator(rememberNavController())) { DsTheme { content() } }
        }
    }

    @Test fun aParkedChatIsGreyedInTheSheet() {
        var done = 0
        show("""{"terminals":[{"id":"p1","project":"crundi","title":"Old work","kind":"parked","paneKind":"ui"},{"id":"c1","project":"crundi","title":"Release notes","kind":"ui"}]}""") { SendToChatSheet("crundi", "words", "\n\n") { done++ } }
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("Old work")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Resume this pane first", useUnmergedTree = true).assertIsDisplayed()
        compose.onNode(hasText("Old work")).assertIsNotEnabled()
        compose.onNodeWithText("Release notes").assertIsDisplayed()
        compose.runOnIdle { assertEquals(0, done) }
    }

    private val page = NotePage("n1", "Plan", blocks = listOf(NoteBlock("b1", "p", "Ship it")))

    @Test fun withoutAChatTheBlocksItemSaysWhy() {
        val ed = NoteEditor(page).apply { focus("b1") }
        var sent = 0
        compose.setContent { NotePageScreen(Load.Ready(ed), hooks = NotePageHooks(onSend = { sent++ }, sendWhy = { SendToChat.NONE })) }
        compose.onNodeWithContentDescription("Block actions").performClick()
        compose.onNodeWithText("This project has no chat open", useUnmergedTree = true).assertExists()
        compose.onNode(hasText("Send to a chat")).assertIsNotEnabled()
        compose.runOnIdle { assertEquals(0, sent) }
    }

    @Test fun anIdeaOfNoProjectNeedsAnyChat() {
        val homes = SendToChat.homes(ServerState(terminals = others))
        assertEquals("This project has no chat open", SendToChat.whyAmong(homes, "crundi")); assertNull(SendToChat.whyAmong(homes, "Ledger"))
        assertNull(SendToChat.whyAmong(homes, null)); assertEquals("No chat is open", SendToChat.whyAmong(emptySet(), null)); assertNull(SendToChat.whyAmong(null, "crundi"))
    }

    /** The Mindmap's item, as the server's chats come and go. */
    @Test fun withoutAChatTheIdeasItemSaysWhy() {
        val http = FakeTransport().on("GET /api/mindmap", """{"ok":true,"mindmap":{"nodes":[{"id":"mm1","text":"Login flow","project":"crundi","effectiveProject":"crundi"}]}}""")
        MindMapFocus.pending = "mm1"
        show("""{"terminals":[{"id":"c9","project":"ledger","title":"Elsewhere","kind":"ui"}]}""", http) { MindMapRoute() }
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Login flow")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithContentDescription("Details").performClick()
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("This project has no chat open"), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(hasText("Send to a chat")).assertIsNotEnabled()
        http.pushEvent("state", """{"terminals":[{"id":"c1","project":"crundi","title":"Release notes","kind":"ui"}]}""")
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("This project has no chat open"), useUnmergedTree = true).fetchSemanticsNodes().isEmpty() }
        compose.onNode(hasText("Send to a chat")).assertIsEnabled()
    }
}
