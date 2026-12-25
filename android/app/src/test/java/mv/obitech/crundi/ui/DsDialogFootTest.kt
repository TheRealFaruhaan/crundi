package mv.obitech.crundi.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F38 (UAT 7c, UI-B1): a long dialog at 1280 keeps its title and its foot where they are, scrolls only its body, and
 * may grow to the window's height less 24; its fields and selects are one height (32).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w1280dp-h800dp")
class DsDialogFootTest {
    @get:Rule val compose = createComposeRule()

    private fun longForm() = compose.setContent {
        DsTheme {
            DsDialogPanel("Add a secret", {}, Modifier.testTag("panel"), closeButton = false) {
                Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2)) {
                    repeat(30) { i -> Text("Field $i", Modifier.padding(vertical = DsDimens.S2)) }
                    DsTextField("", {}, Modifier.fillMaxWidth().testTag("field"))
                    DsAskButtons("Add", {}, {}, phone = false)
                }
            }
        }
    }

    @Test fun theFootStaysInViewWhileTheBodyScrolls() {
        longForm()
        val panel = compose.onNodeWithTag("panel").getUnclippedBoundsInRoot()
        // The foot is under the body, inside the panel, whatever the body's length.
        compose.onNodeWithText("Add").assertIsDisplayed()
        compose.onNodeWithText("Cancel").assertIsDisplayed()
        val add = compose.onNodeWithText("Add").getUnclippedBoundsInRoot()
        assertTrue("Add (${add.bottom}) is inside the panel (${panel.bottom})", add.bottom <= panel.bottom)
        // The title too; the body scrolls between them.
        compose.onNodeWithText("Add a secret").assertIsDisplayed()
        compose.onNodeWithText("Field 29").performScrollTo()
        compose.onNodeWithText("Add a secret").assertIsDisplayed()
        compose.onNodeWithText("Add").assertIsDisplayed()
    }

    @Test fun itGrowsToTheWindowLess24() {
        longForm()
        val panel = compose.onNodeWithTag("panel").getUnclippedBoundsInRoot()
        assertEquals(800f - 24f, (panel.bottom - panel.top).value, 1f)
    }

    @Test fun itsFieldsAreAsHighAsItsSelects() {
        longForm()
        compose.onNodeWithTag("field").performScrollTo()
        val f = compose.onNodeWithTag("field").getUnclippedBoundsInRoot()
        assertEquals(32f, (f.bottom - f.top).value, 0.5f)
    }
}
