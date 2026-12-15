package mv.obitech.crundi.ui.ds

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import kotlinx.coroutines.launch
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsTouchArea
import mv.obitech.crundi.ui.theme.DsType

/** The sheet's grab handle, for tests to find (a card on a wider screen has none). */
const val DS_SHEET_GRAB = "ds-sheet-grab"

/**
 * Draws [content] at the window level, over the whole app, as the web's sheets sit over the whole window
 * (F324): a window of its own, not dimmed by the platform (the content brings its own scrim), with the
 * design system's touch area. Under inspection (the screenshots) it draws in place, where a picture sees it.
 */
@Composable
fun DsWindowLayer(onDismiss: () -> Unit, content: @Composable () -> Unit) {
    if (LocalInspectionMode.current) {
        content()
        return
    }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect { window?.setDimAmount(0f) }
        DsTouchArea { content() }
    }
}

/**
 * A bottom sheet over a scrim: the phone's home for a menu's choices and a
 * screen's "…". Show it while it should be open; a touch on the scrim, Back,
 * or dragging it down from anywhere on it closes it (`onDismiss`); thrown
 * back up, it stays open. From its rows only a finger moves it, never a key,
 * a wheel or a held mouse button. The scrim fades in and the
 * sheet rises from below in 180 ms; under reduced motion it fades in where it
 * is. Dragged shut, it carries on down and off the screen in 120 ms, its
 * scrim fading with it, and `onDismiss` is called when it has gone; under
 * reduced motion it is called at once. Fill it with DsSheetRow; a destructive
 * row goes last. `closeLabel` is what a screen reader calls the scrim, which
 * closes the sheet.
 */
