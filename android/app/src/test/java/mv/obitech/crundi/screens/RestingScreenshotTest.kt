package mv.obitech.crundi.screens

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onRoot
import androidx.test.core.app.ActivityScenario
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestCoroutineScheduler
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.DownloadInfo
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.SocketConnection
import mv.obitech.crundi.api.SocketListener
import mv.obitech.crundi.api.SseFrame
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.Host
import org.junit.Rule
import org.robolectric.shadows.ShadowLooper
import java.io.OutputStream
import java.util.concurrent.atomic.AtomicInteger

/**
 * A server that counts what the app asks it and what it has answered, round
 * any other one. A question counts as answered at the moment its answer is
 * handed back to the app's own code (the last thing before the call returns
 * or throws), never earlier: the at-rest rule below leans on that.
 *
 * The event stream is a question too: the server answers it with the whole
 * state, its first frame. It counts as asked when the app opens it and as
 * answered when that first frame has been handed to the app (the app's own
 * code has taken it), or when the stream ends or fails before one. A stream
 * that stays open and never says anything is a question left open. The
 * socket is different: nothing need ever come over it, so opening it counts
 * as asked and answered at once, and a screen fed by it needs a sign of its
 * own (RestingScreenshotTest.stillLoading).
 */
class CountingTransport(private val inner: Transport) : Transport by inner {
    val asked = AtomicInteger()
    val answered = AtomicInteger()

    override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse {
        asked.incrementAndGet()
        try {
            return inner.exchange(request, progress)
        } finally {
            answered.incrementAndGet()
        }
    }

    override suspend fun download(request: ApiRequest, sink: OutputStream, progress: Progress?): DownloadInfo {
        asked.incrementAndGet()
        try {
            return inner.download(request, sink, progress)
        } finally {
            answered.incrementAndGet()
        }
    }

    override fun events(path: String): Flow<SseFrame> = flow {
        asked.incrementAndGet()
        var open = true
        try {
            inner.events(path).collect { frame ->
                emit(frame)
                if (open) { open = false; answered.incrementAndGet() }
            }
        } finally {
            if (open) answered.incrementAndGet()
        }
    }

    override fun socket(listener: SocketListener): SocketConnection {
        asked.incrementAndGet()
        answered.incrementAndGet()
        return inner.socket(listener)
    }
}

/**
 * Screenshots of screens that ask the server on a background thread, taken
 * when the screen is at rest and not as soon as it is first drawn. shoot()
 * takes its picture straight away: for such a screen that can be the moment
 * before the answer is back ("Opening the workbench" where the failure
 * belongs). This waits for the cause, never for a length of time.
 *
 * Under these tests the app's effects run on the main thread, as on a phone
 * (see [compose]). Left to the Compose test rule they run on whichever thread
 * hands them a value, and the live state comes from a worker thread: the
 * workbench then took in the state on that thread and the panels list on the
 * main thread at the same moment, and once in a few hundred goes lost a pane
 * for good (workbench-pane-notes, a pane short in one full run). No wait
 * mends that; the picture was "at rest" and wrong.
 *
 * At rest, as far as a test can know it:
 * - every question to the server has had its answer (CountingTransport);
 * - nothing on the screen says it is still loading: no progress indicator
 *   ([stillLoading]; a class whose screens hold an indicator while at rest
 *   names its own sign instead, as LiveScreenshotTest does). A loading state
 *   written in words ("Loading…") is not seen by the indicator's rule: for
 *   such a screen the counters are the only guard;
 * - and that has stayed so, with nothing new asked, across two looks at least
 *   a quarter of a second apart, each look taken after the main thread and
 *   Compose have run everything they had.
 * After deciding, the rule looks once more, and again after the picture is
 * written: if anything moved, it waits and draws again. A screen that never
 * comes to rest fails its test and says what it was waiting on.
 *
 * What it cannot know:
 * - a screen that will ask again after a silence longer than the quarter
 *   second. Nothing here does;
 * - what comes over the socket (a chat's history): a screen fed by it names
 *   its own sign of loading, as LiveScreenshotTest does;
 * - work on another thread after an answer, that asks nothing more and shows
 *   no sign while it runs. ServerImages decodes a picture's bytes on
 *   Dispatchers.Default (Images.kt) after its download is answered: a
 *   picture that shows such an image leans on the quarter second of quiet,
 *   which a decode of a test's small image does not come near.
 */
abstract class RestingScreenshotTest : ScreenshotTest() {
    /** The queue the app's effects wait in. Only [settle] runs it, on the test's thread, which is the main thread. */
    private val effects = TestCoroutineScheduler()

    /**
     * The Compose rule, told to queue the app's effects (LaunchedEffect, rememberCoroutineScope)
     * instead of running each on the thread that hands it its value. The rule's own choice resumes an
     * effect in place: a collector of the live state then runs on the event stream's worker thread,
     * beside the main thread, which no phone does and which the app's code is not written for.
     */
    @OptIn(ExperimentalTestApi::class)
    @get:Rule val compose = createEmptyComposeRule(StandardTestDispatcher(effects))

