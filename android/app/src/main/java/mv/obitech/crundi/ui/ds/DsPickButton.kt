package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A button that opens a choice and shows what is chosen (the Git tab's branch and repository, a graph's branch
 * filter: the mockup's gt-branch): the default button's look (--bg2, a hairline, radius 8, 32 high; 36 on the
 * phone), an icon, the value at 13 / 500 (14 on the phone) and a chevron in --t3. [open] while its menu or sheet
 * shows. [ghost]: no fill or hairline (the repository's name before the branch).
 */
@Composable
fun DsPickButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: String? = null,
    open: Boolean = false,
    enabled: Boolean = true,
    ghost: Boolean = false,
    phone: Boolean = dsPhone(),
    height: Dp = if (phone) DsGitDimens.PickHPhone else DsDimens.HCtl,
    interactionSource: MutableInteractionSource? = null,
    /** The chevron at the field's right end (a field the width of its place), not after the text. */
    fill: Boolean = false,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val down = (pressed && able) || open
    Row(
        modifier
            .alpha(dsFade(enabled))
            .then(dsPressScale(pressed && able))
            .dsFocusRing(focused && able, DsDimens.ShapeCtl)
            .heightIn(min = height)
            .background(dsColor(if (down) DsColors.Pressed else if (ghost) androidx.compose.ui.graphics.Color.Transparent else DsColors.Bg2), DsDimens.ShapeCtl)
            .then(if (ghost) Modifier else Modifier.border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl))
            .clickable(interactionSource = src, indication = null, enabled = able, role = Role.DropdownList, onClick = dsGuard(able, onClick))
            .padding(start = DsDimens.Hairline + if (ghost) DsDimens.S2 else DsDimens.S3, end = DsDimens.Hairline + DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        if (icon != null) DsIcon(icon, size = DsDimens.BtnIcon, tint = DsColors.T3)
        Text(
            text, style = (if (phone) DsType.Body else DsType.Control).copy(color = DsColors.T1, fontWeight = FontWeight.Medium),
            maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = fill),
        )
        DsIcon("chevron-down", size = DsDimens.PillChevron, tint = DsColors.T3)
    }
}
