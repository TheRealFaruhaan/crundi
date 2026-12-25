package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A static pill: a short fact (a kind, a count, a state in words). 24 high,
 * radius 6, --t2 on --bg3. `mono` writes it in Geist Mono with tabular
 * figures, for numbers and ids. It does nothing when touched: a pill that
 * opens a choice is DsSelectPill.
 *
 * The still pills with an edge (the web's ds-pill--edge, --off, --dash; build spec 7a, 1.2): `edge` puts it on
 * --bg2 with a --line-2 hairline in --t1 (with `branch`, a --line hairline in --t2: the pill names a branch);
 * `off` is a dashed --line-2 edge with no fill, in --t3 (a step not taken); `dashed` is a dashed accent edge at
 * 40% (a factory's departments). `icon` is a 12 icon 6 before the words.
 */
@Composable
fun DsPill(
    text: String,
    modifier: Modifier = Modifier,
    mono: Boolean = false,
    /** A toned pill (a native widget's badge, 20 high): its -dim fill, its colour and its height. */
    fill: Color = DsColors.PillFill,
    color: Color = DsColors.T2,
    height: androidx.compose.ui.unit.Dp = DsDimens.HPill,
    /** A dot before the words, 4 from them. */
    lead: (@Composable () -> Unit)? = null,
    edge: Boolean = false,
    branch: Boolean = false,
    off: Boolean = false,
    dashed: Boolean = false,
    icon: String? = null,
    /** The pill's remove (the web's ds-pill__x): a 12 x in a 16 box at its end, 4 into the padding, 44 to touch. */
    onRemove: (() -> Unit)? = null,
    removeLabel: String = "Remove",
) {
    val edged = edge || off || dashed
    val ink = when {
        off -> DsColors.T3
        edge && branch -> DsColors.T2
        edged -> DsColors.T1
        else -> color
    }
    val back = when {
        off -> Color.Transparent
        edged -> DsColors.Bg2
        else -> fill
    }
    val style = (if (mono) DsType.Pill.merge(DsType.Figures) else DsType.Pill).copy(color = ink)
    Row(
        modifier
            .heightIn(min = height)
            .background(back, DsDimens.ShapePill)
            .then(
                when {
                    off -> Modifier.dsDashedEdge(DsColors.Line2, DsDimens.RPill)
                    dashed -> Modifier.dsDashedEdge(DsColors.Accent.copy(alpha = DsPlanningDimens.PillDashAlpha), DsDimens.RPill)
                    edge -> Modifier.border(DsDimens.Hairline, if (branch) DsColors.Line else DsColors.Line2, DsDimens.ShapePill)
                    else -> Modifier
                },
            )
            .padding(horizontal = (if (edged) DsDimens.Hairline else androidx.compose.ui.unit.Dp(0f)) + DsDimens.PillPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(if (icon != null) DsPlanningDimens.PillIconGap else DsDimens.ChipDotGap, Alignment.CenterHorizontally),
    ) {
        lead?.invoke()
        if (icon != null) DsIcon(icon, size = DsPlanningDimens.PillIcon, tint = ink)
        Text(text, style = style, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
        if (onRemove != null) Box(
            Modifier.offset(x = DsPlanningDimens.PillXPull).size(DsPlanningDimens.PillX)
                .clip(androidx.compose.foundation.shape.RoundedCornerShape(DsDimens.RKbd))
                .clickable(enabled = dsEnabled(true), role = androidx.compose.ui.semantics.Role.Button, onClickLabel = removeLabel, onClick = onRemove)
                .semantics { contentDescription = "$removeLabel $text" },
            contentAlignment = Alignment.Center,
        ) { DsIcon("x", size = DsPlanningDimens.PillIcon, tint = DsColors.T3) }
    }
}

/**
 * A 1 wide dashed edge round a rounded rectangle of `radius`, drawn on the bounds' inside (as a CSS border is):
 * 3 on, 2 off.
 */
internal fun Modifier.dsDashedEdge(colour: Color, radius: androidx.compose.ui.unit.Dp): Modifier = drawWithContent {
    drawContent()
    val w = DsDimens.Hairline.toPx()
    val r = radius.toPx() - w / 2
    drawRoundRect(
        color = colour,
        topLeft = Offset(w / 2, w / 2),
        size = androidx.compose.ui.geometry.Size(size.width - w, size.height - w),
        cornerRadius = androidx.compose.ui.geometry.CornerRadius(r.coerceAtLeast(0f)),
        style = androidx.compose.ui.graphics.drawscope.Stroke(width = w, pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(DsPlanningDimens.PillDash.toPx(), DsPlanningDimens.PillDashGap.toPx()))),
    )
}

/**
 * A pill that opens a choice (the model, the permission mode): the current
 * value at 500 with a chevron, on --bg2 with a hairline. `icon` is an
 * ICON_PATHS name before the label. `open` is while its menu or sheet shows.
 */
@Composable
fun DsSelectPill(
    text: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: String? = null,
    open: Boolean = false,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    /** The icon's colour (a permission mode's own: Bypass in --bad). */
    iconTint: Color = DsColors.T2,
    /** The chevron; false where the pill has folded it away (the composer under 318). */
    chevron: Boolean = true,
    /** What a screen reader says for it, when the words shown are short or gone (the icon alone). */
    label: String? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val down = pressed && able
    Row(
        modifier
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && able, DsDimens.ShapePill)
            .heightIn(min = DsDimens.HPill)
            .background(dsColor(if (down || open) DsColors.Pressed else DsColors.Bg2), DsDimens.ShapePill)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapePill)
            .clickable(interactionSource = src, indication = null, enabled = able, role = Role.DropdownList, onClick = dsGuard(able, onClick))
            .then(if (label != null) Modifier.clearAndSetSemantics { contentDescription = label; role = Role.DropdownList; if (!able) disabled(); onClick { if (able) onClick(); able } } else Modifier)
            // The hairline lies outside the padding, as on the web.
            .padding(horizontal = DsDimens.Hairline + DsDimens.PillPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap),
    ) {
        if (icon != null) DsIcon(icon, size = DsDimens.IconRow, tint = iconTint)
        if (text != null) Text(text, style = DsType.Pill.copy(color = DsColors.T1, fontWeight = FontWeight.Medium), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        if (chevron) DsIcon("chevron-down", size = DsDimens.PillChevron, tint = DsColors.T3)
    }
}

/**
 * A segmented control: two to four choices of which one is on, in a --bg0
 * track. `selected` is the index of the one that is on. The screen owns the
 * choice: `onSelect` says which was touched.
 *
 * `itemSource` gives one item its interaction source (tests show an item
 * pressed or focused with it).
 */
@Composable
fun DsSegmented(
    options: List<String>,
    selected: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    itemSource: (Int) -> MutableInteractionSource? = { null },
    /** A count after each item's word, mono --t3 (a native widget's tabs), or null for none. */
    counts: List<String?> = emptyList(),
    /** A 13 icon 6 before each item's word (the web's ds-seg__ic: Tree and Canvas), or null for none. */
    icons: List<String?> = emptyList(),
    /**
     * The items share the control's width (the web's ds-seg--full; the run screen's Live / Detail on the phone).
     * Give the control its width in [modifier].
     */
    fill: Boolean = false,
    /** Only the icons show (a narrow toolbar's Board | List, a 447-wide panel's Tree | Canvas); each item's word is its spoken label. */
    iconOnly: Boolean = false,
    /** Items that cannot be chosen now (the web's disabled ds-seg button): faded, not touchable; the screen says why. */
    disabled: List<Boolean> = emptyList(),
) {
    val able = dsEnabled(enabled)
    // The planning screens' kind (an icon, or the full width) is 32 high at 13 on the phone.
    val tall = (fill || icons.any { it != null }) && dsPhone()
    DsSegTrack(modifier.selectableGroup(), enabled, fill) {
        options.forEachIndexed { i, text ->
            val off = disabled.getOrElse(i) { false }
            val ok = able && !off
            DsSegItem(text, on = i == selected, able = ok, source = itemSource(i), count = counts.getOrNull(i), icon = icons.getOrNull(i), tall = tall, iconOnly = iconOnly && icons.getOrNull(i) != null, modifier = Modifier.alpha(if (off && enabled && !LocalDsReadOnly.current) dsFade(false) else 1f)) { src ->
                selectable(selected = i == selected, interactionSource = src, indication = null, enabled = ok, role = Role.RadioButton, onClick = { if (ok) onSelect(i) })
            }
        }
    }
}

/**
 * The same control as checkboxes (the web's ds-seg with role="checkbox"): each item is on or off by itself, so
 * any number can be on at once ("Weekly" and "5-hour" over the usage chart). `checked` holds each item's state;
 * `onToggle` says which was touched, and the screen flips it.
 */
@Composable
fun DsSegmentedToggles(
    options: List<String>,
    checked: List<Boolean>,
    onToggle: (Int) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    itemSource: (Int) -> MutableInteractionSource? = { null },
    /** The items share the control's width, 32 high at 13 on the phone, as [DsSegmented]'s (Schedule's days). */
    fill: Boolean = false,
) {
    val able = dsEnabled(enabled)
    val tall = fill && dsPhone()
    DsSegTrack(modifier, enabled, fill) {
        options.forEachIndexed { i, text ->
            val on = checked.getOrElse(i) { false }
            DsSegItem(text, on = on, able = able, source = itemSource(i), tall = tall) { src ->
                toggleable(value = on, interactionSource = src, indication = null, enabled = able, role = Role.Checkbox, onValueChange = { if (able) onToggle(i) })
            }
        }
    }
}

/**
 * The segmented control's --bg0 track: a hairline of --line, radius 8, 2 of padding, the items 2 apart. [fill]: the
 * items share its width, as the web's ds-seg--full (flex: 1, min-width: auto): equal shares, but never narrower than
 * an item's words, the others sharing what is left ("Overview" whole at 390, F56).
 */
@Composable
private fun DsSegTrack(modifier: Modifier, enabled: Boolean, fill: Boolean = false, content: @Composable () -> Unit) {
    val track = modifier
        .alpha(dsFade(enabled))
        .background(DsColors.Bg0, DsDimens.ShapeCtl)
        .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)
        .padding(DsDimens.Hairline + DsDimens.SegPad)
    if (!fill) Row(track, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.SegGap)) { content() }
    else androidx.compose.ui.layout.Layout(content, track) { all, c ->
        val gap = DsDimens.SegGap.roundToPx()
        val need = all.map { it.maxIntrinsicWidth(androidx.compose.ui.unit.Constraints.Infinity) }
        val room = if (c.hasBoundedWidth) (c.maxWidth - gap * (all.size - 1).coerceAtLeast(0)).coerceAtLeast(0) else need.sum()
        val wide = askShares(need, room)
        val placed = all.mapIndexed { i, m -> m.measure(androidx.compose.ui.unit.Constraints(minWidth = wide[i], maxWidth = wide[i], minHeight = 0, maxHeight = c.maxHeight)) }
        val h = (placed.maxOfOrNull { it.height } ?: 0).coerceIn(c.minHeight, c.maxHeight)
        layout(if (c.hasBoundedWidth) c.maxWidth else need.sum() + gap * (all.size - 1).coerceAtLeast(0), h) {
            var x = 0
            for (p in placed) { p.placeRelative(x, (h - p.height) / 2); x += p.width + gap }
        }
    }
}

