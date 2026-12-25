package mv.obitech.crundi.ui.planning

import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F249: a step without its own label is called by its person on the canvas, as the web's nodeTitle; one with a label
 * keeps it; one with neither says what it is.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w1280dp-h800dp")
class FactoryStepNameTest {
    @get:Rule val compose = createComposeRule()

    private fun count(words: String) = compose.onAllNodes(hasText(words)).fetchSemanticsNodes().size

    private fun factory(label: String) = FactoryGraphFixtures.finishOnward.let { f0 ->
        f0.copy(
            roster = f0.roster.map { if (it.id == "mt") it.copy(name = "Mira the tester") else it },
            nodes = f0.nodes.map { if (it.id == "mt") it.copy(label = label) else it } + FactoryNodeOf.empty(f0.nodes.first { it.id == "mt" }),
        )
    }

    @Test fun `a step without a label shows its person's name`() {
        compose.setContent { CrundiTheme { FactoryGraph(factory(""), null, null, {}, overview = true) } }
        compose.waitUntil(10_000) { count("Mira the tester") > 0 }
        assertEquals("the person's name, on the step without a label", 1, count("Mira the tester"))
        assertTrue("a step with neither a label nor a person says what it is", count("Employee") >= 1)
    }

    @Test fun `a step with a label keeps it`() {
        compose.setContent { CrundiTheme { FactoryGraph(factory("Checks the app"), null, null, {}, overview = true) } }
        compose.waitUntil(10_000) { count("Checks the app") > 0 }
        assertEquals("its own label, not its person's name", 0, count("Mira the tester"))
    }
}

/** A step with neither a label nor a person, beside [near]. */
private object FactoryNodeOf {
    fun empty(near: mv.obitech.crundi.api.model.FactoryNode) =
        mv.obitech.crundi.api.model.FactoryNode("nobody", "employee", "", mv.obitech.crundi.api.model.Position(near.position.x, near.position.y + 400), "")
}
