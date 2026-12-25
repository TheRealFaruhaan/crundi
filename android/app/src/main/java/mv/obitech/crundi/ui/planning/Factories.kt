package mv.obitech.crundi.ui.planning

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.Cleanup
import mv.obitech.crundi.api.model.CleanupItem
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.FactorySummary
import mv.obitech.crundi.api.model.FactoryTemplate
import mv.obitech.crundi.api.model.FactoryTrigger
import mv.obitech.crundi.api.model.HookSettings
import mv.obitech.crundi.api.model.RunPrecheck
import mv.obitech.crundi.api.model.Secret
import mv.obitech.crundi.api.model.TriggerCr
import mv.obitech.crundi.api.model.TriggerKanban
import mv.obitech.crundi.api.model.TriggerPreview
import mv.obitech.crundi.api.model.TriggerSchedule
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsBreadcrumb
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsConfirmDialog
import mv.obitech.crundi.ui.ds.DsCrumb
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFactoriesDimens
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsFileChip
import mv.obitech.crundi.ui.ds.DsFramedPanel
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsFieldError
import mv.obitech.crundi.ui.ds.DsNote
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsPill
import mv.obitech.crundi.ui.ds.DsPlanningDimens as LP
import mv.obitech.crundi.ui.ds.DsRequiredLabel
import mv.obitech.crundi.ui.ds.DsScreenBar
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsSubTone
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.DsValueTile
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.projectName
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workspace.rememberFilePicker
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

object FactoryRoutes {
    /** A run; view=detail opens it on Detail (the panel's Run detail). */
    const val RUN = "factories/run/{id}?view={view}"
    const val DIFF = "factories/diff/{id}"
    /** An older address of a factory's read view: it opens the editor's (UAT A1-9). */
    const val FACTORY = "factories/factory/{id}"
    const val EDIT = "factories/edit/{id}?focus={focus}"
    const val START = "factories/start?factory={factory}"
    const val TRIGGER = "factories/trigger?id={id}"
    private fun enc(s: String) = java.net.URLEncoder.encode(s, "UTF-8")
    fun run(id: String, detail: Boolean = false) = "factories/run/" + enc(id) + if (detail) "?view=detail" else ""
    fun diff(id: String) = "factories/diff/" + enc(id)
    /** The editor; [focus] opens it at a place ("emp:id", "node:id" or "edge:id"). */
    fun edit(id: String, focus: String? = null) = "factories/edit/" + enc(id) + "?focus=" + enc(focus.orEmpty())
    fun start(factoryId: String?) = "factories/start?factory=" + enc(factoryId.orEmpty())
    fun trigger(id: String?) = "factories/trigger?id=" + enc(id.orEmpty())
}

/**
 * What the Factories screen shows (build spec 7a, 3.2): today's four tabs became one screen. [Library] and
 * [Triggers] are the screen itself (on the phone Triggers opens its folding section), [Runs] is All runs, and
 * [Cleanup] the screen with the Cleanup dialog over it.
 */
enum class FactoriesTab(val label: String) { Library("Library"), Runs("All runs"), Triggers("Triggers"), Cleanup("Cleanup") }

/** What the factories screen shows (each part loads on its own). */
data class FactoriesData(
    val factories: Load<List<FactorySummary>> = Load.Loading,
    val templates: List<FactoryTemplate> = emptyList(),
    val runs: Load<List<FactoryRun>> = Load.Loading,
    val triggers: Load<List<FactoryTrigger>> = Load.Loading,
    val cleanup: Load<Cleanup> = Load.Loading,
)

@Stable
class FactoriesCallbacks(
    val onStart: (String?) -> Unit = {},
    val onOpenFactory: (FactorySummary) -> Unit = {},
    val onCopy: (FactorySummary) -> Unit = {},
    val onDelete: (FactorySummary) -> Unit = {},
    val onUseTemplate: (FactoryTemplate) -> Unit = {},
    val onEdit: (FactorySummary) -> Unit = {},
    /** New factory: blank, from a template or a copy ([NewFactory]). */
    val onCreate: (NewFactory) -> Unit = {},
    val onExport: (FactorySummary) -> Unit = {},
    val onImport: () -> Unit = {},
    val onOpenRun: (FactoryRun) -> Unit = {},
    val onOpenTrigger: (FactoryTrigger?) -> Unit = {},
    val onToggleTrigger: (FactoryTrigger) -> Unit = {},
    val onAutoDelete: (Int) -> Unit = {},
    val onRemoveLeftovers: (List<String>) -> Unit = {},
    val onRetry: () -> Unit = {},
    /** A row's Start where the start form is the first column: pick the factory there. Null: [onStart]. */
    val onPickStart: ((String) -> Unit)? = null,
)

/** What New factory makes: [from] is "blank", "template" ([id] a template) or "copy" ([id] a factory). */
data class NewFactory(val name: String, val from: String = "blank", val id: String = "")

// ═══ Words of a run and a trigger row (3.2; public: the Factory panel's idle rows use them too) ═══

/**
 * A run's row in words, as the web's (crundi-factories.js runDot, runLine, runTime, runCost): the server's view when
 * it sends one ('factory-run-view'), today's fields otherwise.
 */
object FactoryRunRows {
    val LIVE = setOf("starting", "running", "waiting", "paused", "crashed", "finishing")
    private val STATUS = mapOf(
        "starting" to "Starting", "running" to "Running", "waiting" to "Waiting on you", "paused" to "Paused", "crashed" to "Crashed",
        "finishing" to "Finished: your decision", "finished" to "Finished", "stopped" to "Stopped", "failed" to "Failed",
    )
    private val WAITING = mapOf("ask" to "A question for you", "cap" to "Reached its limit", "manager" to "The Director is talking to you", "paused" to "Paused", "usage" to "Paused: usage limit")

    /** All runs' chips, in the web's order: key and word. */
    val FILTERS = listOf(
        "all" to "All", "running" to "Running", "you" to "Waiting on you", "paused" to "Paused", "crashed" to "Crashed",
        "finishing" to "Finished: your decision", "finished" to "Finished", "stopped" to "Stopped", "failed" to "Failed",
    )

    fun live(r: FactoryRun) = r.status in LIVE

    fun statusWord(r: FactoryRun): String =
        if (r.status == "running" && r.waitingOn.isNotEmpty()) WAITING[r.waitingOn] ?: "Running" else STATUS[r.status] ?: r.status

    /** A saved factory's row while a run of it is on: the run's own status word and its short id, "Crashed, r1". */
    fun savedWord(r: FactoryRun): AnnotatedString =
        FactoryWords.short(r).let { id -> if (id.isEmpty()) AnnotatedString(statusWord(r)) else dsFigures(statusWord(r) + ", ", id) }

    /**
     * The dot and whether it pulses: green while it runs, amber when it waits on you, --bad when it failed. It pulses
     * only while somebody works (the server's view.working): with only a Wait out, or an older server that does not
     * say, it is still, so an idle list draws nothing (UAT F210).
     */
    fun dot(r: FactoryRun): Pair<DsDotKind, Boolean> {
        val tone = r.view?.lineTone.orEmpty()
        return when {
            r.status == "crashed" || r.status == "failed" || tone == "bad" -> DsDotKind.Bad to false
            r.status == "paused" || (r.status == "running" && (r.waitingOn == "paused" || r.waitingOn == "usage")) -> DsDotKind.Parked to false
            r.status == "waiting" || r.status == "finishing" || tone == "warn" || (r.status == "running" && r.waitingOn.isNotEmpty()) -> DsDotKind.Warn to false
            r.status == "running" || r.status == "starting" -> DsDotKind.Ok to (r.view?.working == true)
            else -> DsDotKind.Idle to false
        }
    }

    private fun task(r: FactoryRun) = r.cr?.title?.ifBlank { null } ?: r.task

    /** The change request's title after the name and id (the web's lrow note, UAT WS-7): the run's task. */
    fun note(r: FactoryRun): String = task(r)

    /** The row's one line and its tone. */
    fun line(r: FactoryRun): Pair<String, DsSubTone> {
        val v = r.view
        if (v != null && v.line.isNotEmpty()) return v.line to when (v.lineTone) { "warn" -> DsSubTone.Warn; "bad" -> DsSubTone.Bad; else -> DsSubTone.Plain }
        val t = task(r)
        if (live(r)) return (statusWord(r) + if (t.isNotEmpty()) ", $t" else "") to when {
            r.status == "crashed" -> DsSubTone.Bad
            r.waitingOn.isNotEmpty() || r.status == "waiting" || r.status == "finishing" -> DsSubTone.Warn
            else -> DsSubTone.Plain
        }
        val how = r.outcome?.how.orEmpty()
        return (if (how.isNotEmpty()) statusWord(r) + ": " + how else statusWord(r) + if (t.isNotEmpty()) ", $t" else "") to if (r.status == "failed") DsSubTone.Bad else DsSubTone.Plain
    }

    /** The time so far ([first], ms) and, while it runs, where the clock counts from ([second]). */
    fun time(r: FactoryRun, now: Long): Pair<Long, Long?> {
        r.view?.figures?.let { f -> return (f.since?.let { now - it } ?: f.elapsedMs) to f.since }
        val a = r.createdAtMs
        if (a <= 0) return 0L to null
        if (r.status == "running" || r.status == "starting") return (now - a) to a
        return ((r.updatedAtMs.takeIf { it > 0 } ?: a) - a).coerceAtLeast(0) to null
    }

    fun cost(r: FactoryRun): Double? = r.view?.figures?.costUsd ?: r.usage.costUsd

    private val zone: ZoneId get() = ZoneId.systemDefault()
    private val HM = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH)
    private val DM = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)
    private val DAY_HM = DateTimeFormatter.ofPattern("EEE HH:mm", Locale.ENGLISH)

    fun hm(ms: Long): String = HM.withZone(zone).format(Instant.ofEpochMilli(ms))

    /** "Today", "Yesterday" or "12 Dec". */
    fun dayWord(ms: Long, now: Long = System.currentTimeMillis()): String {
        val start = ZonedDateTime.ofInstant(Instant.ofEpochMilli(now), zone).toLocalDate().atStartOfDay(zone).toInstant().toEpochMilli()
        return when {
            ms >= start -> "Today"
            ms >= start - 86_400_000L -> "Yesterday"
            else -> DM.withZone(zone).format(Instant.ofEpochMilli(ms))
        }
    }

    /** A time to come within the week: "02:00" today, else with its day, "Fri 02:00". */
    fun nextTime(ms: Long, now: Long): String {
        val d = ZonedDateTime.ofInstant(Instant.ofEpochMilli(ms), zone)
        val today = ZonedDateTime.ofInstant(Instant.ofEpochMilli(now), zone).toLocalDate()
        return (if (d.toLocalDate() == today) HM else DAY_HM).format(d)
    }

    /** "Today 19:42" / "12 Dec 03:10" (empty for no time). */
    fun whenWords(ms: Long, now: Long = System.currentTimeMillis()): String = if (ms <= 0) "" else dayWord(ms, now) + " " + hm(ms)

    /** All runs' chip [key] holds [r]. */
    fun matches(r: FactoryRun, key: String): Boolean = when (key) {
        "all" -> true
        "you" -> r.status == "waiting" || (r.status == "running" && r.waitingOn.isNotEmpty() && r.waitingOn != "paused" && r.waitingOn != "usage") || r.view?.lineTone == "warn"
        "running" -> r.status == "running" || r.status == "starting"
        else -> r.status == key
    }

    /** A factory's newest run, and its live one. */
    fun lastOf(f: FactorySummary, runs: List<FactoryRun>) = runs.filter { it.factoryId == f.id }.maxByOrNull { it.createdAtMs }
    fun liveOf(f: FactorySummary, runs: List<FactoryRun>) = runs.filter { it.factoryId == f.id && live(it) }.maxByOrNull { it.createdAtMs }
}

/**
 * A run's row (3.2, the web's runRow): its dot, the factory's name, the mono "r7" and the change request's title, the
 * line in its tone; at the right "Today 19:42" over the time so far · the cost. A live one's clock counts while it shows. [project] puts
 * the project first (All runs).
 */
@Composable
fun RunRow(
    r: FactoryRun, now: Long = System.currentTimeMillis(), modifier: Modifier = Modifier, project: Boolean = false, selected: Boolean = false,
    phone: Boolean = false, onClick: () -> Unit,
) {
    val (kind, pulse) = FactoryRunRows.dot(r)
    val (line, tone) = FactoryRunRows.line(r)
    val counting = FactoryRunRows.time(r, now).second != null
    val clock = if (counting) rememberRunNow(true) else now
    val (ms, _) = FactoryRunRows.time(r, clock)
    val cost = FactoryRunRows.cost(r)
    val at = FactoryRunRows.whenWords(r.createdAtMs, now)
    val rt = buildList {
        if (at.isNotEmpty()) add(dsFigures("", at))
        add(if (cost != null) dsFigures("", mv.obitech.crundi.ui.ds.dsWorkTime(ms), " · ", FactoryWords.money(cost)) else dsFigures("", mv.obitech.crundi.ui.ds.dsWorkTime(ms)))
    }
    DsListRow(
        r.factoryName.ifEmpty { "Factory" }, modifier.testTag("fac-run-row"), id = FactoryWords.short(r).ifEmpty { null },
        note = FactoryRunRows.note(r).ifEmpty { null },
        sub = (if (project && r.project.isNotEmpty()) projectName(r.project) + " · " else "") + line, subTone = tone,
        lead = { DsStatusDot(kind, live = pulse, label = FactoryRunRows.statusWord(r)) },
        rt = rt, selected = selected, divider = phone, onClick = onClick,
    )
}

