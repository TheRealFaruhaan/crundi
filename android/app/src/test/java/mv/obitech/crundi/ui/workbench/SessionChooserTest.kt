package mv.obitech.crundi.ui.workbench

import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.api.model.ResumableSession
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.ui.shell.Host
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The session chooser formats and behaves as the web's (openSessionChooser, renderChatResume, launchTerminal). */
class SessionChooserTest {
    private val now = Instant.parse("2026-10-21T12:00:00Z").toEpochMilli()

    @Test fun size() {
        assertEquals("142.0k tokens", sessionSize(ResumableSession("a", tokens = 142_000)))
        assertEquals("38.5k tokens", sessionSize(ResumableSession("a", tokens = 38_456)))
        // No token count: the file's size, never under 1 KB.
        assertEquals("891 KB", sessionSize(ResumableSession("a", sizeBytes = 912_334)))
        assertEquals("1 KB", sessionSize(ResumableSession("a", sizeBytes = 100)))
    }

    private val utc = ZoneId.of("UTC")

    @Test fun age() {
        assertEquals("just now", relTime("2026-10-21T11:59:30Z", now, utc))
        assertEquals("5m ago", relTime("2026-10-21T11:55:00Z", now, utc))
        assertEquals("3h ago", relTime("2026-10-21T08:30:00Z", now, utc))
        // Under a day it is hours, across midnight too; then by calendar days.
        assertEquals("13h ago", relTime("2026-10-20T23:00:00Z", now, utc))
        assertEquals("1d ago", relTime("2026-10-20T08:00:00Z", now, utc))
        assertEquals("2d ago", relTime("2026-10-19T23:59:00Z", now, utc))
        assertEquals("6d ago", relTime("2026-10-15T00:01:00Z", now, utc))
        // From a week, the day and the month (the year too in another year).
        assertEquals("14 Oct", relTime("2026-10-14T12:00:00Z", now, utc))
        assertEquals("28 Nov 2025", relTime("2025-11-28T12:00:00Z", now, utc))
        assertEquals("", relTime("", now, utc))
        // From the future (a clock ahead): just now, as the web.
        assertEquals("just now", relTime("2026-10-21T12:05:00Z", now, utc))
    }

    @Test fun heavyPastHundredThousand() {
        assertFalse(ResumableSession("a", tokens = 99_999).heavy)
        assertFalse("exactly 100k is not long", ResumableSession("a", tokens = 100_000).heavy)
        assertTrue(ResumableSession("a", tokens = 100_001).heavy)
        // The server's word wins when it gives one.
        assertFalse(ResumableSession("a", tokens = 300_000, long = buildJsonObject { put("tokens", false) }).heavy)
    }

    @Test fun rowWords() {
        val s = ResumableSession("0c9b8a7d-6e5f-4a3b", updatedAt = Instant.ofEpochMilli(now - 3 * 3_600_000L).toString(), tokens = 38_000, modelName = "Opus 5.5")
        assertEquals("0c9b8a7d · 3h ago · Opus 5.5", chooserSub(s, now))
        // The id is drawn apart, in mono; the rest in sans.
        assertEquals("3h ago · Opus 5.5", chooserWhen(s, now))
        assertEquals("Untitled conversation", chooserTitle(ResumableSession("x")))
        assertEquals("Open elsewhere, opens a copy", OPEN_ELSEWHERE)
        assertEquals("Loading earlier conversations", CHOOSER_LOADING)
    }

    @Test fun chatTitles() {
        assertEquals("Chat (new)", chatLaunch("p", LaunchMode.Chat, "new", null).title)
        assertEquals("Chat (compacted)", chatLaunch("p", LaunchMode.ChatSkip, "compact", "x").title)
        // Resumed from the chooser: the web leaves the title (skip perms keeps its own).
        assertNull(chatLaunch("p", LaunchMode.Chat, "resume", "x").title)
        assertEquals("Chat (skip perms)", chatLaunch("p", LaunchMode.ChatSkip, "resume", "x").title)
        assertEquals("Chat (resumed)", chatLaunch("p", LaunchMode.Chat, null, "x").title)
        val c = chatLaunch("p", LaunchMode.ChatSkip, "compact", "x")
        assertEquals(true, c.skipPermissions)
        assertEquals("compact", c.sessionMode)
        assertEquals("x", c.resumeId)
        assertNull(chatLaunch("p", LaunchMode.Chat, "new", "").resumeId)
        assertNull(chatLaunch("p", LaunchMode.Chat, "new", null).skipPermissions)
    }

    @Test fun labels() {
        assertEquals("Chat", LaunchMode.Chat.chooserLabel)
        // A skip mode remembered from before reads as its plain twin (build spec 3, 3.12).
        assertEquals("Chat", LaunchMode.ChatSkip.chooserLabel)
        assertEquals("Terminal", LaunchMode.TerminalSkip.chooserLabel)
    }

