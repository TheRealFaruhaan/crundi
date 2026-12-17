package mv.obitech.crundi.ui.chats

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

/** Pull up for a side question (build spec 3, 3.10): the threshold, only at the log's end, only with chat-aside. */
class PullUpTest {
    private var full = 0
    private var asked = 0
    private fun pull(atEnd: Boolean = true, enabled: Boolean = true) =
        ChatPullUp(100f, atEnd = { atEnd }, enabled = { enabled }, onFull = { full++ }, onAsk = { asked++ }, still = { true })

    /** What the list could not take of a drag up (negative y: the finger goes up). */
    private fun ChatPullUp.left(y: Float, source: NestedScrollSource = NestedScrollSource.UserInput) = onPostScroll(Offset.Zero, Offset(0f, y), source)

    @Test fun pastTheThresholdItAsksOnceLetGo() {
        val p = pull()
        assertEquals(Offset(0f, -60f), p.left(-60f))
        assertEquals(0.6f, p.progress, 0.001f)
        assertEquals(0, full)
        p.left(-50f)
        assertEquals(1f, p.progress, 0.001f)
        assertEquals("one light tick as the ring fills", 1, full)
        p.left(-30f)
        assertEquals(1, full)
        runBlocking { p.release() }
        assertEquals(1, asked)
        assertEquals(0f, p.pulled, 0.001f)
    }

    @Test fun shortOfItNothingIsAsked() {
        val p = pull()
        p.left(-99f)
        runBlocking { p.release() }
        assertEquals(0, asked)
        assertEquals(0f, p.pulled, 0.001f)
    }

    @Test fun onlyAtTheEnd() {
        val p = pull(atEnd = false)
        assertEquals(Offset.Zero, p.left(-120f))
        assertEquals(0f, p.progress, 0.001f)
    }

    @Test fun onlyWithChatAside() {
        val p = pull(enabled = false)
        assertEquals(Offset.Zero, p.left(-120f))
        assertEquals(0f, p.progress, 0.001f)
    }

    @Test fun aFlingsRunOnNeverPulls() {
        val p = pull()
        assertEquals(Offset.Zero, p.left(-120f, NestedScrollSource.SideEffect))
        assertEquals(0f, p.progress, 0.001f)
    }

    @Test fun theFingerGoingBackDownGivesItBack() {
        val p = pull()
        p.left(-80f)
        assertEquals(Offset(0f, 30f), p.onPreScroll(Offset(0f, 30f), NestedScrollSource.UserInput))
        assertEquals(50f, p.pulled, 0.001f)
        // More than was pulled: only what was pulled is taken, the rest scrolls the list.
        assertEquals(Offset(0f, 50f), p.onPreScroll(Offset(0f, 90f), NestedScrollSource.UserInput))
        assertEquals(0f, p.pulled, 0.001f)
        assertEquals(Offset.Zero, p.onPreScroll(Offset(0f, 10f), NestedScrollSource.UserInput))
    }

    // Issue 4a (owner's try): a gesture that starts in a box that scrolls on its own, or a sideways pan, never pulls.
    @Test fun aGestureFromAnOwnScrollBoxNeverPulls() {
        val p = pull()
        p.gestureStart(); p.blockGesture()
        assertEquals(Offset.Zero, p.left(-120f))
        assertEquals(0f, p.pulled, 0.001f)
        // The next gesture, on the transcript itself, pulls again.
        p.gestureStart()
        assertEquals(Offset(0f, -40f), p.left(-40f))
    }

    @Test fun aSidewaysPanNeverPulls() {
        val p = pull()
        p.gestureStart(); p.gestureMove(-80f, -30f)
        assertEquals(Offset.Zero, p.left(-30f))
        p.gestureStart(); p.gestureMove(10f, -60f)
        assertEquals(Offset(0f, -60f), p.left(-60f))
    }

    @Test fun onceItPullsItKeepsPulling() {
        val p = pull()
        p.gestureStart(); p.gestureMove(0f, -40f)
        p.left(-40f)
        // The finger wanders across past the start: the pull already begun goes on.
        p.gestureMove(-90f, -50f)
        assertEquals(Offset(0f, -10f), p.left(-10f))
        assertEquals(50f, p.pulled, 0.001f)
    }

    @Test fun itTakesALongerDrag() {
        // Issue 8: 112 of drag to open (was 72); the open height is not this.
        assertEquals(112f, mv.obitech.crundi.ui.theme.DsDimens.PullThreshold.value, 0.001f)
    }

    // F108: the web's dead zone: a pan is sideways only past 8 across, and at least as much across as up.
    @Test fun aSmallWobbleIsNotSideways() {
        val p = pull()
        p.gestureStart(); p.gestureMove(6f, -2f)
        assertEquals(Offset(0f, -20f), p.left(-20f))
        val q = pull()
        q.gestureStart(); q.gestureMove(-12f, -12f)
        assertEquals("as much across as up, past the dead zone: sideways", Offset.Zero, q.left(-20f))
    }
}
