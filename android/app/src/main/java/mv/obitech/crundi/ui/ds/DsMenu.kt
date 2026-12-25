package mv.obitech.crundi.ui.ds

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsTouchArea
import mv.obitech.crundi.ui.theme.DsType

/**
 * A menu, floating by the control that opened it. Put it beside that control
 * (inside the same Box): it opens under it, or above when there is no room,
 * and stays 8 from the screen's edges. `alignEnd` lines its right edge up
 * with the control's instead of its left. `beside` opens it beside the
 * control instead, top to top (a submenu beside its row; the side with room).
 *
 * A touch outside or Back closes it (`onDismiss`); the screen owns
 * `expanded`. It arrives with a 180 ms fade and a 4 rise; under reduced
 * motion, the fade only. Opened with a keyboard or a D-pad, focus goes to
 * its first item; opened by a finger, nothing takes focus. Fill it with
 * DsMenuItem and DsMenuSeparator. `note` is a closing line under the items:
 * what a choice costs, said before it is made.
 */
@Composable
fun DsMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    title: String? = null,
    description: String? = null,
    note: AnnotatedString? = null,
    alignEnd: Boolean = false,
    beside: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    if (!expanded) return
    DsFloatingLayer(onDismiss, alignEnd, beside) { inner -> DsMenuPanel(modifier.then(inner), title, description, note, content) }
}

/**
 * The floating layer under a menu and a popover: a window of its own by the
 * control that opened it (under it, or above when there is no room, 8 from
 * the screen's edges), the 180 ms fade and 4 rise (the fade alone under
 * reduced motion), the shadow's room round the panel, a touch outside or Back
 * closing it, and focus to its first control when opened with a keyboard or a
 * D-pad. [panel] draws the panel with the modifier it is given.
 */
@Composable
internal fun DsFloatingLayer(onDismiss: () -> Unit, alignEnd: Boolean, beside: Boolean = false, panel: @Composable (Modifier) -> Unit) {
    val density = LocalDensity.current
    // The shadow needs room inside the popup's own window, or the window cuts it off: its blur, and how far down it lies.
    val room = DsDimens.FloatShadowBlur + DsDimens.FloatShadowY
    // How much of that room the window really has on each axis: the layout below says, the position reads it.
    val used = remember { MenuRoom() }
    val position = remember(density, alignEnd, beside) {
        with(density) { MenuPosition(DsDimens.MenuMargin.roundToPx(), DsDimens.S1.roundToPx(), used, alignEnd, beside) }
    }
    val still = motionStill()
    val inspect = LocalInspectionMode.current
    val shown = remember { Animatable(if (inspect) 1f else 0f) }
    LaunchedEffect(Unit) { if (inspect) shown.snapTo(1f) else shown.animateTo(1f, tween(DsMotion.Enter, easing = DsMotion.Ease)) }
    val first = remember { FocusRequester() }
    // Not clipped to the screen: the window is the panel and the shadow's room, and the room may lie past an edge.
    Popup(popupPositionProvider = position, onDismissRequest = onDismiss, properties = PopupProperties(focusable = true, clippingEnabled = false)) {
        // With a keyboard or a D-pad, focus goes to the first item. Opened by a finger, nothing takes focus.
        val input = LocalInputModeManager.current
        LaunchedEffect(Unit) { if (input.inputMode != InputMode.Touch) runCatching { first.requestFocus() } }
        // The popup is a window of its own: the smallest touch area is set again inside it.
        DsTouchArea {
            Layout(
                content = { panel(Modifier.focusRequester(first).focusGroup().pointerInput(Unit) { detectTapGestures { } }) },
                modifier = Modifier
                    .pointerInput(Unit) { detectTapGestures { onDismiss() } }
                    // The fading layer holds the shadow's room as well as the panel: a layer that is not yet whole is
                    // cut to its own bounds, and a layer the panel's size would leave the shadow out until the fade ends.
                    .graphicsLayer {
                        alpha = shown.value
                        translationY = if (still) 0f else (1f - shown.value) * DsDimens.MenuRise.toPx()
                    },
            ) { measurables, constraints ->
                // A popup's content is never measured larger than the display. So the panel is measured first, with the
                // display less the margin on each side (its own limit), and the shadow's room is what is left of the
                // display round it, up to the whole room: on a phone a wide menu keeps its width and the room gives way.
                val margin = DsDimens.MenuMargin.roundToPx()
                val panel = measurables.first().measure(
                    Constraints(
                        maxWidth = if (constraints.hasBoundedWidth) (constraints.maxWidth - margin * 2).coerceAtLeast(0) else Constraints.Infinity,
                        maxHeight = if (constraints.hasBoundedHeight) (constraints.maxHeight - margin * 2).coerceAtLeast(0) else Constraints.Infinity,
                    ),
                )
                val whole = room.roundToPx()
                val roomX = if (constraints.hasBoundedWidth) ((constraints.maxWidth - panel.width) / 2).coerceIn(0, whole) else whole
                val roomY = if (constraints.hasBoundedHeight) ((constraints.maxHeight - panel.height) / 2).coerceIn(0, whole) else whole
                // Told to the position, and laid out from the local values: only MenuPosition reads that state. Read
                // back here, this layout would watch what it has just written and be measured a second time for it.
                used.x = roomX
                used.y = roomY
                layout(panel.width + roomX * 2, panel.height + roomY * 2) { panel.place(roomX, roomY) }
            }
        }
    }
}

