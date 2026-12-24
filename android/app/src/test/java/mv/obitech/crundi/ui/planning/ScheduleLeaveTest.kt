package mv.obitech.crundi.ui.planning

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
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

    /** Saved from down at the prompt, a new address is shown from the top of its page; another notice moves nothing. */
    @Test @Config(sdk = [35], qualifiers = "w390dp-h700dp") fun aNewAddressIsShownFromTheTop() {
        var notice by mutableStateOf<String?>(null)
        compose.setContent { ScheduleEditScreen(Load.Ready(ScheduleForm(PlanningFakes.hookKey)), projects, PlanningFakes.schedules.services, PlanningFakes.board, notice = notice, hooks = true) }
        val name = hasText(PlanningFakes.hookKey.name) and hasSetTextAction()
        fun down() { compose.onAllNodes(hasSetTextAction()).onLast().performScrollTo(); compose.onNode(name).assertIsNotDisplayed() }
        down()
        compose.runOnIdle { notice = "Address copied" }; compose.onNode(name).assertIsNotDisplayed()
        compose.runOnIdle { notice = SAVED_ADDRESS_BELOW }
        compose.onNodeWithText(SAVED_ADDRESS_BELOW).assertIsDisplayed(); compose.onNode(name).assertIsDisplayed()
    }

    /** Another project: the service is picked anew, the conditions stay as they were written. */
    @Test fun anotherProjectKeepsTheConditions() {
        val f = ScheduleForm(PlanningFakes.schedules.schedules[1])
        f.conditions.clear()
        f.conditions += mv.obitech.crundi.api.model.ScheduleCondition(type = "kanban", taskId = "t1", todoId = "d1")
        f.serviceKey = "crundi:web"
        f.moveTo("other")
        assertEquals("other", f.project); assertEquals("", f.serviceKey)
        assertEquals("t1", f.conditions.single().taskId); assertEquals("d1", f.conditions.single().todoId)
        f.moveTo("other")
        assertEquals("other", f.project)
    }

    /** What a schedule does not say is said in words, never as a gap: a service without a name goes by its key. */
    @Test fun whatAScheduleDoesNotSayIsNeverAGap() {
        assertEquals("Agent · resumes a session", scheduleDoesWords(mv.obitech.crundi.api.model.ScheduleAction(kind = "agent", session = "resume")))
        assertEquals("a card, no status chosen", conditionSummary(mv.obitech.crundi.api.model.ScheduleCondition(type = "kanban", status = "")))
        val a = mv.obitech.crundi.api.model.ScheduleAction(kind = "service", serviceKey = "atlas:web", op = "start")
        assertEquals("Starts web if it is stopped", scheduleDoesWords(a, listOf(mv.obitech.crundi.api.model.ScheduleServiceChoice("atlas:web"))))
    }
}
