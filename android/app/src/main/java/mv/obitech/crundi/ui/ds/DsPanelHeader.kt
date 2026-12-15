package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A panel's live state in its header: the dot and the word ("Working", "Needs
 * input", "Waiting", "Exited"). No word draws the dot alone (an idle chat:
 * Q12); [say] is then what the dot says to a screen reader.
 */
@Immutable
data class DsPanelState(val dot: DsDotKind, val word: String? = null, val live: Boolean = false, val say: String? = null)

/**
 * What a panel's header gives up at its own width (the build spec's 3.6, the
 * web's container queries on .shl-panel). Never the window's width.
 *
 * Every panel: under 520 the kind goes; under 360 the per-panel buttons, Pin
 * and Full screen join the "…" menu (Close never folds). The chat panel, by
 * the design's numbers (Q13): under 591 Text size, Pin and Full screen into
 * "…"; under 531 the kind; under 496 the word "Working" (the dot stays); under
 * 439 Secrets into "…". The title has no minimum of its own (the web's
 * C2): it truncates first.
 *
 * On the phone the header is "…" and Close only, whatever its width.
 */
@Immutable
data class DsPanelFold(
    val kind: Boolean,
    val word: Boolean,
    /** Pin and Full screen show as buttons (false: they are rows of the "…" menu). */
    val pinFull: Boolean,
    /** The per-panel buttons show (false: all of them are in "…"). */
    val tools: Boolean,
    /** The chat's Text size shows as a button. */
    val textSize: Boolean,
    /** The chat's Secrets shows as a button. */
    val secrets: Boolean,
) {
    companion object {
        /** The fold for a panel `width` wide; `chat` for the chat panel's own numbers. */
        fun of(width: Dp, chat: Boolean = false, phone: Boolean = false): DsPanelFold {
            if (phone) return DsPanelFold(kind = false, word = true, pinFull = false, tools = false, textSize = false, secrets = false)
            val narrow = width < DsDimens.PhFoldTools
            return if (chat) DsPanelFold(
                kind = width >= DsDimens.PhChatFoldKind,
                word = width >= DsDimens.PhChatFoldWord,
                pinFull = width >= DsDimens.PhChatFoldMenu && !narrow,
                tools = !narrow,
                textSize = width >= DsDimens.PhChatFoldMenu && !narrow,
                secrets = width >= DsDimens.PhChatFoldSecrets && !narrow,
            ) else DsPanelFold(
                kind = width >= DsDimens.PhFoldKind,
                word = true,
                pinFull = !narrow,
                tools = !narrow,
                textSize = !narrow,
                secrets = !narrow,
            )
        }
    }
}

/**
 * One header for every panel kind (the web's ds-ph): 40 high, padding 0 4 0
 * 12, gap 8, a hairline under it, and no background of its own: it is the
 * panel's (--bg1 in a framed panel, --bg0 frameless on the phone and in full
 * screen). Its folds are by the panel's width (DsPanelFold): the header's own
 * width plus `frame`, the frame's two borders round it (none on the phone). Left to right: the kind's
 * icon (15, --t3; `iconModifier` makes it the drag handle), the title (13 /
 * 500, truncating; tap to rename with `onTitleClick`), the pencil mark when the
 * person named it, the kind (12 --t3), the state (dot and 12 --t2 word); then
 * the tools in the fixed order (Q11): per-panel buttons (`tools`, given the
 * fold so it knows what still shows), "…" (`onMore`, every panel has it), Pin,
 * Full screen, Close.
 *
 * In full screen (`full = true`) Full screen reads "Leave full screen" and
 * Close is hidden. `closeArmed` is the first press of a two-step close: Close
 * then reads "Sure?" in --bad (the caller disarms after 3 s).
 *
 * The phone's header (`phone`) is 48 with the title at 15 / 500, and only "…"
 * and Close: "…" opens the panel's sheet with everything else as rows.
 *
 * The tools row is 28 icon buttons 2 apart (the web's --ds-reach: 1px; P10).
 * DsTheme widens each one's touch area to 44, and where two such areas overlap
 * Compose gives the touch to the button nearer the finger, so a press never
 * lands on a neighbour.
 */
