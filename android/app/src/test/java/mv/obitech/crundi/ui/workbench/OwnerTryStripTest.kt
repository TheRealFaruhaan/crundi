package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.ds.DS_WORK_TIMER
import mv.obitech.crundi.ui.theme.DsDimens
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workspace.terminal.TermEmulator
import mv.obitech.crundi.ui.workspace.terminal.TerminalScreen
import mv.obitech.crundi.ui.workspace.terminal.TerminalUi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The owner's try, the phone's workbench and terminal:
 * Issue 10, one tap lands in a terminal (its input, Select, Key tools, Send) and on a chat's buttons, even a tap
 * whose finger trembles a pixel or two on the way;
 * Issue 5, the strip's active chip carries the state word, the "You named this" pencil, "…" and Close, a panel
 * shown alone has no header row (two or more on screen keep theirs, and the chips are plain), no sideways
 * swipe between panels, a long press drags a chip to reorder, a held chip resting on another shows its panel;
 * the reorder itself (Mosaic.moveInOrder).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w412dp-h915dp")
class OwnerTryStripTest {
    @get:Rule val compose = createComposeRule()

    private val chat = PaneView("t:c1", PaneKind.Chat, "Release notes", AgentState.Idle, pane = Pane("c1", "crundi", "Release notes", agentState = "idle", status = "running"))
    private val terminal = PaneView("t:t1", PaneKind.Terminal, "Shell", AgentState.NeedsInput, pane = Pane("t1", "crundi", "Shell", kind = "terminal", agentState = "needs-input", status = "running"))
    private val files = PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))

    private fun ui(vararg v: PaneView) = WorkbenchUi("crundi", Mosaic.split(Mosaic.Dir.Row, v.map { Mosaic.leaf(it.key) }), v.associateBy { it.key }, focused = v.first().key)

    private fun inApp(content: @Composable () -> Unit) = compose.setContent {
        CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { content() } }
    }

    /** A tap as a finger makes it: down, a tremble of a pixel or two, up. */
    private fun shakyTap(node: androidx.compose.ui.test.SemanticsNodeInteraction) = node.performTouchInput {
        down(center); moveBy(Offset(2f, 1f)); moveBy(Offset(-1f, 1f)); up()
    }

    // ─── Issue 10 ───

    @Test fun oneShakyTapLandsOnTheTerminalsInputAndEveryButton() {
        val emu = TermEmulator(60, 30)
        var selects = 0; var tools = 0; var sends = 0
        inApp {
            // Through the wrapper every real pane body sits in (PaneBody's PaneBodyBox), so anything put round a
            // pane's body that takes its touches again makes this fail.
            WorkbenchScreen(ui(terminal, chat), WorkbenchActions.None) { v ->
                PaneBodyBox {
                    if (v.kind == PaneKind.Terminal) TerminalScreen(
                        TerminalUi("Shell"), emu, emu.version, inPane = true,
                        onSelect = { selects++ }, onTools = { tools++ }, onSubmit = { sends++ },
                    ) else Text(v.title)
                }
            }
        }
        shakyTap(compose.onNode(hasSetTextAction()))
        compose.onNode(hasSetTextAction()).assertIsFocused()
        shakyTap(compose.onNode(hasText("Select")))
        shakyTap(compose.onNodeWithContentDescription("Key tools"))
        shakyTap(compose.onNodeWithContentDescription("Send to terminal"))
        compose.runOnIdle { assertEquals(listOf(1, 1, 1), listOf(selects, tools, sends)) }
    }

    @Test fun oneShakyTapLandsOnAChatsButtons() {
        var pressed = 0
        inApp {
            WorkbenchScreen(ui(chat, terminal), WorkbenchActions.None) { v ->
                PaneBodyBox { Column { Text(v.title); DsTheme { DsIconButton("send", "Send ${v.title}", { pressed++ }) } } }
            }
        }
        shakyTap(compose.onNodeWithContentDescription("Send Release notes"))
        compose.runOnIdle { assertEquals(1, pressed) }
    }

    /** Nothing round a pane's body marks its pointers used (the wrapper that cancelled the terminal's taps). */
    @Test fun nothingRoundAPaneBodyTakesItsTouches() {
        val src = File("src/main/java/mv/obitech/crundi/ui/workbench/PaneBodies.kt").readText()
        assertFalse(src.contains("consume()"))
        assertFalse(src.contains("pointerInput"))
        // Every kind's body is in the one wrapper the tests above go through.
        assertTrue(src.contains("PaneBodyBox {"))
    }

    // ─── Issue 5 ───

    @Test fun theActiveChipCarriesTheStateWordMoreAndCloseAndThereIsNoHeaderRow() {
        var closed = 0
        val actions = object : WorkbenchActions { override fun close(v: PaneView) { closed++ } }
        inApp { WorkbenchScreen(ui(terminal, chat, files), actions) { Text(it.title) } }
        // The word in the title's place; a screen reader hears both.
        compose.onNode(hasContentDescription("Shell, Needs input")).assertExists()
        compose.onNode(hasText("Needs input")).assertExists()
        // "…" and Close once each: in the chip, not in a header row.
        // Called as the web's chip and the header: "More", and the header's own close label.
        compose.onAllNodesWithContentDescription("More").fetchSemanticsNodes().let { assertEquals(1, it.size) }
        compose.onAllNodesWithContentDescription("Close terminal").fetchSemanticsNodes().let { assertEquals(1, it.size) }
        // The chip's tools are the web's row buttons, 24.
        compose.onNodeWithContentDescription("More").assertHeightIsEqualTo(DsDimens.HPill)
        // Close takes two presses for a terminal: "Sure?" then closed.
        shakyTap(compose.onNodeWithContentDescription("Close terminal"))
        compose.onNodeWithContentDescription("Close terminal, sure?").assertExists()
        shakyTap(compose.onNodeWithContentDescription("Close terminal, sure?"))
        compose.runOnIdle { assertEquals(1, closed) }
    }

    @Test fun theChipsMoreOpensThePanelsSheet() {
        inApp { WorkbenchScreen(ui(chat, files), WorkbenchActions.None) { Text(it.title) } }
        compose.onNodeWithContentDescription("More").performTouchInput { down(center); up() }
        compose.waitForIdle()
        compose.onNode(hasText("Rename")).assertExists()
    }

    @Test fun aSidewaysSwipeNoLongerMovesBetweenPanels() {
        lateinit var pager: PagerState
        inApp {
            pager = rememberPagerState { 3 }
            WorkbenchScreen(ui(chat, terminal, files), WorkbenchActions.None, pager = pager) { Box(Modifier.fillMaxSize().testTag("body-" + it.key)) }
        }
        compose.onNodeWithTag("body-" + chat.key).performTouchInput { swipeLeft() }
        compose.waitForIdle()
        assertEquals(0, pager.currentPage)
    }

    @Test fun aLongPressDragsAChipOntoAnotherToReorderAndRestingShowsIt() {
        var moved: Pair<String, String>? = null
        val actions = object : WorkbenchActions { override fun reorder(key: String, onto: String) { moved = key to onto } }
        inApp { WorkbenchScreen(ui(chat, terminal, files), actions) { Box(Modifier.fillMaxSize()) } }
        val from = compose.onNode(hasText("Files")).fetchSemanticsNode().boundsInRoot
        val to = compose.onNodeWithContentDescription("Release notes").fetchSemanticsNode().boundsInRoot
        // Into the first half of "Release notes": the chip's place goes before it.
        val x = to.left + to.width / 4
        compose.onNode(hasText("Files")).performTouchInput {
            down(center)
            advanceEventTime(800)
            moveBy(Offset((x - from.center.x) / 2, 0f))
            moveBy(Offset((x - from.center.x) / 2, 0f))
        }
        // Resting on "Release notes" (the active chip) for 600 ms keeps it shown; nothing is reordered yet.
        compose.mainClock.advanceTimeBy(STRIP_HOVER_MS + 50)
        assertEquals(null, moved)
        compose.onNode(hasText("Files")).performTouchInput { up() }
        compose.runOnIdle { assertEquals(files.key to chat.key, moved) }
    }

    @Test fun aHeldChipRestingOnAnotherShowsThatPanel() {
        lateinit var pager: PagerState
        inApp {
            pager = rememberPagerState { 3 }
            WorkbenchScreen(ui(chat, terminal, files), WorkbenchActions.None, pager = pager) { Box(Modifier.fillMaxSize()) }
        }
        val from = compose.onNode(hasText("Files")).fetchSemanticsNode().boundsInRoot
        val to = compose.onNode(hasText("Shell")).fetchSemanticsNode().boundsInRoot
        compose.mainClock.autoAdvance = false
        compose.onNode(hasText("Files")).performTouchInput {
            down(center)
            advanceEventTime(800)
            moveBy(Offset(to.center.x - from.center.x, 0f))
        }
        compose.mainClock.advanceTimeBy(STRIP_HOVER_MS + 400)
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertEquals(1, pager.currentPage)
        compose.onAllNodesWithContentDescription("Shell, Needs input").fetchSemanticsNodes().let { assertTrue(it.isNotEmpty()) }
    }

    // ─── Issue 5, the owner's ruling: headers whenever two or more panels show ───

    private fun splitUi(layout: WbLayout = WbLayout.Columns) = WorkbenchUi(
        "crundi",
        Mosaic.split(Mosaic.Dir.Row, listOf(Mosaic.leaf(chat.key), Mosaic.split(Mosaic.Dir.Col, listOf(Mosaic.leaf(terminal.key), Mosaic.leaf(files.key))))),
        listOf(chat, terminal, files).associateBy { it.key }, layout = layout, focused = chat.key,
    )

    @Test fun aPanelIsAloneOnlyInAColumnOfItsOwnOneAtATime() {
        val t = splitUi().tree
        val ids = t.leaves().map { it.id }
        // One at a time: the chat's column is the chat alone; the terminal and files share theirs.
        assertTrue(t.phoneAlone(WbLayout.Columns, ids[0]))
        assertFalse(t.phoneAlone(WbLayout.Columns, ids[1]))
        assertFalse(t.phoneAlone(WbLayout.Columns, ids[2]))
        // All stacked: every panel is on screen with another.
        ids.forEach { assertFalse(t.phoneAlone(WbLayout.Stack, it)) }
        // A single panel is alone either way.
        val one = Mosaic.leaf(chat.key)
        assertTrue(one.phoneAlone(WbLayout.Stack, one.id))
        assertTrue(one.phoneAlone(WbLayout.Columns, one.id))
    }

    @Test fun aSplitColumnKeepsItsHeadersAndTheChipsArePlain() {
        inApp { WorkbenchScreen(splitUi(), WorkbenchActions.None, pager = rememberPagerState(1) { 2 }) { Text(it.title) } }
        compose.waitForIdle()
        // The terminal's and the files' headers, and no "…" or Close in a chip.
        assertEquals(2, compose.onAllNodes(isHeading()).fetchSemanticsNodes().size)
        assertEquals(2, compose.onAllNodesWithContentDescription("More").fetchSemanticsNodes().size)
        assertEquals(1, compose.onAllNodesWithContentDescription("Close terminal").fetchSemanticsNodes().size)
        assertEquals(1, compose.onAllNodesWithContentDescription("Close panel").fetchSemanticsNodes().size)
        // The chip keeps its title: the state word is not put in its place.
        assertEquals(0, compose.onAllNodes(hasContentDescription("Shell, Needs input")).fetchSemanticsNodes().size)
    }

    @Test fun allStackedKeepsEveryHeaderAndTheChipsArePlain() {
        inApp { WorkbenchScreen(splitUi(WbLayout.Stack), WorkbenchActions.None) { Text(it.title) } }
        compose.waitForIdle()
        assertEquals(3, compose.onAllNodes(isHeading()).fetchSemanticsNodes().size)
        assertEquals(3, compose.onAllNodesWithContentDescription("More").fetchSemanticsNodes().size)
    }

    @Test fun oneAtATimeWithAColumnOfItsOwnHasNoHeader() {
        inApp { WorkbenchScreen(splitUi(), WorkbenchActions.None) { Text(it.title) } }
        compose.waitForIdle()
        // The chat's column shown: its tools are in its chip. (The split column next door, composed beside it, keeps its headers.)
        compose.onNode(hasContentDescription("Release notes") and isHeading()).assertDoesNotExist()
        compose.onNode(hasContentDescription("Release notes")).assertExists()
    }

    @Test fun theActiveChipShowsThePencilWhenTheTitleIsYours() {
        val named = chat.copy(pane = chat.pane!!.copy(titleBy = "person"))
        inApp { WorkbenchScreen(ui(named, files), WorkbenchActions.None) { Text(it.title) } }
        compose.waitForIdle()
        compose.onAllNodesWithContentDescription(NAMED_MARK, useUnmergedTree = true).fetchSemanticsNodes().let { assertEquals(1, it.size) }
        compose.onAllNodesWithText("Release notes", useUnmergedTree = true).fetchSemanticsNodes().let { assertTrue(it.isNotEmpty()) }
    }

    @Test fun thePencilGoesWithTheTitleWhileTheStateWordShows() {
        val named = terminal.copy(pane = terminal.pane!!.copy(titleBy = "person"))
        inApp { WorkbenchScreen(ui(named, files), WorkbenchActions.None) { Text(it.title) } }
        compose.waitForIdle()
        compose.onNode(hasText("Needs input")).assertExists()
        // No pencil drawn, and a screen reader still hears it with the title.
        compose.onAllNodesWithContentDescription(NAMED_MARK, useUnmergedTree = true).fetchSemanticsNodes().let { assertEquals(0, it.size) }
        compose.onNode(hasContentDescription("Shell, $NAMED_MARK, Needs input")).assertExists()
    }

    @Test fun aTitleClaudeGaveHasNoPencil() {
        inApp { WorkbenchScreen(ui(chat, files), WorkbenchActions.None) { Text(it.title) } }
        compose.waitForIdle()
        compose.onAllNodesWithContentDescription(NAMED_MARK, useUnmergedTree = true).fetchSemanticsNodes().let { assertEquals(0, it.size) }
    }

    // ─── The reorder ───

    @Test fun aMoveShiftsThePanesBetweenAndKeepsTheShape() {
        val t = Mosaic.split(Mosaic.Dir.Row, listOf(Mosaic.leaf("a"), Mosaic.split(Mosaic.Dir.Col, listOf(Mosaic.leaf("b"), Mosaic.leaf("c"))), Mosaic.leaf("d")))
        val ids = t.leaves().map { it.id }
        // a to d's place: b, c, d shift back one.
        val m = t.moveInOrder(ids[0], ids[3])
        assertEquals(listOf("b", "c", "d", "a"), m.leaves().map { it.key })
        assertEquals(ids, m.leaves().map { it.id })
        // and back: d to the front.
        assertEquals(listOf("d", "a", "b", "c"), t.moveInOrder(ids[3], ids[0]).leaves().map { it.key })
    }

    @Test fun aPinnedPaneStaysWhereItIs() {
        var t: Mosaic = Mosaic.split(Mosaic.Dir.Row, listOf(Mosaic.leaf("a"), Mosaic.leaf("b"), Mosaic.leaf("c")))
        val ids = t.leaves().map { it.id }
        t = t.setPin(ids[1], Pin())
        // b is pinned: a to c's place steps over it.
        assertEquals(listOf("c", "b", "a"), t.moveInOrder(ids[0], ids[2]).leaves().map { it.key })
        // Moving the pinned one, or onto it, changes nothing.
        assertEquals(t, t.moveInOrder(ids[1], ids[0]))
        assertEquals(t, t.moveInOrder(ids[0], ids[1]))
    }

    @Test fun theControllerKeepsTheNewOrderAndSaysWhyAPinnedOneStays() {
        val store = WorkbenchStore.memory()
        val c = WorkbenchController("crundi", store, null, kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Unconfined), mv.obitech.crundi.ui.shell.Host.None)
        c.add(PaneKind.Files); c.add(PaneKind.Git); c.add(PaneKind.Media)
        val keys = c.tree.keys()
        c.reorder(keys[2], keys[0])
        assertEquals(listOf(keys[2], keys[0], keys[1]), c.tree.keys())
        assertEquals(listOf(keys[2], keys[0], keys[1]), store.tree("crundi")!!.keys())
        val v = c.panes().getValue(keys[1])
        c.pin(v, null)
        c.reorder(keys[1], keys[2])
        assertEquals(listOf(keys[2], keys[0], keys[1]), c.tree.keys())
        assertTrue(c.notice.orEmpty().contains("pinned"))
    }

    // ─── UAT round 4: the shown chip as the web's ───

    @Test fun onlyTheWaitingWordsTakeTheTitlesPlace() {
        val busy = chat.copy(state = AgentState.Working, pane = chat.pane!!.copy(agentState = "working", workingSince = 1))
        assertEquals(null, stripWord(paneState(busy)))
        assertEquals(null, stripWord(paneState(chat.copy(exited = true))))
        assertEquals(null, stripWord(paneState(chat)))
        assertEquals("Needs input", stripWord(paneState(terminal)))
        assertEquals("Waiting", stripWord(paneState(chat.copy(state = AgentState.Waiting))))
    }

    @Test fun aWorkingChipKeepsItsTitleThenThePencilThenTheTimer() {
        val busy = chat.copy(state = AgentState.Working, pane = chat.pane!!.copy(agentState = "working", titleBy = "person", workingSince = System.currentTimeMillis() - 42_000))
        compose.mainClock.autoAdvance = false
        inApp { WorkbenchScreen(ui(busy, files), WorkbenchActions.None) { Box(Modifier.fillMaxSize()) } }
        compose.mainClock.advanceTimeByFrame()
        val title = compose.onNodeWithText("Release notes", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val pencil = compose.onNodeWithContentDescription(NAMED_MARK, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val timer = compose.onNodeWithTag(DS_WORK_TIMER, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        assertTrue(title.right <= pencil.left && pencil.right <= timer.left)
        assertEquals(0, compose.onAllNodesWithText("Working", useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun anExitedChipKeepsItsTitle() {
        inApp { WorkbenchScreen(ui(chat.copy(exited = true), files), WorkbenchActions.None) { Box(Modifier.fillMaxSize()) } }
        compose.onNodeWithText("Release notes", useUnmergedTree = true).assertExists()
        assertEquals(0, compose.onAllNodesWithText("Exited", useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun anEmptyPanesChipCarriesRemovePane() {
        val empty = Mosaic.leaf()
        val tree = Mosaic.split(Mosaic.Dir.Row, listOf(Mosaic.leaf(chat.key), empty))
        var removed: String? = null
        val actions = object : WorkbenchActions { override fun removeSlot(leafId: String) { removed = leafId } }
        inApp { WorkbenchScreen(WorkbenchUi("crundi", tree, mapOf(chat.key to chat), focused = chat.key), actions, pager = rememberPagerState(1) { 2 }) { Box(Modifier.fillMaxSize()) } }
        compose.waitForIdle()
        val strip = with(compose.density) { DsDimens.Strip.toPx() }
        val inChip = compose.onAllNodesWithContentDescription(REMOVE_PANE).fetchSemanticsNodes().filter { it.boundsInRoot.bottom <= strip }
        assertEquals(1, inChip.size)
        compose.onNode(hasContentDescription(REMOVE_PANE) and hasClickAction() and isInStrip(strip)).performClick()
        compose.runOnIdle { assertEquals(empty.id, removed) }
    }

    private fun isInStrip(bottom: Float) = SemanticsMatcher("in the strip") { it.boundsInRoot.bottom <= bottom }

    @Test fun aChipDroppedBetweenTwoOthersLandsThere() {
        var moved: Pair<String, String>? = null
        val actions = object : WorkbenchActions { override fun reorder(key: String, onto: String) { moved = key to onto } }
        inApp { WorkbenchScreen(ui(chat, terminal, files), actions) { Box(Modifier.fillMaxSize()) } }
        val from = compose.onNode(hasText("Files")).fetchSemanticsNode().boundsInRoot
        val shell = compose.onNode(hasText("Shell") and hasClickAction()).fetchSemanticsNode().boundsInRoot
        // In the gap before "Shell": not over any chip.
        val x = shell.left - 2f
        compose.onNode(hasText("Files")).performTouchInput {
            down(center)
            advanceEventTime(800)
            moveBy(Offset((x - from.center.x) / 2, 0f))
            moveBy(Offset((x - from.center.x) / 2, 0f))
            up()
        }
        compose.runOnIdle { assertEquals(files.key to terminal.key, moved) }
    }

    @Test fun theOtherChipsMakeRoomWhileAChipIsHeld() {
        inApp { WorkbenchScreen(ui(chat, terminal, files), WorkbenchActions.None) { Box(Modifier.fillMaxSize()) } }
        val from = compose.onNode(hasText("Files")).fetchSemanticsNode().boundsInRoot
        val shell = compose.onNode(hasText("Shell") and hasClickAction()).fetchSemanticsNode().boundsInRoot
        compose.onNode(hasText("Files")).performTouchInput {
            down(center)
            advanceEventTime(800)
            moveBy(Offset((shell.left + 4f - from.center.x) / 2, 0f))
            moveBy(Offset((shell.left + 4f - from.center.x) / 2, 0f))
        }
        compose.waitForIdle()
        // Its place (still at .4) is now before "Shell", which moved along to make room; nothing is reordered yet.
        val place = compose.onNode(hasText("Files")).fetchSemanticsNode().boundsInRoot
        val shellNow = compose.onNode(hasText("Shell") and hasClickAction()).fetchSemanticsNode().boundsInRoot
        assertTrue(place.right <= shellNow.left)
        assertTrue(shellNow.left > shell.left)
        compose.onNode(hasText("Files")).performTouchInput { up() }
    }

    @Test fun theLiftedChipGoesBeforeTheFirstMiddleRightOfTheFinger() {
        val keys = listOf("a", "b", "c", "d")
        val mids = mapOf("a" to 50f, "b" to 150f, "c" to 250f, "d" to 350f)
        assertEquals(listOf("d", "a", "b", "c"), stripPlace(keys, "d", 10f, mids))
        assertEquals(listOf("a", "d", "b", "c"), stripPlace(keys, "d", 100f, mids))
        assertEquals(listOf("b", "c", "a", "d"), stripPlace(keys, "a", 300f, mids))
        assertEquals(listOf("b", "c", "d", "a"), stripPlace(keys, "a", 400f, mids))
    }

    @Test fun theStripScrollsFrom40OfEachEnd() {
        assertEquals(40.dp, DsDimens.StripEdge)
        assertEquals(260.dp, DsDimens.ChipToolsMaxW)
        assertEquals(12.dp, DsDimens.NamedMark)
    }
}
