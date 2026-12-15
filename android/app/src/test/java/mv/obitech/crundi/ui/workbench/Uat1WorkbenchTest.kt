package mv.obitech.crundi.ui.workbench

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.shell.Host
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * UAT round 1 on the workbench: a chip's dot says the pane's own state to a screen reader (F181); Move left and
 * Move right are unavailable, saying why, where there is no column on that side (F164); the empty slot offers
 * the web's kinds in its order (F154); the launcher's words are in sentence case (F163).
 */
class Uat1WorkbenchTest {
    private fun controller(store: WorkbenchStore = WorkbenchStore.memory()) =
        WorkbenchController("crundi", store, null, CoroutineScope(Dispatchers.Unconfined), Host.None)

    @Test fun anIdleLivePaneIsRunningNotClosed() {
        val idle = PaneView("t:c1", PaneKind.Chat, "Chat", AgentState.Idle, pane = Pane("c1", "crundi", "Chat", status = "running", reason = "restart"))
        assertEquals("Running", chipDot(idle)!!.word)
        val idleTerminal = PaneView("t:t1", PaneKind.Terminal, "Shell", AgentState.Idle, pane = Pane("t1", "crundi", "Shell", kind = "terminal", status = "running"))
        assertEquals("Running", chipDot(idleTerminal)!!.word)
        // A state with its own word keeps it.
        assertEquals("Working", chipDot(PaneView("t:c2", PaneKind.Chat, "Chat", AgentState.Working))!!.word)
        assertEquals("Needs input", chipDot(PaneView("t:c3", PaneKind.Chat, "Chat", AgentState.NeedsInput))!!.word)
        // Only a parked pane says why it was closed.
        val parked = PaneView.ofPane(Pane("p1", "crundi", "Old", kind = "parked", paneKind = "ui", reason = "restart", status = "parked"))
        assertEquals("Closed when Crundi restarted", chipDot(parked)!!.word)
        val putAway = PaneView.ofPane(Pane("p2", "crundi", "Old", kind = "parked", paneKind = "ui", reason = "manual", status = "parked"))
        assertEquals("Closed", chipDot(putAway)!!.word)
        // Panels have no dot.
        assertNull(chipDot(PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))))
    }

    @Test fun aMoveWithNothingOnThatSideIsUnavailableAndSaysWhy() {
        val c = controller()
        c.add(PaneKind.Files)
        val v = c.panes().values.single { it.kind == PaneKind.Files }
        // On its own: neither way.
        assertFalse(c.canMove(v, -1)); assertFalse(c.canMove(v, 1))
        val rows = layoutRows(v, c).associateBy { it.title }
        assertEquals("Nothing to its left", rows.getValue("Move left").why)
        assertEquals("Nothing to its right", rows.getValue("Move right").why)
        assertNull(rows.getValue("Split right").why)
        // Two columns: the left one can go right only, the right one left only.
        c.add(PaneKind.Git)
        val files = c.panes().values.single { it.kind == PaneKind.Files }
        val git = c.panes().values.single { it.kind == PaneKind.Git }
        assertEquals(listOf(files.key, git.key), c.tree.columns().map { it.keys().single() })
        assertFalse(c.canMove(files, -1)); assertTrue(c.canMove(files, 1))
        assertTrue(c.canMove(git, -1)); assertFalse(c.canMove(git, 1))
        assertEquals(listOf(null, "Nothing to its right"), layoutRows(git, c).filter { it.title.startsWith("Move") }.map { it.why })
        assertEquals(listOf("Nothing to its left", null), layoutRows(files, c).filter { it.title.startsWith("Move") }.map { it.why })
        // The default (a test, a kind without a controller) keeps both.
        assertTrue(layoutRows(v, PaneActions.None).all { it.why == null })
    }

    @Test fun theEmptySlotOffersTheWebsKindsInItsOrder() {
        assertEquals(
            listOf("Terminal", "Files", "Git", "Kanban", "Notes", "Mindmap", "Media", "Browser", "Factory", "Panel"),
            PaneKind.addable.map { it.label },
        )
    }

    @Test fun theLauncherIsInSentenceCase() {
        assertEquals(listOf("Empty shell", "Claude UI mode", "Claude UI mode, skip permissions", "Terminal", "Terminal, skip permissions"), LaunchMode.entries.map { it.label })
    }
}
