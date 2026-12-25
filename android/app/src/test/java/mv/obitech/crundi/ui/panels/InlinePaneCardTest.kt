package mv.obitech.crundi.ui.panels

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The inline card of a widget that is open as a pane in the project shown (F24, F74): the header only, "In a pane"
 * and Go to pane, and no frame of its own (the widget never runs twice). Elsewhere the card is the full one.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class InlinePaneCardTest {
    @get:Rule val compose = createComposeRule()

    private val widgets: List<Widget> = FakeApi.model("widgets", "widgets")

    private fun show(project: String) {
        compose.setContent {
            val scope = rememberCoroutineScope()
            val lists = remember { WidgetListStore(null, scope).seed(project, widgets) }
            // Inspection mode draws the frame's stand-in, which says "widget HTML", in place of its WebView.
            CrundiTheme {
                CompositionLocalProvider(
                    LocalAppServices provides FakeServices.default(), LocalWidgetLists provides lists, LocalInspectionMode provides true,
                ) { InlineWidgetCard(project, "build-board") }
            }
        }
        compose.waitForIdle()
    }

    private fun shows(text: String) = compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty()
    private fun hasButton(label: String) = compose.onAllNodes(hasContentDescription(label)).fetchSemanticsNodes().isNotEmpty()

    @Test fun anOpenCellWidgetIsAPanePlaceholder() {
        show("crundi")
        assertTrue(shows("Android build"))
        assertTrue(shows(IN_A_PANE))
        assertTrue(hasButton("Go to pane"))
        assertFalse(hasButton("Open as a pane"))
        assertFalse("no frame of its own", shows("widget HTML"))
    }

    @Test fun anotherProjectsCardIsTheFullCard() {
        show("dhivo-socials")
        assertTrue(shows("Android build"))
        assertFalse(shows(IN_A_PANE))
        assertTrue(hasButton("Open as a pane"))
        assertTrue("its frame", shows("widget HTML"))
    }
}
