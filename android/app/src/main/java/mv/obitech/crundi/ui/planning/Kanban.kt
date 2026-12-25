package mv.obitech.crundi.ui.planning

import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import kotlinx.coroutines.delay
import mv.obitech.crundi.api.model.KanbanBoard
import mv.obitech.crundi.api.model.KanbanEvent
import mv.obitech.crundi.api.model.KanbanRun
import mv.obitech.crundi.api.model.KanbanTask
import mv.obitech.crundi.api.model.KanbanTodo
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsFoot
import mv.obitech.crundi.ui.ds.DsFormLeave
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.dsFormCancel
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCard
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDashedSlot
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmptyLine
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsGhostCheck
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKanbanDimens
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsMetaButton
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsProgressLine
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelectField
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSeparator
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsSubmenuChevron
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.DsThumb
import mv.obitech.crundi.ui.ds.DsToolButton
import mv.obitech.crundi.ui.ds.dsDashed
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.PaneDrop
import mv.obitech.crundi.ui.workspace.WorkspaceRoutes
import mv.obitech.crundi.ui.workspace.rememberFilePicker

/*
 * The Kanban (build spec 7a 3.1), drawn from the design system as the web's kan- screen: the toolbar (Add task,
 * Trash, History, Media, Board | List, folding by its own width), the Board (columns side by side from 700 wide,
 * folding sections under it), the List (O2), Trash and History. A card carries its subtasks, its attachments, its
 * Mind map links and the factory run its move started (O3). Nothing moves on its own: the board is drawn again only
 * when its data changes (the `kanban` and `media` events), and a held card scrolls the board only while it is held.
 */

/** What the board shows: the cards (as a Board or a List), Trash, or History. */
enum class KanbanView { Board, Trash, History }

/** How the cards show (O2): columns side by side, or one list grouped by column. Remembered per device. */
enum class KanbanLayout { Board, List }

/** A column's name, as the web says it (KANBAN_STATUS_LABELS). */
fun kanbanTitle(status: String) = when (status) {
    "backlog" -> "Backlog"; "todo" -> "To do"; "in_progress" -> "In progress"; "done" -> "Done"
    else -> status.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

// ─── Pure parts (PlanningLogicTest) ───

/** The toolbar's fold by its own width: [icons] Trash, History and Media as icon buttons; [segIcons] Board | List as its icons; [addIcon] Add task as its plus. */
data class KanbanBarFold(val icons: Boolean, val segIcons: Boolean, val addIcon: Boolean)

fun kanbanBarFold(width: Dp) = KanbanBarFold(width < DsKanbanDimens.FoldWords, width < DsKanbanDimens.FoldSeg, width < DsKanbanDimens.FoldAdd)

/** Under this width the board's columns stack as folding sections. */
fun kanbanStacked(width: Dp) = width < DsKanbanDimens.StackBelow

/**
 * One column of the board or group of the list: its [key] (what its fold is kept by), its [label], the [drop]
 * status a card dropped in it takes, its [tasks]; [other] for the cards whose status the board does not know (their
 * drop is the first column, as the web's).
 */
data class KanbanGroup(val key: String, val label: String, val drop: String, val tasks: List<KanbanTask>, val other: Boolean = false)

fun kanbanGroups(board: KanbanBoard): List<KanbanGroup> {
    val live = board.tasks.filter { !it.deleted }
    val out = board.statuses.map { s -> KanbanGroup("col:$s", kanbanTitle(s), s, live.filter { it.status == s }) }
    val orphans = live.filter { it.status !in board.statuses }
    return if (orphans.isEmpty()) out else out + KanbanGroup("col:other", "Other", board.statuses.firstOrNull() ?: "backlog", orphans, other = true)
}

/** Move to's columns, the card's own ticked. */
fun kanbanMoveTargets(board: KanbanBoard, task: KanbanTask): List<Pair<String, Boolean>> = board.statuses.map { it to (it == task.status) }

/** A run's state in a list row's words ("Factory r7 waiting on you"). */
fun kanbanRunWord(status: String) = when (status) {
    "starting" -> "starting"; "running" -> "running"; "waiting" -> "waiting on you"; "paused" -> "paused"; "crashed" -> "crashed"
    "failed" -> "failed"; "finishing" -> "your decision"; "finished" -> "finished"; "stopped" -> "stopped"; else -> status
}

/** A list row's sub line: "Subtasks 2/5 · 1 attachment · Factory r7 running", else the description's first line. */
fun kanbanListSub(t: KanbanTask, attachments: Int): String {
    val todos = t.todos.filter { !it.deleted }
    val bits = mutableListOf<String>()
    if (todos.isNotEmpty()) bits += "Subtasks ${todos.count { it.done }}/${todos.size}"
    if (attachments > 0) bits += "$attachments attachment" + if (attachments == 1) "" else "s"
    t.run?.takeIf { it.id.isNotEmpty() }?.let { bits += ("Factory " + it.short.ifEmpty { it.id } + " " + kanbanRunWord(it.status)).trim() }
    if (bits.isEmpty() && t.description.isNotBlank()) bits += t.description.lineSequence().first()
    return bits.joinToString(" · ")
}

/**
 * The list row's sub line with only the run's words toned (UAT F45): "Subtasks 2/5 · Factory r7 " in --t2, then
 * "waiting on you" in --warn (or the failed words in --bad), as the card's run line keeps "Factory r7" --t2 and
 * tones its words.
 */
fun kanbanListSubRich(t: KanbanTask, attachments: Int): AnnotatedString {
    val plain = kanbanListSub(t, attachments)
    val run = t.run?.takeIf { it.id.isNotEmpty() }
    val tone = when (run?.tone) { "warn" -> DsColors.Warn; "bad" -> DsColors.Bad; else -> null }
    val word = run?.let { kanbanRunWord(it.status) }.orEmpty()
    val at = if (tone != null && word.isNotEmpty() && plain.endsWith(word)) plain.length - word.length else -1
    return buildAnnotatedString {
        if (at < 0) append(plain)
        else { append(plain.substring(0, at)); withStyle(SpanStyle(color = tone!!)) { append(word) } }
    }
}

/** The dot of a card's run (O3): green running, --warn waiting on you, --bad failed, --t3 over. Still. */
fun kanbanRunDot(run: KanbanRun): DsDotKind = when (run.tone) { "warn" -> DsDotKind.Warn; "bad" -> DsDotKind.Bad; "over" -> DsDotKind.Idle; else -> DsDotKind.Ok }

/** Board or List on this device: what was picked last, else the List on a phone (O2). */
fun kanbanDefaultLayout(phone: Boolean, saved: String?): KanbanLayout = when (saved) {
    "board" -> KanbanLayout.Board; "list" -> KanbanLayout.List; else -> if (phone) KanbanLayout.List else KanbanLayout.Board
}

/** A History time as the web's kanWhen: "07:57" today, else "12 Dec 01:33". */
fun kanbanWhen(ms: Long, now: Long = System.currentTimeMillis(), zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): String {
    val d = java.time.Instant.ofEpochMilli(ms).atZone(zone)
    val hm = java.time.format.DateTimeFormatter.ofPattern("HH:mm", java.util.Locale.ENGLISH).format(d)
    return if (d.toLocalDate() == java.time.Instant.ofEpochMilli(now).atZone(zone).toLocalDate()) hm
    else java.time.format.DateTimeFormatter.ofPattern("d MMM", java.util.Locale.ENGLISH).format(d) + " " + hm
}

/** The board's attachments (GET /api/media/list kind kanban), by task and by subtask. */
data class KanbanMedia(val items: List<MediaItem> = emptyList()) {
    val byTask: Map<String, List<MediaItem>> = items.filter { it.link?.type == "task" }.groupBy { it.link!!.taskId }
    val byTodo: Map<String, List<MediaItem>> = items.filter { it.link?.type == "todo" }.groupBy { it.link!!.todoId }
}

/** Everything the board can ask for. Each defaults to nothing, for tests. */
@Stable
class KanbanCallbacks(
    val onAddTask: (title: String, status: String, description: String) -> Unit = { _, _, _ -> },
    val onSaveTask: (task: KanbanTask, title: String, description: String, status: String) -> Unit = { _, _, _, _ -> },
    /** Dropped at [index] among the column's other cards. */
    val onMove: (task: KanbanTask, status: String, index: Int) -> Unit = { _, _, _ -> },
    /** Move to (the menu): the column's end. */
    val onMoveTo: (task: KanbanTask, status: String) -> Unit = { _, _ -> },
    val onDeleteTask: (KanbanTask) -> Unit = {},
    val onRestoreTask: (KanbanTask) -> Unit = {},
    val onAddTodo: (KanbanTask, String) -> Unit = { _, _ -> },
    val onToggleTodo: (KanbanTask, KanbanTodo) -> Unit = { _, _ -> },
    val onRenameTodo: (KanbanTask, KanbanTodo, String) -> Unit = { _, _, _ -> },
    val onDeleteTodo: (KanbanTask, KanbanTodo) -> Unit = { _, _ -> },
    val onRestoreTodo: (KanbanTask, KanbanTodo) -> Unit = { _, _ -> },
    val onBrainstorm: (KanbanTask) -> Unit = {},
    val onOpenMindMap: () -> Unit = {},
    /** The card's run (O3). */
    val onOpenRun: (runId: String) -> Unit = {},
    /** An attachment, in the media viewer. */
    val onOpenMedia: (MediaItem) -> Unit = {},
    /** Attach a file to the card, or to one of its subtasks. */
    val onAttach: (KanbanTask, KanbanTodo?) -> Unit = { _, _ -> },
    /** The column Add task's dialog was last left on (remembered). */
    val onAddStatus: (String) -> Unit = {},
    /** The toolbar's Media: upload to the project (the web's media window's Upload), and the whole Media library. */
    val onUploadMedia: () -> Unit = {},
    val onOpenMediaLibrary: () -> Unit = {},
    /** A word at the foot of the screen (the web's toast): the List switching to the Board for a subtask. */
    val onNotice: (String) -> Unit = {},
    val onRetry: () -> Unit = {},
)

/** What the open dialog, menu or sheet is (screen-local; tests can start with one open). */
sealed interface KanbanPopup {
    data class AddTask(val status: String) : KanbanPopup
    data class EditTask(val task: KanbanTask) : KanbanPopup
    data class TaskMenu(val task: KanbanTask) : KanbanPopup
    /** The phone's Move to sheet (on a wider screen, the menu's submenu). */
    data class MoveTo(val task: KanbanTask) : KanbanPopup
    data class TodoMenu(val task: KanbanTask, val todo: KanbanTodo) : KanbanPopup
    data class RenameTodo(val task: KanbanTask, val todo: KanbanTodo) : KanbanPopup
    data class Attachments(val task: KanbanTask, val todo: KanbanTodo? = null) : KanbanPopup
    data object Media : KanbanPopup
}

/** What is being typed on the board and which columns are folded: kept across refreshes (the drafts survive them). */
@Stable
class KanbanUi(
    /** The folded sections as last left (the web's crundi_kanban_fold), and where a change is kept. */
    initialFolds: Set<String> = emptySet(),
    private val saveFolds: (Set<String>) -> Unit = {},
) {
    /** The column whose blank card is open, and what is typed in it. */
    var addingIn by mutableStateOf<String?>(null)
    var taskDraft by mutableStateOf("")
    /** The card whose new-subtask row is open, and what is typed in it. */
    var addingSub by mutableStateOf<String?>(null)
    var subDraft by mutableStateOf("")
    /** Folded sections, by key (col:<status>, trash:tasks …), the same keys as the web's. */
    val folded = mutableStateMapOf<String, Boolean>().apply { initialFolds.forEach { put(it, true) } }
    /** The menu's Move to submenu is open (wider screens). */
    var moving by mutableStateOf(false)
    /** The List switched to the Board for this visit only (adding a subtask): never saved as the layout. */
    var boardForSubtask by mutableStateOf(false)
    fun isFolded(key: String) = folded[key] == true
    fun toggle(key: String) { folded[key] = !isFolded(key); save() }
    /** A card shown from elsewhere (the jump list) has its column unfolded first, as the web's kanUnfoldAround. */
    fun unfold(key: String) { if (folded.remove(key) != null) save() }
    private fun save() = saveFolds(folded.filterValues { it }.keys.toSortedSet())
}

// ─── Route ───

@Composable
fun KanbanRoute() {
    val p = currentProject()
    if (p == null) KanbanState("Select a project to use its Kanban board") else key(p) { KanbanProjectRoute(p) }
}

/**
 * A card to open when the board next shows (the shell's jump list, 3.9): the board opens it once, then clears
 * this. Null: nothing asked.
 */
object KanbanOpen {
    var taskId by mutableStateOf<String?>(null)
}

private const val PREFS = "crundi_kanban"
/** The folded sections' keys, one JSON array as the web keeps them. */
private const val FOLD_KEY = "fold"

/** The kept folds: a JSON array of keys (col:<status>, trash:tasks …); anything unreadable is no folds. */
fun kanbanFoldsRead(saved: String?): Set<String> = runCatching {
    mv.obitech.crundi.api.CrundiJson.parseToJsonElement(saved ?: return emptySet()).let { it as kotlinx.serialization.json.JsonArray }
        .mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { p -> p.isString }?.content }.toSet()
}.getOrDefault(emptySet())