/**
 * One item: 24 high, radius 6, 12 in --t2; on, it sits on --bg3 in --t1. `touch` makes it selectable or
 * toggleable. With an icon or a count (the planning screens' segmented, build spec 7a 1.2) it is 32 high at 13 on
 * the phone, the icon 13 and 6 before the word, the count 6 after it.
 */
@Composable
private fun DsSegItem(text: String, on: Boolean, able: Boolean, source: MutableInteractionSource?, count: String? = null, icon: String? = null, tall: Boolean = false, iconOnly: Boolean = false, modifier: Modifier = Modifier, touch: Modifier.(MutableInteractionSource) -> Modifier) {
    val src = dsSource(source)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val down = pressed && able
    val big = tall
    val ink = dsColor(if (on) DsColors.T1 else DsColors.T2)
    Box(
        modifier
            .dsFocusRing(focused && able, DsDimens.ShapePill)
            .heightIn(min = if (big) DsPlanningDimens.SegItemHPhone else DsDimens.HPill)
            .background(dsColor(if (on) DsColors.Selected else if (down) DsColors.Pressed else Color.Transparent), DsDimens.ShapePill)
            .touch(src)
            .padding(horizontal = DsDimens.SegItemPadH),
        contentAlignment = Alignment.Center,
    ) {
        // Pressed, an item takes the fill and keeps its text's colour.
        if (iconOnly && icon != null) {
            DsIcon(icon, size = DsPlanningDimens.SegIcon, tint = ink, modifier = Modifier.semantics { contentDescription = text })
        } else if (icon == null && !big) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.TabGap)) {
                Text(text, style = DsType.Pill.copy(color = ink), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                if (count != null) DsCount(count)
            }
        } else {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.SegIconGap)) {
                if (icon != null) DsIcon(icon, size = DsPlanningDimens.SegIcon, tint = ink)
                Text(text, style = DsType.Pill.copy(color = ink, fontSize = if (big) DsPlanningDimens.SegTextPhone else DsType.Pill.fontSize), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                if (count != null) DsCount(count)
            }
        }
    }
}

