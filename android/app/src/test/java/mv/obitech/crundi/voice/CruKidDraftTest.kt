package mv.obitech.crundi.voice

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.flow.MutableStateFlow
import mv.obitech.crundi.api.KidApi
import mv.obitech.crundi.api.KidStatus
import mv.obitech.crundi.api.VoiceApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * UAT F71: the kid-status request at open fails (a network blip). Kid mode then counts as known and off: the
 * owner's saved draft comes back in the typing bar, and nothing writes over it but his own typing.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class CruKidDraftTest {
    @get:Rule val compose = createComposeRule()

    private val caps = setOf(KidApi.KID, VoiceApi.HISTORY)

    @Test
    fun aFailedStatusIsKnownAndNotKid() {
        val failed = VoiceController.kidAnswered(VoiceUi(caps = caps), null)
        assertFalse(failed.kid!!.on)
        // An answer, or a status pushed meanwhile, is kept as it is.
        assertTrue(VoiceController.kidAnswered(VoiceUi(caps = caps), KidStatus(on = true)).kid!!.on)
        assertTrue(VoiceController.kidAnswered(VoiceUi(caps = caps, kid = KidStatus(on = true)), null).kid!!.on)
    }

    @Test
    fun theDraftIsRestoredAndKeptWhenTheStatusFails() {
        val saved = mutableListOf<String>()
        val still = MutableStateFlow(0f)
        compose.setContent {
            // The controller's ui after kidApi.status() threw.
            var ui by remember { mutableStateOf(VoiceController.kidAnswered(VoiceUi(caps = caps), null)) }
            VoiceScreen(
                ui, mic = still, voice = still, onMic = {}, onClose = {},
                more = VoiceMore(draft = "Remind me at six", onDraft = { saved += it }, onKeyboard = { ui = ui.copy(keyboard = it) }),
            )
        }
        compose.waitForIdle()
        // Shown in the typing bar, and not written over on the way.
        compose.onNodeWithContentDescription("Type to Cru").assert(hasText("Remind me at six"))
        assertEquals(emptyList<String>(), saved)
        // His own typing saves it, as ever.
        compose.onNodeWithContentDescription("Type to Cru").performTextReplacement("Remind me at six to call the bank")
        compose.waitForIdle()
        assertEquals("Remind me at six to call the bank", saved.last())
    }
}
