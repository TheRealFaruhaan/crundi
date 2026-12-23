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
 * Settings › New chats: how they start, and Auto-compact: Claude Code's own setting per model, its values, the
 * unavailable cases, and an older server that keeps one row for new chats.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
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
    private fun chats(c: ClaudeAutocompact? = list, load: String? = null, owner: Boolean = true) =
        SettingsChats(supported = true, owner = owner, defaults = ChatDefaults("acceptEdits", ""), claudeSupported = true, claude = c, claudeLoad = load)

    private fun show(c: SettingsChats, onRetry: () -> Unit = {}, onMode: (String) -> Unit = {}, onClaude: (ClaudeAutocompactModel, String) -> Unit = { _, _ -> }) =
        compose.setContent { DsTheme { ChatsScreen(c, onRetry = onRetry, onMode = onMode, onClaude = onClaude) } }

    @Test fun words() {
        assertEquals("Opus 5.5: auto-compact at 400k", ChatsSettingsWords.saved("Opus 5.5", "400000"))
        assertEquals("Opus 5.5: auto-compact Auto", ChatsSettingsWords.saved("Opus 5.5", "auto"))
        assertEquals(listOf(200_000L), ChatsSettingsWords.sizes(list.models[3], sizes))
        assertEquals(listOf(200_000L, 250_000L, 300_000L, 400_000L, 600_000L, 800_000L, 1_000_000L), ChatsSettingsWords.sizes(list.models[2], sizes))
        assertEquals("missing", ChatsSettingsWords.loadError(ApiException(404, "Not found")))
        assertEquals("invalid", ChatsSettingsWords.loadError(ApiException(409, "Claude Code’s settings file is not valid JSON")))
        assertEquals("failed", ChatsSettingsWords.loadError(ApiException(500, "boom")))
    }

    @Test fun aRowForEachModelWithItsValue() {
        show(chats())
        compose.onNodeWithText(ChatsSettingsWords.MODE).assertIsDisplayed()
        compose.onNodeWithText("Accept edits").assertIsDisplayed()
        for (n in listOf("Fable 5.2", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5")) compose.onNodeWithText(n).assertIsDisplayed()
        compose.onNodeWithText("400k").assertIsDisplayed()
        compose.onNodeWithText("250k").assertIsDisplayed()
        compose.onAllNodesWithText("Auto").assertCountEquals(2)
        compose.onNodeWithText(ChatsSettingsWords.CLAUDE_NOTE).assertIsDisplayed()
        compose.onAllNodesWithText(ChatsSettingsWords.COMPACT_DESC).assertCountEquals(0)
    }

    @Test fun aPickSavesThatModelsSize() {
        var saved: Pair<String, String>? = null
        show(chats(list.copy(models = list.models.takeLast(1))), onClaude = { m, v -> saved = m.full to v })
        compose.onNodeWithText("Auto").performClick()
        // Only the sizes that fit Haiku's 200k window.
        compose.onAllNodesWithText("400k").assertCountEquals(0)
        compose.onNodeWithText("200k").performClick()
        compose.runOnIdle { assertEquals("claude-haiku-5-5" to "200000", saved) }
    }

    @Test fun aModeIsPickedForNewChats() {
        var mode = ""
        show(chats(), onMode = { mode = it })
        compose.onNodeWithText("Accept edits").performClick()
        compose.onNodeWithText("Plan").performClick()
        compose.runOnIdle { assertEquals("plan", mode) }
    }

    @Test fun unavailableSaysWhy() {
        show(chats(owner = false, c = null))
        compose.onAllNodesWithText(ChatsSettingsWords.OWNER).assertCountEquals(2)
    }

    @Test fun theEnvironmentVariableWins() {
        show(chats(list.copy(env = 200_000)))
        compose.onNodeWithText(ChatsSettingsWords.ENV).assertIsDisplayed()
    }

    @Test fun anInvalidSettingsFileSaysFixItFirst() {
        show(chats(null, load = "invalid"))
        compose.onNodeWithText(ChatsSettingsWords.INVALID).assertIsDisplayed()
    }

    @Test fun aFailedListSaysCouldNotLoadItWithRetry() {
        var retried = 0
        show(chats(null, load = "failed"), onRetry = { retried++ })
        compose.onNodeWithText("Could not load the auto-compact sizes", substring = true).assertIsDisplayed()
        compose.onNodeWithText("Retry").performClick()
        compose.runOnIdle { assertEquals(1, retried) }
    }

    @Test fun aFailedPageSaysCouldNotLoadItWithRetry() {
        var retried = 0
        show(SettingsChats(supported = true, failed = true), onRetry = { retried++ })
        compose.onNodeWithText("Could not load the settings for new chats", substring = true).assertIsDisplayed()
        compose.onAllNodesWithText(ChatsSettingsWords.NOT_SUPPORTED).assertCountEquals(0)
        compose.onNodeWithText("Retry").performClick()
        compose.runOnIdle { assertEquals(1, retried) }
    }

    @Test fun anOlderServerKeepsOneRow() {
        show(SettingsChats(supported = true, defaults = ChatDefaults("", "400000")))
        compose.onNodeWithText(ChatsSettingsWords.COMPACT_DESC).assertIsDisplayed()
        compose.onNodeWithText("400k").assertIsDisplayed()
    }

    /** A server that lists the capability but answers 404: the older row too. */
    @Test fun aMissingRouteKeepsTheOlderRow() {
        show(chats(null, load = "missing"))
        compose.onNodeWithText(ChatsSettingsWords.COMPACT_DESC).assertIsDisplayed()
    }

    @Test fun onlyAMissingRouteSaysNotSupported() {
        show(SettingsChats(supported = true, missing = true))
        compose.onAllNodesWithText(ChatsSettingsWords.NOT_SUPPORTED).assertCountEquals(2)
        compose.onAllNodesWithText("Retry").assertCountEquals(0)
    }
}
