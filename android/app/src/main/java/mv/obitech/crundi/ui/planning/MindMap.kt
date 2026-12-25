package mv.obitech.crundi.ui.planning

import mv.obitech.crundi.ui.ds.dsCouldNotLoad
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.isMetaPressed
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.type
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.KanbanBoard
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.model.MindMap
import mv.obitech.crundi.api.model.MindNode
import mv.obitech.crundi.ui.ds.dsFormCancel
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsSearchField
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.rememberDsSearch
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workspace.media.MediaDialog
import mv.obitech.crundi.ui.workspace.media.MediaViewer
import mv.obitech.crundi.ui.workbench.PaneDrop
import kotlin.math.max

/*
 * The Mindmap tab on the design system (docs/design-system.md, Patterns, Mindmap; spec 7c, 3.2), as the web's
 * crundi-mindmap.js. The bar: the search with its count, the projects (a menu), Show finished, Media, zoom out and
 * in, Fit, help and Add idea; under 760 of the tab's width search, projects, "…" and Add idea, the zoom at the map's
 * corner. A line says how many ideas the filters hide. The map (MindMapCanvas.kt); the selected idea's actions in a
 * 44 bar at the foot; its details (MindMapDetails.kt) a 320 column at the right, under 600 a sheet.
 */

@Stable
class MindMapCallbacks(
    val onAdd: (text: String, parentId: String?) -> Unit = { _, _ -> },
    /** Save an idea; [done] gets null when saved or why not (the words stay on the map marked "Not saved" then: F69). */
    val onSave: (node: MindNode, text: String, notes: List<String>, done: (String?) -> Unit) -> Unit = { _, _, _, _ -> },
    val onDelete: (MindNode) -> Unit = {},
    val onMove: (node: MindNode, parentId: String?, index: Int?) -> Unit = { _, _, _ -> },
    val onScope: (MindNode, String?) -> Unit = { _, _ -> },
    val onLink: (node: MindNode, project: String, taskId: String, todoId: String?) -> Unit = { _, _, _, _ -> },
    val onUnlink: (MindNode) -> Unit = {},
    /** A collaborator is signed in: their ideas always have their project, so only a card is unlinked (F90). */
    val confined: () -> Boolean = { false },
    /** The link picker wants a project's board. */
    val onNeedBoard: (String) -> Unit = {},
    val onOpenKanban: () -> Unit = {},
    val onRetry: () -> Unit = {},
    /** Its reference into a chat's message box (the chats are asked for then). */
    val onSend: (MindNode) -> Unit = {},
    /** Why it cannot go to a chat now (its project has none open); null when it can. */
    val sendWhy: (MindNode) -> String? = { null },
    val onRetryMedia: () -> Unit = {},
    /** The linked card on its board, its project opened first. */
    val onOpenCard: (project: String, taskId: String) -> Unit = { _, _ -> onOpenKanban() },
    /**
     * A new idea typed in a row: saved one after another, so one typed under an idea still on its way goes under it
     * once it has its id ([parentId] is asked for then). [index]: its place among its parent's ideas (null: last).
     * [done] is told its id, or null when it did not save.
     */
    val onAddIdea: (text: String, parentId: () -> String?, index: Int?, done: (String?) -> Unit) -> Unit = { t, p, _, d -> onAdd(t, p()); d(null) },
)

/** What is open over the map. Screen-local; tests can start with one. */
sealed interface MindPopup {
    /** The details: wide the column, under 600 the sheet. */
    data class Details(val id: String) : MindPopup
    data class Link(val id: String) : MindPopup
    data class Move(val id: String) : MindPopup
    data class Delete(val id: String) : MindPopup
    /** One idea's media alone, with Upload (the details' Attach). */
    data class Files(val id: String) : MindPopup
    /** The map's own media. */
    data object Media : MindPopup
    data object Help : MindPopup
}

// ─── Route ───

/** An idea to select when the map opens next (Media's "Go to the idea"). */
object MindMapFocus {
    @Volatile var pending: String? = null
    fun take(): String? = pending.also { pending = null }
}

