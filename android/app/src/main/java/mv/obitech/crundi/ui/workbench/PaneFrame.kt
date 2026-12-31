package mv.obitech.crundi.ui.workbench

import mv.obitech.crundi.ui.ds.DsIcon
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.Alignment
import mv.obitech.crundi.ui.planning.FactoryPaneMenuItems
import mv.obitech.crundi.ui.planning.FactoryPaneSheetRows
import mv.obitech.crundi.ui.planning.FactoryPaneTools
import mv.obitech.crundi.ui.chats.ChatHeads
import mv.obitech.crundi.ui.chats.ChatSheetBus
import mv.obitech.crundi.ui.chats.ChatSheet
import mv.obitech.crundi.ui.chats.ChatAskBus
import mv.obitech.crundi.ui.chats.ChatAsk
import mv.obitech.crundi.ui.chats.ChatAgentsList
import mv.obitech.crundi.ui.chats.ChatAgentsButton
import mv.obitech.crundi.ui.chats.ChatAgentsPopover
import mv.obitech.crundi.ui.chats.ChatIcons
import mv.obitech.crundi.ui.chats.ChatIconPicker
import mv.obitech.crundi.ui.chats.chatRunsOnLine
import mv.obitech.crundi.ui.chats.chatCostWords
import mv.obitech.crundi.ui.chats.chatSendKeysFolded
import mv.obitech.crundi.ui.chats.chatSessionWords
import mv.obitech.crundi.ui.chats.ENTER_SENDS_WORDS
import mv.obitech.crundi.ui.panels.WidgetPaneBadge
import mv.obitech.crundi.ui.panels.WidgetPaneMenuItems
import mv.obitech.crundi.ui.panels.WidgetPaneMoveRows
import mv.obitech.crundi.ui.panels.WidgetPaneSheetRows
import mv.obitech.crundi.ui.ds.DsContextMeter
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.api.model.Pane
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.ui.chats.ChatAside
import mv.obitech.crundi.ui.chats.ChatAsideBus
import mv.obitech.crundi.ui.chats.ChatSecretPreauth
import mv.obitech.crundi.ui.chats.ChatSecretsBus
import mv.obitech.crundi.ui.chats.TitleBy
import mv.obitech.crundi.ui.chats.rememberChatGrants
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsMenuValue
import mv.obitech.crundi.ui.ds.DsPanelFold
import mv.obitech.crundi.ui.ds.DsPanelFrame
import mv.obitech.crundi.ui.ds.DsPanelHeader
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.ds.DsPlanPill
import mv.obitech.crundi.ui.ds.DsPlanStatus
import mv.obitech.crundi.ui.ds.DsSheetInfo
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.dsPlanStatus
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/** What a pane's header can do. Everything defaults to nothing, so a test or a kind that lacks one just leaves it out. */
interface PaneActions {
    fun rename(v: PaneView) {}
    fun close(v: PaneView) {}
    fun full(v: PaneView, on: Boolean) {}
    fun font(v: PaneView, delta: Int) {}
    fun bubble(v: PaneView) {}
    fun plan(v: PaneView) {}
    fun split(v: PaneView, dir: Mosaic.Dir) {}
    fun move(v: PaneView, by: Int) {}
    /** Whether there is a column to move [v] into, [by] -1 (left) or 1 (right): none at an edge or on its own. */
    fun canMove(v: PaneView, by: Int): Boolean = true
    fun refresh(v: PaneView) {}
    /** mode: resume (as it was), compact (resume, then summarise), new (a fresh conversation in the same pane). */
    fun resume(v: PaneView, mode: String = "resume") {}
    fun focus(v: PaneView) {}
    /** Pin size and position, or unpin: [size] is the pane's size now on a tablet, null on the phone (the pin keeps its place only). */
    fun pin(v: PaneView, size: Pin?) {}
    /** "Let Claude name it": the person's title given back. */
    fun letClaudeName(v: PaneView) {}
    /** A Notes pane back to its list of pages. */
    fun pages(v: PaneView) {}
    /** "Bring changes back" from the PC a chat or terminal runs on. */
    fun bringBack(v: PaneView) {}
    /** Drag to reorder: this pane trades places with the pane [onto]. */
    fun dropOn(v: PaneView, onto: String) {}
    object None : PaneActions
}

/** How long a two-step Close waits for its second press (the web's CLOSE_ARM_MS). */
private const val CLOSE_ARM_MS = 3000L

/** What a pane's header says (the build spec's 3.6 table): its icon, title, kind, state, and what its Close is called in the sheet. */
@Immutable
data class PaneHead(
    val icon: String,
    val title: String,
    val kind: String?,
    val state: DsPanelState?,
    val closeLabel: String,
    /**
     * Close takes two presses (chats, terminals and parked panes, which go for good): the header's button says
     * "Sure?" first, the sheet's row "Tap again to close the chat" (or the terminal: [closeAgain]).
     */
    val closeTwoStep: Boolean,
)

