package mv.obitech.crundi.ui.workbench

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.chats.ChatHeadFacts
import mv.obitech.crundi.ui.chats.ChatHeads
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * A chat pane's "…" on a tablet (F32, D23, 3.7.6): the session line at its top, the PC it runs on and its
 * branch under it, and Enter sends as a row while the composer has folded its send-key toggle away.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class PaneMenuChatRowsTest {
    @get:Rule val compose = createComposeRule()

    private val id = "c-menu-rows"
    private val pc = ChatPc(name = "Studio PC", online = true, branch = "crundi/chat-1a2b")
    private val chat = Pane(id, project = "crundi", title = "Kotlin client", kind = "ui", where = "worker:w1", pc = pc)

    @After fun gone() = ChatHeads.drop(id)

    private fun menu(width: Int) {
        ChatHeads.put(id, ChatHeadFacts(sessionId = "1a2b3c4d-5e6f", cost = 0.421, enterSends = true))
        compose.setContent {
            CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { PaneMenuBody(PaneView.ofPane(chat), PaneActions.None, width = width.dp) } }
        }
    }

    @Test fun theMenuSaysWhereItRunsAndItsBranch() {
        menu(1000)
        compose.onNodeWithText("Session 1a2b3c4d · \$0.4210").assertIsDisplayed()
        compose.onNodeWithText("Runs on Studio PC · branch crundi/chat-1a2b").assertIsDisplayed()
    }

    @Test fun enterSendsIsARowOnlyWhileTheComposerFoldsIt() {
        menu(1000)
        assertEquals(0, compose.onAllNodesWithText("Enter sends").fetchSemanticsNodes().size)
    }

    @Test fun aNarrowPaneCanStillSwitchEnterSends() {
        menu(520)
        compose.onNodeWithText("Enter sends").assertIsDisplayed()
        compose.onNodeWithText("When off, Enter makes a new line").assertIsDisplayed()
    }
}
