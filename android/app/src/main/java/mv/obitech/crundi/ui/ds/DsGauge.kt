package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.max
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsType

/*
 * The token gauge (build spec 4, section 1.1; the web's CrundiDS.gauge and
 * ds-gauge): how long a conversation is against its own model's window. 40
 * equal cells across the window, filled in --t3 to the conversation's tokens,
 * --warn past 100k; a --t2 tick at 100k and a --t1 tick where auto-compact
 * happens. With no window known (an unknown model) one cell per 10k, wrapping,
 * with no limit. Drawn when its numbers change; nothing in it moves.
 */

/** The gauge's numbers, worked out apart from drawing it (and held equal to the web's by scripts/fixtures/token-gauge.json). */
data class DsGaugeCells(
    /** How many cells are drawn: 40 against a window, else one per 10k (at least 1). */
    val cells: Int,
    /** How many of them are filled. */
    val on: Int,
    /** How many filled cells lie past 100k (drawn in --warn). */
    val warn: Int,
    /** The 100k tick's place, a share of the cells' width (0 to 1); null when it is past the window. */
    val tick100: Double?,
    /** The auto-compact tick's place, a share of the cells' width; null when unknown or past the window. */
    val tickAc: Double?,
    /** The bold count: "123.9k". */
    val head: String,
    /** "of 1M, Opus 5.5", "of 1M", the model's name alone with no window, or "" with neither. */
    val of: String,
    /** What a screen reader hears, and the web's title: "123.9k tokens of 1M, Opus 5.5. Long from 100k. Auto-compact at 367k". */
    val sentence: String,
    /** No window: cells of 10k each, wrapping to a second and third row, no limit. */
    val free: Boolean = false,
)

/** Cells across a known window. */
const val GAUGE_CELLS = 40
/** Each cell of a gauge with no window. */
const val GAUGE_FREE_CELL = 10_000L
/** Where Crundi calls a conversation long (src/claude-ui.js HEAVY_TOKENS). */
const val GAUGE_LONG = 100_000L
/** The 100k tick of a gauge with no window: after the tenth cell of the first row. */
private const val FREE_TICK = 10.0 / GAUGE_CELLS

object DsGauge {
    /** A count of tokens as the gauge's head writes it: "850", "123.9k", "1.2M" (Writing: one decimal and k). */
    fun count(n: Long): String {
        val v = n.coerceAtLeast(0)
        return when {
            v < 1_000 -> v.toString()
            // 999 950 and up round to 1000.0k: that is 1.0M.
            v < 999_950 -> String.format(Locale.ROOT, "%.1fk", v / 1_000.0)
            else -> String.format(Locale.ROOT, "%.1fM", v / 1_000_000.0)
        }
    }

    /** A window or a point in it, as the context meter writes it: "1M", "200k", "367k". */
    fun size(n: Long): String = DsContext.size(n)

    /**
     * The gauge of a conversation of [tokens] against [window] (0: unknown model), the auto-compact point
     * [compactAt] (0: unknown), and the model's [modelName] ("Opus 5.5"; "" when unknown).
     */
    /** A share of the cells' width to four decimals, as the web's. */
    private fun share(x: Double): Double = Math.round(x * 10000) / 10000.0

    fun cells(tokens: Long, window: Long, compactAt: Long, modelName: String = ""): DsGaugeCells {
        val t = tokens.coerceAtLeast(0)
        val head = count(t)
        if (window <= 0) {
            // No window: one cell per 10k, at least one; none lit at 0 tokens. The model's name stays (the head's "of").
            val n = max(1, ceil(t / GAUGE_FREE_CELL.toDouble()).toInt())
            val on = if (t > 0) n else 0
            val warn = (on - (GAUGE_LONG / GAUGE_FREE_CELL).toInt()).coerceAtLeast(0)
            val named = if (modelName.isNotEmpty()) ", $modelName" else ""
            return DsGaugeCells(n, on, warn, FREE_TICK, null, head, modelName, "$head tokens$named. Long from ${size(GAUGE_LONG)}", free = true)
        }
        var on = 0
        var warn = 0
        for (i in 0 until GAUGE_CELLS) {
            // Cell i spans [i·W/40, (i+1)·W/40): filled when the tokens reach past its start, warn when its end is past 100k.
            if (t * GAUGE_CELLS > i.toLong() * window) {
                on++
                if ((i + 1).toLong() * window > GAUGE_LONG * GAUGE_CELLS) warn++
            }
        }
        val tick100 = if (GAUGE_LONG <= window) share(GAUGE_LONG.toDouble() / window) else null
        val tickAc = if (compactAt in 1..window) share(compactAt.toDouble() / window) else null
        val of = "of " + size(window) + if (modelName.isNotEmpty()) ", $modelName" else ""
        val sentence = buildString {
            append(head).append(" tokens ").append(of)
            if (tick100 != null) append(". Long from ").append(size(GAUGE_LONG))
            if (tickAc != null) append(". Auto-compact at ").append(size(compactAt))
        }
        return DsGaugeCells(GAUGE_CELLS, on, warn, tick100, tickAc, head, of, sentence)
    }
}