/** A worktree's chat in its project's workbench: the branch beside the title, mono, muted (next-4.md E). */
@Composable
internal fun PaneBranch(branch: String) {
    Row(Modifier.widthIn(max = DsDimens.WtTagMax), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        DsIcon("git-branch", size = DsDimens.IconSm, tint = DsColors.T3)
        Text(branch, style = DsType.Meta.copy(color = DsColors.T3, fontFamily = DsType.Mono), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Why a pane is parked, in the words the web's header uses (parkedWhy). */
fun parkedWhy(reason: String?): String = when (reason) {
    "idle" -> "Closed while idle"
    "manual" -> "Closed"
    else -> "Closed when Crundi restarted"
}

/**
 * A chat's or terminal's state as a dot and a word (Q4, Q12): needs input and
 * waiting amber, working green and live, running green and still, exited a
 * grey dot and "Exited", parked hollow (its kind says why). Panels have none.
 */
fun paneState(v: PaneView): DsPanelState? = when {
    v.kind == PaneKind.Parked -> DsPanelState(DsDotKind.Parked)
    v.kind != PaneKind.Chat && v.kind != PaneKind.Terminal -> null
    v.exited -> DsPanelState(DsDotKind.Idle, "Exited")
    // What it waits on (3.2.6), no timer while it lasts: "Needs input" when on the owner, "Waiting" on a task or the limit.
    v.kind == PaneKind.Chat && v.pane?.waitingOn != null -> DsPanelState(DsDotKind.Warn, v.pane?.waitingOn?.stateWord ?: "Waiting")
    v.state == AgentState.NeedsInput -> DsPanelState(DsDotKind.Warn, "Needs input")
    // "Working 0:42" (D15): the timer from the server's workingSince, when it sends one.
    v.state == AgentState.Working -> DsPanelState(DsDotKind.Ok, "Working", live = true, since = v.pane?.workingSince ?: 0)
    v.state == AgentState.Waiting -> DsPanelState(DsDotKind.Warn, "Waiting")
    // Idle: the still green dot alone, no word (Q12, the web's liveState).
    else -> DsPanelState(DsDotKind.Ok, null, say = "Running")
}

/**
 * The header of each kind of pane, as 3.6's table. The kind of a chat or a
 * terminal, as the web's (C2): "Chat" or "Terminal", then whose chat it is
 * (a collaborator's, on the owner's screen: [owner]), "Factory" for a run's
 * Director, and the PC it runs on, or that the PC is offline.
 */
fun paneHead(v: PaneView, owner: Boolean = true): PaneHead {
    val p = v.pane
    val pc = p?.runsOn
    fun onPc(kind: String) = buildList {
        add(kind)
        if (kind == "Chat" && owner && p?.collaborator != null) add(p.collaborator.name.ifEmpty { "Collaborator" })
        if (kind == "Chat" && p?.factory?.role == "manager") add("Factory")
        if (pc != null) {
            add(pc.name.ifEmpty { "PC" })
            if (!pc.online) add("PC offline")
        }
    }.joinToString(" · ")
    return when (v.kind) {
        // The chat's own icon in the icon slot when it has one (3.13), else its kind's.
        PaneKind.Chat -> PaneHead(paneIcon(p, "message-square"), v.title, onPc("Chat"), paneState(v), "Close chat", true)
        PaneKind.Terminal -> PaneHead(paneIcon(p, "terminal"), v.title, onPc("Terminal"), paneState(v), "Close terminal", true)
        // Parked, it keeps its icon (3.13: the parked panel's header too).
        PaneKind.Parked -> PaneHead(paneIcon(p, if (v.parkedAs == PaneKind.Chat) "message-square" else "terminal"), v.title, parkedWhy(v.pane?.reason), paneState(v), "Close this pane for good", true)
        PaneKind.Pending -> PaneHead("plus", "New panel", null, null, "Remove", false)
        // A widget pane; with no widget yet, its chooser (the web's headHtmlWidgetPick).
        PaneKind.Panel -> if (!v.key.startsWith("w:widget-") && v.cell?.data?.get("widgetId").isNullOrEmpty()) PaneHead("grid", "Choose a widget", null, null, "Close panel", false)
        else PaneHead("grid", v.title, "Widget", null, "Close widget", false)
        // The Factory panel while a run goes (7a 3.6): the run, its dot and timer, from the pane's body.
        PaneKind.Factory -> mv.obitech.crundi.ui.planning.factoryPaneHead(v.key) ?: PaneHead(v.kind.icon, v.title, null, null, "Close panel", false)
        else -> PaneHead(v.kind.icon, v.title, null, null, "Close panel", false)
    }
}

/** A chat's or terminal's icon (3.13) when it has one the set draws, else [kind]'s own. */
internal fun paneIcon(p: Pane?, kind: String): String = p?.icon?.name?.takeIf { ChatIcons.known(it) } ?: kind

/**
 * One pane in the design system's panel (DsPanelFrame): --bg1 with a hairline
 * border, --line-2 when it is the pane in use, radius 12; on the phone
 * frameless on --bg0. Full screen is frameless on --bg0 everywhere. The
 * header is the system's (PaneHeader, in DsTheme); the body keeps the app's
 * own theme until its phase, so nothing inside changes.
 *
 * [pinned] is the Pin's state, [fontScale] the text size the header shows,
 * and [iconModifier] makes the header's icon the drag handle.
 */
@Composable
fun PaneFrame(
    v: PaneView,
    actions: PaneActions,
    modifier: Modifier = Modifier,
    focused: Boolean = false,
    full: Boolean = false,
    pinned: Boolean = false,
    fontScale: Float = 1f,
    iconModifier: Modifier = Modifier,
    /** Draw the header row: the phone's workbench leaves it out (Issue 5), its strip's active chip carries "…" and Close. */
    header: Boolean = true,
    body: @Composable ColumnScope.() -> Unit,
) {
    val phone = dsPhone()
    var size by remember { mutableStateOf(IntSize.Zero) }
    val density = LocalDensity.current
    val inner: @Composable () -> Unit = {
        Column(Modifier.fillMaxSize()) {
            if (header) DsTheme {
                PaneHeader(
                    v, actions, full = full, pinned = pinned, phone = phone, iconModifier = iconModifier, fontScale = fontScale,
                    // On a tablet the pin keeps the size the pane has now; on the phone only its place.
                    sizeNow = { if (phone || size == IntSize.Zero) null else with(density) { Pin(size.width.toDp().value, size.height.toDp().value) } },
                )
            }
            Column(Modifier.fillMaxWidth().weight(1f), content = body)
        }
    }
    // One frame for both: full screen is the frameless --bg0 form (the phone's), so the body inside is the
    // same composition going full screen and back, never built again.
    // Its size in its place in the layout is what a pin keeps, not the whole screen's.
    DsPanelFrame(modifier.onSizeChanged { if (!full) size = it }, focused = focused, phone = phone || full) { inner() }
}

/**
 * The pane header (DsPanelHeader): the kind's icon (the drag handle), the
 * title (tap to rename a chat or terminal), the pencil when the person named
 * it, the kind, the state; then the pane's own buttons, "…", Pin, Full
 * screen and Close, folding into "…" by the pane's own width. Close takes two
 * presses for a chat, a terminal or a parked pane: the button says "Sure?"
 * for 3 s (the sheet's Close row says "Tap again to close …" instead).
 *
 * On the phone it is "…" and Close only, and "…" opens the pane's sheet with
 * everything as rows.
 */
@Composable
fun PaneHeader(
    v: PaneView,
    actions: PaneActions,
    full: Boolean = false,
    pinned: Boolean = false,
    phone: Boolean = dsPhone(),
    iconModifier: Modifier = Modifier,
    fontScale: Float = 1f,
    sizeNow: () -> Pin? = { null },
) {
    val owner = LocalAppServices.current.api.events.lastState?.role != "collaborator"
    val head = paneHead(v, owner)
    val x = rememberPaneExtras(v)
    val (armed, close) = rememberPaneClose(v, actions)
    var menu by remember { mutableStateOf(false) }
    var sheet by remember { mutableStateOf(false) }
    // The mind map's shortcuts and Icon… (the chat icon picker, 3.13), opened from a button, "…" or the sheet.
    val opens = remember(v.key) { PaneOpens() }
    // Text size opened from its folded row in "…": its menu opens where "…" was (the web's liveFontMenu).
    var fontMenu by remember { mutableStateOf(false) }
    var widthPx by remember { mutableIntStateOf(0) }
    val density = LocalDensity.current
    val live = v.kind == PaneKind.Chat || v.kind == PaneKind.Terminal
    // The frame's two borders are part of the pane's width; full screen and the phone have none.
    val frame = if (phone || full) 0.dp else DsDimens.Hairline * 2
    // A Factory pane with a run carries the run after its title and folds by its own widths (564/504/447/370).
    val fac = v.kind == PaneKind.Factory && mv.obitech.crundi.ui.planning.factoryPaneHasRun(v.key)
    val facW = if (widthPx > 0) with(density) { widthPx.toDp() } + frame else 1000.dp
    Box(Modifier.fillMaxWidth().onSizeChanged { widthPx = it.width }) {
        DsPanelHeader(
            icon = head.icon,
            // A Factory pane of 458 or less: the word "Factory" goes before the run's name is cut (the web's fac-ph, WS-8).
            title = if (fac && facW < mv.obitech.crundi.ui.ds.DsBenchDimens.FoldWord) "" else head.title,
            kind = if (fac) null else head.kind,
            state = if (fac) null else head.state,
            chat = v.kind == PaneKind.Chat,
            named = TitleBy.marked(v.pane),
            onTitleClick = if (live) ({ actions.rename(v) }) else null,
            iconModifier = iconModifier,
            onMore = { if (phone) sheet = true else menu = true },
            moreOpen = menu || sheet,
            pinned = pinned,
            onPin = { actions.pin(v, sizeNow()) }.takeUnless { fac && facW < mv.obitech.crundi.ui.ds.DsBenchDimens.FoldOpen },
            full = full,
            onFull = { actions.full(v, !full) }.takeUnless { fac && facW < mv.obitech.crundi.ui.ds.DsBenchDimens.FoldOpen },
            onClose = close,
            closeArmed = armed,
            closeLabel = head.closeLabel,
            phone = phone,
            frame = frame,
            badge = if (fac) ({ mv.obitech.crundi.ui.planning.FactoryPaneRun(v.key, facW, phone) }) else v.branch?.let { b -> { PaneBranch(b) } } ?: v.cell?.data?.get("widgetId")?.takeIf { v.kind == PaneKind.Panel }?.let { wid -> { WidgetPaneBadge(wid) } },
        ) { fold -> PaneTools(v, actions, fold, x, fontScale, with(density) { widthPx.toDp() } + frame) { opens.help = true } }
        if (menu) {
            val paneW = with(density) { widthPx.toDp() } + frame
            val fold = DsPanelFold.of(paneW, chat = v.kind == PaneKind.Chat).let { if (v.kind == PaneKind.Factory) mv.obitech.crundi.ui.planning.factoryPaneFold(v.key, it, paneW) else it }
            DsMenu(expanded = true, onDismiss = { menu = false }, alignEnd = true) {
                PaneMenuItems(v, actions, fold, x, pinned, full, fontScale, onHelp = { opens.help = true }, onTextSize = { fontMenu = true }, sizeNow = sizeNow, onIcon = { opens.iconPick = true }, paneWidth = paneW) { menu = false }
            }
        }
        DsMenu(expanded = fontMenu, onDismiss = { fontMenu = false }, title = "Text size", description = percent(fontScale), alignEnd = true) {
            TextSizeMenuItems(fontScale, { actions.font(v, it) }) { fontMenu = false }
        }
    }
    // The phone's sheet, and what the menu, the sheet and the buttons open: the strip's chip uses the same (PaneSheetHost).
    PaneSheet(v, actions, x, head.title, sheet, { sheet = false }, pinned, full, fontScale, opens)
}

/** What a pane's rows and buttons open that stays open after the sheet or menu shuts: the mind map's shortcuts, Icon…. */
private class PaneOpens {
    var help by mutableStateOf(false)
    var iconPick by mutableStateOf(false)
}

/**
 * A pane's sheet without its header (the phone's strip, Issue 5a): the same sheet the header's "…" opens on the
 * phone, with everything as rows, and what its rows open (the mind map's shortcuts, the icon picker), which stay
 * open after the sheet shuts. [open] shows the sheet; [onDismiss] is told when it shuts.
 */
@Composable
fun PaneSheetHost(
    v: PaneView,
    actions: PaneActions,
    open: Boolean,
    onDismiss: () -> Unit,
    pinned: Boolean = false,
    full: Boolean = false,
    fontScale: Float = 1f,
) {
    val owner = LocalAppServices.current.api.events.lastState?.role != "collaborator"
    PaneSheet(v, actions, rememberPaneExtras(v), paneHead(v, owner).title, open, onDismiss, pinned, full, fontScale, remember(v.key) { PaneOpens() })
}

/** The one place a pane's sheet is hosted, for the header's "…" and for the strip chip's (so the two cannot drift). */
@Composable
private fun PaneSheet(
    v: PaneView,
    actions: PaneActions,
    x: PaneExtras,
    title: String,
    open: Boolean,
    onDismiss: () -> Unit,
    pinned: Boolean,
    full: Boolean,
    fontScale: Float,
    opens: PaneOpens,
) {
    // A widget pane's Move to… drills in within this sheet (its back row, then the places), as the card's and the tab's.
    var moving by remember(v.key, open) { mutableStateOf(false) }
    if (open) DsBottomSheet(onDismiss = onDismiss, title = if (moving) "Move to" else title) {
        PaneSheetRowsOf(v, actions, x, pinned, full, fontScale, onHelp = { opens.help = true }, onIcon = { opens.iconPick = true }, moving = moving, onMove = { moving = it }, done = onDismiss)
    }
    if (opens.help) MindmapHelp { opens.help = false }
    if (opens.iconPick) v.paneId?.let { id -> ChatIconPicker(id, v.pane?.icon, onDismiss = { opens.iconPick = false }, terminal = v.kind == PaneKind.Terminal) }
}

/** A Close that takes two presses for a chat, a terminal or a parked pane (the header's): armed for 3 s after the first. */
@Composable
fun rememberPaneClose(v: PaneView, actions: PaneActions): Pair<Boolean, () -> Unit> {
    val twoStep = paneHead(v).closeTwoStep
    var armed by remember(v.key) { mutableStateOf(false) }
    LaunchedEffect(armed) { if (armed) { delay(CLOSE_ARM_MS); armed = false } }
    return armed to { if (twoStep && !armed) armed = true else { armed = false; actions.close(v) } }
}

/** What a chat's or terminal's header offers beyond the basics, from the server's capabilities. */
@Immutable
private data class PaneExtras(
    val plan: DsPlanStatus? = null,
    /** Secrets for this chat (the server has it, the person is no collaborator). */
    val secrets: Boolean = false,
    val secretCount: Int = 0,
    /** Ask on the side. */
    val aside: Boolean = false,
    /** Bring changes back (a pane on a PC, a server with the look-first sheet). */
    val pull: Boolean = false,
    /**
     * Icon… (3.13), on the web's conditions (liveMoreRows, shlPanelMore): null when the row is left out (a
     * collaborator's view of a chat not theirs, a plain shell, or the server's list not known yet), "" when offered,
     * else why it is unavailable ("This server does not support it": the server lacks "chat-icons").
     */
    val icon: String? = null,
) {
    companion object { val None = PaneExtras() }
}

@Composable
private fun rememberPaneExtras(v: PaneView): PaneExtras {
    if (v.kind != PaneKind.Chat && v.kind != PaneKind.Terminal) return PaneExtras.None
    val services = LocalAppServices.current
    val caps = services.shell.state.collectAsStateWithLifecycle().value.capabilities
    val id = v.paneId
    val p = v.pane
    val chat = v.kind == PaneKind.Chat
    val secrets = chat && id != null && ChatSecretPreauth.supported(caps) && p?.collaborator == null
    // The count beside the key: this chat's grants, kept current by the server's events (none while unsupported).
    val count = if (id != null && chat) rememberChatGrants(services.api, id, secrets).size else 0
    return PaneExtras(
        plan = if (chat) dsPlanStatus(p?.planStatus, p?.permissionMode) else null,
        secrets = secrets,
        secretCount = count,
        aside = chat && id != null && ChatAside.supported(caps),
        pull = id != null && p?.runsOn != null && WorkersApi.pullSupported(caps),
        icon = if (id == null) null else iconRow(v, services.api.events.lastState?.role != "collaborator", caps),
    )
}

/**
 * The pane's own buttons in the header, in the fixed order, each shown while
 * the fold leaves it there (the rest are in "…"): a chat's plan pill,
 * Secrets and Text size; a terminal's Text size; Notes' Pages, Text size and
 * Refresh; the browser's Text size and Refresh; Mindmap's "?" and Refresh;
 * Refresh on the other panels. A parked pane and the launcher have none.
 */
@Composable
private fun RowScope.PaneTools(v: PaneView, actions: PaneActions, fold: DsPanelFold, x: PaneExtras, fontScale: Float, width: Dp = RoomyPane, onHelp: () -> Unit) {
    when (v.kind) {
        // Tree | Canvas and Open in Factories while a run goes; Refresh with none (7a 3.6, 3.7).
        PaneKind.Factory -> FactoryPaneTools(v.key, fold, width) { actions.refresh(v) }
        PaneKind.Chat -> {
            x.plan?.let { DsPlanPill(it, { actions.plan(v) }, Modifier.padding(end = DsDimens.S1)) }
            val id = v.paneId
            // Agents, then Background commands (3.7.2, O3b): never folded on a wider screen.
            if (id != null) PaneAgentsButtons(id)
            if (x.secrets && fold.secrets && id != null) {
                DsIconButton("key", "Secrets for this chat", { ChatSecretsBus.open(id) }, count = x.secretCount)
            }
            if (fold.textSize) TextSizeButton(fontScale) { actions.font(v, it) }
        }
        PaneKind.Terminal -> if (fold.textSize) TextSizeButton(fontScale) { actions.font(v, it) }
        // Notes and the browser keep the Refresh they had in today's menu.
        PaneKind.Notes, PaneKind.Browser -> {
            if (v.kind == PaneKind.Notes && v.cell?.data?.get("pageId") != null) DsIconButton("pages", "Pages: open another page here", { actions.pages(v) })
            if (fold.textSize) TextSizeButton(fontScale) { actions.font(v, it) }
            DsIconButton("refresh", "Refresh", { actions.refresh(v) })
        }
        PaneKind.MindMap -> {
            DsIconButton("help-circle", "Mindmap shortcuts", onHelp)
            DsIconButton("refresh", "Refresh", { actions.refresh(v) })
        }
        PaneKind.Parked, PaneKind.Pending -> Unit
        else -> DsIconButton("refresh", "Refresh", { actions.refresh(v) })
    }
}

/**
 * Text size: a 28 icon button reading "Aa" (the web's and 3.6's header
 * button; the set's "type" icon is its row's, where it folds into "…" or the
 * sheet), opening the Text size menu.
 */
@Composable
private fun TextSizeButton(fontScale: Float, onFont: (Int) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        DsIconButton("type", "Text size", { open = true }, open = open, text = "Aa")
        DsMenu(expanded = open, onDismiss = { open = false }, title = "Text size", description = percent(fontScale), alignEnd = true) {
            TextSizeMenuItems(fontScale, onFont) { open = false }
        }
    }
}

/**
 * The Text size menu's items (the web's liveFontRows), under its title "Text
 * size" and the size now ("13 px") as its description: A− and A+, each with
 * the size it gives in mono at its end and unavailable at the end of the
 * range; both leave the menu open, so the size can be stepped. Then a line
 * and "Reset to 13 px", which closes it ([done]).
 */
@Composable
private fun ColumnScope.TextSizeMenuItems(fontScale: Float, onFont: (Int) -> Unit, done: () -> Unit) {
    val px = Math.round(fontScale * PaneTextPx.BASE)
    DsMenuItem(
        "A\u2212", { onFont(-1) }, Modifier.semantics { contentDescription = "Smaller text" }, tick = false, unavailable = px <= PaneTextPx.MIN, icon = "minus",
    ) { DsMenuValue("${maxOf(PaneTextPx.MIN, px - 1)} px", mono = true) }
    DsMenuItem(
        "A+", { onFont(1) }, Modifier.semantics { contentDescription = "Larger text" }, tick = false, unavailable = px >= PaneTextPx.MAX, icon = "plus",
    ) { DsMenuValue("${minOf(PaneTextPx.MAX, px + 1)} px", mono = true) }
    DsMenuSeparator()
    DsMenuItem("Reset to ${PaneTextPx.BASE} px", { done(); onFont(0) }, tick = false, icon = "rotate-ccw")
}

/** The size as the web says it: "13 px" at the 13 base (the pane's scale over it). */
private fun percent(scale: Float) = "${Math.round(scale * PaneTextPx.BASE)} px"

/**
 * A row of "…" or the sheet: its icon, its words, and what it does. [why] makes it unavailable: it stays, in
 * --t3, and says why (the menu item rule).
 */
internal class MoreRow(val icon: String, val title: String, val why: String? = null, val act: () -> Unit)

/**
 * Split right, Split down, Move left, Move right: what every pane's "…" has (Q11). A move with no column on that
 * side (an edge pane, or the only one) is unavailable: "Nothing to its left" / "Nothing to its right".
 */
internal fun layoutRows(v: PaneView, actions: PaneActions): List<MoreRow> = listOf(
    MoreRow("split-right", "Split right") { actions.split(v, Mosaic.Dir.Row) },
    MoreRow("split-down", "Split down") { actions.split(v, Mosaic.Dir.Col) },
    MoreRow("chevron-left", "Move left", why = if (actions.canMove(v, -1)) null else "Nothing to its left") { actions.move(v, -1) },
    MoreRow("chevron-right", "Move right", why = if (actions.canMove(v, 1)) null else "Nothing to its right") { actions.move(v, 1) },
)

/**
 * A chat's or terminal's own rows: Rename, Let Claude name it, Icon… ([onIcon], 3.13), Open as a bubble, Bring changes back, Ask on the side.
 * Bring changes back names the PC, as the web's liveMoreRows: "Bring changes back from Studio PC" ("the PC" when it
 * has no name), and while a pull runs "Bringing changes back from Studio PC: see how far it is".
 */
private fun ownRows(v: PaneView, actions: PaneActions, x: PaneExtras, onIcon: () -> Unit): List<MoreRow> = buildList {
    if (v.kind != PaneKind.Chat && v.kind != PaneKind.Terminal) return@buildList
    add(MoreRow("pencil", "Rename") { actions.rename(v) })
    if (TitleBy.offered(v.pane)) add(MoreRow("zap", "Let Claude name it") { actions.letClaudeName(v) })
    val id = v.paneId
    if (x.icon != null && id != null) add(MoreRow("smile", "Icon\u2026", why = x.icon.ifEmpty { null }, act = onIcon))
    if (v.kind == PaneKind.Chat && id != null) add(MoreRow("message-circle", "Open as a bubble") { actions.bubble(v) })
    val pc = v.pane?.runsOn
    if (x.pull && pc != null) add(MoreRow("download", bringBackWords(pc)) { actions.bringBack(v) })
    // Only while the chat runs, as the web's liveMoreRows.
    if (x.aside && id != null && !v.exited) add(MoreRow("message-square", "Ask on the side") { ChatAsideBus.open(id) })
}

/**
 * Icon… on the web's conditions (liveMoreRows, shlPanelMore's capOff): a chat's for anyone but a collaborator, and
 * for a collaborator on their own chat; a terminal's unless it is a plain shell. Left out (null) until the server's
 * list is known, then offered ("") where it lists "chat-icons", else unavailable, saying why.
 */
internal fun iconRow(v: PaneView, owner: Boolean, caps: Set<String>): String? {
    val p = v.pane
    val offered = when (v.kind) {
        PaneKind.Chat -> owner || p?.collaborator != null
        PaneKind.Terminal -> p?.shellOnly != true
        else -> false
    }
    if (!offered || caps.isEmpty()) return null
    return if (ChatsApi.Caps.ICONS in caps) "" else ICON_UNSUPPORTED
}

internal const val ICON_UNSUPPORTED = "This server does not support it"

/** The workbench's Bring changes back row, in the web's words (liveMoreRows). */
internal fun bringBackWords(pc: ChatPc): String {
    val name = pc.name.ifEmpty { "the PC" }
    return if (pc.pulling) "Bringing changes back from $name: see how far it is" else "Bring changes back from $name"
}

/** A chat pane's last rows before Close (the web's chatOwnRows end, OWNER-1): Stop Claude while it works, then Put away. */
internal enum class ChatEndRow { Stop, PutAway }

/**
 * Which of [ChatEndRow] a chat pane offers, on the web's conditions: both only while its Claude runs; Stop Claude
 * while it works; Put away for the owner, never on a collaborator's chat or a factory's manager.
 */
internal fun chatEndRows(v: PaneView, owner: Boolean): List<ChatEndRow> {
    val p = v.pane
    if (v.kind != PaneKind.Chat || p == null || v.exited || p.status == "exited") return emptyList()
    return buildList {
        if (v.state == AgentState.Working || p.state == AgentState.Working) add(ChatEndRow.Stop)
        if (owner && p.collaborator == null && p.factory?.role != "manager") add(ChatEndRow.PutAway)
    }
}

/** The web's words for the two rows (webapp-html.js chatOwnRows, chatStop, chatPark). */
internal object PaneChatWords {
    const val STOP = "Stop Claude"
    const val STOP_AGAIN = "Tap again to stop Claude"
    const val STOPPED = "Stopped"
    const val STOP_FAILED = "Could not stop Claude"
    const val PUT_AWAY = "Put away"
    const val PUT_AWAY_DONE = "Put away. Resume it from the workbench."
    const val PUT_AWAY_FAILED = "Could not put it away"
    const val PUT_AWAY_UNSUPPORTED = "This server does not support putting a chat away. Update the server to use it."

    /** What a failed Stop Claude says: the server's own words when it refused (the web's d.error), else "Could not stop Claude". */
    fun stopError(e: Throwable): String =
        if (e is mv.obitech.crundi.api.ApiException && e.message.isNotBlank() && !e.offline) e.message.trim() else STOP_FAILED

    /** What a failed Put away says: an older server's missing route, else the server's words. */
    fun putAwayError(e: Throwable): String = when {
        mv.obitech.crundi.api.routeMissing(e) -> PUT_AWAY_UNSUPPORTED
        e is mv.obitech.crundi.api.ApiException && e.message.isNotBlank() && !e.offline -> e.message.trim()
        else -> PUT_AWAY_FAILED
    }
}

/** Stop Claude and Put away, sent from a pane's "…" with a toast for what came of it, as the web's chatStop and chatPark. */
@Composable
private fun rememberChatEndOps(): Pair<(String) -> Unit, (String) -> Unit> {
    val api = LocalAppServices.current.api
    val scope = rememberCoroutineScope()
    val ctx = androidx.compose.ui.platform.LocalContext.current.applicationContext
    fun toast(t: String) = android.widget.Toast.makeText(ctx, t, android.widget.Toast.LENGTH_SHORT).show()
    return remember(api, scope) {
        val stop: (String) -> Unit = { id -> scope.launch { toast(try { api.chats.stop(id); PaneChatWords.STOPPED } catch (e: Exception) { PaneChatWords.stopError(e) }) } }
        val park: (String) -> Unit = { id -> scope.launch { toast(try { api.terminals.park(id); PaneChatWords.PUT_AWAY_DONE } catch (e: Exception) { PaneChatWords.putAwayError(e) }) } }
        stop to park
    }
}

/** Whoever looks is the owner (not a collaborator): Put away is theirs. */
@Composable
private fun paneOwner(): Boolean = LocalAppServices.current.api.events.lastState?.role != "collaborator"

/**
 * The two rows, a menu's items or a sheet's rows ([sheet]): Stop Claude takes two presses (armed 3 s, "Tap again to
 * stop Claude", the menu staying open on it), Put away one. [done] closes the menu or sheet.
 */
@Composable
private fun ChatEndRows(v: PaneView, sheet: Boolean, done: () -> Unit) {
    val id = v.paneId ?: return
    val rows = chatEndRows(v, paneOwner())
    if (rows.isEmpty()) return
    val (stop, park) = rememberChatEndOps()
    var armed by remember(v.key) { mutableStateOf(false) }
    LaunchedEffect(armed) { if (armed) { delay(CLOSE_ARM_MS); armed = false } }
    DsMenuSeparator()
    for (r in rows) when (r) {
        ChatEndRow.Stop -> {
            val press = { if (!armed) armed = true else { armed = false; done(); stop(id) } }
            val words = if (armed) PaneChatWords.STOP_AGAIN else PaneChatWords.STOP
            if (sheet) DsSheetRow("stop", words, press, armed = armed) else DsMenuItem(words, press, tick = false, icon = "stop", armed = armed)
        }
        ChatEndRow.PutAway -> {
            val press = { done(); park(id) }
            if (sheet) DsSheetRow("archive", PaneChatWords.PUT_AWAY, press) else DsMenuItem(PaneChatWords.PUT_AWAY, press, tick = false, icon = "archive")
        }
    }
}

/**
 * The "…" menu on a tablet: the pane's own buttons its header has folded
 * away, then Pin and Full screen when they have folded, then Split and Move,
 * and a chat's or terminal's own rows (Q11). [done] closes it.
 */
@Composable
private fun ColumnScope.PaneMenuItems(
    v: PaneView,
    actions: PaneActions,
    fold: DsPanelFold,
    x: PaneExtras,
    pinned: Boolean,
    full: Boolean,
    fontScale: Float,
    onHelp: () -> Unit,
    onTextSize: () -> Unit,
    sizeNow: () -> Pin?,
    onIcon: () -> Unit = {},
    /** The pane's width: under it the composer may have folded its send-key toggle away (then Enter sends is a row here). */
    paneWidth: Dp = RoomyPane,
    done: () -> Unit,
) {
    fun go(act: () -> Unit): () -> Unit = { done(); act() }
    val id = v.paneId
    val page = v.cell?.data?.get("pageId") != null
    val readPlan = !fold.tools && x.plan?.opens == true
    // "Planning" folded away with the tools: the menu starts with what the pill says (the web's info row, F334).
    if (!fold.tools && x.plan == DsPlanStatus.Planning) {
        DsSheetInfo(x.plan.said)
        DsMenuSeparator()
    }
    // D10: a chat's session and its cost at the top of its menu; pressing it copies the id.
    val heads = if (v.kind == PaneKind.Chat) ChatHeads.of(id) else null
    val session = if (id != null) heads?.let { f -> chatSessionWords(f.sessionId, f.cost) } else null
    if (id != null && session != null) DsSheetInfo("Session $session", onClick = go { ChatAskBus.ask(id, ChatAsk.CopySession) })
    // D23: the PC it runs on and its branch, an information line, under the session (3.7.6).
    val runsOn = if (v.kind == PaneKind.Chat) v.pane?.runsOn else null
    runsOn?.let { pc -> DsSheetInfo(chatRunsOnLine(pc)) }
    if (session != null || runsOn != null) DsMenuSeparator()
    val foldedSecrets = x.secrets && !fold.secrets && id != null
    // Is anything of the header's own in here (then a line parts it from Split and Move)?
    val folded = !fold.pinFull || when (v.kind) {
        PaneKind.Chat -> readPlan || foldedSecrets || !fold.textSize
        PaneKind.Terminal -> !fold.textSize
        PaneKind.Notes, PaneKind.Browser -> !fold.tools || !fold.textSize
        PaneKind.Parked, PaneKind.Pending -> false
        else -> !fold.tools
    }
    when (v.kind) {
        PaneKind.Chat -> {
            if (readPlan) DsMenuItem("Show the plan", go { actions.plan(v) }, tick = false, icon = "list")
            if (foldedSecrets && id != null) {
                DsMenuItem("Secrets for this chat", go { ChatSecretsBus.open(id) }, tick = false, icon = "key", trailing = x.secretCount.takeIf { it > 0 }?.let { n -> @Composable { DsMenuValue(n.toString(), mono = true) } })
            }
            if (!fold.textSize) TextSizeMenuRow(fontScale, go(onTextSize))
        }
        PaneKind.Terminal -> if (!fold.textSize) TextSizeMenuRow(fontScale, go(onTextSize))
        PaneKind.Notes, PaneKind.Browser -> {
            if (!fold.tools && page) DsMenuItem("Pages", go { actions.pages(v) }, tick = false, icon = "pages")
            if (!fold.textSize) TextSizeMenuRow(fontScale, go(onTextSize))
            if (!fold.tools) DsMenuItem("Refresh", go { actions.refresh(v) }, tick = false, icon = "refresh")
        }
        PaneKind.MindMap -> if (!fold.tools) {
            DsMenuItem("Mindmap shortcuts", go(onHelp), tick = false, icon = "help-circle")
            DsMenuItem("Refresh", go { actions.refresh(v) }, tick = false, icon = "refresh")
        }
        PaneKind.Factory -> FactoryPaneMenuItems(v.key, fold, paneWidth, { actions.refresh(v) }, done)
        PaneKind.Parked, PaneKind.Pending -> Unit
        // A widget's pane (build spec 6, 3.7): Move to…, Open in the Widgets tab and Keep, before the pane's own rows.
        PaneKind.Panel -> {
            if (!fold.tools) DsMenuItem("Refresh", go { actions.refresh(v) }, tick = false, icon = "refresh")
            v.cell?.data?.get("widgetId")?.let { wid -> WidgetPaneMenuItems(wid, done) }
        }
        else -> if (!fold.tools) DsMenuItem("Refresh", go { actions.refresh(v) }, tick = false, icon = "refresh")
    }
    if (!fold.pinFull) {
        // A switch: the menu stays open on it, showing what it did.
        DsMenuItem("Pin size and position", { actions.pin(v, sizeNow()) }, checked = pinned, tick = false, icon = "pin")
        DsMenuItem(if (full) "Leave full screen" else "Full screen", go { actions.full(v, !full) }, tick = false, icon = if (full) "minimize" else "maximize")
    }
    // Enter sends (3.7.6), while the composer has folded its send-key toggle away (under 588 of the composer).
    if (id != null && heads != null && chatSendKeysFolded(paneWidth)) {
        DsMenuItem("Enter sends", { ChatAskBus.ask(id, ChatAsk.ToggleEnter) }, checked = heads.enterSends, tick = false, icon = "corner-down-left", description = ENTER_SENDS_WORDS)
    }
    val enterRow = id != null && heads != null && chatSendKeysFolded(paneWidth)
    if (folded || enterRow) DsMenuSeparator()
    for (r in layoutRows(v, actions)) DsMenuItem(r.title, go(r.act), tick = false, icon = r.icon, unavailable = r.why != null, description = r.why)
    val own = ownRows(v, actions, x, onIcon)
    if (own.isNotEmpty()) DsMenuSeparator()
    for (r in own) DsMenuItem(r.title, go(r.act), tick = false, icon = r.icon, unavailable = r.why != null, description = r.why)
    // Scheduled messages (D9) after the chat's own rows, as the web's desktop menu has it (its ownAfter): the project's list, from the open chat.
    if (id != null && heads != null) DsMenuItem("Scheduled messages", go { ChatAskBus.ask(id, ChatAsk.Schedule) }, tick = false, icon = "clock", trailing = heads.scheduled.takeIf { it > 0 }?.let { n -> @Composable { DsMenuValue(n.toString(), mono = true) } })
    // Then Stop Claude and Put away (OWNER-1).
    ChatEndRows(v, sheet = false, done = done)
}

/**
 * Text size folded into "…" (the web's row of the folded "Aa"): "Text size"
 * with the size now at its end in mono; it closes "…" and opens the Text size
 * menu in its place ([onOpen]).
 */
@Composable
private fun TextSizeMenuRow(fontScale: Float, onOpen: () -> Unit) {
    DsMenuItem("Text size", onOpen, tick = false, icon = "type") { DsMenuValue(percent(fontScale), mono = true) }
}

/**
 * The pane's sheet on the phone (its "…"): the pane's own buttons as rows,
 * then for a chat or a terminal Rename and the rest of its own rows, Split
 * and Move, Pin (a switch: it keeps the pane's place) and Full screen; for a
 * panel Pin and Full screen first, then Split and Move, as the web's. Close
 * is last, in --bad; for a chat or a terminal its first tap arms it (Q20:
 * "Tap again to close the chat", the armed look) and the second closes. It is
 * not offered in full screen, where Close is hidden.
 */
@Composable
fun ColumnScope.PaneSheetRows(
    v: PaneView,
    actions: PaneActions,
    pinned: Boolean = false,
    full: Boolean = false,
    fontScale: Float = 1f,
    onHelp: () -> Unit = {},
    done: () -> Unit = {},
) {
    var moving by remember(v.key) { mutableStateOf(false) }
    PaneSheetRowsOf(v, actions, rememberPaneExtras(v), pinned, full, fontScale, onHelp, moving = moving, onMove = { moving = it }, done = done)
}

@Composable
private fun ColumnScope.PaneSheetRowsOf(
    v: PaneView,
    actions: PaneActions,
    x: PaneExtras,
    pinned: Boolean,
    full: Boolean,
    fontScale: Float,
    onHelp: () -> Unit,
    onIcon: () -> Unit = {},
    moving: Boolean = false,
    onMove: (Boolean) -> Unit = {},
    done: () -> Unit,
) {
    val head = paneHead(v)
    fun go(act: () -> Unit): () -> Unit = { done(); act() }
    val live = v.kind == PaneKind.Chat || v.kind == PaneKind.Terminal
    // Text size opens its own rows in the sheet's place (the web's and the compact page's): A−, A+, Reset, staying open.
    var sizing by remember(v.key) { mutableStateOf(false) }
    if (sizing) {
        Text("Text size \u00B7 " + percent(fontScale), style = DsType.Control.copy(color = DsColors.T2), modifier = Modifier.padding(horizontal = DsDimens.SheetRowPadH, vertical = DsDimens.S2))
        DsSheetRow("minus", "A\u2212 Smaller", { actions.font(v, -1) })
        DsSheetRow("plus", "A+ Larger", { actions.font(v, 1) })
        DsSheetRow("rotate-ccw", "Reset to ${PaneTextPx.BASE} px", { actions.font(v, 0) })
        return
    }
    val widgetId = if (v.kind == PaneKind.Panel) v.cell?.data?.get("widgetId") else null
    if (moving && widgetId != null) { WidgetPaneMoveRows(widgetId, { onMove(false) }, done); return }
    // The pane's own buttons, as rows.
    when (v.kind) {
        PaneKind.Chat -> {
            val id = v.paneId
            // No pill on the phone: "Planning" is the sheet's first line, in the pill's own words (the web's info row, F334).
            if (x.plan == DsPlanStatus.Planning) {
                DsSheetInfo(x.plan.said)
                DsMenuSeparator()
            }
            // Build spec 3's 3.8 order: information (the PC it runs on), Context, Agents, Background commands, the plan,
            // Secrets, Text size, then Pin and Full screen (below), Scheduled messages, Enter sends, Copy session id.
            val facts = ChatHeads.of(id)
            v.pane?.runsOn?.let { pc ->
                DsSheetInfo(chatRunsOnLine(pc))
                DsMenuSeparator()
            }
            // Context (O4): a row of information with the web's icon; a tap opens nothing.
            facts?.context?.takeIf { it.tokens > 0 }?.let { c -> DsSheetRow("layers", "Context", {}, trailing = { DsContextMeter(c.tokens, c.window, c.compactAt, long = true, raisedFrom = c.raisedFrom) }) }
            if (id != null && facts != null) for (kind in listOf(ChatAgentsList.AGENT, ChatAgentsList.TASK)) {
                val list = ChatAgentsList.shown(facts.agents, kind)
                if (list.isEmpty()) continue
                val run = list.any(ChatAgentsList::running)
                DsSheetRow(
                    if (kind == ChatAgentsList.TASK) "terminal" else "network", if (kind == ChatAgentsList.TASK) "Background commands" else "Agents",
                    go { ChatSheetBus.open(id, ChatSheet.Agents(kind)) }, value = list.size.toString(), mono = true,
                    trailing = if (run) (@Composable { DsStatusDot(DsDotKind.Ok, live = true) }) else null,
                )
            }
            if (x.plan?.opens == true) DsSheetRow("list", "Show the plan", go { actions.plan(v) })
            if (x.secrets && id != null) DsSheetRow("key", "Secrets for this chat", go { ChatSecretsBus.open(id) }, value = x.secretCount.takeIf { it > 0 }?.toString(), mono = true)
            TextSizeSheetRow(fontScale) { sizing = true }
        }
        PaneKind.Terminal -> TextSizeSheetRow(fontScale) { sizing = true }
        PaneKind.Notes, PaneKind.Browser -> {
            if (v.kind == PaneKind.Notes && v.cell?.data?.get("pageId") != null) DsSheetRow("pages", "Pages", go { actions.pages(v) })
            TextSizeSheetRow(fontScale) { sizing = true }
            DsSheetRow("refresh", "Refresh", go { actions.refresh(v) })
        }
        PaneKind.MindMap -> {
            DsSheetRow("help-circle", "Mindmap shortcuts", go(onHelp))
            DsSheetRow("refresh", "Refresh", go { actions.refresh(v) })
        }
        // The Factory panel's O5 rows (7a): the figures, Tree and Canvas, Run detail, Pause or Resume, Stop.
        PaneKind.Factory -> FactoryPaneSheetRows(v.key, { actions.refresh(v) }, done)
        PaneKind.Parked, PaneKind.Pending -> Unit
        PaneKind.Panel -> {
            DsSheetRow("refresh", "Refresh", go { actions.refresh(v) })
            widgetId?.let { wid -> WidgetPaneSheetRows(wid, { onMove(true) }, done) }
        }
        else -> DsSheetRow("refresh", "Refresh", go { actions.refresh(v) })
    }
    // Then Pin and Full screen, then Q11's items (Split, Move; a chat's or terminal's Rename and the rest), as the web's (C2).
    PinFullRows(v, actions, pinned, full, done)
    // A chat's own rows after them (3.8): Scheduled messages and Enter sends, from the open chat.
    val chatId = v.paneId
    val facts = if (v.kind == PaneKind.Chat) ChatHeads.of(chatId) else null
    if (chatId != null && facts != null) {
        DsSheetRow("clock", "Scheduled messages", go { ChatAskBus.ask(chatId, ChatAsk.Schedule) }, value = facts.scheduled.takeIf { it > 0 }?.toString(), mono = true)
        DsSheetRow("corner-down-left", "Enter sends", { ChatAskBus.ask(chatId, ChatAsk.ToggleEnter) }, checked = facts.enterSends, description = ENTER_SENDS_WORDS)
        // The session (3.8, after Enter sends): the id at its end in mono, the cost so far under it; a press copies the id.
        if (facts.sessionId.isNotEmpty()) DsSheetRow("copy", "Copy session id", go { ChatAskBus.ask(chatId, ChatAsk.CopySession) }, value = facts.sessionId.take(8), mono = true, description = chatCostWords(facts.cost), descriptionFigures = true)
    }
    DsMenuSeparator()
    for (r in layoutRows(v, actions)) DsSheetRow(r.icon, r.title, go(r.act), unavailable = r.why != null, description = r.why)
    if (live) {
        DsMenuSeparator()
        for (r in ownRows(v, actions, x, onIcon)) DsSheetRow(r.icon, r.title, go(r.act), unavailable = r.why != null, description = r.why)
    }
    // Stop Claude and Put away, before Close (OWNER-1, the web's chatOwnRows end): also from the phone strip's chip.
    ChatEndRows(v, sheet = true, done = done)
    if (!full) {
        var armed by remember(v.key) { mutableStateOf(false) }
        LaunchedEffect(armed) { if (armed) { delay(CLOSE_ARM_MS); armed = false } }
        DsMenuSeparator()
        DsSheetRow(
            "x", if (armed) closeAgain(v) else head.closeLabel,
            // Two steps: the row says "Tap again to close the chat" (armed: --bad on --bad-dim) and the sheet stays open on it.
            { if (head.closeTwoStep && !armed) armed = true else { armed = false; done(); actions.close(v) } },
            danger = true,
            armed = armed,
        )
    }
}

/** The armed Close row's words (Q20, as the web's and the compact page's): "Tap again to close the chat" or "the terminal". */
internal fun closeAgain(v: PaneView): String = when (if (v.kind == PaneKind.Parked) v.parkedAs else v.kind) {
    PaneKind.Chat -> "Tap again to close the chat"
    PaneKind.Terminal -> "Tap again to close the terminal"
    else -> "Tap again to close"
}

/** Pin (a switch: the sheet stays open on it, showing what it did) and Full screen, as sheet rows. */
@Composable
private fun PinFullRows(v: PaneView, actions: PaneActions, pinned: Boolean, full: Boolean, done: () -> Unit) {
    DsSheetRow("pin", "Pin: keep its place", { actions.pin(v, null) }, checked = pinned)
    DsSheetRow(if (full) "minimize" else "maximize", if (full) "Leave full screen" else "Full screen", { done(); actions.full(v, !full) })
}

/** Text size as a sheet row: the "type" icon, and the size now at its end in mono ("13 px"); a tap opens A−, A+ and Reset. */
@Composable
private fun TextSizeSheetRow(fontScale: Float, onOpen: () -> Unit) {
    DsSheetRow("type", "Text size", onOpen, value = percent(fontScale), mono = true)
}

/**
 * The "…" menu's panel on its own, where it stands (screenshots): the rows a
 * pane `width` wide would show.
 */
@Composable
fun PaneMenuBody(v: PaneView, actions: PaneActions, onDismiss: () -> Unit = {}, width: Dp = RoomyPane, pinned: Boolean = false, full: Boolean = false, fontScale: Float = 1f) {
    val x = rememberPaneExtras(v)
    DsTheme {
        DsMenuPanel {
            PaneMenuItems(v, actions, DsPanelFold.of(width, chat = v.kind == PaneKind.Chat), x, pinned, full, fontScale, onHelp = {}, onTextSize = {}, sizeNow = { null }, paneWidth = width, done = onDismiss)
        }
    }
}

/** The Text size menu's panel on its own, where it stands (screenshots): what "Aa", or its row in "…", opens. */
@Composable
fun PaneTextSizeMenuBody(fontScale: Float = 1f, onFont: (Int) -> Unit = {}) {
    DsTheme {
        DsMenuPanel(title = "Text size", description = percent(fontScale)) { TextSizeMenuItems(fontScale, onFont) {} }
    }
}

/**
 * The Mindmap's "?" (the web's Mindmap shortcuts): what a finger does on the
 * map, in a sheet.
 */
@Composable
fun MindmapHelp(onDismiss: () -> Unit) {
    DsTheme {
        DsBottomSheet(onDismiss = onDismiss, title = "Mindmap shortcuts") {
            for ((what, does) in MindmapShortcuts) {
                Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.SheetRowPadH, vertical = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                    Text(what, style = DsType.Label)
                    Text(does, style = DsType.Desc)
                }
            }
        }
    }
}

/** The map's gestures, in the help's words. */
val MindmapShortcuts: List<Pair<String, String>> = listOf(
    "Tap an idea" to "Picks it. The pencil beside it opens what can be done with it.",
    "Double tap an idea" to "Opens what can be done with it straight away.",
    "Hold an idea and drag" to "Moves it under another idea, or into a chat, a terminal or a notes page in another pane.",
    "− / +" to "The small button on an idea folds or unfolds what is under it.",
    "Pinch" to "Zooms the map in and out; drag the empty map to move around it.",
)


/**
 * A chat pane's Agents and Background commands (3.7.2): each a count button with the live dot while any runs,
 * opening its list as a popover under it. The list's rows open the agent's view in the chat; Dismiss and
 * Dismiss all go to the server. What it counts comes from the open chat (ChatHeads).
 */
@Composable
private fun PaneAgentsButtons(chatId: String) {
    val facts = ChatHeads.of(chatId) ?: return
    val api = LocalAppServices.current.api
    val scope = rememberCoroutineScope()
    var open by remember(chatId) { mutableStateOf<String?>(null) }
    fun dismiss(ids: List<String>) { if (ids.isNotEmpty()) scope.launch { runCatching { api.chats.dismissAgents(chatId, ids) } } }
    for (kind in listOf(ChatAgentsList.AGENT, ChatAgentsList.TASK)) Box {
        ChatAgentsButton(kind, facts.agents, open == kind, { open = if (open == kind) null else kind })
        if (open == kind) ChatAgentsPopover(
            kind, facts.agents,
            onOpenAgent = { open = null; ChatSheetBus.open(chatId, ChatSheet.Agent(it)) },
            onDismiss = { dismiss(listOf(it)) },
            onDismissAll = { dismiss(ChatAgentsList.shown(facts.agents, kind).map { it.toolUseId }) },
            onClose = { open = null },
        )
    }
}

// ─── Its own sizes ───

/** A pane whose width is not known is taken as roomy: nothing folds. */
private val RoomyPane = 1000.dp
