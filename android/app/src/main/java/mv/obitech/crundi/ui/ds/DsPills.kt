package mv.obitech.crundi.ui.ds

import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.clearAndSetSemantics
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A static pill: a short fact (a kind, a count, a state in words). 24 high,
 * radius 6, --t2 on --bg3. `mono` writes it in Geist Mono with tabular
 * figures, for numbers and ids. It does nothing when touched: a pill that
 * opens a choice is DsSelectPill.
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
) {
    val style = (if (mono) DsType.Pill.merge(DsType.Figures) else DsType.Pill).copy(color = color)
    Row(
        modifier
            .heightIn(min = height)
            .background(fill, DsDimens.ShapePill)
            .padding(horizontal = DsDimens.PillPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.ChipDotGap, Alignment.CenterHorizontally),
    ) {
        lead?.invoke()
        Text(text, style = style, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
    }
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
) {
    val able = dsEnabled(enabled)
    DsSegTrack(modifier.selectableGroup(), enabled) {
        options.forEachIndexed { i, text ->
            DsSegItem(text, on = i == selected, able = able, source = itemSource(i), count = counts.getOrNull(i)) { src ->
                selectable(selected = i == selected, interactionSource = src, indication = null, enabled = able, role = Role.RadioButton, onClick = { if (able) onSelect(i) })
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
) {
    val able = dsEnabled(enabled)
    DsSegTrack(modifier, enabled) {
        options.forEachIndexed { i, text ->
            val on = checked.getOrElse(i) { false }
            DsSegItem(text, on = on, able = able, source = itemSource(i)) { src ->
                toggleable(value = on, interactionSource = src, indication = null, enabled = able, role = Role.Checkbox, onValueChange = { if (able) onToggle(i) })
            }
        }
    }
}

/** The segmented control's --bg0 track: a hairline of --line, radius 8, 2 of padding, the items 2 apart. */
@Composable
private fun DsSegTrack(modifier: Modifier, enabled: Boolean, content: @Composable RowScope.() -> Unit) {
    Row(
        modifier
            .alpha(dsFade(enabled))
            .background(DsColors.Bg0, DsDimens.ShapeCtl)
            .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)
            .padding(DsDimens.Hairline + DsDimens.SegPad),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.SegGap),
        content = content,
    )
}

/** One item: 24 high, radius 6, 12 in --t2; on, it sits on --bg3 in --t1. `touch` makes it selectable or toggleable. */
@Composable
private fun DsSegItem(text: String, on: Boolean, able: Boolean, source: MutableInteractionSource?, count: String? = null, touch: Modifier.(MutableInteractionSource) -> Modifier) {
    val src = dsSource(source)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val down = pressed && able
    Box(
        Modifier
            .dsFocusRing(focused && able, DsDimens.ShapePill)
            .heightIn(min = DsDimens.HPill)
            .background(dsColor(if (on) DsColors.Selected else if (down) DsColors.Pressed else Color.Transparent), DsDimens.ShapePill)
            .touch(src)
            .padding(horizontal = DsDimens.SegItemPadH),
        contentAlignment = Alignment.Center,
    ) {
        // Pressed, an item takes the fill and keeps its text's colour.
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.TabGap)) {
            Text(text, style = DsType.Pill.copy(color = dsColor(if (on) DsColors.T1 else DsColors.T2)), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
            if (count != null) DsCount(count)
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