fun kanbanFoldsWrite(keys: Set<String>): String = kotlinx.serialization.json.JsonArray(keys.sorted().map { kotlinx.serialization.json.JsonPrimitive(it) }).toString()

@Composable
private fun KanbanProjectRoute(project: String) {
    val services = LocalAppServices.current
    val api = services.api
    val nav = LocalNavigator.current
    val ctx = LocalContext.current
    val prefs = remember { ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE) }
    val phone = dsPhone()
    val loader = rememberLoader(project, events = arrayOf("kanban"), accept = { it.project == null || it.project.equals(project, true) }) {
        api.kanban.board(project, includeDeleted = true)
    }
    // Attachments are extra: a board whose media list fails still shows, without its counts.
    val media = rememberLoader(project, events = arrayOf("media", "kanban")) { KanbanMedia(api.media.list(project, includeGeneral = false, kind = "kanban")) }
    val actions = rememberActions { loader.refresh() }
    var view by remember(project) { mutableStateOf(KanbanView.Board) }
    var layout by remember { mutableStateOf(kanbanDefaultLayout(phone, prefs.getString("layout", null))) }
    var addStatus by remember { mutableStateOf(prefs.getString("addStatus", null)) }
    var attachTo by remember { mutableStateOf<Pair<KanbanTask, KanbanTodo?>?>(null) }
    val pick = rememberFilePicker { files ->
        val (t, d) = attachTo ?: return@rememberFilePicker
        attachTo = null
        actions.run {
            for (f in files) {
                val link = if (d == null) mapOf("type" to "task", "taskId" to t.id) else mapOf("type" to "todo", "taskId" to t.id, "todoId" to d.id)
                api.media.upload(f.name, f.size, project = project, link = link, open = f.open)
            }
            media.refresh()
        }
    }
    val collaborator = api.events.lastState?.role == "collaborator"
    val toast = mv.obitech.crundi.ui.workspace.rememberToast()
    val inspect = LocalInspectionMode.current
    // The folds of every project's board in one set, as the web's localStorage crundi_kanban_fold; nothing is written in pictures.
    val ui = remember {
        KanbanUi(kanbanFoldsRead(prefs.getString(FOLD_KEY, null))) { set -> if (!inspect) prefs.edit().putString(FOLD_KEY, kanbanFoldsWrite(set)).apply() }
    }
    val pickMedia = rememberFilePicker { files ->
        actions.run {
            for (f in files) api.media.upload(f.name, f.size, project = project, open = f.open)
            media.refresh()
        }
    }
    val cb = remember(project) {
        KanbanCallbacks(
            onAddTask = { t, s, d -> actions.run { api.kanban.addTask(project, t, description = d, status = s) } },
            onSaveTask = { task, t, d, s ->
                actions.run {
                    api.kanban.updateTask(project, task.id, title = t, description = d)
                    if (s != task.status) api.kanban.moveTask(project, task.id, s)
                }
            },
            onMove = { task, s, i -> loader.update { it.moved(task.id, s, i) }; actions.run { api.kanban.moveTask(project, task.id, s, i) } },
            onMoveTo = { task, s -> if (s != task.status) { loader.update { it.moved(task.id, s, Int.MAX_VALUE) }; actions.run { api.kanban.moveTask(project, task.id, s) } } },
            onDeleteTask = { t -> loader.update { b -> b.copy(tasks = b.tasks.filter { it.id != t.id }, deletedTasks = b.deletedTasks + t.copy(deleted = true)) }; actions.run { api.kanban.deleteTask(project, t.id) } },
            onRestoreTask = { t -> actions.run { api.kanban.restoreTask(project, t.id) } },
            onAddTodo = { t, text -> actions.run { api.kanban.addTodo(project, t.id, text) } },
            onToggleTodo = { t, d ->
                loader.update { it.withTodo(t.id, d.id) { x -> x.copy(done = !x.done) } }
                actions.run { api.kanban.updateTodo(project, t.id, d.id, done = !d.done) }
            },
            onRenameTodo = { t, d, text -> actions.run { api.kanban.updateTodo(project, t.id, d.id, text = text) } },
            onDeleteTodo = { t, d -> actions.run { api.kanban.deleteTodo(project, t.id, d.id) } },
            onRestoreTodo = { t, d -> actions.run { api.kanban.restoreTodo(project, t.id, d.id) } },
            onBrainstorm = { t ->
                actions.run(refresh = true) {
                    val root = api.mindmap.add(t.title)
                    api.mindmap.link(root.id, project, t.id)
                    for (d in t.todos.filter { !it.deleted }) api.mindmap.add(d.text, parentId = root.id)
                    nav.area(Area.MindMap)
                }
            },
            onOpenMindMap = { nav.area(Area.MindMap) },
            onOpenRun = { id -> nav.to(FactoryRoutes.run(id)) },
            onOpenMedia = { m -> nav.to(WorkspaceRoutes.mediaItem(m.id)) },
            onAttach = { t, d -> attachTo = t to d; pick() },
            onAddStatus = { s -> addStatus = s; prefs.edit().putString("addStatus", s).apply() },
            onUploadMedia = { pickMedia() },
            onOpenMediaLibrary = { nav.area(Area.Media) },
            onNotice = { toast(it) },
            onRetry = { loader.refresh(); media.refresh() },
        )
    }
    Box(Modifier.fillMaxSize()) {
        KanbanScreen(
            loader.load, view, { view = it }, cb,
            layout = layout, onLayout = { layout = it; prefs.edit().putString("layout", it.name.lowercase()).apply() },
            media = media.load.valueOrNull ?: KanbanMedia(), addStatus = addStatus, runLinks = !collaborator, ui = ui,
        )
        ActionError(actions)
    }
}

