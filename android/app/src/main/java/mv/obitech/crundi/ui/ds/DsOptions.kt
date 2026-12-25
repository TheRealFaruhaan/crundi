package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * An option tile (the web's ds-opt, ds.css "Option tile"): one of a choice side by side, the run's permission
 * modes (3.5). Radius 8, a 1 px --line-2 edge on --bg2, at least 56 high, 8 by 12 of padding; the title 13 / 500
 * --t1 (cut with an ellipsis) over its description 12 / 1.4 --t2. The chosen one is --bg3 with an --accent edge;
 * pressed it is --bg3; disabled it fades to half. It is a radio button to a screen reader. Its choice is a
 * [DsOption] (value, title, description), the same as a [DsSelect]'s.
 */
@Composable
fun DsOptionTile(option: DsOption, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, brief: Boolean = false) {
    val src = dsSource(null)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    Column(
        modifier
            .alpha(if (able) 1f else DsPlanningDimens.OptDisabledAlpha)
            .heightIn(min = DsPlanningDimens.OptMinH)
            .background(dsColor(if (selected) DsColors.Selected else if (pressed && able) DsColors.Pressed else DsColors.Bg2), DsDimens.ShapeCtl)
            .border(DsDimens.Hairline, if (selected) DsColors.Accent else DsColors.Line2, DsDimens.ShapeCtl)
            .dsFocusRing(focused && able, DsDimens.ShapeCtl)
            .selectable(selected = selected, enabled = able, role = Role.RadioButton, interactionSource = src, indication = null, onClick = onClick)
            .padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S05, Alignment.CenterVertically),
    ) {
        Text(option.title, style = DsType.Label.copy(lineHeight = DsPlanningDimens.OptTitleLine), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (!option.description.isNullOrEmpty()) Text(option.description, style = DsType.Meta.copy(color = DsColors.T2, lineHeight = DsPlanningDimens.OptDescLine), maxLines = if (brief && !selected) DsPageDimens.SetBriefLines else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis)
    }
}

/** A row of option tiles, equal widths and heights, 8 apart (the web's ds-opts). */
@Composable
fun DsOptionTiles(options: List<DsOption>, selected: String, onSelect: (String) -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    Row(modifier.fillMaxWidth().height(IntrinsicSize.Min).selectableGroup(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        for (o in options) DsOptionTile(o, o.value == selected, { if (o.value != selected) onSelect(o.value) }, Modifier.weight(1f).fillMaxHeight(), enabled = enabled && o.enabled)
    }
}

