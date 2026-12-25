package mv.obitech.crundi.ui.operations

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import mv.obitech.crundi.Servers
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.HomepoolOverview
import mv.obitech.crundi.api.model.HpNetwork
import mv.obitech.crundi.homepool.Homepool
import mv.obitech.crundi.homepool.NodeConfig
import mv.obitech.crundi.homepool.NodePhase
import mv.obitech.crundi.homepool.NodeSnapshot
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListCardRow
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * "Share this phone's connection" (docs/homepool.md, Android): this phone as
 * a home node of the server it is paired with. The node itself (foreground
 * service, notification, network rules) is the core in mv.obitech.crundi.homepool;
 * this is its face on the Homepool tab (the first card of Networks), and the
 * one-line status on the Settings front page.
 */

/** The status in words, as the node's notification says it. */
fun phaseWords(s: NodeSnapshot): String = when (s.phase) {
    NodePhase.CONNECTED -> "Connected"
    NodePhase.CONNECTING -> "Connecting…"
    NodePhase.PAUSED -> "Paused" + (s.pauseReason?.takeIf { it.isNotBlank() }?.let { ": $it" } ?: "")
    NodePhase.STOPPED -> "Stopped"
    NodePhase.REFUSED -> "Refused: the server refused this node key"
}

/** "Sharing: Connected, 120 MB today" for the Settings front page; null when this phone is not a node. */
fun homepoolStatusLine(s: NodeSnapshot): String? {
    if (!s.configured) return null
    val state = when (s.phase) {
        NodePhase.PAUSED -> "Paused" + (s.pauseReason?.takeIf { it.isNotBlank() }?.let { " ($it)" } ?: "")
        NodePhase.REFUSED -> "Refused by the server"
        else -> phaseWords(s)
    }
    return "Sharing this phone: $state, ${Fmt.bytes(s.bytesToday)} today"
}

data class ShareState(
    val snapshot: NodeSnapshot = NodeSnapshot.EMPTY,
    /** This phone has a node key (Homepool.config). */
    val configured: Boolean = snapshot.configured,
    val notificationsOk: Boolean = true,
    val batteryOk: Boolean = true,
    val busy: Boolean = false,
    val error: String? = null,
    /** The server this phone's node belongs to, when it is not the one on screen. */
    val otherServer: String? = null,
    val now: Long = System.currentTimeMillis(),
)

class ShareEvents(
    /** Make this phone a node, in [network] ("" unassigned). Also "Set up again" after a refusal. */
    val onSetUp: suspend (network: String) -> Unit = {},
    val onStart: () -> Unit = {},
    val onStop: () -> Unit = {},
    val onAutoStart: (Boolean) -> Unit = {},
    val onWifiOnly: (Boolean) -> Unit = {},
    val onMobileCap: (Int) -> Unit = {},
    val onNotifications: () -> Unit = {},
    val onBattery: () -> Unit = {},
    val onAppSettings: () -> Unit = {},
    val onOemHelp: () -> Unit = {},
    val onStopSharing: () -> Unit = {},
)

/** This device's card as the Homepool tab shows it: the core's live state, wired to the server. */
@Composable
fun HomepoolShareSection(ov: HomepoolOverview?) {
    val ctx = LocalContext.current
    val app = ctx.applicationContext
    val api = LocalAppServices.current.api
    val host = LocalHost.current
    val scope = rememberCoroutineScope()
    val snap by Homepool.snapshot.collectAsStateWithLifecycle()
    var resumed by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumed++ }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val server = remember { Servers.current(app) }
    val config = remember(snap, resumed) { Homepool.config(app) }
    val notifOk = remember(resumed) { notificationsAllowed(app) }
    val batteryOk = remember(resumed) { ignoringBattery(app) }
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { resumed++; if (!ignoringBattery(app)) requestBatteryExemption(ctx) }

    suspend fun setUp(network: String) {
        val s = server ?: throw ApiException(400, "Pair this phone with a Crundi server first.")
        error = null
        // The phone's node identity is its paired device (docs/homepool.md).
        val key = api.homepool.selfNode(s.id, s.deviceName.ifEmpty { Build.MODEL }, network).node?.key.orEmpty()
        if (key.isEmpty()) throw ApiException(400, "The server did not give this phone a node key.")
        Homepool.setConfig(app, NodeConfig(s.baseUrl.trimEnd('/'), key))
        Homepool.setAutoStart(app, true)
        // As the standalone app: ask for what keeps it running in the background.
        if (!notificationsAllowed(app) && Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        else if (!ignoringBattery(app)) requestBatteryExemption(ctx)
    }

    ShareCard(
        ShareState(
            snap, configured = config != null, notificationsOk = notifOk, batteryOk = batteryOk, busy = busy, error = error,
            otherServer = config?.server?.takeIf { server != null && it.trimEnd('/') != server.baseUrl.trimEnd('/') }?.substringAfter("://"),
        ),
        ShareEvents(
            onSetUp = ::setUp,
            onStart = { Homepool.start(app) },
            onStop = { Homepool.stop(app) },
            onAutoStart = { Homepool.setAutoStart(app, it) },
            onWifiOnly = { Homepool.setWifiOnly(app, it) },
            onMobileCap = { Homepool.setMobileCapMb(app, it) },
            onNotifications = { if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS) },
            onBattery = { requestBatteryExemption(ctx) },
            onAppSettings = { runCatching { ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}"))) } },
            onOemHelp = { host.openExternal("https://dontkillmyapp.com/") },
            onStopSharing = {
                val id = Homepool.config(app)?.nodeId.orEmpty()
                busy = true; error = null
                scope.launch {
                    // Off on the phone whatever the server says; the server's record goes too when it can.
                    Homepool.setConfig(app, null)
                    try { if (id.isNotEmpty() && ov?.nodes?.any { it.id == id } != false) api.homepool.removeNode(id) }
                    catch (e: ApiException) { if (!e.message.contains("No such node")) error = "Stopped on this phone, but the server kept the node: ${errorText(e)}" }
                    finally { busy = false; resumed++ }
                }
            },
        ),
        networks = ov?.own.orEmpty(),
    )
}

