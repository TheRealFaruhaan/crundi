package mv.obitech.crundi.ui

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Nothing drawn while idle (rule 2) in the phase 2 shell's own code: the top bars, rail, tabs, bottom bar,
 * sheets and the jump list run no endless animation and no loop, and never read the clock to draw. The meters
 * are worked out at a usage sample's arrival (LiveShellSource), the mark is still (MarkMotion.Still), the inbox
 * flash and the reconnect line wait once and stop.
 *
 * A source check, as DsShellAtRestTest is: under the Compose test rule an endless animation is paused by the rule
 * itself, so a running check would not see one.
 */
class ShellAtRestTest {
    private val root = listOf("src/main/java/mv/obitech/crundi", "app/src/main/java/mv/obitech/crundi").map(::File).first { it.isDirectory }
    private fun read(path: String) = File(root, path).readText().replace("\r\n", "\n")

    private val shell = listOf("ui/shell/Shell.kt", "ui/shell/ShellTabs.kt", "ui/shell/ShellJump.kt").associateWith(::read)

    @Test
    fun theShellRunsNoLoopAndReadsNoClockToDraw() {
        for ((name, text) in shell) {
            for (b in listOf("rememberInfiniteTransition", "infiniteRepeatable", "while (true)", "while (isActive)", "withFrameNanos", "System.currentTimeMillis", "SystemClock")) {
                assertFalse("$name uses $b: the shell draws only when its data changes", text.hasCode(b))
            }
        }
    }

    @Test
    fun theMarkIsStillAndTheTopBarHasNoTicker() {
        val s = shell.getValue("ui/shell/Shell.kt")
        assertTrue("the top bar's mark is drawn still", s.hasCode("motion = MarkMotion.Still"))
        assertTrue(read("ui/shell/RobotMark.kt").hasCode("still || motion == MarkMotion.Still"))
        // Today's "2m ago" badge redrew on a clock; the meters now say when the sample is from in their sentence.
        assertFalse(s.contains("fmtAgo(u.fetchedAt)"))
        // The meters' pace is worked out at the sample's arrival.
        assertTrue(s.hasCode("u.arrivedAt"))
        // A new sample (only a new one) is stamped with when it arrived: the key tokens, however the line is laid out.
        assertTrue(Regex(loose("u !== lastUsage").pattern + "[\\s\\S]{0,200}?" + loose("lastUsageAt = System.currentTimeMillis()").pattern).containsMatchIn(read("api/LiveShellSource.kt")))
    }

    /** Mini's watchers (until phase 5) poll only while the app is on screen, and wait asleep while it is away. */
    @Test
    fun minisPollSleepsWhileTheAppIsAway() {
        val m = read("ui/mini/MiniHost.kt")
        // Away, it waits on the resumed signal (no polling); back, the signal is sent.
        assertTrue(Regex(loose("if (!host.running)").pattern + "[\\s\\S]{0,80}?" + loose("host.resumed.receive()").pattern).containsMatchIn(m))
        assertTrue(m.hasCode("host.resumed.trySend(Unit)"))
    }

    @Test
    fun theUsageScreenNoLongerTicks() {
        val u = read("ui/operations/Usage.kt")
        assertFalse("the usage screen redrew every 30 s", u.hasCode("while (true) { delay(30_000)"))
    }
}
