package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import mv.obitech.crundi.api.AccountUsage
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.model.Usage
import mv.obitech.crundi.api.model.UsagePoint
import mv.obitech.crundi.api.model.UsageWindow
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsMeterData
import mv.obitech.crundi.ui.ds.DsMeterKind
import mv.obitech.crundi.ui.ds.DsPacingMeter
import mv.obitech.crundi.ui.ds.PaceModel
import mv.obitech.crundi.ui.ds.Pacing
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.Dimens
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsTouchArea
import mv.obitech.crundi.ui.theme.DsType

private const val HOUR = 3_600_000L
const val FIVE_HOURS = 5 * HOUR
const val WEEK = 7 * 24 * HOUR

data class UsageState(
    val usage: Load<Usage?> = Load.Loading,
    val history: Load<List<UsagePoint>> = Load.Loading,
    val range: String = "week",
    val showWeek: Boolean = true,
    val showFive: Boolean = false,
    val now: Long = System.currentTimeMillis(),
    /** The voice assistant's Claude API spend; null hides it (a server without it, a collaborator). */
    val api: VoiceSettings? = null,
    /** What Anthropic reports the whole account has cost; null hides the line. */
    val account: AccountUsage? = null,
)

class UsageEvents(
    val onRange: (String) -> Unit = {},
    val onShowWeek: (Boolean) -> Unit = {},
    val onShowFive: (Boolean) -> Unit = {},
    val onRefresh: () -> Unit = {},
    val onBack: () -> Unit = {},
)

/** The share of a window gone by at [now]: 0 at its start, 1 at its reset. */
fun elapsed(w: UsageWindow?, windowMs: Long, now: Long): Float {
    val reset = w?.resetsAtMs ?: 0L
    if (reset <= 0) return 0f
    return ((now - (reset - windowMs)).toFloat() / windowMs).coerceIn(0f, 1f)
}

/** "2d 4h", "3h 12m", "45m": the desktop's fmtRemaining. */
fun remaining(ms: Long): String {
    if (ms <= 0) return "—"
    val m = ms / 60_000
    val d = m / 1440; val h = (m % 1440) / 60; val mm = m % 60
    return when { d > 0 -> "${d}d ${h}h"; h > 0 -> "${h}h ${mm}m"; else -> "${mm}m" }
}

/** A share used over a thin bar of the time gone, red where it runs ahead (Cru's Settings, its spending). */
@Composable
fun PaceBar(used: Float, time: Float, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Canvas(Modifier.fillMaxWidth().height(12.dp).clip(Dimens.ShapeSm)) {
            drawRect(CrundiColors.BgTertiary)
            drawRect(CrundiColors.Accent, size = size.copy(width = size.width * used.coerceIn(0f, 1f)))
            if (used > time) {
                val gap = ((used - time) / 0.25f).coerceIn(0f, 1f)
                val c = lerp(CrundiColors.Accent, CrundiColors.Red, gap)
                drawRect(c, topLeft = Offset(size.width * time, 0f), size = size.copy(width = size.width * (used - time).coerceAtMost(1f - time)))
            }
        }
        Meter(time, color = CrundiColors.TextMuted.copy(alpha = 0.6f), height = 4.dp)
    }
}

/** The plan the server reports ("max", "pro"), in words: "Max plan"; null when it sends none. */
internal fun usagePlanWords(type: String?): String? =
    type?.trim()?.takeIf { it.isNotEmpty() }?.let { t -> t.replaceFirstChar { it.uppercaseChar() } + " plan" }

// ─── The meters sheet (redesign phase 2, 3.2.3) ───

/**
 * The usage meters' sheet, opened from the top bar's meters: a bottom sheet titled "Usage" on the phone, a dialog
 * of the same content on a tablet. Both full meters as rows (label, track, percent, pace word; under each its
 * sentence and when it resets), then the history chart with its toggles, Opus and Sonnet weekly when the server
 * sends them, and the voice assistant's spend. The one usage view: the top bar's meters and a link to Usage
 * ("/?tab=usage") both open it (F342). Nothing in it ticks.
 */