    /** Run what is waiting for the main thread: its own messages and the app's queued effects, each of which can set off the other. */
    protected fun settle() {
        repeat(SETTLE_ROUNDS) {
            ShadowLooper.idleMainLooper()
            effects.runCurrent()
        }
        ShadowLooper.idleMainLooper()
    }

    /** What on the screen says it is still loading: any progress indicator, unless a class names something else. */
    protected open val stillLoading: SemanticsMatcher get() = Loading

    /** That sign in words, for the message of a screen that never came to rest. */
    protected open val stillLoadingInWords: String get() = "a progress indicator"

    /** What one look found: the counters, read after everything pending has run, and whether the screen says it is still loading. */
    protected data class Look(val at: Long, val asked: Int, val answered: Int, val loading: Boolean) {
        val still get() = asked == answered && !loading
        fun sameAs(other: Look) = asked == other.asked && answered == other.answered && loading == other.loading
    }

    /** Let the main thread and Compose run what they have (which is when a screen asks its next question), then read. */
    protected fun look(server: CountingTransport): Look {
        settle()
        val loading = compose.onAllNodes(stillLoading).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()
        settle()
        return Look(FixedClock.realMillis(), server.asked.get(), server.answered.get(), loading)
    }

    /** Wait until the screen is at rest (see the class comment) and say what the last look found. */
    protected fun waitUntilAtRest(what: String, server: CountingTransport, giveUpAfterMs: Long = GIVE_UP_MS, quietMs: Long = QUIET_MS): Look {
        val began = FixedClock.realMillis()
        // The first of the looks that have agreed so far: the quiet is measured from it, never from before a look.
        var first = look(server)
        while (true) {
            Thread.sleep(LOOK_EVERY_MS)
            val now = look(server)
            if (!now.sameAs(first)) {
                first = now
            } else if (now.still && now.at - first.at >= quietMs && (now.asked > 0 || now.at - began >= NEVER_ASKED_MS)) {
                val again = look(server)
                if (again.sameAs(first)) return again
                first = again
            }
            check(now.at - began < giveUpAfterMs) {
                "$what never came to rest: asked ${now.asked}, answered ${now.answered}, $stillLoadingInWords ${if (now.loading) "shows" else "does not show"}, unchanged for ${now.at - first.at} ms"
            }
        }
    }

    /** Wait for something a test names, running what the main thread has between looks. For the rule's own tests. */
    protected fun waitFor(what: String, giveUpAfterMs: Long = GIVE_UP_MS, there: () -> Boolean) {
        val began = FixedClock.realMillis()
        while (true) {
            settle()
            if (there()) return
            check(FixedClock.realMillis() - began < giveUpAfterMs) { "$what did not come in $giveUpAfterMs ms" }
            Thread.sleep(LOOK_EVERY_MS)
        }
    }

    /** Draw `content` as shoot() does, and save it once the screen is at rest. `server` is the one `services` talks to. */
    protected fun shootAtRest(name: String, services: AppServices, server: CountingTransport, content: @Composable () -> Unit) {
        require(Regex("^[a-z0-9]+(-[a-z0-9]+)*$").matches(name)) { "Screenshot names are lower-case-with-dashes: $name" }
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity { it.setContent { Frame(services, Host.None, content) } }
            repeat(MAX_DRAWINGS) {
                val before = waitUntilAtRest(name, server)
                settle()
                compose.onRoot().captureRoboImage("build/outputs/screens/$name.png")
                // Still as it was when the picture was decided on? Then the picture is of the screen at rest.
                if (look(server).sameAs(before)) return
            }
            error("$name moved again each time its picture was taken, $MAX_DRAWINGS times")
        }
    }

    protected companion object {
        /** A screen that shows a progress indicator is still loading. Loading states in words are not seen by this. */
        val Loading = SemanticsMatcher.keyIsDefined(SemanticsProperties.ProgressBarRangeInfo)

        /** How many times in a row the main thread's messages and the queued effects are run in one settling. */
        const val SETTLE_ROUNDS = 3
        /** Real milliseconds between two looks. */
        const val LOOK_EVERY_MS = 20L
        /** Real milliseconds two agreeing looks must be apart, with every question answered and nothing new asked. */
        const val QUIET_MS = 250L
        /** A screen that has not asked the server at all by now is taken as one that does not. */
        const val NEVER_ASKED_MS = 1_500L
        /** Not at rest after this long: the test fails and says what it was waiting on. */
        const val GIVE_UP_MS = 15_000L
        /** A screen that moves again after each picture this many times fails its test. */
        const val MAX_DRAWINGS = 5
    }
}
