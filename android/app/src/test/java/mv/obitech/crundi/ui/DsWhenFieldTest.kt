package mv.obitech.crundi.ui

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.chats.ComposerActions
import mv.obitech.crundi.ui.chats.SendLaterPick
import mv.obitech.crundi.ui.ds.DsWhenField
import mv.obitech.crundi.ui.ds.DsWhenKind
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** The picker's field, opened and closed: what it hears, and when. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w412dp-h915dp-xhdpi")
class DsWhenFieldTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()
    private var value by mutableStateOf("")
    private val heard = mutableListOf<String>()
    private fun field(kind: DsWhenKind, start: String, optional: Boolean = false) {
        value = start
        compose.setContent { DsTheme { DsWhenField(value, { value = it; heard += it }, kind, "Starts on", optional = optional) } }
        compose.onNodeWithContentDescription("Starts on", substring = true).performClick()
    }

    @Test fun aDayClosesTheDatesPicker() {
        field(DsWhenKind.Date, "2026-12-24")
        compose.onNodeWithText("December 2026").assertIsDisplayed()
        compose.onNodeWithContentDescription("Later month").performClick()
        compose.onNodeWithContentDescription("Tuesday 5 January 2027").performClick()
        compose.onAllNodesWithText("January 2027").assertCountEquals(0)
        assertEquals(listOf("2027-01-05"), heard)
        compose.onNodeWithText("Tue 5 Jan 2027").assertIsDisplayed()
    }

    @Test @Config(qualifiers = "w1000dp-h800dp") fun aTypedTimeIsTakenOnceWithDone() {
        field(DsWhenKind.Time, "09:00")
        compose.onNode(hasSetTextAction()).performTextClearance()
        compose.onNode(hasSetTextAction()).performTextInput("1807")
        assertTrue(heard.isEmpty())
        compose.onNodeWithText("Done").performClick()
        assertEquals(listOf("18:07"), heard)
        compose.onAllNodesWithText("Done").assertCountEquals(0)
    }

    @Test fun clearIsThereOnlyForWhatMayBeEmpty() {
        field(DsWhenKind.DateTime, "2026-12-24T09:00", optional = true)
        compose.onNodeWithText("Clear").performClick()
        assertEquals(listOf(""), heard)
        compose.onNodeWithText("Not set").assertIsDisplayed()
    }

    @Test fun backKeepsTheOldValue() {
        field(DsWhenKind.DateTime, "2026-12-24T09:00")
        compose.onAllNodesWithText("Clear").assertCountEquals(0)
        androidx.test.espresso.Espresso.pressBack()
        compose.waitForIdle()
        compose.onAllNodesWithText("Done").assertCountEquals(0)
        assertTrue(heard.isEmpty())
    }

    @Test fun sendLaterSchedulesWhatWasPicked() {
        val calls = mutableListOf<String>()
        val actions = object : ComposerActions { override fun sendLaterAt(at: Long) { calls += "at" } }
        compose.setContent { DsTheme { SendLaterPick(actions, { calls += "close" }, inPlace = true, phone = true) } }
        compose.onNodeWithText("Schedule").performClick()
        assertEquals(listOf("close", "at"), calls)
    }
}
