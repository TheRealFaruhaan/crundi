package mv.obitech.crundi.ui

import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.Worktree
import mv.obitech.crundi.api.model.WorktreeCleanUp
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.shell.worktreeCleanUpAlt
import mv.obitech.crundi.ui.shell.worktreeCleanUpSpec
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F102: Remove and Clean up open with the focus on Cancel, as the web's, so Enter never removes anything; a question
 * with Close alone gives Close the focus. A button takes the focus from a keyboard (where Enter is), never from a touch.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "+w1280dp-h800dp-land-mdpi")
class DsAskFocusTest {
    @get:Rule val compose = createComposeRule()

    /** Out of touch mode, as with a keyboard: the dialog's own window too. */
    private fun ask(spec: DsAskSpec, alt: mv.obitech.crundi.ui.ds.DsAskAlt? = null) {
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        compose.setContent { DsTheme { DsAsk(spec, {}, {}, alt = alt) } }
        compose.waitForIdle()
    }

    @Test fun removeOpensOnCancel() {
        ask(DsAskSpec(title = "Remove spike?", body = "Its folder goes.", confirm = "Remove", danger = true))
        compose.onNodeWithText("Cancel").assertIsFocused()
        compose.onNodeWithText("Remove").assertIsNotFocused()
    }

    @Test fun cleanUpOpensOnCancel() {
        fun r(j: String) = CrundiJson.decodeFromString(Worktree.serializer(), j)
        val c = WorktreeCleanUp.of(listOf(
            r("""{"alias":"crundi@try-a","name":"try-parser","state":"gone","detached":true,"loose":2}"""),
            r("""{"alias":"crundi@try-b","name":"spike/cache","state":"gone","detached":true,"loose":1}"""),
        ))
        ask(worktreeCleanUpSpec(c), worktreeCleanUpAlt(c))
        compose.onNodeWithText("Cancel").assertIsFocused()
        compose.onNodeWithText("Clean up and lose them").assertIsNotFocused()
    }

    @Test fun closeAloneHasTheFocus() {
        ask(DsAskSpec(title = "Remove login-page", body = "The terminal \"Shell\" runs in it. Close it first.", confirm = "", cancel = "Close", closeOnly = true))
        compose.onNodeWithText("Close").assertIsFocused()
    }
}