/** The gauge's sizes (ds-gauge in ds.css). */
private object GaugeDimens {
    val CellH = 10.dp
    val CellGap = 2.dp
    val CellR = 1.5.dp
    val TickW = 2.dp
    /** 2 above and below the cells. */
    val TickH = 14.dp
    val TickOut = 2.dp
    /** Between the head and the cells. */
    val HeadGap = 6.dp
    val Count = DsType.Label.merge(DsType.Figures).copy(fontWeight = FontWeight.SemiBold, color = DsColors.T1)
    val Unit = DsType.Meta.copy(color = DsColors.T3)
}

/**
 * The token gauge (ds-gauge): the head ("123.9k tokens", right "of 1M, Opus 5.5") over the cells, unless
 * [compact] (the chooser's long step at its width, the web's mode 'row', where the caller shows the figure).
 * A screen reader hears the gauge's sentence. Still: it is drawn again only when its numbers change.
 */
@Composable
fun DsTokenGauge(tokens: Long, window: Long, compactAt: Long, modelName: String = "", modifier: Modifier = Modifier, compact: Boolean = false) {
    val g = remember(tokens, window, compactAt, modelName) { DsGauge.cells(tokens, window, compactAt, modelName) }
    Column(
        modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = g.sentence },
        verticalArrangement = Arrangement.spacedBy(GaugeDimens.HeadGap),
    ) {
        if (!compact) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            Text(g.head, style = GaugeDimens.Count, maxLines = 1, softWrap = false)
            Text(" tokens", style = GaugeDimens.Unit, maxLines = 1, softWrap = false, modifier = Modifier.weight(1f))
            if (g.of.isNotEmpty()) Text(g.of, style = GaugeDimens.Unit, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        GaugeCells(g)
    }
}

/** The cells and their ticks, measured by the width they are given. */
@Composable
private fun GaugeCells(g: DsGaugeCells) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val rows = if (g.free) (g.cells + GAUGE_CELLS - 1) / GAUGE_CELLS else 1
        val h = GaugeDimens.CellH * rows + GaugeDimens.CellGap * (rows - 1) + GaugeDimens.TickOut * 2
        Canvas(Modifier.fillMaxWidth().height(h)) {
            val gap = GaugeDimens.CellGap.toPx()
            val cellH = GaugeDimens.CellH.toPx()
            val out = GaugeDimens.TickOut.toPx()
            val r = CornerRadius(GaugeDimens.CellR.toPx())
            // A 40-cell grid: every cell the same width, the gaps between them.
            val cellW = (size.width - gap * (GAUGE_CELLS - 1)) / GAUGE_CELLS
            val total = if (g.free) g.cells else GAUGE_CELLS
            for (i in 0 until total) {
                val row = i / GAUGE_CELLS
                val col = i % GAUGE_CELLS
                val x = col * (cellW + gap)
                val y = out + row * (cellH + gap)
                val colour = when {
                    i >= g.on -> DsColors.CtxTrack
                    i >= g.on - g.warn -> DsColors.Warn
                    else -> DsColors.T3
                }
                drawRoundRect(colour, Offset(x, y), Size(cellW, cellH), r)
            }
            val tw = GaugeDimens.TickW.toPx()
            val th = GaugeDimens.TickH.toPx()
            fun tick(share: Double, colour: androidx.compose.ui.graphics.Color) {
                val x = (size.width * share.toFloat() - tw / 2).coerceIn(0f, size.width - tw)
                drawRect(colour, Offset(x, 0f), Size(tw, th))
            }
            g.tick100?.let { tick(it, DsColors.T2) }
            g.tickAc?.let { tick(it, DsColors.T1) }
        }
    }
}
