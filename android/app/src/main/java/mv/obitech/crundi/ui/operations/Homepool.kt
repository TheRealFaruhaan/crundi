package mv.obitech.crundi.ui.operations

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.HomepoolApi
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.model.HomepoolOverview
import mv.obitech.crundi.api.model.HpAnswer
import mv.obitech.crundi.api.model.HpKey
import mv.obitech.crundi.api.model.HpKeyInput
import mv.obitech.crundi.api.model.HpKeyUse
import mv.obitech.crundi.api.model.HpLogEntry
import mv.obitech.crundi.api.model.HpNetwork
import mv.obitech.crundi.api.model.HpNode
import mv.obitech.crundi.api.model.HpNodeSetup
import mv.obitech.crundi.api.model.HpRequest
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsFoot
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListPage
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsOutLine
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsStat
import mv.obitech.crundi.ui.ds.DsStatTiles
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsEdge
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalProjectNames
import mv.obitech.crundi.ui.shell.nameOf
import mv.obitech.crundi.ui.shell.projectName
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * The Homepool tab (capability "homepool"; docs/homepool.md; spec 7c, 3.8): the owner's control over the shared exit.
 * The bar: Requests (while one waits, first, with its count), Networks, Access, Activity, and Add. Networks: this
 * device as a node first, then the server, the standalone homepool and each network with its nodes as rows. Access:
 * the keys as rows, each opening its page. A request: a warn card with Approve, Change and Refuse.
 * Activity: the change log. The overview is asked again every 3 s, only while the tab is on screen (PollWhileShown),
 * and written only when it differs.
 */

/** A node key or an access secret just made: shown once, then gone. */
sealed interface HpShown {
    data class Node(val name: String, val setup: HpNodeSetup) : HpShown
    data class Secret(val key: HpKey, val secret: String, val use: HpKeyUse?) : HpShown
}

data class HomepoolState(
    val overview: Load<HomepoolOverview> = Load.Loading,
    /** The server lists the "homepool" capability. */
    val supported: Boolean = true,
    /** Project aliases, for chat and project keys. */
    val projects: List<String> = emptyList(),
    val busy: String? = null,
    val note: Actions.Note? = null,
    val shown: HpShown? = null,
    val now: Long = System.currentTimeMillis(),
    /** Why the last refresh failed, while what is shown is from before it. */
    val stale: String? = null,
)

class HomepoolEvents(
    /** The forms wait for the ones that are suspend: each throws when it was refused. */
    val onAddNetwork: suspend (String) -> Unit = {},
    val onRenameNetwork: suspend (HpNetwork, String) -> Unit = { _, _ -> },
    val onRemoveNetwork: (HpNetwork) -> Unit = {},
    val onPoolBridge: (Boolean) -> Unit = {},
    val onAddNode: suspend (name: String, network: String) -> Unit = { _, _ -> },
    val onRenameNode: suspend (HpNode, String) -> Unit = { _, _ -> },
    val onMoveNode: (HpNode, String) -> Unit = { _, _ -> },
    val onNodeEnabled: (HpNode, Boolean) -> Unit = { _, _ -> },
    val onReissueNode: (HpNode) -> Unit = {},
    val onRemoveNode: (HpNode) -> Unit = {},
    val onAddKey: suspend (HpKeyInput) -> Unit = {},
    val onUpdateKey: suspend (HpKey, HpKeyInput) -> Unit = { _, _ -> },
    val onKeyEnabled: (HpKey, Boolean) -> Unit = { _, _ -> },
    val onReissueKey: (HpKey) -> Unit = {},
    val onRemoveKey: (HpKey) -> Unit = {},
    val onApprove: (HpRequest) -> Unit = {},
    val onApproveWith: suspend (HpRequest, HpKeyInput) -> Unit = { _, _ -> },
    val onRefuse: (HpRequest) -> Unit = {},
    val onCloseShown: () -> Unit = {},
    val onCopy: (label: String, text: String) -> Unit = { _, _ -> },
    val onShare: (label: String, text: String) -> Unit = { _, _ -> },
    val onCloseNote: () -> Unit = {},
    val onRetry: () -> Unit = {},
)

