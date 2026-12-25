package mv.obitech.crundi.ui.planning

import mv.obitech.crundi.ui.ds.DsLeaveAsk
import mv.obitech.crundi.ui.ds.DsCrumb
import mv.obitech.crundi.ui.ds.DsBreadcrumb
import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.HookSettings
import mv.obitech.crundi.api.model.KanbanBoard
import mv.obitech.crundi.api.model.Schedule
import mv.obitech.crundi.api.model.ScheduleAction
import mv.obitech.crundi.api.model.ScheduleCondition
import mv.obitech.crundi.api.model.ScheduleServiceChoice
import mv.obitech.crundi.api.model.ScheduleWhen
import mv.obitech.crundi.api.model.Schedules
import mv.obitech.crundi.ui.chats.ChatDays
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListPage
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsNote
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPageWidth
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSegmentedToggles
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.DsWhen
import mv.obitech.crundi.ui.ds.DsWhenField
import mv.obitech.crundi.ui.ds.DsWhenKind
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * The Schedule tab on the design system (docs/build/redesign-7c.md, 3.5; the web's crundi-schedule.js, whose words
 * these are): the list of schedules, each a row with its dot, its name, when it runs in words with its conditions,
 * what it does and its prompt's first line, when it last ran, its switch and "…"; and the editor, a page over the
 * list with Save in its foot, Back being Cancel (it asks when something changed). Still once drawn: nothing ticks.
 */

object ScheduleRoutes {
    const val EDIT = "schedules/edit?id={id}"
    fun edit(id: String?) = "schedules/edit?id=" + java.net.URLEncoder.encode(id.orEmpty(), "UTF-8")
}

/** The tab's own sizes, the web's schedule.css on the design system's steps. */
object SchDimens {
    /** Between the fields of a part (the parts themselves are the page's 24 apart). */
    val FieldGap = DsDimens.S4
    /** Between a part's head and its fields. */
    val HeadGap = DsDimens.S2
    /** Between a field and its note; between the two fields of a pair (Model and Effort, Date and Time). */
    val NoteGap = DsDimens.S1
    val PairGap = DsDimens.S3
    /** The bar's project filter, wide and on the phone. */
    val FilterW = 220.dp
    val FilterWPhone = 160.dp
    /** A row's project tag at most, wide and on the phone. */
    val TagMax = 120.dp
    val TagMaxPhone = 72.dp
    /** A condition: its name's column (a line of its own on the phone), a select at least, its number. */
    val CondNameW = 112.dp
    val CondSelectMin = 120.dp
    val CondWideMin = 160.dp
    val NumberW = 96.dp
    /** A condition row's padding inside its card: 8 round it, 12 before its name. */
    val CondPadStart = DsDimens.S3
    val CondPad = DsDimens.S2
}

private val DAY_SHORT = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")
private val DAY_LONG = listOf("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
/** The week as the web's Schedule shows it: Monday first. */
private val WEEK = listOf(1, 2, 3, 4, 5, 6, 0)
private val DAY_TERSE = listOf("Su", "Mo", "Tu", "We", "Th", "Fr", "Sa")
val SCHED_MODELS = listOf("", "opus", "sonnet", "haiku", "fable", "mythos")
val SCHED_EFFORTS = listOf("", "low", "medium", "high", "xhigh", "max")

/** The desktop's terse "when": "Daily 09:00", "Mo,We,Fr 09:00", "2026-10-25 23:00", "When called". */
fun whenSummary(w: ScheduleWhen?): String {
    if (w?.mode == "webhook") return "When called"
    if (w == null || w.time.isBlank()) return "no time set"
    if (w.mode == "once") return "${w.date.ifBlank { "(no date)" }} ${w.time}"
    if (w.days.isEmpty()) return "no days · ${w.time}"
    if (w.days.toSet().size >= 7) return "Daily ${w.time}"
    return w.days.sorted().distinct().joinToString(",") { DAY_TERSE.getOrElse(it) { "?" } } + " " + w.time
}

/**
 * When a schedule runs, in the web's words (whenWords): "Every weekday at 09:00", "Mon, Wed, Fri at 09:00", "Weekends
 * at 09:00", "Every Monday at 09:00", "Every day at 08:00", "Once, Thu 24 Dec 2026 at 23:00", "When called".
 */
fun scheduleWhenWords(w: ScheduleWhen?): String {
    if (w?.mode == "webhook") return "When called"
    if (w == null || w.time.isBlank()) return "No time set"
    if (w.mode == "once") return DsWhen.day(DsWhenKind.Date, w.date).let { if (it.isEmpty()) "Once, no date set" else "Once, $it at ${w.time}" }
    val days = w.days.filter { it in 0..6 }.toSortedSet()
    val at = " at ${w.time}"
    return when {
        days.isEmpty() -> "No days chosen"
        days.size == 7 -> "Every day$at"
        days == sortedSetOf(1, 2, 3, 4, 5) -> "Every weekday$at"
        days == sortedSetOf(0, 6) -> "Weekends$at"
        days.size == 1 -> "Every ${DAY_LONG[days.first()]}$at"
        else -> WEEK.filter { it in days }.joinToString(", ") { DAY_SHORT[it] } + at
    }
}

/** What a schedule does, in the web's words (doesWords): "Agent · opus · high effort", "Background chat · one ongoing chat", "Runs npm test", "Starts web if it is stopped". */
fun scheduleDoesWords(a: ScheduleAction, services: List<ScheduleServiceChoice> = emptyList()): String = when (a.kind) {
    "agent" -> listOf(
        "Agent", a.model, if (a.effort.isNotEmpty()) "${a.effort} effort" else "", if (a.mode == "skip") "skips permissions" else "",
        when (a.session) { "continue" -> "continues the last session"; "resume" -> "resumes ${a.sessionId.take(8).ifEmpty { "a session" }}"; else -> "" },
    ).filter { it.isNotEmpty() }.joinToString(" · ")
    "chat" -> listOf("Background chat", a.model, if (a.effort.isNotEmpty()) "${a.effort} effort" else "", if (a.mode == "skip") "skips permissions" else "", if (a.session == "resume") "one ongoing chat" else "")
        .filter { it.isNotEmpty() }.joinToString(" · ")
    "command" -> "Runs " + a.command.ifEmpty { "a command" }
    "service" -> {
        val name = services.firstOrNull { it.key == a.serviceKey }?.name?.ifEmpty { null } ?: a.serviceKey.substringAfterLast(':').ifEmpty { "a service" }
        when (a.op) { "stop" -> "Stops $name if it is running"; "toggle" -> "Starts or stops $name"; else -> "Starts $name if it is stopped" }
    }
    else -> a.kind
}

/** A condition in the web's words (condWords): "5h usage below 80%", "open terminals at 0", "a card is done". */
fun conditionSummary(c: ScheduleCondition, board: KanbanBoard? = null): String {
    val op = when (c.op) { "above" -> "above"; "equal" -> "at"; else -> "below" }
    return when (c.type) {
        "usage" -> "${if (c.metric == "week") "weekly" else "5h"} usage $op ${c.value.toInt()}%"
        "terminals" -> "open terminals $op ${c.value.toInt()}"
        "kanban" -> if (c.todoId.isNotEmpty()) "a subtask is ${c.status.ifEmpty { "done" }}" else if (c.status.isEmpty()) "a card, no status chosen" else "a card is " + kanbanTitle(c.status).lowercase()
        else -> ""
    }
}

/** When it runs with its conditions: "Every weekday at 09:00, if 5h usage below 50% and open terminals below 1". */
fun scheduleWhenLine(s: Schedule): String {
    val conds = s.conditions.filter { it.type != "time" }.map { conditionSummary(it) }.filter { it.isNotEmpty() }
    return scheduleWhenWords(s.`when`) + if (conds.isEmpty()) "" else ", if " + conds.joinToString(" and ")
}

/** "Ran 07:05" today, else "Ran Yesterday", "Ran Monday", "Ran Mon 14 Dec"; the time in mono. Empty when it never ran. */
fun scheduleRanWords(lastRun: String?, now: Long = System.currentTimeMillis()): AnnotatedString {
    val at = parseInstant(lastRun)?.toEpochMilli() ?: return AnnotatedString("")
    val day = ChatDays.label(at, now)
    // "Ran yesterday": the word is not a name, so it takes no capital after "Ran" (UAT 7c, part 5).
    if (day != "Today") return AnnotatedString("Ran " + if (day == "Yesterday") "yesterday" else day)
    return dsFigures("Ran ", java.time.format.DateTimeFormatter.ofPattern("HH:mm").withZone(java.time.ZoneId.systemDefault()).format(java.time.Instant.ofEpochMilli(at)))
}

/** The first line of a prompt, for the row. */
fun promptLine(p: String): String = p.lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() }.orEmpty()

