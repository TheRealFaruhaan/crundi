package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.HomepoolOverview
import mv.obitech.crundi.api.model.HpBlockUse
import mv.obitech.crundi.api.model.HpKey
import mv.obitech.crundi.api.model.HpKeyStatus
import mv.obitech.crundi.api.model.HpKeyUse
import mv.obitech.crundi.api.model.HpNetwork
import mv.obitech.crundi.api.model.HpNode
import mv.obitech.crundi.api.model.HpNodeInfo
import mv.obitech.crundi.api.model.HpNodeSetup
import mv.obitech.crundi.api.model.HpRequest
import mv.obitech.crundi.api.model.HpUsage
import mv.obitech.crundi.homepool.NodePhase
import mv.obitech.crundi.homepool.NodeSnapshot
import mv.obitech.crundi.homepool.ServerView
import mv.obitech.crundi.ui.ds.DsActionRows
import mv.obitech.crundi.ui.ds.DsAskBody
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.operations.HomepoolEvents
import mv.obitech.crundi.ui.operations.HomepoolScreen
import mv.obitech.crundi.ui.operations.HomepoolState
import mv.obitech.crundi.ui.operations.HpNameForm
import mv.obitech.crundi.ui.operations.HpNodeForm
import mv.obitech.crundi.ui.operations.HpNodeKeyBody
import mv.obitech.crundi.ui.operations.HpSecretBody
import mv.obitech.crundi.ui.operations.HpShown
import mv.obitech.crundi.ui.operations.HpTab
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.ShareCard
import mv.obitech.crundi.ui.operations.ShareState
import mv.obitech.crundi.ui.operations.hpAddActs
import mv.obitech.crundi.ui.operations.hpRefuseAsk
import mv.obitech.crundi.ui.operations.hpRemoveNodeAsk
import mv.obitech.crundi.ui.operations.hpRevokeAsk
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The Homepool tab on the design system (spec 7c, 3.8), on the phone and at 1280: Networks with this phone and a
 * second network, Access (a key's page beside the list), a waiting request, Activity, Add and its forms, the rename
 * and remove questions, empty, failed, an older server (no status, no node info) and none at all.
 */
class HomepoolScreens : ScreenshotTest() {
    private val base: HomepoolOverview = FakeApi.model("homepool")
    private val now = (base.networks.firstOrNull { it.pool != null }?.pool?.checkedAt ?: FixedClock.NOW) + 60_000
    private val mb = 1_048_576L

    /** The fixture, with a second network (a friend's phone on mobile data, near its cap) and keys in each exit state. */
    private val ov: HomepoolOverview = base.copy(
        networks = base.networks + HpNetwork("ali", "Ali's place", live = 1, createdAt = now - 86_400_000L),
        nodes = base.nodes.map { if (it.up) it.copy(connectedAt = now - 2 * 3_600_000L - 14 * 60_000L, slots = 2, streams = 1, usage = HpUsage(bytes = 126 * mb)) else it } + listOf(
            HpNode(
                "n7a1c", "Ali's phone", network = "ali", kind = "crundi-app", up = true, platform = "android", connectedAt = now - 40 * 60_000L, slots = 1, streams = 0,
                info = HpNodeInfo(platform = "android", app = "crundi", network = "Mobile data", publicIp = "198.51.100.23", mobileBytesToday = 412 * mb, mobileCapMb = 500),
                usage = HpUsage(bytes = 412 * mb),
            ),
            HpNode("n9e2b", "Ali's laptop", network = "ali", enabled = false, lastSeenAt = now - 3 * 86_400_000L),
        ),
        keys = base.keys.mapIndexed { i, k ->
            when (i) {
                0 -> k.copy(status = HpKeyStatus(liveCount = 1, egressAvailable = true), usage = HpUsage(bytes = 84 * mb, conns = 31, refused = 0, lastUsedAt = now - 5 * 60_000L), open = 2)
                1 -> k.copy(fallbackToServer = true, status = HpKeyStatus(egressAvailable = true, allowFallback = true, fallbackInUse = true), expiresAt = now + 6 * 86_400_000L)
                else -> k.copy(status = HpKeyStatus(refusal = "no exit is up"), use = k.use ?: blockUse(k))
            }
        } + listOf(
            HpKey("k4c0de", kind = "chat", name = "Scrape the listings", chatId = "a1b2c3d4e5f60718", chatTitle = "Scrape the listings", project = "atlas", networks = listOf("home", "pool"),
                expiresAt = now + 86_400_000L, dailyCapMb = 200, slots = 2, status = HpKeyStatus(egressAvailable = true), usage = HpUsage(bytes = 3 * mb, conns = 4, lastUsedAt = now - 30 * 60_000L),
                use = HpKeyUse(socks = "socks5h://k4c0de:<secret>@127.0.0.1:1080", http = "http://k4c0de:<secret>@127.0.0.1:8118", status = "http://127.0.0.1:8118/status?key=k4c0de")),
            HpKey("k5d1ef", kind = "project", name = "crundi", project = "crundi", networks = listOf("server"), enabled = false, refusal = "off", status = HpKeyStatus()),
        ),
    )

    private fun blockUse(k: HpKey) = HpKeyUse(
        socks = "socks5h://${k.id}:<secret>@127.0.0.1:1080", http = "http://${k.id}:<secret>@127.0.0.1:8118", status = "http://127.0.0.1:8118/status?key=${k.id}",
        login = "user ${k.id}, or ${k.id}@home to pin the Home network", fromDocker = "host.docker.internal instead of 127.0.0.1",
        block = HpBlockUse(any = "socks5h://172.21.0.1:7590", slots = "7591 to 7598, one identity each", status = "http://172.21.0.1:7599/status", from = listOf("homepool"),
            compose = listOf("extra_hosts:", "  - \"homepool:host-gateway\"", "environment:", "  ALL_PROXY: socks5h://homepool:7590")),
    )

    private val sharing = NodeSnapshot.EMPTY.copy(
        phase = NodePhase.CONNECTED, networkLabel = "Wi-Fi", publicIp = "203.0.113.40", connectedSince = now - 2 * 3_600_000L - 14 * 60_000L,
        configured = true, enabled = true, autoStart = true, mobileCapMb = 500, bytesToday = 126_000_000, mobileBytesToday = 104_000_000,
        nodeName = "Pixel 9", networkName = "Home", server = ServerView(conns = 3, slots = 2, bytesToday = 125_800_000, connsToday = 41, keys = listOf("scraper-sim")),
        log = listOf("09:12:03  connected to dev.faruhaan.com", "09:12:04  hello: Pixel 9 in Home", "09:40:51  network changed: Wi-Fi"), serverUrl = "https://dev.faruhaan.com",
    )

    private fun state(o: HomepoolOverview = ov) = HomepoolState(Load.Ready(o), projects = listOf("crundi", "atlas", "insta-scraper"), now = now)
    private val phoneCard: @Composable (HomepoolOverview?) -> Unit = { ShareCard(ShareState(sharing, notificationsOk = true, batteryOk = false, now = now), networks = ov.own) }

    /** No request waiting, so the view opens on Networks. */
    private val answeredOnly = ov.copy(requests = ov.requests.filter { !it.pending })

    // ─── Networks ───

    @Test @Config(qualifiers = "+w412dp-h2600dp") fun networks() = shoot("homepool-ds-networks") { HomepoolScreen(state(answeredOnly), share = phoneCard) }
    @Test @Config(qualifiers = "+w1280dp-h1900dp") fun networksWide() = shoot("homepool-ds-networks-wide") { HomepoolScreen(state(answeredOnly), share = phoneCard) }

    @Test fun notShared() = shoot("homepool-ds-not-shared") {
        HomepoolScreen(state(answeredOnly), share = { ShareCard(ShareState(NodeSnapshot.EMPTY), networks = ov.own) })
    }

    @Test fun refused() = shoot("homepool-ds-refused") {
        HomepoolScreen(state(answeredOnly), share = {
            ShareCard(ShareState(sharing.copy(phase = NodePhase.REFUSED, enabled = false, pauseReason = "node key refused", connectedSince = 0, server = null, log = emptyList()), otherServer = "home.example.net", now = now), networks = ov.own)
        })
    }

    // ─── Access ───

    @Test @Config(qualifiers = "+w412dp-h1200dp") fun access() = shoot("homepool-ds-access") { HomepoolScreen(state(answeredOnly), tab = HpTab.Access) }
    @Test @Config(qualifiers = "+w412dp-h1900dp") fun keyPage() = shoot("homepool-ds-key") { HomepoolScreen(state(answeredOnly), tab = HpTab.Access, openKey = ov.keys[2].id) }
    @Test @Config(qualifiers = "+w412dp-h1400dp") fun chatKeyPage() = shoot("homepool-ds-key-chat") { HomepoolScreen(state(answeredOnly), tab = HpTab.Access, openKey = "k4c0de") }
    @Test @Config(qualifiers = "+w1280dp-h1500dp") fun accessWide() = shoot("homepool-ds-access-wide") { HomepoolScreen(state(answeredOnly), tab = HpTab.Access, openKey = ov.keys[2].id) }

    // ─── Requests ───

    @Test fun requests() = shoot("homepool-ds-requests") { HomepoolScreen(state()) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun requestsWide() = shoot("homepool-ds-requests-wide") { HomepoolScreen(state()) }

    // ─── Activity ───

    @Test @Config(qualifiers = "+w412dp-h1300dp") fun activity() = shoot("homepool-ds-activity") { HomepoolScreen(state(answeredOnly), tab = HpTab.Activity) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun activityWide() = shoot("homepool-ds-activity-wide") { HomepoolScreen(state(answeredOnly), tab = HpTab.Activity) }

    // ─── Add and its forms ───

    @Test fun addMenu() = shoot("homepool-ds-add") { sheet { DsSheetSurface(title = "Add") { DsActionRows(hpAddActs({}, {})) {} } } }
    @Test @Config(qualifiers = "+w412dp-h1700dp") fun addAccess() = shoot("homepool-ds-add-access") { HomepoolScreen(state(answeredOnly), page = "add") }
    @Test @Config(qualifiers = "+w1280dp-h1300dp") fun addAccessWide() = shoot("homepool-ds-add-access-wide") { HomepoolScreen(state(answeredOnly), page = "add") }
    @Test @Config(qualifiers = "+w412dp-h1500dp") fun editAccess() = shoot("homepool-ds-edit-access") { HomepoolScreen(state(answeredOnly), page = "edit:${ov.keys[2].id}") }
    @Test @Config(qualifiers = "+w412dp-h1500dp") fun changeRequest() = shoot("homepool-ds-change") { HomepoolScreen(state(), page = "change:${ov.pending.first().id}") }

    @Test fun addNode() = shoot("homepool-ds-add-node") {
        sheet { DsSheetSurface(title = "Add a node", form = true, dialog = true, description = "For a PC, a friend's line or a box with Docker.") { HpNodeForm(ov.own, {}) { _, _ -> } } }
    }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun addNodeWide() = shoot("homepool-ds-add-node-wide") {
        dialog { DsDialogPanel("Add a node", {}, description = "For a PC, a friend's line or a box with Docker.") { HpNodeForm(ov.own, {}) { _, _ -> } } }
    }

    // ─── Questions ───

    private val ali get() = ov.nodes.first { it.id == "n7a1c" }

    @Test fun rename() = shoot("homepool-ds-rename") { sheet { DsSheetSurface(title = "Rename ${ali.name}", form = true, dialog = true) { HpNameForm("Name", ali.name, "Rename", {}) {} } } }
    @Test fun removeNode() = shoot("homepool-ds-remove") { sheet { DsSheetSurface(title = hpRemoveNodeAsk(ali).title, form = true, dialog = true) { DsAskBody(hpRemoveNodeAsk(ali), {}, {}, icon = "trash") } } }
    @Test fun refuse() = shoot("homepool-ds-refuse") {
        val r = ov.pending.first()
        sheet { DsSheetSurface(title = hpRefuseAsk(r).title, form = true, dialog = true) { DsAskBody(hpRefuseAsk(r), {}, {}, icon = "x") } }
    }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun revokeWide() = shoot("homepool-ds-revoke-wide") {
        dialog { DsDialogPanel(hpRevokeAsk(ov.keys[0]).title, {}, closeButton = false) { DsAskBody(hpRevokeAsk(ov.keys[0]), {}, {}, icon = "trash") } }
    }

    // ─── Shown once ───

    private val aliKey = HpShown.Node("Ali's phone", HpNodeSetup("n7a1c", "hpn_n7a1c.abc", "crundi-homepool://node?s=https%3A%2F%2Fdev.faruhaan.com&k=hpn_n7a1c.abc", "https://dev.faruhaan.com", "docker run -d --name crundi-homepool-node node:22-alpine"))
    /** A low window: the key's page scrolls and Done stays under it. */
    @Test @Config(qualifiers = "+w1280dp-h560dp") fun nodeKeyWide() = shoot("homepool-ds-node-key-1280") {
        dialog { DsDialogPanel("Key for Ali's phone", {}, description = "Shown once.", closeButton = false) { HpNodeKeyBody(aliKey, HomepoolEvents()) } }
    }
    @Test @Config(qualifiers = "+w412dp-h1200dp") fun nodeKey() = shoot("homepool-ds-node-key") {
        sheet {
            DsSheetSurface(title = "Key for Ali's phone", form = true, dialog = true, description = "Shown once.") {
                HpNodeKeyBody(aliKey, HomepoolEvents())
            }
        }
    }
    @Test @Config(qualifiers = "+w1280dp-h1300dp") fun secretWide() = shoot("homepool-ds-secret-wide") {
        dialog { DsDialogPanel("Secret for scraper-sim", {}, description = "Shown once: copy it now.", closeButton = false) { HpSecretBody(HpShown.Secret(ov.keys[2], "hps_3f9a0c2e71d4", ov.keys[2].use), HomepoolEvents()) } }
    }

    // ─── Empty, failed, older ───

    private val empty = HomepoolOverview(networks = listOf(HpNetwork("server", "Server", builtin = true, live = 1)))

    @Test fun emptyNetworks() = shoot("homepool-ds-empty") { HomepoolScreen(state(empty), share = { ShareCard(ShareState(NodeSnapshot.EMPTY)) }) }
    @Test fun emptyAccess() = shoot("homepool-ds-empty-access") { HomepoolScreen(state(empty), tab = HpTab.Access) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun emptyWide() = shoot("homepool-ds-empty-wide") { HomepoolScreen(state(empty), tab = HpTab.Access) }
    @Test fun failed() = shoot("homepool-ds-failed") { HomepoolScreen(HomepoolState(Load.Failed("The server could not be reached."))) }
    @Test fun unsupported() = shoot("homepool-ds-unsupported") { HomepoolScreen(HomepoolState(supported = false)) }

    /** An older server: no exit status on keys, nothing a node says of itself, no word on where a request was answered. */
    private val older = base.copy(
        keys = base.keys.map { it.copy(status = null) },
        nodes = base.nodes.map { it.copy(info = null) },
        requests = base.requests.map { it.copy(decidedBy = "", decidedAt = 0) },
    )

    @Test @Config(qualifiers = "+w412dp-h1400dp") fun olderNetworks() = shoot("homepool-ds-older") { HomepoolScreen(state(older.copy(requests = older.requests.filter { !it.pending }))) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun olderAccess() = shoot("homepool-ds-older-access-wide") { HomepoolScreen(state(older.copy(requests = older.requests.filter { !it.pending })), tab = HpTab.Access, openKey = older.keys[0].id) }

    /** A sheet at the foot of a phone. */
    @Composable private fun sheet(content: @Composable () -> Unit) = DsTheme { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) { content() } }

    /** A dialog in the middle of a wide screen. */
    @Composable private fun dialog(content: @Composable () -> Unit) = DsTheme { Box(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.Center) { content() } }
}
