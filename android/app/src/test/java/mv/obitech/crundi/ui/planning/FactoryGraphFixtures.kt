package mv.obitech.crundi.ui.planning

import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryDecision
import mv.obitech.crundi.api.model.FactoryEdge
import mv.obitech.crundi.api.model.FactoryMember
import mv.obitech.crundi.api.model.FactoryNode
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.Position
import mv.obitech.crundi.api.model.RunActivity
import mv.obitech.crundi.api.model.RunBranchState
import mv.obitech.crundi.api.model.RunBranches
import mv.obitech.crundi.api.model.RunEmployee
import mv.obitech.crundi.api.model.RunHistoryItem
import mv.obitech.crundi.api.model.RunLoop
import mv.obitech.crundi.api.model.RunToken
import mv.obitech.crundi.api.model.TokenBranch
import mv.obitech.crundi.screens.FakeApi

/**
 * The canvas's factories for tests and pictures: the design's example
 * (factory-branched.json) with the build spec's 2.1 shape added, a
 * department's Finish that leads on (the Mobile lead's Finish goes to a
 * Mobile tester, then Mobile approved?; no, at most 2 rounds, sends the
 * department back; yes goes back to the Director), laid out by Tidy.
 */
internal object FactoryGraphFixtures {
    val example: Factory by lazy { CrundiJson.decodeFromJsonElement(Factory.serializer(), FakeApi.json("factory-branched")["factory"]!!.jsonObject) }

    /** The example with the Mobile lead's Finish leading on into the Director's Mobile branch. */
    val finishOnward: Factory by lazy {
        val f = example
        val lead = f.nodes.first { it.id == "lead" }
        val onward = f.copy(
            roster = f.roster + FactoryMember("mt", "Mobile tester", persona = "Tests the app.", model = "sonnet"),
            nodes = f.nodes + listOf(
                FactoryNode("mt", "employee", "Mobile tester", Position(lead.position.x + 320, lead.position.y), "mt"),
                FactoryNode("mok", "decision", "Mobile approved?", Position(lead.position.x + 320, lead.position.y + 170), decision = FactoryDecision("yesno", "Does the app pass?")),
            ),
            edges = f.edges.map { if (it.id == "eLeadFin") it.copy(target = "mt") else it } + listOf(
                FactoryEdge("eMt", "flow", "mt", "out", "mok"),
                FactoryEdge("eMokNo", "flow", "mok", "no", "lead", maxRounds = 2),
                FactoryEdge("eMokYes", "flow", "mok", "yes", "dir"),
            ),
        )
        FactoryEdit.layout(onward)
    }

    /** The same, with the Web agent a manager too (a second department, without branches: it warns). */
    val twoDepartments: Factory by lazy { FactoryEdit.layout(FactoryEdit.makeManager(finishOnward, "wa")) }

    /**
     * The Finish-onward factory mid-run: the Mobile lead's Backend is out on
     * its second round (the Sync agent at work), UI came back and is unread,
     * the Web agent waits on a permission, and the Mobile approved? loop has
     * used one of its two rounds.
     */
    val run: FactoryRun by lazy {
        val f = twoDepartments
        FactoryRun(
            "run_onward", "crundi", f.id, f.name, task = "Ship the product on mobile and web", status = "running", handoffs = 14,
            managerChatId = "dirchat",
            tokens = listOf(
                RunToken("t0", "dir", "Director", "idle", "manager", "Director"),
                RunToken("t3", "lead", "Mobile lead", "idle", "lead", "Mobile lead", branch = TokenBranch("dir", "mobile", 1)),
                RunToken("t21", "sync", "Sync agent", "work", "sync", "Sync agent", branch = TokenBranch("lead", "backend", 2)),
                RunToken("t5", "wa", "Web agent", "work", "wa", "Web agent", blocked = true, branch = TokenBranch("dir", "web", 1)),
            ),
            employees = mapOf(
                "manager" to RunEmployee("dirchat", null, name = "Director"),
                "lead" to RunEmployee("c2", null, name = "Mobile lead"),
                "sync" to RunEmployee("c4", "t21", name = "Sync agent", activity = RunActivity("working", "Running npm test")),
                "wa" to RunEmployee("c3", "t5", name = "Web agent", activity = RunActivity("waiting", "Running pnpm build")),
            ),
            branches = listOf(
                RunBranches("dir", "manager", "Director", "idle", 0, listOf(RunBranchState("mobile", "Mobile", true, 1), RunBranchState("web", "Web", true, 1))),
                RunBranches("lead", "lead", "Mobile lead", "idle", 1, listOf(RunBranchState("backend", "Backend", true, 2), RunBranchState("ui", "UI", false, 1))),
            ),
            loops = listOf(RunLoop("eMokNo", "mok", "lead", 2, 1)),
            history = listOf(
                RunHistoryItem(1, "start"),
                RunHistoryItem(2, "handoff", "dir", "manager", "Two tracks: mobile and web."),
                RunHistoryItem(3, "branch-out", "dir", "manager", branch = "mobile", name = "Mobile", round = 1),
                RunHistoryItem(4, "branch-out", "dir", branch = "web", name = "Web", round = 1),
                RunHistoryItem(5, "handoff", "lead", "lead", "Backend first, then the screens."),
                RunHistoryItem(6, "branch-out", "lead", "lead", branch = "backend", name = "Backend", round = 1),
                RunHistoryItem(7, "branch-out", "lead", branch = "ui", name = "UI", round = 1),
                RunHistoryItem(8, "handoff", "dParts", "lead", "API and data."),
                RunHistoryItem(9, "handoff", "api", "api", "API done."),
                RunHistoryItem(10, "handoff", "data", "data", "Data done."),
                RunHistoryItem(12, "join", "jParts"),
                RunHistoryItem(13, "branch-back", "lead", branch = "backend", name = "Backend", round = 1, after = "Parts done"),
                RunHistoryItem(14, "handoff", "lead", "lead", "Backend again: sync is still missing."),
                RunHistoryItem(15, "branch-out", "lead", branch = "backend", name = "Backend", round = 2),
                RunHistoryItem(16, "handoff", "uia", "uia", "Screens built."),
                RunHistoryItem(17, "handoff", "uir", "uir", "The screens are fine."),
                RunHistoryItem(18, "branch-back", "lead", branch = "ui", name = "UI", round = 1, from = "UI reviewer"),
            ),
            snapshot = f,
        )
    }

    /** When each working node's clock started: the Sync agent 4 min 12 s before the pictures' instant. */
    fun since(now: Long) = mapOf("sync" to now - 252_000L)
}
