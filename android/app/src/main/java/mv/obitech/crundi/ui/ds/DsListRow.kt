package mv.obitech.crundi.ui.ds

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.LayoutDirection
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** The tone of a list row's line under its name (the web's ds-lrow__sub and its --warn and --bad). */
enum class DsSubTone { Plain, Warn, Bad }

/**
 * A line of a row's right-hand column, or any line of words with figures in it: the plain words in the line's
 * colour and the `figures` in mono --t2 (the web's ds-lrow__rt .mono). `dsFigures("Ran ", "3", " times")` is
 * "Ran 3 times" with the 3 in mono; `figure` is their colour (--t1 in a bar's meta).
 */
fun dsFigures(vararg parts: String, figure: Color = DsColors.T2): AnnotatedString = buildAnnotatedString {
    parts.forEachIndexed { i, p ->
        if (i % 2 == 1) withStyle(SpanStyle(fontFamily = DsType.Mono, fontFeatureSettings = DsType.Tabular, color = figure)) { append(p) }
        else append(p)
    }
}

/**
 * The list row with two lines (the web's ds-lrow; build spec 7a 1.2): a factory, a run, a Kanban card in List.
 * Three columns: a 16 lead (a DsStatusDot or a 14 icon in --t3), the words, and a right-hand column of up to two
 * lines; 12 between them, padding 6 8, at least 44 high, radius 8. The words: the name at 13 / 500 and, 8 after
 * it, a mono `id` at 12 in --t3; under them one line of `sub` at 12 in --t2 (--t3 when `quiet`, --warn or --bad by
 * `subTone`) that ends in an ellipsis. A `note` (--t2, 400) follows the id, 8 after it, and gives way first. `rt` lines are 12 in --t3, end-aligned, figures mono --t2 (dsFigures).
 * `off` puts the name and sub in --t3 (a factory with nothing to run).
 * `wrap` lets the name and the sub take the lines they need instead of being cut (a finding with its path); a word
 * longer than the row breaks.
 *
 * On a phone it is at least 56, the name 15 / 500 and the sub 13, and with `divider` a hairline under it.
 *
 * `onClick` makes the row the thing to touch: it presses to --bg2 and takes the focus outline (inside, so rows
 * can lie against each other); `onLongClick` is the hold (the row's menu). `selected` is the row whose detail
 * shows beside it (O7): --bg2 and a 2 wide accent bar inside its start edge. `more` is shown under the words, from
 * the words' column to the end (a selected factory's description and actions).
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun DsListRow(
    name: String,
    modifier: Modifier = Modifier,
    id: String? = null,
    sub: String? = null,
    subTone: DsSubTone = DsSubTone.Plain,
    /** The --t2 words after the name and id on the name line (a run's change request: the web's ds-lrow__note). */
    note: String? = null,
    /** A sub line with its own spans (only the run words of a card's line in --warn); [sub] when absent. */
    subRich: AnnotatedString? = null,
    quiet: Boolean = false,
    off: Boolean = false,
    wrap: Boolean = false,
    lead: (@Composable () -> Unit)? = null,
    rt: List<AnnotatedString> = emptyList(),
    selected: Boolean = false,
    divider: Boolean = false,
    onClick: (() -> Unit)? = null,
    onLongClick: (() -> Unit)? = null,
    onClickLabel: String? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    /** The name's colour where the row's state says it (a read conversation: --t2). */
    nameTone: Color? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
    more: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val live = onClick != null && able
    val phone = dsPhone()
    val lines = if (wrap) Int.MAX_VALUE else 1
    val fill = if (selected || (pressed && live)) DsColors.Bg2 else Color.Transparent
    val nameInk = if (off) DsColors.T3 else nameTone ?: DsColors.T1
    val subInk = when {
        off || quiet -> DsColors.T3
        subTone == DsSubTone.Warn -> DsColors.Warn
        subTone == DsSubTone.Bad -> DsColors.Bad
        else -> DsColors.T2
    }
    val nameStyle = DsType.Label.copy(color = nameInk, fontSize = if (phone) DsPlanningDimens.LrowNamePhone else DsPlanningDimens.LrowName, lineHeight = if (phone) DsType.PhTitlePhone.lineHeight else DsType.Label.lineHeight)
    val subStyle = DsType.Meta.copy(color = subInk, fontSize = if (phone) DsPlanningDimens.LrowSubPhone else DsPlanningDimens.LrowSub, lineHeight = if (phone) DsType.Control.lineHeight else DsType.Meta.lineHeight)
    Row(
        modifier
            .alpha(dsFade(onClick == null || enabled))
            .fillMaxWidth()
            .heightIn(min = if (phone) DsPlanningDimens.LrowMinPhone else DsPlanningDimens.LrowMin)
            .background(dsColor(fill), DsPlanningDimens.LrowShape)
            .drawBehind {
                val w = DsPlanningDimens.LrowSelBar.toPx()
                if (selected) {
                    val x = if (layoutDirection == LayoutDirection.Ltr) w / 2 else size.width - w / 2
                    drawLine(DsColors.Accent, Offset(x, 0f), Offset(x, size.height), w)
                }
                if (divider && phone) {
                    val h = DsDimens.Hairline.toPx()
                    drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h)
                }
            }
            .dsFocusRing(focused && live, DsPlanningDimens.LrowShape, inside = true)
            .then(
                if (onClick != null) Modifier.combinedClickable(
                    interactionSource = src,
                    indication = null,
                    enabled = able,
                    role = Role.Button,
                    onClickLabel = onClickLabel,
                    onLongClick = onLongClick?.let { dsGuard(able, it) },
                    onClick = dsGuard(able, onClick),
                ) else Modifier,
            )
            .then(if (selected) Modifier.semantics { this.selected = true } else Modifier)
            .padding(horizontal = DsPlanningDimens.LrowPadH, vertical = DsPlanningDimens.LrowPadV),
        verticalAlignment = if (more != null || wrap) Alignment.Top else Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.LrowGap),
    ) {
        // A row that wraps, or has more under its words (chips, a select), has its dot or icon beside its first line, as the web's.
        val leadH = if (wrap || more != null) Modifier.heightIn(min = with(androidx.compose.ui.platform.LocalDensity.current) { nameStyle.lineHeight.toDp() }) else Modifier
        Box(Modifier.width(DsPlanningDimens.LrowLead).then(leadH), contentAlignment = Alignment.Center) {
            if (lead != null) androidx.compose.runtime.CompositionLocalProvider(androidx.compose.material3.LocalContentColor provides DsColors.T3) { lead() }
        }
        Column(Modifier.weight(1f)) {
            if (note.isNullOrEmpty()) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.LrowIdGap)) {
                Text(name, style = nameStyle, maxLines = lines, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (!id.isNullOrEmpty()) Text(id, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono), maxLines = 1, softWrap = false)
            } else DsLrowNameLine(
                { Text(name, style = nameStyle, maxLines = lines, overflow = TextOverflow.Ellipsis) },
                if (id.isNullOrEmpty()) null else { { Text(id, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono), maxLines = 1, softWrap = false) } },
                { Text(note, style = nameStyle.copy(color = if (off) DsColors.T3 else DsColors.T2, fontWeight = androidx.compose.ui.text.font.FontWeight.Normal), maxLines = 1, overflow = TextOverflow.Ellipsis) },
            )
            if (subRich != null && subRich.isNotEmpty()) Text(subRich, style = subStyle, maxLines = lines, overflow = TextOverflow.Ellipsis)
            else if (!sub.isNullOrEmpty()) Text(sub, style = subStyle, maxLines = lines, overflow = TextOverflow.Ellipsis)
            if (more != null) more()
        }
        if (rt.isNotEmpty()) {
            Column(horizontalAlignment = Alignment.End) {
                for (line in rt) Text(line, style = DsType.Meta.copy(textAlign = TextAlign.End), maxLines = 1, softWrap = false)
            }
        }
        if (trailing != null) trailing()
    }
}

