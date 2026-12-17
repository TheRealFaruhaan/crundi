package mv.obitech.crundi.ui.chats

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.ChatRef
import mv.obitech.crundi.api.ChatReducer
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.ChatIcon
import mv.obitech.crundi.api.model.ChatWaitingOn
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ResumableSession
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.jumpGroups
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneMenuBody
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.chipDot
import mv.obitech.crundi.ui.workbench.paneHead
import mv.obitech.crundi.ui.workbench.paneState
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * X's plug points on Android (build spec 3, 3.13 and 3.14): the homepool card
 * in the log and the wait line's press to it, "Icon…" in the chat's "…" and
 * the pane's, and the chat's icon before its title wherever the title shows.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class ChatIconPlacesTest {
    @get:Rule val compose = createComposeRule()

    private val history = CrundiJson.parseToJsonElement("""{"id":"c1","project":"crundi","status":"running","state":"working",
        "messages":[{"id":"h1","kind":"homepool","at":1765889995000,"requestId":"r1","req":{"kind":"software","name":"scraper","networks":["home"],"reason":"Needs a home address","project":"crundi"},
          "networks":[{"id":"home","name":"Home Wi-Fi"},{"id":"server","name":"Server"}],"status":"pending"},
          {"id":"h2","kind":"homepool","text":""}],"agents":[]}""") as JsonObject

    // ─── The homepool card (3.14) ───

    @Test fun aHomepoolRequestIsItsCardInTheLog() {
        val e = ChatReducer.history("c1", history).messages.first { it.id == "h1" }
        compose.setContent { CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { ChatEntryView(e, "c1", emptySet(), object : EntryActions {}) } } }
        compose.onNodeWithText("This chat asks for a software key “scraper”").assertIsDisplayed()
        compose.onNodeWithText("Approve").assertIsDisplayed()
        compose.onNodeWithText("Refuse").assertIsDisplayed()
    }

    @Test fun aHomepoolEntryWithoutItsRequestSaysWhereToAnswer() {
        val e = ChatReducer.history("c1", history).messages.first { it.id == "h2" }
        compose.setContent { CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { ChatEntryView(e, "c1", emptySet(), object : EntryActions {}) } } }
        compose.onNodeWithText(HOMEPOOL_FALLBACK).assertIsDisplayed()
    }

    @Test fun theWaitLineGoesToTheHomepoolCard() = runBlocking {
        val log = ChatLogControl()
        val got = async(start = CoroutineStart.UNDISPATCHED) { withTimeout(2_000) { log.asks.first() } }
        val w = ChatWaitingOn("homepool", "Waiting for you: homepool access", JsonObject(mapOf("entryId" to JsonPrimitive("h1"))))
        chatGoWaiting(w, object : ChatActions {}, log)
        assertEquals("h1", got.await())
    }

    // ─── Icon… (3.13) ───

    @Test fun theChatsSheetOffersIconOnlyWhereTheServerKeepsIcons() {
        val ui = ChatUi(ChatReducer.history("c1", history))
        var opened: ChatSheet? = null
        val a = object : ChatActions { override fun sheet(s: ChatSheet?) { opened = s } }
        assertFalse(chatMenuRows(ui, a).any { it.label == "Icon…" })
        val rows = chatMenuRows(ui.copy(iconsOk = true), a).map { it.label }
        assertEquals(rows.indexOf("Rename") + 1, rows.indexOf("Icon…"))
        chatMenuRows(ui.copy(iconsOk = true), a).first { it.label == "Icon…" }.onClick()
        assertEquals(ChatSheet.Icon, opened)
    }

    private fun pane(kind: String, icon: ChatIcon? = null) = Pane("p1", project = "crundi", title = "Kotlin client", kind = kind, icon = icon)

    private fun paneMenu(p: Pane, caps: Set<String>) {
        val s = FakeServices.default(FakeServices.shellData.copy(capabilities = caps))
        compose.setContent { CrundiTheme { CompositionLocalProvider(LocalAppServices provides s) { PaneMenuBody(PaneView.ofPane(p), PaneActions.None) } } }
    }

    @Test fun aChatPanesMenuOffersIcon() {
        paneMenu(pane("ui"), setOf(ChatsApi.Caps.ICONS))
        compose.onNodeWithText("Icon…").assertIsDisplayed()
    }

    @Test fun aTerminalPanesMenuOffersIconToo() {
        paneMenu(pane("terminal"), setOf(ChatsApi.Caps.ICONS))
        compose.onNodeWithText("Icon…").assertIsDisplayed()
    }

    @Test fun anOlderServersPaneMenuHasNoIcon() {
        paneMenu(pane("ui"), emptySet())
        assertTrue(compose.onAllNodes(androidx.compose.ui.test.hasText("Icon…")).fetchSemanticsNodes().isEmpty())
    }

    // ─── The icon before the title ───

    @Test fun aParkedPaneKeepsItsIcon() {
        val parked = pane("parked", ChatIcon("rocket")).copy(paneKind = "ui")
        assertEquals("rocket", paneHead(PaneView.ofPane(parked)).icon)
        // An icon the set does not draw is the kind's own.
        assertEquals("message-square", paneHead(PaneView.ofPane(pane("parked", ChatIcon("nope")).copy(paneKind = "ui"))).icon)
    }

    @Test fun theJumpListShowsAChatsIcon() {
        val g = jumpGroups(emptyList(), listOf(pane("ui", ChatIcon("bug")), pane("terminal").copy(id = "p2")), emptyList(), emptyList(), null, emptyList())
        val chats = g.first { it.name == "Chats" }.items
        assertEquals(listOf("bug", "terminal"), chats.map { it.icon })
    }

    @Test fun theChooserReadsTheIconOfTheChatThatLastHadIt() {
        val s = CrundiJson.decodeFromString(ResumableSession.serializer(), """{"id":"s1","title":"Kotlin client","icon":{"name":"rocket","color":""}}""")
        assertEquals("rocket", s.icon?.name)
        assertEquals(null, CrundiJson.decodeFromString(ResumableSession.serializer(), """{"id":"s1"}""").icon)
    }

    @Test fun theLiveCardReadsTheChatsIcon() {
        assertEquals("bug", ChatRef.from("srv", JSONObject("""{"id":"c1","title":"t","icon":{"name":"bug","color":""}}""")).chatIcon)
        // None, an unknown name, or an older server's push: nothing.
        assertEquals("", ChatRef.from("srv", JSONObject("""{"id":"c1","title":"t"}""")).chatIcon)
        assertEquals("", ChatRef.from("srv", JSONObject("""{"id":"c1","title":"t","icon":{"name":"nope"}}""")).chatIcon)
    }

    /** While it waits (3.2.6): "Needs input" when on the owner, "Waiting" on a task or the limit, no timer; the pane header, the chip and the chat's own header (the bubble's) agree. */
    @Test fun aWaitSaysNeedsInputWhenItIsOnYouAndWaitingOnATaskOrTheLimit() {
        val onYou = listOf("permission", "question", "plan", "homepool", "pc", "terminal")
        for (k in onYou + listOf("task", "limit")) {
            val w = ChatWaitingOn(k, "Waiting for something")
            val word = if (k in onYou) "Needs input" else "Waiting"
            val v = PaneView.ofPane(pane("ui").copy(agentState = "working", waitingOn = w))
            assertEquals(k, word, paneState(v)?.word)
            assertEquals(k, 0L, paneState(v)?.since)
            assertFalse(k, paneState(v)?.live == true)
            assertEquals(k, word, chipDot(v)?.word)
            assertEquals(k, word, chatHead(mv.obitech.crundi.api.model.AgentState.Working, exited = false, asleep = false, waking = false, waiting = w).word)
        }
    }
}