@Composable
fun UsageSheetRoute(onDismiss: () -> Unit) {
    val api = LocalAppServices.current.api
    val live by api.events.usage.collectAsStateWithLifecycle(initialValue = null)
    var range by remember { mutableStateOf("week") }
    var week by remember { mutableStateOf(true) }
    var five by remember { mutableStateOf(false) }
    val first = rememberLoad { api.usage.now() }
    val history = rememberLoad(range) { api.usage.history(range) }
    val voice = rememberLoad { runCatching { api.voice.settings() }.getOrNull() }
    val account = rememberLoad { runCatching { api.voice.accountUsage() }.getOrNull() }
    val usage: Load<Usage?> = live?.let { Load.Ready(it) } ?: first.value
    val now = remember(usage, history.value) { System.currentTimeMillis() }
    val state = UsageState(usage, history.value, range, week, five, now, api = voice.value.valueOrNull, account = account.value.valueOrNull)
    val events = UsageEvents(onRange = { range = it }, onShowWeek = { week = it }, onShowFive = { five = it }, onRefresh = { first.reload(); history.reload(); voice.reload(); account.reload() }, onBack = onDismiss)
    UsageSheet(state, events, onDismiss)
}

/**
 * The sheet itself, for a given state (screenshot tests draw it). On the phone a DsBottomSheet titled "Usage"; on
 * a tablet the web's dialog: a --bg2 box at most 680 wide, radius 12, a --line-2 hairline and the floating shadow,
 * "Usage" at 15 / 500 over the content, and Close (a DsButton) at the bottom right, under everything (kept in
 * view while the content scrolls).
 */
@Composable
fun UsageSheet(state: UsageState, events: UsageEvents, onDismiss: () -> Unit, phone: Boolean = dsPhone()) {
    DsTheme {
        if (phone) DsBottomSheet(onDismiss = onDismiss, title = "Usage") {
            UsageSheetBody(state, events, Modifier.padding(start = DsDimens.S3, end = DsDimens.S3, bottom = DsDimens.S3), wrap = true)
        }
        else Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            DsTouchArea {
                Column(
                    Modifier.padding(DsDimens.UsageDialogMargin).widthIn(max = DsDimens.UsageDialogMaxW).fillMaxWidth()
                        .dsFloatShadow(DsDimens.RPanel)
                        .clip(DsDimens.ShapeCard).background(DsColors.Bg2).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
                        .padding(DsDimens.UsageDialogPad),
                ) {
                    // The content scrolls; Close stays at the bottom right where a taller window would show it
                    // (on the web the foot scrolls with the box, which on a short tablet hides it).
                    Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
                        Text("Usage", style = DsType.DialogTitle, modifier = Modifier.padding(bottom = DsDimens.S3).semantics { heading() })
                        UsageSheetBody(state, events)
                    }
                    Row(Modifier.fillMaxWidth().padding(top = DsDimens.S4), horizontalArrangement = Arrangement.End) {
                        DsButton("Close", onDismiss)
                    }
                }
            }
        }
    }
}

/**
 * The meters sheet's content, in the web's order (#shl-usage-body): the two meters in full, the history (its
 * toggles, chart and legend), Opus and Sonnet weekly when the server sends them (#shl-usage-models), then the
 * voice spend. `wrap` lets a meter's row break on a narrow phone, as the web's sheet does.
 */
