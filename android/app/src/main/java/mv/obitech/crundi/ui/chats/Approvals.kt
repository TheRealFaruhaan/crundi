package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsScreenBar
import mv.obitech.crundi.ui.ds.DsBreadcrumb
import mv.obitech.crundi.ui.ds.DsCrumb
import mv.obitech.crundi.ui.ds.DsBarMeta
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.theme.DsChatLog
import androidx.compose.foundation.layout.height
import mv.obitech.crundi.ui.components.ownScrollBox
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.ApprovalChoice
import mv.obitech.crundi.api.model.ApprovalItem
import mv.obitech.crundi.api.model.Approvals
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

data class ApprovalsState(
    val approvals: Approvals = Approvals(),
    /** Items whose answer is on its way. */
    val busy: Set<String> = emptySet(),
    val error: String? = null,
)

interface ApprovalsActions {
    fun back() {}
    /** A chat's card: answered in its chat, where the whole request and "always" live. */
    fun openChat(item: ApprovalItem) {}
    fun openSecrets() {}
    /** A collaborator's request. [scope]: once, session, always. */
    fun decide(item: ApprovalItem, approve: Boolean, scope: String = "once") {}
    /** Kid Cru asking the parent (source "kid"): one of the answers it offers. */
    fun answerKid(item: ApprovalItem, choice: String) {}
    /** Cru asking before it acts on its own (source "cru", capability "voice-away"): "yes" or "no". */
    fun answerCru(item: ApprovalItem, choice: String) {}
    /**
     * A chat's homepool request (source "homepool", capability "homepool-in-chat"):
     * approved as asked, or refused. Its limits are set on its card in the chat ([openChat]).
     */
    fun decideHomepool(item: ApprovalItem, approve: Boolean) {}
    /** Off the list: a chat card stays answerable in its chat; anything else is declined. */
    fun dismiss(item: ApprovalItem) {}
    fun clearAll() {}
}

/**
 * The top bar's shield (.appr-panel): secrets, chat cards and collaborator
 * requests in one list under the bar, at most 420dp wide and 70% of the
 * screen high. Tapping outside, or back, closes it.
 */
@Composable
fun ApprovalsDropdown(state: ApprovalsState, actions: ApprovalsActions, onDismiss: () -> Unit, modifier: Modifier = Modifier) {
    // The phone: a sheet titled as the button says (redesign phase 2, 3.11). The list inside keeps its look until its phase.
    if (dsPhone()) {
        DsTheme {
            DsBottomSheet(onDismiss = onDismiss, title = APPROVALS_TITLE) { ApprovalsList(state, actions) }
        }
        return
    }
    BackHandler(onBack = onDismiss)
    // The desktop shell: a panel in the menu's look (--bg2, --line-2, radius 12, the floating shadow) under the top bar's right.
    BoxWithConstraints(modifier.fillMaxSize().clickable(remember { MutableInteractionSource() }, null, onClick = onDismiss)) {
        val shape = DsDimens.ShapeMenu
        Column(
            Modifier.align(Alignment.TopEnd).padding(top = DsDimens.S1, end = DsDimens.S2, start = DsDimens.S2)
                .widthIn(max = CardMaxW).fillMaxWidth().heightIn(max = maxHeight * 0.7f)
                .dsFloatShadow(DsDimens.RCard).clip(shape).background(DsColors.Bg2).border(DsDimens.Hairline, DsColors.Line2, shape)
                .clickable(remember { MutableInteractionSource() }, null) {}
                .ownScrollBox().verticalScroll(rememberScrollState()).padding(DsDimens.S15),
        ) { ApprovalsList(state, actions) }
    }
}

/** The list's one name, as the shield that opens it says. */
private const val APPROVALS_TITLE = "Things waiting on you"