/** A tab's or segment's count: mono 11 --t3, tabular (design system, Native components: tabs show their count). */
@Composable
fun DsCount(text: String) = Text(text, style = DsType.MonoSmall, maxLines = 1, softWrap = false)

/** A row of tabs, 2 apart. Put DsTab in it. */
@Composable
fun DsTabs(modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) {
    Row(
        modifier.selectableGroup(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.TabsGap),
        content = content,
    )
}

/**
 * One tab: 28 high, radius 8, the label at 13 in --t2 with an optional icon
 * at 15. The selected one sits on --bg3 with a faint light along its top
 * edge; a pressed one takes the --bg3 fill and keeps its colours. The screen
 * owns which is selected.
 */
@Composable
fun DsTab(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: String? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    chevron: Boolean = false,
    /** A dot after the word, before the chevron (the tab bar's More while a folded tab has a mark: the web's #shl-more-mark). */
    dot: DsDotKind? = null,
    /** A count after the word, mono --t3 (a native widget's tabs). */
    count: String? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val down = pressed && able
    // Pressed, a tab takes the fill; its label and icon keep the colour they had, which only being selected changes.
    Row(
        modifier
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && able, DsDimens.ShapeCtl)
            .heightIn(min = DsDimens.HSm)
            .clip(DsDimens.ShapeCtl)
            .background(dsColor(if (selected) DsColors.Selected else if (down) DsColors.Pressed else Color.Transparent))
            .drawWithContent {
                drawContent()
                // The web's inset 0 1px 0 rgba(255,255,255,.04): light along the top, inside the rounded corners (the clip above).
                if (selected) drawLine(DsColors.TabHighlight, Offset(0f, DsDimens.Hairline.toPx() / 2), Offset(size.width, DsDimens.Hairline.toPx() / 2), DsDimens.Hairline.toPx())
            }
            .selectable(selected = selected, interactionSource = src, indication = null, enabled = able, role = Role.Tab, onClick = dsGuard(able, onClick))
            .padding(horizontal = DsDimens.TabPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.TabGap),
    ) {
        if (icon != null) DsIcon(icon, size = DsDimens.TabIcon, tint = dsColor(if (selected) DsColors.T1 else DsColors.T3))
        Text(text, style = DsType.Control.copy(color = dsColor(if (selected) DsColors.T1 else DsColors.T2)), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
        if (count != null) DsCount(count)
        if (dot != null) DsStatusDot(dot)
        // A tab that opens a menu (the tab bar's More): the 12 chevron after its word (the web's .shl-tabs__more).
        if (chevron) DsIcon("chevron-down", size = DsDimens.MiValueChevron, tint = dsColor(if (selected) DsColors.T1 else DsColors.T3))
    }
}