@Composable
fun UsageSheetBody(state: UsageState, events: UsageEvents, modifier: Modifier = Modifier, wrap: Boolean = false) {
    val u = (state.usage as? Load.Ready)?.value
    Column(modifier.fillMaxWidth()) {
        Column(Modifier.padding(bottom = DsDimens.S4), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            when (val l = state.usage) {
                Load.Loading -> Text("Claude usage: loading…", style = DsType.Control.copy(color = DsColors.T3))
                // Failed: why, and Retry (F344, as the old usage page's ErrorState had): it reloads all of the sheet.
                is Load.Failed -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Text("Usage unavailable: " + l.message, style = DsType.Control.copy(color = DsColors.T3), modifier = Modifier.weight(1f))
                    DsButton("Retry", events.onRefresh, small = true, icon = "refresh")
                }
                is Load.Ready ->
                    if (u == null) Text("Usage unavailable: usage is the owner's account, and this sign-in does not see it.", style = DsType.Control.copy(color = DsColors.T3))
                    else {
                        MeterRow("5 hours", DsMeterKind.FiveHours, u.fiveHour, state.now, wrap = wrap)
                        MeterRow("Week", DsMeterKind.Week, u.week, state.now, updated = Fmt.iso(u.fetchedAt), stale = !u.ok, error = u.error, wrap = wrap)
                        // The account's plan, as the old usage page's subtitle and the web's old badge said it (F344).
                        usagePlanWords(u.subscriptionType)?.let { Text(it, style = DsType.Meta) }
                    }
            }
        }
        UsageHistory(state, events)
        if (u != null && (u.weekOpus != null || u.weekSonnet != null)) {
            Column(Modifier.padding(top = DsDimens.S4), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                u.weekOpus?.let { MeterRow("Week, Opus", DsMeterKind.Week, it, state.now, span = "the week", wrap = wrap) }
                u.weekSonnet?.let { MeterRow("Week, Sonnet", DsMeterKind.Week, it, state.now, span = "the week", wrap = wrap) }
            }
        }
        state.api?.let { SheetSpend(it, state.account) }
    }
}

/**
 * One meter in full, as the web's .shl-um: the ds-meter itself (label 12 --t3, track, percent, pace word, then
 * the reset, "13 under 4h 11m"); under it the sentence (2.7) in 12 --t2, and "Resets in 3d 10h, Sat 14:00" in
 * 12 --t3, its figures in mono (resetLine). A window the server did not send is an empty track and "not known yet".
 */
@Composable
private fun MeterRow(
    name: String, kind: DsMeterKind, w: UsageWindow?, now: Long,
    updated: Long = 0L, stale: Boolean = false, error: String? = null, span: String? = null, wrap: Boolean = false,
) {
    val model = if (w == null) PaceModel.Empty else Pacing.pace(w.utilization.toDouble(), w.resetsAtMs, kind.windowMs, now)
    val left = if (w == null) "" else Pacing.remaining(w.resetsAtMs, now)
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        DsPacingMeter(DsMeterData(kind, model), label = name, reset = true, remaining = left, empty = w == null, wrap = wrap)
        val sentence = if (w == null) "$name: not known yet" else Pacing.sentence(name, model, now, updatedAt = updated, stale = stale, error = error, span = span)
        Text(sentence, style = DsType.Meta.copy(color = DsColors.T2))
        if (w != null && model.known) Text(resetLine(left, w.resetsAtMs), style = DsType.Meta)
    }
}

/** "Jan 1" for a billing day ("2027-01-01"), as the web writes it; what was sent when it is not a date. */
fun spendDay(iso: String): String =
    runCatching { LocalDate.parse(iso.take(10)).format(DateTimeFormatter.ofPattern("MMM d", Locale.UK)) }.getOrDefault(iso)

/**
 * The voice assistant's spend in the sheet, as the web's #uc-api and #uc-dg: Claude and Deepgram bill apart, so
 * each has its own block (its title and "$0.00 of $50.00", a bar, then what it covers and when it restarts);
 * under Claude, what Anthropic reports for the whole account. Past its limit, the bar and the warning are --bad.
 */
