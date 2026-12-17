package mv.obitech.crundi.ui.chats

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.model.ChatBypass
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.ChatScheduleItem
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.PendingInjection
import mv.obitech.crundi.ui.operations.ChatsGroup
import mv.obitech.crundi.ui.operations.ChatsSettingsWords
import mv.obitech.crundi.ui.operations.SettingsChats
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Phase 3, fix round 2 (UAT 1, AC's list): editing a scheduled message as
 * the web does (F81), the queue's "Shown trimmed" (F60/F67), the composer's
 * words (F8, F21, F56) and Settings › Chats (F5, F56).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class ComposerFix2Test {
    @get:Rule val compose = createComposeRule()

    private val item = ChatScheduleItem("s1", text = "Run the nightly checks")
    private fun ui(draft: String = "") = ChatUi(ChatState("c1"), draft = draft)

    // ─── F81: the scheduled message's edit ────────────────────────────────

    @Test fun editPutsTheTextInTheBoxOnItsOwnAndKeepsTheDraftAside() {
        val u = ScheduledEdit.start(ui("half a thought"), item)
        assertEquals("Run the nightly checks", u.draft)
        assertEquals(item, u.composer.editing)
        assertEquals("half a thought", u.composer.editDraft)
        assertEquals(ComposerMenu.SendLater, u.composer.menu)
    }

    @Test fun aSecondEditKeepsTheFirstDraft() {
        val first = ScheduledEdit.start(ui("half a thought"), item)
        val second = ScheduledEdit.start(first, ChatScheduleItem("s2", text = "Deploy at noon"))
        assertEquals("Deploy at noon", second.draft)
        assertEquals("half a thought", second.composer.editDraft)
    }

    @Test fun closingSendLaterDoesNotEndTheEdit() {
        val u = ScheduledEdit.start(ui(), item)
        val closed = u.copy(composer = u.composer.copy(menu = null))
        // The box still holds it, so a later Send later still says it replaces it.
        assertEquals(item, ScheduledEdit.typed(closed, "Run the nightly checks, then the e2e").composer.editing)
    }

    @Test fun emptyingTheBoxDropsTheEditAndTheDraftComesBack() {
        val u = ScheduledEdit.typed(ScheduledEdit.start(ui("half a thought"), item), "")
        assertNull(u.composer.editing)
        assertEquals("half a thought", u.draft)
        assertEquals("", u.composer.editDraft)
    }

    @Test fun theEditEndsWhenSentOrScheduledAndTheDraftComesBackOnceTheBoxIsEmpty() {
        val sent = ScheduledEdit.end(ScheduledEdit.start(ui("half a thought"), item).copy(draft = ""))
        assertNull(sent.composer.editing)
        assertEquals("half a thought", sent.draft)
        // Something else in the box: it stays, the kept draft does not overwrite it.
        val busy = ScheduledEdit.end(ScheduledEdit.start(ui("half a thought"), item).copy(draft = "typed since"))
        assertEquals("typed since", busy.draft)
    }

    @Test fun editingFromAnEmptyBoxOrTheSameTextKeepsNothing() {
        assertEquals("", ScheduledEdit.start(ui(), item).composer.editDraft)
        assertEquals("", ScheduledEdit.start(ui("Run the nightly checks\n"), item).composer.editDraft)
    }

    @Test fun sendLaterSaysItReplacesOnlyWhileEditing() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.SendLater, ComposerInfo(), phone = true, draft = "x", editing = true) } }
        compose.onNodeWithText("It replaces the scheduled message you are editing").assertIsDisplayed()
    }

    @Test fun sendLaterHasNoDescriptionOtherwise() {
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.SendLater, ComposerInfo(), phone = true, draft = "x") } }
        compose.onAllNodesWithText("It replaces the scheduled message you are editing").assertCountEquals(0)
        compose.onAllNodesWithText("The message waits above the field until then").assertCountEquals(0)
    }

    // ─── F60/F67: Shown trimmed ───────────────────────────────────────────

    @Test fun theQueueHintSaysWhenTheTextWasCut() {
        assertEquals("Tap to take it back", queueHint("queued", trimmed = false))
        assertEquals("Shown trimmed · Tap to take it back", queueHint("queued", trimmed = true))
        assertEquals("Shown trimmed · Claude already has it", queueHint("started", trimmed = true))
        assertEquals("Waiting for the session to confirm", queueHint("sent", trimmed = false))
    }

    @Test fun aLongQueuedMessageIsShownTrimmed() {
        val long = (1..8).joinToString("\n") { "Line $it of a long message" }
        compose.setContent { DsTheme { Composer("", object : ComposerActions {}, busy = true, pending = listOf(PendingInjection(long, "u1", "queued"))) } }
        compose.onNodeWithText("Shown trimmed · Tap to take it back").assertIsDisplayed()
    }

    @Test fun aShortQueuedMessageIsNot() {
        compose.setContent { DsTheme { Composer("", object : ComposerActions {}, busy = true, pending = listOf(PendingInjection("Also the timeout", "u1", "queued"))) } }
        compose.onNodeWithText("Tap to take it back").assertIsDisplayed()
    }

    // ─── F8, F21, F9, F56: the composer's words ──────────────────────────

    @Test fun theEndedPlaceholderHasNoFullStop() = assertEquals("Session ended", composerPlaceholder(busy = false, ended = true))

    @Test @Config(sdk = [35], qualifiers = "w600dp-h800dp")
    fun theArmedStopIsTheWordAlone() {
        compose.setContent { DsTheme { Composer("", object : ComposerActions {}, busy = true, stopArmed = true) } }
        compose.onNodeWithText("Sure?", useUnmergedTree = true).assertExists()
        compose.onNodeWithContentDescription("Stop: press again to be sure").assertExists()
    }

    @Test fun bypassUnavailableUsesTheServersWords() =
        assertEquals("This chat was started without the bypass option. Start a new chat to use it", bypassUnavailable(ChatBypass(false, ""), launchBypass = true))

    @Test fun useAsDefaultMakesNoClaimUntilTheDefaultsAreKnown() {
        val info = ComposerInfo(caps = setOf(ChatsApi.Caps.DEFAULTS, ChatsApi.Caps.LAUNCH_BYPASS), defaults = null)
        compose.setContent { DsTheme { ComposerMenuPanel(ComposerMenu.Mode, info, phone = true) } }
        compose.onNodeWithText("Use as default for new chats").assertExists()
        compose.onAllNodesWithText("New chats start as Claude Code's own setting").assertCountEquals(0)
    }

    // ─── F5, F56: Settings › Chats ───────────────────────────────────────

    @Test fun settingsChatsHasTheWebsRowsAndExplanations() {
        compose.setContent { DsTheme { ChatsGroup(SettingsChats(supported = true, defaults = ChatDefaults("acceptEdits", "400000")), {}, {}) } }
        compose.onNodeWithText(ChatsSettingsWords.MODE).assertIsDisplayed()
        compose.onNodeWithText(ChatsSettingsWords.MODE_DESC).assertIsDisplayed()
        compose.onNodeWithText("Accept edits").assertIsDisplayed()
        compose.onNodeWithText(ChatsSettingsWords.COMPACT).assertIsDisplayed()
        compose.onNodeWithText(ChatsSettingsWords.COMPACT_DESC).assertIsDisplayed()
        compose.onNodeWithText("400k").assertIsDisplayed()
    }

    @Test fun aFailedLoadSaysCouldNotLoadItWithRetry() {
        var retried = 0
        compose.setContent { DsTheme { ChatsGroup(SettingsChats(supported = true, failed = true), {}, {}, onRetry = { retried++ }) } }
        compose.onNodeWithText("Could not load it").assertIsDisplayed()
        compose.onAllNodesWithText("This server does not support it").assertCountEquals(0)
        compose.onNodeWithText("Retry").performClick()
        assertEquals(1, retried)
    }

    @Test fun onlyAMissingRouteSaysNotSupported() {
        compose.setContent { DsTheme { ChatsGroup(SettingsChats(supported = true, missing = true), {}, {}) } }
        compose.onAllNodesWithText("This server does not support it").assertCountEquals(2)
        compose.onAllNodesWithText("Retry").assertCountEquals(0)
    }

    @Test fun whileLoadingTheValueSaysLoadingAndNothingElse() {
        compose.setContent { DsTheme { ChatsGroup(SettingsChats(supported = true), {}, {}) } }
        compose.onAllNodesWithText("Loading…").assertCountEquals(2)
        compose.onAllNodesWithText("Claude Code's own setting").assertCountEquals(0)
    }
}
