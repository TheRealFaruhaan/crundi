package mv.obitech.crundi.ui.ds

import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import kotlinx.coroutines.delay
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import java.util.Locale
import mv.obitech.crundi.api.model.ChatIcon
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The chat panel's shared pieces (build spec 3, section 1.1), one for one with
 * the web's ds.css and crundi-ds.js: the two-line row, the sheet's separator
 * and note, the popover, the context meter, the send-key toggle, the wait
 * line, the alert line, the pull hint, the recorder and the chat icon. None of
 * them moves on its own: what changes is drawn when its value changes.
 */

// ─── Two-line row ──────────────────────────────────────────────────────────

/**
 * A row of two lines (the web's ds-row--2: an agent, a background command, a
 * waiting thing): a 12 status slot ([status], a DsStatusDot), the [name] 13 /
 * 500 over [sub] 12 in --t2 (each one line, an ellipsis), the [time] in mono
 * 12 --t2 and a 13 chevron in --t3 at the end. 48 high, 56 on a phone, radius
 * 6, padding 0 8. The part that opens ([onOpen]) is one button and presses to
 * --bg3 ([opens] false: a row that opens nothing, no chevron; [subMono] the
 * sub line in mono --t3, a time); [action] (Dismiss: a row DsIconButton "x") is a separate control
 * beside it.
 */
@Composable
fun DsRow2(
    name: String,
    onOpen: () -> Unit,
    modifier: Modifier = Modifier,
    sub: String? = null,
    time: String? = null,
    status: (@Composable () -> Unit)? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    action: (@Composable () -> Unit)? = null,
    opens: Boolean = true,
    subMono: Boolean = false,
    /** After the sub line, in 12 --t2 sans ("Open elsewhere, opens a copy" in the resume chooser). */
    subTail: String? = null,
    /** How many lines the name may take (1: one line and an ellipsis; the resume chooser lets a long title wrap). */
    nameMaxLines: Int = 1,
    /** At the end, before the chevron, in the part that opens (the resume chooser's context meter). */
    trailing: (@Composable () -> Unit)? = null,
    /** Before [sub], in mono, then " · " (the resume chooser's short id: the id alone is mono). */
    subMonoLead: String? = null,
    /** The chevron at the end of a row that opens (the resume chooser's rows have none). */
    chevron: Boolean = true,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled) && opens
    val high = if (dsPhone()) DsDimens.Row2HPhone else DsDimens.Row2H
    Row(modifier.fillMaxWidth().alpha(dsFade(enabled)), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        Row(
            Modifier
                .weight(1f)
                .dsFocusRing(focused && able, DsDimens.ShapeRow2, inside = true)
                .heightIn(min = high)
                .background(dsColor(if (pressed && able) DsColors.Pressed else Color.Transparent), DsDimens.ShapeRow2)
                .clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onOpen))
                .padding(horizontal = DsDimens.Row2PadH),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.RowGap),
        ) {
            Box(Modifier.width(DsDimens.Row2Status), contentAlignment = Alignment.Center) { if (status != null) status() }
            Column(Modifier.weight(1f)) {
                Text(name, style = DsType.Label, maxLines = nameMaxLines, overflow = TextOverflow.Ellipsis)
                if (!sub.isNullOrEmpty() && subTail.isNullOrEmpty() && subMonoLead.isNullOrEmpty()) Text(sub, style = if (subMono) DsType.Meta.merge(DsType.Figures) else DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
                else if (!subTail.isNullOrEmpty() || !subMonoLead.isNullOrEmpty()) Text(
                    buildAnnotatedString {
                        val sans = DsType.Meta.copy(color = DsColors.T2).toSpanStyle()
                        val parts = mutableListOf<Pair<String, SpanStyle>>()
                        if (!subMonoLead.isNullOrEmpty()) parts += subMonoLead to DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2).toSpanStyle()
                        if (!sub.isNullOrEmpty()) parts += sub to (if (subMono) DsType.Meta.merge(DsType.Figures) else DsType.Meta.copy(color = DsColors.T2)).toSpanStyle()
                        if (!subTail.isNullOrEmpty()) parts += subTail to sans
                        parts.forEachIndexed { i, (t, st) ->
                            if (i > 0) withStyle(sans) { append(" · ") }
                            withStyle(st) { append(t) }
                        }
                    },
                    // Two lines at most, so the tail is never the part cut off.
                    style = DsType.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
            }
            if (trailing != null) trailing()
            if (!time.isNullOrEmpty()) Text(time, style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2), maxLines = 1, softWrap = false)
            if (opens && chevron) DsIcon("chevron-right", size = DsDimens.Row2Chevron, tint = DsColors.T3)
        }
        if (action != null) action()
    }
}