@Composable
private fun SheetSpend(v: VoiceSettings, account: AccountUsage?) {
    val sp = v.spend
    val accountLine = account?.let { a ->
        when {
            a.ok -> "Anthropic, whole account: ${usd(a.totalUsd)} since ${spendDay(a.since)}"
            a.needsKey -> "To see the whole account as Anthropic reports it, add an Admin API key in Settings, Voice assistant"
            else -> "Anthropic account usage: ${a.error.ifEmpty { "unavailable" }}"
        }
    }
    SpendBlock(
        "Claude API · voice assistant", sp.claudeUsd, v.monthlyLimitUsd, v.limitReached,
        "${sp.turns} request${if (sp.turns == 1) "" else "s"}" + (if (v.nextReset.isNotEmpty()) " · restarts ${spendDay(v.nextReset)}" else ""),
        warn = if (v.limitReached) "Limit reached: voice stops until it restarts" else null, extra = accountLine,
    )
    SpendBlock(
        "Deepgram · voice assistant", sp.deepgramUsd, v.deepgramLimitUsd, v.deepgramLimitReached,
        "Listening and speaking" + (if (v.deepgramNextReset.isNotEmpty()) " · restarts ${spendDay(v.deepgramNextReset)}" else ""),
        warn = if (v.deepgramLimitReached) "Limit reached: the phone's own voice and recogniser take over" else null,
    )
}

/** The web's fmtUsd: "$0.42", and to 4 places under a cent ("$0.0031"). */
private fun usd(d: Double) = "$" + (if (d > 0 && d < 0.01) "%.4f" else "%.2f").format(Locale.US, d)

@Composable
private fun SpendBlock(title: String, used: Double, limit: Double, reached: Boolean, meta: String, warn: String?, extra: String? = null) {
    val share = if (limit > 0) (used / limit).toFloat().coerceIn(0f, 1f) else if (used > 0) 1f else 0f
    val figures = DsType.Meta.copy(fontFeatureSettings = DsType.Tabular)
    Column(
        Modifier.padding(top = DsDimens.S3).fillMaxWidth()
            .background(DsColors.Bg2, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl)
            .padding(DsDimens.S3),
    ) {
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(title, style = DsType.Label.copy(fontWeight = FontWeight.SemiBold), modifier = Modifier.weight(1f))
            // A figure: mono with tabular figures, 13 in --t2, as every figure in the sheet (F338).
            Text("${usd(used)} of ${usd(limit)}", style = DsType.Control.copy(fontFamily = DsType.Mono, fontFeatureSettings = DsType.Tabular, color = DsColors.T2), maxLines = 1, softWrap = false)
        }
        Canvas(Modifier.padding(vertical = DsDimens.S2).fillMaxWidth().height(DsDimens.UsageSpendBarH)) {
            val r = CornerRadius(size.height / 2)
            drawRoundRect(DsColors.Bg0, cornerRadius = r)
            if (share > 0f) drawRoundRect(if (reached) DsColors.Bad else DsColors.Accent, size = size.copy(width = size.width * share), cornerRadius = r)
        }
        Text(meta, style = figures)
        warn?.let { Text(it, style = figures.copy(color = DsColors.Bad, fontWeight = FontWeight.SemiBold)) }
        extra?.let { Text(it, style = figures) }
    }
}

/** When a window resets: its day and 24-hour time, "Sat 14:00", on every phone (one format on both clients, F162). */
internal fun resetDay(ms: Long, zone: ZoneId = ZoneId.systemDefault()): String =
    DateTimeFormatter.ofPattern("EEE HH:mm", Locale.US).format(Instant.ofEpochMilli(ms).atZone(zone))

/**
 * The meter's reset line, the same on both clients (F162, the design system's answer 30): "Resets in 4h 8m, Sat
 * 14:00", or "Resets in under a minute, Sat 14:00". The words are in the sans face; the figures alone (what is
 * left, [left] from Pacing.remaining, and the time) are in mono with tabular figures.
 */
internal fun resetLine(left: String, resetsAt: Long, zone: ZoneId = ZoneId.systemDefault()): AnnotatedString {
    val day = resetDay(resetsAt, zone)
    val mono = DsType.Figures.toSpanStyle()
    return buildAnnotatedString {
        append("Resets in ")
        if (left == "<1m") append("under a minute") else { pushStyle(mono); append(left); pop() }
        append(", ")
        append(day.substringBefore(' ') + " ")
        pushStyle(mono); append(day.substringAfter(' ')); pop()
    }
}
