package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.ui.shell.names
import mv.obitech.crundi.ui.shell.nameOf
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.HomepoolOverview
import mv.obitech.crundi.api.model.HpKey
import mv.obitech.crundi.api.model.HpKeyInput
import mv.obitech.crundi.api.model.HpKeyStatus
import mv.obitech.crundi.api.model.HpNetwork
import mv.obitech.crundi.api.model.HpNode
import mv.obitech.crundi.api.model.HpNodeInfo
import mv.obitech.crundi.api.model.HpRequest
import mv.obitech.crundi.api.model.HpUsage
import mv.obitech.crundi.ui.ds.DsDotKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId

/** The Homepool tab's rules (spec 7c, 3.8): its views, the summary, exit states, a node's lines, the exact expiry, the access form. */
class HomepoolModelTest {
    private val zone = ZoneId.of("Indian/Maldives")
    private val now = 1_797_114_900_000L // 13 Dec 2026, 03:35 in Malé

    private val ov = HomepoolOverview(
        networks = listOf(HpNetwork("server", "Server", builtin = true), HpNetwork("pool", "Standalone homepool", builtin = true), HpNetwork("home", "Home", live = 1)),
        nodes = listOf(
            HpNode("n1", "box", network = "home", up = true, connectedAt = now - 2 * 3_600_000L - 14 * 60_000L, slots = 2, streams = 1, usage = HpUsage(bytes = 5_000)),
            HpNode("n2", "phone", network = "home", up = true, info = HpNodeInfo(paused = true, pauseReason = "Wi-Fi only", publicIp = "203.0.113.4", network = "Wi-Fi", platform = "android", mobileBytesToday = 250L * 1_048_576, mobileCapMb = 500)),
            HpNode("n3", "off", enabled = false),
        ),
        keys = listOf(
            HpKey("k1", name = "a", usage = HpUsage(bytes = 1_000), status = HpKeyStatus(egressAvailable = true)),
            HpKey("k2", name = "b", usage = HpUsage(bytes = 2_000), refusal = "expired", status = HpKeyStatus()),
        ),
        requests = listOf(HpRequest("r1"), HpRequest("r2", status = "refused")),
    )

    @Test fun requestsComeFirstOnlyWhileOneWaits() {
        assertEquals(listOf(HpTab.Requests, HpTab.Networks, HpTab.Access, HpTab.Activity), hpTabs(1))
        assertEquals(listOf(HpTab.Networks, HpTab.Access, HpTab.Activity), hpTabs(0))
        assertEquals(HpTab.Requests, hpTab(null, 2))
        assertEquals(HpTab.Networks, hpTab(null, 0))
        assertEquals(HpTab.Activity, hpTab(HpTab.Activity, 3))
        // The last one answered: on to Access, where its key now is; refused with none given, to Networks.
        assertEquals(HpTab.Access, hpTab(HpTab.Requests, 0))
        assertEquals(HpTab.Networks, hpTab(HpTab.Requests, 0, keys = false))
    }

    @Test fun theSummaryCountsUpNodesKeysInUseDataAndWaiting() {
        assertEquals(HpSummary(nodesUp = 1, nodes = 3, keysInUse = 1, keys = ov.keys.size, bytesToday = 3_000, waiting = 1), hpSummary(ov))
    }

    @Test fun aKeyHasThreeExitStatesAndNoneFromAnOlderServer() {
        val k = HpKey("k")
        assertEquals(HpExit.Up, keyExit(k.copy(status = HpKeyStatus(egressAvailable = true))))
        assertEquals(HpExit.Server, keyExit(k.copy(status = HpKeyStatus(egressAvailable = true, fallbackInUse = true))))
        assertEquals(HpExit.None, keyExit(k.copy(status = HpKeyStatus(refusal = "no exit is up"))))
        assertNull(keyExit(k))
        assertEquals("up", keyState(k.copy(status = HpKeyStatus(egressAvailable = true))))
        assertEquals("using the server", keyState(k.copy(status = HpKeyStatus(egressAvailable = true, fallbackInUse = true))))
        assertEquals("none", keyState(k.copy(status = HpKeyStatus())))
        assertEquals("none, expired", keyState(k.copy(refusal = "expired")))
        assertEquals("off", keyState(k.copy(enabled = false, refusal = "off")))
        assertEquals("", keyState(k))
        assertEquals(DsDotKind.Idle, keyDot(k.copy(enabled = false)))
        assertEquals(DsDotKind.Warn, keyDot(k.copy(status = HpKeyStatus(egressAvailable = true, fallbackInUse = true))))
    }