fun triggerWhen(t: FactoryTrigger): String = when (t.kind) {
    "schedule" -> {
        val s = t.schedule ?: TriggerSchedule()
        val days = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")
        "At ${s.at} " + if (s.days.isEmpty() || s.days.size >= 7) "every day" else "on " + s.days.sorted().joinToString(", ") { days.getOrElse(it) { "?" } }
    }
    "kanban" -> "When a card enters ${kanbanTitle(t.kanban?.status.orEmpty())}"
    "webhook" -> "When its webhook is called"
    else -> t.kind
} + (t.needsCards?.takeIf { it.isNotEmpty() }?.let { ", if ${kanbanTitle(it)} has a card" } ?: "")

/** A trigger's row in words (the web's triggerRow): its icon, its sub line and its right-hand word. */
object TriggerRows {
    fun icon(t: FactoryTrigger) = when (t.kind) { "schedule" -> "calendar"; "kanban" -> "kanban"; "webhook" -> "link"; "tag" -> "branch"; else -> "zap" }

    /** "Bug triage, at 02:00 every day" (the factory first, then what it does), plus "2 waiting". */
    fun sub(t: FactoryTrigger, factoryName: String): String {
        val w = triggerWhen(t)
        return (if (factoryName.isNotEmpty()) "$factoryName, " + w.replaceFirstChar { it.lowercase() } else w) + if (t.queue.isNotEmpty()) ", ${t.queue.size} waiting" else ""
    }

    /** A schedule's next time from [now] (this phone's clock), or null. */
    fun nextAt(t: FactoryTrigger, now: Long): Long? {
        val s = t.schedule ?: return null
        if (t.kind != "schedule" || !Regex("^\\d\\d:\\d\\d$").matches(s.at)) return null
        val hh = s.at.take(2).toInt(); val mi = s.at.takeLast(2).toInt()
        val days = s.days.ifEmpty { (0..6).toList() }
        val zone = ZoneId.systemDefault()
        val today = ZonedDateTime.ofInstant(Instant.ofEpochMilli(now), zone).toLocalDate()
        for (i in 0..7) {
            val d = today.plusDays(i.toLong()).atTime(hh, mi).atZone(zone)
            if (d.toInstant().toEpochMilli() > now && (d.dayOfWeek.value % 7) in days) return d.toInstant().toEpochMilli()
        }
        return null
    }

    /** "Paused", "Next 02:00" (on another day "Next Fri 02:00"), "Last 08:06" (or its day), or "Never fired". */
    fun right(t: FactoryTrigger, now: Long): AnnotatedString {
        if (!t.enabled) return AnnotatedString("Paused")
        fun day(ms: Long) = FactoryRunRows.dayWord(ms, now).let { if (it == "Today") FactoryRunRows.hm(ms) else it }
        nextAt(t, now)?.let { return dsFigures("Next ", FactoryRunRows.nextTime(it, now)) }
        val last = t.history.firstOrNull()?.let { jsonMs(it.at) }?.takeIf { it > 0 }
        if (last != null) return dsFigures("Last ", day(last))
        return AnnotatedString("Never fired")
    }
}

/** A trigger's row (3.2): icon by kind, its name, the factory and what it does; a dot and when it fires next or last. */
@Composable
fun TriggerRow(t: FactoryTrigger, factoryName: String = "", now: Long = System.currentTimeMillis(), modifier: Modifier = Modifier, phone: Boolean = false, onClick: (() -> Unit)?) {
    DsListRow(
        t.name.ifBlank { triggerWhen(t) }, modifier.testTag("fac-trigger-row"), sub = TriggerRows.sub(t, factoryName), off = !t.enabled, divider = phone,
        lead = { DsIcon(TriggerRows.icon(t), size = mv.obitech.crundi.ui.ds.DsPlanningDimens.LrowLeadIcon, tint = DsColors.T3) },
        onClick = onClick,
        trailing = { RtDot(if (t.enabled) DsDotKind.Ok else DsDotKind.Idle, false, TriggerRows.right(t, now)) },
    )
}

/** A right-hand word with its dot first (a trigger's, a saved factory's). */
@Composable
private fun RtDot(kind: DsDotKind?, live: Boolean, text: AnnotatedString) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
        if (kind != null) DsStatusDot(kind, live = live)
        Text(text, style = DsType.Meta, maxLines = 1, softWrap = false)
    }
}

/** "Only if To do has a card" is offered only when the server lists it; an older one drops the field. */
internal object NeedsCards {
    const val CAPABILITY = "trigger-needs-cards"
    fun supported(capabilities: Set<String>): Boolean = CAPABILITY in capabilities
}

internal fun jsonMs(e: kotlinx.serialization.json.JsonElement?): Long {
    val p = e as? JsonPrimitive ?: return 0
    p.content.toLongOrNull()?.let { return it }
    return parseInstant(p.content)?.toEpochMilli() ?: 0
}

/** The desktop's "needs you": crashed, finishing, waiting, or waiting on something. */
fun FactoryRun.needsYou() = status in setOf("crashed", "finishing", "waiting") || waitingOn.isNotEmpty() || awaitingFinish

/** A factory's people in words: "6 departments, 21 people", or without departments "4 people, 9 steps". */
fun peopleWords(f: FactorySummary): String {
    val people = "${f.employeeCount} ${if (f.employeeCount == 1) "person" else "people"}"
    val d = f.departments
    return if (d != null) (if (d.isEmpty()) "No departments" else "${d.size} department${if (d.size == 1) "" else "s"}") + ", " + people
    else "$people, ${f.steps} step${if (f.steps == 1) "" else "s"}"
}

/** "3 days ago", the web's ago() word for word: just now, 12 min ago, 5 h ago, yesterday, 4 days ago ("" for no time). */
fun factoryAgo(iso: String?, now: Long = System.currentTimeMillis()): String {
    val t = parseInstant(iso)?.toEpochMilli() ?: return ""
    return mv.obitech.crundi.ui.ds.DsAgo.DAYS.words(t, now)
}

/** A saved factory's sub line, the web's listWords: "1 department, 7 people, 10 steps · edited 3 days ago" (its updatedAt). */
fun listWords(f: FactorySummary, now: Long = System.currentTimeMillis()): String {
    fun plural(n: Int, one: String, many: String = one + "s") = "$n " + if (n == 1) one else many
    val d = f.departments.orEmpty()
    val w = (if (d.isNotEmpty()) plural(d.size, "department") + ", " else "") + plural(f.employeeCount, "person", "people") + ", " + plural(f.steps, "step")
    val ed = factoryAgo(f.updatedAt, now)
    return if (ed.isNotEmpty()) "$w · edited $ed" else w
}

/** "6 departments" for the start form's factory field (none from an older server). */
fun deptWords(f: FactorySummary?): String? = f?.departments?.let { if (it.isEmpty()) "No departments" else "${it.size} department${if (it.size == 1) "" else "s"}" }

// ═══ The screen ═══

/**
 * What the person left open, sorted and folded, kept on this device as the web keeps them in localStorage
 * (crundi.facSort, crundi.facOpen): [attach] reads them once; pictures never attach, so nothing is written there.
 */
private object FactoriesPrefs {
    private const val FILE = "factories-screen"
    private const val SORT = "facSort"
    private const val OPEN = "facOpen"
    private var store: android.content.SharedPreferences? = null
    var sort by mutableStateOf("run")
        private set
    val folds = mutableStateMapOf<String, Boolean>()
    fun open(key: String, dflt: Boolean) = folds[key] ?: dflt

    fun attach(ctx: android.content.Context) {
        if (store != null) return
        val p = ctx.applicationContext.getSharedPreferences(FILE, android.content.Context.MODE_PRIVATE)
        store = p
        p.getString(SORT, null)?.let { sort = it }
        p.getString(OPEN, null)?.let { text ->
            runCatching { mv.obitech.crundi.api.CrundiJson.parseToJsonElement(text) as JsonObject }.getOrNull()?.forEach { (k, v) ->
                (v as? JsonPrimitive)?.content?.toBooleanStrictOrNull()?.let { folds[k] = it }
            }
        }
    }
    fun sortBy(v: String) { if (v == sort) return; sort = v; store?.edit()?.putString(SORT, v)?.apply() }
    fun fold(key: String, open: Boolean) {
        folds[key] = open
        store?.edit()?.putString(OPEN, JsonObject(folds.mapValues { JsonPrimitive(it.value) }).toString())?.apply()
    }
}

@Composable
fun FactoriesRoute(onOpenRunInPane: ((FactoryRun) -> Unit)? = null) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val project = currentProject()
    val ctx = LocalContext.current
    var tab by remember { mutableStateOf(FactoriesTab.Library) }
    var notice by remember { mutableStateOf<String?>(null) }
    val lib = rememberLoader(Unit, events = arrayOf("factories")) { api.factories.list() to runCatching { api.factories.templates() }.getOrDefault(emptyList()) }
    val runs = rememberLoader(Unit, events = arrayOf("factoryRun", "factories")) { api.factories.runs() }
    // Every project's triggers, as the web's list; a new one goes to the current project.
    val triggers = rememberLoader(Unit, events = arrayOf("factories", "factoryRun")) { api.factories.triggers(null) }
    val cleanup = rememberLoader(tab == FactoriesTab.Cleanup) { if (tab == FactoriesTab.Cleanup) api.factories.cleanup() else Cleanup() }
    val actions = rememberActions { lib.refresh(); runs.refresh(); triggers.refresh(); cleanup.refresh() }
    val startForm = remember { StartForm(null, project) }
    // Import, as the web's: a factory file (.factory.json) from the phone, saved as a draft if it needs fixing.
    val importer = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) actions.run {
            val text = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { ctx.contentResolver.openInputStream(uri)?.use { it.readBytes().decodeToString() } }
                ?: throw ApiException(0, "That file could not be read")
            val d = api.factories.import(text)
            notice = "Imported “${d.factory.name}”" + if (d.validation.ok) "" else ". It is a draft: open it to fix ${d.validation.errors.size} problem${if (d.validation.errors.size == 1) "" else "s"}."
        }
    }
    val openRun: (FactoryRun) -> Unit = { r -> onOpenRunInPane?.invoke(r) ?: nav.to(FactoryRoutes.run(r.id)) }
    FactoryExportHost(actions, onNotice = { notice = it }) { export ->
        val cb = remember {
            FactoriesCallbacks(
                onStart = { nav.to(FactoryRoutes.start(it)) },
                // The phone's row opens the editor's read view (O1, UAT A1-9): its tree, Team with the person sheet, Settings.
                onOpenFactory = { nav.to(FactoryRoutes.edit(it.id)) },
                onCopy = { f -> actions.run { api.factories.duplicate(f.id) } },
                onDelete = { f -> actions.run { api.factories.delete(f.id) } },
                onUseTemplate = { t -> actions.run { val d = api.factories.fromTemplate(t.id); notice = "“${t.name}” is in your factories now. Change it however you like."; nav.to(FactoryRoutes.edit(d.factory.id)) } },
                onEdit = { nav.to(FactoryRoutes.edit(it.id)) },
                onCreate = { n ->
                    actions.run {
                        val name = n.name.trim().ifEmpty { null }
                        val d = when (n.from) {
                            "template" -> api.factories.fromTemplate(n.id, name).also { notice = "“${it.factory.name}” is in your factories now. Change it however you like." }
                            "copy" -> api.factories.duplicate(n.id, name)
                            else -> api.factories.create(name ?: "New factory")
                        }
                        nav.to(FactoryRoutes.edit(d.factory.id))
                    }
                },
                onExport = { f -> export(f.id, f.name) },
                onImport = { importer.launch(arrayOf("application/json", "text/plain", "application/octet-stream", "*/*")) },
                onOpenRun = openRun,
                onOpenTrigger = { nav.to(FactoryRoutes.trigger(it?.id)) },
                onToggleTrigger = { t -> actions.run { api.factories.saveTrigger(t.copy(enabled = !t.enabled)) } },
                onAutoDelete = { d -> actions.run(refresh = false) { api.factories.setAutoDelete(d) } },
                onRemoveLeftovers = { ids -> actions.run { api.factories.removeLeftovers(ids) } },
                onRetry = { lib.refresh(); runs.refresh(); triggers.refresh(); cleanup.refresh() },
                onPickStart = { startForm.pick(it) },
            )
        }
        val data = FactoriesData(
            factories = when (val l = lib.load) { is Load.Ready -> Load.Ready(l.value.first); is Load.Failed -> l; Load.Loading -> Load.Loading },
            templates = lib.load.valueOrNull?.second.orEmpty(),
            runs = runs.load, triggers = triggers.load, cleanup = cleanup.load,
        )
        Box(Modifier.fillMaxSize()) {
            FactoriesScreen(
                data, tab, { tab = it }, project, cb, notice = notice, onNotice = { notice = null },
                startPanel = {
                    StartHost(startForm, data.factories, onStarted = { r -> notice = "Factory started"; openRun(r) }, onOpenRun = { id -> nav.to(FactoryRoutes.run(id)) }, onChanged = { lib.refresh() }) { ui ->
                        StartFormBody(startForm, ui, inline = true)
                    }
                },
            )
            ActionError(actions)
        }
    }
}