/** DsMenu with its closing note in plain words. A note with a figure in it takes an AnnotatedString, the figure in DsType.Figures. */
@Composable
fun DsMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    note: String,
    modifier: Modifier = Modifier,
    title: String? = null,
    description: String? = null,
    alignEnd: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) = DsMenu(expanded, onDismiss, modifier, title, description, AnnotatedString(note), alignEnd = alignEnd, content = content)

/**
 * The menu's panel itself: --bg2 with a hairline, radius 12, the floating
 * shadow, at least 240 wide and never wider than the screen less 8 each
 * side. An optional title and one-line description come first, and an
 * optional closing `note` last (what a choice costs: 12 in --t2; a figure in
 * it is a span in DsType.Figures). The
 * hairline lies outside the padding, as on the web: an item starts 1 + 6 from
 * the panel's edge. DsMenu floats this; on its own it is for previews and
 * screenshots.
 */
@Composable
fun DsMenuPanel(
    modifier: Modifier = Modifier,
    title: String? = null,
    description: String? = null,
    note: AnnotatedString? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val widest = (LocalConfiguration.current.screenWidthDp.dp - DsDimens.MenuMargin * 2).coerceAtLeast(DsDimens.MenuMinW)
    Column(
        modifier
            .dsFloatShadow(DsDimens.RMenu)
            .widthIn(min = DsDimens.MenuMinW, max = widest)
            .width(IntrinsicSize.Max)
            .background(DsColors.Bg2, DsDimens.ShapeMenu)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeMenu)
            .padding(DsDimens.Hairline + DsDimens.MenuPad)
            .verticalScroll(rememberScrollState()),
    ) {
        if (title != null) {
            Text(title, style = DsType.Label, modifier = Modifier.padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.MenuPad, bottom = DsDimens.S05)).semantics { heading() })
        }
        if (description != null) {
            Text(description, style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.dsNoWiden().padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S2)))
        }
        content()
        if (note != null) {
            // The note wraps to the items' width: it never widens the menu (a long one made a tablet's model menu 520 wide).
            Text(note, style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.dsNoWiden().padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.MenuPad, bottom = DsDimens.S1)))
        }
    }
}

/**
 * A menu's or popover's words that wrap to the width its rows give it and
 * never ask for more: no intrinsic width, so a panel sized to its widest row
 * (IntrinsicSize.Max) is not widened by a long description or note.
 */
internal fun Modifier.dsNoWiden(): Modifier = this.then(DsNoWiden)

private object DsNoWiden : androidx.compose.ui.layout.LayoutModifier {
    override fun androidx.compose.ui.layout.MeasureScope.measure(measurable: androidx.compose.ui.layout.Measurable, constraints: androidx.compose.ui.unit.Constraints): androidx.compose.ui.layout.MeasureResult {
        val p = measurable.measure(constraints)
        return layout(p.width, p.height) { p.place(0, 0) }
    }
    override fun androidx.compose.ui.layout.IntrinsicMeasureScope.minIntrinsicWidth(measurable: androidx.compose.ui.layout.IntrinsicMeasurable, height: Int) = 0
    override fun androidx.compose.ui.layout.IntrinsicMeasureScope.maxIntrinsicWidth(measurable: androidx.compose.ui.layout.IntrinsicMeasurable, height: Int) = 0
}

/** DsMenuPanel with its closing note in plain words. */
@Composable
fun DsMenuPanel(
    note: String,
    modifier: Modifier = Modifier,
    title: String? = null,
    description: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) = DsMenuPanel(modifier, title, description, AnnotatedString(note), content)

