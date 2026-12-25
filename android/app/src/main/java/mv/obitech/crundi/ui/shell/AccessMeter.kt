package mv.obitech.crundi.ui.shell

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleStartEffect
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt
import mv.obitech.crundi.ui.ds.DsMeterData
import mv.obitech.crundi.ui.ds.DsMeterKind
import mv.obitech.crundi.ui.ds.DsMeterTrack
import mv.obitech.crundi.ui.ds.DsPacingMeter
import mv.obitech.crundi.ui.ds.PaceModel
import mv.obitech.crundi.ui.ds.Pacing
import mv.obitech.crundi.ui.operations.CollabFmt
import mv.obitech.crundi.ui.operations.PollWhileShown
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A collaborator's own access: when the soonest-ending of their invitations ends and began (epoch ms, 0 = unknown),
 * and the tokens spent of their limit (0 = none).
 */
data class AccessGlance(val endsAt: Long = 0, val startedAt: Long = 0, val used: Long = 0, val limit: Long = 0)

/** What the meter shows: the tick is how much of the time has gone, the fill how much of the tokens. [left]: "3d 10h left". */
@Immutable
data class AccessMeterState(val pace: PaceModel, val left: String, val hasLimit: Boolean, val said: String) {
    /** "19 ahead", "13 under": none without a limit, there is nothing to be ahead of. */
    val paceWord: String? get() = pace.word.takeIf { hasLimit }
}

/** [a] as the top bar says it at [now], word for word with the web's renderCollabBar. */
fun accessMeter(a: AccessGlance, now: Long, zone: ZoneId = ZoneId.systemDefault()): AccessMeterState {
    val hasLimit = a.limit > 0
    val spent = if (hasLimit) minOf(100, (a.used * 100.0 / a.limit).roundToInt()) else 0
    val window = if (a.startedAt > 0 && a.endsAt > a.startedAt) a.endsAt - a.startedAt else 0
    val pace = Pacing.pace(spent.toDouble(), a.endsAt, window, now)
    val time = if (a.endsAt <= 0) "Access" else {
        val end = Instant.ofEpochMilli(a.endsAt).atZone(zone)
        val day = if (end.year == Instant.ofEpochMilli(now).atZone(zone).year) "d MMM, HH:mm" else "d MMM yyyy, HH:mm"
        "Access: " + (if (pace.known) "${pace.gone.roundToInt()}% of your time used, " else "") + "ends " + DateTimeFormatter.ofPattern(day, Locale.ENGLISH).format(end)
    }
    val tokens = if (hasLimit) "Tokens: ${CollabFmt.tokens(a.used)} of ${CollabFmt.tokens(a.limit)} ($spent%)" else "No token limit"
    return AccessMeterState(pace, if (pace.known) Pacing.remaining(a.endsAt, now) + " left" else "", hasLimit, "$time. $tokens")
}

/**
 * [access] as it is now: worked out when it changes, when the app comes to the front, and once a minute while it is
 * shown. Only other words are written, so a minute that changes none of them draws nothing.
 */
@Composable
internal fun rememberAccessMeter(access: AccessGlance?): AccessMeterState? {
    if (access == null) return null
    var shown by remember(access) { mutableStateOf(accessMeter(access, System.currentTimeMillis())) }
    fun again() {
        val now = accessMeter(access, System.currentTimeMillis())
        if (now.said != shown.said || now.left != shown.left) shown = now
    }
    LifecycleStartEffect(access) { again(); onStopOrDispose { } }
    PollWhileShown(MINUTE_MS, access) { again() }
    return shown
}

/**
 * The collaborator's one meter, "Access", in the place of the account's two (the web's #shl-access). To read, not to
 * press. [compact]: the phone's row, its whole word and no pace or time; else [word] off folds those away.
 */
@Composable
internal fun AccessMeter(m: AccessMeterState, compact: Boolean, word: Boolean, modifier: Modifier = Modifier) = Box(
    modifier.heightIn(min = if (compact) DsDimens.MetersHPhone else DsDimens.MetersH)
        .clearAndSetSemantics { contentDescription = m.said; role = Role.Image }
        .padding(horizontal = if (compact) DsDimens.MetersPadHPhone else DsDimens.MetersPadH),
    contentAlignment = Alignment.Center,
) {
    if (!compact) DsPacingMeter(DsMeterData(DsMeterKind.Week, m.pace), word = word && m.paceWord != null, reset = word, remaining = m.left, empty = !m.hasLimit, label = "Access")
    // DsPacingMeter's compact row has room for "5h" and "Wk" only.
    else Row(Modifier.heightIn(min = DsDimens.MeterRowCompact), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.MeterGapCompact)) {
        val mono = DsType.MonoSmall.copy(fontSize = CompactText, lineHeight = CompactText)
        Text("Access", style = mono.copy(fontWeight = FontWeight.Medium, color = DsColors.T3), maxLines = 1, softWrap = false)
        DsMeterTrack(DsMeterKind.Week.segments, m.pace, DsDimens.MeterCompactW, compact = true)
        Text(
            if (m.hasLimit) m.pace.percent else "", maxLines = 1, softWrap = false, textAlign = TextAlign.End,
            style = mono.copy(color = m.pace.overColor?.takeIf { m.pace.ahead && m.hasLimit } ?: DsColors.T1),
            modifier = Modifier.widthIn(min = DsDimens.MeterPctCompactW),
        )
    }
}

private const val MINUTE_MS = 60_000L
private val CompactText = 10.sp
