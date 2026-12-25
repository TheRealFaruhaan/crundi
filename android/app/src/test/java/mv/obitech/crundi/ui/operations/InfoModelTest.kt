package mv.obitech.crundi.ui.operations

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.CollabInvite
import mv.obitech.crundi.api.model.HostInfo
import mv.obitech.crundi.api.model.MaintenanceTask
import mv.obitech.crundi.api.model.NetAddress
import mv.obitech.crundi.api.model.NetInterface
import mv.obitech.crundi.api.model.Project
import mv.obitech.crundi.api.model.ServerLog
import mv.obitech.crundi.api.model.SystemStats
import mv.obitech.crundi.api.model.TunnelEntry
import mv.obitech.crundi.api.model.Tunnels
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId

/** Info (spec 7c 3.12): what its sections say, the forms' rules, and what an older server's answer still gives. */
class InfoModelTest {
    private val zone = ZoneId.of("Indian/Maldives")
    private val now = 1_792_322_400_000L
    private fun obj(s: String): JsonObject = Json.parseToJsonElement(s).jsonObject

    // ─── Reclaim space ───

    @Test fun reclaimNamesWhatItRemoves() {
        val t = MaintenanceTask("containers", "Stopped containers", bytes = 0, details = listOf("old-demo-1", "ledger-migrate-1"))
        assertTrue(InfoFmt.canReclaim(t))
        assertEquals("Will remove: old-demo-1, ledger-migrate-1", InfoFmt.reclaimNote(t))
        assertEquals(listOf("old-demo-1", "ledger-migrate-1"), InfoAsks.reclaim(t).files.map { it.name })
    }

    @Test fun reclaimGreysATaskThatCannotRun() {
        val t = MaintenanceTask("journal", "System journal", available = false, bytes = 400_000_000, reason = "Needs sudo without a password")
        assertFalse(InfoFmt.canReclaim(t))
        assertEquals("Needs sudo without a password", InfoFmt.reclaimNote(t))
        assertEquals("It cannot run here", InfoFmt.reclaimNote(t.copy(reason = "")))
        assertEquals("Nothing to remove", InfoFmt.reclaimNote(MaintenanceTask("npm", "npm cache")))
        assertNull(InfoFmt.reclaimNote(MaintenanceTask("npm", "npm cache", bytes = 12_000)))
        // What cannot run is not counted in the total.
        assertEquals(12_000L, InfoFmt.reclaimTotal(listOf(t, MaintenanceTask("npm", "npm cache", bytes = 12_000))))
    }

    @Test fun reclaimAsksInItsOwnWords() {
        val a = InfoAsks.reclaim(MaintenanceTask("images", "Unused images", "Images no container uses.", elevated = true, danger = true, bytes = 1))
        assertEquals("Remove unused images?", a.title)
        assertTrue(a.body.endsWith("It runs as root."))
        assertEquals("Remove", a.confirm)
        assertEquals("Clear npm cache?", InfoAsks.reclaim(MaintenanceTask("npm", "Npm cache")).title)
    }

    @Test fun maintenanceFromAnOlderServer() {
        val old = CrundiJson.decodeFromString<MaintenanceTask>("""{"id":"npm","label":"npm cache","bytes":5}""")
        assertTrue(old.details.isEmpty()); assertEquals("", old.reason); assertTrue(old.available)
        val new = CrundiJson.decodeFromString<MaintenanceTask>("""{"id":"journal","available":false,"reason":"Needs sudo","details":["a","b"]}""")
        assertEquals(listOf("a", "b"), new.details); assertEquals("Needs sudo", new.reason)
    }

    // ─── This server ───

    private val host = HostInfo("crundi-box", "linux", "6.8.0-147-generic", "x64", "AMD EPYC", 4)

    @Test fun systemAndProcessorLikeTheWeb() {
        assertEquals("Linux 6.8.0-147-generic x64", InfoFmt.system(host))
        assertEquals("4 cores, AMD EPYC", InfoFmt.processor(host))
        assertEquals("1 core", InfoFmt.processor(HostInfo(cores = 1)))
        assertEquals("Windows", InfoFmt.system(HostInfo(platform = "win32")))
    }

    @Test fun lastsLikeTheWeb() {
        assertEquals("14 d 3 h", InfoFmt.lasts(14 * 86400.0 + 3 * 3600 + 59))
        assertEquals("3 h 12 min", InfoFmt.lasts(3 * 3600.0 + 12 * 60))
        assertEquals("12 min", InfoFmt.lasts(12 * 60.0 + 30))
    }