/** The list full screen: where a notification about a request lands. The same list as the dropdown. */
@Composable
fun ApprovalsScreen(state: ApprovalsState, actions: ApprovalsActions, modifier: Modifier = Modifier) {
    DsTheme {
        Column(modifier.fillMaxSize().background(DsColors.Bg0)) {
            DsScreenBar(
                crumbs = {
                    DsIconButton("arrow-left", "Back", actions::back, phone = true)
                    DsBreadcrumb(listOf(DsCrumb(APPROVALS_TITLE)))
                },
                meta = if (state.approvals.items.isEmpty()) null else ({ DsBarMeta { Text("${state.approvals.items.size} to decide") } }),
            )
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(DsDimens.S2)) { ApprovalsList(state, actions) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ApprovalsList(state: ApprovalsState, a: ApprovalsActions) = DsTheme {
    val items = state.approvals.items
    if (state.error != null) DsAlertLine(DsAlertTone.Bad, state.error, Modifier.fillMaxWidth().padding(DsDimens.S1), icon = "alert-triangle")
    if (items.isEmpty()) {
        DsEmpty("Nothing is waiting", icon = "shield", fill = false)
        return@DsTheme
    }
    Row(Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S1, bottom = DsDimens.S1, top = DsDimens.S05), verticalAlignment = Alignment.CenterVertically) {
        Text("${items.size} waiting", style = DsType.Meta, modifier = Modifier.weight(1f))
        DsButton("Clear all", a::clearAll, variant = DsButtonVariant.Ghost, small = true)
    }
    Rule()
    items.forEachIndexed { i, it ->
        val busy = it.id in state.busy
        Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), modifier = Modifier.padding(bottom = DsDimens.S05)) {
                SourcePill(it.source)
                Text(
                    (if (it.name.isNotEmpty()) it.name + ": " else "") + it.title,
                    style = DsType.Label, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                )
            }
            // Words in Geist (a project's name, a reason); only a command, which is code, in mono.
            if (it.project.isNotEmpty()) Detail(it.project, faded = true, code = false)
            val detail = it.command.ifEmpty { it.detail }
            if (detail.isNotEmpty()) Detail(detail.take(1200), code = it.command.isNotEmpty() || (it.source == "collab" && it.kind == "command"))
            // The design system's buttons (phase 3, 3.14): the first yes primary, the other choices default, Dismiss ghost; never a coloured fill or outline.
            FlowRow(Modifier.fillMaxWidth().padding(top = DsDimens.S1), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                when {
                    it.source == "collab" && it.host.isNotEmpty() -> {
                        Act("Allow once", busy, primary = true) { a.decide(it, true, "once") }
                        Act("This session", busy) { a.decide(it, true, "session") }
                        Act("Always", busy) { a.decide(it, true, "always") }
                        Act("Decline", busy) { a.decide(it, false) }
                    }
                    it.source == "collab" && it.kind == "command" -> {
                        Act("Run", busy, primary = true) { a.decide(it, true) }
                        Act("Decline", busy) { a.decide(it, false) }
                    }
                    it.source == "collab" && it.kind == "tool" -> {
                        Act("Allow once", busy, primary = true) { a.decide(it, true, "once") }
                        Act("This session", busy) { a.decide(it, true, "session") }
                        Act("Decline", busy) { a.decide(it, false) }
                    }
                    it.source == "collab" -> {
                        Act("Approve", busy, primary = true) { a.decide(it, true) }
                        Act("Decline", busy) { a.decide(it, false) }
                    }
                    // A chat's card is answered in its chat: Open the chat default small, Dismiss ghost (the homepool item's anatomy, F91).
                    it.source == "chat" -> {
                        val item = it
                        DsButton("Open the chat", { a.openChat(item) }, small = true)
                        DsButton("Dismiss", { a.dismiss(item) }, variant = DsButtonVariant.Ghost, small = true, enabled = !busy)
                    }
                    // A homepool request: its card in the chat sets the limits; here it is approved as asked, or refused.
                    it.source == "homepool" -> {
                        val item = it
                        DsButton("Approve", { a.decideHomepool(item, true) }, variant = DsButtonVariant.Primary, small = true, enabled = !busy)
                        DsButton("Refuse", { a.decideHomepool(item, false) }, small = true, enabled = !busy)
                        DsButton("Open the chat", { a.openChat(item) }, variant = DsButtonVariant.Ghost, small = true)
                    }
                    // Kid Cru asking the parent: each answer the question offers (Allow once, Always allow, No…).
                    it.source == "kid" -> {
                        val item = it
                        item.choices.ifEmpty { listOf(ApprovalChoice("yes", "OK"), ApprovalChoice("no", "No")) }.forEachIndexed { k, c ->
                            Act(c.label.ifEmpty { c.id }, busy, primary = k == 0 && c.id != "no") { a.answerKid(item, c.id) }
                        }
                    }
                    // Cru asking before it acts on its own: Approve or Decline.
                    it.source == "cru" -> {
                        val item = it
                        item.choices.ifEmpty { listOf(ApprovalChoice("yes", "Approve"), ApprovalChoice("no", "Decline")) }.forEachIndexed { k, c ->
                            Act(c.label.ifEmpty { c.id }, busy, primary = k == 0 && c.id != "no") { a.answerCru(item, c.id) }
                        }
                    }
                    else -> Act("Open secrets") { a.openSecrets() }
                }
                // A homepool request's Refuse is its dismissal: no second button for it. A chat's has its own above.
                if (it.source != "homepool" && it.source != "chat") DsButton("Dismiss", { a.dismiss(it) }, variant = DsButtonVariant.Ghost, small = true, enabled = !busy)
            }
        }
        if (i < items.lastIndex) Rule()
    }
}