@Composable
fun MindMapRoute() {
    val services = LocalAppServices.current
    val api = services.api
    val nav = LocalNavigator.current
    val shell by services.shell.state.collectAsStateWithLifecycle()
    val loader = rememberLoader(Unit, events = arrayOf("mindmap", "kanban")) { api.mindmap.get() }
    // The map's files (linked to ideas): live as the Media tab is.
    val media = rememberLoader(Unit, events = arrayOf("media")) { api.media.list(null, kind = "mindmap") }
    val actions = rememberActions { loader.refresh() }
    val boards = remember { mutableStateMapOf<String, Load<KanbanBoard>>() }
    val scope = rememberCoroutineScope()
    // Ideas typed quickly wait their turn outside the page, so leaving the tab drops none of them (F31).
    val appCtx = LocalContext.current.applicationContext
    val here = remember { MindHere() }
    DisposableEffect(Unit) { onDispose { here.shown = false } }
    // What was typed and is not on the server yet outlives the page too: it is on the map again on return (F84).
    val kept = remember(api) { MindKepts.of(api) }
    fun refused(what: String, e: ApiException) {
        if (here.shown) actions.message = errorText(e)
        else android.widget.Toast.makeText(appCtx, "$what: ${errorText(e)}. What you wrote is kept on the mindmap", android.widget.Toast.LENGTH_LONG).show()
    }
    val ideas = remember {
        MindIdeaSaver({ t, p -> api.mindmap.add(t, p).id }, { id, p, i -> api.mindmap.move(id, p, i) }) { e -> refused("An idea was not added", e) }
    }
    var sendFor by remember { mutableStateOf<MindNode?>(null) }
    val chatHomes = remember(api) { api.events.state.map { SendToChat.homes(it) }.distinctUntilChanged() }
        .collectAsStateWithLifecycle(SendToChat.homes(api.events.lastState))
    val cb = remember(chatHomes) {
        MindMapCallbacks(
            onAdd = { t, p -> actions.run { api.mindmap.add(t, p) } },
            onSave = { n, t, notes, done ->
                saveIdea(kept, n, t, notes, { api.mindmap.update(n.id, t, notes) }, shown = { here.shown }) { e ->
                    if (e == null) { done(null); if (here.shown) loader.refresh() } else { refused("An idea was not saved", e); done(errorText(e)) }
                }
            },
            onDelete = { n -> actions.run { api.mindmap.delete(n.id); kept.deleted(n.id) } },
            onMove = { n, p, i -> actions.run { api.mindmap.move(n.id, p, i) } },
            onScope = { n, p -> actions.run { api.mindmap.scope(n.id, p) } },
            onLink = { n, p, t, d -> actions.run { api.mindmap.link(n.id, p, t, d) } },
            onUnlink = { n -> actions.run { api.mindmap.unlink(n.id) } },
            confined = { services.shell.state.value.confined },
            onNeedBoard = { p ->
                if (boards[p] !is Load.Ready) {
                    boards[p] = Load.Loading
                    scope.launch { boards[p] = try { Load.Ready(api.kanban.board(p)) } catch (e: ApiException) { Load.Failed(errorText(e)) } }
                }
            },
            onOpenKanban = { nav.area(Area.Kanban) },
            onRetry = { loader.refresh() },
            onSend = { sendFor = it },
            sendWhy = { SendToChat.whyAmong(chatHomes.value, it.effectiveProject) },
            onRetryMedia = { media.refresh() },
            onOpenCard = { p, task ->
                val s = services.shell.state.value
                if (p.isNotEmpty() && p != s.currentProject && s.projects.any { it.alias == p }) services.shell.selectProject(p)
                KanbanOpen.taskId = task
                nav.area(Area.Kanban)
            },
            onAddIdea = { t, parent, index, done -> ideas.add(t, parent, index) { id -> done(id); if (here.shown) loader.refresh() } },
        )
    }
    val focus = remember { MindMapFocus.take() }
    Box(Modifier.fillMaxSize()) {
        MindMapScreen(loader.load, shell.projects, shell.currentProject, cb, boards, media.load, initialSelected = focus, kept = kept)
        ActionError(actions)
    }
    sendFor?.let { SendToChatSheet(it.effectiveProject, PaneDrop.formatRef("mindmap", it.id), " ") { sendFor = null } }
}

/** Whether the Mindmap is still on screen (an idea refused after leaving is said in a toast, not on the page). */
private class MindHere { @Volatile var shown = true }

/** Words of an idea the server refused: the text, why ("" when not said), and its notes when those were changed too. */
data class MindNotSaved(val text: String, val why: String, val notes: List<String>? = null)

/**
 * What was typed on the map and is not on the server (docs/design-system.md, "Not saved"), outliving the page as a
 * note's words do (NoteLine): new ideas on their way or refused, and refused words. The map shows them again when it
 * is opened again (F84).
 */
@androidx.compose.runtime.Stable
class MindKept {
    /** Ideas whose words the server refused. */
    val unsaved = mutableStateMapOf<String, MindNotSaved>()
    /** Ideas typed and still on their way (ids "tmp…"), each just after the idea it was typed after. */
    val pending = mutableStateListOf<MindNode>()
    val pendingAfter = mutableStateMapOf<String, String?>()
    /** The ids the server gave them. */
    val realIds = mutableStateMapOf<String, String>()
    private var seq = 0
    /** The page on show, told when a new idea has its own id. */
    var onReal: ((tmp: String, id: String) -> Unit)? = null

    fun nextId() = "tmp" + (seq++)

    private val lines = java.util.concurrent.ConcurrentHashMap<String, Mutex>()
    /** One save at a time for idea [id]: words changed twice in a row arrive in the order they were written. */
    internal fun line(id: String): Mutex = lines.getOrPut(id) { Mutex() }

    /**
     * The server's map has the ideas [have] (each with the idea above it): a new idea typed under one deleted elsewhere
     * can never be added there, so it hangs from the nearest above that is still there, or stands at the top, with its
     * words and what is under it, to be tried again.
     */
    fun moveOrphans(have: Map<String, String?>) {
        val mine = pending.mapTo(HashSet()) { it.id }
        for (i in pending.indices) {
            val p = pending[i].parentId ?: continue
            if (p in have || p in mine) continue
            var up: String? = above[p]
            while (up != null && up !in have) up = above[up]
            pending[i] = pending[i].copy(parentId = up)
            pendingAfter[pending[i].id] = null
        }
        above = have
    }
    /** The idea above each on the server's map as last seen. */
    private var above: Map<String, String?> = emptyMap()

    /** Idea [id] is deleted, and the new ideas under it that the server does not have yet with it. */
    fun deleted(id: String) {
        val under = pending.associate { it.id to it.parentId }
        val gone = pending.filter { n ->
            var up = n.parentId
            while (up != null && up != id) up = if (up in under) under[up] else above[up]
            up == id
        }
        pending.removeAll(gone)
        for (n in gone) pendingAfter.remove(n.id)
    }

    /** The page opens and reads the map anew: ideas the server has taken since are in it, or deleted. */
    fun opened() {
        val there = pending.filter { !it.id.startsWith("tmp") }.map { it.id }.toSet()
        pending.removeAll { it.id in there }
        for (id in there) pendingAfter.remove(id)
    }
}

/** What each server's map keeps, for as long as the app runs. */
object MindKepts {
    private val kept = java.util.WeakHashMap<Any, MindKept>()
    fun of(server: Any): MindKept = synchronized(kept) { kept.getOrPut(server) { MindKept() } }
}

/**
 * Save an idea's words in [scope], which outlives the page, so leaving the tab does not end it. Refused after the page
 * was left ([shown] false), the words, and the notes when they were changed, stay in [kept], marked "Not saved". One
 * save at a time for an idea ([MindKept.line]), so of two quick edits the newer is always the last to arrive.
 */