/**
 * Export, as the web's and today's: the factory as a file, to Share or Save as a file. [content] gets the
 * function that asks for it (a factory's id and name).
 */
@Composable
internal fun FactoryExportHost(actions: Actions, onNotice: (String) -> Unit, content: @Composable ((String, String) -> Unit) -> Unit) {
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    var exporting by remember { mutableStateOf<Pair<String, String>?>(null) }
    val saver = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val text = exporting?.second
        exporting = null
        if (uri != null && text != null) actions.run(refresh = false) {
            kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { ctx.contentResolver.openOutputStream(uri)?.use { it.write(text.encodeToByteArray()) } }
            onNotice("Saved")
        }
    }
    content { id, name -> actions.run(refresh = false) { exporting = FactoryFiles.fileName(name) to FactoryFiles.text(api.factories.export(id)) } }
    exporting?.let { (name, text) ->
        DsDialog({ exporting = null }, "Export factory", description = "A file with the team and the flow, to import on another Crundi. Its runs and triggers stay here.") {
            Row(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2).padding(top = DsDimens.S3, bottom = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
                DsButton("Share", { exporting = null; FactoryFiles.share(ctx, name, text) }, icon = "share")
                DsButton("Save as a file", { saver.launch(name) }, variant = DsButtonVariant.Primary, icon = "download")
            }
        }
    }
}