/** A hairline between the list's items, in --line. */
@Composable
private fun Rule() = Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))

/** What sent it, in sentence case, 12 --t3, no chip (3.14, F91): "Chat", "Homepool", "Secret", "Collaborator", "Kid", "Cru". */
@Composable
private fun SourcePill(source: String) {
    Text(sourceWord(source), style = DsType.Meta, maxLines = 1)
}

/** The source's word as the list shows it. */
internal fun sourceWord(source: String): String = when (source) {
    "chat" -> "Chat"
    "homepool" -> "Homepool"
    "secret" -> "Secret"
    "collab" -> "Collaborator"
    "kid" -> "Kid"
    "cru" -> "Cru"
    else -> source.replaceFirstChar { it.uppercaseChar() }
}

/** .appr-detail: the request on the page's ground (--bg0, radius 8); [code] (a command) in mono, words in Geist. */
@Composable
private fun Detail(text: String, faded: Boolean = false, code: Boolean = true) {
    Box(
        Modifier.fillMaxWidth().padding(vertical = DsDimens.S1).heightIn(max = DetailMaxH).clip(DsDimens.ShapeCtl).background(DsColors.Bg0)
            .ownScrollBox().verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S2, vertical = DsDimens.S1),
    ) {
        val ink = if (faded) DsColors.T3 else DsColors.T2
        Text(text, style = if (code) DsChatLog.CodeText.copy(color = ink) else DsType.Desc.copy(color = ink))
    }
}

/** One of an item's answers: a small button, the first yes primary. */
@Composable
private fun Act(label: String, busy: Boolean = false, primary: Boolean = false, onClick: () -> Unit) {
    DsButton(label, onClick, variant = if (primary) DsButtonVariant.Primary else DsButtonVariant.Default, small = true, enabled = !busy)
}

/** The live list and what its buttons do, shared by the dropdown and the full screen. */
@Composable
private fun rememberApprovals(onLeave: () -> Unit): Pair<ApprovalsState, ApprovalsActions> {
    val nav = LocalNavigator.current
    val api = LocalAppServices.current.api
    val approvals by api.events.approvals.collectAsState(Approvals())
    val latest by rememberUpdatedState(approvals)
    val leave by rememberUpdatedState(onLeave)
    var st by remember { mutableStateOf(ApprovalsState()) }
    val scope = rememberCoroutineScope()
    fun act(id: String?, block: suspend () -> Unit) {
        scope.launch {
            st = st.copy(error = null, busy = if (id != null) st.busy + id else st.busy)
            try { block() } catch (e: Exception) { st = st.copy(error = errorText(e)) }
            if (id != null) st = st.copy(busy = st.busy - id)
        }
    }
    val actions = remember(nav, api) {
        object : ApprovalsActions {
            override fun back() = leave()
            override fun openChat(item: ApprovalItem) { leave(); if (item.sessionId.isNotEmpty()) nav.chat(item.sessionId) }
            override fun openSecrets() { leave(); nav.area(Area.Secrets) }
            override fun decide(item: ApprovalItem, approve: Boolean, scope: String) = act(item.id) { api.approvals.decide(item.id, approve, scope) }
            override fun answerKid(item: ApprovalItem, choice: String) = act(item.id) { api.kid.answer(item.id, choice) }
            override fun answerCru(item: ApprovalItem, choice: String) = act(item.id) { api.voice.ask(item.id, choice) }
            override fun decideHomepool(item: ApprovalItem, approve: Boolean) = act(item.id) { api.homepool.decideFromApprovals(item.id, approve) }
            override fun dismiss(item: ApprovalItem) = act(item.id) { api.approvals.dismiss(listOf(item)) }
            override fun clearAll() = act(null) { api.approvals.dismiss(latest.items) }
        }
    }
    return st.copy(approvals = approvals) to actions
}

/** The dropdown, live: what the shell shows when its shield is tapped. */
@Composable
fun ApprovalsDropdownRoute(onDismiss: () -> Unit) {
    val (st, actions) = rememberApprovals(onDismiss)
    ApprovalsDropdown(st, actions, onDismiss)
}

/** Routes.APPROVALS: the same list full screen, for notifications. */
@Composable
fun ApprovalsRoute() {
    val nav = LocalNavigator.current
    val (st, actions) = rememberApprovals { nav.back() }
    ApprovalsScreen(st, actions)
}

// ─── Its own sizes ───

/** An approval over the chat: its widest. */
private val CardMaxW = 420.dp
/** What is asked for, before it scrolls. */
private val DetailMaxH = 140.dp
