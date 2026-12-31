package mv.obitech.crundi.api

import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.model.Usage
import mv.obitech.crundi.api.model.UsageWindow
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.ui.shell.DotState
import mv.obitech.crundi.ui.shell.Connection
import mv.obitech.crundi.ui.shell.ShellData
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The live layer over the in-memory server. */
class LiveTest {
    @Test fun sseParser() {
        val p = SseParser()
        val lines = listOf(":" + " ".repeat(10), "event: notes", "data: {\"project\":\"crundi\",", "data: \"id\":\"n1\"}", "", "data: x", "")
        val frames = lines.mapNotNull { p.line(it) }
        assertEquals(listOf(SseFrame("notes", "{\"project\":\"crundi\",\n\"id\":\"n1\"}"), SseFrame("message", "x")), frames)
    }

    @Test fun eventsBecomeTypedFlows() = runBlocking {
        val t = FakeApi.transport()
        val c = CrundiClient(t)
        val got = launch {
            val e = c.events.changes("kanban").first()
            assertEquals("crundi", e.project)
        }
        val st = launch { assertEquals(4, c.events.state.first { it != null }!!.projects.size) }
        delay(300)
        t.pushEvent("state", FixtureText.state)
        t.pushEvent("kanban", """{"project":"crundi"}""")
        withTimeout(5_000) { got.join(); st.join() }
        assertEquals(LiveStatus.Connected, c.events.status.value)
    }

    @Test fun terminalAndDockerOverTheSocket() = runBlocking {
        val t = FakeApi.transport()
        val c = CrundiClient(t)
        val term = c.terminal("c3d4e5f607182930")
        val out = launch { assertEquals(listOf("$ ls\r\n", "[Process exited with code 0]\r\n"), term.output.take(2).toList()) }
        delay(200)
        assertEquals("""{"type":"subscribe","id":"c3d4e5f607182930"}""", t.socketSent.last())
        term.input("ls\r")
        assertEquals("""{"type":"input","id":"c3d4e5f607182930","data":"ls\r"}""", t.socketSent.last())
        t.pushSocket("""{"type":"output","id":"other","data":"nope"}""")
        t.pushSocket("""{"type":"output","id":"c3d4e5f607182930","data":"$ ls\r\n"}""")
        t.pushSocket("""{"type":"output","id":"c3d4e5f607182930","data":"[Process exited with code 0]\r\n"}""")
        withTimeout(5_000) { out.join() }
        assertEquals(0, TerminalStream.exitCode("[Process exited with code 0]\r\n"))
        delay(100)
        assertEquals("""{"type":"unsubscribe","id":"c3d4e5f607182930"}""", t.socketSent.last())

        val logs = launch {
            val ev = c.dockerLogs("8f7e6d5c4b3a", 100).toList()
            assertEquals(2, ev.size)
            assertEquals("ready", (ev[0] as DockerLogEvent.Lines).frames.single().text)
            assertTrue(ev[1] is DockerLogEvent.Ended)
        }
        delay(200)
        val follow = CrundiJson.parseToJsonElement(t.socketSent.last()).jsonObject
        assertEquals("docker-logs-follow", follow["type"]!!.jsonPrimitive.content)
        val ref = follow["ref"]!!.jsonPrimitive.content
        t.pushSocket("""{"type":"docker-logs","ref":"$ref","frames":[{"stream":"stdout","text":"ready"}]}""")
        t.pushSocket("""{"type":"docker-logs-end","ref":"$ref"}""")
        withTimeout(5_000) { logs.join() }
    }

    @Test fun shellData() {
        val now = Instant.parse("2026-10-21T11:00:00Z").toEpochMilli()
        val g = LiveShellSource.glance(Usage(fiveHour = UsageWindow(31, "2026-10-21T14:00:00Z"), week = UsageWindow(46, "2026-10-24T11:00:00Z")), now)!!
        assertEquals(0.31f, g.fiveHourUsed, 1e-4f)
        assertEquals(0.4f, g.fiveHourElapsed, 1e-4f)
        assertEquals(4f / 7f, g.weekElapsed, 1e-4f)
        assertEquals(DotState.NeedsInput, LiveShellSource.dotOf(FakeApi.state.projectState("crundi")))
        assertEquals(Connection.Offline, LiveShellSource.connectionOf(LiveStatus.Offline))
    }

    @Test fun shellSourceFromTheStream() = runBlocking {
        val t = FakeApi.transport()
        val src = LiveShellSource(CrundiClient(t), "dev.faruhaan.com", "faruhaan", null, "project.x")
        val job = launch { src.state.collect {} }
        val d = pushUntil(src, { it.approvals == 3 && it.projects.isNotEmpty() }) {
            t.pushEvent("state", FixtureText.state)
            t.pushEvent("approvals", FakeApi.text("approvals.json"))
        }
        assertEquals("crundi", d.currentProject)
        assertEquals(DotState.Running, d.projects.first { it.alias == "faruhaan.com" }.state)
        src.selectProject("ledger")
        assertEquals("ledger", withTimeout(5_000) { src.state.first { it.currentProject == "ledger" } }.currentProject)
        job.cancel()
    }