/** A factory as a file, as the web's Export: pretty JSON, named after it. */
object FactoryFiles {
    private val pretty = kotlinx.serialization.json.Json { prettyPrint = true }
    fun text(data: JsonObject): String = pretty.encodeToString(JsonObject.serializer(), data)
    fun fileName(name: String) = name.ifBlank { "factory" }.replace(Regex("[^a-zA-Z0-9-]+"), "-").lowercase() + ".factory.json"
    fun share(ctx: android.content.Context, name: String, text: String) {
        val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType("application/json")
            .putExtra(android.content.Intent.EXTRA_SUBJECT, name).putExtra(android.content.Intent.EXTRA_TEXT, text)
        runCatching { ctx.startActivity(android.content.Intent.createChooser(send, "Export $name").addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
}

/**
 * The Factories screen (build spec 7a, 3.2). The bar; then on a desktop width three columns (Start a factory |
 * Saved factories | Recent runs over Triggers), under 1280 two (Start | Saved, Runs and Triggers under Saved); on
 * the phone one column of folding sections. [tab] picks All runs, or opens Cleanup over the list. [startPanel] is
 * the start form of the first column (the route's, with its precheck and uploads); without one, a still form.
 * [selected] and [newOpen] are what pictures open with.
 */
@Composable
fun FactoriesScreen(
    data: FactoriesData, tab: FactoriesTab, onTab: (FactoriesTab) -> Unit, project: String?, cb: FactoriesCallbacks = FactoriesCallbacks(), now: Long = System.currentTimeMillis(),
    notice: String? = null, onNotice: () -> Unit = {},
    startPanel: (@Composable ColumnScope.() -> Unit)? = null,
    selected: String? = null,
    newOpen: Boolean = false,
) {
    val st = remember { FactoriesUi(selected, newOpen) }
    val ctx = LocalContext.current
    if (!androidx.compose.ui.platform.LocalInspectionMode.current) remember { FactoriesPrefs.attach(ctx) }
    val phone = dsPhoneNow()
    val factories = data.factories.valueOrNull.orEmpty()
    val runs = data.runs.valueOrNull.orEmpty().sortedByDescending { it.createdAtMs }
    val start: @Composable ColumnScope.() -> Unit = startPanel ?: {
        val form = remember(factories) { StartForm(factories.firstOrNull { it.runnable }?.id, project) }
        StartFormBody(form, StartUi(factories, emptyList(), null, false, StartCallbacks()), inline = true)
    }
    val pickStart: (String) -> Unit = { id -> if (!phone) (cb.onPickStart ?: cb.onStart).invoke(id) else cb.onStart(id) }
    BoxWithConstraints(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        val wide = maxWidth >= DsFactoriesDimens.WideMin
        Column(Modifier.fillMaxSize()) {
            FactoriesBar(tab, factories.size, phone, onTab, onMore = { st.more = true }, cb = cb, newMenu = {
                NewFactoryMenu(st, data.templates, factories, cb)
            }, onNew = { st.newOpen = true })
            if (notice != null) DsAlertLine(DsAlertTone.Done, notice, Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Close", onAction = onNotice, actionIcon = "x")
            when {
                tab == FactoriesTab.Runs -> AllRuns(data.runs, runs, st, phone, now, cb)
                phone -> PhoneHome(data, factories, runs, st, now, cb, openTriggers = tab == FactoriesTab.Triggers)
                else -> {
                    val savedPanel: @Composable (Modifier, Boolean) -> Unit = { m, fill ->
                        DsFramedPanel("factory", "Saved factories", m, count = factories.size.toString(), fill = fill, scroll = fill, foot = { SavedFoot(factories, runs) }) {
                            SavedTools(st, phone = false)
                            SavedList(data.factories, factories, runs, st, now, cb, phone = false, pickStart = pickStart)
                            Templates(data.templates, cb)
                        }
                    }
                    val runsPanel: @Composable (Modifier, Boolean) -> Unit = { m, fill ->
                        DsFramedPanel("history", "Recent runs", m, count = runs.size.toString(), fill = fill, scroll = fill, tools = {
                            DsButton("All runs", { onTab(FactoriesTab.Runs) }, variant = DsButtonVariant.Ghost, small = true)
                        }) { RecentRuns(data.runs, runs, now, cb) }
                    }
                    val trigPanel: @Composable (Modifier, Boolean) -> Unit = { m, fill ->
                        DsFramedPanel("clock", "Triggers", m, count = data.triggers.valueOrNull?.size?.toString() ?: "", fill = fill, scroll = fill, tools = {
                            DsButton("Add trigger", { cb.onOpenTrigger(null) }, variant = DsButtonVariant.Ghost, small = true, icon = "plus")
                        }) { TriggerList(data.triggers, factories, now, cb, phone = false) }
                    }
                    Row(Modifier.fillMaxSize().padding(DsFactoriesDimens.ColPad), horizontalArrangement = Arrangement.spacedBy(DsFactoriesDimens.ColGap)) {
                        DsFramedPanel("play", "Start a factory", Modifier.width(DsFactoriesDimens.ColStart).fillMaxHeight(), content = start)
                        if (wide) {
                            savedPanel(Modifier.weight(1f).fillMaxHeight(), true)
                            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(DsFactoriesDimens.ColGap)) {
                                runsPanel(Modifier.weight(1f).fillMaxWidth(), true)
                                trigPanel(Modifier.weight(1f).fillMaxWidth(), true)
                            }
                        } else Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(DsFactoriesDimens.ColGap)) {
                            savedPanel(Modifier.fillMaxWidth(), false)
                            runsPanel(Modifier.fillMaxWidth(), false)
                            trigPanel(Modifier.fillMaxWidth(), false)
                        }
                    }
                }
            }
        }
    }
    if (tab == FactoriesTab.Cleanup) CleanupDialog(data.cleanup, cb) { onTab(FactoriesTab.Library) }
    st.deleting?.let { f ->
        DsConfirmDialog("Delete “${f.name}”?", "Runs that already started keep their own copy", "Delete", { st.deleting = null; if (st.sel == f.id) st.sel = null; cb.onDelete(f) }, { st.deleting = null }, danger = true, icon = "trash")
    }
    if (st.more) DsBottomSheet(onDismiss = { st.more = false }, title = "Factories") {
        if (tab != FactoriesTab.Runs) DsSheetRow("history", "All runs", { st.more = false; onTab(FactoriesTab.Runs) })
        DsSheetRow("trash", "Cleanup", { st.more = false; onTab(FactoriesTab.Cleanup) })
        DsSheetRow("upload", "Import", { st.more = false; cb.onImport() })
        DsSheetRow("plus", "New factory", { st.more = false; st.newOpen = true })
    }
    if (phone && st.newOpen) DsBottomSheet(onDismiss = { st.newOpen = false; st.newForm = NewFactoryForm() }, title = "New factory") {
        NewFactoryFields(st.newForm, data.templates, factories) { st.newOpen = false; st.newForm = NewFactoryForm(); cb.onCreate(it) }
    }
    if (!phone && st.naming) DsDialog({ st.naming = false }, "Name the new factory") {
        NewFactoryFields(st.newForm, data.templates, factories) { st.naming = false; st.newForm = NewFactoryForm(); cb.onCreate(it) }
    }
}

/** The screen's own state: the row open, the filter, what is shown. */
@Stable
private class FactoriesUi(selected: String?, newOpen: Boolean) {
    var sel by mutableStateOf(selected)
    /** The first factory was selected on arrival (desktop), or a picture chose one: the person's own choice after that stays. */
    var selInit = selected != null
    var filter by mutableStateOf("")
    var showAll by mutableStateOf(false)
    var runFilter by mutableStateOf("all")
    var deleting by mutableStateOf<FactorySummary?>(null)
    var more by mutableStateOf(false)
    var newOpen by mutableStateOf(newOpen)
    var naming by mutableStateOf(false)
    var newForm by mutableStateOf(NewFactoryForm())
}

/** The bar (ds-bar): "Factories" and its count (or Factories / All runs); All runs, Cleanup, Import, New factory; on the phone "…". */
@Composable
private fun FactoriesBar(tab: FactoriesTab, count: Int, phone: Boolean, onTab: (FactoriesTab) -> Unit, onMore: () -> Unit, cb: FactoriesCallbacks, newMenu: @Composable () -> Unit, onNew: () -> Unit) {
    val runsView = tab == FactoriesTab.Runs
    DsScreenBar(
        crumbs = {
            DsBreadcrumb(
                if (runsView) listOf(DsCrumb("Factories", onClick = { onTab(FactoriesTab.Library) }), DsCrumb("All runs")) else listOf(DsCrumb("Factories")),
                icon = "factory",
            )
            if (!runsView) Text(count.toString(), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono), modifier = Modifier.padding(start = DsDimens.S2))
        },
        actions = {
            if (phone) DsIconButton("more", "More", onMore)
            else {
                if (!runsView) DsButton("All runs", { onTab(FactoriesTab.Runs) }, variant = DsButtonVariant.Ghost, small = true, icon = "history")
                DsButton("Cleanup", { onTab(FactoriesTab.Cleanup) }, variant = DsButtonVariant.Ghost, small = true, icon = "trash")
                DsButton("Import", cb.onImport, variant = DsButtonVariant.Ghost, small = true, icon = "upload")
                Box {
                    DsButton("New factory", onNew, small = true, icon = "plus")
                    newMenu()
                }
            }
        },
    )
}

/** New factory's menu on a desktop width: Blank (then its name), From a template…, A copy of…. */
@Composable
private fun NewFactoryMenu(st: FactoriesUi, templates: List<FactoryTemplate>, factories: List<FactorySummary>, cb: FactoriesCallbacks) {
    val f = st.newForm
    DsMenu(st.newOpen && !dsPhoneNow(), { st.newOpen = false; st.newForm = NewFactoryForm() }, title = newMenuTitle(f), alignEnd = true) {
        NewFactoryMenuItems(f, templates, factories, onBlank = { st.newOpen = false; st.newForm = NewFactoryForm().apply { level = "blank" }; st.naming = true }) {
            st.newOpen = false; st.newForm = NewFactoryForm(); cb.onCreate(it)
        }
    }
}

/** The menu's title at each [NewFactoryForm.level]. */
fun newMenuTitle(f: NewFactoryForm) = when (f.level) { "template" -> "From a template"; "copy" -> "A copy of"; else -> "New factory" }

/** New factory as menu items (the web's openRows): the three ways, then a template's or a factory's list. */
@Composable
fun ColumnScope.NewFactoryMenuItems(f: NewFactoryForm, templates: List<FactoryTemplate>, factories: List<FactorySummary>, onBlank: () -> Unit, onCreate: (NewFactory) -> Unit) {
    when (f.level) {
        "template" -> for (t in templates) DsMenuItem(t.name, { onCreate(NewFactory("", "template", t.id)) }, description = t.goodFor.ifEmpty { null })
        "copy" -> for (x in factories) DsMenuItem(x.name, { onCreate(NewFactory("", "copy", x.id)) }, description = peopleWords(x))
        else -> {
            DsMenuItem("Blank", onBlank, description = "A Director and nothing else yet", icon = "plus")
            DsMenuItem("From a template…", { f.level = "template" }, description = templatesWord(templates), icon = "copy", unavailable = templates.isEmpty())
            DsMenuItem("A copy of…", { f.level = "copy" }, description = copiesWord(factories), icon = "copy", unavailable = factories.isEmpty())
        }
    }
}

@Composable
internal fun dsPhoneNow(): Boolean = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp <= DsDimens.PhoneMaxWidth.value

private fun templatesWord(t: List<FactoryTemplate>) = if (t.isEmpty()) "None on this server" else "${t.size} template${if (t.size == 1) "" else "s"}"
private fun copiesWord(f: List<FactorySummary>) = if (f.isEmpty()) "No factories yet" else "One of your ${f.size} ${if (f.size == 1) "factory" else "factories"}"

/** What the New factory sheet is filling in: [level] "" (the three ways), "blank" (its name), "template" or "copy" (the list). */
@Stable
class NewFactoryForm(name: String = "New factory", from: String = "blank", id: String = "") {
    var name by mutableStateOf(name)
    var from by mutableStateOf(from)
    var id by mutableStateOf(id)
    var level by mutableStateOf(if (from == "blank") "" else from)
}

/**
 * New factory (the web's menu, Android's sheet): Blank, From a template… and A copy of…; a template or a factory
 * makes it at once, Blank asks its name first ("Name the new factory").
 */
@Composable
fun ColumnScope.NewFactoryFields(form: NewFactoryForm, templates: List<FactoryTemplate>, factories: List<FactorySummary>, onCreate: (NewFactory) -> Unit) {
    when (form.level) {
        "blank" -> Column(Modifier.fillMaxWidth().padding(horizontal = if (dsPhoneNow()) DsDimens.SheetRowPadH else DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsFieldLabel("Name")
            DsTextField(form.name, { form.name = it.take(80) }, Modifier.fillMaxWidth(), placeholder = "New factory")
            Row(Modifier.fillMaxWidth().padding(top = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
                if (dsPhoneNow()) DsButton("Back", { form.level = "" }, variant = DsButtonVariant.Ghost)
                DsButton("Create", { onCreate(NewFactory(form.name.trim().ifEmpty { "New factory" }, "blank")) }, variant = DsButtonVariant.Primary, icon = "plus")
            }
        }
        "template" -> {
            DsSheetRow("chevron-left", "New factory", { form.level = "" })
            for (t in templates) DsSheetRow("copy", t.name, { onCreate(NewFactory("", "template", t.id)) }, description = t.goodFor.ifEmpty { null }, ticked = if (form.id == t.id) true else null)
        }
        "copy" -> {
            DsSheetRow("chevron-left", "New factory", { form.level = "" })
            for (f in factories) DsSheetRow("copy", f.name, { onCreate(NewFactory("", "copy", f.id)) }, description = peopleWords(f), ticked = if (form.id == f.id) true else null)
        }
        else -> {
            DsSheetRow("plus", "Blank", { form.level = "blank"; form.from = "blank" }, description = "A Director and nothing else yet")
            DsSheetRow("copy", "From a template…", { form.level = "template"; form.from = "template" }, description = templatesWord(templates), enabled = templates.isNotEmpty(), unavailable = templates.isEmpty())
            DsSheetRow("copy", "A copy of…", { form.level = "copy"; form.from = "copy" }, description = copiesWord(factories), enabled = factories.isNotEmpty(), unavailable = factories.isEmpty())
        }
    }
}

// ─── Saved factories ───

private fun sortedFactories(list: List<FactorySummary>, runs: List<FactoryRun>, filter: String, sort: String): List<FactorySummary> {
    val q = filter.trim().lowercase()
    val shown = if (q.isEmpty()) list else list.filter { f -> (listOf(f.name, f.description) + f.departments.orEmpty() + f.people).any { it.lowercase().contains(q) } }
    if (sort == "name") return shown.sortedBy { it.name.lowercase() }
    return shown.sortedWith(compareByDescending<FactorySummary> { FactoryRunRows.lastOf(it, runs)?.createdAtMs ?: -1L }.thenByDescending { it.updatedAt })
}

/** The filter and Last run | Name (desktop). */
@Composable
private fun SavedTools(st: FactoriesUi, phone: Boolean) {
    Row(Modifier.fillMaxWidth().padding(bottom = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        DsSmallField(st.filter, { st.filter = it }, Modifier.weight(1f), placeholder = if (phone) "Filter factories" else "Filter by name, department or person", leading = "search", touch = phone)
        if (!phone) DsSegmented(listOf("Last run", "Name"), if (FactoriesPrefs.sort == "name") 1 else 0, { FactoriesPrefs.sortBy(if (it == 1) "name" else "run") })
    }
}

/** "6 factories, 1 running" (figures mono). */
@Composable
private fun SavedFoot(factories: List<FactorySummary>, runs: List<FactoryRun>) {
    val running = factories.count { FactoryRunRows.liveOf(it, runs) != null }
    Text(dsFigures("", factories.size.toString(), " ${if (factories.size == 1) "factory" else "factories"}, ", running.toString(), " running"), style = DsType.Meta)
}

@Composable
private fun SavedList(
    load: Load<List<FactorySummary>>, factories: List<FactorySummary>, runs: List<FactoryRun>, st: FactoriesUi, now: Long, cb: FactoriesCallbacks, phone: Boolean,
    pickStart: (String) -> Unit,
) {
    when (load) {
        is Load.Loading -> DsLoading(fill = false)
        is Load.Failed -> DsAlertLine(DsAlertTone.Bad, "Could not load the factories: " + load.message, actionLabel = "Retry", onAction = cb.onRetry)
        is Load.Ready -> {
            val list = sortedFactories(factories, runs, st.filter, FactoriesPrefs.sort)
            // On arrival the first factory is selected, as the mockup and the web draw it; closed by the person, it stays so.
            if (!phone && !st.selInit && list.isNotEmpty()) { st.selInit = true; if (st.sel == null) st.sel = list.first().id }
            if (factories.isEmpty()) DsNote("No factories of your own yet. A factory is a team: a Director who owns the change request and employees with personas, wired together as a flow of steps and decisions. Start from one of the templates, build your own with New factory, or ask any Claude chat to build one for you.", Modifier.padding(vertical = DsDimens.S2))
            else if (list.isEmpty()) DsNote("No factory matches “${st.filter.trim()}”", Modifier.padding(vertical = DsDimens.S2))
            val cap = if (phone && !st.showAll && st.filter.isEmpty()) 4 else Int.MAX_VALUE
            for (f in list.take(cap)) FactoryItem(f, runs, st, now, cb, phone, pickStart)
            if (list.size > cap) DsButton("Show all ${list.size}", { st.showAll = true }, Modifier.fillMaxWidth(), variant = DsButtonVariant.Ghost)
        }
    }
}

/** A saved factory's row; the selected one opens under it (desktop). On the phone a row opens the read view (O1). */
@Composable
private fun FactoryItem(f: FactorySummary, runs: List<FactoryRun>, st: FactoriesUi, now: Long, cb: FactoriesCallbacks, phone: Boolean, pickStart: (String) -> Unit) {
    val live = FactoryRunRows.liveOf(f, runs)
    val last = FactoryRunRows.lastOf(f, runs)
    val sel = !phone && st.sel == f.id
    val crown = !f.departments.isNullOrEmpty()
    val (dot, pulse) = live?.let { FactoryRunRows.dot(it) } ?: last?.let { FactoryRunRows.dot(it) } ?: (null to false)
    val rt = when {
        live != null -> FactoryRunRows.savedWord(live)
        last != null -> dsFigures("", if (phone) FactoryRunRows.dayWord(last.createdAtMs, now) else FactoryRunRows.whenWords(last.createdAtMs, now))
        else -> AnnotatedString("Never run")
    }
    val row: @Composable () -> Unit = {
        DsListRow(
            f.name, Modifier.testTag("fac-factory-row"), sub = listWords(f, now), divider = phone,
            lead = { DsIcon(if (crown) "crown" else "factory", size = LP.LrowLeadIcon, tint = if (crown && sel) DsColors.Warn else DsColors.T3) },
            onClick = { if (phone) cb.onOpenFactory(f) else st.sel = if (sel) null else f.id },
            trailing = { RtDot(dot, pulse, rt) },
        )
    }
    if (!sel) { row(); return }
    // The open row (O7): --bg2 with the accent bar inside its start edge, its detail under it across the full width.
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg2, LP.LrowShape)
            .drawBehind { val w = LP.LrowSelBar.toPx(); drawLine(DsColors.Accent, Offset(w / 2, 0f), Offset(w / 2, size.height), w) }
            .semantics { selected = true },
    ) {
        row()
        Column(
            Modifier.fillMaxWidth().padding(start = LP.LrowPadH + LP.LrowLead + LP.LrowGap, end = LP.LrowPadH, bottom = DsDimens.S3),
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            if (f.description.isNotEmpty()) Text(f.description, style = DsType.Desc.copy(color = DsColors.T2))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                for (d in f.departments.orEmpty()) DsPill(d, dashed = true)
                FactoryReadyPill(f.runnable, f.errorCount)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                DsButton("Edit", { cb.onEdit(f) }, small = true, icon = "pencil")
                if (live != null) DsButton("Open run" + FactoryWords.short(live).let { if (it.isNotEmpty()) " $it" else "" }, { cb.onOpenRun(live) }, variant = DsButtonVariant.Ghost, small = true)
                DsButton("Start", { pickStart(f.id) }, variant = DsButtonVariant.Ghost, small = true, icon = "play", enabled = f.runnable, hint = if (f.runnable) null else "Fix it in the editor first")
                DsButton("Duplicate", { cb.onCopy(f) }, variant = DsButtonVariant.Ghost, small = true, icon = "copy")
                DsButton("Export", { cb.onExport(f) }, variant = DsButtonVariant.Ghost, small = true, icon = "download")
                DsButton("Delete", { st.deleting = f }, variant = DsButtonVariant.GhostDanger, small = true, icon = "trash")
            }
            if (!f.runnable) DsNote("Fix it in the editor first")
        }
    }
}

/** Templates, folding (shut at first): rows of name and what it is good for, each with Use this. */
@Composable
private fun Templates(templates: List<FactoryTemplate>, cb: FactoriesCallbacks) {
    if (templates.isEmpty()) return
    val open = FactoriesPrefs.open("templates", false)
    DsSectionHead("Templates", Modifier.padding(top = DsDimens.S3), count = templates.size.toString(), folded = !open, onToggle = { FactoriesPrefs.fold("templates", !open) })
    if (!open) return
    DsNote("Modelled on how real teams work. Use one as it is, then change it to fit how your team works.", Modifier.padding(bottom = DsDimens.S2))
    for (t in templates) DsListRow(
        t.name, sub = t.goodFor.ifEmpty { null },
        lead = { DsIcon("copy", size = mv.obitech.crundi.ui.ds.DsPlanningDimens.LrowLeadIcon, tint = DsColors.T3) },
        trailing = { DsButton("Use this", { cb.onUseTemplate(t) }, small = true) },
        more = if (t.team.isEmpty() && t.description.isEmpty()) null else ({
            if (t.description.isNotEmpty()) Text(t.description, style = DsType.Meta.copy(color = DsColors.T3), maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (t.team.isNotEmpty()) Text("Team: Director, " + t.team.joinToString(", "), style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }),
    )
}

@Composable
private fun RecentRuns(load: Load<List<FactoryRun>>, runs: List<FactoryRun>, now: Long, cb: FactoriesCallbacks) {
    when (load) {
        is Load.Loading -> DsLoading(fill = false)
        is Load.Failed -> DsAlertLine(DsAlertTone.Bad, load.message, actionLabel = "Retry", onAction = cb.onRetry)
        is Load.Ready -> {
            if (runs.isEmpty()) DsNote("No runs yet. Start a factory here, or from a project's Factory panel.")
            for (r in runs.take(30)) RunRow(r, now) { cb.onOpenRun(r) }
        }
    }
}

@Composable
private fun TriggerList(load: Load<List<FactoryTrigger>>, factories: List<FactorySummary>, now: Long, cb: FactoriesCallbacks, phone: Boolean) {
    when (load) {
        is Load.Loading -> DsLoading(fill = false)
        is Load.Failed -> DsAlertLine(DsAlertTone.Bad, load.message, actionLabel = "Retry", onAction = cb.onRetry)
        is Load.Ready -> {
            if (load.value.isEmpty()) DsNote("Start a factory at a time of day, when a kanban card enters a column, or when a webhook is called (CI, an issue tracker). The change request is filled in from the card or the call.")
            for (t in load.value) TriggerRow(t, factories.firstOrNull { it.id == t.factoryId }?.name.orEmpty(), now, phone = phone) { cb.onOpenTrigger(t) }
        }
    }
    if (phone) DsButton("Add a trigger", { cb.onOpenTrigger(null) }, Modifier.padding(top = DsDimens.S2), variant = DsButtonVariant.Ghost, small = true, icon = "plus")
}

/** The phone: the explanation, Start a factory, then Running, Saved factories, Earlier runs and Triggers, folding. */
@Composable
private fun PhoneHome(data: FactoriesData, factories: List<FactorySummary>, runs: List<FactoryRun>, st: FactoriesUi, now: Long, cb: FactoriesCallbacks, openTriggers: Boolean) {
    val live = runs.filter { FactoryRunRows.live(it) }
    val past = runs.filterNot { FactoryRunRows.live(it) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S4, vertical = DsDimens.S3)) {
        Text("A team you designed takes one change request to a merged result in its own worktree", style = DsType.Desc.copy(color = DsColors.T2))
        DsButton("Start a factory", { cb.onStart(null) }, Modifier.fillMaxWidth().padding(vertical = DsDimens.S3).heightIn(min = DsFactoriesDimens.GoPhoneH), variant = DsButtonVariant.Primary, icon = "play")
        @Composable fun group(key: String, title: String, count: Int, dflt: Boolean, end: (@Composable androidx.compose.foundation.layout.RowScope.() -> Unit)? = null, body: @Composable ColumnScope.() -> Unit) {
            val open = FactoriesPrefs.open(key, dflt)
            DsSectionHead(title, count = count.toString(), folded = !open, onToggle = { FactoriesPrefs.fold(key, !open) }, end = end)
            if (open) Column(Modifier.fillMaxWidth().padding(bottom = DsDimens.S2), content = body)
        }
        if (live.isNotEmpty()) group("running", "Running", live.size, true) { for (r in live) RunRow(r, now, phone = true) { cb.onOpenRun(r) } }
        group("saved", "Saved factories", factories.size, true, end = {
            Box {
                var sorting by remember { mutableStateOf(false) }
                Text(
                    if (FactoriesPrefs.sort == "name") "Name" else "Last run", style = DsType.Control.copy(color = DsColors.T3),
                    modifier = Modifier.clickable(onClickLabel = "Sort by") { sorting = true }.padding(DsDimens.S1),
                )
                if (sorting) DsBottomSheet(onDismiss = { sorting = false }, title = "Sort by") {
                    DsSheetRow(null, "Last run", { FactoriesPrefs.sortBy("run"); sorting = false }, ticked = FactoriesPrefs.sort != "name")
                    DsSheetRow(null, "Name", { FactoriesPrefs.sortBy("name"); sorting = false }, ticked = FactoriesPrefs.sort == "name")
                }
            }
        }) {
            SavedTools(st, phone = true)
            SavedList(data.factories, factories, runs, st, now, cb, phone = true, pickStart = { cb.onStart(it) })
            Templates(data.templates, cb)
        }
        group("past", "Earlier runs", past.size, false) {
            // A failed fetch says so with Retry, never "No earlier runs" (UAT WS-30).
            when (val l = data.runs) {
                is Load.Loading -> DsLoading(fill = false)
                is Load.Failed -> DsAlertLine(DsAlertTone.Bad, l.message, actionLabel = "Retry", onAction = cb.onRetry)
                is Load.Ready -> {
                    if (past.isEmpty()) DsNote("No earlier runs")
                    for (r in past.take(30)) RunRow(r, now, phone = true) { cb.onOpenRun(r) }
                }
            }
        }
        val trig = data.triggers.valueOrNull.orEmpty()
        val paused = trig.count { !it.enabled }
        group("triggers", "Triggers", trig.size, openTriggers, end = if (paused > 0) ({ Text("$paused paused", style = DsType.Meta) }) else null) {
            TriggerList(data.triggers, factories, now, cb, phone = true)
        }
    }
}

/** All runs: the status chips (a count each; an empty one hides unless chosen), then every run with its project. */
@Composable
private fun AllRuns(load: Load<List<FactoryRun>>, runs: List<FactoryRun>, st: FactoriesUi, phone: Boolean, now: Long, cb: FactoriesCallbacks) {
    DsFramedPanel("history", "All runs", Modifier.fillMaxSize().then(if (phone) Modifier else Modifier.padding(DsFactoriesDimens.ColPad)), count = runs.size.toString()) {
        when (load) {
            is Load.Loading -> DsLoading(fill = false)
            is Load.Failed -> DsAlertLine(DsAlertTone.Bad, load.message, actionLabel = "Retry", onAction = cb.onRetry)
            is Load.Ready -> {
                FlowRow(Modifier.fillMaxWidth().padding(bottom = DsDimens.S3), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    for ((key, word) in FactoryRunRows.FILTERS) {
                        val n = runs.count { FactoryRunRows.matches(it, key) }
                        if (n == 0 && key != "all" && st.runFilter != key) continue
                        RunChip(word, n, st.runFilter == key) { st.runFilter = key }
                    }
                }
                val list = runs.filter { FactoryRunRows.matches(it, st.runFilter) }
                if (list.isEmpty()) DsNote(if (runs.isEmpty()) "No runs yet. Start a factory from the list, or from a project's Factory panel." else "No run is in this state")
                for (r in list) RunRow(r, now, project = true, phone = phone) { cb.onOpenRun(r) }
            }
        }
    }
}

/** A status chip (the web's ds-pill--edge fac-chip): the word and its mono count; the chosen one on --bg3. */
@Composable
private fun RunChip(word: String, n: Int, on: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.heightIn(min = DsDimens.HPill)
            .background(if (on) DsColors.Selected else DsColors.Bg2, DsDimens.ShapePill)
            .border(DsDimens.Hairline, if (on) DsColors.Line2 else DsColors.Line, DsDimens.ShapePill)
            .clickable(role = androidx.compose.ui.semantics.Role.Tab, onClick = onClick)
            .padding(horizontal = DsDimens.PillPadH + DsDimens.Hairline),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap),
    ) {
        Text(word, style = DsType.Pill.copy(color = if (on) DsColors.T1 else DsColors.T2))
        Text(n.toString(), style = DsType.Pill.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T3))
    }
}