/** A hairline between groups of a menu's items. */
@Composable
fun DsMenuSeparator(modifier: Modifier = Modifier) {
    Box(modifier.padding(vertical = DsDimens.S1).fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
}

/** The end of an item that opens a submenu beside it (the web's ds-mi__value chevron): chevron-right in --t3. For [DsMenuItem]'s trailing. */
@Composable
fun DsSubmenuChevron() {
    DsIcon("chevron-right", size = DsDimens.SheetValueChevron, tint = DsColors.T3)
}

/**
 * One item of a menu: a title at 13 / 500, an optional description under it,
 * and at the end a key's name (`keycap`: the key that chooses the item; it
 * sits 1 down beside a description, as the web's does, and in the middle of
 * an item of one line) or a DsMenuValue (`trailing`): one of them, never
 * both. It is at least 44
 * high, the least a finger needs; an item of one line sits in the middle of
 * that, tick, title and what is at its end alike.
 *
 * Under keyboard focus it takes the pressed fill and the focus outline, drawn
 * in its own outer 2 so the outline is the edge of the fill.
 *
 * `selected` makes it one of a set of choices: the chosen one sits on --bg3
 * with a tick; the others keep the tick's space, so titles line up. Leave it
 * null for an item that just does something. `tick = false` leaves the
 * tick's space out: for a menu none of whose items can be ticked (the items
 * of one menu all have the space or none).
 *
 * `checked` makes the item a switch: true or false is its state, the item
 * draws the switch at its end, a touch anywhere on it calls `onClick` (the
 * screen flips the state), and a screen reader is told "switch, on" or
 * "off". It never has a tick or the selected fill.
 *
 * `unavailable` is a choice that cannot be made now: it is muted, does
 * nothing, and can still be reached with a keyboard or a screen reader so
 * its description can say why. In focus it takes the outline and no fill. Like every other item, it takes focus only
 * from a keyboard or a D-pad, never from a touch.
 *
 * `danger` is a destructive item (Remove, Close chat: the web's
 * .ds-mi--danger): its title in --bad, on the usual fills.
 *
 * `armed` is an item waiting for its second press (Close chat, Stop Claude:
 * the web's .ds-mi.is-armed): its title in --bad on --bad-dim. The screen
 * changes its words and disarms it after its time.
 */
@Composable
fun DsMenuItem(
    title: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    description: String? = null,
    selected: Boolean? = null,
    checked: Boolean? = null,
    tick: Boolean = true,
    keycap: String? = null,
    unavailable: Boolean = false,
    danger: Boolean = false,
    armed: Boolean = false,
    /** The row's icon, first (the web's .ds-mi > .ic): 16 in --t3, --bad on a danger or armed row. */
    icon: String? = null,
    /** What stands first in place of [icon]: a project's picture, a layout's drawing. */
    leading: (@Composable () -> Unit)? = null,
    interactionSource: MutableInteractionSource? = null,
    /** The title is a figure (an auto-compact size, "200k"): Geist Mono with tabular figures, at the title's weight. */
    monoTitle: Boolean = false,
    /** The tick at the item's end instead of its start (the permission modes, issue 2): its icon leads, the tick's space is kept at the end. */
    tickAtEnd: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
) {
    // An item ends in one thing: its switch, a key's name, or what the screen puts there.
    require(listOf(checked != null, keycap != null, trailing != null).count { it } <= 1) { "DsMenuItem takes one of checked, keycap and trailing: it ends in one thing" }
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val input = LocalInputModeManager.current
    // Under keyboard focus an item takes the pressed fill and the focus outline, drawn in its outer 2.
    // An unavailable item in focus takes the outline alone: the fill would say it can be chosen.
    val fill = when {
        armed -> DsColors.BadDim
        selected == true && checked == null -> DsColors.Selected
        unavailable -> Color.Transparent
        focused || pressed -> DsColors.Pressed
        else -> Color.Transparent
    }
    val act = when {
        // Reachable with a keyboard (not by a touch, as a pressable item is), read out as one thing with its reason, and not pressable.
        unavailable -> Modifier.focusProperties { canFocus = input.inputMode != InputMode.Touch }.focusable(interactionSource = src).semantics(mergeDescendants = true) {
            disabled()
            if (checked != null) { toggleableState = if (checked) ToggleableState.On else ToggleableState.Off; role = Role.Switch }
            else if (selected != null) { this.selected = selected; role = Role.RadioButton }
        }
        checked != null -> Modifier.toggleable(value = checked, interactionSource = src, indication = null, role = Role.Switch, onValueChange = { onClick() })
        selected != null -> Modifier.selectable(selected = selected, interactionSource = src, indication = null, role = Role.RadioButton, onClick = onClick)
        else -> Modifier.clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
    }
    Row(
        modifier
            .fillMaxWidth()
            .background(dsColor(fill), DsDimens.ShapeMenuItem)
            .dsFocusRing(focused, DsDimens.ShapeMenuItem, inside = true)
            .then(act)
            .heightIn(min = DsDimens.Touch)
            .padding(DsDimens.MiPad),
        // An item of one line sits in the middle of its 44; one with a description starts at the top.
        verticalAlignment = if (description == null) Alignment.CenterVertically else Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.MiGap),
    ) {
        val tickBox: @Composable () -> Unit = {
            Box(Modifier.padding(top = if (description == null) 0.dp else DsDimens.S05).width(DsDimens.MiTick).height(DsDimens.MiTick)) {
                if (selected == true && checked == null) DsIcon("check", size = DsDimens.MiTick, tint = if (unavailable) DsColors.T3 else DsColors.T1)
            }
        }
        if (tick && !tickAtEnd) tickBox()
        if (leading != null) Box(Modifier.padding(top = if (description == null) 0.dp else DsDimens.S05)) { leading() }
        else if (icon != null) DsIcon(
            icon,
            Modifier.padding(top = if (description == null) 0.dp else DsDimens.S05),
            size = DsDimens.Icon,
            tint = if ((armed || danger) && !unavailable) DsColors.Bad else DsColors.T3,
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
            Text(title, style = (if (monoTitle) DsType.Label.merge(DsType.Figures) else DsType.Label).copy(color = when { unavailable -> DsColors.T3; armed || danger -> DsColors.Bad; else -> DsColors.T1 }))
            if (description != null) Text(description, style = DsType.MenuDesc.copy(color = if (unavailable) DsColors.T3 else DsColors.T2))
        }
        // The item is the control and says the state; the switch only draws it, in the middle of the item's height.
        if (checked != null) DsSwitch(checked, null, title, Modifier.align(Alignment.CenterVertically))
        else if (keycap != null) DsKeycap(keycap, Modifier.padding(top = if (description == null) 0.dp else DsDimens.MiKeycapDown))
        else if (trailing != null) trailing()
        if (tick && tickAtEnd) tickBox()
    }
}

