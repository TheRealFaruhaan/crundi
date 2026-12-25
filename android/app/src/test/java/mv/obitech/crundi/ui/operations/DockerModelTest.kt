package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.api.model.Container
import mv.obitech.crundi.api.model.DockerForward
import mv.obitech.crundi.api.model.DockerForwardContainer
import mv.obitech.crundi.api.model.DockerJob
import mv.obitech.crundi.api.model.DockerPort
import mv.obitech.crundi.api.model.DockerStack
import mv.obitech.crundi.api.model.DockerStats
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.ui.ds.DsDotKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Docker tab's own rules (spec 7c 3.7): what is behind a forward, a container's addresses, a stack's images and ports, the log's marks, the stats' steps. */
class DockerModelTest {
    private val running = DockerForwardContainer("8f7e", "ledger-db-1", "running", true)

    @Test fun whatIsBehindAForward() {
        assertNull(fwdState(null))
        assertEquals("orphaned", fwdState(DockerForward("a", 1, state = "orphaned")))
        // An older server without the word: worked out the same way.
        assertEquals("container", fwdState(DockerForward("a", 1, container = running)))
        assertEquals("other", fwdState(DockerForward("a", 1, listening = true)))
        assertEquals("stopped", fwdState(DockerForward("a", 1, container = running.copy(running = false))))
        assertEquals("orphaned", fwdState(DockerForward("a", 1)))
    }

    @Test fun orphansAreOnlyThoseWithNothingBehind() {
        val list = listOf(Forward("docs", 4811), Forward("old", 4900), Forward("new", 5000))
        val behind = mapOf(
            "docs" to DockerForward("docs", 4811, listening = true),
            "old" to DockerForward("old", 4900, state = "orphaned"),
            // "new": Docker said nothing of it (an older server): not marked.
        )
        assertEquals(listOf("old"), orphans(list, behind).map { it.host })
        assertTrue(orphans(list, emptyMap()).isEmpty())
    }

    @Test fun addressChipsFollowThePublishedPorts() {
        val byPort = forwardsByPort(listOf(
            DockerForward("pg", 5432, url = "https://x/tunnel/pg/"),
            DockerForward("pg-public", 5432, public = true, url = "https://pg.x"),
            DockerForward("api", 4815, url = "https://x/tunnel/api/"),
            DockerForward("none", 0),
        ))
        val c = Container("c", ports = listOf(DockerPort("0.0.0.0", 5432, 5432), DockerPort("::", 5432, 5432), DockerPort(private = 80)))
        val chips = addressChips(c, byPort)
        assertEquals(listOf("pg", "pg-public"), chips.map { it.host })
        assertTrue(chips[1].public)
        assertEquals(5432, chips[0].port)
        assertTrue(addressChips(Container("d"), byPort).isEmpty())
        assertFalse(0 in byPort)
    }

    @Test fun aStackSaysItsImagesAndPorts() {
        val s = DockerStack("ledger", files = listOf("compose.yaml"), filesPresent = true, containers = listOf(
            Container("a", image = "postgres:16", ports = listOf(DockerPort("0.0.0.0", 5432, 5432))),
            Container("b", image = "ghcr.io/x/api:2", ports = listOf(DockerPort("0.0.0.0", 4815, 8080), DockerPort(private = 9000))),
            Container("c", image = "postgres:16"),
        ))
        assertEquals(listOf("postgres:16", "ghcr.io/x/api:2"), stackImages(s))
        assertEquals(listOf(4815, 5432), stackPorts(s))
        assertEquals("compose.yaml · 2 images · ports 4815, 5432", stackSub(s))
        assertEquals("compose file unknown", stackSub(DockerStack("x")))
        assertEquals("a.yml (not found on this machine)", stackSub(DockerStack("x", files = listOf("a.yml"))))
    }

    @Test fun theFilterMarksEveryMatchInALine() {
        assertEquals(listOf(0 until 3, 20 until 23), logMarks("LOG: checkpoint ... log here", "log"))
        assertTrue(logMarks("anything", "  ").isEmpty())
        // None overlapping.
        assertEquals(listOf(0 until 2, 2 until 4), logMarks("aaaa", "aa"))
    }

    @Test fun aLogLineIsDrawnWithItsTimeAndMarks() {
        val l = LogLine(false, "2026-10-21 11:04:44.008", "\u001b[32mLOG\u001b[0m:  checkpoint starting")
        val t = logText(l, times = true, filter = "checkpoint")
        assertEquals("2026-10-21 11:04:44.008  LOG:  checkpoint starting", t.text)
        val marked = t.spanStyles.filter { it.item == LogMark }
        assertEquals(1, marked.size)
        assertEquals("checkpoint", t.text.substring(marked[0].start, marked[0].end))
        assertEquals("LOG:  checkpoint starting", logText(l, times = false, filter = "").text)
        assertTrue(logText(l, false, "").spanStyles.none { it.item == LogMark })
    }