// ═══ List ═══

@Stable
class SchedulesCallbacks(
    val onAdd: () -> Unit = {},
    val onEdit: (Schedule) -> Unit = {},
    val onToggle: (Schedule) -> Unit = {},
    val onDelete: (Schedule) -> Unit = {},
    val onRetry: () -> Unit = {},
)

@Composable
fun SchedulesRoute() {
    val app = LocalAppServices.current
    val api = app.api
    val nav = LocalNavigator.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val project = shell.currentProject
    var thisProject by rememberSaveable { mutableStateOf(true) }
    val filter = if (thisProject) project else null
    val loader = rememberLoader(filter, events = arrayOf("schedule")) { api.schedules.list(filter) }
    val actions = rememberActions { loader.refresh() }
    val cb = remember(loader) {
        SchedulesCallbacks(
            onAdd = { nav.to(ScheduleRoutes.edit(null)) },
            onEdit = { nav.to(ScheduleRoutes.edit(it.id)) },
            onToggle = { s -> loader.update { l -> l.copy(schedules = l.schedules.map { if (it.id == s.id) it.copy(enabled = !s.enabled) else it }) }; actions.run { api.schedules.setEnabled(s.id, !s.enabled) } },
            onDelete = { s -> loader.update { l -> l.copy(schedules = l.schedules.filter { it.id != s.id }) }; actions.run { api.schedules.delete(s.id) } },
            onRetry = { loader.refresh() },
        )
    }
    Box(Modifier.fillMaxSize()) {
        SchedulesScreen(loader.load, project, thisProject, { thisProject = it }, cb, shell.projects, shell.serverHost)
        ActionError(actions)
    }
}

/**
 * The list (3.5): the bar with the project by its name or All projects (none when no project is open) and Add; a row a
 * schedule. On the phone the filter goes under the bar, so the bar keeps the tab's name, and a row's when has a line
 * of its own.
 */
@Composable
fun SchedulesScreen(
    list: Load<Schedules>, project: String?, thisProject: Boolean, onThisProject: (Boolean) -> Unit, cb: SchedulesCallbacks = SchedulesCallbacks(),
    projects: List<ProjectSummary> = emptyList(), serverHost: String = "", phone: Boolean = dsPhone(), now: Long = System.currentTimeMillis(),
) = DsTheme {
    val all = !thisProject || project == null
    val name = project?.let { p -> projects.firstOrNull { it.alias.equals(p, true) }?.name ?: p }
    val shown = list.valueOrNull?.schedules.orEmpty()
    Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        DsPageBar(
            "Schedule", phone = phone,
            // The project by its name, or All projects; none when no project is open.
            left = if (name == null) null else {
                {
                    DsSelect(
                        if (all) "all" else "here", listOf(DsOption("here", name), DsOption("all", "All projects")), { onThisProject(it == "here") },
                        Modifier.widthIn(max = if (phone) SchDimens.FilterWPhone else SchDimens.FilterW), label = "Show", small = true,
                    )
                }
            },
            actions = { DsButton("Add", cb.onAdd, variant = DsButtonVariant.Primary, small = true, icon = "plus", hint = "Add a schedule") },
        )
        when (list) {
            is Load.Loading -> DsLoading()
            is Load.Failed -> DsFailed(dsCouldNotLoad("the schedules", list.message), cb.onRetry)
            is Load.Ready -> if (shown.isEmpty()) DsEmpty(
                if (!all) "No schedules in this project" else "No schedules yet", icon = "clock",
                body = "Run an agent, a background chat, a command or a service at a time you set, or when an address is called.",
                action = "Add schedule", onAction = cb.onAdd,
            ) else DsListPage {
                items(shown, key = { it.id }) { s -> ScheduleRow(s, list.value.services, all, projects, serverHost, cb, phone, now) }
            }
        }
    }
}

@Composable
private fun ScheduleRow(s: Schedule, services: List<ScheduleServiceChoice>, showProject: Boolean, projects: List<ProjectSummary>, serverHost: String, cb: SchedulesCallbacks, phone: Boolean, now: Long) {
    var menu by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    val clip = LocalClipboardManager.current
    val whenLine = scheduleWhenLine(s)
    val prompt = if (s.action.kind in setOf("agent", "chat")) promptLine(s.action.prompt) else ""
    val does = scheduleDoesWords(s.action, services) + if (prompt.isNotEmpty()) " · $prompt" else ""
    val ran = scheduleRanWords(s.lastRun, now)
    val projectName = projects.firstOrNull { it.alias.equals(s.project, true) }?.name ?: s.project
    val hookUrl = if (s.calledNotTimed && !s.webhook?.key.isNullOrEmpty()) Webhooks.scheduleUrl(serverHost, s.id, s.webhook) else null
    val menuButton = @Composable {
        Box {
            DsIconButton("more", "More for ${s.name.ifEmpty { "this schedule" }}", { menu = true }, row = true, open = menu)
            DsActionMenu(menu, { menu = false }, title = s.name.ifEmpty { "Untitled" }, alignEnd = true, items = scheduleMenu(s, hookUrl != null, { cb.onEdit(s) }, { hookUrl?.let { clip.setText(AnnotatedString(it)) } }) { asking = true })
        }
    }
    if (phone) {
        PhoneScheduleRow(s, whenLine, does, ran, if (showProject && s.project.isNotEmpty()) projectName else null, cb, { menu = true }, menuButton)
        if (asking) DeleteAsk(s, { asking = false }) { asking = false; cb.onDelete(s) }
        return
    }
    DsListRow(
        s.name.ifEmpty { "Untitled" },
        // Wide: the when after the name (all the room the name leaves, UI 13) and what it does under it.
        note = whenLine, sub = does, off = !s.enabled,
        rt = if (ran.isNotEmpty()) listOf(ran) else emptyList(),
        lead = { DsStatusDot(if (s.enabled) DsDotKind.Ok else DsDotKind.Idle, label = if (s.enabled) "On" else "Off") },
        onClick = { cb.onEdit(s) }, onLongClick = { menu = true }, onClickLabel = "Edit",
        trailing = {
            if (showProject && s.project.isNotEmpty()) Box(Modifier.widthIn(max = SchDimens.TagMax)) { DsTag(projectName) }
            DsSwitch(s.enabled, { cb.onToggle(s) }, if (s.enabled) "On: switch off" else "Off: switch on")
            menuButton()
        },
    )
    if (asking) DeleteAsk(s, { asking = false }) { asking = false; cb.onDelete(s) }
}

