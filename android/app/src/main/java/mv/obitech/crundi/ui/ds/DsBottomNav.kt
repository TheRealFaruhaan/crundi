package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** One item of the phone's bottom bar: its key (the screen's), icon, label and an optional count (Inbox). */
@Immutable
data class DsNavItem(val key: String, val icon: String, val label: String, val count: Int = 0)

/**
 * The phone's bottom bar (the web's ds-nav): 60 high and the system's
 * navigation bar under it, on --bg1, a hairline on top, five equal items: icon
 * 20, label 11 / 500 on a line of 11, 4 between, in --t3; the current one in
 * --t1. A count (Inbox) is a DsCountBadge 6 from the item's top, its left edge 6
 * right of the item's middle. Pressed: --bg3 on the item.
 */
@Composable
fun DsBottomNav(
    items: List<DsNavItem>,
    current: String?,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    insets: Boolean = true,
) {
    Column(
        modifier
            .fillMaxWidth()
            .background(DsColors.Bg1)
            .drawBehind { drawLine(DsColors.Line, Offset(0f, DsDimens.Hairline.toPx() / 2), Offset(size.width, DsDimens.Hairline.toPx() / 2), DsDimens.Hairline.toPx()) }
            .then(if (insets) Modifier.windowInsetsPadding(WindowInsets.navigationBars) else Modifier),
    ) {
        Row(Modifier.fillMaxWidth().height(DsDimens.BottomNav).selectableGroup()) {
            for (it in items) DsNavButton(it, it.key == current, { onSelect(it.key) }, Modifier.weight(1f))
        }
    }
}

@Composable
private fun DsNavButton(item: DsNavItem, current: Boolean, onClick: () -> Unit, modifier: Modifier, interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val fg = dsColor(if (current) DsColors.T1 else DsColors.T3)
    val said = if (item.count > 0) "${item.label}, ${item.count}" else item.label
    BoxWithConstraints(
        modifier
            .fillMaxHeight()
            .dsFocusRing(focused, DsDimens.ShapeCtl, inside = true)
            .background(dsColor(if (pressed) DsColors.Pressed else Color.Transparent))
            .selectable(selected = current, interactionSource = src, indication = null, role = Role.Tab, onClick = onClick)
            .semantics { contentDescription = said },
    ) {
        val middle = maxWidth / 2
        Column(
            Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.spacedBy(DsDimens.NavGap, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            DsIcon(item.icon, size = DsDimens.NavIcon, tint = fg)
            Text(item.label, style = NavLabel.copy(color = fg), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
        }
        if (item.count > 0) DsCountBadge(item.count, Modifier.offset(x = middle + DsDimens.NavCountX, y = DsDimens.NavCountY))
    }
}

/** The label: 11 / 500 on a line of 11 (the web's 11px/1), so the icon and label sit in the middle. */
private val NavLabel = DsType.LabelSm.copy(fontSize = 11.sp, lineHeight = 11.sp)
