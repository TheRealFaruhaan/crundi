package mv.obitech.crundi.ui.chats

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
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.ApprovalChoice
import mv.obitech.crundi.api.model.ApprovalItem
import mv.obitech.crundi.api.model.Approvals
import mv.obitech.crundi.ui.components.BadgeKind
import mv.obitech.crundi.ui.components.Banner
import mv.obitech.crundi.ui.components.CrundiDivider
import mv.obitech.crundi.ui.components.TopBar
import mv.obitech.crundi.ui.components.errorText
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.Dimens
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
            DsBottomSheet(onDismiss = onDismiss, title = "Things waiting on you") { ApprovalsList(state, actions) }
        }
        return
    }
    BackHandler(onBack = onDismiss)
    // The desktop shell: a panel in the menu's look (--bg2, --line-2, radius 12, the floating shadow) under the top bar's right.
    BoxWithConstraints(modifier.fillMaxSize().clickable(remember { MutableInteractionSource() }, null, onClick = onDismiss)) {
        val shape = DsDimens.ShapeMenu
        Column(
            Modifier.align(Alignment.TopEnd).padding(top = 4.dp, end = 8.dp, start = 8.dp)
                .widthIn(max = 420.dp).fillMaxWidth().heightIn(max = maxHeight * 0.7f)
                .shadow(12.dp, shape).clip(shape).background(DsColors.Bg2).border(Dimens.Hairline, DsColors.Line2, shape)
                .clickable(remember { MutableInteractionSource() }, null) {}
                .ownScrollBox().verticalScroll(rememberScrollState()).padding(6.dp),
        ) { ApprovalsList(state, actions) }
    }
}

/** "Waiting on you" full screen: where a notification about a request lands. The same list as the dropdown. */
@Composable
fun ApprovalsScreen(state: ApprovalsState, actions: ApprovalsActions, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize().background(CrundiColors.BgPrimary)) {
        TopBar("Waiting on you", subtitle = if (state.approvals.items.isEmpty()) null else "${state.approvals.items.size} to decide", onBack = actions::back)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(8.dp)) { ApprovalsList(state, actions) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ApprovalsList(state: ApprovalsState, a: ApprovalsActions) {
    val items = state.approvals.items
    if (state.error != null) Banner(state.error, Modifier.fillMaxWidth().padding(4.dp), kind = BadgeKind.Bad, icon = "alert-triangle")
    if (items.isEmpty()) {
        Text("Nothing is waiting.", style = CrundiType.Small.copy(color = CrundiColors.TextMuted), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(14.dp))
        return
    }
    Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 4.dp, bottom = 6.dp, top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${items.size} waiting", style = CrundiType.Meta.copy(fontFamily = CrundiType.Sans, fontSize = 11.5.sp), modifier = Modifier.weight(1f))
        SmallAct("Clear all", CrundiColors.TextSecondary, onClick = a::clearAll)
    }
    CrundiDivider()
    items.forEachIndexed { i, it ->
        val busy = it.id in state.busy
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 9.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(bottom = 3.dp)) {
                SourcePill(it.source)
                Text(
                    (if (it.name.isNotEmpty()) it.name + " — " else "") + it.title,
                    style = CrundiType.Small.copy(fontSize = 13.sp, color = CrundiColors.TextPrimary), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                )
            }
            // Words in Geist (a project's name, a reason); only a command, which is code, in mono.
            if (it.project.isNotEmpty()) Detail(it.project, faded = true, code = false)
            val detail = it.command.ifEmpty { it.detail }
            if (detail.isNotEmpty()) Detail(detail.take(1200), code = it.command.isNotEmpty() || (it.source == "collab" && it.kind == "command"))
            FlowRow(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                when {
                    it.source == "collab" && it.host.isNotEmpty() -> {
                        SmallAct("Allow once", CrundiColors.Green, busy) { a.decide(it, true, "once") }
                        SmallAct("This session", CrundiColors.Green, busy) { a.decide(it, true, "session") }
                        SmallAct("Always", CrundiColors.Green, busy) { a.decide(it, true, "always") }
                        SmallAct("Decline", CrundiColors.Red, busy) { a.decide(it, false) }
                    }
                    it.source == "collab" && it.kind == "command" -> {
                        SmallAct("Run", CrundiColors.Green, busy) { a.decide(it, true) }
                        SmallAct("Decline", CrundiColors.Red, busy) { a.decide(it, false) }
                    }
                    it.source == "collab" && it.kind == "tool" -> {
                        SmallAct("Allow once", CrundiColors.Green, busy) { a.decide(it, true, "once") }
                        SmallAct("This session", CrundiColors.Green, busy) { a.decide(it, true, "session") }
                        SmallAct("Decline", CrundiColors.Red, busy) { a.decide(it, false) }
                    }
                    it.source == "collab" -> {
                        SmallAct("Approve", CrundiColors.Green, busy) { a.decide(it, true) }
                        SmallAct("Decline", CrundiColors.Red, busy) { a.decide(it, false) }
                    }
                    // A chat's card is answered in its chat: Open the chat default small, Dismiss ghost (the homepool item's anatomy, F91).
                    it.source == "chat" -> {
                        val item = it
                        DsTheme {
                            DsButton("Open the chat", { a.openChat(item) }, small = true)
                            DsButton("Dismiss", { a.dismiss(item) }, variant = DsButtonVariant.Ghost, small = true, enabled = !busy)
                        }
                    }
                    // A homepool request: its card in the chat sets the limits; here it is approved as asked, or refused.
                    // The design system's buttons (phase 3, 3.14): Approve primary, Refuse default, Open the chat ghost; never a coloured fill or outline.
                    it.source == "homepool" -> {
                        val item = it
                        DsTheme {
                            DsButton("Approve", { a.decideHomepool(item, true) }, variant = DsButtonVariant.Primary, small = true, enabled = !busy)
                            DsButton("Refuse", { a.decideHomepool(item, false) }, small = true, enabled = !busy)
                            DsButton("Open the chat", { a.openChat(item) }, variant = DsButtonVariant.Ghost, small = true)
                        }
                    }
                    // Kid Cru asking the parent: each answer the question offers (Allow once, Always allow, No…).
                    it.source == "kid" -> {
                        val item = it
                        for (c in item.choices.ifEmpty { listOf(ApprovalChoice("yes", "OK"), ApprovalChoice("no", "No")) }) {
                            SmallAct(c.label.ifEmpty { c.id }, if (c.id == "no") CrundiColors.Red else CrundiColors.Green, busy) { a.answerKid(item, c.id) }
                        }
                    }
                    // Cru asking before it acts on its own: Approve or Decline.
                    it.source == "cru" -> {
                        val item = it
                        for (c in item.choices.ifEmpty { listOf(ApprovalChoice("yes", "Approve"), ApprovalChoice("no", "Decline")) }) {
                            SmallAct(c.label.ifEmpty { c.id }, if (c.id == "no") CrundiColors.Red else CrundiColors.Green, busy) { a.answerCru(item, c.id) }
                        }
                    }
                    else -> SmallAct("Open secrets", CrundiColors.AccentHover) { a.openSecrets() }
                }
                // A homepool request's Refuse is its dismissal: no second button for it. A chat's has its own above.
                if (it.source != "homepool" && it.source != "chat") SmallAct("Dismiss", CrundiColors.TextMuted, busy, grow = false) { a.dismiss(it) }
            }
        }
        if (i < items.lastIndex) CrundiDivider()
    }
}

