package mv.obitech.crundi.ui.planning

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.RunAsk
import mv.obitech.crundi.api.model.RunToken
import mv.obitech.crundi.screens.PlanningFakes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Factory pane's live view: what it says and does, as the web's Viewer in panel mode. */
class FactoryLiveTest {
    private val live = PlanningFakes.runLive

    @Test fun workingNowSaysWhatEachIsDoing() {
        val w = LiveRun.working(live)
        assertEquals(listOf("Android dev: chats", "Android dev: planning", "Android dev: operations", "Android dev: workspace"), w.map { it.name })
        assertEquals("Editing Composer.kt", w[0].what)
        assertEquals("working", w[0].state)
        assertEquals("c3", w[0].chatId)
        assertTrue(w[2].blocked)
        // A job the Director handed out says so, as the web's strip.
        assertEquals("Job: Move Downloads.kt onto the API client and drop we…", w[3].what)
        // Nobody is at work while it is crashed or paused.
        assertTrue(LiveRun.working(PlanningFakes.runCrashed).isEmpty())
        // An older server sends no activity: Starting, or Deciding at a decision.
        val old = live.copy(employees = live.employees.mapValues { it.value.copy(activity = null) }, tokens = live.tokens.take(1) + RunToken("t9", "n_review", "UI review", "answer", "e_test", "Tester"))
        assertEquals(listOf("Starting", "Deciding"), LiveRun.working(old).map { it.what })
    }

    @Test fun activeStepsShowWhoAndWhatAndTheJobIsDrawnOnItsPerson() {
        val v = RunView(live, live = true)
        val snap = live.snapshot!!
        val chats = snap.nodes.first { it.id == "n_chats" }
        assertEquals(Doing("Android dev: chats", "Editing Composer.kt", "working", "c3"), v.doing(chats))
        val work = snap.nodes.first { it.id == "n_work" }
        assertEquals("Job: Reading Downloads.kt", v.doing(work)?.text)
        assertEquals(NodeState.Active, v.state(work))
        assertEquals(listOf("n_chats", "n_ops", "n_plan", "n_work"), v.activeIds())
        // Not live (the Factories tab's run page): no activity, as before.
        assertNull(RunView(live).doing(chats))
        assertTrue(RunView(live).activeIds().isEmpty())
        assertEquals(NodeState.Visited, RunView(live).state(work))
    }

    @Test fun usedConnectionsFollowTheServersCount() {
        val r = PlanningFakes.runLive
        val edges = r.snapshot!!.edges
        val taken = edges.first()
        // The server's count decides, whatever its ends say (F245).
        val counted = RunView(r.copy(edgeCounts = mapOf(taken.id to 2)))
        assertEquals(listOf(taken.id), edges.filter { counted.used(it) && it.sourceHandle != "finish" }.map { it.id })
        assertTrue(edges.none { RunView(r.copy(edgeCounts = emptyMap())).used(it) && it.sourceHandle != "finish" })
        // An older server sends none: both ends reached, as before.
        val old = RunView(r.copy(edgeCounts = null))
        assertEquals(edges.filter { old.visited(it.source) && old.visited(it.target) }, edges.filter { old.used(it) })
        assertTrue(edges.none { RunView(null).used(it) })
    }

    @Test fun needsYouSaysOneThingWithItsButton() {
        assertEquals(LiveRun.Needs(LiveRun.Tone.You, "The Director is talking to you in its chat", LiveRun.Act.OpenManager, "Open its chat"), LiveRun.needs(live))
        val crashed = LiveRun.needs(PlanningFakes.runCrashed)!!
        assertEquals(LiveRun.Act.Recover, crashed.act)
        assertEquals("It stopped: the server restarted mid-turn. Recover picks it up where it was.", crashed.text)
        assertEquals(LiveRun.Act.OpenResult, LiveRun.needs(live.copy(status = "finishing"))?.act)
        val cap = live.copy(capHit = JsonObject(mapOf("which" to JsonPrimitive("maxMinutes"), "limit" to JsonPrimitive(240))))
        assertEquals("It reached its limit (240 minutes)", LiveRun.needs(cap)?.text)
        assertEquals(LiveRun.Act.CarryOn, LiveRun.needs(cap)?.act)
        val ask = live.copy(asks = listOf(RunAsk("t", "n_review", "Fit, or **keep 100%**?")))
        assertEquals("A question for you: Fit, or keep 100%?", LiveRun.needs(ask)?.text)
        assertEquals(LiveRun.Act.Answer, LiveRun.needs(ask)?.act)
        val usage = live.copy(waitingOn = "usage", paused = JsonObject(mapOf("by" to JsonPrimitive("usage"))))
        assertEquals(LiveRun.Act.Resume, LiveRun.needs(usage)?.act)
        assertEquals("Paused by the Director: waiting for CI", LiveRun.needs(live.copy(waitingOn = "paused", paused = JsonObject(mapOf("by" to JsonPrimitive("manager"), "reason" to JsonPrimitive("waiting for CI")))))?.text)
        assertNull(LiveRun.needs(live.copy(waitingOn = "")))
    }

