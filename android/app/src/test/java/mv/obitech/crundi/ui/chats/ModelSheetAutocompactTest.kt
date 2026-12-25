package mv.obitech.crundi.ui.chats

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.model.ChatContext
import mv.obitech.crundi.api.model.ChatModel
import mv.obitech.crundi.api.model.ChatSettingChange
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.ui.ds.DsContext
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The model menu's Auto-compact row (build spec 4, 3.5, D4; 6.2's
 * ModelSheetAutocompactTest): its value from what Claude Code runs the chat
 * with, the words, "From the end of this turn", the unavailable cases and an
 * older server's row, as the web's model menu says them.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class ModelSheetAutocompactTest {
    @get:Rule val compose = createComposeRule()

    private val phase3 = setOf(ChatsApi.Caps.MODELS, ChatsApi.Caps.EFFORT, ChatsApi.Caps.ULTRACODE, ChatsApi.Caps.AUTOCOMPACT, ChatsApi.Caps.CONTEXT)
    private val models = listOf(
        ChatModel("fable", "claude-fable-5-2", "Fable 5.2", window = 1_000_000),
        ChatModel("opus", "claude-opus-5-5", "Opus 5.5", window = 1_000_000),
        ChatModel("haiku", "claude-haiku-4-5-20251001", "Haiku 4.5", window = 200_000),
    )
    private val live = ComposerInfo(
        caps = phase3 + ChatsApi.Caps.AUTOCOMPACT_LIVE, model = "opus", modelId = "claude-opus-5-5", models = models, effort = "high",
        context = ChatContext(272_200, 1_000_000, 967_000, max = 1_000_000, source = "model-default"),
    )
    private val sized = live.copy(context = ChatContext(272_200, 1_000_000, 267_000, max = 300_000, source = "settings"))

    // ─── Words ───

    @Test fun theValueIsWhatClaudeCodeRunsTheChatWith() {
        assertEquals("auto", AutocompactWords.current(live)); assertEquals("Auto", AutocompactWords.value(live))
        assertEquals("300000", AutocompactWords.current(sized)); assertEquals("300k", AutocompactWords.value(sized))
        assertEquals("auto", AutocompactWords.current(live.copy(context = ChatContext(1, 1_000_000, 367_000, max = 400_000, source = "experiment"))))
        // A pick held for the end of the turn shows as the value.
        assertEquals("400k", AutocompactWords.value(sized.copy(pendingAutocompact = "400000")))
        // Not known yet: no value.
        assertNull(AutocompactWords.value(live.copy(context = null)))
        assertNull(AutocompactWords.value(live.copy(context = ChatContext(10, 1_000_000, 400_000))))
    }

    @Test fun theDescriptionNamesTheModelOrSaysFromTheEndOfThisTurn() {
        assertEquals("Claude Code's setting for every Opus 5.5 chat", AutocompactWords.description(live, "Opus 5.5", busy = false))
        assertEquals("From the end of this turn", AutocompactWords.description(live, "Opus 5.5", busy = true))
        assertEquals("From the end of this turn", AutocompactWords.description(live.copy(pendingAutocompact = "auto"), "Opus 5.5", busy = false))
        assertEquals("Applies now, and becomes Claude Code's setting for every Opus 5.5 chat and terminal", AutocompactWords.note("Opus 5.5"))
    }

    @Test fun unavailableSaysWhy() {
        assertNull(AutocompactWords.unavailable(live))
        assertEquals("Only the owner can change this", AutocompactWords.unavailable(live.copy(owner = false)))
        assertEquals("Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW", AutocompactWords.unavailable(live.copy(context = live.context!!.copy(source = "env"))))
        assertEquals("This server does not support it", AutocompactWords.unavailable(live.copy(caps = emptySet())))
        assertEquals("This chat has ended", AutocompactWords.unavailable(live.copy(ended = true)))
        // The web's order: the owner first, then the environment variable, then an ended chat.
        assertEquals("Only the owner can change this", AutocompactWords.unavailable(live.copy(owner = false, ended = true)))
        // Phase 3's server: today's row, a collaborator included.
        assertNull(AutocompactWords.unavailable(live.copy(caps = phase3, owner = false)))
    }

    @Test fun theSizesFitTheWindowWithTheChatsOwnPutInPlace() {
        assertEquals(listOf(200_000L), AutocompactWords.sizes(200_000, "auto"))
        assertEquals(ChatsApi.AUTOCOMPACT_SIZES, AutocompactWords.sizes(1_000_000, "300000"))
        assertEquals(listOf(200_000L, 250_000L, 300_000L, 400_000L, 600_000L, 800_000L, 1_000_000L), AutocompactWords.sizes(1_000_000, "250000"))
    }

    @Test fun aSizeUnderTheConversationCompactsOnTheNextMessage() {
        val c = ChatContext(272_200, 1_000_000, 267_000, max = 300_000, source = "settings")   // a buffer of 33k
        assertEquals("Compacts on the next message", AutocompactWords.sizeNote(200_000, c))
        assertEquals("Compacts on the next message", AutocompactWords.sizeNote(300_000, c))
        assertNull(AutocompactWords.sizeNote(400_000, c))
        assertNull(AutocompactWords.sizeNote(200_000, ChatContext(0, 1_000_000, 0)))
    }

    @Test fun aHeldPickLastsUntilTheChatsSeqMoves() {
        val chat = ChatState("c1", autocompactSeq = 3)
        val ui = ComposerUi(pendingAutocompact = "300000", pendingAutocompactSeq = 3)
        assertEquals("300000", AutocompactWords.pending(chat, ui))
        assertEquals("", AutocompactWords.pending(chat.copy(autocompactSeq = 4), ui))
        // The server's own wins.
        assertEquals("auto", AutocompactWords.pending(chat.copy(pendingAutocompact = "auto"), ui))
    }

    /** F73: a typed /autocompact held for the turn's end: its row and the model row's held size, until the seq moves. */
    @Test fun aHeldTypedCommandShowsItsRowAndSizeUntilItsMeta() {
        val r = mv.obitech.crundi.api.CrundiJson.decodeFromString(mv.obitech.crundi.api.model.SendResult.serializer(),
            """{"ok":true,"injected":false,"uuid":"u1","command":"autocompact","from":"turn-end","autocompact":500000,"text":"/autocompact 500k"}""")
        assertEquals(true, r.held)
        assertEquals(false, r.waits(wasBusy = true))
        val chat = ChatState("c1", autocompactSeq = 7)
        val ui = HeldCommand.held(ComposerUi(), r, "/autocompact 500k", chat.autocompactSeq)
        assertEquals("/autocompact 500k", AutocompactWords.held(chat, ui))
        assertEquals("500000", AutocompactWords.pending(chat, ui))
        // The command's meta (context and autocompact) or the chat's exit moves the seq: both go.
        assertEquals("", AutocompactWords.held(chat.copy(autocompactSeq = 8), ui))
        assertEquals("", AutocompactWords.pending(chat.copy(autocompactSeq = 8), ui))
        // A size Crundi could not read: the row, the menu's value left as it is; an answer without its text: the text typed.
        val unread = r.copy(autocompact = kotlinx.serialization.json.JsonPrimitive(""), text = "")
        val ui2 = HeldCommand.held(ComposerUi(), unread, "/autocompact 3 bananas", 7)
        assertEquals("/autocompact 3 bananas", AutocompactWords.held(chat, ui2))
        assertEquals("", AutocompactWords.pending(chat, ui2))
        // Not held (idle, "now"), a message, an older server: no row.
        assertEquals(false, r.copy(from = "now").held)
        assertEquals(false, mv.obitech.crundi.api.model.SendResult(injected = true).held)
    }

    @Test fun theHeldRowIsDrawnAboveTheBoxAndTheModelRowSaysWhen() {
        compose.setContent { DsTheme { Composer("", object : ComposerActions {}, info = live.copy(pendingAutocompact = "500000"), busy = true, held = "/autocompact 500k") } }
        compose.onNodeWithText(HeldWords.HEAD).assertIsDisplayed()
        compose.onNodeWithText("/autocompact 500k").assertIsDisplayed()
        compose.onNodeWithText(HeldWords.HINT).assertIsDisplayed()
    }

    @Test fun theModelRowShowsTheHeldSize() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.Model, live.copy(pendingAutocompact = "500000"), phone = true, busy = true) } }
        compose.onNodeWithText("From the end of this turn").assertIsDisplayed()
        compose.onNodeWithText("500k").assertIsDisplayed()
    }

    /** F74: a refused command keeps the server's words as they are (full stop and all); anything else is today's. */
    @Test fun aRefusedCommandSaysTheServersWords() = kotlinx.coroutines.runBlocking {
        val words = "This chat’s Claude Code has no /autocompact. Update Claude Code where the chat runs."
        val t = mv.obitech.crundi.api.FakeTransport().on("POST /api/ui-sessions/c1/send", """{"ok":false,"status":409,"error":"$words","command":"autocompact"}""", status = 409)
        val c = mv.obitech.crundi.api.CrundiClient(t).chats
        val e = runCatching { c.send("c1", "/autocompact 500k") }.exceptionOrNull()!!
        assertEquals(words, HeldCommand.refusal(e))
        t.on("POST /api/ui-sessions/c1/send", """{"ok":false,"error":"Claude Code is still starting. Try again in a moment.","command":"autocompact"}""")
        assertEquals("Claude Code is still starting. Try again in a moment.", HeldCommand.refusal(runCatching { c.send("c1", "/autocompact") }.exceptionOrNull()!!))
        // An older server's refusal (no command), or no answer at all: the usual "The message did not go".
        t.on("POST /api/ui-sessions/c1/send", """{"ok":false,"error":"No session"}""", status = 409)
        assertNull(HeldCommand.refusal(runCatching { c.send("c1", "hi") }.exceptionOrNull()!!))
        assertNull(HeldCommand.refusal(mv.obitech.crundi.api.ApiException(0, "offline")))
    }

    @Test fun theNoticeIsClaudeCodesReplyOrWhenItApplies() {
        assertEquals("Auto-compact window for Opus 5.5 set to 300k tokens", AutocompactWords.answered(ChatSettingChange("300000", from = "now", said = "Auto-compact window for Opus 5.5 set to 300k tokens")))
        assertEquals("Auto-compact 300k from the end of this turn", AutocompactWords.answered(ChatSettingChange("300000", from = "turn-end")))
        assertEquals("Auto-compact Auto from the next start", AutocompactWords.answered(ChatSettingChange("auto", from = "next-start")))
        // Its first line only, as the web's toast.
        assertEquals("Auto-compact window for Haiku 5.5: auto (400k tokens)", AutocompactWords.answered(ChatSettingChange("auto", from = "now", said = "Auto-compact window for Haiku 5.5: auto (400k tokens)\nAuto lets Claude Code choose.")))
    }

    @Test fun theMetersTitleSaysClaudeCodeRaisedIt() {
        assertEquals("Context: 136.0k of 1M, auto-compact at 367k, raised by Claude Code from 200k", DsContext.title(136_000, 1_000_000, 367_000, 200_000))
        assertEquals("Context: 136.0k of 1M, auto-compact at 367k", DsContext.title(136_000, 1_000_000, 367_000))
    }

    // ─── Drawn ───

    @Test fun theRowShowsTheLiveValueAndTheModelsSetting() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.Model, sized, phone = true) } }
        compose.onNodeWithText("Auto-compact").assertIsDisplayed()
        compose.onNodeWithText("Claude Code's setting for every Opus 5.5 chat").assertIsDisplayed()
        compose.onNodeWithText("300k").assertIsDisplayed()
        compose.onAllNodesWithText("From the next start").assertCountEquals(0)
    }

    @Test fun whileWorkingTheRowSaysFromTheEndOfThisTurn() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.Model, live, phone = true, busy = true) } }
        compose.onNodeWithText("From the end of this turn").assertIsDisplayed()
    }

    @Test fun anOlderServerKeepsTodaysRow() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.Model, live.copy(caps = phase3, autocompact = "400000"), phone = true) } }
        compose.onNodeWithText("From the next start").assertIsDisplayed()
        compose.onNodeWithText("400k").assertIsDisplayed()
    }

    @Test fun theSizesSayWhatTheyDoAndTheCurrentIsTicked() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.Autocompact, sized, phone = true) } }
        // The closing note sits under "‹ Model" and the sizes, below the test window's fold.
        compose.onNodeWithText("Applies now, and becomes Claude Code's setting for every Opus 5.5 chat and terminal").assertExists()
        // 200k only: 300k is the current size, not a change.
        compose.onAllNodesWithText("Compacts on the next message").assertCountEquals(1)
        compose.onNodeWithText("Auto").assertIsDisplayed()
    }

    @Test fun theSizesAndTheLevelsHaveAWayBackToModel() {
        var to: ComposerMenu? = null
        val actions = object : ComposerActions { override fun composerMenu(menu: ComposerMenu?) { to = menu } }
        compose.setContent { DsTheme { ModelMenu(ComposerMenu.Autocompact, sized, false, actions, {}, inPlace = true, phone = true) } }
        compose.onNodeWithText(BACK_TO_MODEL).performClick()
        assertEquals(ComposerMenu.Model, to)
    }

    @Test fun theEffortLevelsHaveTheBackRowToo() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.Effort, sized, phone = false) } }
        compose.onNodeWithText(BACK_TO_MODEL).assertIsDisplayed()
    }

    @Test fun theSizeInUseIsNoChange() {
        val picked = ArrayList<String>()
        val actions = object : ComposerActions { override fun chooseAutocompact(window: String) { picked += window } }
        compose.setContent { DsTheme { ModelMenu(ComposerMenu.Autocompact, sized, false, actions, {}, inPlace = true, phone = true) } }
        compose.onNodeWithText("300k").performClick()
        compose.onNodeWithText("400k").performClick()
        assertEquals(listOf("400000"), picked)
    }

    @Test fun anEndedChatSaysSo() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.Model, live.copy(ended = true), phone = true) } }
        compose.onNodeWithText("This chat has ended").assertIsDisplayed()
    }

    @Test fun aCollaboratorSeesItGreyedWithWhy() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.Model, live.copy(owner = false), phone = true) } }
        compose.onNodeWithText("Only the owner can change this").assertIsDisplayed()
    }
}
