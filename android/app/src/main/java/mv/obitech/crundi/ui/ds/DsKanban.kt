package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The Kanban's own pieces of the design system (build spec 7a 3.1; the web's kanban.css): the sizes the board and
 * its cards are laid out by, the dashed add slot, the card's 2 high progress line, a meta button (a count with its
 * icon) and the attachments' 56 thumbnails. Still once drawn: nothing here moves on its own.
 */

object DsKanbanDimens {
    /** A column side by side: 272 to 360 wide, 8 apart; under 700 the columns stack as folding sections. */
    val ColMin = 272.dp
    val ColMax = 360.dp
    val ColGap = DsDimens.S2
    val StackBelow = 700.dp
    /** The toolbar's fold by its own width: icon buttons under 480, Board | List as icons under 360, Add task as its plus under 300. */
    val FoldWords = 480.dp
    val FoldSeg = 360.dp
    val FoldAdd = 300.dp
    /** The card: its body clamped to 4 lines, 6 under the title; subtasks and the meta row 12 under. */
    const val BodyLines = 4
    val BodyGap = 6.dp
    val PartGap = DsDimens.S3
    val MetaGap = DsDimens.S3
    val MetaIcon = 13.dp
    /** The progress line on a card: 2 high, at least 24. */
    val ProgressH = 2.dp
    val ProgressMinW = 24.dp
    /** The attachments: 56 squares, 8 apart, radius 8, the kind's icon 18. */
    val Thumb = 56.dp
    val ThumbGap = DsDimens.S2
    val ThumbIcon = 18.dp
    /** Where a dragged card lands: a 2 high accent line; the card under the finger tilts this much. */
    val DropLine = 2.dp
    const val DragTilt = 1.5f
    const val DragAlpha = .92f
    const val DragFaded = .35f
    /** History's time column. */
    val HistTime = 88.dp
    /** A subtask being added: the 16 dashed box where its checkbox will be. */
    val GhostBox = 16.dp
}

/** A 1 px dashed outline (the web's `border: 1px dashed`), on the given radius. */
fun Modifier.dsDashed(color: Color, radius: Dp, width: Dp = DsDimens.Hairline, dash: Float = 6f): Modifier = this.then(
    Modifier.drawBehind {
        val stroke = Stroke(width.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(dash * density, dash * density / 1.5f)))
        drawRoundRect(color, style = stroke, cornerRadius = CornerRadius(radius.toPx()))
    },
)

/** The dashed "Add task" at a column's foot (kan-slot): 32 high, radius 8, 1 px dashed --line-2, the plus 13 and 12 words in --t3 (pressed --t2). */
@Composable
fun DsDashedSlot(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: String = "plus", interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val ink = if (pressed) DsColors.T2 else DsColors.T3
    Row(
        modifier.fillMaxWidth().height(DsDimens.HCtl).clip(DsDimens.ShapeCtl).dsDashed(DsColors.Line2, DsDimens.RCtl)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
            .padding(horizontal = DsDimens.S3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        DsIcon(icon, size = DsKanbanDimens.MetaIcon, tint = ink)
        Text(text, style = DsType.Meta.copy(color = ink), maxLines = 1)
    }
}

/** A card's progress (the web's ds-mline at 2 high): --bg3, the done share in --t2, all of it --ok when every one is done. */
@Composable
fun DsProgressLine(done: Int, total: Int, modifier: Modifier = Modifier) {
    val share = if (total <= 0) 0f else (done.toFloat() / total).coerceIn(0f, 1f)
    val shape = RoundedCornerShape(DsKanbanDimens.ProgressH / 2)
    Box(
        modifier.widthIn(min = DsKanbanDimens.ProgressMinW).height(DsKanbanDimens.ProgressH).clip(shape).background(DsColors.MeterTrack)
            .clearAndSetSemantics { contentDescription = "$done of $total done" },
    ) {
        if (share > 0f) Box(Modifier.fillMaxWidth(share).height(DsKanbanDimens.ProgressH).background(if (done >= total) DsColors.Ok else DsColors.T2, shape))
    }
}

/**
 * A meta button on a card (kan-meta__b): a pill-high (24) button, 4 at its sides, radius 8, a 13 icon and a mono
 * figure in --t3; pressed it takes --bg3 and --t1. [label] is what a screen reader says.
 */
@Composable
fun DsMetaButton(icon: String, figure: String, label: String, onClick: (() -> Unit)?, modifier: Modifier = Modifier, interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val down = pressed && onClick != null
    val ink = if (down) DsColors.T1 else DsColors.T3
    Row(
        modifier.height(DsDimens.HPill).clip(DsDimens.ShapeCtl).background(if (down) DsColors.Pressed else Color.Transparent)
            .then(if (onClick != null) Modifier.clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick) else Modifier)
            .semantics(mergeDescendants = true) { contentDescription = label }
            .padding(horizontal = DsDimens.S1),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        DsIcon(icon, size = DsKanbanDimens.MetaIcon, tint = ink)
        Text(figure, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = ink), maxLines = 1, softWrap = false, overflow = TextOverflow.Clip)
    }
}