@Composable
fun HomepoolRoute() {
    val app = LocalAppServices.current
    val api = app.api
    val ctx = LocalContext.current
    val clip = LocalClipboardManager.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val supported = HomepoolApi.supported(shell.capabilities)
    val actions = rememberActions()
    var overview by remember { mutableStateOf<Load<HomepoolOverview>>(Load.Loading) }
    var shown by remember { mutableStateOf<HpShown?>(null) }
    var stale by remember { mutableStateOf<String?>(null) }
    var tick by remember { mutableIntStateOf(0) }
    suspend fun fetch() {
        var why: String? = null
        val next = try { Load.Ready(api.homepool.overview()) } catch (e: ApiException) {
            if (overview is Load.Ready) overview.also { why = errorOrUnsupported(e) } else Load.Failed(errorOrUnsupported(e))
        }
        // A poll writes only what differs: the same answer, or the same failure, changes nothing on screen.
        stale = why
        if (next != overview) overview = next
    }
    LaunchedEffect(supported, tick) { if (supported) fetch() }
    PollWhileShown(3_000, supported) { if (supported) fetch() }
    /** Run a change; its answer carries the overview after it. */
    fun change(key: String, done: String?, block: suspend () -> HpAnswer, then: (HpAnswer) -> Unit = {}) =
        actions.run(key, done) { val a = block(); a.overview?.let { overview = Load.Ready(it) }; then(a) }
    /** The same for a form, which waits for it and says itself why it was refused. */
    suspend fun save(done: String?, then: (HpAnswer) -> Unit = {}, block: suspend () -> HpAnswer) {
        val a = block()
        a.overview?.let { overview = Load.Ready(it) }
        then(a)
        if (done != null) actions.note = Actions.Note(done, false)
    }
    val hp = api.homepool
    HomepoolScreen(
        HomepoolState(overview, supported, shell.projects.map { it.alias }, actions.busy, actions.note, shown, System.currentTimeMillis(), stale),
        HomepoolEvents(
            onAddNetwork = { n -> save("Network $n added") { hp.addNetwork(n) } },
            onRenameNetwork = { net, n -> save("Renamed to $n") { hp.renameNetwork(net.id, n) } },
            onRemoveNetwork = { net -> change(net.id, "${net.name} removed", { hp.removeNetwork(net.id) }) },
            onPoolBridge = { on -> change("pool", if (on) "Standalone homepool bridged" else "Standalone homepool off", { hp.setPoolBridge(on) }) },
            onAddNode = { name, net -> save(null, { a -> a.node?.let { shown = HpShown.Node(name, it) } }) { hp.addNode(name, net) } },
            onRenameNode = { n, name -> save("Renamed to $name") { hp.updateNode(n.id, name = name) } },
            onMoveNode = { n, net -> change(n.id, "${n.name} moved", { hp.updateNode(n.id, network = net) }) },
            onNodeEnabled = { n, on -> change(n.id, if (on) "${n.name} switched on" else "${n.name} switched off", { hp.updateNode(n.id, enabled = on) }) },
            onReissueNode = { n -> change(n.id, null, { hp.reissueNode(n.id) }) { a -> a.node?.let { shown = HpShown.Node(n.name, it) } } },
            onRemoveNode = { n -> change(n.id, "${n.name} removed", { hp.removeNode(n.id) }) },
            onAddKey = { k -> save("Access given", { a -> a.key?.takeIf { a.secret.isNotEmpty() }?.let { shown = HpShown.Secret(it, a.secret, a.use) } }) { hp.addKey(k) } },
            onUpdateKey = { k, input -> save("Access saved") { hp.updateKey(k.id, input) } },
            onKeyEnabled = { k, on -> change(k.id, if (on) "${k.name} switched on" else "${k.name} switched off: its connections are cut", { hp.setKeyEnabled(k.id, on) }) },
            onReissueKey = { k -> change(k.id, null, { hp.reissueKey(k.id) }) { a -> a.key?.let { shown = HpShown.Secret(it, a.secret, a.use) } } },
            onRemoveKey = { k -> change(k.id, "${k.name} revoked", { hp.removeKey(k.id) }) },
            onApprove = { r -> change(r.id, "Approved", { hp.decide(r.id, true) }) },
            onApproveWith = { r, input -> save("Approved with changes") { hp.decide(r.id, true, input) } },
            onRefuse = { r -> change(r.id, "Refused", { hp.decide(r.id, false) }) },
            onCloseShown = { shown = null },
            onCopy = { label, text -> clip.setText(AnnotatedString(text)); actions.note = Actions.Note("$label copied", false) },
            onShare = { label, text ->
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
                runCatching { ctx.startActivity(Intent.createChooser(send, "Share $label").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            },
            onCloseNote = actions::clear,
            onRetry = { if (overview !is Load.Ready) overview = Load.Loading; tick++ },
        ),
        share = { ov -> HomepoolShareSection(ov) },
    )
}

/** A page over the views, as a string so it survives a turn: "" none, "add", "edit:<key>", "change:<request>". */
private fun pageOf(kind: String, id: String = "") = if (id.isEmpty()) kind else "$kind:$id"

/**
 * The tab. [tab], [openKey] and [page] are where it starts (the pictures); the person moves on from there. [share]
 * is this device's own card (HomepoolShareSection), first in Networks.
 */
@Composable
fun HomepoolScreen(
    state: HomepoolState,
    events: HomepoolEvents = HomepoolEvents(),
    tab: HpTab? = null,
    share: @Composable (HomepoolOverview?) -> Unit = {},
    openKey: String? = null,
    page: String? = null,
    adding: String? = null,
    phone: Boolean = dsPhone(),
) = DsTheme {
    var chosen by rememberSaveable { mutableStateOf(tab) }
    var open by rememberSaveable { mutableStateOf(openKey) }
    var over by rememberSaveable { mutableStateOf(page.orEmpty()) }
    var add by rememberSaveable { mutableStateOf(adding) }
    val ov = state.overview.valueOrNull
    val pending = ov?.pending?.size ?: 0
    val t = hpTab(chosen, pending, ov?.keys?.isNotEmpty() != false)
    // Decided once, by the first answer: a request that comes later puts its count in the bar and moves nobody.
    if (ov != null && chosen != t) chosen = t
    val openK = open?.let { id -> ov?.keys?.firstOrNull { it.id == id } }
    // What the page changes, as it was when it opened: a poll takes neither it nor what is typed in it away.
    var held by remember(over) { mutableStateOf<HpForm?>(null) }
    if (held == null && ov != null) held = formOf(over, ov)
    val form = held.takeIf { ov != null }
    var changed by remember(over) { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    val leave = { if (changed) asking = true else over = "" }
    BackHandler(enabled = form == null && t == HpTab.Access && openK != null) { open = null }
    BackHandler(enabled = form != null) { leave() }
    if (asking) LeaveAsk(onLeave = { asking = false; over = "" }, onStay = { asking = false })
    Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        val key = openK?.takeIf { t == HpTab.Access }
        val tabs = hpTabs(pending)
        val segment: @Composable (Modifier, Boolean) -> Unit = { m, fill ->
            DsSegmented(
                tabs.map { it.label }, tabs.indexOf(t), { chosen = tabs[it]; over = "" }, m, icons = if (fill) emptyList() else tabs.map { it.icon },
                counts = ov?.let { o -> tabs.map { v -> hpCount(o, v) } }.orEmpty(), fill = fill,
            )
        }
        Column(Modifier.fillMaxSize()) {
            when {
                form != null -> OpenedBar(if (form.request != null) "Requests" else "Access", form.title, leave, phone)
                key != null -> OpenedBar("Access", key.name.ifEmpty { key.id }, { open = null }, phone) { KeyBarActions(key, state.busy == key.id, events, phone) { over = pageOf("edit", key.id) } }
                else -> DsPageBar(
                    "Homepool", phone = phone,
                    left = if (ov == null || phone) null else { { segment(Modifier, false) } },
                    actions = if (ov == null) null else { { AddButton(phone, onPick = { add = it }, onAccess = { over = pageOf("add") }) } },
                )
            }
            // On the phone the views go under the bar, so the bar keeps the tab's name.
            if (phone && ov != null && form == null && key == null) {
                segment(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), true)
            }
            state.note?.let { n ->
                DsAlertLine(if (n.error) DsAlertTone.Bad else DsAlertTone.Done, n.text, Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Close", onAction = events.onCloseNote)
            }
            state.stale?.let {
                DsAlertLine(DsAlertTone.Bad, "Could not refresh the homepool: $it", Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Retry", onAction = events.onRetry)
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                val l = state.overview
                when {
                    !state.supported -> NotLoaded("the homepool", ErrorWords.NOT_SUPPORTED, "homepool", null)
                    l is Load.Loading -> DsLoading()
                    l is Load.Failed -> NotLoaded("the homepool", l.message, "homepool", events.onRetry)
                    ov == null -> {}
                    form != null -> HpKeyFormPage(
                        form.draft, ov, state.projects, form.confirm, phone = phone, onCancel = leave, onChanged = { changed = it },
                        // What was given or changed is in Access.
                        onDone = { over = ""; if (form.key == null) { chosen = HpTab.Access; open = null } },
                        onSave = { input ->
                            when {
                                form.key != null -> events.onUpdateKey(form.key, input)
                                form.request != null -> events.onApproveWith(form.request, input)
                                else -> events.onAddKey(input)
                            }
                        },
                    )
                    t == HpTab.Networks -> NetworksView(ov, state, events, phone, share)
                    t == HpTab.Access -> if (key != null) KeyPage(key, ov, state, events, phone) else AccessList(ov, state, events, phone, onOpen = { open = it }, onEdit = { over = pageOf("edit", it.id) }, onAdd = { over = pageOf("add") })
                    t == HpTab.Requests -> RequestsView(ov, state, events, phone) { over = pageOf("change", it.id) }
                    else -> ActivityView(ov, state.now, phone)
                }
            }
        }
    }
    when (add) {
        "node" -> ov?.let { o ->
            val send = rememberFormSend()
            FormDialog("Add a node", { add = null }, send.busy, "For a PC, a friend's line or a box with Docker. Its key is shown once, with a QR code and a Docker line.") { leave ->
                HpNodeForm(o.own, leave, send, onDone = { add = null }, onAdd = events.onAddNode)
            }
        }
        "network" -> HpNameDialog(
            "Add a network", "", "Add network", { add = null }, placeholder = "Home, Mum's flat, Office",
            description = "Where its nodes are: Home, Ali's place, Office. A friend's line is a network of its own.", onSave = events.onAddNetwork,
        )
    }
    when (val s = state.shown) {
        is HpShown.Node -> DsDialog(events.onCloseShown, "Key for ${s.name}", description = "Shown once. Whoever has it can lend their connection to this server as this node, and nothing else.", closeButton = false) {
            HpNodeKeyBody(s, events)
        }
        is HpShown.Secret -> DsDialog(events.onCloseShown, "Secret for ${s.key.name.ifEmpty { s.key.id }}", description = "Shown once: copy it now. Keep it with the software (its .env or a Crundi secret), never in a file you commit.", closeButton = false) {
            HpSecretBody(s, events)
        }
        null -> {}
    }
}

/** A view's count in the segment: only Requests has one, what waits. */
private fun hpCount(ov: HomepoolOverview, t: HpTab): String? = if (t == HpTab.Requests) ov.pending.size.toString() else null

/** What a page over the views is: its title, its button, its draft, and the key or request it changes. */
private class HpForm(val title: String, val confirm: String, val draft: HpKeyDraft, val key: HpKey? = null, val request: HpRequest? = null)

private fun formOf(page: String, ov: HomepoolOverview): HpForm? {
    val kind = page.substringBefore(':')
    val id = page.substringAfter(':', "")
    return when (kind) {
        "add" -> HpForm("Give access", "Give access", HpKeyDraft())
        "edit" -> ov.keys.firstOrNull { it.id == id }?.let { k -> HpForm("Change ${k.name.ifEmpty { k.id }}", "Save", HpKeyDraft.of(HpKeyInput.of(k), edit = true), key = k) }
        "change" -> ov.requests.firstOrNull { it.id == id && it.pending }?.let { r -> HpForm("Approve with changes", "Approve", HpKeyDraft.of(HpKeyInput.of(r), fromRequest = true), request = r) }
        else -> null
    }
}

/** The bar's Add: a node, a network or access (access opens its page). */
@Composable
private fun AddButton(phone: Boolean, onPick: (String) -> Unit, onAccess: () -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        DsButton("Add", { open = true }, variant = DsButtonVariant.Primary, small = true, icon = "plus", hint = "Add a node, a network or access")
        DsActionMenu(
            open, { open = false }, title = "Add", alignEnd = true, phone = phone,
            items = hpAddActs(onPick, onAccess),
        )
    }
}

/** What Add makes: a node, a network, access. */
internal fun hpAddActs(onPick: (String) -> Unit, onAccess: () -> Unit) = dsActs(
    listOf(
        DsActItem("Node", "server", description = "A PC, a friend's line or a box with Docker") { onPick("node") },
        DsActItem("Network", "network", description = "Where nodes are: Home, Ali's place") { onPick("network") },
        DsActItem("Access", "key", description = "For a chat, a project or software") { onAccess() },
    ),
)

internal fun hpRemoveNetworkAsk(net: HpNetwork) =
    DsAskSpec("Remove ${net.name}?", body = "Its nodes stay, but carry nothing until you put them in another network. Keys lose this network.", confirm = "Remove network", danger = true)

internal fun hpRemoveNodeAsk(n: HpNode) =
    DsAskSpec("Remove ${n.name}?", body = "It disconnects now and its key stops working for good. The slots it carries move to another node, if one is up.", confirm = "Remove node", danger = true)

internal fun hpRevokeAsk(k: HpKey) =
    DsAskSpec("Revoke ${k.name.ifEmpty { k.id }}?", body = "Its open connections end now, its ports close, and it can never be used again.", confirm = "Revoke access", danger = true)

// ─── The summary ───

@Composable
private fun SummaryTiles(ov: HomepoolOverview, columns: Int, modifier: Modifier = Modifier) {
    val s = hpSummary(ov)
    DsStatTiles(
        listOf(
            DsStat("Nodes up", "${s.nodesUp}", "of ${s.nodes}"),
            DsStat("Keys in use", "${s.keysInUse}", "of ${s.keys}"),
            DsStat("Data today", Fmt.bytes(s.bytesToday)),
            DsStat("Waiting for you", "${s.waiting}"),
        ),
        modifier, columns = columns,
    )
}

private fun statsColumns(phone: Boolean) = if (phone) HpDimens.StatsPhone else HpDimens.StatsWide

// ─── Networks ───

@Composable
private fun NetworksView(ov: HomepoolOverview, state: HomepoolState, events: HomepoolEvents, phone: Boolean, share: @Composable (HomepoolOverview?) -> Unit) {
    DsPage(phone = phone) {
        SummaryTiles(ov, statsColumns(phone))
        share(ov)
        Text(
            "Traffic leaves only through a network a key was given. Put each node in the network it really is on: two phones on one home Wi-Fi share one address.",
            style = DsType.Desc.copy(color = DsColors.T2),
        )
        NetCard("Server", "server", DsDotKind.Ok, "always up") { NetWords("This server’s own connection. The default for every key.") }
        ov.pool?.let { PoolCard(it, state.busy == "pool", events) }
        for (net in ov.own) NetworkCard(net, ov.nodes.filter { it.network == net.id }, ov, state, events)
        val loose = ov.nodes.filter { n -> n.network.isEmpty() || ov.networks.none { it.id == n.network } }
        if (loose.isNotEmpty()) DsListCard("Not in a network", note = "carry nothing until you put them in one") { for (n in loose) NodeRow(n, ov, state, events) }
        if (ov.nodes.isEmpty()) DsEmpty(
            "No nodes yet", icon = "network", fill = false,
            body = "Share this phone's connection above, or add a node for a PC, a friend's line or a box running Docker.",
        )
    }
}

/** A network's card: its name, its id, the dot with its word; [end] at the head's other end. */
@Composable
private fun NetCard(name: String, id: String, dot: DsDotKind, word: String, end: (@Composable RowScope.() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) = DsListCard(null) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = DsPlanningDimens.LcardHead).padding(horizontal = DsPlanningDimens.LcardPadH).semantics { heading() },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(name, style = DsType.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            Text(id, style = DsType.Meta.merge(DsType.Figures), maxLines = 1, softWrap = false)
            DsStatusDot(dot)
            Text(word, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, softWrap = false)
        }
        end?.invoke(this)
    }
    content()
}