/**
 * A value at the end of a menu item ("High", "22:00"): 12 in --t3, on the
 * title's line. `mono` writes it in Geist Mono with tabular figures (a time,
 * a count); `chevron` adds the 12 chevron of a value that opens a further
 * choice, 4 after it.
 */
@Composable
fun DsMenuValue(text: String, modifier: Modifier = Modifier, mono: Boolean = false, chevron: Boolean = false) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        Text(text, style = (if (mono) DsType.Meta.merge(DsType.Figures) else DsType.Meta).copy(lineHeight = DsType.Label.lineHeight), maxLines = 1, softWrap = false)
        if (chevron) DsIcon("chevron-right", size = DsDimens.MiValueChevron, tint = DsColors.T3)
    }
}

/**
 * Where a menu goes: under its control with a small gap, above it when there
 * is no room under, and inside the window by `margin` on every side. The
 * popup's content has `room` of empty space round the panel for its shadow
 * (how much on each axis is what the content's layout found it had).
 * The panel comes as near as `margin` to an edge, so the room round it can
 * reach past the screen: the popup must not be clipped to the screen
 * (`clippingEnabled = false`), or Android moves the whole window back inside
 * and the panel with it.
 */
private class MenuPosition(val margin: Int, val gap: Int, val room: MenuRoom, val alignEnd: Boolean, val beside: Boolean = false) : PopupPositionProvider {
    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
        val w = popupContentSize.width - room.x * 2
        val h = popupContentSize.height - room.y * 2
        if (beside) {
            // Beside its source, top to top: after it where there is room, else before it.
            val after = if (layoutDirection == LayoutDirection.Ltr) anchorBounds.right + gap else anchorBounds.left - gap - w
            val before = if (layoutDirection == LayoutDirection.Ltr) anchorBounds.left - gap - w else anchorBounds.right + gap
            val fits = { x: Int -> x >= margin && x + w <= windowSize.width - margin }
            val bx = (if (fits(after)) after else if (fits(before)) before else after).coerceIn(margin, (windowSize.width - margin - w).coerceAtLeast(margin))
            val by = anchorBounds.top.coerceIn(margin, (windowSize.height - margin - h).coerceAtLeast(margin))
            return IntOffset(bx - room.x, by - room.y)
        }
        val fromRight = alignEnd == (layoutDirection == LayoutDirection.Ltr)
        val wantX = if (fromRight) anchorBounds.right - w else anchorBounds.left
        val x = wantX.coerceIn(margin, (windowSize.width - margin - w).coerceAtLeast(margin))
        val under = anchorBounds.bottom + gap
        val y = if (under + h <= windowSize.height - margin) under else (anchorBounds.top - gap - h).coerceAtLeast(margin)
        return IntOffset(x - room.x, y - room.y)
    }
}

/**
 * The empty space round a floating menu's panel inside its window, in pixels, on each axis. Written when the
 * content is measured, read when the window is placed. It is state, so that the window is placed again when the
 * room changes: a popup is placed again only when its content's size changes or a state read while placing it
 * does, and a panel that nearly fills the display can change size (and its room with it) while the content,
 * the display's size throughout, does not.
 */
private class MenuRoom {
    var x by mutableIntStateOf(0)
    var y by mutableIntStateOf(0)
}
