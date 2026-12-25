package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A keycap: a key's name ("Ctrl K", "Enter") in Geist Mono 11, in a hairline
 * box with a 2 wide bottom edge, 20 high (1 + 3 + 11 + 3 + 2). With `onClick` it is a small button (the
 * composer's "Enter sends", touched to switch the send key) that presses,
 * focuses and can be disabled; without, it is just the key's name.
 */
@Composable
fun DsKeycap(
    text: String,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val live = onClick != null && able
    val fill = dsColor(if (pressed && live) DsColors.Pressed else Color.Transparent)
    Box(
        modifier
            .alpha(dsFade(onClick == null || enabled))
            .dsFocusRing(focused && live, DsDimens.ShapeKbd)
            .drawBehind {
                val r = CornerRadius(DsDimens.RKbd.toPx())
                val line = DsDimens.Hairline.toPx()
                val outer = RoundRect(Rect(0f, 0f, size.width, size.height), r)
                // The inside of the border: 1 in on three sides, 2 at the bottom.
                val inner = RoundRect(
                    Rect(line, line, size.width - line, size.height - DsDimens.KbdBottomEdge.toPx()),
                    CornerRadius((r.x - line).coerceAtLeast(0f)),
                )
                drawPath(Path().apply { addRoundRect(outer) }, fill)
                val edge = Path().apply { op(Path().apply { addRoundRect(outer) }, Path().apply { addRoundRect(inner) }, PathOperation.Difference) }
                drawPath(edge, DsColors.Line2)
            }
            .then(if (onClick != null) Modifier.clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick)) else Modifier)
            // The border lies outside the padding, as on the web: 1 on three sides, 2 at the bottom.
            .padding(start = DsDimens.Hairline + DsDimens.KbdPadH, end = DsDimens.Hairline + DsDimens.KbdPadH, top = DsDimens.Hairline + DsDimens.KbdPadV, bottom = DsDimens.KbdBottomEdge + DsDimens.KbdPadV),
        contentAlignment = Alignment.Center,
    ) {
        // The key's name in a box as high as its line height, 11, as CSS sets it: the letters stand in its middle
        // and reach past it (the platform's own line is the font's height, 14.9).
        val line = with(LocalDensity.current) { DsType.MonoSmall.lineHeight.toDp() }
        Text(text, style = DsType.MonoSmall, maxLines = 1, softWrap = false, modifier = Modifier.height(line).wrapContentHeight(Alignment.CenterVertically, unbounded = true))
    }
}
