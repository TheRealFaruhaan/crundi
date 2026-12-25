package mv.obitech.crundi.ui.workbench

import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The workbench comes back to the panel shown last, per project (owner, 22 Dec, O-4): after the app is opened again,
 * after its process was killed, and after a switch of project and back. What is asked for since wins.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
class ShownPanelTest {
    @get:Rule val compose = createComposeRule()

    private val store = WorkbenchStore.memory()
    private val state = ServerState(terminals = listOf(Pane("c1", "crundi", "Chat one"), Pane("c2", "crundi", "Chat two")))

    /** A new controller over the same store: what a restarted app, or a project come back to, has. */
    private fun open(project: String = "crundi") = WorkbenchController(project, store, null, CoroutineScope(Dispatchers.Unconfined), Host.None)

    @Test fun eachProjectKeepsItsOwn() {
        open().apply { sync(state); focus(panes().getValue("t:c2")) }
        assertNull(open("other").focused)
        open("other").apply { sync(state); add(PaneKind.Git) }
        val back = open()
        assertEquals("t:c2", back.focused)
        back.sync(state)
        // Opened on it, not brought in by a slide.
        assertNull(back.reveal)
        assertEquals("t:c2", back.focused)
    }

    @Test fun aWidgetsPaneListedLaterIsBroughtIn() {
        val w = Widget(id = "w1", project = "crundi", title = "Status")
        open().apply { sync(state); setWidgets(listOf(w)); focus(panes().getValue("w:widget-w1")) }
        val back = open()
        back.sync(state)
        assertNull(back.reveal)
        back.setWidgets(listOf(w))
        assertEquals("w:widget-w1", back.reveal)
        // Something else asked for before the widget came: it wins.
        val asked = open()
        asked.sync(state)
        asked.focus(asked.panes().getValue("t:c1"))
        asked.setWidgets(listOf(w))
        assertNull(asked.reveal)
        assertEquals("t:c1", asked.focused)
    }

    @Test fun anEmptyPaneIsKeptAndAGonePanelIsNot() {
        val wb = open().apply { sync(state); splitSlot(tree.leaves().last().id, Mosaic.Dir.Row) }
        val slot = SLOT_DROP + wb.tree.leaves().first { it.key == null }.id
        wb.showSlot(slot)
        val back = open().apply { sync(state) }
        assertEquals(slot, back.focused)
        assertTrue(back.tree.stripColumn(slot) > 0)
        store.setShown("crundi", "t:gone")
        assertEquals(-1, open().apply { sync(state) }.tree.stripColumn("t:gone"))
    }

    private fun draw(first: WorkbenchController): (WorkbenchController) -> Unit {
        var wb by mutableStateOf(first)
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides FakeServices.default(), LocalWorkbenchStore provides store, LocalWorkbench provides wb) { WorkbenchRoute() }
            }
        }
        compose.waitForIdle()
        return { next -> compose.runOnIdle { wb = next }; compose.waitForIdle() }
    }

    private fun shownIs(title: String) = compose.onNode(hasText(title) and isSelected()).assertExists()

    /** F225: a widget's link into another project opens that project on the widget, not on the panel left there. */
    @Test fun aWidgetsLinkIntoAnotherProjectOpensOnItsPane() {
        val w = Widget(id = "w1", project = "other", title = "Status", slot = "cell")
        open("other").apply { sync(state.copy(terminals = listOf(Pane("o1", "other", "Other chat")))); setWidgets(listOf(w)); add(PaneKind.Git) }
        assertTrue(open("other").focused != "w:widget-w1")
        var ops = mv.obitech.crundi.ui.panels.WidgetOps.None
        val services = FakeServices.default()
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides services, LocalWorkbenchStore provides store) { ops = mv.obitech.crundi.ui.panels.rememberWidgetOps("other") }
            }
        }
        compose.runOnIdle { ops.goToPane(w) }
        compose.waitForIdle()
        assertEquals("other", services.shell.state.value.currentProject)
        val there = open("other")
        there.sync(ServerState(terminals = listOf(Pane("o1", "other", "Other chat"))))
        there.setWidgets(listOf(w))
        assertEquals("w:widget-w1", there.focused)
    }

    @Test fun aPhoneOpensOnThePanelLeftThereInEachProject() {
        open().apply { sync(state); for (k in listOf(PaneKind.Files, PaneKind.Git, PaneKind.Media)) add(k) }
        open("other").apply { sync(state); for (k in listOf(PaneKind.Files, PaneKind.Git, PaneKind.Media)) add(k) }
        val to = draw(open().apply { sync(state) })
        shownIs("Media")
        compose.onNodeWithText("Files").performClick()
        compose.waitForIdle()
        shownIs("Files")
        // Another project, on its own panel, and back.
        to(open("other").apply { sync(state) })
        shownIs("Media")
        to(open().apply { sync(state) })
        shownIs("Files")
    }

    /** All stacked: the stack opens scrolled to it. */
    @Test fun aStackOpensAtThePanelLeftThere() {
        val panes = listOf("a", "b", "c", "d").associate { "w:$it" to PaneView("w:$it", PaneKind.Files, "Pane $it", cell = WbCell(it, PaneKind.Files)) }
        val tree = Mosaic.split(Mosaic.Dir.Row, panes.keys.map { Mosaic.leaf(it) })
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides FakeServices.default(), LocalWorkbenchStore provides store) {
                    WorkbenchScreen(WorkbenchUi("crundi", tree, panes, layout = WbLayout.Stack, focused = "w:d"), WorkbenchActions.None) { v -> Text("body " + v.title) }
                }
            }
        }
        compose.waitForIdle()
        compose.onNode(hasText("Pane d") and isSelected()).assertExists()
    }
}