/** The board with [taskId] moved to [status] at [index] (among that column's other cards). */
fun KanbanBoard.moved(taskId: String, status: String, index: Int): KanbanBoard {
    val task = tasks.firstOrNull { it.id == taskId } ?: return this
    val rest = tasks.filter { it.id != taskId }
    val col = rest.filter { it.status == status && !it.deleted }
    val moved = task.copy(status = status)
    val out = rest.toMutableList()
    val at = if (index < col.size) out.indexOf(col[index]) else (out.indexOfLast { it.status == status }.let { if (it < 0) out.size else it + 1 })
    out.add(at.coerceIn(0, out.size), moved)
    return copy(tasks = out)
}

private fun KanbanBoard.withTodo(taskId: String, todoId: String, f: (KanbanTodo) -> KanbanTodo) =
    copy(tasks = tasks.map { t -> if (t.id != taskId) t else t.copy(todos = t.todos.map { if (it.id == todoId) f(it) else it }) })

// ─── Screen ───

/**
 * The Kanban. [view] is the cards, Trash or History; [layout] the cards' Board or List. [addStatus] is the column
 * Add task last went to; [runLinks] makes a card's run line open the run (not for a collaborator).
 */
@Composable
fun KanbanScreen(
    board: Load<KanbanBoard>,
    view: KanbanView,
    onView: (KanbanView) -> Unit,
    cb: KanbanCallbacks = KanbanCallbacks(),
    initialPopup: KanbanPopup? = null,
    layout: KanbanLayout = KanbanLayout.Board,
    onLayout: (KanbanLayout) -> Unit = {},
    media: KanbanMedia = KanbanMedia(),
    addStatus: String? = null,
    runLinks: Boolean = true,
    ui: KanbanUi = remember { KanbanUi() },
) {
    var popup by remember { mutableStateOf(initialPopup) }
    val phone = dsPhone()
    // A card asked for from elsewhere (the jump list): open it once the board has it.
    val asked = KanbanOpen.taskId
    LaunchedEffect(asked, board.valueOrNull) {
        val t = asked?.let { id -> board.valueOrNull?.tasks?.firstOrNull { it.id == id } } ?: return@LaunchedEffect
        val bd = board.valueOrNull
        ui.unfold(if (bd != null && t.status !in bd.statuses) "col:other" else "col:${t.status}")
        popup = KanbanPopup.EditTask(t)
        KanbanOpen.taskId = null
    }
    val b = board.valueOrNull
    val statuses = b?.statuses ?: listOf("backlog", "todo", "in_progress", "done")
    // Starts the new-subtask row on a card; another card's open row keeps what was typed in it.
    val startSub: (KanbanTask) -> Unit = { t ->
        val prev = ui.addingSub
        if (prev != null && prev != t.id && ui.subDraft.isNotBlank()) b?.tasks?.firstOrNull { it.id == prev }?.let { cb.onAddTodo(it, ui.subDraft.trim()) }
        if (prev != t.id) ui.subDraft = ""
        ui.addingSub = t.id
        // In the List a card has no subtask rows: the subtask is added on the board, for this visit only (the List
        // stays the saved layout), and the switch is said rather than done silently (as the web's).
        if (layout == KanbanLayout.List && view == KanbanView.Board && !ui.boardForSubtask) { ui.boardForSubtask = true; cb.onNotice("Showing the board to add a subtask") }
    }
    // What is shown: the saved layout, unless this visit went to the Board for a subtask.
    val shownLayout = if (ui.boardForSubtask) KanbanLayout.Board else layout
    val pickLayout: (KanbanLayout) -> Unit = { ui.boardForSubtask = false; onLayout(it) }
    val ctx = KanbanCtx(b ?: KanbanBoard(), media, ui, cb, popup, { popup = it }, phone, runLinks, startSub)
    Column(Modifier.fillMaxSize().padding(DsDimens.S3).testTag("kanban")) {
        KanbanBar(
            view, shownLayout, b?.deletedTasks?.size ?: 0, onView, pickLayout,
            onAdd = { popup = KanbanPopup.AddTask(addStatus?.takeIf { it in statuses } ?: statuses.first()) },
            mediaOpen = popup == KanbanPopup.Media, onMedia = { popup = if (popup == KanbanPopup.Media) null else KanbanPopup.Media },
        ) {
            // The Media popover hangs from its button (on the phone, the sheet below).
            DsPopover(popup == KanbanPopup.Media && !phone, { popup = null }, "Kanban media") { KanbanMediaBody(ctx.media.items, cb) { popup = null } }
        }
        Box(Modifier.fillMaxWidth().weight(1f)) {
            when (board) {
                is Load.Loading -> KanbanState("Loading the board")
                // The red alert with Retry, as every other tab's failed load (UAT 7c, part 4 line 6).
                is Load.Failed -> DsFailed(dsCouldNotLoad("the board", board.message), cb.onRetry)
                is Load.Ready -> when (view) {
                    KanbanView.Board -> if (shownLayout == KanbanLayout.List) KanbanListView(ctx) else KanbanBoardView(ctx)
                    KanbanView.Trash -> KanbanTrash(board.value, ui, cb)
                    KanbanView.History -> KanbanHistory(board.value.history)
                }
            }
        }
    }
    when (val p = popup) {
        null -> {}
        is KanbanPopup.AddTask -> DsDialog({ popup = null }, "Add task") {
            KanbanTaskForm(statuses, p.status, confirm = "Add task", onCancel = { popup = null }) { t, s, d -> cb.onAddStatus(s); cb.onAddTask(t, s, d); popup = null }
        }
        is KanbanPopup.EditTask -> DsDialog({ popup = null }, "Edit task") {
            KanbanTaskForm(statuses, p.task.status, p.task.title, p.task.description, confirm = "Save", onCancel = { popup = null }) { t, s, d -> cb.onSaveTask(p.task, t, d, s); popup = null }
        }
        is KanbanPopup.RenameTodo -> DsDialog({ popup = null }, "Rename subtask") {
            KanbanTextForm("Subtask", p.todo.text, "Save", onCancel = { popup = null }) { cb.onRenameTodo(p.task, p.todo, it); popup = null }
        }
        // The phone's menus are sheets; on a wider screen they hang from their "…" (KanbanMoreButton).
        is KanbanPopup.TaskMenu -> if (phone) DsBottomSheet({ popup = null }, title = p.task.title) { KanbanCardSheetRows(ctx, p.task) }
        is KanbanPopup.MoveTo -> if (phone) DsBottomSheet({ popup = null }, title = "Move to") { KanbanMoveSheetRows(ctx, p.task) }
        is KanbanPopup.TodoMenu -> if (phone) DsBottomSheet({ popup = null }, title = p.todo.text) { KanbanTodoSheetRows(ctx, p.task, p.todo) }
        // Attachments hang from their paperclip (DsPopover is a sheet on the phone); Media from its button.
        is KanbanPopup.Attachments -> {}
        KanbanPopup.Media -> if (phone) DsBottomSheet({ popup = null }, title = "Kanban media", form = true, dialog = true) { KanbanMediaBody(media.items, cb) { popup = null } }
    }
}

/** What every part of the board reads. */
@Stable
class KanbanCtx(
    val board: KanbanBoard,
    val media: KanbanMedia,
    val ui: KanbanUi,
    val cb: KanbanCallbacks,
    val popup: KanbanPopup?,
    val open: (KanbanPopup?) -> Unit,
    val phone: Boolean,
    val runLinks: Boolean,
    val startSub: (KanbanTask) -> Unit,
)