// ─── Sheet: separator and closing note ────────────────────────────────────

/** A hairline between groups of a sheet's rows (the web's ds-sheet__sep): 1 of --line, 4 above and below. */
@Composable
fun DsSheetSeparator(modifier: Modifier = Modifier) {
    Box(modifier.padding(vertical = DsDimens.SheetSepV).fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
}

/**
 * A closing line under a sheet's rows (the web's ds-sheet__note): what a
 * choice costs, said before it is made. 12.5 in --t2, 12 above and 4 below,
 * lined up with the rows' text edge. A figure in it is a span in DsType.Figures.
 */
@Composable
fun DsSheetNote(text: AnnotatedString, modifier: Modifier = Modifier) {
    Text(
        text,
        style = DsType.Desc,
        modifier = modifier.fillMaxWidth().padding(PaddingValues(start = DsDimens.SheetRowPadH, end = DsDimens.SheetRowPadH, top = DsDimens.SheetNoteTop, bottom = DsDimens.SheetNoteBottom)),
    )
}

/** DsSheetNote in plain words. */
@Composable
fun DsSheetNote(text: String, modifier: Modifier = Modifier) = DsSheetNote(AnnotatedString(text), modifier)

// ─── Popover dialog ───────────────────────────────────────────────────────

/**
 * A popover: a small dialog by the control that opened it (the web's ds-pop:
 * Agents, Commands, Secrets for this chat, Scheduled messages). It floats as
 * a menu does (DsMenu: under the control or above it, 8 from the edges, the
 * 180 ms fade and 4 rise, the fade alone under reduced motion), on the menu's
 * surface, 240 to 392 wide. A touch outside, Back or Esc closes it
 * ([onDismiss]); opened with a keyboard, focus goes to its first control,
 * and Tab moves through it. On a phone it is a DsBottomSheet with the same
 * parts. [title], an optional [description] under it, an optional
 * [headAction] at the title's end ("Dismiss all"), the [content], and an
 * optional closing [note].
 */
@Composable
fun DsPopover(
    expanded: Boolean,
    onDismiss: () -> Unit,
    title: String,
    modifier: Modifier = Modifier,
    description: String? = null,
    note: String? = null,
    alignEnd: Boolean = true,
    headAction: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    if (!expanded) return
    if (dsPhone()) {
        // The head action on the title's line, the description straight under the title (F22, F23).
        DsBottomSheet(onDismiss = onDismiss, modifier = modifier, title = title, description = description, headAction = headAction) {
            content()
            if (note != null) DsSheetNote(note)
        }
        return
    }
    DsFloatingLayer(onDismiss, alignEnd) { inner -> DsPopoverPanel(title, modifier.then(inner), description, note, headAction, content) }
}

/**
 * The popover's panel where it stands: --bg2 with a hairline, radius 12, 6 of
 * padding, the floating shadow, 240 to 392 wide (never wider than the screen
 * less 8 each side). The title 13 / 500 with [headAction] at its end, the
 * [description] 12 in --t2, the content, the [note] 12 in --t2. DsPopover
 * floats this; on its own it is for previews and screenshots.
 */
@Composable
fun DsPopoverPanel(
    title: String,
    modifier: Modifier = Modifier,
    description: String? = null,
    note: String? = null,
    headAction: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val widest = (LocalConfiguration.current.screenWidthDp.dp - DsDimens.MenuMargin * 2).coerceIn(DsDimens.PopMinW, DsDimens.PopMaxW)
    Column(
        modifier
            .dsFloatShadow(DsDimens.RPop)
            .widthIn(min = DsDimens.PopMinW, max = widest)
            .width(IntrinsicSize.Max)
            .background(DsColors.Bg2, DsDimens.ShapePop)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapePop)
            .padding(DsDimens.Hairline + DsDimens.PopPad)
            .semantics { paneTitle = title }
            .verticalScroll(rememberScrollState()),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                title,
                style = DsType.Label,
                modifier = Modifier.weight(1f).padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.MenuPad, bottom = DsDimens.S05)).semantics { heading() },
            )
            if (headAction != null) headAction()
        }
        if (description != null) {
            Text(description, style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.dsNoWiden().padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S2)))
        }
        content()
        if (note != null) {
            Text(note, style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.dsNoWiden().padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.MenuPad, bottom = DsDimens.S1)))
        }
    }
}