internal fun saveIdea(
    kept: MindKept, n: MindNode, text: String, notes: List<String>, send: suspend () -> Unit, shown: () -> Boolean,
    scope: kotlinx.coroutines.CoroutineScope = PlanningScope,
    on: kotlin.coroutines.CoroutineContext = kotlinx.coroutines.Dispatchers.Main.immediate,
    done: (ApiException?) -> Unit,
) = scope.launch(on) {
    val why = kept.line(n.id).withLock { try { send(); null } catch (e: ApiException) { e } }
    val before = kept.unsaved[n.id]
    if (why == null) kept.unsaved.remove(n.id)
    done(why)
    if (why != null && !shown()) kept.unsaved[n.id] = MindNotSaved(text, errorText(why), if (notes != n.notes) notes else before?.notes)
}

/** One idea at a time, on the server's order of arrival: a parent typed a moment ago is there before its child. */
private val MindSaving = Mutex()

/**
 * Ideas typed quickly (F31): each is added in its turn, after the one before, in a scope that outlives the page, so
 * those still waiting when the person leaves the tab are added all the same. [add] gives the new idea's id; [move]
 * puts it at its place when it belongs before the end of its level. A refusal goes to [onError] and the idea's
 * [add] answer is null.
 */
class MindIdeaSaver(
    private val add: suspend (text: String, parent: String?) -> String,
    private val move: suspend (id: String, parent: String?, index: Int) -> Unit,
    private val scope: kotlinx.coroutines.CoroutineScope = PlanningScope,
    /** Where [done] and [onError] are called: the main thread, as the page's state is written there. */
    private val on: kotlin.coroutines.CoroutineContext = kotlinx.coroutines.Dispatchers.Main.immediate,
    private val onError: (ApiException) -> Unit,
) {
    fun add(text: String, parent: () -> String?, index: Int?, done: (String?) -> Unit) = scope.launch(on) {
        val id = MindSaving.withLock {
            try {
                val p = parent()
                val id = add(text, p)
                // A new idea goes to the end of its level; if it belongs earlier, it is moved there.
                if (index != null) move(id, p, index)
                id
            } catch (e: ApiException) { onError(e); null }
        }
        done(id)
    }
}

// ─── Layout ───

/** Where each shown idea sits, in dp, the tree growing left to right as on the desktop. */
object MindLayout {
    /** The phone's column, node and gap; elsewhere MmDimens's 235, 180 and 14. */
    const val COL = 200f
    const val WIDTH = 168f
    const val GAP = 16f
    const val PAD = 24f
    /** The "add idea" box. */
    const val ADD_H = 24f
    /** The least height of an idea, and of the map. */
    const val MIN_H = 40f

    data class Place(val id: String, val x: Float, val y: Float, val h: Float, val parent: String?)

    /**
     * [heights] by id (dp). [children] gives the shown children of an id (ids starting with "add:" are add boxes:
     * a parent sits in the middle of its own ideas, not of them). Returns places keyed by id and the total height.
     */
    fun layout(roots: List<String>, children: (String) -> List<String>, col: Float = COL, gap: Float = GAP, heights: (String) -> Float): Pair<Map<String, Place>, Float> {
        val out = LinkedHashMap<String, Place>()
        var cursor = PAD
        fun shift(id: String, by: Float) {
            out[id]?.let { out[id] = it.copy(y = it.y + by) }
            if (!id.startsWith("add:")) for (c in children(id)) shift(c, by)
        }
        fun place(id: String, depth: Int, parent: String?) {
            val h = heights(id)
            val kids = if (id.startsWith("add:")) emptyList() else children(id)
            val x = PAD + depth * col
            if (kids.isEmpty()) {
                out[id] = Place(id, x, cursor + h / 2, h, parent)
                cursor += h + gap
                return
            }
            val start = cursor
            for (k in kids) place(k, depth + 1, id)
            val real = kids.filter { !it.startsWith("add:") }.ifEmpty { kids }
            var y = (out[real.first()]!!.y + out[real.last()]!!.y) / 2
            if (y - h / 2 < start) {
                val by = start - (y - h / 2)
                for (k in kids) shift(k, by)
                y += by; cursor += by
            }
            out[id] = Place(id, x, y, h, parent)
            cursor = max(cursor, y + h / 2 + gap)
        }
        for (r in roots) place(r, 0, null)
        return out to cursor + PAD - gap
    }
}

// ─── Screen ───

/** The project filter's key for the ideas in no project ("General"). */
object MindFilter {
    const val GENERAL = ""
}

/** The ideas the filters let through: neither it nor an idea above it in a project switched off, or finished while those are hidden. */
internal fun mindPasses(n: MindNode, byId: Map<String, MindNode>, hidden: Set<String>, showFinished: Boolean): Boolean {
    var cur: MindNode? = n
    var steps = 0
    while (cur != null && steps++ < 64) {
        if ((cur.effectiveProject ?: MindFilter.GENERAL) in hidden) return false
        if (!showFinished && cur.finished()) return false
        cur = cur.parentId?.let { byId[it] }
    }
    return true
}

/** The four walks of Ctrl+Shift and an arrow. */
internal val MIND_WALKS = setOf(MindNext.WalkUp, MindNext.WalkDown, MindNext.WalkLeft, MindNext.WalkRight)

/**
 * Where Ctrl+Shift and an arrow go from [n], as the web's: up and down the ideas shown on its level, on into the next
 * parent's when one runs out; left its parent; right the middle idea under it (the earlier of two middles), a folded
 * idea's too. Null: nowhere to go.
 */
