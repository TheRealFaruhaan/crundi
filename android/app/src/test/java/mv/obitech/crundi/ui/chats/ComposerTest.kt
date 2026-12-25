package mv.obitech.crundi.ui.chats

import android.net.Uri
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.model.ChatBypass
import mv.obitech.crundi.api.model.ChatContext
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.ChatModel
import mv.obitech.crundi.api.model.ChatState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.io.IOException

/**
 * The composer (build spec 3, 3.3 to 3.6, U1 to U5): the upload error's
 * line and how it goes, the six modes and Bypass, the model menu's rows,
 * the bar's folds, and that an idle composer draws nothing more.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class ComposerTest {
    @get:Rule val compose = createComposeRule()

    private class Seen : ComposerActions {
        val calls = mutableListOf<String>()
        override fun alertDismiss() { calls += "dismiss" }
        override fun uploadRetry() { calls += "retry" }
        override fun permissionMode(mode: String) { calls += "mode $mode" }
        override fun useModeAsDefault() { calls += "default" }
        override fun composerMenu(menu: ComposerMenu?) { calls += "menu $menu" }
        override fun chooseModel(id: String) { calls += "model $id" }
        override fun chooseEffort(level: String) { calls += "effort $level" }
        override fun chooseUltracode(on: Boolean) { calls += "ultracode $on" }
    }

    private val models = listOf(
        ChatModel("opus", "claude-opus-5-5", "Opus 5.5", "The most capable", ChatsApi.EFFORTS, 1_000_000),
        ChatModel("fable", "claude-fable-5-2", "Fable 5.2", "Writes and plans", ChatsApi.EFFORTS, 1_000_000),
        ChatModel("haiku", "claude-haiku-4-5-20251001", "Haiku 4.5", "The quickest", emptyList(), 200_000),
    )
    private val caps = setOf(ChatsApi.Caps.LAUNCH_BYPASS, ChatsApi.Caps.DEFAULTS, ChatsApi.Caps.MODELS, ChatsApi.Caps.EFFORT, ChatsApi.Caps.ULTRACODE, ChatsApi.Caps.AUTOCOMPACT, ChatsApi.Caps.CONTEXT)
    private val info = ComposerInfo(
        mode = "default", bypass = ChatBypass(false, "This chat was started without the bypass option. Start a new chat to use it"), caps = caps, defaults = ChatDefaults("default", ""),
        model = "opus", modelId = "claude-opus-5-5", models = models, effort = "high", perTurnEffort = false, ultracodeAvailable = true,
        context = ChatContext(272_200, 1_000_000, 950_000),
    )
    private val line = "Could not upload shot.png: the server had a problem (500). Try again"

    // ─── U5: the upload error ─────────────────────────────────────────────

    @Test fun theUploadErrorShowsOneLineWithRetryAndADescribedClose() {
        val a = Seen()
        compose.setContent { Composer("", a, info = info, alert = line, retry = true) }
        compose.onNodeWithText(line).assertIsDisplayed()
        // TalkBack hears what the X does.
        compose.onNodeWithContentDescription("Dismiss").assertIsDisplayed()
        compose.onNodeWithText("Retry").performClick()
        compose.onNodeWithContentDescription("Dismiss").performClick()
        assertEquals(listOf("retry", "dismiss"), a.calls)
    }

    @Test fun aSwipeClosesTheUploadError() {
        val a = Seen()
        compose.setContent { Composer("", a, info = info, alert = line, retry = true) }
        compose.onNodeWithText(line).performTouchInput { swipeLeft() }
        compose.waitForIdle()
        assertEquals(listOf("dismiss"), a.calls)
    }

    @Test fun anAlertThatCannotBeRetriedHasNoRetry() {
        compose.setContent { Composer("", Seen(), info = info, alert = "Could not upload shot.png: this chat has no project", retry = false) }
        compose.onAllNodesWithText("Retry").assertCountEquals(0)
    }

    @Test fun theLineComesFromUploadWordsAndRetryTakesTheSameFile() {
        val file = Uri.parse("content://media/shot.png")
        val start = ChatUi(ChatState("c1"))
        val failed = UploadAlert.failed(start, "shot.png", ApiException(500, "boom"), file)
        assertEquals(UploadWords.line("shot.png", 500, ""), failed.composer.failed?.line)
        assertSame(file, failed.composer.failed?.uri)
        // Not reaching the server is the offline line; a file that cannot be read says the file's own trouble.
        assertEquals(UploadWords.line("shot.png", 0, ""), UploadAlert.failed(start, "shot.png", IOException("reset"), file).composer.failed?.line)
        assertEquals(UploadWords.line("shot.png", -1, "gone"), UploadAlert.failed(start, "shot.png", java.io.FileNotFoundException("gone"), file).composer.failed?.line)
        // Retry: the line goes and the same file goes again.
        val (after, again) = UploadAlert.retry(failed)
        assertNull(after.composer.failed)
        assertSame(file, again)
        // No project: nothing to retry.
        val none = UploadAlert.noProject(start, "shot.png")
        assertEquals("Could not upload shot.png: this chat has no project", none.composer.failed?.line)
        assertNull(UploadAlert.retry(none).second)
    }

    @Test fun aGoodUploadOrSendClearsTheLineAndLeavingTheChatDropsIt() {
        val failed = UploadAlert.failed(ChatUi(ChatState("c1")), "shot.png", ApiException(413, ""), null).copy(error = "Could not send")
        val cleared = UploadAlert.cleared(failed)
        assertNull(cleared.composer.failed)
        assertNull(cleared.error)
        // The chat's state is the route's, remembered by the chat's id: another chat starts without it.
        assertNull(ChatUi(ChatState("c2")).composer.failed)
    }

    // ─── 3.4: the permission mode ─────────────────────────────────────────

    /** A tall window: the whole menu on screen. */
    @Test @Config(qualifiers = "w900dp-h1600dp")
    fun theModeMenuHasSixModesBypassSaysWhyAndUseAsDefault() {
        val a = Seen()
        compose.setContent { Box(Modifier.width(800.dp)) { ModeMenu(true, info, a, {}, inPlace = true, phone = false) } }
        for (m in listOf("Manual", "Accept edits", "Plan", "Auto", "Don't ask", "Bypass checks")) compose.onNodeWithText(m).assertIsDisplayed()
        compose.onNodeWithText("This chat was started without the bypass option. Start a new chat to use it").assertIsDisplayed()
        compose.onNodeWithText("Bypass checks").performClick()
        compose.onNodeWithText("Plan").performClick()
        compose.onNodeWithText("Use as default for new chats").performClick()
        // Bypass is greyed: choosing it does nothing.
        assertEquals(listOf("mode plan", "default"), a.calls)
    }

    @Test fun bypassCanBeChosenInARunningChatWhenTheServerAllowsIt() {
        assertNull(bypassUnavailable(ChatBypass(ok = true), launchBypass = true))
        assertEquals("This chat was started without the bypass option. Start a new chat to use it", bypassUnavailable(ChatBypass(false, "This chat was started without the bypass option. Start a new chat to use it"), launchBypass = true))
        assertTrue(bypassUnavailable(null, launchBypass = false) != null)
    }

    /** A tall window: the whole menu on screen. */
    @Test @Config(qualifiers = "w900dp-h1600dp")
    fun useAsDefaultIsTheOwnersAndNeedsTheServer() {
        compose.setContent { Box(Modifier.width(800.dp)) { ModeMenu(true, info.copy(owner = false), Seen(), {}, inPlace = true, phone = false) } }
        compose.onNodeWithText("Only the owner can change this").assertIsDisplayed()
        assertEquals("This server does not support it", useAsDefaultUnavailable(info.copy(caps = emptySet())))
    }

    // ─── 3.6: the model menu ──────────────────────────────────────────────

    /** A tall window: the whole menu on screen. */
    @Test @Config(qualifiers = "w900dp-h1600dp")
    fun theModelMenuListsTheServersModelsWithEffortUltracodeAndTheCost() {
        val a = Seen()
        compose.setContent { Box(Modifier.width(800.dp)) { ModelMenu(ComposerMenu.Model, info, busy = false, a, {}, inPlace = true, phone = false) } }
        compose.onNodeWithText("Now: Opus 5.5, high effort").assertIsDisplayed()
        for (m in listOf("Opus 5.5", "Fable 5.2", "Haiku 4.5", "Effort", "Ultracode", "Auto-compact")) compose.onNodeWithText(m).assertIsDisplayed()
        compose.onNode(SemanticsMatcher("the cost line") { n ->
            n.config.getOrElseNullable(SemanticsProperties.Text) { null }?.any { it.text.startsWith("Changing the model re-reads the whole conversation once (272.2k tokens). Changing the effort re-reads it too") } == true
        }).assertIsDisplayed()
        // Issue 12 (owner's try): Fable is the first row, though Opus is the chat's and listed first by the server.
        assertTrue(compose.onNodeWithText("Fable 5.2").fetchSemanticsNode().boundsInRoot.top < compose.onNodeWithText("Opus 5.5").fetchSemanticsNode().boundsInRoot.top)
        compose.onNodeWithText("Fable 5.2").performClick()
        compose.onNodeWithText("Effort").performClick()
        assertEquals(listOf("model fable", "menu Effort"), a.calls)
    }

    /** A tall window: the whole menu on screen. */
    @Test @Config(qualifiers = "w900dp-h1600dp")
    fun whileWorkingAChoiceIsFromTheNextTurn() {
        compose.setContent { Box(Modifier.width(800.dp)) { ModelMenu(ComposerMenu.Effort, info, busy = true, Seen(), {}, inPlace = true, phone = false) } }
        compose.onNodeWithText("Now: Opus 5.5, high effort. From the next turn").assertIsDisplayed()
        for (e in listOf("Low", "Medium", "High", "Extra high", "Max")) compose.onNodeWithText(e).assertIsDisplayed()
    }

    @Test fun theModelsWordsMatchByIdNeverByAPart() {
        assertEquals("Opus 5.5", ModelWords.pretty("claude-opus-5-5"))
        assertEquals("Haiku 4.5", ModelWords.pretty("claude-haiku-4-5-20251001"))
        assertEquals("Opus", ModelWords.pretty("opus"))
        assertEquals("fable", ModelWords.current(models, "", "claude-fable-5-2")?.id)
        assertNull(ModelWords.current(models, "", "claude-fable-5"))
        assertEquals("Opus 5.5, extra high effort, Ultracode on", ModelWords.title("Opus 5.5", "xhigh", true))
        assertEquals(listOf("Fable", "Opus", "Sonnet", "Haiku"), ModelWords.list(null, "fable", "").map { it.name })
        assertEquals(listOf("fable", "opus", "haiku"), ModelWords.list(models, "opus", "claude-opus-5-5").map { it.id })
        assertNull(ModelWords.cost(ChatContext(0, 1_000_000), false))
        // F116: word for word the web's closing line (claude-chat.js), the effort's half only when it is not sent per turn.
        assertEquals("Changing the model re-reads the whole conversation once (272.2k tokens)", ModelWords.cost(ChatContext(272_200, 1_000_000), true)?.text)
        assertEquals("Changing the model re-reads the whole conversation once (272.2k tokens). Changing the effort re-reads it too", ModelWords.cost(ChatContext(272_200, 1_000_000), false)?.text)
        assertEquals(listOf(200_000L), ModelWords.sizes(200_000))
        assertEquals("400k", ModelWords.autocompact("400000"))
        assertEquals("Auto", ModelWords.autocompact(""))
    }

    // ─── 1.3, 3.3: the bar ────────────────────────────────────────────────

    @Test fun theBarFoldsByItsOwnWidth() {
        val wide = ComposerFolds(600.dp)
        assertTrue(wide.sendKeys && wide.context && !wide.shortMode && wide.modelChevron)
        val mid = ComposerFolds(500.dp)
        assertTrue(!mid.sendKeys && !mid.context && mid.shortMode && !mid.modelFamily)
        val narrow = ComposerFolds(340.dp)
        assertTrue(narrow.modelFamily && narrow.modeIconOnly && narrow.modelChevron)
        assertFalse(ComposerFolds(316.dp).modelChevron)
    }

    @Test fun keysSendRecallOrNothing() {
        assertEquals(ComposerKeys.Does.Send, ComposerKeys.of(Key.Enter, true, ctrl = false, shift = false, enterSends = true, empty = false, canRecall = false))
        assertEquals(ComposerKeys.Does.Nothing, ComposerKeys.of(Key.Enter, true, ctrl = false, shift = true, enterSends = true, empty = false, canRecall = false))
        assertEquals(ComposerKeys.Does.Nothing, ComposerKeys.of(Key.Enter, true, ctrl = false, shift = false, enterSends = false, empty = false, canRecall = false))
        assertEquals(ComposerKeys.Does.Send, ComposerKeys.of(Key.Enter, true, ctrl = true, shift = false, enterSends = false, empty = false, canRecall = false))
        assertEquals(ComposerKeys.Does.Recall, ComposerKeys.of(Key.DirectionUp, true, ctrl = false, shift = false, enterSends = true, empty = true, canRecall = true))
    }

    @Test fun theRecordersSlideAndBars() {
        assertEquals(0f, VoiceSlide.progress(Offset(0f, 0f), Offset(0f, 0f), Offset(100f, 0f)), 0.001f)
        assertEquals(0.5f, VoiceSlide.progress(Offset(50f, 0f), Offset(0f, 0f), Offset(100f, 0f)), 0.001f)
        assertEquals(1f, VoiceSlide.progress(Offset(100f, 0f), Offset(0f, 0f), Offset(100f, 0f)), 0.001f)
        val five = RecorderBars.of(listOf(0.33f, 2f))
        assertEquals(5, five.size)
        assertEquals(listOf(0f, 0f, 0f, 0.25f, 1f), five)
    }

    @Test fun thePlaceholderSaysWhatSendDoes() {
        assertEquals("Message Claude", composerPlaceholder(busy = false, ended = false))
        assertEquals("Queue a message, it goes in after this step", composerPlaceholder(busy = true, ended = false))
        // The Director's chat (F3): it reads a message after the step it is on.
        assertEquals("Message the Director. It reads it after this step", composerPlaceholder(busy = true, ended = false, director = true))
        assertEquals("Message the Director", composerPlaceholder(busy = false, ended = false, director = true))
        assertEquals("Session ended", composerPlaceholder(busy = true, ended = true, director = true))
    }

    // ─── Nothing drawn while idle ─────────────────────────────────────────

    /** An idle composer (and a working one) settles: no ticker, no pulse; waitForIdle would never return otherwise. */
    @Test fun anIdleComposerComesToRest() {
        compose.mainClock.autoAdvance = false
        compose.setContent { Composer("a draft", Seen(), info = info, busy = true, stopArmed = true, voice = ChatVoiceUi()) }
        compose.mainClock.advanceTimeBy(5_000)
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Stop: press again to be sure").assertIsDisplayed()
    }
}
