package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.ds.DsChipData
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.PhoneStrip
import mv.obitech.crundi.ui.workbench.StripActive
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WbLayout
import mv.obitech.crundi.ui.workbench.WorkbenchActions
import mv.obitech.crundi.ui.workbench.WorkbenchScreen
import mv.obitech.crundi.ui.workbench.WorkbenchUi
import mv.obitech.crundi.ui.workbench.EMPTY_PANE
import mv.obitech.crundi.ui.workbench.REMOVE_PANE
import mv.obitech.crundi.ui.workbench.chipDot
import mv.obitech.crundi.ui.workbench.paneHead
import mv.obitech.crundi.ui.workbench.paneState
import mv.obitech.crundi.ui.workspace.terminal.TermEmulator
import mv.obitech.crundi.ui.workspace.terminal.TerminalScreen
import mv.obitech.crundi.ui.workspace.terminal.TerminalUi
import org.junit.Test

/**
 * The owner's try on the phone (Issue 5, 9): the strip whose active chip carries the panel's "…" and Close, with
 * no header row under it, when one panel shows; a split column and All stacked keeping their headers with plain
 * chips; the pencil on a chip you named; the active chip in each state (the title, "Needs input", "Waiting", the title then the timer while
 * working, Close pressed once, an empty pane's Remove pane); the terminal on --bg0, its output and its input.
 */
