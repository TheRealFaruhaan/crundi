package mv.obitech.crundi.ui

import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.ShellTabs
import mv.obitech.crundi.ui.shell.jumpGroups
import mv.obitech.crundi.ui.shell.jumpWord
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.PendingCell
import mv.obitech.crundi.ui.workbench.WbCell
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/**
 * The jump list's items, held to the web's shlJumpItems (src/webapp-html.js, "Jump search (phase 2)"): the
 * open panels with their header's kind; the chats and terminals not open here, with their project's name and
 * state; projects ("Open" for the current one); tabs ("This server" for the machine's).
 */
class ShellJumpTest {
    private val open = Pane("c1", "crundi", "Phase 2", agentState = "working", status = "running")
    private val panes = listOf(
        PaneView("t:c1", PaneKind.Chat, "Phase 2", AgentState.Working, pane = open),
        PaneView("t:t1", PaneKind.Terminal, "Shell", AgentState.Idle, pane = Pane("t1", "crundi", "Shell", kind = "terminal", status = "running")),
        PaneView.ofPane(Pane("p1", "crundi", "Old migration", kind = "parked", paneKind = "ui", reason = "manual", status = "parked")),
        PaneView.ofPending(PendingCell("n1")),
        PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files)),
        PaneView("w:widget-x", PaneKind.Panel, "Build board"),
    )
    private val terminals = listOf(
        open,
        Pane("c2", "dhivo-socials", "Captions", agentState = "idle", status = "running"),
        Pane("c3", "faruhaan.com", "Deploy", status = "exited"),
        Pane("t9", "dhivo-socials", "npm run dev", kind = "terminal", status = "running"),
        Pane("p2", "crundi", "Restarted one", kind = "parked", paneKind = "ui", reason = "restart", status = "parked"),
        Pane("c4", "crundi", "Asking", agentState = "needs-input", status = "running"),
    )

    private val groups = jumpGroups(panes, terminals, emptyList(), FakeServices.projects, "crundi", ShellTabs.shown(true))
    private fun group(name: String) = groups.first { it.name == name }.items

    @Test fun panelsSayTheirHeadersKind() {
        assertEquals(listOf("Chat", "Terminal", "Closed", "", "Panel", "Widget"), group("Panels").map { it.meta })
        assertEquals(listOf("message-square", "terminal"), group("Panels").take(2).map { it.icon })
    }

    @Test fun chatsLeaveOutWhatIsOpenAndSayProjectAndState() {
        val chats = group("Chats")
        assertFalse(chats.any { it.key == "chat:c1" })
        assertEquals(
            listOf(
                "dhivo-socials · Idle",
                "faruhaan.com · Exited",
                "dhivo-socials · Running",
                "crundi · Needs input",
                "crundi · Closed when Crundi restarted",
            ),
            chats.map { it.meta },
        )
        // Terminals are listed too, with the terminal icon; parked ones come last.
        assertEquals("terminal", chats.first { it.key == "chat:t9" }.icon)
        assertEquals("chat:p2", chats.last().key)
    }

    @Test fun projectsAndTabsSayWhatTheWebSays() {
        assertEquals("Open", group("Projects").first { it.key == "project:crundi" }.meta)
        assertEquals("", group("Projects").first { it.key == "project:ledger" }.meta)
        assertEquals("This server", group("Tabs").first { it.key == "tab:settings" }.meta)
        assertEquals("", group("Tabs").first { it.key == "tab:kanban" }.meta)
    }

    @Test fun theStateWords() {
        assertEquals("Waiting", jumpWord(Pane("x", "p", "x", agentState = "waiting", status = "running")))
        assertEquals("Working", jumpWord(Pane("x", "p", "x", agentState = "working", status = "running")))
        assertEquals("Closed while idle", jumpWord(Pane("x", "p", "x", kind = "parked", reason = "idle")))
    }
}