// ─── Cleanup (today's screen, in a dialog; a sheet on the phone) ───

@Composable
private fun CleanupDialog(cleanup: Load<Cleanup>, cb: FactoriesCallbacks, onClose: () -> Unit) {
    DsDialog(onClose, "Cleanup") {
        CleanupBody(cleanup, cb, onClose)
    }
}

/** What the Cleanup dialog holds (also drawn on its own for pictures). */
@Composable
fun CleanupBody(cleanup: Load<Cleanup>, cb: FactoriesCallbacks = FactoriesCallbacks(), onClose: () -> Unit = {}) {
    when (cleanup) {
        is Load.Loading -> DsLoading(fill = false)
        is Load.Failed -> DsFailed(cleanup.message, onRetry = cb.onRetry)
        is Load.Ready -> {
            val picked = remember { mutableStateListOf<String>() }
            var days by remember(cleanup.value.autoDeleteDays) { mutableStateOf(cleanup.value.autoDeleteDays.toString()) }
            var confirm by remember { mutableStateOf(false) }
            Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                Text("Merging and discarding clean up after themselves. What is listed here was kept: stopped runs, kept branches, and folders no run knows about. Nothing is deleted unless you choose to.", style = DsType.Desc.copy(color = DsColors.T2))
                FlowRow(verticalArrangement = Arrangement.spacedBy(DsDimens.S1), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), itemVerticalAlignment = Alignment.CenterVertically) {
                    Text("Delete leftovers older than", style = DsType.Control)
                    DsSmallField(days, { v -> days = v.filter { it.isDigit() }.take(3); days.toIntOrNull()?.let(cb.onAutoDelete) }, Modifier.width(DsFactoriesDimens.DaysField), mono = true, keyboard = KeyboardOptions(keyboardType = KeyboardType.Number))
                    Text("days automatically (0 = never; never one with uncommitted work, never a kept branch)", style = DsType.Control)
                }
                if (cleanup.value.items.isEmpty()) DsNote("Nothing to clean up", Modifier.padding(vertical = DsDimens.S4))
                Column {
                    for (it in cleanup.value.items) CleanupRow(it, it.id in picked) { if (it.id in picked) picked.remove(it.id) else picked.add(it.id) }
                }
                Row(Modifier.fillMaxWidth().padding(top = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    DsButton("Close", onClose)
                    Spacer(Modifier.weight(1f))
                    DsButton("Delete selected", { confirm = true }, variant = DsButtonVariant.Danger, icon = "trash", enabled = picked.isNotEmpty())
                }
            }
            if (confirm) {
                val lose = cleanup.value.items.count { it.id in picked && uncommitted(it) > 0 }
                DsConfirmDialog(
                    "Delete ${picked.size} item${if (picked.size == 1) "" else "s"}?",
                    if (lose > 0) "$lose of them hold${if (lose == 1) "s" else ""} work that will be lost. This cannot be undone." else "This cannot be undone",
                    "Delete", { confirm = false; cb.onRemoveLeftovers(picked.toList()); picked.clear() }, { confirm = false }, danger = true, icon = "trash",
                )
            }
        }
    }
}

private fun uncommitted(c: CleanupItem): Int = when (val u = c.uncommitted) {
    is JsonPrimitive -> u.content.toIntOrNull() ?: if (u.content == "true") 1 else 0
    is JsonArray -> u.size
    else -> 0
}

private fun bytes(n: Long): String = when {
    n <= 0 -> "-"
    n < 1024 * 1024 -> "${n / 1024} KB"
    n < 1024L * 1024 * 1024 -> "%.1f MB".format(Locale.ROOT, n / 1048576.0)
    else -> "%.1f GB".format(Locale.ROOT, n / 1073741824.0)
}

@Composable
private fun CleanupRow(c: CleanupItem, picked: Boolean, onToggle: () -> Unit) {
    Row(
        Modifier.fillMaxWidth()
            .drawBehind { val h = DsDimens.Hairline.toPx(); drawLine(DsColors.Line, Offset(0f, h / 2), Offset(size.width, h / 2), h) }
            .clickable(onClick = onToggle).padding(vertical = DsDimens.S3),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        DsCheckbox(picked, { onToggle() })
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
            Text(when (c.kind) { "branch" -> "Kept branch ${c.branch}"; "orphan" -> "Unknown worktree folder"; else -> "Worktree of a ${c.status.ifEmpty { "finished" }} run" }, style = DsType.Label)
            Text(listOf(c.project, c.factoryName, c.path).filter { it.isNotEmpty() }.joinToString(" · "), style = DsType.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (c.why.isNotEmpty()) Text(c.why, style = DsType.Meta.copy(color = DsColors.T2))
            val u = uncommitted(c)
            if (u > 0) Text("$u uncommitted change${if (u == 1) "" else "s"} in it: deleting loses them", style = DsType.Meta.copy(color = DsColors.Warn))
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(if (c.kind == "branch") "-" else bytes(c.bytes), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2))
            Text("${c.ageMs / 86_400_000}d", style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2))
        }
    }
}

// ═══ One factory ═══

/** Whether a factory can run: Ready (--ok), else "Draft · N to fix" (--warn). The list's row and the editor's read view. */
@Composable
internal fun FactoryReadyPill(ok: Boolean, errors: Int) {
    if (ok) DsPill("Ready", edge = true, icon = "check", color = DsColors.Ok) else DsPill("Draft · $errors to fix", edge = true, icon = "alert-triangle", color = DsColors.Warn)
}

// ═══ Start a run (3.8): the list's first column, and a full-screen sheet ═══

/** A file chosen for the change request, uploaded when the run starts. */
data class StartFile(val name: String, val size: Long, val image: Boolean, val open: (() -> java.io.InputStream)? = null)

@Stable
class StartForm(factoryId: String?, project: String?) {
    var factoryId by mutableStateOf(factoryId.orEmpty())
    var project by mutableStateOf(project.orEmpty())
    var title by mutableStateOf("")
    val sections = mutableStateMapOf<String, String>()
    var mergeMode by mutableStateOf("")
    var error by mutableStateOf<String?>(null)
    /** The server's list under an error ("errors"), five at most. */
    var errorLines by mutableStateOf<List<String>>(emptyList())
    val files = mutableStateListOf<StartFile>()
    /** Skills the factory names that the project lacks: Start anyway. */
    var missingSkills by mutableStateOf<List<String>>(emptyList())
    /** "Uploading 1 of 3…", "Starting…" while it starts. */
    var progress by mutableStateOf<String?>(null)
    /** Recover by itself, as just changed here (by factory), until the list says so too. */
    val autoRecover = mutableStateMapOf<String, Boolean>()

    /** Anything typed or attached (Clear form asks first). */
    val any get() = title.isNotBlank() || sections.values.any { it.isNotBlank() } || files.isNotEmpty()

    /** Another factory: this one's change request is kept as its draft; the other's draft comes back (else what matches stays). */
    fun pick(id: String) {
        if (id == factoryId) return
        if (factoryId.isNotEmpty()) StartDrafts.put(factoryId, title, sections.toMap())
        factoryId = id
        StartDrafts.get(id)?.let { (t, s) -> title = t; sections.clear(); sections.putAll(s) }
        error = null; errorLines = emptyList(); missingSkills = emptyList()
    }

    fun clearCr() { title = ""; sections.clear(); files.clear(); error = null; errorLines = emptyList(); missingSkills = emptyList() }

    fun addFiles(list: List<StartFile>) {
        for (f in list) {
            if (files.size >= MAX_ATTACH) { error = "Up to $MAX_ATTACH attachments"; break }
            if (f.size > MAX_BYTES) { error = "${f.name} is over 25 MB"; continue }
            files += f
        }
    }

    companion object {
        const val MAX_ATTACH = 10
        const val MAX_BYTES = 25L * 1024 * 1024
        private val IMAGE = Regex("\\.(png|jpe?g|gif|webp|heic|heif|bmp|svg)$", RegexOption.IGNORE_CASE)
        fun isImage(name: String) = IMAGE.containsMatchIn(name)
    }
}