    @Test fun whatAKeyIsFor() {
        assertTrue(keyPurpose(HpKey("k", kind = "chat", chatTitle = "Scrape", project = "atlas")).startsWith("Only the chat “Scrape” leaves through it, with the MCP tools homepool_proxy and homepool_fetch. Nothing to copy"))
        assertTrue(keyPurpose(HpKey("k", kind = "project", project = "atlas")).startsWith("Every chat of atlas leaves through it"))
        assertEquals("", keyPurpose(HpKey("k", kind = "software")))
        assertEquals("Chat: chat a1b2c3d4", keyWho(HpKey("k", kind = "chat", chatId = "a1b2c3d4e5f6")))
        assertEquals("Through Home · up · 2 slots · no expiry", keyLine(HpKey("k", networks = listOf("home"), slots = 2, status = HpKeyStatus(egressAvailable = true)), ov, now))
        assertEquals("Through no network · off · 1 slot · no expiry", keyLine(HpKey("k", enabled = false, networks = emptyList(), slots = 1), ov, now))
    }

    @Test fun aNodesDotAndLines() {
        val (box, phone, off) = ov.nodes
        assertEquals(DsDotKind.Ok, nodeDot(box))
        assertEquals(DsDotKind.Warn, nodeDot(phone))
        assertEquals(DsDotKind.Idle, nodeDot(off))
        assertEquals(DsDotKind.Idle, nodeDot(off.copy(enabled = true)))
        assertTrue(nodeSub(box, now), Regex("Connected · Standalone node · up since .*\\d\\d:\\d\\d · 1 open · 2 slots").matches(nodeSub(box, now)))
        assertEquals("Switched off · Standalone node · ${hpSlots(off.slots)}", nodeSub(off, now))
        assertTrue(nodeSub(phone, now), nodeSub(phone, now).startsWith("Paused: Wi-Fi only · Standalone node, android · Wi-Fi"))
        assertEquals("Never connected", nodeWord(off.copy(enabled = true), now))
    }

    @Test fun mobileDataIsALineOfItsCap() {
        val m = nodeMobile(ov.nodes[1])!!
        assertEquals(0.5f, m.share, 0.001f)
        assertEquals("Mobile 250 MB of 500 MB", m.words)
        assertNull(nodeMobile(ov.nodes[0]))
        assertEquals(1f, hpMobile(900L * 1_048_576, 500)!!.share, 0f)
        assertTrue(hpMobile(900L * 1_048_576, 500)!!.words.endsWith(", over its cap"))
        assertNull(hpMobile(10, 0))
    }

    @Test fun anExactExpiryGoesBothWays() {
        val v = hpWhenValue(now, zone)
        assertEquals("2026-12-13T03:35", v)
        assertEquals(now, hpWhenMs(v, zone))
        assertEquals("", hpWhenValue(null, zone))
        assertNull(hpWhenMs("", zone))
        assertNull(hpWhenMs("not a day", zone))
        assertEquals("2026-12-20T03:35", hpQuick(7, now, zone))
        assertEquals("", hpQuick(0, now, zone))
        assertEquals("expires 20 Dec, 03:35", hpExpires(now + 7 * 86_400_000L, now, zone))
        assertEquals("expired 03:35", hpExpires(now, now, zone))
        assertEquals("no expiry", hpExpires(null, now, zone))
    }

    @Test fun theAccessFormKeepsAPortBlockForSoftwareAndTheNetworksInOrder() {
        val d = HpKeyDraft(kind = "project", project = "atlas", networks = setOf("home", "server", "gone"), block = true, from = "homepool, loopback", expires = "2026-12-20T03:35", cap = "200", slots = "40")
        val k = d.toInput(ov, zone)
        assertEquals(listOf("server", "home", "gone"), k.networks)
        assertFalse(k.portBlock)
        assertEquals(emptyList<String>(), k.allowFrom)
        assertEquals(now + 7 * 86_400_000L, k.expiresAt)
        assertEquals(200, k.dailyCapMb)
        assertEquals(32, k.slots)
        val s = d.copy(kind = "software", name = "scraper").toInput(ov, zone)
        assertTrue(s.portBlock)
        assertEquals(listOf("homepool", "loopback"), s.allowFrom)
        assertEquals("", s.project)
    }

    @Test fun theAccessFormSaysWhatIsMissing() {
        // Each under its own row (N23: software without a name was refused with no word).
        assertEquals(mapOf("nets" to "Pick at least one network"), HpKeyDraft(networks = emptySet(), name = "x").problems(now))
        assertEquals(mapOf("name" to "Name the software"), HpKeyDraft().problems(now))
        assertEquals(mapOf("chat" to "Give the chat’s id"), HpKeyDraft(kind = "chat").problems(now))
        assertEquals(mapOf("project" to "Pick the project"), HpKeyDraft(kind = "project").problems(now))
        assertEquals(emptyMap<String, String>(), HpKeyDraft(name = "scraper").problems(now))
        val past = HpKeyDraft(name = "scraper", expires = "2026-12-12T09:00")
        assertEquals(setOf("expires"), past.problems(now, zone = zone).keys)
        // Editing a key that expired: what it had already is not asked again.
        assertEquals(emptyMap<String, String>(), past.problems(now, was = past.expires, zone = zone))
    }

