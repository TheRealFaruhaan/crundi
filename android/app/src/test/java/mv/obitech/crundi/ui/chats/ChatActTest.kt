package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.ui.components.ErrorWords
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * What a chat's actions say when they fail (F180), and the sheet's Stop Claude (F186): the sheet's two taps were
 * the asking, so it stops at once and never arms (or disarms) the composer's own Stop.
 */
class ChatActTest {
    private val idle = { "idle line" }

    /** Put away (park) on a server older than parking: its 404 or 405 "Not found" says the server does not support it. */
    @Test fun aMissingRouteSaysTheServerDoesNotSupportIt() {
        assertEquals(ErrorWords.NOT_SUPPORTED, actError(ApiException(404, "Not found"), idle))
        assertEquals(ErrorWords.NOT_SUPPORTED, actError(ApiException(405, "Not found"), idle))
        // A route that is there and says what is missing keeps its own words.
        assertEquals("Chat not found", actError(ApiException(404, "Chat not found"), idle))
        // No live Claude is the idle line, as before.
        assertEquals("idle line", actError(ApiException(409, "No session \"c1\""), idle))
        assertEquals(ErrorWords.OFFLINE, actError(ApiException(0, "timeout"), idle))
    }

    @Test fun theSheetsStopStopsOnceWithoutArming() {
        var armed = 0
        var now = 0
        val a = object : ChatActions {
            override fun stop() { armed++ }
            override fun stopNow() { now++ }
        }
        val rows = chatMenuRows(ChatUi(ChatState("c1", state = AgentState.Working)), a)
        rows.single { it.label == "Stop Claude" }.onClick()
        assertEquals(1, now)
        assertEquals(0, armed)
    }
}
