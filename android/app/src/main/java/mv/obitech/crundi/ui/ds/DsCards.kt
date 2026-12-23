package mv.obitech.crundi.ui.ds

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.unit.Constraints
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A card: --bg2 with a faint hairline, radius 12, 12 of padding inside the
 * hairline (13 from its edge to the text, as on the web). Put a DsCardTitle,
 * a DsCardBody and a DsCardMeta in it, in that order, one under another. The
 * card sets the gaps between them itself, as the web's rules do: 6 between a
 * title and the body straight after it, 12 above a meta line, nothing else
 * (a body with no title above it starts at the top). Anything else put in a
 * card is stacked with no gap of the card's making. With `onClick` the whole
 * card is the thing to touch: it presses to --bg3 and takes the focus
 * outline. `fill` and `padding` are for a card on a card (a native widget's card on --bg2 is clear) and the
 * compact density's 8.
 */
@Composable
fun DsCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    fill: Color = DsColors.Bg2,
    padding: androidx.compose.ui.unit.Dp = DsDimens.CardPad,
    content: @Composable () -> Unit,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val live = onClick != null && able
    Layout(
        content = content,
        modifier = modifier
            .alpha(dsFade(onClick == null || enabled))
            .dsFocusRing(focused && live, DsDimens.ShapeCard)
            .background(dsColor(if (pressed && live) DsColors.Pressed else fill), DsDimens.ShapeCard)
            .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard)
            .then(if (onClick != null) Modifier.clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick)) else Modifier)
            // The hairline lies outside the padding.
            .padding(DsDimens.Hairline + padding),
    ) { measurables, constraints ->
        // One under another, each as wide as it wants up to the card's width. What is above a part decides its
        // gap here, when the card is measured: nothing is kept between compositions, so a title that comes,
        // goes or is swapped for another is right in the same frame.
        var y = 0
        var above: CardPart? = null
        val placed = ArrayList<Pair<Placeable, Int>>(measurables.size)
        for (m in measurables) {
            val part = m.layoutId as? CardPart
            y += when {
                part == CardPart.Meta -> DsDimens.CardMetaGap.roundToPx()
                part == CardPart.Body && above == CardPart.Title -> DsDimens.CardTitleGap.roundToPx()
                else -> 0
            }
            val room = if (constraints.hasBoundedHeight) (constraints.maxHeight - y).coerceAtLeast(0) else Constraints.Infinity
            val p = m.measure(Constraints(maxWidth = constraints.maxWidth, maxHeight = room))
            placed += p to y
            y += p.height
            above = part
        }
        val width = (placed.maxOfOrNull { it.first.width } ?: 0).coerceIn(constraints.minWidth, constraints.maxWidth)
        layout(width, y.coerceIn(constraints.minHeight, constraints.maxHeight)) {
            for ((p, top) in placed) p.placeRelative(0, top)
        }
    }
}

/** What a part of a card is, told to the card that lays it out. */
private enum class CardPart { Title, Body, Meta }

/** A card's title: 13 / 500. In a DsCard a body straight after it sits 6 under it, a meta line 12. */
@Composable
fun DsCardTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, style = DsType.CardTitle, modifier = modifier.layoutId(CardPart.Title))
}

/** A card's text: 12.5 in --t2, four lines at most. In a DsCard it sits 6 under the title straight above it, and at the top without one. */
@Composable
fun DsCardBody(text: String, modifier: Modifier = Modifier) {
    Text(text, style = DsType.Desc, maxLines = DsDimens.CardBodyLines, overflow = TextOverflow.Ellipsis, modifier = modifier.layoutId(CardPart.Body))
}

/**
 * A card's last line: counts, a date, who (12 in --t3, 12 apart; in a DsCard,
 * 12 under what is above it). Icons in it are 13 (DsDimens.IconRow) and take
 * the line's colour.
 */
@Composable
fun DsCardMeta(modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) {
    CompositionLocalProvider(LocalContentColor provides DsColors.T3, LocalTextStyle provides DsType.Meta) {
        Row(
            modifier.layoutId(CardPart.Meta),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.CardMetaGap),
            content = content,
        )
    }
}

/**
 * A row of a list (runs, triggers, secrets, tool calls): something first
 * (`lead`: a DsStatusDot, or a DsIcon at 13), the name, an optional quieter
 * `sub` after it on the same line, and a `value` in mono at the end. When the
 * row is too narrow for all of it the sub line gives way first, then the name.
 *
 * 48 high on a phone, 32 on a wider screen, 28 with `small` on both, and
 * taller only when the phone's font is larger. With
 * `onClick` the row presses to --bg3 and takes the focus outline; `selected`
 * keeps it on --bg3.
 */