/**
 * A chat's plan state, as the web's planTagFor: its word, what it says to a screen reader (the web's title),
 * and whether tapping it opens the plan. Words in sentence case (design-system.md, Words).
 */
enum class DsPlanStatus(val word: String, val said: String, val opens: Boolean) {
    /** A plan waits for the person's approval. */
    Proposed("Plan", "Plan awaiting your approval: click to read it", true),
    /** The approved plan is being carried out. */
    Executing("Plan", "Approved plan: click to read it", true),
    /** The plan was sent back for revision. */
    Rejected("Plan", "Plan sent back for revision: click to read it", true),
    /** Plan mode: Claude is working one out (nothing to read yet). */
    Planning("Planning", "Plan mode: Claude is working one out", false),
}

/** The plan state from a chat's planStatus and permissionMode, or null for none (the web's planTagFor). */
fun dsPlanStatus(planStatus: String?, permissionMode: String?): DsPlanStatus? = when {
    planStatus == "proposed" -> DsPlanStatus.Proposed
    planStatus == "executing" -> DsPlanStatus.Executing
    planStatus == "rejected" -> DsPlanStatus.Rejected
    permissionMode == "plan" -> DsPlanStatus.Planning
    else -> null
}

/** The plan pill's dot colour for a state (DsColors' plan answers, the web's ds-pill--plan.is-*). */
fun dsPlanColor(status: DsPlanStatus): Color = when (status) {
    DsPlanStatus.Proposed -> DsColors.PlanProposed
    DsPlanStatus.Executing -> DsColors.PlanExecuting
    DsPlanStatus.Rejected -> DsColors.PlanRejected
    DsPlanStatus.Planning -> DsColors.PlanPlanning
}