    @Test fun serverRowsInTheWebsOrder() {
        val sys = SystemStats(host = host, processUptimeSec = 3 * 3600.0, processRssBytes = 100L shl 20,
            interfaces = listOf(NetInterface("eth0", listOf(NetAddress("10.0.0.4", "IPv4"), NetAddress("fd00::4", "IPv6"))), NetInterface("lo0")))
        val p = InfoProject(Project("crundi", "Crundi", "/home/crundi/projects/crundi"), true, 3, 2, chats = 2)
        val t = Tunnels(mapOf("crundi" to TunnelEntry(4000, status = "active")), "https://dev.faruhaan.com", named = true, target = "localhost:4000")
        val rows = serverRows(p, t, sys)
        assertEquals(
            listOf("Project", "Alias", "Path", "Claude", "Services", "Tunnel", "Address", "Cloudflare service", "Network eth0", "Host", "System", "Processor", "Crundi"),
            rows.map { it.key },
        )
        val by = rows.associateBy { it.key }
        assertEquals("2 chats", by.getValue("Claude").value)
        assertEquals("2 of 3 running", by.getValue("Services").value)
        assertEquals("Connected", by.getValue("Tunnel").value)
        assertEquals("10.0.0.4  fd00::4", by.getValue("Network eth0").value)
        assertEquals("10.0.0.4", by.getValue("Network eth0").copy)
        assertTrue(by.getValue("Crundi").value.startsWith("Up 3 h 0 min, "))
    }

    @Test fun serverRowsWithoutAProjectOrAnOlderServer() {
        val rows = serverRows(null, null, CrundiJson.decodeFromString<SystemStats>("""{"host":{"hostname":"box","platform":"linux"}}"""))
        assertEquals(listOf("Host", "System", "Processor", "Crundi"), rows.map { it.key })
        assertEquals("Not started", serverRows(InfoProject(Project("x"), false, 0, 0), null, null).first { it.key == "Claude" }.value)
    }

    @Test fun metersAreGreyUntil60() {
        assertNull(InfoFmt.tone(null)); assertNull(InfoFmt.tone(59.9))
        assertEquals(DsColors.Warn, InfoFmt.tone(60.0)); assertEquals(DsColors.Bad, InfoFmt.tone(85.0))
    }

    // ─── Log ───

    @Test fun logLinesOnA24HourClock() {
        // 2026-10-17 19:20:00 in the Maldives (UTC+5).
        val l = ServerLog(1_792_246_800_000L + 5 * 3_600_000L, "warn", "[chat] slow")
        val line = InfoFmt.logLine(l, zone)
        assertTrue(line, Regex("^\\d{2}:\\d{2}:\\d{2}  \\[chat] slow$").matches(line))
        assertFalse(line.contains("AM") || line.contains("PM"))
        val out = InfoFmt.logLines(listOf(l, l.copy(level = "error"), l.copy(level = "info")), zone)
        assertEquals(DsColors.Warn, out[0].text.spanStyles.single().item.color)
        assertTrue(out[1].bad); assertFalse(out[2].bad)
    }

    // ─── Collaborators ───

    private fun invite(id: String, expiresAt: Long = now + 3 * 86_400_000L, used: Long = 412_000, limit: Long = 2_000_000, revoked: Boolean = false) =
        CollabInvite(id, "Aisha", "crundi", telegram = "aisha_m", expiresAt = expiresAt, tokensUsed = used, tokenLimit = limit, revoked = revoked)

    @Test fun collaboratorRows() {
        assertEquals("Revoked", CollabFmt.left(invite("a", revoked = true), now))
        assertEquals("Ended", CollabFmt.left(invite("a", expiresAt = now - 1), now))
        assertEquals("3 days left", CollabFmt.left(invite("a"), now))
        assertEquals("@aisha_m · 412k of 2M tokens", CollabFmt.personLine(listOf(invite("a"))))
        assertEquals("@aisha_m · 2M of 2M tokens, limit reached", CollabFmt.personLine(listOf(invite("a", used = 2_000_000))))
        assertEquals("Passcode only · 900 tokens", CollabFmt.personLine(listOf(invite("a", used = 900, limit = 0).copy(telegram = ""))))
    }

    @Test fun accessEndsOnA24HourClock() {
        // 2026-10-17 14:00 UTC is 19:00 in the Maldives.
        assertEquals("Sat 17 Oct, 19:00", CollabFmt.ends(1_792_245_600_000L, zone))
    }

    @Test fun howLongItLasts() {
        assertEquals(168, CollabFmt.hours("7", false)); assertEquals(12, CollabFmt.hours("12", true))
        assertNull(CollabFmt.hours("0", true))
        assertEquals("At least 1 day", CollabFmt.lastsError("", false))
        assertEquals("At most 365 days", CollabFmt.lastsError("366", false))
        assertNull(CollabFmt.lastsError("365", false))
    }

    @Test fun removeSaysTheSpecsWords() {
        val a = InfoAsks.remove(invite("a"), "Crundi")
        assertEquals("Remove Aisha from Crundi?", a.title)
        assertEquals(InfoAsks.REMOVE_WORDS, a.body)
        assertTrue(a.danger)
    }

