package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/** A notice's width: one line from here on, and at most that; under it a small card. */
private val NoticeLine = 720.dp
private val NoticeCard = 460.dp

/**
 * What is said over every tab (kid mode's card, "A backup is due") has a place of its own between the bars and the page,
 * 8 above and below it, in the middle (the web's .shl-notices). [content] is told whether there is room for one line.
 */
@Composable
fun DsNoticePlace(content: @Composable (line: Boolean) -> Unit) =
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), contentAlignment = Alignment.TopCenter) {
        val line = maxWidth >= NoticeLine
        Box(Modifier.widthIn(max = if (line) NoticeLine else NoticeCard), contentAlignment = Alignment.TopCenter) { content(line) }
    }

/** A notice's box: --bg2, --line-2, radius 12; its rows 8 apart. */
@Composable
fun DsNoticeBox(line: Boolean, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) = Column(
    modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
        .then(if (line) Modifier.padding(start = DsDimens.S3, top = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S2) else Modifier.padding(DsDimens.S3)),
    verticalArrangement = Arrangement.spacedBy(DsDimens.S2), content = content,
)