/** No project, loading, a failure with Retry: the words alone, in the middle (kan-state). */
@Composable
fun KanbanState(text: String, onRetry: (() -> Unit)? = null) {
    Box(Modifier.fillMaxSize().padding(horizontal = DsDimens.S4, vertical = DsDimens.S6), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Text(text, style = DsType.Label.copy(color = DsColors.T2, fontWeight = FontWeight.Normal), textAlign = TextAlign.Center)
            if (onRetry != null) DsButton("Retry", onRetry, small = true, icon = "refresh")
        }
    }
}

// ─── Toolbar ───

/**
 * Add task, then Trash (with its count), History and Media, then Board | List at the right. It folds by its own
 * width, never cutting Board | List: under 480 the three are icon buttons with their counts, under 360 Board | List
 * is its two icons, under 300 Add task is its plus. [mediaHost] wraps the Media button (its popover hangs there).
 */
@Composable
private fun KanbanBar(
    view: KanbanView,
    layout: KanbanLayout,
    trash: Int,
    onView: (KanbanView) -> Unit,
    onLayout: (KanbanLayout) -> Unit,
    onAdd: () -> Unit,
    mediaOpen: Boolean,
    onMedia: () -> Unit,
    mediaPopover: @Composable () -> Unit,
) {
    BoxWithConstraints(Modifier.fillMaxWidth().padding(bottom = DsDimens.S3)) {
        val f = kanbanBarFold(maxWidth)
        Row(Modifier.fillMaxWidth().testTag("kanban-bar"), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsButton("Add task", onAdd, variant = DsButtonVariant.Primary, small = true, icon = "plus", iconOnly = f.addIcon)
            val toggle = { v: KanbanView -> onView(if (view == v) KanbanView.Board else v) }
            if (f.icons) {
                DsIconButton("trash", if (trash > 0) "Trash, $trash" else "Trash", { toggle(KanbanView.Trash) }, on = view == KanbanView.Trash, open = view == KanbanView.Trash, count = trash.takeIf { it > 0 })
                DsIconButton("history", "History", { toggle(KanbanView.History) }, on = view == KanbanView.History, open = view == KanbanView.History)
            } else {
                DsToolButton("Trash", "trash", { toggle(KanbanView.Trash) }, on = view == KanbanView.Trash, count = trash)
                DsToolButton("History", "history", { toggle(KanbanView.History) }, on = view == KanbanView.History)
            }
            Box {
                if (f.icons) DsIconButton("image", "Media", onMedia, open = mediaOpen)
                else DsToolButton("Media", "image", onMedia, on = mediaOpen)
                mediaPopover()
            }
            Spacer(Modifier.weight(1f))
            DsSegmented(
                listOf("Board", "List"),
                // On Trash or History neither is picked (the web's seg with no aria-checked).
                if (view != KanbanView.Board) -1 else if (layout == KanbanLayout.List) 1 else 0,
                { i -> onLayout(if (i == 1) KanbanLayout.List else KanbanLayout.Board); if (view != KanbanView.Board) onView(KanbanView.Board) },
                modifier = Modifier.semantics { contentDescription = "Board or list" },
                icons = if (f.segIcons) listOf("kanban", "list") else emptyList(),
                iconOnly = f.segIcons,
            )
        }
    }
}

// ─── Board with drag ───

/** Where a dragged card is and where it would land. Bounds are in root coordinates. */
@Stable
class KanbanDrag {
    var task by mutableStateOf<KanbanTask?>(null)
    var pointer by mutableStateOf(Offset.Zero)
    var grab = Offset.Zero
    var width = 0
    val cards = mutableStateMapOf<String, Rect>()
    /** Each column's (or list group's) area by its key, and the status a card dropped there takes. */
    val columns = mutableStateMapOf<String, Rect>()
    val drops = HashMap<String, String>()
    /** Subtask rows: id -> (its card's task id, its area). Held there, a card hands out the subtask instead. */
    val todos = HashMap<String, Pair<String, Rect>>()
    /** A subtask is held (for a chat, terminal or notes page), not the card. */
    var sub = false
    /** Root coordinates plus this is window coordinates, where the panes' drop targets are. */
    var toWindow = Offset.Zero
    /** The board's area in the window: inside it the card under the finger is drawn here, not by the workbench. */
    var area = Rect.Zero

    fun todoAt(task: KanbanTask, at: Offset): KanbanTodo? =
        task.todos.firstOrNull { d -> !d.deleted && todos[d.id]?.let { it.first == task.id && it.second.contains(at) } == true }

    /** (group key, status, index among that column's other cards) for the pointer now. */
    fun target(board: KanbanBoard): Triple<String, String, Int>? {
        val t = task ?: return null
        // Over a chat, terminal or notes page in another pane: it goes there, not into a column.
        if (PaneDrop.target() != null) return null
        if (columns.isEmpty()) return null
        val key = columns.entries.firstOrNull { it.value.contains(pointer) }?.key
            ?: columns.entries.minByOrNull { e -> kotlin.math.abs(e.value.center.x - pointer.x) + kotlin.math.abs(e.value.center.y - pointer.y) }?.key ?: return null
        val status = drops[key] ?: return null
        val others = board.column(status).filter { it.id != t.id }
        val idx = others.indexOfFirst { o -> (cards[o.id]?.center?.y ?: Float.MAX_VALUE) > pointer.y }
        return Triple(key, status, if (idx < 0) others.size else idx)
    }
}

/**
 * Today's pointer drag (a held press, the clone under the finger, the 2 px accent drop line): a card is dropped
 * into a column at a place, or, in a workbench pane, onto a chat, terminal or notes page as its id (a held
 * subtask row hands out the subtask's id).
 */
private fun Modifier.kanbanDraggable(t: KanbanTask, drag: KanbanDrag, board: KanbanBoard, inPane: Boolean, onDrop: (KanbanTask, String, Int) -> Unit): Modifier =
    this.onGloballyPositioned { drag.cards[t.id] = it.boundsInRoot() }
        .alpha(if (drag.task?.id == t.id) DsKanbanDimens.DragFaded else 1f)
        .pointerInput(t.id, board) {
            val paneDrop = PaneDrop
            detectDragGesturesAfterLongPress(
                onDragStart = { off ->
                    val r = drag.cards[t.id] ?: return@detectDragGesturesAfterLongPress
                    val at = r.topLeft + off
                    drag.pointer = at
                    // Held on one of its subtasks: that subtask is what is carried (only to another pane).
                    val todo = if (inPane) drag.todoAt(t, at) else null
                    if (todo != null) { drag.sub = true; paneDrop.start("kanban-subtask", todo.id, todo.text, at + drag.toWindow); return@detectDragGesturesAfterLongPress }
                    drag.grab = off; drag.width = r.width.toInt(); drag.task = t
                    if (inPane) {
                        paneDrop.start("kanban-task", t.id, t.title, at + drag.toWindow)
                        paneDrop.ownGhost = drag.area
                    }
                },
                onDrag = { ch, amt -> ch.consume(); drag.pointer += amt; if (inPane) paneDrop.finger = drag.pointer + drag.toWindow },
                onDragEnd = {
                    if (drag.sub) { drag.sub = false; paneDrop.drop(); return@detectDragGesturesAfterLongPress }
                    // Let go over a chat, terminal or notes page: its id goes there and the board stays as it was.
                    if (inPane && paneDrop.target() != null) { drag.task = null; paneDrop.drop(); return@detectDragGesturesAfterLongPress }
                    if (inPane) paneDrop.cancel()
                    val tg = drag.target(board); val d = drag.task
                    drag.task = null
                    if (tg != null && d != null) {
                        val oldIdx = board.column(d.status).indexOfFirst { it.id == d.id }
                        if (tg.second != d.status || tg.third != oldIdx) onDrop(d, tg.second, tg.third)
                    }
                },
                onDragCancel = { drag.task = null; drag.sub = false; if (inPane) paneDrop.cancel() },
            )
        }