@Composable
fun DsPanelHeader(
    icon: String,
    title: String,
    modifier: Modifier = Modifier,
    kind: String? = null,
    state: DsPanelState? = null,
    chat: Boolean = false,
    named: Boolean = false,
    onTitleClick: (() -> Unit)? = null,
    iconModifier: Modifier = Modifier,
    onMore: () -> Unit,
    moreOpen: Boolean = false,
    pinned: Boolean? = null,
    onPin: (() -> Unit)? = null,
    full: Boolean? = null,
    onFull: (() -> Unit)? = null,
    onClose: (() -> Unit)? = null,
    closeArmed: Boolean = false,
    phone: Boolean = dsPhone(),
    frame: Dp = if (phone) 0.dp else DsDimens.Hairline * 2,
    tools: @Composable RowScope.(DsPanelFold) -> Unit = {},
) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
        // The folds are panel widths: the header is the panel less its frame's two borders.
        val fold = DsPanelFold.of(maxWidth + frame, chat, phone)
        Row(
            Modifier
                .fillMaxWidth()
                .height(if (phone) DsDimens.PhPhone else DsDimens.PanelHeader)
                .drawBehind {
                    val y = size.height - DsDimens.Hairline.toPx() / 2
                    drawLine(DsColors.Line, Offset(0f, y), Offset(size.width, y), DsDimens.Hairline.toPx())
                }
                .padding(start = DsDimens.PhPadStart, end = DsDimens.PhPadEnd),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.PhGap),
        ) {
            DsIcon(icon, iconModifier, size = DsDimens.PhIcon, tint = DsColors.T3)
            val titleStyle = if (phone) DsType.PhTitlePhone else DsType.Label
            Row(
                Modifier.weight(1f),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.PhGap),
            ) {
                Row(Modifier.weight(1f, fill = false), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                    // Tap to rename: no ripple; keyboard focus draws the ring 2 out, radius 4 (the web's .ds-ph__title button).
                    val titleSrc = remember { MutableInteractionSource() }
                    val titleFocused by titleSrc.collectIsFocusedAsState()
                    Text(
                        title,
                        style = titleStyle,
                        maxLines = 1,
                        softWrap = false,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .weight(1f, fill = false)
                            .then(
                                if (onTitleClick != null) Modifier
                                    .dsFocusRing(titleFocused, DsDimens.ShapeKbd)
                                    .clickable(interactionSource = titleSrc, indication = null, role = Role.Button, onClickLabel = "Rename", onClick = onTitleClick)
                                else Modifier,
                            )
                            .semantics { heading() },
                    )
                    if (named) DsIcon("pencil", size = DsDimens.IconRow, tint = DsColors.T3, contentDescription = "You named this")
                }
                if (kind != null && fold.kind) Text(kind, style = DsType.Meta, maxLines = 1, softWrap = false)
                if (state != null) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.ConnGap)) {
                        DsStatusDot(state.dot, live = state.live, label = if (state.word == null || !fold.word) state.word ?: state.say else null)
                        if (state.word != null && fold.word) Text(state.word, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, softWrap = false)
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.PhToolsGap)) {
                if (!phone && fold.tools) tools(fold)
                DsIconButton("more", if (phone) "Panel options" else "More", onMore, open = moreOpen)
                if (!phone && fold.pinFull) {
                    if (onPin != null) DsIconButton("pin", "Pin size and position", onPin, on = pinned == true)
                    if (onFull != null) {
                        val leave = full == true
                        DsIconButton(if (leave) "minimize" else "maximize", if (leave) "Leave full screen" else "Full screen", onFull)
                    }
                }
                if (onClose != null && full != true) {
                    if (closeArmed) ArmedClose(onClose)
                    else DsIconButton("x", "Close", onClose)
                }
            }
        }
    }
}

/**
 * Close, pressed once (the web's .ds-ph__close.is-armed): the icon button widened to its word, 28 high, padding 0
 * 8, radius 8, "Sure?" in 12 / 500 --bad on --bad-dim, no border. A second press closes; the caller disarms after 3 s.
 */
@Composable
private fun ArmedClose(onClose: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    Box(
        Modifier
            .dsFocusRing(focused, DsDimens.ShapeCtl)
            .heightIn(min = DsDimens.HSm)
            .background(DsColors.BadDim, DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClose)
            .semantics { contentDescription = "Close, sure?" }
            .padding(horizontal = DsDimens.S2),
        contentAlignment = Alignment.Center,
    ) {
        Text("Sure?", style = DsType.LabelSm.copy(color = DsColors.Bad), maxLines = 1, softWrap = false)
    }
}

/**
 * A panel's frame (the web's ds-pn): --bg1, a 1 --line border (--line-2 when
 * the panel has focus; no accent), radius 12. On the phone no border and no
 * radius, on --bg0.
 */
@Composable
fun DsPanelFrame(
    modifier: Modifier = Modifier,
    focused: Boolean = false,
    phone: Boolean = dsPhone(),
    content: @Composable BoxScope.() -> Unit,
) {
    val m = if (phone) modifier.background(DsColors.Bg0)
    else modifier
        .background(DsColors.Bg1, DsDimens.ShapePanelFrame)
        .border(DsDimens.Hairline, if (focused) DsColors.Line2 else DsColors.Line, DsDimens.ShapePanelFrame)
        .padding(DsDimens.Hairline)
        .clip(DsDimens.ShapePanelFrame)
    Box(m, content = content)
}