/** A card's words under its head. */
@Composable
private fun NetWords(text: String, bad: String = "") = Text(
    buildAnnotatedString { append(text); if (bad.isNotEmpty()) withStyle(SpanStyle(color = DsColors.Bad)) { append(" $bad") } },
    style = DsType.Desc.copy(color = DsColors.T2), modifier = Modifier.fillMaxWidth().dsEdge(top = true).padding(horizontal = DsDimens.S3).padding(top = DsDimens.S2, bottom = DsDimens.S3),
)

@Composable
private fun PoolCard(pool: HpNetwork, busy: Boolean, events: HomepoolEvents) {
    val p = pool.pool
    val (dot, word) = when {
        !pool.enabled -> DsDotKind.Idle to "bridge off"
        p?.up == true -> DsDotKind.Ok to "${p.liveCount} node${if (p.liveCount == 1) "" else "s"} up"
        else -> DsDotKind.Warn to "down"
    }
    NetCard(pool.name.ifEmpty { "Standalone homepool" }, pool.id, dot, word, end = { DsSwitch(pool.enabled, events.onPoolBridge, "Use the standalone homepool", enabled = !busy) }) {
        val up = p?.nodes.orEmpty().takeIf { pool.enabled && it.isNotEmpty() }?.let { l -> " Up: " + l.joinToString(", ") { it.name.ifEmpty { it.id } } + "." }.orEmpty()
        NetWords("The standalone homepool (homepool-relay) as it runs today. A key on this network keeps the same slots, so the same identities keep the same home lines.$up", bad = p?.error.orEmpty())
    }
}