// ─── Context meter ────────────────────────────────────────────────────────

/** The context meter's figures, as the web's CrundiDS.ctx writes them. */
object DsContext {
    /** A count of tokens used: "850", "136.0k", "1.2M". */
    fun used(n: Long): String = when {
        n < 1_000 -> n.coerceAtLeast(0).toString()
        n < 1_000_000 -> String.format(Locale.ROOT, "%.1fk", n / 1_000.0)
        else -> String.format(Locale.ROOT, "%.1fM", n / 1_000_000.0)
    }

    /** A window or a point in it: "1M", "1.5M", "400k", "200k" (whole thousands, one decimal of millions at most). */
    fun size(n: Long): String = when {
        n >= 1_000_000 -> (Math.round(n / 100_000.0) / 10.0).let { if (it == Math.floor(it)) "${it.toLong()}M" else "${it}M" }
        n >= 1_000 -> "${Math.round(n / 1_000.0)}k"
        else -> n.coerceAtLeast(0).toString()
    }

    /**
     * What the meter says to a screen reader and as its title: "Context: 136.0k of 1M, auto-compact at 400k",
     * then ", raised by Claude Code from 200k" when Claude Code raised the window itself ([raisedFrom], build spec 4, 3.3).
     */
    fun title(tokens: Long, window: Long, compactAt: Long, raisedFrom: Long = 0): String =
        "Context: " + used(tokens) + (if (window > 0) " of " + size(window) else "") + (if (compactAt > 0) ", auto-compact at " + size(compactAt) else "") +
            (if (raisedFrom > 0) ", raised by Claude Code from " + size(raisedFrom) else "")

    /** The figure beside the bar: "136.0k", or in a sheet row "136.0k of 1M". */
    fun value(tokens: Long, window: Long, long: Boolean): String = used(tokens) + if (long && window > 0) " of " + size(window) else ""
}

/**
 * How full a chat's context is (the web's ds-ctx): a 40 by 4 bar (48 with
 * [long], the phone sheet's Context row) on --bg3, filled in --t2 to
 * [tokens] of [window] (--warn past 100k, as the resume gauge), a 2 by 10
 * tick at [compactAt] where Claude Code compacts (the live point, after every
 * /autocompact; [raisedFrom] adds to the title), and the figure in mono 12
 * --t3 ("136.0k"; with [long] "136.0k of 1M"). No window known: the bar is
 * left out and the figure shows alone, in --warn with [warnFigure] (a long row of the resume chooser).
 */
@Composable
fun DsContextMeter(tokens: Long, window: Long, compactAt: Long, modifier: Modifier = Modifier, long: Boolean = false, raisedFrom: Long = 0, warnFigure: Boolean = false) {
    val title = DsContext.title(tokens, window, compactAt, raisedFrom)
    Row(
        modifier.clearAndSetSemantics { contentDescription = title },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.CtxGap),
    ) {
        if (window > 0) {
            val fill = (tokens.toFloat() / window).coerceIn(0f, 1f)
            val tick = if (compactAt in 1..window) compactAt.toFloat() / window else -1f
            val colour = if (tokens > DsDimens.CtxHeavyTokens) DsColors.CtxHeavy else DsColors.CtxFill
            Canvas(Modifier.size(if (long) DsDimens.CtxBarWLong else DsDimens.CtxBarW, DsDimens.CtxTickH)) {
                val barH = DsDimens.CtxBarH.toPx()
                val top = (size.height - barH) / 2
                val r = CornerRadius(DsDimens.RCtxBar.toPx())
                drawRoundRect(DsColors.CtxTrack, Offset(0f, top), Size(size.width, barH), r)
                if (fill > 0f) drawRoundRect(colour, Offset(0f, top), Size(size.width * fill, barH), r)
                if (tick >= 0f) {
                    val w = DsDimens.CtxTickW.toPx()
                    val x = (size.width * tick - w / 2).coerceIn(0f, size.width - w)
                    drawRect(DsColors.CtxTick, Offset(x, 0f), Size(w, size.height))
                }
            }
        }
        // No window to draw the bar against: a long one ([warnFigure]) says so with its figure in --warn.
        val figure = DsType.Meta.merge(DsType.Figures).let { if (warnFigure && window <= 0) it.copy(color = DsColors.Warn) else it }
        Text(DsContext.value(tokens, window, long), style = figure, maxLines = 1, softWrap = false)
    }
}

