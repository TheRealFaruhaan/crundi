package mv.obitech.crundi.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlin.math.cos
import kotlin.math.sin
import mv.obitech.crundi.ui.ds.DsKeyGroups
import mv.obitech.crundi.ui.ds.DsRingSlots
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.workspace.terminal.HOLD_MS
import mv.obitech.crundi.ui.workspace.terminal.TermEmulator
import mv.obitech.crundi.ui.workspace.terminal.TerminalScreen
import mv.obitech.crundi.ui.workspace.terminal.TerminalUi
import mv.obitech.crundi.ui.workspace.terminal.TerminalView
import mv.obitech.crundi.ui.workspace.terminal.termRingBytes
import mv.obitech.crundi.ui.workspace.terminal.termSubmitBytes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * A terminal's own input (the build spec's 3.7): what its key tray, its Send
 * and its hold ring send to the terminal. The bytes are today's (the web's
 * termSendKey keyMap), written out here so a change to TermKeyMap shows.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w412dp-h915dp")
class TermInputTest {
    @get:Rule val compose = createComposeRule()

    /** Each tray key by what a screen reader calls it, and its bytes in the normal cursor-key mode. */
    private val normal = linkedMapOf(
        "Escape" to "\u001b", "Tab" to "\t", "Shift Tab" to "\u001b[Z",
        "Ctrl C" to "\u0003", "Ctrl Z" to "\u001a", "Ctrl A" to "\u0001", "Ctrl E" to "\u0005", "Ctrl D" to "\u0004", "Ctrl L" to "\u000c", "Space" to " ",
        "Home" to "\u001b[H", "End" to "\u001b[F", "Up" to "\u001b[A", "Left" to "\u001b[D", "Enter" to "\r", "Right" to "\u001b[C", "Down" to "\u001b[B",
    )

    /** The same in the application cursor-key mode (a full-screen program asked for it): the arrows, Home and End change. */
    private val app = LinkedHashMap(normal).apply {
        put("Home", "\u001bOH"); put("End", "\u001bOF")
        put("Up", "\u001bOA"); put("Left", "\u001bOD"); put("Right", "\u001bOC"); put("Down", "\u001bOB")
    }

    @Test
    fun theTrayHasTheSeventeenKeysInThreeGroups() {
        assertEquals(listOf(3, 7, 7), DsKeyGroups.map { it.size })
        assertEquals(normal.keys.toList(), DsKeyGroups.flatten().map { it.said })
    }

    @Test
    fun eachTrayKeySendsTodaysBytesInBothCursorModes() {
        val emu = TermEmulator(60, 30)
        val sent = mutableListOf<String>()
        compose.setContent { TerminalScreen(TerminalUi("Shell", tools = true), emu, emu.version, inPane = true, onSend = { sent += it }, onAttach = {}) }
        fun pressAll(expected: Map<String, String>) {
            sent.clear()
            for (said in expected.keys) compose.onNodeWithContentDescription(said).performSemanticsAction(SemanticsActions.OnClick)
            compose.runOnIdle { assertEquals(expected.values.toList(), sent.toList()) }
        }
        pressAll(normal)
        // The program turns on application cursor keys (DECCKM): the next press follows it.
        emu.write("\u001b[?1h")
        assertTrue(emu.appCursorKeys)
        pressAll(app)
    }

    @Test
    fun anEmptySendIsEnterAndTextGoesAsALine() {
        val emu = TermEmulator(60, 30)
        val sent = mutableListOf<String>()
        var input by mutableStateOf("")
        compose.setContent {
            TerminalScreen(
                TerminalUi("Shell", input = input), emu, emu.version, inPane = true,
                onSend = { sent += it },
                onInput = { input = it },
                // As TerminalRoute does.
                onSubmit = { val t = input; input = ""; sent += termSubmitBytes(t, emu.bracketedPaste) },
            )
        }
        compose.onNodeWithContentDescription("Send to terminal").performSemanticsAction(SemanticsActions.OnClick)
        compose.runOnIdle { assertEquals(listOf("\r"), sent.toList()) }
        compose.onNode(hasSetTextAction()).performTextInput("git status")
        compose.onNodeWithContentDescription("Send to terminal").performSemanticsAction(SemanticsActions.OnClick)
        compose.runOnIdle { assertEquals(listOf("\r", "git status\r"), sent.toList()); assertEquals("", input) }
        // Several lines as one bracketed paste when the program asked for that.
        assertEquals("\u001b[200~a\nb\u001b[201~\r", termSubmitBytes("a\nb", bracketedPaste = true))
        assertEquals("a\nb\r", termSubmitBytes("a\nb", bracketedPaste = false))
    }

    @Test
    fun theRingsEightSlotsSendTodaysBytes() {
        val bySend = DsRingSlots.map { it.send }
        assertEquals(listOf("ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Escape", "Tab", "ctrl+c", "Enter"), bySend)
        val normalBytes = listOf("\u001b[A", "\u001b[B", "\u001b[D", "\u001b[C", "\u001b", "\t", "\u0003", "\r")
        val appBytes = listOf("\u001bOA", "\u001bOB", "\u001bOD", "\u001bOC", "\u001b", "\t", "\u0003", "\r")
        assertEquals(normalBytes, DsRingSlots.indices.map { termRingBytes(it, false) })
        assertEquals(appBytes, DsRingSlots.indices.map { termRingBytes(it, true) })
    }

    @Test
    fun holdingTheOutputOpensTheRingAndReleasingOverASlotSendsIt() {
        val emu = TermEmulator(60, 30)
        val sent = mutableListOf<String>()
        compose.setContent { Box(Modifier.size(400.dp)) { TerminalView(emu, emu.version, 12, Modifier.fillMaxSize().testTag("out"), onKey = { sent += it }) } }
        DsRingSlots.forEachIndexed { i, slot ->
            compose.onNodeWithTag("out").performTouchInput {
                val a = Math.toRadians(slot.angle.toDouble())
                val out = DsDimens.RingOut.toPx()
                down(center)
                advanceEventTime(HOLD_MS + 120)
                moveTo(center + Offset((out * cos(a)).toFloat(), (out * sin(a)).toFloat()))
                up()
            }
            compose.runOnIdle { assertEquals("slot ${slot.label}", termRingBytes(i, false), sent.lastOrNull()) }
        }
        // Released in the middle: nothing goes.
        val before = sent.size
        compose.onNodeWithTag("out").performTouchInput {
            down(center)
            advanceEventTime(HOLD_MS + 120)
            moveTo(center + Offset(4f, 4f))
            up()
        }
        compose.runOnIdle { assertEquals(before, sent.size) }
    }
}