@Composable
private fun NetworkCard(net: HpNetwork, nodes: List<HpNode>, ov: HomepoolOverview, state: HomepoolState, events: HomepoolEvents) {
    var menu by remember { mutableStateOf(false) }
    var rename by remember { mutableStateOf(false) }
    var remove by remember { mutableStateOf(false) }
    val busy = state.busy == net.id
    NetCard(net.name, net.id, if (net.live > 0) DsDotKind.Ok else DsDotKind.Idle, "${net.live} up", end = {
        Box {
            DsIconButton("more", "${net.name}: actions", { menu = true }, row = true, open = menu, enabled = !busy)
            DsActionMenu(
                menu, { menu = false }, title = net.name, alignEnd = true,
                items = dsActs(listOf(DsActItem("Rename", "pencil") { rename = true }), listOf(DsActItem("Remove", "trash", danger = true) { remove = true })),
            )
        }
    }) {
        if (nodes.isEmpty()) NetWords("No node in this network yet. Add one, or move one here.")
        for (n in nodes) NodeRow(n, ov, state, events)
    }
    if (rename) HpNameDialog("Rename ${net.name}", net.name, "Rename", { rename = false }) { events.onRenameNetwork(net, it) }
    if (remove) DsAsk(
        hpRemoveNetworkAsk(net),
        onOk = { remove = false; events.onRemoveNetwork(net) }, onCancel = { remove = false }, icon = "trash",
    )
}

