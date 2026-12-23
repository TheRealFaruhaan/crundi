package mv.obitech.crundi.ui

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.ds.DsListPage
import mv.obitech.crundi.ui.ds.DsOutLine
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsSearch
import mv.obitech.crundi.ui.ds.DsSecretField
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsTwoPane
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** What the page frame of phase 7c does (ui/ds/DsPage.kt): one step back, scroll kept, search, following output, the eye. */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w412dp-h800dp-xhdpi")
class DsPageTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun has(text: String) = compose.onAllNodes(androidx.compose.ui.test.hasText(text)).fetchSemanticsNodes().isNotEmpty()

    @Test fun narrowShowsOneAtATimeAndBackGoesOneStepUpKeepingTheListsScroll() {
        var open by mutableStateOf<String?>(null)
        compose.setContent {
            DsTheme { DsTwoPane(open, { open = null }, list = { DsListPage { items(200) { Text("Row $it") } } }) { o, both -> Text("Detail $o $both") } }
        }
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(150)
        compose.onNodeWithText("Row 150").assertIsDisplayed()
        open = "a"
        compose.onNodeWithText("Detail a false").assertIsDisplayed()
        assertFalse(has("Row 150"))
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertNull(open)
        compose.onNodeWithText("Row 150").assertIsDisplayed()
        assertFalse(compose.activity.isFinishing)
    }

    @Test @Config(qualifiers = "w900dp-h800dp") fun wideByItsOwnWidth() {
        var w by mutableStateOf(760.dp)
        compose.setContent { DsTheme { Box(Modifier.width(w)) { DsTwoPane("a", {}, list = { Text("List") }) { _, both -> Text("Both $both") } } } }
        compose.onNodeWithText("List").assertIsDisplayed()
        compose.onNodeWithText("Both true").assertIsDisplayed()
        w = 759.dp
        compose.onNodeWithText("Both false").assertIsDisplayed()
        assertFalse(has("List"))
    }

    @Test fun thePhonesSearchOpensUnderTheBarAndEscClearsThenCloses() {
        val s = DsSearch()
        compose.setContent { DsTheme { DsPageBar("Notes", search = s, searchHint = "Search pages") } }
        compose.onNodeWithContentDescription("Search pages").performClick()
        val field = compose.onNode(androidx.compose.ui.test.hasSetTextAction())
        field.performTextInput("rel")
        assertEquals("rel", s.text)
        field.performKeyInput { pressKey(Key.Escape) }
        assertEquals("", s.query)
        assertTrue(s.open)
        field.performKeyInput { pressKey(Key.Escape) }
        assertFalse(s.open)
    }

    @Test fun outputFollowsItsEndUntilScrolledUp() {
        var lines by mutableStateOf((1..200).map { DsOutLine("line $it") })
        compose.setContent { DsTheme { DsOutputBox(lines) } }
        compose.onNodeWithText("line 200").assertIsDisplayed()
        lines = lines + DsOutLine("line 201")
        compose.onNodeWithText("line 201").assertIsDisplayed()
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(20)
        compose.waitForIdle()
        lines = lines + DsOutLine("line 202")
        compose.waitForIdle()
        assertFalse(has("line 202"))
        compose.onNodeWithText("line 21").assertIsDisplayed()
    }

    @Test fun theHiddenFieldShowsItsTextOnlyWithTheEye() {
        compose.setContent { DsTheme { DsSecretField("hunter2", {}, Modifier.testTag("f"), passphrase = true, eye = true) } }
        // What is drawn: a password field stays marked as one for the keyboard and the screen reader.
        fun hidden() = compose.onNodeWithTag("f").fetchSemanticsNode().config.getOrNull(SemanticsProperties.EditableText)?.text != "hunter2"
        assertTrue(hidden())
        compose.onNodeWithContentDescription("Show").performClick()
        assertFalse(hidden())
        compose.onNodeWithContentDescription("Hide").performClick()
        assertTrue(hidden())
    }

    @Test fun aSwitchRowIsOneSwitch() {
        var on by mutableStateOf(false)
        compose.setContent { DsTheme { Column { DsSettingSwitch("Every night", on, { on = it }) } } }
        compose.onNodeWithText("Every night").assertHeightIsAtLeast(56.dp).performClick().assertIsOn()
        assertTrue(on)
    }
}
