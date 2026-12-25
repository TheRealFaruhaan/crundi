package mv.obitech.crundi.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.ds.DsComposerField
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsRecorder
import mv.obitech.crundi.ui.ds.DsSelectPill
import mv.obitech.crundi.ui.ds.DsSheetInfo
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** The shared parts build spec 3 added for the composer (AC) and the chat's sheet (AT). */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w820dp-h1180dp-xhdpi")
class DsSharedPartsTest {
    @get:Rule val compose = createComposeRule()

    private val long = "Fable is the newest model. It thinks longer before it answers, and a turn with it costs more of the five-hour window than one with Opus."

    /** A menu's note wraps to its items' width: it never widens the menu. */
    @Test fun aLongNoteDoesNotWidenAMenu() {
        compose.setContent {
            DsTheme {
                androidx.compose.foundation.layout.Column {
                    DsMenuPanel(long, Modifier.testTag("with")) { DsMenuItem("Opus 4.7", {}, selected = false) }
                    DsMenuPanel(Modifier.testTag("without")) { DsMenuItem("Opus 4.7", {}, selected = false) }
                }
            }
        }
        val with = compose.onNodeWithTag("with").fetchSemanticsNode().size.width
        val without = compose.onNodeWithTag("without").fetchSemanticsNode().size.width
        assertEquals(without, with)
    }

    @Test fun aSelectPillWithItsIconAloneSaysItsLabel() {
        var opened = 0
        compose.setContent { DsTheme { DsSelectPill(null, { opened++ }, Modifier.testTag("pill"), icon = "shield", chevron = false, label = "Permission mode: Ask") } }
        compose.onNodeWithTag("pill").assertContentDescriptionEquals("Permission mode: Ask").performClick()
        assertEquals(1, opened)
    }

    @Test fun theComposerTakesTheRecorderInTheFieldsPlace() {
        var placed: Rect? = null
        compose.setContent {
            DsTheme {
                DsComposerField(TextFieldState("hello"), inPlace = { DsRecorder(7, listOf(0.5f), "Listening…", {}, {}, onCancelPlaced = { placed = it }) }) { Text("bar") }
            }
        }
        compose.onNodeWithText("Listening…").assertIsDisplayed()
        compose.onNodeWithText("bar").assertIsDisplayed()
        assertTrue("the field's words are not drawn while the recorder stands in", compose.onAllNodesWithTextCount("hello") == 0)
        compose.waitForIdle()
        assertTrue("Cancel says where it is", (placed?.width ?: 0f) > 0f)
    }

    @Test fun anInfoLineCanBePressed() {
        var copied = 0
        compose.setContent { DsTheme { DsSheetInfo("Session 1a2b3c4d · \$0.4210", onClick = { copied++ }) } }
        compose.onNodeWithText("Session 1a2b3c4d · \$0.4210").performClick()
        assertEquals(1, copied)
    }

    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTextCount(text: String) =
        onAllNodes(androidx.compose.ui.test.hasText(text)).fetchSemanticsNodes().size
}
