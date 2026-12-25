package mv.obitech.crundi.ui.operations

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.api.model.ForwardChoice
import mv.obitech.crundi.api.model.ForwardOptions
import mv.obitech.crundi.api.model.Service
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Spec 7c, 3.6: pendingApproval is a notice, not an error; Subdomain's why; who added it; the log's last 100 lines. */
class ServicesModelTest {
    private fun pending() = ApiException(202, "Sent to the owner to approve: public tunnels need their OK.", buildJsonObject { put("ok", false); put("pendingApproval", true); put("requestId", "r1") })

    @Test fun pendingApprovalIsANoticeNotAnError() {
        assertTrue(pending().pendingApproval)
        assertFalse(ApiException(403, "No", buildJsonObject { put("ok", false) }).pendingApproval)
        assertFalse(ApiException(0, "offline").pendingApproval)
        val a = Actions(CoroutineScope(Dispatchers.Unconfined))
        runBlocking { a.orSentToOwner { throw pending() } }
        assertEquals(Actions.Note(SENT_TO_OWNER, false), a.note)
        // Anything else still fails.
        var thrown = false
        runBlocking { try { a.orSentToOwner { throw ApiException(500, "boom") } } catch (_: ApiException) { thrown = true } }
        assertTrue(thrown)
    }

    @Test fun subdomainSaysWhyItIsOff() {
        assertNull(subdomainWhy(ForwardOptions("dev.example.com", listOf(ForwardChoice("subdomain", available = true)))))
        assertEquals("Add a wildcard DNS record", subdomainWhy(ForwardOptions("", listOf(ForwardChoice("subdomain", available = false, setup = "Add a wildcard DNS record")))))
        assertEquals("Needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN.", subdomainWhy(ForwardOptions("", listOf(ForwardChoice("subdomain", available = false)))))
        assertEquals("Needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN.", subdomainWhy(ForwardOptions()))
    }

    @Test fun stateWhoAndLog() {
        assertEquals(DsDotKind.Ok, serviceDot(Service("a", status = "running")))
        assertEquals(DsDotKind.Bad, serviceDot(Service("a", status = "crashed")))
        assertEquals(DsDotKind.Idle, serviceDot(Service("a", status = "stopped")))
        assertEquals("Added by Ana", addedBy(Service("a", createdBy = "pc:ana", createdByName = "Ana", byCollaborator = true)))
        assertEquals("Added by an outside collaborator", addedBy(Service("a", createdBy = "pc:ana", byCollaborator = true)))
        assertNull(addedBy(Service("a", createdBy = "owner")))
        val lines = serviceLogLines((1..150).map { if (it == 150) "[err] bad" else "line $it" })
        assertEquals(100, lines.size)
        assertEquals("line 51", lines.first().text.text)
        assertTrue(lines.last().bad)
        assertEquals("bad", lines.last().text.text)
        assertEquals("2 of 3 running", ServicesState(Load.Ready(listOf(Service("a", status = "running"), Service("b", status = "running"), Service("c")))).runningWords)
    }

    // ─── Reach it from outside ───

    @Test fun howItIsReachedNow() {
        val s = Service("crundi:docs", status = "running", tunnelPort = 4811)
        assertEquals(Exposure.Off, exposureOf(s, null))
        assertEquals(Exposure.Tunnel, exposureOf(s.copy(tunnelEnabled = true), null))
        assertEquals(Exposure.Subdomain, exposureOf(s, Forward("docs", 4811, "subdomain")))
        assertEquals(Exposure.Path, exposureOf(s.copy(tunnelEnabled = true), Forward("docs", 4811, "path")))
    }

    @Test fun oneLineUnderHow() {
        assertEquals("Not reachable from outside.", reachWords(Exposure.Off, "dev.faruhaan.com"))
        assertEquals("name.dev.faruhaan.com, served by this server on its own certificate.", reachWords(Exposure.Subdomain, "dev.faruhaan.com"))
        assertEquals("A path on this server: /tunnel/name/.", reachWords(Exposure.Path, ""))
        // Why Subdomain is greyed follows, in the server's words.
        assertEquals("Not reachable from outside. Subdomains need a domain.", reachWords(Exposure.Off, "", why = "Subdomains need a domain."))
    }

    @Test fun theStateLineAndWhatWasMeasured() {
        val s = Service("a", status = "running", uptime = "2h 3m", pid = 4242)
        assertEquals("Running, up 2h 3m", serviceLine(s))
        assertEquals("Stopped", serviceLine(s.copy(status = "stopped")))
        assertEquals("Failed: it ended with an error. Its log says why.", serviceLine(s.copy(status = "crashed")))
        assertEquals("Running, up 2h 3m · Added by Ana", serviceLine(s.copy(createdBy = "pc:ana", createdByName = "Ana", byCollaborator = true)))
        assertEquals("Running, up 2h 3m · Added by you", serviceLine(s.copy(mine = true), collaborator = true))
        assertTrue(serviceLine(s, collaborator = true).endsWith("Added by the owner: you can start and stop it and read its log"))
        assertEquals("pid 4242", measuredOn(s, null))
        assertEquals("No container is up", measuredOn(s.copy(containers = emptyList()), null))
        assertNull(measuredOn(s.copy(status = "stopped"), null))
        assertNull(cpuTone(84.9)); assertEquals(DsColors.Bad, cpuTone(85.0))
    }

    /** One that ends right after its start is not "Started": how it ended is what is said (the web's words). */
    @Test fun oneThatEndsAtOnceSaysSo() = runTest {
        suspend fun said(status: String, done: String = "Started"): Actions.Note? {
            val t = FakeTransport().on("POST /api/services/a/start", """{"ok":true}""").on("POST /api/services/a/restart", """{"ok":true}""")
            if (status.isNotEmpty()) t.on("GET /api/services", """{"services":[{"key":"b","status":"running"},{"key":"a","name":"web","status":"$status"}]}""")
            val api = CrundiClient(t); val a = Actions(this)
            a.startService(api, Service("a", name = "web"), done, if (done == "Started") api.services::start else api.services::restart)
            return a.note
        }
        assertEquals(Actions.Note("Started web", false), said("running"))
        assertEquals(Actions.Note("Restarted web", false), said("running", "Restarted"))
        assertEquals(Actions.Note("web has ended. Its log says more.", false, info = true), said("stopped"))
        assertEquals(Actions.Note("web ended with an error. Its log says why.", true), said("crashed"))
        // The list cannot be read: it was started, which is all that is known.
        assertEquals(Actions.Note("Started web", false), said(""))
    }

    @Test fun theAddressAndWhatItSaysWithout() {
        val s = Service("crundi:docs", status = "running", tunnelPort = 4811)
        assertEquals("https://docs.dev.faruhaan.com", reachAddress(s, Forward("docs", 4811, "subdomain", url = "https://docs.dev.faruhaan.com")))
        assertNull(reachAddress(s.copy(tunnelUrl = "https://x.trycloudflare.com", tunnelStatus = "active"), null))
        assertEquals("https://x.trycloudflare.com", reachAddress(s.copy(tunnelEnabled = true, tunnelUrl = "https://x.trycloudflare.com", tunnelStatus = "active"), null))
        assertEquals("Not reachable from outside", reachStatus(s))
        assertEquals("The tunnel is starting", reachStatus(s.copy(tunnelEnabled = true, tunnelStatus = "connecting")))
        assertEquals("The tunnel failed. Choose Tunnel again to retry.", reachStatus(s.copy(tunnelEnabled = true, tunnelStatus = "error")))
    }
}