/**
 * A section head (the web's ds-sect; build spec 7a 1.2): a group's name at 12 in --t2, its mono count in --t3,
 * then a slot at the end (`end`: tools, or a word), 32 high with 8 under it. On a phone it is 48 high at 15 / 500
 * with the count at 13. No hairline under it at any width (ruling 7: the card under it has an edge of its own).
 *
 * With `onToggle` it folds: a 12 chevron comes first and turns -90° when `folded` (in 120 ms; at once under
 * reduced motion), and the whole head is one button that says expanded or collapsed.
 */
@Composable
fun DsSectionHead(
    title: String,
    modifier: Modifier = Modifier,
    count: String? = null,
    folded: Boolean = false,
    onToggle: (() -> Unit)? = null,
    interactionSource: MutableInteractionSource? = null,
    /** The title in --warn (the board's "Other" column of cards in no known column). */
    warn: Boolean = false,
    /** A board column's head (the web's kan-col__h): the title 13 / 500 --t1 and the count 12 at every width, inset 4. */
    strong: Boolean = false,
    end: (@Composable RowScope.() -> Unit)? = null,
) {
    val src = dsSource(interactionSource)
    val focused by src.collectIsFocusedAsState()
    val phone = dsPhone()
    val turn by animateFloatAsState(
        targetValue = if (folded) DsPlanningDimens.SectFoldTurn else 0f,
        animationSpec = if (motionStill()) snap() else tween(DsPlanningDimens.SectFoldMs, easing = mv.obitech.crundi.ui.theme.DsMotion.Ease),
        label = "ds-sect-chev",
    )
    val text = (if (strong) DsType.Label.copy(color = DsColors.T1)
        else if (phone) DsType.Label.copy(color = DsColors.T1, fontSize = DsPlanningDimens.SectTextPhone, lineHeight = DsType.PhTitlePhone.lineHeight, fontWeight = FontWeight.Medium)
        else DsType.Meta.copy(color = DsColors.T2, fontSize = DsPlanningDimens.SectText)).let { if (warn) it.copy(color = DsColors.Warn) else it }
    val countStyle = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = if (warn && strong) DsColors.Warn else DsColors.T3, fontSize = if (phone && !strong) DsPlanningDimens.SectCountPhone else DsPlanningDimens.SectText)
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = if (phone) DsPlanningDimens.SectHPhone else DsPlanningDimens.SectH)
                .dsFocusRing(focused && onToggle != null, DsDimens.ShapeCtl, inside = true)
                .then(
                    if (onToggle != null) Modifier
                        .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onToggle)
                        .semantics {
                            heading()
                            stateDescription = if (folded) "Collapsed" else "Expanded"
                            if (folded) expand { onToggle(); true } else collapse { onToggle(); true }
                        }
                    else Modifier.semantics { heading() },
                )
                .then(if (strong) Modifier.padding(horizontal = DsDimens.S1) else Modifier),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.SectGap),
        ) {
            if (onToggle != null) DsIcon("chevron-down", size = DsPlanningDimens.SectChev, tint = DsColors.T3, modifier = Modifier.rotate(turn))
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.SectGap)) {
                Text(title, style = text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (count != null) Text(count, style = countStyle, maxLines = 1, softWrap = false)
            }
            if (end != null) end()
        }
        if (!phone) Spacer(Modifier.height(DsPlanningDimens.SectBelow))
    }
}