/**
 * The phone's row, one layout on both clients (UAT 7c, part 5): line 1 the dot, the name, "Ran yesterday", the switch
 * and "…"; the when and what it does start at the name and run the full width to the "…" edge, under the switch. An
 * off schedule is grey all through.
 */
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun PhoneScheduleRow(
    s: Schedule, whenLine: String, does: String, ran: AnnotatedString, project: String?, cb: SchedulesCallbacks, onMenu: () -> Unit, menuButton: @Composable () -> Unit,
) {
    val on = s.enabled
    val sub = DsType.Meta.copy(color = if (on) DsColors.T2 else DsColors.T3, fontSize = DsPlanningDimens.LrowSubPhone, lineHeight = DsType.Control.lineHeight)
    Column(
        Modifier.fillMaxWidth()
            .drawBehind { val h = DsDimens.Hairline.toPx(); drawLine(DsColors.Line, androidx.compose.ui.geometry.Offset(0f, size.height - h / 2), androidx.compose.ui.geometry.Offset(size.width, size.height - h / 2), h) }
            .heightIn(min = DsPlanningDimens.LrowMinPhone)
            .combinedClickable(interactionSource = null, indication = null, role = androidx.compose.ui.semantics.Role.Button, onClickLabel = "Edit", onLongClick = onMenu) { cb.onEdit(s) }
            .padding(horizontal = DsPlanningDimens.LrowPadH, vertical = DsPlanningDimens.LrowPadV),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.LrowGap)) {
            Box(Modifier.width(DsPlanningDimens.LrowLead), contentAlignment = Alignment.Center) { DsStatusDot(if (on) DsDotKind.Ok else DsDotKind.Idle, label = if (on) "On" else "Off") }
            Text(
                s.name.ifEmpty { "Untitled" }, style = DsType.Label.copy(color = if (on) DsColors.T1 else DsColors.T3, fontSize = DsPlanningDimens.LrowNamePhone, lineHeight = DsType.PhTitlePhone.lineHeight),
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            if (ran.isNotEmpty()) Text(ran, style = DsType.Meta, maxLines = 1, softWrap = false)
            DsSwitch(on, { cb.onToggle(s) }, if (on) "On: switch off" else "Off: switch on")
            menuButton()
        }
        Column(Modifier.padding(start = DsPlanningDimens.LrowLead + DsPlanningDimens.LrowGap)) {
            Text(whenLine, style = sub, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(Modifier.padding(top = DsDimens.S05), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                if (project != null) Box(Modifier.widthIn(max = SchDimens.TagMaxPhone)) { DsTag(project) }
                Text(does, style = sub, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            }
        }
    }
}

/** A schedule's "…": Edit (not on its own page), Copy the address when it is called, Delete last. */
private fun scheduleMenu(s: Schedule, hasAddress: Boolean, onEdit: (() -> Unit)?, onCopy: () -> Unit, onDelete: () -> Unit) = dsActs(
    listOfNotNull(
        onEdit?.let { DsActItem("Edit", "pencil", onClick = it) },
        if (s.calledNotTimed) DsActItem("Copy the address", "copy", why = if (hasAddress) null else "Its address is made when you save", onClick = onCopy) else null,
    ),
    listOf(DsActItem("Delete", "trash", danger = true, onClick = onDelete)),
)

@Composable
private fun DeleteAsk(s: Schedule, onCancel: () -> Unit, onOk: () -> Unit) = DsAsk(
    DsAskSpec("Delete “${s.name.ifEmpty { "Untitled" }}”?", body = "It stops running, and its settings go. This cannot be undone.", confirm = "Delete", danger = true),
    onOk = onOk, onCancel = onCancel, icon = "trash",
)

// ═══ Editor ═══

/** A one-time run's [date] ("2026-12-24") and [time] ("9:00") are behind [now]. */
internal fun oncePast(date: String, time: String, now: java.time.LocalDateTime): Boolean = runCatching {
    val (h, m) = time.split(":").map(String::toInt)
    java.time.LocalDate.parse(date).atTime(h, m) < now.minusMinutes(1)
}.getOrDefault(false)

/** The schedule being edited, field by field (the web's draft). */
@Stable
class ScheduleForm(s: Schedule) {
    val id = s.id
    var name by mutableStateOf(s.name)
    var project by mutableStateOf(s.project)
    var enabled by mutableStateOf(s.enabled)
    var whenMode by mutableStateOf(s.`when`.mode)
    var time by mutableStateOf(s.`when`.time)
    var date by mutableStateOf(s.`when`.date)
    val days = mutableStateListOf(*s.`when`.days.toTypedArray())
    var kind by mutableStateOf(s.action.kind)
    var model by mutableStateOf(s.action.model)
    var effort by mutableStateOf(s.action.effort)
    var mode by mutableStateOf(s.action.mode.ifEmpty { "normal" }.let { if (it == "skip") "skip" else "normal" })
    var session by mutableStateOf(s.action.session.ifEmpty { "new" })
    var sessionId by mutableStateOf(s.action.sessionId)
    var prompt by mutableStateOf(s.action.prompt)
    var cwd by mutableStateOf(s.action.cwd)
    var command by mutableStateOf(s.action.command)
    var serviceKey by mutableStateOf(s.action.serviceKey)
    /** Its service is no longer among the project's (deleted elsewhere): Save waits for another to be picked. */
    var serviceGone by mutableStateOf(false)
    var op by mutableStateOf(s.action.op.ifEmpty { "start" })
    val conditions = mutableStateListOf(*s.conditions.filter { it.type != "time" }.toTypedArray())
    /** "When called": how calls prove who they are from, the key and secret as the server last said. */
    var hook by mutableStateOf(Webhooks.filled(s.webhook))
    /** "Start a new one" was chosen for the ongoing chat: a fresh conversation is made when it is saved (3.5). */
    var freshChat by mutableStateOf(false)
    /** What is wrong, by field (name, project, date, time, days, prompt, command, service), as the last Save found it. */
    val errors = mutableStateMapOf<String, String>()
    private val base = s
    /** What it was when opened (or last saved): against it a Back asks before leaving. */
    private val opened = toSchedule("")

    /**
     * Another project: its service is picked anew; the conditions stay as they were written. A card or subtask that is
     * not on the new board reads "No longer there", and Save asks for another (or the old project picked again has it).
     */
    fun moveTo(p: String) {
        if (p == project) return
        project = p; serviceKey = ""; errors.remove("project")
    }

    val calledNotTimed get() = whenMode == "webhook"

    /** Something was changed since it opened. */
    val dirty: Boolean get() = freshChat || toSchedule("") != opened

    /** Pick Once, Repeats or When called. A webhook runs a background chat or a service only, so it moves an agent or command job to a chat. */
    fun pickWhen(mode: String) {
        whenMode = mode
        if (mode == "webhook" && kind !in Webhooks.ACTIONS) kind = "chat"
        listOf("date", "time", "days").forEach { errors.remove(it) }
    }

    /** The first thing missing, in the desktop's words, or null. */
    fun problem(services: List<ScheduleServiceChoice>): String? = when {
        name.isBlank() -> "Give the schedule a name"
        project.isBlank() -> "Pick a project"
        calledNotTimed && kind !in Webhooks.ACTIONS -> "A webhook can run a background chat or a service action"
        calledNotTimed -> actionProblem()
        !Regex("^\\d{1,2}:\\d{2}$").matches(time) -> "Set a time"
        whenMode == "once" && !Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(date) -> "Pick a date for the one-time run"
        whenMode == "recurring" && days.isEmpty() -> "Pick at least one day"
        else -> actionProblem()
    }

    private fun actionProblem(): String? = when {
        kind == "agent" && prompt.isBlank() -> "Agent needs a prompt"
        kind == "chat" && prompt.isBlank() -> "The chat needs a prompt"
        kind == "command" && command.isBlank() -> "Enter a command"
        kind == "service" && serviceKey.isBlank() -> "Pick a service"
        kind == "service" && serviceGone -> SCHED_SERVICE_GONE
        else -> null
    }

    /**
     * The checks before saving, each under its field (the web's check()): true when there is nothing to say. What was
     * deleted elsewhere (its project in [projects], a card or subtask on [board]) stays chosen as "No longer there", and
     * Save asks for another; a list not known yet cannot tell, so it says nothing.
     */
    fun check(projects: List<String> = emptyList(), board: KanbanBoard? = null, now: java.time.LocalDateTime = java.time.LocalDateTime.now()): Boolean {
        errors.clear()
        if (name.isBlank()) errors["name"] = "Give the schedule a name"
        if (project.isBlank()) errors["project"] = "Pick a project"
        else if (projects.isNotEmpty() && projects.none { it.equals(project, true) }) errors["project"] = "This project is no longer there: pick another"
        if (!calledNotTimed && !Regex("^\\d{1,2}:\\d{2}$").matches(time)) errors["time"] = "Set a time"
        if (whenMode == "once" && !Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(date)) errors["date"] = "Pick a date for the one-time run"
        // A one-time run already past would be saved, on, and never run.
        if (enabled && whenMode == "once" && errors.keys.none { it == "date" || it == "time" } && oncePast(date, time, now)) errors["time"] = "That is past: pick a later time"
        if (whenMode == "recurring" && days.isEmpty()) errors["days"] = "Pick at least one day"
        if (calledNotTimed && kind !in Webhooks.ACTIONS) errors["kind"] = "A webhook can run a background chat or a service action"
        if (kind == "agent" && prompt.isBlank()) errors["prompt"] = "The agent needs a prompt"
        if (kind == "chat" && prompt.isBlank()) errors["prompt"] = "The chat needs a prompt"
        if (kind == "command" && command.isBlank()) errors["command"] = "Enter a command"
        if (kind == "service" && serviceKey.isBlank()) errors["service"] = "Pick a service"
        if (kind == "service" && serviceGone) errors["service"] = SCHED_SERVICE_GONE
        conditions.forEachIndexed { i, c ->
            if (c.type != "kanban") return@forEachIndexed
            val task = board?.tasks?.firstOrNull { it.id == c.taskId && !it.deleted }
            when {
                c.taskId.isEmpty() -> errors["c$i"] = "Pick a card"
                board == null -> {}
                task == null -> errors["c$i"] = "This card is no longer there: pick another"
                c.todoId.isNotEmpty() && task.todos.none { it.id == c.todoId && !it.deleted } -> errors["c$i"] = "This subtask is no longer there: pick another"
            }
        }
        return errors.isEmpty()
    }

    /** A save starts its conversation: one ongoing chat with none yet, or a new one asked for (the web's needChat). */
    val provisionOnSave get() = kind == "chat" && session == "resume" && (freshChat || sessionId.isEmpty())

    /**
     * What a save sends. A timed WHEN only when One-time or Recurring is
     * picked; When called keeps the stored time, date and days; a mode this
     * app does not know goes back as it came. The webhook settings go back
     * whenever the schedule had them or is called, edited where the editor
     * edits them (the server merges them with what it has); an older server
     * that sent none gets none.
     */
    fun toSchedule(tz: String) = base.copy(
        name = name.trim(), project = project, enabled = enabled, tz = tz,
        `when` = when (whenMode) {
            "once", "recurring" -> ScheduleWhen(whenMode, time, if (whenMode == "once") date else "", if (whenMode == "recurring") days.sorted() else emptyList())
            "webhook" -> ScheduleWhen("webhook", time, date, days.sorted())
            else -> base.`when`
        },
        webhook = if (calledNotTimed || base.webhook != null) mergeHook(base.webhook, hook) else null,
        action = ScheduleAction(kind, "claude", mode, model, effort, prompt, if (kind == "chat" && session == "continue") "new" else session, sessionId, cwd, command, serviceKey, op),
        conditions = conditions.toList(),
    )

    companion object {
        /** [edited]'s editable fields over what the server sent, keeping anything else it sent. */
        fun mergeHook(sent: HookSettings?, edited: HookSettings) = (sent ?: HookSettings()).copy(
            auth = edited.auth, signatureHeader = edited.signatureHeader, timestampHeader = edited.timestampHeader, idempotency = edited.idempotency,
        )

        fun blank(project: String?) = Schedule(
            project = project.orEmpty(),
            action = ScheduleAction(kind = "agent", mode = "normal"),
            `when` = ScheduleWhen("recurring", "09:00", "", listOf(0, 1, 2, 3, 4, 5, 6)),
        )
    }
}

@Composable
fun ScheduleEditRoute(id: String) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val shell by LocalAppServices.current.shell.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var form by remember(id) { mutableStateOf<Load<ScheduleForm>>(Load.Loading) }
    var services by remember { mutableStateOf<List<ScheduleServiceChoice>>(emptyList()) }
    var board by remember { mutableStateOf<KanbanBoard?>(null) }
    // Why the project's board could not be loaded: the card's select says it, not "Loading the board…" for ever (F37, nit 12).
    var boardError by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var refusal by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf<String?>(null) }
    var hooksInData by remember { mutableStateOf(false) }
    var rotating by remember { mutableStateOf<String?>(null) }
    var deleting by remember { mutableStateOf(false) }
    var tries by remember { mutableStateOf(0) }
    LaunchedEffect(id, tries) {
        var next: Load<ScheduleForm>
        try {
            val all = api.schedules.list(null)
            services = all.services
            hooksInData = Webhooks.inSchedules(all.schedules)
            val s = if (id.isEmpty()) ScheduleForm(ScheduleForm.blank(shell.currentProject ?: shell.projects.firstOrNull()?.alias)) else all.schedules.firstOrNull { it.id == id }?.let { ScheduleForm(it) }
            next = if (s == null) Load.Failed("This schedule is gone. It may have been deleted elsewhere.") else Load.Ready(s)
        } catch (e: ApiException) { next = Load.Failed(errorText(e)) }
        form = next
    }
    val f = form.valueOrNull
    LaunchedEffect(f?.project) {
        val p = f?.project ?: return@LaunchedEffect
        if (p.isEmpty()) return@LaunchedEffect
        // The board of the project before is not this one's, not even while the services are read.
        board = null; boardError = null
        services = runCatching { api.schedules.list(p).services }.getOrDefault(services)
        try { board = api.kanban.board(p) } catch (e: ApiException) { boardError = errorText(e) }
    }
    val tz = java.time.ZoneId.systemDefault().id
    // Back is Cancel: it asks first when something changed.
    val back = scheduleLeaveGuard(f?.dirty == true) { nav.back() }
    ScheduleEditScreen(
        form, shell.projects, services, board, notice, refusal, busy,
        hooks = hooksInData || Webhooks.supported(shell), serverHost = shell.serverHost, boardError = boardError,
        onBack = back,
        onSave = save@{ ff ->
            refusal = null
            if (!ff.check(shell.projects.map { it.alias }, board)) return@save
            scope.launch {
                busy = "Saving…"
                val isNew = ff.id.isEmpty()
                val chat = ff.provisionOnSave
                try {
                    var saved = if (isNew) api.schedules.add(ff.toSchedule(tz)) else api.schedules.update(ff.toSchedule(tz))
                    // Its conversation starts now that it is saved: at the first save, or after Start a new one.
                    var chatFailed: String? = null
                    if (chat) {
                        busy = "Starting its conversation…"
                        try { saved = api.schedules.provisionChat(saved.id) } catch (e: ApiException) { chatFailed = "Saved, but its conversation did not start: " + errorText(e) }
                    }
                    when {
                        // Saved, so the page holds the saved one from now on; it says why the conversation is missing.
                        chatFailed != null -> { form = Load.Ready(ScheduleForm(saved)); refusal = chatFailed }
                        // A new webhook stays open, as on the web: its address exists only now.
                        isNew && saved.calledNotTimed -> { form = Load.Ready(ScheduleForm(saved)); notice = SAVED_ADDRESS_BELOW }
                        else -> nav.back()
                    }
                } catch (e: ApiException) { refusal = errorText(e) }
                busy = null
            }
        },
        onRotate = { rotating = it },
        onCopied = { notice = it },
        onDelete = { deleting = true },
        onRetry = { form = Load.Loading; tries++ },
    )
    val which = rotating
    if (which != null && f != null) DsAsk(
        DsAskSpec(if (which == "secret") "Make a new secret?" else "Make a new key?", body = rotateQuestion(which), confirm = if (which == "secret") "Make a new secret" else "Make a new key", danger = true),
        onOk = {
            rotating = null
            scope.launch {
                try { val s = api.schedules.rotateHook(f.id, which); f.hook = f.hook.copy(key = s.webhook?.key, secret = s.webhook?.secret) }
                catch (e: ApiException) { refusal = errorText(e) }
            }
        },
        onCancel = { rotating = null }, icon = "rotate-ccw",
    )
    if (deleting && f != null) DeleteAsk(f.toSchedule(""), { deleting = false }) {
        deleting = false
        scope.launch { try { api.schedules.delete(f.id); nav.back() } catch (e: ApiException) { refusal = errorText(e) } }
    }
}