    @Test fun mergePreviewAndItsQuestion() {
        val p = mergePreviewOf(obj("""{"clean":false,"commits":3,"target":"main","branch":"collab/aisha","conflicts":["src/app.js","README.md"]}"""))
        assertEquals(MergePreview(false, 3, "main", "collab/aisha", listOf("src/app.js", "README.md")), p)
        val ask = InfoAsks.merge(invite("a"), "Crundi", p)
        assertEquals("Merge Aisha into main?", ask.title)
        assertEquals("3 commits from collab/aisha in Crundi.", ask.body)
        assertEquals(listOf("src/app.js", "README.md"), ask.conflicts)
        assertTrue(InfoAsks.mergeBlocked(p)!!.contains("rebase onto main"))
        val clean = mergePreviewOf(obj("""{"clean":true,"commits":1}"""))
        assertEquals("HEAD", clean.target); assertNull(InfoAsks.mergeBlocked(clean)); assertTrue(InfoAsks.merge(invite("a"), "Crundi", clean).conflicts.isEmpty())
    }

    @Test fun gitSetupAndNeedsGit() {
        val g = gitSetupOf(obj("""{"files":120,"bytes":2048,"risky":[{"path":".env","why":"secrets"}],"excluded":[{"path":"id_rsa","why":"a key"}],"ignoring":["node_modules"],"wouldWriteIgnore":true}"""))
        assertEquals(120, g.files); assertEquals(listOf(".env" to "secrets"), g.risky); assertEquals(listOf("node_modules"), g.ignoring)
        val ask = InfoAsks.git("Crundi", g)
        assertEquals("Set up Git in Crundi?", ask.title)
        assertTrue(ask.body.contains("120 files"))
        assertTrue(ask.note.contains("Kept out of Git: id_rsa (a key)."))
        assertEquals(listOf(".env"), ask.files.map { it.name })
        assertEquals(listOf("ledger"), needsGitOf(obj("""{"error":"not a repository","needsGit":["ledger"]}""")))
        assertTrue(needsGitOf(null).isEmpty()); assertTrue(needsGitOf(obj("""{"error":"x"}""")).isEmpty())
        assertEquals(GitSetup(), gitSetupOf(obj("{}")))
    }

    @Test fun passcodeCopyHasEverything() {
        val w = passcodeWords(PasscodeShown("Aisha", "abc-123", listOf("crundi"), endsAt = 1_792_245_600_000L), "https://dev.faruhaan.com")
        assertTrue(w.contains("abc-123")); assertTrue(w.contains("https://dev.faruhaan.com"))
    }

    // ─── The add-forward form ───

    @Test fun forwardFormRules() {
        assertTrue(forwardFormErrors("5173", "vite", false).ok)
        assertTrue(forwardFormErrors("5173", "", false).ok)
        assertEquals("A name is required", forwardFormErrors("5173", "", true).name)
        assertEquals("Give the port to forward, 1 to 65535", forwardFormErrors("0", "vite", false).port)
        assertEquals("Give the port to forward, 1 to 65535", forwardFormErrors("70000", "vite", false).port)
        assertEquals("Small letters, digits and hyphens, at most 32", forwardFormErrors("80", "-vite", false).name)
        assertEquals("Small letters, digits and hyphens, at most 32", forwardFormErrors("80", "a".repeat(33), false).name)
        // Capitals are taken as small letters, as the server does.
        assertTrue(forwardFormErrors("80", "Vite", false).ok)
    }

    @Test fun forwardAddressInItsChoice() {
        assertEquals("vite.dev.faruhaan.com", forwardAddress("subdomain", "Vite", "dev.faruhaan.com"))
        assertEquals("/tunnel/vite/", forwardAddress("path", "vite", "dev.faruhaan.com"))
        assertEquals("/tunnel/myapp/", forwardAddress("path", " ", ""))
    }

    @Test fun removeForwardAsks() {
        val a = InfoAsks.removeForward(mv.obitech.crundi.api.model.Forward("docs", 4811))
        assertEquals("Remove docs?", a.title); assertTrue(a.body.contains("4811")); assertTrue(a.danger)
    }

    // ─── The usage chart's read-out ───

    @Test fun usageReadoutLikeTheSpec() {
        // 2026-12-20 15:20 UTC: 20:20 in the Maldives.
        val t = 1_797_780_000_000L
        assertEquals("20 Dec, 20:20", usageReadoutWhen(t, 7 * 86_400_000L, zone))
        assertEquals("20:20", usageReadoutWhen(t, 86_400_000L, zone))
        assertEquals("37%, target 40%", usageReadoutFigures(UsageReadoutRow(UsageMetric.Week, 37, 40)))
    }
}