/**
 * A row's first line with a note after the name (the web's ds-lrow__name--id): the id never gives way, the note gives
 * way first (flex-shrink 1000) and the name only once the note is gone, so the note has all the room the name leaves
 * (Schedule's "when" at 1280, UI 13).
 */
@Composable
private fun DsLrowNameLine(name: @Composable () -> Unit, id: (@Composable () -> Unit)?, note: @Composable () -> Unit) {
    val gap = DsPlanningDimens.LrowIdGap
    androidx.compose.ui.layout.Layout({ name(); id?.invoke(); note() }) { parts, c ->
        val g = gap.roundToPx()
        val loose = androidx.compose.ui.unit.Constraints(maxWidth = c.maxWidth, maxHeight = c.maxHeight)
        val idP = if (id != null) parts[1].measure(loose) else null
        val idW = idP?.let { it.width + g } ?: 0
        val nameP = parts[0].measure(loose.copy(maxWidth = (c.maxWidth - idW).coerceAtLeast(0)))
        val room = c.maxWidth - nameP.width - idW - g
        val noteP = if (room > 0) parts.last().measure(loose.copy(maxWidth = room)) else null
        val h = maxOf(nameP.height, idP?.height ?: 0, noteP?.height ?: 0)
        val w = nameP.width + idW + (noteP?.let { it.width + g } ?: 0)
        layout(w.coerceIn(c.minWidth, c.maxWidth), h) {
            var x = 0
            nameP.placeRelative(x, (h - nameP.height) / 2); x += nameP.width + g
            idP?.let { it.placeRelative(x, (h - it.height) / 2); x += it.width + g }
            noteP?.placeRelative(x, (h - noteP.height) / 2)
        }
    }
}
