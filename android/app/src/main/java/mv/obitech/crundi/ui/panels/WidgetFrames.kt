package mv.obitech.crundi.ui.panels

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.runtime.withFrameNanos
import kotlinx.coroutines.CoroutineScope
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.api.model.WidgetGrant
import mv.obitech.crundi.ui.components.errorText
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSeparator
import mv.obitech.crundi.ui.ds.DsSubmenuChevron
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.LocalWorkbench
import mv.obitech.crundi.ui.workbench.WidgetPaneWish

/*
 * The widget frames on Android (build spec 6, 1.2; docs/design-system.md, Widgets, Slot frames), number for
 * number with the web's src/design-system/widgets.css: the card frame (dock, inline, the chip's popover) with its
 * 36 header, the alert line (approval, failed, did not start), the small badge, the top-bar chip and the "…"
 * menu of a card. The host draws the frame, the same for both formats; the widget draws only its body, which is
 * the card's content slot (PanelFrame today; the native renderer beside it in 6b).
 *
 * Nothing here moves on its own: a frame appears and stays still.
 */

/** Where a card frame sits (the web's wf-card--dock, --inline, --pop). */
enum class WidgetFrameKind { Dock, Inline, Pop }

/**
 * The card frame (wf-card): --bg2, a 1 px --line hairline (--line-2 and the one shadow on the popover), radius 12.
 * A dock is inset 8 above the chat's messages. [head] is its WidgetHead; [body] the widget, left out while
 * [collapsed] (the dock folded to its header).
 */
@Composable
fun WidgetCardFrame(
    kind: WidgetFrameKind,
    modifier: Modifier = Modifier,
    collapsed: Boolean = false,
    /** A dock card in the column beside the messages: inset 8 above and on its right, none on its left. */
    side: Boolean = false,
    head: @Composable () -> Unit,
    body: @Composable ColumnScope.() -> Unit,
) {
    val edge = if (kind == WidgetFrameKind.Pop) DsColors.Line2 else DsColors.Line
    Column(
        modifier
            .then(if (kind == WidgetFrameKind.Dock) Modifier.padding(start = if (side) 0.dp else DsDimens.S2, top = DsDimens.S2, end = DsDimens.S2) else Modifier)
            .then(if (kind == WidgetFrameKind.Inline) Modifier.widthIn(max = DsDimens.WidgetInlineMax) else Modifier)
            .then(if (kind == WidgetFrameKind.Pop) Modifier.dsFloatShadow(DsDimens.RCard) else Modifier)
            .fillMaxWidth()
            .clip(DsDimens.ShapeCard)
            .background(DsColors.Bg2)
            .border(DsDimens.Hairline, edge, DsDimens.ShapeCard),
    ) {
        head()
        if (!collapsed) Column(Modifier.fillMaxWidth(), content = body)
    }
}

/**
 * A card's way to bring its approval line into view from its header's "approve" (the web's badge button): [show]
 * runs [open] first (a folded card opens), then, once the line is drawn, scrolls it into view.
 */
class WidgetGrantView(val requester: BringIntoViewRequester, private val scope: CoroutineScope) {
    fun show(open: () -> Unit = {}) {
        open()
        scope.launch {
            // Two frames: the card opens, then its body (and the line) is laid out.
            withFrameNanos { }
            withFrameNanos { }
            runCatching { requester.bringIntoView() }
        }
    }
}

@Composable
fun rememberGrantView(): WidgetGrantView {
    val scope = rememberCoroutineScope()
    return remember { WidgetGrantView(BringIntoViewRequester(), scope) }
}

/**
 * A card frame's header (wf-head): 36 high, 0 4 0 12; the grid icon 14 --t3; the title 13/500 --t1 as the widget
 * gives it, one line; the [meta] 12 mono --t3, 8 after it, giving way first when room is short; an "approve"
 * badge while it waits; then [tools], row icon buttons 2 apart. [onTitle] makes the title the collapse toggle
 * (the dock's), [titleAction] what a screen reader hears for it.
 */
