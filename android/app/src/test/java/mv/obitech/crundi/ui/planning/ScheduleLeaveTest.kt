package mv.obitech.crundi.ui.planning

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.screens.PlanningFakes
import mv.obitech.crundi.ui.ds.DsLeaveAsk
import mv.obitech.crundi.ui.shell.ProjectSummary
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F51 on Schedule (F75): the edit page, with a field changed, asks the one shared question on Back, the words of
 * DsLeaveAsk ("Leave this page?" / "What you changed here is not saved.", Stay and Leave), as every page does.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w1280dp-h800dp")
class ScheduleLeaveTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val projects = listOf(ProjectSummary("crundi", "Crundi", "/home/farhan/crundi"))

    private fun page(form: ScheduleForm, left: () -> Unit) = compose.setContent {
        val back = scheduleLeaveGuard(form.dirty, left)
        ScheduleEditScreen(Load.Ready(form), projects, PlanningFakes.schedules.services, PlanningFakes.board, onBack = back)
    }

    private fun pressBack() {
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
    }

    @Test fun aChangedScheduleAsksTheSharedQuestionOnBack() {
        val s = PlanningFakes.schedules.schedules[1]
        var left = 0
        page(ScheduleForm(s)) { left++ }
        compose.onNode(hasText(s.name) and hasSetTextAction()).performTextReplacement("Nightly build and test")
        // The page's own back (the crumb "Schedule"; the arrow on the phone) asks.
        compose.onNodeWithText("Schedule").performClick()
        assertEquals("Leave this page?", DsLeaveAsk.title)
        compose.onNodeWithText(DsLeaveAsk.title).assertIsDisplayed()
        compose.onNodeWithText("What you changed here is not saved.").assertIsDisplayed()
        compose.onNodeWithText("Stay").performClick()
        compose.runOnIdle { assertEquals("Stay keeps the page", 0, left) }
        // So does the system's Back.
        pressBack()
        compose.onNodeWithText(DsLeaveAsk.title).assertExists()
        compose.onNodeWithText("Leave").performClick()
        compose.runOnIdle { assertEquals("Leave goes back", 1, left) }
    }

    @Test fun anUnchangedOneJustGoesBack() {
        var left = 0
        page(ScheduleForm(PlanningFakes.schedules.schedules[1])) { left++ }
        // Nothing changed: the page's own back (the crumb) goes at once, with no question.
        compose.onNodeWithText("Schedule").performClick()
        compose.runOnIdle { assertEquals(1, left) }
        assertEquals(0, compose.onAllNodes(hasText(DsLeaveAsk.title)).fetchSemanticsNodes().size)
    }
}