// ─── Send-key toggle ──────────────────────────────────────────────────────

/**
 * Which key sends (the web's ds-keys-tg): the key's caps and "sends", 12 in
 * --t3, 28 high, padding 0 8. [enterSends]: "Enter sends", else "Ctrl Enter
 * sends". A press swaps it ([onToggle]); a screen reader hears a toggle and
 * what a press does.
 */
@Composable
fun DsSendKeyToggle(enterSends: Boolean, onToggle: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val said = if (enterSends) "Enter sends" else "Ctrl Enter sends"
    Row(
        modifier
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && able, DsDimens.ShapeCtl)
            .heightIn(min = DsDimens.HSm)
            .background(dsColor(if (pressed && able) DsColors.Pressed else Color.Transparent), DsDimens.ShapeCtl)
            .toggleable(value = enterSends, interactionSource = src, indication = null, enabled = able, role = Role.Switch, onValueChange = { if (able) onToggle() })
            .clearAndSetSemantics {
                contentDescription = said
                stateDescription = if (enterSends) "Tap for Ctrl Enter" else "Tap for Enter"
            }
            .padding(horizontal = DsDimens.KeysTgPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.KeysTgGap),
    ) {
        if (!enterSends) DsKeycap("Ctrl")
        DsKeycap("Enter")
        Text("sends", style = DsType.Meta, maxLines = 1, softWrap = false)
    }
}

// ─── Wait line ────────────────────────────────────────────────────────────

/**
 * Words with `code` spans (between backticks) in Geist Mono, the rest as it
 * is: how the server writes a command or a path into what a chat waits on.
 */
fun dsCodeSpans(words: String): AnnotatedString = buildAnnotatedString {
    val parts = words.split('`')
    // An odd count of backticks leaves the last one as it is.
    val closed = if (parts.size % 2 == 1) parts.size else parts.size - 1
    for ((i, p) in parts.withIndex()) {
        if (i >= closed) { append('`'); append(p) }
        else if (i % 2 == 1) withStyle(SpanStyle(fontFamily = DsType.Mono, fontFeatureSettings = DsType.Tabular)) { append(p) }
        else append(p)
    }
}

/**
 * What a chat waits on (the web's ds-wait), just above the composer: a
 * button as wide as the composer, 28 high, no fill: a --warn dot (6) in a 16
 * ring of --warn at 40%, then the [words] 14 / 500 in --warn on one line, a
 * command or path in mono. A press goes to what it waits on ([onClick]).
 */
@Composable
fun DsWaitLine(words: String, onClick: () -> Unit, modifier: Modifier = Modifier, interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(true)
    Row(
        modifier
            .fillMaxWidth()
            .dsFocusRing(focused && able, DsDimens.ShapeCtl)
            .heightIn(min = DsDimens.WaitH)
            .clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick))
            .semantics { contentDescription = words.replace("`", "") },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.WaitGap),
    ) {
        Box(Modifier.size(DsDimens.WaitRing).border(DsDimens.WaitRingStroke, DsColors.WaitRing, CircleShape), contentAlignment = Alignment.Center) {
            Box(Modifier.size(DsDimens.WaitDot).background(DsColors.Warn, CircleShape))
        }
        Text(dsCodeSpans(words), style = DsType.Wait, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    }
}

