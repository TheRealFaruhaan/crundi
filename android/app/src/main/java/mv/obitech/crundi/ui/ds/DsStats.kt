package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.LayoutDirection
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** One stat tile's facts: its label, its figure, and what the figure is out of ("of 200"), if anything. */
data class DsStat(val key: String, val value: String, val of: String? = null)

/**
 * A stat tile (the web's ds-stat; build spec 7a 1.2): the label at 12 in --t3 over a mono 13 / 500 figure (18 /
 * 500 with `large`), an "of 200" after it at 12 in --t3. 8 by 12 of padding inside a --line hairline, radius 8,
 * no fill; `bare` is the same with no box (the phone's Detail figures). `stack` (the web's ds-stat--stack, a narrow
 * tile: the phone's three) puts the "of 8:00:00" on a line of its own instead of cutting it.
 */
@Composable
fun DsStatTile(stat: DsStat, modifier: Modifier = Modifier, large: Boolean = false, bare: Boolean = false, stack: Boolean = false) {
    val fig = DsType.Label.merge(DsType.Figures).copy(fontFamily = DsType.Mono, fontWeight = FontWeight.Medium, fontSize = if (large) DsPlanningDimens.StatValueLg else DsPlanningDimens.StatValue, lineHeight = if (large) DsPlanningDimens.StatValueLgLine else DsType.Label.lineHeight)
    Column(
        modifier
            .then(if (bare) Modifier else Modifier.border(DsDimens.Hairline, DsColors.Line, DsPlanningDimens.StatShape).padding(DsDimens.Hairline))
            .padding(horizontal = if (bare) androidx.compose.ui.unit.Dp(0f) else DsPlanningDimens.StatPadH, vertical = if (bare) androidx.compose.ui.unit.Dp(0f) else DsPlanningDimens.StatPadV)
            .semantics(mergeDescendants = true) { },
    ) {
        Text(stat.key, style = DsType.Meta.copy(fontSize = DsPlanningDimens.StatKey), maxLines = 1, overflow = TextOverflow.Ellipsis)
        val ofStyle = DsType.Meta.copy(fontSize = DsPlanningDimens.StatOf, fontWeight = FontWeight.Normal)
        if (stack) {
            Text(stat.value, style = fig, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
            if (!stat.of.isNullOrEmpty()) Text(stat.of, style = ofStyle.copy(lineHeight = DsType.Label.lineHeight), maxLines = 1, overflow = TextOverflow.Ellipsis)
            return@Column
        }
        Text(
            buildAnnotatedString {
                append(stat.value)
                if (!stat.of.isNullOrEmpty()) withStyle(ofStyle.toSpanStyle()) { append(" ${stat.of}") }
            },
            style = fig,
            maxLines = 1,
            softWrap = false,
            // Cut with an ellipsis where it has no room, as the web's ds-stat__v.
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Stat tiles in a grid of three a line, 8 apart both ways (the web's ds-stats). */
@Composable
fun DsStatTiles(stats: List<DsStat>, modifier: Modifier = Modifier, large: Boolean = false, bare: Boolean = false, columns: Int = DsPlanningDimens.StatsColumns, stack: Boolean = false) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsPlanningDimens.StatsGap)) {
        for (line in stats.chunked(columns)) {
            // One height a line, as the web's grid: a tile with no "of 200" is as tall as its neighbours.
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.StatsGap)) {
                for (s in line) DsStatTile(s, Modifier.weight(1f).fillMaxHeight(), large = large, bare = bare, stack = stack)
                repeat(columns - line.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

/**
 * A meter line (the web's ds-mline; build spec 7a 1.2): 6 high, radius 3, a --bg3 track and a --t2 fill for
 * `value` (0 to 1), with a 2 wide --t1 `mark` (0 to 1) standing 3 above and below it (a pause line). With
 * `segments` it is n pieces 2 apart (a loop's rounds): the first `done` in --t3, the `current` one in --t2, the
 * rest --bg3. `tone` colours the fill only when the value is itself a status. `label` is what a screen reader
 * says ("Handoffs 34 of 200"). `share` (0 to 1, at most `value`) is a part of the fill drawn over it from the start in
 * --t1 (a worker's disk: what Crundi keeps of what is used). It is drawn once for its value: nothing moves.
 */
@Composable
fun DsMeterLine(
    modifier: Modifier = Modifier,
    value: Float = 0f,
    mark: Float? = null,
    segments: Int? = null,
    done: Int = 0,
    current: Int? = null,
    tone: Color? = null,
    label: String? = null,
    share: Float? = null,
) {
    val said = if (label != null) Modifier.clearAndSetSemantics { contentDescription = label } else Modifier.clearAndSetSemantics { }
    Canvas(modifier.fillMaxWidth().height(DsPlanningDimens.MlineH + DsPlanningDimens.MlineMarkOut * 2).then(said)) {
        val h = DsPlanningDimens.MlineH.toPx()
        val top = DsPlanningDimens.MlineMarkOut.toPx()
        val rtl = layoutDirection == LayoutDirection.Rtl
        fun x(at: Float, w: Float) = if (rtl) size.width - at - w else at
        if (segments != null && segments > 0) {
            val gap = DsPlanningDimens.MlineSegGap.toPx()
            val w = (size.width - gap * (segments - 1)) / segments
            val r = CornerRadius(DsPlanningDimens.MlineSegShape.topStart.toPx(Size(w, h), this))
            for (i in 0 until segments) {
                val c = when {
                    current != null && i == current -> DsColors.T2
                    i < done -> DsColors.T3
                    else -> DsColors.MeterTrack
                }
                drawRoundRect(c, Offset(x(i * (w + gap), w), top), Size(w, h), r)
            }
        } else {
            val r = CornerRadius(h / 2)
            drawRoundRect(DsColors.MeterTrack, Offset(0f, top), Size(size.width, h), r)
            val fw = size.width * value.coerceIn(0f, 1f)
            if (fw > 0f) drawRoundRect(tone ?: DsColors.T2, Offset(x(0f, fw), top), Size(fw, h), r)
            val sw = size.width * (share ?: 0f).coerceIn(0f, value.coerceIn(0f, 1f))
            if (sw > 0f) drawRoundRect(DsColors.T1, Offset(x(0f, sw), top), Size(sw, h), r)
        }
        if (mark != null) {
            val mw = DsPlanningDimens.MlineMarkW.toPx()
            val at = (size.width * mark.coerceIn(0f, 1f) - mw / 2).coerceIn(0f, size.width - mw)
            drawRoundRect(DsColors.T1, Offset(x(at, mw), 0f), Size(mw, size.height), CornerRadius(mw / 2))
        }
    }
}