/** The area a board or list is drawn in: where the drag measures from, the edge scroll while a card is held, and the clone under the finger. */
@Composable
private fun DragArea(drag: KanbanDrag, scroll: androidx.compose.foundation.ScrollState, horizontal: Boolean, clone: @Composable (KanbanTask) -> Unit, content: @Composable () -> Unit) {
    var origin by remember { mutableStateOf(Offset.Zero) }
    var viewport by remember { mutableStateOf(Rect.Zero) }
    // Only while a card is held: near an edge the board scrolls under it.
    LaunchedEffect(drag.task, horizontal) {
        val edge = 72f
        while (drag.task != null) {
            val p = drag.pointer
            val d = if (horizontal) when { p.x < viewport.left + edge -> -18f; p.x > viewport.right - edge -> 18f; else -> 0f }
            else when { p.y < viewport.top + edge -> -18f; p.y > viewport.bottom - edge -> 18f; else -> 0f }
            if (d != 0f) scroll.scrollBy(d)
            delay(16)
        }
    }
    Box(Modifier.fillMaxSize().onGloballyPositioned { val r = it.boundsInRoot(); origin = r.topLeft; viewport = r; drag.toWindow = it.positionInWindow() - r.topLeft; drag.area = r.translate(drag.toWindow) }) {
        content()
        // The card under the finger while it is over the board (beyond it the workbench draws the held label).
        if (viewport.contains(drag.pointer)) drag.task?.let { t ->
            val d = LocalDensity.current
            Box(
                Modifier
                    .offset { IntOffset((drag.pointer.x - drag.grab.x - origin.x).toInt(), (drag.pointer.y - drag.grab.y - origin.y).toInt()) }
                    .width(with(d) { drag.width.toDp() })
                    .rotate(DsKanbanDimens.DragTilt)
                    .alpha(DsKanbanDimens.DragAlpha)
                    .shadow(DsDimens.S4, DsDimens.ShapeCard),
            ) { clone(t) }
        }
    }
}

@Composable
private fun DropLine() = Box(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S05).height(DsKanbanDimens.DropLine).background(DsColors.Accent, DsDimens.ShapeCtl))

@Composable
private fun KanbanBoardView(c: KanbanCtx) {
    val drag = remember { KanbanDrag() }
    val groups = kanbanGroups(c.board)
    val inPane = LocalPane.current != null
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val stack = kanbanStacked(maxWidth)
        val scroll = rememberScrollState()
        val target = drag.target(c.board)
        DragArea(drag, scroll, horizontal = !stack, clone = { KanbanCard(it, c.copyQuiet(), dragging = true) }) {
            if (stack) {
                Column(Modifier.fillMaxSize().verticalScroll(scroll).testTag("kanban-board"), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                    for (g in groups) Column(Modifier.fillMaxWidth()) {
                        val folded = c.ui.isFolded(g.key)
                        ColumnHead(g, onToggle = { c.ui.toggle(g.key) }, folded = folded, strong = true)
                        // The phone's head has its hairline and no room under it of its own: the first card sits 8 below (UAT F14).
                        if (!folded && c.phone) Spacer(Modifier.height(DsDimens.S2))
                        if (!folded) ColumnBody(c, g, drag, target, inPane, Modifier.fillMaxWidth())
                    }
                    Spacer(Modifier.height(DsDimens.S6))
                }
            } else {
                val gap = DsKanbanDimens.ColGap
                val w = ((maxWidth - gap * (groups.size - 1)) / groups.size.coerceAtLeast(1)).coerceIn(DsKanbanDimens.ColMin, DsKanbanDimens.ColMax)
                Row(Modifier.fillMaxSize().horizontalScroll(scroll).testTag("kanban-board"), horizontalArrangement = Arrangement.spacedBy(gap)) {
                    for (g in groups) Column(Modifier.width(w).fillMaxHeight()) {
                        ColumnHead(g, strong = true)
                        ColumnBody(c, g, drag, target, inPane, Modifier.fillMaxWidth().weight(1f, fill = false).verticalScroll(rememberScrollState()))
                    }
                }
            }
        }
    }
}

/** A drawing of a card with no menus or fields open: the clone under the finger. */
private fun KanbanCtx.copyQuiet() = KanbanCtx(board, media, KanbanUi(), KanbanCallbacks(), null, {}, phone, false) {}

/**
 * A column's head: on the board its name 13 / 500 --t1 and a mono count 12 (the web's kan-col__h), a List group's
 * the plain section head; --warn for Other; folding when the columns stack.
 */
@Composable
private fun ColumnHead(g: KanbanGroup, onToggle: (() -> Unit)? = null, folded: Boolean = false, strong: Boolean = false) {
    DsSectionHead(g.label, count = g.tasks.size.toString(), folded = folded, onToggle = onToggle, warn = g.other, strong = strong)
}

@Composable
private fun ColumnBody(c: KanbanCtx, g: KanbanGroup, drag: KanbanDrag, target: Triple<String, String, Int>?, inPane: Boolean, modifier: Modifier) {
    val over = target?.first == g.key
    DisposableEffect(g.key) { onDispose { drag.columns.remove(g.key); drag.drops.remove(g.key) } }
    drag.drops[g.key] = g.drop
    Column(
        modifier.onGloballyPositioned { drag.columns[g.key] = it.boundsInRoot() }.padding(bottom = DsDimens.S05),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        val visible = g.tasks.filter { it.id != drag.task?.id }
        for (t in g.tasks) {
            val vi = visible.indexOf(t)
            if (over && vi >= 0 && target?.third == vi) DropLine()
            key(t.id) {
                Box(Modifier.kanbanDraggable(t, drag, c.board, inPane, c.cb.onMove)) {
                    KanbanCard(t, c, onTodoPlaced = { d, r -> drag.todos[d.id] = t.id to r })
                }
                DisposableEffect(t.id) { onDispose { drag.cards.remove(t.id) } }
            }
        }
        if (over && target?.third == visible.size) DropLine()
        if (!g.other) {
            if (c.ui.addingIn == g.drop) NewTaskCard(c.ui, g.label) { c.cb.onAddTask(it, g.drop, "") }
            else DsDashedSlot("Add task", { c.ui.addingIn = g.drop; c.ui.taskDraft = "" })
        }
    }
}

/**
 * The blank card a column's Add task opens: Enter adds and stays open for the next one, Esc closes it, leaving it
 * saves what was typed; the draft lives through a refresh.
 */
@Composable
private fun NewTaskCard(ui: KanbanUi, column: String, onAdd: (String) -> Unit) {
    val focus = remember { FocusRequester() }
    var had by remember { mutableStateOf(false) }
    val inspect = LocalInspectionMode.current
    LaunchedEffect(Unit) { if (!inspect) runCatching { focus.requestFocus() } }
    val add = { val t = ui.taskDraft.trim(); ui.taskDraft = ""; if (t.isNotEmpty()) onAdd(t) }
    Box(
        Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
            .padding(DsDimens.Hairline + DsDimens.CardPad),
    ) {
        BasicTextField(
            ui.taskDraft, { ui.taskDraft = it }, singleLine = true,
            textStyle = DsType.CardTitle, cursorBrush = SolidColor(DsColors.T1),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { add() }),
            modifier = Modifier.fillMaxWidth().focusRequester(focus)
                .semantics { contentDescription = "New task in $column" }
                .onFocusChanged { if (it.isFocused) had = true else if (had) { had = false; add(); ui.addingIn = null } }
                .onPreviewKeyEvent { e -> if (e.key == Key.Escape && e.type == KeyEventType.KeyDown) { ui.taskDraft = ""; ui.addingIn = null; true } else false },
            decorationBox = { inner ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (ui.taskDraft.isEmpty()) Text("Task title, Enter to add", style = DsType.CardTitle.copy(color = DsColors.T3, fontWeight = FontWeight.Normal), maxLines = 1)
                    inner()
                }
            },
        )
    }
}

// ─── Card ───

/**
 * A card (kan-card): the title 13 / 500 and its body (4 lines at most), its subtasks under a hairline, then the
 * meta row: the done count and progress line, attachments, Mind map links, the run (O3), and "…" (in the title
 * row on a card with no subtasks, which offers "+ Subtask" instead). Tap opens Edit.
 */