@Composable
fun WidgetHead(
    title: String,
    meta: String = "",
    modifier: Modifier = Modifier,
    approve: Boolean = false,
    onTitle: (() -> Unit)? = null,
    titleAction: String? = null,
    /** "approve" as a button: it brings the approval line into view (a folded card opens first). */
    onApprove: (() -> Unit)? = null,
    /** The width the 14 grid is centred in: a card over a list of rows takes their icon column's, so the icons line up. */
    iconBox: Dp = DsDimens.IconBtn,
    tools: @Composable RowScope.() -> Unit = {},
) {
    Row(
        modifier.fillMaxWidth().height(DsDimens.WidgetHead).padding(start = DsDimens.S3, end = DsDimens.S1),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Box(Modifier.width(iconBox), contentAlignment = Alignment.Center) { DsIcon("grid", size = DsDimens.IconBtn, tint = DsColors.T3) }
        // Over a list of rows, the title starts where the rows' names do: their icon-to-text gap (F94).
        if (iconBox != DsDimens.IconBtn) Spacer(Modifier.width(DsDimens.SheetRowGap - DsDimens.S2))
        WidgetHeadText(
            title, meta, approve, onApprove,
            Modifier.weight(1f).then(
                if (onTitle != null) Modifier.clickable(role = Role.Button, onClickLabel = titleAction, onClick = onTitle) else Modifier,
            ),
        )
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05), content = tools)
    }
}

/**
 * The title, the approve badge and the meta on one line: the badge keeps its room, the title takes what it needs
 * of the rest, and the meta what is left after the 8 gap (none: it is not drawn), as the web's flex-shrink 1000.
 */
@Composable
private fun WidgetHeadText(title: String, meta: String, approve: Boolean, onApprove: (() -> Unit)?, modifier: Modifier) {
    Layout(
        content = {
            Text(title, style = DsType.Label, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
            if (meta.isNotEmpty()) Text(meta, style = DsType.Meta.merge(DsType.Figures), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
            if (approve) WidgetBadge(
                "approve", WidgetTone.Warn,
                if (onApprove != null) Modifier.clip(DsDimens.ShapePill).clickable(role = Role.Button, onClickLabel = "Show what it asks for", onClick = onApprove)
                    .semantics { contentDescription = "Waiting for your approval: show what it asks for" }
                else Modifier,
            )
        },
        modifier = modifier,
    ) { ms, c ->
        val gap = DsDimens.S2.roundToPx()
        val hasMeta = meta.isNotEmpty()
        val badge = if (approve) ms.last().measure(Constraints()) else null
        val room = (c.maxWidth - (badge?.let { it.width + gap } ?: 0)).coerceAtLeast(0)
        val t = ms[0].measure(Constraints(maxWidth = room))
        val left = room - t.width - gap
        val m = if (hasMeta && left > 0) ms[1].measure(Constraints(maxWidth = left)) else null
        val h = listOfNotNull(t.height, m?.height, badge?.height).max()
        layout(c.maxWidth, h) {
            var x = 0
            t.placeRelative(x, (h - t.height) / 2); x += t.width
            // As the web's head: the title, its approval badge, then the meta (which gives way first).
            if (badge != null) { x += gap; badge.placeRelative(x, (h - badge.height) / 2); x += badge.width }
            if (m != null) m.placeRelative(x + gap, (h - m.height) / 2)
        }
    }
}

/** A small badge (wf-badge): 20 high, 0 6, radius 6, --bg3 and 12 --t2; "approve" on --warn-dim, "error" on --bad-dim. */
@Composable
fun WidgetBadge(text: String, tone: WidgetTone = WidgetTone.Neutral, modifier: Modifier = Modifier) {
    val (bg, fg) = when (tone) {
        WidgetTone.Warn -> DsColors.WarnDim to DsColors.Warn
        WidgetTone.Bad -> DsColors.BadDim to DsColors.Bad
        else -> DsColors.Bg3 to DsColors.T2
    }
    Box(modifier.height(DsDimens.WidgetBadge).background(bg, DsDimens.ShapePill).padding(horizontal = DsDimens.S1 + DsDimens.S05), contentAlignment = Alignment.Center) {
        Text(text, style = DsType.Pill.copy(color = fg), maxLines = 1, softWrap = false)
    }
}

/** A widget tone as the design system's status dot kind (the tab's list, a chip's tone): closed is the hollow parked dot. */
fun WidgetTone.dot(): DsDotKind = when (this) {
    WidgetTone.Ok -> DsDotKind.Ok
    WidgetTone.Warn -> DsDotKind.Warn
    WidgetTone.Bad -> DsDotKind.Bad
    WidgetTone.Closed -> DsDotKind.Parked
    WidgetTone.Neutral -> DsDotKind.Idle
    WidgetTone.Info -> DsDotKind.Info
}

/**
 * The alert line at the top of a widget's body (wf-alert): --bad-dim with the alert icon (could not be loaded, did
 * not start), or --warn-dim with the shield ([warn]: asking for more than it gets by default); 8 inside, radius
 * 8, 8 12 round it (0 above, first in the body); 12.5 --t1; [items] (what, then its detail in mono) and the
 * small buttons ([actions]) under the words.
 */
@Composable
fun WidgetAlert(
    text: String,
    modifier: Modifier = Modifier,
    warn: Boolean = false,
    sub: String? = null,
    items: List<Pair<String, String>> = emptyList(),
    actions: (@Composable RowScope.() -> Unit)? = null,
) {
    Row(
        modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S3, bottom = DsDimens.S2)
            .background(if (warn) DsColors.WarnDim else DsColors.BadDim, DsDimens.ShapeCtl)
            .padding(DsDimens.S2),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon(if (warn) "shield" else "alert-triangle", Modifier.padding(top = DsDimens.S05), size = DsDimens.IconBtn, tint = if (warn) DsColors.Warn else DsColors.Bad)
        Column(Modifier.weight(1f)) {
            Text(text, style = DsType.Desc.copy(color = DsColors.T1))
            if (sub != null) Text(sub, style = DsType.Desc.copy(color = DsColors.T1))
            if (items.isNotEmpty()) Column(Modifier.padding(top = DsDimens.S1 + DsDimens.S05), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                for ((what, detail) in items) Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                    Text(what, style = DsType.Meta.copy(color = DsColors.T2))
                    if (detail.isNotEmpty()) Text(detail, style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T1), maxLines = 3, overflow = TextOverflow.Ellipsis)
                }
            }
            if (actions != null) Row(Modifier.padding(top = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), content = actions)
        }
    }
}

