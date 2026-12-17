package mv.obitech.crundi.ui.chats

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mv.obitech.crundi.api.model.ChatAgent
import mv.obitech.crundi.ui.ds.DsDotKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The header's Agents and Background commands (build spec 3, 3.7.2): what each list holds, in what order and words. */
class AgentsListTest {
    private fun agent(id: String, status: String = "running", ended: Long = 0, kind: String = ChatAgentsList.AGENT, type: String = "", description: String = "", step: String = "", tokens: Long = 0, started: Long = 0, dismissed: Boolean = false) =
        ChatAgent(
            id, kind = kind, description = description, subagentType = type, status = status, step = step, endedAt = ended, dismissed = dismissed,
            raw = buildJsonObject {
                if (tokens > 0) put("usage", buildJsonObject { put("total_tokens", tokens) })
                if (started > 0) put("startedAt", JsonPrimitive(started))
            },
        )

    @Test fun runningFirstThenTheLatestFinished() {
        val all = listOf(
            agent("a", status = "completed", ended = 100),
            agent("b"),
            agent("c", status = "failed", ended = 300),
            agent("d", status = "completed", ended = 200),
            agent("e"),
            agent("gone", dismissed = true),
            agent("t1", kind = ChatAgentsList.TASK),
        ).associateBy { it.toolUseId }
        assertEquals(listOf("b", "e", "c", "d", "a"), ChatAgentsList.shown(all, ChatAgentsList.AGENT).map { it.toolUseId })
        assertEquals(listOf("t1"), ChatAgentsList.shown(all, ChatAgentsList.TASK).map { it.toolUseId })
    }

    @Test fun theRowsWords() {
        val a = agent("a", type = "Explore", step = "Reading README.md", tokens = 18_200)
        assertEquals("Explore agent", ChatAgentsList.label(a))
        assertEquals("Explore · Reading README.md · 18.2k tokens", ChatAgentsList.sub(a))
        val done = agent("b", status = "completed", ended = 5, description = "Find the tests", tokens = 850)
        assertEquals("Find the tests", ChatAgentsList.label(done))
        assertEquals("Finished · 850 tokens", ChatAgentsList.sub(done))
        assertEquals("Failed", ChatAgentsList.sub(agent("c", status = "failed")))
        assertEquals("Background task", ChatAgentsList.label(agent("t", kind = ChatAgentsList.TASK)))
    }

    @Test fun theTimeRunsWhileItRunsAndStopsWhenItEnds() {
        assertEquals("0:42", ChatAgentsList.time(agent("a", started = 1_000), 43_000))
        assertEquals("1:02:09", ChatAgentsList.time(agent("b", started = 1_000), 1_000 + 3_729_000))
        // Finished: from its start to its end, whatever the clock says now.
        assertEquals("0:10", ChatAgentsList.time(agent("c", status = "completed", started = 1_000, ended = 11_000), 99_000_000))
        assertNull(ChatAgentsList.time(agent("d"), 5_000))
    }

    @Test fun theButtonsTitleAndTheListsDescription() {
        val list = listOf(agent("a"), agent("b"), agent("c", status = "completed"), agent("d", status = "failed"))
        assertEquals("4 agents, 2 running", ChatAgentsList.title(list, ChatAgentsList.AGENT))
        assertEquals("2 running, 2 finished", ChatAgentsList.description(list))
        assertEquals("1 background command, all finished", ChatAgentsList.title(listOf(agent("t", status = "completed", kind = ChatAgentsList.TASK)), ChatAgentsList.TASK))
        assertEquals("Agents", ChatAgentsList.listTitle(ChatAgentsList.AGENT))
        assertEquals("Commands", ChatAgentsList.listTitle(ChatAgentsList.TASK))
    }

    @Test fun theDots() {
        assertEquals(DsDotKind.Ok, ChatAgentsList.dot(agent("a")))
        assertEquals(DsDotKind.Bad, ChatAgentsList.dot(agent("b", status = "failed")))
        assertEquals(DsDotKind.Idle, ChatAgentsList.dot(agent("c", status = "completed")))
    }

    /** O3e: the phone's one mark on "…": live green while any runs, grey when all have finished, none when nothing is on show. */
    @Test fun thePhonesMark() {
        assertNull(ChatAgentsList.mark(emptyMap()))
        assertNull(ChatAgentsList.mark(mapOf("x" to agent("x", dismissed = true))))
        assertEquals(DsDotKind.Ok, ChatAgentsList.mark(mapOf("a" to agent("a"), "b" to agent("b", status = "completed"))))
        assertEquals(DsDotKind.Idle, ChatAgentsList.mark(mapOf("b" to agent("b", status = "completed"))))
    }
}
