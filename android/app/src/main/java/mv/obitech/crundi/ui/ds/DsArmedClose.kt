package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A button pressed once that asks before it acts (the web's .ds-ph__close.is-armed, .ds-chip__x.is-armed and the
 * composer's armed Stop): the icon button widened to its word, [height] high (28, or 24 in a chip's row), padding
 * 0 8, radius 8, "Sure?" in 12 / 500 --bad on --bad-dim, no border. A second press acts; the caller disarms after
 * 3 s. [label] is what a screen reader hears ("Close, sure?"). The panel header's Close, the strip chip's Close and
 * the composer's Stop all draw this one.
 */
@Composable
fun DsArmedClose(onClick: () -> Unit, label: String, modifier: Modifier = Modifier, height: Dp = DsDimens.HSm) {
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    Box(
        modifier
            .dsFocusRing(focused, DsDimens.ShapeCtl)
            .heightIn(min = height)
            .background(DsColors.BadDim, DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label }
            .padding(horizontal = DsDimens.S2),
        contentAlignment = Alignment.Center,
    ) {
        Text("Sure?", style = DsType.LabelSm.copy(color = DsColors.Bad), maxLines = 1, softWrap = false)
    }
}
