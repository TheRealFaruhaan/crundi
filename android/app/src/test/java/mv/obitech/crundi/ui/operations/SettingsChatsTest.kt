package mv.obitech.crundi.ui.operations

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.ClaudeAutocompact
import mv.obitech.crundi.api.model.ClaudeAutocompactModel
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Settings › Chats' Auto-compact (build spec 4, 3.5, O6; 6.2's
 * SettingsChatsTest): Claude Code's own setting per model, its values, the
 * unavailable cases, and an older server that keeps today's row.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class SettingsChatsTest {
    @get:Rule val compose = createComposeRule()

    private val sizes = listOf(200_000L, 300_000L, 400_000L, 600_000L, 800_000L, 1_000_000L)
    private val list = ClaudeAutocompact(
        listOf(
            ClaudeAutocompactModel("fable", "claude-fable-5-2", "Fable 5.2", 1_000_000),
            ClaudeAutocompactModel("opus", "claude-opus-5-5", "Opus 5.5", 1_000_000, "400000", "model"),
            ClaudeAutocompactModel("sonnet", "claude-sonnet-5-5", "Sonnet 5.5", 1_000_000, "250000", "all"),
            ClaudeAutocompactModel("haiku", "claude-haiku-5-5", "Haiku 5.5", 200_000),
        ),
        sizes = sizes,
    )
    private val allAuto = list.copy(models = list.models.map { it.copy(value = "auto", from = "none") })
    private fun chats(c: ClaudeAutocompact? = list, load: String? = null, owner: Boolean = true, error: String? = null) =
        SettingsChats(supported = true, owner = owner, defaults = ChatDefaults("acceptEdits", ""), claudeSupported = true, claude = c, claudeLoad = load, claudeError = error)

    @Test fun words() {
        assertEquals("Set for 2 models", ChatsSettingsWords.claudeValue(list))
        assertEquals("Auto", ChatsSettingsWords.claudeValue(allAuto))
        assertEquals("Set for 1 model", ChatsSettingsWords.claudeValue(list.copy(models = list.models.take(2))))
        assertEquals("Opus 5.5: auto-compact at 400k", ChatsSettingsWords.saved("Opus 5.5", "400000"))
        assertEquals("Opus 5.5: auto-compact Auto", ChatsSettingsWords.saved("Opus 5.5", "auto"))
        assertEquals(listOf(200_000L), ChatsSettingsWords.sizes(list.models[3], sizes))
        assertEquals(listOf(200_000L, 250_000L, 300_000L, 400_000L, 600_000L, 800_000L, 1_000_000L), ChatsSettingsWords.sizes(list.models[2], sizes))
        assertEquals("missing", ChatsSettingsWords.loadError(ApiException(404, "Not found")))
        assertEquals("invalid", ChatsSettingsWords.loadError(ApiException(409, "Claude Code’s settings file is not valid JSON")))
        assertEquals("failed", ChatsSettingsWords.loadError(ApiException(500, "boom")))
    }

    @Test fun oneRowWithTheModelsSummary() {
        compose.setContent { DsTheme { ChatsGroup(chats(), {}, {}) } }
        compose.onNodeWithText("Auto-compact").assertIsDisplayed()
        compose.onNodeWithText(ChatsSettingsWords.CLAUDE_DESC).assertIsDisplayed()
        compose.onNodeWithText("Set for 2 models").assertIsDisplayed()
        compose.onAllNodesWithText(ChatsSettingsWords.COMPACT).assertCountEquals(0)
        // The permission-mode row is unchanged.
        compose.onNodeWithText(ChatsSettingsWords.MODE).assertIsDisplayed()
    }

    @Test fun theSheetListsTheModelsWithTheirValues() {
        compose.setContent { DsTheme { ChatsGroup(chats(), {}, {}, openAt = "claude") } }
        compose.onNodeWithText(ChatsSettingsWords.CLAUDE_SHEET_DESC).assertIsDisplayed()
        for (n in listOf("Fable 5.2", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5")) compose.onNodeWithText(n).assertIsDisplayed()
        compose.onNodeWithText("400k").assertIsDisplayed()
        compose.onNodeWithText("250k").assertIsDisplayed()
        compose.onAllNodesWithText("Auto").assertCountEquals(2)
        compose.onNodeWithText(ChatsSettingsWords.CLAUDE_NOTE).assertIsDisplayed()
    }

    @Test fun aModelsSizesOpenInPlaceAndAPickSavesIt() {
        var saved: Pair<String, String>? = null
        compose.setContent { DsTheme { ChatsGroup(chats(), {}, {}, onClaude = { m, v -> saved = m.full to v }, openAt = "claude") } }
        compose.onNodeWithText("Haiku 5.5").performClick()
        compose.onNodeWithText("Claude Code’s setting for every Haiku 5.5 chat").assertIsDisplayed()
        // Only the sizes that fit Haiku's 200k window.
        compose.onAllNodesWithText("400k").assertCountEquals(0)
        compose.onNodeWithText("200k").performClick()
        assertEquals("claude-haiku-5-5" to "200000", saved)
    }

    @Test fun theSizesHaveAWayBackToTheModels() {
        compose.setContent { DsTheme { ChatsGroup(chats(), {}, {}, openAt = "claude:claude-opus-5-5") } }
        // "‹ Auto-compact" first: back to the list of models, in the same sheet (F26/F43).
        compose.onAllNodesWithText("Auto-compact")[2].performClick()
        compose.onNodeWithText("Fable 5.2").assertIsDisplayed()
        compose.onNodeWithText(ChatsSettingsWords.CLAUDE_SHEET_DESC).assertIsDisplayed()
    }

    @Test fun twoSentencesKeepTheirFullStops() {
        assertEquals("Claude Code’s setting for each model. Every chat and terminal of that model uses it.", ChatsSettingsWords.CLAUDE_DESC)
        assertEquals("Saved in Claude Code’s settings on the server. A running chat takes a change from its model menu at once.", ChatsSettingsWords.CLAUDE_NOTE)
        assertEquals("Claude Code’s settings file is not valid JSON. Fix it on the server first.", ChatsSettingsWords.INVALID)
    }

    @Test fun unavailableSaysWhy() {
        compose.setContent { DsTheme { ChatsGroup(chats(owner = false, c = null), {}, {}) } }
        compose.onAllNodesWithText("Only the owner can set this").assertCountEquals(2)
    }

    @Test fun theEnvironmentVariableWins() {
        compose.setContent { DsTheme { ChatsGroup(chats(list.copy(env = 200_000)), {}, {}) } }
        compose.onNodeWithText(ChatsSettingsWords.ENV).assertIsDisplayed()
    }

    @Test fun anInvalidSettingsFileSaysFixItFirst() {
        compose.setContent { DsTheme { ChatsGroup(chats(null, load = "invalid"), {}, {}) } }
        compose.onNodeWithText(ChatsSettingsWords.INVALID).assertIsDisplayed()
    }

    @Test fun aFailedLoadSaysCouldNotLoadItWithRetry() {
        var retried = 0
        compose.setContent { DsTheme { ChatsGroup(chats(null, load = "failed"), {}, {}, onRetry = { retried++ }) } }
        compose.onNodeWithText("Could not load it").assertIsDisplayed()
        compose.onNodeWithText("Retry").performClick()
        assertEquals(1, retried)
    }

    @Test fun whileLoadingTheValueSaysLoading() {
        compose.setContent { DsTheme { ChatsGroup(chats(null), {}, {}) } }
        compose.onNodeWithText("Auto-compact").assertIsDisplayed()
        compose.onAllNodesWithText("Loading…").assertCountEquals(1)
    }

    @Test fun aRefusalIsTheAlertLine() {
        compose.setContent { DsTheme { ChatsGroup(chats(error = "Only the owner can change this"), {}, {}) } }
        compose.onNodeWithText("Only the owner can change this").assertIsDisplayed()
    }

    @Test fun anOlderServerKeepsTodaysRow() {
        compose.setContent { DsTheme { ChatsGroup(SettingsChats(supported = true, defaults = ChatDefaults("", "400000")), {}, {}) } }
        compose.onNodeWithText(ChatsSettingsWords.COMPACT).assertIsDisplayed()
        compose.onNodeWithText("400k").assertIsDisplayed()
    }

    /** A server that lists the capability but answers 404: today's row too. */
    @Test fun aMissingRouteKeepsTodaysRow() {
        compose.setContent { DsTheme { ChatsGroup(chats(null, load = "missing"), {}, {}) } }
        compose.onNodeWithText(ChatsSettingsWords.COMPACT).assertIsDisplayed()
    }
}