const val SAVED_ADDRESS_BELOW = "Saved. Its address is below."

/**
 * The edit page's way back: with something changed ([dirty]) Back, the arrow and the crumb ask the one question for
 * leaving with changes, both clients (DsLeaveAsk: "Leave this page?", Stay or Leave; ruling 28, F51); Leave, or
 * nothing changed, goes [onLeave]. Returns what the page's own back does.
 */
@Composable
internal fun scheduleLeaveGuard(dirty: Boolean, onLeave: () -> Unit): () -> Unit {
    var leaving by remember { mutableStateOf(false) }
    BackHandler(enabled = dirty && !leaving) { leaving = true }
    if (leaving) DsAsk(DsLeaveAsk, onOk = { leaving = false; onLeave() }, onCancel = { leaving = false })
    return { if (dirty) leaving = true else onLeave() }
}

/**
 * The editor (3.5): a page over the list. Name, Project · When (Once, Repeats, When called) with its fields ·
 * Conditions · Does (Agent, Chat, Command, Service; only Chat and Service when called) · On. Save in the foot; Back is
 * Cancel. A check that fails stands under its field; good news ([notice]) at the top; a refusal from the server
 * ([refusal]) over the foot. [busy] is what the Save button says while it works.
 */
@Composable
fun ScheduleEditScreen(
    form: Load<ScheduleForm>,
    projects: List<ProjectSummary>,
    services: List<ScheduleServiceChoice>,
    board: KanbanBoard?,
    notice: String? = null,
    refusal: String? = null,
    busy: String? = null,
    /** The server has "When called" (Webhooks.supported, or the data shows it). */
    hooks: Boolean = false,
    serverHost: String = "",
    onBack: () -> Unit = {},
    onSave: (ScheduleForm) -> Unit = {},
    /** Replace the webhook's key or secret ("key", "secret"); the caller asks first. */
    onRotate: (String) -> Unit = {},
    onCopied: (String) -> Unit = {},
    onDelete: () -> Unit = {},
    onRetry: (() -> Unit)? = null,
    /** Why the project's board could not be loaded (a card condition's select says it). */
    boardError: String? = null,
    phone: Boolean = dsPhone(),
) = DsTheme {
    val f = form.valueOrNull
    val clip = LocalClipboardManager.current
    var menu by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        // One that failed to load is not a new one: the bar says Schedule (UAT 7c, schedules-edit-failed).
        val name = if (form is Load.Failed) "Schedule" else if (f == null || f.id.isEmpty()) f?.name?.ifBlank { null } ?: "New schedule" else f.name.ifBlank { "Untitled" }
        DsPageBar(
            // The phone: the arrow and its name; wide, crumbs "Schedule / Morning review" (ruling 31), the first going back.
            name, onBack = if (phone || form is Load.Failed) onBack else null, phone = phone,
            left = if (phone || form is Load.Failed) null else { { DsBreadcrumb(listOf(DsCrumb("Schedule", onClick = onBack), DsCrumb(name)), Modifier.weight(1f, fill = false)) } },
            actions = if (f == null || f.id.isEmpty()) null else {
                {
                    val s = f.toSchedule("")
                    val url = if (s.calledNotTimed && !f.hook.key.isNullOrEmpty()) Webhooks.scheduleUrl(serverHost, f.id, f.hook) else null
                    Box {
                        DsIconButton("more", "More for this schedule", { menu = true }, open = menu)
                        DsActionMenu(menu, { menu = false }, title = f.name.ifBlank { "Untitled" }, alignEnd = true, items = scheduleMenu(s, url != null, null, { url?.let { clip.setText(AnnotatedString(it)); onCopied("Address copied") } }, onDelete))
                    }
                }
            },
        )
        when (form) {
            is Load.Loading -> DsLoading()
            is Load.Failed -> DsFailed(dsCouldNotLoad("this schedule", form.message), onRetry)
            is Load.Ready -> {
                val ff = form.value
                val scroll = rememberScrollState()
                // Saved from down at the prompt: the notice and the address are at the top.
                LaunchedEffect(notice) { if (notice == SAVED_ADDRESS_BELOW) scroll.scrollTo(0) }
                DsPage(
                    width = DsPageWidth.Form, phone = phone, scroll = scroll,
                    foot = { DsButton(busy ?: "Save", { onSave(ff) }, variant = DsButtonVariant.Primary, busy = busy != null) },
                    // A refusal from the server stands over the foot, in view however far the form is scrolled (UAT 7c).
                    overFoot = refusal?.let { r -> { DsAlertLine(DsAlertTone.Bad, r) } },
                ) {
                    if (notice != null) DsAlertLine(DsAlertTone.Done, notice)
                    ScheduleFields(ff, projects, services.filter { it.alias.equals(ff.project, true) }, board, hooks, serverHost, onRotate, onCopied, boardError)
                }
            }
        }
    }
}