// ─── Alert line ───────────────────────────────────────────────────────────

/**
 * One line of trouble above the composer's field (the web's ds-alert): an
 * alert-triangle 14 in --bad, the [text] 12.5 in --t1 (two lines at most),
 * an optional small default button ([actionLabel], "Retry"), and a 24 "x"
 * that dismisses it; --bad-dim, radius 8, padding 6 8. A screen reader is
 * told at once. Swiped sideways it goes too ([onDismiss]).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DsAlertLine(
    text: String,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    val dismiss by rememberUpdatedState(onDismiss)
    val swipe = with(LocalDensity.current) { DsDimens.AlertSwipe.toPx() }
    // A new line is a new box: one swiped away before is not still away.
    key(text) {
        // A swipe is told once, however often the box asks about it.
        val swiped = remember { booleanArrayOf(false) }
        val state = rememberSwipeToDismissBoxState(
            confirmValueChange = { v ->
                if (v != SwipeToDismissBoxValue.Settled && !swiped[0]) { swiped[0] = true; dismiss() }
                true
            },
            positionalThreshold = { swipe },
        )
        SwipeToDismissBox(state = state, backgroundContent = {}, modifier = modifier) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(DsColors.BadDim, DsDimens.ShapeAlert)
                    .semantics { liveRegion = LiveRegionMode.Assertive }
                    .padding(horizontal = DsDimens.AlertPadH, vertical = DsDimens.AlertPadV),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.AlertGap),
            ) {
                DsIcon("alert-triangle", size = DsDimens.AlertIcon, tint = DsColors.Bad)
                Text(text, style = DsType.Desc.copy(color = DsColors.T1), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                if (actionLabel != null && onAction != null) DsButton(actionLabel, onAction, small = true)
                DsIconButton("x", "Dismiss", onDismiss, row = true)
            }
        }
    }
}

// ─── Pull hint ────────────────────────────────────────────────────────────

/**
 * Under the last message while a finger pulls the log up past its end (the
 * web's ds-pull): a 20 ring with the aside icon 12 inside, its --accent
 * stroke drawn round to [progress] (0 to 1), and "Pull up for side chat" 13
 * in --t2; 40 high. Drawn from the finger's place only: nothing loops.
 */
@Composable
fun DsPullHint(progress: Float, modifier: Modifier = Modifier) {
    val p = progress.coerceIn(0f, 1f)
    Row(
        modifier.fillMaxWidth().heightIn(min = DsDimens.PullH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.PullGap, Alignment.CenterHorizontally),
    ) {
        Box(Modifier.size(DsDimens.PullRing), contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(DsDimens.PullRing)) {
                val w = DsDimens.PullRingStroke.toPx()
                val box = Size(size.width - w, size.height - w)
                val at = Offset(w / 2, w / 2)
                drawArc(DsColors.PullTrack, 0f, 360f, useCenter = false, topLeft = at, size = box, style = Stroke(w))
                if (p > 0f) drawArc(DsColors.PullRing, -90f, 360f * p, useCenter = false, topLeft = at, size = box, style = Stroke(w, cap = StrokeCap.Round))
            }
            DsIcon("aside", size = DsDimens.PullIcon, tint = DsColors.T2)
        }
        Text("Pull up for side chat", style = DsType.Hint, maxLines = 1)
    }
}

// ─── Recorder ─────────────────────────────────────────────────────────────

/** A recording's length as m:ss ("0:07", "12:40"). */
fun dsRecTime(seconds: Int): String = "${seconds.coerceAtLeast(0) / 60}:" + (seconds.coerceAtLeast(0) % 60).toString().padStart(2, '0')

/**
 * The voice recorder in the field's place (the web's ds-rec), 40 high: a
 * still 8 dot in --bad, the time in mono 12 --t1, five bars 2 wide and 4 to
 * 16 high in --t2 by [levels] (0 to 1, the newest five), what was heard so
 * far ([words], 13 in --t2, one line showing its end), then Cancel (ghost,
 * small) and Done (default, small: stop and leave the words in the field).
 * It draws again only when a value changes: still in silence.
 */
