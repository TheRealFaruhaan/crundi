package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** The two usage windows a meter can show: its label, short label, segments and window length. */
enum class DsMeterKind(val label: String, val short: String, val segments: Int, val windowMs: Long) {
    /** Five hours: 5 segments, one per hour. */
    FiveHours("5 hours", "5h", 5, Pacing.FIVE_HOURS_MS),
    /** Week: 7 segments, one per day; it shows its reset. */
    Week("Week", "Wk", 7, Pacing.WEEK_MS),
}

/** One meter's data: which window and its pace (Pacing.pace on the sample). */
@Immutable
data class DsMeterData(val kind: DsMeterKind, val pace: PaceModel)

/**
 * The usage pacing meter (the web's ds-meter; design system › Usage pacing):
 * label, a segmented track, the percent in mono --t1, the pace word, and the
 * reset (the week's, by default).
 *
 * Track: 7 segments (112 wide) or 5 (80), 6 high, radius 2, 2 apart, on
 * --bg3; the fill is usage in --t2, the stretch past the tick in the over
 * colour; a 2 x 12 --t1 tick inside its own segment at the share of the window
 * gone. No reset known: no tick, no word, no colour.
 *
 * `compact` is the phone's: a row 16 high, the label "5h" / "Wk" in mono 10
 * / 500 --t3 (16 wide), the track 72 for both (so the two line up), segments 5
 * high, tick 2 x 9, the percent in mono 10 at least 24 wide and right-aligned
 * (the over colour when ahead), no word or reset. `empty` is no sample at all:
 * the track is empty and there is no percent (unknown usage is not 0%).
 *
 * `short`, `word` and `reset` are the desktop top bar's folds by window width
 * (under 740 the short labels; under 900 no word and no reset).
 *
 * `label` replaces the window's own name ("Week, Opus" in the meters sheet). `wrap` lets the row break onto a
 * second line where it does not fit (the phone's sheet, the web's .shl-sheet .ds-meter { flex-wrap: wrap }).
 *
 * Nothing here reads the clock or animates: the meter is drawn again only when
 * its numbers change (a new sample). `remaining` is the reset text, worked out
 * by the caller with the sample's time (Pacing.remaining).
 *
 * Decoration for a screen reader: DsMeters says both meters in one label.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DsPacingMeter(
    data: DsMeterData,
    modifier: Modifier = Modifier,
    compact: Boolean = false,
    short: Boolean = false,
    word: Boolean = true,
    reset: Boolean = data.kind == DsMeterKind.Week,
    remaining: String = "",
    empty: Boolean = false,
    label: String? = null,
    wrap: Boolean = false,
) {
    val p = data.pace
    if (compact) {
        Row(
            modifier.heightIn(min = DsDimens.MeterRowCompact).clearAndSetSemantics { },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.MeterGapCompact),
        ) {
            Text(data.kind.short, style = CompactShort, maxLines = 1, softWrap = false, modifier = Modifier.width(DsDimens.MeterShortW))
            DsMeterTrack(data.kind.segments, p, DsDimens.MeterCompactW, compact = true)
            Text(
                if (empty) "" else p.percent,
                style = CompactPct.copy(color = if (p.ahead && !empty) p.overColor ?: DsColors.T1 else DsColors.T1),
                maxLines = 1, softWrap = false, textAlign = TextAlign.End,
                modifier = Modifier.widthIn(min = DsDimens.MeterPctCompactW),
            )
        }
        return
    }
    val parts: @Composable RowScope.() -> Unit = {
        val mid = Modifier.align(Alignment.CenterVertically)
        Text(label ?: if (short) data.kind.short else data.kind.label, style = DsType.Meta, maxLines = 1, softWrap = false, modifier = mid)
        DsMeterTrack(data.kind.segments, p, if (data.kind == DsMeterKind.Week) DsDimens.MeterWeekW else DsDimens.MeterFiveW, mid)
        // At least 4 figures wide, so the word after it does not move as the percent changes.
        Text(if (empty) "" else p.percent, style = Pct, maxLines = 1, softWrap = false, modifier = mid.widthIn(min = PctMinW))
        if (word && p.word != null) {
            Text(p.word, style = DsType.Meta.copy(color = if (p.ahead) p.overColor ?: DsColors.T3 else DsColors.T3), maxLines = 1, softWrap = false, modifier = mid)
        }
        if (reset && p.known && remaining.isNotEmpty()) {
            Text(remaining, style = DsType.Meta.merge(DsType.Figures), maxLines = 1, softWrap = false, modifier = mid)
        }
    }
    if (wrap) FlowRow(
        modifier.clearAndSetSemantics { },
        horizontalArrangement = Arrangement.spacedBy(DsDimens.MeterGap),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S1),
        content = { parts() },
    )
    else Row(
        modifier.clearAndSetSemantics { },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.MeterGap),
        content = parts,
    )
}

/**
 * The track alone: `n` segments in `width`, filled by Pacing.segment, with
 * the tick by Pacing.tickLeft. One Canvas, drawn again only when its numbers
 * change.
 */