@Composable
fun KanbanCard(task: KanbanTask, c: KanbanCtx, dragging: Boolean = false, onTodoPlaced: ((KanbanTodo, Rect) -> Unit)? = null) {
    val todos = task.todos.filter { !it.deleted }
    val adding = c.ui.addingSub == task.id
    val compact = todos.isEmpty() && !adding
    val clips = c.media.byTask[task.id].orEmpty()
    Box(if (dragging) Modifier.border(DsDimens.Hairline, DsColors.Accent.copy(alpha = .55f), DsDimens.ShapeCard) else Modifier) {
        DsCard(Modifier.fillMaxWidth().testTag("kanban-card"), onClick = { c.open(KanbanPopup.EditTask(task)) }) {
            Column(Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Text(task.title, style = DsType.CardTitle, modifier = Modifier.weight(1f))
                    if (compact) KanbanMoreButton(c, task, Modifier.offset(y = -DsDimens.S05))
                }
                if (task.description.isNotBlank()) Text(
                    task.description, style = DsType.Desc, maxLines = DsKanbanDimens.BodyLines, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = DsKanbanDimens.BodyGap),
                )
                if (!compact) Column(
                    Modifier.padding(top = DsKanbanDimens.PartGap).fillMaxWidth()
                        .drawBehind { drawLine(DsColors.Line, Offset(0f, 0f), Offset(size.width, 0f), DsDimens.Hairline.toPx()) }
                        .padding(top = DsDimens.S2),
                ) {
                    for (d in todos) key(d.id) {
                        SubtaskRow(c, task, d, if (onTodoPlaced == null) Modifier else Modifier.onGloballyPositioned { onTodoPlaced(d, it.boundsInRoot()) })
                    }
                    if (adding) NewSubtaskRow(c, task)
                }
                // One row, always (UAT F9): the run's line gives way with an ellipsis, so "…" (or "+ Subtask") keeps its end.
                KanbanMetaRow(
                    Modifier.fillMaxWidth().padding(top = DsKanbanDimens.MetaGap),
                    done = if (todos.isEmpty()) null else ({
                        Row(Modifier.height(DsDimens.HPill), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                            DsIcon("check", size = DsKanbanDimens.MetaIcon, tint = DsColors.T3)
                            Text("${todos.count { it.done }}/${todos.size}", style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono), maxLines = 1)
                        }
                    }),
                    progress = if (todos.isEmpty()) null else ({ DsProgressLine(todos.count { it.done }, todos.size, Modifier.fillMaxWidth()) }),
                    links = if (clips.isEmpty() && task.mindmapNodes.isEmpty()) null else ({
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsKanbanDimens.MetaGap)) {
                            if (clips.isNotEmpty()) Box {
                                DsMetaButton("paperclip", clips.size.toString(), "Attachments, ${clips.size}", { c.open(KanbanPopup.Attachments(task)) })
                                AttachmentsPopover(c, task, null)
                            }
                            if (task.mindmapNodes.isNotEmpty()) DsMetaButton("network", task.mindmapNodes.size.toString(), "Linked ideas in the Mind map, ${task.mindmapNodes.size}", c.cb.onOpenMindMap)
                        }
                    }),
                    run = task.run?.takeIf { it.id.isNotEmpty() }?.let { r -> { RunLine(r, if (c.runLinks) ({ c.cb.onOpenRun(r.id) }) else null) } },
                    end = {
                        if (compact) DsButton("Subtask", { c.startSub(task) }, variant = DsButtonVariant.Ghost, small = true, icon = "plus")
                        else KanbanMoreButton(c, task)
                    },
                )
            }
        }
    }
}

/**
 * A card's meta row (the web's kan-meta, one row): the done count, the progress line (it takes what is left, at
 * least 24), the attachment and Mind map buttons, the run, then the end ("…" or "+ Subtask") at the row's end,
 * 12 apart. Every part keeps its width but the run, which shrinks first with its line cut, then the progress line.
 */
@Composable
private fun KanbanMetaRow(
    modifier: Modifier,
    done: (@Composable () -> Unit)?,
    progress: (@Composable () -> Unit)?,
    links: (@Composable () -> Unit)?,
    run: (@Composable () -> Unit)?,
    end: @Composable () -> Unit,
) {
    val slots: List<@Composable () -> Unit> = listOf(done ?: {}, progress ?: {}, links ?: {}, run ?: {}, end)
    androidx.compose.ui.layout.Layout(contents = slots, modifier = modifier.testTag("kanban-meta")) { ms, cs ->
        val gap = DsKanbanDimens.MetaGap.roundToPx()
        val minP = DsKanbanDimens.ProgressMinW.roundToPx()
        val loose = cs.copy(minWidth = 0, minHeight = 0)
        val d = ms[0].firstOrNull()?.measure(loose)
        val l = ms[2].firstOrNull()?.measure(loose)
        val e = ms[4].first().measure(loose)
        val hasP = ms[1].isNotEmpty()
        val fixed = listOfNotNull(d, l, e).sumOf { it.width }
        val parts = listOfNotNull(d, if (hasP) Unit else null, l, if (ms[3].isNotEmpty()) Unit else null, e).size
        val free = (cs.maxWidth - fixed - gap * (parts - 1).coerceAtLeast(0)).coerceAtLeast(0)
        val r = ms[3].firstOrNull()?.measure(loose.copy(maxWidth = (free - if (hasP) minP else 0).coerceAtLeast(0)))
        val p = ms[1].firstOrNull()?.measure(loose.copy(minWidth = 0, maxWidth = (free - (r?.width ?: 0)).coerceAtLeast(0)).let { k -> k.copy(minWidth = k.maxWidth) })
        val h = listOfNotNull(d, p, l, r, e).maxOf { it.height }
        layout(cs.maxWidth, h) {
            var x = 0
            for (pl in listOfNotNull(d, p, l, r)) { pl.placeRelative(x, (h - pl.height) / 2); x += pl.width + gap }
            e.placeRelative(cs.maxWidth - e.width, (h - e.height) / 2)
        }
    }
}

/** The run a card's move started (O3): the still dot, "Factory" and the mono short id in --t2, then the run's line (in its tone, cut to fit). */
@Composable
fun RunLine(run: KanbanRun, onOpen: (() -> Unit)?, modifier: Modifier = Modifier) {
    Row(
        modifier.height(DsDimens.HPill).then(if (onOpen != null) Modifier.dsPressRow(onOpen) else Modifier).padding(horizontal = DsDimens.S1).testTag("kanban-run"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S15),
    ) {
        DsStatusDot(kanbanRunDot(run))
        Text(
            buildAnnotatedString {
                append("Factory ")
                withStyle(SpanStyle(fontFamily = DsType.Mono)) { append(run.short.ifEmpty { run.id }) }
            },
            style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, softWrap = false,
        )
        // The run's words take its tone (waiting on you --warn, failed --bad) and give way with an ellipsis.
        val ink = when (run.tone) { "warn" -> DsColors.Warn; "bad" -> DsColors.Bad; else -> DsColors.T2 }
        if (run.line.isNotEmpty()) Text(run.line, style = DsType.Meta.copy(color = ink), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
    }
}

/** A row that opens something: the pressed --bg3 on radius 8, as a meta button. */
@Composable
private fun Modifier.dsPressRow(onClick: () -> Unit): Modifier {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    return this.background(if (pressed) DsColors.Pressed else Color.Transparent, DsDimens.ShapeCtl)
        .clickable(interactionSource = src, indication = null, role = Role.Button, onClickLabel = "Open the run", onClick = onClick)
}

/** A subtask: its 16 checkbox, the text 12.5 --t2 (done --t3, never struck through), its paperclip count and "…". */
@Composable
private fun SubtaskRow(c: KanbanCtx, task: KanbanTask, d: KanbanTodo, modifier: Modifier) {
    val clips = c.media.byTodo[d.id].orEmpty()
    // The web's kan-sub: 2 above and below, the 16 box at the text's first line, no 44 touch row (the card is the row).
    // The row is the checkbox's target (the 16 box alone is too small to touch).
    Row(
        modifier.fillMaxWidth()
            .toggleable(value = d.done, interactionSource = remember { MutableInteractionSource() }, indication = null, role = Role.Checkbox) { c.cb.onToggleTodo(task, d) }
            .padding(vertical = DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsCheckbox(d.done, { c.cb.onToggleTodo(task, d) }, Modifier.clearAndSetSemantics { }, compact = true)
        Text(d.text, style = DsType.Desc.copy(color = if (d.done) DsColors.T3 else DsColors.T2), modifier = Modifier.weight(1f))
        if (clips.isNotEmpty()) Box {
            DsMetaButton("paperclip", clips.size.toString(), "Subtask media, ${clips.size}", { c.open(KanbanPopup.Attachments(task, d)) })
            AttachmentsPopover(c, task, d)
        }
        Box {
            val open = (c.popup as? KanbanPopup.TodoMenu)?.todo?.id == d.id
            DsIconButton("more", "Subtask actions", { c.open(KanbanPopup.TodoMenu(task, d)) }, row = true, open = open)
            if (!c.phone) DsMenu(open, { c.open(null) }, title = d.text, alignEnd = true) { KanbanTodoMenuItems(c, task, d) }
        }
    }
}

/** A subtask being typed: the dashed box, then the field. Enter adds and stays open, Esc closes, leaving it saves. */
@Composable
private fun NewSubtaskRow(c: KanbanCtx, task: KanbanTask) {
    val focus = remember { FocusRequester() }
    var had by remember { mutableStateOf(false) }
    val inspect = LocalInspectionMode.current
    LaunchedEffect(Unit) { if (!inspect) runCatching { focus.requestFocus() } }
    val add = { val t = c.ui.subDraft.trim(); c.ui.subDraft = ""; if (t.isNotEmpty()) c.cb.onAddTodo(task, t) }
    Row(Modifier.fillMaxWidth().heightIn(min = DsDimens.HSm), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        DsGhostCheck()
        BasicTextField(
            c.ui.subDraft, { c.ui.subDraft = it }, singleLine = true,
            textStyle = DsType.Desc.copy(color = DsColors.T1), cursorBrush = SolidColor(DsColors.T1),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { add() }),
            modifier = Modifier.weight(1f).focusRequester(focus).semantics { contentDescription = "New subtask" }
                .onFocusChanged { if (it.isFocused) had = true else if (had) { had = false; add(); c.ui.addingSub = null } }
                .onPreviewKeyEvent { e -> if (e.key == Key.Escape && e.type == KeyEventType.KeyDown) { c.ui.subDraft = ""; c.ui.addingSub = null; true } else false },
            decorationBox = { inner ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (c.ui.subDraft.isEmpty()) Text("New subtask, Enter to add", style = DsType.Desc.copy(color = DsColors.T3), maxLines = 1)
                    inner()
                }
            },
        )
    }
}

