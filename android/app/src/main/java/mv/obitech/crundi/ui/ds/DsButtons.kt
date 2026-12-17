package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.zIndex
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** A button's kinds. One primary per view. */
enum class DsButtonVariant {
    /** --bg2 with a hairline: everything that is not the main thing. */
    Default,
    /** The --t1 fill with dark text: the one main thing on a view. */
    Primary,
    /** No fill or border: low-weight actions. */
    Ghost,
    /** The default button with a --bad label: delete, stop. Never a red fill. */
    Danger,
}

/**
 * A button: 32 high (28 with `small`) and taller only when the phone's font
 * is larger, radius 8, the label at 13 / 500 on one line. `icon` is an ICON_PATHS name before the label.
 *
 * `busy` puts a spinner where the icon is and takes no press, at full
 * opacity; the caller sets the label to what is happening ("Resuming…").
 * Pressed, it keeps its fill and its text and shrinks to 98%: that is all a
 * press does to a button (the lighter fill is the web's hover, which a finger
 * does not have).
 *
 * Every kind has a hairline round it, clear on the primary and the ghost, and
 * the hairline lies outside the padding as on the web: 1 + 12 before the label.
 */
@Composable
fun DsButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: DsButtonVariant = DsButtonVariant.Default,
    small: Boolean = false,
    icon: String? = null,
    busy: Boolean = false,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val live = dsEnabled(enabled) && !busy
    val down = pressed && live
    val fill = when (variant) {
        DsButtonVariant.Primary -> DsColors.T1
        DsButtonVariant.Ghost -> Color.Transparent
        DsButtonVariant.Default, DsButtonVariant.Danger -> DsColors.Bg2
    }
    val fg = when (variant) {
        DsButtonVariant.Primary -> DsColors.Bg0
        DsButtonVariant.Ghost -> DsColors.T2
        DsButtonVariant.Danger -> DsColors.DangerLabel
        DsButtonVariant.Default -> DsColors.T1
    }
    val outlined = variant == DsButtonVariant.Default || variant == DsButtonVariant.Danger
    Row(
        modifier
            .then(dsPressScale(down))
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && live, DsDimens.ShapeCtl)
            .heightIn(min = if (small) DsDimens.HSm else DsDimens.HCtl)
            .background(fill, DsDimens.ShapeCtl)
            .then(if (outlined) Modifier.border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl) else Modifier)
            .clickable(interactionSource = src, indication = null, enabled = live, role = Role.Button, onClick = dsGuard(live, onClick))
            // The hairline (clear on a primary and a ghost) lies outside the padding.
            .padding(horizontal = DsDimens.Hairline + if (small) DsDimens.BtnPadHSm else DsDimens.BtnPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.BtnGap, Alignment.CenterHorizontally),
    ) {
        if (busy) DsSpinner(onPrimary = variant == DsButtonVariant.Primary)
        else if (icon != null) DsIcon(icon, size = DsDimens.BtnIcon, tint = fg)
        // A label never breaks: a row that cannot fit its buttons wraps the buttons, not their words.
        Text(text, style = (if (small) DsType.LabelSm else DsType.Label).copy(color = fg), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * An icon on its own as a button: 28 square (24 with `row`, for a row's
 * actions), the icon at 14 (13) in --t3. `label` is what it does, for a
 * screen reader: there is no icon button without one.
 *
 * `on` makes it a toggle (pin, mute): true or false is its state, drawn with
 * the icon in --t1 when on and told to a screen reader both ways; leave it
 * null for a button that just does something. `open` is while its menu or
 * sheet is open (the --bg3 fill and the icon in --t1). Pressed, it takes the
 * --bg3 fill and its icon keeps the colour it had. `count` makes it the icon
 * button with a count (the secrets key and "2", in Geist Mono 12 / 500): the
 * number shows from 1 up. `text` draws a few letters in the icon's place
 * (the web's .shl-ph__txt, 12 / 500: Text size's "Aa"), in the icon's colour;
 * `icon` stays the button's icon where it becomes a row.
 *
 * `live` draws the live green dot after the count while what it counts runs
 * (the chat header's Agents and Background commands, build spec 3, 3.7.2).
 * `mark` is one 8 dot with a --bg0 ring at the button's top end corner (the
 * phone's "…" with agents: live green while any runs, grey when all have
 * finished, O3e); `markLive` pulses it. Both stand still at rest.
 */
@Composable
fun DsIconButton(
    icon: String,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    row: Boolean = false,
    on: Boolean? = null,
    open: Boolean = false,
    count: Int? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    text: String? = null,
    live: Boolean = false,
    mark: DsDotKind? = null,
    markLive: Boolean = false,
) {
    if (mark != null) {
        Box(modifier) {
            DsIconButton(icon, label, onClick, Modifier, row, on, open, count, enabled, interactionSource, text, live)
            DsStatusDot(mark, Modifier.align(Alignment.TopEnd).offset(x = DsDimens.DotRailRing, y = -DsDimens.DotRailRing), rail = true, live = markLive)
        }
        return
    }
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val down = pressed && able
    val fill = if (down || open) DsColors.Pressed else Color.Transparent
    val fg = if (open || on == true) DsColors.T1 else DsColors.T3
    val side = if (row) DsDimens.IbRow else DsDimens.HSm
    val act = if (on != null) {
        Modifier.toggleable(value = on, interactionSource = src, indication = null, enabled = able, role = Role.Button, onValueChange = { if (able) onClick() })
    } else {
        Modifier.clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick))
    }
    Row(
        modifier
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && able, DsDimens.ShapeCtl)
            .then(if (count != null) Modifier.heightIn(min = side) else Modifier.size(side))
            .background(dsColor(fill), DsDimens.ShapeCtl)
            .then(act)
            .semantics { contentDescription = label }
            .then(if (count != null) Modifier.padding(horizontal = DsDimens.IbCountPadH) else Modifier),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.IbCountGap, Alignment.CenterHorizontally),
    ) {
        if (text != null) Text(text, style = DsType.LabelSm.copy(color = dsColor(fg)), maxLines = 1, softWrap = false)
        else DsIcon(icon, size = if (row) DsDimens.IbRowIcon else DsDimens.IconBtn, tint = dsColor(fg))
        if (count != null && count > 0) {
            Text(count.toString(), style = DsType.LabelSm.merge(DsType.Figures).copy(color = DsColors.T2), maxLines = 1, softWrap = false)
            if (live) DsStatusDot(DsDotKind.Ok, live = true)
        }
    }
}

