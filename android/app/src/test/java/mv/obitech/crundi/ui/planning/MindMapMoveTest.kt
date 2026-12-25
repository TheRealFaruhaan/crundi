package mv.obitech.crundi.ui.planning

import android.content.res.Configuration
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.MindMap
import mv.obitech.crundi.api.model.MindNode
import mv.obitech.crundi.ui.ds.dsHardKeyboard
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** Move an idea: with a hardware keyboard its search has the keys as it opens (the web's); without one it waits for a tap, as before. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class MindMapMoveTest {
    @get:Rule val compose = createComposeRule()

    private val m = MindMap(listOf(MindNode("a", "Login flow"), MindNode("b", "Session refresh"), MindNode("c", "Kanban drag")))
    private fun open() = compose.setContent { DsTheme { MovePicker(m, m.nodes[0], MindMapCallbacks()) {} } }

    private fun typesAtOnce() {
        open()
        compose.onNode(hasSetTextAction()).assertIsFocused().performTextInput("kan")
        compose.onNodeWithText("Kanban drag").assertExists()
        compose.onNodeWithText("Session refresh").assertDoesNotExist()
    }

    @Test @Config(qualifiers = "w1280dp-h800dp-keysexposed-qwerty") fun aKeyboardHasTheSearchInTheDialog() = typesAtOnce()
    @Test @Config(qualifiers = "w390dp-h844dp-keysexposed-qwerty") fun aKeyboardHasTheSearchInTheSheet() = typesAtOnce()
    @Test @Config(qualifiers = "w1280dp-h800dp-nokeys") fun withoutOneTheDialogWaitsForATap() { open(); compose.onNode(hasSetTextAction()).assertIsNotFocused() }
    @Test @Config(qualifiers = "w390dp-h844dp-nokeys") fun withoutOneTheSheetWaitsForATap() { open(); compose.onNode(hasSetTextAction()).assertIsNotFocused() }
    /** Attached and folded away (a slider's keyboard shut) it is no keyboard. */
    @Test @Config(qualifiers = "w390dp-h844dp-keysexposed-qwerty") fun aShutKeyboardIsNone() {
        val seen = mutableMapOf<Boolean, Boolean>()
        compose.setContent {
            val now = LocalConfiguration.current
            for (shut in listOf(false, true)) {
                val cfg = Configuration(now).apply { hardKeyboardHidden = if (shut) Configuration.HARDKEYBOARDHIDDEN_YES else Configuration.HARDKEYBOARDHIDDEN_NO }
                CompositionLocalProvider(LocalConfiguration provides cfg) { seen[shut] = dsHardKeyboard() }
            }
        }
        compose.runOnIdle { assertEquals(mapOf(false to true, true to false), seen) }
    }
}
