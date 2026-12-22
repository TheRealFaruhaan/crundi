package mv.obitech.crundi.screens

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.test.core.app.ActivityScenario
import java.io.File
import mv.obitech.crundi.ui.countCode
import mv.obitech.crundi.ui.hasCode
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.workbench.LocalWorkbenchStore
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WorkbenchStore
import mv.obitech.crundi.ui.workbench.columns
import org.junit.Assert.assertFalse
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
 *
 * Phase 2's workbench (the strip, the panel headers, the sheets, the
 * launcher) draws nothing while idle: [theWorkbenchDrawsNothingAtRest] reads
 * its source, as DsShellAtRestTest does the shell components', since under
 * the test rule an endless animation is paused by the rule itself.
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

    @Test
    fun theWorkbenchDrawsNothingAtRest() {
        val dir = listOf("src/main/java/mv/obitech/crundi/ui/workbench", "app/src/main/java/mv/obitech/crundi/ui/workbench").map(::File).first { it.isDirectory }
        // What draws the workbench, with CRLF made LF (a Windows checkout).
        val src = listOf("Workbench.kt", "PaneFrame.kt", "Launchers.kt").associateWith { File(dir, it).readText().replace("\r\n", "\n") }
        for ((name, text) in src) {
            for (b in listOf("rememberInfiniteTransition", "infiniteRepeatable")) assertFalse("$name has an endless animation ($b): nothing moves on a still screen", text.contains(b))
            // Written in two halves so FixedClockTest, which looks for the clock in the tests, does not take these words for a use.
            for (b in listOf("System." + "current" + "TimeMillis", "System" + "Clock", "Instant" + ".now", "withFrameNanos", "withFrameMillis", "postDelayed")) assertFalse("$name reads the clock ($b): the workbench redraws only when its data changes", text.contains(b))
        }
        val wb = src.getValue("Workbench.kt")
        // Full screen grows once each way, at once when motion is still; a new split slides in once, and not when still.
        assertTrue(wb.hasCode("if (still) fullProg.snapTo(1f) else fullProg.animateTo(1f"))
        assertTrue(wb.hasCode("seen.add(s.id) && !still"))
        // The strip's chip and the stack scroll at once when motion is still.
        assertTrue(wb.hasCode("if (still) stackScroll.scrollTo(") && wb.hasCode("if (still) pager.scrollToPage("))
        // No more than two loops: the touch watcher (it waits for a finger, drawing nothing) and the held item's
        // slide at a screen edge, which is composed only while something is held.
        assertTrue("a new endless loop in Workbench.kt", wb.countCode("while (true)") <= 2)
        assertTrue(wb.hasCode("PaneDrop.text ?: return"))
        // The launcher's UI mode no longer drifts or blinks.
        val launchers = src.getValue("Launchers.kt")
        assertFalse(launchers.contains("rememberHeroMotion") || launchers.contains("caretAlpha"))
    }

    /**
     * The chat at rest (build spec 3, 3.11): no endless animation in its header, sheet, lists or log; the
     * header's timer ticks only while it is composed (a working chat whose header shows) and stands still
     * in a picture; an agent's running time ticks only while its row runs and is drawn; the secrets'
     * times are worked out when they open, with no refresh loop; the pull hint is drawn from the finger only.
     */
    @Test
    fun theChatDrawsNothingAtRest() {
        val root = listOf("src/main/java/mv/obitech/crundi/ui", "app/src/main/java/mv/obitech/crundi/ui").map(::File).first { it.isDirectory }
        val read = { name: String -> File(root, name).readText().replace("\r\n", "\n") }
        val chat = listOf("chats/Chat.kt", "chats/ChatAgents.kt", "chats/ChatSecrets.kt", "chats/ChatPull.kt", "chats/ChatMenu.kt", "chats/ChatHeads.kt", "ds/DsChat.kt").associateWith(read)
        for ((name, text) in chat) for (b in listOf("rememberInfiniteTransition", "infiniteRepeatable")) assertFalse("$name has an endless animation ($b)", text.contains(b))
        assertFalse("the secrets refresh themselves while open", chat.getValue("chats/ChatSecrets.kt").contains("while (true)"))
        assertTrue(chat.getValue("chats/ChatAgents.kt").hasCode("if (run && !LocalInspectionMode.current) LaunchedEffect(a.toolUseId)"))
        assertTrue(chat.getValue("chats/Chat.kt").hasCode("if (head.timer && c.workingSince > 0) DsWorkTimer(c.workingSince)"))
        assertTrue(chat.getValue("chats/Chat.kt").hasCode("val ring = LocalChatPullPreview.current ?: pull.progress") && chat.getValue("chats/Chat.kt").hasCode("if (ring > 0f)"))
        // The working timer reads the one shared tick, which stands still in pictures (D10).
        assertTrue(chat.getValue("ds/DsChat.kt").hasCode("val at = rememberDsNow(true, now)"))
        assertTrue(read("ds/DsTick.kt").hasCode("if (!live || LocalInspectionMode.current) return first"))
        assertTrue(chat.getValue("chats/ChatPull.kt").hasCode("if (still()) pulled = 0f"))
    }

    private companion object {
        /** About one go in a hundred lost a pane: this many goes miss that less than one time in seven. */
        const val GOES = 200
        /** The rule's quiet, shorter here than for a picture: a lost pane never came back, so a long look adds nothing. */
        const val QUIET_HERE_MS = 60L
    }
}