/** A node's phase as a dot: connected ok, connecting info, paused warn, refused bad, stopped idle. */
fun phaseDot(p: NodePhase): DsDotKind = when (p) {
    NodePhase.CONNECTED -> DsDotKind.Ok
    NodePhase.CONNECTING -> DsDotKind.Info
    NodePhase.PAUSED -> DsDotKind.Warn
    NodePhase.REFUSED -> DsDotKind.Bad
    NodePhase.STOPPED -> DsDotKind.Idle
}

/**
 * This device as a node, the first card of Networks: its switch in the head (on: running; off: stopped; off and not
 * set up: the switch asks for the network and sets it up), its state, its data today and mobile data as a line of
 * its cap, what the server sees of it, the device's own settings (start at boot, Wi-Fi only, the mobile cap, what
 * keeps it running in the background), its recent activity; "…" holds Set up again and Stop sharing.
 */
@Composable
fun ShareCard(
    state: ShareState, events: ShareEvents = ShareEvents(), networks: List<HpNetwork> = emptyList(),
    askNetwork: Boolean = false, askStop: Boolean = false, startMenu: Boolean = false,
) {
    var pick by remember { mutableStateOf(askNetwork) }
    var confirmStop by remember { mutableStateOf(askStop) }
    var capOpen by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(startMenu) }
    val s = state.snapshot
    val refused = state.configured && s.phase == NodePhase.REFUSED
    val running = state.configured && s.enabled && !refused
    DsListCard(
        "This phone", note = if (state.configured) null else "not shared",
        headEnd = {
            DsSwitch(
                running, { want -> if (!state.configured || refused) { if (want) pick = true } else if (want) events.onStart() else events.onStop() },
                "Share this phone's connection", enabled = !state.busy,
            )
            if (state.configured) Box {
                DsIconButton("more", "This phone: actions", { menu = true }, row = true, open = menu)
                DsActionMenu(
                    menu, { menu = false }, title = "This phone", alignEnd = true,
                    items = dsActs(
                        listOf(
                            DsActItem("Set up again", "refresh", description = "A fresh node key; the old one stops working", why = if (state.busy) "Setting up…" else null) { pick = true },
                            DsActItem("App settings", "settings", onClick = events.onAppSettings),
                            DsActItem("Phone maker's limits", "external-link", onClick = events.onOemHelp),
                        ),
                        listOf(DsActItem("Stop sharing", "x", danger = true) { confirmStop = true }),
                    ),
                )
            }
        },
    ) {
        if (!state.configured) {
            Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3).padding(bottom = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                Text(
                    "Let the server send traffic out through this phone's internet, as a home node. It only dials out; nothing listens on the phone, and only what you grant may use it.",
                    style = DsType.Desc.copy(color = DsColors.T2),
                )
                Row { DsButton(if (state.busy) "Setting up…" else "Share this phone's connection", { pick = true }, icon = "share", busy = state.busy) }
                state.error?.let { DsAlertLine(DsAlertTone.Bad, it) }
            }
        } else {
            DsListCardRow(
                phaseWords(s),
                sub = listOfNotNull(
                    listOfNotNull(s.nodeName, s.networkName?.let { "in $it" }).joinToString(" ").ifEmpty { null },
                    s.networkLabel.takeIf { it.isNotEmpty() && it != "-" }, s.publicIp,
                ).joinToString(" · ").ifEmpty { null },
                lead = { DsStatusDot(phaseDot(s.phase), label = phaseWords(s)) },
                action = if (s.phase == NodePhase.CONNECTED && s.connectedSince > 0) { { Text(dsFigures("up since ", SettingsWhen.at(s.connectedSince, state.now)), style = DsType.Meta) } } else null,
            )
            if (state.otherServer != null) DsAlertLine(DsAlertTone.Warn, "Sharing with ${state.otherServer}, not the server on screen.", Modifier.padding(DsDimens.S2))
            if (refused) DsAlertLine(
                DsAlertTone.Bad, "The server refused this node key: it was removed, switched off or given a new key elsewhere.", Modifier.padding(DsDimens.S2),
                actionLabel = if (state.busy) "Setting up…" else "Set up again", onAction = { pick = true }, actionBusy = state.busy,
            )
            DsKeyValue("Data today", Fmt.bytes(s.bytesToday))
            val mobile = hpMobile(s.mobileBytesToday, s.mobileCapMb)
            if (mobile != null) {
                DsKeyValue("Mobile data", "${Fmt.bytes(s.mobileBytesToday)} of ${Fmt.bytes(s.mobileCapMb * 1_048_576L)}")
                DsMeterLine(Modifier.padding(horizontal = DsDimens.S3).padding(bottom = DsDimens.S2), value = mobile.share, label = mobile.words, tone = if (mobile.share >= 1f) DsColors.Warn else null)
            } else DsKeyValue("Mobile data", Fmt.bytes(s.mobileBytesToday))
            s.server?.let { v ->
                DsKeyValue("The server sees", "${v.slots} slot${if (v.slots == 1) "" else "s"} · ${v.conns} open")
                DsKeyValue("Its count today", "${Fmt.bytes(v.bytesToday)} · ${v.connsToday} connection${if (v.connsToday == 1) "" else "s"}")
                if (v.keys.isNotEmpty()) DsKeyValue("Used by", v.keys.joinToString(", "))
            }
            DsSettingSwitch("Start at boot", s.autoStart, events.onAutoStart, desc = "Starts with the phone and after an update; Android restarts it if it is stopped.")
            DsSettingSwitch("Wi-Fi only", s.wifiOnly, events.onWifiOnly, desc = "Pauses on mobile data.")
            DsSettingRow("Mobile data a day", value = if (s.mobileCapMb > 0) "${s.mobileCapMb} MB" else "No cap", onClick = { capOpen = true })
            PermissionRow("Notifications", state.notificationsOk, "Allowed: the node's status shows", "Blocked: the node's status will not show", events.onNotifications)
            PermissionRow("Battery", state.batteryOk, "Unrestricted: it can run in the background", "Optimised: Android may stop the node", events.onBattery)
            if (s.log.isNotEmpty()) Column(Modifier.padding(DsDimens.S3)) {
                DsFieldLabel("Recent activity")
                DsOutputBox(s.log.takeLast(40).joinToString("\n"), maxHeight = HpDimens.DeviceLogMax)
            }
            state.error?.let { DsAlertLine(DsAlertTone.Bad, it, Modifier.padding(DsDimens.S2)) }
        }
    }
    if (pick) {
        val send = rememberFormSend()
        FormDialog(
            "Share this phone's connection", { pick = false }, send.busy,
            "Which network does this phone belong to? Keys reach it through that network. Not in a network, it carries nothing until you move it.",
        ) { leave -> HpShareForm(networks, leave, send, onDone = { pick = false }, onShare = events.onSetUp) }
    }
    if (capOpen) DsDialog({ capOpen = false }, "Mobile data a day") {
        HpCapForm(s.mobileCapMb, onCancel = { capOpen = false }) { capOpen = false; events.onMobileCap(it) }
    }
    if (confirmStop) DsAsk(
        DsAskSpec(
            "Stop sharing this phone?", confirm = "Stop sharing", danger = true,
            body = "The node stops, its key is forgotten on this phone, and the server removes the node. The slots it carries move to another node, if one is up.",
        ),
        onOk = { confirmStop = false; events.onStopSharing() }, onCancel = { confirmStop = false }, icon = "x",
    )
}

/** What keeps the node running in the background: allowed, or why not and Allow. */
@Composable
private fun PermissionRow(label: String, ok: Boolean, okText: String, badText: String, onAllow: () -> Unit) {
    DsSettingRow(
        label, desc = if (ok) okText else badText,
        control = if (ok) { { DsIcon("check", size = DsDimens.IconRow, tint = DsColors.Ok) } } else { { DsButton("Allow", onAllow, small = true) } },
    )
}

fun notificationsAllowed(ctx: Context): Boolean =
    Build.VERSION.SDK_INT < 33 || ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

fun ignoringBattery(ctx: Context): Boolean =
    runCatching { ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName) }.getOrDefault(true)

/** The system's "let it run in the background" prompt, or its list when the prompt is not there. */
fun requestBatteryExemption(ctx: Context) {
    if (ignoringBattery(ctx)) return
    runCatching {
        @Suppress("BatteryLife")
        ctx.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}")))
    }.onFailure { runCatching { ctx.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } }
}