/** A card's "…": its menu hangs from it on a wider screen; the phone's is a sheet (KanbanScreen). */
@Composable
private fun KanbanMoreButton(c: KanbanCtx, task: KanbanTask, modifier: Modifier = Modifier) {
    Box(modifier) {
        val open = (c.popup as? KanbanPopup.TaskMenu)?.task?.id == task.id
        DsIconButton("more", "Task actions", { c.ui.moving = false; c.open(KanbanPopup.TaskMenu(task)) }, row = true, open = open)
        if (!c.phone) DsMenu(open, { c.ui.moving = false; c.open(null) }, title = task.title, alignEnd = true) { KanbanCardMenuItems(c, task) }
    }
}

/** The card's menu: Add subtask, Attach media, Brainstorm in the Mind map, Edit, Move to (the current column ticked), then Delete (to Trash, no question). */
@Composable
fun ColumnScope.KanbanCardMenuItems(c: KanbanCtx, task: KanbanTask) {
    val close = { c.ui.moving = false; c.open(null) }
    DsMenuItem("Add subtask", { close(); c.startSub(task) }, tick = false, icon = "plus")
    DsMenuItem("Attach media", { close(); c.cb.onAttach(task, null) }, tick = false, icon = "paperclip")
    DsMenuItem("Brainstorm in the Mind map", { close(); c.cb.onBrainstorm(task) }, tick = false, icon = "mindmap")
    DsMenuItem("Edit", { c.ui.moving = false; c.open(KanbanPopup.EditTask(task)) }, tick = false, icon = "pencil")
    Box {
        DsMenuItem("Move to", { c.ui.moving = !c.ui.moving }, tick = false, icon = "move", trailing = { DsSubmenuChevron() })
        DsMenu(c.ui.moving, { c.ui.moving = false }, title = "Move to", beside = true) { KanbanMoveItems(c, task) }
    }
    DsMenuSeparator()
    DsMenuItem("Delete", { close(); c.cb.onDeleteTask(task) }, tick = false, icon = "trash", danger = true)
}

/** Move to's columns, the card's own ticked. */
@Composable
fun ColumnScope.KanbanMoveItems(c: KanbanCtx, task: KanbanTask) {
    for ((s, cur) in kanbanMoveTargets(c.board, task)) DsMenuItem(kanbanTitle(s), { c.ui.moving = false; c.open(null); c.cb.onMoveTo(task, s) }, selected = cur)
}

/** The phone's card sheet: the same rows; Move to drills in. */
@Composable
fun ColumnScope.KanbanCardSheetRows(c: KanbanCtx, task: KanbanTask) {
    val close = { c.open(null) }
    DsSheetRow("plus", "Add subtask", { close(); c.startSub(task) })
    DsSheetRow("paperclip", "Attach media", { close(); c.cb.onAttach(task, null) })
    DsSheetRow("mindmap", "Brainstorm in the Mind map", { close(); c.cb.onBrainstorm(task) })
    DsSheetRow("pencil", "Edit", { c.open(KanbanPopup.EditTask(task)) })
    DsSheetRow("move", "Move to", { c.open(KanbanPopup.MoveTo(task)) }, chevron = true)
    DsSheetSeparator()
    DsSheetRow("trash", "Delete", { close(); c.cb.onDeleteTask(task) }, danger = true)
}

/** The phone's Move to: Back to the card's sheet, then the columns, the card's own ticked. */
@Composable
fun ColumnScope.KanbanMoveSheetRows(c: KanbanCtx, task: KanbanTask) {
    DsSheetRow("chevron-left", "Back", { c.open(KanbanPopup.TaskMenu(task)) })
    DsSheetSeparator()
    for ((s, cur) in kanbanMoveTargets(c.board, task)) DsSheetRow(null, kanbanTitle(s), { c.open(null); c.cb.onMoveTo(task, s) }, ticked = cur, tickAtEnd = true)
}

/** The subtask's menu: Mark done or not done, Attach media, Rename, Delete. */
@Composable
fun ColumnScope.KanbanTodoMenuItems(c: KanbanCtx, task: KanbanTask, d: KanbanTodo) {
    val close = { c.open(null) }
    DsMenuItem(if (d.done) "Mark not done" else "Mark done", { close(); c.cb.onToggleTodo(task, d) }, tick = false, icon = "check")
    DsMenuItem("Attach media", { close(); c.cb.onAttach(task, d) }, tick = false, icon = "paperclip")
    DsMenuItem("Rename", { c.open(KanbanPopup.RenameTodo(task, d)) }, tick = false, icon = "pencil")
    DsMenuSeparator()
    DsMenuItem("Delete", { close(); c.cb.onDeleteTodo(task, d) }, tick = false, icon = "trash", danger = true)
}

@Composable
fun ColumnScope.KanbanTodoSheetRows(c: KanbanCtx, task: KanbanTask, d: KanbanTodo) {
    val close = { c.open(null) }
    DsSheetRow("check", if (d.done) "Mark not done" else "Mark done", { close(); c.cb.onToggleTodo(task, d) })
    DsSheetRow("paperclip", "Attach media", { close(); c.cb.onAttach(task, d) })
    DsSheetRow("pencil", "Rename", { c.open(KanbanPopup.RenameTodo(task, d)) })
    DsSheetSeparator()
    DsSheetRow("trash", "Delete", { close(); c.cb.onDeleteTodo(task, d) }, danger = true)
}

/** A card's (or subtask's) attachments, hanging from its paperclip: the thumbnails, then "+" (Attach). A sheet on the phone. */
@Composable
private fun AttachmentsPopover(c: KanbanCtx, task: KanbanTask, d: KanbanTodo?) {
    val p = c.popup as? KanbanPopup.Attachments
    val open = p != null && p.task.id == task.id && p.todo?.id == d?.id
    DsPopover(open, { c.open(null) }, "Attachments") {
        val items = if (d == null) c.media.byTask[task.id].orEmpty() else c.media.byTodo[d.id].orEmpty()
        MediaThumbs(items, { c.open(null); c.cb.onOpenMedia(it) }) { c.open(null); c.cb.onAttach(task, d) }
    }
}

/**
 * The toolbar's Media (the web's "Media · Kanban" window): the board's attachments, "+" to upload to the project,
 * and All media, the whole library (search, the other kinds and projects, delete).
 */
@Composable
fun KanbanMediaBody(items: List<MediaItem>, cb: KanbanCallbacks, close: () -> Unit) {
    MediaThumbs(items, { close(); cb.onOpenMedia(it) }, addLabel = "Upload") { close(); cb.onUploadMedia() }
    Row(Modifier.fillMaxWidth().padding(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S2), horizontalArrangement = Arrangement.End) {
        DsButton("All media", { close(); cb.onOpenMediaLibrary() }, variant = DsButtonVariant.Ghost, small = true, icon = "images")
    }
}