    @Test fun aPauseThatCarriesOnAfterTheResetSaysSo() {
        fun p(vararg kv: Pair<String, Any>) = JsonObject(kv.associate { (k, v) -> k to (if (v is Boolean) JsonPrimitive(v) else JsonPrimitive(v.toString())) })
        assertEquals("Paused", LiveRun.pausedText(p("by" to "person")))
        assertEquals("Paused; it carries on by itself when the usage window resets", LiveRun.pausedText(p("by" to "person", "resumeOnReset" to true, "mode" to "now")))
        assertEquals("Paused by the Director", LiveRun.pausedText(p("by" to "manager")))
        assertEquals("Paused by the Director: headroom; it carries on by itself when the usage window resets", LiveRun.pausedText(p("by" to "manager", "reason" to "headroom", "resumeOnReset" to true)))
        assertEquals("Paused: usage reached the limit set for this run; it carries on by itself after the window resets", LiveRun.pausedText(p("by" to "usage")))
        assertEquals(LiveRun.pausedText(p("by" to "person", "resumeOnReset" to true)), LiveRun.needs(live.copy(waitingOn = "paused", paused = p("by" to "person", "resumeOnReset" to true)))?.text)
    }

    @Test fun pauseChoicesOnlyWhenTheServerHasThem() {
        assertTrue(PauseOptions.supported(setOf("handshake", "factory-pause-options")))
        assertFalse(PauseOptions.supported(setOf("handshake", "webhooks")))
        assertFalse(PauseOptions.supported(emptySet()))
    }

    @Test fun runLimitsOnlyWhenTheServerHasThem() {
        assertTrue(RunLimits.supported(setOf("handshake", "factory-run-limits")))
        assertFalse(RunLimits.supported(setOf("handshake", "factory-pause-options")))
        // An older server sends neither loops nor caps: the card has nothing to show.
        val old = CrundiJson.decodeFromString(FactoryRun.serializer(), """{"id":"r1","status":"running"}""")
        assertTrue(old.loops.isEmpty())
        assertNull(old.caps)
        val r = CrundiJson.decodeFromString(FactoryRun.serializer(), """{"id":"r1","status":"waiting","loops":[{"edgeId":"e4","from":"Planner","to":"Director","maxRounds":3,"used":3,"reopened":1},{"edgeId":"e22","from":"Approved?","to":"Which workers?","maxRounds":3,"used":0}],"caps":{"maxMinutes":240,"usedMinutes":61,"maxHandoffs":200,"handoffs":12}}""")
        assertTrue(r.loops[0].usedUp)
        assertFalse(r.loops[1].usedUp)
        assertEquals("61 of 240 min · 12 of 200 handoffs · 2 loops, 1 used up", RunLimits.summary(r))
        // Only what changed is sent.
        val (e, m, h) = RunLimits.changes(r, mapOf("e4" to 6, "e22" to 3), 240, 300)
        assertEquals(mapOf("e4" to 6), e)
        assertNull(m)
        assertEquals(300, h)
    }

    @Test fun needsCardsOnlyWhenTheServerHasIt() {
        assertTrue(NeedsCards.supported(setOf("handshake", "trigger-needs-cards")))
        assertFalse(NeedsCards.supported(setOf("handshake", "webhooks")))
        val t = CrundiJson.decodeFromString(mv.obitech.crundi.api.model.FactoryTrigger.serializer(), """{"id":"trg_1","kind":"kanban","kanban":{"status":"done"},"needsCards":"todo"}""")
        assertEquals("todo", t.needsCards)
        assertEquals("When a card enters Done, if To do has a card", triggerWhen(t))
        // An older server: no field, and saving sends none back (it is left as it is).
        val old = CrundiJson.decodeFromString(mv.obitech.crundi.api.model.FactoryTrigger.serializer(), """{"id":"trg_2","kind":"kanban","kanban":{"status":"done"}}""")
        assertNull(old.needsCards)
        assertEquals("When a card enters Done", triggerWhen(old))
        assertFalse(CrundiJson.encodeToString(mv.obitech.crundi.api.model.FactoryTrigger.serializer(), old).contains("needsCards"))
    }

    @Test fun tappingSomeoneOpensTheirTranscript() {
        assertEquals(OpenChat("c3", "Android dev: chats"), LiveRun.chatAt(live, "n_chats"))
        // A finished step whose person still has a live session: theirs too.
        assertEquals(OpenChat("c2", "API engineer"), LiveRun.chatAt(live, "n_api"))
        // A step with nobody behind it: its history instead.
        assertNull(LiveRun.chatAt(live, "n_join"))
    }

