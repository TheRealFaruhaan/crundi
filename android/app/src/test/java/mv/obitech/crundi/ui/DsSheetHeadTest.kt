package mv.obitech.crundi.ui

import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.ds.DS_SHEET_DESC
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** A sheet's title and its description are one group (F23): at most 4 apart, with or without an action on the title's line (F22). */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class DsSheetHeadTest {
    @get:Rule val compose = createComposeRule()

    private fun gap(withAction: Boolean) {
        compose.setContent {
            DsTheme {
                DsSheetSurface(
                    title = "Agents", description = "2 running, 2 finished",
                    headAction = if (withAction) ({ DsButton("Dismiss all", {}, variant = DsButtonVariant.Ghost, small = true) }) else null,
                ) {}
            }
        }
        val title = compose.onNodeWithText("Agents").getUnclippedBoundsInRoot()
        val desc = compose.onNodeWithTag(DS_SHEET_DESC).getUnclippedBoundsInRoot()
        val between = desc.top - title.bottom
        assertTrue("title and description are ${between} apart", between >= 0.dp && between <= 4.dp)
        if (withAction) {
            val action = compose.onNodeWithText("Dismiss all").getUnclippedBoundsInRoot()
            assertTrue("the action stands on the title's line", action.top <= title.bottom && action.bottom >= title.top)
        }
    }

    @Test fun withoutAnAction() = gap(false)
    @Test fun withAnActionOnTheTitlesLine() = gap(true)
}
