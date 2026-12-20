package mv.obitech.crundi.ui.workbench

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.Collaborator
import mv.obitech.crundi.api.model.FactoryRole
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.shell.Host
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Phase 2's workbench logic (the build spec's 3.6, 3.12, Q4, Q9b): the five
 * layout presets as the web lays them out, Pin kept in the layout (and so in
 * the phone's store) and respected by the presets, Share the width out again,
 * moving and dragging, and what each kind of pane's header says.
 */
class Shell2WorkbenchLogicTest {
    private fun controller(store: WorkbenchStore = WorkbenchStore.memory()) =
        WorkbenchController("crundi", store, null, CoroutineScope(Dispatchers.Unconfined), Host.None)

    // ─── Presets ───

    @Test fun thePresetsAreTheWebsInItsOrderAndWords() {
        assertEquals(listOf("2 columns", "3 columns", "2×2 cross", "Left + right split", "Top + bottom split"), WbPreset.entries.map { it.label })
        assertEquals(listOf("cols2", "cols3", "cross4", "left-right2", "top-bottom2"), WbPreset.entries.map { it.key })
    }

    @Test fun twoColumnsPutsTheRestAsColumnsAtTheEnd() {
        val t = presetTree(WbPreset.TwoColumns, listOf("a", "b", "c"))
        assertEquals(listOf("a", "b", "c"), t.columns().map { it.keys().single() })
    }

    @Test fun threeColumnsWithTwoPanesLeavesAnEmptySlot() {
        val t = presetTree(WbPreset.ThreeColumns, listOf("a", "b"))
        assertEquals(listOf("a", "b", null), t.leaves().map { it.key })
        assertEquals(3, t.columns().size)
    }

    @Test fun theCrossIsTwoColumnsOfTwo() {
        val t = presetTree(WbPreset.Cross, listOf("a", "b", "c", "d"))
        // As the web's cross4: row [col [0, 2], col [1, 3]].
        assertEquals(listOf(listOf("a", "c"), listOf("b", "d")), t.columns().map { it.keys() })
        assertTrue(t.columns().all { it is Mosaic.Split && it.dir == Mosaic.Dir.Col })
    }

    @Test fun leftRightAndTopBottomSplits() {
        val lr = presetTree(WbPreset.LeftRightSplit, listOf("a", "b", "c"))
        assertEquals(listOf(listOf("a"), listOf("b", "c")), lr.columns().map { it.keys() })
        val tb = presetTree(WbPreset.TopBottomSplit, listOf("a", "b", "c"))
        assertTrue(tb is Mosaic.Split && tb.dir == Mosaic.Dir.Col)
        val bottom = (tb as Mosaic.Split).kids[1]
        assertTrue(bottom is Mosaic.Split && bottom.dir == Mosaic.Dir.Row)
        assertEquals(listOf("a", "b", "c"), tb.keys())
    }

    @Test fun aPresetKeepsEachPinWhereverItsPaneLands() {
        var t: Mosaic = Mosaic.split(Mosaic.Dir.Row, listOf(Mosaic.leaf("a"), Mosaic.leaf("b")))
        t = t.setPin(t.leafOf("b")!!.id, Pin(420f, 300f))
        val p = presetTree(WbPreset.Cross, t.keys(), t.pins())
        assertEquals(Pin(420f, 300f), p.leafOf("b")!!.pin)
        assertNull(p.leafOf("a")!!.pin)
    }

    // ─── Pin ───

    @Test fun aPinIsKeptInTheWebsShape() {
        var t: Mosaic = Mosaic.leaf("a")
        t = t.setPin(t.leafOf("a")!!.id, Pin(500f, null))
        val back = Mosaic.fromJson(t.toJson())!!
        assertEquals(Pin(500f, null), back.leafOf("a")!!.pin)
        // A layout the web wrote, with its pin.
        val web = Mosaic.fromJson("""{"t":"split","_id":"s","dir":"row","sizes":[50,50],"kids":[{"t":"leaf","_id":"l1","key":"live:x","pin":{"w":320,"h":null}},{"t":"leaf","_id":"l2","key":"w:y"}]}""")!!
        assertEquals(Pin(320f, null), web.leafOf("live:x")!!.pin)
        assertNull(web.leafOf("w:y")!!.pin)
    }

    @Test fun pinningAPaneIsSavedAndUnpinningTakesItAway() {
        val store = WorkbenchStore.memory()
        val wb = controller(store)
        wb.add(PaneKind.Files)
        val v = wb.panes().values.single()
        wb.pin(v, Pin(480f, 600f))
        assertTrue(wb.pinned(v.key))
        assertEquals(Pin(480f, 600f), store.tree("crundi")!!.leafOf(v.key)!!.pin)
        // On the phone the pin keeps the place only: no size.
        wb.pin(v, null)
        assertFalse(wb.pinned(v.key))
        wb.pin(v, null)
        assertEquals(Pin(), store.tree("crundi")!!.leafOf(v.key)!!.pin)
    }

    @Test fun shareTheWidthOutAgainKeepsTheShapeAndThePins() {
        val wb = controller()
        wb.add(PaneKind.Files)
        wb.add(PaneKind.Git)
        wb.add(PaneKind.Kanban)
        val git = wb.panes().values.first { it.kind == PaneKind.Git }
        wb.split(git, Mosaic.Dir.Col)
        wb.resize(wb.tree.id, listOf(70f, 20f, 10f))
        wb.pin(git, Pin(300f, null))
        wb.fit()
        val root = wb.tree as Mosaic.Split
        assertEquals(Mosaic.even(3), root.sizes)
        assertTrue("the split down stays", root.kids[1] is Mosaic.Split)
        assertTrue(wb.pinned(git.key))
    }

    @Test fun aPresetFromTheControllerKeepsThePin() {
        val wb = controller()
        for (k in listOf(PaneKind.Files, PaneKind.Git, PaneKind.Kanban)) wb.add(k)
        val files = wb.panes().values.first { it.kind == PaneKind.Files }
        wb.pin(files, Pin(400f, null))
        wb.preset(WbPreset.LeftRightSplit)
        assertEquals(2, wb.tree.columns().size)
        assertEquals(Pin(400f, null), wb.tree.leafOf(files.key)!!.pin)
    }

    @Test fun aPinnedPaneIsNotMovedOrSwapped() {
        val wb = controller()
        wb.add(PaneKind.Files)
        wb.add(PaneKind.Git)
        val files = wb.panes().values.first { it.kind == PaneKind.Files }
        val git = wb.panes().values.first { it.kind == PaneKind.Git }
        wb.pin(files, null)
        val before = wb.tree
        wb.move(git, -1)
        assertEquals(before, wb.tree)
        assertNotNull(wb.notice)
        wb.notice = null
        wb.dropOn(git, files.key)
        assertEquals(before, wb.tree)
        assertNotNull(wb.notice)
        // Unpinned, they trade places.
        wb.pin(files, null)
        wb.dropOn(git, files.key)
        assertEquals(listOf(git.key, files.key), wb.tree.keys())
    }

    /** An empty slot takes a held pane (the web's empty leaf, F154): the pane moves there and its old place closes up. */
    @Test fun aPaneDropsIntoAnEmptySlot() {
        val wb = controller()
        wb.add(PaneKind.Files)
        wb.add(PaneKind.Git)
        val files = wb.panes().values.first { it.kind == PaneKind.Files }
        val git = wb.panes().values.first { it.kind == PaneKind.Git }
        wb.splitSlot(wb.tree.leafOf(git.key)!!.id, Mosaic.Dir.Col)
        val slot = wb.tree.leaves().first { it.key == null }
        val leavesBefore = wb.tree.leaves().size
        wb.dropOn(files, SLOT_DROP + slot.id)
        assertEquals(files.key, wb.tree.leaves().first { it.id == slot.id }.key)
        // The old place closed up: one leaf fewer, no empty slot left.
        assertEquals(leavesBefore - 1, wb.tree.leaves().size)
        assertTrue(wb.tree.leaves().none { it.key == null })
    }

    @Test fun theLayoutChoiceIsKept() {
        val store = WorkbenchStore.memory()
        val wb = controller(store)
        wb.setLayout(WbLayout.Stack)
        assertEquals(WbLayout.Stack, store.layout)
        wb.toggleLayout()
        assertEquals(WbLayout.Columns, wb.layout)
        assertEquals(WbLayout.Columns, store.layout)
    }

    @Test fun aFixedSizeIsSummedAlongAndTakenAcross() {
        val t = Mosaic.Split("s", Mosaic.Dir.Row, listOf(Mosaic.Leaf("a", "a", Pin(300f, 200f)), Mosaic.Leaf("b", "b", Pin(100f, null))), listOf(50f, 50f))
        assertEquals(Pin(408f, 200f), t.fixed(8f))
        val loose = t.copy(kids = t.kids + Mosaic.Leaf("c", "c"), sizes = Mosaic.even(3))
        assertEquals(Pin(null, 200f), loose.fixed(8f))
    }

    // ─── What a header says (Q4, Q12, 3.6) ───

    @Test fun eachStateHasItsDotAndWord() {
        fun chat(state: String?, status: String = "running") = PaneView.ofPane(Pane("c", "p", "Chat", agentState = state, status = status))
        assertEquals(DsDotKind.Warn to "Needs input", paneState(chat("needs-input"))!!.let { it.dot to it.word })
        val working = paneState(chat("working"))!!
        assertEquals(DsDotKind.Ok to "Working", working.dot to working.word)
        assertTrue("only a working chat's dot is live", working.live)
        assertEquals(DsDotKind.Warn to "Waiting", paneState(chat("waiting"))!!.let { it.dot to it.word })
        assertEquals(DsDotKind.Ok, paneState(chat("idle"))!!.dot)
        assertFalse(paneState(chat("idle"))!!.live)
        assertEquals(DsDotKind.Idle to "Exited", paneState(chat("idle", status = "exited"))!!.let { it.dot to it.word })
        val parked = PaneView.ofPane(Pane("x", "p", "Old", kind = "parked", paneKind = "ui", reason = "idle"))
        assertEquals(DsDotKind.Parked, paneState(parked)!!.dot)
        assertEquals("Closed while idle", paneHead(parked).kind)
        assertNull(paneState(PaneView("w:f", PaneKind.Files, "Files")))
    }

    @Test fun eachKindHasItsHeader() {
        val c = paneHead(PaneView.ofPane(Pane("c", "p", "Fix the build", agentState = "idle", status = "running")))
        assertEquals("message-square" to "Chat", c.icon to c.kind)
        assertTrue(c.closeTwoStep)
        val pc = paneHead(PaneView.ofPane(Pane("c", "p", "On a PC", where = "worker:1", pc = ChatPc("worker:1", "Studio PC", online = true))))
        assertEquals("Chat · Studio PC", pc.kind)
        val away = paneHead(PaneView.ofPane(Pane("c", "p", "On a PC", where = "worker:1", pc = ChatPc("worker:1", "Studio PC", online = false))))
        assertEquals("Chat · Studio PC · PC offline", away.kind)
        // Whose chat it is (on the owner's screen only) and a run's Director, as the web's kind (C2).
        val theirs = PaneView.ofPane(Pane("c", "p", "Theirs", collaborator = Collaborator("u1", "Mia")))
        assertEquals("Chat · Mia", paneHead(theirs).kind)
        assertEquals("Chat", paneHead(theirs, owner = false).kind)
        assertEquals("Chat · Factory", paneHead(PaneView.ofPane(Pane("c", "p", "Director", factory = FactoryRole("r1", "manager")))).kind)
        val t = paneHead(PaneView.ofPane(Pane("t", "p", "Shell", kind = "terminal", status = "running")))
        assertEquals("terminal" to "Terminal", t.icon to t.kind)
        val n = paneHead(PaneView.ofPending(PendingCell("n")))
        assertEquals(Triple("plus", "New panel", "Remove"), Triple(n.icon, n.title, n.closeLabel))
        assertFalse(n.closeTwoStep)
        val f = paneHead(PaneView("w:f", PaneKind.Files, "Files"))
        assertEquals("folder" to "Close panel", f.icon to f.closeLabel)
        assertFalse(f.closeTwoStep)
        assertEquals("Widget", paneHead(PaneView("w:widget-x", PaneKind.Panel, "Build board")).kind)
        // A widget pane with no widget yet is its chooser (the web's): "Choose a widget", no kind, Close panel.
        val pick = paneHead(PaneView("w:m1", PaneKind.Panel, "Widget", cell = WbCell("m1", PaneKind.Panel)))
        assertEquals("Choose a widget", pick.title)
        assertEquals(null, pick.kind)
        assertEquals("Close panel", pick.closeLabel)
        assertEquals(AgentState.Working, PaneView.ofPane(Pane("c", "p", "x", agentState = "working", status = "running")).state)
    }
}
