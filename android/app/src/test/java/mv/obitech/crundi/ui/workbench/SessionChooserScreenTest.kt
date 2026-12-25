package mv.obitech.crundi.ui.workbench

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.time.Instant
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.model.ResumableSession
import mv.obitech.crundi.ui.ds.dsGhostLead
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The resume chooser on screen (build spec 4, 3.4, as the web's shl-cr): the rows with their meter and "Open
 * elsewhere, opens a copy", the loading row, a failed load, and the long step's words, order and Back.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
class SessionChooserScreenTest {
    @get:Rule val compose = createComposeRule()

    private val now = Instant.parse("2026-12-18T12:00:00Z").toEpochMilli()
    private val long = ResumableSession(
        "1a2b3c4d-5e6f", "Retry the uploads with backoff", updatedAt = "2026-12-18T09:00:00.000Z", tokens = 123_900,
        model = "claude-opus-5-5", modelName = "Opus 5.5", window = 1_000_000, compactAt = 367_000, long = JsonPrimitive(true),
    )
    private val title = "Quarterly tax report, with the regional breakdown and the notes for the auditors, and then the appendix"
    private val sessions = listOf(
        long,
        ResumableSession("9f8e7d6c-5b4a", "March billing", updatedAt = "2026-12-17T12:00:00.000Z", tokens = 38_000, inUse = true, modelName = "Sonnet 5.5", window = 1_000_000, compactAt = 967_000),
        ResumableSession("21bae404-5e4f", title, updatedAt = "2026-11-28T09:00:00.000Z", tokens = 150_000),
        ResumableSession("e301a9d9-5e4f", "", updatedAt = "2026-12-10T09:00:00.000Z", sizeBytes = 20_480),
    )
    private val picked = ArrayList<String>()

    private fun show(c: SessionChooser) {
        compose.setContent {
            CrundiTheme {
                SessionChooserCard(c, onNew = { picked += "new" }, onPick = { picked += it.id }, onResume = { s, how -> picked += "$how ${s.id}" }, onBack = { picked += "back" }, now = now)
            }
        }
    }

    private fun shown(t: String, substring: Boolean = false) = compose.onAllNodesWithText(t, substring = substring).fetchSemanticsNodes().isNotEmpty()
    private fun box(t: String, substring: Boolean = false) = compose.onNodeWithText(t, substring = substring).getUnclippedBoundsInRoot()

    @Test fun theRowsSayWhatEachIs() {
        show(SessionChooser("p:n1", LaunchMode.Chat, sessions))
        assertTrue(shown("New session") && shown("Start a fresh conversation") && shown("Earlier in this project"))
        assertTrue(shown(CHOOSER_DESC))
        // The whole title, however long; one without a title says so.
        assertTrue(shown(title))
        assertTrue(shown("Untitled conversation"))
        // id · when · model, and the copy note after it.
        assertTrue(shown("1a2b3c4d · 3h ago · Opus 5.5"))
        assertTrue(shown("9f8e7d6c · 1d ago · Sonnet 5.5 · Open elsewhere, opens a copy"))
        // A month ago, the day and the month (which day depends on the zone the test runs in).
        assertTrue(shown("21bae404 · 2", substring = true) && shown(" Nov", substring = true))
        // The meter with its figure; the file's size when the tokens are not known.
        compose.onNodeWithContentDescription("Context: 123.9k of 1M", substring = true).fetchSemanticsNode()
        assertTrue(shown("20 KB"))
        compose.onNodeWithText("March billing").performClick()
        compose.onNodeWithText("New session").performClick()
        assertEquals(listOf("9f8e7d6c-5b4a", "new"), picked)
    }

    @Test fun whileTheListComesItSaysSo() {
        show(SessionChooser("p:n1", LaunchMode.Chat, emptyList(), loading = true))
        assertTrue(shown("New session"))
        assertTrue(shown(CHOOSER_LOADING))
        assertFalse(shown("Earlier in this project"))
    }

    @Test fun aFailedLoadStillOffersNew() {
        show(SessionChooser("p:n1", LaunchMode.Terminal, emptyList(), failed = "Server error 500: disk unreadable"))
        assertTrue(shown("Open Terminal"))
        assertTrue(shown("Could not load earlier conversations: Server error 500: disk unreadable"))
        assertFalse(shown("Earlier in this project"))
        compose.onNodeWithText("New session").performClick()
        assertEquals(listOf("new"), picked)
    }

    @Test fun theLongStepInTheCardsWordsAndOrder() {
        show(SessionChooser("p:n1", LaunchMode.Chat, sessions, heavy = long.copy(inUse = true)))
        assertFalse("no description line on the long step", shown(CHOOSER_DESC))
        assertFalse(shown("Earlier in this project"))
        val back = box("Back to the list")
        val name = box("Retry the uploads with backoff")
        val note = box("A long conversation", substring = true)
        val copy = box(OPEN_ELSEWHERE)
        val compact = box("Compact and resume")
        val resume = box("Resume")
        assertTrue(back.top < name.top && name.top < note.top && note.top < copy.top && copy.top < compact.top)
        assertTrue("Compact and resume, then Resume", compact.left < resume.left)
        assertEquals(compact.top, resume.top)
        // Small buttons (28).
        assertEquals(DsDimens.HSm.value, (compact.bottom - compact.top).value, 0.5f)
        assertEquals(DsDimens.HSm.value, (resume.bottom - resume.top).value, 0.5f)
        // Back is a ghost that starts the column: its arrow on the content's edge, under the title's start.
        assertEquals((name.left - dsGhostLead()).value, back.left.value, 0.5f)
        compose.onNodeWithContentDescription("123.9k tokens of 1M, Opus 5.5. Long from 100k. Auto-compact at 367k").fetchSemanticsNode()
        compose.onNodeWithText("Back to the list").performClick()
        compose.onNodeWithText("Compact and resume").performClick()
        compose.onNodeWithText("Resume").performClick()
        assertEquals(listOf("back", "compact 1a2b3c4d-5e6f", "resume 1a2b3c4d-5e6f"), picked)
        compose.onAllNodesWithText("Back to the list").assertCountEquals(1)
    }

    @Test fun aLongRowOfAnUnknownModelShowsItsFigureAlone() {
        show(SessionChooser("p:n1", LaunchMode.Chat, sessions))
        // No window: no bar, the figure alone (in --warn: long).
        compose.onNodeWithContentDescription("Context: 150.0k").fetchSemanticsNode()
    }
}
