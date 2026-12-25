package mv.obitech.crundi.ui

import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.ds.DS_SHEET_DESC
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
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

    /** F180: a dialog or a popover that is a sheet on the phone starts its body where the title starts, as the rows' sheets do. */
    @Config(qualifiers = "w390dp-h844dp")
    @Test fun aFormsBodyStartsUnderItsTitle() {
        val which = androidx.compose.runtime.mutableStateOf("dialog")
        compose.setContent {
            DsTheme {
                val body: @androidx.compose.runtime.Composable () -> Unit = { androidx.compose.material3.Text("Body", Modifier.padding(horizontal = DsDimens.S2)) }
                when (which.value) {
                    "dialog" -> DsDialog({}, "Title", phone = true) { body() }
                    "popover" -> DsPopover(true, {}, "Title", note = "Note") { body() }
                    else -> DsBottomSheet({}, title = "Title") { DsSheetRow(null, "Body", {}) }
                }
            }
        }
        for (w in listOf("dialog", "popover", "rows")) {
            compose.runOnIdle { which.value = w }
            compose.waitForIdle()
            val title = compose.onNodeWithText("Title").getUnclippedBoundsInRoot().left
            assertEquals(w, title.value, compose.onNodeWithText("Body", useUnmergedTree = true).getUnclippedBoundsInRoot().left.value, 0.5f)
            if (w == "popover") assertEquals(title.value, compose.onNodeWithText("Note").getUnclippedBoundsInRoot().left.value, 0.5f)
        }
    }

    @Test fun withoutAnAction() = gap(false)
    @Test fun withAnActionOnTheTitlesLine() = gap(true)
}