    // ─── The controller, over the fake server ───

    private fun TestScope.workbench(t: FakeTransport): WorkbenchController {
        t.on("POST /api/ui-sessions/create", """{"ok":true,"id":"newchat1"}""")
        t.on("POST /api/terminals/create", """{"ok":true,"id":"newterm1"}""")
        val store = WorkbenchStore.memory().also { it.setPending("crundi", listOf(PendingCell("n1"))) }
        return WorkbenchController("crundi", store, CrundiClient(t), this, Host.None)
    }

    private fun FakeTransport.created(path: String): List<ApiRequest> = requests.filter { it.method == "POST" && it.path == path }
    private fun ApiRequest.field(k: String) = (json!!.jsonObject[k] as? JsonPrimitive)?.content
    private val key = "p:n1"

    @Test fun nothingEarlierStartsNew() = runTest {
        val t = FakeApi.transport().on("GET /api/ui-sessions/resumable", """{"ok":true,"sessions":[]}""")
        val wb = workbench(t)
        wb.pick(key, LaunchMode.Chat)
        advanceUntilIdle()
        assertNull(wb.chooser)
        val r = t.created("/api/ui-sessions/create").single()
        assertEquals("new", r.field("sessionMode"))
        assertEquals("Chat (new)", r.field("title"))
    }

    @Test fun heavyInUiModeAsksThenCompacts() = runTest {
        val t = FakeApi.transport()
        val wb = workbench(t)
        wb.pick(key, LaunchMode.ChatSkip)
        advanceUntilIdle()
        val c = wb.chooser!!
        assertEquals(LaunchMode.ChatSkip, c.mode)
        assertEquals(2, c.list.size)
        // A second tap while the dialog is up does nothing.
        wb.pick(key, LaunchMode.Terminal)
        advanceUntilIdle()
        assertEquals(LaunchMode.ChatSkip, wb.chooser!!.mode)
        val heavy = c.list.first { it.heavy }
        wb.choosePick(heavy)
        assertEquals(heavy, wb.chooser!!.heavy)
        assertTrue(t.created("/api/ui-sessions/create").isEmpty())
        wb.chooserBack()
        assertNull(wb.chooser!!.heavy)
        wb.choosePick(heavy)
        wb.chooseResume(heavy, "compact")
        advanceUntilIdle()
        assertNull(wb.chooser)
        val r = t.created("/api/ui-sessions/create").single()
        assertEquals("compact", r.field("sessionMode"))
        assertEquals(heavy.id, r.field("resumeId"))
        assertEquals("true", r.field("skipPermissions"))
    }

    @Test fun terminalResumesHeavyDirectly() = runTest {
        val t = FakeApi.transport()
        val wb = workbench(t)
        wb.pick(key, LaunchMode.TerminalSkip)
        advanceUntilIdle()
        val heavy = wb.chooser!!.list.first { it.heavy }
        wb.choosePick(heavy)
        advanceUntilIdle()
        assertNull(wb.chooser)
        val r = t.created("/api/terminals/create").single()
        assertEquals("resume", r.field("sessionMode"))
        assertEquals(heavy.id, r.field("resumeId"))
        assertEquals("true", r.field("skipPermissions"))
    }

    @Test fun newFromTheChooser() = runTest {
        val t = FakeApi.transport()
        val wb = workbench(t)
        wb.pick(key, LaunchMode.Terminal)
        advanceUntilIdle()
        wb.chooseNew()
        advanceUntilIdle()
        val r = t.created("/api/terminals/create").single()
        assertEquals("new", r.field("sessionMode"))
        assertEquals("", r.field("resumeId"))
        assertNull(r.field("skipPermissions"))
    }

    @Test fun failureStillOffersNew() = runTest {
        val t = FakeApi.transport().on("GET /api/ui-sessions/resumable") { ApiResponse(500, """{"ok":false,"error":"disk unreadable"}""") }
        val wb = workbench(t)
        wb.pick(key, LaunchMode.Chat)
        advanceUntilIdle()
        val c = wb.chooser!!
        assertTrue(c.list.isEmpty())
        assertNotNull(c.failed)
        assertTrue(t.created("/api/ui-sessions/create").isEmpty())
    }

    @Test fun cancelLaunchesNothing() = runTest {
        val t = FakeApi.transport()
        val wb = workbench(t)
        wb.pick(key, LaunchMode.Chat)
        advanceUntilIdle()
        wb.cancelChooser()
        advanceUntilIdle()
        assertNull(wb.chooser)
        assertTrue(t.created("/api/ui-sessions/create").isEmpty())
        assertFalse(wb.launching[key] == true)
    }

    /** The list answers a while after it is asked (virtual time). */
    private class Slow(private val inner: FakeTransport, private val ms: Long) : Transport by inner {
        override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse {
            if (request.path == "/api/ui-sessions/resumable") delay(ms)
            return inner.exchange(request, progress)
        }
    }