/** A node: its dot, name and address; its state, what it is, since when it is up and its slots; its data today, mobile data as a line of its cap; its switch and "…". */
@Composable
internal fun NodeRow(n: HpNode, ov: HomepoolOverview, state: HomepoolState, events: HomepoolEvents) {
    var menu by remember { mutableStateOf(false) }
    var move by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<String?>(null) }
    val busy = state.busy == n.id
    val phone = dsPhone()
    val mobile = nodeMobile(n)
    DsListRow(
        n.name, Modifier.dsEdge(top = true), id = n.info?.publicIp?.ifEmpty { null }, sub = nodeSub(n, state.now), wrap = true,
        lead = { DsStatusDot(nodeDot(n), label = nodeWord(n, state.now)) },
        onClick = { menu = true }, onLongClick = { menu = true }, onClickLabel = "Actions",
        trailing = {
            if (!phone) Text(dsFigures("", Fmt.bytes(nodeBytes(n)), " today"), style = DsType.Meta, maxLines = 1)
            DsSwitch(n.enabled, { events.onNodeEnabled(n, it) }, "${n.name}: on", enabled = !busy)
            Box {
                DsIconButton("more", "${n.name}: actions", { menu = true }, row = true, open = menu)
                DsActionMenu(
                    menu, { menu = false }, title = n.name, alignEnd = true,
                    items = dsActs(
                        listOf(
                            DsActItem("Rename", "pencil", why = if (busy) "Busy" else null) { ask = "rename" },
                            DsActItem("Move to", "move", value = if (n.network.isEmpty()) "None" else ov.networkName(n.network), why = if (busy) "Busy" else null) { move = true },
                            DsActItem("New key", "key", why = if (busy) "Busy" else null) { ask = "key" },
                        ),
                        listOf(DsActItem("Remove", "trash", danger = true) { ask = "remove" }),
                    ),
                )
                DsActionMenu(
                    move, { move = false }, title = "Move ${n.name} to", alignEnd = true,
                    items = dsActs(
                        listOf(DsActItem("Not in a network", "minus", description = "Carries nothing", ticked = n.network.isEmpty()) { events.onMoveNode(n, "") }),
                        ov.own.map { net -> DsActItem(net.name, "network", ticked = net.id == n.network) { events.onMoveNode(n, net.id) } },
                    ),
                )
            }
        },
        more = {
            if (phone) Text(dsFigures("", Fmt.bytes(nodeBytes(n)), " today"), style = DsType.Meta)
            if (mobile != null) Row(Modifier.padding(top = DsDimens.S1), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                val over = DsColors.Bad.takeIf { mobile.share >= 1f }
                DsMeterLine(Modifier.width(HpDimens.MobileW), value = mobile.share, label = mobile.words, tone = over)
                Text(mobile.words, style = if (over == null) DsType.Meta else DsType.Meta.copy(color = over))
            }
        },
    )
    when (ask) {
        "rename" -> HpNameDialog("Rename ${n.name}", n.name, "Rename", { ask = null }) { events.onRenameNode(n, it) }
        "key" -> DsAsk(
            DsAskSpec("New key for ${n.name}?", body = "The old key stops working now and the node disconnects. Set it up again with the new code.", confirm = "Make a new key"),
            onOk = { ask = null; events.onReissueNode(n) }, onCancel = { ask = null }, icon = "key",
        )
        "remove" -> DsAsk(
            hpRemoveNodeAsk(n),
            onOk = { ask = null; events.onRemoveNode(n) }, onCancel = { ask = null }, icon = "trash",
        )
    }
}

// ─── Access ───

@Composable
private fun AccessList(ov: HomepoolOverview, state: HomepoolState, events: HomepoolEvents, phone: Boolean, onOpen: (String) -> Unit, onEdit: (HpKey) -> Unit, onAdd: () -> Unit) {
    val pad = if (phone) Modifier.padding(horizontal = DsDimens.S3) else Modifier
    DsListPage(phone = phone) {
        item(key = "sum") { SummaryTiles(ov, statsColumns(phone), pad.padding(top = if (phone) DsDimens.S3 else 0.dp, bottom = DsDimens.S4)) }
        item(key = "intro") {
            Text(
                "Nothing uses homepool unless you granted it. A chat or a project’s chats use their key through Crundi’s tools; software gets a proxy login, or a port block of its own.",
                style = DsType.Desc.copy(color = DsColors.T2), modifier = pad.padding(bottom = DsDimens.S3),
            )
        }
        if (ov.keys.isEmpty()) item(key = "none") {
            DsEmpty(
                "No access given yet", icon = "key", fill = false,
                body = "So nothing can use homepool. Give access to a chat, a project or a piece of software, or approve a request from a chat.",
                action = "Give access", onAction = onAdd,
            )
        }
        items(ov.keys.size, key = { "k:" + ov.keys[it].id }) { i ->
            val k = ov.keys[i]
            KeyRow(k, ov, state, events, divider = phone, onOpen = { onOpen(k.id) }, onEdit = { onEdit(k) })
        }
    }
}

/** A key: its name and who it is for, through which exit, its slots and its expiry; its data today and when it was last used at the end; "…" Edit, Off, New secret (software), Revoke. */
@Composable
internal fun KeyRow(k: HpKey, ov: HomepoolOverview, state: HomepoolState, events: HomepoolEvents, divider: Boolean, onOpen: () -> Unit, onEdit: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<String?>(null) }
    DsListRow(
        k.name.ifEmpty { k.id }, note = keyWho(k, LocalProjectNames.current::nameOf), sub = keyLine(k, ov, state.now), off = !k.enabled, divider = divider,
        lead = { DsStatusDot(keyDot(k), label = keyState(k).ifEmpty { null }) },
        rt = listOf(dsFigures("", Fmt.bytes(k.usage.bytes), " today"), AnnotatedString(if (k.usage.lastUsedAt > 0) "used " + SettingsWhen.at(k.usage.lastUsedAt, state.now) else "never used")),
        onClick = onOpen, onLongClick = { menu = true }, onClickLabel = "Open",
        trailing = {
            Box {
                DsIconButton("more", "${k.name}: actions", { menu = true }, row = true, open = menu)
                DsActionMenu(menu, { menu = false }, title = k.name.ifEmpty { k.id }, alignEnd = true, items = keyActs(k, state.busy == k.id, events, onEdit) { ask = it })
            }
        },
    )
    KeyAsks(k, ask, events) { ask = null }
}