@Composable
fun DsBottomSheet(
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    title: String? = null,
    closeLabel: String = "Close",
    content: @Composable ColumnScope.() -> Unit,
) {
    val still = motionStill()
    val inspect = LocalInspectionMode.current
    val shown = remember { Animatable(0f) }
    LaunchedEffect(Unit) { if (inspect) shown.snapTo(1f) else shown.animateTo(1f, tween(DsMotion.Enter, easing = DsMotion.Ease)) }
    var dragged by remember { mutableFloatStateOf(0f) }
    val scope = rememberCoroutineScope()
    val closeAt = with(LocalDensity.current) { DsDimens.SheetDismissDrag.toPx() }
    val fling = with(LocalDensity.current) { DsDimens.SheetFling.toPx() }
    val dismiss by rememberUpdatedState(onDismiss)
    val stillNow by rememberUpdatedState(still)
    // Dragged shut and on its way off the screen: nothing moves it any more.
    val leaving = remember { SheetLeaving() }
    // How much of that way it has gone, 0 to 1: the scrim fades by it.
    var gone by remember { mutableFloatStateOf(0f) }
    // A drag has ended, moving at `velocity` (down is positive). Thrown back up, the sheet stays open
    // however far down it was. Otherwise far enough down, or thrown down, closes it: it carries on
    // down until its top edge is off the screen and is removed then, or at once when motion is still
    // or it is already off. Anything less lets it settle back.
    val settle: (Float) -> Unit = { velocity ->
        val thrownBackUp = velocity < -fling
        if (leaving.now) Unit
        else if (!thrownBackUp && (dragged > closeAt || velocity > fling)) {
            if (stillNow || dragged >= leaving.height) dismiss()
            else {
                leaving.now = true
                scope.launch {
                    val from = dragged
                    Animatable(from).animateTo(leaving.height, tween(DsMotion.Fast, easing = DsMotion.Ease)) {
                        dragged = value
                        gone = (value - from) / (leaving.height - from)
                    }
                    dismiss()
                }
            }
        } else scope.launch {
            val back = Animatable(dragged)
            back.animateTo(0f, tween(DsMotion.Fast, easing = DsMotion.Ease)) { dragged = value }
        }
    }
    // Is a finger on the sheet? Only that moves it from its list: a key or a wheel scrolls the list,
    // and has no release after it to settle a sheet that had moved. A held mouse button is not a
    // finger (the wheel's own click is a button): a mouse drag never reaches the list, it goes to
    // the sheet's own drag below, so from a mouse the list only ever hears the wheel.
    val touch = remember { FingerOnSheet() }
    // A drag that starts on the handle or the title moves the sheet directly.
    val drag = rememberDraggableState { if (!leaving.now) dragged = (dragged + it).coerceAtLeast(0f) }
    // A drag that starts on the rows goes to their list first. What the list cannot use going down
    // (it is at its top, or all of it fits) moves the sheet while the finger is down; going back up,
    // the sheet returns before the list scrolls.
    val fromRows = remember {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (available.y >= 0f || dragged <= 0f || leaving.now) return Offset.Zero
                val take = available.y.coerceAtLeast(-dragged)
                dragged += take
                return Offset(0f, take)
            }

            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                if (available.y <= 0f || source != NestedScrollSource.UserInput || !touch.down || leaving.now) return Offset.Zero
                dragged += available.y
                return Offset(0f, available.y)
            }

            override suspend fun onPreFling(available: Velocity): Velocity {
                if (dragged <= 0f) return Velocity.Zero
                settle(available.y)
                return available
            }
        }
    }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        // The sheet has its own scrim: the dialog window's dimming would darken it twice.
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect { window?.setDimAmount(0f) }
        // The dialog is a window of its own: the smallest touch area is set again inside it.
        DsTouchArea {
            // The empty pointerInput is a place in the path of every touch on the sheet that stands still.
            // Compose passes a move on only when the pointer's place has changed on some node under it,
            // and everything else under a finger on the sheet rides on the sheet: without this, a pointer
            // moving in equal steps (a mouse, in whole pixels) is at the same place on the sheet every
            // second step, those steps are dropped, and the sheet trails at half its speed.
            Box(Modifier.fillMaxSize().pointerInput(Unit) { }) {
                Box(
                    Modifier
                        .fillMaxSize()
                        .graphicsLayer { alpha = dsSheetScrimAlpha(shown.value, gone) }
                        .background(DsColors.Scrim)
                        .pointerInput(Unit) { detectTapGestures { onDismiss() } }
                        // A screen reader has no scrim to touch: it gets one thing to press that closes the sheet.
                        .semantics { contentDescription = closeLabel; role = Role.Button; onClick { onDismiss(); true } },
                )
                SheetBody(
                    title = title,
                    insets = true,
                    modifier = modifier
                        .align(Alignment.BottomCenter)
                        .statusBarsPadding()
                        .imePadding()
                        // How far down is off the screen: the sheet stands on the bottom edge, so its own height.
                        .onSizeChanged { leaving.height = it.height.toFloat() }
                        .graphicsLayer {
                            // Rises from below; under reduced motion it fades in where it is.
                            translationY = dragged + if (still) 0f else (1f - shown.value) * size.height
                            alpha = if (still) shown.value else 1f
                        }
                        .pointerInput(Unit) {
                            awaitPointerEventScope {
                                // Watched before anything in the sheet takes the event, and never taken from it.
                                while (true) touch.down = awaitPointerEvent(PointerEventPass.Initial).changes.any { it.pressed && it.type != PointerType.Mouse }
                            }
                        }
                        .nestedScroll(fromRows)
                        .draggable(state = drag, orientation = Orientation.Vertical, onDragStopped = { velocity -> settle(velocity) }),
                    content = content,
                )
            }
        }
    }
}

/**
 * How strong a sheet's scrim is, 0 to 1 of its own colour: it fades in as the
 * sheet arrives (`shown`, 0 to 1) and out again as a sheet dragged shut slides
 * off (`gone`, 0 to 1 of that way).
 */
internal fun dsSheetScrimAlpha(shown: Float, gone: Float): Float = shown * (1f - gone.coerceIn(0f, 1f))

/** Whether a finger (a touch or a stylus, never a mouse) is down on a sheet just now. Read as a drag arrives, so it need not be state. */
private class FingerOnSheet {
    var down = false
}

/** A sheet's way out: how tall it is (how far down is off the screen), and whether it is on its way. Read as a drag arrives or ends, so it need not be state. */
private class SheetLeaving {
    var height = 0f
    var now = false
}

