package mv.obitech.crundi.ui.ds

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion

/**
 * A switch, for phone sheets and settings: 36 by 22 with a 16 knob that
 * slides across in 120 ms (the slide is feedback, so it stays under reduced
 * motion). Off: a --bg3 track with a hairline edge and a --t3 knob, so it
 * shows on the --bg2 of a sheet. On: a --t1 track and a --bg0 knob.
 *
 * `label` is what it switches, for a screen reader. With `onChange` null it
 * only draws the state and says nothing: that is for a row that is itself
 * the control and tells its own state (DsSheetRow with `checked` draws one),
 * so there is one control, not two.
 */
@Composable
fun DsSwitch(
    checked: Boolean,
    onChange: ((Boolean) -> Unit)?,
    label: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
) {
    val src = dsSource(interactionSource)
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val travel = DsDimens.SwitchW - DsDimens.SwitchKnob - DsDimens.SwitchInset * 2
    val x by animateDpAsState(
        targetValue = if (checked) DsDimens.SwitchInset + travel else DsDimens.SwitchInset,
        animationSpec = if (LocalInspectionMode.current) snap() else tween(DsMotion.Fast, easing = DsMotion.Ease),
        label = "ds-switch",
    )
    Box(
        modifier
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && able && onChange != null, DsDimens.ShapeSwitch)
            .size(DsDimens.SwitchW, DsDimens.SwitchH)
            .background(dsColor(if (checked) DsColors.SwitchOn else DsColors.SwitchOff), DsDimens.ShapeSwitch)
            .border(DsDimens.Hairline, dsColor(if (checked) Color.Transparent else DsColors.SwitchOffEdge), DsDimens.ShapeSwitch)
            .then(
                if (onChange != null) {
                    Modifier
                        .toggleable(value = checked, interactionSource = src, indication = null, enabled = able, role = Role.Switch, onValueChange = { if (able) onChange(it) })
                        .semantics { contentDescription = label }
                } else Modifier.clearAndSetSemantics { },
            ),
        contentAlignment = Alignment.CenterStart,
    ) {
        Box(Modifier.offset(x = x).size(DsDimens.SwitchKnob).background(dsColor(if (checked) DsColors.SwitchOnKnob else DsColors.SwitchOffKnob), CircleShape))
    }
}