/** A field with its label, and its note or what is wrong under it. */
@Composable
private fun Field(label: String?, note: String? = null, error: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        if (label != null) DsFieldLabel(label)
        content()
        if (error != null) Text(error, style = DsType.Meta.copy(color = DsColors.Bad), modifier = Modifier.padding(top = SchDimens.NoteGap))
        else if (note != null) DsNote(note, Modifier.padding(top = SchDimens.NoteGap))
    }
}

/** A part of the page: its head, then its fields 16 apart. */
@Composable
private fun Part(title: String?, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(SchDimens.HeadGap)) {
        if (title != null) DsSectionHead(title)
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(SchDimens.FieldGap), content = content)
    }
}

/** The line that leads a part (the web's sch-hint--lead): a step brighter than a field's note. */
@Composable
private fun LeadNote(text: String) = Text(text, style = DsType.Meta.copy(color = DsColors.T2))

/** Two fields side by side, halves. */
@Composable
private fun FieldPair(first: @Composable () -> Unit, second: (@Composable () -> Unit)?) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(SchDimens.PairGap), verticalAlignment = Alignment.Top) {
        Box(Modifier.weight(1f)) { first() }
        Box(Modifier.weight(1f)) { second?.invoke() }
    }
}

/** A schedule whose service was deleted elsewhere: said under the select until another is picked. */
const val SCHED_SERVICE_GONE = "This service is no longer there: pick another"