@Composable
fun DsMeterTrack(n: Int, pace: PaceModel, width: Dp, modifier: Modifier = Modifier, compact: Boolean = false) {
    val tickH = if (compact) DsDimens.MeterTickHCompact else DsDimens.MeterTickH
    val segH = if (compact) DsDimens.MeterSegHCompact else DsDimens.MeterSegH
    val neutral = DsColors.T2
    val over = pace.overColor
    Canvas(modifier.size(width, tickH).clearAndSetSemantics { }) {
        val gap = DsDimens.MeterSegGap.toPx()
        val sh = segH.toPx()
        val top = (size.height - sh) / 2
        val sw = (size.width - (n - 1) * gap) / n
        val r = CornerRadius(DsDimens.MeterSegR.toPx())
        for (i in 0 until n) {
            val x = i * (sw + gap)
            drawRoundRect(DsColors.MeterTrack, Offset(x, top), Size(sw, sh), r)
            val f = Pacing.segment(i, n, pace)
            if (f.over > 0 || f.neutral > 0) {
                // The fills are clipped by the segment's rounded box, so a part-filled segment ends square (the web's overflow: hidden).
                clipPath(Path().apply { addRoundRect(RoundRect(x, top, x + sw, top + sh, r)) }) {
                    // The over-pace stretch follows the neutral fill: drawn from the segment's start under it, as the web's markup is.
                    if (f.over > 0 && over != null) drawRect(over, Offset(x, top), Size((sw * (f.neutral + f.over)).toFloat(), sh))
                    if (f.neutral > 0) drawRect(neutral, Offset(x, top), Size((sw * f.neutral).toFloat(), sh))
                }
            }
        }
        if (pace.known) {
            // Centred on its point (the web's margin-left: -1px), radius 1.
            val tw = DsDimens.MeterTickW.toPx()
            val left = Pacing.tickLeft(n, pace.gone, size.width, gap) - tw / 2
            drawRoundRect(DsColors.T1, Offset(left, 0f), Size(tw, size.height), CornerRadius(DsDimens.MeterTickR.toPx()))
        }
    }
}

/** What a stale sample says after the meters on every desktop width (12 --t3). */
const val STALE_WORDS = "last known"

/**
 * The two meters as one target (the web's ds-meters, a button): "5 hours"
 * then "Week" side by side on the desktop, 28 high, 16 apart, padding 0 8; on
 * the phone (`compact`) stacked, 5h above Wk, 2 apart, 44 high, padding 0 4,
 * the rows aligned to the right. Pressed, and while its sheet or history is
 * open (`open`), --bg3, as the web's :active and aria-expanded. Its label for a
 * screen reader says both meters ("Usage: 5 hours 3%, 13 under pace, week 70%,
 * 19 ahead of pace"), so the sentence is not lost without hover.
 *
 * `stale` (the last refresh failed): "last known" in --t3 after the meters on
 * the desktop; on the phone a 6 --t3 dot at the top right, in room of its own
 * (12 on the right instead of 4), and ", last known" in the label. The tablet's
 * stacked pair (`compact` with `staleWords`) keeps the words after the pair, as
 * every desktop width does (F221, F330); the dot is the phone's. With
 * neither meter (never had a sample) the desktop says "Usage unavailable" in
 * --t3 and the phone shows two empty tracks with no percent; `reason` goes into
 * the label ("Usage unavailable: the server sent no usage"). With one of the two
 * missing, that one is drawn empty in its place (its label and an empty track,
 * no percent) on both, and the label says "5 hours unknown".
 */