/** The change request typed so far, per factory (the web keeps it in localStorage; here in the app's preferences). */
internal object StartDrafts {
    private val mem = mutableMapOf<String, Pair<String, Map<String, String>>>()
    private var prefs: android.content.SharedPreferences? = null
    fun bind(ctx: android.content.Context) { if (prefs == null) prefs = ctx.getSharedPreferences("factory-drafts", android.content.Context.MODE_PRIVATE) }
    fun get(id: String): Pair<String, Map<String, String>>? = mem[id] ?: prefs?.getString(id, null)?.let { s ->
        runCatching {
            val o = CrundiJson.parseToJsonElement(s) as JsonObject
            (o.str("title").orEmpty()) to ((o["sections"] as? JsonObject)?.mapValues { (it.value as? JsonPrimitive)?.content.orEmpty() }.orEmpty())
        }.getOrNull()
    }
    fun put(id: String, title: String, sections: Map<String, String>) {
        if (title.isBlank() && sections.values.all { it.isBlank() }) { drop(id); return }
        mem[id] = title to sections
        prefs?.edit()?.putString(id, JsonObject(mapOf("title" to JsonPrimitive(title), "sections" to JsonObject(sections.mapValues { JsonPrimitive(it.value) }))).toString())?.apply()
    }
    fun drop(id: String) { mem.remove(id); prefs?.edit()?.remove(id)?.apply() }
}

/** What the start form does. */
@Stable
class StartCallbacks(
    val onStart: () -> Unit = {},
    val onStartAnyway: () -> Unit = {},
    val onAttach: () -> Unit = {},
    val onRemoveFile: (Int) -> Unit = {},
    val onClear: () -> Unit = {},
    val onPickFactory: (String) -> Unit = {},
    val onPickProject: (String) -> Unit = {},
    /** Recover by itself changed (saved into the factory); null where it cannot be. */
    val onAutoRecover: ((Boolean) -> Unit)? = null,
    val onOpenRun: (String) -> Unit = {},
)

/** Everything the start form draws from, besides its [StartForm]. */
class StartUi(val factories: List<FactorySummary>, val projects: List<String>, val precheck: RunPrecheck?, val busy: Boolean, val cb: StartCallbacks)

/**
 * The start form's work, shared by the list's column and the full-screen sheet: the precheck of the project, the
 * draft per factory, the files picked, the factory's secrets one PIN at a time (Skip leaves one locked), the uploads
 * ("Uploading 1 of 3…"), the start, and what a refusal says (a secret's PIN again, Start anyway for missing skills,
 * the field to fill). Recover by itself is saved into the factory as it is changed.
 */
@Composable
fun StartHost(
    form: StartForm, factories: Load<List<FactorySummary>>, onStarted: (FactoryRun) -> Unit, onOpenRun: (String) -> Unit, onChanged: () -> Unit = {},
    content: @Composable (StartUi) -> Unit,
) {
    val services = LocalAppServices.current
    val api = services.api
    val shell by services.shell.state.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var precheck by remember { mutableStateOf<RunPrecheck?>(null) }
    var busy by remember { mutableStateOf(false) }
    var unlocking by remember { mutableStateOf<List<Secret>?>(null) }
    var heldPins by remember { mutableStateOf<Map<String, String>?>(null) }
    var anyway by remember { mutableStateOf(false) }
    var clearing by remember { mutableStateOf(false) }
    val list = factories.valueOrNull.orEmpty()
    LaunchedEffect(Unit) {
        StartDrafts.bind(ctx)
        if (form.title.isBlank() && form.factoryId.isNotEmpty()) StartDrafts.get(form.factoryId)?.let { (t, s) -> form.title = t; form.sections.putAll(s) }
    }
    LaunchedEffect(shell.currentProject, shell.projects) { if (form.project.isEmpty()) form.project = shell.currentProject ?: shell.projects.firstOrNull()?.alias.orEmpty() }
    LaunchedEffect(list) {
        if (list.isEmpty()) return@LaunchedEffect
        if (form.factoryId.isEmpty() || list.none { it.id == form.factoryId && it.runnable }) list.firstOrNull { it.runnable }?.id?.let { form.pick(it) }
    }
    LaunchedEffect(form.project) { precheck = null; if (form.project.isNotEmpty()) precheck = runCatching { api.factories.precheck(form.project) }.getOrNull() }
    // The draft, a moment after typing stops.
    LaunchedEffect(form) {
        snapshotFlow { Triple(form.factoryId, form.title, form.sections.toMap()) }.collectLatest { (id, t, s) -> delay(250); if (id.isNotEmpty()) StartDrafts.put(id, t, s) }
    }
    val pickFiles = rememberFilePicker { picked -> form.error = null; form.addFiles(picked.map { StartFile(it.name, it.size, StartForm.isImage(it.name), it.open) }) }
    fun current() = list.firstOrNull { it.id == form.factoryId }
    suspend fun startWith(f: FactorySummary, pins: Map<String, String>?, ignoreSkills: Boolean) {
        busy = true
        form.error = null; form.errorLines = emptyList(); form.missingSkills = emptyList()
        try {
            val attachments = mutableListOf<Pair<String, String>>()
            for ((i, file) in form.files.toList().withIndex()) {
                form.progress = "Uploading ${i + 1} of ${form.files.size}…"
                val open = file.open ?: throw ApiException(0, "${file.name} could not be read")
                val a = try { api.chats.attach(form.project, file.name, file.size, null, open) } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    form.error = "Could not upload ${file.name}: " + errorText(e); return
                }
                attachments += a.path to file.name
            }
            form.progress = "Starting…"
            val run = api.factories.start(form.project, f.id, form.title.trim(), form.sections.filterValues { it.isNotBlank() }, attachments, mergeMode = form.mergeMode.ifEmpty { null }, ignoreMissingSkills = ignoreSkills, secretPins = pins)
            heldPins = null
            StartDrafts.drop(f.id)
            form.clearCr()
            onStarted(run)
        } catch (e: ApiException) {
            val body = e.body
            val missing = (body?.get("missingSkills") as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.content }
            when {
                body?.str("field") == "secrets" -> { heldPins = null; form.error = FactoryWords.sentence(e.message.ifBlank { "A secret could not be unlocked" }) + " Press Start to type it again." }
                !missing.isNullOrEmpty() -> { heldPins = pins; form.missingSkills = missing }
                else -> {
                    form.error = errorText(e)
                    form.errorLines = (body?.get("errors") as? JsonArray)?.take(5)?.mapNotNull { (it as? JsonObject)?.str("message") }.orEmpty()
                }
            }
        } finally { busy = false; form.progress = null }
    }
    fun go(ignoreSkills: Boolean) {
        val f = current()
        form.error = when {
            form.project.isEmpty() -> "Pick a project"
            f == null -> "Pick a factory"
            form.title.isBlank() -> "Give the change request a title"
            else -> f.crTemplate.firstOrNull { it.required && form.sections[it.id].isNullOrBlank() }?.let { "Fill in “${it.label}”" }
        }
        if (form.error != null || f == null) return
        scope.launch {
            val held = if (ignoreSkills) heldPins else null
            if (held == null && FactorySecrets.supported(shell.capabilities) && f.secrets.isNotEmpty()) {
                val toUnlock = runCatching { FactorySecrets.toUnlock(f.secrets, api.secrets.list().secrets) }.getOrDefault(emptyList())
                if (toUnlock.isNotEmpty()) { anyway = ignoreSkills; unlocking = toUnlock; return@launch }
            }
            startWith(f, held, ignoreSkills)
        }
    }
    val cb = StartCallbacks(
        onStart = { go(false) },
        onStartAnyway = { go(true) },
        onAttach = pickFiles,
        onRemoveFile = { i -> if (i in form.files.indices) form.files.removeAt(i) },
        onClear = { if (form.any) clearing = true else form.clearCr() },
        onPickFactory = { form.pick(it) },
        onPickProject = { form.project = it },
        onAutoRecover = { want ->
            val f = current()
            if (f != null) {
                form.autoRecover[f.id] = want
                scope.launch {
                    try {
                        val d = api.factories.get(f.id)
                        api.factories.save(d.factory.copy(settings = d.factory.settings.copy(autoRecover = want)), d.raw)
                        onChanged()
                    } catch (e: ApiException) { form.autoRecover.remove(f.id); form.error = errorText(e) }
                }
            }
        },
        onOpenRun = onOpenRun,
    )
    content(StartUi(list, shell.projects.map { it.alias }, precheck, busy, cb))
    unlocking?.let { secrets ->
        SecretPinsDialog(secrets, check = { id, pin -> api.secrets.check(id, pin) }, api = api, offerUpgrade = mv.obitech.crundi.ui.operations.SecretLocks.CAP_UPGRADE in shell.capabilities) { pins ->
            unlocking = null
            val f = current()
            if (pins != null && f != null) { heldPins = pins; scope.launch { startWith(f, pins, anyway) } }
        }
    }
    if (clearing) DsConfirmDialog(
        "Clear the change request?", "The title, the sections and the attachments go. The factory stays chosen.", "Clear",
        { clearing = false; form.factoryId.takeIf { it.isNotEmpty() }?.let(StartDrafts::drop); form.clearCr() }, { clearing = false }, danger = true, icon = "x",
    )
}

private val MERGE = listOf("" to "As the factory says", "ask" to "Show me first, I decide", "auto" to "Merge automatically (with Undo)")

/**
 * The start form (3.2's first column, 3.8): the explanation; Project (when there is more than one) and Factory; the
 * change request (title, the factory's sections, Attach and its chips); Start from and When the work is done as
 * tiles; Recover by itself; what the precheck and the server said; then ([inline]) Clear form, Start a factory and
 * the closing note. The sheet puts Clear form and Start a factory in its foot.
 */
@Composable
fun StartFormBody(form: StartForm, ui: StartUi, inline: Boolean) {
    val f = ui.factories.firstOrNull { it.id == form.factoryId }
    val p = ui.precheck
    Column(Modifier.fillMaxWidth().testTag("fac-start"), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        Text("A factory is a team you designed: a Director, its departments and their people. It takes one change request to a merged result in its own worktree.", style = DsType.Desc.copy(color = DsColors.T2))
        if (ui.projects.size > 1) Column {
            DsFieldLabel("Project")
            DsSelect(form.project, ui.projects.map { DsOption(it, it, icon = "folder") }, ui.cb.onPickProject, Modifier.fillMaxWidth(), label = "Project", icon = "folder")
        }
        Column {
            DsFieldLabel("Factory")
            DsSelect(
                form.factoryId,
                ui.factories.map { x -> DsOption(x.id, x.name + if (x.runnable) "" else " (draft: ${x.errorCount} to fix)", description = peopleWords(x), enabled = x.runnable, icon = if (x.departments.isNullOrEmpty()) "factory" else "crown") },
                ui.cb.onPickFactory, Modifier.fillMaxWidth(), label = "Factory", note = deptWords(f), placeholder = if (ui.factories.isEmpty()) "No factories yet" else "",
                icon = "crown", iconTint = DsColors.Warn,
            )
        }
        Column(
            Modifier.fillMaxWidth().border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl).padding(DsDimens.S3),
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Column {
                Text("Change request", style = DsType.Label)
                Text("The Director gets all of it; every step gets the title, goal and the checks for done, and can open the rest", style = DsType.Meta.copy(color = DsColors.T2))
            }
            Column {
                DsRequiredLabel("Title", true)
                DsTextField(form.title, { form.title = it.take(120); form.error = null }, Modifier.fillMaxWidth(), placeholder = "One line: what should change")
            }
            for (s in f?.crTemplate.orEmpty()) Column {
                DsRequiredLabel(s.label, s.required)
                DsTextArea(
                    form.sections[s.id].orEmpty(), { form.sections[s.id] = it; form.error = null }, Modifier.fillMaxWidth(),
                    placeholder = s.hint + if (s.list && !s.hint.contains("per line", ignoreCase = true)) "\nOne per line" else "", minLines = if (s.list) 3 else 2,
                )
            }
            DsButton("Attach", ui.cb.onAttach, variant = DsButtonVariant.Ghost, small = true, icon = "paperclip")
            if (form.files.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                form.files.forEachIndexed { i, x -> DsFileChip(x.name, x.image, onRemove = { ui.cb.onRemoveFile(i) }) }
            }
            DsNote("Screenshots, mockups, specs, logs")
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsValueTile("Start from", if (p == null) AnnotatedString("…") else dsFigures("", p.branch), Modifier.weight(1f))
            Box(Modifier.weight(1f)) {
                var open by remember { mutableStateOf(false) }
                DsValueTile("When the work is done", AnnotatedString(MERGE.firstOrNull { it.first == form.mergeMode }?.second ?: MERGE[0].second), Modifier.fillMaxWidth(), onClick = { open = true })
                if (dsPhoneNow()) {
                    if (open) DsBottomSheet(onDismiss = { open = false }, title = "When the work is done") {
                        for ((k, w) in MERGE) DsSheetRow(null, w, { form.mergeMode = k; open = false }, ticked = form.mergeMode == k)
                    }
                } else DsMenu(open, { open = false }) {
                    for ((k, w) in MERGE) DsMenuItem(w, { form.mergeMode = k; open = false }, selected = form.mergeMode == k)
                }
            }
        }
        val canRecover = f?.autoRecover != null && ui.cb.onAutoRecover != null
        DsCheckbox(f?.let { form.autoRecover[it.id] ?: (it.autoRecover == true) } ?: false, { ui.cb.onAutoRecover?.invoke(it) }, label = "Recover by itself after a crash", enabled = canRecover)
        if (f != null && f.autoRecover == null) DsNote("This server does not support it here: set it in the factory's settings")
        p?.active?.let { a ->
            DsAlertLine(DsAlertTone.Warn, "A factory is already ${if (a.status == "crashed") "waiting to be recovered" else "running"} here (“${a.factoryName}”). One at a time per project.", actionLabel = "Open it", onAction = { ui.cb.onOpenRun(a.id) })
        }
        if (p != null && p.active == null && p.dirty) DsAlertLine(DsAlertTone.Warn, dsFigures("You have uncommitted changes. The run starts from the last commit on ", p.branch, ", so it will not see them."))
        form.error?.let { DsAlertLine(DsAlertTone.Bad, it) }
        for (l in form.errorLines) DsNote(l)
        if (form.missingSkills.isNotEmpty()) {
            val n = form.missingSkills.size
            DsAlertLine(
                DsAlertTone.Warn,
                "This factory names skill${if (n == 1) "" else "s"} the project does not have: ${form.missingSkills.joinToString(", ") { "/$it" }}. You can install ${if (n == 1) "it" else "them"} in Settings, under Skills, or start without.",
                actionLabel = "Start anyway", onAction = ui.cb.onStartAnyway, actionIcon = "play", actionBusy = ui.busy,
            )
        }
        if (inline) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) { DsButton("Clear form", ui.cb.onClear, variant = DsButtonVariant.Ghost, small = true) }
            StartGo(form, ui, f, Modifier.fillMaxWidth())
        }
        if (p != null && p.active == null && p.branch.isNotEmpty()) DsNote(
            dsFigures("The team works in its own worktree, on a new branch cut from ", p.branch, "; your checkout is not touched. The Director's chat opens in the workbench; nothing merges into ", p.branch, " until you approve, unless you choose otherwise above."),
            Modifier.padding(top = DsDimens.S1),
        )
    }
}

