package mv.obitech.crundi.voice

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.flow.MutableStateFlow
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The phone's Back (docs/build/redesign-5.md 3.4, T8): the arrow top left in place of the header's close, and
 * the system Back, both leave Cru as close does (the host's onClose: the Activity finishes, the overlay hides,
 * the bubble folds away). Floating keeps close and has no arrow; docked keeps its column on Back.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class CruBackTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()
    private var closed = 0

    private fun show(form: CruForm) {
        compose.setContent {
            CrundiTheme {
                VoiceScreen(
                    VoiceUi(state = VoiceState(phase = Phase.Listening)), mic = MutableStateFlow(0f), voice = MutableStateFlow(0f),
                    onMic = {}, onClose = { closed++ }, form = form, onDock = if (form == CruForm.Phone) null else ({}),
                )
            }
        }
        compose.waitForIdle()
    }

    @Test fun thePhonesBackArrowLeaves() {
        show(CruForm.Phone)
        compose.onNodeWithContentDescription("Close (Esc)").assertDoesNotExist()
        compose.onNodeWithContentDescription("Dock as a side panel").assertDoesNotExist()
        compose.onNodeWithContentDescription("Back").performClick()
        assertEquals(1, closed)
    }

    @Test fun theSystemBackDoesTheSame() {
        show(CruForm.Phone)
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertEquals(1, closed)
    }

    @Test fun floatingHasCloseAndTheDockButtonNoArrow() {
        show(CruForm.Float)
        compose.onNodeWithContentDescription("Back").assertDoesNotExist()
        compose.onNodeWithContentDescription("Dock as a side panel").assertExists()
        compose.onNodeWithContentDescription("Close (Esc)").performClick()
        assertEquals(1, closed)
    }

    @Test fun dockedStaysOnBack() {
        show(CruForm.Dock)
        compose.onNodeWithContentDescription("Float").assertExists()
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertEquals(0, closed)
    }
    /**
     * In Cru's bubble, Back folds the bubble away and keeps its window (UAT F26): the activity does not finish, as
     * the phone's full screen does.
     */
    @Test fun theBubbleFoldsAwayOnBack() {
        val a = started(CruBubbleActivity::class.java)
        a.onBackPressedDispatcher.onBackPressed()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        assertFalse(a.isFinishing)
    }

    @Test fun thePhonesScreenClosesOnBack() {
        val a = started(VoiceActivity::class.java)
        a.onBackPressedDispatcher.onBackPressed()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        assertTrue(a.isFinishing)
    }

    private fun <T : VoiceActivity> started(c: Class<T>): T {
        val app = androidx.test.core.app.ApplicationProvider.getApplicationContext<android.app.Application>()
        org.robolectric.Shadows.shadowOf(app).grantPermissions(android.Manifest.permission.RECORD_AUDIO)
        val a = org.robolectric.Robolectric.buildActivity(c).setup().get()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        return a
    }
}