@Composable
fun DsRow(
    name: String,
    modifier: Modifier = Modifier,
    lead: (@Composable () -> Unit)? = null,
    sub: String? = null,
    value: String? = null,
    onClick: (() -> Unit)? = null,
    selected: Boolean = false,
    small: Boolean = false,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    /** Something of the row's own at its end, after the value (a badge: the Widgets tab's "approve", "global"). */
    trailing: (@Composable () -> Unit)? = null,
    /** The sub on a second line under the name (a native widget's list row), 44 high. */
    subBelow: Boolean = false,
    /** The row's own least height (a native widget's: 48 only when it can be touched on a phone), and its corners. */
    minHeight: androidx.compose.ui.unit.Dp? = null,
    shape: androidx.compose.foundation.shape.RoundedCornerShape = DsDimens.ShapeCtl,
    /** In place of the name and sub, the row's own words (a native table's cells, each its own component). */
    words: (@Composable () -> Unit)? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val live = onClick != null && able
    val high = when {
        minHeight != null -> minHeight
        small -> DsDimens.RowHSm
        dsPhone() -> DsDimens.RowHPhone
        else -> DsDimens.RowH
    }
    Row(
        modifier
            .alpha(dsFade(onClick == null || enabled))
            .dsFocusRing(focused && live, shape)
            .fillMaxWidth()
            .heightIn(min = high)
            .background(dsColor(if (selected) DsColors.Selected else if (pressed && live) DsColors.Pressed else Color.Transparent), shape)
            .then(
                when {
                    onClick == null -> Modifier
                    // A row that can be the selected one of its list says so.
                    selected -> Modifier.selectable(selected = true, interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick))
                    else -> Modifier.clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick))
                },
            )
            .padding(horizontal = DsDimens.RowPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.RowGap),
    ) {
        if (lead != null) CompositionLocalProvider(LocalContentColor provides DsColors.T3) { lead() }
        when {
            words != null -> androidx.compose.foundation.layout.Column(Modifier.weight(1f)) { words() }
            subBelow -> androidx.compose.foundation.layout.Column(Modifier.weight(1f)) {
                Text(name, style = DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!sub.isNullOrEmpty()) Text(sub, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            else -> NameAndSub(Modifier.weight(1f)) {
                Text(name, style = DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!sub.isNullOrEmpty()) Text(sub, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (!value.isNullOrEmpty()) Text(value, style = DsType.Meta.merge(DsType.Figures), maxLines = 1, softWrap = false)
        if (trailing != null) trailing()
    }
}

/**
 * A row's name and the sub line after it, side by side in the space the row
 * has left. When both do not fit, the sub line gives way first (it ends in an
 * ellipsis, and goes altogether when nothing is left for it); only then is
 * the name cut. The web's row does the same.
 */
@Composable
private fun NameAndSub(modifier: Modifier, content: @Composable () -> Unit) {
    Layout(content = content, modifier = modifier) { measurables, constraints ->
        val gap = if (measurables.size > 1) DsDimens.RowGap.roundToPx() else 0
        val wants = measurables.map { it.maxIntrinsicWidth(constraints.maxHeight) }
        val total = wants.sum()
        val room = if (constraints.hasBoundedWidth) (constraints.maxWidth - gap).coerceAtLeast(0) else total
        val name = wants.first().coerceAtMost(room)
        val widths = if (total <= room) wants else listOf(name) + wants.drop(1).map { (room - name).coerceAtLeast(0) }
        val placeables = measurables.mapIndexed { i, m -> m.measure(Constraints(maxWidth = widths[i], maxHeight = constraints.maxHeight)) }
        val height = (placeables.maxOfOrNull { it.height } ?: 0).coerceIn(constraints.minHeight, constraints.maxHeight)
        layout(if (constraints.hasBoundedWidth) constraints.maxWidth else total + gap, height) {
            var x = 0
            for (p in placeables) {
                p.placeRelative(x, (height - p.height) / 2)
                x += p.width + gap
            }
        }
    }
}

/**
 * A card with a head and rows (the web's ds-card--list; build spec 7a 1.2): the Waiting for you card, Out now,
 * Returns to read, a permission. No padding of its own: a 40 high head (padding 0 12, the title at 13 / 500 and a
 * mono count in --t3, `headEnd` at its end), then DsListCardRow rows. `warn` turns its edge --warn at 35% and its
 * title --warn; `edge2` gives it the --line-2 edge (a permission). Without a `title` it has no head: the rows alone
 * (settings, keys and values), the first with no hairline over it.
 */
@Composable
fun DsListCard(
    title: String?,
    modifier: Modifier = Modifier,
    count: String? = null,
    warn: Boolean = false,
    edge2: Boolean = false,
    /** A 14 icon first in the head, in the title's colour (instead of a warn card's dot). */
    icon: String? = null,
    /** A few words after the title in --t3 (a request's "waiting for you"); they give way first. */
    note: String? = null,
    headEnd: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val edge = when {
        warn -> DsColors.Warn.copy(alpha = DsPlanningDimens.LcardWarnEdge)
        edge2 -> DsColors.Line2
        else -> DsColors.Line
    }
    Column(
        modifier
            .clip(DsDimens.ShapeCard)
            .background(DsColors.Bg2, DsDimens.ShapeCard)
            .border(DsDimens.Hairline, edge, DsDimens.ShapeCard)
            .padding(DsDimens.Hairline),
    ) {
        if (title == null) {
            // The first row's own hairline would lie against the card's edge: it is moved out of sight.
            Column(
                Modifier.fillMaxWidth().clipToBounds().layout { m, c ->
                    val p = m.measure(c)
                    val h = DsDimens.Hairline.roundToPx()
                    layout(p.width, (p.height - h).coerceAtLeast(0)) { p.placeRelative(0, -h) }
                },
                content = content,
            )
            return@Column
        }
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsPlanningDimens.LcardHead).padding(horizontal = DsPlanningDimens.LcardPadH).semantics { heading() },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                // A warn card's head starts with the --warn dot (the web's Waiting for you head).
                if (icon != null) DsIcon(icon, size = DsDimens.IconBtn, tint = if (warn) DsColors.Warn else DsColors.T1)
                else if (warn) DsStatusDot(DsDotKind.Warn)
                Text(title, style = DsType.CardTitle.copy(color = if (warn) DsColors.Warn else DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (count != null) Text(count, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, fontSize = DsPlanningDimens.LrowSub), maxLines = 1, softWrap = false)
                if (note != null) Text(note, style = DsType.Meta, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
            }
            if (headEnd != null) headEnd()
        }
        content()
    }
}

/**
 * A row of a DsListCard: an 18 icon column (`icon` in `iconTint`, or `lead`), 8 to the words, the `title` at 13 /
 * 500 over one `sub` line at 12 in --t2, an `action` at the end; padding 6 12, at least 48 high (52 on the phone),
 * a hairline over it. With `onClick` the row presses to --bg3.
 */
@Composable
fun DsListCardRow(
    title: String,
    modifier: Modifier = Modifier,
    sub: String? = null,
    icon: String? = null,
    iconTint: Color = DsColors.T3,
    lead: (@Composable () -> Unit)? = null,
    onClick: (() -> Unit)? = null,
    interactionSource: MutableInteractionSource? = null,
    action: (@Composable RowScope.() -> Unit)? = null,
) = DsListCardRow(AnnotatedString(title), modifier, sub, icon, iconTint, lead, onClick, interactionSource, action)

/** The same with a title holding spans (a mono command: "Allow `pnpm build`"). */
@Composable
fun DsListCardRow(
    title: AnnotatedString,
    modifier: Modifier = Modifier,
    sub: String? = null,
    icon: String? = null,
    iconTint: Color = DsColors.T3,
    lead: (@Composable () -> Unit)? = null,
    onClick: (() -> Unit)? = null,
    interactionSource: MutableInteractionSource? = null,
    action: (@Composable RowScope.() -> Unit)? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = if (dsPhone()) DsPlanningDimens.LcardRowMinPhone else DsPlanningDimens.LcardRowMin)
            .background(dsColor(if (pressed && onClick != null) DsColors.Pressed else Color.Transparent))
            .drawBehind {
                val h = DsDimens.Hairline.toPx()
                drawLine(DsColors.Line, androidx.compose.ui.geometry.Offset(0f, h / 2), androidx.compose.ui.geometry.Offset(size.width, h / 2), h)
            }
            .dsFocusRing(focused && onClick != null, DsDimens.ShapeCtl, inside = true)
            .then(if (onClick != null) Modifier.clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick) else Modifier)
            // The hairline over the row is part of its height, as the web's border-top (decision 11: 50.5 for two lines).
            .padding(start = DsPlanningDimens.LcardPadH, end = DsPlanningDimens.LcardPadH, top = DsPlanningDimens.LcardRowPadV + DsDimens.Hairline, bottom = DsPlanningDimens.LcardRowPadV),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.LcardRowGap),
    ) {
        Box(Modifier.width(DsPlanningDimens.LcardRowIcon), contentAlignment = Alignment.Center) {
            when {
                lead != null -> lead()
                icon != null -> DsIcon(icon, size = DsPlanningDimens.LcardRowIcon, tint = iconTint)
            }
        }
        Column(Modifier.weight(1f)) {
            // 13 / 500 at 1.5 over 12 at 1.5, as the web's ds-card__rt and __rs.
            Text(title, style = DsType.CardTitle.copy(lineHeight = DsType.Label.lineHeight), maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!sub.isNullOrEmpty()) Text(sub, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (action != null) action()
    }
}
