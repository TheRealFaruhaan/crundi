package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.flow.first
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** One chip of the open-panels strip: a panel's title, and its dot for a chat or a terminal. */
@Immutable
data class DsChipData(val key: String, val title: String, val dot: DsPanelState? = null)

/**
 * The phone's open-panels strip (the web's ds-strip): 44 high, padding 0 12,
 * chips 6 apart scrolling sideways with no scrollbar, a hairline under it. A
 * chip per open panel, the shown one selected; `end` sits at its right end,
 * outside the scroll (the Workbench "…").
 *
 * When `selected` changes, its chip is scrolled into view, once (at once,
 * never animated: nothing moves on its own). A chip already in view stays where
 * it is.
 */
@Composable
fun DsStrip(
    chips: List<DsChipData>,
    selected: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    end: @Composable () -> Unit = {},
) {
    val list = rememberLazyListState()
    LaunchedEffect(selected, chips.size) {
        if (selected !in chips.indices) return@LaunchedEffect
        // The first time, the chips have not been laid out yet: wait for that once (no frame is asked for), then look.
        val info = snapshotFlow { list.layoutInfo }.first { it.visibleItemsInfo.isNotEmpty() }
        val seen = info.visibleItemsInfo.firstOrNull { it.index == selected }
        val whole = seen != null && seen.offset >= info.viewportStartOffset && seen.offset + seen.size <= info.viewportEndOffset
        if (!whole) list.scrollToItem(selected)
    }
    Row(
        modifier
            .fillMaxWidth()
            .height(DsDimens.Strip)
            .background(DsColors.Bg0)
            .drawBehind {
                val y = size.height - DsDimens.Hairline.toPx() / 2
                drawLine(DsColors.Line, Offset(0f, y), Offset(size.width, y), DsDimens.Hairline.toPx())
            },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        LazyRow(
            Modifier.weight(1f),
            state = list,
            contentPadding = PaddingValues(horizontal = DsDimens.StripPadH),
            horizontalArrangement = Arrangement.spacedBy(DsDimens.StripGap),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            itemsIndexed(chips, key = { _, c -> c.key }) { i, c ->
                DsChip(c.title, selected = i == selected, onClick = { onSelect(i) }, dot = c.dot)
            }
        }
        Box(Modifier.padding(end = DsDimens.S1)) { end() }
    }
}

/**
 * A chip (the web's ds-chip): 32 high, padding 0 12, radius 8, the title in
 * 13 --t2 up to 180 wide with an ellipsis, an optional dot first. Selected:
 * --bg3 and --t1. Pressed: --bg3.
 */
@Composable
fun DsChip(
    title: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    dot: DsPanelState? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val fill = dsColor(if (selected || (pressed && able)) DsColors.Selected else Color.Transparent)
    Row(
        modifier
            .dsFocusRing(focused && able, DsDimens.ShapeChip)
            .heightIn(min = DsDimens.ChipH)
            .widthIn(max = DsDimens.ChipMaxW)
            .background(fill, DsDimens.ShapeChip)
            .selectable(selected = selected, interactionSource = src, indication = null, enabled = able, role = Role.Tab, onClick = dsGuard(able, onClick))
            .padding(horizontal = DsDimens.ChipPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.ChipDotGap),
    ) {
        if (dot != null) DsStatusDot(dot.dot, live = dot.live, label = dot.word)
        Text(title, style = DsType.Control.copy(color = if (selected) DsColors.T1 else DsColors.T2), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
    }
}
