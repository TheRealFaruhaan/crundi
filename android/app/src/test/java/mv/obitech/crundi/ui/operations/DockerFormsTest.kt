package mv.obitech.crundi.ui.operations

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.DockerStatus
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.ui.ds.DsActItem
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

    private val web = Forward(host = "web", mode = "path", port = 4310, url = "https://dev.example.com/tunnel/web/")

    @Test fun aForwardWithoutAnAddressHasNothingToOpenOrCopy() {
        val copied = mutableListOf<String>()
        fun acts(f: Forward) = forwardActs(f, null, false, {}, { copied += it }, {}, {}, {}).filterIsInstance<DsActItem>()
        assertEquals(listOf("Open", "Copy the address", "Warn me if it goes down", "Project", "Remove"), acts(web).map { it.label })
        assertEquals(listOf("It has no address yet", "It has no address yet", null, null, null), acts(web.copy(url = "")).map { it.why })
        assertEquals("copy", acts(web)[1].icon)
        acts(web)[1].onClick()
        assertEquals(listOf(web.url), copied)
    }

    @Test fun dockersForwardsCopyTheirAddress() {
        var copied = ""
        val state = DockerState(status = Load.Ready(FakeApi.model<DockerStatus>("docker-status")), view = DockerView.Forwards, forwards = Load.Ready(listOf(web)))
        compose.setContent { DsTheme { DockerScreen(state, DockerEvents(onCopy = { copied = it })) } }
        compose.onNodeWithContentDescription("What to do with web").performClick()
        compose.onNodeWithText("Copy the address").performClick()
        compose.runOnIdle { assertEquals(web.url, copied) }
    }
}