    @Test fun shownLinesLeaveTheColoursOut() {
        val logs = listOf(LogLine(false, "", "\u001b[31merror\u001b[0m here"), LogLine(true, "", "fine"))
        assertEquals(1, shownLogs(logs, "ERROR HERE").size)
        assertEquals(2, shownLogs(logs, " ").size)
        assertTrue(shownLogs(logs, "[31m").isEmpty())
    }

    @Test fun aLogReadOnceIsSplitAsTheSocketsIs() {
        val l = onceLines("2026-10-21T11:02:10.120456789Z ready\r\nplain\n")
        assertEquals(2, l.size)
        assertEquals("2026-10-21 11:02:10.120", l[0].time)
        assertEquals("plain", l[1].text)
    }

    @Test fun aStatsSampleIsWrittenOnlyWhenItIsNew() {
        val a = DockerStats(at = 1_000, cpuPct = 1.0, memory = 10, netRx = 1000)
        val first = statStep(emptyList(), null, a)!!
        assertEquals(1, first.size)
        assertEquals(0.0, first[0].rx, 0.0)
        // The same moment again: nothing to write.
        assertNull(statStep(first, a, a.copy()))
        val b = a.copy(at = 3_000, netRx = 5000)
        val second = statStep(first, a, b)!!
        assertEquals(2000.0, second[1].rx, 0.001)
        assertEquals(3, statStep((1..3).map { first[0] }, a, b, keep = 3)!!.size)
    }

    @Test fun forwardsMatchOnWhatIsBehindThem() {
        val f = Forward("pg", 5432, project = "ledger", url = "https://x/tunnel/pg/")
        val d = DockerForward("pg", 5432, container = running, state = "container")
        assertTrue(forwardMatches("ledger-db", f, d))
        assertTrue(forwardMatches("5432", f, null))
        assertTrue(forwardMatches("container", f, d))
        assertFalse(forwardMatches("redis", f, d))
        assertTrue("by the project's name, as it is shown", forwardMatches("harbour watch", f, d, "Harbour Watch"))
    }

    @Test fun dotsAndJobWords() {
        assertEquals(DsDotKind.Ok, DockerFmt.dot(Container("x", state = "running", running = true)))
        assertEquals(DsDotKind.Warn, DockerFmt.dot(Container("x", state = "running", running = true, health = "unhealthy")))
        assertEquals(DsDotKind.Warn, DockerFmt.dot(Container("x", state = "paused")))
        assertEquals(DsDotKind.Idle, DockerFmt.dot(Container("x")))
        assertEquals("running", jobWord(DockerJob()).first)
        assertEquals("done", jobWord(DockerJob(done = true, code = 0)).first)
        assertEquals("exit 2" to DsDotKind.Bad, jobWord(DockerJob(done = true, code = 2)))
        assertEquals(listOf("a", "b"), jobLines(DockerJob(text = "a\r\nb\n")).map { it.text.text })
    }

    @Test fun countsComeFromTheLists() {
        val s = DockerState(containers = Load.Ready(listOf(Container("a"), Container("b"))), forwards = Load.Ready(listOf(Forward("x"))))
        assertEquals(2, dockerCount(s, DockerView.Containers))
        assertEquals(1, dockerCount(s, DockerView.Forwards))
        assertNull(dockerCount(s, DockerView.Images))
        assertNull(dockerCount(s, DockerView.System))
    }

    @Test fun theActionsFollowTheState() {
        val run = containerActs(Container("a", state = "running", running = true), false, onOpen = {}, onAct = {}).filterIsInstance<mv.obitech.crundi.ui.ds.DsActItem>()
        assertEquals(listOf("Open", "Stop", "Restart", "Pause", "Kill"), run.map { it.label })
        assertTrue(run.last().danger)
        val stopped = containerActs(Container("a", state = "exited"), true, onOpen = null, onAct = {}).filterIsInstance<mv.obitech.crundi.ui.ds.DsActItem>()
        assertEquals(listOf("Start"), stopped.map { it.label })
        assertEquals("Working on it…", stopped[0].why)
    }

    @Test fun theContainersInOneLine() {
        val all = listOf(
            Container("a", state = "running", running = true, stats = DockerStats(cpuPct = 60.0, memory = 400L shl 20)),
            Container("b", state = "running", running = true, stats = DockerStats(cpuPct = 4.4, memory = 116L shl 20)),
            Container("c", state = "paused"),
            Container("d", state = "exited"),
        )
        assertEquals("4 containers · 2 running · 1 paused · 1 stopped · 64.4% CPU, of one core · 516 MB memory", DockerFmt.summary(all))
        // A state none is in is left out; nothing running uses nothing.
        assertEquals("1 container · 0 running · 1 stopped", DockerFmt.summary(listOf(Container("d", state = "exited"))))
    }
}
