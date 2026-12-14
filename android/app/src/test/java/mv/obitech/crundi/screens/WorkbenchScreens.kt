package mv.obitech.crundi.screens

import androidx.compose.runtime.CompositionLocalProvider
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.workbench.LocalWorkbenchStore
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PendingCell
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WbLayout
import mv.obitech.crundi.ui.workbench.WorkbenchStore
import mv.obitech.crundi.ui.workbench.assign
import mv.obitech.crundi.ui.workbench.leafOf
import mv.obitech.crundi.ui.workbench.leaves
import mv.obitech.crundi.ui.workbench.splitLeaf
import org.junit.Test

/**
 * The Workbench (change 2): the whole app through the real NavHost and the
 * real pane screens, with the layout seeded in the phone's store. Every
 * picture is taken with the screen at rest (LiveScreenshotTest): the
 * workbench has the panes the test seeds, the server's chats, and the panels
 * the server's list puts in it. The stateless pieces (mid-swipe, full screen,
 * menus) are in WorkbenchPieceScreens.
 */
class WorkbenchScreens : LiveScreenshotTest() {
    private val chat1 = "t:a1b2c3d4e5f60718"
    private val chat2 = "t:b2c3d4e5f6071829"

    /** The app on the Workbench, with [seed] laid out in the store for [project]. */
    private fun app(name: String, project: String = "crundi", addMenu: Boolean = false, seed: (WorkbenchStore) -> Unit = {}) {
        val store = WorkbenchStore.memory().also(seed)
        shootLive(name, FakeServices.shellData.copy(currentProject = project)) {
            CompositionLocalProvider(LocalWorkbenchStore provides store) {
                CrundiApp(services = mv.obitech.crundi.ui.shell.LocalAppServices.current, host = Host.None, addMenuOpenAtStart = addMenu)
            }
        }
    }

    private fun cell(store: WorkbenchStore, project: String, kind: PaneKind, data: Map<String, String> = emptyMap()) {
        val c = WbCell("c" + kind.key, kind, data)
        store.setCells(project, listOf(c))
        store.setTree(project, Mosaic.leaf(c.key))
    }

    @Test fun columns() = app("workbench-columns")

    @Test fun split() = app("workbench-split") { st ->
        val c = WbCell("cf", PaneKind.Files)
        st.setCells("crundi", listOf(c))
        var t: Mosaic = Mosaic.split(Mosaic.Dir.Row, listOf(Mosaic.leaf(chat1), Mosaic.leaf(chat2)))
        t = t.splitLeaf(t.leafOf(chat1)!!.id, Mosaic.Dir.Col)
        st.setTree("crundi", t.assign(t.leaves().first { it.key == null }.id, c.key))
    }

    @Test fun emptyProject() = app("workbench-empty", project = "dhivo-socials")

    @Test fun stack() = app("workbench-stack") { it.layout = WbLayout.Stack }

    @Test fun parked() = app("workbench-pane-parked", project = "ledger")

    @Test fun terminal() = app("workbench-pane-terminal", project = "faruhaan.com")

    @Test fun pending() = app("workbench-pane-new-terminal") { st ->
        st.setPending("crundi", listOf(PendingCell("n1")))
        st.setTree("crundi", Mosaic.leaf("p:n1"))
    }

    private fun kind(k: PaneKind) = app("workbench-pane-${k.key}") { cell(it, "crundi", k) }
    @Test fun paneFiles() = kind(PaneKind.Files)
    @Test fun paneGit() = kind(PaneKind.Git)
    @Test fun paneKanban() = kind(PaneKind.Kanban)
    @Test fun paneNotes() = kind(PaneKind.Notes)
    @Test fun paneMindMap() = kind(PaneKind.MindMap)
    @Test fun paneMedia() = kind(PaneKind.Media)
    @Test fun paneFactory() = kind(PaneKind.Factory)
    @Test fun paneBrowser() = kind(PaneKind.Browser)
    /** A Panel pane holding Claude's build board (the picker is panels-pane-picker in PanelsScreens). */
    @Test fun panePanel() = app("workbench-pane-widget") { cell(it, "crundi", PaneKind.Panel, mapOf("widgetId" to "build-board")) }

    /** The app as it opens: the Workbench tab (shell/). */
    @Test fun shellWorkbench() = app("shell-workbench")

    @Test fun noProject() = shootLive("shell-no-project", FakeServices.shellData.copy(currentProject = null, projects = emptyList())) {
        CrundiApp(services = mv.obitech.crundi.ui.shell.LocalAppServices.current, host = Host.None)
    }
}