/** What a select shows for a project, card, subtask or service deleted elsewhere (the web's withGone). */
const val SCHED_GONE = "No longer there"

@Composable
private fun ScheduleFields(
    f: ScheduleForm, projects: List<ProjectSummary>, services: List<ScheduleServiceChoice>, board: KanbanBoard?,
    hooks: Boolean, serverHost: String, onRotate: (String) -> Unit, onCopied: (String) -> Unit, boardError: String? = null,
) {
    val project = projects.firstOrNull { it.alias.equals(f.project, true) }
    val err = f.errors
    Part(null) {
        Field("Name", error = err["name"]) {
            // As high as the selects and fields under it: 32 on a wide form, the touch height on the phone (UI 12).
            DsSmallField(f.name, { f.name = it; err.remove("name") }, Modifier.fillMaxWidth(), placeholder = "My scheduled task", error = err["name"], height = dsFieldHeight())
        }
        Field("Project", error = err["project"]) {
            // By its name (◆ 3.5).
            DsSelect(
                f.project, if (projects.isEmpty()) listOf(DsOption("", "No projects"))
                else (if (f.project.isNotEmpty() && projects.none { it.alias.equals(f.project, true) }) listOf(DsOption(f.project, SCHED_GONE, enabled = false)) else emptyList()) +
                    projects.map { DsOption(it.alias, it.name.ifEmpty { it.alias }) },
                { p -> f.moveTo(p) },
                Modifier.fillMaxWidth(), label = "Project", enabled = projects.isNotEmpty(),
            )
        }
    }

    Part("When") {
        val modes = listOf("once" to "Once", "recurring" to "Repeats") + (if (hooks || f.calledNotTimed) listOf("webhook" to "When called") else emptyList())
        DsSegmented(modes.map { it.second }, modes.indexOfFirst { it.first == f.whenMode }, { f.pickWhen(modes[it].first) })
        if (f.calledNotTimed) {
            // Called, not timed: a public address for alerts (Grafana), CI and the like.
            LeadNote("Runs a background chat or a service action when its address is called (POST, a JSON body). Calls that come while it is still working go into the same chat, marked Mid-run, so it can tell whether it is the same issue. With One ongoing chat, every run comes back to the same conversation.")
            HookAuthFields(f.hook, { f.hook = it }) { DsFieldLabel(it) }
            if (f.id.isNotEmpty() && !f.hook.key.isNullOrEmpty()) HookAddress(Webhooks.scheduleUrl(serverHost, f.id, f.hook), f.hook, { DsFieldLabel(it) }, onRotate, onCopied)
            else DsNote("Its address is made when you save.")
        } else {
            if (f.whenMode == "recurring") Field("Days", error = err["days"]) {
                // Over the full width at every size, as the web's (UAT 7c, part 1 line 6; UI 12).
                DsSegmentedToggles(
                    WEEK.map { DAY_SHORT[it] }, WEEK.map { it in f.days }, { i -> val d = WEEK[i]; if (d in f.days) f.days.remove(d) else f.days.add(d); err.remove("days") },
                    Modifier.fillMaxWidth(), fill = true,
                )
            }
            // The web's sch-two: Date and Time halves; Time alone keeps its half.
            val time = @Composable {
                Field("Time", error = err["time"]) { DsWhenField(f.time, { f.time = it; err.remove("time") }, DsWhenKind.Time, "Time", Modifier.fillMaxWidth()) }
            }
            if (f.whenMode == "once") FieldPair({
                Field("Date", error = err["date"]) {
                    DsWhenField(f.date, { f.date = it; err.remove("date") }, DsWhenKind.Date, "Date", Modifier.fillMaxWidth(), min = java.time.LocalDate.now().toString())
                }
            }, time) else FieldPair(time, null)
        }
    }

    Part("Conditions") {
        if (f.conditions.isEmpty()) DsNote(if (f.calledNotTimed) "None: it runs whenever it is called." else "None: it runs whenever it is due.")
        else {
            DsNote("All of these must be true, or it waits for the next time.")
            DsListCard(null, Modifier.fillMaxWidth()) {
                f.conditions.forEachIndexed { i, c ->
                    ConditionRow(
                        c, board, { f.conditions[i] = it; err.remove("c$i") },
                        // The rows below move up: what was said under them no longer fits them (the web's).
                        { f.conditions.removeAt(i); err.keys.filter { Regex("^c\\d+$").matches(it) }.forEach(err::remove) },
                        boardError = boardError, error = err["c$i"],
                    )
                }
            }
        }
        AddCondition(board) { f.conditions.add(it) }
    }

    Part("Does") {
        val kinds = if (f.calledNotTimed) listOf("chat" to "Chat", "service" to "Service") else listOf("agent" to "Agent", "chat" to "Chat", "command" to "Command", "service" to "Service")
        DsSegmented(kinds.map { it.second }, kinds.indexOfFirst { it.first == f.kind }, { f.kind = kinds[it].first; listOf("prompt", "command", "service", "kind").forEach(err::remove) }, Modifier.fillMaxWidth(), fill = true)
        if (f.calledNotTimed) DsNote("Called from outside, it runs a background chat or a service action.")
        err["kind"]?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad)) }
        val modelEffort = @Composable {
            FieldPair(
                { Field("Model") { DsSelect(f.model, SCHED_MODELS.map { DsOption(it, it.ifEmpty { "Default" }) }, { f.model = it }, Modifier.fillMaxWidth(), label = "Model") } },
                { Field("Effort") { DsSelect(f.effort, SCHED_EFFORTS.map { DsOption(it, it.ifEmpty { "Default" }) }, { f.effort = it }, Modifier.fillMaxWidth(), label = "Effort") } },
            )
        }
        val modeField = @Composable { Field("Mode") { DsSegmented(listOf("Normal", "Skip permissions"), if (f.mode == "skip") 1 else 0, { f.mode = if (it == 1) "skip" else "normal" }) } }
        val promptField = @Composable { placeholder: String, hint: String ->
            Field("Prompt", note = hint, error = err["prompt"]) {
                DsTextArea(f.prompt, { f.prompt = it; err.remove("prompt") }, Modifier.fillMaxWidth(), mono = true, minLines = 4, placeholder = placeholder)
            }
        }
        when (f.kind) {
            "agent" -> {
                DsNote("Opens a terminal with the agent and gives it the prompt; the terminal stays open.")
                Field("Agent") { DsSegmented(listOf("Claude"), 0, {}) }
                modelEffort()
                modeField()
                val sessions = listOf("new" to "New", "continue" to "Continue last", "resume" to "Resume an id")
                Field("Session") { DsSegmented(sessions.map { it.second }, sessions.indexOfFirst { it.first == f.session }.coerceAtLeast(0), { f.session = sessions[it].first }) }
                if (f.session == "resume") Field("Session id") {
                    DsSmallField(f.sessionId, { f.sessionId = it }, Modifier.fillMaxWidth(), placeholder = "8441d374-fd1a-…", mono = true, height = dsFieldHeight())
                }
                promptField("What should the agent do?", "Slash commands such as /frontend-design or /loop run as they do when typed in the terminal.")
            }
            "chat" -> {
                DsNote("Opens a background chat, runs the prompt, and closes it when the work is done. It stays open if it needs you or hits an error, and does not close while it waits on a background command.")
                modelEffort()
                modeField()
                // The folder's hint names the project's own folder (◆ 3.5).
                val root = project?.path.orEmpty()
                Field("Folder", note = "Blank: the project’s folder" + (if (root.isNotEmpty()) ", $root" else "") + ".") {
                    DsSmallField(f.cwd, { f.cwd = it }, Modifier.fillMaxWidth(), placeholder = root.ifEmpty { "/absolute/path" }, mono = true, height = dsFieldHeight())
                }
                Field("Conversation") {
                    DsSegmented(listOf("Fresh each run", "One ongoing chat"), if (f.session == "resume") 1 else 0, { f.session = if (it == 1) "resume" else "new"; f.freshChat = false })
                }
                if (f.session == "resume") OngoingChat(f)
                promptField(
                    if (f.calledNotTimed) "Look into this alert: {{payload.message}}" else "What should it do each time?",
                    (if (f.calledNotTimed) "Read the call with ${Webhooks.PLACEHOLDERS}. What a call does not have comes out empty and never stops it, and the chat always gets the whole request too. " else "") +
                        "The job can rewrite this prompt for its next run with the schedule_update tool, so it can leave notes for itself.",
                )
            }
            "command" -> Field("Command", note = "Runs in the project’s folder.", error = err["command"]) {
                DsSmallField(f.command, { f.command = it; err.remove("command") }, Modifier.fillMaxWidth(), placeholder = "npm run build", mono = true, height = dsFieldHeight(), error = err["command"])
            }
            "service" -> {
                Field("Service", error = err["service"]) {
                    // A new one starts on the first service. One whose service was deleted keeps it, said as gone, until
                    // another is picked: never silently another (F37, nit 12; the web's W12).
                    if (services.isNotEmpty()) LaunchedEffect(services) { if (f.serviceKey.isEmpty()) f.serviceKey = services.first().key }
                    val gone = f.serviceKey.isNotEmpty() && services.isNotEmpty() && services.none { it.key == f.serviceKey }
                    LaunchedEffect(gone) { f.serviceGone = gone; if (gone) err["service"] = SCHED_SERVICE_GONE }
                    DsSelect(
                        f.serviceKey, if (services.isEmpty()) listOf(DsOption("", "No services for this project"))
                        else (if (gone) listOf(DsOption(f.serviceKey, SCHED_GONE, enabled = false)) else emptyList()) + services.map { DsOption(it.key, it.name.ifEmpty { it.key }) },
                        { f.serviceKey = it; err.remove("service") }, Modifier.fillMaxWidth(), label = "Service", enabled = services.isNotEmpty(),
                    )
                }
                val ops = listOf("start" to "Start if stopped", "stop" to "Stop if running", "toggle" to "Toggle")
                Field("Operation") { DsSegmented(ops.map { it.second }, ops.indexOfFirst { it.first == f.op }.coerceAtLeast(0), { f.op = ops[it].first }) }
            }
        }
    }

    DsListCard(null, Modifier.fillMaxWidth()) {
        DsSettingSwitch("On", f.enabled, { f.enabled = it }, desc = "Off, it keeps its settings and does not run.")
    }
}

