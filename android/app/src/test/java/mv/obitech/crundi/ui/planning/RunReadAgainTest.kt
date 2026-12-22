package mv.obitech.crundi.ui.planning

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.SseFrame
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.RunOutcome
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.screens.PlanningFakes
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F223: the run page and the bench read the run again when they come back on screen, whatever its status, and when
 * the event stream comes back: what changed meanwhile (from the workbench or another device) sent an event nobody
 * here heard. And only then: a still screen asks for nothing.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h2400dp")
class RunReadAgainTest {
    @get:Rule val compose = createComposeRule()

    /** The app's screen, as the system stops and starts it. */
    private class Screen : LifecycleOwner {
        override val lifecycle = LifecycleRegistry(this).apply { currentState = Lifecycle.State.RESUMED }
        fun away() { lifecycle.currentState = Lifecycle.State.CREATED }
        fun back() { lifecycle.currentState = Lifecycle.State.RESUMED }
    }

    private val screen = Screen()
    private val transport = FakeTransport().apply { initialEvents.add(SseFrame("state", """{"terminals":[]}""")) }
    private val services = FakeServices.default(FakeServices.shellData.copy(capabilities = emptySet()), transport)
    // Without the view the page and the bench word the state in one needs line and one card each.
    private val run = PlanningFakes.runBranched.copy(id = "r1", branch = "factory/x", parentBranch = "dev", view = null)
    private val paused = JsonObject(mapOf("by" to JsonPrimitive("person")))

    private fun answer(r: FactoryRun) { transport.on("GET /api/factory-runs/get", """{"ok":true,"run":${CrundiJson.encodeToString(FactoryRun.serializer(), r)}}""") }
    private fun reads() = transport.requests.count { it.path == "/api/factory-runs/get" }
    private fun sees(words: String) = compose.onAllNodes(hasText(words, substring = true)).fetchSemanticsNodes().isNotEmpty()
    private fun waitFor(words: String) = compose.waitUntil(10_000) { sees(words) }
    private fun waitGone(words: String) = compose.waitUntil(10_000) { !sees(words) }

    private fun show(body: @Composable () -> Unit) = compose.setContent {
        CrundiTheme { CompositionLocalProvider(LocalAppServices provides services, LocalLifecycleOwner provides screen) { body() } }
    }

    /** Away, the run becomes [to] with no event heard, and back. */
    private fun meanwhile(to: FactoryRun) {
        compose.runOnIdle { screen.away() }
        answer(to)
        compose.waitForIdle()
        compose.runOnIdle { screen.back() }
    }

    @Test fun theRunPageReadsAgainWhenItComesBack() {
        answer(run.copy(status = "finishing"))
        show { FactoryRunRoute("r1") }
        waitFor("Merge into dev")
        meanwhile(run.copy(status = "finished", outcome = RunOutcome("", "merged", "abc1234ff")))
        waitFor("Merged into dev as one commit abc1234")
        assertTrue(!sees("Merge into dev"))
        meanwhile(run.copy(status = "crashed", crash = JsonObject(mapOf("reason" to JsonPrimitive("the server restarted")))))
        waitFor("It stopped: the server restarted")
        meanwhile(run)
        waitGone("It stopped: the server restarted")
        meanwhile(run.copy(status = "paused", paused = paused))
        waitFor("Resume")
        meanwhile(run)
        waitGone("Resume")
        meanwhile(run.copy(status = "finished", outcome = RunOutcome("", "discarded", "")))
        waitFor("Discarded. The worktree and branch are gone.")
        assertTrue(listOf("Merge into dev", "Keep branch", "Request changes").none { sees(it) })
    }

    @Test fun theBenchReadsAgainWhenItComesBack() {
        var ended = 0
        answer(run.copy(status = "crashed", crash = JsonObject(mapOf("reason" to JsonPrimitive("the server restarted")))))
        show { FactoryLiveRoute("r1", onEnded = { ended++ }) }
        waitFor("It stopped: the server restarted")
        meanwhile(run)
        waitGone("It stopped: the server restarted")
        meanwhile(run.copy(status = "paused", paused = paused))
        waitFor("Resume")
        meanwhile(run)
        waitGone("Resume")
        meanwhile(run.copy(status = "finishing"))
        waitFor("The result is in the Director's chat")
        assertEquals(0, ended)
        meanwhile(run.copy(status = "finished", outcome = RunOutcome("", "merged", "abc1234ff")))
        compose.waitUntil(10_000) { ended == 1 }
    }

    @Test fun aNewConnectionReadsAgainAndAStillScreenDoesNot() {
        answer(run.copy(status = "crashed", crash = JsonObject(mapOf("reason" to JsonPrimitive("the server restarted")))))
        show { FactoryRunRoute("r1") }
        waitFor("It stopped: the server restarted")
        compose.waitUntil(10_000) { transport.eventListeners > 0 }
        compose.waitForIdle()
        // Its first connection is not a second read, and nothing polls a run that does not move.
        compose.mainClock.advanceTimeBy(180_000)
        compose.waitForIdle()
        assertEquals(1, reads())
        answer(run)
        services.api.events.reconnect()
        waitGone("It stopped: the server restarted")
        assertEquals(2, reads())
    }
}