/**
 * The approval line (3.9): what the widget asks for, Approve (small primary) and Not now (small ghost). Once
 * [approved] it says so in the line itself, not a toast, until the widget loads again with the approval.
 */
@Composable
fun WidgetGrantAlert(g: WidgetGrant, onApprove: () -> Unit, onLater: () -> Unit, modifier: Modifier = Modifier, approved: Boolean = false) {
    if (approved) { WidgetAlert("Approved", modifier, warn = true); return }
    WidgetAlert(
        "This widget is asking for more than it gets by default", modifier, warn = true,
        sub = "It keeps doing these after the chat that built it is gone",
        items = g.items.map { it.what to it.detail },
    ) {
        DsButton("Approve", onApprove, variant = DsButtonVariant.Primary, small = true, icon = "shield")
        DsButton("Not now", onLater, variant = DsButtonVariant.Ghost, small = true)
    }
}

/**
 * A widget chip of the top bar (wf-chip): 28, 0 10, radius 8, a 1 px --line hairline, at most 260; a 6 dot when
 * the widget names a [tone], the [label] 12 --t3, the [value] mono --t1, and the "approve" badge while it waits.
 * Pressed (or with its popover open), --bg3. A tap opens the widget. A screen reader hears "<title>: <value>" and
 * ", waiting for your approval".
 */
@Composable
fun WidgetTopChip(
    title: String,
    label: String,
    value: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tone: WidgetTone? = null,
    approve: Boolean = false,
    open: Boolean = false,
) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    Row(
        modifier.widthIn(max = DsDimens.TopChipMaxW).height(DsDimens.HSm)
            .background(if (pressed || open) DsColors.Bg3 else Color.Transparent, DsDimens.ShapeCtl)
            .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = chipSaid(title, value, approve) }
            .padding(horizontal = DsDimens.SegItemPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap),
    ) {
        if (tone != null) DsStatusDot(tone.dot())
        Text(label, style = DsType.Meta, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        if (value.isNotEmpty()) Text(value.take(60), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T1), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        if (approve) WidgetBadge("approve", WidgetTone.Warn)
    }
}