/** Start a factory: off while it starts, with no factory to run, or with a run already going here. */
@Composable
private fun StartGo(form: StartForm, ui: StartUi, f: FactorySummary?, modifier: Modifier) {
    val ok = !ui.busy && f != null && f.runnable && ui.precheck?.active == null && form.project.isNotEmpty()
    DsButton(form.progress ?: "Start a factory", ui.cb.onStart, modifier.testTag("fac-start-go"), variant = DsButtonVariant.Primary, icon = "play", enabled = ok, busy = ui.busy)
}

@Composable
fun StartRunRoute(factoryId: String) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val form = remember { StartForm(factoryId.ifEmpty { null }, null) }
    val factories = rememberLoader(Unit, events = arrayOf("factories")) { api.factories.list() }
    StartHost(form, factories.load, onStarted = { run -> nav.back(); nav.to(FactoryRoutes.run(run.id)) }, onOpenRun = { nav.to(FactoryRoutes.run(it)) }, onChanged = { factories.refresh() }) { ui ->
        StartRunScreen(form, factories.load, ui.projects, ui.precheck, ui.busy, onBack = { nav.back() }, callbacks = ui.cb)
    }
}

/** The start form as a full-screen sheet (the phone's Start a factory, a row's Start): the form, then Clear form and Start a factory at its foot. */
@Composable
fun StartRunScreen(
    form: StartForm,
    factories: Load<List<FactorySummary>>,
    projects: List<String>,
    precheck: RunPrecheck?,
    busy: Boolean = false,
    onBack: () -> Unit = {},
    onStart: () -> Unit = {},
    onOpenRun: (String) -> Unit = {},
    callbacks: StartCallbacks? = null,
) {
    val cb = callbacks ?: StartCallbacks(onStart = onStart, onOpenRun = onOpenRun)
    val ui = StartUi(factories.valueOrNull.orEmpty(), projects, precheck, busy, cb)
    SheetPage("Start a factory", onBack, foot = if (factories is Load.Ready) ({
        DsButton("Clear form", cb.onClear, variant = DsButtonVariant.Ghost)
        Spacer(Modifier.weight(1f))
        StartGo(form, ui, ui.factories.firstOrNull { it.id == form.factoryId }, Modifier)
    }) else null) {
        when (factories) {
            is Load.Loading -> DsLoading(fill = false)
            is Load.Failed -> DsFailed(factories.message, onRetry = null)
            is Load.Ready -> StartFormBody(form, ui, inline = false)
        }
    }
}

/**
 * A full-screen sheet (the shared dialog's phone form): its title and an x, the body scrolling (680 at most on a
 * wide screen, centred), and a foot with a hairline over it.
 */
@Composable
private fun SheetPage(title: String, onClose: () -> Unit, foot: (@Composable androidx.compose.foundation.layout.RowScope.() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize().background(DsColors.Bg0).imePadding()) {
        Row(
            Modifier.fillMaxWidth().height(DsDimens.HRow)
                .drawBehind { val h = DsDimens.Hairline.toPx(); drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h) }
                .padding(start = DsDimens.S4, end = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, style = DsType.DialogTitle, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            DsIconButton("x", "Close", onClose)
        }
        Box(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.widthIn(max = DsFactoriesDimens.FormMax).fillMaxWidth().padding(DsDimens.S4), content = content)
        }
        if (foot != null) Row(
            Modifier.fillMaxWidth()
                .drawBehind { val h = DsDimens.Hairline.toPx(); drawLine(DsColors.Line, Offset(0f, h / 2), Offset(size.width, h / 2), h) }
                .padding(horizontal = DsDimens.S4, vertical = DsDimens.S3),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            content = foot,
        )
    }
}

@Composable
internal fun ChipRow(options: List<Pair<String, String>>, value: String, enabled: (String) -> Boolean = { true }, onPick: (String) -> Unit) {
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05), verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
        for ((k, label) in options) RunChipChoice(label, k == value, enabled(k)) { onPick(k) }
    }
}

/** One of [ChipRow]'s choices: a pill with an edge, the chosen one on --bg3 in --t1. */
@Composable
private fun RunChipChoice(label: String, on: Boolean, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = DsDimens.HCtl)
            .background(if (on) DsColors.Selected else DsColors.Bg2, DsDimens.ShapeCtl)
            .border(DsDimens.Hairline, if (on) DsColors.Accent else DsColors.Line2, DsDimens.ShapeCtl)
            .clickable(enabled = enabled, role = androidx.compose.ui.semantics.Role.RadioButton, onClick = onClick)
            .padding(horizontal = DsDimens.S3),
        contentAlignment = Alignment.Center,
    ) { Text(label, style = DsType.Control.copy(color = if (!enabled) DsColors.T3 else if (on) DsColors.T1 else DsColors.T2)) }
}

// ═══ Trigger (3.8): the shared dialog's fields, grouped ═══

/** "Try it with a sample payload": what is typed and what Preview gave. */
@Stable
class TriggerPreviewState(sample: String = "", open: Boolean = false, result: TriggerPreview? = null) {
    var open by mutableStateOf(open)
    var sample by mutableStateOf(sample)
    var result by mutableStateOf(result)
    var error by mutableStateOf<String?>(null)
    var busy by mutableStateOf(false)
}

@Composable
fun TriggerEditRoute(id: String) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val shell by LocalAppServices.current.shell.state.collectAsStateWithLifecycle()
    val project = shell.currentProject.orEmpty()
    val scope = rememberCoroutineScope()
    var load by remember { mutableStateOf<Load<Pair<FactoryTrigger, List<FactorySummary>>>>(Load.Loading) }
    var message by remember { mutableStateOf<String?>(null) }
    var confirm by remember { mutableStateOf<String?>(null) }
    var hooksInData by remember { mutableStateOf(false) }
    val preview = remember { TriggerPreviewState() }
    LaunchedEffect(id) {
        load = try {
            val fs = api.factories.list()
            val all = if (id.isEmpty()) runCatching { api.factories.triggers(null) }.getOrDefault(emptyList()) else api.factories.triggers(null)
            hooksInData = Webhooks.inTriggers(all)
            val t = if (id.isEmpty()) FactoryTrigger(project = project.ifEmpty { shell.projects.firstOrNull()?.alias.orEmpty() }, factoryId = fs.firstOrNull { it.runnable }?.id.orEmpty(), kind = "kanban", kanban = TriggerKanban("todo"),
                cr = TriggerCr("{{card.title}}", mapOf("goal" to "{{card.description}}", "done" to "{{card.todos}}")))
            else all.firstOrNull { it.id == id } ?: throw ApiException(404, "This trigger is gone. It may have been deleted elsewhere.")
            Load.Ready(t to fs)
        } catch (e: ApiException) { Load.Failed(errorText(e)) }
    }
    fun act(block: suspend () -> Unit) = scope.launch { try { block() } catch (e: ApiException) { message = errorText(e) } }
    TriggerEditScreen(
        load, shell.serverHost, message,
        hooks = hooksInData || Webhooks.supported(shell),
        needsCards = NeedsCards.supported(shell.capabilities),
        onBack = { nav.back() },
        onSave = { t ->
            act {
                val saved = api.factories.saveTrigger(t)
                // A webhook trigger stays open, as on the web: its address only exists now.
                if (saved.kind == "webhook") { load = Load.Ready(saved to load.valueOrNull!!.second); message = "Saved" }
                else nav.back()
            }
        },
        onDelete = { confirm = "delete" },
        onRun = { t -> act { val r = api.factories.runTrigger(t.id); message = if (r.str("outcome") == "queued" || r.str("queued") != null) "Queued: a run is going in this project" else "Started" } },
        onRotate = { which -> confirm = which },
        onCopied = { message = it },
        projects = shell.projects.map { it.alias },
        preview = preview,
        onPreview = { t ->
            preview.error = null; preview.result = null
            val body = try { if (preview.sample.isBlank()) JsonObject(emptyMap()) else CrundiJson.parseToJsonElement(preview.sample) } catch (e: Exception) {
                preview.error = "That is not valid JSON: " + (e.message ?: "it does not read"); null
            }
            if (body != null) scope.launch {
                preview.busy = true
                try {
                    val r = api.factories.previewTrigger(t, JsonObject(mapOf("body" to body)))
                    if (r == null) preview.error = "This server does not support a preview" else preview.result = r
                } catch (e: ApiException) { preview.error = errorText(e) } finally { preview.busy = false }
            }
        },
    )
    val t = load.valueOrNull?.first
    val c = confirm
    if (c != null && t != null) when (c) {
        "delete" -> DsConfirmDialog("Delete “${t.name.ifBlank { "this trigger" }}”?", "It stops starting runs. Runs it already started are not touched.", "Delete", {
            confirm = null; act { api.factories.deleteTrigger(t.id); nav.back() }
        }, { confirm = null }, danger = true, icon = "trash")
        else -> DsConfirmDialog(
            if (c == "secret") "Make a new secret?" else "Make a new key?", if (c == "secret") "Calls signed with the old secret stop working" else "The old address stops working",
            if (c == "secret") "New secret" else "New key", { confirm = null; act { val nt = api.factories.rotateTrigger(t.id, c); load = Load.Ready(nt to load.valueOrNull!!.second) } }, { confirm = null }, icon = "refresh",
        )
    }
}

private val KANBAN_COLUMNS = listOf("backlog", "todo", "in_progress", "done")

/**
 * A trigger (3.8), grouped as the web's dialog: Name and factory; Start when (Kanban, Time, Webhook) and its fields;
 * Change request; When it runs (when done, if a run is going, start a run, On); the webhook's settings with "Try it
 * with a sample payload" and Preview; its address; What it did. Delete, Run now and Save at the foot.
 */