/**
 * The split button (Send and its options): one --t1 fill in two halves. The
 * main half does the thing; the narrow half opens the choices (`onMore`) and
 * is white while `open`. Each half presses (it keeps its fill and shrinks to
 * 98%), focuses and can be disabled on its own; `enabled = false` disables
 * the whole.
 *
 * Without `onMore` it is the plain half alone, 28 square with all four
 * corners round: Send where there is nothing to choose (a terminal).
 *
 * `label` and `moreLabel` say what each half does, for a screen reader.
 * `mainWidth` is the main half's width: 28 (DsDimens.SplitMainW) unless a
 * place of the design widens it (the terminal input's Send: TinSendW, 32).
 */
@Composable
fun DsSplitButton(
    icon: String,
    label: String,
    onMain: () -> Unit,
    moreLabel: String? = null,
    onMore: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
    open: Boolean = false,
    enabled: Boolean = true,
    mainEnabled: Boolean = true,
    moreEnabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    moreInteractionSource: MutableInteractionSource? = null,
    mainWidth: Dp = DsDimens.SplitMainW,
) {
    val able = dsEnabled(enabled)
    // A second half is a button of its own: it has to say what it does.
    require(onMore == null || moreLabel != null) { "DsSplitButton with onMore needs moreLabel: what the second half does, for a screen reader" }
    Row(modifier.alpha(dsFade(enabled)), verticalAlignment = Alignment.CenterVertically) {
        SplitHalf(icon, label, onMain, mainWidth, DsDimens.IconBtn, if (onMore == null) DsDimens.ShapeCtl else DsDimens.ShapeSplitMain, held = false, enabled = able && mainEnabled, dim = enabled && !mainEnabled, divider = false, source = interactionSource)
        if (onMore != null) {
            SplitHalf("chevron-down", moreLabel.orEmpty(), onMore, DsDimens.SplitMoreW, DsDimens.SplitMoreIcon, DsDimens.ShapeSplitMore, held = open, enabled = able && moreEnabled, dim = enabled && !moreEnabled, divider = true, source = moreInteractionSource)
        }
    }
}

@Composable
private fun SplitHalf(
    icon: String,
    label: String,
    onClick: () -> Unit,
    width: Dp,
    iconSize: Dp,
    shape: RoundedCornerShape,
    held: Boolean,
    enabled: Boolean,
    dim: Boolean,
    divider: Boolean,
    source: MutableInteractionSource?,
) {
    val src = dsSource(source)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val down = pressed && enabled
    Box(
        Modifier
            // The half in focus goes on top, so its outline is whole where the halves meet.
            .zIndex(if (focused && enabled) 1f else 0f)
            .then(dsPressScale(down))
            .alpha(dsFade(!dim))
            .dsFocusRing(focused && enabled, shape)
            .size(width, DsDimens.HSm)
            .background(dsColor(if (held && enabled) DsColors.PrimaryHover else DsColors.T1), shape)
            .drawBehind {
                if (divider) drawLine(DsColors.SplitDivider, Offset(DsDimens.Hairline.toPx() / 2, 0f), Offset(DsDimens.Hairline.toPx() / 2, size.height), DsDimens.Hairline.toPx())
            }
            .clickable(interactionSource = src, indication = null, enabled = enabled, role = Role.Button, onClick = dsGuard(enabled, onClick))
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        DsIcon(icon, size = iconSize, tint = DsColors.Bg0)
    }
}