internal fun mindWalk(m: MindMap, shown: (MindNode) -> Boolean, collapsed: Collection<String>, searching: Boolean, n: MindNode, dir: MindNext): String? {
    val byId = m.nodes.associateBy { it.id }
    if (dir == MindNext.WalkLeft) return n.parentId?.takeIf { byId[it] != null }
    if (dir == MindNext.WalkRight) return m.children(n.id).filter(shown).let { kids -> kids.getOrNull((kids.size - 1) / 2)?.id }
    val order = ArrayList<Pair<String, Int>>()
    fun visit(x: MindNode, depth: Int) {
        if (!shown(x) || depth > 64) return
        order += x.id to depth
        if (!searching && x.id in collapsed) return
        m.children(x.id).forEach { visit(it, depth + 1) }
    }
    m.nodes.filter { it.parentId == null || byId[it.parentId] == null }.forEach { visit(it, 0) }
    val depth = order.firstOrNull { it.first == n.id }?.second ?: return null
    val same = order.filter { it.second == depth }.map { it.first }
    val i = same.indexOf(n.id)
    return when (dir) {
        MindNext.WalkUp -> same.getOrNull(i - 1)
        MindNext.WalkDown -> same.getOrNull(i + 1)
        else -> null
    }
}

/** "3 ideas", "1 idea", "None found": what the search found. */
internal fun mindFoundWords(n: Int) = if (n == 0) "None found" else "$n idea${if (n == 1) "" else "s"}"

/** "4 ideas hidden", "1 idea hidden". */
internal fun mindHiddenWords(n: Int) = "$n idea${if (n == 1) "" else "s"} hidden"

/** The projects button's words: "All projects", or "2 of 3 projects" with some switched off. */
internal fun mindProjectsWords(all: Int, off: Int) = if (off == 0) "All projects" else "${all - off} of $all projects"