/**
 * The plan pill in a chat panel's header (the web's ds-pill--plan; a per-panel tool, first, folding into "…"
 * with the others; on the phone a row of the panel's sheet): the plain pill, 24 high, radius 6, padding 0 8, on
 * --bg3, with a 6 dot in the state's colour first and the word in 12 / 400 --t2, 6 between. Planning is a plain
 * pill and takes no press or focus. A plan to read (proposed, executing, rejected) is a button that opens it:
 * pressed --bg2 with the word in --t1, the focus ring, no ripple, a 44 touch area (DsTheme).
 */
@Composable
fun DsPlanPill(
    status: DsPlanStatus,
    onOpen: () -> Unit,
    modifier: Modifier = Modifier,
    interactionSource: MutableInteractionSource? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val down = pressed && status.opens
    val act = if (status.opens) Modifier.dsFocusRing(focused, DsDimens.ShapePill) else Modifier
    Row(
        modifier
            .then(act)
            .heightIn(min = DsDimens.HPill)
            .background(dsColor(if (down) DsColors.Bg2 else DsColors.PillFill), DsDimens.ShapePill)
            .then(if (status.opens) Modifier.clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onOpen) else Modifier)
            .semantics { contentDescription = status.said }
            .padding(horizontal = DsDimens.PillPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap),
    ) {
        Box(Modifier.size(DsDimens.Dot).background(dsPlanColor(status), CircleShape))
        Text(status.word, style = DsType.Pill.copy(color = dsColor(if (down) DsColors.T1 else DsColors.T2)), maxLines = 1, softWrap = false)
    }
}

/**
 * A mono tag that is not a key (the web's ds-tag; build spec 7a 1.2): "max 3", "2 / 3". Mono 11 / 500 in --t2,
 * padding 2 4, radius 4, a --line-2 hairline, no foot (a key is DsKeycap).
 */
@Composable
fun DsTag(
    text: String, modifier: Modifier = Modifier, color: Color = DsColors.T2,
    /** A 12 icon before the words (the Mindmap's tags: kanban, folder, file-text), 3 before them, in [iconTint]. */
    icon: String? = null, iconTint: Color = color,
    /** Off for a word ("public"), in Geist; on for a name or a value. */
    mono: Boolean = true,
) {
    Row(
        modifier
            .border(DsDimens.Hairline, DsColors.Line2, DsPlanningDimens.TagShape)
            .padding(DsDimens.Hairline)
            .padding(horizontal = DsPlanningDimens.TagPadH, vertical = DsPlanningDimens.TagPadV),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.TagIconGap),
    ) {
        if (icon != null) DsIcon(icon, size = DsPlanningDimens.TagIcon, tint = iconTint)
        // In a box as high as its line, 11, as CSS's line-height 1 sets it (the platform's own line is the font's
        // height): 1 + 2 + 11 + 2 + 1, as DsKeycap does.
        val line = with(androidx.compose.ui.platform.LocalDensity.current) { DsPlanningDimens.TagText.toDp() }
        Text(
            text,
            style = (if (mono) DsType.MonoSmall else DsType.Meta).copy(color = color, fontSize = DsPlanningDimens.TagText, lineHeight = DsPlanningDimens.TagText),
            maxLines = 1,
            softWrap = false,
            // A tag squeezed by its row ends in "…", never cut mid-letter.
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.height(line).wrapContentHeight(Alignment.CenterVertically, unbounded = true),
        )
    }
}

