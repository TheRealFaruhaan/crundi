package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import kotlinx.coroutines.flow.first
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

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
                DsChip(c.title, selected = i == selected, onClick = { onSelect(i) }, dot = c.dot, icon = c.icon, trailing = c.trailing)
            }
        }
        Box(Modifier.padding(end = DsDimens.S1)) { end() }
    }
}