/** A background chat's one ongoing conversation: the one it comes back to, a new one on save, or one made at the first save. */
@Composable
private fun OngoingChat(f: ScheduleForm) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        when {
            f.sessionId.isNotEmpty() && !f.freshChat -> {
                DsNote(buildAnnotatedString { append("Comes back to "); withStyle(SpanStyle(fontFamily = DsType.Mono, fontFeatureSettings = DsType.Tabular)) { append(f.sessionId.take(8) + "…") } }, Modifier.weight(1f))
                DsButton("Start a new one", { f.freshChat = true }, small = true)
            }
            f.sessionId.isNotEmpty() -> {
                DsNote("A new conversation starts when you save.", Modifier.weight(1f))
                DsButton("Keep this one", { f.freshChat = false }, small = true)
            }
            else -> DsNote("Its conversation starts when you save, and every run comes back to it.", Modifier.weight(1f))
        }
    }
}

/** "Add a condition": its four kinds in a menu. */
@Composable
private fun AddCondition(board: KanbanBoard?, onAdd: (ScheduleCondition) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        DsButton("Add a condition", { open = true }, small = true, icon = "plus")
        DsActionMenu(
            open, { open = false }, title = "Add a condition",
            items = dsActs(
                listOf(
                    DsActItem("5h usage", "zap") { onAdd(ScheduleCondition("usage", "5h", "below", 50.0)) },
                    DsActItem("Weekly usage", "zap") { onAdd(ScheduleCondition("usage", "week", "below", 50.0)) },
                    DsActItem("Open terminals", "terminal") { onAdd(ScheduleCondition("terminals", op = "below", value = 1.0)) },
                    DsActItem("A card’s status", "kanban") { onAdd(ScheduleCondition("kanban", status = board?.statuses?.firstOrNull() ?: "todo")) },
                ),
            ),
        )
    }
}

