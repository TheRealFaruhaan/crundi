package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A toggle pill (a choice of many): 24 high, radius 6, --bg3, 12 text in --t2 with an optional 12 icon; on, a
 * --line-2 edge, a check 12 in the icon's place and --t1 text. Where touch is the pointer ([touch]) its hit area
 * is 44 high; the pill keeps its size.
 */
@Composable
fun DsTogglePill(text: String, on: Boolean, onToggle: () -> Unit, modifier: Modifier = Modifier, icon: String? = null, enabled: Boolean = true, touch: Boolean = false) {
    val src = remember { MutableInteractionSource() }
    Box(modifier.heightIn(min = if (touch) DsDimens.Touch else DsDimens.HPill).toggleable(on, src, null, enabled, Role.Checkbox) { onToggle() }, contentAlignment = Alignment.Center) {
        Row(
            Modifier.heightIn(min = DsDimens.HPill).background(DsColors.PillFill, DsWidgetDimens.ShapeBadge)
                .border(DsDimens.Hairline, if (on) DsColors.Line2 else Color.Transparent, DsWidgetDimens.ShapeBadge)
                .padding(horizontal = DsDimens.PillPadH),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            if (on) DsIcon("check", size = DsDimens.PillChevron, tint = DsColors.T1)
            else if (icon != null) DsIcon(icon, size = DsDimens.PillChevron, tint = DsColors.T2)
            Text(text, style = DsType.Pill.copy(color = if (on) DsColors.T1 else DsColors.T2), maxLines = 1)
        }
    }
}