    @Test fun barAndProgress() {
        val now = PlanningFakes.now.toEpochMilli()
        assertEquals("2 handoffs · 5:00:00 · 412 turns · $18.42 · 2 open findings", LiveRun.progress(live, now))
        assertEquals(listOf("pause", "stop"), LiveRun.controls(live))
        assertEquals(listOf("resume", "stop"), LiveRun.controls(live.copy(paused = JsonObject(emptyMap()))))
        assertEquals(listOf("stop"), LiveRun.controls(PlanningFakes.runCrashed))
        // What is left of a wait is said in words, as the web's.
        assertEquals("12 min", LiveRun.left(12 * 60_000L))
        assertEquals("1 h 5 min", LiveRun.left(65 * 60_000L))
        assertEquals("under a minute", LiveRun.left(40_000L))
    }

    @Test fun summaryFieldsParseAndOldServersStillDo() {
        val r = CrundiJson.decodeFromString(FactoryRun.serializer(), """
            {"id":"r","status":"running","tokens":[{"id":"t","nodeId":"","status":"work","employeeId":"e","job":"Fix it"}],
             "employees":{"e":{"chatId":"c","held":true,"activity":{"state":"working","text":"Reading a.kt","at":"2026-10-24T00:00:00Z"}}},
             "waitingForSeat":[{"tokenId":"t2","employeeId":"e2","employee":"Tester"}]}
        """)
        assertEquals("Fix it", r.tokens[0].job)
        assertEquals("Reading a.kt", r.employees["e"]?.activity?.text)
        assertTrue(r.employees["e"]!!.held)
        assertEquals("Tester", r.waitingForSeat[0].employee)
        assertEquals("Held by the Director", LiveRun.working(r)[0].what)
        val old = CrundiJson.decodeFromString(FactoryRun.serializer(), """{"id":"r","status":"running","employees":{"e":{"chatId":"c"}}}""")
        assertNull(old.employees["e"]?.activity)
        assertTrue(old.waitingForSeat.isEmpty())
    }

    // ─── The workbench Factory panel (7a 3.6, O5): the Waiting card, the person's permission, the phone's sheet ───

    private val benchRun = live.copy(
        id = "run_r7", short = "r7", factoryName = "Crundi redesign", status = "running", waitingOn = "",
        view = mv.obitech.crundi.api.model.RunView(
            line = "2 waiting on you", lineTone = "warn",
            figures = mv.obitech.crundi.api.model.RunFigures(elapsedMs = 6_730_000, maxMinutes = 480, handoffs = 34, maxHandoffs = 200, costUsd = 18.4, since = 1_000L),
            waiting = listOf(
                mv.obitech.crundi.api.model.WaitItem(kind = "permission", id = "p7", mono = "pnpm build", sub = "Panel dev, Web shell"),
                mv.obitech.crundi.api.model.WaitItem(kind = "ask", tokenId = "t9", title = "Which goes first in phase 2?", sub = "Ask me, Owner branch"),
            ),
            tree = listOf(mv.obitech.crundi.api.model.ViewRow("dir", kind = "director", name = "Director", sub = "Reading Design system's Finish")),
        ),
    )

    @Test fun benchSheetRowsAreO5sInOrder() {
        val rows = BenchWords.sheetRows(benchRun, BenchView.Tree)
        assertEquals(listOf("Tree", "Canvas", "Run detail", "Pause", "Stop"), rows.map { it.title })
        assertEquals(listOf(true, false), rows.take(2).map { it.checked })
        assertTrue("Stop is last and red", rows.last().danger)
        assertEquals(listOf("list", "network"), rows.take(2).map { it.icon })
        // Paused: Resume; a limit hit: Let it carry on; a server without the view: no Tree or Canvas.
        val paused = benchRun.copy(status = "paused", paused = JsonObject(mapOf("by" to JsonPrimitive("person"))))
        assertEquals("Resume", BenchWords.sheetRows(paused, BenchView.Canvas)[3].title)
        assertEquals(true, BenchWords.sheetRows(paused, BenchView.Canvas)[1].checked)
        assertEquals("Let it carry on", BenchWords.pauseAct(benchRun.copy(capHit = JsonObject(emptyMap())))?.first)
        assertEquals(listOf("Run detail", "Pause", "Stop"), BenchWords.sheetRows(benchRun, BenchView.Tree, tree = false).map { it.title })
        // The info row: the figures in one line.
        assertEquals("Time 1:52:10 of 8:00:00 · Handoffs 34 of 200 · $18.40", FactoryWords.infoLine(benchRun.view!!.figures.copy(since = null), 0))
    }