    private fun TestScope.slowWorkbench(t: FakeTransport, ms: Long): WorkbenchController {
        workbench(t)
        val store = WorkbenchStore.memory().also { it.setPending("crundi", listOf(PendingCell("n1"))) }
        return WorkbenchController("crundi", store, CrundiClient(Slow(t, ms)), this, Host.None)
    }

    @Test fun aSlowListOpensTheChooserLoadingAfterAQuarterSecond() = runTest {
        val t = FakeApi.transport()
        val wb = slowWorkbench(t, 2_000)
        wb.pick(key, LaunchMode.Chat)
        advanceTimeBy(CHOOSER_SLOW_MS - 10)
        assertNull("not before 250 ms", wb.chooser)
        advanceTimeBy(20)
        assertTrue("then it says it is loading", wb.chooser!!.loading)
        advanceUntilIdle()
        val c = wb.chooser!!
        assertFalse(c.loading)
        assertEquals(2, c.list.size)
    }

    @Test fun aQuickListOpensTheChooserOnceWithItsRows() = runTest {
        val t = FakeApi.transport()
        val wb = slowWorkbench(t, 100)
        wb.pick(key, LaunchMode.Chat)
        advanceTimeBy(150)
        assertEquals(2, wb.chooser!!.list.size)
        assertFalse(wb.chooser!!.loading)
    }

    @Test fun closedWhileLoadingLaunchesNothing() = runTest {
        val t = FakeApi.transport()
        val wb = slowWorkbench(t, 2_000)
        wb.pick(key, LaunchMode.Chat)
        advanceTimeBy(500)
        assertTrue(wb.chooser!!.loading)
        wb.cancelChooser()
        advanceUntilIdle()
        assertNull(wb.chooser)
        assertTrue(t.created("/api/ui-sessions/create").isEmpty())
        assertFalse(wb.launching[key] == true)
    }

    @Test fun slowAndEmptyClosesAndStartsNew() = runTest {
        val t = FakeApi.transport().on("GET /api/ui-sessions/resumable", """{"ok":true,"sessions":[]}""")
        val wb = slowWorkbench(t, 1_000)
        wb.pick(key, LaunchMode.Chat)
        advanceUntilIdle()
        assertNull(wb.chooser)
        assertEquals("new", t.created("/api/ui-sessions/create").single().field("sessionMode"))
    }

    // ─── A chat resumed in a pane under another id: what its screen still had to send goes with it (known f) ───

    @Test fun aPaneResumedUnderAnotherIdKeepsThePeekSendForIt() = runTest {
        val t = FakeApi.transport().on("POST /api/panes/p1/resume", """{"ok":true,"id":"p2"}""").on("POST /api/panes/p3/resume", """{"ok":true,"id":"p3"}""")
        val wb = workbench(t)
        val carry = PaneCarry("and the 401 renewal", "and the 401 renewal", "resume", "p1")
        val v = PaneView.ofPane(mv.obitech.crundi.api.model.Pane("p1", kind = "parked", paneKind = "ui", hasSession = true))
        assertEquals("p2", wb.resumeNow(v, "resume", carry))
        assertEquals(carry, wb.takeCarry("p2"))
        assertNull("taken once", wb.takeCarry("p2"))
        // Back under the same id: the screen that asked carries on itself, nothing is left over.
        val same = PaneView.ofPane(mv.obitech.crundi.api.model.Pane("p3", kind = "parked", paneKind = "ui", hasSession = true))
        assertEquals("p3", wb.resumeNow(same, "resume", carry.copy(from = "p3")))
        assertNull(wb.takeCarry("p3"))
    }

    @Test fun shellAsksNothing() = runTest {
        val t = FakeApi.transport()
        val wb = workbench(t)
        wb.pick(key, LaunchMode.Shell)
        advanceUntilIdle()
        assertNull(wb.chooser)
        assertTrue(t.requests.none { it.path == "/api/ui-sessions/resumable" })
        assertEquals("true", t.created("/api/terminals/create").single().field("shell"))
    }

    /** F35: a worktree's New chat makes a chat and New terminal a terminal; nothing asks which, nor what to resume. */
    @Test fun aWorktreesNewChatAsksNothing() = runTest {
        val t = FakeApi.transport().on("GET /api/ui-sessions/resumable", """{"ok":true,"sessions":[{"id":"old1","title":"Earlier"}]}""")
        val wb = workbench(t)
        wb.startNew(LaunchMode.Chat, ask = false)
        advanceUntilIdle()
        assertNull(wb.chooser)
        assertTrue(t.requests.none { it.path == "/api/ui-sessions/resumable" })
        assertEquals("new", t.created("/api/ui-sessions/create").single().field("sessionMode"))
        wb.startNew(LaunchMode.Shell, ask = false)
        advanceUntilIdle()
        assertNull(wb.chooser)
        assertEquals("true", t.created("/api/terminals/create").single().field("shell"))
    }
}