@Composable
fun TriggerEditScreen(
    load: Load<Pair<FactoryTrigger, List<FactorySummary>>>,
    serverHost: String = "",
    message: String? = null,
    /** The server has signed webhooks (Webhooks.supported, or the data shows it): Key or Signature, idempotency, Tell its Director. */
    hooks: Boolean = false,
    /** The server can hold a trigger back while a column is empty (NeedsCards.supported). */
    needsCards: Boolean = false,
    onBack: () -> Unit = {},
    onSave: (FactoryTrigger) -> Unit = {},
    onDelete: () -> Unit = {},
    onRun: (FactoryTrigger) -> Unit = {},
    /** Replace the key or ("secret") the secret; the caller confirms. */
    onRotate: (String) -> Unit = {},
    onCopied: (String) -> Unit = {},
    /** The projects a new trigger may go to (asked only when there is more than one). */
    projects: List<String> = emptyList(),
    preview: TriggerPreviewState = remember { TriggerPreviewState() },
    /** Preview the sample ([preview]); null: no Preview button. */
    onPreview: ((FactoryTrigger) -> Unit)? = null,
) {
    val ready = load.valueOrNull
    // Kept across a new key or secret: the address below reads the saved trigger, the fields keep what is typed.
    var t by remember(ready?.first?.id) { mutableStateOf(ready?.first ?: FactoryTrigger()) }
    // A factory that is gone (deleted, or no longer this server's) stays chosen in those words, and Save asks for another.
    val gone = t.factoryId.isNotEmpty() && ready?.second?.none { it.id == t.factoryId } == true
    var pickAnother by remember(ready?.first?.id) { mutableStateOf(false) }
    val saved = ready?.first
    val isNew = saved == null || saved.id.isEmpty()
    SheetPage(if (isNew) "New trigger" else "Trigger", onBack, foot = if (ready == null) null else ({
        if (!isNew) DsButton("Delete", onDelete, variant = DsButtonVariant.GhostDanger, icon = "trash")
        Spacer(Modifier.weight(1f))
        if (!isNew) DsButton("Run now", { onRun(t) }, icon = "play")
        DsButton("Save", { if (gone) pickAnother = true else onSave(t) }, variant = DsButtonVariant.Primary, icon = "check", enabled = t.factoryId.isNotEmpty())
    })) {
        when (load) {
            is Load.Loading -> DsLoading(fill = false)
            is Load.Failed -> DsFailed(load.message, onRetry = null)
            is Load.Ready -> Column(Modifier.fillMaxWidth().testTag("fac-trigger"), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                val factories = load.value.second
                message?.let { DsAlertLine(DsAlertTone.Info, it) }
                Group("Name and factory")
                Field("Name") { DsTextField(t.name, { t = t.copy(name = it) }, Modifier.fillMaxWidth(), placeholder = "Cards to the team") }
                Field("Factory") {
                    DsSelect(
                        t.factoryId, (if (gone) listOf(DsOption(t.factoryId, FactoryWords.NO_LONGER_THERE)) else emptyList()) + factories.filter { it.runnable || it.id == t.factoryId }.map { DsOption(it.id, it.name, icon = if (it.departments.isNullOrEmpty()) "factory" else "crown") },
                        { t = t.copy(factoryId = it) }, Modifier.fillMaxWidth(), label = "Factory", icon = "crown", iconTint = DsColors.Warn,
                    )
                    if (gone && pickAnother) DsFieldError(FactoryWords.PICK_ANOTHER)
                }
                if (isNew && projects.size > 1) Field("Project") { DsSelect(t.project, projects.map { DsOption(it, it, icon = "folder") }, { t = t.copy(project = it) }, Modifier.fillMaxWidth(), label = "Project", icon = "folder") }

                Group("Start when")
                val kinds = listOf("kanban", "schedule", "webhook")
                DsSegmented(listOf("Kanban", "Time", "Webhook"), kinds.indexOf(t.kind).coerceAtLeast(0), { i ->
                    val k = kinds[i]
                    var n = t.copy(kind = k, schedule = t.schedule ?: TriggerSchedule().takeIf { k == "schedule" }, kanban = t.kanban ?: TriggerKanban("todo").takeIf { k == "kanban" })
                    // Away from kanban, card placeholders would come out empty.
                    if (k != "kanban") n = n.copy(cr = TriggerCr(if (n.cr.title.contains("{{card.")) "" else n.cr.title, n.cr.sections.mapValues { (_, v) -> if (v.contains("{{card.")) "" else v }))
                    else if (n.cr.title.isEmpty()) n = n.copy(cr = n.cr.copy(title = "{{card.title}}"))
                    // New webhook triggers default to telling the running Director, as on the web.
                    if (hooks && k == "webhook" && isNew && n.ifBusy == "queue") n = n.copy(ifBusy = "manager")
                    t = n
                }, icons = listOf("kanban", "calendar", "link"))
                when (t.kind) {
                    "schedule" -> {
                        val s = t.schedule ?: TriggerSchedule()
                        Field("At (this server's time)") { DsSmallField(s.at, { t = t.copy(schedule = s.copy(at = it.take(5))) }, Modifier.width(DsFactoriesDimens.DaysField * 2), mono = true, leading = "clock") }
                        Field("On (none = every day)") {
                            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                                for ((i, d) in listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat").withIndex()) RunChipChoice(d, i in s.days, true) {
                                    t = t.copy(schedule = s.copy(days = if (i in s.days) s.days - i else (s.days + i).sorted()))
                                }
                            }
                        }
                    }
                    "kanban" -> Field("Column") {
                        DsSelect(t.kanban?.status.orEmpty(), KANBAN_COLUMNS.map { DsOption(it, kanbanTitle(it), icon = "kanban") }, { t = t.copy(kanban = TriggerKanban(it)) }, Modifier.fillMaxWidth(), label = "Column")
                    }
                }

                Group("Change request")
                DsNote(
                    "Filled in when it fires. Placeholders: " + when (t.kind) {
                        "kanban" -> "{{card.title}}, {{card.description}}, {{card.todos}} (one per line), {{date}}"
                        // {{body.x}} is the old name; servers before 1.21.1 know only it.
                        "webhook" -> if (hooks) "{{payload.some.field}}, {{payload.alerts.0.labels.alertname}} (arrays by index), {{payload}} (all of it), {{headers.name}}, {{date}}" else "{{body.x}}, {{body}}, {{date}}"
                        else -> "{{date}}, {{time}}"
                    } + ". " + if (hooks && t.kind == "webhook") "Anything a call does not have comes out empty and never stops it; the Director gets the full request as well." else "Only the title has to come out filled; the Director asks you about anything missing.",
                )
                Column {
                    DsRequiredLabel("Title", true)
                    DsTextField(t.cr.title, { t = t.copy(cr = t.cr.copy(title = it)) }, Modifier.fillMaxWidth())
                }
                val tpl = factories.firstOrNull { it.id == t.factoryId }?.crTemplate.orEmpty()
                for (s in tpl) Field(s.label) {
                    DsTextArea(t.cr.sections[s.id].orEmpty(), { v -> t = t.copy(cr = t.cr.copy(sections = t.cr.sections + (s.id to v))) }, Modifier.fillMaxWidth(), placeholder = s.hint, minLines = 2, mono = true)
                }

                Group("When it runs")
                Field("When the work is done") { DsSelect(t.mergeMode, MERGE.map { DsOption(it.first, it.second) }, { t = t.copy(mergeMode = it) }, Modifier.fillMaxWidth(), label = "When the work is done") }
                Field("If a run is already going") {
                    DsSelect(
                        t.ifBusy,
                        (if (hooks || t.ifBusy == "manager") listOf(DsOption("manager", "Tell its Director (a run of the same factory)")) else emptyList()) + listOf(DsOption("queue", "Wait its turn, then start"), DsOption("skip", "Skip it")),
                        { t = t.copy(ifBusy = it) }, Modifier.fillMaxWidth(), label = "If a run is already going",
                    )
                }
                if (t.ifBusy == "manager") DsNote("A call that arrives while a run of this factory is going goes to its Director as a message, marked mid-run, with the whole request; it decides whether it needs acting on. A run of another factory: it waits its turn.")
                if (needsCards) Field("Start a run") {
                    DsSelect(t.needsCards.orEmpty(), listOf(DsOption("", "Always")) + KANBAN_COLUMNS.map { DsOption(it, "Only if ${kanbanTitle(it)} has a card") }, { t = t.copy(needsCards = it) }, Modifier.fillMaxWidth(), label = "Start a run")
                }
                Row(Modifier.fillMaxWidth().padding(top = DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
                    Text("On", style = DsType.Control, modifier = Modifier.weight(1f))
                    DsSwitch(t.enabled, { t = t.copy(enabled = it) }, "On")
                }

                if (t.kind == "webhook" && hooks) {
                    Group("Webhook")
                    DsNote("A public address, so every call must prove it is from you: the key, or a signature made with the secret. Calls are answered at once; the change request above is filled from the call's JSON.")
                    HookAuthFields(Webhooks.filled(t.webhook), { h -> t = t.copy(webhook = TriggerHooks.edited(t.webhook, h)) }, trigger = true) { DsFieldLabel(it) }
                    DsSectionHead("Try it with a sample payload", folded = !preview.open, onToggle = { preview.open = !preview.open })
                    if (preview.open) {
                        Field("Payload (JSON)") { DsTextArea(preview.sample, { preview.sample = it }, Modifier.fillMaxWidth(), placeholder = "{\"messageId\": \"a1\", \"message\": \"CPU above 90% on web-1\"}", minLines = 4, mono = true) }
                        if (onPreview != null) DsButton("Preview", { onPreview(t) }, small = true, icon = "play", busy = preview.busy)
                        preview.error?.let { DsAlertLine(DsAlertTone.Bad, it) }
                        preview.result?.let { PreviewOut(it, t.webhook?.idempotency.orEmpty().isNotBlank()) }
                    }
                }
                if (t.kind == "webhook") {
                    Group("Its address")
                    if (saved == null || isNew || saved.kind != "webhook" || saved.webhook?.key.isNullOrEmpty()) DsNote("Save the trigger to get its webhook address")
                    else if (hooks) {
                        val sh = Webhooks.filled(saved.webhook)
                        HookAddress(Webhooks.triggerUrl(serverHost, saved.id, sh), sh, { DsFieldLabel(it) }, onRotate, onCopied, trigger = true)
                        if (saved.seenCount > 0) DsNote("${saved.seenCount} idempotency key${if (saved.seenCount == 1) "" else "s"} remembered (30 days)")
                    } else {
                        DsFieldLabel("Webhook URL (POST, JSON body)")
                        mv.obitech.crundi.ui.ds.DsCodeBlock("https://$serverHost/api/factory-hook/trigger/${saved.id}?key=${saved.webhook?.key.orEmpty()}")
                        DsButton("New key", { onRotate("key") }, variant = DsButtonVariant.Ghost, small = true, icon = "refresh")
                    }
                }
                if (t.history.isNotEmpty()) {
                    var histOpen by remember { mutableStateOf(false) }
                    DsSectionHead("What it did", Modifier.padding(top = DsDimens.S3), count = t.history.size.toString(), folded = !histOpen, onToggle = { histOpen = !histOpen })
                    if (histOpen) for (h in t.history) Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                        Text(FactoryRunRows.whenWords(jsonMs(h.at)), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T3))
                        Text(h.outcome + (if (h.source.isNotEmpty()) ", ${h.source}" else "") + (h.title?.let { ": $it" } ?: "") + (h.note?.let { " ($it)" } ?: ""), style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.weight(1f))
                    }
                }
                Spacer(Modifier.height(DsDimens.S4))
            }
        }
    }
}

/** A group's head in the trigger form (the web's ds-sect over fac-grp). */
@Composable
private fun Group(title: String) = DsSectionHead(title, Modifier.padding(top = DsDimens.S3))

@Composable
private fun Field(label: String, content: @Composable () -> Unit) = Column(Modifier.fillMaxWidth()) { DsFieldLabel(label); content() }

/** What Preview made of the sample: the title, each section, the idempotency key, what the payload lacks. */
@Composable
private fun PreviewOut(c: TriggerPreview, idemSet: Boolean) {
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl).padding(DsDimens.S3).testTag("fac-preview"),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        Text(c.title, style = DsType.Label)
        for ((k, v) in c.sections) Text(buildAnnotatedString { withStyle(SpanStyle(color = DsColors.T3)) { append("$k: ") }; append(v) }, style = DsType.Meta.copy(color = DsColors.T1))
        Text(if (c.idem.isNotEmpty()) dsFigures("Idempotency key: ", c.idem) else AnnotatedString("Idempotency key: none in this call" + if (idemSet) ", so repeats cannot be told apart" else ""), style = DsType.Meta.copy(color = DsColors.T2))
        val miss = c.missing + c.idemMissing
        if (miss.isNotEmpty()) Text(
            buildAnnotatedString {
                append("Not in this payload (left empty, never an error): ")
                miss.forEachIndexed { i, m -> if (i > 0) append(" "); withStyle(SpanStyle(fontFamily = DsType.Mono)) { append("{{$m}}") } }
            },
            style = DsType.Meta.copy(color = DsColors.T2),
        )
        Text("The Director also gets the whole request (headers, query, body) as a file", style = DsType.Meta.copy(color = DsColors.T3))
    }
}

// ═══ Run diff ═══

@Composable
fun RunDiffRoute(id: String) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val loader = rememberLoader(id) { api.factories.diff(id) }
    Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        DsScreenBar(crumbs = { DsBreadcrumb(listOf(DsCrumb("Run", onClick = { nav.back() }), DsCrumb("The run's changes")), icon = "factory") }, actions = { DsIconButton("x", "Close", { nav.back() }) })
        when (val l = loader.load) {
            is Load.Loading -> DsLoading()
            is Load.Failed -> DsFailed(l.message, onRetry = { loader.refresh() })
            is Load.Ready -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                if (l.value.truncated) DsAlertLine(DsAlertTone.Warn, "The diff is long; this is the start of it")
                if (l.value.diff.isBlank()) DsEmpty("No changes", fill = false) else DiffText(l.value.diff)
            }
        }
    }
}

/** A diff in mono: added lines in --ok, removed in --bad, the file and hunk heads in --t3. */
@Composable
private fun DiffText(diff: String) {
    val text = remember(diff) {
        buildAnnotatedString {
            diff.replace("\r\n", "\n").lines().forEachIndexed { i, l ->
                if (i > 0) append("\n")
                val colour = when {
                    l.startsWith("+++") || l.startsWith("---") || l.startsWith("diff ") || l.startsWith("index ") || l.startsWith("@@") -> DsColors.T3
                    l.startsWith("+") -> DsColors.Ok
                    l.startsWith("-") -> DsColors.Bad
                    else -> DsColors.T2
                }
                withStyle(SpanStyle(color = colour)) { append(l) }
            }
        }
    }
    Box(Modifier.fillMaxWidth().background(DsColors.Bg1, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl).horizontalScroll(rememberScrollState())) {
        Text(text, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono), softWrap = false, modifier = Modifier.padding(DsDimens.S3))
    }
}

/** A trigger's webhook settings as the editor changes them. */
object TriggerHooks {
    /** [edited]'s fields over what the server sent, keeping the key and secret it sent. */
    fun edited(sent: HookSettings?, edited: HookSettings) = (sent ?: HookSettings()).copy(
        auth = edited.auth, signatureHeader = edited.signatureHeader, timestampHeader = edited.timestampHeader, idempotency = edited.idempotency,
    )
}
