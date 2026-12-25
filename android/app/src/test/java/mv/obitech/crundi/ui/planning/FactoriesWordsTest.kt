package mv.obitech.crundi.ui.planning

import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.model.FactorySummary
import mv.obitech.crundi.api.model.FactoryTrigger
import mv.obitech.crundi.api.model.RunCr
import mv.obitech.crundi.api.model.TriggerHistory
import mv.obitech.crundi.api.model.TriggerSchedule
import mv.obitech.crundi.screens.PlanningFakes
import org.junit.Assert.assertEquals
import org.junit.Test

/** The Factories list's words, the web's (crundi-factories.js listWords, ago, runRow's note and its " · "). */
class FactoriesWordsTest {
    private val now = 1_797_114_900_000L
    private fun iso(msAgo: Long) = java.time.Instant.ofEpochMilli(now - msAgo).toString()

    @Test fun agoIsTheWebsWordForWord() {
        assertEquals("just now", factoryAgo(iso(30_000), now))
        assertEquals("12 min ago", factoryAgo(iso(12 * 60_000L), now))
        assertEquals("5 h ago", factoryAgo(iso(5 * 3_600_000L), now))
        assertEquals("yesterday", factoryAgo(iso(30 * 3_600_000L), now))
        assertEquals("4 days ago", factoryAgo(iso(4 * 86_400_000L + 1000), now))
        assertEquals("", factoryAgo("", now))
    }

    @Test fun aSavedFactorysLineCountsItsDepartmentsPeopleAndStepsThenWhenItWasEdited() {
        val f = FactorySummary("f", "Android team", updatedAt = iso(3 * 86_400_000L), nodeCount = 10, employeeCount = 7, departments = listOf("Web shell"))
        assertEquals("1 department, 7 people, 10 steps · edited 3 days ago", listWords(f, now))
        // Start and End are not steps: the server's count of them wins (F195).
        assertEquals("1 department, 7 people, 8 steps · edited 3 days ago", listWords(f.copy(stepCount = 8), now))
        assertEquals("7 people, 8 steps", peopleWords(f.copy(departments = null, stepCount = 8)))
        assertEquals("1 person, 1 step", listWords(f.copy(departments = null, employeeCount = 1, nodeCount = 1, updatedAt = ""), now))
    }

    @Test fun aRunRowCarriesTheChangeRequestsTitleAndTheServersShortId() {
        val r = PlanningFakes.runs[1]
        assertEquals("Carousel export drops the last slide", FactoryRunRows.note(r))
        val bare = r.copy(cr = null, task = "Fix the bubble")
        assertEquals("Fix the bubble", FactoryRunRows.note(bare))
        assertEquals("", FactoryRunRows.note(r.copy(cr = RunCr(""), task = "")))
        // The short id is the server's, never one made here.
        assertEquals("r7", FactoryWords.short(r.copy(short = "r7")))
        assertEquals("", FactoryWords.short(r.copy(short = "", view = null)))
    }

    /** A saved factory's row says the run's own state, crashed and paused too (the Director's decision, 22 Dec). */
    @Test fun aSavedFactorysRowSaysTheRunsOwnState() {
        val r = PlanningFakes.runs[0].copy(short = "r1", status = "running", waitingOn = "")
        assertEquals("Running, r1", FactoryRunRows.savedWord(r).text)
        assertEquals("Crashed, r1", FactoryRunRows.savedWord(r.copy(status = "crashed")).text)
        assertEquals("Paused, r1", FactoryRunRows.savedWord(r.copy(status = "paused")).text)
        assertEquals("Crashed", FactoryRunRows.savedWord(r.copy(status = "crashed", short = "", view = null)).text)
    }

    /** A time to come names its day when that is not today; one that was says as before. */
    @Test fun aTriggersNextTimeNamesItsDay() {
        // A Wednesday, noon, on this machine's clock.
        val now = java.time.LocalDate.of(2026, 12, 23).atTime(12, 0).atZone(java.time.ZoneId.systemDefault())
        fun right(at: String, vararg days: Int) = TriggerRows.right(FactoryTrigger(kind = "schedule", enabled = true, schedule = TriggerSchedule(at, days.toList())), now.toInstant().toEpochMilli()).text
        assertEquals("Next 19:30", right("19:30"))
        assertEquals("Next Thu 07:30", right("07:30"))
        assertEquals("Next Fri 07:30", right("07:30", 5))
        assertEquals("in a week, the same day", "Next Wed 07:30", right("07:30", 3))
        val fired = { d: Long -> FactoryTrigger(kind = "kanban", enabled = true, history = listOf(TriggerHistory(at = JsonPrimitive(now.minusDays(d).withHour(8).toInstant().toEpochMilli())))) }
        assertEquals("Last 08:00", TriggerRows.right(fired(0), now.toInstant().toEpochMilli()).text)
        assertEquals("Last Yesterday", TriggerRows.right(fired(1), now.toInstant().toEpochMilli()).text)
        assertEquals("Last 21 Dec", TriggerRows.right(fired(2), now.toInstant().toEpochMilli()).text)
    }
}