/**
 * One attachment (kan-thumb): 56 square, radius 8, a 1 px --line edge on --bg3; the picture when there is one,
 * else the kind's 18 icon in --t3. [add] is the dashed "+" that attaches another.
 */
@Composable
fun DsThumb(label: String, onClick: () -> Unit, modifier: Modifier = Modifier, image: ImageBitmap? = null, icon: String = "file", add: Boolean = false) {
    Box(
        modifier.size(DsKanbanDimens.Thumb).clip(DsDimens.ShapeCtl)
            .then(if (add) Modifier.dsDashed(DsColors.Line2, DsDimens.RCtl) else Modifier.background(DsColors.PillFill).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl))
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        if (image != null && !add) Image(image, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        else DsIcon(if (add) "plus" else icon, size = DsKanbanDimens.ThumbIcon, tint = DsColors.T3)
    }
}

/** The 16 dashed box a subtask being typed has where its checkbox will be. */
@Composable
fun DsGhostCheck(modifier: Modifier = Modifier) {
    Box(modifier.size(DsKanbanDimens.GhostBox).dsDashed(DsColors.Line2, 4.dp))
}

/** A line of a page that is empty (kan-empty): 12 in --t3, 8 4 around it. */
@Composable
fun DsEmptyLine(text: String, modifier: Modifier = Modifier) {
    Text(text, style = DsType.Meta, modifier = modifier.fillMaxWidth().heightIn(min = DsDimens.HSm).padding(horizontal = DsDimens.S1, vertical = DsDimens.S2))
}

/**
 * A toolbar's toggle with its words (the Kanban's Trash, History, Media: ds-btn--sm --ghost, kan-bar__w): 28 high,
 * the 14 icon and 12 / 500 words in --t2, an optional mono [count] in --t3 after them; [on] (aria-pressed) puts it
 * on --bg3 in --t1. Narrow, the bar shows the same as a DsIconButton with its count.
 */
@Composable
fun DsToolButton(text: String, icon: String, onClick: () -> Unit, modifier: Modifier = Modifier, on: Boolean? = null, count: Int = 0, interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val lit = on == true
    val fg = if (lit) DsColors.T1 else DsColors.T2
    val act = if (on != null) Modifier.toggleableTool(on, src, onClick) else Modifier.clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
    Row(
        modifier.then(dsPressScale(pressed)).heightIn(min = DsDimens.HSm).background(if (lit || pressed) DsColors.Pressed else Color.Transparent, DsDimens.ShapeCtl)
            .then(act)
            .padding(horizontal = DsDimens.Hairline + DsDimens.BtnPadHSm),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.BtnGap),
    ) {
        DsIcon(icon, size = DsDimens.BtnIcon, tint = fg)
        Text(text, style = DsType.LabelSm.copy(color = fg), maxLines = 1, softWrap = false)
        if (count > 0) Text(count.toString(), style = DsType.LabelSm.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T3), maxLines = 1, softWrap = false)
    }
}

private fun Modifier.toggleableTool(on: Boolean, src: MutableInteractionSource, onClick: () -> Unit) =
    this.then(Modifier.toggleable(value = on, interactionSource = src, indication = null, role = Role.Button, onValueChange = { onClick() }))
