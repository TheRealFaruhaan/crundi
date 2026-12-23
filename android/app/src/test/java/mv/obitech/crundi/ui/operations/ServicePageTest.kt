package mv.obitech.crundi.ui.operations

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.api.model.Service
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** A service's page on the phone, as the web's: Stop and "…" in the bar, the rest in the menu, the address a link. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h1400dp")
class ServicePageTest {
    @get:Rule val compose = createComposeRule()
    private val web = Service("harbour:web", "web", "harbour", "npm run dev", status = "running", uptime = "2h 3m", pid = 4242, tunnelPort = 4310)
    private val fwd = Forward("web", 4310, "subdomain", public = true, url = "https://web.example.com")
    private fun state(s: Service = web, f: List<Forward> = listOf(fwd)) = ServicesState(Load.Ready(listOf(s)), forwards = f, domain = "example.com", open = s.key)

    @Test fun restartIsInTheMenu() {
        val said = mutableListOf<String>()
        compose.setContent { ServicesScreen(state(), ServicesEvents(onRestart = { said += "restart" }), phone = true) }
        compose.onNodeWithText("Stop").assertIsDisplayed()
        compose.onNodeWithText("Restart").assertDoesNotExist()
        compose.onNodeWithContentDescription("What to do with web").performClick()
        compose.onNodeWithText("Port…").assertExists()
        compose.onNodeWithText("Delete…").assertExists()
        compose.onNodeWithText("Restart").performClick()
        assertEquals(listOf("restart"), said)
    }

    @Test fun theAddressIsALinkWithItsTagAndCanBeRemoved() {
        var opened = ""
        val exposed = mutableListOf<Exposure>()
        compose.setContent { ServicesScreen(state(), ServicesEvents(onOpen = { opened = it }, onExpose = { _, m -> exposed += m }), phone = true) }
        val node = compose.onNodeWithText("https://web.example.com", substring = true).performScrollTo().fetchSemanticsNode()
        val text = node.config.getOrNull(SemanticsProperties.Text)!!.first()
        (text.getLinkAnnotations(0, text.length).single().item as LinkAnnotation.Clickable).let { it.linkInteractionListener!!.onClick(it) }
        assertEquals("https://web.example.com", opened)
        compose.onNodeWithText("public").assertExists()
        compose.onNodeWithContentDescription("Remove this forward").performClick()
        compose.onNodeWithText("Remove").performClick()
        assertEquals(listOf(Exposure.Off), exposed)
    }

    @Test fun aFailedTunnelIsStartedAgainByChoosingIt() {
        val exposed = mutableListOf<Exposure>()
        compose.setContent { ServicesScreen(state(web.copy(tunnelEnabled = true, tunnelStatus = "error"), emptyList()), ServicesEvents(onExpose = { _, m -> exposed += m }), phone = true) }
        compose.onNodeWithText("The tunnel failed. Choose Tunnel again to retry.").assertExists()
        compose.onNodeWithText("Tunnel").performScrollTo().performClick()
        assertEquals(listOf(Exposure.Tunnel), exposed)
    }

    @Test fun withoutAPortThereIsOnlyThePort() {
        compose.setContent { ServicesScreen(state(web.copy(tunnelPort = 0), emptyList()), phone = true) }
        compose.onNodeWithText("Set port").assertExists()
        compose.onNodeWithText("How").assertDoesNotExist()
        compose.onNodeWithText("Address").assertDoesNotExist()
        assertTrue(measuredOn(web, null) == "pid 4242")
    }

    @Test fun aCollaboratorCannotDeleteTheOwners() {
        compose.setContent { ServicesScreen(state().copy(collaborator = true), phone = true) }
        compose.onNodeWithContentDescription("What to do with web").performClick()
        compose.onNodeWithText("Delete…", useUnmergedTree = false).assertIsNotEnabled()
    }
}
