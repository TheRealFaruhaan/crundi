package mv.obitech.crundi.ui

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Nothing drawn while idle (rule 2), held in the code of phase 2's shell
 * components (ui/ds): none reads the clock, none runs a loop of its own, and
 * the one endless animation they add, the reconnect sweep, is composed only
 * while reconnecting and never under reduced motion or in a picture. (The
 * live dot and the spinner are phase 1's, held by its tests.)
 *
 * This reads the source, not a running screen: under the Compose test rule an
 * endless animation is paused by the rule itself, so a running check could not
 * see one; the shell's own at-rest check on whole screens is AtRestTest and
 * WorkbenchRestTest (the build spec's 8.2).
 */
class DsShellAtRestTest {
    private val dir = listOf("src/main/java/mv/obitech/crundi/ui/ds", "app/src/main/java/mv/obitech/crundi/ui/ds").map(::File).first { it.isDirectory }

    /** Phase 2's files, with CRLF made LF (a Windows checkout). */
    private val shell: Map<String, String> = listOf(
        "Pacing.kt", "DsPacingMeter.kt", "DsPanelHeader.kt", "DsStrip.kt", "DsBottomNav.kt", "DsRail.kt", "DsProjectPicture.kt",
        "DsJumpSheet.kt", "DsKeyTray.kt", "DsHoldRing.kt", "DsCropView.kt", "DsConnection.kt",
    ).associateWith { File(dir, it).readText().replace("\r\n", "\n") }

    @Test
    fun noShellComponentReadsTheClockOrLoops() {
        val banned = listOf("System.currentTimeMillis", "SystemClock", "Instant.now", "withFrameNanos", "withFrameMillis", "while (true) { delay", "Timer()", "fixedRateTimer", "postDelayed", "repeatOnLifecycle")
        for ((name, text) in shell) for (b in banned) assertFalse("$name uses $b: the shell redraws only when its data changes", text.hasCode(b))
        // The one clock in a panel header is the working timer (build spec 3, D15): drawn only while a chat works (since > 0).
        val header = shell.getValue("DsPanelHeader.kt")
        assertEquals(1, header.countCode("DsWorkTimer("))
        assertTrue(header.hasCode("if (state.since > 0) DsWorkTimer(state.since)"))
    }

    @Test
    fun theOnlyEndlessAnimationIsTheSweepWhileReconnecting() {
        val endless = shell.filterValues { it.contains("rememberInfiniteTransition") || it.contains("infiniteRepeatable") }
        assertEquals("only the reconnect line has an endless animation", setOf("DsConnection.kt"), endless.keys)
        val conn = shell.getValue("DsConnection.kt")
        // It is in Sweep, and Sweep is composed only for Busy, and not when motion is still (reduced motion, pictures).
        assertEquals("one endless animation", 1, conn.countCode("rememberInfiniteTransition("))
        val sweep = conn.substring(loose("fun Sweep()").find(conn)?.range?.last ?: conn.length)
        assertTrue("the endless animation is Sweep's", sweep.contains("rememberInfiniteTransition"))
        assertEquals("Sweep is defined once and called once", 2, Regex("\\bSweep\\s*\\(\\s*\\)").findAll(conn).count())
        assertTrue("Sweep only while reconnecting, and a still line when motion is still", conn.hasCode("DsReconnect.Busy -> if (still)") && conn.hasCode("else Sweep()"))
        assertTrue("nothing at all is composed when the line is hidden", conn.hasCode("if (state == DsReconnect.Hidden) return"))
    }

    @Test
    fun everyOneOffAnimationEndsAndFollowsTheWebUnderReducedMotion() {
        // The hold ring: it opens, and its slots change, at once under reduced motion (the web's .ds-ring.is-open and
        // .ds-ring__slot have none there); otherwise a 120 ms fade in and 120 ms changes, each once.
        val ring = shell.getValue("DsHoldRing.kt")
        assertTrue(ring.hasCode("if (!still) shown.animateTo(1f, tween(DsMotion.Fast"))
        assertEquals(3, ring.countCode("if (still) snap() else tween(DsMotion.Fast"))
        // "Connected again" fades once in 1.6 s; a fade stays under reduced motion, as on the web; only a picture shows it whole.
        assertTrue(shell.getValue("DsConnection.kt").hasCode("if (!inspect) alpha.animateTo(0f, tween(DsDimens.ReconnBackFadeMs"))
        // The strip scrolls a chip into view at once, never animated.
        val strip = shell.getValue("DsStrip.kt")
        assertTrue(strip.hasCode("list.scrollToItem(selected)") && !strip.contains("animateScrollToItem"))
    }
}
