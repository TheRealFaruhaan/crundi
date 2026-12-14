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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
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
fun DsPill(text: String, modifier: Modifier = Modifier, mono: Boolean = false) {
    Box(
        modifier
            .heightIn(min = DsDimens.HPill)
            .background(DsColors.PillFill, DsDimens.ShapePill)
            .padding(horizontal = DsDimens.PillPadH),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, style = if (mono) DsType.Pill.merge(DsType.Figures) else DsType.Pill, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * A pill that opens a choice (the model, the permission mode): the current
 * value at 500 with a chevron, on --bg2 with a hairline. `icon` is an
 * ICON_PATHS name before the label. `open` is while its menu or sheet shows.
 */
@Composable
fun DsSelectPill(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: String? = null,
    open: Boolean = false,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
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
            // The hairline lies outside the padding, as on the web.
            .padding(horizontal = DsDimens.Hairline + DsDimens.PillPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap),
    ) {
        if (icon != null) DsIcon(icon, size = DsDimens.IconRow, tint = DsColors.T2)
        Text(text, style = DsType.Pill.copy(color = DsColors.T1, fontWeight = FontWeight.Medium), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
        DsIcon("chevron-down", size = DsDimens.PillChevron, tint = DsColors.T3)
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
) {
    val able = dsEnabled(enabled)
    Row(
        modifier
            .alpha(dsFade(enabled))
            .background(DsColors.Bg0, DsDimens.ShapeCtl)
            .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)
            .padding(DsDimens.Hairline + DsDimens.SegPad)
            .selectableGroup(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.SegGap),
    ) {
        options.forEachIndexed { i, text ->
            val src = dsSource(itemSource(i))
            val pressed by src.collectIsPressedAsState()
            val focused by src.collectIsFocusedAsState()
            val on = i == selected
            val down = pressed && able
            Box(
                Modifier
                    .dsFocusRing(focused && able, DsDimens.ShapePill)
                    .heightIn(min = DsDimens.HPill)
                    .background(dsColor(if (on) DsColors.Selected else if (down) DsColors.Pressed else Color.Transparent), DsDimens.ShapePill)
                    .selectable(selected = on, interactionSource = src, indication = null, enabled = able, role = Role.RadioButton, onClick = { if (able) onSelect(i) })
                    .padding(horizontal = DsDimens.SegItemPadH),
                contentAlignment = Alignment.Center,
            ) {
                // Pressed, an item takes the fill and keeps its text's colour.
                Text(text, style = DsType.Pill.copy(color = dsColor(if (on) DsColors.T1 else DsColors.T2)), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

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
    }
}