/** A condition (the web's sch-cond): its name, its fields, Remove at the right; the fields wrap under the name where it is narrow, and on the phone the name has a line of its own. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ConditionRow(c: ScheduleCondition, board: KanbanBoard?, onChange: (ScheduleCondition) -> Unit, onRemove: () -> Unit, phone: Boolean = dsPhone(), boardError: String? = null, error: String? = null) {
    val title = when (c.type) { "usage" -> if (c.metric == "week") "Weekly usage" else "5h usage"; "terminals" -> "Open terminals"; else -> "Card" }
    // 28 high wide, 40 on the phone, as the web's.
    val small = !phone
    val fieldH = if (phone) DsDimens.HField else DsDimens.HSm
    Row(
        Modifier.fillMaxWidth().drawBehind {
            // A hairline over each row; the card hides the first one's.
            val h = DsDimens.Hairline.toPx()
            drawLine(DsColors.Line, Offset(0f, h / 2), Offset(size.width, h / 2), h)
        }.heightIn(min = DsDimens.HRow).padding(start = SchDimens.CondPadStart, end = SchDimens.CondPad, top = SchDimens.CondPad, bottom = SchDimens.CondPad),
        verticalAlignment = if (phone) Alignment.Top else Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            val controls = @Composable {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2), itemVerticalAlignment = Alignment.CenterVertically) {
                    // A select as wide as its words, at least 120; the card's takes what is left (the web's sch-wide).
                    val sel = Modifier.width(SchDimens.CondSelectMin)
                    val wide = Modifier.widthIn(min = SchDimens.CondWideMin).weight(1f)
                    if (c.type == "usage" || c.type == "terminals") {
                        val ops = listOf(DsOption("below", "is below"), DsOption("above", "is above"), DsOption("equal", "is"))
                        DsSelect(c.op.ifEmpty { "below" }, ops, { onChange(c.copy(op = it)) }, sel, label = title, small = small)
                        DsSmallField(
                            c.value.toInt().toString(), { v -> v.filter { it.isDigit() }.take(3).let { t -> onChange(c.copy(value = (t.toIntOrNull() ?: 0).toDouble().let { n -> if (c.type == "usage") n.coerceAtMost(100.0) else n })) } },
                            Modifier.width(SchDimens.NumberW), mono = true, height = fieldH, keyboard = KeyboardOptions(keyboardType = KeyboardType.Number),
                            trailing = if (c.type == "usage") { { Text("%", style = DsType.Meta) } } else null,
                        )
                    } else if (c.type == "kanban") {
                        val tasks = board?.tasks?.filter { !it.deleted }.orEmpty()
                        val task = tasks.firstOrNull { it.id == c.taskId }
                        val todos = task?.todos?.filter { !it.deleted }.orEmpty()
                        // A card or subtask deleted elsewhere stays chosen, said as gone, until another is picked (the web's withGone).
                        val cardGone = board != null && c.taskId.isNotEmpty() && task == null
                        val todoGone = task != null && c.todoId.isNotEmpty() && todos.none { it.id == c.todoId }
                        val statuses = board?.statuses ?: listOf("backlog", "todo", "in_progress", "done")
                        DsSelect(
                            c.taskId, listOf(DsOption("", if (board != null) "Pick a card" else if (boardError != null) "Could not load the board: $boardError" else "Loading the board…", enabled = false)) +
                                (if (cardGone) listOf(DsOption(c.taskId, SCHED_GONE, enabled = false)) else emptyList()) + tasks.map { DsOption(it.id, it.title.ifEmpty { "Untitled" }) },
                            { onChange(c.copy(taskId = it, todoId = "", status = statuses.first())) }, wide, label = "Card", small = small,
                        )
                        if (task != null && (todos.isNotEmpty() || todoGone)) DsSelect(
                            c.todoId, listOf(DsOption("", "The whole card")) + (if (todoGone) listOf(DsOption(c.todoId, SCHED_GONE, enabled = false)) else emptyList()) +
                                todos.map { DsOption(it.id, it.text.ifEmpty { "Untitled" }) },
                            { onChange(c.copy(todoId = it, status = if (it.isNotEmpty()) "done" else statuses.first())) }, wide, label = "Subtask", small = small,
                        )
                        Box(Modifier.heightIn(min = fieldH), contentAlignment = Alignment.Center) { Text("is", style = DsType.Desc.copy(color = DsColors.T2)) }
                        val opts = if (c.todoId.isNotEmpty()) listOf(DsOption("done", "done"), DsOption("pending", "not done")) else statuses.map { DsOption(it, kanbanTitle(it)) }
                        DsSelect(c.status.ifEmpty { opts.first().value }, opts, { onChange(c.copy(status = it)) }, sel, label = "Status", small = small)
                    }
                }
            }
            // The phone: the name on a line of its own, then the fields with Remove at their right, as the web's sch-cond__x.
            if (phone) {
                Text(title, style = DsType.Label)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                    Box(Modifier.weight(1f)) { controls() }
                    DsIconButton("x", "Remove this condition", onRemove, row = true)
                }
            } else Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                Text(title, style = DsType.Label, modifier = Modifier.width(SchDimens.CondNameW))
                Box(Modifier.weight(1f)) { controls() }
            }
            // What Save found (the web's sch-cond__e): a card to pick, or one deleted elsewhere.
            if (error != null) Text(error, style = DsType.Meta.copy(color = DsColors.Bad))
        }
        if (!phone) DsIconButton("x", "Remove this condition", onRemove, row = true)
    }
}
