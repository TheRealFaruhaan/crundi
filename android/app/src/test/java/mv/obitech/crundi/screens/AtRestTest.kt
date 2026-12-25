package mv.obitech.crundi.screens

import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ActivityScenario
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.DownloadInfo
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.SocketConnection
import mv.obitech.crundi.api.SocketListener
import mv.obitech.crundi.api.SseFrame
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ParkedGauge
import mv.obitech.crundi.api.model.ResumableSession
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.workbench.GhostLines
import mv.obitech.crundi.ui.workbench.LaunchMode
import mv.obitech.crundi.ui.workbench.ParkedBody
import mv.obitech.crundi.ui.workbench.SessionChooser
import mv.obitech.crundi.ui.workbench.SessionChooserCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.OutputStream
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/**
 * The at-rest rule (RestingScreenshotTest) on screens made to catch it out.
 * No picture is drawn here: the rule is asked when a screen is at rest, and
 * the test looks at what is on the screen at that moment.
 */
class AtRestTest : RestingScreenshotTest() {
    /** Answers its first question at once, inside the call. Every later one is answered from another thread, a while after. */
    private class LateAfterTheFirst : Transport {
        private val questions = AtomicInteger()
        override val baseUrl = "https://dev.example.com"
        override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse {
            if (questions.incrementAndGet() > 1) withContext(Dispatchers.IO) { Thread.sleep(LATE_ANSWER_MS) }
            return ApiResponse(200, "{}")
        }
        override suspend fun download(request: ApiRequest, sink: OutputStream, progress: Progress?): DownloadInfo = error("not asked here")
        override fun events(path: String): Flow<SseFrame> = emptyFlow()
        override fun socket(listener: SocketListener): SocketConnection = error("not asked here")
    }

    /**
     * A screen that is easy to take too early. Its first question is asked and answered while it is
     * first composed, before anyone starts waiting. The main thread's first idle is then a slow one,
     * longer than the quiet the rule asks for, with nothing asked in it. Only two frames later does
     * the screen ask again, and that answer comes later still, from another thread. Its states are
     * words, not a progress indicator.
     */
    @Composable
    private fun AsksAgainLate(server: Transport) {
        var words by remember { mutableStateOf("One answer is in") }
        remember {
            runBlocking { server.exchange(ApiRequest("GET", "/first")) }
            Handler(Looper.getMainLooper()).post { Thread.sleep(SLOW_IDLE_MS) }
        }
        // Two frames on, which under a test come only when Compose itself is run, the screen asks again.
        var later by remember { mutableStateOf(false) }
        LaunchedEffect(Unit) {
            withFrameNanos { }
            withFrameNanos { }
            later = true
        }
        LaunchedEffect(later) {
            if (later) {
                server.exchange(ApiRequest("GET", "/second"))
                words = "Both answers are in"
            }
        }
        Text(words)
    }