/**
 * A widget chip that draws its own face (wf-chip--face, a tablet's top bar, O7): the same 28 chip with 0 8 inside
 * and the widget's chip frame as its content, 24 high and as wide as the widget says ([faceWidth], 16 to 238; null
 * until it says). Its touches stay with the chip, which is one button (the web's frame the pointer passes through).
 * A face that comes up empty (0) gives way to the labelled chip. [live] false draws the face's place without a frame,
 * for the top bar's measuring passes, so each shown chip has one frame.
 */
@Composable
fun WidgetFaceChip(
    project: String,
    id: String,
    title: String,
    label: String,
    value: String,
    onClick: () -> Unit,
    faceWidth: Int?,
    onFaceWidth: (Int) -> Unit,
    modifier: Modifier = Modifier,
    tone: WidgetTone? = null,
    live: Boolean = true,
    open: Boolean = false,
) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val empty = faceWidth == 0
    val w = if (empty) 0.dp else (faceWidth?.dp ?: DsDimens.ChipFaceMinW).coerceIn(DsDimens.ChipFaceMinW, DsDimens.ChipFaceMaxW)
    androidx.compose.foundation.layout.Box(modifier.widthIn(max = DsDimens.TopChipMaxW).height(DsDimens.HSm)) {
        if (empty) WidgetTopChip(title, label, value, onClick, tone = tone, open = open)
        // The frame stays in one place in the tree (0 wide behind the labelled chip), so a face that comes later
        // still says so and the widget is never loaded twice.
        Row(
            if (empty) Modifier.width(0.dp).height(DsDimens.HSm)
            else Modifier.height(DsDimens.HSm)
                .background(if (pressed || open) DsColors.Bg3 else Color.Transparent, DsDimens.ShapeCtl)
                .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)
                .padding(horizontal = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (live) PanelFrame(project, id, "chipbar", Modifier.width(w).height(DsDimens.ChipFaceH), chip = true, onWidth = onFaceWidth)
            else androidx.compose.foundation.layout.Spacer(Modifier.width(w).height(DsDimens.ChipFaceH))
        }
        if (!empty) androidx.compose.foundation.layout.Box(
            Modifier.matchParentSize()
                .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
                .semantics { contentDescription = chipSaid(title, value, false) },
        )
    }
}

/**
 * A chip's labelled value at the end of its row (wf-chip-row__v: the fold's menu, the phone's More sheet, the
 * popover's list): the [label] in --t3 when it says more than the [title], then the [value] in mono --t2, at most
 * 200 together; then "approve" while it waits. Nothing when there is neither.
 */
@Composable
fun WidgetChipValue(title: String, label: String, value: String, approve: Boolean, style: androidx.compose.ui.text.TextStyle = DsType.SheetRow) {
    if (value.isEmpty() && !approve) return
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        if (value.isNotEmpty()) Text(
            androidx.compose.ui.text.buildAnnotatedString {
                if (label.isNotEmpty() && label != title) {
                    pushStyle(androidx.compose.ui.text.SpanStyle(color = DsColors.T3, fontFamily = style.fontFamily, fontFeatureSettings = ""))
                    append(label); append(" ")
                    pop()
                }
                append(value)
            },
            style = style.merge(DsType.Figures).copy(color = DsColors.T2),
            maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.widthIn(max = DsDimens.WidgetRowValueMax),
        )
        if (approve) WidgetBadge("approve", WidgetTone.Warn)
    }
}

/** What a screen reader hears for a chip (3.4): "<title>: <value>", and ", waiting for your approval". */
fun chipSaid(title: String, value: String, approve: Boolean): String =
    listOf(title, value).filter { it.isNotEmpty() }.joinToString(": ") + if (approve) ", waiting for your approval" else ""

// ─── The "…" of a card frame and a widget pane ───

/** What a "…" offers (O4): which rows a frame has. */
data class WidgetMoreRows(val collapse: Boolean = false, val keep: Boolean = true, val openTab: Boolean = true)

/** The rows of a dock's "…" (O4): Move to, Collapse or Expand, Open in the Widgets tab, Keep. */
val DockMore = WidgetMoreRows(collapse = true)
/** An inline card's "…": Move to, Open in the Widgets tab. */
val InlineMore = WidgetMoreRows(keep = false)
/** The chip popover's "…": Move to, Open in the Widgets tab, Keep. */
val PopMore = WidgetMoreRows()