/** A key's page's bar: Edit (its icon alone on the phone), and "…" with the rest. */
@Composable
private fun KeyBarActions(k: HpKey, busy: Boolean, events: HomepoolEvents, phone: Boolean, onEdit: () -> Unit) {
    var menu by remember(k.id) { mutableStateOf(false) }
    var ask by remember(k.id) { mutableStateOf<String?>(null) }
    if (phone) DsIconButton("pencil", "Edit", onEdit, enabled = !busy, phone = true)
    else DsButton("Edit", onEdit, variant = DsButtonVariant.Ghost, small = true, icon = "pencil", enabled = !busy)
    Box {
        DsIconButton("more", "More for ${k.name.ifEmpty { k.id }}", { menu = true }, open = menu, phone = phone)
        DsActionMenu(menu, { menu = false }, title = k.name.ifEmpty { k.id }, alignEnd = true, items = keyActs(k, busy, events, onEdit) { ask = it })
    }
    KeyAsks(k, ask, events) { ask = null }
}

/** A key's actions, the same in its row's "…" and on its page. */
private fun keyActs(k: HpKey, busy: Boolean, events: HomepoolEvents, onEdit: () -> Unit, onAsk: (String) -> Unit) = dsActs(
    listOfNotNull(
        DsActItem("Edit", "pencil", why = if (busy) "Busy" else null) { onEdit() },
        if (k.enabled) DsActItem("Off", "pause", description = "Its connections are cut at once", why = if (busy) "Busy" else null) { events.onKeyEnabled(k, false) }
        else DsActItem("On", "play", why = if (busy) "Busy" else null) { events.onKeyEnabled(k, true) },
        if (k.kind == "software") DsActItem("New secret", "key", why = if (busy) "Busy" else null) { onAsk("secret") } else null,
    ),
    listOf(DsActItem("Revoke", "trash", danger = true) { onAsk("revoke") }),
)

@Composable
private fun KeyAsks(k: HpKey, ask: String?, events: HomepoolEvents, onClose: () -> Unit) {
    when (ask) {
        "secret" -> DsAsk(
            DsAskSpec("New secret for ${k.name}?", body = "The present secret stops working at once. The new one is shown once.", confirm = "Make a new secret"),
            onOk = { onClose(); events.onReissueKey(k) }, onCancel = onClose, icon = "key",
        )
        "revoke" -> DsAsk(
            hpRevokeAsk(k),
            onOk = { onClose(); events.onRemoveKey(k) }, onCancel = onClose, icon = "trash",
        )
    }
}

/**
 * A key's page, as the web's: its name, who it is for and its exit now, with its switch; a key and value card; what a
 * chat's or a project's is for; How to use it, folded for those (Crundi gives the chat its key itself); the slots in use.
 */
@Composable
private fun KeyPage(k: HpKey, ov: HomepoolOverview, state: HomepoolState, events: HomepoolEvents, phone: Boolean) {
    val software = k.kind == "software"
    val word = keyState(k)
    DsPage(phone = phone) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            DsStatusDot(keyDot(k))
            Column(Modifier.weight(1f)) {
                Text(k.name.ifEmpty { k.id }, style = DsType.PhTitlePhone, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                Text(keyWho(k, LocalProjectNames.current::nameOf) + if (word.isEmpty()) "" else " · exit $word", style = DsType.Desc)
            }
            DsSwitch(k.enabled, { events.onKeyEnabled(k, it) }, if (k.enabled) "Switch off: its connections are cut at once" else "Switch on", enabled = state.busy != k.id)
        }
        DsListCard(null) {
            DsKeyValue("For", keyWho(k, LocalProjectNames.current::nameOf), mono = false)
            DsKeyValue("Networks", k.networks.joinToString(", ") { ov.networkName(it) }.ifEmpty { "none" }, mono = false)
            // An older server sends no status: no exit word to show.
            if (word.isNotEmpty()) DsKeyValue("Exit now", word + if (k.enabled && k.status?.fallbackInUse == true) " (no home exit is up)" else "", mono = false)
            DsKeyValue("Falls back", if (k.fallbackToServer) "To the server, when none of its networks is up" else "No: with no exit up it is refused", mono = false)
            DsKeyValue("Slots", "${k.slots}")
            val ends = k.expiresAt ?: 0
            DsKeyValue("Expires", if (ends > 0) SettingsWhen.at(ends, state.now) + (if (ends <= state.now) ", expired" else "") else "Never", mono = ends > 0)
            DsKeyValue("Data cap", if (k.dailyCapMb > 0) "${k.dailyCapMb} MB a day" else "None", mono = k.dailyCapMb > 0)
            DsKeyValue("Today", "${Fmt.bytes(k.usage.bytes)} · ${k.usage.conns} connection${if (k.usage.conns == 1) "" else "s"} · ${k.usage.refused} refused" + if (k.open > 0) " · ${k.open} open now" else "")
            DsKeyValue("Last used", SettingsWhen.at(k.usage.lastUsedAt, state.now).ifEmpty { "Never" }, mono = k.usage.lastUsedAt > 0)
            if (software && k.portBlock) {
                DsKeyValue("Port block", k.ports?.let { p -> "${p.base}-${p.base + k.slots}, status ${p.status}" } ?: "Waiting for ports", mono = k.ports != null)
                DsKeyValue("Only from", k.allowFrom.joinToString(", "))
            }
            if (k.createdAt > 0) DsKeyValue("Given", SettingsWhen.at(k.createdAt, state.now) + if (k.createdBy.isNotEmpty()) " by ${k.createdBy}" else "", mono = false)
        }
        if (!software) Column {
            DsSectionHead("What it is for")
            Text(keyPurpose(k, LocalProjectNames.current::nameOf), style = DsType.Desc.copy(color = DsColors.T2))
        }
        k.use?.let { use ->
            var lines by rememberSaveable(k.id) { mutableStateOf(software) }
            Column {
                DsSectionHead("How to use it", folded = !lines, onToggle = { lines = !lines })
                if (lines) HpUseLines(use, events, software)
            }
        }
        val slots = k.status?.slots.orEmpty()
        if (slots.isNotEmpty()) SettingsPart("Slots in use", count = "${slots.size}") {
            DsListCard(null) { for (b in slots) DsKeyValue("Slot ${b.slot}", ov.nodeName(b.node) + SettingsWhen.at(SettingsWhen.ms(b.boundAt), state.now).let { if (it.isEmpty()) "" else ", since $it" }, mono = false) }
        }
    }
}

