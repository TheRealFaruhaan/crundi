package mv.obitech.crundi.ui.chats

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.ChatWaitingOn
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.ds.DS_SHEET_GRAB
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F58 and F56: on the phone Rename chat and Close chat are form sheets from the bottom, the name's field 40 high;
 * F74: a secret asked for whose call is not in the log goes to the Secrets area's request.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
class ChatQuestionSheetTest {
    @get:Rule val compose = createComposeRule()

    private fun show(sheet: ChatSheet, actions: ChatActions = object : ChatActions {}) = compose.setContent {
        CrundiTheme {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(), LocalInspectionMode provides true) {
                ChatScreen(ChatUi(ChatState("c1", loaded = true, title = "Android API client"), sheet = sheet), actions)
            }
        }
    }

    @Test fun renameChatIsASheetFromTheBottomOnThePhone() {
        show(ChatSheet.Rename("Android API client"))
        compose.onNodeWithTag(DS_SHEET_GRAB, useUnmergedTree = true).assertExists()
        compose.onNodeWithText("Rename chat").assertExists()
        // The sheet stands on the bottom edge: its Rename button is in the lower part of the screen.
        val root = compose.onRoot().getBoundsInRoot()
        val rename = compose.onNodeWithText("Rename").getBoundsInRoot()
        assertTrue("Rename at ${rename.bottom} of ${root.bottom}", rename.bottom > root.bottom - (root.bottom - root.top) / 4)
        // The name's field is 40 high, as the buttons are (F56).
        val field = compose.onNode(hasSetTextAction() and hasText("Android API client")).getBoundsInRoot()
        assertTrue("field ${field.bottom - field.top}", field.bottom - field.top >= DsDimens.HField - 1.dp)
    }

    @Test fun closeChatIsASheetFromTheBottomOnThePhone() {
        var closed = false
        var sheet: ChatSheet? = ChatSheet.Close
        show(ChatSheet.Close, object : ChatActions {
            override fun close() { closed = true }
            override fun sheet(s: ChatSheet?) { sheet = s }
        })
        compose.onNodeWithTag(DS_SHEET_GRAB, useUnmergedTree = true).assertExists()
        compose.onNodeWithText("Its Claude ends now. The conversation stays on the server and can be resumed from a new chat.").assertExists()
        compose.onNodeWithText("Cancel").performClick()
        compose.runOnIdle { assertNull(sheet); assertTrue(!closed) }
    }

    private fun secret(entryId: String? = null) = ChatWaitingOn(
        "secret", "Waiting for you: the secret github-token",
        JsonObject(if (entryId == null) emptyMap() else mapOf("entryId" to JsonPrimitive(entryId))),
    )

    @Test fun aSecretWithoutItsCallGoesToTheSecretsRequest() {
        var opened: ChatWaitingOn? = null
        val a = object : ChatActions { override fun openWaiting(w: ChatWaitingOn) { opened = w } }
        val w = secret()
        chatGoWaiting(w, a, ChatLogControl())
        assertEquals(w, opened)
        val to = chatWaitPlace(w)!!
        assertEquals(Area.Secrets, to.area)
        assertEquals("/?tab=secrets", to.path)
        // A collaborator has no Secrets: nothing to open.
        assertNull(chatWaitPlace(w, collaborator = true))
        // The other places stay as they were.
        assertEquals(Area.Usage, chatWaitPlace(ChatWaitingOn("limit", "Waiting for the usage limit to reset"))!!.area)
        assertEquals("/?tab=usage", chatWaitPlace(ChatWaitingOn("limit", "Waiting for the usage limit to reset"))!!.path)
    }

    @Test fun aSecretWithItsCallIsScrolledTo() = runBlocking {
        val log = ChatLogControl()
        val got = async(start = CoroutineStart.UNDISPATCHED) { withTimeout(2_000) { log.asks.first() } }
        var opened: ChatWaitingOn? = null
        chatGoWaiting(secret("e7"), object : ChatActions { override fun openWaiting(w: ChatWaitingOn) { opened = w } }, log)
        assertEquals("e7", got.await())
        assertNull(opened)
    }
}
