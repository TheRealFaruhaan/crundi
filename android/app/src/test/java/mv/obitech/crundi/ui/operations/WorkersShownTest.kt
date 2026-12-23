package mv.obitech.crundi.ui.operations

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.model.Worker
import mv.obitech.crundi.api.model.WorkerJob
import mv.obitech.crundi.api.model.WorkersOverview
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** F25 and F26 (UAT 7c, A4 and A5): the jobs shown are the shown PC's. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class WorkersShownTest {
    @get:Rule val compose = createComposeRule()
    private val list = WorkersOverview(listOf(Worker(id = "pc-a", name = "Desk"), Worker(id = "pc-b", name = "Laptop")))

    /** Wide, nothing chosen: the first PC is shown, and it is the one whose jobs are asked for. */
    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun wideWithNothingChosenAsksForTheShownPcsJobs() {
        var shown: String? = "none yet"
        compose.setContent { WorkersScreen(WorkersUi(Load.Ready(list)), null, WorkersEvents(onShown = { shown = it })) }
        compose.waitForIdle()
        assertEquals("pc-a", shown)
    }

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun onThePhoneNothingIsShownUntilChosen() {
        var shown: String? = "none yet"
        compose.setContent { WorkersScreen(WorkersUi(Load.Ready(list)), null, WorkersEvents(onShown = { shown = it })) }
        compose.waitForIdle()
        assertNull(shown)
    }

    /** A's jobs arriving after B was opened are not kept under B. */
    @Test fun aLateAnswerForAnotherPcIsDropped() {
        val h = WorkersHolder(CrundiClient(FakeTransport()), CoroutineScope(Dispatchers.Unconfined))
        h.open = "pc-b"
        h.takeJobs("pc-a", listOf(WorkerJob(job = "j1", command = "rm -rf build", running = true)))
        assertNull(h.jobs)
        h.takeJobs("pc-b", listOf(WorkerJob(job = "j2")))
        assertEquals("j2", h.jobs?.single()?.job)
    }
}