class OwnerFixScreens : ScreenshotTest() {
    private val chat = PaneView("t:c1", PaneKind.Chat, "Release notes", AgentState.Idle, pane = Pane("c1", "crundi", "Release notes", agentState = "idle", status = "running"))
    private val shell = PaneView("t:t1", PaneKind.Terminal, "Shell", AgentState.Idle, pane = Pane("t1", "crundi", "Shell", kind = "terminal", agentState = "idle", status = "running"))
    private val files = PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))
    private fun working(v: PaneView) = v.copy(state = AgentState.Working, pane = v.pane!!.copy(agentState = "working", workingSince = FixedClock.NOW - 42_000))
    private fun needs(v: PaneView) = v.copy(state = AgentState.NeedsInput, pane = v.pane!!.copy(agentState = "needs-input"))
    private fun exited(v: PaneView) = v.copy(exited = true, pane = v.pane!!.copy(status = "exited"))
    private fun waiting(v: PaneView) = v.copy(state = AgentState.Waiting, pane = v.pane!!.copy(agentState = "waiting"))

    private fun ui(vararg v: PaneView) = WorkbenchUi("crundi", Mosaic.split(Mosaic.Dir.Row, v.map { Mosaic.leaf(it.key) }), v.associateBy { it.key }, focused = v.first().key)

    private fun session(): TermEmulator {
        val e = TermEmulator(50, 36)
        val esc = "\u001b"
        val prompt = "$esc[1;32mcrundi@dev$esc[0m:$esc[1;34m~/projects/atlas$esc[0m$ "
        e.write(prompt + "npm test\r\n$esc[32mPASS$esc[0m  health answers 200\r\n$esc[32mPASS$esc[0m  the routes load in order\r\n\r\n2 passed\r\n" + prompt)
        return e
    }

    /** The workbench on the phone with the terminal shown: the strip, its active chip, and the terminal on --bg0, no header row. */
    @Test fun terminal() {
        val e = session()
        shoot("owner-fix-terminal") {
            WorkbenchScreen(ui(shell, chat, files), WorkbenchActions.None) { v ->
                if (v.kind == PaneKind.Terminal) TerminalScreen(TerminalUi("Shell", input = "git log --oneline -5"), e, e.version, inPane = true, onAttach = {})
                else Text(v.title)
            }
        }
    }

    /** The same with the key tray open. */
    @Test fun terminalTray() {
        val e = session()
        shoot("owner-fix-terminal-tray") {
            WorkbenchScreen(ui(shell, chat, files), WorkbenchActions.None) { v ->
                if (v.kind == PaneKind.Terminal) TerminalScreen(TerminalUi("Shell", tools = true), e, e.version, inPane = true, onAttach = {})
                else Text(v.title)
            }
        }
    }

    /** A chat shown on the phone: no header row, its "…" and Close in its chip. */
    @Test fun chat() = shoot("owner-fix-strip-chat") {
        WorkbenchScreen(ui(chat, shell, files), WorkbenchActions.None) { v ->
            Column(Modifier.fillMaxSize().padding(14.dp)) { Text("The strip carries this panel's tools now.", style = CrundiType.Body.copy(color = CrundiColors.TextSecondary)) }
        }
    }

    /** A chat you named, shown alone: the pencil after its title in the active chip, as in the header. */
    @Test fun named() = shoot("owner-fix-strip-named") {
        val mine = chat.copy(pane = chat.pane!!.copy(titleBy = "person"))
        WorkbenchScreen(ui(mine, shell, files), WorkbenchActions.None) { _ ->
            Column(Modifier.fillMaxSize().padding(14.dp)) { Text("You named this chat: the pencil is in its chip.", style = CrundiType.Body.copy(color = CrundiColors.TextSecondary)) }
        }
    }

    /** One at a time, the second column split top and bottom: both panels keep their header rows, the chips are plain. */
    @Test fun split() = shoot("owner-fix-split-headers") {
        WorkbenchScreen(splitUi(), WorkbenchActions.None, pager = rememberPagerState(1) { 2 }) { v -> Text(v.title, Modifier.padding(14.dp), style = CrundiType.Body.copy(color = CrundiColors.TextSecondary)) }
    }

    /** All stacked: every panel keeps its header row, the chips are plain. */
    @Test fun stack() = shoot("owner-fix-stack-headers") {
        WorkbenchScreen(splitUi(WbLayout.Stack), WorkbenchActions.None) { v -> Text(v.title, Modifier.padding(14.dp), style = CrundiType.Body.copy(color = CrundiColors.TextSecondary)) }
    }

    private fun splitUi(layout: WbLayout = WbLayout.Columns): WorkbenchUi {
        val mine = chat.copy(pane = chat.pane!!.copy(titleBy = "person"))
        val term = needs(shell)
        return WorkbenchUi(
            "crundi",
            Mosaic.split(Mosaic.Dir.Row, listOf(Mosaic.leaf(mine.key), Mosaic.split(Mosaic.Dir.Col, listOf(Mosaic.leaf(term.key), Mosaic.leaf(files.key))))),
            listOf(mine, term, files).associateBy { it.key }, layout = layout, focused = term.key,
        )
    }

    /** The active chip in each state, one strip each: the title (idle), Needs input, Waiting, Working 0:42, Close pressed once; then a files panel. */
    @Test fun states() = shoot("owner-fix-strip-states") {
        DsTheme {
            Column(Modifier.fillMaxSize().padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                @Composable fun row(label: String, shown: PaneView, armed: Boolean = false, named: Boolean = false) {
                    Text(label, style = DsType.Meta, modifier = Modifier.padding(horizontal = 12.dp))
                    val panes = listOf(shown, shell, files).distinctBy { it.key }
                    PhoneStrip(
                        panes.map { DsChipData(it.key, it.title, chipDot(it)) }, 0, {}, { _, _ -> },
                        StripActive(paneState(shown), {}, false, {}, armed, named, closeLabel = paneHead(shown).closeLabel),
                        Modifier.fillMaxWidth(),
                        end = { mv.obitech.crundi.ui.ds.DsIconButton("more", "Workbench", {}) },
                    )
                }
                row("Idle: the title", chat)
                row("Needs input: the word in the title's place", needs(chat))
                row("Waiting", waiting(chat))
                row("Working: the title, then the timer", working(chat))
                row("Exited: the title", exited(chat))
                row("Close pressed once", chat, armed = true)
                row("A panel with no state", files)
                row("Named by you: the pencil after the title", chat, named = true)
                row("Named by you, working: the title, the pencil, the timer", working(chat), named = true)
                row("Named by you, with a word: the pencil goes with the title", needs(chat), named = true)
                Text("An empty pane: Remove pane", style = DsType.Meta, modifier = Modifier.padding(horizontal = 12.dp))
                PhoneStrip(
                    listOf(DsChipData("slot:e", EMPTY_PANE), DsChipData(chat.key, chat.title, chipDot(chat))), 0, {}, { _, _ -> },
                    StripActive(null, null, false, {}, false, closeLabel = REMOVE_PANE),
                    Modifier.fillMaxWidth(),
                    end = { mv.obitech.crundi.ui.ds.DsIconButton("more", "Workbench", {}) },
                )
            }
        }
    }
}