    /** The rule waits for the question that is asked late and answered from another thread: at rest, the final words are on the screen. */
    @Test
    fun aSlowFirstIdleAndALateAnswerFromAnotherThreadAreWaitedFor() {
        val server = CountingTransport(LateAfterTheFirst())
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity { it.setContent { AsksAgainLate(server) } }
            val found = waitUntilAtRest("a screen that asks again late", server)
            assertEquals("every question had been asked", 2, found.asked)
            assertEquals("and answered", 2, found.answered)
            assertEquals(2, server.asked.get())
            assertEquals(2, server.answered.get())
            compose.onNodeWithText("Both answers are in").assertIsDisplayed()
        }
    }

    /** A screen that shows a progress indicator is never at rest, though every question is answered: the rule gives up and says so. */
    @Test
    fun aScreenThatKeepsLoadingFailsAndSaysWhy() {
        val server = CountingTransport(LateAfterTheFirst())
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity {
                it.setContent {
                    remember { runBlocking { server.exchange(ApiRequest("GET", "/first")) } }
                    Column { CircularProgressIndicator(progress = { 0.3f }); Text("Still loading") }
                }
            }
            try {
                waitUntilAtRest("a screen that keeps loading", server, giveUpAfterMs = 1_200)
                fail("a screen with a progress indicator was taken as at rest")
            } catch (e: IllegalStateException) {
                assertTrue(e.message, e.message.orEmpty().contains("a screen that keeps loading never came to rest"))
                assertTrue(e.message, e.message.orEmpty().contains("a progress indicator shows"))
            }
        }
    }

    /** The event stream opens a while after it is asked for, on the thread that reads it, as a busy machine's does. */
    private class LateStream(private val inner: Transport, private val ms: Long) : Transport by inner {
        override fun events(path: String): Flow<SseFrame> = flow { Thread.sleep(ms); emitAll(inner.events(path)) }
    }

    /** A screen that shows only what the live state says, as the Info tab's cards do: it asks the server nothing else. */
    @Composable
    private fun ShowsTheLiveState(client: CrundiClient, gotOn: (Thread) -> Unit = {}) {
        var words by remember { mutableStateOf("No state yet") }
        LaunchedEffect(client) {
            client.events.state.collect { if (it != null) { gotOn(Thread.currentThread()); words = "The state is here" } }
        }
        Text(words)
    }

    /**
     * An effect is given the live state on the main thread, as on a phone, though the event stream
     * hands it over from a worker thread. The Compose test rule left to itself resumes an effect on
     * the thread that hands it its value; the workbench then took in the state on a worker while the
     * main thread gave it the panels list, and now and then lost a pane for good.
     */
    @Test
    fun anEffectIsGivenTheLiveStateOnTheMainThread() {
        val client = CrundiClient(LateStream(FakeApi.transport(), 150))
        val gotOn = AtomicReference<Thread?>()
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity { it.setContent { ShowsTheLiveState(client) { t -> gotOn.compareAndSet(null, t) } } }
            waitFor("the live state") { gotOn.get() != null }
            assertSame("the thread the effect was given the live state on", Looper.getMainLooper().thread, gotOn.get())
        }
    }

    /**
     * The event stream is a question, and its first frame, the state, is the answer: a screen that
     * shows what the state says is not at rest before that frame has reached it, however late.
     */
    @Test
    fun theEventStreamsFirstFrameIsWaitedFor() {
        val server = CountingTransport(LateStream(FakeApi.transport(), 1_000))
        val client = CrundiClient(server)
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity { it.setContent { ShowsTheLiveState(client) } }
            val found = waitUntilAtRest("a screen that shows the live state", server)
            assertTrue("the stream was asked for", found.asked > 0)
            assertEquals("and has answered", found.asked, found.answered)
            compose.onNodeWithText("The state is here").assertIsDisplayed()
        }
    }

    /** A screen whose question is never answered is never at rest either. */
    @Test
    fun aQuestionLeftOpenFailsAndSaysWhy() {
        val server = CountingTransport(object : Transport by LateAfterTheFirst() {
            override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse = withContext(Dispatchers.IO) { Thread.sleep(60_000); ApiResponse(200, "{}") }
        })
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity {
                it.setContent {
                    LaunchedEffect(Unit) { server.exchange(ApiRequest("GET", "/never")) }
                    Text("Waiting for the server")
                }
            }
            try {
                waitUntilAtRest("a screen left waiting", server, giveUpAfterMs = 1_200)
                fail("a screen with a question out was taken as at rest")
            } catch (e: IllegalStateException) {
                assertTrue(e.message, e.message.orEmpty().contains("asked 1, answered 0"))
            }
        }
    }

    // ─── Phase 4's still screens (build spec 4): nothing in them moves or asks again once they are drawn ───

    private val parkedRow = Pane(
        "p1", "crundi", title = "Retry the uploads", kind = "parked", status = "parked", paneKind = "ui", reason = "idle",
        parkedAt = FixedClock.NOW - 3 * 3_600_000L, hasSession = true, tokens = 123_900, heavy = true,
        gauge = ParkedGauge(123_900, "claude-opus-5-5", "Opus 5.5", 1_000_000, 367_000),
    )

    private fun atRest(what: String, content: @Composable () -> Unit, then: () -> Unit) {
        val server = CountingTransport(FakeApi.transport())
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity { it.setContent { Frame(FakeServices.default(transport = server), Host.None, content) } }
            val found = waitUntilAtRest(what, server)
            assertEquals("every question answered", found.asked, found.answered)
            assertFalse("no progress indicator at rest", found.loading)
            then()
        }
    }

    /** A parked pane: the card, the gauge, the transcript at 45%; nothing ticks. */
    @Test
    fun aParkedPaneComesToRest() {
        atRest("a parked pane", { ParkedBody(parkedRow, {}, now = FixedClock.NOW) { GhostLines() } }) {
            compose.onNodeWithText("Closed while idle").assertIsDisplayed()
            compose.onNodeWithText("Compact and resume").assertIsDisplayed()
        }
    }

    /** The chat screen asleep: the card in the composer's place. */
    @Test
    fun theChatScreenAsleepComesToRest() {
        val c = FakeApi.chat(0)
        atRest("the chat screen asleep", { ChatScreen(ChatUi(c, pane = parkedRow.copy(id = c.id)), object : ChatActions {}) }) {
            compose.onNodeWithText("Peek").assertIsDisplayed()
        }
    }

    /** The resume chooser, its rows and their meters. */
    @Test
    fun theChooserComesToRest() {
        val list = listOf(
            ResumableSession("1a2b3c4d-5e6f", "Retry the uploads", updatedAt = "2026-12-12T08:15:00.000Z", tokens = 123_900, modelName = "Opus 5.5", window = 1_000_000, compactAt = 367_000),
            ResumableSession("9f8e7d6c-5b4a", "March billing", updatedAt = "2026-12-12T05:00:00.000Z", tokens = 38_000, inUse = true),
        )
        atRest("the resume chooser", { SessionChooserCard(SessionChooser("p:n1", LaunchMode.Chat, list), now = FixedClock.NOW) }) {
            compose.onNodeWithText("Earlier in this project").assertIsDisplayed()
            compose.onNodeWithText("Open elsewhere, opens a copy", substring = true).assertIsDisplayed()
        }
    }

    private companion object {
        /** Longer than the quiet the rule asks for (250 ms), so a rule that counted this idle as quiet would be fooled. */
        const val SLOW_IDLE_MS = 400L
        /** How long after it is asked the late question is answered, from another thread. */
        const val LATE_ANSWER_MS = 400L
    }
}