/**
 * What the frames do to a widget: each says nothing when it works (the list's event redraws the frames) and
 * toasts the server's words when it does not. [project] is the project the screen shows.
 */
class WidgetOps(
    /** The project the screen shows (a widget's mute is kept under its own, else this). */
    val project: String = "",
    val move: (Widget, String) -> Unit = { _, _ -> },
    val collapse: (Widget, Boolean) -> Unit = { _, _ -> },
    val keep: (Widget) -> Unit = {},
    val close: (Widget) -> Unit = {},
    val openTab: (Widget) -> Unit = {},
    val openAsPane: (Widget) -> Unit = {},
    /** The inline card's Go to pane, once the widget is a pane: that pane comes into view and takes the focus. */
    val goToPane: (Widget) -> Unit = {},
) {
    companion object { val None = WidgetOps() }
}

/**
 * The frames' WidgetOps for [project], on the server's /api/widgets/user (stored keys unchanged, R6). [chat]: the
 * chat an inline card is in, so Open as a pane puts the pane beside it; [onPane], told when it is a pane now.
 */
@Composable
fun rememberWidgetOps(project: String, after: () -> Unit = {}, chat: String? = null, onPane: () -> Unit = {}): WidgetOps {
    val services = LocalAppServices.current
    val api = services.api
    val nav = LocalNavigator.current
    val wb = LocalWorkbench.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val shown = currentPanelProject()
    // What each project's workbench shows when it opens (the pane left there, until something says another).
    val kept = mv.obitech.crundi.ui.workbench.LocalWorkbenchStore.current
    val paneSaid by androidx.compose.runtime.rememberUpdatedState(onPane)
    return remember(api, project, nav, wb, chat, shown, kept) {
        // A card of another project's chat: its pane is in that project's workbench, which the shell switches to.
        val elsewhere = panelKey(project) != panelKey(shown)
        // That project's workbench opens on the widget's pane, not on the panel left there (F225), as ShellJump's.
        fun goThere(w: Widget) { kept.setShown(project, "w:widget-" + w.id); services.shell.selectProject(project) }
        fun run(fail: String, block: suspend () -> Unit, then: () -> Unit = {}) = scope.launch {
            try { block(); then(); after() } catch (e: ApiException) { Toast.makeText(ctx.applicationContext, fail + ": " + errorText(e), Toast.LENGTH_LONG).show() }
        }
        WidgetOps(
            project = shown,
            move = { w, s -> if (s != w.slot) run("Could not update the widget", { api?.widgets?.update(project, w.id, slot = s) }) },
            collapse = { w, c -> run("Could not update the widget", { api?.widgets?.update(project, w.id, collapsed = c) }) },
            keep = { w -> run("Could not update the widget", { api?.widgets?.update(project, w.id, pinned = !w.kept) }) },
            close = { w -> run("Could not close the widget", { api?.widgets?.update(project, w.id, closed = true) }) },
            openTab = { w -> WidgetsTabBus.open(w.id, project); nav.area(Area.Panels) },
            // As the web's: it moves to a pane of the workbench (opened if it was closed), which comes into view.
            openAsPane = { w ->
                run("Could not open the widget", { api?.widgets?.update(project, w.id, slot = "cell", closed = false) }) {
                    paneSaid()
                    if (elsewhere) { WidgetPaneWish.beside(w.id, chat.orEmpty()); goThere(w) }
                    else wb?.openWidget(w.id, w.title, chat)
                    nav.area(Area.Workbench)
                }
            },
            goToPane = { w ->
                if (elsewhere) goThere(w) else wb?.goToWidget(w.id)
                nav.area(Area.Workbench)
            },
        )
    }
}

/**
 * A card's "…" (O4): a menu by the button on a tablet, a sheet on the phone, with [rows]' items for [w]. "Move to…"
 * opens the slots, the current one ticked: a submenu beside its row on a tablet, the sheet's next step on the phone
 * (its back row first). [collapsed] is the dock's state for Collapse or Expand.
 */