/** A tag that stands in a line of text (put it in the text by appendInlineContent): as wide as its [text], [gap] before it. */
@Composable
fun dsTagInline(text: String, gap: Dp = DsDimens.S2, mono: Boolean = false): InlineTextContent {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val style = (if (mono) DsType.MonoSmall else DsType.Meta).copy(fontSize = DsPlanningDimens.TagText)
    val hold = remember(text, gap, density, style) {
        with(density) {
            val w = measurer.measure(text, style, maxLines = 1, softWrap = false).size.width.toDp() + (DsPlanningDimens.TagPadH + DsDimens.Hairline) * 2 + gap + DsDimens.Hairline
            val h = DsPlanningDimens.TagText.toDp() + (DsPlanningDimens.TagPadV + DsDimens.Hairline) * 2
            Placeholder(w.toSp(), h.toSp(), PlaceholderVerticalAlign.TextCenter)
        }
    }
    return InlineTextContent(hold) { DsTag(text, Modifier.padding(start = gap), mono = mono) }
}

/** An issues pill's words for a count: "1 error", "2 errors"; "1 warning", "3 warnings". */
fun dsIssueWord(n: Int, bad: Boolean): String = if (bad) (if (n == 1) "error" else "errors") else (if (n == 1) "warning" else "warnings")

/**
 * The issues pill (the web's ds-issues; build spec 7a 1.2): a button 28 high, padding 0 8, radius 8, a --line-2
 * hairline, no fill, 12. Inside, up to two groups 8 apart: a 13 alert-circle, the mono count and "errors" in --bad;
 * a 13 alert-triangle, the count and "warnings" in --warn, 4 apart. A group with 0 is left out, and with both 0
 * nothing is drawn. Pressed, it takes the --bg3 fill.
 */
@Composable
fun DsIssuesPill(
    errors: Int,
    warnings: Int,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    /** False in a narrow bar: the signs and their counts alone. */
    words: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
) {
    if (errors <= 0 && warnings <= 0) return
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val said = listOfNotNull(
        if (errors > 0) "$errors ${dsIssueWord(errors, true)}" else null,
        if (warnings > 0) "$warnings ${dsIssueWord(warnings, false)}" else null,
    ).joinToString(", ")
    Row(
        modifier
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && able, DsDimens.ShapeCtl)
            .heightIn(min = DsPlanningDimens.IssuesH)
            .background(dsColor(if (pressed && able) DsColors.Pressed else Color.Transparent), DsDimens.ShapeCtl)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick))
            .clearAndSetSemantics { contentDescription = said; role = Role.Button; if (!able) disabled(); onClick { if (able) onClick(); able } }
            .padding(horizontal = DsDimens.Hairline + DsPlanningDimens.IssuesPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.IssuesGroupGap),
    ) {
        if (errors > 0) IssueGroup("alert-circle", errors, if (words) dsIssueWord(errors, true) else "", DsColors.Bad)
        if (warnings > 0) IssueGroup("alert-triangle", warnings, if (words) dsIssueWord(warnings, false) else "", DsColors.Warn)
    }
}

@Composable
private fun IssueGroup(icon: String, n: Int, word: String, colour: Color) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.IssuesPartGap)) {
        DsIcon(icon, size = DsPlanningDimens.IssuesIcon, tint = colour)
        Text(n.toString(), style = DsType.Pill.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = colour), maxLines = 1, softWrap = false)
        if (word.isNotEmpty()) Text(word, style = DsType.Pill.copy(color = colour), maxLines = 1, softWrap = false)
    }
}
