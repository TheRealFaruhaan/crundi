package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt
import mv.obitech.crundi.api.AccountUsage
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.model.Usage
import mv.obitech.crundi.api.model.UsagePoint
import mv.obitech.crundi.api.model.UsageWindow
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsFoot
import mv.obitech.crundi.ui.ds.DsMeterData
import mv.obitech.crundi.ui.ds.DsMeterKind
import mv.obitech.crundi.ui.ds.DsPacingMeter
import mv.obitech.crundi.ui.ds.PaceModel
import mv.obitech.crundi.ui.ds.Pacing
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.LocalAppServices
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
        if (phone) DsBottomSheet(onDismiss = onDismiss, modifier = Modifier.semantics { paneTitle = "Usage" }) {
            SheetTitle("Usage")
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
                    DsFoot(phone = false, Modifier.padding(top = DsDimens.S3)) { DsButton("Close", onDismiss, it) }
                }
            }
        }
    }
}

/** The title of a sheet that is a window of its own, not a menu or a question (Usage, a project's icon): 15 / 500 in --t1, as the tablet's dialog has it, in line with the rows. */
@Composable
internal fun SheetTitle(text: String) = Text(
    text, style = DsType.DialogTitle,
    modifier = Modifier.fillMaxWidth().padding(start = DsDimens.SheetRowPadH, end = DsDimens.SheetRowPadH, top = DsDimens.S1, bottom = DsDimens.S2).semantics { heading() },
)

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
                // Failed: why, and Retry (F344): it reloads all of the sheet.
                is Load.Failed -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Text("Usage unavailable: " + l.message, style = DsType.Control.copy(color = DsColors.T3), modifier = Modifier.weight(1f))
                    DsButton("Retry", events.onRefresh, small = true, icon = "refresh")
                }
                is Load.Ready ->
                    if (u == null) Text("Usage unavailable: usage is the owner's account, and this sign-in does not see it.", style = DsType.Control.copy(color = DsColors.T3))
                    else {
                        MeterRow("5 hours", DsMeterKind.FiveHours, u.fiveHour, state.now, wrap = wrap)
                        MeterRow("Week", DsMeterKind.Week, u.week, state.now, usageAge(Fmt.iso(u.fetchedAt), !u.ok, u.error, state.now), wrap)
                        // The account's plan, as the old usage page's subtitle and the web's old badge said it (F344).
                        usagePlanWords(u.subscriptionType)?.let { Text(it, style = DsType.Meta) }
                    }
            }
        }
        UsageHistory(state, events)
        if (u != null && (u.weekOpus != null || u.weekSonnet != null)) {
            Column(Modifier.padding(top = DsDimens.S4), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                u.weekOpus?.let { MeterRow("Week, Opus", DsMeterKind.Week, it, state.now, wrap = wrap) }
                u.weekSonnet?.let { MeterRow("Week, Sonnet", DsMeterKind.Week, it, state.now, wrap = wrap) }
            }
        }
        state.api?.let { SheetSpend(it, state.account) }
    }
}

/**
 * One meter in full, as the web's .shl-um, each fact once: the ds-meter has what is used and the pace; under it, in
 * 12 --t2, the window's share gone and its end (goneLine), "Not known yet" for a window the server did not send; then,
 * under the last meter, [age]: how old the sample is and why it is the last known one, in 12 --t3.
 */
@Composable
private fun MeterRow(name: String, kind: DsMeterKind, w: UsageWindow?, now: Long, age: String = "", wrap: Boolean = false) {
    val model = if (w == null) PaceModel.Empty else Pacing.pace(w.utilization.toDouble(), w.resetsAtMs, kind.windowMs, now)
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        Box(Modifier.semantics { contentDescription = meterSaid(name, if (w == null) null else model) }) {
            DsPacingMeter(DsMeterData(kind, model), label = name, reset = false, empty = w == null, wrap = wrap)
        }
        Column {
            Text(if (w == null) AnnotatedString("Not known yet") else goneLine(model, kind, now), style = DsType.Meta.copy(color = DsColors.T2))
            if (age.isNotEmpty()) Text(age, style = DsType.Meta)
        }
    }
}

/** A meter for a screen reader, the web's meterLabel: "week 70%, 19 ahead of pace"; "5 hours unknown" without a sample. */
internal fun meterSaid(name: String, m: PaceModel?): String {
    val who = name.replaceFirstChar { it.lowercase(Locale.ROOT) }
    if (m == null) return "$who unknown"
    val word = m.word
    return "$who ${m.percent}" + when { word == null -> ""; m.ahead -> ", $word of pace"; word == "on pace" -> ", on pace"; else -> ", $word pace" }
}

/** How old the sample is and, when it is the last known one, why: the web's paceAge. "" when neither is known. */
internal fun usageAge(fetchedAt: Long, stale: Boolean, error: String?, now: Long): String = listOfNotNull(
    if (fetchedAt > 0) "Updated " + Pacing.ago(fetchedAt, now) else null,
    if (stale) "Last known: the live refresh failed" + (Pacing.refreshReason(error)?.let { ", $it" } ?: "") else null,
).joinToString(". ")

/** "1 Jan" for a billing day ("2027-01-01"), as the web writes it; what was sent when it is not a date. */
fun spendDay(iso: String): String =
    runCatching { LocalDate.parse(iso.take(10)).format(DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)) }.getOrDefault(iso)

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

/** What was spent of its limit: "$3.50 of $50.00", or "$3.50, no limit" (the web's spendOf). */
internal fun spendOf(used: Double, limit: Double) = usd(used) + if (limit >= mv.obitech.crundi.api.VoiceApi.NO_LIMIT_USD) ", no limit" else " of ${usd(limit)}"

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
            Text(spendOf(used, limit), style = DsType.Control.copy(fontFamily = DsType.Mono, fontFeatureSettings = DsType.Tabular, color = DsColors.T2), maxLines = 1, softWrap = false)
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
 * "72% of the window gone. Resets in 1h 23m, Wed 15:59", its figures in mono; the seven days are "of the week gone".
 * A reset that has passed, or is not known, is said in its place.
 */
internal fun goneLine(m: PaceModel, kind: DsMeterKind, now: Long, zone: ZoneId = ZoneId.systemDefault()): AnnotatedString {
    if (m.past) return AnnotatedString("It has reset since this sample")
    if (!m.known) return AnnotatedString("When it resets is not known")
    val left = Pacing.remaining(m.resetsAt, now)
    val day = resetDay(m.resetsAt, zone)
    return buildAnnotatedString {
        fun mono(t: String) = withStyle(DsType.Figures.toSpanStyle()) { append(t) }
        mono("${m.gone.roundToInt()}%")
        append(if (kind == DsMeterKind.Week) " of the week gone. Resets in " else " of the window gone. Resets in ")
        if (left == "<1m") append("under a minute") else mono(left)
        append(", " + day.substringBefore(' ') + " ")
        mono(day.substringAfter(' '))
    }
}