@Composable
fun WidgetMoreButton(w: Widget, rows: WidgetMoreRows, ops: WidgetOps, collapsed: Boolean = false, onCollapse: (Boolean) -> Unit = {}) {
    var open by remember { mutableStateOf(false) }
    var moving by remember { mutableStateOf(false) }
    val phone = dsPhone()
    androidx.compose.foundation.layout.Box {
        DsIconButton("more", "More", { open = true; moving = false }, row = true, open = open && !phone)
        val done = { open = false; moving = false }
        if (open && phone) DsBottomSheet(onDismiss = done, title = if (moving) "Move to" else w.shownTitle) {
            WidgetMoreSheetRows(w, rows, ops, collapsed, onCollapse, moving, { moving = it }, done)
        }
        else DsMenu(open, done, alignEnd = true) {
            WidgetMoreMenuItems(w, rows, ops, collapsed, onCollapse, moving, { moving = it }, done)
        }
    }
}

/** The menu's items (a tablet): Move to… with its submenu beside it while [moving], then the frame's rows. */
@Composable
fun ColumnScope.WidgetMoreMenuItems(
    w: Widget, rows: WidgetMoreRows, ops: WidgetOps, collapsed: Boolean, onCollapse: (Boolean) -> Unit,
    moving: Boolean, onMove: (Boolean) -> Unit, done: () -> Unit,
) {
    WidgetMoveMenuItem(w, ops, moving, onMove, done)
    if (rows.collapse) DsMenuItem(if (collapsed) "Expand" else "Collapse", { done(); onCollapse(!collapsed) }, tick = false, icon = if (collapsed) "chevron-down" else "chevron-up")
    if (rows.openTab) DsMenuItem("Open in the Widgets tab", { done(); ops.openTab(w) }, tick = false, icon = "grid")
    if (rows.keep) DsMenuItem(KEEP_TITLE, { ops.keep(w) }, checked = w.kept, tick = false, icon = "star", description = KEEP_DESC)
    WidgetMuteMenuItem(w, ops.project)
}

/** "Move to…" in a menu, its slots in a submenu beside it, top to top (the design system's "beside its source"). */
@Composable
fun WidgetMoveMenuItem(w: Widget, ops: WidgetOps, moving: Boolean, onMove: (Boolean) -> Unit, done: () -> Unit) {
    androidx.compose.foundation.layout.Box {
        DsMenuItem("Move to…", { onMove(!moving) }, tick = false, icon = "move", selected = if (moving) true else null, trailing = { DsSubmenuChevron() })
        DsMenu(moving, { onMove(false) }, title = "Move to", beside = true) { WidgetMoveMenuItems(w, ops, done) }
    }
}

/** The places [w] can move to, the current one ticked. */
@Composable
fun ColumnScope.WidgetMoveMenuItems(w: Widget, ops: WidgetOps, done: () -> Unit) {
    for ((slot, label) in movableSlots(w)) DsMenuItem(label, { done(); ops.move(w, slot) }, selected = slot == w.slot)
}

/** The same rows in the phone's sheet; while [moving], the sheet's next step: the back row, then the places. */
@Composable
fun ColumnScope.WidgetMoreSheetRows(
    w: Widget, rows: WidgetMoreRows, ops: WidgetOps, collapsed: Boolean, onCollapse: (Boolean) -> Unit,
    moving: Boolean, onMove: (Boolean) -> Unit, done: () -> Unit,
) {
    if (moving) { WidgetMoveSheetRows(w, ops, { onMove(false) }, done); return }
    DsSheetRow("move", "Move to…", { onMove(true) }, chevron = true)
    if (rows.collapse) DsSheetRow(if (collapsed) "chevron-down" else "chevron-up", if (collapsed) "Expand" else "Collapse", { done(); onCollapse(!collapsed) })
    if (rows.openTab) DsSheetRow("grid", "Open in the Widgets tab", { done(); ops.openTab(w) })
    if (rows.keep) DsSheetRow("star", KEEP_TITLE, { ops.keep(w) }, checked = w.kept, description = KEEP_DESC)
    WidgetMuteSheetRow(w, ops.project)
}

/** Move to's step of a sheet: the back row ("‹ <the widget>"), then the places, the current one ticked. */
@Composable
fun ColumnScope.WidgetMoveSheetRows(w: Widget, ops: WidgetOps, onBack: () -> Unit, done: () -> Unit) {
    DsSheetRow("chevron-left", w.shownTitle, onBack)
    DsSheetSeparator()
    for ((slot, label) in movableSlots(w)) DsSheetRow(null, label, { done(); ops.move(w, slot) }, ticked = slot == w.slot, tickAtEnd = true)
}