    @Test fun panelsCountAndUpdateBadge() = runBlocking {
        val t = FakeApi.transport()
        val src = LiveShellSource(CrundiClient(t), "dev.faruhaan.com", "faruhaan", null, "project.x")
        val job = launch { src.state.collect {} }
        val d = withTimeout(5_000) { src.state.first { it.chips.isNotEmpty() && it.tabBadges["settings"] == -1 } }
        assertEquals(2, d.chips.size)
        // A panel moved out of the top bar: the count follows on the `widget` list event.
        t.on("GET /api/widgets", FakeApi.text("widgets.json").replace("\"slot\": \"chip\"", "\"slot\": \"tab\""))
        assertEquals(0, pushUntil(src, { it.chips.isEmpty() }) { t.pushEvent("widget", """{"project":"crundi","id":"test-count","kind":"list"}""") }.chips.size)
        job.cancel()
    }

    /**
     * F88: a `worktrees` event's count holds only until something newer: the next state frame (also one equal to
     * the last), a new connection. A count told before the state now shown is not drawn.
     */
    @Test fun anEventsWorktreeCountGivesWayToANewerState() = runBlocking {
        val t = FakeApi.transport()
        val client = CrundiClient(t)
        val src = LiveShellSource(client, "dev.faruhaan.com", "faruhaan", null, "project.x")
        val job = launch { src.state.collect {} }
        val n0 = pushUntil(src, { it.projects.any { p -> p.alias == "crundi" } }) { t.pushEvent("state", FixtureText.state) }
            .projects.first { it.alias == "crundi" }.worktrees
        fun shown(n: Int) = suspend { withTimeout(5_000) { src.state.first { it.projects.firstOrNull { p -> p.alias == "crundi" }?.worktrees == n } } }
        src.worktreeCount("crundi", n0 + 7)
        shown(n0 + 7)()
        // The same state again: the server counted after the event, so the state's number is the newest.
        val before = client.events.stateSeq.value
        pushUntil(src, { client.events.stateSeq.value > before && it.projects.first { p -> p.alias == "crundi" }.worktrees == n0 }) { t.pushEvent("state", FixtureText.state) }
        // An event that came before that state (its seq older) is not drawn over it.
        src.worktreeCount("crundi", n0 + 3, before)
        delay(300)
        assertEquals(n0, src.state.first().projects.first { it.alias == "crundi" }.worktrees)
        // A new connection overtakes what was told on the old one.
        src.worktreeCount("crundi", n0 + 5)
        shown(n0 + 5)()
        val seq = client.events.stateSeq.value
        client.reconnect()
        withTimeout(10_000) { client.events.stateSeq.first { it > seq } }
        shown(n0)()
        job.cancel()
    }

    /** An event is stamped with the state it came after (F88). */
    @Test fun anEventCarriesTheStateItCameAfter() = runBlocking {
        val client = CrundiClient(FakeApi.transport())
        val e = client.events
        val heard = kotlinx.coroutines.channels.Channel<ServerEvent>(kotlinx.coroutines.channels.Channel.UNLIMITED)
        val job = launch { e.changes("worktrees").collect { heard.send(it) } }
        // The collector subscribes asynchronously (no replay), and the stream connects: probe until both are done.
        withTimeout(10_000) {
            while (e.status.value != LiveStatus.Connected || heard.tryReceive().getOrNull() == null) {
                e.dispatch(SseFrame("worktrees", """{"project":"crundi","rev":"probe"}""")); delay(50)
            }
        }
        delay(100)
        while (heard.tryReceive().getOrNull() != null) Unit
        e.dispatch(SseFrame("state", FixtureText.state))
        val s1 = e.stateSeq.value
        e.dispatch(SseFrame("worktrees", """{"project":"crundi","rev":"r1","count":4}"""))
        val got = withTimeout(5_000) { heard.receive() }
        assertEquals("r1", got.data.str("rev"))
        assertEquals(s1, got.seq)
        e.dispatch(SseFrame("state", FixtureText.state))
        assertTrue(e.stateSeq.value > got.seq)
        job.cancel()
    }

    /**
     * Push with [push] until [src]'s state matches [ok]. A pushed frame goes
     * only to whoever listens at that moment (the fake stream has no replay,
     * as the real one), and the source subscribes to the stream and to its
     * events asynchronously; so a frame pushed too early is lost. Pushing
     * again is harmless (these events only make the source fetch again), so
     * the test keeps pushing until it sees the result, under load as well.
     */
    private suspend fun pushUntil(src: LiveShellSource, ok: (ShellData) -> Boolean, push: () -> Unit): ShellData =
        withTimeout(20_000) {
            var got: ShellData? = null
            while (got == null) {
                push()
                got = withTimeoutOrNull(300) { src.state.first(ok) }
            }
            got
        }
}