/** 56 thumbnails, 8 apart, then "+" when [onAdd] is given. A thumbnail opens the viewer. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MediaThumbs(items: List<MediaItem>, onOpen: (MediaItem) -> Unit, addLabel: String = "Attach", onAdd: (() -> Unit)?) {
    if (items.isEmpty() && onAdd == null) { DsEmptyLine("No Kanban media yet"); return }
    FlowRow(
        Modifier.fillMaxWidth().padding(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S1, bottom = DsDimens.S2),
        horizontalArrangement = Arrangement.spacedBy(DsKanbanDimens.ThumbGap), verticalArrangement = Arrangement.spacedBy(DsKanbanDimens.ThumbGap),
    ) {
        for (m in items) key(m.id) {
            val img = if (m.kind == "image" && !LocalInspectionMode.current) rememberServerImage(m.rawPath, maxPx = 168) else null
            DsThumb(m.originalName, { onOpen(m) }, image = img, icon = mv.obitech.crundi.ui.workspace.media.mediaIcon(m.kind))
        }
        if (onAdd != null) DsThumb(addLabel, onAdd, add = true)
    }
}

// ─── List (O2) ───

/** One section per column (folding), a two-line row per card: tap opens Edit, "…" the card's menu; rows drag to reorder or move between groups. */
@Composable
private fun KanbanListView(c: KanbanCtx) {
    val drag = remember { KanbanDrag() }
    val scroll = rememberScrollState()
    val inPane = LocalPane.current != null
    val target = drag.target(c.board)
    DragArea(drag, scroll, horizontal = false, clone = { t -> Box(Modifier.background(DsColors.Bg2, DsDimens.ShapeCard)) { ListRow(c.copyQuiet(), t, false) } }) {
        Column(Modifier.fillMaxSize().verticalScroll(scroll).testTag("kanban-list"), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            for (g in kanbanGroups(c.board)) Column(Modifier.fillMaxWidth()) {
                val folded = c.ui.isFolded(g.key)
                ColumnHead(g, onToggle = { c.ui.toggle(g.key) }, folded = folded)
                if (!folded) {
                    DisposableEffect(g.key) { onDispose { drag.columns.remove(g.key); drag.drops.remove(g.key) } }
                    drag.drops[g.key] = g.drop
                    Column(Modifier.fillMaxWidth().onGloballyPositioned { drag.columns[g.key] = it.boundsInRoot() }) {
                        if (g.tasks.isEmpty()) DsEmptyLine("No cards")
                        val visible = g.tasks.filter { it.id != drag.task?.id }
                        g.tasks.forEachIndexed { i, t ->
                            val vi = visible.indexOf(t)
                            if (target?.first == g.key && vi >= 0 && target.third == vi) DropLine()
                            key(t.id) {
                                Box(Modifier.kanbanDraggable(t, drag, c.board, inPane, c.cb.onMove)) { ListRow(c, t, c.phone && i < g.tasks.lastIndex) }
                                DisposableEffect(t.id) { onDispose { drag.cards.remove(t.id) } }
                            }
                        }
                        if (target?.first == g.key && target.third == visible.size) DropLine()
                    }
                }
            }
            Spacer(Modifier.height(DsDimens.S6))
        }
    }
}

@Composable
private fun ListRow(c: KanbanCtx, t: KanbanTask, divider: Boolean) {
    val n = c.media.byTask[t.id].orEmpty().size
    val sub = kanbanListSub(t, n)
    DsListRow(
        t.title, Modifier.fillMaxWidth().testTag("kanban-row"), sub = sub.ifEmpty { null }, subRich = kanbanListSubRich(t, n).takeIf { it.isNotEmpty() }, divider = divider,
        lead = { DsIcon("kanban", size = DsDimens.IconBtn, tint = DsColors.T3) },
        onClick = { c.open(KanbanPopup.EditTask(t)) }, onClickLabel = "Edit",
        trailing = { KanbanMoreButton(c, t) },
    )
}

// ─── The dialogs: Add task, Edit, Rename (a sheet on the phone) ───

/** Title, Column and Description, then Cancel and the [confirm] button. */
@Composable
fun ColumnScope.KanbanTaskForm(
    statuses: List<String>,
    status: String,
    initialTitle: String = "",
    initialDescription: String = "",
    confirm: String,
    onCancel: () -> Unit,
    onSave: (title: String, status: String, description: String) -> Unit,
) {
    var t by remember { mutableStateOf(initialTitle) }
    var d by remember { mutableStateOf(initialDescription) }
    var s by remember { mutableStateOf(status) }
    var picking by remember { mutableStateOf(false) }
    val options = (if (status !in statuses) listOf(status) else emptyList()) + statuses
    val label = { x: String -> if (x !in statuses) "Other ($x)" else kanbanTitle(x) }
    // Three fields: with all three changed, closing asks first (ruling 34), as the web's CrundiDS.form.
    DsFormLeave(DsLeave.of(false, initialTitle to t, status to s, initialDescription to d))
    Column(Modifier.fillMaxWidth().padding(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        Column {
            DsFieldLabel("Title")
            DsTextField(t, { t = it }, Modifier.fillMaxWidth().testTag("kanban-title"))
        }
        Column {
            DsFieldLabel("Column")
            Box {
                DsSelectField(label(s), { picking = true }, Modifier.fillMaxWidth(), open = picking)
                DsMenu(picking, { picking = false }) { for (x in options) DsMenuItem(label(x), { s = x; picking = false }, selected = x == s) }
            }
        }
        Column {
            DsFieldLabel("Description")
            DsTextArea(d, { d = it }, Modifier.fillMaxWidth(), minLines = 5)
        }
        FormActions(confirm, enabled = t.isNotBlank(), onCancel = onCancel) { onSave(t.trim(), s, d) }
    }
}

/** One field (Rename subtask), then Cancel and Save. */
@Composable
fun ColumnScope.KanbanTextForm(label: String, initial: String, confirm: String, onCancel: () -> Unit, onSave: (String) -> Unit) {
    var v by remember { mutableStateOf(initial) }
    Column(Modifier.fillMaxWidth().padding(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        Column {
            DsFieldLabel(label)
            DsTextField(v, { v = it }, Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { if (v.isNotBlank()) onSave(v.trim()) }))
        }
        FormActions(confirm, enabled = v.isNotBlank(), onCancel = onCancel) { onSave(v.trim()) }
    }
}

/** Cancel and the confirm button at the end (sharing the width on the phone). */
@Composable
private fun FormActions(confirm: String, enabled: Boolean, onCancel: () -> Unit, onConfirm: () -> Unit) {
    val cancel = dsFormCancel(onCancel)
    DsFoot { tall ->
        DsButton("Cancel", cancel, tall)
        DsButton(confirm, onConfirm, tall, variant = DsButtonVariant.Primary, enabled = enabled)
    }
}

// ─── Trash and History ───

/** Two folding sections (Deleted tasks, Deleted subtasks) with their counts; quiet rows with Restore; each its own empty line. */
@Composable
private fun KanbanTrash(board: KanbanBoard, ui: KanbanUi, cb: KanbanCallbacks) {
    val seen = HashSet<String>()
    val deletedTodos = (board.tasks + board.deletedTasks).filter { seen.add(it.id) }.flatMap { t -> t.todos.filter { it.deleted }.map { t to it } }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("kanban-trash"), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        Column {
            DsSectionHead("Deleted tasks", count = board.deletedTasks.size.toString(), folded = ui.isFolded("trash:tasks"), onToggle = { ui.toggle("trash:tasks") })
            if (!ui.isFolded("trash:tasks")) {
                if (board.deletedTasks.isEmpty()) DsEmptyLine("No deleted tasks")
                for (t in board.deletedTasks) key(t.id) {
                    TrashRow(t.title, listOf(kanbanTitle(t.status), ago(t.deletedAt).let { if (it.isEmpty()) "" else "deleted $it" }).filter { it.isNotEmpty() }.joinToString(" · ")) { cb.onRestoreTask(t) }
                }
            }
        }
        Column {
            DsSectionHead("Deleted subtasks", count = deletedTodos.size.toString(), folded = ui.isFolded("trash:subs"), onToggle = { ui.toggle("trash:subs") })
            if (!ui.isFolded("trash:subs")) {
                if (deletedTodos.isEmpty()) DsEmptyLine("No deleted subtasks")
                for ((t, d) in deletedTodos) key(t.id + d.id) {
                    TrashRow(d.text, "in " + t.title + ago(d.updatedAt).let { if (it.isEmpty()) "" else " · deleted $it" }) { cb.onRestoreTodo(t, d) }
                }
            }
        }
    }
}

@Composable
private fun TrashRow(name: String, sub: String, onRestore: () -> Unit) {
    DsListRow(
        name, Modifier.fillMaxWidth(), sub = sub, quiet = true,
        lead = { DsIcon("trash", size = DsDimens.IconBtn, tint = DsColors.T3) },
        trailing = { DsButton("Restore", onRestore, small = true) },
    )
}

/** History, newest first: the mono time 12 --t3 then the message 13, a hairline under each; "No history yet". */
@Composable
private fun KanbanHistory(history: List<KanbanEvent>) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("kanban-history")) {
        if (history.isEmpty()) DsEmptyLine("No history yet")
        for (e in history.sortedByDescending { it.ts }) key(e.id) {
            Row(
                Modifier.fillMaxWidth().drawBehind { drawLine(DsColors.Line, Offset(0f, size.height), Offset(size.width, size.height), DsDimens.Hairline.toPx()) }
                    .padding(horizontal = DsDimens.S1, vertical = DsDimens.S15),
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
            ) {
                Text(
                    parseInstant(e.ts)?.let { kanbanWhen(it.toEpochMilli()) } ?: "",
                    style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono), maxLines = 1,
                    modifier = Modifier.widthIn(min = DsKanbanDimens.HistTime).padding(top = DsDimens.Hairline),
                )
                Text(e.message, style = DsType.Label.copy(fontWeight = FontWeight.Normal), modifier = Modifier.weight(1f))
            }
        }
    }
}

/** A 1 px dashed outline, as the desktop's "add" slots (other screens use it too): the design system's dsDashed. */
fun Modifier.dashedBorder(color: Color, radius: Dp, width: Dp = DsDimens.Hairline, dash: Float = 6f) = dsDashed(color, radius, width, dash)