    @Test fun benchHeaderSaysTheRunAndItsClock() {
        assertEquals("Crundi redesign, r7", BenchWords.runName(benchRun))
        val atWork = benchRun.copy(view = benchRun.view!!.copy(waiting = emptyList(), working = true))
        val s = BenchWords.state(atWork)
        assertTrue(s.live)
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Ok, s.dot)
        assertEquals("Running", s.say)
        assertEquals(1_000L, s.since)
        // Its clock runs but nobody works, or an older server does not say: the same dot, still (F210).
        assertEquals(s.copy(live = false), BenchWords.state(atWork.copy(view = atWork.view!!.copy(working = false))))
        assertEquals(s.copy(live = false), BenchWords.state(atWork.copy(view = atWork.view!!.copy(working = null))))
        // While it waits for the person it says so in the warning tone and holds still, its clock still running, whoever works meanwhile (F240).
        val asks = BenchWords.state(benchRun.copy(view = benchRun.view!!.copy(working = true)))
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Warn, asks.dot)
        assertEquals("Waiting on you", asks.say)
        assertEquals(1_000L, asks.since)
        assertFalse(asks.live)
        assertEquals("Waiting on you" to mv.obitech.crundi.ui.ds.DsDotKind.Warn, RunWords.state(benchRun))
        // Over: no colour, no clock, and nothing to stop.
        val over = benchRun.copy(status = "stopped", view = benchRun.view!!.copy(figures = benchRun.view!!.figures.copy(since = null)))
        assertEquals("Stopped" to mv.obitech.crundi.ui.ds.DsDotKind.Parked, BenchWords.state(over).let { it.say to it.dot })
        assertTrue(BenchWords.sheetRows(over, BenchView.Tree).none { it.act in setOf("stop", "resume", "pause", "recover") })
        // Paused: hollow and still; waiting on you without a clock: amber.
        val paused = benchRun.copy(status = "paused", paused = JsonObject(emptyMap()), view = benchRun.view!!.copy(figures = benchRun.view!!.figures.copy(since = null)))
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Parked, BenchWords.state(paused).dot)
        assertEquals(0L, BenchWords.state(paused).since)
        assertFalse(BenchWords.state(paused).live)
        val stuck = benchRun.copy(view = benchRun.view!!.copy(figures = benchRun.view!!.figures.copy(since = null)))
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Warn, BenchWords.state(stuck).dot)
        // The dock reads the Director's row.
        assertEquals("Reading Design system's Finish", BenchWords.dockLine(benchRun))
    }

    @Test fun aListsDotPulsesOnlyWhileSomebodyWorks() {
        val v = mv.obitech.crundi.api.model.RunView(line = "Waiting at CI, 12 min left")
        val run = live.copy(status = "running", waitingOn = "", view = v)
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Ok to true, FactoryRunRows.dot(run.copy(view = v.copy(working = true))))
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Ok to false, FactoryRunRows.dot(run.copy(view = v.copy(working = false))))
        // An older server does not say, or sends no view at all: still.
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Ok to false, FactoryRunRows.dot(run))
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Ok to false, FactoryRunRows.dot(run.copy(view = null)))
        assertFalse(FactoryRunRows.dot(run.copy(status = "waiting", view = v.copy(working = true))).second)
    }

    @Test fun aCrashedRunOffersOnlyRecoverAlsoWhenItWasPaused() {
        val paused = JsonObject(mapOf("by" to JsonPrimitive("person")))
        val r = PlanningFakes.runCrashed.copy(waitingOn = "paused", paused = paused, capHit = JsonObject(emptyMap()))
        assertEquals("Recover" to "rotate-ccw", BenchWords.pauseAct(r))
        val rows = BenchWords.sheetRows(r, BenchView.Tree)
        assertTrue(rows.any { it.title == "Recover" && it.act == "recover" })
        assertTrue(rows.none { it.title in setOf("Resume", "Pause", "Let it carry on") })
        assertEquals(listOf("stop"), LiveRun.controls(r))
        assertEquals(LiveRun.Act.Recover, LiveRun.needs(r)?.act)
        assertEquals("Crashed", BenchWords.state(r).say)
        assertFalse(r.takesAnswers)
    }

    @Test fun aRunThatIsOverHasNothingOutAndTakesNoAnswer() {
        val events = mv.obitech.crundi.screens.RunJournalFakes.events
        val wait = mv.obitech.crundi.api.model.RunToken("w1", "n", status = "wait", wait = mv.obitech.crundi.api.model.RunWait("time"))
        val going = mv.obitech.crundi.screens.RunJournalFakes.run.copy(tokens = listOf(wait), asks = listOf(RunAsk("t", "n", "Blue?")))
        assertEquals(1, going.openWaits.size)
        assertEquals(1, going.openAsks.size)
        val r = going.copy(status = "stopped")
        assertTrue(r.openWaits.isEmpty())
        assertTrue(r.openAsks.isEmpty())
        assertNull(BenchWords.pauseAct(r))
        val lead = RunWords.roundsOf(r, events).first.filter { it.home == "lead" }
        assertTrue(lead.none { it.out })
        assertTrue(lead.last().stopped)
        assertTrue(RunWords.deptLine(r, "lead", lead).contains(", nothing is out now"))
        // The web's words (F239): when the last one came back, if one did.
        assertTrue(RunWords.deptLine(r, "lead", lead).contains(", last back "))
    }

    @Test fun nothingWaitsForThePersonOnARunThatCannotTakeIt() {
        val crash = mv.obitech.crundi.api.model.WaitItem(kind = "crash", id = "crash", sub = "the server restarted")
        val r = benchRun.copy(view = benchRun.view!!.copy(waiting = benchRun.view!!.waiting + crash), paused = JsonObject(emptyMap()), capHit = JsonObject(emptyMap()))
        assertEquals(3, r.openWaiting.size)
        // A crashed run has its crash alone; what the server still lists besides it is not offered (F207, F232).
        assertEquals(listOf("crash"), r.copy(status = "crashed").openWaiting.map { it.kind })
        assertFalse(r.copy(status = "crashed").canResume)
        for (s in listOf("stopped", "finished", "merged", "discarded")) {
            val over = r.copy(status = s)
            assertTrue(s, over.openWaiting.isEmpty())
            assertFalse(s, over.canResume)
            assertNull(s, LiveRun.needs(over))
            assertNull(s, BenchWords.pauseAct(over))
            assertEquals(s, emptyList<String>(), LiveRun.controls(over))
        }
        // Its result is being decided: nothing to resume, but it can be stopped.
        assertNull(BenchWords.pauseAct(r.copy(status = "finishing")))
        assertEquals(listOf("stop"), LiveRun.controls(r.copy(status = "finishing")))
        assertEquals("Crashed: the server restarted", FactoryWords.waitLine(listOf(crash)).toString())
    }

    @Test fun aStepOfAnEndedRunSaysWhenTheWorkWasThere() {
        val r = PlanningFakes.runBranched
        assertEquals(listOf("here when it stopped", "here when it stopped", "here when it crashed", "here when it ended", "here when it ended"),
            listOf("stopped", "failed", "crashed", "finished", "discarded").map { RunWords.hereWhen(r.copy(status = it)) })
    }

    @Test fun aRunCarriesHowOftenEachConnectionWasTaken() {
        val read = { s: String -> mv.obitech.crundi.api.CrundiJson.decodeFromString(mv.obitech.crundi.api.model.FactoryRun.serializer(), s).edgeCounts }
        assertEquals(mapOf("e1" to 2, "e2" to 0), read("""{"id":"r","edgeCounts":{"e1":2,"e2":0}}"""))
        // An older server sends none.
        assertNull(read("""{"id":"r"}"""))
        assertNull(read("""{"id":"r","edgeCounts":null}"""))
    }

    @Test fun theDiffOpensOnlyWhileItsWorktreeIsThere() {
        val r = PlanningFakes.runBranched.copy(branch = "factory/x", outcome = null)
        fun how(h: String) = r.copy(status = "finished", outcome = mv.obitech.crundi.api.model.RunOutcome("", h, ""))
        // The server's word first.
        assertFalse(RunWords.canDiff(r.copy(canDiff = false)))
        assertTrue(RunWords.canDiff(how("undone").copy(canDiff = true)))
        // An older server: not once it was decided (F230).
        assertTrue(RunWords.canDiff(r))
        for (h in listOf("merged", "auto", "discarded", "kept", "undone")) assertFalse(h, RunWords.canDiff(how(h)))
        assertFalse(RunWords.canDiff(r.copy(branch = "", canDiff = true)))
    }

    @Test fun theDirectorsOwnRequestIsOnTheNeedsLine() {
        val own = mv.obitech.crundi.api.model.WaitItem(kind = "permission", id = "own:1", mono = "git push", own = true)
        val r = live.copy(waitingOn = "", managerChatId = "dchat", view = mv.obitech.crundi.api.model.RunView(waiting = listOf(own)))
        assertEquals(LiveRun.Act.OpenManager, LiveRun.needs(r)?.act)
        assertEquals("Waiting for you: allow git push", LiveRun.needs(r)?.text)
    }

    @Test fun aWaitingRowOpensTheDirectorsChatAtItsCard() {
        val w = benchRun.view!!.waiting
        // A permission by its id, an Ask me by its token (the band's focus); the one-line kinds have no card.
        assertEquals("p7", BenchWords.card(w[0]))
        assertEquals("t9", BenchWords.card(w[1]))
        assertNull(BenchWords.card(mv.obitech.crundi.api.model.WaitItem(kind = "secret", title = "Unlock")))
        // An older server sends no short id: the name alone, never one made here.
        assertEquals("Crundi redesign", BenchWords.runName(benchRun.copy(short = "", view = benchRun.view!!.copy(short = ""))))
    }

    @Test fun benchWaitingWordsAndEarlierRuns() {
        val w = benchRun.view!!.waiting
        assertEquals("Waiting for you: allow pnpm build and 1 more", BenchWords.waitLine(w)!!.text)
        assertEquals("Allow pnpm build", FactoryWords.rowTitle(w[0]).text)
        assertEquals("shield", FactoryWords.rowIcon(w[0].kind))
        assertEquals("Ask me, Owner branch. Answer in the Director’s chat", FactoryWords.rowSub(w[1]))
        // Earlier runs' dots are never green.
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Bad, FactoryRunRows.dot(benchRun.copy(status = "crashed")).first)
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Idle, FactoryRunRows.dot(benchRun.copy(status = "finished", view = null)).first)
    }

    @Test fun personsPermissionGoesToTheRunOnlyWhenTheServerTakesIt() = kotlinx.coroutines.runBlocking {
        val t = mv.obitech.crundi.api.FakeTransport()
        t.on("POST /api/factory-runs", """{"ok":true}""")
        val api = mv.obitech.crundi.api.CrundiClient(t).factories
        var opened = ""
        val p7 = benchRun.view!!.waiting[0]
        // Without 'factory-person-permission': the web's words, and nothing sent.
        val old = WaitAnswers(api, emptySet()) { opened = it }
        val e = runCatching { old.answer(benchRun, p7, WaitAnswer.Permission(true, "run")) }.exceptionOrNull()
        assertEquals(mv.obitech.crundi.api.FactoriesApi.NOT_HERE, e?.message)
        assertTrue(t.requests.isEmpty())
        // With it: { action: permission, id, runId, allow, scope }.
        val now = WaitAnswers(api, setOf(mv.obitech.crundi.api.FactoriesApi.Caps.PERSON_PERMISSION)) { opened = it }
        now.answer(benchRun, p7, WaitAnswer.Permission(true, "run"))
        val body = t.requests.last().json as JsonObject
        assertEquals("permission", (body["action"] as JsonPrimitive).content)
        assertEquals("p7", (body["id"] as JsonPrimitive).content)
        assertEquals("run_r7", (body["runId"] as JsonPrimitive).content)
        assertEquals("true", (body["allow"] as JsonPrimitive).content)
        assertEquals("run", (body["scope"] as JsonPrimitive).content)
        // Unlock and Open the result open the Director's chat.
        now.answer(benchRun, mv.obitech.crundi.api.model.WaitItem(kind = "secret", title = "Unlock"), WaitAnswer.Line("unlock"))
        assertEquals(benchRun.managerChatId, opened)
    }

    // ─── The run screen (7a 3.4, 3.5: FactoryRun.kt) ───

    @Test fun runScreenStateWords() {
        val r = PlanningFakes.run
        assertEquals("Running", RunWords.state(r).first)
        assertEquals("Paused", RunWords.state(r.copy(status = "paused")).first)
        assertEquals("Crashed", RunWords.state(r.copy(status = "crashed")).first)
        assertEquals("Finished: your decision", RunWords.state(r.copy(status = "finished", outcome = null)).first)
        assertEquals("Finished", RunWords.state(PlanningFakes.runFinished.copy(outcome = PlanningFakes.runFinished.outcome!!.copy(how = "merged"))).first)
    }

    @Test fun runScreenPausedWordsAreTheWebs() {
        fun p(vararg kv: Pair<String, Any>) = JsonObject(kv.associate { (k, v) -> k to (if (v is Boolean) JsonPrimitive(v) else JsonPrimitive(v.toString())) })
        assertEquals("", RunWords.pausedText(null))
        assertEquals("Paused", RunWords.pausedText(p("by" to "person")))
        assertEquals("Paused by the Director: waiting on CI", RunWords.pausedText(p("by" to "manager", "reason" to "waiting on CI")))
        assertTrue(RunWords.pausedText(p("by" to "usage")).startsWith("Paused: usage reached the limit"))
        assertTrue(RunWords.pausedText(p("by" to "person", "resumeOnReset" to true)).endsWith("when the usage window resets"))
    }

    @Test fun runScreenHandoffsFilter() {
        val r = mv.obitech.crundi.screens.RunJournalFakes.run
        val events = mv.obitech.crundi.screens.RunJournalFakes.events
        val start = mv.obitech.crundi.screens.RunJournalFakes.start
        val min = mv.obitech.crundi.screens.RunJournalFakes.MIN
        val rows = RunWords.rows(r, events)
        // Oldest first: Started, then the Director getting the task (a journal line the history keeps no line of).
        assertEquals(listOf("Started", "The Director got the task"), rows.take(2).map { it.main })
        // Each line has its event's time; a branch going out rides on its manager's handoff.
        assertEquals(start + 24 * min, rows.first { it.key == "h14" }.at)
        assertEquals(start + 24 * min, rows.first { it.key == "h15" }.at)
        assertEquals(start + 21 * min, rows.first { it.key == "h13" }.at)
        // Who to whom, and the kind in its tone.
        val back = rows.first { it.key == "h13" }
        assertEquals(listOf("Backend", "Mobile lead"), back.who)
        assertEquals("back" to "accent", back.kind to back.tone)
        val out = rows.first { it.key == "h15" }
        assertEquals(listOf("Mobile lead", "Backend"), out.who)
        assertEquals("sent, round 2", out.kind)
        assertEquals("handoff", rows.first { it.key == "h2" }.kind)
        // The permission decided on the way, where it happened.
        val perm = rows.first { it.kind == "permission" }
        assertEquals(listOf("API agent", "the Director"), perm.who)
        assertEquals("Bash allowed", perm.what)
        assertEquals("pnpm build", perm.sub)
        assertTrue(rows.indexOf(perm) > rows.indexOfFirst { it.key == "h7" } && rows.indexOf(perm) < rows.indexOfFirst { it.key == "h8" })
        // The filters: Sent is the handoffs, Back the returns, Needs you the escalations.
        assertTrue(rows.filter { RunWords.matches(it, RunWords.Filter.Sent) }.all { it.k == "handoff" })
        assertTrue(rows.filter { RunWords.matches(it, RunWords.Filter.Back) }.map { it.key }.containsAll(listOf("h13", "h18")))
        assertTrue(rows.none { it.type == "branch-back" && RunWords.matches(it, RunWords.Filter.Sent) })
        assertEquals("send" to "", RunWords.iconOf("handoff") to RunWords.toneOf("handoff"))
        assertEquals("flag" to "ok", RunWords.iconOf("finish") to RunWords.toneOf("finish"))
        // A row replays the canvas up to its line.
        assertEquals(r.history.indexOfFirst { it.seq == 14 } + 1, rows.first { it.key == "h14" }.replay)
        // Without a journal: the same rows, no times.
        val bare = RunWords.rows(r)
        assertEquals(r.history.size, bare.size)
        assertTrue(bare.all { it.at == null })
    }

    @Test fun runJournalDatesEachHistoryLine() {
        val h = listOf(
            mv.obitech.crundi.api.model.RunHistoryItem(1, "start"),
            mv.obitech.crundi.api.model.RunHistoryItem(2, "no-progress", "a", "a"),
            mv.obitech.crundi.api.model.RunHistoryItem(3, "handoff", "a", "a"),
            mv.obitech.crundi.api.model.RunHistoryItem(4, "limit"),
            mv.obitech.crundi.api.model.RunHistoryItem(5, "ask-reply", "q"),
        )
        fun e(t: String) = JsonObject(mapOf("type" to JsonPrimitive(t), "at" to JsonPrimitive("2026-12-21T10:00:00Z")))
        val of = RunJournal.eventOf(h, listOf(e("start"), e("begin"), e("handoff"), e("usage"), e("ask-reply")))
        // no-progress is logged just before the handoff it rides on; a limit rides on the handoff before it.
        assertEquals(mapOf(1 to 0, 2 to 2, 3 to 2, 4 to 2, 5 to 4), of)
        assertTrue(RunJournal.eventOf(h, emptyList()).isEmpty())
    }

    @Test fun aLongRunsLastLinesAreDatedRight() {
        // Only the last lines are sent: the journal's first handoffs are not theirs.
        fun e(t: String, m: Int) = JsonObject(mapOf("type" to JsonPrimitive(t), "at" to JsonPrimitive("2026-12-21T10:0$m:00Z")))
        val events = listOf(e("start", 0), e("handoff", 1), e("handoff", 2), e("handoff", 3), e("usage", 4), e("handoff", 5))
        val h = listOf(
            mv.obitech.crundi.api.model.RunHistoryItem(40, "handoff", "a", "a"),
            mv.obitech.crundi.api.model.RunHistoryItem(41, "branch-out", "a", branch = "x"),
            mv.obitech.crundi.api.model.RunHistoryItem(42, "handoff", "b", "b"),
        )
        // From the end back, a branch going out still riding on the handoff before it.
        assertEquals(mapOf(40 to 3, 41 to 3, 42 to 5), RunJournal.eventOf(h, events))
        // The server's own times win, and need no journal.
        val own = listOf(h[0].copy(at = "2026-12-21T10:02:00Z"), h[1].copy(at = "2026-12-21T10:02:00Z"), h[2].copy(at = "2026-12-21T10:03:00Z"))
        assertEquals(mapOf(40 to 2, 41 to 2, 42 to 3), RunJournal.eventOf(own, events))
        assertEquals(java.time.Instant.parse("2026-12-21T10:03:00Z").toEpochMilli(), RunJournal.times(own, emptyList())[42])
    }

    @Test fun runScreenRoundsAndLanes() {
        val r = mv.obitech.crundi.screens.RunJournalFakes.run
        val events = mv.obitech.crundi.screens.RunJournalFakes.events
        val start = mv.obitech.crundi.screens.RunJournalFakes.start
        val min = mv.obitech.crundi.screens.RunJournalFakes.MIN
        val (rounds, turns) = RunWords.roundsOf(r, events)
        val lead = rounds.filter { it.home == "lead" }
        // Backend went out twice (the second still out), UI once and came back from its reviewer.
        assertEquals(listOf("backend" to 1, "ui" to 1, "backend" to 2), lead.map { it.branch to it.round })
        assertEquals(13, lead[0].toSeq)
        assertEquals(start + 4 * min to start + 21 * min, lead[0].from to lead[0].to)
        // Read at the lead's next handoff; UI's return waits unread.
        assertFalse(lead[0].unread)
        assertTrue(lead[1].unread)
        assertTrue(lead[2].out)
        assertEquals(listOf(5, 14), turns.filter { it.home == "lead" }.map { it.seq })
        // The Director's own branches are a choice of their own, first.
        val opts = RunWords.deptOptions(r)
        assertEquals("dir" to "The Director's branches", opts.first())
        assertEquals(listOf("dir", "lead"), opts.map { it.first })
        assertEquals(listOf("mobile", "web"), rounds.filter { it.home == "dir" }.map { it.branch })
        assertTrue(RunWords.deptLine(r, "lead", lead).endsWith(", out since " + RunWords.hm(start + 24 * min)))
        assertTrue(RunWords.deptLine(r, "lead", emptyList()).endsWith(", not started"))
        // One shape for every duration (F194): m:ss under an hour, h:mm:ss from an hour.
        assertEquals("17:00", RunWords.dur(17 * min))
        assertEquals("1:05:00", RunWords.dur(65 * min))
        // Without a journal: the same rounds, no times.
        assertNull(RunWords.roundsOf(r, emptyList()).first.first().from)
    }

    @Test fun runScreenCostAndMergeWords() {
        val r = mv.obitech.crundi.screens.RunJournalFakes.run
        // The Mobile lead's department: the lead and everyone in it.
        assertEquals(0.48 + 0.31 + 0.22 + 0.12 + 0.18 + 0.07, RunWords.deptCost(r, "lead"), 0.0001)
        val rows = RunWords.costRows(r)
        // The Director's row has the Director and the people in no department (the web branch's agents).
        assertEquals("Director", rows.first().name)
        assertEquals(0.62 + 0.06 + 0.04, rows.first().cost, 0.0001)
        assertEquals(listOf("", "lead"), rows.map { it.id })
        assertEquals(1f, rows.maxOf { it.share })
        assertEquals("Not yet", RunWords.endWords(r))
        assertEquals("Merged into dev as one commit abc1234", RunWords.endWords(r.copy(outcome = mv.obitech.crundi.api.model.RunOutcome("", "merged", "abc1234ff"))))
        assertEquals("Discarded. The worktree and branch are gone.", RunWords.endWords(r.copy(outcome = mv.obitech.crundi.api.model.RunOutcome("", "discarded", ""))))
        // A discarded run's bar says so (F91).
        assertEquals("Discarded", RunWords.state(r.copy(status = "finished", outcome = mv.obitech.crundi.api.model.RunOutcome("", "discarded", ""))).first)
        // The change request's title, else the task (A1-10).
        assertEquals("Ship the product on mobile and web", RunWords.title(r))
        assertEquals("Carousel export", RunWords.title(r.copy(cr = mv.obitech.crundi.api.model.RunCr("Carousel export"))))
    }

    @Test fun waitingRowsOpenTheirCard() {
        assertEquals("tok1", cardOf(mv.obitech.crundi.api.model.WaitItem(kind = "ask", id = "a1", tokenId = "tok1")))
        assertEquals("p7", cardOf(mv.obitech.crundi.api.model.WaitItem(kind = "permission", id = "p7", tokenId = "t2")))
        assertNull(cardOf(mv.obitech.crundi.api.model.WaitItem(kind = "permission")))
    }

    @Test fun safetyRefetchOnlyWhileLiveAndNotForTheClock() {
        val r = PlanningFakes.runBranched.copy(view = mv.obitech.crundi.api.model.RunView(figures = mv.obitech.crundi.api.model.RunFigures(elapsedMs = 10, since = 5)))
        assertTrue("running" in LIVE_RUN)
        assertFalse("paused" in LIVE_RUN)
        assertFalse("crashed" in LIVE_RUN)
        // Only the clock moved: the same run.
        assertTrue(sameRun(r, r.copy(updatedAt = JsonPrimitive(1L), view = r.view!!.copy(figures = r.view!!.figures.copy(elapsedMs = 99)))))
        assertFalse(sameRun(r, r.copy(handoffs = 10)))
    }

    @Test fun runScreenReplayStandsAtTheNthLine() {
        val r = PlanningFakes.runBranched
        val at = replayRun(r, 3)
        assertEquals(3, at.history.size)
        assertEquals(listOf("dir"), at.tokens.map { it.nodeId })
        assertNull(at.view)
        // Out of range is clamped.
        assertEquals(r.history.size, replayRun(r, 99).history.size)
    }
}
