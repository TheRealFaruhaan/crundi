package mv.obitech.crundi.screens

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import mv.obitech.crundi.api.model.EmployeeUsage
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.RunCaps
import mv.obitech.crundi.api.model.RunHistoryItem
import mv.obitech.crundi.api.model.RunLoop
import java.time.Instant

/**
 * PlanningFakes.runBranched with the branch steps' own handoffs (8 to 11, 16) and its journal: each history line
 * dated by the event that made it (the server's GET /api/factory-runs/events), a permission decided on the way,
 * the usage per person, the run's loops and caps. Detail's times, lanes, rounds and cost rows are drawn from it.
 */
object RunJournalFakes {
    const val MIN = 60_000L

    val run: FactoryRun by lazy {
        val b = PlanningFakes.runBranched
        val extra = listOf(
            RunHistoryItem(8, "handoff", "api", "api", "The API is in."),
            RunHistoryItem(9, "handoff", "data", "data", "Data model and migrations."),
            RunHistoryItem(10, "handoff", "uia", "uia", "Screens drafted."),
            RunHistoryItem(11, "handoff", "data", "data", "Seed data for the screens."),
            RunHistoryItem(16, "handoff", "uia", "uia", "Screens done, with the empty states."),
        )
        b.copy(
            history = (b.history + extra).sortedBy { it.seq },
            usage = b.usage.copy(byEmployee = mapOf(
                "manager" to EmployeeUsage(0.62, 9), "lead" to EmployeeUsage(0.48, 7), "api" to EmployeeUsage(0.31, 4),
                "data" to EmployeeUsage(0.22, 3), "sync" to EmployeeUsage(0.12, 2), "uia" to EmployeeUsage(0.18, 3),
                "uir" to EmployeeUsage(0.07, 1), "wa" to EmployeeUsage(0.06, 1), "wr" to EmployeeUsage(0.04, 1),
            )),
            loops = listOf(RunLoop("e-uir-uia", "UI reviewer", "UI agent", maxRounds = 3, used = 1), RunLoop("e-wr-wa", "Web reviewer", "Web agent", maxRounds = 0, used = 2)),
            caps = RunCaps(maxMinutes = 480, usedMinutes = 40, maxHandoffs = 200, handoffs = 9),
        )
    }

    /** The run's start: every event is so many minutes after it. */
    val start: Long get() = run.createdAtMs

    private fun at(min: Double) = Instant.ofEpochMilli(start + (min * MIN).toLong()).toString()

    private fun ev(type: String, min: Double, more: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit = {}): JsonObject = buildJsonObject {
        put("type", type); put("at", at(min)); more()
    }

    /** The journal: handoffs at minutes 2, 4, 9, 14, 17, 21, 24, 30 and 33 (the lines riding on each take its time). */
    val events: List<JsonObject> by lazy {
        listOf(
            ev("start", 0.0) { put("task", "Ship the product on mobile and web") },
            ev("begin", 0.5),
            ev("handoff", 2.0) { put("by", "manager") },
            ev("handoff", 4.0) { put("by", "lead") },
            ev("perm-decided", 6.0) {
                put("by", "manager"); put("decision", "allowed"); put("employee", "API agent"); put("toolName", "Bash")
                putJsonObject("input") { put("command", "pnpm build") }
            },
            ev("handoff", 9.0) { put("by", "api") },
            ev("handoff", 14.0) { put("by", "data") },
            ev("handoff", 17.0) { put("by", "uia") },
            ev("handoff", 21.0) { put("by", "data") },
            ev("handoff", 24.0) { put("by", "lead") },
            ev("handoff", 30.0) { put("by", "uia") },
            ev("handoff", 33.0) { put("by", "uir") },
            ev("usage", 33.5) { put("chatId", JsonPrimitive("c4")) },
        )
    }
}
