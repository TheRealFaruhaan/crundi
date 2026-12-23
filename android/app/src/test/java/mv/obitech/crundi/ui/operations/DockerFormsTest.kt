package mv.obitech.crundi.ui.operations

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** F74: a container's Rename waits for the server like every other form; the stats' foot in singular words. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
class DockerFormsTest {
    @get:Rule val compose = createComposeRule()

    @Test fun aContainersNewNameStaysWhenRefused() {
        var done: ((String?) -> Unit)? = null
        var closed = false
        compose.setContent { DsTheme { RenameContainerDialog("ledger-db-1", { _, d -> done = d }) { closed = true } } }
        compose.onAllNodes(hasSetTextAction())[0].performTextReplacement("ledger-db")
        compose.onNodeWithText("Rename").performClick()
        compose.waitForIdle()
        assertTrue("asked the server", done != null)
        assertTrue("open while it waits", !closed)
        compose.runOnIdle { done!!("Conflict. The container name is already in use") }
        compose.onNodeWithText("Conflict. The container name is already in use").assertIsDisplayed()
        compose.onNodeWithText("ledger-db").assertIsDisplayed()
        assertTrue(!closed)
    }

    @Test fun theStatsFootSaysTheLastMinute() {
        assertEquals("3 processes · a sample every 2 seconds, the last minute", statsFoot(3, 40).text)
        assertEquals("1 process · a sample every 2 seconds, the last 20 seconds", statsFoot(1, 10).text)
        assertEquals("3 processes · a sample every 2 seconds, the last 4 minutes", statsFoot(3, 120).text)
    }
}