@Composable
fun MindMapScreen(
    map: Load<MindMap>,
    projects: List<ProjectSummary> = emptyList(),
    currentProject: String? = null,
    cb: MindMapCallbacks = MindMapCallbacks(),
    boards: Map<String, Load<KanbanBoard>> = emptyMap(),
    media: Load<List<MediaItem>> = Load.Ready(emptyList()),
    initialPopup: MindPopup? = null,
    initialFilter: String = "",
    initialSelected: String? = null,
    /** The projects switched off at the start (MindFilter.GENERAL for the ideas in none). */
    initialHidden: Set<String> = emptySet(),
    initialShowFinished: Boolean = true,
    initialEditing: String? = null,
    initialDraft: MindDraft? = null,
    phone: Boolean = dsPhone(),
    /** What was typed and is not on the server: the route's outlives the page (F84). */
    kept: MindKept = remember { MindKept() },
) = DsTheme {
    var popup by remember { mutableStateOf(initialPopup?.takeIf { it !is MindPopup.Details }) }
    var detail by remember { mutableStateOf((initialPopup as? MindPopup.Details)?.id) }
    val search = rememberDsSearch()
    remember { if (initialFilter.isNotEmpty() && search.query.isEmpty()) { search.query = initialFilter; search.open = true }; 0 }
    val query = search.text
    var hiddenList by rememberSaveable { mutableStateOf(initialHidden.toList()) }
    val hidden = hiddenList.toSet()
    var showFinished by rememberSaveable { mutableStateOf(initialShowFinished) }
    val collapsed = remember { mutableStateListOf<String>() }
    var selected by remember { mutableStateOf(initialSelected ?: (initialPopup as? MindPopup.Details)?.id) }
    // Typed in place: the idea being edited, and where a new one is being typed.
    var editing by remember { mutableStateOf(initialEditing) }
    // Ideas whose words the server refused, with those words and why (docs/design-system.md, "Not saved"): they stay
    // on the map marked so; pressing the mark, or editing the idea again, tries again. The editor never reopens by
    // itself, so an idea being typed meanwhile keeps its box and its words (F69).
    remember(kept) { kept.opened(); 0 }
    val unsaved = kept.unsaved
    var draft by remember { mutableStateOf(initialDraft) }
    var draftKey by remember { mutableIntStateOf(0) }
    // Delete pressed once on the selected idea (a keyboard): the second press within 3 s deletes it.
    var armed by remember { mutableStateOf<String?>(null) }
    var viewer by remember { mutableStateOf<Pair<List<MediaItem>, Int>?>(null) }
    val view = remember { MindView() }
    val canvasFocus = remember { FocusRequester() }
    // Ideas typed and still on their way (ids "tmp…"), each just after the idea it was typed after.
    val pending = kept.pending
    val pendingAfter = kept.pendingAfter
    val realIds = kept.realIds
    DisposableEffect(kept) {
        val told = { tmp: String, id: String ->
            draft = draft?.let { x -> x.copy(parentId = if (x.parentId == tmp) id else x.parentId, afterId = if (x.afterId == tmp) id else x.afterId) }
            if (selected == tmp) selected = id
            if (editing == tmp) editing = id
        }
        kept.onReal = told
        onDispose { if (kept.onReal === told) kept.onReal = null }
    }
    LaunchedEffect(armed) { if (armed != null) { delay(MmDimens.DeleteMs); armed = null } }

    val server = map.valueOrNull
    // The server's map with what is on its way in it; once the server has an idea, its stand-in goes.
    val m = remember(server, pending.toList(), pendingAfter.toMap(), unsaved.toMap()) {
        val withPending = if (server == null || pending.isEmpty()) server else {
            val have = server.nodes.mapTo(HashSet()) { it.id }
            val list = server.nodes.toMutableList()
            for (p in pending) {
                if (p.id in have) continue
                val at = pendingAfter[p.id]?.let { a -> list.indexOfFirst { it.id == a } } ?: -1
                list.add(if (at >= 0) at + 1 else list.size, p)
            }
            MindMap(list)
        }
        // What was refused is shown with the words typed, not the server's.
        if (withPending == null || unsaved.isEmpty()) withPending
        else withPending.copy(nodes = withPending.nodes.map { n -> unsaved[n.id]?.let { n.copy(text = it.text, notes = it.notes ?: n.notes) } ?: n })
    }
    LaunchedEffect(server) {
        server?.let { s ->
            val have = s.nodes.associateBy { it.id }
            pending.removeAll { it.id in have }
            kept.moveOrphans(have.mapValues { it.value.parentId })
            // Words someone else saved meanwhile are not "Not saved" any more.
            for ((id, w) in unsaved.toMap()) if (have[id]?.let { it.text == w.text && (w.notes == null || it.notes == w.notes) } == true) unsaved.remove(id)
        }
    }
    val pendingIds = pending.mapTo(HashSet()) { it.id }
    val byId = remember(m) { m?.nodes?.associateBy { it.id }.orEmpty() }
    fun name(p: String) = projects.firstOrNull { it.alias.equals(p, true) }?.name?.ifEmpty { null } ?: p
    // Opened at an idea ("Go to the idea" from Media): the ideas above it unfold and it comes into view, as the web's.
    var arrived by remember { mutableStateOf(initialSelected == null) }
    LaunchedEffect(m != null) {
        val id = initialSelected
        if (arrived || m == null || id == null || id !in byId) return@LaunchedEffect
        var up = byId[id]?.parentId
        while (up != null) { collapsed.remove(up); up = byId[up]?.parentId }
        view.show(id)
        arrived = true
    }
    val shown: (MindNode) -> Boolean = { n -> mindPasses(n, byId, hidden, showFinished) }
    val hiddenCount = remember(m, hidden, showFinished) { m?.nodes?.count { !mindPasses(it, byId, hidden, showFinished) } ?: 0 }
    val found = if (query.isEmpty() || m == null) 0 else m.nodes.count { shown(it) && it.matches(query, ::name) }
    // The projects the ideas are in, by name, General (the ideas in none) last.
    val keys = remember(m, projects) {
        val ps = m?.nodes?.map { it.effectiveProject ?: MindFilter.GENERAL }?.distinct().orEmpty()
        ps.filter { it != MindFilter.GENERAL }.sortedBy { name(it).lowercase() } + ps.filter { it == MindFilter.GENERAL }
    }
    val sel = selected?.let { byId[it] }
    fun startDraft(d: MindDraft) {
        editing = null; draft = d; draftKey++
        d.parentId?.let { collapsed.remove(it) }
    }
    fun under(n: MindNode, how: MindNext): MindDraft? = when (how) {
        MindNext.Stop -> null
        MindNext.Next -> MindDraft(n.parentId?.takeIf { byId[it] != null }, n.id)
        MindNext.Nested -> MindDraft(n.id, null)
        MindNext.Up -> n.parentId?.let { byId[it] }?.let { p -> MindDraft(p.parentId?.takeIf { byId[it] != null }, p.id) } ?: MindDraft(null, n.id)
        else -> null
    }
    // Back: a typed box, then the details, then the selection, before the tab.
    BackHandler(enabled = draft != null || editing != null || detail != null || sel != null) {
        when {
            draft != null -> draft = null
            editing != null -> editing = null
            detail != null -> detail = null
            else -> selected = null
        }
    }

    /**
     * Send a new idea typed on the map (again, after a refusal). Refused, it stays where it was typed with what is
     * under it, marked "Not saved"; only its words can be changed until it is on the server.
     */
    fun isNew(id: String) = id.startsWith("tmp") && pending.any { it.id == id }
    fun sendNew(tmp: String) {
        val local = pending.firstOrNull { it.id == tmp } ?: return
        val parent = local.parentId
        val sibs = m?.nodes.orEmpty().filter { it.parentId == parent && it.id != tmp }.map { it.id }
        val at = pendingAfter[tmp]?.let { sibs.indexOf(it) }?.takeIf { it >= 0 }?.plus(1)
        val index = at?.takeIf { it < sibs.size }
        unsaved.remove(tmp)
        cb.onAddIdea(local.text, { parent?.let { realIds[it] ?: it } }, index) { id ->
            if (id == null) {
                unsaved[tmp] = MindNotSaved(pending.firstOrNull { it.id == tmp }?.text ?: local.text, "")
            } else {
                realIds[tmp] = id
                val i = pending.indexOfFirst { it.id == tmp }
                if (i >= 0) pending[i] = pending[i].copy(id = id)
                pendingAfter[id] = pendingAfter.remove(tmp)
                for (j in pending.indices) if (pending[j].parentId == tmp) pending[j] = pending[j].copy(parentId = id)
                for ((k, v) in pendingAfter.toMap()) if (v == tmp) pendingAfter[k] = id
                kept.onReal?.invoke(tmp, id)
                // Ideas typed under it that were refused for want of it go now.
                for (c in pending.filter { it.parentId == id && it.id in unsaved }) sendNew(c.id)
            }
        }
    }

    /** Save an idea's words; refused, they stay on the map marked "Not saved". A new idea not on the server is sent again with them. */
    fun saveWords(n: MindNode, t: String) {
        if (isNew(n.id)) {
            val i = pending.indexOfFirst { it.id == n.id }
            if (i >= 0) pending[i] = pending[i].copy(text = t)
            if (n.id in unsaved) sendNew(n.id)
            return
        }
        val notes = unsaved.remove(n.id)?.notes
        val server0 = server?.nodes?.firstOrNull { it.id == n.id } ?: n
        cb.onSave(server0, t, notes ?: server0.notes) { err -> if (err != null) unsaved[n.id] = MindNotSaved(t, err, notes) }
    }

    /** The "Not saved" mark pressed: try again. */
    fun retry(id: String) {
        val words = unsaved[id]?.text ?: return
        if (isNew(id)) sendNew(id) else byId[id]?.let { saveWords(it, words) }
    }

    /** A refused new idea deleted: it was never on the server, so it, and what was typed under it, only leave the map. */
    fun forget(id: String) {
        val gone = HashSet<String>().apply { add(id) }
        var grew = true
        while (grew) grew = gone.addAll(pending.filter { it.parentId in gone }.map { it.id })
        pending.removeAll { it.id in gone }
        for (g in gone) { unsaved.remove(g); pendingAfter.remove(g) }
        if (selected in gone) selected = null
        if (detail in gone) detail = null
        if (editing in gone) editing = null
        if (draft?.parentId in gone || draft?.afterId in gone) draft = null
    }

    fun drafted(text: String?, how: MindNext) {
        val d = draft ?: return
        val t = text?.trim().orEmpty()
        if (text == null) { draft = null; runCatching { canvasFocus.requestFocus() }; return }
        if (t.isEmpty()) {
            // Nothing typed: Shift+Tab still steps out a level; anything else closes.
            val p = d.parentId?.let { byId[it] }
            if (how == MindNext.Up && p != null) startDraft(MindDraft(p.parentId?.takeIf { byId[it] != null }, p.id)) else draft = null
            return
        }
        val tmp = kept.nextId()
        val parent = d.parentId
        val local = MindNode(tmp, t, parentId = parent, effectiveProject = parent?.let { byId[it]?.effectiveProject })
        pendingAfter[tmp] = d.afterId
        pending.add(local)
        selected = tmp
        val next = under(local, how)
        if (next != null) startDraft(next) else { draft = null; runCatching { canvasFocus.requestFocus() } }
        sendNew(tmp)
    }

    // The keys of a keyboard (a tablet's), as the web's: on the selected idea, and the zoom. A walk lands on an idea
    // and brings it into view; walking right unfolds the idea it leaves.
    fun walkTo(n: MindNode, dir: MindNext): String? {
        val mm = m ?: return null
        val to = mindWalk(mm, shown, collapsed, query.isNotEmpty(), n, dir) ?: return null
        if (dir == MindNext.WalkRight) collapsed.remove(n.id)
        selected = to
        if (detail != null) detail = to
        view.show(to)
        return to
    }
    fun edited(n: MindNode, text: String?, how: MindNext) {
        if (editing == n.id) editing = null
        val t = text?.trim()
        // Changed, or not saved before: saved (again). Refused, the words stay on the map marked "Not saved" (F69).
        if (!t.isNullOrEmpty() && (t != n.text || n.id in unsaved)) saveWords(n, t)
        // Ctrl+Shift and an arrow: saved, and the editing goes with the walk.
        if (how in MIND_WALKS) { walkTo(n, how)?.let { editing = it } ?: runCatching { canvasFocus.requestFocus() }; return }
        val next = under(n, how)
        if (next != null) startDraft(next) else runCatching { canvasFocus.requestFocus() }
    }
    fun onKey(e: KeyEvent): Boolean {
        if (e.type != KeyEventType.KeyDown) return false
        val ctrl = e.isCtrlPressed || e.isMetaPressed
        if (ctrl && (e.key == Key.Equals || e.key == Key.Plus || e.key == Key.NumPadAdd)) { view.zoom(MmDimens.ZoomStep); return true }
        if (ctrl && (e.key == Key.Minus || e.key == Key.NumPadSubtract)) { view.zoom(1 / MmDimens.ZoomStep); return true }
        if (draft != null || editing != null || popup != null) return false
        val n = sel ?: return false
        if (n.id in pendingIds && n.id !in unsaved) return false
        val wasArmed = armed
        armed = null
        // A refused new idea: only its words can be changed, or it deleted.
        if (isNew(n.id)) when (e.key) {
            Key.Enter -> { editing = n.id; return true }
            Key.Delete, Key.Backspace -> { if (wasArmed == n.id) forget(n.id) else armed = n.id; return true }
            Key.Escape -> { selected = null; return true }
            else -> return false
        }
        when {
            ctrl && e.isShiftPressed && e.key in setOf(Key.DirectionUp, Key.DirectionDown, Key.DirectionLeft, Key.DirectionRight) ->
                walkTo(n, when (e.key) { Key.DirectionUp -> MindNext.WalkUp; Key.DirectionDown -> MindNext.WalkDown; Key.DirectionLeft -> MindNext.WalkLeft; else -> MindNext.WalkRight })
            e.key == Key.Enter && ctrl -> under(n, MindNext.Next)?.let(::startDraft)
            e.key == Key.Enter -> editing = n.id
            e.key == Key.Tab -> under(n, if (e.isShiftPressed) MindNext.Up else MindNext.Nested)?.let(::startDraft)
            e.key == Key.Equals || e.key == Key.Plus || e.key == Key.NumPadAdd -> collapsed.remove(n.id)
            e.key == Key.Minus || e.key == Key.NumPadSubtract -> { if (m?.children(n.id)?.isNotEmpty() == true && n.id !in collapsed) collapsed.add(n.id) }
            e.key == Key.Delete || e.key == Key.Backspace ->
                if (wasArmed == n.id) { selected = null; if (detail == n.id) detail = null; cb.onDelete(n) } else armed = n.id
            e.key == Key.Escape -> selected = null
            else -> return false
        }
        return true
    }

    var more by remember { mutableStateOf(false) }
    var projectsOpen by remember { mutableStateOf(false) }
    val off = keys.count { it in hidden }
    @Composable
    fun Count() {
        if (query.isNotEmpty()) Text(mindFoundWords(found), style = DsType.Meta.merge(DsType.Figures), maxLines = 1)
    }
    @Composable
    fun ProjectsButton(icon: Boolean) {
        if (keys.none { it != MindFilter.GENERAL }) return
        Box {
            val words = mindProjectsWords(keys.size, off)
            if (icon) DsIconButton("filter", "Projects: $words", { projectsOpen = true }, open = projectsOpen, on = off > 0, phone = phone)
            else DsButton(words, { projectsOpen = true }, small = true, icon = "filter", hint = "Projects: $words")
            DsActionMenu(
                projectsOpen, { projectsOpen = false }, title = "Projects", alignEnd = icon,
                items = dsActs(
                    keys.map { k ->
                        DsActItem(if (k == MindFilter.GENERAL) "General" else name(k), ticked = k !in hidden, keepOpen = true) {
                            hiddenList = if (k in hidden) hiddenList - k else hiddenList + k
                        }
                    },
                    if (off > 0) listOf(DsActItem("Show all", "eye") { hiddenList = emptyList() }) else emptyList(),
                ),
            )
        }
    }

    Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val fold = phone || maxWidth < MmDimens.BarFoldUnder
            val icons = phone || maxWidth < MmDimens.BarIconsUnder
            if (!fold) DsPageBar(
                "Mindmap", phone = phone,
                left = {
                    DsSearchField(search.query, { search.query = it }, Modifier.width(DsPageDimens.SearchW), placeholder = "Filter ideas…")
                    Count()
                    ProjectsButton(icon = false)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                        DsSwitch(showFinished, { showFinished = it }, "Show finished")
                        Text("Show finished", style = DsType.Desc.copy(color = DsColors.T2), maxLines = 1)
                    }
                },
                actions = {
                    DsButton("Media", { popup = MindPopup.Media }, small = true, icon = "images")
                    DsIconButton("zoom-out", "Zoom out", { view.zoom(1 / MmDimens.ZoomStep) })
                    DsIconButton("zoom-in", "Zoom in", { view.zoom(MmDimens.ZoomStep) })
                    DsIconButton("fit", "Fit the map", { view.fit() })
                    DsIconButton("help-circle", "Mindmap shortcuts", { popup = MindPopup.Help })
                    DsButton("Add idea", { startDraft(MindDraft(null)) }, variant = DsButtonVariant.Primary, small = true, icon = "plus")
                },
            ) else DsPageBar(
                "Mindmap", search = search, searchHint = "Filter ideas…", phone = phone,
                // While the filter is open its count stands in the bar; the name gives it the room, as the web's.
                titleHidden = search.open || search.query.isNotEmpty(),
                actions = {
                    Count()
                    ProjectsButton(icon = icons)
                    Box {
                        DsIconButton("more", "More", { more = true }, open = more, phone = phone)
                        DsActionMenu(
                            more, { more = false }, title = "Mindmap", alignEnd = true,
                            items = dsActs(listOf(
                                DsActItem("Show finished", "check-square", ticked = showFinished, keepOpen = true) { showFinished = !showFinished },
                                DsActItem("Media", "images") { popup = MindPopup.Media },
                                DsActItem("Mindmap shortcuts", "help-circle") { popup = MindPopup.Help },
                            )),
                        )
                    }
                    DsButton("Add idea", { startDraft(MindDraft(null)) }, variant = DsButtonVariant.Primary, small = true, icon = "plus")
                },
            )
        }
        // How many ideas the filters leave out, and the way back.
        if (hiddenCount > 0) Row(
            Modifier.fillMaxWidth().height(MmDimens.NoteH).drawBehind {
                val h = DsDimens.Hairline.toPx()
                drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h)
            }.padding(start = DsDimens.S4, end = DsDimens.S3),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Text(dsFigures(mindHiddenWords(hiddenCount)), style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1)
            DsButton("Show all", { hiddenList = emptyList(); showFinished = true }, small = true, variant = DsButtonVariant.Ghost)
        }
        when (map) {
            is Load.Loading -> DsLoading()
            is Load.Failed -> DsFailed(dsCouldNotLoad("the map", map.message), cb.onRetry)
            is Load.Ready -> if (m == null || (m.nodes.isEmpty() && draft == null)) DsEmpty(
                "No ideas yet", icon = "mindmap",
                body = "Add one, or use “Brainstorm in the Mind map” on a Kanban card to extend a task here.",
                action = "Add idea", onAction = { startDraft(MindDraft(null)) },
            ) else BoxWithConstraints(Modifier.fillMaxSize()) {
                val column = !phone && maxWidth >= MmDimens.SheetUnder
                val fold = phone || maxWidth < MmDimens.BarFoldUnder
                val d = detail?.let { byId[it] }
                Column(Modifier.fillMaxSize()) {
                    Row(Modifier.weight(1f).fillMaxWidth()) {
                        MindCanvas(
                            m, view, query, shown, collapsed, selected, detail, editing, draft, draftKey,
                            // A new idea that was refused is not on its way any more: it can be pressed, to change its words.
                            deleting = (popup as? MindPopup.Delete)?.id, armed = armed, pending = pendingIds - unsaved.keys, phone = phone, corner = fold,
                            projectName = ::name,
                            unsaved = unsaved.mapValues { it.value.why },
                            onRetry = ::retry,
                            // One tap selects; a second edits it where it stands.
                            onTap = { id ->
                                draft = null; armed = null
                                if (selected == id) editing = id else { editing = null; selected = id; if (detail != null) detail = id }
                            },
                            onBackground = { draft = null; editing = null; selected = null; armed = null },
                            onAdd = { startDraft(MindDraft(it)) },
                            onEdited = ::edited,
                            onDrafted = ::drafted,
                            onMoveTo = { n, parent, index -> cb.onMove(n, parent, index) },
                            modifier = Modifier.weight(1f).fillMaxHeight(),
                            focus = canvasFocus,
                            onKey = ::onKey,
                        )
                        if (column && d != null) Column(
                            Modifier.width(MmDimens.DetailsW).fillMaxHeight().background(DsColors.Bg1).drawBehind {
                                drawLine(DsColors.Line, Offset(0f, 0f), Offset(0f, size.height), DsDimens.Hairline.toPx())
                            },
                        ) {
                            Row(
                                Modifier.fillMaxWidth().height(DsDimens.HRow).drawBehind {
                                    val h = DsDimens.Hairline.toPx()
                                    drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h)
                                }.padding(start = DsDimens.S4, end = DsDimens.S2),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text("Idea", style = DsType.Label, modifier = Modifier.weight(1f))
                                DsIconButton("x", "Close", { detail = null })
                            }
                            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(DsDimens.S4)) {
                                IdeaDetails(detailsCtx(m, cb, media, projects, collapsed, { popup = it }, { viewer = it }, { startDraft(MindDraft(it)) }), d, phone = false)
                            }
                        }
                    }
                    // The selected idea's actions, on a touch screen: a 44 bar at the foot.
                    if (sel != null && (sel.id !in pendingIds || isNew(sel.id) && sel.id in unsaved)) TouchBar(
                        kids = m.children(sel.id).isNotEmpty(), folded = sel.id in collapsed, onlyWords = isNew(sel.id),
                        onEdit = { draft = null; editing = sel.id },
                        onAdd = { startDraft(MindDraft(sel.id)) },
                        onDetails = { detail = sel.id },
                        onFold = { if (sel.id in collapsed) collapsed.remove(sel.id) else collapsed.add(sel.id) },
                        onMove = { popup = MindPopup.Move(sel.id) },
                        onDelete = { popup = MindPopup.Delete(sel.id) },
                    )
                }
                // Under 600 the details are a sheet.
                if (!column && d != null) DsBottomSheet({ detail = null }, title = "Idea", form = true, dialog = true) {
                    // On the title's edge, as every form sheet's body (UAT 7c, part 1 line 2: the sheet's own 20 from its edge).
                    Column(Modifier.padding(horizontal = DsDimens.S2)) {
                        IdeaDetails(detailsCtx(m, cb, media, projects, collapsed, { popup = it }, { viewer = it }, { detail = null; startDraft(MindDraft(it)) }), d, phone = true)
                        // Through the sheet: an idea being edited may ask first (ruling 34).
                        MindFoot("Close", dsFormCancel { detail = null })
                    }
                }
            }
        }
    }
    if (m == null) return@DsTheme
    fun node(id: String) = byId[id]
    when (val p = popup) {
        null, is MindPopup.Details -> {}
        is MindPopup.Link -> node(p.id)?.let { n -> LinkPicker(m, n, projects, currentProject, boards, cb, phone) { popup = null } }
        is MindPopup.Move -> node(p.id)?.let { n -> MovePicker(m, n, cb, phone) { popup = null } }
        is MindPopup.Delete -> node(p.id)?.let { n ->
            val under = descendants(m, n.id).size
            DsAsk(
                DsAskSpec(
                    "Delete idea",
                    body = if (under > 0) "Delete this idea and the $under idea${if (under == 1) "" else "s"} under it?" else "Delete this idea?",
                    confirm = "Delete", danger = true,
                ),
                onOk = { popup = null; if (isNew(n.id)) forget(n.id) else { if (selected == n.id) selected = null; if (detail == n.id) detail = null; cb.onDelete(n) } }, onCancel = { popup = null },
            )
        }
        is MindPopup.Files -> node(p.id)?.let { n ->
            val t = n.text.ifBlank { "Untitled" }
            MediaDialog("Media · " + (if (t.length > 40) t.take(39) + "…" else t), n.effectiveProject, mapOf("type" to "node", "nodeId" to n.id), { popup = null; cb.onRetryMedia() }) { item ->
                popup = null; item.link?.nodeId?.let { selected = it }
            }
        }
        MindPopup.Media -> MediaDialog("Media · Mindmap", currentProject, mapOf("type" to "node"), { popup = null }) { item ->
            popup = null
            item.link?.nodeId?.takeIf { byId[it] != null }?.let { id -> hiddenList = emptyList(); showFinished = true; selected = id }
        }
        MindPopup.Help -> MindHelpSheet(phone) { popup = null }
    }
    viewer?.let { (list, i) ->
        MediaViewer(list, i, onClose = { viewer = null }) { item -> viewer = null; item.link?.nodeId?.let { selected = it } }
    }
}

