package mv.obitech.crundi.screens

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.test.core.app.ActivityScenario
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.workbench.LocalWorkbenchStore
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WorkbenchStore
import mv.obitech.crundi.ui.workbench.columns
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The workbench at rest is whole, every time. No picture is drawn: the screen
 * of workbench-pane-notes is put up as WorkbenchScreens puts it up, the rule
 * says when it is at rest, and the layout the workbench saved is read.
 *
 * That screen has four panes: the notes pane the test seeds, the server's two
 * chats from the live state, and one panel from the panels list. The state
 * comes from the event stream's worker thread and the panels list is answered
 * on the main thread. When an effect was run on the thread that handed it its
 * value (the Compose test rule's own way), the workbench took those two in at
 * the same moment on two threads about once in a hundred goes, and then the
 * panel's pane was lost for good: at rest by every sign, and a pane short.
 */
class WorkbenchRestTest : LiveScreenshotTest() {
    @Test
    fun theNotesWorkbenchHasItsFourPanesEveryTime() {
        val shell = FakeServices.shellData.copy(currentProject = "crundi")
        val short = ArrayList<String>()
        repeat(GOES) { go ->
            val store = WorkbenchStore.memory().also {
                val c = WbCell("c" + PaneKind.Notes.key, PaneKind.Notes)
                it.setCells("crundi", listOf(c))
                it.setTree("crundi", Mosaic.leaf(c.key))
            }
            val server = CountingTransport(FakeApi.transport())
            val services = FakeServices.default(shell, server)
            ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
                scenario.onActivity {
                    it.setContent {
                        Frame(services, Host.None) {
                            CompositionLocalProvider(LocalWorkbenchStore provides store) { CrundiApp(services = LocalAppServices.current, host = Host.None) }
                        }
                    }
                }
                waitUntilAtRest("the notes workbench, go $go", server, quietMs = QUIET_HERE_MS)
                val columns = store.tree("crundi")?.columns()?.size
                if (columns != 4) short += "go $go: $columns"
            }
        }
        assertTrue("at rest with other than its four panes in ${short.size} of $GOES goes ($short)", short.isEmpty())
    }

    private companion object {
        /** About one go in a hundred lost a pane: this many goes miss that less than one time in seven. */
        const val GOES = 200
        /** The rule's quiet, shorter here than for a picture: a lost pane never came back, so a long look adds nothing. */
        const val QUIET_HERE_MS = 60L
    }
}