/** The lines to use a key, each with Copy; the port block's under them. */
@Composable
fun HpUseLines(use: HpKeyUse, events: HomepoolEvents, software: Boolean = true) {
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        DsListCard(null) {
            if (use.login.isNotEmpty()) DsKeyValue("Login", use.login, mono = false)
            if (use.socks.isNotEmpty()) DsKeyValue("SOCKS5", use.socks, copy = true)
            if (use.http.isNotEmpty()) DsKeyValue("HTTP proxy", use.http, copy = true)
            if (use.status.isNotEmpty()) DsKeyValue("Status", use.status, copy = true)
            if (use.fromDocker.isNotEmpty()) DsKeyValue("From a container", use.fromDocker, mono = false)
        }
        if (software) Text("The software checks the status before it starts. Its password is the key’s secret, shown once when it was made; New secret gives another.", style = DsType.Desc.copy(color = DsColors.T2))
        use.block?.let { b ->
            SettingsPart("Port block, no login") {
                DsListCard(null) {
                    if (b.any.isNotEmpty()) DsKeyValue("Any slot", b.any, copy = true)
                    if (b.slots.isNotEmpty()) DsKeyValue("Slots", b.slots)
                    if (b.status.isNotEmpty()) DsKeyValue("Status", b.status, copy = true)
                    if (b.from.isNotEmpty()) DsKeyValue("Only from", b.from.joinToString(", "))
                }
                if (b.compose.isNotEmpty()) {
                    Text("For docker compose:", style = DsType.Desc.copy(color = DsColors.T2))
                    DsOutputBox(b.compose.joinToString("\n"), maxHeight = HpDimens.ComposeMax, follow = false)
                }
            }
        }
    }
}

// ─── Requests ───

/**
 * Where and when a request was answered (capability "homepool-in-chat"): in its
 * chat, here, or in "Things waiting on you"; the web's says the same.
 * A request answered on an older server says only when. With the clock, which stays true while the page stands.
 */
internal fun answeredWhere(r: HpRequest, now: Long): String {
    if (r.pending) return ""
    val where = when (r.decidedBy) { "chat" -> " in the chat"; "settings" -> " here"; "approvals" -> " in Things waiting on you"; else -> "" }
    if (where.isEmpty() && r.decidedAt <= 0) return ""
    return ". " + answerWord(r) + where + (if (r.decidedAt > 0) ", " + SettingsWhen.at(r.decidedAt, now) else "")
}

private fun answerWord(r: HpRequest) = if (r.status == "approved") "Approved" else "Refused"

private fun requestTitle(r: HpRequest) = hpKindWord(r.kind) + if (r.name.isNotEmpty()) " “${r.name}”" else ""

@Composable
private fun requestFrom(r: HpRequest, now: Long) =
    "From " + (if (r.chatTitle.isNotEmpty()) "the chat " else "") + chatName(r.chatTitle, r.chatId) + (if (r.project.isNotEmpty()) " in ${projectName(r.project)}" else "") + (if (r.createdAt > 0) ", at " + SettingsWhen.at(r.createdAt, now) else "")

@Composable
private fun RequestsView(ov: HomepoolOverview, state: HomepoolState, events: HomepoolEvents, phone: Boolean, onChange: (HpRequest) -> Unit) {
    DsPage(phone = phone) {
        SummaryTiles(ov, statsColumns(phone))
        for (r in ov.pending) RequestCard(r, ov, state, events) { onChange(r) }
    }
}

/** A request waiting, as the web's: what it is and that it waits, over a hairline; from whom, when, through what; why; Approve, Change…, Refuse. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun RequestCard(r: HpRequest, ov: HomepoolOverview, state: HomepoolState, events: HomepoolEvents, startAsk: Boolean = false, onChange: () -> Unit) {
    val busy = state.busy == r.id
    var refuse by remember(r.id) { mutableStateOf(startAsk) }
    val through = r.networks.joinToString(", ") { ov.networkName(it) }
    DsListCard(requestTitle(r), warn = true, icon = "bell", note = "waiting for you") {
        Column(
            Modifier.fillMaxWidth().dsEdge(top = true).padding(horizontal = DsDimens.S3).padding(top = DsDimens.S2, bottom = DsDimens.S3),
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Text(requestFrom(r, state.now) + if (through.isNotEmpty()) ". Through $through" else "", style = DsType.Desc.copy(color = DsColors.T2))
            if (r.reason.isNotEmpty()) Text(r.reason, style = DsType.Control)
            FlowRow(Modifier.padding(top = DsDimens.S1), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsButton("Approve", { events.onApprove(r) }, small = true, icon = "check", enabled = !busy, busy = busy)
                DsButton("Change\u2026", onChange, small = true, icon = "pencil", enabled = !busy)
                DsButton("Refuse", { refuse = true }, variant = DsButtonVariant.Danger, small = true, icon = "x", enabled = !busy)
            }
        }
    }
    if (refuse) DsAsk(hpRefuseAsk(r), onOk = { refuse = false; events.onRefuse(r) }, onCancel = { refuse = false }, icon = "x")
}

internal fun hpRefuseAsk(r: HpRequest) = DsAskSpec(
    "Refuse ${requestTitle(r)}?", confirm = "Refuse", danger = true,
    body = "Nothing is made, and " + chatName(r.chatTitle, r.chatId) + " is told it was refused. It can ask again.",
)

/** An answered request: what it asked; from whom, and where and when it was answered, in one line; the answer at the end. */
@Composable
private fun AnsweredRow(r: HpRequest, now: Long, divider: Boolean) = DsListRow(
    requestTitle(r), divider = divider, sub = requestFrom(r, now) + answeredWhere(r, now),
    lead = { DsStatusDot(if (r.status == "approved") DsDotKind.Ok else DsDotKind.Idle) }, rt = listOf(AnnotatedString(answerWord(r))),
)

