package mv.obitech.crundi.ui.planning

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.FactoryTrigger
import mv.obitech.crundi.screens.PlanningFakes
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** A trigger whose factory was deleted says so in its picker, and Save asks for another instead of sending it. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w1280dp-h1600dp")
class TriggerGoneTest {
    @get:Rule val compose = createComposeRule()

    @Test fun saveAsksForAnotherFactory() {
        val saved = mutableListOf<FactoryTrigger>()
        compose.setContent {
            CrundiTheme { TriggerEditScreen(Load.Ready(PlanningFakes.triggers[0].copy(factoryId = "fac_gone") to PlanningFakes.summaries), onSave = { saved += it }) }
        }
        compose.onNodeWithText("No longer there").assertExists()
        compose.onAllNodesWithText(FactoryWords.PICK_ANOTHER).assertCountEquals(0)
        compose.onNodeWithText("Save").performClick()
        compose.onNodeWithText("This factory is no longer there: pick another").assertExists()
        assertEquals(0, saved.size)
        val other = PlanningFakes.summaries.first { it.runnable }
        compose.onNodeWithText("No longer there").performClick()
        compose.onNodeWithText(other.name).performClick()
        compose.onAllNodesWithText(FactoryWords.PICK_ANOTHER).assertCountEquals(0)
        compose.onNodeWithText("Save").performClick()
        assertEquals(listOf(other.id), saved.map { it.factoryId })
    }
}