/**
 * A sheet's body where it stands: --bg2, the top corners at 16, a hairline
 * along the top, the grab handle, an optional title, then the rows.
 * DsBottomSheet floats this over its scrim; on its own it is for previews
 * and screenshots.
 */
@Composable
fun DsSheetSurface(
    modifier: Modifier = Modifier,
    title: String? = null,
    /** The grab handle; false for a sheet that floats as a card on a wider screen (the compact page's #cp-aside). */
    grab: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) = SheetBody(title, insets = false, modifier = modifier, grab = grab, content = content)

@Composable
private fun SheetBody(title: String?, insets: Boolean, modifier: Modifier, grab: Boolean = true, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .fillMaxWidth()
            .background(DsColors.Bg2, DsDimens.ShapeSheet)
            .drawWithContent {
                drawContent()
                // The hairline along the top edge, round both top corners.
                val w = DsDimens.Hairline.toPx()
                val r = DsDimens.RSheet.toPx()
                val path = Path().apply {
                    moveTo(w / 2, r)
                    arcTo(Rect(Offset(w / 2, w / 2), Size(2 * r - w, 2 * r - w)), 180f, 90f, false)
                    lineTo(size.width - r, w / 2)
                    arcTo(Rect(Offset(size.width - 2 * r + w / 2, w / 2), Size(2 * r - w, 2 * r - w)), 270f, 90f, false)
                }
                drawPath(path, DsColors.Line2, style = Stroke(w))
            }
            // Touches on the sheet's own surface stay with the sheet, not the scrim behind it.
            .pointerInput(Unit) { detectTapGestures { } }
            .semantics { if (title != null) paneTitle = title }
            .then(if (insets) Modifier.windowInsetsPadding(WindowInsets.navigationBars) else Modifier)
            // The hairline along the top takes 1 of height, as the web's border does: the padding starts under it.
            .padding(PaddingValues(start = DsDimens.SheetPad, top = DsDimens.Hairline + DsDimens.SheetPad, end = DsDimens.SheetPad, bottom = DsDimens.SheetPadBottom)),
    ) {
        if (grab) Box(
            Modifier
                .testTag(DS_SHEET_GRAB)
                .align(Alignment.CenterHorizontally)
                .padding(bottom = DsDimens.S2)
                .size(DsDimens.SheetGrabW, DsDimens.SheetGrabH)
                .background(DsColors.Line2, RoundedCornerShape(DsDimens.SheetGrabH / 2)),
        )
        if (title != null) {
            Text(
                title,
                style = DsType.Control.copy(color = DsColors.T2),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(PaddingValues(start = DsDimens.SheetRowPadH, end = DsDimens.SheetRowPadH, top = DsDimens.S1, bottom = DsDimens.S2)).semantics { heading() },
            )
        }
        Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()), content = content)
    }
}

/**
 * One row of a sheet: at least 48 high, radius 8, an icon at 18, the label
 * at 15, and at the end a `value` in --t3 or something of the row's own
 * (`trailing`). `chevron` is for a row that opens something further: a 14
 * chevron in --t3 at the end, 4 after the value when there is one; `mono`
 * writes the value in Geist Mono with tabular figures (a count). `danger`
 * is the destructive row, label and icon in --bad: it goes last.
 *
 * `description` is a second line under the label (the web's shl-row__desc):
 * 12 / 1.45 in --t2, and the row grows to fit it.
 *
 * `armed` is a row waiting for its second tap (Close chat, Stop Claude: the
 * web's .ds-sheet__row.is-armed): --bad text and icon on --bad-dim. The
 * screen changes its words and disarms it after its time.
 *
 * `unavailable` is a row that cannot be used now (the web's
 * shl-row.is-unavailable): its label, icon and description in --t3, a tap
 * does nothing, and a screen reader hears it is disabled. Unlike `enabled =
 * false` it is not faded: its description can say why.
 *
 * `checked` makes the row a switch: true or false is its state, the row draws
 * the switch at its end, a touch anywhere on it calls `onClick` (the screen
 * flips the state), and a screen reader is told "switch, on" or "off". Leave
 * it null for a row that does something or opens something.
 */
