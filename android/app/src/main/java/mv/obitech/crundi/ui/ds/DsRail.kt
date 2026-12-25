package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * The desktop shell's project rail (the web's ds-rail): 56 wide, padding 8 0,
 * items 4 apart, on --bg1 with a hairline on its right. `content` is the
 * project items and the add square, scrolling when there are many; `foot`
 * stays at the bottom (Inbox with its count, the names toggle, App settings).
 */
@Composable
fun DsRail(
    modifier: Modifier = Modifier,
    foot: @Composable ColumnScope.() -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier
            .width(DsDimens.Rail)
            .fillMaxHeight()
            .background(DsColors.Bg1)
            .drawBehind {
                val x = size.width - DsDimens.Hairline.toPx() / 2
                drawLine(DsColors.Line, Offset(x, 0f), Offset(x, size.height), DsDimens.Hairline.toPx())
            }
            .padding(vertical = DsDimens.RailPadV),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(DsDimens.RailGap),
            content = content,
        )
        Column(Modifier.padding(top = DsDimens.RailFootTop), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.RailGap), content = foot)
    }
}

/**
 * A project's square on the rail (the web's ds-rail__it): 36, radius 10,
 * --bg1 with a --line hairline; its letters in mono 11 / 500 --t2, or its
 * picture at 34 (radius 9) inside. Selected: --bg3, --line-2, --t1 letters and a
 * 2 x 20 --t1 bar 10 to its left. The status dot (DsStatusDot's rail form, Q4)
 * sits on its bottom right corner, 2 past it, ringed in the rail's --bg1.
 *
 * Tap selects; a long press opens the project menu (`onLongClick`). `label` is
 * the tooltip's sentence ("Atlas · 2 of 3 services running · Has scheduled
 * tasks"), what a screen reader says.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun DsRailItem(
    letters: String,
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: String? = null,
    image: ImageBitmap? = null,
    dot: DsPanelState? = null,
    onLongClick: (() -> Unit)? = null,
    interactionSource: MutableInteractionSource? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val pic = image ?: if (!icon.isNullOrEmpty()) rememberServerImage(icon, 128) else null
    val on = selected || pressed
    Box(
        modifier
            .size(DsDimens.Rail, DsDimens.RailItem)
            .drawBehind {
                if (selected) {
                    // The bar: 10 left of the item, which is centred in the rail.
                    val bw = DsDimens.RailBarW.toPx()
                    val bh = DsDimens.RailBarH.toPx()
                    val itemLeft = (size.width - DsDimens.RailItem.toPx()) / 2
                    drawRoundRect(DsColors.T1, Offset(itemLeft - DsDimens.RailBarGap.toPx(), (size.height - bh) / 2), Size(bw, bh), CornerRadius(bw / 2))
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .dsFocusRing(focused, DsDimens.ShapeRailItem)
                .size(DsDimens.RailItem)
                .background(dsColor(if (on) DsColors.Selected else DsColors.Bg1), DsDimens.ShapeRailItem)
                .border(DsDimens.Hairline, if (selected) DsColors.Line2 else DsColors.Line, DsDimens.ShapeRailItem)
                .combinedClickable(interactionSource = src, indication = null, role = Role.Tab, onLongClick = onLongClick, onLongClickLabel = if (onLongClick != null) "Project menu" else null, onClick = onClick)
                .semantics { contentDescription = label; this.selected = selected },
            contentAlignment = Alignment.Center,
        ) {
            if (pic != null) {
                Image(pic, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.size(DsDimens.RailPic).clip(DsDimens.ShapeRailPic))
            } else {
                Text(letters, style = RailLetters.copy(color = if (selected) DsColors.T1 else DsColors.T2), maxLines = 1, softWrap = false)
            }
            if (dot != null) {
                DsStatusDot(dot.dot, Modifier.align(Alignment.BottomEnd).offset(DsDimens.RailDotOut + DsDimens.DotRailRing, DsDimens.RailDotOut + DsDimens.DotRailRing), rail = true, live = dot.live, ring = DsColors.Bg1)
            }
        }
    }
}

/** The rail's add square: 36, a dashed --line-2 edge, `plus` 16 in --t3. Opens the add-project sheet. */
@Composable
fun DsRailAdd(onClick: () -> Unit, modifier: Modifier = Modifier, label: String = "Add project", interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    Box(
        modifier
            .dsFocusRing(focused, DsDimens.ShapeRailItem)
            .size(DsDimens.RailItem)
            .background(dsColor(if (pressed) DsColors.Pressed else DsColors.Bg1), DsDimens.ShapeRailItem)
            .drawBehind {
                val w = DsDimens.Hairline.toPx()
                val dash = DsDimens.RailDash.toPx()
                drawRoundRect(
                    DsColors.Line2,
                    Offset(w / 2, w / 2),
                    Size(size.width - w, size.height - w),
                    CornerRadius(DsDimens.RRailItem.toPx() - w / 2),
                    style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(dash, dash))),
                )
            }
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        DsIcon("plus", size = DsDimens.RailAddIcon, tint = DsColors.T3)
    }
}

/**
 * A button at the rail's foot (Inbox, the names toggle, App settings): a 36
 * square, radius 10, with its icon at 18 in --t2, and a count badge at its top
 * right, 2 down and flush right (Inbox's unread).
 */
@Composable
fun DsRailFootButton(icon: String, label: String, onClick: () -> Unit, modifier: Modifier = Modifier, count: Int = 0, iconModifier: Modifier = Modifier, interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val said = if (count > 0) "$label, $count" else label
    Box(
        modifier
            .dsFocusRing(focused, DsDimens.ShapeRailItem)
            .size(DsDimens.RailItem)
            .background(dsColor(if (pressed) DsColors.Pressed else Color.Transparent), DsDimens.ShapeRailItem)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = said },
        contentAlignment = Alignment.Center,
    ) {
        DsIcon(icon, iconModifier, size = DsDimens.RailFootIcon, tint = DsColors.T2)
        if (count > 0) DsCountBadge(count, Modifier.align(Alignment.TopEnd).offset(y = DsDimens.S05))
    }
}

/** The rail's letters: Geist Mono 11 / 500. */
private val RailLetters = DsType.MonoSmall.copy(fontSize = 11.sp, fontWeight = FontWeight.Medium)
