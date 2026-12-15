package mv.obitech.crundi.ui.workbench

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
    v.state == AgentState.NeedsInput -> DsPanelState(DsDotKind.Warn, "Needs input")
    v.state == AgentState.Working -> DsPanelState(DsDotKind.Ok, "Working", live = true)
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
        PaneKind.Chat -> PaneHead("message-square", v.title, onPc("Chat"), paneState(v), "Close chat", true)
        PaneKind.Terminal -> PaneHead("terminal", v.title, onPc("Terminal"), paneState(v), "Close terminal", true)
        PaneKind.Parked -> PaneHead(if (v.parkedAs == PaneKind.Chat) "message-square" else "terminal", v.title, parkedWhy(v.pane?.reason), paneState(v), "Close this pane for good", true)
        PaneKind.Pending -> PaneHead("plus", "New panel", null, null, "Remove", false)
        PaneKind.Panel -> PaneHead("grid", v.title, "Widget", null, "Close panel", false)
        else -> PaneHead(v.kind.icon, v.title, null, null, "Close panel", false)
    }
}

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
    body: @Composable ColumnScope.() -> Unit,
) {
    val phone = dsPhone()
    var size by remember { mutableStateOf(IntSize.Zero) }
    val density = LocalDensity.current
    val inner: @Composable () -> Unit = {
        Column(Modifier.fillMaxSize()) {
            DsTheme {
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
    var armed by remember(v.key) { mutableStateOf(false) }
    LaunchedEffect(armed) { if (armed) { delay(CLOSE_ARM_MS); armed = false } }
    var menu by remember { mutableStateOf(false) }
    var sheet by remember { mutableStateOf(false) }
    var help by remember { mutableStateOf(false) }
    // Text size opened from its folded row in "…": its menu opens where "…" was (the web's liveFontMenu).
    var fontMenu by remember { mutableStateOf(false) }
    var widthPx by remember { mutableIntStateOf(0) }
    val density = LocalDensity.current
    val live = v.kind == PaneKind.Chat || v.kind == PaneKind.Terminal
    // The frame's two borders are part of the pane's width; full screen and the phone have none.
    val frame = if (phone || full) 0.dp else DsDimens.Hairline * 2
    Box(Modifier.fillMaxWidth().onSizeChanged { widthPx = it.width }) {
        DsPanelHeader(
            icon = head.icon,
            title = head.title,
            kind = head.kind,
            state = head.state,
            chat = v.kind == PaneKind.Chat,
            named = TitleBy.marked(v.pane),
            onTitleClick = if (live) ({ actions.rename(v) }) else null,
            iconModifier = iconModifier,
            onMore = { if (phone) sheet = true else menu = true },
            moreOpen = menu || sheet,
            pinned = pinned,
            onPin = { actions.pin(v, sizeNow()) },
            full = full,
            onFull = { actions.full(v, !full) },
            onClose = { if (head.closeTwoStep && !armed) armed = true else { armed = false; actions.close(v) } },
            closeArmed = armed,
            phone = phone,
            frame = frame,
        ) { fold -> PaneTools(v, actions, fold, x, fontScale) { help = true } }
        if (menu) {
            val fold = DsPanelFold.of(with(density) { widthPx.toDp() } + frame, chat = v.kind == PaneKind.Chat)
            DsMenu(expanded = true, onDismiss = { menu = false }, alignEnd = true) {
                PaneMenuItems(v, actions, fold, x, pinned, full, fontScale, onHelp = { help = true }, onTextSize = { fontMenu = true }, sizeNow = sizeNow) { menu = false }
            }
        }
        DsMenu(expanded = fontMenu, onDismiss = { fontMenu = false }, title = "Text size", description = percent(fontScale), alignEnd = true) {
            TextSizeMenuItems(fontScale, { actions.font(v, it) }) { fontMenu = false }
        }
    }
    if (sheet) DsBottomSheet(onDismiss = { sheet = false }, title = head.title) {
        PaneSheetRowsOf(v, actions, x, pinned, full, fontScale, onHelp = { help = true }) { sheet = false }
    }
    if (help) MindmapHelp { help = false }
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
private fun RowScope.PaneTools(v: PaneView, actions: PaneActions, fold: DsPanelFold, x: PaneExtras, fontScale: Float, onHelp: () -> Unit) {
    when (v.kind) {
        PaneKind.Chat -> {
            x.plan?.let { DsPlanPill(it, { actions.plan(v) }, Modifier.padding(end = DsDimens.S1)) }
            val id = v.paneId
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
 * A chat's or terminal's own rows: Rename, Let Claude name it, Open as a bubble, Bring changes back, Ask on the side.
 * Bring changes back names the PC, as the web's liveMoreRows: "Bring changes back from Studio PC" ("the PC" when it
 * has no name), and while a pull runs "Bringing changes back from Studio PC: see how far it is".
 */
private fun ownRows(v: PaneView, actions: PaneActions, x: PaneExtras): List<MoreRow> = buildList {
    if (v.kind != PaneKind.Chat && v.kind != PaneKind.Terminal) return@buildList
    add(MoreRow("pencil", "Rename") { actions.rename(v) })
    if (TitleBy.offered(v.pane)) add(MoreRow("zap", "Let Claude name it") { actions.letClaudeName(v) })
    val id = v.paneId
    if (v.kind == PaneKind.Chat && id != null) add(MoreRow("layers", "Open as a bubble") { actions.bubble(v) })
    val pc = v.pane?.runsOn
    if (x.pull && pc != null) add(MoreRow("download", bringBackWords(pc)) { actions.bringBack(v) })
    if (x.aside && id != null) add(MoreRow("message-square", "Ask on the side") { ChatAsideBus.open(id) })
}

/** The workbench's Bring changes back row, in the web's words (liveMoreRows). */
internal fun bringBackWords(pc: ChatPc): String {
    val name = pc.name.ifEmpty { "the PC" }
    return if (pc.pulling) "Bringing changes back from $name: see how far it is" else "Bring changes back from $name"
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
        PaneKind.Parked, PaneKind.Pending -> Unit
        else -> if (!fold.tools) DsMenuItem("Refresh", go { actions.refresh(v) }, tick = false, icon = "refresh")
    }
    if (!fold.pinFull) {
        // A switch: the menu stays open on it, showing what it did.
        DsMenuItem("Pin size and position", { actions.pin(v, sizeNow()) }, checked = pinned, tick = false, icon = "pin")
        DsMenuItem(if (full) "Leave full screen" else "Full screen", go { actions.full(v, !full) }, tick = false, icon = if (full) "minimize" else "maximize")
    }
    if (folded) DsMenuSeparator()
    for (r in layoutRows(v, actions)) DsMenuItem(r.title, go(r.act), tick = false, icon = r.icon, unavailable = r.why != null, description = r.why)
    val own = ownRows(v, actions, x)
    if (own.isNotEmpty()) DsMenuSeparator()
    for (r in own) DsMenuItem(r.title, go(r.act), tick = false, icon = r.icon)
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
) = PaneSheetRowsOf(v, actions, rememberPaneExtras(v), pinned, full, fontScale, onHelp, done)

@Composable
private fun ColumnScope.PaneSheetRowsOf(
    v: PaneView,
    actions: PaneActions,
    x: PaneExtras,
    pinned: Boolean,
    full: Boolean,
    fontScale: Float,
    onHelp: () -> Unit,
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
    // The pane's own buttons, as rows.
    when (v.kind) {
        PaneKind.Chat -> {
            val id = v.paneId
            // No pill on the phone: "Planning" is the sheet's first line, in the pill's own words (the web's info row, F334).
            if (x.plan == DsPlanStatus.Planning) {
                DsSheetInfo(x.plan.said)
                DsMenuSeparator()
            }
            // The header's own tools in its order (the web's C2): the plan pill (a row only where it reads the plan), Secrets, Text size.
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
        PaneKind.Parked, PaneKind.Pending -> Unit
        else -> DsSheetRow("refresh", "Refresh", go { actions.refresh(v) })
    }
    // Then Pin and Full screen, then Q11's items (Split, Move; a chat's or terminal's Rename and the rest), as the web's (C2).
    PinFullRows(v, actions, pinned, full, done)
    DsMenuSeparator()
    for (r in layoutRows(v, actions)) DsSheetRow(r.icon, r.title, go(r.act), unavailable = r.why != null, description = r.why)
    if (live) {
        DsMenuSeparator()
        for (r in ownRows(v, actions, x)) DsSheetRow(r.icon, r.title, go(r.act))
    }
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
fun PaneMenuBody(v: PaneView, actions: PaneActions, onDismiss: () -> Unit = {}, width: Dp = 1000.dp, pinned: Boolean = false, full: Boolean = false, fontScale: Float = 1f) {
    val x = rememberPaneExtras(v)
    DsTheme {
        DsMenuPanel {
            PaneMenuItems(v, actions, DsPanelFold.of(width, chat = v.kind == PaneKind.Chat), x, pinned, full, fontScale, onHelp = {}, onTextSize = {}, sizeNow = { null }, done = onDismiss)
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