@Composable
fun DsRecorder(
    seconds: Int, levels: List<Float>, words: String, onCancel: () -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier,
    /** Where its Cancel is, in the root's pixels, each time it is placed: a held mic slides onto it to send nothing. */
    onCancelPlaced: ((androidx.compose.ui.geometry.Rect) -> Unit)? = null,
) {
    Row(
        modifier.fillMaxWidth().heightIn(min = DsDimens.RecH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.RecGap),
    ) {
        Box(Modifier.size(DsDimens.RecDot).background(DsColors.Bad, CircleShape).semantics { contentDescription = "Recording" })
        Text(dsRecTime(seconds), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T1), maxLines = 1, softWrap = false)
        Row(Modifier.height(DsDimens.RecBarMax).clearAndSetSemantics { }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.RecBarGap)) {
            val five = levels.takeLast(DsDimens.RecBars)
            for (i in 0 until DsDimens.RecBars) {
                val l = five.getOrNull(i - (DsDimens.RecBars - five.size))?.coerceIn(0f, 1f) ?: 0f
                Box(Modifier.size(DsDimens.RecBarW, DsDimens.RecBarMin + (DsDimens.RecBarMax - DsDimens.RecBarMin) * l).background(DsColors.T2, CircleShape))
            }
        }
        Text(words, style = DsType.Hint, maxLines = 1, overflow = TextOverflow.StartEllipsis, modifier = Modifier.weight(1f))
        DsButton(
            "Cancel", onCancel, variant = DsButtonVariant.Ghost, small = true,
            modifier = if (onCancelPlaced != null) Modifier.onGloballyPositioned { onCancelPlaced(it.boundsInRoot()) } else Modifier,
        )
        DsButton("Done", onDone, small = true)
    }
}

// ─── Chat icon ────────────────────────────────────────────────────────────

/**
 * A chat's icon before its title (the web's CrundiDS.chatIcon): the icon in
 * the text's own colour, or in its tint when the owner took colours (build
 * spec 3, O8). 13 in lists and the strip, 15 in a header, 20 in the picker
 * (DsDimens.ChatIcon*). Nothing when the chat has none.
 */
@Composable
fun DsChatIcon(icon: ChatIcon?, modifier: Modifier = Modifier, size: androidx.compose.ui.unit.Dp = DsDimens.ChatIconSm, tint: Color = LocalContentColor.current) {
    val name = icon?.name.orEmpty()
    if (name.isEmpty()) return
    DsIcon(name, modifier, size = size, tint = DsColors.ChatTints[icon?.color.orEmpty()] ?: tint)
}

/** How long a chat has worked, as the header's timer says it (D15): "0:42", "12:05", "1:02:09". Under 0 (a clock ahead of the server's) is 0:00. */
fun dsWorkTime(ms: Long): String {
    val s = (ms.coerceAtLeast(0) / 1000).toInt()
    val h = s / 3600
    val m = (s / 60) % 60
    val ss = (s % 60).toString().padStart(2, '0')
    return if (h > 0) "$h:${m.toString().padStart(2, '0')}:$ss" else "$m:$ss"
}

/**
 * The header's timer (build spec 3, D15, 3.7.5): how long the chat has been
 * working, counted from the server's [since] (ms), in mono figures --t2. It
 * ticks once a second, on the second, for as long as it is composed: the
 * caller draws it only while the chat works and its header shows, so a
 * still screen runs no timer. In pictures (inspection mode) it stands still.
 * [now] is the clock (tests give their own).
 */
@Composable
fun DsWorkTimer(since: Long, modifier: Modifier = Modifier, now: () -> Long = System::currentTimeMillis) {
    var at by remember(since) { mutableLongStateOf(now()) }
    if (!LocalInspectionMode.current) {
        LaunchedEffect(since) {
            while (true) {
                val n = now()
                at = n
                // To the next whole second of the count, so the figures turn over together.
                delay(1000L - ((n - since).coerceAtLeast(0) % 1000L))
            }
        }
    }
    Text(dsWorkTime(at - since), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2), maxLines = 1, softWrap = false, modifier = modifier.testTag(DS_WORK_TIMER))
}

/** The tag on the header's timer, for tests. */
const val DS_WORK_TIMER = "ds-work-timer"
