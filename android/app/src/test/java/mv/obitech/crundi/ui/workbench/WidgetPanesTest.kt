package mv.obitech.crundi.ui.workbench

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.ui.shell.Host
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Widgets as workbench panes (phase 6 fix round): a widget Claude places in a cell appears in the workbench once the
 * list says so (F25); Open as a pane puts it beside its chat (F43); a picked widget's pane carries its title (F55).
 */
class WidgetPanesTest {
    private fun controller() = WorkbenchController("crundi", WorkbenchStore.memory(), null, CoroutineScope(Dispatchers.Unconfined), Host.None)
    private val state = ServerState(terminals = listOf(Pane("c1", "crundi", "Chat"), Pane("c2", "crundi", "Other")))

    @Test fun aWidgetPlacedInACellAppearsInTheWorkbench() {
        val wb = controller()
        wb.sync(state)
        assertFalse(wb.tree.hasKey("w:widget-board"))
        wb.setWidgets(listOf(Widget("board", title = "Build board", slot = "cell"), Widget("dockd", slot = "dock", chat = "c1")))
        assertTrue(wb.tree.hasKey("w:widget-board"))
        assertFalse(wb.tree.hasKey("w:widget-dockd"))
        val v = wb.panes()["w:widget-board"]!!
        assertEquals(PaneKind.Panel, v.kind)
        assertEquals("Build board", v.title)
        // Closed (or moved away) by the list: its pane goes.
        wb.setWidgets(listOf(Widget("board", title = "Build board", slot = "cell", state = "closed")))
        assertFalse(wb.tree.hasKey("w:widget-board"))
    }

    /** Before the first server state the list waits, and catches up when the state arrives. */
    @Test fun aListBeforeTheFirstStateCatchesUp() {
        val wb = controller()
        wb.setWidgets(listOf(Widget("board", slot = "cell")))
        wb.sync(state)
        assertTrue(wb.tree.hasKey("w:widget-board"))
    }

    @Test fun openAsAPaneGoesBesideItsChat() {
        val wb = controller()
        wb.sync(state)
        val before = wb.tree.keys()
        assertEquals(listOf("t:c1", "t:c2"), before)
        wb.openWidget("board", "Build board", besideChat = "c1")
        assertEquals(listOf("t:c1", "w:widget-board", "t:c2"), wb.tree.keys())
        assertEquals("w:widget-board", wb.ui().focused)
        // Without its chat on screen it takes the first free place, as before.
        wb.openWidget("other", "", besideChat = "gone")
        assertEquals("w:widget-other", wb.tree.keys().last())
        assertEquals("Widget", wb.panes()["w:widget-other"]!!.title)
    }

    @Test fun anotherProjectsCardIsPlacedWhenItsPaneAppears() {
        val wb = controller()
        wb.sync(state)
        WidgetPaneWish.beside("board", "c1")
        wb.setWidgets(listOf(Widget("board", slot = "cell")))
        assertEquals(listOf("t:c1", "w:widget-board", "t:c2"), wb.tree.keys())
        assertEquals(null, WidgetPaneWish.take("w:widget-board"))
    }

    /** F86: a list asked for before Open as a pane, coming back after a state sync, does not drop the new pane. */
    @Test fun aLateListKeepsANewPane() {
        val wb = controller()
        wb.sync(state)
        wb.openWidget("board", "Build board", besideChat = "c1")
        wb.sync(state)
        wb.setWidgets(emptyList())
        assertTrue(wb.tree.hasKey("w:widget-board"))
        assertEquals("Build board", wb.panes()["w:widget-board"]!!.title)
        // Once a list has it, the list rules: closed there, it goes.
        wb.setWidgets(listOf(Widget("board", title = "Build board", slot = "cell")))
        wb.setWidgets(listOf(Widget("board", title = "Build board", slot = "cell", state = "closed")))
        assertFalse(wb.tree.hasKey("w:widget-board"))
    }

    /** F86: a wish for a pane already in the layout is spent, so it never moves the pane later. */
    @Test fun aWishForAPaneAlreadyThereIsTaken() {
        val wb = controller()
        wb.sync(state)
        wb.setWidgets(listOf(Widget("board", slot = "cell")))
        val keys = wb.tree.keys()
        WidgetPaneWish.beside("board", "c1")
        wb.sync(state)
        assertEquals(keys, wb.tree.keys())
        assertEquals(null, WidgetPaneWish.take("w:widget-board"))
    }

    @Test fun goToPaneFocusesIt() {
        val wb = controller()
        wb.sync(state)
        wb.setWidgets(listOf(Widget("board", slot = "cell")))
        wb.goToWidget("board")
        assertEquals("w:widget-board", wb.ui().focused)
        assertEquals("w:widget-board", wb.reveal)
    }

    @Test fun aPickedWidgetsPaneHasItsTitle() {
        val wb = controller()
        wb.sync(state)
        wb.add(PaneKind.Panel)
        val picker = wb.tree.keys().first { it.startsWith("w:") && !it.startsWith("w:widget-") }
        wb.swapPicker(picker, "board", "Build board")
        assertTrue(wb.tree.hasKey("w:widget-board"))
        assertFalse(wb.tree.hasKey(picker))
        assertEquals("Build board", wb.panes()["w:widget-board"]!!.title)
    }
}