    @Test fun aKeysKindIsFixedOnceMadeAndARequestsChatStaysItsOwn() {
        val k = HpKeyInput(kind = "chat", chatId = "c1", project = "atlas", expiresAt = now)
        val edit = HpKeyDraft.of(k, edit = true, zone = zone)
        assertTrue(edit.kindFixed)
        assertTrue(edit.whoFixed)
        assertEquals("2026-12-13T03:35", edit.expires)
        val change = HpKeyDraft.of(HpKeyInput.of(HpRequest("r", chatId = "c1", project = "atlas", kind = "software", name = "s")), fromRequest = true)
        assertFalse(change.kindFixed)
        assertTrue(change.whoFixed)
        assertEquals("homepool", HpKeyDraft.of(HpKeyInput()).from)
    }

    @Test fun aRefusedLoginIsMarkedInTheLog() {
        val o = ov.copy(log = listOf(
            buildJsonObject { put("at", JsonPrimitive(now)); put("what", JsonPrimitive("refused-login")); put("user", JsonPrimitive("kdead")) },
            buildJsonObject { put("at", JsonPrimitive(now - 60_000)); put("what", JsonPrimitive("node-up")); put("node", JsonPrimitive("n1")) },
        ))
        val lines = hpLogLines(o, now)
        assertTrue(lines[0].bad)
        assertTrue(lines[0].text.text.endsWith("Refused a proxy login as kdead"))
        assertFalse(lines[1].bad)
        assertTrue(lines[1].text.text.endsWith("box connected"))
    }

    /** The web's words, the same on both: a node with no network, and the PC browser's access taken back. */
    @Test fun theLogSaysWhereANodeWentAndTheBrowserIsTakenBack() {
        fun entry(what: String, vararg f: Pair<String, String>) = ov.copy(log = listOf(buildJsonObject { put("at", JsonPrimitive(now)); put("what", JsonPrimitive(what)); f.forEach { (k, v) -> put(k, JsonPrimitive(v)) } })).entries[0]
        assertEquals("box moved from Home to no network", logWords(entry("node-moved", "node" to "n1", "from" to "home", "to" to ""), ov))
        assertEquals("box moved to Home", logWords(entry("node-moved", "node" to "n1", "from" to "", "to" to "home"), ov))
        // What a line does not carry, or a node without a name, is never "null" or a gap.
        assertEquals("Network renamed", logWords(entry("network-renamed"), ov))
        assertEquals("Network removed", logWords(entry("network-removed"), ov))
        assertEquals("A node disconnected", logWords(entry("node-down"), ov))
        assertEquals("Access changed", logWords(entry("key-changed"), ov))
        assertEquals("An event (node n1)", logWords(entry("", "node" to "n1"), ov))
        assertEquals("A chat in Crundi asked for chat access", logWords(entry("request", "project" to "crundi"), ov) { "Crundi" })
        assertEquals("n9 disconnected", logWords(entry("node-down", "node" to "n9"), ov.copy(nodes = ov.nodes + ov.nodes.first().copy(id = "n9", name = ""))))
        assertEquals("Access to the PC browser taken back", logWords(entry("browser-revoked"), ov))
    }

    @Test fun anOverviewWithoutTheNewFieldsIsRead() {
        val o = CrundiJson.decodeFromString(HomepoolOverview.serializer(), """{"networks":[{"id":"server"}],"nodes":[{"id":"n1","up":true}],"keys":[{"id":"k1"}]}""")
        assertNull(keyExit(o.keys[0]))
        assertNull(nodeMobile(o.nodes[0]))
        assertEquals(HpSummary(1, 1, 1, 1, 0, 0), hpSummary(o))
    }

    /** A project is called by its name, never its alias; one no longer here by the alias kept of it. */
    @Test fun aProjectIsCalledByItsName() {
        val names = listOf(mv.obitech.crundi.ui.shell.ProjectSummary("harbour", "Harbour Watch", "/p")).names()
        assertEquals("Harbour Watch", names.nameOf("harbour")); assertEquals("Harbour Watch", names.nameOf("Harbour")); assertEquals("gone", names.nameOf("gone"))
        assertEquals("Project: every chat of Harbour Watch", keyWho(HpKey("k", kind = "project", project = "harbour"), names::nameOf))
        assertTrue(keyPurpose(HpKey("k", kind = "project", project = "harbour"), names::nameOf).startsWith("Every chat of Harbour Watch leaves"))
    }
}