@Composable
fun DsSheetRow(
    icon: String?,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    value: String? = null,
    danger: Boolean = false,
    checked: Boolean? = null,
    chevron: Boolean = false,
    mono: Boolean = false,
    enabled: Boolean = true,
    description: String? = null,
    armed: Boolean = false,
    unavailable: Boolean = false,
    interactionSource: MutableInteractionSource? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val acts = able && !unavailable
    val act = if (checked != null) {
        Modifier.toggleable(value = checked, interactionSource = src, indication = null, enabled = able, role = Role.Switch, onValueChange = { if (acts) onClick() })
    } else {
        Modifier.clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(acts, onClick))
    }
    val fill = when {
        armed -> DsColors.BadDim
        pressed && acts -> DsColors.Pressed
        else -> Color.Transparent
    }
    val fg = when {
        unavailable -> DsColors.T3
        armed || danger -> DsColors.SheetDanger
        else -> DsColors.T1
    }
    val iconTint = when {
        unavailable -> DsColors.T3
        armed || danger -> DsColors.SheetDanger
        else -> DsColors.T2
    }
    Row(
        modifier
            .alpha(dsFade(enabled))
            // In the row's own outer 2: rows lie against each other, and an outline round the outside would lie over the next one.
            .dsFocusRing(focused && able, DsDimens.ShapeSheetRow, inside = true)
            .fillMaxWidth()
            .heightIn(min = DsDimens.HRow)
            .background(dsColor(fill), DsDimens.ShapeSheetRow)
            .then(act)
            .then(if (unavailable) Modifier.semantics { disabled() } else Modifier)
            .padding(horizontal = DsDimens.SheetRowPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.SheetRowGap),
    ) {
        if (icon != null) DsIcon(icon, size = DsDimens.IconSheet, tint = iconTint)
        if (description == null) {
            Text(label, style = DsType.SheetRow.copy(color = fg), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        } else {
            Column(Modifier.weight(1f)) {
                Text(label, style = DsType.SheetRow.copy(color = fg), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(description, style = DsType.MenuDesc.copy(color = if (unavailable) DsColors.T3 else DsColors.T2))
            }
        }
        if (value != null || chevron) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                if (value != null) Text(value, style = (if (mono) DsType.SheetRow.merge(DsType.Figures) else DsType.SheetRow).copy(color = DsColors.T3), maxLines = 1, softWrap = false)
                if (chevron) DsIcon("chevron-right", size = DsDimens.SheetValueChevron, tint = DsColors.T3)
            }
        }
        if (trailing != null) trailing()
        // The row is the control and says the state; the switch only draws it.
        if (checked != null) DsSwitch(checked, null, label)
    }
}

/**
 * A group's heading inside a sheet (the web's .shl-sheet__grp): 12 / 1.5 in
 * --t3, 12 above and 4 below, lined up with the rows' icons. It is a heading
 * for a screen reader, and nothing presses it.
 */
@Composable
fun DsSheetGroup(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = DsType.Meta,
        modifier = modifier
            .fillMaxWidth()
            .padding(PaddingValues(start = DsDimens.SheetRowPadH, end = DsDimens.SheetRowPadH, top = DsDimens.S3, bottom = DsDimens.S1))
            .semantics { heading() },
    )
}

/**
 * A line of information inside a sheet, not a row to press (the web's
 * .shl-sheet__info): 13 / 1.5 in --t2, 4 above and 8 below, lined up with the
 * rows' icons. `trailing` sits at its end (a value, a small button).
 */
@Composable
fun DsSheetInfo(text: String, modifier: Modifier = Modifier, trailing: (@Composable () -> Unit)? = null) {
    Row(
        modifier
            .fillMaxWidth()
            .padding(PaddingValues(start = DsDimens.SheetRowPadH, end = DsDimens.SheetRowPadH, top = DsDimens.S1, bottom = DsDimens.S2)),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Text(text, style = DsType.Control.copy(color = DsColors.T2), modifier = Modifier.weight(1f))
        if (trailing != null) trailing()
    }
}