private fun detailsCtx(
    m: MindMap, cb: MindMapCallbacks, media: Load<List<MediaItem>>, projects: List<ProjectSummary>, collapsed: MutableList<String>,
    go: (MindPopup?) -> Unit, view: (Pair<List<MediaItem>, Int>) -> Unit, onAddUnder: (String) -> Unit,
) = MindDetailsCtx(m, cb, media.valueOrNull.orEmpty(), projects, collapsed, go, view, onAddUnder)

/**
 * The selected idea's actions on a touch screen, a 44 bar at the foot: Edit, Add an idea under it, Details, Fold (or
 * Show) the ideas under it when it has some, Move, Delete in --bad.
 */
@Composable
private fun TouchBar(
    kids: Boolean, folded: Boolean, onEdit: () -> Unit, onAdd: () -> Unit, onDetails: () -> Unit, onFold: () -> Unit,
    onMove: () -> Unit, onDelete: () -> Unit,
    /** A new idea the server refused: only Edit and Delete (docs/design-system.md, "Not saved"). */
    onlyWords: Boolean = false,
) {
    Row(
        Modifier.fillMaxWidth().height(MmDimens.ActionBarH).background(DsColors.Bg1).drawBehind {
            drawLine(DsColors.Line, Offset(0f, 0f), Offset(size.width, 0f), DsDimens.Hairline.toPx())
        }.padding(horizontal = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceAround,
    ) {
        DsIconButton("pencil", "Edit", onEdit, phone = true)
        if (!onlyWords) {
            DsIconButton("plus", "Add an idea under it", onAdd, phone = true)
            DsIconButton("info", "Details", onDetails, phone = true)
            if (kids) DsIconButton(if (folded) "eye" else "eye-off", if (folded) "Show the ideas under it" else "Fold the ideas under it", onFold, phone = true)
            DsIconButton("move", "Move", onMove, phone = true)
        }
        DsIconButton("trash", "Delete", onDelete, phone = true, tint = DsColors.Bad)
    }
}