// ─── Activity ───

/**
 * A log line in words, with names for the ids it carries ([project]: a project's name by its alias). What an entry does
 * not say is left out ("A node connected", "Network removed"), never "null" or a gap. The web's logWords.
 */
fun logWords(e: HpLogEntry, ov: HomepoolOverview, project: (String) -> String = { it }): String {
    val f = e.fields.filterValues { it.isNotEmpty() }
    val node = f["node"]?.let { ov.nodeName(it) }
    val n = node ?: "A node"
    val nd = if (node == null) "A node" else "Node $node"
    val key = f["key"]?.let { ov.keyName(it) }
    val k = "Access" + if (key == null) "" else " $key"
    val net = f["network"]?.let { ov.networkName(it) }
    val nw = "Network" + if (net == null) "" else " $net"
    return when (e.what) {
        "network-added" -> "$nw added"
        "network-renamed" -> "$nw renamed"
        "network-removed" -> "Network " + (f["network"]?.let { "$it " } ?: "") + "removed"
        "node-added" -> "$nd added" + if (net == null) "" else " to $net"
        "node-up" -> "$n connected"
        "node-down" -> "$n disconnected"
        "node-moved" -> "$n moved" + (f["from"]?.let { " from ${ov.networkName(it)}" } ?: "") + " to " + (f["to"]?.let { ov.networkName(it) } ?: "no network")
        "node-enabled" -> "$n switched on"
        "node-disabled" -> "$n switched off"
        "node-key-reissued" -> "$n given a new key"
        "node-removed" -> "$nd removed"
        "key-added" -> "$k granted" + (f["by"]?.let { " by $it" } ?: "") + (f["networks"]?.let { l -> " through " + l.split(", ").joinToString(", ") { ov.networkName(it) } } ?: "")
        "key-changed" -> "$k changed"
        "key-reissued" -> "$k given a new secret"
        "key-revoked" -> "$k revoked"
        "browser-revoked" -> "Access to the PC browser taken back"
        "request" -> "A chat" + (f["project"]?.let { " in ${project(it)}" } ?: "") + " asked for ${f["kind"] ?: "chat"} access"
        "request-approved" -> "Request approved" + (key?.let { ": $it" } ?: "")
        "request-refused" -> "Request refused"
        "settings-changed" -> "Settings changed"
        "refused-login" -> "Refused a proxy login" + (f["user"]?.let { " as $it" } ?: "") + (f["from"]?.let { " from $it" } ?: "")
        else -> e.what.ifEmpty { "an event" }.replace('-', ' ').replaceFirstChar { it.uppercase() } + if (f.isNotEmpty()) " (" + f.entries.joinToString(", ") { "${it.key} ${it.value}" } + ")" else ""
    }
}

/** The log as an output box's lines, newest first: the time, then the words; a refused login in --bad. */
fun hpLogLines(ov: HomepoolOverview, now: Long, project: (String) -> String = { it }): List<DsOutLine> = ov.entries.map { e ->
    DsOutLine(AnnotatedString(SettingsWhen.at(e.at, now) + "  " + logWords(e, ov, project)), bad = e.what == "refused-login")
}

/** The requests answered (where and when), then the change log, newest first. */
@Composable
private fun ActivityView(ov: HomepoolOverview, now: Long, phone: Boolean) {
    val answered = ov.requests.filter { !it.pending }
    DsPage(phone = phone) {
        SummaryTiles(ov, statsColumns(phone))
        if (answered.isNotEmpty()) Column {
            DsSectionHead("Requests", count = "${answered.size}")
            answered.forEachIndexed { i, r -> AnsweredRow(r, now, divider = i < answered.lastIndex) }
        }
        Column {
            DsSectionHead("Changes", count = "${ov.entries.size}")
            DsOutputBox(hpLogLines(ov, now, LocalProjectNames.current::nameOf), follow = false, empty = "Nothing yet. Every grant and every change is written here.")
        }
    }
}

// ─── Shown once ───

/** A node's key, shown once: the QR code and its code, or the key where the server has no public address; the Docker line. */
@Composable
fun HpNodeKeyBody(s: HpShown.Node, events: HomepoolEvents) {
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        if (s.setup.code.isNotEmpty()) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) { QrCode(s.setup.code, size = HpDimens.Qr, description = "The node's code as a QR code") }
            HpCopyBlock("Code: scan or paste it in the Crundi or Homepool Node app", s.setup.code, events, share = true)
        } else {
            DsAlertLine(DsAlertTone.Warn, "This server has no public address set, so there is no code: give the node the server's address and this key.")
            HpCopyBlock("Node key", s.setup.key, events, share = true)
        }
        HpCopyBlock("Or on any machine with Docker", s.setup.docker, events, share = true)
        DoneFoot(events.onCloseShown)
    }
}

/** An access secret, shown once, with the lines to use it. */
@Composable
fun HpSecretBody(s: HpShown.Secret, events: HomepoolEvents) {
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        HpCopyBlock("Login", "user: ${s.key.id}\npassword: ${s.secret}", events)
        s.use?.let { HpUseLines(it, events) }
        DoneFoot(events.onCloseShown)
    }
}

/** The foot of what is shown once. */
@Composable
private fun DoneFoot(onDone: () -> Unit) = DsFoot { DsButton("Done", onDone, it, variant = DsButtonVariant.Primary) }

/** A label, Share where asked, and the text in an output box with its Copy. */
@Composable
fun HpCopyBlock(label: String, text: String, events: HomepoolEvents, share: Boolean = false) {
    if (text.isEmpty()) return
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            DsFieldLabel(label, Modifier.weight(1f))
            if (share) DsIconButton("share", "Share: $label", { events.onShare(label, text) }, row = true)
        }
        DsOutputBox(text, follow = false, maxHeight = HpDimens.ComposeMax)
    }
}