@Composable
fun DsMeters(
    five: DsMeterData?,
    week: DsMeterData?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    compact: Boolean = false,
    short: Boolean = false,
    word: Boolean = true,
    reset: Boolean = true,
    weekRemaining: String = "",
    fiveRemaining: String = "",
    stale: Boolean = false,
    staleWords: Boolean = !compact,
    open: Boolean = false,
    reason: String? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val fill = dsColor(if ((pressed && able) || open) DsColors.Pressed else Color.Transparent)
    val none = five == null && week == null
    val staleNow = stale && !none
    val staleDot = compact && staleNow && !staleWords
    val said = dsMetersLabel(five, week, staleNow, reason)
    Box(
        modifier
            .dsFocusRing(focused && able, DsDimens.ShapeCtl)
            .heightIn(min = if (compact) DsDimens.MetersHPhone else DsDimens.MetersH)
            .background(fill, DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick))
            .semantics { contentDescription = said; role = Role.Button }
            // The phone's stale dot, in the room the padding leaves on the right: 6 from the top, 2 from the right.
            .then(
                if (staleDot) Modifier.drawWithContent {
                    drawContent()
                    val r = DsDimens.MeterStaleDot.toPx() / 2
                    drawCircle(DsColors.T3, r, Offset(size.width - DsDimens.MeterStaleEnd.toPx() - r, DsDimens.MeterStaleTop.toPx() + r))
                } else Modifier,
            )
            .padding(
                start = if (compact) DsDimens.MetersPadHPhone else DsDimens.MetersPadH,
                end = if (compact) (if (staleDot) DsDimens.MetersPadEndStale else DsDimens.MetersPadHPhone) else DsDimens.MetersPadH,
            ),
        contentAlignment = Alignment.Center,
    ) {
        if (compact) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.MetersGap)) {
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(DsDimens.MetersStackGap)) {
                    DsPacingMeter(five ?: DsMeterData(DsMeterKind.FiveHours, PaceModel.Empty), compact = true, empty = five == null)
                    DsPacingMeter(week ?: DsMeterData(DsMeterKind.Week, PaceModel.Empty), compact = true, empty = week == null)
                }
                if (staleNow && staleWords) Text(STALE_WORDS, style = DsType.Meta, maxLines = 1, softWrap = false)
            }
        } else if (none) {
            Text("Usage unavailable", style = DsType.Meta, maxLines = 1, softWrap = false, overflow = TextOverflow.Clip)
        } else {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.MetersGap)) {
                // A missing one is drawn empty in its place: its label and an empty track, no percent.
                DsPacingMeter(five ?: DsMeterData(DsMeterKind.FiveHours, PaceModel.Empty), short = short, word = word, reset = false, remaining = fiveRemaining, empty = five == null)
                DsPacingMeter(week ?: DsMeterData(DsMeterKind.Week, PaceModel.Empty), short = short, word = word, reset = reset, remaining = weekRemaining, empty = week == null)
                if (staleNow) Text(STALE_WORDS, style = DsType.Meta, maxLines = 1, softWrap = false)
            }
        }
    }
}

/**
 * The pair's label, as the web's: "Usage: 5 hours 3%, 13 under pace, week 70%, 19 ahead of pace", with ", on pace"
 * or nothing (no reset known) for each, and ", last known" when stale. With no sample, "Usage unavailable", and
 * ": <reason>" when there is one. A single missing meter is "5 hours unknown" (never "0%": unknown usage is not 0%).
 */
fun dsMetersLabel(five: DsMeterData?, week: DsMeterData?, stale: Boolean = false, reason: String? = null): String {
    if (five == null && week == null) return if (reason.isNullOrBlank()) "Usage unavailable" else "Usage unavailable: $reason"
    fun spoken(kind: DsMeterKind, m: DsMeterData?): String {
        val name = if (kind == DsMeterKind.Week) "week" else "5 hours"
        if (m == null) return "$name unknown"
        val p = m.pace
        val pace = if (!p.known) "" else when {
            p.ahead -> ", ${p.word} of pace"
            p.word == "on pace" -> ", on pace"
            else -> ", ${p.word} pace"
        }
        return "$name ${p.percent}$pace"
    }
    return "Usage: " + spoken(DsMeterKind.FiveHours, five) + ", " + spoken(DsMeterKind.Week, week) + if (stale) ", last known" else ""
}

/** The compact meter's short label (mono 10 / 500, --t3) and percent (mono 10, --t1). */
private val CompactShort = DsType.MonoSmall.copy(fontSize = 10.sp, lineHeight = 10.sp, fontWeight = FontWeight.Medium, color = DsColors.T3)
private val CompactPct = DsType.MonoSmall.copy(fontSize = 10.sp, lineHeight = 10.sp, fontWeight = FontWeight.Normal, color = DsColors.T1)
/** The desktop percent: mono 12, --t1, at least 4 figures wide. */
private val Pct = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T1)
private val PctMinW = 28.8.dp  // 4ch of Geist Mono 12 (0.6 em a figure)
