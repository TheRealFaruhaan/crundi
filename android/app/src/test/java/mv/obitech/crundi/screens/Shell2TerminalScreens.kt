package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsPanelFrame
import mv.obitech.crundi.ui.ds.DsPanelHeader
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workspace.terminal.TermEmulator
import mv.obitech.crundi.ui.workspace.terminal.TermUpload
import mv.obitech.crundi.ui.workspace.terminal.TerminalScreen
import mv.obitech.crundi.ui.workspace.terminal.TerminalUi
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The terminal panel's own input in the design system's look (the build
 * spec's 3.7): the foot (field, Key tools, Attach, Send), the key tray open
 * above the field, the hold ring held on the output, and the same on a
 * tablet, where Android keeps the key tools and the ring (Q1). Side by side
 * with the web's phone-390-terminal, phone-390-terminal-tray and
 * desktop-1440-terminal-input.
 */
class Shell2TerminalScreens : ScreenshotTest() {

    private fun session(): TermEmulator {
        val e = TermEmulator(50, 36)
        val esc = "\u001b"
        val prompt = "$esc[1;32mcrundi@dev$esc[0m:$esc[1;34m~/projects/atlas$esc[0m$ "
        e.write(
            prompt + "git status -sb\r\n" +
                "## $esc[32mdev$esc[0m...$esc[31morigin/dev$esc[0m [ahead 2]\r\n" +
                " $esc[31mM$esc[0m src/server.js\r\n" +
                "$esc[32mA$esc[0m  src/routes/health.js\r\n" +
                prompt + "npm test\r\n" +
                "$esc[32mPASS$esc[0m  health answers 200\r\n" +
                "$esc[32mPASS$esc[0m  the routes load in order\r\n" +
                "$esc[33mWARN$esc[0m  $esc[2mnode 22.11 is older than .nvmrc$esc[0m\r\n" +
                "\r\n2 passed\r\n" +
                prompt,
        )
        return e
    }

    /**
     * One terminal panel as the new shell draws it: the frame and the header
     * (DsPanelHeader, phone or desktop by the window), the terminal under it.
     * On the phone the panel fills the screen on --bg0; wider, it is framed,
     * 8 in from the page.
     */
    @Composable
    private fun Panel(phone: Boolean, content: @Composable () -> Unit) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).then(if (phone) Modifier else Modifier.padding(DsDimens.S2))) {
            DsPanelFrame(Modifier.fillMaxSize(), focused = true, phone = phone) {
                Column(Modifier.fillMaxSize()) {
                    // The phone's workbench has no header row (Issue 5): the strip's active chip carries "…" and Close.
                    if (!phone) DsTheme {
                        DsPanelHeader(
                            "terminal", "Shell",
                            kind = "Terminal",
                            state = DsPanelState(DsDotKind.Ok, say = "Running"),
                            onMore = {}, onPin = {}, pinned = false, onFull = {}, full = false, onClose = {},
                            phone = phone,
                        )
                    }
                    Box(Modifier.fillMaxWidth().weight(1f)) { content() }
                }
            }
        }
    }

    @Test
    fun phone() {
        val e = session()
        shoot("shell2-terminal") {
            Panel(phone = true) { TerminalScreen(TerminalUi("Shell", input = "git log --oneline -5"), e, e.version, inPane = true, onAttach = {}) }
        }
    }

    @Test
    fun phoneTray() {
        val e = session()
        shoot("shell2-terminal-tray") {
            Panel(phone = true) { TerminalScreen(TerminalUi("Shell", tools = true), e, e.version, inPane = true, onAttach = {}) }
        }
    }

    @Test
    fun phoneRing() {
        val e = session()
        shoot("shell2-terminal-ring") {
            // Held in the output, the finger over Enter (the slot down and to the right).
            Panel(phone = true) { TerminalScreen(TerminalUi("Shell"), e, e.version, inPane = true, onAttach = {}, ringAt = Offset(540f, 820f), ringOn = 7) }
        }
    }

    @Test
    @Config(qualifiers = "+w1000dp-h800dp")
    fun tablet() {
        val e = session()
        shoot("shell2-terminal-tablet") {
            // A tablet keeps the key tools (Android is touch at any width); a file going up shows its row.
            Panel(phone = false) {
                TerminalScreen(
                    TerminalUi("Shell", tools = true, input = "cat ", upload = TermUpload("screenshot-login.png", 182_000, 410_000)),
                    e, e.version, inPane = true, onAttach = {},
                )
            }
        }
    }
}