/** .appr-src: chat (accent), secret (yellow), collab (sky), homepool (as chat: it comes from one). */
@Composable
private fun SourcePill(source: String) {
    // A homepool request is drawn in the design system's way (3.14): its kind in sentence case, 12 --t3, no chip.
    // A chat's card the same way (F91): "Chat".
    if (source == "homepool" || source == "chat") { DsTheme { Text(if (source == "chat") "Chat" else "Homepool", style = DsType.Meta, maxLines = 1) }; return }
    val c = when (source) { "secret" -> CrundiColors.Yellow; "collab" -> CrundiColors.Sky; "chat", "homepool" -> CrundiColors.AccentHover; "kid" -> CrundiColors.Ask; "cru" -> CrundiColors.AccentHover; else -> CrundiColors.TextMuted }
    val b = when (source) { "secret" -> CrundiColors.Yellow; "collab" -> CrundiColors.Sky; "chat", "homepool" -> CrundiColors.Accent; "kid" -> CrundiColors.Ask; "cru" -> CrundiColors.AccentHover; else -> CrundiColors.Border }
    Text(
        source.uppercase(), style = CrundiType.Meta.copy(fontFamily = CrundiType.Sans, fontSize = 9.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp, color = c),
        modifier = Modifier.clip(RoundedCornerShape(99.dp)).border(Dimens.Hairline, b, RoundedCornerShape(99.dp)).padding(horizontal = 6.dp, vertical = 1.dp),
    )
}

/** .appr-detail: the request on the darker ground; [code] (a command) in monospace, words in Geist. */
@Composable
private fun Detail(text: String, faded: Boolean = false, code: Boolean = true) {
    Box(
        Modifier.fillMaxWidth().padding(vertical = 4.dp).heightIn(max = 140.dp).clip(Dimens.ShapeSm).background(CrundiColors.BgPrimary)
            .ownScrollBox().verticalScroll(rememberScrollState()).padding(horizontal = 7.dp, vertical = 5.dp),
    ) {
        val ink = CrundiColors.TextSecondary.copy(alpha = if (faded) 0.7f else 1f)
        Text(text, style = if (code) CrundiType.Code.copy(fontSize = 11.sp, color = ink) else DsType.Desc.copy(color = ink))
    }
}

/** .appr-acts button: small, bordered, tinted by what it does. */
@Composable
private fun SmallAct(label: String, tint: Color, busy: Boolean = false, grow: Boolean = true, onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 34.dp).widthIn(min = if (grow) 92.dp else 0.dp).clip(Dimens.ShapeSm).background(CrundiColors.BgPrimary)
            .border(Dimens.Hairline, if (tint == CrundiColors.TextMuted || tint == CrundiColors.TextSecondary) CrundiColors.Border else tint.copy(alpha = 0.55f), Dimens.ShapeSm)
            .clickable(enabled = !busy, onClick = onClick).padding(horizontal = 10.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, style = CrundiType.Small.copy(fontSize = 12.sp, color = if (busy) CrundiColors.TextMuted else tint), maxLines = 1) }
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
